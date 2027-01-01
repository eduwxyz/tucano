// Several things asked at once ("four videos"), as a person follows them: each one by its name, with the parts it is
// made of and how they stand. An agent splits them by naming, on every request it hands on, which one it is part of and
// what it delivers (src/core/delegations.ts), so nothing here is guessed from words. Read off the replies, like the rest of a
// piece of work (work-view.ts): the same while they work and after.
import type { Delegation, DelegationRef, Message, Run } from './types'

// ready: what was asked for it so far is done, and whoever leads the work has yet to say what comes next.
export type SubjectState = 'now' | 'ready' | 'you' | 'done' | 'failed' | 'stopped'
export type PieceState = 'queued' | 'now' | 'you' | 'done' | 'failed' | 'stopped'
export interface WorkPiece {
  id: string // the request's
  name: string // '' when nobody named it: the screen says who is on it
  agentId: string
  state: PieceState
  replyId?: string // the last reply on it: its answer, once it is done
  at?: number // when it was first worked on
  endedAt?: number
}
export interface WorkSubject {
  key: string
  name: string
  state: SubjectState
  pieces: WorkPiece[]
  leadId: string // who split the work, and says what comes next for it
}

const FAILED: readonly Run['status'][] = ['failed', 'interrupted', 'limit_reached', 'paused']

function pieceOf(ref: DelegationRef, d: Delegation | undefined, replies: readonly Message[], waitsOnPerson: (m: Message) => boolean): WorkPiece {
  const mine = replies.filter((m) => m.run!.handed === ref.id)
  const last = mine.at(-1)
  const run = last?.run
  const open = d?.state === 'open'
  const state: PieceState = !run
    ? open || !d ? 'queued' : d.state === 'done' ? 'done' : d.state === 'failed' ? 'failed' : 'stopped'
    : waitsOnPerson(last!)
      ? 'you'
      : run.status === 'working' || run.retryAt || open
        ? 'now'
        : d?.state === 'cancelled' || run.status === 'stopped'
          ? 'stopped'
          : d?.state === 'failed' || run.blocked || FAILED.includes(run.status)
            ? 'failed'
            : 'done'
  const over = state !== 'now' && state !== 'queued' && state !== 'you'
  return {
    id: ref.id,
    name: ref.piece ?? '',
    agentId: ref.to,
    state,
    ...(last ? { replyId: last.id, at: mine[0]!.run!.startedAt ?? mine[0]!.at } : {}),
    ...(over ? { endedAt: d?.endedAt ?? run?.endedAt ?? last?.at ?? d?.createdAt ?? 0 } : {})
  }
}

// The things asked, in the order they were first handed on. Work on one thing is that one alone, when its parts were
// named (its name '' when it has none but the work's own); parts nobody named are followed as before: none.
export function subjectsOf(o: { replies: readonly Message[]; delegations: readonly Delegation[]; live: boolean; waitsOnPerson: (m: Message) => boolean }): WorkSubject[] {
  const replies = o.replies.filter((m) => m.run).sort((a, b) => a.at - b.at)
  const leads = replies.filter((m) => !m.run!.handed)
  const by = new Map<string, Map<string, WorkPiece>>()
  const leadOf = new Map<string, string>()
  for (const { ref, lead } of leads.flatMap((m) => (m.run!.delegations ?? []).map((d) => ({ ref: d, lead: (m.author as { id: string }).id })))) {
    if (ref.private) continue
    const subject = ref.subject ?? ''
    const pieces = by.get(subject) ?? new Map<string, WorkPiece>()
    const piece = pieceOf(ref, o.delegations.find((d) => d.id === ref.id), replies, o.waitsOnPerson)
    // The same part asked again of the same agent (done over, or gone on with) is one, as it is now.
    pieces.set(piece.name ? `${piece.name} ${piece.agentId}` : piece.id, piece)
    by.set(subject, pieces)
    leadOf.set(subject, lead)
  }
  const loose = by.get('')
  if (loose && by.size > 1) {
    by.delete('')
    // Beside several named things, what names none isn't one of them; beside a single one, it is more of that one.
    if (by.size === 1) for (const [k, p] of loose) [...by.values()][0]!.set(k, p)
  }
  if (by.size < 2 && [...by.values()].some((m) => [...m.values()].some((p) => !p.name))) return []
  return [...by].map(([name, map]): WorkSubject => {
    const pieces = [...map.values()]
    const has = (s: PieceState): boolean => pieces.some((p) => p.state === s)
    const ended = Math.max(...pieces.map((p) => p.endedAt ?? Infinity))
    // Whoever leads read how it ended and asked for nothing more of it: that is what says it is whole.
    const closed = !o.live || leads.some((m) => (m.run!.startedAt ?? m.at) >= ended && m.run!.status !== 'working')
    const state: SubjectState = has('you') ? 'you' : has('now') || has('queued') ? 'now' : !closed ? 'ready' : has('failed') ? 'failed' : pieces.every((p) => p.state === 'stopped') ? 'stopped' : 'done'
    return { key: name, name, state, pieces, leadId: leadOf.get(name)! }
  })
}

export const doneOf = (subjects: readonly WorkSubject[]): number => subjects.filter((s) => s.state === 'done').length
