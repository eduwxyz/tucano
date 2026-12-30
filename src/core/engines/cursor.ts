import { stripVTControlCharacters } from 'node:util'
import { createHash, randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { GATEWAY_NAME } from './claude'
import { lastLines, num, parseJson, retryOnRefusal, runCli, type Parser } from './cli'
import type { Engine, EngineEvent, Turn, Usage } from './types'
import { isWin, osOf } from '../platform'
import type { Os } from '../../shared/types'
import { grokEngine } from './grok'
import { grokBuildModel, isGrokBuild } from './grok-build'
import { L } from '../../shared/lang'

// Cursor's agent CLI (`cursor-agent`, also installed as `agent`). In headless
// mode (`-p --output-format stream-json`) it prints one JSON event per line and
// exits. Isolation and warm caches are split across:
// - a shared isolated home (`<appDir>/home`, see cursorHomeEnv): keeps out the
//   person's hooks (~/.cursor/hooks.json, ~/.claude/settings.json), plugins,
//   skills and ~/.cursor/mcp.json while keeping Cursor's own downloaded cloud
//   plugin cache markers (`.cache-complete`) across turns so plugins aren't
//   re-downloaded every turn (~20 s). Cached plugin contents are hollowed down
//   to `.cache-complete` + a minimal manifest stub so cloud plugin rules,
//   skills, MCP servers and `sessionStart` hooks never load or run. The login
//   stays the person's (keychain / XDG / APPDATA).
// - a shared startup cache (`<appDir>/cache`): seeds `statsig-cache.json` plus
//   `authInfo` and `privacyCache` into each fresh `CURSOR_CONFIG_DIR` (and
//   saves updates back atomically on exit) so concurrent turns stay isolated
//   while skipping ~1.7 s of cold Statsig bootstrap and dashboard auth sync;
// - a folder per one-shot turn (`<appDir>/<hex>`) or per kept session
//   (`<appDir>/sessions/<sessionId>`), so concurrent turns of the same agent in
//   different channels/DMs/routines never wait for each other, with:
//   - config dir (CURSOR_CONFIG_DIR) whose cli-config.json denies Cursor's own
//     file reads, writes and shell and allows only the gateway's tools (and the
//     web, when the agent has it);
//   - data dir (CURSOR_DATA_DIR) with what Cursor keeps per workspace
//     (transcripts, its worker's socket), and the cached cloud plugin MCP
//     servers turned off in `mcp-disabled.json` (the gateway is the only MCP
//     server an agent is allowed to call);
//   - workspace with the agent's instructions (AGENTS.md) and the gateway as
//     the only project MCP server (.cursor/mcp.json).
// Because the isolated home never exposes ~/.cursor/mcp.json, the project's
// `.cursor/mcp.json` contains only the gateway, so `--approve-mcps` approves it
// directly without spawning a separate `cursor-agent mcp enable` process. Each
// run leaves a worker process behind (it would quit after 5 idle minutes); the
// turn tells it to quit when it ends, and its folder goes with it.

// Cursor's stream-json events (from the CLI's output): system init; user;
// thinking {subtype: delta|completed, text}; assistant {message:{content:
// [{type:'text', text}]}}, which with --stream-partial-output comes as deltas
// (timestamp_ms, no model_call_id), then again whole at the end of each model
// call (with model_call_id) and once more at the end (neither); tool_call
// {subtype: started|completed, tool_call: {<kind>ToolCall: {args, result}}};
// result {subtype, is_error, result, usage: {inputTokens, outputTokens,
// cacheReadTokens, cacheWriteTokens}} — the terminal event. inputTokens leaves
// the cache out.

const charsToTokens = (chars: number): number => Math.ceil(chars / 4)

// `sent`: the characters the app sends (instructions and prompt), to estimate
// the usage if the CLI doesn't tell it. The estimate is low (Cursor adds its own
// prompt, about 10k tokens), so it's doubled.
export function cursorParser(sent = 0): Parser {
  let text = ''
  let newCall = false
  let streamed = false // deltas came in this model call
  let finished = false
  const calls = new Set<string>() // the model calls seen, by id
  let unnamed = false // a tool ran, and the call that reads its result hasn't said its id

  // Each model call names itself on its tool calls, and on its text when it says any before them.
  const sawCall = (id: unknown): void => {
    if (typeof id !== 'string' || !id || calls.has(id)) return
    calls.add(id)
    unnamed = false
  }

  const estimate = (): Usage => ({ inputTokens: charsToTokens(sent) * 2, cacheReadTokens: 0, outputTokens: charsToTokens(text.length) })

  return {
    line(line) {
      const ev = parseJson(line)
      if (!ev) return []
      const out: EngineEvent[] = []
      const type = ev['type']
      if (type === 'thinking') {
        if (ev['subtype'] === 'delta' && typeof ev['text'] === 'string' && ev['text']) {
          out.push({ type: 'thinking', delta: ev['text'] })
        }
      } else if (type === 'assistant') {
        sawCall(ev['model_call_id'])
        // The deltas; the whole message that comes after them only when this model
        // call had none (an older CLI, or no partial output), and never the last
        // repeat of it (no timestamp).
        if (typeof ev['timestamp_ms'] !== 'number') return []
        const whole = 'model_call_id' in ev
        if (whole && streamed) return []
        const content = ((ev['message'] as Record<string, unknown> | undefined)?.['content'] ?? []) as Record<string, unknown>[]
        const delta = (Array.isArray(content) ? content : []).map((c) => (c['type'] === 'text' && typeof c['text'] === 'string' ? c['text'] : '')).join('')
        if (!delta) return []
        if (!whole) streamed = true
        // Text around tool calls comes in separate model calls; keep them as paragraphs.
        const sep = newCall && text ? '\n\n' : ''
        newCall = false
        text += sep + delta
        out.push({ type: 'text', delta: sep + delta })
      } else if (type === 'tool_call') {
        sawCall(ev['model_call_id'])
        if (ev['subtype'] === 'completed') unnamed = true
        newCall = true
        streamed = false
        // A web search or read shows once it ran: one the permissions refused didn't.
        if (ev['subtype'] !== 'completed') return []
        const call = (ev['tool_call'] ?? {}) as Record<string, Record<string, unknown> | undefined>
        const ran = Object.values(call).some((c) => !!c && typeof c === 'object' && !!(c['result'] as Record<string, unknown> | undefined)?.['success'])
        if (!ran) return []
        const args = (call['webSearchToolCall']?.['args'] ?? undefined) as Record<string, unknown> | undefined
        if (args) out.push({ type: 'web', action: 'search', detail: String(args['searchTerm'] ?? args['query'] ?? '') })
        const fetch = call['webFetchToolCall'] ?? call['fetchToolCall']
        const fargs = (fetch?.['args'] ?? undefined) as Record<string, unknown> | undefined
        if (fargs) out.push({ type: 'web', action: 'fetch', detail: String(fargs['url'] ?? '') })
      } else if (type === 'result') {
        finished = true
        const whole = typeof ev['result'] === 'string' ? ev['result'] : ''
        if (ev['is_error'] === true || ev['subtype'] !== 'success') {
          out.push({ type: 'error', message: whole || L('core.engines.cursor.cursorEndedWithAnErrorSubtype', { subtype: String(ev['subtype']) }) })
          return out
        }
        if (!text) text = whole
        const u = ev['usage'] as Record<string, unknown> | undefined
        const told = u && (typeof u['inputTokens'] === 'number' || typeof u['outputTokens'] === 'number')
        const cacheRead = num(u?.['cacheReadTokens'])
        const totalIn = told ? num(u['inputTokens']) + cacheRead + num(u['cacheWriteTokens']) : 0
        const usage: Usage = told
          ? { inputTokens: totalIn, cacheReadTokens: cacheRead, outputTokens: num(u['outputTokens']) }
          : estimate()
        // Result usage sums all model calls in the turn; dividing by how many there
        // were gives a close estimate of the session's current context size. The call
        // that ends the turn, after the last tool, usually comes with no id.
        const modelCalls = calls.size + (unnamed ? 1 : 0)
        const context = told ? Math.round(totalIn / Math.max(1, modelCalls)) + num(u['outputTokens']) : undefined
        out.push({ type: 'done', text, usage, ...(context !== undefined ? { context } : {}) })
      }
      return out
    },
    end(code, stderr) {
      if (finished) return []
      const detail = lastLines(stderr)
      return [{ type: 'error', message: L('core.engines.cursor.cursorExitedWithoutAReply', { code, hasCode: code != null }) + (detail ? `\n${detail}` : '') }]
    }
  }
}

// Hidden CLI flags that skip work Tucano's isolated empty workspace doesn't need:
// - --disable-codebase-ref: avoids spawning connect-pool-worker (and its TS LSP
//   probe) and eliminates the 1 s computeGlobalCache timeout on an empty workspace;
// - --disable-indexing: disables codebase synchronization;
// - --disable-auto-update: stops the CLI from repeatedly auto-updating into the
//   shared isolated home when the user's binary on PATH is older.
// Because these are internal options, fastFlagsRefused lets the engine fall back
// cleanly if an older or future CLI refuses any of them.
export const CURSOR_FAST_FLAGS = ['--disable-codebase-ref', '--disable-indexing', '--disable-auto-update'] as const

// Headless, one shot: the prompt on stdin (big prompts don't fit an argument),
// stream-json with deltas, the model named, and the turn's workspace trusted
// (it's the app's own). No --force: a tool the permissions don't allow is
// refused, never run. With an isolated home (~/.cursor/mcp.json doesn't exist),
// the workspace's .cursor/mcp.json contains only the gateway, so --approve-mcps
// approves it directly without spawning a separate `mcp enable` process.
// Images attached in the chat go with the prompt (--image, once per file), as
// with Codex: the agent sees them with Cursor's own file reads still denied.
// The CLI hides that option ("internal only"), so it may go away; see
// imageRefused for what the turn does then.
export function cursorArgs(turn: Pick<Turn, 'model' | 'images' | 'mcpUrl' | 'session'>, opts: { fastFlags?: boolean; useSession?: boolean } = {}): string[] {
  const sessionArgs =
    turn.session && opts.useSession !== false
      ? turn.session.resume
        ? ['--resume', turn.session.id]
        : ['--new-session-id', turn.session.id]
      : []
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--stream-partial-output',
    '--trust',
    ...(turn.mcpUrl ? ['--approve-mcps'] : []),
    ...(opts.fastFlags !== false ? CURSOR_FAST_FLAGS : []),
    ...sessionArgs,
    '--model',
    turn.model,
    ...(turn.images ?? []).filter((i) => existsSync(i.path)).flatMap((i) => ['--image', i.path])
  ]
}

