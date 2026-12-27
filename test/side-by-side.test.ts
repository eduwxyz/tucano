// Several things asked at once: each request in a lane of its own, reading only what is its own, and each thing going
// on as soon as its part is back (src/core/delegations.ts, runs.ts), as the person follows them (src/shared/work-subjects.ts).
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { knownSubject, laneOfAsk, sameSubject, threadForAsk } from '../src/core/delegations'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { routerSystem } from '../src/core/router'
import { Runner } from '../src/core/runs'
import { withoutTheirTeams } from '../src/shared/org'
import type { Agent, Delegation, DelegationRef, EngineId, Message, Run, Settings } from '../src/shared/types'
import { doneOf, subjectsOf } from '../src/shared/work-subjects'
import { sideBySide } from '../src/shared/work-view'
import { testDir } from './helpers/temp'

const ready = { installed: true, loggedIn: true }
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('a lead that splits several things', () => {
  let db: Db
  let gateway: Gateway
  let turns: { who: string; prompt: string; from: number; to: number }[]
  beforeEach(async () => {
    db = new Db(join(testDir('ad-side-'), 'test.db'))
    db.saveAgent(agent('duda'))
    for (const id of ['rui', 'bia']) db.saveAgent(agent(id, { reportsTo: 'duda' }))
    db.createConversation({ id: 'c', kind: 'channel', name: 'conteudo', members: ['duda', 'rui', 'bia'] })
    gateway = new Gateway()
    await gateway.start()
    turns = []
    return async () => { await gateway.stop(); db.close() }
  })

  // `act`: what each agent does on a turn; what it returns is what it says.
  function runner(act: (who: string, t: Turn) => Promise<string>, routed?: string[]): Runner {
    const claude: Engine = {
      id: 'claude',
      async *run(t) {
        if (t.system === routerSystem()) return void (yield { type: 'done', text: JSON.stringify({ handles: routed ?? ['duda'], reason: '' }), usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } })
        const who = /(?:Você é|You are) (Duda|Rui|Bia)/.exec(t.system)?.[1]?.toLowerCase()
        const turn = { who: who ?? '', prompt: t.prompt, from: Date.now(), to: 0 }
        if (who) turns.push(turn)
        const text = who ? await act(who, t) : 'ok'
        turn.to = Date.now()
        yield { type: 'text', delta: text }
        yield { type: 'done', text, usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
      }
    }
    const ids = ['codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as const
    const engines = { claude, ...Object.fromEntries(ids.map((id) => [id, fakeEngine(id)])) } as Record<EngineId, Engine>
    const settings = { workspaceName: 'Edu', context: '', engines: Object.fromEntries(['claude', ...ids].map((id) => [id, ready])), routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3 } as unknown as Settings
    return new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: testDir('ad-side-w-'), gateway })
  }
  const ask = (t: Turn, to: string, subject: string, piece: string): Promise<unknown> => callTool(t.mcpUrl!, 'delegate', { to, request: `${piece} do ${subject}`, subject, piece })
  const back = (t: Turn): string => /(?:Voltou do que você pediu ao seu time|Back from what you asked of your team):[\s\S]*$/.exec(t.prompt)?.[0] ?? ''

  it('runs several requests to the same agent at once, and each one does its own', async () => {
    const r = runner(async (who, t) => {
      if (who === 'duda' && !back(t)) for (const x of ['café', 'gelo', 'avião']) await ask(t, 'rui', x, 'Pesquisa')
      if (who !== 'rui') return 'Pedi.'
      await nap(400)
      // What it is on is the last request it reads, as the instruction says: "the message above".
      return `Fiz ${[...t.prompt.matchAll(/Pesquisa do (café|gelo|avião)/g)].map((m) => m[1]).join('+')}`
    })
    await r.send('c', '@duda três vídeos: café, gelo e avião')
    await r.idle()
    const on = turns.filter((t) => t.who === 'rui')
    expect(on).toHaveLength(3)
    expect(Math.max(...on.map((t) => t.from))).toBeLessThan(Math.min(...on.map((t) => t.to))) // all three under way together
    for (const d of db.delegationsFrom('duda', 'c', db.messages().find((m) => m.author.kind === 'person')!.id)) {
      expect(d).toMatchObject({ state: 'done', piece: 'Pesquisa' })
      expect(db.message(d.result!)?.text).toBe(`Fiz ${d.subject}`)
    }
  }, 20_000)

  it('two requests on the same thing go one after the other, and each still does its own', async () => {
    const r = runner(async (who, t) => {
      if (who === 'duda' && !back(t)) for (const x of ['Pesquisa', 'Resumo']) await callTool(t.mcpUrl!, 'delegate', { to: 'rui', request: `${x} da loja` })
      if (who !== 'rui') return 'Pedi.'
      await nap(150)
      return `Fiz ${[...t.prompt.matchAll(/^(Pesquisa|Resumo) da loja/gm)].map((m) => m[1]).join('+')}`
    })
    await r.send('c', '@duda pesquisa e resumo')
    await r.idle()
    const [a, b] = turns.filter((t) => t.who === 'rui')
    expect(b!.from).toBeGreaterThanOrEqual(a!.to)
    expect(db.liveDelegations(0).sort((x, y) => x.createdAt - y.createdAt).map((x) => db.message(x.result!)?.text)).toEqual(['Fiz Pesquisa', 'Fiz Resumo'])
  }, 20_000)

  it('goes on with one thing as soon as its part is back, without waiting for the others', async () => {
    const r = runner(async (who, t) => {
      const came = back(t)
      if (who === 'duda' && !came) for (const x of ['café', 'gelo']) await ask(t, 'rui', x, 'Pesquisa')
      if (who === 'duda' && /\(café, Pesquisa\): /.test(came.split(/Ainda em andamento|Still going/)[0]!)) await ask(t, 'bia', 'Cafe', 'Roteiro')
      if (who === 'rui') await nap(t.prompt.includes('Pesquisa do gelo') ? 1500 : 50)
      return 'Feito.'
    })
    await r.send('c', '@duda dois vídeos: café e gelo')
    await r.idle()
    const [bia] = turns.filter((t) => t.who === 'bia')
    const slow = turns.find((t) => t.who === 'rui' && t.prompt.includes('Pesquisa do gelo'))!
    expect(bia!.from).toBeLessThan(slow.to)
    expect(bia!.prompt).toContain('Feito.') // the research it goes on from
    expect(db.liveDelegations(0).find((d) => d.to === 'bia')?.subject).toBe('café') // the same name, however it was written
    expect(back({ prompt: turns.filter((t) => t.who === 'duda')[1]!.prompt } as Turn)).toMatch(/não espere|do not wait/i)
  }, 20_000)

  it('cancelling one leaves the others of the same agent going', async () => {
    const r = runner(async (who, t) => {
      if (who === 'duda' && !back(t)) for (const x of ['café', 'gelo']) await ask(t, 'rui', x, 'Pesquisa')
      if (who === 'rui') await nap(700)
      return 'Feito.'
    })
    await r.send('c', '@duda dois vídeos: café e gelo')
    for (let i = 0; i < 200 && turns.filter((t) => t.who === 'rui').length < 2; i++) await nap(10)
    const [a, b] = db.openDelegations()
    r.cancelRequest(a!.id, db.owner())
    await r.idle()
    expect([db.delegation(a!.id)?.state, db.delegation(b!.id)?.state]).toEqual(['cancelled', 'done'])
  }, 20_000)

  it('the router picking a lead and its team calls the lead alone', async () => {
    const r = runner(async () => 'Feito.', ['duda', 'rui', 'bia'])
    await r.send('c', 'preciso de quatro vídeos, com pesquisa e roteiro')
    await r.idle()
    expect(turns.map((t) => t.who)).toEqual(['duda'])
    expect(db.messages().find((m) => m.author.kind === 'system')?.text).toMatch(/\*\*Duda\*\*(?!.*Rui)/)
  })

  it('with no one leading, whoever was already handed a part is not called on top of it', async () => {
    for (const id of ['rui', 'bia']) db.saveAgent(agent(id))
    const r = runner(async (who, t) => {
      if (who === 'duda' && !back(t)) await ask(t, 'rui', 'café', 'Pesquisa')
      return 'Feito.'
    }, ['duda', 'rui'])
    await r.send('c', 'um vídeo do café')
    await r.idle()
    expect(db.messages().find((m) => m.author.kind === 'system')?.text).toContain('**Rui**') // picked too
    expect(turns.map((t) => t.who)).toEqual(['duda', 'rui', 'duda']) // and called once, by what Duda asked
  })
})

