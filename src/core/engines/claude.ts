import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { lastLines, LiveCli, num, parseJson, runCli, type Parser } from './cli'
import { PromptFiles } from './prompt-file'
import type { Engine, EngineEvent, Turn, TurnShape } from './types'
import { L } from '../../shared/lang'
import { wholeText } from '../../shared/whole-characters'

export const GATEWAY_NAME = 'tucano'
const WEB_TOOLS = ['WebSearch', 'WebFetch'] // run on Anthropic's side, on the subscription
const TOOL_SEARCH = 'ToolSearch' // loads a deferred MCP tool by name; touches nothing on the computer
// Opens helpers (Claude Code's subagents), which it uses when it judges they're worth it. They get the tools
// in this list and no others, so whatever they do goes through the gateway and is judged like the agent's.
const HELPERS = 'Agent'

// How the user's own Claude Code reaches the model, from their settings.json:
// the `env` block (a company gateway: ANTHROPIC_BASE_URL and its token, or
// Bedrock/Vertex) and `apiKeyHelper` (a script that prints the key). The rest
// of that file (hooks, plugins, permissions, MCP servers) stays out. Read at
// every turn, so a change there counts from the next reply.
export interface Provider {
  env: Record<string, string>
  apiKeyHelper?: string
}

export function userProvider(dir = process.env['CLAUDE_CONFIG_DIR'] || join(homedir(), '.claude')): Provider {
  try {
    const s = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')) as { env?: unknown; apiKeyHelper?: unknown }
    const env = s.env && typeof s.env === 'object' ? Object.fromEntries(Object.entries(s.env).filter((e): e is [string, string] => typeof e[1] === 'string')) : {}
    return { env, ...(typeof s.apiKeyHelper === 'string' && s.apiKeyHelper.trim() ? { apiKeyHelper: s.apiKeyHelper } : {}) }
  } catch {
    return { env: {} }
  }
}

// Flags that keep the CLI isolated: no built-in tools (shell, files), no
// user settings, hooks, plugins or MCP servers, and no saved session unless
// the turn keeps one (then it starts it with its id, or resumes it). Not
// --bare: it turns off the subscription login. The app's gateway, when given,
// is the only MCP server, and its tools are pre-allowed: the gateway decides.
// With web, the only built-in tools are web search and page reading.
// With the gateway, also ToolSearch: without it the CLI turns tool search off and puts every
// connector tool in every model call (measured: 198 tools, 239k tokens a call, up to 7.8 s to the
// first token; with it, 11k). The CLI then lists the connector tools by name and the model loads
// the ones it needs; the app's own tools stay in the prompt (ALWAYS_LOAD in the gateway).
// And Agent, so it can divide work among helpers of its own when it judges that's worth it (see HELPERS).
export const GATEWAY_ENV = 'TUCANO_MCP_URL'

export function claudeArgs(turn: Pick<Turn, 'model' | 'effort' | 'system' | 'mcpUrl' | 'web' | 'blocks' | 'images' | 'session'>, apiKeyHelper?: string): string[] {
  const web = turn.web ? WEB_TOOLS : []
  const search = turn.mcpUrl ? [TOOL_SEARCH] : []
  const agents = turn.mcpUrl ? [HELPERS] : []
  const allowed = [...(turn.mcpUrl ? [`mcp__${GATEWAY_NAME}`] : []), ...search, ...web, ...agents]
  // The address carries the gateway's token: the CLI fills it in from the environment, so it
  // never shows in the arguments, which any program on the computer can list.
  const gateway = turn.mcpUrl ? ['--mcp-config', JSON.stringify({ mcpServers: { [GATEWAY_NAME]: { type: 'http', url: `\${${GATEWAY_ENV}}` } } })] : []
  return [
    '-p',
    ...(turn.session || turn.blocks?.some((b) => b.trim()) || turn.images?.length ? ['--input-format', 'stream-json'] : []),
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--model', turn.model,
    '--effort', turn.effort,
    '--system-prompt', turn.system,
    '--tools', [...search, ...web, ...agents].join(','),
    '--strict-mcp-config',
    '--setting-sources', '',
    ...(turn.session ? [turn.session.resume ? '--resume' : '--session-id', turn.session.id] : ['--no-session-persistence']),
    // --settings still applies with no setting sources; only the key helper goes in it
    ...(apiKeyHelper ? ['--settings', JSON.stringify({ apiKeyHelper })] : []),
    ...gateway,
    ...(allowed.length ? ['--allowedTools', ...allowed] : [])
  ]
}

