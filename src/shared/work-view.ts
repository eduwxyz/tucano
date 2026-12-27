// A piece of work as a person follows it: who is on it, in what stages, how long each one took, what waits on them and
// what is left. A piece of work is a job (src/core/jobs.ts): what one message set off, over every reply of every agent
// that took part. Nothing is kept for it: it is read off those replies, so it is the same while they work and after.
import type { ChangeSet } from './patch'
import { questionHeadline, questionsOf } from './questions'
import { isWorkless, stillWaits } from './run-progress'
import { doingNowText, stepViews, type StepRowView } from './step-view'
import type { Artifact, Delegation, Message, Run, Step } from './types'
import type { Stage } from './work-plan'

export type WorkStageState = 'now' | 'done' | 'you' | 'failed' | 'stopped'
export interface WorkStage {
  id: string
  agentId: string
  title: string // '' when nobody named it: the screen says what its steps add up to
  state: WorkStageState
  at: number
  endedAt?: number // unset while it is on
  asks?: string // 'you': what it waits for, in the agent's words
  said: string[] // what the agent said on the way, in order
  rows: { messageId: string; row: StepRowView }[]
  images: string[] // pictures shown in it, oldest first
  changes: { messageId: string; set: ChangeSet }[]
  doing?: string // right now, in words
}
export interface WorkView {
  job: string
  crew: string[] // the agents that took part, in the order they came in
  state: 'working' | 'waiting' | 'done' | 'stopped' | 'failed'
  startedAt: number
  endedAt?: number
  stages: WorkStage[]
  left: { agentId: string; title: string }[] // what an agent said is still to come
  planned: boolean // someone told its stages
  waits: { messageId: string; id: string; what: string }[] // commands left running
}

export interface WorkInput {
  job: string
  replies: readonly Message[] // every reply of the job this person sees, in any order
  delegations: readonly Delegation[] // the requests handed on in it
  artifacts: readonly Artifact[]
  titleOf: (d: Delegation) => string
  waitsOnPerson: (m: Message) => boolean // a question or an approval of that reply still open
}

const ended = (run: Run): boolean => run.status !== 'working'
const FAILED: readonly Run['status'][] = ['failed', 'interrupted', 'limit_reached', 'paused']

// The stages as they went. The first one began with the reply, and one that was only told once it was over, together with
// the one before it, shares its time: nobody knows where one ended and the other began, so they are one stage here.
function told(stages: Stage[], start: number): Stage[] {
  const out: Stage[] = []
  for (const s of stages) {
    const last = out.at(-1)
    if (last && s.state === 'done' && s.at !== undefined && s.endedAt === s.at && last.endedAt === s.at) last.title += `, ${s.title.charAt(0).toLocaleLowerCase()}${s.title.slice(1)}`
    else out.push({ ...s, ...(!last && s.at !== undefined ? { at: Math.min(s.at, start) } : {}) })
  }
  return out
}

// Steps a stage of the reply holds: the ones that started in it. Steps from before the app kept when each one started
// go to the last stage before them that says so, or the first.
function split(steps: readonly Step[], stages: readonly Stage[]): Step[][] {
  const out: Step[][] = stages.map(() => [])
  let at = 0
  for (const s of steps) {
    if (s.at !== undefined) {
      const i = stages.findLastIndex((x) => (x.at ?? Infinity) <= s.at!)
      at = Math.max(0, i)
    }
    out[at]!.push(s)
  }
  return out
}

function stageOf(m: Message, o: { title: string; state: WorkStageState; at: number; endedAt?: number; steps: readonly Step[]; images: string[]; changes: WorkStage['changes'] }): WorkStage {
  const views = stepViews([...o.steps])
  const doing = o.endedAt === undefined ? doingNowText([...o.steps]) : undefined
  return {
    id: `${m.id}:${o.at}`,
    agentId: m.author.kind === 'agent' ? m.author.id : '',
    title: o.title,
    state: o.state,
    at: o.at,
    ...(o.endedAt !== undefined ? { endedAt: o.endedAt } : {}),
    said: views.flatMap((v) => (v.kind === 'say' ? [v.text] : v.step.note?.trim() ? [v.step.note.trim()] : [])),
    rows: views.flatMap((v) => (v.kind === 'step' ? [{ messageId: m.id, row: v }] : [])),
    images: o.images,
    changes: o.changes,
    ...(doing ? { doing } : {})
  }
}

const WRITES = /^(?:node_)?(?:write|edit)_file$/

