// A reply at work sent as what changed (src/shared/live-steps.ts). A page that takes changes has to end up, at every
// event, with exactly what a page that gets whole messages has: these put the two side by side, for the same person,
// through the core's own rules and the server's own writing.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, Message, PersonAccess, Run, Step } from '../src/shared/types'
import type { CoreEvent } from '../src/shared/rpc'
import { StepsIn, StepsOut, type LineWire } from '../src/shared/live-steps'
import { messageJson } from '../src/server/event-stream'
import { Db } from '../src/core/db'
import { Hub, People, type PortLike } from '../src/core/people'

// A page at the end of a server's line: what comes is written out and read back, as over the network.
class Page implements PortLike {
  heard: string[] = [] // each event as the page has it, whole
  bytes = 0
  changes = 0
  lose = 0 // how many of the next versions never arrive
  reads: { id: string; answer: (steps?: Step[]) => void; fail: () => void }[] = []
  out: StepsOut | undefined
  private in = new StepsIn(
    (e) => this.show(e),
    (id) => new Promise((ok, no) => this.reads.push({ id, answer: ok, fail: () => no(new Error('down')) }))
  )
  constructor(asks: boolean, private show: (e: CoreEvent) => void = (e) => void this.heard.push(JSON.stringify(e))) {
    if (asks) this.out = new StepsOut()
  }
  postMessage(msg: unknown): void {
    const text = this.out ? this.out.json(msg, messageJson) : messageJson(msg)
    this.bytes += text.length
    const m = JSON.parse(text) as LineWire
    if (this.lose-- > 0) return
    if ('event' in m) return this.in.event(m.event, m.n)
    this.changes++
    this.in.change(m.steps)
  }
  close(): void {}
  // How many replies either end still keeps something of.
  get kept(): number {
    const size = (x: unknown): number => (x as { known: Map<string, unknown> } | undefined)?.known.size ?? 0
    return size(this.out) + size(this.in)
  }
}

const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const picked = (agents: string[], channels: string[]): PersonAccess => ({ mode: 'picked', sectors: [], agents, channels })
const step = (id: string, more: Partial<Step> = {}): Step => ({ id, label: 'Looked up', status: 'running', tool: 'bash', input: `select ${id}`, ...more })
const reply = (id: string, conversationId = 'open', more: Partial<Message> = {}): Message => ({ id, conversationId, author: { kind: 'agent', id: 'a1' }, text: '', at: 5_000, run: { status: 'working', steps: [] }, ...more })

// An owner, an admin, a member and a restricted member; channels some of them don't see, and DMs.
function team() {
  const db = new Db(':memory:')
  const people = new People(db)
  const hub = new Hub<Page>(people, db)
  const ana = db.owner().id
  db.addPerson({ id: 'carla', name: 'Carla', role: 'admin', about: '' })
  db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
  db.addPerson({ id: 'rui', name: 'Rui', role: 'member', about: '', access: picked(['a1'], ['open']) })
  for (const a of ['a1', 'a2']) db.saveAgent(agent(a))
  for (const id of ['open', 'other']) db.createConversation({ id, kind: 'channel', name: id, members: ['a1'] })
  db.createConversation({ id: 'closed', kind: 'channel', name: 'closed', members: ['a1'], createdBy: 'bia', people: [{ id: 'bia', since: 1 }, { id: 'carla', since: 1 }] })
  for (const [id, owner] of [['ana-dm', ana], ['bia-dm', 'bia'], ['rui-dm', 'rui']]) db.createConversation({ id: id!, kind: 'dm', name: 'a1', members: ['a1'], owner })
  // As the core does it (runs.ts, `update`): saved, then sent as a copy that shares its run with the one it goes on writing.
  const say = (m: Message, attemptStart = false): void => (db.saveMessage(m), hub.emit({ type: 'message', message: { ...m }, ...(attemptStart ? { attemptStart: true } : {}) }))
  const pages: { person: string; asks: Page; whole: Page }[] = []
  // The same person twice over: a page that takes changes, and one that doesn't.
  const open = (person: string): (typeof pages)[number] => {
    const pair = { person, asks: new Page(true), whole: new Page(false) }
    hub.add(pair.asks, { person })
    hub.add(pair.whole, { person })
    pages.push(pair)
    return pair
  }
  const leave = (pair: (typeof pages)[number]): void => (hub.delete(pair.asks), hub.delete(pair.whole), void pages.splice(pages.indexOf(pair), 1))
  return { db, people, hub, ana, say, pages, open, leave }
}

