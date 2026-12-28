// Several things asked at once: each request in a lane of its own, reading only what is its own, and each thing going
// on as soon as its part is back (src/core/delegations.ts, runs.ts), as the person follows them (src/shared/work-subjects.ts).
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { knownSubject, laneOfAsk, samePart, sameSubject, threadForAsk } from '../src/core/delegations'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { routerSystem } from '../src/core/router'
import { passedHistory, Runner } from '../src/core/runs'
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
  const back = (t: Pick<Turn, 'prompt'>): string => /(?:Voltou do que você pediu ao seu time|Back from what you asked of your team):[\s\S]*$/.exec(t.prompt)?.[0] ?? ''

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

  // Four messages in a row: each reply does its own, though all of them are there by the time it starts.
  it('messages in a row are each answered for what they ask, and each knows the ones before it are taken', async () => {
    for (const place of ['c', 'dm']) {
      if (place === 'dm') db.createConversation({ id: 'dm', kind: 'dm', name: 'duda', members: ['duda'], owner: db.ownerId() })
      turns = []
      const r = runner(async () => (await nap(300), 'Feito.'))
      const say = (t: string): Promise<void> => r.send(place, `${place === 'c' ? '@duda ' : ''}${t}`)
      await Promise.all([say('vídeo do café'), nap(5).then(() => say('outro: gelo')), nap(10).then(() => say('mais um: camisa'))])
      await r.idle()
      const last = turns.map((t) => [...t.prompt.matchAll(/(vídeo do café|outro: gelo|mais um: camisa)/g)].at(-1)![1])
      expect(last.sort()).toEqual(['mais um: camisa', 'outro: gelo', 'vídeo do café'])
      const camisa = turns.find((t) => /mais um: camisa/.test(t.prompt))!.prompt
      expect(camisa).toMatch(/^1\. "(@duda )?vídeo do café"/m)
      expect(camisa).toMatch(/^2\. "(@duda )?outro: gelo"/m)
    }
  }, 20_000)

  it('what is said in a thread while its first message is still being picked up goes into that reply', async () => {
    const r = runner(async (who, t) => {
      if (who === 'duda' && !back(t)) {
        await nap(300)
        const got = JSON.stringify(await ask(t, 'rui', 'café', 'Pesquisa'))
        return got.includes('com capa') ? 'Li: com capa.' : 'Pedi.'
      }
      return 'Feito.'
    })
    await r.send('c', 'vídeo: café') // the router is picking
    const root = db.messages().find((m) => m.author.kind === 'person')!.id
    await r.send('c', '@duda faz esse aqui, com capa', [], root)
    await r.idle()
    expect(turns.filter((t) => t.who === 'rui')).toHaveLength(1) // asked once
    expect(db.recentMessages('c', 50, root).some((m) => m.text === 'Li: com capa.')).toBe(true)
    expect(db.message(db.recentMessages('c', 50, root).find((m) => m.author.kind === 'person')!.id)?.sendMode).toBeUndefined()
  }, 20_000)

  it('a word about one of several works goes to that one, with what comes back, and nothing is asked again', async () => {
    const r = runner(async (who, t) => {
      if (who === 'rui') await nap(700)
      if (who !== 'duda' || back(t)) return 'Feito.'
      if (!t.prompt.includes('capa preta')) await ask(t, 'rui', /avião/.test(t.prompt.split('café').at(-1)!) ? 'Avião' : 'Café', 'Pesquisa')
      else {
        // As its context numbers them: the works it waits on, by what was asked.
        const n = Number(/^(\d+)\. "(?:@duda )?vídeo do avião" .*Rui \(Avião, Pesquisa\)/m.exec(t.prompt)?.[1])
        await callTool(t.mcpUrl!, 'tell_running_reply', { text: 'capa preta', reply: n })
      }
      return 'Certo.'
    })
    await r.send('c', '@duda vídeo do café')
    await nap(200)
    await r.send('c', '@duda vídeo do avião')
    await nap(200)
    await r.send('c', '@duda no do avião, capa preta')
    await r.idle()
    expect(turns.filter((t) => t.who === 'rui')).toHaveLength(2)
    const heard = turns.filter((t) => t.who === 'duda' && back(t) && t.prompt.includes('capa preta'))
    expect(heard.map((t) => /\((Café|Avião), Pesquisa\)/.exec(back(t))?.[1])).toEqual(['Avião'])
  }, 20_000)

  it('a part under way in work asked apart is not asked twice', async () => {
    let said = ''
    const r = runner(async (who, t) => {
      if (who === 'rui') await nap(500)
      if (who === 'duda' && !back(t)) said = JSON.stringify(await ask(t, 'rui', t.prompt.includes('e a camisa') ? 'Gelo' : 'Gelo na airfryer', 'Pesquisa'))
      return 'Feito.'
    })
    await r.send('c', '@duda vídeo do gelo')
    await nap(200)
    await r.send('c', '@duda e a camisa')
    await r.idle()
    expect([turns.filter((t) => t.who === 'rui').length, /Não enviado|Not sent/.test(said)]).toEqual([1, true])
    await r.send('c', '@duda e a camisa, de novo') // that work is over: asked again, it is done again
    await r.idle()
    expect(turns.findLast((t) => t.who === 'duda' && !back(t))!.prompt).toMatch(/(?:Já terminou|Already over)[^\n]*\n- "@duda vídeo do gelo"/)
    expect(turns.filter((t) => t.who === 'rui')).toHaveLength(2)
  }, 20_000)

  it('the turn passed on by a reply goes on with what that one was about, whatever was asked since', () => {
    const say = (id: string, at: number, job?: string): Message => ({ id, conversationId: 'c', author: job ? { kind: 'agent', id: 'rui' } : { kind: 'person', id: 'eu' }, text: id, at, ...(job ? { run: { status: 'done', steps: [], job } } : {}) }) as Message
    expect(passedHistory([say('café', 0), say('gelo', 1), say('r-café', 2, 'café'), say('r-gelo', 3, 'gelo')], 'café').map((m) => m.id)).toEqual(['gelo', 'r-gelo', 'café', 'r-café'])
  })

  it('an agent with a computer keeps each thing in a folder of its own', async () => {
    db.saveAgent(agent('rui', { reportsTo: 'duda', computer: true }))
    const r = runner(async (who, t) => {
      if (who === 'duda' && !back(t)) for (const x of ['Café amargo', 'Gelo']) (await ask(t, 'rui', x, 'Vídeo'), await ask(t, 'bia', x, 'Texto'))
      return 'Feito.'
    })
    await r.send('c', '@duda dois vídeos')
    await r.idle()
    const folder = (who: string): unknown[] => turns.filter((t) => t.who === who).map((t) => /(?:na pasta|in the folder) "([^"]+)"/.exec(t.prompt)?.[1]).sort()
    expect([folder('rui'), folder('bia')]).toEqual([['cafe-amargo', 'gelo'], [undefined, undefined]])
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

  it('the same part asked from elsewhere is known by its names, or by what the person wrote', () => {
    const is = (subject: string, piece: string, d: Partial<Delegation>, about = ''): boolean => samePart({ subject, piece }, d as Delegation, about)
    expect([is('Gelo', 'Capa', { subject: 'Gelo na airfryer', piece: 'Capa e edição' }), is('Café amargo', 'Pesquisa', { piece: 'Pesquisa' }, 'um vídeo sobre por que o café fica amargo')]).toEqual([true, true])
    expect([is('Camisa', 'Capa', { subject: 'Gelo', piece: 'Capa' }), is('Gelo', 'Roteiro', { subject: 'Gelo', piece: 'Capa' }), is('Camisa', 'Capa', { piece: 'Capa' }, 'vídeo do café')]).toEqual([false, false, false])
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
