import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, EngineId, Message, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import { endpointEngine, functionName, SEARCH_ABOVE_CHARS, userContent } from '../src/core/engines/endpoint'
import type { Engine, Turn } from '../src/core/engines/types'
import { ALWAYS_LOAD, Gateway, textResult, type ToolDef } from '../src/core/gateway'
import { cleanEndpoint } from '../src/core/harness'
import { Runner } from '../src/core/runs'
import { formatResults, parseExa } from '../src/core/web-tools'

const ready = { installed: true, loggedIn: true }
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'endpoint:acme/model-1', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })

// An address in OpenAI's format, scripted: each call to /chat/completions gets the next answer, streamed
// as server-sent events, and what was sent is kept.
type Reply = { status?: number; error?: string; chunks?: object[] }
function provider(replies: ((body: { messages: { role: string; content: unknown; tool_calls?: unknown[]; tool_call_id?: string }[]; tools?: { function: { name: string } }[]; model: string; reasoning_effort?: string }) => Reply)[]) {
  const sent: { url: string; headers: Record<string, string>; body: Parameters<(typeof replies)[number]>[0] }[] = []
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    sent.push({ url: String(input), headers: init?.headers as Record<string, string>, body })
    const r = replies[sent.length - 1]?.(body) ?? { chunks: [{ choices: [{ delta: { content: 'fim' } }] }] }
    if (r.status && r.status !== 200) return new Response(JSON.stringify({ error: { message: r.error ?? 'no' } }), { status: r.status, headers: { 'content-type': 'application/json' } })
    const text = (r.chunks ?? []).map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n'
    return new Response(text, { headers: { 'content-type': 'text/event-stream' } })
  }) as typeof fetch
  return { f, sent }
}
const words = (text: string, usage = { prompt_tokens: 100, completion_tokens: 10 }): Reply => ({ chunks: [...text.match(/.{1,5}/g)!.map((part) => ({ choices: [{ delta: { content: part } }] })), { choices: [], usage }] })
const call = (name: string, args: object, id = 'c1'): Reply => ({
  chunks: [
    { choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: '' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args).slice(0, 8) } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args).slice(8) } }] } }] },
    { choices: [], usage: { prompt_tokens: 80, completion_tokens: 5 } }
  ]
})

let db: Db
let events: CoreEvent[]
let settings: Settings
let gateway: Gateway

beforeEach(async () => {
  db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-db-')), 'test.db'))
  events = []
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: { ...ready, route: 'endpoint' }, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3 } as unknown as Settings
  gateway = new Gateway()
  await gateway.start()
})
afterEach(() => gateway.stop())