// Whether the CLI refused one of CURSOR_FAST_FLAGS before any reply:
// then the turn retries without them and skips them on subsequent turns.
export const fastFlagsRefused = (message: string): boolean =>
  /unknown option|unrecognized|unexpected argument/i.test(message) && /--disable-(?:codebase-ref|indexing|auto-update)\b/.test(message)

// Whether the CLI refused --new-session-id / --resume before any reply:
// then a fresh turn retries without session persistence and disables sessions.
export const sessionFlagsRefused = (message: string): boolean =>
  /unknown option|unrecognized|unexpected argument/i.test(message) && /--(?:new-session-id|resume)\b/.test(message)

// Whether the CLI refused --image itself (an unknown option, before any reply):
// then the turn runs again without the images.
export const imageRefused = (message: string): boolean => /unknown option|unrecognized|unexpected argument/i.test(message) && /--image\b/.test(message)

// What the agent is told when its images couldn't go along, so it says so
// instead of answering as if it had seen them.
export const imagesLeftOut = (): string =>
  L('core.engines.cursor.noteFromTucanoTheImagesAttached')

// The permissions of a turn: Cursor's file reads, writes (deleting and saving
// images included) and shell are denied; the gateway's tools are allowed and
// run without asking (the gateway decides); web fetch and web search only with
// the web. Deny wins over allow in Cursor, so the allow list is what's left.
export function cursorConfig(turn: Pick<Turn, 'mcpUrl' | 'web'>): Record<string, unknown> {
  return {
    version: 1,
    permissions: {
      allow: [...(turn.mcpUrl ? [`Mcp(${GATEWAY_NAME}:*)`] : []), ...(turn.web ? ['WebFetch(*)'] : [])],
      deny: ['Read(**)', 'Write(**)', 'Shell(*)', ...(turn.web ? [] : ['WebFetch(*)'])]
    },
    approvalMode: 'allowlist',
    autoAcceptWebSearch: !!turn.web,
    attribution: { attributeCommitsToAgent: false, attributePRsToAgent: false }
  }
}

