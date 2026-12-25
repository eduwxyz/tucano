import { chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCli, type Parser } from '../src/core/engines/cli'
import { OPENCODE_ERROR_WAIT_MS, opencodeArgs, opencodeConfig, opencodeEngine, linkAuth, opencodeHome, opencodeParser, opencodeStreamError, stripJsonComments, userOpencodeProviders } from '../src/core/engines/opencode'
import type { EngineEvent } from '../src/core/engines/types'

// Lines recorded from `opencode run --format json` (1.15), trimmed.
const STEP = '{"type":"step_finish","part":{"type":"step-finish","reason":"tool-calls","tokens":{"total":222,"input":204,"output":18,"reasoning":0,"cache":{"write":0,"read":0}}}}'
const TOOL = '{"type":"tool_use","part":{"type":"tool","tool":"webfetch","state":{"status":"completed","input":{"url":"https://example.com"},"output":"..."}}}'
const TEXT = '{"type":"text","part":{"type":"text","text":"São 13:37 no Tucano."}}'
const LAST = '{"type":"step_finish","part":{"type":"step-finish","reason":"stop","tokens":{"total":306,"input":200,"output":60,"reasoning":10,"cache":{"write":0,"read":46}}}}'
const ERROR = '{"type":"error","error":{"name":"APIError","data":{"message":"Model not found: openai/gpt-9"}}}'
// Recorded from `opencode run --thinking --format json` (2.5.1), trimmed: a whole thought per part.
const THOUGHT = '{"type":"reasoning","part":{"type":"reasoning","text":"Sete mais cinco é doze; menos três, nove.","metadata":{"reasoningField":"reasoning_content"},"time":{"start":1796914157748,"end":1796914158050}}}'
const THOUGHT_2 = '{"type":"reasoning","part":{"type":"reasoning","text":"Deu nove: respondo só o número.","metadata":{"reasoningField":"reasoning_content"},"time":{"start":1796914158200,"end":1796914158400}}}'

