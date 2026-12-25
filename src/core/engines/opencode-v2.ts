import { execFile, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { GATEWAY_NAME } from './claude'
import { num, parseJson, runCli } from './cli'
import { OPENCODE_TITLE, opencodeParser, userOpencodeProviders } from './opencode'
import { SESSION_MAX_CONTEXT } from '../sessions'
import type { EngineEvent, Turn, TurnShape, Usage } from './types'
import type { CodexQuota, Effort } from '../../shared/types'
import { L } from '../../shared/lang'
import { isWin, killTree, spawnable } from '../platform'

// OpenCode 2 kept the `opencode` command and OPENCODE_CONFIG_CONTENT, but changed
// the config to native V2 shapes (agents with system instead of the singular agent
// with prompt, mcp.servers, update, snapshots) and moved to a client-server model.
// The same OpenCode engine runs both: the installed version picks the way.
export const opencodeMajor = (version: string | undefined): number => (version && parseInt(version, 10)) || 1

export function opencodeV2Config(turn: Pick<Turn, 'system' | 'mcpUrl' | 'web'>, providers: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    $schema: 'https://opencode.ai/config.json',
    ...providers,
    share: 'disabled',
    update: 'disable',
    snapshots: false,
    // Code Mode would hide the server's tools behind `execute`, which the `tools` allow-list denies.
    mcp: turn.mcpUrl ? { servers: { [GATEWAY_NAME]: { type: 'remote', url: turn.mcpUrl, disabled: false, codemode: false } } } : {},
    tools: { '*': false, [`${GATEWAY_NAME}_*`]: true, webfetch: !!turn.web, websearch: !!turn.web },
    agents: { tucano: { system: turn.system } }
  }
}

// The app picks the session's id, so it can be read and deleted even when the turn is stopped early.
const PREFIX = 'ses_tucano'
const newSession = (): string => `${PREFIX}${randomUUID().replaceAll('-', '')}`

// The turn runs on a private server of the app's (see OpencodeV2), so it never starts or fights over
// the person's background service. The agent's effort goes with the model, as one of its variants (see
// opencodeVariant).
export function opencodeV2Args(turn: Pick<Turn, 'model' | 'images'>, session: string, server: string, variant?: string): string[] {
  return ['run', '--server', server, '--thinking', '--format', 'json', '--agent', 'tucano', '-m', variant ? `${turn.model}#${variant}` : turn.model, '--session', session, '--title', OPENCODE_TITLE, ...(turn.images ?? []).filter((i) => existsSync(i.path)).flatMap((i) => ['-f', i.path])]
}

// The effort is a variant of the model ("<provider>/<model>#max"), and each model has its own:
// low, high and max; low to xhigh; only none and thinking; none at all. OpenCode refuses the turn
// on one the model doesn't have ("Variant unavailable"), so the turn reads the model's first.
const EFFORT_VARIANTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']

// A model's variants in the server's list (GET /api/model): [{ id, providerID, variants: [{ id }] }].
export function modelVariants(body: unknown, model: string): string[] {
  const list = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(list)) return []
  const found = (list as ({ id?: unknown; providerID?: unknown; variants?: unknown } | null)[]).find((m) => `${String(m?.providerID)}/${String(m?.id)}` === model)
  return Array.isArray(found?.variants) ? (found.variants as ({ id?: unknown } | null)[]).flatMap((v) => (typeof v?.id === 'string' ? [v.id] : [])) : []
}

// The agent's effort as a variant the model has: the same level, else the nearest above (xhigh is
// max where there is no xhigh), else the nearest below, as dsh's goEffort. Medium with no variant
// of its own is the model as OpenCode runs it with none.
export function opencodeVariant(effort: Effort, variants: string[]): string | undefined {
  const can = EFFORT_VARIANTS.filter((l) => variants.includes(l))
  if (can.includes(effort)) return effort
  if (effort === 'medium') return undefined
  const at = EFFORT_VARIANTS.indexOf(effort)
  return EFFORT_VARIANTS.slice(at).find((l) => can.includes(l)) ?? EFFORT_VARIANTS.slice(0, at).reverse().find((l) => can.includes(l))
}

