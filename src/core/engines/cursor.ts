import { createHash, randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { GATEWAY_NAME } from './claude'
import { lastLines, num, parseJson, retryOnRefusal, runCli, type Parser } from './cli'
import type { Engine, EngineEvent, Turn, Usage } from './types'
import { isWin, osOf } from '../platform'
import type { Os } from '../../shared/types'
import { L } from '../../shared/lang'

// Cursor's agent CLI (`cursor-agent`, also installed as `agent`). In headless
// mode (`-p --output-format stream-json`) it prints one JSON event per line and
// exits. Isolation and warm caches are split across:
// - a shared isolated home (`<appDir>/home`, see cursorHomeEnv): keeps out the
//   person's hooks (~/.cursor/hooks.json, ~/.claude/settings.json), plugins,
//   skills and ~/.cursor/mcp.json while keeping Cursor's own downloaded cloud
//   plugin cache across turns (a fresh home re-downloads them on every turn,
//   costing ~20 s). The login stays the person's (keychain / XDG / APPDATA).
// - a per-agent folder (`<appDir>/agents/<key>`, or a per-turn folder when
//   there is no agentKey, e.g. the router) with:
//   - config dir (CURSOR_CONFIG_DIR) whose cli-config.json denies Cursor's own
//     file reads, writes and shell and allows only the gateway's tools (and the
//     web, when the agent has it), while preserving Cursor's own `authInfo` and
//     `privacyCache` so `statsig-cache.json` stays warm across turns;
//   - data dir (CURSOR_DATA_DIR) keeping per-workspace state and disabling any
//     cached cloud plugin MCP servers in `mcp-disabled.json` (the gateway is the
//     only MCP server an agent is allowed to call);
//   - workspace with the agent's instructions (AGENTS.md) and the gateway as
//     the only project MCP server (.cursor/mcp.json).
// Because the isolated home never exposes ~/.cursor/mcp.json, the project's
// `.cursor/mcp.json` contains only the gateway, so `--approve-mcps` approves it
// directly without spawning a separate `cursor-agent mcp enable` process. Each
// run leaves a worker process behind (it would quit after 5 idle minutes); the
// turn tells it to quit when it ends.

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
        const usage: Usage = told
          ? { inputTokens: num(u['inputTokens']) + cacheRead + num(u['cacheWriteTokens']), cacheReadTokens: cacheRead, outputTokens: num(u['outputTokens']) }
          : estimate()
        out.push({ type: 'done', text, usage })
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
export function cursorArgs(turn: Pick<Turn, 'model' | 'images' | 'mcpUrl'>): string[] {
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--stream-partial-output',
    '--trust',
    ...(turn.mcpUrl ? ['--approve-mcps'] : []),
    '--model',
    turn.model,
    ...(turn.images ?? []).filter((i) => existsSync(i.path)).flatMap((i) => ['--image', i.path])
  ]
}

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

