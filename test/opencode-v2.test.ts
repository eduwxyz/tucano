import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { opencodeEngine } from '../src/core/engines/opencode'
import { grewBy, maxIdle, modelVariants, opencodeMajor, opencodeQuota, opencodeV2Args, opencodeV2Config, opencodeV2Env, opencodeVariant, sessionUsage, stepTakesTools, USAGE_LIMITS } from '../src/core/engines/opencode-v2'
import type { Engine, EngineEvent, Turn } from '../src/core/engines/types'

// In the shape of `GET /api/model` on a v2.3.2 server (the first is trimmed from it): each model
// with the variants it takes.
const MODELS = {
  data: [
    { id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variants: [{ id: 'low', settings: { reasoningEffort: 'low' } }, { id: 'high', settings: { reasoningEffort: 'high' } }, { id: 'max', settings: { reasoningEffort: 'max' } }] },
    { id: 'deepseek-v4.1-flash', providerID: 'acme', variants: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }] },
    { id: 'anthropic/claude-haiku-5-5', providerID: 'openrouter', variants: [{ id: 'none' }, { id: 'thinking' }] },
    { id: 'big-pickle', providerID: 'opencode', variants: [] }
  ]
}
describe('opencode v2', () => {
  it('emits the native V2 config', () => {
    const c = opencodeV2Config({ system: 'Você é a Iris.', mcpUrl: 'http://127.0.0.1:1/mcp/x', web: false }, { provider: { acme: {} } })
    expect(c['tools']).toEqual({ '*': false, 'tucano_*': true, webfetch: false, websearch: false })
    expect(c['mcp']).toEqual({ servers: { tucano: { type: 'remote', url: 'http://127.0.0.1:1/mcp/x', disabled: false, codemode: false } } })
    const servers = (c['mcp'] as { servers: Record<string, { codemode?: boolean }> }).servers
    expect(Object.values(servers).every((server) => server.codemode === false)).toBe(true)
    expect(c['agents']).toEqual({ tucano: { system: 'Você é a Iris.' } })
    expect(c['update']).toBe('disable')
    expect(c['snapshots']).toBe(false)
    expect(c['share']).toBe('disabled')
    expect(c['provider']).toEqual({ acme: {} })
  })

  it('omits the mcp block when there is no gateway', () => {
    const c = opencodeV2Config({ system: 's', web: true })
    expect(c['mcp']).toEqual({})
    expect(c['tools']).toEqual({ '*': false, 'tucano_*': true, webfetch: true, websearch: true })
  })

  it("runs on the turn's own server, in a session the app names", () => {
    expect(opencodeV2Args({ model: 'acme/gpt-9' }, 'ses_tucano1', 'http://127.0.0.1:5')).toEqual(['run', '--server', 'http://127.0.0.1:5', '--thinking', '--format', 'json', '--agent', 'tucano', '-m', 'acme/gpt-9', '--session', 'ses_tucano1', '--title', 'Tucano'])
  })

  it("sends the agent's effort as a variant of the model", () => {
    expect(opencodeV2Args({ model: 'acme/gpt-9' }, 'ses_tucano1', 'http://127.0.0.1:5', 'max')).toContain('acme/gpt-9#max')
  })

  it("reads a model's variants from the server's list, by provider and model", () => {
    expect(modelVariants(MODELS, 'opencode-go/deepseek-v4.1-flash')).toEqual(['low', 'high', 'max'])
    expect(modelVariants(MODELS, 'acme/deepseek-v4.1-flash')).toEqual(['low', 'medium', 'high'])
    expect(modelVariants(MODELS, 'openrouter/anthropic/claude-haiku-5-5')).toEqual(['none', 'thinking'])
    expect(modelVariants(MODELS, 'opencode/big-pickle')).toEqual([])
    expect(modelVariants(MODELS, 'nobody/gpt-9')).toEqual([])
    for (const body of [undefined, null, 'nope', {}, { data: {} }, { data: [null, { id: 'x' }] }]) expect(modelVariants(body, 'acme/gpt-9')).toEqual([])
  })

  it('picks the variant the model has for the effort, and none for medium without one', () => {
    const pick = (variants: string[]): (string | undefined)[] => (['low', 'medium', 'high', 'xhigh'] as const).map((e) => opencodeVariant(e, variants))
    expect(pick(['low', 'high', 'max'])).toEqual(['low', undefined, 'high', 'max'])
    expect(pick(['low', 'medium', 'high'])).toEqual(['low', 'medium', 'high', 'high'])
    expect(pick(['none', 'low', 'medium', 'high', 'xhigh', 'max'])).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(pick(['none', 'high'])).toEqual(['high', undefined, 'high', 'high'])
    // Not levels of effort: a model with only these runs as it is.
    expect(pick(['none', 'thinking'])).toEqual([undefined, undefined, undefined, undefined])
    expect(pick([])).toEqual([undefined, undefined, undefined, undefined])
  })

  it("keeps the person's data dir, where V2 keeps the logins, and isolates the rest", () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc2-'))
    const env = opencodeV2Env(dir)
    expect(env['XDG_DATA_HOME']).toBeUndefined()
    expect(env['XDG_CONFIG_HOME']).toBe(join(dir, 'v2', 'config'))
    expect(env['OPENCODE_CONFIG_DIR']).toBe(join(dir, 'v2', 'config', 'opencode'))
    expect(env['XDG_STATE_HOME']).toBe(join(dir, 'v2', 'state'))
    expect(env).toMatchObject({ OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1' })
  })

  it("reads what a session used, and a reply's part of it", () => {
    const at = (input: number, output: number, read = 0, cost = 0): unknown => ({ id: 'ses_x', cost, tokens: { input, output, reasoning: 5, cache: { read, write: 10 } } })
    expect(sessionUsage(at(100, 20, 50, 0.01))).toEqual({ inputTokens: 160, cacheReadTokens: 50, outputTokens: 25, apiCostUsd: 0.01 })
    expect(sessionUsage(at(100, 20))).toEqual({ inputTokens: 110, cacheReadTokens: 0, outputTokens: 25 })
    for (const none of [undefined, null, 'Session not found', {}, { tokens: 3 }]) expect(sessionUsage(none)).toBeUndefined()
    const before = sessionUsage(at(100, 20, 50, 0.25))!
    expect(grewBy(sessionUsage(at(180, 30, 250, 0.75))!, before)).toEqual({ inputTokens: 280, cacheReadTokens: 200, outputTokens: 10, apiCostUsd: 0.5 })
    expect(grewBy(before)).toBe(before)
  })

  it('keeps one server waiting, two where there is memory to spare', () => {
    expect([2, 8, 16, 64].map((gb) => maxIdle(gb * 2 ** 30))).toEqual([1, 1, 2, 2])
  })

  it("knows which versions take the app's tools into a step by themselves, none when unsure", () => {
    expect(['2.2.7', '2.3.0', '2.6.7', '2.10.0', '3.0.0'].map(stepTakesTools)).toEqual([true, true, true, true, true])
    expect(['2.0.24', '2.1.4', '2.2.6', '1.19.6', '0.0.0-beta-19507', '2.3.0-beta.1', '', undefined, 2.3].map(stepTakesTools)).toEqual(Array(9).fill(false))
  })

  it('reads the major version, V1 when unknown', () => {
    expect(opencodeMajor('2.2.0')).toBe(2)
    expect(opencodeMajor('1.15.10')).toBe(1)
    expect(opencodeMajor(undefined)).toBe(1)
    expect(opencodeMajor('tomorrow')).toBe(1)
  })
})

// The Go subscription's meters, shaped like OpenCode 2.3's /api/experimental/usage/limits.
const GO = JSON.stringify({ location: { directory: '/x' }, data: { workspace: { id: 'wrk_1' }, budgets: [], go: { rolling: { percent: 42, limited: false, resetsAt: 1_000 }, weekly: { percent: 10, limited: false, resetsAt: 2_000 }, monthly: { percent: 100, limited: true, resetsAt: '1970-01-01T00:00:03.000Z' } } } })

describe("the OpenCode Go subscription's windows", () => {
  it('are its rolling window, the week and the month', () => {
    expect(opencodeQuota(GO, 7)).toEqual({
      windows: [
        { minutes: 0, utilization: 0.42, resetsAt: 1_000, name: 'rolling' },
        { minutes: 10_080, utilization: 0.1, resetsAt: 2_000 },
        { minutes: 43_200, utilization: 1, resetsAt: 3_000, name: 'month' }
      ],
      plan: 'go',
      at: 7
    })
  })

  it('are none without a Console login, or with an answer it cannot read', () => {
    expect(opencodeQuota(JSON.stringify({ location: { directory: '/x' }, data: null }))).toBeUndefined()
    expect(opencodeQuota(JSON.stringify({ data: { budgets: [] } }))).toBeUndefined()
    expect(opencodeQuota('not json')).toBeUndefined()
  })
})

const isWin = process.platform === 'win32'

// These start real processes (the stand-in of test/fixtures/fake-opencode.mjs): give them room on a busy machine.
describe('the OpenCode engine on V2', () => {
  let dir: string // what the stand-in keeps, as the person's OpenCode does
  let bin: string
  let app: string
  let engines: Engine[]
  const env = { ...process.env }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'oc2-cli-'))
    app = mkdtempSync(join(tmpdir(), 'oc2-app-'))
    engines = []
    process.env['FAKE_OPENCODE_DIR'] = dir
    writeFileSync(join(dir, 'models.json'), JSON.stringify(MODELS))
    writeFileSync(join(dir, 'usage.json'), GO)
    const script = join(dir, 'fake-opencode.mjs')
    copyFileSync(join(import.meta.dirname, 'fixtures', 'fake-opencode.mjs'), script)
    if (isWin) {
      bin = join(dir, 'opencode.cmd')
      writeFileSync(bin, `@"${process.execPath}" "%~dp0\\fake-opencode.mjs" %*\r\n`)
    } else {
      bin = join(dir, 'opencode')
      writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`)
      chmodSync(bin, 0o755)
    }
  })
  afterEach(async () => {
    for (const e of engines) {
      await e.settle?.()
      e.dispose?.()
    }
    process.env = { ...env }
  })

  const shell: NodeJS.ProcessEnv = {}
  const make = (version = '2.3.2'): Engine => {
    const e = opencodeEngine(() => bin, app, async () => ({ ...shell }), () => version)
    engines.push(e)
    return e
  }
  type Call = { pid: number; serve?: string[]; config?: { agents?: { tucano?: { system?: string } } }; ended?: true; request?: string; run?: string[]; prompt?: string; api?: string[]; data?: string; claude?: string }
  const calls = (): Call[] => (existsSync(join(dir, 'calls.jsonl')) ? readFileSync(join(dir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const runs = (): Call[] => calls().filter((c) => c.run)
  const servers = (): number => calls().filter((c) => c.serve).length - calls().filter((c) => c.ended).length
  type Stored = { title?: string; turns: string[]; time: { archived?: number } }
  const stored = (): Record<string, Stored> => {
    const at = join(dir, 'sessions')
    return Object.fromEntries((existsSync(at) ? readdirSync(at) : []).map((f) => [f.replace('.json', ''), JSON.parse(readFileSync(join(at, f), 'utf8')) as Stored]))
  }
  const login = (...ids: string[]): void => writeFileSync(join(dir, 'logins.json'), JSON.stringify(ids.map((id) => ({ id, integrationID: 'acme', value: { type: 'key', key: 'x' } }))))
  const cwd = (): string => {
    const c = join(dir, 'agents', 'a1')
    mkdirSync(c, { recursive: true })
    return c
  }
  const turn = (prompt = 'Diga só: oi', signal = new AbortController().signal): Turn => ({ model: 'openai/gpt-5.6-luna', effort: 'low', system: 's', prompt, cwd: cwd(), mcpUrl: 'http://127.0.0.1:1/mcp/x', signal })
  const kept = (id: string, resume: boolean, prompt: string, signal?: AbortSignal): Turn => ({ ...turn(prompt, signal), session: { id, resume, keep: true, ...(resume ? { whole: { prompt: `a conversa toda, e ${prompt}` } } : {}) } })
  const collect = async (it: AsyncIterable<EngineEvent>, on: (ev: EngineEvent) => void = () => {}): Promise<EngineEvent[]> => {
    const events: EngineEvent[] = []
    for await (const ev of it) {
      events.push(ev)
      on(ev)
    }
    return events
  }
  const texts = (events: EngineEvent[]): string[] => events.flatMap((e) => (e.type === 'text' ? [e.delta] : []))
  const reply = (events: EngineEvent[]): { server: string; session: string; turn: string } => {
    const done = events.find((e) => e.type === 'done')
    const said = done?.type === 'done' ? done.text : JSON.stringify(events)
    expect(texts(events).join('')).toBe(said) // the pieces and the whole say the same, once
    const [, server = '', session = '', n = ''] = /^server=(\d+) session=(\w+) turn=(\d+)$/.exec(said) ?? [undefined, said]
    return { server, session, turn: n }
  }
  const until = async (ok: () => boolean): Promise<void> => {
    for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50))
  }

  it("asks a private server of its own for the Go subscription's windows; V1 isn't asked", async () => {
    const q = await make().planUsage!()
    expect(q?.windows.map((w) => w.utilization)).toEqual([0.42, 0.1, 1])
    expect(calls()).toEqual([expect.objectContaining({ api: ['api', '--standalone', 'GET', USAGE_LIMITS], claude: '1' })])
    expect(await make('1.4.0').planUsage!()).toBeUndefined()
    expect(calls()).toHaveLength(1)
  }, 20_000)

  it("takes a turn's usage from its server, then leaves no session and no server behind", async () => {
    const events = await collect(make().run(turn()))
    expect(events.at(-1)).toMatchObject({ type: 'done', usage: { inputTokens: 403, cacheReadTokens: 0, outputTokens: 5, apiCostUsd: 0.01 } })
    expect(events.filter((e) => e.type === 'thinking')).toEqual([{ type: 'thinking', delta: 'Só cumprimentar.' }])
    const { session } = reply(events)
    expect(calls()[0]).toMatchObject({ serve: ['serve', '--stdio', '--hostname', '127.0.0.1', '--port', '0'], claude: '1' })
    expect(runs()).toEqual([expect.objectContaining({ claude: '1', prompt: 'Diga só: oi', run: expect.arrayContaining(['--thinking', '--session', session, '--title', 'Tucano']) })])
    expect(stored()).toEqual({})
    expect(servers()).toBe(0)
  }, 20_000)

  it("runs the model on the variant its server lists for the agent's effort, asking again while it loads", async () => {
    process.env['FAKE_OPENCODE_BUSY'] = '1'
    const e = make()
    const run = async (model: string, effort: Turn['effort']): Promise<string> => {
      await collect(e.run({ ...turn(), model, effort }))
      const args = runs().at(-1)!.run!
      return args[args.indexOf('-m') + 1]!
    }
    expect(await run('opencode-go/deepseek-v4.1-flash', 'xhigh')).toBe('opencode-go/deepseek-v4.1-flash#max')
    expect(await run('opencode-go/deepseek-v4.1-flash', 'medium')).toBe('opencode-go/deepseek-v4.1-flash')
    // A model the list doesn't have, and one that names its variant already: as they are.
    expect(await run('nobody/gpt-9', 'high')).toBe('nobody/gpt-9')
    expect(await run('opencode-go/deepseek-v4.1-flash#low', 'xhigh')).toBe('opencode-go/deepseek-v4.1-flash#low')
  }, 40_000)

  it("gives the words as the turn's server sends them, before `run` prints them whole, and none twice", async () => {
    let early = ''
    const events = await collect(make().run(turn('espere')), (ev) => {
      if (ev.type !== 'text') return
      early += ev.delta
      if (early.length === 15) writeFileSync(join(dir, 'go'), '') // only now does `run` print
    })
    expect(texts(events)).toHaveLength(3)
    expect(reply(events).turn).toBe('1')
  }, 20_000)

  it("gives the rest from `run` when the server's stream drops halfway", async () => {
    const events = await collect(make().run(turn('espere e caia')), (ev) => ev.type === 'text' && setTimeout(() => writeFileSync(join(dir, 'go'), ''), 200))
    expect(texts(events)).toEqual(['server=', expect.stringMatching(/^\d+ session=/)])
    expect(reply(events).turn).toBe('1')
  }, 20_000)

  it('counts what a stopped turn used and still deletes its session', async () => {
    const stop = new AbortController()
    // Stopped once the reply is under way (its first words), however long the start took.
    const events = await collect(make().run(turn('demore', stop.signal)), (ev) => ev.type === 'text' && stop.abort())
    expect(events.find((e) => e.type === 'done' || e.type === 'error')).toBeUndefined()
    expect(events.at(-1)).toEqual({ type: 'progress', tokens: 408, cacheRead: 0 })
    expect(stored()).toEqual({})
    expect(servers()).toBe(0)
  }, 20_000)

  it('keeps running V1 the way it always did', async () => {
    const e = make('1.15.10')
    expect(e.sessions).toBe(false)
    await collect(e.run(turn()))
    expect(calls()).toHaveLength(1)
    expect(runs()[0]!.run!.slice(0, 5)).toEqual(['run', '--print-logs', '--log-level', 'ERROR', '--pure'])
    expect(runs()[0]!.run).not.toContain('--session')
  }, 20_000)

  // ---- a conversation kept between replies ----

  it('goes on in the same session of the same server, with only the new message and its own usage', async () => {
    const e = make()
    expect(e.sessions).toBe(true)
    expect(make('2.2.6').sessions).toBe(false) // a step there may miss the app's tools
    const one = reply(await collect(e.run(kept('s1', false, 'primeira'))))
    const events = await collect(e.run(kept('s1', true, 'segunda')))
    expect(reply(events)).toEqual({ ...one, turn: '2' })
    expect(events.at(-1)).toMatchObject({ usage: { inputTokens: 403, outputTokens: 5, apiCostUsd: 0.01 }, context: 408 })
    // Out of the lists of the person's OpenCode, and with a title, so that no model is asked for one.
    expect(stored()).toEqual({ [one.session]: expect.objectContaining({ title: 'Tucano', turns: ['primeira', 'segunda'], time: { archived: 1 } }) })
    e.release!('s1')
    await e.settle!()
    expect(stored()).toEqual({})
    expect(servers()).toBe(0)
  }, 20_000)

  it('goes on in another server when that one died, or was opened with something that changed since', async () => {
    const e = make()
    const seen: { server: string; session: string; turn: string }[] = []
    const next = async (t: Partial<Turn> = {}): Promise<void> => void seen.push(reply(await collect(e.run({ ...kept('s1', seen.length > 0, 'oi'), ...t }))))
    await next()
    process.kill(Number(seen[0]!.server), 'SIGKILL')
    await next()
    login('c1') // the person signs in to a provider, in their own OpenCode
    await next()
    await next()
    login('c1', 'c2')
    await next()
    shell['ACME_KEY'] = 'k2' // a key in their shell
    await next()
    delete shell['ACME_KEY']
    await next({ mcpUrl: 'http://127.0.0.1:2/mcp/x' })
    expect(new Set(seen.map((s) => s.session)).size).toBe(1)
    expect(seen.map((s) => s.turn)).toEqual(['1', '2', '3', '4', '5', '6', '7'])
    expect(seen[3]!.server).toBe(seen[2]!.server) // nothing changed there
    expect(new Set(seen.map((s) => s.server)).size).toBe(6)
    await until(() => servers() === 2) // the one waiting, and the killed one, which couldn't say it ended
    expect(servers()).toBe(2)
  }, 60_000)

  it('sends the whole conversation again when OpenCode no longer has the session', async () => {
    const e = make()
    const one = reply(await collect(e.run(kept('s1', false, 'primeira'))))
    rmSync(join(dir, 'sessions'), { recursive: true }) // the person deleted it there
    const two = reply(await collect(e.run(kept('s1', true, 'segunda'))))
    expect(two).toMatchObject({ turn: '1' })
    expect(two.session).not.toBe(one.session)
    expect(runs().at(-1)!.prompt).toBe('a conversa toda, e segunda')
    expect(reply(await collect(e.run(kept('s1', true, 'terceira'))))).toEqual({ ...two, turn: '2' })
    expect(runs().at(-1)!.prompt).toBe('terceira')
  }, 30_000)

  it('replies as before, from the whole conversation, on a server that would show the session to the person', async () => {
    process.env['FAKE_OPENCODE_OLD'] = '1'
    const e = make()
    expect(reply(await collect(e.run(kept('s1', false, 'primeira')))).turn).toBe('1')
    expect(stored()).toEqual({})
    expect(reply(await collect(e.run(kept('s1', true, 'segunda')))).turn).toBe('1')
    expect(runs().at(-1)!.prompt).toBe('a conversa toda, e segunda')
    expect(stored()).toEqual({})
    expect(servers()).toBe(0)
  }, 30_000)

  it('never shares a server between sessions, and has only so many waiting', async () => {
    const e = make()
    const ids = ['s1', 's2', 's3', 's4']
    const first = await Promise.all(ids.map(async (id) => reply(await collect(e.run({ ...kept(id, false, id), system: `agent ${id}` })))))
    expect(new Set(first.map((r) => r.server)).size).toBe(4)
    expect(new Set(first.map((r) => r.session)).size).toBe(4)
    for (const [i, r] of first.entries()) {
      expect(calls().find((c) => c.serve && c.pid === Number(r.server))!.config!.agents!.tucano!.system).toBe(`agent ${ids[i]}`)
      expect(stored()[r.session]!.turns).toEqual([ids[i]])
    }
    await until(() => servers() <= maxIdle())
    expect(servers()).toBe(maxIdle())
    // The one that closed goes on all the same.
    const again = await collect(e.run({ ...kept('s1', true, 'de novo'), system: 'agent s1' }))
    expect(reply(again)).toMatchObject({ session: first[0]!.session, turn: '2' })
  }, 40_000)

  it('opens the server ahead of the next reply, which waits for it', async () => {
    const e = make()
    const one = reply(await collect(e.run(kept('s1', false, 'primeira'))))
    process.kill(Number(one.server), 'SIGKILL')
    await new Promise((r) => setTimeout(r, 200))
    e.rewarm!('s1')
    e.rewarm!('s1')
    const two = reply(await collect(e.run(kept('s1', true, 'segunda'))))
    expect(two).toMatchObject({ session: one.session, turn: '2' })
    expect(calls().filter((c) => c.serve)).toHaveLength(2)
    e.rewarm!('s1') // open already
    e.rewarm!('nunca vista')
    expect(reply(await collect(e.run(kept('s1', true, 'terceira')))).server).toBe(two.server)
  }, 30_000)

  it('keeps nothing of a reply that was stopped or that grew past what the app goes on with', async () => {
    const e = make()
    const stop = new AbortController()
    await collect(e.run(kept('s1', false, 'demore', stop.signal)), (ev) => ev.type === 'text' && stop.abort())
    expect((await collect(e.run(kept('s2', false, 'enorme')))).at(-1)).toMatchObject({ type: 'done', context: 70_005 })
    expect(stored()).toEqual({})
    expect(servers()).toBe(0)
  }, 30_000)

  it("goes on after the app starts again, and deletes what the app's last run left", async () => {
    const before = make()
    const one = reply(await collect(before.run(kept('s1', false, 'primeira'))))
    await collect(before.run(kept('s2', false, 'primeira')))
    const state: unknown = JSON.parse(JSON.stringify(before.saved!('s1')))
    before.dispose!()
    await until(() => Object.keys(stored()).length === 2)
    const e = make()
    expect(e.restore!('s1', state)).toBe(true)
    expect(e.restore!('s3', { session: 'ses_da_pessoa' })).toBe(false)
    e.clean!('')
    await e.settle!()
    expect(Object.keys(stored())).toEqual([one.session])
    expect(reply(await collect(e.run(kept('s1', true, 'segunda'))))).toMatchObject({ session: one.session, turn: '2' })
  }, 30_000)

  it('deletes a session let go with no server open for it', async () => {
    const e = make()
    const one = reply(await collect(e.run(kept('s1', false, 'primeira'))))
    process.kill(Number(one.server), 'SIGKILL')
    await new Promise((r) => setTimeout(r, 200))
    e.release!('s1')
    await e.settle!()
    expect(stored()).toEqual({})
  }, 30_000)
})