function runner(endpoint: Engine, web?: { search: (q: string, n: number) => Promise<{ url: string; title?: string; text?: string }[]>; read: (url: string) => Promise<string> }): Runner {
  const engines: Record<EngineId, Engine> = { claude: fakeEngine('claude', { delayMs: 1 }), codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint, copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
  return new Runner({ db, engines, settings: async () => settings, emit: (e) => events.push(e), workDir: mkdtempSync(join(tmpdir(), 'ad-work-')), gateway, ...(web ? { web } : {}) })
}
const reply = (): Message => db.messages().filter((m) => m.author.kind === 'agent').at(-1)!

describe('an agent on an endpoint, with no harness', () => {
  it('streams the answer from /chat/completions with the key, and keeps the tokens', async () => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => words('Oi! Tudo certo por aqui.')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://openrouter.ai/api/v1/', key: 'sk-or-123' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(reply()).toMatchObject({ text: 'Oi! Tudo certo por aqui.', run: { status: 'done' } })
    expect(p.sent[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(p.sent[0]!.headers['authorization']).toBe('Bearer sk-or-123')
    expect(p.sent[0]!.body.model).toBe('acme/model-1')
    expect(p.sent[0]!.body.messages[0]).toMatchObject({ role: 'system' })
    expect(p.sent[0]!.body.messages[1]).toMatchObject({ role: 'user' })
    // The app's own tools go with it: the agent can ask the person, as on any harness.
    expect(p.sent[0]!.body.tools!.map((t) => t.function.name)).toContain('ask_user')
    expect(reply().run?.receipt).toMatchObject({ inputTokens: 100, outputTokens: 10 })
  })

  it('counts a server that repeats the running usage on every chunk once per call, not once per chunk', async () => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    // vLLM with continuous usage stats: each chunk carries the totals so far, the last one the whole call's.
    const running = (text: string, prompt: number): Reply => ({
      chunks: text.match(/.{1,5}/g)!.map((part, i) => ({ choices: [{ delta: { content: part } }], usage: { prompt_tokens: prompt, completion_tokens: i + 1, prompt_tokens_details: { cached_tokens: 20 } } }))
    })
    const p = provider([() => ({ chunks: [...call('no_such_tool', {}).chunks!.slice(0, 3).map((c, i) => ({ ...c, usage: { prompt_tokens: 80, completion_tokens: i + 1 } }))] }), () => running('Oi! Tudo certo por aqui.', 100)])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(reply()).toMatchObject({ text: 'Oi! Tudo certo por aqui.', run: { status: 'done' } })
    // 80 + 100 in, 3 + 5 out, 20 read from the cache on the second call.
    expect(reply().run?.receipt).toMatchObject({ inputTokens: 180, outputTokens: 8, cacheReadTokens: 20 })
  })

  it('runs the tools the model asks for through the app, and goes on until it answers in words', async () => {
    db.saveAgent(agent('orion'))
    db.saveAgent(agent('clara', { reportsTo: 'orion', modelId: 'sonnet' }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'orion', members: ['orion'] })
    db.createConversation({ id: 'clientes', kind: 'channel', name: 'clientes', members: ['clara'] })
    const p = provider([() => call('delegate', { to: 'clara', request: 'responda o Fulano' }), () => ({ chunks: [{ choices: [{ delta: {} }], usage: { prompt_tokens: 120, completion_tokens: 1 } }] })])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'http://localhost:11434/v1' }), p.f))
    await r.send('d1', 'pede pra Clara responder o Fulano')
    await r.idle()
    // The request really went out, through the gateway, in Orion's name: Clara isn't in this DM, so it went to hers.
    const dm = db.conversations().find((c) => c.kind === 'dm' && c.name === 'clara')!
    expect(db.messages().some((m) => m.conversationId === dm.id && m.text.includes('@clara, um pedido'))).toBe(true)
    // The second call carried the tool call and its result, as OpenAI's format has them.
    const second = p.sent[1]!.body.messages
    expect(second.at(-2)).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'delegate', arguments: JSON.stringify({ to: 'clara', request: 'responda o Fulano' }) } }] })
    expect(second.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1', content: expect.stringContaining('entregue a Clara') })
    // No key, no header: a local server.
    expect(p.sent[0]!.headers['authorization']).toBeUndefined()
  })

  // Gemini 3 and later sign each step's first call and answer 400 when it comes back unsigned.
  const signed = { google: { thought_signature: 'c2lnbmVk' } }
  type Sent = { tool_calls?: { extra_content?: unknown }[] }
  const strict = (body: { messages: unknown[] }): Reply => {
    const back = (body.messages as Sent[]).filter((m) => m.tool_calls)
    return back.every((m) => JSON.stringify(m.tool_calls![0]!.extra_content) === JSON.stringify(signed)) ? words('Feito.') : { status: 400, error: 'Function call is missing a thought_signature in functionCall parts.' }
  }
  const whole = (calls: object[]): Reply => ({ chunks: [{ choices: [{ message: { content: null, tool_calls: calls } }] }] })
  const asks = (id: string, extra?: object): object => ({ id, type: 'function', function: { name: 'no_such_tool', arguments: '{}' }, ...extra })
  it.each<[string, Reply]>([
    ['streamed', { chunks: [{ choices: [{ delta: { tool_calls: [{ index: 0, ...asks('c1', { extra_content: signed }) }, { index: 1, ...asks('c2') }] } }] }] }],
    ['streamed in a piece of its own', { chunks: [{ choices: [{ delta: { tool_calls: [{ index: 0, ...asks('c1') }, { index: 1, ...asks('c2') }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, extra_content: signed }] } }] }] }],
    ['not streamed', whole([asks('c1', { extra_content: signed }), asks('c2')])]
  ])("sends Gemini's signature back with the call it came on, %s", async (_how, first) => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => first, strict])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(reply()).toMatchObject({ text: 'Feito.', run: { status: 'done' } })
    // Only on the call that had it: a server that knows nothing of the field never gets one.
    expect(p.sent[1]!.body.messages.find((m) => m.tool_calls)!.tool_calls![1]).not.toHaveProperty('extra_content')
  })

  it('puts no cap on the model calls: past 60 it goes on until it answers in words', async () => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([...Array.from({ length: 70 }, (_, i) => () => call('no_such_tool', {}, `c${i}`)), () => words('Pronto.')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'http://localhost:11434/v1' }), p.f))
    await r.send('d1', 'arruma tudo')
    await r.idle()
    expect(p.sent).toHaveLength(71)
    expect(reply()).toMatchObject({ text: 'Pronto.', run: { status: 'done' } })
  })

  it('searches the web and reads a page with the app\'s own tools, only for an agent with Web on', async () => {
    db.saveAgent(agent('lia', { web: true }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const searched: string[] = []
    const p = provider([() => call('search_web', { query: 'preço do dólar hoje' }), () => call('read_web_page', { url: 'https://example.com/dolar' }, 'c2'), () => words('O dólar fechou a R$ 5,40.')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://openrouter.ai/api/v1', key: 'k' }), p.f), {
      search: async (q) => (searched.push(q), [{ url: 'https://example.com/dolar', title: 'Dólar hoje', text: 'O dólar fechou em alta.' }]),
      read: async (url) => `# Dólar hoje\n${url}\n\nFechou a R$ 5,40.`
    })
    await r.send('d1', 'quanto tá o dólar?')
    await r.idle()
    expect(searched).toEqual(['preço do dólar hoje'])
    expect(p.sent[0]!.body.tools!.map((t) => t.function.name)).toEqual(expect.arrayContaining(['search_web', 'read_web_page']))
    expect(p.sent[1]!.body.messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('1. Dólar hoje\nhttps://example.com/dolar') })
    expect(p.sent[2]!.body.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c2', content: expect.stringContaining('Fechou a R$ 5,40.') })
    expect(reply().text).toBe('O dólar fechou a R$ 5,40.')
    expect(reply().run?.steps.map((s) => s.label)).toEqual(expect.arrayContaining(['Buscou na web', 'Leu a página']))
    expect(reply().run?.steps.flatMap((s) => (s.tool ? [[s.tool, typeof s.ms]] : []))).toEqual([['search_web', 'number'], ['read_web_page', 'number']]) // for Execuções
  })

  it('gives the web tools to no agent with Web off', async () => {
    db.saveAgent(agent('lia', { web: false }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => words('ok')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(p.sent[0]!.body.tools!.map((t) => t.function.name)).not.toContain('search_web')
  })

  it('says why when the endpoint refuses, in its own words', async () => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => ({ status: 401, error: 'Invalid API key' })])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1', key: 'bad' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(reply().run).toMatchObject({ status: 'failed', error: 'O endpoint recusou a chave. Confira a chave dele em Configurações › Modelos de IA.', errorDetail: expect.stringContaining('Invalid API key') })
  })

  // The message is in the app's language, so the status goes in it too: that is what tells a failure that passes.
  it.each([429, 503])('tries again by itself after a %i, whatever language the app is in', async (status) => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => ({ status, error: '' })])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(reply().run).toMatchObject({ status: 'failed', retryAt: expect.any(Number) })
  })

  it('goes to the reserve model when the endpoint asks to wait', async () => {
    db.saveAgent(agent('lia', { fallbackModelId: 'endpoint:acme/model-2' }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => ({ status: 429, error: '' }), () => words('da reserva')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(p.sent.map((s) => s.body.model)).toEqual(['acme/model-1', 'acme/model-2'])
    expect(reply()).toMatchObject({ text: 'da reserva', run: { status: 'done' } })
  })

  it('sends the effort the agent is set to with every call, and leaves Medium to the model', async () => {
    db.saveAgent(agent('lia', { effort: 'high' }))
    db.saveAgent(agent('caio', { effort: 'medium' }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    db.createConversation({ id: 'd2', kind: 'dm', name: 'caio', members: ['caio'] })
    const p = provider([() => call('no_such_tool', {}), () => words('Pronto.'), () => words('Pronto.')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    await r.send('d2', 'oi')
    await r.idle()
    // Lia's two calls carry it, the one after the tool too. Caio's goes as it always did.
    expect(p.sent.slice(0, 2).map((s) => s.body.reasoning_effort)).toEqual(['high', 'high'])
    expect(p.sent[2]!.body).not.toHaveProperty('reasoning_effort')
  })

  it('runs without the effort on a model that refuses it, and does not try it again', async () => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => ({ status: 400, error: 'Unrecognized request argument supplied: reasoning_effort' }), () => words('Oi!'), () => words('Oi de novo!')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(reply()).toMatchObject({ text: 'Oi!', run: { status: 'done' } })
    await r.send('d1', 'e agora?')
    await r.idle()
    expect(reply()).toMatchObject({ text: 'Oi de novo!', run: { status: 'done' } })
    expect(p.sent.map((s) => s.body.reasoning_effort)).toEqual(['low', undefined, undefined])
  })

  it('asks for High on a model that stops below Extra high', async () => {
    db.saveAgent(agent('lia', { effort: 'xhigh' }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => ({ status: 400, error: "Unsupported value: 'xhigh'" }), () => words('Oi!'), () => words('Oi de novo!')])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    await r.send('d1', 'e agora?')
    await r.idle()
    expect(reply()).toMatchObject({ text: 'Oi de novo!', run: { status: 'done' } })
    expect(p.sent.map((s) => s.body.reasoning_effort)).toEqual(['xhigh', 'high', 'high'])
  })

  it('says what the endpoint said when the refusal was not about the effort', async () => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const p = provider([() => ({ status: 400, error: 'This model takes 8192 tokens at most' }), () => ({ status: 400, error: 'This model takes 8192 tokens at most' })])
    const r = runner(endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(p.sent).toHaveLength(2)
    expect(reply().run).toMatchObject({ status: 'failed', error: expect.stringContaining('8192 tokens') })
  })

  it('fails plainly with no endpoint set up', async () => {
    db.saveAgent(agent('lia'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    const r = runner(endpointEngine(async () => undefined, provider([]).f))
    await r.send('d1', 'oi')
    await r.idle()
    expect(reply().run?.status).toBe('failed')
  })
})

describe('a tool that takes long on an endpoint', () => {
  const slow = (ms: number): ToolDef[] => [{ name: 'slow', description: 'Takes a while', inputSchema: { type: 'object', properties: { ms: { type: 'number', description: String(ms) } } } }]
  const run = async (ms: number, signal: AbortSignal) => {
    const { url } = gateway.open({ tools: slow(ms), call: () => new Promise((done) => setTimeout(() => done(textResult('done')), ms)) })
    const p = provider([() => call('slow', {}), () => words('ok')])
    const engine = endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f)
    for await (const _ of engine.run({ system: 's', prompt: 'p', model: 'm', mcpUrl: url, signal } as Turn)) void _
    return p.sent
  }

  it('is waited for as long as a connector may be set to, not the client\'s own minute', async () => {
    const callTool = vi.spyOn(Client.prototype, 'callTool')
    const signal = new AbortController().signal
    const sent = await run(5, signal)
    expect(callTool.mock.calls[0]![2]).toEqual({ timeout: 900_000, signal })
    expect(sent[1]!.body.messages.at(-1)).toMatchObject({ role: 'tool', content: 'done' })
    callTool.mockRestore()
  })

  it('is let go of when the reply is stopped', async () => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 100)
    const began = Date.now()
    await run(3_000, stop.signal)
    expect(Date.now() - began).toBeLessThan(2_000)
  })

  it('leaves the stopped reply alone when a connector call ends after it', async () => {
    db.saveConnector({ id: 'rep', name: 'Reports', kind: 'remote', url: 'https://rep.example/mcp', auth: 'none' })
    db.syncTools('rep', [{ name: 'build_report', description: 'Builds the report', inputSchema: { type: 'object', properties: {} }, cls: 'read' }])
    db.saveAgent(agent('lia', { grants: { rep: 'read_write' } }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] })
    let finish = (): void => {}
    let started = (): void => {}
    const calling = new Promise<void>((done) => (started = done))
    const connectors = {
      list: () => db.connectors().map((c) => ({ ...c, status: 'connected' })),
      call: () => new Promise((done) => ((finish = () => done(textResult('ready'))), started())),
      accountStatus: () => undefined
    }
    const p = provider([() => call('reports__build_report', {})])
    const r = new Runner({ db, gateway, engines: { endpoint: endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f) } as Record<EngineId, Engine>, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-work-')), connectors: connectors as never })
    await r.send('d1', 'build the report')
    await calling
    r.stop(reply().id)
    await r.idle() // the reply closes without waiting for the call
    expect(reply().run?.status).toBe('stopped')
    finish()
    await new Promise((done) => setTimeout(done, 100))
    expect(reply().run?.steps.filter((s) => s.status === 'running')).toEqual([])
  })
})

describe('what goes to an endpoint', () => {
  // Strict JSON readers refuse half of an emoji ("\\ud83d"), and with it every call of the reply that carries it.
  it('has no half of an emoji, in the prompt or where a long result was cut', async () => {
    const bodies: string[] = []
    const p = provider([() => call('read_page', {}), () => words('ok')])
    const f = ((url: RequestInfo | URL, init?: RequestInit) => (bodies.push(String(init?.body)), p.f(url, init))) as typeof fetch
    const page = `${'x'.repeat(59_999)}🎉 and more`
    const { url } = gateway.open({ tools: [{ name: 'read_page', description: 'Reads', inputSchema: { type: 'object' } }], call: async () => textResult(page) })
    const turn = { system: 's 🎉', prompt: 'Look 🎉'.slice(0, 6), model: 'm', mcpUrl: url, signal: new AbortController().signal } as Turn
    for await (const _ of endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), f).run(turn)) void _
    expect(bodies).toHaveLength(2)
    for (const body of bodies) expect(body).not.toMatch(/\\ud[89a-f]/i)
    expect(p.sent[1]!.body.messages[0]).toMatchObject({ role: 'system', content: 's 🎉' })
    expect(p.sent[1]!.body.messages.at(-1)).toMatchObject({ role: 'tool', content: `${'x'.repeat(59_999)}\n[…]` })
  })
})