describe('opencode', () => {
  it('turns its events into the engine events', () => {
    const p = opencodeParser()
    const events = [STEP, TOOL, TEXT, LAST].flatMap((l) => p.line(l))
    expect(events).toContainEqual({ type: 'web', action: 'fetch', detail: 'https://example.com' })
    expect(events).toContainEqual({ type: 'text', delta: 'São 13:37 no Tucano.' })
    expect(p.end(0, '')).toEqual([{ type: 'done', text: 'São 13:37 no Tucano.', usage: { inputTokens: 450, cacheReadTokens: 46, outputTokens: 88 } }])
  })

  it('sends what the model is thinking apart from what it says, one part per thought', () => {
    const p = opencodeParser()
    const events = [STEP, THOUGHT, TOOL, THOUGHT_2, TEXT, LAST].flatMap((l) => p.line(l))
    expect(events.filter((e) => e.type === 'thinking')).toEqual([
      { type: 'thinking', delta: 'Sete mais cinco é doze; menos três, nove.' },
      { type: 'thinking', delta: '\n\nDeu nove: respondo só o número.' }
    ])
    // Never merged into the reply: the thought is shown, not said.
    expect(events.filter((e) => e.type === 'text')).toEqual([{ type: 'text', delta: 'São 13:37 no Tucano.' }])
    expect(p.end(0, '')).toEqual([{ type: 'done', text: 'São 13:37 no Tucano.', usage: { inputTokens: 450, cacheReadTokens: 46, outputTokens: 88 } }])
  })

  // The lines of a run against v2.3.2, trimmed, with what the turn's server told of it as it went.
  const at = (messageID: string, ordinal: number): Record<string, unknown> => ({ sessionID: 'ses_1', assistantMessageID: messageID, ordinal })
  const begins = (kind: string, m: string, n = 0): string => JSON.stringify({ id: 'evt_1', type: `session.${kind}.started`, data: at(m, n) })
  const piece = (kind: string, delta: string, m: string, n = 0): string => JSON.stringify({ id: 'evt_2', type: `session.${kind}.delta`, data: { ...at(m, n), delta } })
  const whole = (type: string, text: string, messageID: string): string => JSON.stringify({ type, part: { id: 'prt_1', messageID, type, text } })
  const read = (lines: string[]): { text: string; thinking: string; done?: string; deltas: string[] } => {
    const p = opencodeParser()
    const events = lines.flatMap((l) => p.line(l))
    const of = (t: 'text' | 'thinking'): string => events.flatMap((e) => (e.type === t ? [e.delta] : [])).join('')
    const done = p.end(0, '')[0]
    return { text: of('text'), thinking: of('thinking'), done: done?.type === 'done' ? done.text : undefined, deltas: events.flatMap((e) => ('delta' in e ? [e.delta] : [])) }
  }
  // Two model calls: a thought and a text, a tool, then the same again.
  const WHOLE = [whole('reasoning', 'Olho o pedido.', 'msg_1'), whole('text', 'Um instante.\n', 'msg_1'), TOOL, whole('reasoning', 'Saiu.', 'msg_2'), whole('text', 'Saiu ontem.', 'msg_2')]

  it('gives the pieces as they come and nothing twice when each part comes whole', () => {
    const live = read([
      begins('reasoning', 'msg_1'), piece('reasoning', 'Olho o ', 'msg_1'), piece('reasoning', 'pedido.', 'msg_1'), begins('text', 'msg_1'), piece('text', 'Um ', 'msg_1'), piece('text', 'instante.\n', 'msg_1'), ...WHOLE.slice(0, 3),
      begins('reasoning', 'msg_2'), piece('reasoning', 'Saiu.', 'msg_2'), begins('text', 'msg_2'), piece('text', 'Saiu', 'msg_2'), piece('text', ' ontem.', 'msg_2'), ...WHOLE.slice(3)
    ])
    expect(live.deltas).toEqual(['Olho o ', 'pedido.', 'Um ', 'instante.\n', '\n\nSaiu.', '\n\nSaiu', ' ontem.'])
    const { deltas: _d, ...same } = read(WHOLE)
    expect(live).toMatchObject(same)
    expect(same.done).toBe('Um instante.\n\n\nSaiu ontem.')
  })

  it('says the same wherever the pieces stop, start late or come after the whole part', () => {
    const pieces = [begins('text', 'msg_1'), piece('text', 'Um ', 'msg_1'), piece('text', 'instante.\n', 'msg_1')]
    const want = read(WHOLE)
    // Each way to slip the whole part in among its pieces, and to lose the first or the last ones.
    for (let from = 0; from <= pieces.length; from++)
      for (let to = from; to <= pieces.length; to++) {
        const some = pieces.slice(from, to)
        for (let cut = 0; cut <= some.length; cut++) expect(read([WHOLE[0]!, ...some.slice(0, cut), WHOLE[1]!, ...some.slice(cut), ...WHOLE.slice(2)])).toMatchObject({ text: want.text, thinking: want.thinking, done: want.done })
      }
  })

  it('keeps the parts of one message apart, and says nothing again of a part that ends otherwise', () => {
    expect(read([begins('text', 'msg_1'), piece('text', 'Um', 'msg_1'), begins('text', 'msg_1', 1), piece('text', 'Dois', 'msg_1', 1), whole('text', 'Um', 'msg_1'), whole('text', 'Dois.', 'msg_1')]).text).toBe('Um\n\nDois.')
    expect(read([begins('text', 'msg_1'), piece('text', 'Um rascunho', 'msg_1'), whole('text', 'Outra coisa', 'msg_1'), whole('text', 'E mais.', 'msg_2')]).text).toBe('Um rascunho\n\nE mais.')
  })

  it('reports the first error and nothing else', () => {
    const p = opencodeParser()
    expect(p.line(ERROR)).toEqual([{ type: 'error', message: 'Model not found: openai/gpt-9' }])
    expect(p.line('{"type":"error","error":{"name":"UnknownError"}}')).toEqual([])
    expect(p.end(0, '')).toEqual([])
  })

  it('gives it only the gateway tools, read in its own folder, the web when allowed, and the system prompt', () => {
    const c = opencodeConfig({ system: 'Você é a Iris.', mcpUrl: 'http://127.0.0.1:1/mcp/x', web: false }, { provider: { acme: {} } })
    // `read` keeps the free models (opencode/…-free) working; outside the turn's folder it's denied.
    expect(c['tools']).toEqual({ '*': false, read: true, 'tucano_*': true, webfetch: false, websearch: false })
    expect(c['permission']).toEqual({ read: 'allow', external_directory: 'deny' })
    expect(c['mcp']).toEqual({ tucano: { type: 'remote', url: 'http://127.0.0.1:1/mcp/x', enabled: true } })
    expect(c['agent']).toEqual({ tucano: { mode: 'primary', prompt: 'Você é a Iris.' } })
    expect(c['provider']).toEqual({ acme: {} })
    expect(opencodeArgs({ model: 'openai/gpt-5.6-luna' })).toEqual(['run', '--print-logs', '--log-level', 'ERROR', '--pure', '--thinking', '--format', 'json', '--agent', 'tucano', '-m', 'openai/gpt-5.6-luna', '--title', 'Tucano'])
  })

  it('accumulates the cost V2 reports per step', () => {
    const p = opencodeParser()
    const withCost = '{"type":"step_finish","part":{"type":"step-finish","reason":"tool-calls","cost":0.0005,"tokens":{"total":222,"input":204,"output":18,"reasoning":0,"cache":{"write":0,"read":0}}}}'
    p.line(withCost)
    const [done] = p.end(0, '')
    expect(done).toMatchObject({ usage: { apiCostUsd: 0.0005 } })
  })

  it('still ends done when V2 emits no step_finish at all', () => {
    const p = opencodeParser()
    p.line(TEXT)
    expect(p.end(0, '')).toEqual([{ type: 'done', text: 'São 13:37 no Tucano.', usage: { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 } }])
  })

  it("takes only the providers from the user's opencode.jsonc", () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc-'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'opencode.jsonc'), '{\n  // a comment\n  "provider": { "acme": { "options": { "baseURL": "https://llm.acme.com/v1" } } },\n  "mcp": { "x": {} },\n  "instructions": ["a.md"],\n}\n')
    expect(userOpencodeProviders(dir)).toEqual({ provider: { acme: { options: { baseURL: 'https://llm.acme.com/v1' } } } })
    expect(stripJsonComments('{"url": "http://x//y" /* c */}')).toBe('{"url": "http://x//y" }')
  })

  it("takes V2's providers shape too, for V2 only, and only the policies about providers", () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc-'))
    const providers = { empresa: { package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL: 'https://llm.acme.com/v1' } } }
    const policies = [{ action: 'provider.use', resource: 'empresa', effect: 'allow' }, { action: 'tool.use', resource: 'shell', effect: 'allow' }]
    writeFileSync(join(dir, 'opencode.json'), JSON.stringify({ provider: { acme: {} }, providers, policies, mcp: { servers: {} } }))
    expect(userOpencodeProviders(dir, true)).toEqual({ provider: { acme: {} }, providers, policies: [policies[0]] })
    expect(userOpencodeProviders(dir)).toEqual({ provider: { acme: {} } })
  })

  // A free model (opencode/…-free) refused (past its limit, or a call without `read`): `run` only logs
  // the error and never exits, and the reply showed "Pensando" for good. Recorded from 1.19.5.
  const FREE = 'timestamp=2026-11-09T23:28:02.867Z level=ERROR run=e5f8ebd9 message="stream error" providerID=opencode modelID=deepseek-v4.1-flash-free session.id=ses_e3d5 small=false agent=tucano mode=primary error.error="AI_APICallError: Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go"'

  it('reads a failed model call from its log line: a free model refused ends the turn at once, with what to do', () => {
    const f = opencodeStreamError(FREE)!
    expect(f.waitMs).toBe(0)
    expect(f.message).toContain('O OpenCode recusou o modelo grátis')
    expect(f.message).toContain('Free usage limit reached')
    expect(opencodeParser().stderr).toBe(opencodeStreamError)
  })

  it('tells the person to update OpenCode when the free tier requires a newer CLI version', () => {
    const old = 'level=ERROR message="stream error" error.error="AI_APICallError: OpenCode 1.18.0 or newer is required to use the free tier"'
    const f = opencodeStreamError(old)!
    expect(f.waitMs).toBe(0)
    expect(f.message).toContain('npm install -g opencode-ai@latest')
  })

  it('gives any other failed call time to be retried, and ignores the other log lines', () => {
    expect(opencodeStreamError('level=ERROR message="stream error" error.error="AI_APICallError: Overloaded"')).toEqual({ message: 'O modelo falhou no OpenCode: Overloaded', waitMs: OPENCODE_ERROR_WAIT_MS })
    expect(opencodeStreamError('level=INFO message="stream" providerID=opencode')).toBeUndefined()
    expect(opencodeStreamError('level=ERROR message="failed to run data migrations"')).toBeUndefined()
  })

  it('links auth.json into opencodeHome even on Windows without symlink privileges', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc-home-'))
    const userData = join(dir, 'user')
    mkdirSync(userData, { recursive: true })
    writeFileSync(join(userData, 'auth.json'), '{"opencode":{"type":"api","key":"k1"}}')
    const dirs = opencodeHome(join(dir, 'app'), userData)
    expect(readFileSync(join(dirs.XDG_DATA_HOME!, 'opencode', 'auth.json'), 'utf8')).toBe('{"opencode":{"type":"api","key":"k1"}}')
  })

  // Windows without Developer Mode: no symlink (EPERM); another volume: no hardlink (EXDEV).
  const fail = (code: string) => (): never => {
    throw Object.assign(new Error(code), { code })
  }
  const authDirs = (): { src: string; dest: string } => {
    const dir = mkdtempSync(join(tmpdir(), 'oc-auth-'))
    mkdirSync(join(dir, 'user'))
    mkdirSync(join(dir, 'app'))
    const src = join(dir, 'user', 'auth.json')
    writeFileSync(src, 'k1')
    return { src, dest: join(dir, 'app', 'auth.json') }
  }

  it('falls back to a hardlink when a symlink is not allowed, and the login stays shared', () => {
    const { src, dest } = authDirs()
    linkAuth(src, dest, { symlink: fail('EPERM'), link: linkSync })
    expect(lstatSync(dest).isSymbolicLink()).toBe(false)
    writeFileSync(src, 'k2')
    expect(readFileSync(dest, 'utf8')).toBe('k2')
  })

  it('copies when it cannot link, and copies again when the person logs in again', () => {
    const { src, dest } = authDirs()
    const ops = { symlink: fail('EPERM'), link: fail('EXDEV') }
    linkAuth(src, dest, ops)
    expect(readFileSync(dest, 'utf8')).toBe('k1')
    writeFileSync(src, 'k2')
    utimesSync(dest, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
    linkAuth(src, dest, ops)
    expect(readFileSync(dest, 'utf8')).toBe('k2')
    // The app's OpenCode refreshed its copy after that: it stays.
    writeFileSync(dest, 'refreshed')
    utimesSync(src, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
    linkAuth(src, dest, ops)
    expect(readFileSync(dest, 'utf8')).toBe('refreshed')
  })

  it('leaves a working link alone and never writes through it into the person\'s file', () => {
    const { src, dest } = authDirs()
    symlinkSync(src, dest)
    linkAuth(src, dest, { symlink: fail('EEXIST'), link: fail('EEXIST') })
    expect(lstatSync(dest).isSymbolicLink()).toBe(true)
    expect(readFileSync(src, 'utf8')).toBe('k1')
  })

  it('makes a link again when the one there points at a file that is gone', () => {
    const { src, dest } = authDirs()
    symlinkSync(join(src, '..', 'gone.json'), dest)
    linkAuth(src, dest)
    expect(readFileSync(dest, 'utf8')).toBe('k1')
  })
})

