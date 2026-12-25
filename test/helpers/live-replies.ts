// A team in memory and replies at work in it, several at once, doing everything a reply does to its message
// (src/core/runs.ts): for the tests that put a page that gets less beside one that gets everything.
import type { Agent, Message, PersonAccess, Run, Step } from '../../src/shared/types'
import { Db } from '../../src/core/db'
import { Hub, People, type PortLike } from '../../src/core/people'

const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
export const picked = (agents: string[], channels: string[]): PersonAccess => ({ mode: 'picked', sectors: [], agents, channels })
export const step = (id: string, more: Partial<Step> = {}): Step => ({ id, label: 'Looked up', status: 'running', tool: 'bash', input: `select ${id}`, ...more })
export const reply = (id: string, conversationId = 'open', more: Partial<Message> = {}): Message => ({ id, conversationId, author: { kind: 'agent', id: 'a1' }, text: '', at: 5_000, run: { status: 'working', steps: [] }, ...more })

// An owner, an admin, a member and a restricted member; channels some of them don't see, and DMs. `newPage`: a page
// that asks for less (or not), for `open`.
export function team<P extends PortLike>(newPage: (asks: boolean) => P) {
  const db = new Db(':memory:')
  const people = new People(db)
  const hub = new Hub<P>(people, db)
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
  const pages: { person: string; asks: P; whole: P }[] = []
  // The same person twice over: a page that takes changes, and one that doesn't.
  const open = (person: string): (typeof pages)[number] => {
    const pair = { person, asks: newPage(true), whole: newPage(false) }
    hub.add(pair.asks, { person })
    hub.add(pair.whole, { person })
    pages.push(pair)
    return pair
  }
  const leave = (pair: (typeof pages)[number]): void => (hub.delete(pair.asks), hub.delete(pair.whole), void pages.splice(pages.indexOf(pair), 1))
  return { db, people, hub, ana, say, pages, open, leave }
}

export type Team<P extends PortLike> = ReturnType<typeof team<P>>

// The same numbers in the same order every time.
export function dice(seed: number) {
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
export function* replies<P extends PortLike>(t: Team<P>, runs: number, seed: number, done: Record<string, number>): Generator<void> {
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