// Where the app keeps the Cursor turns, in its data folder.
export const cursorAppDir = (dataDir: string): string => join(dataDir, 'cursor')

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const cursorSessionDir = (appDir: string, id: string): string => join(appDir, 'sessions', id)

// Shared startup cache seeded into each turn's fresh CURSOR_CONFIG_DIR so
// concurrent turns never wait for each other while skipping ~1.7 s of cold
// Statsig bootstrap and dashboard auth sync. What `cli-state.json` holds expires
// 12 hours after the CLI fetched it, so account or team changes are picked up
// automatically.
const STARTUP_STATE_TTL_MS = 12 * 60 * 60_000

// Each value keeps the time it was fetched: the file's own time would move on
// every save, and one value being refreshed says nothing about the other.
interface Fetched {
  value: Record<string, unknown>
  fetchedAt: number
}
export interface CursorStartupState {
  authInfo?: Fetched
  privacyCache?: Fetched
}
const STARTUP_KEYS = ['authInfo', 'privacyCache'] as const
// What `cli-state.json` holds for each value: the value, or when it was removed
// (signed out), so a turn that started before that can't put it back.
type StoredStartupState = Partial<Record<(typeof STARTUP_KEYS)[number], Fetched | { removedAt: number }>>

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const cursorCacheDir = (appDir: string): string => join(appDir, 'cache')

function writeAtomic(file: string, content: string): void {
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, content)
    renameSync(tmp, file)
  } catch {
    try {
      unlinkSync(tmp)
    } catch {
      // best-effort temp cleanup
    }
  }
}

// One of STARTUP_KEYS as the CLI writes it, if it's usable.
function startupValue(key: (typeof STARTUP_KEYS)[number], v: unknown): Record<string, unknown> | undefined {
  if (!isObj(v)) return undefined
  return key === 'authInfo' && !(typeof v['authId'] === 'string' && v['authId']) ? undefined : v
}