export function workView(o: WorkInput): WorkView | undefined {
  const replies = o.replies.filter((m) => m.author.kind === 'agent' && m.run && m.run.job === o.job && !m.run.delegation).sort((a, b) => a.at - b.at)
  const first = replies[0]
  if (!first) return undefined
  const ids = new Set(replies.map((m) => m.id))
  const handed = o.delegations.filter((d) => !d.private && ids.has(d.originMessageId))
  const crew: string[] = []
  const join = (id: string): void => {
    if (id && !crew.includes(id)) crew.push(id)
  }
  const arrivals = [...replies.map((m) => ({ id: (m.author as { id: string }).id, at: m.at })), ...handed.map((d) => ({ id: d.to, at: d.createdAt }))].sort((a, b) => a.at - b.at)
  for (const x of arrivals) join(x.id)

  const stages: WorkStage[] = []
  let planned = false
  const left = new Map<string, WorkView['left']>() // each part's own list: the last one told
  const waits: WorkView['waits'] = []
  for (const m of replies) {
    const run = m.run!
    const agentId = (m.author as { id: string }).id
    const start = run.startedAt ?? m.at
    const over = ended(run) ? (run.endedAt ?? start) : undefined
    for (const b of run.background ?? []) if (b.state === 'running') waits.push({ messageId: m.id, id: b.id, what: b.what })
    const part = run.handed ?? agentId
    const plan = run.plan
    const images = o.artifacts.filter((a) => a.messageId === m.id && a.kind === 'image').sort((a, b) => a.createdAt - b.createdAt)
    const end: WorkStageState = over === undefined ? 'now' : run.status === 'stopped' ? 'stopped' : FAILED.includes(run.status) || run.blocked ? 'failed' : 'done'
    const on = told((plan ?? []).filter((s) => s.state !== 'next'), start)
    if (plan) {
      planned = true
      left.set(part, plan.filter((s) => s.state === 'next').map((s) => ({ agentId, title: s.title })))
    }
    if (on.length) {
      const steps = split(run.steps, on)
      // The files belong to the last stage that wrote any: that is where they came to be what they are. Written by a
      // command, which stage did isn't known: the last one that did anything.
      const last = (is: (s: Step) => boolean): number => steps.findLastIndex((list) => list.some(is))
      const byTool = last((s) => WRITES.test(s.tool ?? ''))
      const wrote = byTool < 0 ? Math.max(0, last((s) => !isWorkless(s))) : byTool
      on.forEach((s, i) => {
        const at = s.at ?? start
        const until = s.state === 'now' ? over : (s.endedAt ?? over ?? at)
        const next = on[i + 1]?.at ?? Infinity
        const own = images.filter((a) => (i === 0 || a.createdAt >= at) && a.createdAt < next).map((a) => a.id)
        // Told again by a reply that goes on from another: only what it did here is new (merged below).
        if (until !== undefined && until < start && !steps[i]!.some((x) => !isWorkless(x)) && !own.length) return
        stages.push(stageOf(m, { title: s.title, state: s.state === 'now' ? end : 'done', at, ...(until !== undefined ? { endedAt: until } : {}), steps: steps[i]!, images: own, changes: i === wrote ? (run.changes ?? []).map((set) => ({ messageId: m.id, set })) : [] }))
      })
    } else {
      const d = run.handed ? handed.find((x) => x.id === run.handed) : undefined
      const st = stageOf(m, { title: d ? o.titleOf(d) : '', state: end, at: start, ...(over !== undefined ? { endedAt: over } : {}), steps: run.steps, images: images.map((a) => a.id), changes: (run.changes ?? []).map((set) => ({ messageId: m.id, set })) })
      // A reply that only passed the work on, or only wrote the answer, is no stage of its own.
      if (d || over === undefined || st.rows.length || st.images.length || end !== 'done') stages.push(st)
    }
    // It stopped on the person: from there until it went on.
    // (A colleague's question goes to whoever asked for its part: nobody waited on the person for it.)
    const open = o.waitsOnPerson(m)
    if (over !== undefined && (open || !(run.handed && run.status === 'waiting_input')) && (open || run.status === 'waiting_input' || run.status === 'waiting_approval' || ((run.answeredBy || run.answers) && questionsOf(run).length && !run.questions?.some((q) => q.nextSteps)))) {
      const went = replies.find((x) => x.at >= over && x.id !== m.id && (x.run!.handed ?? (x.author as { id: string }).id) === part)
      stages.push({ id: `${m.id}:you`, agentId, title: '', state: open ? 'you' : 'done', at: over, ...(open ? {} : { endedAt: Math.max(over, went?.at ?? over) }), asks: questionHeadline(questionsOf(run)), said: [], rows: [], images: [], changes: [] })
    }
  }
  // Asked and not started yet.
  for (const d of handed) if (d.state === 'open' && !replies.some((m) => m.run!.handed === d.id)) stages.push({ id: d.id, agentId: d.to, title: o.titleOf(d), state: 'now', at: d.createdAt, said: [], rows: [], images: [], changes: [] })

  const merged = merge(stages.sort((a, b) => a.at - b.at))
  const working = replies.some((m) => !ended(m.run!)) || handed.some((d) => d.state === 'open' && !d.asking && !d.approval) || replies.some((m) => stillWaits(m.run))
  const waiting = merged.some((s) => s.state === 'you')
  const last = replies.findLast((m) => !m.run!.handed) ?? replies.at(-1)!
  const state: WorkView['state'] = waiting ? 'waiting' : working ? 'working' : last.run!.status === 'stopped' ? 'stopped' : FAILED.includes(last.run!.status) ? 'failed' : 'done'
  const live = state === 'working' || state === 'waiting'
  return {
    job: o.job,
    crew,
    state,
    startedAt: first.at,
    ...(live ? {} : { endedAt: Math.max(...replies.map((m) => m.run!.endedAt ?? m.at)) }),
    stages: merged,
    left: live ? [...left.values()].flat() : [],
    planned,
    waits
  }
}

