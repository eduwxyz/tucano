import { Author, type Ask, type AskRef, type Message } from './Models'

/**
 * The things asked, as a person follows them: each by its name, with the parts it is made of and how they
 * stand. An agent says, on every request it hands on, which thing it is part of and what it delivers, so
 * nothing here is guessed. The same rules as the desktop's (src/shared/work-subjects.ts).
 */
export type PartState = 'queued' | 'now' | 'you' | 'done' | 'failed' | 'stopped'
/** ready: what was asked for it so far is done, and whoever leads has yet to say what comes next. */
export type ThingState = 'now' | 'ready' | 'you' | 'done' | 'failed' | 'stopped'

export interface Part {
  readonly ref: AskRef
  /** '' when nobody named it: the screen says who is on it. */
  readonly name: string
  readonly agentId: string
  readonly state: PartState
  /** The last reply on it: its answer, once it is done. */
  readonly replyId: string | null
  readonly endedAt: number | null
}

export interface Thing {
  /** '' for the one thing the work is about, when it has no name of its own. */
  readonly name: string
  readonly state: ThingState
  readonly parts: Part[]
  /** Who split the work, and says what comes next for it. */
  readonly leadId: string
}

const FAILED = new Set(['failed', 'interrupted', 'limit_reached', 'paused'])
export const isOver = (p: Part): boolean => p.state === 'done' || p.state === 'failed' || p.state === 'stopped'

function partOf(ref: AskRef, ask: Ask | undefined, replies: readonly Message[], waits: (m: Message) => boolean): Part {
  const last = [...replies].reverse().find((m) => m.run?.handed === ref.id)
  const run = last?.run
  const open = ask?.isOpen === true
  const state: PartState = !last || !run
    ? open || !ask ? 'queued' : ask.state === 'done' ? 'done' : ask.state === 'failed' ? 'failed' : 'stopped'
    : waits(last)
      ? 'you'
      : run.isWorking || run.retryAt != null || open
        ? 'now'
        : ask?.state === 'cancelled' || run.status === 'stopped'
          ? 'stopped'
          : ask?.state === 'failed' || run.blocked || FAILED.has(run.status)
            ? 'failed'
            : 'done'
  const over = state === 'done' || state === 'failed' || state === 'stopped'
  return { ref, name: ref.piece ?? '', agentId: ref.to, state, replyId: last?.id ?? null, endedAt: over ? ask?.endedAt ?? run?.endedAt ?? last?.at ?? ask?.createdAt ?? 0 : null }
}

/**
 * The things asked in one piece of work, in the order they were first handed on. `replies`: all of it, oldest first.
 * None when it wasn't split, or when a single thing's parts weren't named (its chips say who was asked).
 */
export function thingsOf(replies: readonly Message[], asks: readonly Ask[], waits: (m: Message) => boolean): Thing[] {
  const leads = replies.filter((m) => m.run != null && m.run.handed == null)
  const byId = new Map(asks.map((a) => [a.id, a]))
  const by = new Map<string, Map<string, Part>>()
  const lead = new Map<string, string>()
  for (const m of leads)
    for (const ref of m.run!.asks) {
      if (ref.isPrivate) continue
      const name = ref.subject ?? ''
      const parts = by.get(name) ?? new Map<string, Part>()
      const part = partOf(ref, byId.get(ref.id), replies, waits)
      // The same part asked again of the same agent (done over, or gone on with) is one, as it is now.
      parts.set(part.name ? `${part.name} ${part.agentId}` : ref.id, part)
      by.set(name, parts)
      lead.set(name, Author.agentId(m.author) ?? '')
    }
  const loose = by.get('')
  if (loose && by.size > 1) {
    by.delete('')
    // Beside several named things, what names none isn't one of them; beside a single one, it is more of that one.
    if (by.size === 1) for (const [k, p] of loose) [...by.values()][0]!.set(k, p)
  }
  if (by.size < 2 && [...by.values()].some((m) => [...m.values()].some((p) => !p.name))) return []
  const live = replies.some((m) => m.run?.isWorking === true || m.run?.retryAt != null) || [...by.values()].some((m) => [...m.values()].some((p) => !isOver(p)))
  return [...by].map(([name, map]): Thing => {
    const parts = [...map.values()]
    const has = (s: PartState): boolean => parts.some((p) => p.state === s)
    const ended = Math.max(...parts.map((p) => p.endedAt ?? Infinity))
    // Whoever leads read how it ended and asked for nothing more of it: that is what says it is whole.
    const closed = !live || leads.some((m) => (m.run!.startedAt ?? m.at) >= ended && !m.run!.isWorking)
    const state: ThingState = has('you') ? 'you' : has('now') || has('queued') ? 'now' : !closed ? 'ready' : has('failed') ? 'failed' : parts.every((p) => p.state === 'stopped') ? 'stopped' : 'done'
    return { name, state, parts, leadId: lead.get(name) ?? '' }
  })
}