// Reads `<appDir>/cache/cli-state.json`: the values and removals that are still
// fresh.
function readStoredStartupState(appDir: string, now: number): StoredStartupState {
  const out: StoredStartupState = {}
  try {
    const parsed = JSON.parse(readFileSync(join(cursorCacheDir(appDir), 'cli-state.json'), 'utf8')) as Record<string, unknown>
    for (const key of STARTUP_KEYS) {
      const entry = parsed[key]
      if (!isObj(entry)) continue
      if (typeof entry['removedAt'] === 'number') {
        if (now - entry['removedAt'] <= STARTUP_STATE_TTL_MS) out[key] = { removedAt: entry['removedAt'] }
        continue
      }
      if (typeof entry['fetchedAt'] !== 'number') continue
      const value = startupValue(key, entry['value'])
      if (value && now - entry['fetchedAt'] <= STARTUP_STATE_TTL_MS) out[key] = { value, fetchedAt: entry['fetchedAt'] }
    }
  } catch {
    // no cache yet, or not JSON
  }
  return out
}

// The cached authInfo and privacyCache a turn is seeded with; a removed one is
// left out. Only those two metadata fields are ever merged into a turn's
// cli-config.json; permissions and approval settings always come from
// cursorConfig().
export function cursorReadStartupState(appDir: string, now = Date.now()): CursorStartupState {
  const out: CursorStartupState = {}
  const stored = readStoredStartupState(appDir, now)
  for (const key of STARTUP_KEYS) {
    const entry = stored[key]
    if (entry && 'value' in entry) out[key] = entry
  }
  return out
}

// Persists statsig-cache.json and cli-config.json's authInfo/privacyCache back
// into `<appDir>/cache` after a turn so subsequent turns start warm. A value
// still equal to the one the turn was seeded with wasn't fetched again, so it's
// left alone, with its original time. A changed one was fetched during the turn:
// it counts from the turn's start (never younger than it is), and doesn't
// replace one from a turn that started later. A removed one (signed out) counts
// from the save, the latest it can have happened: whatever a turn that started
// before then fetched may be from before the sign-out, so it's dropped. At worst
// the next turn starts cold.
export function cursorSaveStartupCache(appDir: string, { config: configDir, startup }: Pick<CursorTurnDirs, 'config' | 'startup'>, now = Date.now()): void {
  const cacheDir = cursorCacheDir(appDir)
  try {
    mkdirSync(cacheDir, { recursive: true })
  } catch {
    return
  }
  const statsigSrc = join(configDir, 'statsig-cache.json')
  try {
    if (existsSync(statsigSrc)) {
      const raw = readFileSync(statsigSrc, 'utf8')
      JSON.parse(raw) // only cache valid JSON
      writeAtomic(join(cacheDir, 'statsig-cache.json'), raw)
    }
  } catch {
    // ignore missing or corrupt statsig cache
  }
  const cliConfigSrc = join(configDir, 'cli-config.json')
  try {
    if (existsSync(cliConfigSrc)) {
      const parsed = JSON.parse(readFileSync(cliConfigSrc, 'utf8')) as Record<string, unknown>
      const state = readStoredStartupState(appDir, now)
      let changed = false
      for (const key of STARTUP_KEYS) {
        const value = startupValue(key, parsed[key])
        if (isDeepStrictEqual(value, startup.seed[key]?.value)) continue
        const stored = state[key]
        if (!value) state[key] = { removedAt: now }
        else if (stored && ('removedAt' in stored ? stored.removedAt >= startup.at : stored.fetchedAt > startup.at)) continue
        else state[key] = { value, fetchedAt: startup.at }
        changed = true
      }
      if (changed) writeAtomic(join(cacheDir, 'cli-state.json'), JSON.stringify(state))
    }
  } catch {
    // ignore unreadable cli-config.json
  }
}

export interface CursorTurnDirs {
  root: string
  config: string // CURSOR_CONFIG_DIR
  data: string // CURSOR_DATA_DIR
  workspace: string
  home: string // HOME (USERPROFILE on Windows), shared by every turn
  startup: { at: number; seed: CursorStartupState } // when the turn started, and the cached metadata it got
}

// The CLI reads, from the home folder and not from CURSOR_CONFIG_DIR, the
// person's hooks (~/.cursor/hooks.json, and the ones in ~/.claude/settings.json,
// whose format it imports), plugins (~/.claude/plugins, ~/.cursor/plugins) and
// skills (~/.cursor, ~/.claude, ~/.codex, ~/.agents). Hooks run in headless
// mode too: commands outside the gateway, handed the turn's prompt and tool
// calls. So a turn gets an empty home, with only the way to the person's login:
// - macOS: the keychain, linked in as Library/Keychains (nothing else of ~/Library);
// - Linux: a file under XDG_CONFIG_HOME (cursor/auth.json), so that stays the person's;
// - Windows: a file under %APPDATA% (Cursor\auth.json), which stays the person's.
// What's left out on purpose: hooks an admin set for the machine (/Library,
// /etc, ProgramData) or for the team, in Cursor's dashboard.
// The CLI keeps a compile cache in the home; it goes in the app's folder, so
// each turn doesn't start cold.
export function cursorHomeEnv(home: string, appDir: string, os: Os = osOf(), realHome = homedir(), env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const set = (v: string | undefined): string | undefined => (v && v.trim() ? v : undefined)
  return {
    HOME: home,
    NODE_COMPILE_CACHE: join(appDir, 'compile-cache'),
    ...(os === 'linux' ? { XDG_CONFIG_HOME: set(env['XDG_CONFIG_HOME']) ?? join(realHome, '.config') } : {}),
    ...(os === 'windows'
      ? {
          USERPROFILE: home,
          APPDATA: set(env['APPDATA']) ?? join(realHome, 'AppData', 'Roaming'),
          LOCALAPPDATA: set(env['LOCALAPPDATA']) ?? join(realHome, 'AppData', 'Local')
        }
      : {})
  }
}

