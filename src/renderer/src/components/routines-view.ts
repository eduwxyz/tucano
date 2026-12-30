// The routines page's pure logic: the list split ("precisa de você", "próximas", "desligadas"),
// the marks on a run, and the short words for a schedule and a time. Every run stays in the hour
// grid. Kept apart from Routines.tsx so it can be tested without React.
import { L, locale } from '../../../shared/lang'
import { dateAt, nextRun, timesOf, validDate, type HookOutside, type Message, type Routine, type RunStatus, type Schedule } from '../../../shared/types'

// One routine at one time: a run that happened (with how it went), or one still to come.
export type Occ = {
  key: string
  routine?: Routine
  name: string
  agentId: string
  at: number
  conversationId: string
  status?: RunStatus
  replyId?: string
  reply?: Message // the agent's reply, for what it said or why it failed
  upcoming?: boolean
}

export const FAILED: ReadonlySet<RunStatus> = new Set(['failed', 'limit_reached'])
export const WAITS: ReadonlySet<RunStatus> = new Set(['waiting_approval', 'waiting_input'])
const OK: ReadonlySet<RunStatus> = new Set(['done'])

// A routine that's off keeps its place in the week, greyed, so it can be turned back on from its own panel.
// Not the run of a one-off, which turned itself off by running: that one is done.
export const isOff = (o: Pick<Occ, 'routine' | 'upcoming'>): boolean => !!o.routine && !o.routine.enabled && (!!o.upcoming || !o.routine.schedule.once)

// How one run looks as a tick or a dot: done, failed, waiting on me, running, still to come, or stopped.
export type Mark = 'ok' | 'bad' | 'wait' | 'live' | 'todo' | 'off'
export function markOf(o: Pick<Occ, 'status' | 'upcoming' | 'routine'>): Mark {
  if (o.upcoming) return isOff(o) ? 'off' : 'todo'
  if (!o.status) return 'off'
  if (o.status === 'working') return 'live'
  if (FAILED.has(o.status)) return 'bad'
  if (WAITS.has(o.status)) return 'wait'
  if (OK.has(o.status)) return 'ok'
  return 'off'
}

// ---------- the list ----------

export type Need = { routine: Routine; occ: Occ; kind: 'failed' | 'waiting'; okSince: number }
export type Upcoming = { routine: Routine; next?: number; last?: Occ }
export type Sections = { needs: Need[]; next: Upcoming[]; off: Routine[] }

const DAY_MS = 86_400_000

// A one-off that already ran, with no other date still to come: off by itself, done rather than turned off.
// One with no date is done too: nothing says whether it was given another time after it ran.
export const finished = (r: Routine, now: number): boolean =>
  !r.enabled && !!r.schedule.once && !!r.lastAt && !r.trigger && (r.schedule.date === undefined || nextRun(r.schedule, now) === undefined)

// Whether it has the switch to turn it on: all but one that's done with its only date. With no date, its day comes again.
export const canTurnOn = (r: Routine, now: number): boolean => !finished(r, now) || r.schedule.date === undefined

// When it runs next: what the core keeps, or worked out from its clock; none for a trigger or while off.
export const nextOf = (r: Routine, now: number): number | undefined => (!r.enabled || r.trigger ? undefined : (r.nextAt ?? nextRun(r.schedule, now)))

