import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { GATEWAY_NAME } from './claude'
import { lastLines, num, parseJson, runCli, type Parser } from './cli'
import type { Engine, EngineEvent, Turn, Usage } from './types'
import type { Effort } from '../../shared/types'
import { L } from '../../shared/lang'

// DeepSeek Harness, the `dsh` CLI (@deepseek-ai/dsh), on the DeepSeek API. A turn is its
// headless profile, one shot: `dsh --profile headless --patch <turn.yml> --json -`, the prompt
// on stdin, one JSON event per line on stdout. dsh is a tree of plugins ("rows") put together
// from patch layers; the turn's own layer (dshPatch) comes last and wins:
// - every tool of its own is off (shell, files, subagents, skills, goals, workflows, todos, MCP
//   resources), and the web ones stay only with the web. The gateway is the only MCP server.
// - the agent's instructions are the persona, the model and effort the default selection.
// - its own sessions and storage go to the turn's folder; nothing is uploaded (the session log
//   it sends DeepSeek by default is off, and so is telemetry), and no extra model call names the
//   session.
// Each turn runs with a DSH_HOME of its own: none of the person's AGENTS.md, profiles, patches,
// settings, skills or sessions loads. The key stays the person's: their credential store
// (~/.dsh/.credentials.yaml, what `dsh web` writes) is read where it is, their ~/.dsh/.env is
// copied in, and DEEPSEEK_API_KEY in the environment works as dsh's own fallback.

// --json (dsh 0.3): session {sessionId, cwd} first; status {phase: turn_start | step_start |
// step_end (with usage, when every attempt reported it) | turn_end (with reason)}; thinking
// {text} and text {text}, each a whole block of a committed model message (not per token);
// tool_call {callId, tool, input}; tool_result {callId, status: completed | error, result};
// last final {sessionId, reason: {kind: completed | aborted | error, error?: {message, code}} |
// null, text}. A failure outside a turn is error {message}, with no final. Usage per step:
// {inputTokens (without the cache), outputTokens, cacheReadTokens?, cacheWriteTokens?}.

export const DSH_MODELS = ['deepseek-flash', 'deepseek-v4-pro'] // the CLI's own catalog (dsh-llm-deepseek)
export const DSH_PROVIDER = 'deepseek-official' // the API-key route (dsh-llm-deepseek-api-key)

const charsToTokens = (chars: number): number => Math.ceil(chars / 4)

// DeepSeek takes off, low, high or max.
export const dshEffort = (effort: Effort): 'low' | 'high' | 'max' => (effort === 'low' ? 'low' : effort === 'xhigh' ? 'max' : 'high')

// A model as the app keeps it ("dsh:deepseek-flash" when it went by name), as the CLI takes it.
export const dshModel = (model: string): string => (model.startsWith('dsh:') ? model.slice(4) : model)

export function dshParser(sent = 0): Parser {
  let text = ''
  let finished = false
  let steps = 0
  let input = 0
  let cacheRead = 0
  let output = 0
  let context: number | undefined
  const webByCall = new Map<string, { action: 'search' | 'fetch'; detail: string }>()

  // Text around tool calls comes in separate messages; keep them as paragraphs.
  const say = (delta: string): EngineEvent => {
    const sep = text ? '\n\n' : ''
    text += sep + delta
    return { type: 'text', delta: sep + delta }
  }

  const failed = (message: string): EngineEvent[] => {
    finished = true
    return [{ type: 'error', message }]
  }

  return {
    line(line) {
      const ev = parseJson(line)
      if (!ev || finished) return []
      switch (ev['type']) {
        case 'text':
          return typeof ev['text'] === 'string' && ev['text'] ? [say(ev['text'])] : []
        case 'thinking':
          return typeof ev['text'] === 'string' && ev['text'] ? [{ type: 'thinking', delta: ev['text'] }] : []
        case 'tool_call': {
          const found = webCall(ev)
          if (found) webByCall.set(String(ev['callId']), found)
          return []
        }
        case 'tool_result': {
          const found = webByCall.get(String(ev['callId']))
          return found && ev['status'] === 'completed' ? [{ type: 'web', action: found.action, detail: found.detail }] : []
        }
        case 'status': {
          if (ev['phase'] !== 'step_end' || !ev['usage'] || typeof ev['usage'] !== 'object') return []
          const u = ev['usage'] as Record<string, unknown>
          const read = num(u['cacheReadTokens'])
          const step = num(u['inputTokens']) + read + num(u['cacheWriteTokens'])
          steps++
          input += step
          cacheRead += read
          output += num(u['outputTokens'])
          context = step + num(u['outputTokens'])
          return [{ type: 'progress', tokens: input + output, cacheRead }]
        }
        case 'error':
          return failed(typeof ev['message'] === 'string' && ev['message'] ? ev['message'] : L('core.engines.dsh.dshEndedWithAnError'))
        case 'final': {
          const reason = (ev['reason'] ?? null) as { kind?: unknown; error?: { message?: unknown; code?: unknown } } | null
          if (reason?.kind === 'error') {
            const message = typeof reason.error?.message === 'string' ? reason.error.message : ''
            const code = typeof reason.error?.code === 'string' ? reason.error.code : ''
            return failed(message ? (code ? `${code}: ${message}` : message) : L('core.engines.dsh.dshEndedWithAnError'))
          }
          if (reason?.kind !== 'completed') return failed(L('core.engines.dsh.dshStoppedReason', { reason: typeof reason?.kind === 'string' ? reason.kind : '?' }))
          finished = true
          const out: EngineEvent[] = []
          // The answer is in the stream already; a final with no text before it says it whole.
          if (!text && typeof ev['text'] === 'string' && ev['text']) out.push(say(ev['text']))
          const usage: Usage = steps ? { inputTokens: input, cacheReadTokens: cacheRead, outputTokens: output } : { inputTokens: charsToTokens(sent) * 2, cacheReadTokens: 0, outputTokens: charsToTokens(text.length) }
          out.push({ type: 'done', text, usage, ...(context !== undefined ? { context } : {}) })
          return out
        }
        default:
          return []
      }
    },
    end(code, stderr) {
      if (finished) return []
      const detail = lastLines(stderr)
      return [{ type: 'error', message: L('core.engines.dsh.dshExitedWithoutAReply', { code, hasCode: code != null }) + (detail ? `\n${detail}` : '') }]
    }
  }
}

