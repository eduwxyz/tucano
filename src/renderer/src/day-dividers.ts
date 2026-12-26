// Where a conversation turns a day: a quiet line over the first thing said on each one, so what came today
// is easy to find under last week's. Read off the rows as they are: nothing is kept for it.
import { L, locale } from '../../shared/lang'
import { saidAt, type Message } from '../../shared/types'
import type { Shown } from './routine-runs'

// Midnight where the person is.
export const dayOf = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

// When a row was said, as the list orders it: a reply counts from when it ended.
const rowAt = (row: Shown): number =>
  row.kind === 'message'
    ? saidAt(row.message)
    : row.kind === 'no-news'
      ? saidAt(row.runs.at(-1)!.reply)
      : Math.max(...row.stretch.steps.flatMap((s) => [s.request, ...s.replies]).map(saidAt))

// The rows that open a day, with that day. `hidden`: rows that draw nothing, so no line is left over them.
// `root`: in a thread, the message it started from: replies of its own day need no line.
// Days only go forward: a reply still being written since yesterday sits after today's messages.
export function dayStarts(rows: Shown[], hidden: (m: Message) => boolean = () => false, root?: Message): Map<Shown, number> {
  const out = new Map<Shown, number>()
  let last = root ? dayOf(saidAt(root)) : -Infinity
  for (const row of rows) {
    if (row.kind === 'message' && hidden(row.message)) continue
    const day = dayOf(rowAt(row))
    if (day <= last) continue
    out.set(row, day)
    last = day
  }
  return out
}

// "Hoje", "Ontem", "17 de dezembro" (with its year only when it isn't this one).
export function dayName(day: number, now = Date.now()): string {
  const today = dayOf(now)
  if (day >= today) return L('ui.dayDividers.today') // (a server's clock a little ahead is still today)
  if (day === dayOf(today - 12 * 3_600_000)) return L('ui.dayDividers.yesterday')
  const d = new Date(day)
  const year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' as const }
  return d.toLocaleDateString(locale(), { day: 'numeric', month: 'long', ...year })
}
