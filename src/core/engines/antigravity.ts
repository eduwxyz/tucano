import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, sep } from 'node:path'
import { GATEWAY_NAME } from './claude'
import { lastLines, num, parseJson, retryOnRefusal, runCli, type Parser } from './cli'
import type { Engine, EngineEvent, Turn, Usage } from './types'
import { osOf } from '../platform'
import type { Os } from '../../shared/types'
import { L } from '../../shared/lang'
import { wholeText } from '../../shared/whole-characters'

// Antigravity CLI (`agy`), Google's agent CLI. In print mode with stream-json in and out
// (`--input-format stream-json --output-format stream-json`) it reads the user turn as one
// JSON line on stdin, prints one JSON event per line and exits.
//
// It reads everything from the home folder: its settings (~/.gemini/antigravity-cli/
// settings.json), its MCP servers (~/.gemini/config/mcp_config.json), the person's global
// rules, skills, plugins and hooks. So each turn runs with a home of its own (HOME), in a
// folder of its own, with:
// - settings whose permissions deny Antigravity's own shell, file reads and writes, page
//   reads and browser, and allow the gateway's tools (and page reads, with the web). A
//   denied tool comes back to the model as an error and the turn goes on. Explicit rules,
//   not `toolPermission: strict`: under strict the first tool it can't run ends the turn
//   with no reply. No --dangerously-skip-permissions: that approves everything.
// - the gateway as the only MCP server;
// - the agent's instructions as the workspace's GEMINI.md, which the CLI reads as rules;
// - on macOS, the person's keychain linked in, where the CLI keeps its login (nothing else
//   of ~/Library). Checked with agy 1.5.3: a home with only that is signed in.
//   With another account (Settings › Accounts), no keychain: that account's own home, where agy
//   signed in with no keychain to reach and so kept the login in a file
//   (.gemini/antigravity-cli/antigravity-oauth-token), has that file linked in instead. Checked
//   with agy 1.5.9: a home with only that link runs a turn, and the person's keychain login is
//   untouched.
// The workspace is the turn's own folder, not the agent's: Antigravity walks up from it
// for GEMINI.md, AGENTS.md and .agents/ (skills, hooks, plugins), and none of the person's
// may come in. The turn's folder goes when it ends.
//
// What the rules don't reach: `search_web` has no permission of its own and stays on (it
// shows as a web search, so what it brings in counts as outside content), and the CLI's
// own `schedule`, subagents and messages live only inside the run, under the same rules.
//
// Reading a page isn't the CLI's: the `init` event lists `read_url_content`, but no model is
// handed it. Checked with agy 1.5.25 on Gemini 4 Neon, Carbon and Hydrogen and on Claude
// Sonnet 5.5, with these rules and with none: asked for its tools, each names `search_web`
// and no page read, and asked to call `read_url_content` says it isn't declared (the run
// recorded with 1.5.3, in test/fixtures, has the same tools). So with the web the agent
// reads a page with the app's own read_web_page, through the gateway (core/runs.ts). The
// `read_url` rule and the step for `read_url_content` stay for a CLI that does hand it over.
//
// A tool's answer over 10 KiB doesn't reach the model either: the CLI keeps it in a file of
// the turn's home ("The output was large and was saved to: file://…/brain/<id>/
// .system_generated/steps/<n>/output.txt") and hands over that line alone, and the rules
// deny the file read. Measured with agy 1.5.25, a gateway tool answering plain and accented
// text: 10,240 bytes of UTF-8 arrive whole, 10,300 don't. A page is read in parts under it.

// stream-json events (agy 1.5.3, and the docs at antigravity.google/docs/cli/headless):
// init {init:{model, cwd, tools, permission_mode}}; step_update {step_update:{step_index,
// state: ACTIVE|DONE|ERROR, step_type: user_input|agent_response|tool|checkpoint,
// text_delta?, usage?, tool_name?, tool_info?:{name, parameters, output?, error?}}};
// result {result:{status: SUCCESS|ERROR|CANCELED|…, response, error?, usage:{input_tokens,
// output_tokens, thinking_tokens, cache_read_tokens, total_tokens}}} — the terminal event.
// input_tokens counts the cache reads in (total = input + output) in agy 1.5.3; some runs since report
// more cache reads than input, so those came apart from it and are added in (usageOf).

