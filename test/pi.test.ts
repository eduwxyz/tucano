import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { piArgs, piEngine, piExtension, piKeepsSessions, piParser } from '../src/core/engines/pi'
import type { Engine, EngineEvent, Turn } from '../src/core/engines/types'

// Lines recorded from `pi -p --mode json` (0.84), trimmed.
const lines = [
  '{"type":"session","version":3,"id":"x","cwd":"/tmp"}',
  '{"type":"message_start","message":{"role":"assistant","content":[]}}',
  '{"type":"message_end","message":{"role":"assistant","content":[],"usage":{"input":200,"output":20,"cacheRead":0,"cacheWrite":0},"stopReason":"toolUse"}}',
  '{"type":"tool_execution_start","toolCallId":"c1","toolName":"web_fetch","args":{"url":"https://example.com"}}',
  '{"type":"message_start","message":{"role":"assistant","content":[]}}',
  '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"O título é "}}',
  '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"Example Domain."}}',
  '{"type":"message_end","message":{"role":"assistant","content":[],"usage":{"input":150,"output":15,"cacheRead":100,"cacheWrite":0},"stopReason":"stop"}}',
  '{"type":"agent_end","messages":[]}'
]

describe('pi', () => {
  it('turns its events into the engine events', () => {
    const p = piParser()
    const events = lines.flatMap((l) => p.line(l))
    expect(events).toContainEqual({ type: 'web', action: 'fetch', detail: 'https://example.com' })
    expect(events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('')).toBe('O título é Example Domain.')
    expect(p.end(0, '')).toEqual([{ type: 'done', text: 'O título é Example Domain.', usage: { inputTokens: 450, cacheReadTokens: 100, outputTokens: 35 }, context: 265 }]) // the last call alone: 150 + 100 + 15
  })

  it('sends what the model is thinking apart from what it says', () => {
    const p = piParser()
    const events = [
      '{"type":"message_start","message":{"role":"assistant","content":[]}}',
      '{"type":"message_update","assistantMessageEvent":{"type":"thinking_start","contentIndex":0}}',
      '{"type":"message_update","assistantMessageEvent":{"type":"thinking_delta","contentIndex":0,"delta":"O pedido tem duas partes. "}}',
      '{"type":"message_update","assistantMessageEvent":{"type":"thinking_delta","contentIndex":0,"delta":"Começo pela conta."}}',
      '{"type":"message_update","assistantMessageEvent":{"type":"thinking_end","contentIndex":0}}',
      '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":1,"delta":"Feito."}}'
    ].flatMap((l) => p.line(l))
    expect(events).toContainEqual({ type: 'thinking', delta: 'O pedido tem duas partes. ' })
    // Never merged into the reply: the thought is shown, not said.
    expect(events.filter((e) => e.type === 'text')).toEqual([{ type: 'text', delta: 'Feito.' }])
    expect(p.end(0, '')).toEqual([{ type: 'done', text: 'Feito.', usage: { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 } }])
  })

  it('reports a model error', () => {
    const p = piParser()
    p.line('{"type":"message_end","message":{"role":"assistant","content":[],"usage":{},"stopReason":"error","errorMessage":"No API key for provider: anthropic"}}')
    expect(p.end(0, '')).toEqual([{ type: 'error', message: 'No API key for provider: anthropic' }])
  })

  it('ends successfully after Pi recovers from a retryable error', () => {
    const p = piParser()
    const events = [
      '{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"Request timed out"}}',
      '{"type":"auto_retry_start","attempt":1,"maxAttempts":3,"delayMs":1000,"errorMessage":"Request timed out"}',
      '{"type":"message_start","message":{"role":"assistant"}}',
      '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Recovered."}}',
      '{"type":"message_end","message":{"role":"assistant","stopReason":"stop","usage":{"input":12,"output":3}}}',
      '{"type":"auto_retry_end","success":true,"attempt":1}'
    ].flatMap((line) => p.line(line))
    expect(events).toContainEqual({ type: 'text', delta: 'Recovered.' })
    expect(p.end(0, '')).toEqual([
      { type: 'done', text: 'Recovered.', usage: { inputTokens: 12, cacheReadTokens: 0, outputTokens: 3 }, context: 15 }
    ])
  })

  it('reports the final error when Pi exhausts its retries', () => {
    const p = piParser()
    p.line('{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"Request timed out"}}')
    p.line('{"type":"auto_retry_start","attempt":1,"maxAttempts":1,"delayMs":1000,"errorMessage":"Request timed out"}')
    p.line('{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"Provider overloaded"}}')
    p.line('{"type":"auto_retry_end","success":false,"attempt":1,"finalError":"Provider overloaded"}')
    expect(p.end(1, '')).toEqual([{ type: 'error', message: 'Provider overloaded' }])
  })

  it('keeps the error if Pi exits before the retry completes', () => {
    const p = piParser()
    p.line('{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"Request timed out"}}')
    p.line('{"type":"auto_retry_start","attempt":1,"maxAttempts":3,"delayMs":1000,"errorMessage":"Request timed out"}')
    expect(p.end(1, '')).toEqual([{ type: 'error', message: 'Request timed out' }])
  })

  it("runs it with only the app's extension and none of the user's setup", () => {
    const args = piArgs({ model: 'openai-codex/gpt-5.6-luna', effort: 'high', system: 'Você é a Iris.' }, '/x/tucano-tools.mjs')
    for (const flag of ['--no-session', '--no-extensions', '--no-builtin-tools', '--no-skills', '--no-context-files', '--no-approve']) expect(args).toContain(flag)
    expect(args.slice(args.indexOf('-e'), args.indexOf('-e') + 2)).toEqual(['-e', '/x/tucano-tools.mjs'])
    expect(args.slice(args.indexOf('--thinking'), args.indexOf('--thinking') + 2)).toEqual(['--thinking', 'high'])
  })

  it('writes an extension Pi can load', async () => {
    const path = piExtension(mkdtempSync(join(tmpdir(), 'pi-')))
    const mod = (await import(path)) as { default: unknown }
    expect(typeof mod.default).toBe('function')
  })
})

