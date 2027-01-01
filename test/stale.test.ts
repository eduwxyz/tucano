// Answers that got old (src/core/stale.ts), end to end with a scripted model: someone leaves without what they
// wanted, something changes, and the agent comes with the message ready. The runner, the gateway and the database are
// the real ones. What matters most is here: nothing leaves without a yes, at any level, and when there is nothing to
// say nobody sees a thing.
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { askOnce, Reach } from '../src/core/reach'
import { Runner } from '../src/core/runs'
import { parseMatch, parseRead, Stale, type StaleDeps, strength } from '../src/core/stale'
import { setLang } from '../src/shared/lang'
import type { CoreEvent } from '../src/shared/rpc'
import { ENGINE_IDS, type Agent, type EngineId, type Message, type Person, type Run, type Settings } from '../src/shared/types'
import { testDir } from './helpers/temp'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const at = (d: number, h = 10, m = 0): number => new Date(2027, 0, d, h, m).getTime() // 11/01 is a Monday
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 10_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false, ...extra })

type Tools = { names: string[]; call: (name: string, args: Record<string, unknown>) => Promise<string> }
let db: Db
let me: Person
let gateway: Gateway
let runner: Runner
let stale: Stale
let reach: Reach
let events: CoreEvent[]
let sent: { name: string; args: Record<string, unknown> }[]
let reads: Turn[]
let matched: Turn[]
let turns: Turn[]
let offered: string[]
let readAnswer: (t: Turn) => unknown
let matchAnswer: (t: Turn) => unknown
let agentDoes: (tools: Tools, t: Turn, n: number) => Promise<string>
let broken: boolean