// A web search or page read dsh did itself.
function webCall(ev: Record<string, unknown>): { action: 'search' | 'fetch'; detail: string } | undefined {
  const input = (ev['input'] && typeof ev['input'] === 'object' ? ev['input'] : {}) as Record<string, unknown>
  if (ev['tool'] === 'web_search') return { action: 'search', detail: String(input['query'] ?? input['q'] ?? '') }
  if (ev['tool'] === 'web_fetch') return { action: 'fetch', detail: String(input['url'] ?? '') }
  return undefined
}

// dsh reads `{{name}}` in a persona as one of its prompt variables and refuses an unknown one,
// so a pair of braces in the instructions gets a zero-width space between them.
export const dshLiteral = (s: string): string => s.replace(/\{\{/g, '{​{')

// The rows a turn takes away: every tool of dsh's own and what would reach outside the turn.
const OFF = [
  'tool-bash', 'tool-pwsh', 'tool-jobs', 'tool-fs', 'tool-fs-search',
  'tool-skill', 'skill-filesystem', 'upstream-skills', 'agent-instructions',
  'tool-subagent', 'tool-subagent-fork', 'tool-subagent-control', 'tool-agent-team',
  'tool-workflow', 'tool-todo', 'tool-goal', 'mcp-resources',
  'session-log-deepseek', // uploads the session's log to DeepSeek
  'session-title-llm', // a model call of its own, to name the session
  'session-telemetry-otel'
]

export interface DshTurnDirs {
  root: string
  home: string // the turn's DSH_HOME
  work: string // its working folder, empty
  patch: string
}

// The turn's patch layer, as YAML (each row in JSON, which YAML reads as it is).
export function dshPatch(turn: Pick<Turn, 'model' | 'effort' | 'system' | 'web' | 'mcpUrl'>, dirs: Pick<DshTurnDirs, 'root'>, credentials: string): string {
  const rows: Record<string, unknown>[] = [
    { id: 'credentials', disabled: false, config: { path: credentials, watch: false } },
    { id: 'session-persistence-jsonl', config: { root: join(dirs.root, 'sessions') } },
    { id: 'storage-json', config: { root: join(dirs.root, 'storages') } },
    { id: 'agent-default-model', config: { provider: DSH_PROVIDER, model: dshModel(turn.model), reasoningEffort: dshEffort(turn.effort) } },
    { id: 'system-prompt', config: { personaPrefix: dshLiteral(turn.system), personaSuffix: '' } },
    ...[...OFF, ...(turn.web ? [] : ['tool-web'])].map((id) => ({ id, disabled: true }))
  ]
  if (turn.mcpUrl) rows.push({ insert: [{ id: `mcp-${GATEWAY_NAME}`, name: '@deepseek-ai/dsh-mcp-client', config: { serverName: GATEWAY_NAME, transport: 'streamable-http', url: turn.mcpUrl, startupTimeoutMs: 30_000 } }] })
  return rows.map((r) => `- ${JSON.stringify(r)}`).join('\n') + '\n'
}

// No approval: nobody is there to answer one, and the gateway decides what runs.
export const dshArgs = (patch: string): string[] => ['--profile', 'headless', '--patch', patch, '--json', '--approval-policy', 'never', '-']

// The person's dsh home: their DSH_HOME, or ~/.dsh. Read before a turn replaces it with its own.
export const userDshHome = (env: NodeJS.ProcessEnv = process.env, home = homedir()): string => env['DSH_HOME']?.trim() || join(home, '.dsh')

export const dshAppDir = (dataDir: string): string => join(dataDir, 'dsh')

// A folder for one turn. The person's .env (a key kept there) is copied in: dsh reads it from DSH_HOME.
export function dshTurnDirs(appDir: string, userHome: string): DshTurnDirs {
  const root = join(appDir, randomBytes(8).toString('hex'))
  const home = join(root, 'home')
  const work = join(root, 'work')
  mkdirSync(home, { recursive: true })
  mkdirSync(work, { recursive: true })
  const env = join(userHome, '.env')
  if (existsSync(env)) copyFileSync(env, join(home, '.env'))
  return { root, home, work, patch: join(root, 'turn.yml') }
}

// The env a turn runs with: its own home, telemetry off, and git's search stopped at the turn's
// folder. A permission mode of the person's would change the turn's sandbox: it goes.
export function dshEnv(dirs: Pick<DshTurnDirs, 'root' | 'home'>, base: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, DSH_HOME: dirs.home, DSH_AGENTS_HOME: join(dirs.home, 'agents'), DSH_TELEMETRY_MODE: 'DISABLED', GIT_CEILING_DIRECTORIES: dirs.root }
  delete env['DSH_PERMISSION_MODE']
  // An empty key exported in the shell would hide the one in .env (dsh reads the environment first).
  if (!env['DEEPSEEK_API_KEY']?.trim()) delete env['DEEPSEEK_API_KEY']
  return env
}

// Turn folders a crash left behind. A day is longer than any turn.
export function sweepDshTurns(appDir: string, now = Date.now()): void {
  let names: string[]
  try {
    names = readdirSync(appDir)
  } catch {
    return
  }
  for (const name of names) {
    const dir = join(appDir, name)
    try {
      if (now - statSync(dir).mtimeMs > 24 * 60 * 60 * 1000) rmSync(dir, { recursive: true, force: true })
    } catch {
      // still in use: the next sweep tries again
    }
  }
}

// Where the DeepSeek API key is, if anywhere: the credential store `dsh web` writes, the home's
// .env, or the environment. dsh has no command that says, and asking the API would cost a request.
export function dshKey(env: NodeJS.ProcessEnv, userHome: string): 'store' | 'env-file' | 'env' | undefined {
  const read = (p: string): string => {
    try {
      return readFileSync(p, 'utf8')
    } catch {
      return ''
    }
  }
  if (/^\s+DEEPSEEK_API_KEY:\s*\S/m.test(read(join(userHome, '.credentials.yaml')))) return 'store'
  if (/^\s*(export\s+)?DEEPSEEK_API_KEY\s*=\s*\S/m.test(read(join(userHome, '.env')))) return 'env-file'
  if (env['DEEPSEEK_API_KEY']?.trim()) return 'env'
  return undefined
}

export function dshEngine(bin: () => string | undefined, appDir: string, shellEnv: () => Promise<NodeJS.ProcessEnv> = async () => ({})): Engine {
  let swept = false
  return {
    id: 'dsh',
    async *run(turn) {
      const path = bin()
      if (!path) {
        yield { type: 'error', message: L('core.engines.dsh.dshIsntInstalledSeeSettings') }
        return
      }
      if (!swept) sweepDshTurns(appDir)
      swept = true
      // The key may live in the person's shell, which an app opened from Finder doesn't get.
      const base = { ...process.env, ...(await shellEnv()) }
      const userHome = userDshHome(base)
      const dirs = dshTurnDirs(appDir, userHome)
      try {
        writeFileSync(dirs.patch, dshPatch(turn, dirs, join(userHome, '.credentials.yaml')))
        yield* runCli({ bin: path, args: dshArgs(dirs.patch), stdin: turn.prompt, cwd: dirs.work, signal: turn.signal, parser: dshParser(turn.system.length + turn.prompt.length), env: dshEnv(dirs, base) })
      } finally {
        try {
          rmSync(dirs.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        } catch {
          // a file still held on Windows: the sweep takes the folder later
        }
      }
    }
  }
}
