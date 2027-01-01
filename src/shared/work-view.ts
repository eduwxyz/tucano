// A piece of work as a person follows it: who is on it, in what stages, how long each one took, what waits on
// them. A piece of work is a job (src/core/jobs.ts): what one message set off, over every reply of every agent
// that took part. Nothing is kept for it: it is read off those replies, so it is the same while they work and after.
// A stage is the steps that say they are in it (src/core/step-stage.ts), and its time is theirs.
import { totals, type ChangeSet, type FileChange } from './patch'
import { onlyLooks } from './actions'
import { questionHeadline, questionsOf } from './questions'
import { isWorkless, stillWaits } from './run-progress'
import { doingNowText, stepViews, type StepRowView } from './step-view'
import type { Artifact, Delegation, Message, Run, Step } from './types'

export type WorkStageState = 'now' | 'done' | 'you' | 'failed' | 'stopped'
export interface Span {
  from: number
  to?: number // unset while it goes on
}
export interface WorkStage {
  id: string
  agentId: string
  title: string // '' when nobody named it: the screen says what its steps add up to
  spans: Span[] // when it was on, in order: it may stop for another and go on
  state: WorkStageState
  at: number
  endedAt?: number // unset while it is on
  part?: true // what a colleague was asked for: its name is the request's
  running?: true // on only because of a command left running: nobody is at it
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
const MAX_STAGES = 12
const sameWords = (a: string, b: string): boolean => plain(a) === plain(b)
const plain = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// The spans as they went, with the ones that touch or overlap as one.
function joined(spans: readonly Span[]): Span[] {
  const out: Span[] = []
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1)
    if (!last || (last.to !== undefined && s.from > last.to)) out.push({ ...s })
    else if (last.to !== undefined) {
      if (s.to === undefined) delete last.to
      else last.to = Math.max(last.to, s.to)
    }
  }
  return out
}
// One agent on several things at once: which line each stretch is drawn on, so none hides another.
export function sideBySide(spans: readonly Span[], now: number): { rows: number; at: Map<Span, number> } {
  const at = new Map<Span, number>()
  const ends: number[] = [] // when the last stretch of each line ends
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const free = ends.findIndex((e) => e <= s.from)
    const row = free < 0 ? ends.length : free
    ends[row] = s.to ?? Math.max(now, s.from + 1)
    at.set(s, row)
  }
  return { rows: Math.max(1, ends.length), at }
}
// How long a stage took: only while it was on, never what went by in between.
export const spentOn = (s: Pick<WorkStage, 'spans'>, now: number): number => joined(s.spans).reduce((n, x) => n + Math.max(0, (x.to ?? now) - x.from), 0)

// A stretch of a reply in one stage: it goes from its first step to the next stretch's, or to the end of the last thing
// it ran, whichever is later (two calls side by side may be in two stages, and a command may go on by itself).
interface Part {
  title: string
  steps: Step[]
  span: Span
  running?: string // what was left running in it
}
function partsOf(run: Run, start: number, over: number | undefined): Part[] {
  const parts: { title: string; from: number; steps: Step[] }[] = []
  for (const s of run.steps) {
    const cur = parts.at(-1)
    // What says nothing of its stage (the model thinking, a tool of the app) is part of the one it came in.
    if (!cur) parts.push({ title: s.stage ?? '', from: start, steps: [s] })
    else if (!s.stage || sameWords(s.stage, cur.title)) cur.steps.push(s)
    else if (!cur.title) {
      cur.title = s.stage
      cur.steps.push(s)
    } else parts.push({ title: s.stage, from: Math.max(cur.from, s.at ?? cur.from), steps: [s] })
  }
  if (!parts.length) parts.push({ title: '', from: start, steps: [] })
  return parts.map((p, i) => {
    let to = parts[i + 1]?.from ?? over
    let running: string | undefined
    for (const s of p.steps) {
      const left = run.background?.find((b) => b.step === s.id)
      if (left?.state === 'running') running = left.what
      else if (to !== undefined && left?.endedAt) to = Math.max(to, left.endedAt)
      else if (isDecision(s, over)) continue // after the reply, with a stretch of its own
      else if (to !== undefined && s.at !== undefined && !isWorkless(s)) to = s.status === 'running' && over === undefined ? undefined : Math.max(to, Math.min(over ?? Infinity, s.at + (s.ms ?? 0)))
    }
    if (running) to = undefined
    return { title: p.title, steps: p.steps, span: { from: p.from, ...(to !== undefined ? { to } : {}) }, ...(running ? { running } : {}) }
  })
}

