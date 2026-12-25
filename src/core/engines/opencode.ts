import { copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, type Stats } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { GATEWAY_NAME } from './claude'
import { lastLines, num, parseJson, runCli, type Parser } from './cli'
import { OpencodeV2, opencodeMajor, opencodeV2Usage, stepTakesTools } from './opencode-v2'
import type { Engine, EngineEvent, Turn } from './types'
import { L } from '../../shared/lang'

// OpenCode reads AGENTS.md, plugins, agents, commands, skills and MCP servers
// from the user's config dir, and keeps every session in its data dir. So the
// app runs it with dirs of its own (XDG_*), and brings in only the person's
// logins (auth.json, linked so a refreshed login stays theirs: linkAuth) and the
// providers in their opencode.json (a company gateway, a custom endpoint).
// The cache (the model catalog, provider packages) stays the user's: the same
// models `opencode models` lists, without downloading them again.
export function opencodeHome(appDir: string, userData = join(process.env['XDG_DATA_HOME'] || join(homedir(), '.local', 'share'), 'opencode')): Record<string, string> {
  const dirs = { XDG_CONFIG_HOME: join(appDir, 'config'), XDG_DATA_HOME: join(appDir, 'data'), XDG_STATE_HOME: join(appDir, 'state') }
  for (const d of Object.values(dirs)) mkdirSync(join(d, 'opencode'), { recursive: true })
  linkAuth(join(userData, 'auth.json'), join(dirs.XDG_DATA_HOME, 'opencode', 'auth.json'))
  return dirs
}

export interface LinkOps {
  symlink: (src: string, dest: string) => void
  link: (src: string, dest: string) => void
}
const fsLinks: LinkOps = { symlink: (s, d) => symlinkSync(s, d), link: (s, d) => linkSync(s, d) }
const code = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | undefined)?.code
const stat = (path: string, follow: boolean): Stats | undefined => {
  try {
    return follow ? statSync(path) : lstatSync(path)
  } catch {
    return undefined
  }
}

// The person's auth.json in the app's data dir: a symlink; on Windows without Developer
// Mode (EPERM) a hardlink; on another volume, a copy. A copy (or a hardlink OpenCode
// came apart from by rewriting the file) is copied again when theirs is newer, a new
// login; one the app's OpenCode refreshed since stays. A copy goes to a temp file and is
// renamed in, so it never writes through a link into the person's own file, and a link
// another turn made first (EEXIST) is left as it is.
export function linkAuth(src: string, dest: string, ops: LinkOps = fsLinks): void {
  const from = stat(src, true)
  if (!from) return
  const copyIn = (): void => {
    const temp = `${dest}.tucano-${process.pid}.tmp`
    copyFileSync(src, temp)
    renameSync(temp, dest)
  }
  if (stat(dest, false)) {
    const to = stat(dest, true)
    if (!to) rmSync(dest, { force: true }) // a link to a file that's gone: made again below
    else if ((to.ino === from.ino && to.dev === from.dev) || to.mtimeMs >= from.mtimeMs) return
    else return copyIn()
  }
  try {
    ops.symlink(src, dest)
  } catch (e) {
    if (code(e) === 'EEXIST') return
    try {
      ops.link(src, dest)
    } catch (e2) {
      if (code(e2) === 'EEXIST') return
      copyIn()
    }
  }
}

// The providers block of the user's opencode.json(c): where their models come
// from. The rest (agents, plugins, MCP servers, instructions) stays out. V2 also
// reads its own shape: `providers`, and `policies` on which providers to use.
export function userOpencodeProviders(dir = join(process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config'), 'opencode'), v2 = false): Record<string, unknown> {
  for (const name of ['opencode.jsonc', 'opencode.json']) {
    try {
      const c = JSON.parse(stripJsonComments(readFileSync(join(dir, name), 'utf8'))) as Record<string, unknown>
      const out: Record<string, unknown> = {}
      for (const k of ['provider', 'enabled_providers', 'disabled_providers', ...(v2 ? ['providers'] : [])]) if (c[k] !== undefined) out[k] = c[k]
      const policies = v2 && Array.isArray(c['policies']) ? c['policies'].filter((p) => (p as Record<string, unknown> | null)?.['action'] === 'provider.use') : []
      if (policies.length) out['policies'] = policies
      return out
    } catch {
      // not there, or not readable: next
    }
  }
  return {}
}

// JSONC to JSON: comments and trailing commas out, strings left alone.
export function stripJsonComments(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2)
      if (i < 0) break
      i++
    } else out += c
  }
  return out.replace(/,(\s*[}\]])/g, '$1')
}