const WEB_TOOLS: Record<string, 'search' | 'fetch'> = { search_web: 'search', read_url_content: 'fetch' }

// The most a tool may answer for the model to get it, in bytes of UTF-8 (see above).
export const ANTIGRAVITY_TOOL_OUTPUT = 10_240

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {})

function usageOf(u: Raw): Usage {
  const input = num(u['input_tokens'])
  const cached = num(u['cache_read_tokens'])
  return { inputTokens: cached > input ? input + cached : input, cacheReadTokens: cached, outputTokens: num(u['output_tokens']) + num(u['thinking_tokens']) }
}

export const antigravityEmptyResponse = (message: string): boolean => message === L('core.engines.antigravity.antigravityEndedWithoutA', { status: 'SUCCESS', hasStatus: true })

export function antigravityParser(): Parser {
  let text = ''
  let lastStep = -1 // the agent_response step the text came from
  let sent = 0 // tokens of the model calls so far, for the running total
  let cached = 0
  let finished = false
  let acted = false // a tool ran: the turn may have done things, so an empty answer is not run again

  return {
    line(line) {
      const ev = parseJson(line)
      if (!ev) return []
      const out: EngineEvent[] = []
      if (ev['event'] === 'step_update') {
        const step = obj(ev['step_update'])
        const index = num(step['step_index'])
        if (step['step_type'] === 'agent_response') {
          const delta = typeof step['text_delta'] === 'string' ? step['text_delta'] : ''
          if (delta) {
            // Text around tool calls comes in separate steps; keep them as paragraphs.
            const sep = text && index !== lastStep ? '\n\n' : ''
            lastStep = index
            text += sep + delta
            out.push({ type: 'text', delta: sep + delta })
          }
          if (step['state'] === 'DONE' && step['usage']) {
            const u = usageOf(obj(step['usage']))
            sent += u.inputTokens + u.outputTokens
            cached += u.cacheReadTokens
            out.push({ type: 'progress', tokens: sent, cacheRead: cached })
          }
        } else if (step['step_type'] === 'tool' && step['state'] === 'DONE') {
          acted = true
          // A web search or page read shows once it ran: a denied one ends in ERROR.
          const action = WEB_TOOLS[String(step['tool_name'])]
          if (action) {
            const p = obj(obj(step['tool_info'])['parameters'])
            const detail = action === 'search' ? (p['query'] ?? p['Query']) : (p['Url'] ?? p['url'] ?? p['URL'])
            out.push({ type: 'web', action, detail: typeof detail === 'string' ? detail : '' })
          }
        }
      } else if (ev['event'] === 'result') {
        finished = true
        const r = obj(ev['result'])
        const status = String(r['status'] ?? '').toUpperCase()
        if (status !== 'SUCCESS') {
          const why = typeof r['error'] === 'string' && r['error'] ? r['error'] : ''
          out.push({ type: 'error', message: why || L('core.engines.antigravity.antigravityEndedWithoutA', { status, hasStatus: !!status }) })
          return out
        }
        // In headless mode (agy 1.5.30 through 1.6.6), an unmatched tool permission auto-denies and aborts the turn
        // with status: SUCCESS, response: "", and denied_actions set — never treat that as a finished reply.
        const denied = Array.isArray(r['denied_actions'])
          ? r['denied_actions']
              .map((d) => obj(d))
              .map((d) => (typeof d['action'] === 'string' && d['action']) || (typeof d['display_name'] === 'string' && d['display_name']) || '')
              .filter(Boolean)
          : []
        if (denied.length > 0) {
          out.push({ type: 'error', message: L('core.engines.antigravity.antigravityStoppedOnDenied', { actions: denied.join(', ') }) })
          return out
        }
        if (!text && typeof r['response'] === 'string') text = r['response']
        // Nothing said and nothing done: an empty run, worth one more try (the engine retries on this message).
        // After a tool ran, running the turn again could do it twice; it ends as it is.
        if (!text.trim() && !acted) {
          out.push({ type: 'error', message: L('core.engines.antigravity.antigravityEndedWithoutA', { status: 'SUCCESS', hasStatus: true }) })
          return out
        }
        out.push({ type: 'done', text, usage: usageOf(obj(r['usage'])) })
      }
      return out
    },
    end(code, stderr) {
      if (finished) return []
      const detail = lastLines(stderr)
      const signIn = /sign in|authentication required/i.test(stderr)
      return [
        {
          type: 'error',
          message: signIn
            ? L('core.engines.antigravity.antigravityIsntSignedInOpen')
            : L('core.engines.antigravity.antigravityExitedWithout', { code, hasCode: code != null }) + (detail ? `\n${detail}` : '')
        }
      ]
    }
  }
}