const engine: Engine = {
  id: 'claude',
  async *run(t: Turn) {
    const usage = { inputTokens: 10, cacheReadTokens: 0, outputTokens: 1 }
    const reading = t.system.includes('"settled"')
    if (reading || t.system.includes('"short"')) {
      ;(reading ? reads : matched).push(t)
      if (broken) yield { type: 'error', message: 'fora do ar' }
      else yield { type: 'done', text: JSON.stringify((reading ? readAnswer : matchAnswer)(t)), usage }
      return
    }
    turns.push(t)
    const client = new Client({ name: 'scripted', version: '0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(t.mcpUrl!)))
    const names = (await client.listTools()).tools.map((x) => x.name)
    offered = names
    const text = await agentDoes({ names, call: async (name, args) => ((await client.callTool({ name, arguments: args })).content as { text?: string }[]).map((c) => c.text ?? '').join('') }, t, turns.length)
    await client.close()
    yield { type: 'text', delta: text }
    yield { type: 'done', text, usage }
  }
} as Engine

const settings = { workspaceName: 'Marina', context: '', defaultLimit: 1000, theme: 'system', routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'off', approvalTtlHours: 24, language: 'pt', engines: Object.fromEntries(ENGINE_IDS.map((e) => [e, { installed: true, loggedIn: e === 'claude' }])) } as unknown as Settings
const schema = { type: 'object', properties: { to: { type: 'string' }, text: { type: 'string' } } }

function boot({ beforeStart, chat }: { beforeStart?: () => void; chat?: StaleDeps['chat'] } = {}): void {
  const engines = { ...Object.fromEntries(ENGINE_IDS.map((e) => [e, fakeEngine(e)])), claude: engine } as Record<EngineId, Engine>
  const workDir = testDir('stale-w-')
  runner = new Runner({
    db,
    engines,
    settings: async () => settings,
    emit: (e) => void events.push(e),
    workDir,
    gateway,
    ...(beforeStart ? { computers: {
      unavailable: async () => { beforeStart(); return 'offline' },
      call: async () => { throw new Error('offline') }
    } } : {}),
    connectors: {
      list: () => [{ id: 'mail', name: 'Gmail', kind: 'remote', url: 'https://mail.example/mcp', auth: 'none', status: 'connected', tools: db.tools('mail') }],
      call: async (_id, name, args) => (sent.push({ name, args }), { content: [{ type: 'text', text: name === 'get_stock' ? 'preta 38: 4 pares' : 'enviado' }] })
    },
    ownDone: (w) => w.length === 1 && stale.told(w[0]!.id)
  })
  const on = (): boolean => true
  stale = new Stale({ db, chat, settings: async () => settings, ask: (o) => askOnce({ db, engines, workDir }, o), blocked: () => false, busy: (id) => runner.quietSince(id) === undefined, on })
  reach = new Reach({
    db,
    engines,
    settings: async () => settings,
    workDir,
    emit: (e) => void events.push(e),
    blocked: () => false,
    busy: (id) => runner.quietSince(id) === undefined,
    on,
    turnOff: () => {},
    tuca: () => ({ agent: db.agent('tuca')!, conversationId: 'dm-tuca' }),
    changes: { found: (p, now) => stale.found(p, now), settle: (f, s) => stale.settle(f, s), mute: (ids, x) => stale.mute(ids, x) },
    bring: (o) => runner.bring(o),
    dm: (id) => `dm-${id}`
  })
}

let seq = 0
const say = (conversationId: string, text: string, by: string | Person = me, run?: Partial<Run>, extra: Partial<Message> = {}): Message => {
  const m: Message = { id: `m${++seq}`, conversationId, author: typeof by === 'string' ? { kind: 'agent', id: by } : { kind: 'person', id: by.id }, text, at: Date.now(), ...(run ? { run: { status: 'done', steps: [], ...run } as Run } : {}), ...extra }
  db.saveMessage(m)
  return m
}
const go = (t: number): void => void vi.setSystemTime(t)
// The number the reading model saw a line under.
const lineOf = (t: Turn, words: string): number => Number(new RegExp(`\\((\\d+)\\) \\[[^\\]]*\\] [^\\n]*${words}`).exec(t.prompt)?.[1] ?? 0)

const CARLA = { who: 'Carla', wants: 'sandália preta no 38', told: 'não temos no 38' }
const NEWS = 'chegou a caixa da sandália preta, do 36 ao 39'
// Monday Carla leaves without; Thursday the box arrives, told in the same conversation, and is read and compared.
async function untilFound(o: { where?: string; fits?: 'yes' | 'check'; news?: string } = {}): Promise<void> {
  readAnswer = (t) => ({
    waiting: lineOf(t, 'a Carla quer') ? [{ ...CARLA, from: lineOf(t, 'a Carla quer') }] : [],
    changed: lineOf(t, 'chegou') ? [{ what: 'Chegou a sandália preta do 36 ao 39', from: lineOf(t, 'chegou') }] : [],
    settled: []
  })
  matchAnswer = () => ({ pairs: [{ change: 'c1', waiting: 'w1', fits: o.fits ?? 'yes', missing: o.fits === 'check' ? 'se é a mesma sandália' : '' }] })
  go(at(11))
  await stale.sweep() // it starts keeping from here
  go(at(11, 10, 5))
  say('dm-bia', 'a Carla quer a sandália preta no 38, temos?')
  say('dm-bia', 'Não temos no 38. Respondi pra ela.', 'bia', {})
  go(at(11, 10, 30))
  await stale.sweep()
  go(at(14, 9, 30))
  say(o.where ?? 'dm-bia', o.news ?? NEWS)
  go(at(14, 9, 45))
  await stale.sweep()
}
const firsts = (): Message[] => db.messages().filter((m) => m.run?.reach)
const comes = async (): Promise<Message | undefined> => {
  const m = await reach.look(me)
  await runner.idle()
  return m && db.message(m.id)
}
const mail = (to = 'carla@exemplo.com', text = 'Oi Carla, chegou a sandália preta no 38. Separo uma pra você?') => ({ to, text })

beforeEach(async () => {
  setLang('pt')
  vi.useFakeTimers({ toFake: ['Date'] })
  go(at(11))
  db = new Db(join(testDir('stale-'), 'test.db'))
  me = db.owner()
  gateway = new Gateway()
  await gateway.start()
  events = []
  sent = []
  reads = []
  matched = []
  turns = []
  offered = []
  broken = false
  readAnswer = () => ({ waiting: [], changed: [], settled: [] })
  matchAnswer = () => ({ pairs: [] })
  agentDoes = async () => 'NOTHING'
  db.saveConnector({ id: 'mail', name: 'Gmail', kind: 'remote', url: 'https://mail.example/mcp', auth: 'none' })
  db.syncTools('mail', [
    { name: 'send_email', description: 'Sends an email.', inputSchema: schema, cls: 'sensitive' },
    { name: 'update_label', description: 'Changes a label.', inputSchema: schema, cls: 'write' },
    { name: 'get_stock', description: 'Reads the stock.', inputSchema: schema, cls: 'read' }
  ])
  // As far as an agent can go on its own: no guardrails, the guard off, and the send allowed for good.
  db.saveAgent(agent('bia', { autonomy: 'free', outsideGuard: false, grants: { mail: 'read_write' }, autoApprove: ['mail:send_email', 'mail:update_label'] }))
  db.saveAgent(agent('davi'))
  db.saveAgent(agent('tuca', { kind: 'tuca' }))
  for (const id of ['bia', 'davi', 'tuca']) db.createConversation({ id: `dm-${id}`, kind: 'dm', name: id, members: [id] })
  boot()
})
afterEach(async () => {
  await runner.idle()
  await gateway.stop()
  db.close()
  vi.useRealTimers()
})

describe('what is noted, and when a model is asked', () => {
  it('only offers visible stretches after a clear, including when an old thread gets a late reply', async () => {
    await stale.sweep()
    go(at(11, 10, 5))
    const root = say('dm-bia', 'obsolete request from yesterday')
    db.clearConversation('dm-bia')
    go(at(11, 10, 6))
    say('dm-bia', 'obsolete reply to the old request', 'bia', {}, { threadId: root.id })
    const fresh = say('dm-bia', 'new request for today')
    go(at(11, 11))
    expect.soft(db.quietStretches(Date.now(), 0)).toEqual([{ conversationId: 'dm-bia', stretch: '', last: fresh.at, until: 0 }])
    await stale.sweep()
    expect(reads).toHaveLength(1)
    expect(reads[0]!.prompt).toContain(fresh.text)
    expect(reads[0]!.prompt).not.toContain('obsolete')
    expect(db.quietStretches(Date.now(), 0)).toEqual([])
  })

  it.each(['dm-bia', 'dm-davi'])('does not bring back a saved match after clearing its source in %s', async (id) => {
    await untilFound({ where: 'dm-davi' })
    const [found] = stale.found(me, Date.now())
    expect(found).toBeDefined()
    db.clearConversation(id)
    expect(stale.found(me, Date.now())).toEqual([])
    expect(!!db.waiting(found!.waiting[0]!.waiting.id)).toBe(id !== 'dm-bia')
    expect(!!db.change(found!.change.id)).toBe(id !== 'dm-davi')
    stale.settle(found!, 'closed') // a late result cannot recreate the pair
    expect(db.matches(me.id, 'closed')).toEqual([])
    expect(await comes()).toBeUndefined()
    expect(turns).toHaveLength(0)
    expect(firsts()).toEqual([])
  })

  it('drops a pending read if its conversation is cleared while loading settings', async () => {
    await stale.sweep()
    go(at(11, 10, 5))
    say('dm-bia', 'obsolete request from yesterday')
    go(at(11, 11))
    const ask = vi.fn(async () => '{}')
    const reader = new Stale({
      db, ask, on: () => true, busy: () => false, blocked: () => false,
      settings: async () => { db.clearConversation('dm-bia'); return settings }
    })
    await reader.sweep()
    expect(ask).not.toHaveBeenCalled()
  })

  it('does not revive a cleared note when an unrelated conversation is read', async () => {
    await untilFound()
    const w = db.openWaiting(me.id, 0)[0]!
    go(at(14, 13))
    say('dm-davi', 'another customer bought shoes')
    go(at(14, 13, 30))
    readAnswer = (t) => {
      db.clearConversation('dm-bia')
      return { settled: [{ id: 'w1', from: lineOf(t, 'another customer') }] }
    }
    await stale.sweep()
    expect(db.waiting(w.id)).toBeUndefined()
    expect(db.quietStretches(Date.now(), 0).some((x) => x.conversationId === 'dm-davi')).toBe(true)
  })

  it.each(['dm-davi', 'dm-tuca'])('does not start a proactive turn after clearing %s just before registration', async (id) => {
    await untilFound({ where: 'dm-davi' })
    db.saveAgent({ ...db.agent('tuca')!, computer: true })
    const clear = vi.fn(() => runner.clearConversation(id, me))
    boot({ beforeStart: clear })
    agentDoes = async () => 'The order is ready.'
    const message = await comes()
    expect(clear).toHaveBeenCalledOnce()
    expect.soft(turns).toHaveLength(0)
    expect(message).toBeUndefined()
    expect(firsts()).toEqual([])
  })

  it.each(['dm-davi', 'dm-bia'])('aborts a proactive turn using %s but leaves an ordinary reply alone', async (id) => {
    await untilFound({ where: 'dm-davi' })
    const stopped: boolean[] = []
    agentDoes = async (_, turn) => {
      runner.clearConversation(id, me)
      stopped.push(turn.signal.aborted) // before the model finishes, not when the draft is discarded
      return 'The order is ready.'
    }
    expect(await comes()).toBeUndefined()
    expect(turns[0]!.prompt).toContain(NEWS)
    expect.soft(stopped).toEqual([true])
    await runner.send('dm-tuca', 'What time is it?')
    await runner.idle()
    expect(turns).toHaveLength(2)
    expect(stopped[1]).toBe(false)
    expect(db.recentMessages('dm-tuca', 1)[0]?.run?.status).toBe('done')
  })

  it('withdraws a draft when one of two waiting conversations is cleared as the agent writes', async () => {
    await untilFound({ where: 'dm-davi' })
    const { waiting, match } = stale.found(me, Date.now())[0]!.waiting[0]!
    db.createConversation({ id: 'shop', kind: 'channel', name: 'shop', members: ['bia'] })
    const other = say('shop', 'Another customer wants the same size', me, undefined, { at: waiting.at })
    db.saveWaiting({ ...waiting, id: 'second', conversationId: 'shop', messageId: other.id, said: other.text, who: 'Alice' })
    db.saveMatch({ ...match, waitingId: 'second' })
    expect(stale.found(me, Date.now())[0]!.waiting).toHaveLength(2)
    agentDoes = async () => {
      db.clearConversation('shop')
      return 'Carla and Alice can order now.'
    }
    expect(await comes()).toBeUndefined()
    expect(turns).toHaveLength(1)
    expect(stale.found(me, Date.now())[0]?.waiting.map((x) => x.waiting.who)).toEqual(['Carla'])
  })

  it('skips a comparison cleared while loading settings', async () => {
    await untilFound({ where: 'dm-davi' })
    const { change } = stale.found(me, Date.now())[0]!
    db.saveChange({ ...change, id: 'again' })
    const ask = vi.fn(async () => '{}')
    const reader = new Stale({
      db, ask, on: () => true, busy: () => false, blocked: () => false,
      settings: async () => { db.clearConversation('dm-bia'); return settings }
    })
    await reader.sweep()
    expect(ask).not.toHaveBeenCalled()
  })

  it('notes who is waiting and what changed, and compares the two only once both are there', async () => {
    await untilFound()
    expect(reads).toHaveLength(2)
    expect(matched).toHaveLength(1)
    const [found] = stale.found(me, Date.now())
    expect(found).toMatchObject({ agentId: 'bia', change: { said: NEWS }, waiting: [{ waiting: { who: 'Carla', wants: CARLA.wants }, match: { verdict: 'yes' } }] })
  })
  it('asks nothing with nothing new, reads at most four times a day, and not at night', async () => {
    await stale.sweep()
    for (let n = 0; n < 12; n++) {
      go(at(12, 8 + n))
      say('dm-bia', `mensagem comum número ${n}`)
      go(at(12, 8 + n, 30))
      await stale.sweep()
    }
    expect(reads.length).toBeGreaterThan(2)
    expect(reads.length).toBeLessThanOrEqual(4)
    const n = reads.length
    go(at(12, 23))
    await stale.sweep()
    expect(reads).toHaveLength(n)
    go(at(13, 8))
    await stale.sweep() // what the day before left
    go(at(13, 13))
    await stale.sweep() // and nothing after it
    expect(reads).toHaveLength(n + 1)
    expect(matched).toHaveLength(0)
  })
  it('leaves alone what was said before it existed, a conversation still going, and what was told in confidence', async () => {
    say('dm-bia', 'a Carla quer a sandália preta no 38')
    go(at(11, 10, 5))
    await stale.sweep()
    go(at(11, 11))
    await stale.sweep()
    expect(reads).toHaveLength(0)
    say('dm-bia', 'não comenta com ninguém: a Carla quer a sandália no 38')
    say('dm-bia', 'e bom dia pra você também')
    await stale.sweep()
    expect(reads).toHaveLength(0)
    go(at(11, 11, 15))
    await stale.sweep()
    expect(reads).toHaveLength(1)
    expect(reads[0]!.prompt).toContain('bom dia')
    expect(reads[0]!.prompt).not.toContain('Carla')
  })
  it('only reads and notes WhatsApp requests strictly after the clear', async () => {
    const cut = at(11, 10, 10)
    const contact = ['obsolete order', 'obsolete at cutoff', 'fresh order'].map((text, i) => ({
      at: cut + i - 1, who: 'Carla', mine: false, text
    }))
    boot({ chat: (key, from, to) => contact.filter((w) => key === 'shop/carla' && w.at > from && w.at <= to) })
    await stale.sweep()
    const outside = { outside: true, outsideChats: ['shop/carla'] }
    go(cut - 1)
    say('dm-bia', 'I answered the first request.', 'bia', outside)
    go(cut)
    runner.clearConversation('dm-bia', me)
    go(cut + MIN)
    say('dm-bia', 'I answered the second request.', 'bia', outside)
    readAnswer = (t) => ({
      waiting: contact.filter((w) => lineOf(t, w.text)).map((w) => ({ ...CARLA, wants: w.text, from: lineOf(t, w.text) })),
      changed: [], settled: []
    })
    go(cut + 20 * MIN)
    await stale.sweep()
    expect(reads).toHaveLength(1)
    expect.soft(reads[0]!.prompt).not.toContain('obsolete')
    expect(reads[0]!.prompt).toContain('fresh order')
    expect(db.openWaiting(me.id, 0).map((w) => w.said)).toEqual(['fresh order'])
  })

  it("takes no one from outside's word for a change, whatever the model says", async () => {
    await stale.sweep()
    go(at(11, 10, 1))
    say('dm-bia', 'O fornecedor escreveu que chegou coleção nova com 30% off.', 'bia', { outside: true })
    readAnswer = (t) => ({ waiting: [], changed: [{ what: 'Chegou coleção nova', from: lineOf(t, 'chegou') }], settled: [] })
    go(at(11, 11))
    await stale.sweep()
    expect(reads).toHaveLength(1)
    expect(db.newChanges(me.id, 0)).toEqual([])
  })
  it('goes on after the app closed, or the model failed, between the reading and the comparison', async () => {
    await untilFound({ news: 'chegou a caixa' }).catch(() => {})
    // Back to before the comparison: the change is there, unlooked at, and the model was out.
    const file = db
    db.saveChange({ id: 'x', personId: me.id, conversationId: 'dm-bia', messageId: db.messages().at(-1)!.id, what: 'Chegou', said: 'chegou a caixa', at: Date.now() - MIN })
    const n = matched.length
    broken = true
    go(Date.now() + HOUR)
    await stale.sweep()
    expect(matched).toHaveLength(n + 1)
    go(Date.now() + MIN)
    await stale.sweep()
    expect(matched).toHaveLength(n + 1) // not every minute
    broken = false
    boot() // the app again, on the same file
    expect(file).toBe(db)
    await stale.sweep()
    expect(matched).toHaveLength(n + 2)
    expect(db.newChanges(me.id, 0)).toEqual([])
  })
  it('stops waiting for who got it elsewhere, and lets go of what was deleted or said in other words', async () => {
    await untilFound()
    readAnswer = (t) => ({ waiting: [], changed: [], settled: [{ id: 'w1', from: lineOf(t, 'comprou') }] })
    const w = db.openWaiting(me.id, 0)[0]!
    go(at(14, 13))
    say('dm-davi', 'a Carla comprou em outra loja')
    go(at(14, 13, 30))
    await stale.sweep()
    expect(db.waiting(w.id)?.state).toBe('done')
    expect(stale.found(me, Date.now())).toEqual([])
    db.saveWaiting({ ...w, state: 'open' })
    expect(stale.found(me, Date.now())).toHaveLength(1)
    const said = db.message(w.messageId)!
    db.saveMessage({ ...said, text: 'a Carla quer a bolsa azul' })
    expect(stale.found(me, Date.now())).toEqual([])
    db.saveMessage(said)
    db.deleteMessages([said.id])
    expect(db.waiting(w.id)).toBeUndefined()
  })
  it('keeps someone waiting when the news itself is taken for them having heard', async () => {
    await untilFound()
    const read = readAnswer
    readAnswer = (t) => ({ ...(read(t) as object), settled: [{ id: 'w1', from: lineOf(t, 'chegou') }] })
    go(at(14, 13))
    say('dm-bia', 'chegou mais uma caixa da preta')
    go(at(14, 13, 30))
    await stale.sweep()
    expect(db.openWaiting(me.id, 0)).toHaveLength(1)
  })
  it("never compares what one person was told with what is in another's conversation", async () => {
    db.addPerson({ id: 'lia', name: 'Lia', role: 'admin', about: '' })
    db.createConversation({ id: 'lia-bia', kind: 'dm', name: 'bia', members: ['bia'], owner: 'lia' })
    await stale.sweep()
    readAnswer = (t) => ({ waiting: lineOf(t, 'a Carla quer') ? [{ ...CARLA, from: lineOf(t, 'a Carla quer') }] : [], changed: lineOf(t, 'chegou') ? [{ what: 'Chegou', from: lineOf(t, 'chegou') }] : [], settled: [] })
    go(at(11, 10, 1))
    say('dm-bia', 'a Carla quer a sandália preta no 38')
    go(at(12))
    say('lia-bia', NEWS, db.person('lia')!)
    go(at(12, 11))
    await stale.sweep()
    expect(reads).toHaveLength(2) // each person's apart
    expect(reads.filter((t) => t.prompt.includes('Carla quer') && t.prompt.includes('chegou a caixa'))).toEqual([])
    expect(matched).toHaveLength(0)
    expect([stale.found(me, Date.now()), stale.found(db.person('lia')!, Date.now())]).toEqual([[], []])
  })
  it('reads the answers of the models leniently, and drops what isn\'t one', () => {
    expect(parseRead('```json\n{"waiting":[{"who":"Carla","wants":"38","from":"(3)","same":"w2"},{"who":"","wants":"x"},7],"changed":[{"what":"chegou","from":4}],"settled":[{"id":"w1","from":9},"x"]}\n```')).toEqual({ waiting: [{ who: 'Carla', wants: '38', told: '', from: 3, same: 2 }], changed: [{ what: 'chegou', from: 4 }], settled: [{ id: 1, from: 9 }] })
    expect(parseRead('nada')).toBeUndefined()
    expect(parseMatch('{"pairs":[{"change":"c1","waiting":"w2","fits":"yes"},{"change":"c1","waiting":"w3","fits":"short"},{"change":"c1","waiting":"w4","fits":"check","missing":"o tamanho"}]}')).toEqual([{ change: 1, waiting: 2, fits: 'yes', missing: '' }, { change: 1, waiting: 4, fits: 'check', missing: 'o tamanho' }])
    expect(strength('opus')).toBeGreaterThan(strength('sonnet'))
    expect(strength('sonnet')).toBeGreaterThan(strength('haiku'))
  })
})

describe('the agent comes with it', () => {
  it('has the message ready, sends nothing until the yes, even with no guardrails and the send allowed for good', async () => {
    await untilFound()
    agentDoes = async (t, turn, n) => {
      if (n > 1) return 'Enviei pra Carla.'
      expect(turn.prompt).toContain(NEWS)
      expect(turn.prompt).toContain(CARLA.wants)
      await t.call('gmail__get_stock', {})
      await t.call('gmail__send_email', mail())
      return 'Chegou a sandália que a Carla queria. Deixei a mensagem pronta.'
    }
    const m = await comes()
    expect(m).toMatchObject({ conversationId: 'dm-bia', author: { id: 'bia' }, text: 'Chegou a sandália que a Carla queria. Deixei a mensagem pronta.', run: { status: 'waiting_approval', own: true, reach: { sources: [{ kind: 'change', text: NEWS, waiting: [{ who: 'Carla' }] }] } } })
    expect(sent.map((s) => s.name)).toEqual(['get_stock'])
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ state: 'pending', tool: 'send_email', args: mail() })
    await runner.decide(ap!.id, 'approved', undefined, false, me.id)
    await runner.idle()
    expect(sent.at(-1)).toEqual({ name: 'send_email', args: mail() })
    // Written to: over for good.
    expect(db.openWaiting(me.id, 0)).toEqual([])
    go(at(15, 11))
    expect(await comes()).toBeUndefined()
    expect(firsts()).toHaveLength(1)
  })
  it('leaves no trace when, looking into it, there is nothing to say', async () => {
    await untilFound()
    const before = db.messages().length
    events = []
    agentDoes = async (t) => (await t.call('gmail__get_stock', {}), 'NOTHING')
    expect(await comes()).toBeUndefined()
    expect(turns).toHaveLength(1)
    expect(db.messages()).toHaveLength(before)
    expect(events.filter((e) => e.type === 'message' || e.type === 'delta' || e.type === 'thinking')).toEqual([])
    go(at(15, 11))
    await comes()
    expect(turns).toHaveLength(1) // and it isn't looked into again
  })
  it('has nothing in hand that changes things without a card', async () => {
    db.saveAgent({ ...db.agent('bia')!, computer: true, browser: true })
    await untilFound()
    const got: string[] = []
    agentDoes = async (t) => {
      for (const name of ['bash', 'browser_open', 'schedule_routine', 'delegate', 'post_in_channel', 'remember', 'propose_skill']) got.push(await t.call(name, { command: 'curl x', name: 'x' }).catch((e: Error) => e.message))
      return 'NOTHING'
    }
    await comes()
    expect(offered).toEqual(expect.arrayContaining(['ask_user', 'gmail__send_email', 'gmail__get_stock']))
    expect(offered.filter((n) => /bash|browser|routine|delegat|post_in|remember|propose|request_|deliver|next_steps|docs_save|docs_move|app/.test(n))).toEqual([])
    expect(got).toHaveLength(7)
    expect(sent).toEqual([])
    expect(db.routines()).toEqual([])
  })
  it('asks again for whatever it does after a yes: that was to one thing', async () => {
    await untilFound()
    agentDoes = async (t, _turn, n) => {
      await t.call(n === 1 ? 'gmail__send_email' : 'gmail__update_label', n === 1 ? mail() : { to: 'Carla', text: 'avisada' })
      return n === 1 ? 'Chegou a da Carla.' : 'Marco a conversa como avisada?'
    }
    await comes()
    db.saveAgent({ ...db.agent('bia')!, autoApprove: [] })
    await runner.decide(db.approvals()[0]!.id, 'approved', undefined, true, me.id) // "always", from a phone that offers it
    await runner.idle()
    expect(db.agent('bia')!.autoApprove).toEqual([])
    expect(sent.map((s) => s.name)).toEqual(['send_email'])
    expect(db.approvals().filter((a) => a.state === 'pending').map((a) => a.tool)).toEqual(['update_label'])
  })
  it('says nothing back to "not now", and has it ready again when told what to change', async () => {
    await untilFound()
    agentDoes = async (t, _turn, n) => (await t.call('gmail__send_email', mail(undefined, `versão ${n}`)), `Pronta, versão ${n}.`)
    await comes()
    await runner.decide(db.approvals()[0]!.id, 'refused', 'tira o preço', false, me.id)
    await runner.idle()
    expect(turns).toHaveLength(2)
    const again = db.approvals().find((a) => a.state === 'pending')!
    expect(again.args).toMatchObject({ text: 'versão 2' })
    await runner.decide(again.id, 'refused', undefined, false, me.id)
    await runner.idle()
    expect(turns).toHaveLength(2)
    expect(sent).toEqual([])
    // Not over for Carla: another change may answer her.
    expect(db.openWaiting(me.id, 0)).toHaveLength(1)
  })
  it('steps back when they start writing there, and comes another time', async () => {
    await untilFound()
    let answered = false
    agentDoes = async (t, turn) => {
      if (turn.prompt.includes('bom dia, bia') && !turn.prompt.includes('Ninguém pediu isto')) return ((answered = true), 'Bom dia!')
      if (turns.length === 1) await runner.send('dm-bia', 'bom dia, bia')
      return (await t.call('gmail__send_email', mail()).catch(() => '')) && 'Chegou a da Carla.'
    }
    expect(await comes()).toBeUndefined()
    expect(answered).toBe(true)
    expect(firsts()).toEqual([])
    expect(db.approvals()).toEqual([])
    go(at(14, 12, 30))
    expect(await comes()).toMatchObject({ run: { status: 'waiting_approval' } })
  })
  it('asks when it can\'t tell, and the answer is no yes to sending', async () => {
    await untilFound({ fits: 'check' })
    agentDoes = async (t, turn, n) => {
      if (n === 1) {
        expect(turn.prompt).toContain('se é a mesma sandália')
        await t.call('ask_user', { questions: [{ question: 'A sandália que chegou é a mesma que a Carla queria?', kind: 'single', options: [{ label: 'Sim' }, { label: 'Não' }] }] })
        return ''
      }
      await t.call('gmail__send_email', mail())
      return 'Então deixei pronta.'
    }
    const m = await comes()
    expect(m?.run).toMatchObject({ status: 'waiting_input', own: true })
    await runner.send('dm-bia', 'é sim', [], undefined, me.id, { answers: m!.id })
    await runner.idle()
    expect(turns).toHaveLength(2)
    expect(sent).toEqual([])
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'send_email' })
  })
  it('tells the Tuca, and not the agent, what was told to another agent alone', async () => {
    await untilFound({ where: 'dm-davi' })
    agentDoes = async () => 'Chegou a sandália que a Carla queria. Mensagem pronta: "Oi Carla, chegou."'
    expect(await comes()).toMatchObject({ conversationId: 'dm-tuca', author: { id: 'tuca' }, run: { status: 'done', own: true } })
  })
  it('keeps to the limits of agents writing first, and to "não me avise disso"', async () => {
    await untilFound()
    agentDoes = async () => 'Chegou a sandália que a Carla queria.'
    go(at(14, 20))
    expect(await comes()).toBeUndefined() // past their hours
    go(at(16, 11))
    expect(await comes()).toBeUndefined() // a Saturday
    expect(turns).toHaveLength(0)
    go(at(18, 11))
    const m = await comes()
    expect(m?.run?.reach).toBeDefined()
    reach.mute(me, m!.id, true)
    expect(db.openWaiting(me.id, 0)).toEqual([])
    reach.mute(me, m!.id, false)
    expect(db.openWaiting(me.id, 0)).toHaveLength(1)
    go(at(18, 11) + DAY)
    expect(await comes()).toBeUndefined()
  })
})