// The same numbers in the same order every time.
function dice(seed: number) {
  const next = (): number => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  const upTo = (n: number): number => Math.floor(next() * n)
  return { upTo, one: <T,>(xs: readonly T[]): T => xs[upTo(xs.length)]!, chance: (p: number): boolean => next() < p }
}

// Replies being written, several at once, doing everything a reply does to its message (src/core/runs.ts).
function* replies(t: ReturnType<typeof team>, runs: number, seed: number, done: Record<string, number>): Generator<void> {
  const d = dice(seed)
  const words = ['olá ', 'a lista “de hoje” ', 'linha\ndata: {"x":1}\n\n', '🦜 ', ' ', '<b>fim</b> ', 'x'.repeat(300)]
  let ids = 0
  const id = (): string => `s${++ids}`
  const thinking = (): Step => ({ id: id(), label: 'Thinking', detail: 'Claude Code · Sonnet', status: 'running', work: 'think' })
  const live: Message[] = []
  const parked: Message[] = [] // stopped on an approval
  let started = 0
  const set = (m: Message, run: Partial<Run>): void => void (m.run = { ...m.run!, ...run })
  const begin = (m: Message): void => {
    const kept = d.chance(0.3) ? (m.run?.steps.slice(0, 2) ?? []) : []
    m.run = { status: 'working', depth: 1, steps: d.chance(0.1) ? kept : [...kept, thinking()], job: 'j', ...(d.chance(0.3) ? { task: 'what it was asked' } : {}) }
    m.text = ''
    live.push(m)
    t.say(m, true)
  }
  const acts: Record<string, [weight: number, act: (m: Message) => void]> = {
    text: [12, (m) => { for (let i = d.upTo(3); i >= 0; i--) { const text = d.one(words); m.text += text; t.hub.emit({ type: 'delta', id: m.id, text }) } }],
    thought: [2, (m) => t.hub.emit({ type: 'thinking', id: m.id, text: d.one(words) })],
    call: [12, (m) => {
      // The thinking row closes, with what the agent said before it.
      const note = m.text.trim()
      if (d.chance(0.8)) m.text = ''
      set(m, { steps: [...m.run!.steps.map((s) => (s.work === 'think' && s.status === 'running' ? { ...s, status: 'done' as const, label: 'Thought', ms: d.upTo(900), ...(note ? { note } : {}) } : s)), step(id())] })
      t.say(m)
    }],
    end: [14, (m) => {
      const running = m.run!.steps.filter((s) => s.tool && s.status === 'running')
      if (!running.length) return
      const end = d.one(running).id
      const steps = m.run!.steps.map((s) => (s.id !== end ? s : d.chance(0.2) ? { ...s, status: 'error' as const, ms: 7, error: d.one(words) } : { ...s, status: 'done' as const, ms: 7, output: '30 lines', outputMore: true as const }))
      set(m, { steps: steps.some((s) => s.status === 'running') ? steps : [...steps, thinking()] })
      t.say(m)
    }],
    relabel: [2, (m) => m.run!.steps.length && (set(m, { steps: m.run!.steps.map((s, i, all) => (i === all.length >> 1 ? { ...s, detail: `waited ${d.upTo(9)} s` } : s)) }), t.say(m))],
    steer: [2, (m) => {
      const steps = [...m.run!.steps]
      steps.splice(Math.max(0, steps.length - 1), 0, { id: id(), kind: 'steer', label: 'Steer', input: d.one(words), status: 'running' })
      set(m, { steps })
      t.say(m)
    }],
    steered: [2, (m) => m.run!.steps.some((s) => s.kind === 'steer') && (set(m, { steps: m.run!.steps.map((s) => (s.kind === 'steer' ? { ...s, status: 'done' as const } : s)) }), t.say(m))],
    // An approval decided while the reply works: its step goes into the very list that was sent before.
    decided: [2, (m) => (m.run!.steps.push(step(id(), { label: 'Approved', status: 'done', approvalId: 'p1' })), t.say(m))],
    back: [1, (m) => (set(m, { steps: m.run!.steps.slice(0, d.upTo(m.run!.steps.length + 1)) }), t.say(m))],
    // The reserve model takes over: a step before all the others.
    reserve: [1, (m) => (set(m, { steps: [step(id(), { label: 'Moved', status: 'done' }), ...m.run!.steps] }), t.say(m))],
    same: [1, (m) => t.say(m)],
    read: [1, (m) => (m.run = t.db.message(m.id)!.run!, t.say(m))], // every step another object, none of them changed
    flags: [2, (m) => (set(m, { outside: true, browser: d.chance(0.5), memoryIds: [id()] }), (m.title = d.one(words)), t.say(m))],
    again: [1, (m) => (live.splice(live.indexOf(m), 1), begin(m))],
    waits: [1, (m) => {
      live.splice(live.indexOf(m), 1)
      set(m, { status: 'waiting_approval', approvalId: 'p1', endedAt: 9_000 })
      t.say(m)
      parked.push(m)
    }],
    end_all: [3, (m) => {
      live.splice(live.indexOf(m), 1)
      m.text += 'pronto'
      set(m, { status: d.one(['done', 'done', 'done', 'stopped', 'failed'] as const), endedAt: 9_000, steps: m.run!.steps.map((s) => (s.status === 'running' ? { ...s, status: 'done' as const } : s)) })
      t.say(m)
    }],
    deleted: [1, (m) => {
      live.splice(live.indexOf(m), 1)
      t.db.deleteMessages([m.id])
      t.hub.emit({ type: 'messages_removed', conversationId: m.conversationId, ids: [m.id], artifacts: [] })
      t.hub.emit({ type: 'delta', id: m.id, text: 'late words' })
    }],
    // Gone from the screen with a version of the message it answered, and back while it still works.
    version: [1, (m) => (t.hub.emit({ type: 'messages_removed', conversationId: m.conversationId, ids: [m.id], artifacts: [] }), d.chance(0.7) && t.say(m))]
  }
  const weighted = Object.entries(acts).flatMap(([name, [w]]) => Array<string>(w).fill(name))
  const around: Record<string, () => void> = {
    joins: () => t.pages.length < 9 && void t.open(d.one([t.ana, 'carla', 'bia', 'rui'])),
    leaves: () => t.pages.length > 5 && t.leave(t.pages[5 + d.upTo(t.pages.length - 5)]!),
    goes_on: () => {
      const m = parked.splice(d.upTo(parked.length), 1)[0]
      if (!m) return
      if (d.chance(0.5)) return begin(m)
      set(m, { status: 'done', steps: [...m.run!.steps, step(id(), { label: 'Approved', status: 'done' })] })
      t.say(m)
    },
    narrowed: () => t.db.setPersonAccess('rui', picked(['a1'], [])), // the replies he was reading go on without him
    widened: () => t.db.setPersonAccess('rui', picked(['a1'], ['open'])),
    out: () => (t.db.setChannelPeople('closed', ['carla']), t.hub.emit({ type: 'conversation_removed', id: 'closed', for: 'bia' })),
    in: () => t.db.setChannelPeople('closed', ['bia', 'carla'])
  }
  while (started < runs || live.length) {
    if (started < runs && (live.length < 4 ? d.chance(0.3) || !live.length : false)) {
      begin(reply(`r${++started}`, d.one(['open', 'open', 'open', 'other', 'closed', 'ana-dm', 'bia-dm', 'rui-dm']), { at: 5_000 + started }))
      yield
      continue
    }
    const what = d.chance(0.04) ? d.one(Object.keys(around)) : d.one(weighted)
    if (around[what]) around[what]()
    else acts[what]![1](d.one(live))
    done[what] = (done[what] ?? 0) + 1
    yield
  }
}