// Print mode, stream-json both ways (a prompt piped as plain text isn't taken as the
// turn), the model named, and slash commands off: a prompt that starts with "/" is the
// person's text, not a command to the CLI.
export function antigravityArgs(model: string): string[] {
  return ['--output-format', 'stream-json', '--input-format', 'stream-json', '--disable-slash-commands', '--model', model]
}

// The user turn, as the one stdin line stream-json takes. Text only: the CLI takes no images.
export const antigravityInput = (prompt: string): string => `${JSON.stringify({ event: 'user', message: { content: prompt } }, wholeText)}\n`

// The CLI cuts a rules file at 24,000 bytes, and the agent can't read the rest (its file
// reads are denied). Longer instructions go at the top of the prompt instead.
export const RULES_MAX = 24_000

export function antigravityPrompt(turn: Pick<Turn, 'system' | 'prompt' | 'images' | 'mcpUrl'>): string {
  const inRules = Buffer.byteLength(turn.system, 'utf8') <= RULES_MAX
  const head = inRules || !turn.system ? '' : `<instructions>\n${turn.system}\n</instructions>\n\n`
  const images = (turn.images ?? []).some((i) => existsSync(i.path)) ? (turn.mcpUrl ? imagesByTool() : imagesLeftOut()) : ''
  return head + turn.prompt + images
}

// The CLI takes no image in the prompt, but it does pass on an image a tool returns: the gateway's view_image
// (core/runs.ts) shows the attached one, and the model sees it (checked with gemini-4-argon on agy 1.5.9).
const imagesByTool = (): string =>
  L('core.engines.antigravity.noteFromTucanoAttachedImages')

// Without the gateway (no tools), there's no way to show it.
const imagesLeftOut = (): string =>
  L('core.engines.antigravity.noteFromTucanoTheImagesAttached')

// What a turn may do: the gateway's tools, run without asking (the gateway decides), and
// the CLI's page reads only with the web (where it has them: see above). Deny wins over
// allow in Antigravity.
//
// When `home` is given (every real turn), agy offloads images returned by `view_image` (and
// large tool outputs) into the turn's brain folder and tells the model to `read_file` them; the
// model also reads an MCP tool's schema from the CLI folder before calling it. The brain was
// `<home>/.gemini/antigravity/brain` up to agy 1.5.25; 1.5.29 keeps it, and the schemas, in
// `<home>/.gemini/antigravity-cli/{brain,mcp}`. Pinning `agentMode: ''` + `toolPermission: 'request-review'`
// + `allowNonWorkspaceAccess: false` keeps every other `read_file` soft-denied in headless mode while
// allowing only those folders. Deny wins over allow, so the CLI folder itself can't be denied: only
// the login in it is, with the turn home's CLI config and Keychains symlink. Checked with agy 1.5.29.
const permPath = (p: string): string => p.replace(/\\/g, '/')

// Existing siblings along the ancestor chain from the turn's home up to the filesystem root,
// excluding the turn's workspace and symlinks that resolve to an ancestor of the turn's home
// (such as /var -> /private/var on macOS). Because agy matches read_file(<path>) by literal
// prefix and deny beats allow, explicit deny rules on outside paths turn accidental built-in
// read_file calls into normal tool errors so the model can recover instead of hitting headless
// Ask and aborting the turn. Checked with agy 1.5.30 and 1.6.6.
export function outsideTurnPaths(home: string): string[] {
  let realHome: string
  try {
    realHome = realpathSync(home)
  } catch {
    return []
  }
  const turnRoot = dirname(realHome)
  const paths: string[] = []
  let cur = realHome
  for (;;) {
    const parent = dirname(cur)
    if (parent === cur) break
    const keep = basename(cur)
    let entries: string[]
    try {
      entries = readdirSync(parent).sort()
    } catch {
      entries = []
    }
    for (const name of entries) {
      if (name === keep) continue
      if (parent === turnRoot && name === 'workspace') continue
      const full = join(parent, name)
      try {
        const target = realpathSync(full)
        const prefix = target.endsWith(sep) ? target : target + sep
        if (realHome === target || realHome.startsWith(prefix)) continue
      } catch {
        // Broken symlink or unreadable entry: still safe to deny by its path.
      }
      paths.push(full)
    }
    cur = parent
  }
  return paths
}

