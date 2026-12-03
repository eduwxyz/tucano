// The board (Quadro): every agent's work as cards, read off what the conversations already have.
// A card is one request: what someone asked (a person's message or an agent handing a part on),
// with every reply that worked on it: the one that asked a question and the one after the answer, the one
// that split it among the team and the one that put the parts together. Nothing is kept for it: it's
// the messages, the requests handed on (delegations) and what waits on me (the inbox), as they are now.
import { L } from '../../shared/lang'
import { isTeam, type Agent, type Delegation, type Inbox, type Message, type Run, type Task } from '../../shared/types'
import { canContinue } from '../../shared/run-progress'
import { isNextSteps, questionsOf } from '../../shared/questions'
import { shortTitle } from '../../shared/titles'
import { mineIn } from './components/waiting'

export type Column = 'doing' | 'you' | 'done' | 'stuck'
export type CardState =
  | 'working' // an agent is on it
  | 'parts' // its agent split it and waits on the parts
  | 'asked-up' // a part whose agent asked the one that handed it something
  | 'other' // waits on someone else (their approval, their answer)
  | 'approval' // waits on my approval
  | 'question' // waits on my answer
  | 'done'
  | 'stopped'
  | 'failed'
  | 'paused' // stopped at its budget: it can go on

export interface Asker {
  kind: 'me' | 'person' | 'routine' | 'agent'
  id?: string
  name: string
}

export interface BoardCard {
  id: string
  agentId: string
  title: string
  by: Asker
  conversationId: string
  threadId?: string // where it goes on: the thread its replies are in
  requestId?: string // the message that asked
  replies: Message[] // oldest first
  last?: Message // the latest reply (none yet: a part just handed on)
  column: Column
  state: CardState
  waitingOn?: string // who it waits on, when it's someone else
  at: number // when it was asked
  endedAt?: number // when it came to rest (done, stopped, failed)
  parent?: string // the card that handed it on
  parts: string[] // the cards it handed on, in order
  delegation?: Delegation // a part: the request it works on
}

export interface BoardInput {
  you: string
  agents: Agent[]
  messages: Record<string, Message[]>
  delegations: Delegation[]
  inbox: Inbox
  name: (personId: string) => string
}

const OPEN = new Set<Run['status']>(['working', 'waiting_input', 'waiting_approval'])
const asked = (m: Message): boolean => !!(m.run?.question || m.run?.questions?.length)
const place = (m: Pick<Message, 'conversationId' | 'threadId'>): string => `${m.conversationId}|${m.threadId ?? ''}`

// A request as a card's title: the short one made for it (src/core/titles.ts), else a few of its own words.
export const titleOf = (text: string, made?: string): string => made || shortTitle(text)

