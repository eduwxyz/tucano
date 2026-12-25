import { execFile, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { GATEWAY_NAME } from './claude'
import { num, parseJson, runCli } from './cli'
import { opencodeParser, userOpencodeProviders } from './opencode'
import type { EngineEvent, Turn, Usage } from './types'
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

// The turn runs on a private server of its own (see runOpencodeV2), so it never starts or
// fights over the person's background service. The app picks the session id, so the
// session can be read and deleted even when the turn is stopped early. The agent's effort
// goes with the model, as one of its variants (see opencodeVariant). It has a title: without one
// OpenCode asks the model for it, one more call on every reply, for a session deleted right after.
export function opencodeV2Args(turn: Pick<Turn, 'model' | 'images'>, session: string, server: string, variant?: string): string[] {
  return ['run', '--server', server, '--thinking', '--format', 'json', '--agent', 'tucano', '-m', variant ? `${turn.model}#${variant}` : turn.model, '--session', session, '--title', 'Tucano', ...(turn.images ?? []).filter((i) => existsSync(i.path)).flatMap((i) => ['-f', i.path])]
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

// What a session used, from `opencode session export`: V2's stream leaves out the
// step_finish of the last step, so the stream alone undercounts the turn.
export function sessionUsage(exported: string): Usage | undefined {
  const info = parseJson(exported)?.['info'] as Record<string, unknown> | undefined
  const t = info?.['tokens'] as Record<string, unknown> | undefined
  if (!t) return undefined
  const cache = (t['cache'] ?? {}) as Record<string, unknown>
  const cost = num(info!['cost'])
  return {
    inputTokens: num(t['input']) + num(cache['read']) + num(cache['write']),
    cacheReadTokens: num(cache['read']),
    outputTokens: num(t['output']) + num(t['reasoning']),
    ...(cost ? { apiCostUsd: cost } : {})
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

// `opencode serve` on a free local port, with a password of the turn's own.
async function startServer(bin: string, env: NodeJS.ProcessEnv, cwd: string): Promise<{ url?: string; stop: () => Promise<void> }> {
  const s = spawnable(bin, ['serve', '--hostname', '127.0.0.1', '--port', '0'])
  const child = spawn(s.file, s.args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: s.verbatim })
  const exited = new Promise<void>((resolve) => child.on('close', () => resolve()))
  // With the app's MCP connection open it can linger on SIGTERM; the turn waits for it to end.
  const stop = async (): Promise<void> => {
    if (child.exitCode !== null || child.signalCode !== null) return
    // On Windows the server may sit behind cmd.exe or a node wrapper: only killing the tree reaches it.
    if (isWin && child.pid) killTree(child.pid)
    else child.kill('SIGTERM')
    const kill = setTimeout(() => child.kill('SIGKILL'), 2_000)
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
      const m = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(out)
      if (m) done(m[1])
    }
    const timer = setTimeout(() => done(undefined), 20_000)
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('close', () => done(undefined))
  })
  return { url, stop }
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
const basicAuth = (password: string): string => `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
async function mcpSettleMs(server: string, password: string, signal: AbortSignal): Promise<number> {
  try {
    const res = await fetch(`${server}/api/info`, { headers: { authorization: basicAuth(password) }, signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]) })
    return stepTakesTools(((await res.json()) as { version?: unknown }).version) ? 0 : MCP_SETTLE_MS
  } catch {
    return MCP_SETTLE_MS // an older server, without /api/info
  }
}
async function mcpReady(server: string, password: string, cwd: string, signal: AbortSignal): Promise<void> {
  const auth = basicAuth(password)
  for (let i = 0; i < 200 && !signal.aborted; i++) {
    try {
      const res = await fetch(`${server}/api/mcp?directory=${encodeURIComponent(cwd)}`, { headers: { authorization: auth }, signal })
      const body = (await res.json()) as { data?: { name?: string; status?: { status?: string } }[] }
      const status = body.data?.find((s) => s.name === GATEWAY_NAME)?.status?.status
      if (status === 'connected') {
        const ms = await mcpSettleMs(server, password, signal)
        if (ms) await new Promise((r) => setTimeout(r, ms))
        return
      }
      if (status === 'failed') return
    } catch {
      // not answering yet
    }
    await new Promise((r) => setTimeout(r, 50))
  }
}

// The variant the turn runs its model with. A server still loading its providers answers 503
// (seen on v2.3.2, on a busy machine): asked again for a while. With no answer, or for a model
// that already names its variant, none: the turn runs the model as it is.
const VARIANT_WAIT_MS = 15_000
async function turnVariant(server: string, password: string, turn: Pick<Turn, 'model' | 'effort' | 'cwd' | 'signal'>): Promise<string | undefined> {
  if (turn.model.includes('#')) return undefined
  const until = Date.now() + VARIANT_WAIT_MS
  while (!turn.signal.aborted && Date.now() < until) {
    try {
      const res = await fetch(`${server}/api/model?directory=${encodeURIComponent(turn.cwd)}`, { headers: { authorization: basicAuth(password) }, signal: AbortSignal.any([turn.signal, AbortSignal.timeout(Math.max(1, until - Date.now()))]) })
      if (res.ok) return opencodeVariant(turn.effort, modelVariants(await res.json(), turn.model))
      if (res.status !== 503) return undefined // a server without this list: waiting won't bring it
    } catch {
      return undefined // the server is gone, or never answered
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  return undefined
}

// What the turn's server tells of its session while `opencode run` drives it (GET /api/event, server-sent
// events), one JSON event per line for the parser: a text's and a thought's pieces, as the model writes
// them. `run` prints each one only once it's whole. A server without the stream, or one that drops it,
// costs only those pieces: `run` still gives every part.
const PIECE = /"type":"session\.(text|reasoning)\.(started|delta)"/
async function* serverEvents(server: string, password: string, session: string, signal: AbortSignal): AsyncIterable<string> {
  try {
    const res = await fetch(`${server}/api/event`, { headers: { authorization: basicAuth(password) }, signal })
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

export async function* runOpencodeV2(path: string, turn: Turn, appDir: string, shellEnv: NodeJS.ProcessEnv): AsyncIterable<EngineEvent> {
  const password = randomBytes(24).toString('hex')
  const env = { ...process.env, ...shellEnv, ...opencodeV2Env(appDir), PWD: turn.cwd, OPENCODE_SERVER_PASSWORD: password, OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeV2Config(turn, userOpencodeProviders(undefined, true))) }
  const session = `ses_tucano${randomUUID().replaceAll('-', '')}`
  const server = await startServer(path, env, turn.cwd)
  const over = new AbortController()
  try {
    if (!server.url) {
      yield { type: 'error', message: L('core.engines.opencodeV2.opencodeDidntStartItsServer') }
      return
    }
    if (turn.mcpUrl) await mcpReady(server.url, password, turn.cwd, turn.signal)
    const variant = await turnVariant(server.url, password, turn)
    if (turn.signal.aborted) return
    let done: Extract<EngineEvent, { type: 'done' }> | undefined
    for await (const ev of runCli({ bin: path, args: opencodeV2Args(turn, session, server.url, variant), stdin: turn.prompt, cwd: turn.cwd, signal: turn.signal, parser: opencodeParser(), env, also: serverEvents(server.url, password, session, over.signal) })) {
      if (ev.type === 'done') done = ev
      // Stopped, V2 reports the dropped connection to its server: not the turn's error.
      else if (!(ev.type === 'error' && turn.signal.aborted)) yield ev
    }
    const usage = sessionUsage(await cli(path, ['session', 'export', session, '--server', server.url], env, turn.cwd))
    if (done) yield usage ? { ...done, usage } : done
    // Stopped mid-turn: what it used so far still counts against the limit.
    else if (usage) yield { type: 'progress', tokens: usage.inputTokens + usage.outputTokens, cacheRead: usage.cacheReadTokens }
  } finally {
    over.abort()
    // The turn is the app's, not the person's: it leaves nothing in their OpenCode history.
    if (server.url) await cli(path, ['session', 'delete', session, '--server', server.url], env, turn.cwd)
    await server.stop()
  }
}