// The whole setup goes in OPENCODE_CONFIG_CONTENT: of the built-in tools only `read`,
// kept to the agent's own folder (the turn's cwd); the app's gateway as the only MCP
// server and its tools allowed, web fetch and search only when the agent has the web,
// the system prompt as the agent's own, and nothing shared.
// `read` is there for OpenCode's free models (opencode/…-free): their server refuses a call
// that doesn't offer it ("Free usage limit reached. Free models work in OpenCode"), and a
// tool that's denied is left out of the call. Outside the folder it's denied
// (external_directory), so the person's files stay out of reach as before.
export function opencodeConfig(turn: Pick<Turn, 'system' | 'mcpUrl' | 'web'>, providers: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    $schema: 'https://opencode.ai/config.json',
    ...providers,
    share: 'disabled',
    autoupdate: false,
    snapshot: false,
    mcp: turn.mcpUrl ? { [GATEWAY_NAME]: { type: 'remote', url: turn.mcpUrl, enabled: true } } : {},
    tools: { '*': false, read: true, [`${GATEWAY_NAME}_*`]: true, webfetch: !!turn.web, websearch: !!turn.web },
    permission: { read: 'allow', external_directory: 'deny' },
    agent: { tucano: { mode: 'primary', prompt: turn.system } }
  }
}

// Its errors logged to stderr: a model call that fails is only logged, and `run` waits on without
// exiting (see opencodeParser's stderr).
export const OPENCODE_LOGS = ['--print-logs', '--log-level', 'ERROR']

// The model's reasoning only comes as `reasoning` parts of its own with `--thinking`: without
// it the CLI leaves them out of the JSON altogether (see opencodeParser). Pi's flag takes
// the effort (`--thinking <level>`); OpenCode's is on or off.
// The session has a title: without one OpenCode asks the model for it, one more call on every reply,
// for a title nobody sees.
export const OPENCODE_TITLE = 'Tucano'
export function opencodeArgs(turn: Pick<Turn, 'model' | 'images'>): string[] {
  return ['run', ...OPENCODE_LOGS, '--pure', '--thinking', '--format', 'json', '--agent', 'tucano', '-m', turn.model, '--title', OPENCODE_TITLE, ...(turn.images ?? []).filter((i) => existsSync(i.path)).flatMap((i) => ['-f', i.path])]
}

// The free models (opencode/…-free) answer only a call that looks like OpenCode's own app's (see
// opencodeConfig), and only up to their free usage limit: past it, or if OpenCode asks more of the call,
// "Free usage limit reached. Free models work in OpenCode".
const FREE_ONLY = /free models work in opencode|free usage limit/i
const FREE_UPGRADE = /opencode [\d.]+ or newer is required to use the free tier/i
// How long a failed model call may still go on (OpenCode retrying) before the turn stops.
export const OPENCODE_ERROR_WAIT_MS = 30_000

// A model call that failed, from its log line: `level=ERROR … message="stream error" … error.error="…"`.
export function opencodeStreamError(line: string): { message: string; waitMs: number } | undefined {
  if (!/level=ERROR/.test(line) || !/message="stream error"/.test(line)) return undefined
  const said = /error\.error="((?:[^"\\]|\\.)*)"/.exec(line)?.[1]?.replace(/\\"/g, '"').replace(/^AI_APICallError:\s*/, '').trim()
  if (said && FREE_UPGRADE.test(said))
    return {
      message: L('core.engines.opencode.yourOpencodeNeedsAnUpdate', { said }),
      waitMs: 0
    }
  if (said && FREE_ONLY.test(said))
    return {
      message: L('core.engines.opencode.opencodeRefusedTheFreeModel', { said }),
      waitMs: 0
    }
  return { message: L('core.engines.opencode.modelFailedInOpencodeError', { said, hasSaid: !!said }), waitMs: OPENCODE_ERROR_WAIT_MS }
}

