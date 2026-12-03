import { execFile, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { GATEWAY_NAME } from './claude'
import { num, parseJson, runCli } from './cli'
import { opencodeParser, userOpencodeProviders } from './opencode'
import type { EngineEvent, Turn, Usage } from './types'
import type { CodexQuota } from '../../shared/types'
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
// session can be read and deleted even when the turn is stopped early.
export function opencodeV2Args(turn: Pick<Turn, 'model' | 'images'>, session: string, server: string): string[] {
  return ['run', '--server', server, '--format', 'json', '--agent', 'tucano', '-m', turn.model, '--session', session, ...(turn.images ?? []).filter((i) => existsSync(i.path)).flatMap((i) => ['-f', i.path])]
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
// comes a moment before the tools reach the turn's list; against v2.2.0, 300 ms after it
// was enough in every try, so the turn waits a little more than that.
const MCP_SETTLE_MS = 500
async function mcpReady(server: string, password: string, cwd: string, signal: AbortSignal): Promise<void> {
  const auth = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
  for (let i = 0; i < 70 && !signal.aborted; i++) {
    try {
      const res = await fetch(`${server}/api/mcp?directory=${encodeURIComponent(cwd)}`, { headers: { authorization: auth }, signal })
      const body = (await res.json()) as { data?: { name?: string; status?: { status?: string } }[] }
      const status = body.data?.find((s) => s.name === GATEWAY_NAME)?.status?.status
      if (status === 'connected') return void (await new Promise((r) => setTimeout(r, MCP_SETTLE_MS)))
      if (status === 'failed') return
    } catch {
      // not answering yet
    }
    await new Promise((r) => setTimeout(r, 150))
  }
}

export async function* runOpencodeV2(path: string, turn: Turn, appDir: string, shellEnv: NodeJS.ProcessEnv): AsyncIterable<EngineEvent> {
  const password = randomBytes(24).toString('hex')
  const env = { ...process.env, ...shellEnv, ...opencodeV2Env(appDir), PWD: turn.cwd, OPENCODE_SERVER_PASSWORD: password, OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeV2Config(turn, userOpencodeProviders(undefined, true))) }
  const session = `ses_tucano${randomUUID().replaceAll('-', '')}`
  const server = await startServer(path, env, turn.cwd)
  try {
    if (!server.url) {
      yield { type: 'error', message: L('O OpenCode não abriu o servidor dele para a resposta.', "OpenCode didn't start its server for the reply.") }
      return
    }
    if (turn.mcpUrl) await mcpReady(server.url, password, turn.cwd, turn.signal)
    if (turn.signal.aborted) return
    let done: Extract<EngineEvent, { type: 'done' }> | undefined
    for await (const ev of runCli({ bin: path, args: opencodeV2Args(turn, session, server.url), stdin: turn.prompt, cwd: turn.cwd, signal: turn.signal, parser: opencodeParser(), env })) {
      if (ev.type === 'done') done = ev
      // Stopped, V2 reports the dropped connection to its server: not the turn's error.
      else if (!(ev.type === 'error' && turn.signal.aborted)) yield ev
    }
    const usage = sessionUsage(await cli(path, ['session', 'export', session, '--server', server.url], env, turn.cwd))
    if (done) yield usage ? { ...done, usage } : done
    // Stopped mid-turn: what it used so far still counts against the limit.
    else if (usage) yield { type: 'progress', tokens: usage.inputTokens + usage.outputTokens, cacheRead: usage.cacheReadTokens }
  } finally {
    // The turn is the app's, not the person's: it leaves nothing in their OpenCode history.
    if (server.url) await cli(path, ['session', 'delete', session, '--server', server.url], env, turn.cwd)
    await server.stop()
  }
}