// V2 keeps its logins in its database, in the data dir, so the data dir stays the
// person's (V1 linked auth.json instead). What would change the agent's behavior stays
// out: the config dir (AGENTS.md, plugins, agents, MCP servers) and the state are the
// app's own, and Claude Code's files and the project's config aren't read.
export function opencodeV2Env(appDir: string): Record<string, string> {
  const config = join(appDir, 'v2', 'config')
  const state = join(appDir, 'v2', 'state')
  for (const d of [config, state]) mkdirSync(join(d, 'opencode'), { recursive: true })
  return {
    XDG_CONFIG_HOME: config,
    OPENCODE_CONFIG_DIR: join(config, 'opencode'),
    XDG_STATE_HOME: state,
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1',
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1'
  }
}

// What a session used so far, as its server tells it (GET /api/session/<id>): the stream of a turn
// may leave out its last step.
export function sessionUsage(info: unknown): Usage | undefined {
  const { tokens, cost } = (info ?? {}) as { tokens?: Record<string, unknown>; cost?: unknown }
  if (!tokens || typeof tokens !== 'object') return undefined
  const cache = (tokens['cache'] ?? {}) as Record<string, unknown>
  return {
    inputTokens: num(tokens['input']) + num(cache['read']) + num(cache['write']),
    cacheReadTokens: num(cache['read']),
    outputTokens: num(tokens['output']) + num(tokens['reasoning']),
    ...(num(cost) ? { apiCostUsd: num(cost) } : {})
  }
}

// A kept session's totals add up over its replies: a reply's own are what they grew by.
export function grewBy(now: Usage, before?: Usage): Usage {
  if (!before) return now
  const cost = num(now.apiCostUsd) - num(before.apiCostUsd)
  return {
    inputTokens: now.inputTokens - before.inputTokens,
    cacheReadTokens: now.cacheReadTokens - before.cacheReadTokens,
    outputTokens: now.outputTokens - before.outputTokens,
    ...(cost > 0 ? { apiCostUsd: cost } : {})
  }
}

const cli = (bin: string, args: string[], env: NodeJS.ProcessEnv, cwd: string): Promise<string> => {
  const s = spawnable(bin, args)
  return new Promise((resolve) => execFile(s.file, s.args, { env, cwd, timeout: 20_000, windowsHide: true, windowsVerbatimArguments: s.verbatim }, (_err, stdout) => resolve(String(stdout))))
}

// The OpenCode Go subscription's windows, as OpenCode 2 tells them: only with a login through the
// OpenCode Console (an organization); with a Go key alone, or none, it has nothing to tell.
export const USAGE_LIMITS = '/api/experimental/usage/limits'
export async function opencodeV2Usage(bin: string, appDir: string, shellEnv: NodeJS.ProcessEnv): Promise<CodexQuota | undefined> {
  const env = { ...process.env, ...shellEnv, ...opencodeV2Env(appDir) }
  return opencodeQuota(await cli(bin, ['api', '--standalone', 'GET', USAGE_LIMITS], env, appDir))
}

// Its rolling window, the week and the month, each as a share used and when it resets.
export function opencodeQuota(out: string, at = Date.now()): CodexQuota | undefined {
  const data = (parseJson(out)?.['data'] ?? {}) as Record<string, unknown>
  const go = (data['go'] ?? {}) as Record<string, unknown>
  const meter = (k: string, minutes: number, name?: 'rolling' | 'month'): CodexQuota['windows'] => {
    const m = (go[k] ?? {}) as Record<string, unknown>
    if (typeof m['percent'] !== 'number') return []
    const at = m['resetsAt']
    const resetsAt = typeof at === 'string' ? Date.parse(at) || 0 : num(at)
    return [{ minutes, utilization: Math.min(1, Math.max(0, m['percent'] / 100)), resetsAt, ...(name ? { name } : {}) }]
  }
  const windows = [...meter('rolling', 0, 'rolling'), ...meter('weekly', 10_080), ...meter('monthly', 43_200, 'month')]
  return windows.length ? { windows, plan: 'go', at } : undefined
}

// ---- its servers ----