describe('what a request reads and what it is called', () => {
  const d = (id: string, more: Partial<Delegation> = {}): Delegation => ({ id, from: 'duda', to: 'rui', conversationId: 'c', rootId: `ask-${id}`, threadId: 't', originConversationId: 'c', originThreadId: 't', originMessageId: 'lead', requestedBy: 'eu', text: id, state: 'open', createdAt: 1, ...more })
  const m = (id: string, at: number, run?: Partial<Run>, by = 'duda'): Message => ({ id, conversationId: 'c', threadId: 't', author: run ? { kind: 'agent', id: by } : { kind: 'person', id: 'eu' }, text: id, at, ...(run ? { run: { status: 'done', steps: [], ...run } } : {}) })
  const asks = (x: Delegation): Partial<Run> => ({ delegation: { id: x.id, to: x.to, conversationId: 'c', rootId: x.rootId, threadId: 't' } })

  it('only its own request, last, after what was delivered for the same thing', () => {
    const [a, b, done, other] = [d('a', { subject: 'Café' }), d('b', { subject: 'Gelo' }), d('p', { subject: 'Café', to: 'lia', state: 'done', result: 'r-p' }), d('q', { subject: 'Gelo', to: 'lia', state: 'done', result: 'r-q' })]
    const all = [a, b, done, other]
    const thread = [m('eu', 0), m('lead', 1, { delegations: [] }), m('ask-a', 2, asks(a)), m('ask-b', 3, asks(b)), m('r-p', 4, { handed: 'p' }, 'lia'), m('r-q', 5, { handed: 'q' }, 'lia'), m('eu-2', 6), m('r-b', 7, { handed: 'b', status: 'working' }, 'rui')]
    const read = (x: Delegation): string[] => threadForAsk(thread, x, (id) => all.find((y) => y.id === id)).map((y) => y.id)
    expect(read(a)).toEqual(['eu', 'lead', 'r-p', 'ask-a', 'eu-2'])
    expect(read(b)).toEqual(['eu', 'lead', 'r-q', 'ask-b', 'eu-2', 'r-b'])
  })

  it('what it handed on itself while on it stays in view', () => {
    const [a, sub] = [d('a'), d('s', { from: 'rui', to: 'lia', originMessageId: 'r-a', state: 'done', result: 'r-s' })]
    const thread = [m('ask-a', 1, asks(a)), m('r-a', 2, { handed: 'a' }, 'rui'), m('ask-s', 3, asks(sub), 'rui'), m('r-s', 4, { handed: 's' }, 'lia')]
    expect(threadForAsk(thread, a, (id) => [a, sub].find((y) => y.id === id)).map((y) => y.id)).toEqual(['ask-a', 'r-a', 'ask-s', 'r-s'])
  })

  it('different things have a lane each in a thread they share; the same one, or none named, goes in order', () => {
    const x = { subject: 'Café amargo' }
    expect([d('a', x), d('b', { subject: 'cafe  amargo' }), d('c', { subject: 'Gelo' })].map(laneOfAsk)).toEqual(['cafe amargo', 'cafe amargo', 'gelo'])
    expect([d('a'), d('a', { ...x, threadId: undefined }), d('a', { ...x, private: true }), undefined].map(laneOfAsk)).toEqual([undefined, undefined, undefined, undefined])
  })

  it('one thing keeps one name, and two things are never made one', () => {
    const known = ['Gelo na airfryer', 'Rastro do avião', 'Vídeo 1', 'Vídeo 10']
    expect(['gelo airfryer', 'RASTRO DE AVIÃO', 'Video 1', 'Vídeo 2'].map((x) => knownSubject(x, known, false))).toEqual(['Gelo na airfryer', 'Rastro do avião', 'Vídeo 1', 'Vídeo 2'])
    // A shorter name is the same thing once parts go on, but may be another one in the first split.
    expect([knownSubject('Avião', known, true), knownSubject('Avião', known, false), knownSubject('Vídeo', known, true)]).toEqual(['Rastro do avião', 'Avião', 'Vídeo'])
    expect([knownSubject('Plano B', ['Plano A'], false), sameSubject({ subject: 'Café' }, {}), sameSubject({}, {})]).toEqual(['Plano B', false, true])
  })

  it('leaves out only those under someone else picked', () => {
    const team = [agent('duda'), agent('rui', { reportsTo: 'duda' }), agent('bia', { reportsTo: 'rui' }), agent('solo')]
    const of = (...ids: string[]): string[] => withoutTheirTeams(team, team.filter((a) => ids.includes(a.id))).map((a) => a.id)
    expect([of('duda', 'rui', 'bia', 'solo'), of('rui', 'solo'), of('bia')]).toEqual([['duda', 'solo'], ['rui', 'solo'], ['bia']])
  })
})