// One JSON event per line: step_start, text (a whole part), reasoning (a whole part, with
// `--thinking`), tool_use, step_finish (with tokens), error. On OpenCode 2 the turn's server adds a
// part's pieces as the model writes them (session.text.delta, session.reasoning.delta: see serverEvents
// in opencode-v2.ts); then the whole part gives only what its pieces didn't, so nothing is said twice.
export function opencodeParser(): Parser {
  const said = { text: '', thinking: '' }
  // Parts whose pieces came, by kind, message and place in it, and how much of each was given.
  const pieces = new Map<string, string>()
  const whole = new Map<string, number>() // parts that came whole, by kind and message: they come in their order
  let input = 0
  let output = 0
  let cacheRead = 0
  let cost = 0
  let failed = false

  // Thoughts stay apart from the reply's text. In both, one empty line between parts.
  const say = (type: 'text' | 'thinking', words: string, goesOn = false): EngineEvent[] => {
    if (!words) return []
    const delta = !goesOn && said[type] ? `\n\n${words}` : words
    said[type] += delta
    return [{ type, delta }]
  }
  const wholePart = (type: 'text' | 'thinking', part: Record<string, unknown>): EngineEvent[] => {
    if (typeof part['text'] !== 'string') return []
    const of = `${type} ${String(part['messageID'])}`
    const at = whole.get(of) ?? 0
    whole.set(of, at + 1)
    const given = pieces.get(`${of} ${at}`)
    if (!given) return say(type, part['text'])
    return part['text'].startsWith(given) ? say(type, part['text'].slice(given.length), true) : []
  }
  // A part's beginning, then its pieces. One the CLI gave whole already, or whose beginning
  // wasn't seen, is left to it.
  const piece = (type: 'text' | 'thinking', begins: boolean, data: Record<string, unknown>): EngineEvent[] => {
    const of = `${type} ${String(data['assistantMessageID'])}`
    const key = `${of} ${String(data['ordinal'])}`
    if (num(data['ordinal']) < (whole.get(of) ?? 0)) return []
    if (begins) pieces.set(key, '')
    const given = pieces.get(key)
    if (begins || given === undefined || typeof data['delta'] !== 'string') return []
    pieces.set(key, given + data['delta'])
    return say(type, data['delta'], !!given)
  }

  return {
    stderr: opencodeStreamError,
    line(line) {
      const ev = parseJson(line)
      if (!ev) return []
      const out: EngineEvent[] = []
      const part = (ev['part'] ?? {}) as Record<string, unknown>
      const live = /^session\.(text|reasoning)\.(started|delta)$/.exec(String(ev['type']))
      if (live) return piece(live[1] === 'text' ? 'text' : 'thinking', live[2] === 'started', (ev['data'] ?? {}) as Record<string, unknown>)
      if (ev['type'] === 'text') out.push(...wholePart('text', part))
      else if (ev['type'] === 'reasoning') out.push(...wholePart('thinking', part))
      else if (ev['type'] === 'tool_use') {
        const input = ((part['state'] as Record<string, unknown> | undefined)?.['input'] ?? {}) as Record<string, unknown>
        if (part['tool'] === 'webfetch') out.push({ type: 'web', action: 'fetch', detail: String(input['url'] ?? '') })
        else if (part['tool'] === 'websearch') out.push({ type: 'web', action: 'search', detail: String(input['query'] ?? '') })
      } else if (ev['type'] === 'step_finish') {
        const t = (part['tokens'] ?? {}) as Record<string, unknown>
        const cache = (t['cache'] ?? {}) as Record<string, unknown>
        cacheRead += num(cache['read'])
        input += num(t['input']) + num(cache['read']) + num(cache['write'])
        output += num(t['output']) + num(t['reasoning'])
        cost += num(part['cost'])
        out.push({ type: 'progress', tokens: input + output, cacheRead })
      } else if (ev['type'] === 'error' && !failed) {
        failed = true
        const err = (ev['error'] ?? {}) as Record<string, unknown>
        const data = (err['data'] ?? {}) as Record<string, unknown>
        out.push({ type: 'error', message: String(data['message'] ?? err['message'] ?? err['name'] ?? L('core.engines.opencode.opencodeEndedWithAnError')) })
      }
      return out
    },
    end(code, stderr) {
      if (failed) return []
      if (code === 0) return [{ type: 'done', text: said.text, usage: { inputTokens: input, cacheReadTokens: cacheRead, outputTokens: output, ...(cost ? { apiCostUsd: cost } : {}) } }]
      const detail = lastLines(stderr)
      return [{ type: 'error', message: L('core.engines.opencode.opencodeExitedWithoutAReply', { code, hasCode: code != null }) + (detail ? `\n${detail}` : '') }]
    }
  }
}

// The model is "<provider>/<model>", as `opencode models` lists it. The installed
// version picks V1's way or V2's (see opencode-v2.ts), so an upgrade keeps the agents running.
export function opencodeEngine(bin: () => string | undefined, appDir: string, shellEnv: () => Promise<NodeJS.ProcessEnv> = async () => ({}), version: () => string | undefined = () => undefined): Engine {
  const v2 = new OpencodeV2(bin, appDir, shellEnv)
  return {
    id: 'opencode',
    // From the version whose steps take the app's tools by themselves on. V1 has no server for it.
    get sessions() {
      return stepTakesTools(version())
    },
    async *run(turn) {
      const path = bin()
      if (!path) {
        yield { type: 'error', message: L('core.engines.opencode.opencodeIsntInstalledSee') }
        return
      }
      // Provider keys may live in the user's shell, which an app opened from Finder doesn't get.
      if (opencodeMajor(version()) >= 2) {
        yield* v2.run(path, turn)
        return
      }
      // PWD too: OpenCode takes its folder (where `read` may go) from it, not from the process's cwd,
      // and the app's own PWD is wherever it was opened from (`/` from the Finder).
      const env = { ...process.env, ...(await shellEnv()), ...opencodeHome(appDir), PWD: turn.cwd, OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeConfig(turn, userOpencodeProviders())), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' }
      yield* runCli({ bin: path, args: opencodeArgs(turn), stdin: turn.prompt, cwd: turn.cwd, signal: turn.signal, parser: opencodeParser(), env })
    },
    // OpenCode 2's word on the Go subscription; V1 has none.
    async planUsage() {
      const path = bin()
      if (!path || opencodeMajor(version()) < 2) return undefined
      return opencodeV2Usage(path, appDir, await shellEnv())
    },
    rewarm: (id) => v2.rewarm(id),
    saved: (id) => v2.saved(id),
    restore: (id, state) => v2.restore(id, state),
    release: (id) => v2.release(id),
    clean: () => v2.clean(),
    settle: () => v2.settle(),
    dispose: () => v2.dispose()
  }
}