describe('a page that takes changes, beside one that gets every message whole', () => {
  it('hears the same events, one by one, whatever thousands of replies do, whoever reads and whenever they came', () => {
    const t = team()
    for (const p of [t.ana, 'carla', 'bia', 'bia', 'rui']) t.open(p) // Bia on two pages
    const done: Record<string, number> = {}
    let changes = 0, events = 0
    const each = (pair: (typeof t.pages)[number]): void => {
      const [a, b] = [pair.asks.heard.splice(0), pair.whole.heard.splice(0)]
      expect(a.length).toBe(b.length)
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) expect(JSON.parse(a[i]!), `${pair.person}, after ${JSON.stringify(done)}`).toEqual(JSON.parse(b[i]!))
      expect(pair.asks.reads).toEqual([]) // and never had to ask
      events += a.length
    }
    for (const _ of replies(t, 2_000, 1, done)) t.pages.forEach(each)
    for (const { asks, whole } of t.pages) {
      expect(whole.changes).toBe(0)
      changes += asks.changes
    }
    expect(Object.keys(done)).toHaveLength(25) // everything a reply does, and people do around it, happened
    expect(events).toBeGreaterThan(100_000)
    expect(changes).toBeGreaterThan(20_000)
    // Every reply ended or left the page's sight, and nothing of them is kept. Rui's access was cut under his open page,
    // which in the app closes it (core/index.ts, refreshRestricted).
    for (const { person, asks } of t.pages) if (person !== 'rui') expect(asks.kept, person).toBe(0)
  }, 60_000)

  it('reads each version as its own: a step added to the very list that was sent before still arrives', () => {
    const t = team()
    const { asks, whole } = t.open(t.ana)
    const m = reply('r1', 'open', { run: { status: 'working', steps: [step('s1', { status: 'done' }), step('s2')] } })
    t.say(m)
    m.run!.steps.push(step('s3', { label: 'Approved' }))
    t.say(m)
    m.run!.steps[0]!.detail = 'changed where it is'
    t.say(m)
    expect(asks.changes).toBe(1) // the last one changed from the first step on: whole
    expect(asks.heard).toEqual(whole.heard)
  })

  it('sends only what changed: a reply of 200 calls no longer grows with the square of its calls', () => {
    const cost = (calls: number): { asks: number; whole: number } => {
      const t = team()
      const { asks, whole } = t.open(t.ana)
      const m = reply('r1')
      for (let i = 0; i < calls; i++) for (const status of ['running', 'done'] as const) {
        m.run = { ...m.run!, steps: [...m.run!.steps.slice(0, i), step(`s${i}`, { status, input: 'x'.repeat(500) })] }
        t.say(m)
      }
      m.run = { ...m.run!, status: 'done' }
      t.say(m)
      expect(asks.heard).toEqual(whole.heard)
      return { asks: asks.bytes, whole: whole.bytes }
    }
    const [few, many] = [cost(50), cost(200)]
    expect(many.whole / few.whole).toBeGreaterThan(14)
    expect(many.asks / few.asks).toBeLessThan(5)
    expect(many.whole / many.asks).toBeGreaterThan(50)
  })

  it('a change is written once for all the pages it goes to, and a page that came later gets its own', () => {
    const t = team()
    let written = 0
    const counted = (s: Step): Step => Object.defineProperty({ ...s }, 'toJSON', { enumerable: false, value: () => (written++, s) })
    for (let i = 0; i < 20; i++) hubAdd(t, new Page(true), t.ana)
    const m = reply('r1', 'open', { run: { status: 'working', steps: [counted(step('s1')), counted(step('s2'))] } })
    t.say(m)
    written = 0
    t.db.saveMessage(m)
    const late = new Page(true)
    hubAdd(t, late, 'carla')
    written = 0
    m.run = { ...m.run!, steps: [...m.run!.steps, counted(step('s3'))] }
    t.hub.emit({ type: 'message', message: { ...m } })
    expect(written).toBe(3 + 3) // each step once to compare, and once more in the whole message the late page gets
    expect(late.changes).toBe(0)
    m.run = { ...m.run!, steps: [...m.run!.steps, counted(step('s4'))] }
    written = 0
    t.hub.emit({ type: 'message', message: { ...m } })
    expect(written).toBe(4)
    expect(late.changes).toBe(1)
  })
})