// The list's sections, from the routines and the runs that happened (any order):
// - precisa de você: the last run waits on me (an approval, a question), or, for one that's on, a run
//   failed in the last day (even if later ones went fine: it says so). Waiting first, then the newest failure.
// - próximas: the rest that are on, by their next run; the ones that watch for something at the end.
// - desligadas: the ones that are off (a one-off that already ran too), by name.
export function listSections(routines: Routine[], runs: Occ[], now: number): Sections {
  const byRoutine = new Map<string, Occ[]>()
  for (const o of [...runs].filter((x) => !x.upcoming && x.routine).sort((a, b) => a.at - b.at)) {
    const list = byRoutine.get(o.routine!.id)
    if (list) list.push(o)
    else byRoutine.set(o.routine!.id, [o])
  }
  const needs: Need[] = []
  const next: Upcoming[] = []
  const off: Routine[] = []
  for (const r of routines) {
    const ran = byRoutine.get(r.id) ?? []
    const last = ran.at(-1)
    const failedAt = r.enabled ? ran.filter((o) => o.status && FAILED.has(o.status) && o.at > now - DAY_MS).at(-1) : undefined
    if (last?.status && WAITS.has(last.status)) needs.push({ routine: r, occ: last, kind: 'waiting', okSince: 0 })
    else if (failedAt) needs.push({ routine: r, occ: failedAt, kind: 'failed', okSince: ran.filter((o) => o.at > failedAt.at && o.status === 'done').length })
    else if (r.enabled) next.push({ routine: r, next: nextOf(r, now), last })
    else off.push(r)
  }
  needs.sort((a, b) => (a.kind === b.kind ? b.occ.at - a.occ.at : a.kind === 'waiting' ? -1 : 1))
  next.sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.routine.name.localeCompare(b.routine.name))
  off.sort((a, b) => a.name.localeCompare(b.name))
  return { needs, next, off }
}

export { firstLine } from '../../../shared/titles'

// ---------- words ----------

// Sunday first, seven separated by commas in each catalog.
const DAY_LONG = (): string[] => L('ui.routinesView.dayEveryNames').split(',')
const DAY_SHORT = (): string[] => L('ui.routinesView.dayShortNames').split(',')
const and = (list: string[]): string => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')}${L('ui.routinesView.and')}${list.at(-1)}`)

// "seg a sex", "todo dia", "segunda", "seg, qua e sex"
function daysWords(days: number[]): string {
  const d = [...new Set(days)].sort()
  if (d.length === 7) return L('ui.routinesView.everyDay')
  if (d.join() === '1,2,3,4,5') return L('ui.routinesView.monFri')
  if (d.join() === '0,6') return L('ui.routinesView.weekends')
  if (d.length === 1) return DAY_LONG()[d[0]!]!
  return and(d.map((x) => DAY_SHORT()[x]!))
}

// "9h", "9h30" in Portuguese; "9:00", "9:30" in English.
const hourWord = (t: string): string => {
  const [h, m] = t.split(':')
  return L('ui.routinesView.hM2', { h: Number(h), m })
}
const minutesOf = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

// Several times a day: "de hora em hora, 9h–17h", "de 2 em 2 horas, 10h–16h", or the times themselves.
function timesWords(times: string[]): string {
  const m = times.map(minutesOf)
  const step = (m[1] ?? 0) - (m[0] ?? 0)
  const even = m.length > 2 && step > 0 && m.every((x, i) => i === 0 || x - m[i - 1]! === step)
  const span = `${hourWord(times[0]!)}–${hourWord(times.at(-1)!)}`
  if (even && step === 60) return L('ui.routinesView.everyHourSpan', { span })
  if (even && step % 60 === 0) return L('ui.routinesView.everyStepHoursSpan', { step: step / 60, span })
  if (even) return L('ui.routinesView.everyStepMinSpan', { step, span })
  if (times.length > 4) return L('ui.routinesView.timescountTimesSpan', { timesCount: times.length, span })
  return and(times)
}

const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

// A schedule in a few words, for a row: "seg a sex, 08:30", "segunda, 09:00",
// "seg a sex, de hora em hora, 9h–17h", "todo dia 5, 09:00", "uma vez, 17 nov, 09:00".
export function scheduleWords(s: Schedule): string {
  if (s.date !== undefined && validDate(s.date)) {
    const day = new Date(dateAt(s.date, '12:00')).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }).replace(/\./g, '').replace(' de ', ' ')
    return L('ui.routinesView.onceDayTime', { day, time: s.time })
  }
  if (s.once) return s.days.length === 7 || s.days.length === 0 ? L('ui.routinesView.onceTime', { time: s.time }) : L('ui.routinesView.onceSort2Time', { sort: [...s.days].sort().map((d) => DAY_LONG()[d]).join(' ou '), time: s.time, sort2: [...s.days].sort().map((d) => DAY_SHORT()[d]).join(' or ') })
  const times = timesOf(s)
  const at = times.length > 1 ? timesWords(times) : s.time
  if (s.monthDay !== undefined) return L('ui.routinesView.monthlyOnTheOrdinalAt', { monthDay: s.monthDay, at, ordinal: ordinal(s.monthDay) })
  return s.days.length === 7 && times.length > 1 ? at : `${daysWords(s.days)}, ${at}`
}

