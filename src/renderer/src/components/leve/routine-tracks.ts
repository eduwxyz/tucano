// The pure side of the Rotinas tab (RoutineToday.tsx, RoutineTracks.tsx), kept apart so it can be tested
// without React: families of routines ("Ronda 09:00" and "Ronda 09:30" are one), the runs there were
// and how a failed reply is tied to the run it answers, today grouped by the hour, what a day's cell
// says, and the words for when a family runs, read from its schedules and never from when runs happened.
import { L } from '../../../../shared/lang'
import { timesOf, type Message, type Routine } from '../../../../shared/types'
import { scheduleWords } from '../routines-view'
import { clock, stoppedWords } from './leve-data'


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
// A time of day goes: "09:30" and "9h30" anywhere, and a bare hour ("9h", "às 9h", "at 9h") only when it is
// below 24 and either follows "às "/"at " or is the first or last word. "24h" is never one ("Backup 24h",
// "Plantão 24h"), and neither are numbers without the h ("Relatório 2024", "Top 10 clientes").
const bareHour = (m: string, n: string): string => (Number(n) < 24 ? '' : m)
export const familyName = (name: string): string =>
  name
    .replace(/(?<![\p{L}\d])(às\s+|at\s+)?\d{1,2}(:\d{2}|h\d{2})(?![\p{L}\d])/giu, '')
    .replace(/(?<![\p{L}\d])(?:às|at)\s+(\d{1,2})h(?![\p{L}\d])/giu, (m, n: string) => bareHour(m, n))
    .replace(/^\s*(\d{1,2})h(?![\p{L}\d])|(?<![\p{L}\d])(\d{1,2})h\s*$/giu, (m, a?: string, b?: string) => bareHour(m, (a ?? b)!))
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
// for (one that ran late, with the app closed, stays in its hour). The reply that answers it says which
// run it is (`run.routineAsk`), and the latest of those replies decides how the run went, so a run retried
// after a failure counts as the retry.
const STOPPED = ['failed', 'limit_reached', 'interrupted']
const RUNNING = ['working', 'waiting_input', 'waiting_approval', 'paused']
export function pastRuns(messages: Message[], routines: Routine[], from: number, to: number, dayOf: (at: number) => number): Run[] {
  const latest = new Map<string, Message>()
  for (const m of messages) {
    const ask = m.run?.routineAsk
    if (!ask) continue
    const seen = latest.get(ask)
    if (!seen || m.at > seen.at) latest.set(ask, m)
  }
  const out: Run[] = []
  for (const m of messages) {
    if (m.author.kind !== 'routine') continue
    const at = m.routine?.scheduledAt ?? m.at
    if (at < from || at >= to) continue
    const id = m.author.id
    const routine = routines.find((r) => r.id === id)
    if (!routine) continue
    const reply = latest.get(m.id)
    const status = reply?.run?.status
    if (reply?.run && status && STOPPED.includes(status)) {
      out.push({ routine, at, past: true, day: dayOf(at), failed: true, reply: { id: reply.id, conversationId: reply.conversationId, why: reply.run.error || stoppedWords(status) } })
    } else {
      out.push({ routine, at, past: !(reply?.run && status && RUNNING.includes(status)), day: dayOf(at) })
    }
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
  if (one && t.failed) return { text: one, kind: 'partial', fill: 0, failed: true } // the one run failed: its time, not "0/1"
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

// When a family runs, from its schedules: "seg a sex, 12:00" for one routine (the app's own words), else
// "10 vezes por dia, das 09:00 às 18:00, de segunda a sexta" from every time of day and day of the week of the
// routines that are on. One that runs once, on a date or on a day of the month, or a family all paused, is
// said by the first routine's own words.
export function cadence(f: Family, weekday: (i: number) => string): string {
  const live = f.routines.filter((r) => r.enabled)
  const list = live.length ? live : f.routines
  const first = list[0]!
  if (first.trigger) return L('quando algo chega', 'when something arrives')
  if (list.length === 1 || !live.length || list.some((r) => r.schedule.once || r.schedule.date !== undefined || r.schedule.monthDay !== undefined)) return scheduleWords(first.schedule)
  const times = [...new Set(list.flatMap((r) => timesOf(r.schedule)))].sort()
  const days = daysWords(list.flatMap((r) => r.schedule.days.map((d) => (d + 6) % 7)), weekday)
  const when = times.length > 1 ? L(`${times.length} vezes por dia, das ${times[0]} às ${times.at(-1)}`, `${times.length} times a day, ${times[0]} to ${times.at(-1)}`) : L(`às ${times[0]}`, `at ${times[0]}`)
  return days ? `${when}, ${days}` : when
}