// The CLI here is a shell line (echo, sleep), which Windows doesn't run.
describe.skipIf(process.platform === 'win32')('runCli with an error on stderr', () => {
  const collect = async (script: string, parser: Parser): Promise<{ events: EngineEvent[]; ms: number }> => {
    const start = Date.now()
    const events: EngineEvent[] = []
    for await (const ev of runCli({ bin: '/bin/sh', args: ['-c', script], stdin: '', cwd: tmpdir(), signal: new AbortController().signal, parser })) events.push(ev)
    return { events, ms: Date.now() - start }
  }
  const parser = (waitMs: number): Parser => ({
    line: (l) => [{ type: 'text', delta: l }],
    end: (code) => [{ type: 'done', text: `saiu ${code}`, usage: { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 } }],
    stderr: (l) => (l.includes('FALHOU') ? { message: 'o modelo falhou', waitMs } : undefined)
  })

  it('stops a CLI that logs it and hangs, with that error', async () => {
    const { events, ms } = await collect('echo FALHOU >&2; sleep 30', parser(0))
    expect(events).toEqual([{ type: 'error', message: 'o modelo falhou' }])
    expect(ms).toBeLessThan(5_000)
  })

  // The window is the engine's own (30 s), not a fifth of a second: a runner under load can take longer
  // than that between the error on stderr and the first line on stdout, and the turn was ending there.
  it('lets it go on when output comes after the error (a retry that worked)', async () => {
    const { events } = await collect('echo FALHOU >&2; sleep 0.05; echo resposta; sleep 0.3', parser(OPENCODE_ERROR_WAIT_MS))
    expect(events).toEqual([{ type: 'text', delta: 'resposta' }, { type: 'done', text: 'saiu 0', usage: { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 } }])
  })
})

