// The pure side of the Rotinas tab (RoutineToday.tsx, RoutineTracks.tsx): families of routines, today
// by the hour, what a day's cell says, how a failed reply is tied to the run it answers, and the words
// for how often a family runs.
import { L } from '../../../../shared/lang'
import type { Message, Routine } from '../../../../shared/types'
import { clock } from './leve-data'


export interface Run {
  routine: Routine
  at: number
  past: boolean
  failed?: boolean
  reply?: { id: string; conversationId: string; why?: string } // the reply that failed, to open it
  day: number // 0 Monday … 6 Sunday
}
export interface Family {
  key: string
  name: string
  routines: Routine[]
  runs: Run[]
}
// "Ronda WhatsApp 09:30" and "Ronda WhatsApp 10:00" are the same work: the name without its time.
export const familyName = (name: string): string =>
  name
    .replace(/(?<![\p{L}\d])(às\s+|at\s+)?\d{1,2}(:\d{2}|h\d{2}|h)(?![\p{L}\d])/giu, '')
    .replace(/^[\s·\-–—:|]+|[\s·\-–—:|]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || name

// The Monday 00:00 (local) of the week `shift` weeks from the one `now` is in. By the calendar, not by adding 24h: a day is 23h or 25h when the clock changes.
export const mondayOf = (now: number, shift: number): number => {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + shift * 7)
  return d.getTime()
}

// The local midnight `n` days after `from` (a local midnight).
export const addDays = (from: number, n: number): number => {
  const d = new Date(from)
  d.setDate(d.getDate() + n)
  return d.getTime()
}

// Which day of the week starting at `monday` the time `at` falls on: 0 Monday … 6 Sunday.
export const dayIndex = (monday: number, at: number): number => Math.round((new Date(at).setHours(12, 0, 0, 0) - new Date(monday).setHours(12, 0, 0, 0)) / 86_400_000)

// The runs there were between `from` and `to`: each message a routine posted, at the time it was set
// for (one that ran late, with the app closed, stays in its hour), and failed when the reply that
// answered it did not finish. The reply says which run it answers (`run.routineAsk`).
export function pastRuns(messages: Message[], routines: Routine[], from: number, to: number, dayOf: (at: number) => number): Run[] {
  const failed = new Map<string, Message>()
  for (const m of messages) if (m.run?.routineAsk && m.run.status === 'failed') failed.set(m.run.routineAsk, m)
  const out: Run[] = []
  for (const m of messages) {
    if (m.author.kind !== 'routine') continue
    const at = m.routine?.scheduledAt ?? m.at
    if (at < from || at >= to) continue
    const id = m.author.id
    const routine = routines.find((r) => r.id === id)
    if (!routine) continue
    const reply = failed.get(m.id)
    out.push({ routine, at, past: true, day: dayOf(at), ...(reply ? { failed: true, reply: { id: reply.id, conversationId: reply.conversationId, ...(reply.run?.error ? { why: reply.run.error } : {}) } } : {}) })
  }
  return out
}

export interface Tally {
  n: number
  done: number // ran and went well
  later: number
  failed: number
}
export const tally = (runs: Run[]): Tally => ({ n: runs.length, done: runs.filter((r) => r.past && !r.failed).length, later: runs.filter((r) => !r.past).length, failed: runs.filter((r) => r.failed).length })

// Today by the hour: a row per hour that has something, and in it one chip per colleague's routine,
// with how many times it runs in that hour. What already ran and what is still to come are apart, so
// the hour the clock is in can be on both sides of "now".
export type ChipState = 'done' | 'later' | 'failed'
export interface HourChip {
  key: string
  agentId: string
  name: string // the family's
  state: ChipState
  runs: Run[]
}
export interface HourRow {
  key: string
  hour: number
  later: boolean
  chips: HourChip[]
}
export function hoursOf(runs: Run[]): HourRow[] {
  const rows = new Map<string, HourRow>()
  for (const r of [...runs].sort((a, b) => a.at - b.at)) {
    const hour = new Date(r.at).getHours()
    const later = !r.past
    const rowKey = `${later ? 1 : 0}/${String(hour).padStart(2, '0')}`
    const row = rows.get(rowKey) ?? { key: rowKey, hour, later, chips: [] }
    rows.set(rowKey, row)
    const state: ChipState = r.failed ? 'failed' : r.past ? 'done' : 'later'
    const name = familyName(r.routine.name)
    const key = `${r.routine.agentId}/${name}/${state}`
    let chip = row.chips.find((c) => c.key === key)
    if (!chip) row.chips.push((chip = { key, agentId: r.routine.agentId, name, state, runs: [] }))
    chip.runs.push(r)
  }
  return [...rows.values()].sort((a, b) => a.key.localeCompare(b.key))
}

// What a day's cell says: how many, or the one time; "3/4" while a day is under way or something
// failed; and how full it is drawn.
export interface CellFace {
  text: string
  kind: 'none' | 'later' | 'done' | 'partial'
  fill: number // 0–1 of the cell
  failed: boolean
}
export function cellFace(runs: Run[]): CellFace {
  const t = tally(runs)
  if (!t.n) return { text: '', kind: 'none', fill: 0, failed: false }
  const one = t.n === 1 ? clock(runs[0]!.at) : ''
  if (t.later === t.n) return { text: one || String(t.n), kind: 'later', fill: 0, failed: false }
  if (t.later === 0 && t.failed === 0) return { text: one ? '✓' : String(t.n), kind: 'done', fill: 1, failed: false }
  return { text: `${t.done}/${t.n}`, kind: 'partial', fill: t.done / t.n, failed: t.failed > 0 }
}

// "de segunda a sexta", "todo dia", "segunda, quarta e sexta": the days (0 Monday … 6 Sunday) in words.
export function daysWords(days: number[], weekday: (i: number) => string): string {
  const d = [...new Set(days)].sort((a, b) => a - b)
  if (d.length === 7) return L('todo dia', 'every day')
  if (!d.length) return ''
  const run = d.every((x, i) => i === 0 || x === d[i - 1]! + 1)
  if (run && d.length > 2) return L(`de ${weekday(d[0]!)} a ${weekday(d.at(-1)!)}`, `${weekday(d[0]!)} to ${weekday(d.at(-1)!)}`)
  const names = d.map(weekday)
  return names.length === 1 ? L(`toda ${names[0]}`, `every ${names[0]}`) : `${names.slice(0, -1).join(', ')} ${L('e', 'and')} ${names.at(-1)}`
}

// "20 vezes por dia, das 09:00 às 18:30, de segunda a sexta", or the one time it runs.
export function cadence(f: Family, weekday: (i: number) => string): string {
  const byDay = Array.from({ length: 7 }, (_, i) => f.runs.filter((r) => r.day === i).sort((a, b) => a.at - b.at))
  const busiest = byDay.reduce((a, b) => (b.length > a.length ? b : a))
  const first = clock(busiest[0]?.at ?? 0)
  const last = clock(busiest.at(-1)?.at ?? 0)
  const per = busiest.length
  if (!per) return L('nada nesta semana', 'nothing this week')
  const when = per > 1 ? L(`${per} vezes por dia, das ${first} às ${last}`, `${per} times a day, ${first} to ${last}`) : L(`às ${first}`, `at ${first}`)
  return `${when}, ${daysWords(byDay.flatMap((d, i) => (d.length ? [i] : [])), weekday)}`
}