interface Server {
  url: string
  auth: string
  env: NodeJS.ProcessEnv // `opencode run` finds its password there
  key: string // what it was started with: another turn may use it only with the same
  variant?: string // of the model, for the agent's effort (see opencodeVariant)
  logins?: string // the person's logins when it opened (see loginsOf)
  exited: Promise<void>
  alive(): boolean
  close(): Promise<void>
  killNow(): void
}

// `opencode serve` on a free local port, with a password of its own. With `--stdio` it ends when its
// input closes: one never outlives the app, not even when the app is killed.
async function startServer(bin: string, base: NodeJS.ProcessEnv, cwd: string, key = ''): Promise<Server | undefined> {
  const password = randomBytes(24).toString('hex')
  const env = { ...base, OPENCODE_SERVER_PASSWORD: password }
  const s = spawnable(bin, ['serve', '--stdio', '--hostname', '127.0.0.1', '--port', '0'])
  const child = spawn(s.file, s.args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: s.verbatim })
  child.stdin.on('error', () => {}) // it may be gone already
  const exited = new Promise<void>((resolve) => child.on('close', () => resolve()))
  const alive = (): boolean => child.exitCode === null && child.signalCode === null && child.pid !== undefined
  const close = async (): Promise<void> => {
    if (!alive()) return
    child.stdin.end()
    // On Windows the server may sit behind cmd.exe or a node wrapper: only killing the tree reaches it.
    const kill = setTimeout(() => (isWin && child.pid ? killTree(child.pid) : child.kill('SIGKILL')), 2_000)
    await exited
    clearTimeout(kill)
  }
  const url = await new Promise<string | undefined>((resolve) => {
    let out = ''
    const done = (u: string | undefined): void => {
      clearTimeout(timer)
      child.stdout.removeAllListeners('data')
      child.stderr.removeAllListeners('data')
      child.stdout.resume()
      child.stderr.resume()
      resolve(u)
    }
    const read = (chunk: Buffer): void => {
      out = (out + chunk.toString()).slice(-4000)
      const m = /"url":"(http:\/\/127\.0\.0\.1:\d+)\/?"/.exec(out)
      if (m) done(m[1])
    }
    const timer = setTimeout(() => done(undefined), 20_000)
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('error', () => done(undefined))
    child.on('close', () => done(undefined))
  })
  if (!url) {
    void close()
    return undefined
  }
  const killNow = (): void => {
    child.stdin.end()
    child.kill()
  }
  return { url, auth: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`, env, key, exited, alive, close, killNow }
}

// A request to a server: its answer's `data`, or none from one that refused it, hung or is gone.
async function ask(server: Server, method: string, path: string, body?: unknown, signal = AbortSignal.timeout(5_000)): Promise<{ status: number; data?: unknown }> {
  try {
    const res = await fetch(`${server.url}${path}`, { method, headers: { authorization: server.auth, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal })
    return { status: res.status, data: res.ok ? parseJson(await res.text())?.['data'] : void (await res.body?.cancel()) }
  } catch {
    return { status: 0 }
  }
}

// Where the app's MCP server stands in it: connected, failed, or still connecting.
async function gatewayStatus(server: Server, cwd: string, signal?: AbortSignal): Promise<string | undefined> {
  const { data } = await ask(server, 'GET', `/api/mcp?directory=${encodeURIComponent(cwd)}`, undefined, signal)
  return Array.isArray(data) ? (data as { name?: string; status?: { status?: string } }[]).find((s) => s.name === GATEWAY_NAME)?.status?.status : undefined
}

// The person's logins in OpenCode, as a list of ids, the one in use last: a new one, one that ended or
// another chosen makes another list. A server read its providers with those there when it opened.
async function loginsOf(server: Server, signal?: AbortSignal): Promise<string | undefined> {
  const { data } = await ask(server, 'GET', '/api/credential', undefined, signal)
  return Array.isArray(data) ? (data as { id?: unknown }[]).map((c) => String(c?.id)).join() : undefined
}

// Until the app's MCP server is connected (or failed): V2 doesn't wait for it before the
// first step, so a turn started right away often doesn't see the app's tools. "Connected"
// comes a moment before the tools reach the turn's list. From 2.2.7 on each step takes the tools of
// the servers connected by then (and waits 2 s at most for the others, too little for a slow computer);
// before it the list follows 100 ms or more behind: against v2.2.0, 300 ms was enough in every try, so
// the turn waits a little more than that.
const MCP_SETTLE_MS = 500
export function stepTakesTools(version: unknown): boolean {
  const [major = 0, minor = 0, patch = 0] = typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : []
  return major > 2 || (major === 2 && (minor > 2 || (minor === 2 && patch >= 7)))
}
async function mcpSettleMs(server: Server, signal: AbortSignal): Promise<number> {
  try {
    const res = await fetch(`${server.url}/api/info`, { headers: { authorization: server.auth }, signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]) })
    return stepTakesTools(((await res.json()) as { version?: unknown }).version) ? 0 : MCP_SETTLE_MS
  } catch {
    return MCP_SETTLE_MS // an older server, without /api/info
  }
}
async function mcpReady(server: Server, cwd: string, signal: AbortSignal): Promise<void> {
  for (let i = 0; i < 200 && !signal.aborted && server.alive(); i++) {
    const status = await gatewayStatus(server, cwd, AbortSignal.any([signal, AbortSignal.timeout(10_000)]))
    if (status === 'connected') {
      const ms = await mcpSettleMs(server, signal)
      if (ms) await new Promise((r) => setTimeout(r, ms))
      return
    }
    if (status === 'failed') return
    await new Promise((r) => setTimeout(r, 50))
  }
}

// The variant the turn runs its model with. A server still loading its providers answers 503
// (seen on v2.3.2, on a busy machine): asked again for a while. With no answer, or for a model
// that already names its variant, none: the turn runs the model as it is.
const VARIANT_WAIT_MS = 15_000
async function turnVariant(server: Server, turn: Pick<Turn, 'model' | 'effort' | 'cwd' | 'signal'>): Promise<string | undefined> {
  if (turn.model.includes('#')) return undefined
  const until = Date.now() + VARIANT_WAIT_MS
  while (!turn.signal.aborted && Date.now() < until) {
    const { status, data } = await ask(server, 'GET', `/api/model?directory=${encodeURIComponent(turn.cwd)}`, undefined, AbortSignal.any([turn.signal, AbortSignal.timeout(Math.max(1, until - Date.now()))]))
    if (data) return opencodeVariant(turn.effort, modelVariants({ data }, turn.model))
    if (status !== 503) return undefined // gone, never answered, or without this list: waiting won't bring it
    await new Promise((r) => setTimeout(r, 250))
  }
  return undefined
}

// What the turn's server tells of its session while `opencode run` drives it (GET /api/event, server-sent
// events), one JSON event per line for the parser: a text's and a thought's pieces, as the model writes
// them. `run` prints each one only once it's whole. A server without the stream, or one that drops it,
// costs only those pieces: `run` still gives every part.
const PIECE = /"type":"session\.(text|reasoning)\.(started|delta)"/
async function* serverEvents(server: Server, session: string, signal: AbortSignal): AsyncIterable<string> {
  try {
    const res = await fetch(`${server.url}/api/event`, { headers: { authorization: server.auth }, signal })
    if (!res.ok || !res.body) return
    const text = new TextDecoder()
    let rest = ''
    for await (const chunk of res.body) {
      const lines = (rest + text.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop()!
      for (const line of lines) if (line.startsWith('data:') && PIECE.test(line) && line.includes(`"sessionID":"${session}"`)) yield line.slice(5)
    }
  } catch {
    // it never answered, or dropped
  }
}

// A server waiting for its conversation's next reply holds about 390 MB, 180 once it has been idle for a
// minute and a half, against Claude Code's 140: one waits, two where there's memory to spare, and for
// less long. Past either it closes, and the next reply opens another and goes on from OpenCode's own
// database: about half a second, spent while the person types (see `rewarm`).
export const KEEP_IDLE_MS = 5 * 60_000
export const maxIdle = (memory = Math.min(totalmem(), process.constrainedMemory() || Infinity)): number => (memory >= 12 * 2 ** 30 ? 2 : 1)

interface Kept {
  session: string // OpenCode's id for it
  shape?: TurnShape // its last turn's settings, to open its server again; none yet right after the app starts
  server?: Server
  timer?: NodeJS.Timeout // its server waiting for the next reply
  usedAt: number
  running?: boolean // in a reply
  busy?: Promise<void> // its server opening ahead of the next reply
}

// The turns on OpenCode 2, each through `opencode run` against a private server of the app's. A turn
// with a session keeps both for the next one: the server open for a while, and the session in OpenCode's
// database until the app lets it go. The rest leave nothing behind. A server holds one agent's
// instructions and one conversation's gateway address, so it is never shared.
export class OpencodeV2 {
  private readonly kept = new Map<string, Kept>() // by the app's id for the session
  private readonly servers = new Set<Server>()
  private readonly made = new Set<string>() // the sessions of this run of the app
  private readonly doomed = new Set<string>() // to delete, with no server open to ask
  private readonly removing = new Set<Promise<void>>()
  private readonly file: string

  constructor(
    private readonly bin: () => string | undefined,
    private readonly appDir: string,
    private readonly shellEnv: () => Promise<NodeJS.ProcessEnv>
  ) {
    this.file = join(appDir, 'v2', 'sessions.json')
  }

  async *run(bin: string, turn: Turn): AsyncIterable<EngineEvent> {
    const { prompt: _p, blocks: _b, images: _i, signal, session: plan, ...shape } = turn
    let input: Pick<Turn, 'prompt' | 'images'> = turn
    let k = plan?.resume ? this.kept.get(plan.id) : undefined
    if (k) {
      k.running = true
      await Promise.race([k.busy, new Promise((r) => signal.addEventListener('abort', r, { once: true }))])
      clearTimeout(k.timer)
      k.timer = undefined
      k.shape = shape
    }
    const setup = await this.setup(bin, shape)
    let before = k?.server && (await this.current(k.server, k.session, shape, setup.key))
    if (k?.server && !before) {
      void k.server.close()
      k.server = undefined
    }
    const server = k?.server ?? (await this.open(bin, shape, setup, signal))
    const over = new AbortController()
    let session = k?.session
    let goesOn = false
    try {
      if (!server) {
        yield { type: 'error', message: L('core.engines.opencodeV2.opencodeDidntStartItsServer') }
        return
      }
      if (signal.aborted) return
      if (k && !before) before = sessionUsage((await ask(server, 'GET', `/api/session/${k.session}`)).data)
      if (plan && !before) {
        // Its first turn, or OpenCode no longer has it (the person deleted it): then the whole conversation goes again.
        if (plan.resume) input = plan.whole ?? turn
        if (k) {
          this.kept.delete(plan.id)
          await this.forget(k.session, server)
        }
        const id = await this.begin(server, shape.cwd)
        k = id ? { session: id, shape, usedAt: Date.now(), running: true } : undefined // can't be kept: it goes as a turn with no session
        if (k) this.kept.set(plan.id, k)
        session = id
      }
      session ??= this.note(newSession())
      let done: Extract<EngineEvent, { type: 'done' }> | undefined
      let counted = 0
      let context = 0 // what the last step saw
      for await (const ev of runCli({ bin, args: opencodeV2Args({ model: turn.model, images: input.images }, session, server.url, server.variant), stdin: input.prompt, cwd: turn.cwd, signal, parser: opencodeParser(), env: server.env, also: serverEvents(server, session, over.signal) })) {
        if (ev.type === 'done') {
          done = ev
          continue
        }
        if (ev.type === 'progress') {
          context = ev.tokens - counted
          counted = ev.tokens
        }
        // Stopped, V2 reports the dropped connection to its server: not the turn's error.
        if (!(ev.type === 'error' && signal.aborted)) yield ev
      }
      const used = sessionUsage((await ask(server, 'GET', `/api/session/${session}`)).data)
      const usage = used && grewBy(used, before)
      // Kept only after a clean reply, and while it's small enough for the app to go on with it (see sessions.ts).
      goesOn = !!k && !!done && !!plan?.keep && !signal.aborted && context <= SESSION_MAX_CONTEXT
      if (done) yield { ...done, ...(usage ? { usage } : {}), ...(k ? { context } : {}) }
      // Stopped mid-turn: what it used so far still counts against the limit.
      else if (usage) yield { type: 'progress', tokens: usage.inputTokens + usage.outputTokens, cacheRead: usage.cacheReadTokens }
    } finally {
      over.abort()
      if (k) k.running = false
      if (goesOn && k && server && this.kept.get(plan!.id) === k) {
        k.server = server
        this.park(k)
      } else {
        // The turn is the app's, not the person's: it leaves nothing in their OpenCode history.
        if (k && this.kept.get(plan!.id) === k) this.kept.delete(plan!.id)
        if (session) await this.forget(session, server)
        await server?.close()
      }
      this.sweep()
    }
  }

  // What a server for these settings is started with. The key has all of it, and which file the program
  // is: a provider or a key the person changed, or an update of OpenCode, opens another.
  private async setup(bin: string, shape: TurnShape): Promise<{ key: string; env: NodeJS.ProcessEnv }> {
    const shell = await this.shellEnv()
    const config = JSON.stringify(opencodeV2Config(shape, userOpencodeProviders(undefined, true)))
    let file: number[] = []
    try {
      const { ino, size, mtimeMs } = statSync(bin)
      file = [ino, size, mtimeMs]
    } catch {
      // gone: the start says so
    }
    return { key: JSON.stringify([bin, file, shape.cwd, shape.model, shape.effort, shell, config]), env: { ...process.env, ...shell, ...opencodeV2Env(this.appDir), PWD: shape.cwd, OPENCODE_CONFIG_CONTENT: config } }
  }

  private async start(bin: string, env: NodeJS.ProcessEnv, cwd: string, key?: string): Promise<Server | undefined> {
    const server = await startServer(bin, env, cwd, key)
    if (!server) return undefined
    this.servers.add(server)
    void server.exited.then(() => this.servers.delete(server))
    return server
  }

  // A server ready for these settings' turns: the app's tools in, the model's variant known.
  private async open(bin: string, shape: TurnShape, setup: { key: string; env: NodeJS.ProcessEnv }, signal: AbortSignal): Promise<Server | undefined> {
    const server = await this.start(bin, setup.env, shape.cwd, setup.key)
    if (!server) return undefined
    if (shape.mcpUrl) await mcpReady(server, shape.cwd, signal)
    server.variant = await turnVariant(server, { ...shape, signal })
    server.logins = await loginsOf(server)
    return server
  }

  // Whether an open server can take its session's next turn: what the session used so far, or undefined
  // when it was started with something else, a login changed, or it doesn't answer as it should.
  private async current(server: Server, session: string, shape: TurnShape, key: string): Promise<Usage | undefined> {
    if (!server.alive() || server.key !== key || server.logins === undefined) return undefined
    const soon = AbortSignal.timeout(3_000) // one that hung is left for another
    const [{ data }, logins, gateway] = await Promise.all([ask(server, 'GET', `/api/session/${session}`, undefined, soon), loginsOf(server, soon), shape.mcpUrl ? gatewayStatus(server, shape.cwd, soon) : 'connected'])
    return logins === server.logins && gateway === 'connected' ? sessionUsage(data) : undefined
  }

  // A session of OpenCode's to keep: archived, so it stays out of the lists of the person's own
  // OpenCode, and with a title, as in opencodeV2Args. Undefined when the server can't do that.
  private async begin(server: Server, cwd: string): Promise<string | undefined> {
    if (server.logins === undefined) return undefined
    const id = this.note(newSession())
    await ask(server, 'POST', '/api/session', { id, title: OPENCODE_TITLE, location: { directory: cwd } })
    await ask(server, 'PATCH', `/api/session/${id}`, { archived: true })
    const { data } = await ask(server, 'GET', `/api/session/${id}`)
    if ((data as { time?: { archived?: unknown } } | undefined)?.time?.archived) return id
    await this.forget(id, server)
    return undefined
  }

  // Its server waits for the next turn, for a while. Past the cap, the ones waiting longest close.
  private park(k: Kept): void {
    clearTimeout(k.timer)
    k.usedAt = Date.now()
    k.timer = setTimeout(() => this.unpark(k), KEEP_IDLE_MS)
    k.timer.unref()
    const idle = [...this.kept.values()].filter((x) => x.timer).sort((a, b) => a.usedAt - b.usedAt)
    for (const x of idle.slice(0, Math.max(0, idle.length - maxIdle()))) this.unpark(x)
  }

  private unpark(k: Kept): void {
    clearTimeout(k.timer)
    k.timer = undefined
    void k.server?.close()
    k.server = undefined
  }

  // The session's server open ahead of its next turn, if it closed.
  rewarm(id: string): void {
    const k = this.kept.get(id)
    const bin = this.bin()
    if (!k?.shape || !bin || k.running || k.busy) return
    if (k.server?.alive()) return this.park(k) // open already: it waits a while longer
    const shape = k.shape
    k.busy = (async () => {
      const server = await this.open(bin, shape, await this.setup(bin, shape), AbortSignal.timeout(30_000))
      if (this.kept.get(id) !== k) return void server?.close()
      k.server = server
      if (server && !k.running) this.park(k)
    })()
      .catch(() => {})
      .finally(() => (k.busy = undefined))
  }

  // The sessions of the app's last run that it goes on with; `clean` deletes the others.
  saved(id: string): { session: string } | undefined {
    const k = this.kept.get(id)
    return k && { session: k.session }
  }

  restore(id: string, state: unknown): boolean {
    const session = (state as { session?: unknown } | null | undefined)?.session
    if (typeof session !== 'string' || !session.startsWith(PREFIX)) return false
    this.kept.set(id, { session, usedAt: Date.now() })
    return true
  }

  clean(): void {
    const goOn = new Set([...this.kept.values()].map((k) => k.session))
    for (const s of this.noted()) if (!goOn.has(s) && !this.made.has(s)) this.doomed.add(s)
    this.sweep()
  }

  release(id: string): void {
    const k = this.kept.get(id)
    if (!k) return
    this.kept.delete(id)
    clearTimeout(k.timer)
    this.removes(
      (async () => {
        await k.busy
        await this.forget(k.session, k.server)
        await k.server?.close()
      })()
    )
  }

  async settle(): Promise<void> {
    while (this.removing.size) await Promise.all([...this.removing])
  }

  dispose(): void {
    for (const k of this.kept.values()) clearTimeout(k.timer)
    this.kept.clear()
    for (const s of this.servers) s.killNow()
  }

  // ---- the app's sessions in OpenCode's database, which is the person's ----

  // Written down as they're made, so that one left by an app that was killed is deleted at its next start.
  private noted(): string[] {
    try {
      const ids: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      return Array.isArray(ids) ? ids.filter((s): s is string => typeof s === 'string' && s.startsWith(PREFIX)) : []
    } catch {
      return []
    }
  }

  private note(session: string, gone = false): string {
    this.made.add(session)
    try {
      mkdirSync(join(this.appDir, 'v2'), { recursive: true })
      writeFileSync(this.file, JSON.stringify([...this.noted().filter((s) => s !== session), ...(gone ? [] : [session])]))
    } catch (e) {
      console.error('[opencode] sessions', e)
    }
    return session
  }

  private async remove(server: Server, session: string): Promise<boolean> {
    const { status } = await ask(server, 'DELETE', `/api/session/${session}`)
    if (status !== 204 && status !== 200 && status !== 404) return false
    this.note(session, true)
    return true
  }

  // Deleted through the server at hand, or one opened for it a little later.
  private async forget(session: string, server?: Server): Promise<void> {
    if (server?.alive() && (await this.remove(server, session))) return
    this.doomed.add(session)
    this.sweep()
  }

  // One that can't be deleted now stays written down: the app's next start tries again.
  private sweeping = false
  private sweep(): void {
    const bin = this.bin()
    if (!bin || this.sweeping || !this.doomed.size) return // at the app's start it may not be found yet: the next turn tries again
    this.sweeping = true
    this.removes(
      (async () => {
        const env = { ...process.env, ...(await this.shellEnv()), ...opencodeV2Env(this.appDir), OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeV2Config({ system: '' })) }
        const server = await this.start(bin, env, this.appDir)
        for (const s of this.doomed) {
          this.doomed.delete(s)
          if (server) await this.remove(server, s)
        }
        await server?.close()
      })().finally(() => {
        this.sweeping = false
        this.sweep() // those let go meanwhile
      })
    )
  }

  private removes(job: Promise<void>): void {
    const gone = job.catch((e: unknown) => console.error('[opencode] sessions', e)).finally(() => this.removing.delete(gone))
    this.removing.add(gone)
  }
}
