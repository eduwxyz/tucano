import type { Message } from './Models'

/** Midnight of a moment's day, on the phone's clock. */
export const dayOf = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

/**
 * Where a conversation turns a day: the messages that open one, each with its day. `messages`: only the
 * ones on screen, in order, so the first shown says its day even when more of it is further back.
 * `root`: in a thread, the message it started from; replies of its day need no line. No day opens before
 * it comes here (a server's clock a little ahead).
 */
export function dayStarts(messages: readonly Message[], root?: Message | null, now = Date.now()): Map<string, number> {
  const out = new Map<string, number>()
  const today = dayOf(now)
  let last = root != null ? dayOf(root.at) : Number.NEGATIVE_INFINITY
  for (const m of messages) {
    const day = Math.min(dayOf(m.at), today)
    if (day <= last) continue
    out.set(m.id, day)
    last = day
  }
  return out
}