// ---------- kept sessions (a stand-in for Pi) ----------

describe('a kept Pi session', () => {
  const A = '11111111-1111-4111-8111-111111111111'
  const B = '22222222-2222-4222-8222-222222222222'
  let dir: string
  let app: string
  let bin: string

  // Says which session it was given and how many turns its file holds, this one included.
  const FAKE = `
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const arg = (n) => process.argv[process.argv.indexOf(n) + 1]
let input = ''
for await (const c of process.stdin) input += c
let turns = 0
if (process.argv.includes('--session-id')) {
  const dir = arg('--session-dir')
  const file = join(dir, readdirSync(dir)[0] ?? 'now_' + arg('--session-id') + '.jsonl')
  appendFileSync(file, JSON.stringify(input) + '\\n')
  turns = readFileSync(file, 'utf8').trim().split('\\n').length
}
const say = (o) => console.log(JSON.stringify(o))
say({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'turns=' + turns + ' got=' + input } })
say({ type: 'message_end', message: { role: 'assistant', stopReason: 'stop', usage: { input: 10, cacheRead: 90, output: 5 } } })
`

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pi-kept-'))
    app = join(dir, 'app')
    mkdirSync(app)
    writeFileSync(join(dir, 'fake-pi.mjs'), FAKE)
    if (process.platform === 'win32') {
      bin = join(dir, 'pi.cmd')
      writeFileSync(bin, '@node "%~dp0\\fake-pi.mjs" %*\r\n')
    } else {
      bin = join(dir, 'pi')
      writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'fake-pi.mjs')}" "$@"\n`)
      chmodSync(bin, 0o755)
    }
  })

  const pi = (version = '1.11.0'): Engine => piEngine(() => bin, app, async () => ({}), () => version)
  const ask = async (e: Engine, prompt: string, session?: Turn['session']): Promise<EngineEvent> => {
    let last: EngineEvent | undefined
    for await (const ev of e.run({ model: 'x/y', effort: 'low', system: 's', prompt, cwd: dir, signal: new AbortController().signal, session })) last = ev
    return last!
  }

  it('goes on with the session it started, sending only what it is given', async () => {
    const e = pi()
    expect(await ask(e, 'everything', { id: A, resume: false })).toMatchObject({ type: 'done', text: 'turns=1 got=everything', context: 105 })
    expect(await ask(e, 'new', { id: A, resume: true })).toMatchObject({ type: 'done', text: 'turns=2 got=new' })
    expect(await ask(e, 'other', { id: B, resume: false })).toMatchObject({ text: 'turns=1 got=other' }) // a file of its own
    expect(await ask(e, 'none')).toMatchObject({ text: 'turns=0 got=none' }) // the router's, say: nothing kept
    expect(readdirSync(join(app, 'sessions')).sort()).toEqual([A, B])
  })

  it("lets go of a session's file, and never of another folder", async () => {
    const e = pi()
    await ask(e, 'oi', { id: A, resume: false })
    e.release!('..')
    e.release!(B) // another engine's: not here
    expect(existsSync(join(app, 'sessions', A))).toBe(true)
    e.release!(A)
    expect(existsSync(join(app, 'sessions', A))).toBe(false)
  })

  it('says the conversation is gone instead of answering without it', async () => {
    const e = pi()
    await ask(e, 'oi', { id: A, resume: false })
    rmSync(join(app, 'sessions', A), { recursive: true })
    expect(await ask(e, 'e aí?', { id: A, resume: true })).toMatchObject({ type: 'error', message: expect.stringContaining('Pi') })
    expect(e.saved!(A)).toBeUndefined()
  })

  it('takes a session back after a restart while its file is there, and cleans the others', async () => {
    const before = pi()
    await ask(before, 'oi', { id: A, resume: false })
    await ask(before, 'oi', { id: B, resume: false })
    const state = before.saved!(A)
    expect(state).toBeDefined()
    const after = pi()
    expect(after.restore!(A, state)).toBe(true)
    expect(after.restore!('33333333-3333-4333-8333-333333333333', {})).toBe(false)
    after.clean!('')
    expect(readdirSync(join(app, 'sessions'))).toEqual([A])
    expect(await ask(after, 'de novo', { id: A, resume: true })).toMatchObject({ text: 'turns=2 got=de novo' })
  })

  it('keeps none on a Pi without --session-id', () => {
    expect(['0.75.9', undefined].map(piKeepsSessions)).toEqual([false, false])
    expect(['0.76.0', '1.0.0'].map(piKeepsSessions)).toEqual([true, true])
    expect(pi('0.75.9').sessions).toBe(false)
    expect(pi().sessions).toBe(true)
  })
})
