// The pure side of the routines' week (RoutineTracks.tsx): families of routines, the bands a day is
// drawn with, how a failed reply is tied to the run it answers, and the words for how often a family runs.
import { L } from '../../../../shared/lang'
import type { Routine } from '../../../../shared/types'
import { clock, type Done } from './leve-data'

export const D0 = 6 // the hours a day's strip shows
export const D1 = 23
const JOIN = 65 * 60_000 // runs closer than this are one band
const REPLY_WITHIN = 6 * 3_600_000 // a failed reply belongs to a run at most this long before it

export interface Run {
  routine: Routine
  at: number
  past: boolean
  failed?: boolean
  day: number // 0 Monday … 6 Sunday
}
export interface Family {
  key: string
  name: string
  routines: Routine[]
  runs: Run[]
}
export interface Band {
  from: number
  to: number
  n: number
  done: number
  failed: number
}

// "Ronda WhatsApp 09:30" and "Ronda WhatsApp 10:00" are the same work: the name without its time.
export const familyName = (name: string): string =>
  name
    .replace(/(?<![\p{L}\d])(às\s+|at\s+)?\d{1,2}(:\d{2}|h\d{2}|h)(?![\p{L}\d])/giu, '')
    .replace(/^[\s·\-–—:|]+|[\s·\-–—:|]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || name

// Where a time falls on a day's strip, in percent.
export const at100 = (at: number): number => {
  const d = new Date(at)
  return Math.min(100, Math.max(0, ((d.getHours() + d.getMinutes() / 60 - D0) / (D1 - D0)) * 100))
}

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

export function bandsOf(runs: Run[]): Band[] {
  const out: Band[] = []
  for (const r of [...runs].sort((a, b) => a.at - b.at)) {
    const last = out.at(-1)
    if (last && r.at - last.to <= JOIN) {
      last.to = r.at
      last.n++
      if (r.past) last.done++
      if (r.failed) last.failed++
    } else out.push({ from: r.at, to: r.at, n: 1, done: r.past ? 1 : 0, failed: r.failed ? 1 : 0 })
  }
  return out
}

// A reply that failed answers the run of its routine just before it (each run takes one reply).
export function markFailures(past: Run[], done: Done[]): void {
  const taken = new Set<Run>()
  for (const d of [...done].sort((a, b) => a.at - b.at)) {
    if (!d.failed || !d.routineId) continue
    let match: Run | undefined
    for (const r of past) {
      if (r.routine.id !== d.routineId || r.at > d.at || d.at - r.at > REPLY_WITHIN || taken.has(r)) continue
      if (!match || r.at > match.at) match = r
    }
    if (match) {
      match.failed = true
      taken.add(match)
    }
  }
}

export interface Tally {
  n: number
  done: number // ran and went well
  later: number
  failed: number
}
export const tally = (runs: Run[]): Tally => ({ n: runs.length, done: runs.filter((r) => r.past && !r.failed).length, later: runs.filter((r) => !r.past).length, failed: runs.filter((r) => r.failed).length })

// "20 vezes por dia, das 09:00 às 18:30 · todo dia", or the one time it runs.
export function cadence(f: Family): string {
  const byDay = Array.from({ length: 7 }, (_, i) => f.runs.filter((r) => r.day === i).sort((a, b) => a.at - b.at))
  const busiest = byDay.reduce((a, b) => (b.length > a.length ? b : a))
  const first = clock(busiest[0]?.at ?? 0)
  const last = clock(busiest.at(-1)?.at ?? 0)
  const per = busiest.length
  const when = per > 1 ? L(`${per} vezes por dia, das ${first} às ${last}`, `${per} times a day, ${first} to ${last}`) : per === 1 ? L(`às ${first}`, `at ${first}`) : L('sem horário nesta semana', 'no runs this week')
  const on = byDay.filter((d) => d.length).length
  if (!on) return when
  return on === 7 ? `${when} · ${L('todo dia', 'every day')}` : `${when} · ${L(`${on} ${on === 1 ? 'dia' : 'dias'} na semana`, `${on} ${on === 1 ? 'day' : 'days'} a week`)}`
}