// With blocks, one user message with a text block per piece; an attached image
// goes right after the block of the message it came with. A new turn with the
// same blocks plus the new ones doesn't read them back from the cache (measured:
// only the system prompt and tools are), so a kept session sends only the new
// ones, and its turns before come from the cache. It always gets a JSON message:
// its process reads one per turn.
export function claudeInput(turn: Pick<Turn, 'prompt' | 'blocks' | 'images' | 'session'>): string {
  const images = turn.images ?? []
  const blocks = turn.blocks?.length ? turn.blocks : images.length || turn.session ? [turn.prompt] : []
  const content: Record<string, unknown>[] = []
  blocks.forEach((text, i) => {
    if (text.trim()) content.push({ type: 'text', text })
    for (const img of images.filter((x) => x.block === i)) {
      let data: string
      try {
        data = readFileSync(img.path).toString('base64')
      } catch {
        continue // deleted since: the message still says it had an image
      }
      content.push({ type: 'image', source: { type: 'base64', media_type: img.mime, data } })
    }
  })
  if (!content.length) return turn.prompt
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content } }, wholeText)}\n`
}

// A kept session's result reports in total_cost_usd what the whole session has cost so far: the
// process kept open adds each reply to it, and one started with --resume picks it up where the
// last one left it. A reply's own cost is that total less the one reported before it.
export interface SessionCost {
  spent: number
  used?: SessionTokens // its tokens so far, when Claude Code says (its helpers' too)
}
interface SessionTokens {
  input: number // everything sent, cache reads included
  cacheRead: number
  output: number
}

export function claudeParser(session?: SessionCost): Parser {
  let doneTokens = 0 // tokens of model calls already finished in this turn
  let doneCache = 0
  let callInput = 0
  let callCache = 0
  let callOutput = 0
  let finished = false
  let wroteText = false // text from an earlier model call in this turn
  let newCall = false
  let model: string | undefined // as the API named the one that answered
  // Its helpers' model calls, one entry per message: their tokens count while they work, and in the total.
  const helped = new Map<string, { sent: number; cacheRead: number; output: number }>()
  const helpers = (): { sent: number; cacheRead: number; output: number } =>
    [...helped.values()].reduce((t, u) => ({ sent: t.sent + u.sent, cacheRead: t.cacheRead + u.cacheRead, output: t.output + u.output }), { sent: 0, cacheRead: 0, output: 0 })
  const progress = (): EngineEvent => {
    const h = helpers()
    return { type: 'progress', tokens: doneTokens + callInput + callOutput + h.sent + h.output, cacheRead: doneCache + callCache + h.cacheRead }
  }

  return {
    line(line) {
      const ev = parseJson(line)
      if (!ev) return []
      const out: EngineEvent[] = []

      if (ev['type'] === 'stream_event') {
        if (ev['parent_tool_use_id']) return [] // a helper's words aren't the reply's
        const e = ev['event'] as Record<string, unknown> | undefined
        if (!e) return []
        if (e['type'] === 'message_start') {
          doneTokens += callInput + callOutput
          doneCache += callCache
          const m = (e['message'] ?? {}) as Record<string, unknown>
          if (typeof m['model'] === 'string' && m['model']) model = m['model']
          const u = (m['usage'] ?? {}) as Record<string, unknown>
          callCache = num(u['cache_read_input_tokens'])
          callInput = num(u['input_tokens']) + callCache + num(u['cache_creation_input_tokens'])
          callOutput = 0
          newCall = true
          out.push(progress())
        } else if (e['type'] === 'content_block_delta') {
          const d = e['delta'] as Record<string, unknown> | undefined
          if (d?.['type'] === 'text_delta' && typeof d['text'] === 'string') {
            // Text around tool calls comes in separate model calls; keep them as paragraphs.
            const sep = newCall && wroteText ? '\n\n' : ''
            newCall = false
            wroteText = true
            out.push({ type: 'text', delta: sep + d['text'] })
          }
        } else if (e['type'] === 'message_delta') {
          callOutput = num((e['usage'] as Record<string, unknown> | undefined)?.['output_tokens'])
          out.push(progress())
        }
      } else if (ev['type'] === 'assistant') {
        // The full message after its stream: where built-in tool calls show up whole.
        const message = (ev['message'] ?? {}) as Record<string, unknown>
        const content = (message['content'] ?? []) as Record<string, unknown>[]
        const helper = !!ev['parent_tool_use_id']
        if (helper) {
          const u = (message['usage'] ?? {}) as Record<string, unknown>
          const cacheRead = num(u['cache_read_input_tokens'])
          helped.set(String(message['id'] ?? helped.size), { sent: num(u['input_tokens']) + cacheRead + num(u['cache_creation_input_tokens']), cacheRead, output: num(u['output_tokens']) })
          out.push(progress())
        }
        for (const c of Array.isArray(content) ? content : []) {
          const input = (c['input'] ?? {}) as Record<string, unknown>
          if (c['type'] !== 'tool_use') continue
          if (helper && typeof c['id'] === 'string') out.push({ type: 'helper', call: c['id'] })
          if (c['name'] === 'WebSearch') out.push({ type: 'web', action: 'search', detail: String(input['query'] ?? '') })
          else if (c['name'] === 'WebFetch') out.push({ type: 'web', action: 'fetch', detail: String(input['url'] ?? '') })
        }
      } else if (ev['type'] === 'system' && ev['subtype'] === 'compact_boundary') {
        // Its history summed up, by /compact or on its own near the window's end.
        const m = (ev['compact_metadata'] ?? {}) as Record<string, unknown>
        out.push({ type: 'compacted', ...(typeof m['pre_tokens'] === 'number' ? { before: m['pre_tokens'] } : {}), ...(typeof m['post_tokens'] === 'number' ? { after: m['post_tokens'] } : {}) })
      } else if (ev['type'] === 'rate_limit_event') {
        const w = ((ev['rate_limit_info'] as Record<string, unknown> | undefined)?.['unifiedWindows'] ?? {}) as Record<string, Record<string, unknown> | undefined>
        const win = (k: string): { utilization: number; resetsAt: number } | undefined =>
          typeof w[k]?.['utilization'] === 'number' ? { utilization: w[k]!['utilization'] as number, resetsAt: num(w[k]!['resetsAt']) * 1000 } : undefined
        const quota = { fiveHour: win('five_hour'), sevenDay: win('seven_day'), at: Date.now() }
        if (quota.fiveHour || quota.sevenDay) out.push({ type: 'quota', quota })
      } else if (ev['type'] === 'result') {
        finished = true
        const u = (ev['usage'] ?? {}) as Record<string, unknown>
        const text = typeof ev['result'] === 'string' ? ev['result'] : ''
        const apiCostUsd = costOf(ev['total_cost_usd'], session) // a stopped turn's too: the next one's total has it
        const own = tokensOf(ev['modelUsage'], session)
        if (ev['is_error'] === true || ev['subtype'] !== 'success') {
          // terminal_reason: aborted_streaming or aborted_tools, when it was asked to stop.
          const stopped = /^aborted/.test(String(ev['terminal_reason'] ?? ''))
          out.push({ type: 'error', message: text || L('core.engines.claude.claudeCodeEndedWithAnError', { subtype: String(ev['subtype']) }), ...(stopped ? { stopped: { context: callInput + callOutput || undefined } } : {}) })
        } else {
          const cacheRead = num(u['cache_read_input_tokens'])
          const mine: SessionTokens = { input: num(u['input_tokens']) + cacheRead + num(u['cache_creation_input_tokens']), cacheRead, output: num(u['output_tokens']) }
          // `usage` leaves its helpers out. The session's total has them whole; without one to go by, what their messages said.
          const h = helpers()
          const all = !helped.size ? mine : (own ?? { input: mine.input + h.sent, cacheRead: mine.cacheRead + h.cacheRead, output: mine.output + h.output })
          out.push({
            type: 'done',
            text,
            context: callInput + callOutput,
            usage: {
              inputTokens: all.input,
              cacheReadTokens: all.cacheRead,
              outputTokens: all.output,
              apiCostUsd,
              ...(model ? { responseModel: model } : {})
            }
          })
        }
      }
      return out
    },
    end(code, stderr) {
      if (finished) return []
      const detail = lastLines(stderr)
      return [{ type: 'error', message: L('core.engines.claude.claudeCodeExitedWithoutA', { code, hasCode: code != null }) + (detail ? `\n${detail}` : '') }]
    }
  }
}

// What a reply cost, from its result's total: past the session's earlier total when there is one.
// A total lower than that (never seen) is taken as it came.
function costOf(total: unknown, session?: SessionCost): number | undefined {
  if (typeof total !== 'number') return undefined
  if (!session) return total
  const own = total >= session.spent ? total - session.spent : total
  session.spent = total
  return own
}

// The same for its tokens, from `modelUsage`: the session's so far, by model, its helpers' in it.
// undefined when it says none, or when the session's earlier total isn't known (one kept by an older app).
function tokensOf(usage: unknown, session?: SessionCost): SessionTokens | undefined {
  if (!usage || typeof usage !== 'object') {
    if (session) delete session.used // no total to go on from
    return undefined
  }
  const total: SessionTokens = { input: 0, cacheRead: 0, output: 0 }
  for (const m of Object.values(usage as Record<string, Record<string, unknown> | null>)) {
    const read = num(m?.['cacheReadInputTokens'])
    total.input += num(m?.['inputTokens']) + read + num(m?.['cacheCreationInputTokens'])
    total.cacheRead += read
    total.output += num(m?.['outputTokens'])
  }
  if (!session) return total
  const before = session.used
  session.used = total
  if (!before) return undefined
  if (total.input < before.input || total.output < before.output) return total // it started counting again
  return { input: total.input - before.input, cacheRead: Math.max(0, total.cacheRead - before.cacheRead), output: total.output - before.output }
}

// Without CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC the CLI makes one more model call after the
// reply (its post-turn summary) and only then sends `result`: about 2.5 s on every reply, at
// times over 10 s. Nobody reads that summary here.
// Its helpers run in the foreground: left in the background, as Claude Code does by default, the turn ends
// before they do, and what they found would come after the reply, with no one reading.
// The gateway's address goes in the environment, not the arguments (see claudeArgs).
export function claudeEnv(p: Provider, account?: string, mcpUrl?: string): NodeJS.ProcessEnv {
  return { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ...p.env, ...(account ? { CLAUDE_CONFIG_DIR: account } : {}), ...(mcpUrl ? { [GATEWAY_ENV]: mcpUrl, CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' } : {}), MCP_TOOL_TIMEOUT: '900000' }
}

// Where Claude Code keeps a session: its config folder, then the working folder with every
// character other than a letter or digit turned into "-".
// As Claude Code names it: past 200 characters, cut there and followed by a hash of the whole path.
export const claudeProjectDir = (configDir: string, cwd: string): string => {
  const name = cwd.replace(/[^a-zA-Z0-9]/g, '-')
  if (name.length <= 200) return join(configDir, 'projects', name)
  let hash = 0
  for (let i = 0; i < cwd.length; i++) hash = ((hash << 5) - hash + cwd.charCodeAt(i)) | 0
  return join(configDir, 'projects', `${name.slice(0, 200)}-${Math.abs(hash).toString(36)}`)
}
const configDirOf = (account?: string): string => account || process.env['CLAUDE_CONFIG_DIR'] || join(homedir(), '.claude')

// A kept session that grew too big, summed up by Claude Code itself before the turn: /compact is
// one more message to the same process, answered with a compact_boundary and an empty result. Only
// what it says of the sizes comes out (its result reports no usage); a compaction that fails leaves
// the session as it was, and the turn goes on with it. What it cost lands in the next reply's.
async function* compacted(cli: LiveCli, session: NonNullable<Turn['session']>, signal: AbortSignal): AsyncGenerator<EngineEvent, boolean> {
  let clean = false // it ended, or stopped when asked: the session can be trusted
  for await (const ev of cli.turn(claudeInput({ prompt: '/compact', session }), claudeParser(), signal, { interrupt: true })) {
    if (ev.type === 'compacted') yield ev
    else if (ev.type === 'done' || ev.type === 'stopped') clean = true
    else if (ev.type === 'error') console.error('[claude] compact', ev.message)
  }
  return clean
}

// A process kept open after a reply waits this long for the next one, and only this many wait at
// once (each holds about 140 MB): past either, it closes, and the next reply resumes the session
// from disk in a new process instead. Two were too few for a team: switching between three agents
// started a process on every reply.
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const KEEP_IDLE_MS = 10 * 60_000
export const MAX_IDLE = 4
// A process started ahead of a turn with no session (the router's) waits this long, and only this
// many wait: it's started while the person types, so the message comes soon or not at all.
export const SPARE_MS = 2 * 60_000
export const MAX_SPARES = 2

// The flags of a turn with no session, reading its message as JSON: a process started ahead of
// time has to read it that way, so the turn that uses it does too.
const oneShot = (t: TurnShape, apiKeyHelper?: string): string[] => claudeArgs({ ...t, blocks: ['.'] }, apiKeyHelper)

interface Kept {
  cli: LiveCli
  key: string // what it was started with: another turn may write to it only with the same
  timer?: NodeJS.Timeout
  usedAt: number
}

export function claudeEngine(bin: () => string | undefined, provider: () => Promise<Provider> = async () => userProvider()): Engine {
  const kept = new Map<string, Kept>() // by session id
  const files = new Map<string, string>() // session id → its file
  const shapes = new Map<string, TurnShape>() // session id → the settings of its last turn, to start it again
  const costs = new Map<string, SessionCost>() // session id → its total so far, as Claude Code reported it
  const spares = new Map<string, { cli: LiveCli; timer: NodeJS.Timeout; at: number }>() // by flags and provider

  const prompts = new PromptFiles() // claudeArgs keeps the text, which tells one process from another; it goes to a file as one starts

  const removing = new Set<Promise<void>>() // session files waiting for their process to exit
  const close = (id: string): void => {
    const k = kept.get(id)
    if (!k) return
    kept.delete(id)
    if (k.timer) clearTimeout(k.timer)
    k.cli.kill()
  }
  // Waiting processes past the cap close, the longest waiting first.
  const trim = (): void => {
    const idle = [...kept].filter(([, k]) => !k.cli.busy).sort((a, b) => a[1].usedAt - b[1].usedAt)
    for (const [id] of idle.slice(0, Math.max(0, idle.length - MAX_IDLE))) close(id)
  }
  // An open process waits for the next turn, for a while.
  const park = (id: string, k: Kept): void => {
    if (k.timer) clearTimeout(k.timer)
    k.usedAt = Date.now()
    k.timer = setTimeout(() => kept.get(id) === k && close(id), KEEP_IDLE_MS)
    k.timer.unref()
    trim()
  }
  // The same flags and provider as an open process: then it can take this turn.
  const keyOf = (path: string, t: TurnShape, args: string[], p: Provider): string => JSON.stringify([path, t.cwd, args, p.env, t.account ?? '', t.mcpUrl ?? ''])
  const keptKey = (path: string, t: TurnShape, id: string, p: Provider): string => keyOf(path, t, claudeArgs({ ...t, session: { id, resume: true } }, p.apiKeyHelper), p)
  const dropSpare = (key: string): void => {
    const s = spares.get(key)
    if (!s) return
    spares.delete(key)
    clearTimeout(s.timer)
    s.cli.end()
  }

  return {
    id: 'claude',
    sessions: true,
    compacts: true,
    // Its file: the next start resumes it from there, while the file is still there. And its cost so
    // far, which the resumed process reports again in its first reply's total.
    saved(id) {
      const file = files.get(id)
      const cost = costs.get(id)
      return file ? { file, spent: cost?.spent ?? 0, ...(cost?.used ? { used: cost.used } : {}) } : undefined
    },
    restore(id, state) {
      const { file, spent, used } = (state ?? {}) as { file?: unknown; spent?: unknown; used?: SessionTokens }
      if (typeof file !== 'string' || !SESSION_ID.test(id) || !existsSync(file)) return false
      files.set(id, file)
      if (typeof spent === 'number') costs.set(id, { spent, ...(typeof used?.input === 'number' ? { used } : {}) })
      return true
    },
    async *run(turn) {
      const path = bin()
      if (!path) {
        yield { type: 'error', message: L('core.engines.claude.claudeCodeIsntInstalledSee') }
        return
      }
      // The gateway's token goes in the environment, never in the arguments (other processes can read those).
      const p = await provider()
      const env = claudeEnv(p, turn.account, turn.mcpUrl)
      const session = turn.session
      if (!session) {
        // A process started for it ahead of time takes the turn, then goes.
        const key = keyOf(path, turn, oneShot(turn, p.apiKeyHelper), p)
        const spare = spares.get(key)
        if (spare?.cli.alive) {
          spares.delete(key)
          clearTimeout(spare.timer)
          try {
            yield* spare.cli.turn(claudeInput({ ...turn, blocks: turn.blocks?.length ? turn.blocks : [turn.prompt] }), claudeParser(), turn.signal)
          } finally {
            spare.cli.end()
          }
          return
        }
        yield* runCli({ bin: path, args: prompts.args(claudeArgs(turn, p.apiKeyHelper)), stdin: claudeInput(turn), cwd: turn.cwd, signal: turn.signal, parser: claudeParser(), env })
        return
      }

      if (turn.signal.aborted) return yield { type: 'stopped', unread: true }
      const { prompt: _p, blocks: _b, images: _i, signal: _s, session: _n, ...shape } = turn
      shapes.set(session.id, shape)
      const cost: SessionCost = (session.resume && costs.get(session.id)) || { spent: 0, ...(session.resume ? {} : { used: { input: 0, cacheRead: 0, output: 0 } }) }
      costs.set(session.id, cost)
      files.set(session.id, join(claudeProjectDir(configDirOf(turn.account), turn.cwd), `${session.id}.jsonl`))
      const key = keptKey(path, turn, session.id, p)
      let k = kept.get(session.id)
      if (k && (k.key !== key || !k.cli.alive || k.cli.busy || !session.resume)) {
        close(session.id)
        k = undefined
      }
      if (k?.timer) clearTimeout(k.timer)
      if (!k) {
        k = { cli: new LiveCli({ bin: path, args: prompts.args(claudeArgs(turn, p.apiKeyHelper)), cwd: turn.cwd, env }), key, usedAt: Date.now() }
        kept.set(session.id, k)
      }
      const current = k
      let ended = false // a whole turn, with its result
      let stopped = false // or one it stopped when asked, which its session holds
      try {
        if (session.resume && session.compact) {
          const clean = yield* compacted(current.cli, session, turn.signal)
          if (turn.signal.aborted) {
            stopped = clean
            if (stopped) yield { type: 'stopped', unread: true }
            return
          }
        }
        for await (const ev of current.cli.turn(claudeInput(turn), claudeParser(cost), turn.signal, { interrupt: true })) {
          if (ev.type === 'done') ended = true
          else if (ev.type === 'stopped') stopped = true
          yield ev
        }
      } finally {
        // Kept for the next reply only after a clean one, or a clean stop; anything else and it goes.
        if (kept.get(session.id) === current) {
          if (((ended && !turn.signal.aborted) || stopped) && session.keep && current.cli.alive) park(session.id, current)
          else close(session.id)
        }
      }
    },
    // Right after a reply, in the process kept open for the next one (or one started to resume it).
    async compact(id) {
      const path = bin()
      const shape = shapes.get(id)
      if (!path || !shape) return undefined
      const p = await provider()
      const key = keptKey(path, shape, id, p)
      let k = kept.get(id)
      if (k?.cli.busy) return undefined // a turn got there first
      if (k && (k.key !== key || !k.cli.alive)) {
        close(id)
        k = undefined
      }
      if (k?.timer) clearTimeout(k.timer)
      if (!k) {
        k = { cli: new LiveCli({ bin: path, args: prompts.args(claudeArgs({ ...shape, session: { id, resume: true } }, p.apiKeyHelper)), cwd: shape.cwd, env: claudeEnv(p, shape.account, shape.mcpUrl) }), key, usedAt: Date.now() }
        kept.set(id, k)
      }
      const current = k
      let sizes: { before?: number; after?: number } | undefined
      try {
        for await (const ev of compacted(current.cli, { id, resume: true }, new AbortController().signal)) if (ev.type === 'compacted') sizes = { before: ev.before, after: ev.after }
      } finally {
        if (kept.get(id) === current) {
          if (current.cli.alive) park(id, current)
          else close(id)
        }
      }
      return sizes
    },
    warm(turn) {
      const path = bin()
      if (!path) return
      void provider().then((p) => {
        const args = oneShot(turn, p.apiKeyHelper)
        const key = keyOf(path, turn, args, p)
        const had = spares.get(key)
        if (had?.cli.alive) {
          // Still waiting: it waits a while longer.
          clearTimeout(had.timer)
          had.timer = setTimeout(() => spares.get(key) === had && dropSpare(key), SPARE_MS)
          had.timer.unref()
          return
        }
        if (had) dropSpare(key)
        const cli = new LiveCli({ bin: path, args: prompts.args(args), cwd: turn.cwd, env: claudeEnv(p, turn.account, turn.mcpUrl) })
        const spare = { cli, at: Date.now(), timer: setTimeout(() => spares.get(key)?.cli === cli && dropSpare(key), SPARE_MS) }
        spare.timer.unref()
        spares.set(key, spare)
        const oldest = [...spares].sort((a, b) => a[1].at - b[1].at)
        for (const [k] of oldest.slice(0, Math.max(0, oldest.length - MAX_SPARES))) dropSpare(k)
      })
    },
    rewarm(id) {
      const path = bin()
      const open = kept.get(id)
      if (open?.cli.alive) {
        if (!open.cli.busy) park(id, open) // open already: it waits a while longer
        return
      }
      const shape = shapes.get(id)
      if (!path || !shape) return
      void provider().then((p) => {
        if (kept.has(id) || !shapes.has(id)) return // a turn or a release got there first
        const k: Kept = { cli: new LiveCli({ bin: path, args: prompts.args(claudeArgs({ ...shape, session: { id, resume: true } }, p.apiKeyHelper)), cwd: shape.cwd, env: claudeEnv(p, shape.account, shape.mcpUrl) }), key: keptKey(path, shape, id, p), usedAt: Date.now() }
        kept.set(id, k)
        park(id, k)
      })
    },
    release(id) {
      const open = kept.get(id)?.cli
      close(id)
      shapes.delete(id)
      costs.delete(id)
      const file = files.get(id)
      files.delete(id)
      if (!file) return
      // The file, and the folder Claude Code may keep beside it (tool results). Only once the process
      // is gone: on its way out it writes the session's last prompt and cost to the file again.
      // Still in use (on Windows), it stays: the next start's clean() takes it.
      const remove = (): void => {
        for (const p of [file, file.slice(0, -'.jsonl'.length)])
          try {
            rmSync(p, { recursive: true, force: true })
          } catch {
            /* in use */
          }
        try {
          rmdirSync(dirname(file)) // the agent's folder, once it holds nothing
        } catch {
          /* not empty */
        }
      }
      if (!open?.alive) return remove()
      const gone = open.exited().then(remove)
      removing.add(gone)
      void gone.finally(() => removing.delete(gone))
    },
    async settle() {
      await Promise.all([...removing])
    },
    // Only the exact folders of the agents under workDir, in the usual config folder and in each
    // account's: Claude Code's folder names are lossy, so a prefix could take someone else's.
    clean(workDir, accountDirs = []) {
      let agents: string[]
      try {
        agents = readdirSync(workDir)
      } catch {
        return // no agent has worked here yet
      }
      for (const config of [configDirOf(), ...accountDirs])
        for (const a of agents) {
          const dir = claudeProjectDir(config, join(workDir, a))
          try {
            for (const f of readdirSync(dir)) {
              const id = f.endsWith('.jsonl') ? f.slice(0, -'.jsonl'.length) : f
              if (!files.has(id) && (f.endsWith('.jsonl') || SESSION_ID.test(f))) rmSync(join(dir, f), { recursive: true, force: true })
            }
            if (!readdirSync(dir).length) rmdirSync(dir)
          } catch {
            /* none here, in use, or gone: the next start tries again */
          }
        }
    },
    dispose() {
      for (const [, k] of kept) k.cli.killNow()
      for (const [, s] of spares) s.cli.killNow()
      kept.clear()
      spares.clear()
      prompts.dispose()
    }
  }
}