// The start of the day `now` is in, where the board's "done" begins.
export const dayStart = (now: number): number => {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function boardCards(input: BoardInput, now = Date.now()): BoardCard[] {
  const { you, agents, messages, inbox, name } = input
  // Someone else's private hand-off (an agent going on in its DM with them) is none of my work: no card for it.
  const delegations = input.delegations.filter((d) => !d.private || d.requestedBy === you)
  const team = new Map(agents.filter(isTeam).map((a) => [a.id, a]))
  const byId = new Map<string, Message>()
  for (const list of Object.values(messages)) for (const m of list) byId.set(m.id, m)
  const mine = mineIn(inbox)
  const agentAsker = (id: string): Asker => ({ kind: 'agent', id, name: agents.find((a) => a.id === id)?.name ?? L('Agente', 'Agent') })

  const asker = (m: Message | undefined): Asker => {
    if (!m) return { kind: 'person', name: L('Alguém', 'Someone') }
    if (m.author.kind === 'routine') return { kind: 'routine', id: m.author.id, name: m.routine?.name ?? L('Rotina', 'Routine') }
    if (m.author.kind === 'agent') return agentAsker(m.author.id)
    if (m.author.kind === 'person') return m.author.id === you ? { kind: 'me', id: you, name: L('Você', 'You') } : { kind: 'person', id: m.author.id, name: name(m.author.id) }
    return { kind: 'person', name: L('Tucano', 'Tucano') }
  }

  type Draft = Omit<BoardCard, 'column' | 'state' | 'last' | 'parts' | 'endedAt'>
  const cards = new Map<string, Draft>()
  const cardOf = new Map<string, string>() // a reply's id → its card
  const byRequest = new Map<string, string>() // the message that asked (or opened the thread) → its card
  const answers = new Map<string, string>() // a person's message that answered a question → that question's card
  const splitter = new Map<string, string>() // agent|place → the card whose reply there split work on
  const lastAgent = new Map<string, Message>() // place → the latest agent message there
  const routineWaiting = new Map<string, Message>() // conversation → a routine message no reply took yet
  const loose = new Set<string>() // cards for a reply nothing here asked for
  const delegationOf = new Map(delegations.map((d) => [d.id, d]))

  const open = (key: string, d: Draft): string => {
    if (!cards.has(key)) cards.set(key, d)
    if (d.requestId) byRequest.set(d.requestId, key)
    return key
  }

  for (const list of Object.values(messages)) {
    for (const m of list) {
      if (m.author.kind === 'routine' && !m.threadId) routineWaiting.set(m.conversationId, m)
      if (m.author.kind === 'person') {
        const before = lastAgent.get(place(m))
        const k = before && cardOf.get(before.id)
        // What a person writes right after an agent asked there is the answer: the reply to it goes on the same card.
        // After a next-steps card, only what was sent from that card: anything else is new work.
        if (k && (questionsOf(before.run).some(isNextSteps) ? before.run?.answerMessage === m.id : asked(before))) answers.set(m.id, k)
      }
      if (m.author.kind !== 'agent' || !m.run) continue
      // What opens a part in its agent's channel, an answer given there in the asker's name, what brings
      // a part back: notes about handed work, not work of their own.
      if (m.run.delegation && !m.run.handed) continue
      lastAgent.set(place(m), m)
      if (!team.has(m.author.id)) continue
      const run = m.run
      let key: string | undefined
      if (run.handed) {
        const d = delegationOf.get(run.handed)
        const root = byId.get(d?.rootId ?? '')
        key = open(`d:${run.handed}`, {
          id: `d:${run.handed}`,
          agentId: m.author.id,
          title: titleOf(d?.text ?? root?.text ?? m.text, root?.title),
          by: d ? agentAsker(d.from) : asker(root),
          conversationId: m.conversationId,
          ...(m.threadId ? { threadId: m.threadId } : {}),
          ...(d?.rootId ? { requestId: d.rootId } : {}),
          replies: [],
          at: d?.createdAt ?? m.at,
          ...(d ? { delegation: d } : {})
        })
      } else if (m.threadId && byRequest.has(m.threadId)) key = byRequest.get(m.threadId)
      else if (run.replyTo) {
        const p = byId.get(run.replyTo)
        if (p?.threadId && byRequest.has(p.threadId)) key = byRequest.get(p.threadId)
        else if (answers.has(run.replyTo)) key = answers.get(run.replyTo)
        else
          key = open(`m:${run.replyTo}`, {
            id: `m:${run.replyTo}`,
            agentId: m.author.id,
            title: titleOf(p?.text ?? m.text, p?.title) || L('Pedido', 'Request'),
            by: asker(p),
            conversationId: m.conversationId,
            ...(m.threadId ? { threadId: m.threadId } : {}),
            requestId: run.replyTo,
            replies: [],
            at: p?.at ?? m.at
          })
      } else {
        const r = !m.threadId ? routineWaiting.get(m.conversationId) : undefined
        const follow = splitter.get(`${m.author.id}|${place(m)}`)
        if (r && (!follow || (cards.get(follow)?.at ?? 0) < r.at)) {
          routineWaiting.delete(m.conversationId)
          key = open(`m:${r.id}`, { id: `m:${r.id}`, agentId: m.author.id, title: titleOf(r.routine?.name ?? r.text) || L('Rotina', 'Routine'), by: asker(r), conversationId: m.conversationId, requestId: r.id, replies: [], at: r.at })
        } else if (follow) key = follow
        // One more reply of a piece of work that is already a card (agents passing the turn among themselves).
        else if (run.job && (byRequest.has(run.job) || cardOf.has(run.job))) key = byRequest.get(run.job) ?? cardOf.get(run.job)
        else {
          loose.add(`m:${m.id}`)
          key = open(`m:${m.id}`, { id: `m:${m.id}`, agentId: m.author.id, title: titleOf(m.text) || L('Trabalho do agente', 'Agent’s work'), by: asker(m), conversationId: m.conversationId, ...(m.threadId ? { threadId: m.threadId } : {}), replies: [], at: m.at })
        }
      }
      if (!key) continue
      const card = cards.get(key)!
      card.replies.push(m)
      if (!card.threadId && m.threadId) card.threadId = m.threadId
      cardOf.set(m.id, key)
      if (run.delegations?.length) splitter.set(`${m.author.id}|${place(m)}`, key)
    }
  }

  // Parts handed on that no reply has taken yet: a card already, worked on soon.
  for (const d of delegations) {
    const key = `d:${d.id}`
    if (cards.has(key) || !team.has(d.to) || !cardOf.has(d.originMessageId)) continue
    cards.set(key, { id: key, agentId: d.to, title: titleOf(d.text, byId.get(d.rootId)?.title), by: agentAsker(d.from), conversationId: d.conversationId, threadId: d.threadId ?? d.rootId, requestId: d.rootId, replies: [], at: d.createdAt, delegation: d })
  }

  // Who handed what: a part's parent is the card of the reply that asked for it.
  const parts = new Map<string, string[]>()
  const parentOf = new Map<string, string>()
  for (const d of delegations) {
    const child = `d:${d.id}`
    const parent = cardOf.get(d.originMessageId)
    if (!cards.has(child) || !parent || parent === child) continue
    parentOf.set(child, parent)
    parts.set(parent, [...(parts.get(parent) ?? []), child])
  }

  const out: BoardCard[] = []
  const start = dayStart(now)
  const gone = new Set<string>() // loose cards left out
  for (const draft of cards.values()) {
    const last = draft.replies.at(-1)
    const run = last?.run
    const d = draft.delegation
    const kids = parts.get(draft.id) ?? []
    const openKids = kids.filter((k) => {
      const kd = cards.get(k)?.delegation
      return kd ? (delegationOf.get(kd.id)?.state ?? kd.state) === 'open' : false
    })
    let column: Column = 'doing'
    let state: CardState = 'working'
    let waitingOn: string | undefined
    if (!run) {
      if (d && d.state !== 'open') [column, state] = d.state === 'done' ? ['done', 'done'] : d.state === 'failed' ? ['stuck', 'failed'] : ['done', 'stopped']
    } else if (run.status === 'working') state = 'working'
    else if (run.status === 'waiting_approval') {
      if (mine(last!)) [column, state] = ['you', 'approval']
      else [state, waitingOn] = ['other', L('esperando aprovação', 'waiting for approval')]
    } else if (run.status === 'waiting_input') {
      if (mine(last!)) [column, state] = ['you', 'question']
      else if (d?.asking === last!.id) [state, waitingOn] = ['asked-up', team.get(d.from)?.name ?? '']
      else [state, waitingOn] = ['other', run.askedTo ? name(run.askedTo) : L('uma resposta', 'an answer')]
    } else if (openKids.length) state = 'parts'
    else if (run.status === 'done') [column, state] = ['done', 'done']
    else if (run.status === 'stopped') [column, state] = ['done', 'stopped']
    else if (run.status === 'paused' || canContinue(run)) [column, state] = ['stuck', 'paused']
    else [column, state] = ['stuck', 'failed']
    const resting = column === 'done' || column === 'stuck'
    const endedAt = resting ? (run?.endedAt ?? last?.at ?? d?.endedAt ?? draft.at) : undefined
    if (resting && endedAt! < start) continue
    // A reply that said nothing and did nothing (an answer to its team's question, a hand-off alone) isn't work to show.
    if (column === 'done' && draft.replies.every((r) => !r.text.trim() && !r.run?.steps.length) && !kids.length) continue
    // Work nobody asked for here (no request, no task, no routine that the board knows): not a card, unless it waits on me.
    if (loose.has(draft.id) && column !== 'you') {
      gone.add(draft.id)
      continue
    }
    out.push({ ...draft, column, state, ...(last ? { last } : {}), parts: kids, ...(endedAt ? { endedAt } : {}), ...(waitingOn ? { waitingOn } : {}), ...(parentOf.has(draft.id) ? { parent: parentOf.get(draft.id) } : {}) })
  }
  // What a card left out handed on goes with it, the same way: only what waits on me stays.
  const under = (id: string): boolean => {
    for (let at = parentOf.get(id), i = 0; at && i < 6; at = parentOf.get(at), i++) if (gone.has(at)) return true
    return false
  }
  const shown = gone.size ? out.filter((c) => c.column === 'you' || !under(c.id)) : out
  // A part whose parent didn't make it in (older than the board's day): it stands alone.
  const kept = new Set(shown.map((c) => c.id))
  for (const c of shown) {
    if (c.parent && !kept.has(c.parent)) delete c.parent
    c.parts = c.parts.filter((p) => kept.has(p))
  }
  return shown.sort(order)
}

// Within a column: what waits on me, oldest first (it waited longest); the rest, newest first.
function order(a: BoardCard, b: BoardCard): number {
  if (a.column === 'you' && b.column === 'you') return a.at - b.at
  if (a.column === 'done' || a.column === 'stuck') return (b.endedAt ?? 0) - (a.endedAt ?? 0)
  return b.at - a.at
}

// The steps of a card, across its replies: what it did, in order.
export const stepsOf = (c: BoardCard): (Run['steps'][number] & { replyId: string })[] => c.replies.flatMap((r) => (r.run?.steps ?? []).map((s) => ({ ...s, replyId: r.id })))

// What it cost: the time from the ask to the end (or now), and the tokens of every reply.
export function costOf(c: BoardCard, now = Date.now()): { ms: number; tokens: number } {
  const first = c.replies[0]?.at ?? c.at
  const ms = Math.max(0, (c.endedAt ?? (OPEN.has(c.last?.run?.status ?? 'working') ? now : (c.last?.run?.endedAt ?? now))) - first)
  const tokens = c.replies.reduce((n, r) => n + (r.run?.receipt ? r.run.receipt.inputTokens + r.run.receipt.outputTokens : 0), 0)
  return { ms, tokens }
}

// The words of the last thing a reply is doing ("Rodando os testes"), while it works.
export function runStep(run: Run | undefined): string | undefined {
  if (run?.status !== 'working') return undefined
  const s = [...run.steps].reverse().find((x) => x.status === 'running') ?? run.steps.at(-1)
  return s?.label
}

// The same, for a card's agent.
export const liveStep = (c: BoardCard): string | undefined => runStep(c.last?.run)

// The family of a card: the request and every part of it (for the hover that lights them up).
export function familyOf(cards: BoardCard[], id: string): Set<string> {
  const byId = new Map(cards.map((c) => [c.id, c]))
  let root = byId.get(id)
  for (let i = 0; root?.parent && i < 5; i++) root = byId.get(root.parent) ?? root
  const out = new Set<string>()
  const walk = (c: BoardCard | undefined): void => {
    if (!c || out.has(c.id)) return
    out.add(c.id)
    for (const p of c.parts) walk(byId.get(p))
  }
  walk(root)
  return out
}

// ---------- one task, one card ----------

// Someone on a task: the agents of its parts (and its own), each with where their part stands.
export type CrewState = 'working' | 'you' | 'waiting' | 'done' | 'stuck'
export interface CrewMember {
  agentId: string
  state: CrewState
}
export interface BoardTask extends BoardCard {
  crew: CrewMember[] // who has worked on it, the ones on it now first
  asking?: BoardCard // the card in it that waits on me (it may be a part, deep down)
  family: BoardCard[] // the request and every part, in the order they were asked
}

const URGENT: Record<CrewState, number> = { you: 0, working: 1, waiting: 2, stuck: 3, done: 4 }
// A part handed on that nobody has taken yet waits in line: it isn't being worked on.
const crewState = (c: BoardCard): CrewState =>
  c.column === 'you' ? 'you' : c.column === 'done' ? 'done' : c.column === 'stuck' ? 'stuck' : c.state === 'working' && c.replies.length ? 'working' : 'waiting'

// The board's cards as tasks: a request split among agents is ONE card, whatever view and however deep
// the parts go. It stands where its most urgent part does: anything in it waiting on me puts it in
// "Precisa de você"; otherwise it's where the request itself is. Counting tasks, every view agrees.
export function tasksOf(cards: BoardCard[]): BoardTask[] {
  const byId = new Map(cards.map((c) => [c.id, c]))
  const out: BoardTask[] = []
  for (const top of cards) {
    if (top.parent && byId.has(top.parent)) continue
    const family: BoardCard[] = []
    const walk = (c: BoardCard | undefined, depth: number): void => {
      if (!c || family.includes(c) || depth > 6) return
      family.push(c)
      for (const p of c.parts) walk(byId.get(p), depth + 1)
    }
    walk(top, 0)
    const asking = family.filter((c) => c.column === 'you').sort((a, b) => a.at - b.at)[0]
    const best = new Map<string, CrewState>()
    for (const c of family) {
      // The one who split it and only waits on the parts isn't "on it": the parts' agents are.
      if (c === top && c.state === 'parts' && family.length > 1) {
        if (!best.has(c.agentId)) best.set(c.agentId, 'waiting')
        continue
      }
      const s = crewState(c)
      const was = best.get(c.agentId)
      if (was === undefined || URGENT[s] < URGENT[was]) best.set(c.agentId, s)
    }
    const crew = [...best].map(([agentId, state]) => ({ agentId, state })).sort((a, b) => URGENT[a.state] - URGENT[b.state])
    // Even a task delivered goes back to "Precisa de você" while a part of it still asks me something.
    const column = asking ? 'you' : top.column
    out.push({ ...top, column, crew, family, ...(asking ? { asking } : {}) })
  }
  return out
}

// A task's story, in the order it happened: who asked whom, who split it, what each part did.
export interface Beat {
  cardId: string
  agentId?: string // none: the person who asked
  by?: Asker
  depth: number
  kind: 'asked' | 'split' | 'part' | 'delivered'
  title: string
  state: CrewState
  at: number
}
export function storyOf(task: BoardTask): Beat[] {
  const byId = new Map(task.family.map((c) => [c.id, c]))
  const beats: Beat[] = [{ cardId: task.id, by: task.by, depth: 0, kind: 'asked', title: task.title, state: crewState(task), at: task.at }]
  if (task.parts.length) {
    const first = Math.min(...task.parts.map((p) => byId.get(p)?.at ?? task.at))
    beats.push({ cardId: task.id, agentId: task.agentId, depth: 0, kind: 'split', title: String(task.parts.length), state: 'done', at: first })
  }
  const walk = (c: BoardCard, depth: number): void => {
    for (const id of [...c.parts].sort((a, b) => (byId.get(a)?.at ?? 0) - (byId.get(b)?.at ?? 0))) {
      const k = byId.get(id)
      if (!k) continue
      beats.push({ cardId: k.id, agentId: k.agentId, depth, kind: 'part', title: k.title, state: crewState(k), at: k.endedAt ?? k.at })
      walk(k, depth + 1)
    }
  }
  walk(task, 1)
  if (task.parts.length && task.column === 'done') beats.push({ cardId: task.id, agentId: task.agentId, depth: 0, kind: 'delivered', title: task.title, state: 'done', at: task.endedAt ?? task.at })
  return beats
}

// ---------- routines and the person's own tasks ----------

// Routines have no cards: a run nobody decides anything about would only move the board by itself and bury
// what matters (routines live in Rotinas). A task asked by a routine is left out of every column, the stuck
// strip, the counts and the search. Two things stay: a run of a routine working on one of my board tasks
// (`linked`) that waits on me, because that is where I answer it, and the newest run of each linked routine,
// whatever its column, which is what that task's standing card reports.
// A part a hidden routine run handed on is hidden with it, so it follows `parent` up to the root card (six
// levels at most, as familyOf does) and drops out when that root is an unlinked routine. Pure: it only reads `tasks`.
export function withoutRoutines<T extends BoardCard>(tasks: T[], linked: ReadonlySet<string>): { shown: T[]; runs: Map<string, T> } {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const shown: T[] = []
  const runs = new Map<string, T>()
  for (const t of tasks) {
    let root = t
    for (let i = 0; i < 6 && root.parent && byId.has(root.parent); i++) root = byId.get(root.parent)!
    const rootRoutine = root.by.kind === 'routine' ? root.by.id : undefined
    if (rootRoutine !== undefined && !linked.has(rootRoutine)) continue
    const id = t.by.kind === 'routine' ? t.by.id : undefined
    if (t.by.kind !== 'routine') shown.push(t)
    else if (id !== undefined && linked.has(id)) {
      if (t.column === 'you') shown.push(t)
      const newest = runs.get(id)
      if (!newest || t.at > newest.at) runs.set(id, t)
    }
  }
  return { shown, runs }
}

// What a task of mine is, to place it: waiting for me to accept it (a suggestion), to do, done by me,
// worked on by a routine until it's done, or done. A task with a routine stays `repeated` even when that
// routine is not in the store: its card says so, instead of turning into a to-do whose start would fail.
export type TaskKind = 'suggestion' | 'todo' | 'own' | 'repeated' | 'done'
export function taskKind(t: Task): TaskKind {
  if (t.suggestedBy) return 'suggestion'
  if (t.state === 'done') return 'done'
  if (t.routineId) return 'repeated'
  return t.state === 'doing' ? 'own' : 'todo'
}