// OpenCode takes its folder from PWD, not from the process's cwd: with the app's own PWD (`/` when
// opened from the Finder), `read` could go anywhere under it.
describe.skipIf(process.platform === 'win32')('opencode engine', () => {
  it('runs in the turn\'s folder, PWD included', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc-pwd-'))
    const bin = join(dir, 'opencode')
    // Node, as OpenCode's runtime, takes PWD as it comes (a shell would fix it up).
    writeFileSync(bin, `#!${process.execPath}\nconsole.log(JSON.stringify({ type: 'text', part: { type: 'text', text: process.env.PWD } }))\n`)
    chmodSync(bin, 0o755)
    const cwd = join(dir, 'agent')
    mkdirSync(cwd)
    const prev = process.env['PWD']
    process.env['PWD'] = '/'
    const events: EngineEvent[] = []
    try {
      for await (const ev of opencodeEngine(() => bin, join(dir, 'home'), async () => ({}), () => '1.19.5').run({ model: 'opencode/x-free', effort: 'low', system: '', prompt: 'oi', cwd, signal: new AbortController().signal })) events.push(ev)
    } finally {
      process.env['PWD'] = prev
    }
    const done = events.find((e) => e.type === 'done')
    expect(done?.type === 'done' && done.text).toBe(cwd)
  })
})