describe('several things as a person follows them', () => {
  const ref = (id: string, subject?: string, piece?: string, to = 'rui'): DelegationRef => ({ id, to, conversationId: 'c', rootId: `r-${id}`, threadId: 't', ...(subject ? { subject } : {}), ...(piece ? { piece } : {}) })
  const reply = (id: string, at: number, end: number | undefined, run: Partial<Run>, by = 'duda'): Message => ({ id, conversationId: 'c', author: { kind: 'agent', id: by }, text: id, at, run: { status: end === undefined ? 'working' : 'done', steps: [], startedAt: at, ...(end === undefined ? {} : { endedAt: end }), ...run } })
  const see = (replies: Message[], live = true, delegations: Delegation[] = []) => subjectsOf({ replies, delegations, live, waitsOnPerson: (m) => m.run?.status === 'waiting_approval' })
  const states = (s: ReturnType<typeof see>): unknown => s.map((x) => [x.name, x.state, x.pieces.map((p) => `${p.name} ${p.state}`)])
  const lead = reply('l1', 0, 1, { delegations: [ref('a', 'Café', 'Pesquisa'), ref('b', 'Gelo', 'Pesquisa')] })

  it('one is whole only once whoever leads read it and asked for nothing more', () => {
    const open = { id: 'b', state: 'open' } as Delegation
    const a = reply('ra', 1, 5, { handed: 'a' }, 'rui')
    expect(states(see([lead, a], true, [open]))).toEqual([['Café', 'ready', ['Pesquisa done']], ['Gelo', 'now', ['Pesquisa queued']]])
    const more = reply('l2', 5, 6, { delegations: [ref('c', 'Café', 'Roteiro', 'bia')] })
    const c = reply('rc', 6, 8, { handed: 'c' }, 'bia')
    expect(states(see([lead, a, more, c, reply('l3', 8, undefined, {})], true, [open]))).toEqual([['Café', 'ready', ['Pesquisa done', 'Roteiro done']], ['Gelo', 'now', ['Pesquisa queued']]])
    const read = see([lead, a, more, c, reply('l3', 8, 9, {})], true, [open])
    expect([states(read), doneOf(read)]).toEqual([[['Café', 'done', ['Pesquisa done', 'Roteiro done']], ['Gelo', 'now', ['Pesquisa queued']]], 1])
  })

  it('a day later, with the requests gone from the window, it reads the same', () => {
    const all = [lead, reply('ra', 1, 5, { handed: 'a' }, 'rui'), reply('rb', 1, 6, { handed: 'b', status: 'failed' }, 'rui')]
    expect(states(see(all, false))).toEqual([['Café', 'done', ['Pesquisa done']], ['Gelo', 'failed', ['Pesquisa failed']]])
  })

  it('a part done over is one part, as it is now, and one waiting on the person says so', () => {
    const again = reply('l2', 5, 6, { delegations: [ref('a2', 'Café', 'Pesquisa')] })
    const v = see([lead, reply('ra', 1, 5, { handed: 'a' }, 'rui'), reply('rb', 1, 5, { handed: 'b', status: 'waiting_approval' }, 'rui'), again, reply('ra2', 6, undefined, { handed: 'a2' }, 'rui')])
    expect(states(v)).toEqual([['Café', 'now', ['Pesquisa now']], ['Gelo', 'you', ['Pesquisa you']]])
  })

  it('one thing shows its parts when they were named; unnamed ones are followed as before', () => {
    expect(states(see([reply('l1', 0, 1, { delegations: [ref('a', undefined, 'Pesquisa')] })]))).toEqual([['', 'now', ['Pesquisa queued']]])
    expect(see([reply('l1', 0, 1, { delegations: [ref('a'), ref('b', undefined, 'Roteiro')] })])).toEqual([])
    // Named on the first part and left out of the next ones: still that one thing. Beside two, it is neither.
    expect(states(see([reply('l1', 0, 1, { delegations: [ref('a', 'Café', 'Pesquisa'), ref('b', undefined, 'Roteiro')] })]))).toEqual([['Café', 'now', ['Pesquisa queued', 'Roteiro queued']]])
    expect(see([reply('l1', 0, 1, { delegations: [ref('a', 'Café', 'Pesquisa'), ref('b', 'Gelo', 'Pesquisa'), ref('x')] })]).map((x) => x.name)).toEqual(['Café', 'Gelo'])
  })

  it('what one agent does at once is drawn on lines of its own', () => {
    const [a, b, c] = [{ from: 0, to: 10 }, { from: 2 }, { from: 11, to: 12 }]
    const v = sideBySide([c!, a!, b!], 20)
    expect([v.rows, v.at.get(a!), v.at.get(b!), v.at.get(c!)]).toEqual([2, 0, 1, 0])
  })
})
