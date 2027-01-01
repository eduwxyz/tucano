// Leve's sums (what was done, what needs me, who asked) go only over the conversation that changed. Here they are compared,
// change by change, with the plain way: over every message, each time. And a step of a reply elsewhere draws nothing.
import { parseHTML } from 'linkedom'
import { act, Profiler } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { agentNow } from '../src/renderer/src/agent-card'
import type { Agent, Conversation, Inbox, Message, Person, Run, RunStatus } from '../src/shared/types'
import type { CoreEvent } from '../src/shared/rpc'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { tucano: { onNavigate: () => {}, viewing: () => {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
let snapshot: unknown
let tell: (e: CoreEvent) => void
vi.mock('../src/renderer/src/rpc', () => ({
  connect: async (onEvent: (e: CoreEvent) => void) => void (tell = onEvent),
  disconnect: () => {},
  call: async (method: string) => (method === 'snapshot' ? snapshot : method === 'executions' ? { rows: [] } : undefined)
}))
const { createRoot } = await import('react-dom/client')
const { getState, start } = await import('../src/renderer/src/store')
const { DAY, dayStart, askOf, doneOf, firstLine, heldUp, needsOf, notHere, onIt, questions, routineRuns, tallyOf, tucaDidIt, waitingReplies } = await import('../src/renderer/src/components/leve/leve-data')
const { askedToday, callsOf } = await import('../src/renderer/src/components/leve/team/home-data')
const { handleOf, talksOf } = await import('../src/renderer/src/components/leve/team/talk-data')
const { askersIn, askersOf } = await import('../src/renderer/src/components/leve/team/shared-data')
const { Home } = await import('../src/renderer/src/components/leve/Home')
type Done = ReturnType<typeof doneOf>[number]
type Messages = Record<string, Message[]>

const HOUR = 3_600_000
const NOW = new Date(2026, 10, 25, 15, 0).getTime()
const person = (id: string, name: string, role: Person['role']): Person => ({ id, name, role, about: '' })
const people = [person('ana', 'Ana Reis', 'owner'), person('leo', 'Leo Dias', 'admin'), person('bia', 'Bia Luz', 'member')]

// ---------- the plain way ----------

function plainDone(messages: Messages, agents: Agent[], since: number, older: Done[]): Done[] {
  const tuca = new Set(agents.filter((a) => a.kind === 'tuca').map((a) => a.id))
  const studies = new Set(agents.flatMap((a) => (a.specialty?.threadId ? [a.specialty.threadId] : [])))
  const out: Done[] = []
  for (const list of Object.values(messages)) {
    let last: Message | undefined
    const waiting = new Map<string, { asker: Message['author'] | undefined; answeredBy?: string | undefined }>()
    for (const m of list) {
      if (m.author.kind === 'person' || m.author.kind === 'routine') last = m
      if (m.author.kind !== 'agent' || !m.run || (tuca.has(m.author.id) && !tucaDidIt(m.run))) continue
      const named = list.find((x) => x.id === m.run!.replyTo)
      const from = named && (named.author.kind === 'person' || named.author.kind === 'routine') ? named.author : last?.author
      const held = waiting.get(m.author.id)
      const asker = held && (!named || (from?.kind === 'person' && from.id === held.answeredBy)) ? held.asker : from
      waiting.delete(m.author.id)
      if (m.run.approvalId || m.run.question) waiting.set(m.author.id, { asker, answeredBy: m.run.answeredBy })
      const at = m.run.endedAt ?? m.at
      const text = firstLine(m.title || m.text)
      const ok = m.run.status === 'done' && !m.run.noNews && !m.run.approvalId && !m.run.question
      if (at < since || (!ok && m.run.status !== 'failed') || !text || (m.threadId && studies.has(m.threadId))) continue
      out.push({ id: m.id, agentId: m.author.id, conversationId: m.conversationId, at, text, failed: !ok, ...(asker?.kind === 'routine' ? { routine: true, routineId: asker.id } : {}), ...(asker?.kind === 'person' ? { by: asker.id } : {}) })
    }
  }
  const have = new Set(Object.values(messages).flatMap((list) => list.map((m) => m.id)))
  return [...out.sort((a, b) => b.at - a.at), ...older.filter((d) => !have.has(d.id))]
}

function plainAsked(messages: Messages, now: number): { id: string; count: number }[] {
  const asks = new Map<string, Set<string>>()
  for (const list of Object.values(messages))
    for (const m of list) {
      const ask = m.author.kind === 'agent' && m.run && m.at >= dayStart(now) ? askOf(list, m) : undefined
      if (ask?.author.kind === 'person' && ask.at >= dayStart(now)) asks.set(ask.author.id, new Set([...(asks.get(ask.author.id) ?? []), ask.id]))
    }
  return [...asks].map(([id, set]) => ({ id, count: set.size })).sort((a, b) => b.count - a.count)
}

function plainCalls(s: { conversations: Conversation[]; messages: Messages; people: Person[]; you: string }): string[] {
  const calls = new RegExp(`(^|[^\\w@])@${handleOf(s.people, s.you)}\\b`, 'i')
  return talksOf(s).groups.flatMap((c) => {
    const unread = c.unread ? (s.messages[c.id] ?? []).filter((m) => m.author.kind === 'person' && m.author.id !== s.you).slice(-c.unread) : []
    return unread.findLast((m) => calls.test(m.text))?.id ?? []
  })
}

// ---------- a team's day, made up ----------

function dice(seed: number): { upTo: (n: number) => number; one: <T>(xs: readonly T[]) => T; chance: (p: number) => boolean } {
  let a = seed
  const next = (): number => {
    a = (a * 1664525 + 1013904223) >>> 0
    return ((a ^ (a >>> 15)) >>> 0) / 2 ** 32
  }
  return { upTo: (n) => Math.floor(next() * n), one: (xs) => xs[Math.floor(next() * xs.length)]!, chance: (p) => next() < p }
}

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent

class Team {
  now = NOW
  seq = 0
  agents = [agent('tuca', { kind: 'tuca' }), agent('lia'), agent('beto'), agent('nico')]
  conversations = ['g1', 'g2', 'g3', 'dm'].map((id): Conversation => ({ id, kind: id === 'dm' ? 'dm' : 'channel', name: id, members: [], unread: 0 }))
  messages: Messages = {}
  older: Done[] = []

  constructor(readonly d: ReturnType<typeof dice>) {
    for (let i = 90; i > 0; i--) this.say(this.now - i * 40 * 60_000)
    // What only the core's run list still has, and one the page has too.
    this.older = [30, 31, 32].map((n) => ({ id: `old${n}`, agentId: 'lia', conversationId: 'g1', at: NOW - n * HOUR, text: `Fiz ${n}`, failed: false }))
    const here = Object.values(this.messages).flat().find((m) => m.run)!
    this.older.push({ id: here.id, agentId: 'lia', conversationId: here.conversationId, at: here.at, text: 'De novo', failed: false })
  }
  // As the store changes a list: a new one, with the message in its place.
  put(m: Message): void {
    const list = this.messages[m.conversationId] ?? []
    this.messages = { ...this.messages, [m.conversationId]: list.some((x) => x.id === m.id) ? list.map((x) => (x.id === m.id ? m : x)) : [...list, m] }
  }
  any(which: (m: Message) => boolean): Message | undefined {
    const found = Object.values(this.messages).flat().filter(which)
    return found.length ? this.d.one(found) : undefined
  }
  ended(at: number): Run {
    const status = this.d.one<RunStatus>(['done', 'done', 'done', 'done', 'failed', 'stopped', 'limit_reached', 'interrupted', 'waiting_input', 'waiting_approval'])
    return {
      status,
      steps: this.d.chance(0.2) ? [{ id: 's', label: 'Went to do it himself', status: 'done' }] : [],
      endedAt: at + this.d.upTo(HOUR),
      ...(status === 'waiting_input' ? { question: 'Which one?', ...(this.d.chance(0.5) ? { askedTo: this.d.one(people).id } : {}) } : {}),
      ...(status === 'waiting_approval' || this.d.chance(0.1) ? { approvalId: 'p1' } : {}),
      ...(status !== 'waiting_input' && this.d.chance(0.1) ? { question: 'And now?', answeredBy: this.d.one(people).id } : {}),
      ...(this.d.chance(0.1) ? { noNews: true } : {})
    } as Run
  }
  say(at = this.now): void {
    const conversationId = this.d.one(this.conversations).id
    const list = this.messages[conversationId] ?? []
    const base = { id: `m${++this.seq}`, conversationId, at, ...(this.d.chance(0.2) ? { threadId: this.d.one(['study', 'other']) } : {}) }
    const kind = this.d.upTo(5)
    if (kind < 2) return this.put({ ...base, author: { kind: 'person', id: this.d.one(people).id }, text: this.d.one(['Do this', '@Bia, look', '@ana and @leo, see']) })
    if (kind < 3 && this.d.chance(0.5)) return this.put({ ...base, author: { kind: 'routine', id: this.d.one(['r1', 'r2']) }, text: 'Check the bills' })
    const asks = list.filter((m) => m.author.kind !== 'agent').slice(-3)
    const run = at < this.now ? this.ended(at) : ({ status: 'working', steps: [] } as unknown as Run)
    this.put({ ...base, author: { kind: 'agent', id: this.d.one(this.agents).id }, text: `**Did** ${this.seq}\nmore`, run: { ...run, ...(asks.length && this.d.chance(0.6) ? { replyTo: this.d.one(asks).id } : {}) } })
  }
  happen(): string {
    const set = (which: (m: Message) => boolean, change: (m: Message) => Message): void => {
      const m = this.any(which)
      if (m) this.put(change(m))
    }
    const events: Record<string, () => void> = {
      say: () => this.say(),
      step: () => set((m) => m.run?.status === 'working', (m) => ({ ...m, text: `${m.text}.`, run: { ...m.run!, steps: [...m.run!.steps, { id: `s${++this.seq}`, label: this.d.one(['Ran', 'Went to do it himself']), status: 'done' }] } })),
      end: () => set((m) => m.run?.status === 'working', (m) => ({ ...m, run: { ...m.run!, ...this.ended(m.at) } })),
      pass: () => set((m) => m.run?.status === 'waiting_input', (m) => ({ ...m, run: { ...m.run!, askedTo: this.d.one(people).id } })),
      retry: () => set((m) => !!m.run && m.run.status !== 'working', (m) => ({ ...m, run: { status: 'working', steps: [], ...(m.run!.replyTo ? { replyTo: m.run!.replyTo } : {}) } as unknown as Run })),
      edit: () => set(() => true, (m) => ({ ...m, text: `Changed ${++this.seq}`, ...(this.d.chance(0.3) ? { title: 'A title' } : {}) })),
      remove: () => {
        const m = this.any(() => true)
        if (m) this.messages = { ...this.messages, [m.conversationId]: this.messages[m.conversationId]!.filter((x) => x !== m) }
      },
      older: () => {
        const m = this.d.one(this.older) // a page of what came before brings it in
        const list = this.messages['g1'] ?? []
        if (m.id.startsWith('old') && !list.some((x) => x.id === m.id)) this.messages = { ...this.messages, g1: [{ id: m.id, conversationId: 'g1', author: { kind: 'agent', id: 'lia' }, at: m.at, text: 'Fiz', run: this.ended(m.at) }, ...list] }
      },
      gone: () => {
        const { [this.d.one(this.conversations).id]: _gone, ...rest } = this.messages
        if (this.d.chance(0.1)) this.messages = rest
      },
      read: () => void (this.conversations = this.conversations.map((c) => (this.d.chance(0.5) ? { ...c, unread: this.d.upTo(4) } : c))),
      shelve: () => void (this.conversations = this.conversations.map((c) => (this.d.chance(0.1) ? { ...c, archived: !c.archived } : c))),
      study: () => void (this.agents = this.agents.map((a) => (a.id === 'nico' ? agent('nico', this.d.chance(0.5) ? { specialty: { threadId: 'study' } as Agent['specialty'] } : {}) : a))),
      spent: () => void (this.agents = this.agents.map((a) => ({ ...a, used: a.used + 1 }))),
      wait: () => void (this.now += this.d.upTo(5) * HOUR)
    }
    const name = this.d.one([...Object.keys(events), 'say', 'step', 'step', 'end', 'end'])
    events[name]!()
    return name
  }
}

// Everything Leve sums up, the two ways.
const inbox: Inbox = { approvals: [], questions: [] }
const everything = (t: Team, you: string) => {
  const { messages, agents, conversations, now } = t
  const flat = Object.values(messages).flat()
  const mine = (m: Message): boolean => (m.run!.askedTo ?? you) === you
  const needs = (list: Messages, team: boolean): unknown => needsOf({ approvals: [], messages: list, memories: [], you, team, inbox: team ? { ...inbox, questions: flat.filter((m) => m.run?.status === 'waiting_input' && mine(m)).map((m) => ({ id: m.id }) as Inbox['questions'][number]) } : inbox, now })
  const week = [now - 7 * DAY, now] as const
  return {
    now: {
      done: [1, 7].map((n) => [...doneOf(messages, agents, now - n * DAY), ...notHere(t.older, messages)]),
      needs: [needs({ held: heldUp(messages) }, true), needs({ held: heldUp(messages) }, false)],
      calls: callsOf({ conversations, messages, people, you }).map((c) => c.messageId),
      asked: askedToday(messages, now),
      askers: new Map(askersOf(messages)),
      doing: agents.map((a) => ({ ...agentNow(a, onIt(messages)), doing: undefined, lastAt: undefined })),
      waiting: waitingReplies(messages),
      runs: routineRuns(messages),
      times: tallyOf([], [], { asked: questions(messages).filter(mine) }, ...week).needed
    },
    plain: {
      done: [1, 7].map((n) => plainDone(messages, agents, now - n * DAY, t.older)),
      needs: [needs(messages, true), needs(messages, false)],
      calls: plainCalls({ conversations, messages, people, you }),
      asked: plainAsked(messages, now),
      askers: new Map(Object.values(messages).flatMap((list) => [...askersIn(list)])),
      doing: agents.map((a) => ({ ...agentNow(a, flat), doing: undefined, lastAt: undefined })),
      waiting: flat.filter((m) => m.author.kind === 'agent' && (m.run?.status === 'waiting_approval' || m.run?.status === 'waiting_input')),
      runs: flat.filter((m) => m.author.kind === 'routine'),
      times: flat.filter((m) => m.run?.question && mine(m) && m.at >= week[0] && m.at < week[1]).length
    }
  }
}

describe('Leve’s sums', () => {
  for (const you of ['ana', 'leo', 'bia'])
    it(`are what every message gives, after each change, for ${you}`, () => {
      const seen = new Set<string>()
      for (let seed = 1; seed <= 12; seed++) {
        const t = new Team(dice(seed * 7919))
        for (let i = 0; i < 60; i++) {
          const what = t.happen()
          const sums = everything(t, you)
          expect(sums.now, `seed ${seed}, change ${i}: ${what}`).toEqual(sums.plain)
          seen.add(what)
        }
      }
      expect(seen.size).toBe(14) // every kind of change came up
    })

  it('are the same arrays after a step of a reply at work, or after someone writes: nothing to draw again', () => {
    const t = new Team(dice(1))
    const work: Message = { id: 'work', conversationId: 'g1', at: NOW, author: { kind: 'agent', id: 'lia' }, text: '', run: { status: 'working', steps: [] } as unknown as Run }
    t.put(work)
    const of = (): unknown[][] => [...[heldUp, onIt, waitingReplies, questions, routineRuns, askersOf].map((sum) => sum(t.messages)), callsOf({ ...t, people, you: 'bia' }), doneOf(t.messages, t.agents, 0)]
    const same = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])
    const before = of()
    t.put({ ...work, run: { ...work.run!, steps: [{ id: 's1', label: 'Ran', status: 'done' }] } })
    of().forEach((sum, i) => expect(same(sum, before[i]!)).toBe(true))
  })
})

describe('Início with a reply at work somewhere else', () => {
  it('draws nothing at each step, and what it did when it ends', async () => {
    const lia = agent('lia', { name: 'Lia' })
    const said: Message = { id: 'p1', conversationId: 'g1', at: Date.now() - 2000, author: { kind: 'person', id: 'ana' }, text: 'Sort the inbox' }
    const work = (more: Partial<Run>, text = ''): CoreEvent => ({ type: 'message', message: { id: 'w1', conversationId: 'g1', at: Date.now() - 1000, author: { kind: 'agent', id: 'lia' }, text, run: { status: 'working', steps: [], replyTo: 'p1', ...more } as Run } })
    snapshot = { ...getState(), agents: [lia], people: people.slice(0, 1), you: 'ana', former: [], messages: [said], since: {}, conversations: [{ id: 'g1', kind: 'channel', name: 'g1', members: ['lia'] }], settings: { ...getState().settings, language: 'en', viewMode: 'leve' } }
    await act(async () => void (await start()))
    let drawn = 0
    const root = createRoot(document.getElementById('root') as unknown as Element)
    const text = (): string => document.getElementById('root')!.textContent ?? ''
    await act(async () => root.render(<Profiler id="home" onRender={() => void drawn++}><Home /></Profiler>))
    const { message } = work({}) as { message: Message }
    const step = (steps: Run['steps'], more: Partial<Run> = {}, words = ''): Promise<void> => act(async () => tell({ type: 'message', message: { ...message, text: words, run: { ...message.run!, ...more, steps } } }))
    await step([])
    drawn = 0
    for (let i = 1; i < 6; i++) await step(Array.from({ length: i }, (_, k) => ({ id: `s${k}`, label: 'Ran', status: 'done' as const })), {}, 'x'.repeat(i))
    expect(drawn).toBe(0)
    await step([], { status: 'done', endedAt: Date.now() }, 'Sorted 41 e-mails.')
    expect(drawn).toBeGreaterThan(0)
    expect(text()).toContain('Sorted 41 e-mails.')
    await act(async () => root.unmount())
  })
})