// A routine with an address on the internet, by who calls it: "quando o GitHub chamar".
export function calledWords(o: Pick<HookOutside, 'check' | 'service'>): string {
  switch (o.check ?? o.service) {
    case 'github':
      return L('ui.routinesView.whenGithubCalls')
    case 'stripe':
      return L('ui.routinesView.whenStripeCalls')
    case 'linear':
      return L('ui.routinesView.whenLinearCalls')
    case 'bearer':
      return L('ui.routinesView.whenZapierN8nOrAScriptCalls')
    default:
      return L('ui.routinesView.whenAServiceCalls')
  }
}

// A routine that runs when its conversation goes quiet: "quando a conversa fica parada por 30 min".
export const quietWords = (minutes: number): string => L('ui.routinesView.whenQuietForMinutes', { minutes })

// A routine's schedule or what it watches, in a few words: also "quando chega um e-mail".
export function routineWords(r: Pick<Routine, 'schedule' | 'trigger'>, connectorName?: string, server = false): string {
  const t = r.trigger
  if (!t) return scheduleWords(r.schedule)
  if (t.kind === 'webhook') return t.outside ? calledWords(t.outside) : server ? L('ui.routinesView.whenCalledOnTheServer') : L('ui.routinesView.whenCalledOnThisComputer')
  if (t.kind === 'quiet') return quietWords(t.minutes)
  if (connectorName && /mail|outlook/i.test(connectorName)) return L('ui.routinesView.whenAnEmailArrives')
  return L('ui.routinesView.whenSomethingNewShowsUpIn', { connectorName, hasConnectorName: connectorName != null })
}

const clock = (at: number): string => {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const daysApart = (at: number, now: number): number => Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY_MS)
const weekday = (at: number): string => DAY_SHORT()[new Date(at).getDay()]!

// When it runs next, at the right of a row: "hoje, 14:00", "amanhã, 08:30", "qui, 15:00", "seg 23, 09:00".
export function nextWords(at: number, now: number): string {
  const n = daysApart(at, now)
  if (n === 0) return L('ui.routinesView.todayClock', { clock: clock(at) })
  if (n === 1) return L('ui.routinesView.tomorrowClock', { clock: clock(at) })
  if (n > 1 && n < 7) return `${weekday(at)}, ${clock(at)}`
  return `${weekday(at)} ${new Date(at).getDate()}, ${clock(at)}`
}

// When it failed: "falhou às 11:00", "falhou ontem às 11:00", "falhou qua às 11:00".
export function failedWords(at: number, now: number): string {
  const n = daysApart(at, now)
  if (n === 0) return L('ui.routinesView.failedAtClock', { clock: clock(at) })
  if (n === -1) return L('ui.routinesView.failedYesterdayAtClock', { clock: clock(at) })
  return L('ui.routinesView.failedWeekdayAtClock', { weekday: weekday(at), clock: clock(at) })
}

// What waits on me, in a few words.
export const waitWords = (status: RunStatus | undefined): string => (status === 'waiting_input' ? L('ui.routinesView.waitingForYourAnswer') : L('ui.routinesView.waitingForYourApproval'))

// ---------- the request, whole ----------

// How many lines a request takes in a box about `perLine` characters wide: each paragraph its own.
export const promptLines = (text: string, perLine: number): number => text.split('\n').reduce((n, p) => n + Math.max(1, Math.ceil(p.length / perLine)), 0)
// Whether a request is shown cut at `lines` with a "Ver tudo" to open it: only when it surely takes more.
// The estimate leans short (a wide `perLine`), so a request it calls short is never cut: it just shows whole.
export const promptIsLong = (text: string, lines: number, perLine: number): boolean => promptLines(text.trim(), perLine) > lines