export function antigravitySettings(turn: Pick<Turn, 'mcpUrl' | 'web'>, home?: string, extraReadDeny: readonly string[] = []): Record<string, unknown> {
  const tokenDenies = home ? ANTIGRAVITY_TOKENS.map((rel) => `read_file(${permPath(join(home, rel))})`) : []
  const readable = home ? [join(home, '.gemini', 'antigravity', 'brain'), join(home, '.gemini', 'antigravity-cli', 'brain'), join(home, '.gemini', 'antigravity-cli', 'mcp')].map(permPath) : []
  const config = home ? permPath(join(home, '.gemini', 'config')) : undefined
  const library = home ? permPath(join(home, 'Library')) : undefined
  return {
    agentMode: '',
    toolPermission: 'request-review',
    allowNonWorkspaceAccess: false,
    permissions: {
      allow: [
        ...(turn.mcpUrl ? [`mcp(${GATEWAY_NAME}/*)`] : []),
        ...(turn.web ? ['read_url(*)'] : []),
        ...readable.map((p) => `read_file(${p})`)
      ],
      deny: [
        'command(*)',
        'unsandboxed(*)',
        ...(home
          ? [...tokenDenies, `read_file(${config})`, `read_file(${library})`, ...extraReadDeny.map((p) => `read_file(${permPath(p)})`)]
          : ['read_file(*)']),
        'write_file(*)',
        'execute_url(*)',
        ...(turn.web ? [] : ['read_url(*)'])
      ]
    },
    showTips: false,
    showFeedbackSurvey: false,
    notifications: false
  }
}

// Where the app keeps the Antigravity turns, in its data folder.
export const antigravityAppDir = (dataDir: string): string => join(dataDir, 'antigravity')

export interface AntigravityTurnDirs {
  root: string
  home: string // HOME (and USERPROFILE on Windows)
  workspace: string // the CLI's working folder
}

// Where agy keeps its login in a home it can't reach a keychain from.
// agy up to 1.5.29 wrote `antigravity-oauth-token`; 1.5.30 switched fresh logins
// to `antigravity-oauth-token-unified` (beside `antigravity-oauth-token-unified-session`).
export const ANTIGRAVITY_TOKENS = [
  join('.gemini', 'antigravity-cli', 'antigravity-oauth-token'),
  join('.gemini', 'antigravity-cli', 'antigravity-oauth-token-unified'),
  join('.gemini', 'antigravity-cli', 'antigravity-oauth-token-unified-session')
] as const

function linkAntigravityTokens(fromHome: string, toHome: string): void {
  for (const rel of ANTIGRAVITY_TOKENS) {
    const src = join(fromHome, rel)
    if (!existsSync(src)) continue
    try {
      symlinkSync(src, join(toHome, rel))
    } catch {
      // without it the CLI says it isn't signed in, and the turn shows that
    }
  }
}

