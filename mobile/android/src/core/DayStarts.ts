import type { Message } from './Models'

/** Midnight of a moment's day, on the phone's clock. */
export const dayOf = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

/**
 * Where a conversation turns a day: the messages that open one, each with its day. `messages` in the
 * order they show. `inThread`: the first is the thread's own, and replies of its day need no line.
 */
export function dayStarts(messages: readonly Message[], inThread = false): Map<string, number> {
  const out = new Map<string, number>()
  let last = Number.NEGATIVE_INFINITY
  messages.forEach((m, i) => {
    const day = dayOf(m.at)
    if (day <= last) return
    if (!(inThread && i === 0)) out.set(m.id, day)
    last = day
  })
  return out
}