const hubAdd = (t: ReturnType<typeof team>, page: Page, person: string): void => void t.hub.add(page, { person })

describe('who gets a change', () => {
  it('is the page the server serves, which asks for it (the bridge script in src/server/index.ts)', () => {
    expect(readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')).toContain("new EventSource('./events?steps=1")
  })

  it('is who may read the message: nothing for anyone else, and whole for someone who sees it again', () => {
    const t = team()
    const [ana, bia, rui] = [t.open(t.ana), t.open('bia'), t.open('rui')]
    const m = reply('r1', 'open', { run: { status: 'working', steps: [step('s1')] } })
    const next = (id: string): number[] => {
      m.run = { ...m.run!, steps: [...m.run!.steps, step(id)] }
      t.say(m)
      return [ana, bia, rui].map((p) => (expect(p.asks.heard).toEqual(p.whole.heard), p.asks.heard.splice(0).length + p.whole.heard.splice(0).length))
    }
    t.say(m)
    expect(next('s2')).toEqual([4, 4, 4]) // the first version, and this one, on both pages
    t.db.setPersonAccess('rui', picked(['a1'], []))
    expect(next('s3')).toEqual([2, 2, 0])
    expect(next('s4')).toEqual([2, 2, 0])
    t.db.setPersonAccess('rui', picked(['a1'], ['open']))
    expect(next('s5')).toEqual([2, 2, 2]) // worked out from the last version his line was sent, not theirs
    expect(rui.asks.changes).toBe(2)
    const secret = reply('r2', 'closed', { run: { status: 'working', steps: [step('s1')] } })
    t.say(secret)
    secret.run = { ...secret.run!, steps: [...secret.run!.steps, step('s2')] }
    t.say(secret)
    expect([ana, bia, rui].map((p) => p.asks.heard.length)).toEqual([0, 2, 0])
  })

  it('never someone who didn’t ask: a phone gets the bytes it always got', () => {
    const t = team()
    const got: string[] = [], was: string[] = []
    t.open(t.ana)
    t.hub.add({ postMessage: (m: unknown) => (got.push(messageJson(m)), was.push(JSON.stringify(m))), close: () => {} } as unknown as Page, { person: t.ana })
    for (const _ of replies(t, 40, 7, {}));
    expect(got.length).toBeGreaterThan(300)
    expect(got).toEqual(was)
    expect(got.some((x) => x.startsWith('{"steps"'))).toBe(false)
  })
})

describe('a change that doesn’t fit what the page has', () => {
  const calls = (n: number): Step[] => Array.from({ length: n }, (_, i) => step(`s${i}`, { status: 'done' }))
  // A page that lost one change of a reply, and the next one just came.
  function lost(show?: (e: CoreEvent) => void) {
    const t = team()
    const page = new Page(true, show)
    hubAdd(t, page, t.ana)
    const m = reply('r1', 'open', { run: { status: 'working', steps: calls(2) } })
    const grow = (n: number, more: Partial<Message> = {}): void => (Object.assign(m, more), (m.run = { ...m.run!, steps: calls(n) }), t.say(m))
    t.say(m)
    page.lose = 1
    grow(3)
    page.heard = []
    grow(4, { text: 'a' })
    const now = (): Message | undefined => (page.heard.length ? (JSON.parse(page.heard.at(-1)!) as { message: Message }).message : undefined)
    const stored = (): Step[] => t.db.message('r1')!.run!.steps
    return { t, page, m, grow, now, stored, settle: () => new Promise((r) => setTimeout(r, 0)) }
  }

  it('shows nothing made up: its steps are read again, with the words that came meanwhile, and the changes go on from there', async () => {
    const x = lost()
    expect(x.page.heard).toEqual([])
    expect(x.page.reads.map((r) => r.id)).toEqual(['r1'])
    x.m.text += 'b'
    x.t.hub.emit({ type: 'delta', id: 'r1', text: 'b' })
    x.page.reads[0]!.answer(x.stored())
    await x.settle()
    expect(x.now()).toEqual(JSON.parse(JSON.stringify(x.m)))
    x.grow(5, { text: '' })
    expect(x.now()).toEqual(JSON.parse(JSON.stringify(x.m)))
    expect(x.page.reads).toHaveLength(1)
  })

  it('an answer older than what came since isn’t used: another change, the reply’s end, a message deleted', async () => {
    const again = lost()
    const old = again.stored()
    again.grow(5)
    expect(again.page.reads).toHaveLength(2)
    again.page.reads[0]!.answer(old)
    await again.settle()
    expect(again.page.heard).toEqual([])
    again.page.reads[1]!.answer(again.stored())
    await again.settle()
    expect(again.now()).toEqual(JSON.parse(JSON.stringify(again.m)))

    const ended = lost()
    ended.m.run = { ...ended.m.run!, status: 'done' }
    ended.t.say(ended.m)
    ended.page.reads[0]!.answer(old)
    await ended.settle()
    expect(ended.page.heard).toHaveLength(1)
    expect(ended.now()?.run?.status).toBe('done')

    for (const e of [{ type: 'messages_removed', conversationId: 'open', ids: ['r1'], artifacts: [] }, { type: 'conversation_removed', id: 'open' }] satisfies CoreEvent[]) {
      const gone = lost()
      gone.t.hub.emit(e)
      gone.page.reads[0]!.answer(old)
      await gone.settle()
      expect(gone.page.heard.map((h) => (JSON.parse(h) as CoreEvent).type)).toEqual([e.type])
    }
  })

  it('a read that fails, or finds nothing, leaves the page as it was; the next change asks again', async () => {
    for (const end of ['fail', 'answer'] as const) {
      const x = lost()
      x.page.reads[0]![end]()
      await x.settle()
      expect(x.page.heard).toEqual([])
      x.grow(5)
      expect(x.page.reads).toHaveLength(2)
      x.page.reads[1]!.answer(x.stored())
      await x.settle()
      expect(x.now()?.run?.steps).toHaveLength(5)
    }
  })

  it('any version lost is noticed, a whole one too, and the same change twice is not put on top of itself', () => {
    const change = (page: Page, m: Message, steps: Step[]): void => ((m.run = { ...m.run!, steps }), page.postMessage({ event: { type: 'message', message: { ...m } } }))
    const page = new Page(true), m = reply('r1')
    change(page, m, calls(2))
    page.lose = 1
    change(page, m, [step('first'), ...calls(2)]) // nothing in common with the one before: whole
    change(page, m, [step('first'), ...calls(3)])
    expect(page.heard).toHaveLength(1)
    expect(page.reads).toHaveLength(1)

    const shown: CoreEvent[] = []
    const twice = new StepsIn((e) => void shown.push(e), () => new Promise(() => {}))
    twice.event({ type: 'message', message: reply('r1', 'open', { run: { status: 'working', steps: calls(1) } }) }, 0)
    const next = { n: 1, from: 1, message: reply('r1'), steps: [step('s1')] }
    twice.change(next)
    twice.change(next)
    expect(shown).toHaveLength(2)
  })
})

// The window itself (src/renderer/src/store.ts), twice: one gets changes, the other whole messages.
describe('the window’s state', () => {
  type Store = typeof import('../src/renderer/src/store')
  type Window = { store: Store; take: (m: unknown) => void; asked: string[] }
  async function window_(t: ReturnType<typeof team>): Promise<Window> {
    vi.resetModules()
    let arrive: ((e: unknown) => void) | undefined
    const asked: string[] = []
    const settings = { workspaceName: 'Ana', language: 'en', engines: {}, theme: 'system' }
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage(req: { id: number; method: string; params?: { ids: string[] } }) {
        asked.push(req.method)
        const result =
          req.method === 'snapshot'
            ? { settings, agents: [], conversations: t.db.conversations(), messages: t.db.conversations().flatMap((c) => t.db.recentMessages(c.id, 1000)), since: {}, connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac', packaged: false, isolatedComputers: true, people: [], you: t.ana }
            : req.method === 'runSteps'
              ? Object.fromEntries(req.params!.ids.map((id) => [id, t.db.message(id)!.run!.steps]))
              : undefined
        queueMicrotask(() => port.onmessage!({ data: JSON.parse(JSON.stringify({ id: req.id, result })) }))
      }
    }
    const win = {
      addEventListener: (_: string, l: (e: unknown) => void) => (arrive = l),
      removeEventListener: () => {},
      tucano: { onNavigate: () => {}, viewing: () => {}, connect: () => queueMicrotask(() => arrive!({ source: win, data: 'core:port', ports: [port] })) }
    }
    vi.stubGlobal('window', win)
    const store = await import('../src/renderer/src/store')
    await store.start()
    return { store, asked, take: (m) => port.onmessage!({ data: m }) }
  }
  // A line into a window, of changes or not.
  const into = (w: Window, asks: boolean): PortLike & { lose: number; changes: number } => {
    const out = asks ? new StepsOut() : undefined
    return {
      lose: 0,
      changes: 0,
      postMessage(msg) {
        const m = JSON.parse(out ? out.json(msg, messageJson) : messageJson(msg)) as LineWire
        if (this.lose-- > 0) return
        if ('steps' in m) this.changes++
        w.take(m)
      },
      close: () => {}
    }
  }
  const shown = (w: Window, ids: string[]): unknown => {
    const s = w.store.getState()
    return { messages: s.messages, live: ids.map((id) => w.store.liveText(id)), working: [...w.store.workingAgents(s)] }
  }

  it('is the same at every event as that of a window that gets whole messages, one that opened halfway included', async () => {
    const t = team()
    const [a, b] = [await window_(t), await window_(t)]
    const [asks, whole] = [into(a, true), into(b, false)]
    t.hub.add(asks as unknown as Page, { person: 'bia' })
    t.hub.add(whole as unknown as Page, { person: 'bia' })
    const ids = Array.from({ length: 150 }, (_, i) => `r${i + 1}`)
    let half: { w: Window; line: PortLike } | undefined
    const run = replies(t, 150, 3, {})
    for (let i = 0; !run.next().done; i++) {
      expect(shown(a, ids)).toEqual(shown(b, ids))
      if (i === 600) {
        const w = await window_(t)
        half = { w, line: into(w, true) }
        t.hub.add(half.line as unknown as Page, { person: 'bia' })
      }
    }
    expect(asks.changes).toBeGreaterThan(400)
    // The one that opened halfway: every reply that spoke since is as in the others.
    const [late, first] = [half!.w.store.getState(), b.store.getState()]
    const spoke = Object.values(first.messages).flat().filter((m) => Number(m.id.slice(1)) > 100)
    expect(spoke.length).toBeGreaterThan(20)
    for (const m of spoke) expect(half!.w.store.messageById(late, m.id)).toEqual(m)
    expect(a.asked).not.toContain('runSteps')
  }, 60_000)

  it('is right again after a change is lost: the window asks the core for the steps by itself', async () => {
    const t = team()
    const [a, b] = [await window_(t), await window_(t)]
    const [asks, whole] = [into(a, true), into(b, false)]
    t.hub.add(asks as unknown as Page, { person: t.ana })
    t.hub.add(whole as unknown as Page, { person: t.ana })
    const m = reply('r1', 'open', { run: { status: 'working', steps: [step('s0')] } })
    t.say(m)
    for (let i = 1; i < 40; i++) {
      if (i % 5 === 0) asks.lose = 1
      m.run = { ...m.run!, steps: [...m.run!.steps, step(`s${i}`)] }
      t.say(m)
      await new Promise((r) => setTimeout(r, 0))
      if (i % 5) expect(shown(a, ['r1'])).toEqual(shown(b, ['r1']))
    }
    expect(a.asked.filter((x) => x === 'runSteps')).toHaveLength(7)
    expect(b.asked).not.toContain('runSteps')
  })
})