describe('the pieces', () => {
  it('cleans an address as people paste it', () => {
    expect(cleanEndpoint(' https://openrouter.ai/api/v1/ ')).toBe('https://openrouter.ai/api/v1')
    expect(cleanEndpoint('http://localhost:11434/v1/chat/completions')).toBe('http://localhost:11434/v1')
    expect(() => cleanEndpoint('openrouter.ai')).toThrow()
    expect(() => cleanEndpoint('ftp://x.test/v1')).toThrow()
    expect(() => cleanEndpoint('https://user:pass@x.test/v1')).toThrow()
  })

  it('keeps function names in the shape OpenAI takes', () => {
    expect(functionName('tarefas__delete_task')).toBe('tarefas__delete_task')
    expect(functionName('google.drive/search')).toBe('google_drive_search')
    expect(functionName('x'.repeat(80))).toHaveLength(64)
  })

  it('sends the images of the conversation after the words', () => {
    const content = userContent({ prompt: 'veja', images: [{ block: 0, path: '/a.png', mime: 'image/png' }] }, () => Buffer.from('png'))
    expect(content).toEqual([{ type: 'text', text: 'veja' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from('png').toString('base64')}` } }])
    expect(userContent({ prompt: 'só texto' })).toBe('só texto')
  })

  it('reads Exa\'s results and writes them for the model', () => {
    const text = 'Title: Dólar hoje\nURL: https://example.com/d\nPublished: 2026-11-15T10:00:00.000Z\nAuthor: N/A\nHighlights:\nO dólar fechou em alta.\n\n---\n\nTitle: Outra\nURL: https://example.com/o\nPublished: N/A\nText: Mais texto.'
    const found = parseExa(text)
    expect(found).toEqual([
      { url: 'https://example.com/d', title: 'Dólar hoje', published: '2026-11-15', text: 'O dólar fechou em alta.' },
      { url: 'https://example.com/o', title: 'Outra', text: 'Mais texto.' }
    ])
    expect(formatResults('dólar', found)).toBe('1. Dólar hoje\nhttps://example.com/d\nPublicado: 2026-11-15\nO dólar fechou em alta.\n\n2. Outra\nhttps://example.com/o\nMais texto.')
  })
})

describe('connector tools on an endpoint wait behind a search', () => {
  const tool = (name: string, extra: Partial<ToolDef> = {}): ToolDef => ({ name, description: `Does ${name}.`, inputSchema: { type: 'object', properties: { id: { type: 'string' } } }, ...extra })
  const connectorTools = (n: number, size = 100): ToolDef[] => Array.from({ length: n }, (_, i) => tool(`tracker__item_${i}`, { description: `Does item ${i}. `.padEnd(size, '.') }))
  // Enough schema for the search to be worth a call.
  const many = (): ToolDef[] => connectorTools(12, SEARCH_ABOVE_CHARS / 12)

  // One turn against the real gateway, with what the model got and what reached the app.
  async function turn(tools: ToolDef[], replies: Parameters<typeof provider>[0]) {
    const ran: { name: string; args: Record<string, unknown> }[] = []
    const opened = gateway.open({ tools, call: async (name, args) => (ran.push({ name, args }), textResult('done')) })
    const p = provider(replies)
    const engine = endpointEngine(async () => ({ baseUrl: 'https://x.test/v1' }), p.f)
    for await (const event of engine.run({ model: 'm', effort: 'low', system: 's', prompt: 'p', mcpUrl: opened.url, signal: new AbortController().signal } as Turn)) expect(event.type).not.toBe('error')
    opened.close()
    return { sent: p.sent.map((s) => s.body), ran }
  }
  const offered = (body: { tools?: { function: { name: string } }[] }): string[] => body.tools!.map((t) => t.function.name)

  it('sends the app tools and two functions, and runs a found tool under its own name', async () => {
    const tools = [tool('ask_user', { _meta: { ...ALWAYS_LOAD } }), tool('tracker__recent', { _meta: { ...ALWAYS_LOAD } }), ...many()]
    const { sent, ran } = await turn(tools, [() => call('search_tools', { query: 'tracker__item_3' }), () => call('call_tool', { name: 'tracker__item_3', arguments: { id: '7' } })])
    expect(offered(sent[0]!)).toEqual(['ask_user', 'tracker__recent', 'search_tools', 'call_tool'])
    // The names of the hidden ones go with the system prompt, so the model knows what to ask for.
    expect(sent[0]!.messages[0]!.content).toContain('tracker__item_0, tracker__item_1')
    expect(sent[0]!.messages[0]!.content).not.toContain('tracker__recent')
    // The list stays as it was from one call to the next, so the provider's prompt cache holds.
    for (const body of sent) expect(body.tools).toEqual(sent[0]!.tools)
    expect(String(sent[1]!.messages.at(-1)!.content)).toContain('"name":"tracker__item_3"')
    expect(ran).toEqual([{ name: 'tracker__item_3', args: { id: '7' } }])
  })

  it('takes arguments sent as text, and runs nothing for a tool this turn does not have', async () => {
    const { sent, ran } = await turn(many(), [() => call('call_tool', { name: 'tracker__item_1', arguments: '{"id":"9"}' }), () => call('call_tool', { name: 'other__tool', arguments: {} })])
    expect(ran).toEqual([{ name: 'tracker__item_1', args: { id: '9' } }])
    expect(String(sent[2]!.messages.at(-1)!.content)).toMatch(/^Error: /)
  })

  it('leaves a short list as it is', async () => {
    const { sent } = await turn(connectorTools(12), [])
    expect(offered(sent[0]!)).toEqual(connectorTools(12).map((t) => t.name))
  })
})
