// What the agents do between themselves inside a person's thread: who asked whom, what came back, and what the one
// who asked said on the way. A person asks one thing and used to read all of it, request by request. Here each
// stretch of that work, from the first request to the result, becomes one line in the thread (components/Backstage.tsx),
// with everything one click under it, and only what needs the person stays out: a question, an approval, something that didn't finish.
// Read off the messages as they are: nothing is kept for it.
import { proposalsOf, saidAt, type Delegation, type Message, type RunStatus } from '../../shared/types'
import { questionsOf } from '../../shared/questions'
import type { Shown } from './routine-runs'

// One request to an agent and what that agent did about it (more than one reply when it stopped on an approval).
export interface Step {
  request: Message
  to: string // the agent asked
  work: string // the piece of work (Delegation) it is part of: asked again, the same one goes on
  replies: Message[]
  notes: Message[] // what the agent that asked said on the way, up to the next request
  state: StepState
}

export interface Stretch {
  key: string
  steps: Step[]
}

// live: at work, or about to be. waiting: stopped on the person. failed: ended without what was asked.
export type StepState = 'live' | 'waiting' | 'failed' | 'stopped' | 'done'

const CUT: readonly RunStatus[] = ['failed', 'interrupted', 'limit_reached', 'paused']

// A request one agent wrote another to be worked in this very thread, the first time or going on with it.
function requestIn(m: Message, rootId: string): { id: string; to: string } | undefined {
  const at = m.author.kind === 'agent' ? m.run?.delegation : undefined
  return at && !at.back && !at.private && at.threadId === rootId && m.author.kind === 'agent' && m.author.id !== at.to ? { id: at.id, to: at.to } : undefined
}

// A reply that carries nothing but words: folding it hides no card, no file and no question.
export const onlyWords = (m: Message): boolean => {
  const run = m.run
  return !!run && run.status === 'done' && !run.result && !run.appId && !run.agentDraft && !run.feedbackDraft && !proposalsOf(run).length && !questionsOf(run).length && !run.artifactIds?.length && !run.services?.length && !run.memoryIds?.length && !run.skillChanges?.length && !run.routineIds?.length
}

// How a step stands. `latest`: no later request goes on with the same work. The delegation is only here while it's
// open and for a day after (store.ts): without it, the replies say it.
function stepState(replies: Message[], latest: boolean, d: Delegation | undefined): StepState {
  const last = replies.at(-1)
  const open = latest && d?.state === 'open'
  if (!last) return open ? 'live' : latest && d?.state === 'cancelled' ? 'stopped' : latest && d?.state === 'failed' ? 'failed' : 'done'
  const run = last.run!
  if (run.status === 'working' || run.retryAt) return 'live'
  if (run.status === 'waiting_input' || run.status === 'waiting_approval') return d?.asking === last.id && d.askingTold ? 'live' : 'waiting' // a question that went up waits on whoever asked, not on the person
  if (run.blocked || CUT.includes(run.status)) return 'failed'
  if (run.status === 'stopped') return 'stopped'
  return open ? 'live' : 'done'
}

// The work asked between agents in a thread, request by request, oldest first. `messages`: the thread's replies.
export function workIn(messages: readonly Message[], rootId: string, delegations: readonly Delegation[]): Step[] {
  const steps: Step[] = []
  const latest = new Map<string, Step>() // a piece of work → its last request
  for (const m of [...messages].sort((a, b) => a.at - b.at)) {
    const asked = requestIn(m, rootId)
    if (asked) {
      const step: Step = { request: m, to: asked.to, work: asked.id, replies: [], notes: [], state: 'done' }
      steps.push(step)
      latest.set(asked.id, step)
    } else if (isWork(m)) latest.get(m.run!.handed!)?.replies.push(m)
  }
  for (const s of steps) s.state = stepState(s.replies, latest.get(s.work) === s, delegations.find((d) => d.id === s.work))
  return steps
}

// A reply made on a request. One that answers a person (they wrote to that agent meanwhile) is said to them.
const isWork = (m: Message): boolean => m.author.kind === 'agent' && !!m.run?.handed && !m.run.replyTo

type Line = Extract<Shown, { kind: 'backstage' }>
const settled = (state: StepState): boolean => state === 'done' || state === 'stopped' || state === 'failed'
const endOf = (step: Step): number => Math.max(...[step.request, ...step.replies].map(saidAt))