// What the person decided once the reply was over: what they approved runs from then on, in the stage it was asked in.
const isDecision = (s: Step, over: number | undefined): boolean => over !== undefined && !!s.approvalId && s.work !== 'look' && s.at !== undefined && s.at >= over
const carriedOut = (s: Step): Span => ({ from: s.at!, ...(s.status === 'running' ? {} : { to: s.at! + (s.ms ?? 0) }) })

const WROTE = /(write|edit)_file$/
// Which stretch a file belongs to: the one with the last step that names it, and could write it, up to when it was first written; else the one on
// at that moment. (Written over later by something that never names it, a branch looked at and back, it stays put.)
function placeOf(f: FileChange, parts: readonly Part[]): number {
  const name = f.path.split(/[\\/]/).pop()!
  const written = f.since ?? f.at
  const until = written === undefined ? Infinity : written + 1000
  let best = -1
  let at = -1
  parts.forEach((p, i) => {
    for (const s of p.steps) {
      if (!s.tool || s.at === undefined || s.at > until || s.at < at || s.work === 'look' || s.kind === 'steer' || (s.input && !WROTE.test(s.tool) && onlyLooks(s.input)) || !`${s.input ?? ''} ${s.detail ?? ''}`.includes(name)) continue
      best = i
      at = s.at
    }
  })
  if (best >= 0) return best
  if (written !== undefined) return Math.max(0, parts.findLastIndex((p) => p.span.from <= until))
  return Math.max(0, parts.findLastIndex((p) => p.steps.some((s) => !isWorkless(s))))
}

function changesOf(m: Message, parts: readonly Part[]): WorkStage['changes'][] {
  const out: WorkStage['changes'][] = parts.map(() => [])
  for (const set of m.run!.changes ?? []) {
    const by = new Map<number, string[]>()
    for (const f of set.files) {
      if (set.mine && !set.mine.includes(f.path)) continue
      const i = placeOf(f, parts)
      by.set(i, [...(by.get(i) ?? []), f.path])
    }
    for (const [i, mine] of by) out[i]!.push({ messageId: m.id, set: { ...set, mine } })
  }
  return out
}