export interface CursorTurnDirs {
  root: string
  config: string // CURSOR_CONFIG_DIR
  data: string // CURSOR_DATA_DIR
  workspace: string
  home: string // HOME (USERPROFILE on Windows)
  ephemeral: boolean // true when no agentKey (e.g. router): root is removed after the turn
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

// Preserve only Cursor's own non-security cache entries (authInfo, privacyCache)
// from an existing cli-config.json so `statsig-cache.json` stays valid across
// turns (~1.5 s -> ~15 ms). Tucano's permissions and approvalMode always win.
function mergeCursorConfig(configFile: string, turn: Pick<Turn, 'mcpUrl' | 'web'>): Record<string, unknown> {
  let cached: Record<string, unknown> = {}
  try {
    const prev = JSON.parse(readFileSync(configFile, 'utf8')) as Record<string, unknown>
    if (prev && typeof prev === 'object') {
      if (prev['authInfo'] !== undefined) cached['authInfo'] = prev['authInfo']
      if (prev['privacyCache'] !== undefined) cached['privacyCache'] = prev['privacyCache']
    }
  } catch {
    // first turn or unreadable: start fresh
  }
  return { ...cached, ...cursorConfig(turn) }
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

// The folders for a turn:
// - a shared isolated home (`<appDir>/home`, with the macOS keychain linked in),
//   kept across turns so Cursor's downloaded cloud plugin cache stays warm;
// - a stable per-agent root (`<appDir>/agents/<key>`) when `agentKey` is given,
//   or a fresh ephemeral folder when absent (e.g. the router).
export function cursorTurnDirs(appDir: string, turn: Pick<Turn, 'system' | 'mcpUrl' | 'web' | 'agentKey'>, os: Os = osOf(), realHome = homedir()): CursorTurnDirs {
  const safeKey = turn.agentKey ? turn.agentKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'agent' : undefined
  const ephemeral = !safeKey
  const root = safeKey ? join(appDir, 'agents', safeKey) : join(appDir, randomBytes(8).toString('hex'))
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
  const configFile = join(config, 'cli-config.json')
  writeFileSync(configFile, JSON.stringify(mergeCursorConfig(configFile, turn), null, 2))
  writeFileSync(join(workspace, 'AGENTS.md'), turn.system)
  const mcpFile = join(workspace, '.cursor', 'mcp.json')
  if (turn.mcpUrl) writeFileSync(mcpFile, JSON.stringify({ mcpServers: { [GATEWAY_NAME]: { url: turn.mcpUrl } } }, null, 2))
  else rmSync(mcpFile, { force: true })

  // Disable any cached cloud plugin MCP servers for this workspace so only the
  // gateway connects during startup.
  const projDir = join(data, 'projects', cursorSlug(workspace))
  const pluginMcps = cursorPluginMcps(home, join(projDir, 'mcp-auth.json'))
  if (pluginMcps.length) {
    mkdirSync(projDir, { recursive: true })
    writeFileSync(join(projDir, 'mcp-disabled.json'), JSON.stringify(pluginMcps, null, 2))
  }
  return { root, config, data, workspace, home, ephemeral }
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

// The end of a turn: the worker always quits so no background process leaks.
// For an ephemeral turn (no agentKey, e.g. the router), its folder goes (the
// shared isolated home stays warm, and the keychain symlink is untouched). For
// a persistent agent folder, old chat stores and transcripts are pruned while
// warm caches (cli-config authInfo, statsig-cache, mcp-disabled) stay on disk.
export async function cursorCleanup(dirs: CursorTurnDirs): Promise<void> {
  const socket = cursorWorkerSocket(dirs.workspace, dirs.data)
  await stopWorker(socket)
  const gone = dirs.ephemeral
    ? dirname(socket).startsWith(dirs.root)
      ? [dirs.root]
      : [dirs.root, dirname(socket)]
    : [join(dirs.config, 'chats'), join(dirs.data, 'projects', cursorSlug(dirs.workspace), 'agent-transcripts'), ...(dirname(socket).startsWith(dirs.root) ? [] : [dirname(socket)])]
  for (const dir of gone)
    try {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // a rare leftover is a small dead folder; harmless
    }
}

export function cursorEngine(bin: () => string | undefined, appDir: string, shellEnv: () => Promise<NodeJS.ProcessEnv> = async () => ({})): Engine {
  return {
    id: 'cursor',
    keepsMcp: true,
    async *run(turn) {
      const path = bin()
      if (!path) {
        yield { type: 'error', message: L('core.engines.cursor.cursorCliIsntInstalledSee') }
        return
      }
      const model = turn.model.includes('/') ? turn.model.slice(turn.model.indexOf('/') + 1) : turn.model
      const dirs = cursorTurnDirs(appDir, turn)
      // CURSOR_API_KEY may live in the person's shell, which an app opened from Finder doesn't get.
      const env: NodeJS.ProcessEnv = { ...process.env, ...(await shellEnv()), ...cursorHomeEnv(dirs.home, appDir), CURSOR_CONFIG_DIR: dirs.config, CURSOR_DATA_DIR: dirs.data, NO_OPEN_BROWSER: '1' }
      try {
        const sent = turn.system.length + turn.prompt.length
        const run = (images: Turn['images'], prompt: string): AsyncIterable<EngineEvent> =>
          runCli({ bin: path, args: cursorArgs({ model, images, mcpUrl: turn.mcpUrl }), stdin: prompt, cwd: dirs.workspace, signal: turn.signal, parser: cursorParser(sent), env })
        const withImages = (turn.images ?? []).some((i) => existsSync(i.path))
        if (!withImages) {
          yield* run(undefined, turn.prompt)
          return
        }
        // With images, a refusal of --image (it comes before anything else) runs
        // the turn again without them, and the agent is told why.
        yield* retryOnRefusal(run(turn.images, turn.prompt), imageRefused, () => run(undefined, turn.prompt + imagesLeftOut()), turn.signal)
      } finally {
        await cursorCleanup(dirs)
      }
    }
  }
}

// `cursor-agent models` prints "<id> - <label>" per line, under a title.
export function parseCursorModels(out: string): string[] {
  return out
    .split('\n')
    .map((l) => /^\s*([a-z0-9][\w.\-[\]=,]*)\s+-\s+\S/i.exec(l)?.[1])
    .filter((id): id is string => !!id)
}

// Whether the CLI is signed in, from `cursor-agent status` (or an API key).
export const cursorSignedIn = (statusOut: string, env: NodeJS.ProcessEnv = process.env): boolean =>
  /logged in/i.test(statusOut) && !/not logged in/i.test(statusOut) ? true : !!env['CURSOR_API_KEY']