// The thread's rows with each stretch of that work as one row. `said`: the replies of the agents that asked which
// stay on screen: they speak to the person, so nothing later folds them (Conversation.tsx, continuations).
export function foldBackstage(shown: Shown[], rootId: string, delegations: readonly Delegation[]): { rows: Shown[]; said: Set<string> } {
  const said = new Set<string>()
  const messages = shown.flatMap((x) => (x.kind === 'message' ? [x.message] : []))
  const steps = workIn(messages, rootId, delegations)
  if (!steps.length) return { rows: shown, said }

  const stepOf = new Map<string, Step>()
  for (const s of steps) {
    stepOf.set(s.request.id, s)
    for (const r of s.replies) stepOf.set(r.id, s)
  }
  const works = new Set(steps.map((s) => s.work))
  const askers = new Set(steps.flatMap((s) => (s.request.author.kind === 'agent' ? [s.request.author.id] : [])))
  const here = new Set(messages.map((m) => m.id))
  const isSaid = (m: Message): boolean => m.author.kind === 'agent' && askers.has(m.author.id) && !stepOf.has(m.id)

  // What the agent that asked says while the work goes on ("sent it to X") is part of the work, unless it answers
  // something the person wrote in the thread meanwhile. Once the work is back, what it says is the answer.
  const isNote = (m: Message): boolean => {
    if (!isSaid(m) || !onlyWords(m)) return false
    const handed = !!m.run!.delegations?.some((d) => works.has(d.id))
    const to = m.run!.replyTo
    if (to && (!handed || (to !== rootId && here.has(to)))) return false // (an answer given on a card isn't a message here)
    return handed || steps.some((s) => s.request.at <= m.at && (!settled(s.state) || endOf(s) > saidAt(m)))
  }

  // A request is written while the reply that makes it still goes on, so by time it comes before that reply's words.
  // Those words stay above it when they are for the person.
  const items = shown.filter((x) => !(x.kind === 'message' && stepOf.get(x.message.id)?.request === x.message))
  const place = (request: Message): number => {
    const by = request.author.kind === 'agent' ? request.author.id : ''
    const from = items.findIndex((x) => x.kind === 'message' && x.message.author.kind === 'agent' && x.message.author.id === by && !!x.message.run?.delegations?.some((d) => d.id === stepOf.get(request.id)!.work) && x.message.at <= request.at && (x.message.run.endedAt ?? 0) >= request.at)
    if (from >= 0) return from + 1
    const next = items.findIndex((x) => x.kind === 'message' && saidAt(x.message) >= saidAt(request))
    return next < 0 ? items.length : next
  }
  const asked = new Map<number, Step[]>()
  for (const s of steps) {
    const at = place(s.request)
    asked.set(at, [...(asked.get(at) ?? []), s])
  }

  // A stretch goes on until the agent that asked comes back with what it all came to, or stops to ask: a word from the
  // person on the way ("how is it going?") and the answers to it don't cut the work in pieces.
  const closes = (m: Message, so: Step[]): boolean => isSaid(m) && (!m.run?.replyTo || questionsOf(m.run).length > 0) && so.every((s) => settled(s.state) && endOf(s) <= saidAt(m))

  const rows: Shown[] = []
  const lines: { line: Line; before?: Shown }[] = [] // `before`: the reply that closed it
  let current: Line | undefined
  let early: Shown[] = [] // notes with no request yet: they go with the one they announce
  const flush = (): void => {
    rows.push(...early)
    early = []
  }
  for (let i = 0; i <= items.length; i++) {
    for (const s of asked.get(i) ?? []) {
      if (!current) {
        current = { kind: 'backstage', key: `backstage:${s.request.id}`, stretch: { key: s.request.id, steps: [] }, shown: [] }
        lines.push({ line: current })
      }
      current.stretch.steps.push(s)
      for (const x of early) if (x.kind === 'message') s.notes.push(x.message)
      early = []
    }
    const x = items[i]
    if (!x) break
    if (x.kind === 'message') {
      const m = x.message
      if (stepOf.has(m.id)) continue
      if (isNote(m)) {
        if (current) current.stretch.steps.at(-1)!.notes.push(m)
        else early.push(x)
        continue
      }
      if (isSaid(m)) said.add(m.id)
      if (current && closes(m, current.stretch.steps)) {
        lines.at(-1)!.before = x
        current = undefined
      }
    }
    flush()
    rows.push(x)
  }
  flush()

  // What stays out of the line: a step stopped on the person, one that failed with nobody having picked it up, and
  // the last answer when the agent that asked never came back with its own.
  const coming = (s: Step): boolean => delegations.some((d) => d.id === s.work && d.state !== 'open' && !d.told)
  const askerBusy = messages.some((m) => isSaid(m) && m.run?.status === 'working')
  for (const { line, before } of lines) {
    const all = line.stretch.steps
    const out: Message[] = []
    for (const s of all) {
      const last = s.replies.at(-1)
      if (!last) continue
      const pickedUp = askerBusy || coming(s) || messages.some((m) => isSaid(m) && saidAt(m) >= saidAt(last)) || steps.some((x) => x.request.at >= saidAt(last))
      if (s.state === 'waiting' || (s.state === 'failed' && !pickedUp)) out.push(last)
      else if (s === all.at(-1) && s.state === 'done' && !pickedUp && all.every((x) => settled(x.state))) out.push(last)
    }
    line.shown = out.map((m) => m.id)
    // Right above the reply that brings the result. Until there is one: at the end while it goes on, since it's what
    // is happening now, and where it ended once it's over.
    const over = all.every((s) => settled(s.state))
    const until = Math.max(...all.map(endOf))
    const at = before ? rows.indexOf(before) : rows.findIndex((x) => x.kind === 'message' && (x.message.run?.status === 'working' || (over && saidAt(x.message) > until)))
    rows.splice(at < 0 ? rows.length : at, 0, line, ...out.map((message): Shown => ({ kind: 'message', message })))
  }
  return { rows, said }
}

// The replies of a thread a person reads there: all but the requests, the work on them and the notes on the way.
export function spokenIn(messages: Message[], rootId: string, delegations: readonly Delegation[]): Message[] {
  return foldBackstage(messages.map((message) => ({ kind: 'message', message })), rootId, delegations).rows.flatMap((x) => (x.kind === 'message' ? [x.message] : []))
}

// What a thread's work came to, in the words of whoever asked for it: what it said once it was all back.
export function resultsIn(messages: Message[], steps: Step[]): Message[] {
  const askers = new Set(steps.map((s) => (s.request.author.kind === 'agent' ? s.request.author.id : '')))
  const until = Math.max(...steps.map(endOf))
  return messages.filter((m) => m.author.kind === 'agent' && askers.has(m.author.id) && !m.run?.replyTo && !m.run?.delegation && m.run?.status !== 'working' && saidAt(m) >= until)
}