// One stage told over several replies of the same agent (it stopped for an ok, a command it left running ended) is one.
function merge(stages: WorkStage[]): WorkStage[] {
  const out: WorkStage[] = []
  for (const s of stages) {
    const had = s.title && s.asks === undefined ? out.findLast((x) => x.agentId === s.agentId && x.title === s.title && x.asks === undefined) : undefined
    if (!had) {
      out.push(s)
      continue
    }
    had.state = s.state
    if (s.endedAt === undefined) delete had.endedAt
    else had.endedAt = Math.max(had.endedAt ?? 0, s.endedAt)
    had.said.push(...s.said)
    had.rows.push(...s.rows)
    had.images.push(...s.images)
    // The whole of a place, told again, takes the place of what it was.
    had.changes = [...had.changes.filter((c) => !s.changes.some((x) => x.set.whole && x.set.id === c.set.id)), ...s.changes]
    if (s.doing) had.doing = s.doing
    else delete had.doing
  }
  return out
}

// What the work changed, once each: the last word on every place, and each set of loose edits.
export function changesIn(view: Pick<WorkView, 'stages'>): { messageId: string; set: ChangeSet }[] {
  const out: { messageId: string; set: ChangeSet }[] = []
  for (const c of view.stages.flatMap((s) => s.changes)) {
    const at = c.set.whole ? out.findIndex((x) => x.set.id === c.set.id) : -1
    if (at >= 0) out[at] = c
    else out.push(c)
  }
  return out.filter((c) => c.set.files.length)
}

// Work worth following: more than one agent on it, stages somebody told, something left running, or long already.
// Anything shorter is a reply like any other, and its own line says enough.
export const LONG_WORK_MS = 2 * 60_000
export const worthFollowing = (v: WorkView, now: number): boolean => v.crew.length > 1 || v.planned || v.waits.length > 0 || (v.endedAt ?? now) - v.startedAt >= LONG_WORK_MS

export interface Lane {
  from: number
  to: number
  agents: string[] // everyone at work in it; empty: nobody was
  you?: true // it waited on the person
}

// The work from start to end as stretches, each with who was at it: what the line of colors on the card is drawn from.
export function lanes(v: WorkView, now: number): Lane[] {
  const until = v.endedAt ?? now
  const span = v.stages.map((s) => ({ from: Math.max(v.startedAt, s.at), to: Math.min(until, s.endedAt ?? until), agent: s.agentId, you: s.asks !== undefined }))
  const cuts = [...new Set([v.startedAt, until, ...span.flatMap((s) => [s.from, s.to])])].filter((x) => x >= v.startedAt && x <= until).sort((a, b) => a - b)
  const out: Lane[] = []
  for (let i = 1; i < cuts.length; i++) {
    const [from, to] = [cuts[i - 1]!, cuts[i]!]
    const on = span.filter((s) => s.from <= from && s.to >= to)
    const agents = [...new Set(on.filter((s) => !s.you).map((s) => s.agent))].sort((a, b) => v.crew.indexOf(a) - v.crew.indexOf(b))
    const you = !agents.length && on.some((s) => s.you)
    const prev = out.at(-1)
    // A moment between two stages, with nobody at work, belongs to the one before it.
    if (prev && ((!agents.length && !you) || (prev.agents.join() === agents.join() && !!prev.you === you))) prev.to = to
    else out.push({ from, to, agents, ...(you ? { you: true as const } : {}) })
  }
  // A moment too short to see is part of what is beside it; one of the person's always shows.
  const least = (until - v.startedAt) * 0.015
  for (let i = 0; i < out.length && out.length > 1; ) {
    const l = out[i]!
    if (l.you || l.to - l.from >= least) {
      i++
      continue
    }
    const next = out[i + 1]
    if (next && !next.you) next.from = l.from
    else if (i > 0) out[i - 1]!.to = l.to
    else {
      i++
      continue
    }
    out.splice(i, 1)
  }
  return out
}