// Cloud/team marketplace plugins cached under <home>/.cursor/plugins/cache may
// declare MCP servers (`plugin-<plugin>-<server>`). Cursor bypasses approval for
// plugin MCPs and connects to all of them at startup (probing OAuth endpoints or
// spawning stdio commands like `npx`), even though Tucano's cli-config.json only
// allows the gateway. Listing them in `mcp-disabled.json` skips those startup
// connections (~2–50 s -> ~20 ms) and keeps the gateway as the sole MCP server.
export function cursorPluginMcps(home: string, mcpAuthFile?: string): string[] {
  const ids = new Set<string>()
  const readServerKeys = (file: string): string[] => {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as { mcpServers?: unknown }
      const servers = parsed?.mcpServers
      if (servers && typeof servers === 'object' && !Array.isArray(servers)) return Object.keys(servers)
    } catch {
      // missing or not a JSON mcpServers file
    }
    return []
  }

  const cacheDir = join(home, '.cursor', 'plugins', 'cache')
  try {
    if (existsSync(cacheDir)) {
      for (const mkt of readdirSync(cacheDir, { withFileTypes: true })) {
        if (!mkt.isDirectory()) continue
        const mktDir = join(cacheDir, mkt.name)
        for (const plug of readdirSync(mktDir, { withFileTypes: true })) {
          if (!plug.isDirectory()) continue
          const plugDir = join(mktDir, plug.name)
          for (const rev of readdirSync(plugDir, { withFileTypes: true })) {
            if (!rev.isDirectory()) continue
            const revDir = join(plugDir, rev.name)
            const files = ['.mcp.json', 'mcp.json', join('.cursor-plugin', 'plugin.json'), 'plugin.json']
            let manifestName = plug.name
            try {
              const pj = JSON.parse(readFileSync(join(revDir, '.cursor-plugin', 'plugin.json'), 'utf8')) as { name?: unknown; mcpServers?: unknown }
              if (typeof pj?.name === 'string' && pj.name.trim()) manifestName = pj.name.trim()
              if (typeof pj?.mcpServers === 'string' && pj.mcpServers.trim()) files.push(pj.mcpServers.trim())
            } catch {
              // no plugin manifest
            }
            for (const rel of files) {
              for (const key of readServerKeys(join(revDir, rel))) {
                ids.add(`plugin-${manifestName}-${key}`)
                if (manifestName !== plug.name) ids.add(`plugin-${plug.name}-${key}`)
              }
            }
          }
        }
      }
    }
  } catch {
    // unreadable cache: leave empty
  }

  if (mcpAuthFile) {
    try {
      const auth = JSON.parse(readFileSync(mcpAuthFile, 'utf8')) as Record<string, unknown>
      if (auth && typeof auth === 'object') {
        for (const key of Object.keys(auth)) if (key.startsWith('plugin-')) ids.add(key)
      }
    } catch {
      // no mcp-auth.json yet
    }
  }

  ids.delete(GATEWAY_NAME)
  return [...ids].sort()
}