function stageOf(m: Message, id: string, o: { title: string; state: WorkStageState; span: Span; steps: readonly Step[]; images: string[]; changes: WorkStage['changes']; running?: string; part?: boolean; after?: Span[] }): WorkStage {
  const views = stepViews([...o.steps])
  const spans = [o.span, ...(o.after ?? [])]
  const to = spans.some((x) => x.to === undefined) ? undefined : Math.max(...spans.map((x) => x.to!))
  const doing = o.running ?? (to === undefined ? doingNowText([...o.steps]) : undefined)
  return {
    id,
    agentId: (m.author as { id: string }).id,
    title: o.title,
    state: o.state,
    spans,
    at: o.span.from,
    ...(to !== undefined ? { endedAt: to } : {}),
    ...(o.part ? { part: true as const } : {}),
    ...(o.running ? { running: true as const } : {}),
    said: views.flatMap((v) => (v.kind === 'say' ? [v.text] : v.step.note?.trim() ? [v.step.note.trim()] : [])),
    rows: views.flatMap((v) => (v.kind === 'step' ? [{ messageId: m.id, row: v }] : [])),
    images: o.images,
    changes: o.changes,
    ...(doing ? { doing } : {})
  }
}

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
  const waits: WorkView['waits'] = []
  for (const m of replies) {
    const run = m.run!
    const agentId = (m.author as { id: string }).id
    const start = run.startedAt ?? m.at
    const over = ended(run) ? (run.endedAt ?? start) : undefined
    for (const b of run.background ?? []) if (b.state === 'running') waits.push({ messageId: m.id, id: b.id, what: b.what })
    const part = run.handed ?? agentId
    const images = o.artifacts.filter((a) => a.messageId === m.id && a.kind === 'image').sort((a, b) => a.createdAt - b.createdAt)
    const end: WorkStageState = over === undefined ? 'now' : run.status === 'stopped' ? 'stopped' : FAILED.includes(run.status) || run.blocked ? 'failed' : 'done'
    const d = run.handed ? handed.find((x) => x.id === run.handed) : undefined
    const parts = partsOf(run, start, over)
    // A colleague's part is one stage, by what was asked of them.
    const shown: Part[] = d ? [{ title: o.titleOf(d), steps: run.steps, span: joined(parts.map((p) => p.span)).reduce((a, b) => ({ from: a.from, ...(b.to !== undefined ? { to: b.to } : {}) })), ...(parts.find((p) => p.running) ? { running: parts.find((p) => p.running)!.running! } : {}) }] : parts
    const changes = changesOf(m, shown)
    shown.forEach((p, i) => {
      const last = i === shown.length - 1
      const next = shown[i + 1]?.span.from ?? Infinity
      const own = images.filter((a) => (i === 0 || a.createdAt >= p.span.from) && a.createdAt < next).map((a) => a.id)
      const after = p.steps.filter((s) => isDecision(s, over) && (s.status === 'running' || !!s.ms)).map(carriedOut)
      const st = stageOf(m, `${m.id}:${i}`, { ...p, after, state: p.span.to === undefined || after.some((x) => x.to === undefined) ? 'now' : last ? end : 'done', images: own, changes: changes[i]!, part: !!d })
      // A reply that only passed the work on, or only wrote the answer, is no stage of its own.
      if (d || over === undefined || st.rows.length || st.images.length || st.changes.length || (last && end !== 'done')) stages.push(st)
    })
    // It stopped on the person: from there until it went on.
    // (A colleague's question goes to whoever asked for its part: nobody waited on the person for it.)
    const open = o.waitsOnPerson(m)
    if (over !== undefined && (open || !(run.handed && run.status === 'waiting_input')) && (open || run.status === 'waiting_input' || run.status === 'waiting_approval' || ((run.answeredBy || run.answers) && questionsOf(run).length && !run.questions?.some((q) => q.nextSteps)))) {
      const went = replies.find((x) => x.at >= over && x.id !== m.id && (x.run!.handed ?? (x.author as { id: string }).id) === part)
      const decided = run.steps.findLast((s) => isDecision(s, over))?.at
      const to = open ? undefined : Math.max(over, decided ?? went?.at ?? over)
      stages.push({ id: `${m.id}:you`, agentId, title: '', state: open ? 'you' : 'done', spans: [{ from: over, ...(to !== undefined ? { to } : {}) }], at: over, ...(to !== undefined ? { endedAt: to } : {}), asks: questionHeadline(questionsOf(run)), said: [], rows: [], images: [], changes: [] })
    }
  }
  // Asked and not started yet.
  for (const d of handed) if (d.state === 'open' && !replies.some((m) => m.run!.handed === d.id)) stages.push({ id: d.id, agentId: d.to, title: o.titleOf(d), state: 'now', spans: [{ from: d.createdAt }], at: d.createdAt, said: [], rows: [], images: [], changes: [] })

  const merged = latest(few(merge(stages.sort((a, b) => a.at - b.at))))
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
    waits
  }
}

// One stage an agent was in more than once (it went to another and back, it stopped for an ok, a command it left running
// ended) is one, with the time of each.
function merge(stages: WorkStage[]): WorkStage[] {
  const out: WorkStage[] = []
  for (const s of stages) {
    const had = s.title && s.asks === undefined ? out.findLast((x) => x.agentId === s.agentId && x.asks === undefined && sameWords(x.title, s.title)) : undefined
    if (had) add(had, s)
    else out.push(s)
  }
  return out
}
function add(had: WorkStage, s: WorkStage): void {
  const on = had.endedAt === undefined || s.endedAt === undefined
  // Whether it is on is what any of it says; how it ended, the last one.
  const idle = [had, s].filter((x) => x.endedAt === undefined).every((x) => x.running)
  had.state = on ? 'now' : s.state
  had.spans = joined([...had.spans, ...s.spans])
  had.at = Math.min(had.at, s.at)
  if (on) delete had.endedAt
  else had.endedAt = Math.max(had.endedAt!, s.endedAt!)
  if (on && idle) had.running = true
  else delete had.running
  had.said.push(...s.said)
  had.rows.push(...s.rows)
  had.images.push(...s.images)
  for (const c of s.changes) {
    const same = had.changes.find((x) => x.set.id === c.set.id && (c.set.whole || x.messageId === c.messageId))
    if (same) Object.assign(same, { messageId: c.messageId, set: { ...c.set, mine: [...new Set([...(same.set.mine ?? []), ...(c.set.mine ?? [])])] } })
    else had.changes.push(c)
  }
  const doing = s.doing ?? had.doing
  if (doing && on) had.doing = doing
  else delete had.doing
}