// A folder for one turn: a home with the settings, the gateway and the way to the
// person's login (or to the account's, `turn.account`: its home), and a workspace with the
// agent's instructions.
export function antigravityTurnDirs(appDir: string, turn: Pick<Turn, 'system' | 'mcpUrl' | 'web' | 'account'>, os: Os = osOf(), realHome = homedir()): AntigravityTurnDirs {
  const root = join(appDir, randomBytes(8).toString('hex'))
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  const cli = join(home, '.gemini', 'antigravity-cli')
  const config = join(home, '.gemini', 'config')
  mkdirSync(cli, { recursive: true })
  mkdirSync(config, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  if (turn.account) {
    // The account's login, a file; no keychain, or agy would use the person's own login there.
    linkAntigravityTokens(turn.account, home)
  } else if (os === 'mac') {
    mkdirSync(join(home, 'Library'), { recursive: true })
    try {
      symlinkSync(join(realHome, 'Library', 'Keychains'), join(home, 'Library', 'Keychains'))
    } catch {
      // without it the CLI says it isn't signed in, and the turn shows that
    }
  } else {
    // Linux with no Secret Service (a server, a container): agy kept the person's login in a file
    // of their home, which a turn's own home doesn't have. Checked with agy 1.5.22/1.5.30 on servers.
    linkAntigravityTokens(realHome, home)
  }
  writeFileSync(join(cli, 'settings.json'), JSON.stringify(antigravitySettings(turn, home, outsideTurnPaths(home)), null, 2))
  writeFileSync(join(config, 'mcp_config.json'), JSON.stringify({ mcpServers: turn.mcpUrl ? { [GATEWAY_NAME]: { url: turn.mcpUrl } } : {} }, null, 2))
  if (turn.system && Buffer.byteLength(turn.system, 'utf8') <= RULES_MAX) writeFileSync(join(workspace, 'GEMINI.md'), turn.system)
  return { root, home, workspace }
}

// The home of a turn. On Linux and Windows the login lives in the system's own store
// (Secret Service, Credential Manager), which doesn't follow HOME; the folders for app
// data stay the person's, as for Cursor.
export function antigravityHomeEnv(home: string, os: Os = osOf(), realHome = homedir(), env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const set = (v: string | undefined): string | undefined => (v && v.trim() ? v : undefined)
  return {
    HOME: home,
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

// Model ids the app kept from the Gemini CLI, and the Antigravity one each became.
const LEGACY: Record<string, string> = {
  'gemini-2.5-flash': 'gemini-3.8-flash-medium',
  'gemini-2.5-flash-lite': 'gemini-3.8-flash-low',
  'gemini-2.5-pro': 'gemini-4-argon-medium',
  'gemini-3.8-flash': 'gemini-3.8-flash-medium',
  'gemini-3.5-flash-lite': 'gemini-3.8-flash-low',
  'gemini-3-flash-preview': 'gemini-3.8-flash-medium',
  'gemini-3.1-pro-preview': 'gemini-4-argon-medium'
}

// The id the CLI takes, from the app's "antigravity/<id>" (or an old "gemini/<id>").
export function antigravityModel(model: string): string {
  const id = model.includes('/') ? model.slice(model.indexOf('/') + 1) : model
  return LEGACY[id] ?? id
}

// `agy models` prints "<id>\t<label>" per line, after a "Fetching…" line; signed out, an error.
export function parseAntigravityModels(out: string): string[] {
  return out
    .split(/\r?\n/)
    .map((l) => /^([a-z0-9][a-z0-9.-]*)\t\S/i.exec(l)?.[1])
    .filter((id): id is string => !!id)
    .map((id) => `antigravity/${id}`)
}

export function antigravityEngine(bin: () => string | undefined, appDir: string, shellEnv: () => Promise<NodeJS.ProcessEnv> = async () => ({})): Engine {
  return {
    id: 'antigravity',
    async *run(turn) {
      const path = bin()
      if (!path) {
        yield { type: 'error', message: L('core.engines.antigravity.antigravityCliIsntInstalled') }
        return
      }
      const dirs = antigravityTurnDirs(appDir, turn)
      // A key or proxy may live in the person's shell, which an app opened from Finder doesn't get.
      const env: NodeJS.ProcessEnv = { ...process.env, ...(await shellEnv()), ...antigravityHomeEnv(dirs.home) }
      try {
        const run = (): AsyncIterable<EngineEvent> =>
          runCli({ bin: path, args: antigravityArgs(antigravityModel(turn.model)), stdin: antigravityInput(antigravityPrompt(turn)), cwd: dirs.workspace, signal: turn.signal, parser: antigravityParser(), env })
        yield* retryOnRefusal(run(), antigravityEmptyResponse, run, turn.signal)
      } finally {
        // The keychain is a link: only the link goes.
        try {
          rmSync(dirs.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        } catch {
          // a rare leftover is a small dead folder; harmless
        }
      }
    }
  }
}