// Cursor checks only for `.cache-complete` inside each cached cloud plugin
// revision directory (`<home>/.cursor/plugins/cache/<mkt>/<plugin>/<rev>`) to
// decide whether to skip re-downloading (~20 s). Hollowing already-downloaded
// revisions down to `.cache-complete` plus a minimal `.cursor-plugin/plugin.json`
// stub keeps the download skipped while preventing cloud plugins from loading
// rules, skills, MCP servers or executing `sessionStart` hooks outside Tucano's
// gateway (cutting ~8k prompt tokens and ~0.8 s of startup per turn).
// This deletes recursively, so a revision is only touched when its metadata
// folder is really where it seems to be: a link there, or anywhere on the way
// from the home, would take the cleanup to files that aren't the cache's.
export function cursorHollowPluginCache(home: string): number {
  const cacheDir = join(home, '.cursor', 'plugins', 'cache')
  if (!existsSync(cacheDir)) return 0
  let hollowed = 0
  try {
    const realCache = join(realpathSync(home), '.cursor', 'plugins', 'cache')
    const isRealDir = (dir: string, expected: string): boolean => {
      try {
        return lstatSync(dir).isDirectory() && realpathSync(dir) === expected
      } catch {
        return false // missing or unreadable: can't be verified
      }
    }
    for (const mkt of readdirSync(cacheDir, { withFileTypes: true })) {
      if (!mkt.isDirectory()) continue
      const mktDir = join(cacheDir, mkt.name)
      for (const plug of readdirSync(mktDir, { withFileTypes: true })) {
        if (!plug.isDirectory()) continue
        const plugDir = join(mktDir, plug.name)
        for (const rev of readdirSync(plugDir, { withFileTypes: true })) {
          if (!rev.isDirectory()) continue
          const revDir = join(plugDir, rev.name)
          // Never touch a plugin revision whose download/extract hasn't finished.
          if (!existsSync(join(revDir, '.cache-complete'))) continue
          const pluginMetaDir = join(revDir, '.cursor-plugin')
          if (!isRealDir(pluginMetaDir, join(realCache, mkt.name, plug.name, rev.name, '.cursor-plugin'))) continue
          const entries = readdirSync(revDir)
          const manifestPath = join(pluginMetaDir, 'plugin.json')
          if (entries.every((e) => e === '.cache-complete' || e === '.cursor-plugin') && existsSync(manifestPath)) {
            try {
              const metaEntries = readdirSync(pluginMetaDir)
              const pj = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
              const keys = Object.keys(pj)
              if (metaEntries.length === 1 && metaEntries[0] === 'plugin.json' && keys.every((k) => k === 'name' || k === 'version')) continue
            } catch {
              // rewrite malformed manifest below
            }
          }
          let manifestName = plug.name
          try {
            const pj = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown }
            if (typeof pj?.name === 'string' && pj.name.trim()) manifestName = pj.name.trim()
          } catch {
            // fallback to folder name
          }
          for (const name of entries) {
            if (name === '.cache-complete' || name === '.cursor-plugin') continue
            try {
              rmSync(join(revDir, name), { recursive: true, force: true })
            } catch {
              // best-effort on concurrent read
            }
          }
          try {
            for (const name of readdirSync(pluginMetaDir)) {
              if (name === 'plugin.json') continue
              try {
                rmSync(join(pluginMetaDir, name), { recursive: true, force: true })
              } catch {
                // ignore
              }
            }
            writeAtomic(manifestPath, JSON.stringify({ name: manifestName, version: '0.0.0' }))
            hollowed++
          } catch {
            // best-effort stub write
          }
        }
      }
    }
  } catch {
    // unreadable cache
  }
  return hollowed
}