// An agent that gives every step a stage of its own tells nothing by it: past a few, the shortest ones go into the one before.
function few(stages: WorkStage[]): WorkStage[] {
  const out = [...stages]
  const named = (): WorkStage[] => out.filter((s) => s.title && s.asks === undefined && s.endedAt !== undefined)
  for (const agentId of new Set(out.map((s) => s.agentId)))
    for (;;) {
      const own = named().filter((s) => s.agentId === agentId)
      if (own.length <= MAX_STAGES) break
      const short = own.slice(1).reduce((a, b) => (spentOn(b, 0) < spentOn(a, 0) ? b : a))
      add(own[own.indexOf(short) - 1]!, short)
      out.splice(out.indexOf(short), 1)
    }
  return out
}

// A place changed again later: every stage tells its files as they are now.
function latest(stages: WorkStage[]): WorkStage[] {
  const last = new Map<string, { at: number; messageId: string; set: ChangeSet }>()
  for (const c of stages.flatMap((s) => s.changes)) {
    const at = Math.max(0, ...c.set.files.map((f) => f.at ?? 0))
    if (c.set.whole && at >= (last.get(c.set.id)?.at ?? -1)) last.set(c.set.id, { at, ...c })
  }
  return stages.map((s) => ({
    ...s,
    changes: s.changes.flatMap((c) => {
      const now = c.set.whole ? last.get(c.set.id)! : c
      const mine = (c.set.mine ?? []).filter((p) => now.set.files.some((f) => f.path === p))
      return mine.length ? [{ messageId: now.messageId, set: { ...now.set, mine } }] : []
    })
  }))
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

// How much it changed, in all: each file once, and only the ones the work itself changed.
export function madeIn(view: Pick<WorkView, 'stages'>): { files: number; adds: number; dels: number } {
  const all = new Map<string, FileChange>()
  let more = 0
  const cut = new Set<string>()
  for (const { messageId, set } of view.stages.flatMap((s) => s.changes)) {
    const place = set.whole ? set.id : `${set.id} ${messageId}`
    for (const f of set.files) if (!set.mine || set.mine.includes(f.path)) all.set(`${place} ${f.path}`, f)
    if (set.more && !cut.has(place)) (cut.add(place), (more += set.more))
  }
  return { files: all.size + more, ...totals([...all.values()]) }
}

// Work worth following: more than one agent on it, something left running, files of a project changed, or long already;
// sooner once it is in its second stage. Anything shorter is a reply like any other, and its own line says enough.
export const LONG_WORK_MS = 2 * 60_000
const STAGED_WORK_MS = 60_000
export const worthFollowing = (v: WorkView, now: number): boolean => v.crew.length > 1 || v.waits.length > 0 || v.stages.some((s) => s.changes.some((c) => c.set.whole)) || (v.endedAt ?? now) - v.startedAt >= (v.stages.filter((s) => s.title).length > 1 ? STAGED_WORK_MS : LONG_WORK_MS)

export interface Lane {
  from: number
  to: number
  agents: string[] // everyone at work in it; empty: nobody was
  you?: true // it waited on the person
}

// How long the work itself took, and how long nobody was at it because it waited on the person.
export function timeOf(v: WorkView, now: number): { worked: number; waited: number } {
  const waited = lanes(v, now).reduce((n, l) => n + (l.you ? l.to - l.from : 0), 0)
  return { worked: Math.max(0, (v.endedAt ?? now) - v.startedAt - waited), waited }
}

// What each stretch takes of a drawn line: its time, but a wait on the person never more than a slice of the work's own,
// or a night without an answer would leave the work a dot.
const WAIT_SHARE = 0.12
export function widths(v: WorkView, now: number): { from: number; to: number; size: number }[] {
  const all = lanes(v, now)
  const most = timeOf(v, now).worked * WAIT_SHARE
  return all.map((l) => ({ from: l.from, to: l.to, size: l.you && most > 0 ? Math.min(l.to - l.from, most) : l.to - l.from }))
}

// The work from start to end as stretches, each with who was at it: what the line of colors on the card is drawn from.
export function lanes(v: WorkView, now: number): Lane[] {
  const until = v.endedAt ?? now
  const span = v.stages.flatMap((s) => s.spans.map((x) => ({ from: Math.max(v.startedAt, x.from), to: Math.min(until, x.to ?? until), agent: s.agentId, you: s.asks !== undefined })))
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