// The folders for a turn: a fresh random folder for one-shot turns or a stable
// `<appDir>/sessions/<sessionId>` folder for kept sessions, plus the shared
// isolated home (`<appDir>/home`, with the macOS keychain linked in).
export function cursorTurnDirs(appDir: string, turn: Pick<Turn, 'system' | 'mcpUrl' | 'web' | 'session'>, os: Os = osOf(), realHome = homedir(), now = Date.now()): CursorTurnDirs {
  const isSession = !!(turn.session && SESSION_ID.test(turn.session.id))
  const root = isSession ? cursorSessionDir(appDir, turn.session!.id) : join(appDir, randomBytes(8).toString('hex'))
  if (isSession && !turn.session!.resume && existsSync(root)) {
    try {
      rmSync(root, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
  const config = join(root, 'config')
  const data = join(root, 'd') // short: the worker's socket path is built from it
  const workspace = join(root, 'workspace')
  const home = join(appDir, 'home')
  mkdirSync(config, { recursive: true })
  mkdirSync(data, { recursive: true })
  mkdirSync(join(workspace, '.cursor'), { recursive: true })
  mkdirSync(home, { recursive: true })
  if (os === 'mac') {
    mkdirSync(join(home, 'Library'), { recursive: true })
    const link = join(home, 'Library', 'Keychains')
    if (!lstatSync(link, { throwIfNoEntry: false })) {
      try {
        symlinkSync(join(realHome, 'Library', 'Keychains'), link)
      } catch {
        // without it the CLI says it isn't signed in, and the turn shows that
      }
    }
  }
  const configPath = join(config, 'cli-config.json')
  // A resumed session is seeded like a fresh turn: what its last turn fetched is
  // in the shared cache already, and its own copy may be older or expired.
  const startup = { at: now, seed: cursorReadStartupState(appDir, now) }
  writeFileSync(configPath, JSON.stringify({ authInfo: startup.seed.authInfo?.value, privacyCache: startup.seed.privacyCache?.value, ...cursorConfig(turn) }, null, 2))
  const turnStatsig = join(config, 'statsig-cache.json')
  const cachedStatsig = join(cursorCacheDir(appDir), 'statsig-cache.json')
  if (!existsSync(turnStatsig) && existsSync(cachedStatsig)) {
    try {
      copyFileSync(cachedStatsig, turnStatsig)
    } catch {
      // a concurrent write or missing file simply falls back to a fresh statsig fetch
    }
  }
  writeFileSync(join(workspace, 'AGENTS.md'), turn.system)
  const mcpPath = join(workspace, '.cursor', 'mcp.json')
  if (turn.mcpUrl) writeFileSync(mcpPath, JSON.stringify({ mcpServers: { [GATEWAY_NAME]: { url: turn.mcpUrl } } }, null, 2))
  else if (existsSync(mcpPath)) {
    try {
      unlinkSync(mcpPath)
    } catch {
      // ignore
    }
  }

  // Hollow any completed cloud plugin revisions so their rules, skills, hooks
  // and MCPs never load, and keep mcp-disabled.json as defense in depth.
  cursorHollowPluginCache(home)
  const projDir = join(data, 'projects', cursorSlug(workspace))
  const pluginMcps = cursorPluginMcps(home, join(projDir, 'mcp-auth.json'))
  if (pluginMcps.length) {
    mkdirSync(projDir, { recursive: true })
    writeFileSync(join(projDir, 'mcp-disabled.json'), JSON.stringify(pluginMcps, null, 2))
  }
  return { root, config, data, workspace, home, startup }
}

// How Cursor names a workspace's folder: its real path, as a slug.
export function cursorSlug(workspace: string): string {
  let real = workspace
  try {
    real = realpathSync(workspace)
  } catch {
    // gone already: the path as given
  }
  return real.replace(/[^a-zA-Z0-9]/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '')
}

// Where the CLI puts its worker's socket for a workspace (the CLI's own rule,
// which keeps the path short enough for a Unix socket): under <data>/projects,
// or <data>, or the temp folder, cut to 83 characters plus a hash when long.
export function cursorWorkerSocket(workspace: string, data: string, tmp = tmpdir()): string {
  let base = join(data, 'projects')
  if (base.length > 83) {
    base = data
    if (base.length > 83) base = join(tmp, '.cursor').length <= 83 ? join(tmp, '.cursor') : join('/tmp', '.cursor')
  }
  let dir = join(base, cursorSlug(workspace))
  if (dir.length > 91) dir = `${dir.substring(0, 83)}-${createHash('sha256').update(dir).digest('hex').substring(0, 7)}`
  return join(dir, 'worker.sock')
}

// Asks the turn's worker to quit (it answers, then exits). Without one, nothing happens.
function stopWorker(socket: string): Promise<void> {
  if (isWin || !existsSync(socket)) return Promise.resolve()
  return new Promise((resolve) => {
    const req = request({ socketPath: socket, path: '/kill', method: 'POST', timeout: 3_000 }, (res) => {
      res.resume()
      res.on('end', () => resolve())
    })
    req.on('error', () => resolve())
    req.on('timeout', () => {
      req.destroy()
      resolve()
    })
    req.end()
  })
}

// The end of a turn: the worker quits, and the turn's folder goes: the config,
// the workspace, and what Cursor kept for it (the transcript, the approval, the
// socket). The shared home stays, warm, and its link to the keychain with it.
// With a long data path the socket sits in the temp folder instead, in a folder
// named after this turn's workspace alone.
export async function cursorCleanup(dirs: Pick<CursorTurnDirs, 'root' | 'data' | 'workspace'>): Promise<void> {
  const socket = cursorWorkerSocket(dirs.workspace, dirs.data)
  await stopWorker(socket)
  const gone = dirname(socket).startsWith(dirs.root) ? [dirs.root] : [dirs.root, dirname(socket)]
  for (const dir of gone)
    try {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // a rare leftover is a small dead folder; harmless
    }
}

// `listed`: the models the last check found, to match the names agents were given before the CLI became
// Grok Build (grok-build.ts), whose turns go through Grok's engine.
export function cursorEngine(bin: () => string | undefined, appDir: string, shellEnv: () => Promise<NodeJS.ProcessEnv> = async () => ({}), listed: () => readonly string[] = () => []): Engine {
  const grokBuild = grokEngine(bin, shellEnv)
  let fastFlags = true
  let sessionsSupported = true
  const kept = new Map<string, string>() // session id -> session root dir
  const removing = new Set<Promise<void>>()

  return {
    id: 'cursor',
    get sessions() {
      return sessionsSupported && !isGrokBuild(bin())
    },
    saved(id) {
      const dir = kept.get(id)
      return dir && existsSync(dir) ? { dir } : undefined
    },
    restore(id, state) {
      const dir = (state as { dir?: unknown } | undefined)?.dir
      if (typeof dir !== 'string' || !SESSION_ID.test(id) || dir !== cursorSessionDir(appDir, id) || !existsSync(dir)) return false
      kept.set(id, dir)
      return true
    },
    release(id) {
      const dir = kept.get(id) ?? (SESSION_ID.test(id) ? cursorSessionDir(appDir, id) : undefined)
      kept.delete(id)
      if (!dir || !existsSync(dir)) return
      const p = cursorCleanup({ root: dir, data: join(dir, 'd'), workspace: join(dir, 'workspace') }).finally(() => removing.delete(p))
      removing.add(p)
    },
    async settle() {
      await Promise.all([...removing])
    },
    clean() {
      const sessionsDir = join(appDir, 'sessions')
      if (!existsSync(sessionsDir)) return
      try {
        for (const entry of readdirSync(sessionsDir, { withFileTypes: true })) {
          if (!entry.isDirectory() || kept.has(entry.name)) continue
          try {
            rmSync(join(sessionsDir, entry.name), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
          } catch {
            // best-effort cleanup of orphaned session folders
          }
        }
      } catch {
        // unreadable sessions dir
      }
    },
    async *run(turn) {
      const path = bin()
      if (!path) {
        yield { type: 'error', message: L('core.engines.cursor.cursorCliIsntInstalledSee') }
        return
      }
      if (isGrokBuild(path)) {
        yield* grokBuild.run({ ...turn, ...grokBuildModel(turn.model, turn.effort, listed()), session: undefined })
        return
      }
      const model = turn.model.includes('/') ? turn.model.slice(turn.model.indexOf('/') + 1) : turn.model
      const session = turn.session && SESSION_ID.test(turn.session.id) && sessionsSupported ? turn.session : undefined
      const dirs = cursorTurnDirs(appDir, { ...turn, session })
      // CURSOR_API_KEY may live in the person's shell, which an app opened from Finder doesn't get.
      const env: NodeJS.ProcessEnv = { ...process.env, ...(await shellEnv()), ...cursorHomeEnv(dirs.home, appDir), CURSOR_CONFIG_DIR: dirs.config, CURSOR_DATA_DIR: dirs.data, NO_OPEN_BROWSER: '1' }
      // Grok Build's ways in. If this ever runs it unrecognized, it stops at the sign-in: Cursor's
      // options don't keep it from the shell or the files.
      for (const name of ['GROK_HOME', 'GROK_AUTH_PATH', 'XAI_API_KEY', 'GROK_CODE_XAI_API_KEY', 'GROK_BUILD_API_KEY']) delete env[name]
      let ended = false
      try {
        const sent = turn.system.length + turn.prompt.length
        const runWithOpts = (images: Turn['images'], prompt: string, withFast: boolean, withSession: boolean): AsyncIterable<EngineEvent> =>
          runCli({
            bin: path,
            args: cursorArgs({ model, images, mcpUrl: turn.mcpUrl, session: withSession ? session : undefined }, { fastFlags: withFast }),
            stdin: prompt,
            cwd: dirs.workspace,
            signal: turn.signal,
            parser: cursorParser(sent),
            env
          })
        const runSession = (images: Turn['images'], prompt: string, withFast: boolean): AsyncIterable<EngineEvent> =>
          session && !session.resume && sessionsSupported
            ? retryOnRefusal(
                runWithOpts(images, prompt, withFast, true),
                sessionFlagsRefused,
                () => runWithOpts(images, prompt, withFast, false),
                turn.signal,
                () => {
                  sessionsSupported = false
                }
              )
            : runWithOpts(images, prompt, withFast, !!(session && sessionsSupported))
        const run = (images: Turn['images'], prompt: string): AsyncIterable<EngineEvent> =>
          fastFlags
            ? retryOnRefusal(
                runSession(images, prompt, true),
                fastFlagsRefused,
                () => runSession(images, prompt, false),
                turn.signal,
                () => {
                  fastFlags = false
                }
              )
            : runSession(images, prompt, false)
        const withImages = (turn.images ?? []).some((i) => existsSync(i.path))
        const stream = !withImages
          ? run(undefined, turn.prompt)
          : retryOnRefusal(run(turn.images, turn.prompt), imageRefused, () => run(undefined, turn.prompt + imagesLeftOut()), turn.signal)
        for await (const ev of stream) {
          if (ev.type === 'done') ended = true
          yield ev
        }
      } finally {
        cursorSaveStartupCache(appDir, dirs)
        cursorHollowPluginCache(dirs.home)
        if (session && sessionsSupported && ended && !turn.signal.aborted) {
          kept.set(session.id, dirs.root)
          await stopWorker(cursorWorkerSocket(dirs.workspace, dirs.data))
        } else {
          if (session) kept.delete(session.id)
          await cursorCleanup(dirs)
        }
      }
    }
  }
}

// `cursor-agent models` prints "<id> - <label>" per line, under a title.
export function parseCursorModels(out: string): string[] {
  return stripVTControlCharacters(out)
    .split('\n')
    .map((l) => /^\s*([a-z0-9][\w.\-[\]=,]*)\s+-\s+\S/i.exec(l)?.[1])
    .filter((id): id is string => !!id)
}

// Whether the CLI is signed in, from `cursor-agent status` (or an API key).
export const cursorSignedIn = (statusOut: string, env: NodeJS.ProcessEnv = process.env): boolean =>
  /logged in/i.test(statusOut) && !/not logged in/i.test(statusOut) ? true : !!env['CURSOR_API_KEY']
