// The Rotinas tab's pure side (src/renderer/src/components/leve/routine-tracks.ts): the family a routine
// belongs to, the week's days, the runs there were and which of them failed, today by the hour, a day's
// cell, and the words for when a family runs.
import { beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Message, Routine, Run as Reply } from '../src/shared/types'
import { stoppedWords } from '../src/renderer/src/components/leve/leve-data'
import { addDays, cadence, cellFace, dayIndex, daysWords, familyName, hoursOf, mondayOf, pastRuns, tally, type Family, type Run } from '../src/renderer/src/components/leve/routine-tracks'

beforeAll(() => setLang('pt'))

// Wednesday 25 November 2026, 15:00; its week starts on Monday the 23rd.
const NOW = new Date(2026, 10, 25, 15, 0).getTime()
const MONDAY = new Date(2026, 10, 23).getTime()
const at = (d: number, h: number, min = 0): number => new Date(2026, 10, d, h, min).getTime()
const weekday = (i: number): string => ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'][i]!

const routine = (id: string, name: string, extra: Partial<Routine> = {}): Routine => ({ id, name, agentId: 'clara', conversationId: 'c1', prompt: 'Faça a ronda', schedule: { days: [1, 2, 3, 4, 5], time: '12:00' }, enabled: true, createdAt: 0, ...extra })
const posted = (id: string, routineId: string, when: number, scheduledAt?: number): Message => ({ id, conversationId: 'c1', author: { kind: 'routine', id: routineId }, text: 'Rodada', at: when, ...(scheduledAt === undefined ? {} : { routine: { name: 'Ronda', scheduledAt, late: scheduledAt !== when } }) })
const answer = (id: string, ask: string, status: Reply['status'], extra: Partial<Reply> = {}, when = at(25, 9, 5)): Message => ({ id, conversationId: 'c2', author: { kind: 'agent', id: 'clara' }, text: '', at: when, run: { status, steps: [], routineAsk: ask, ...extra } })
const runOf = (r: Routine, when: number, extra: Partial<Run> = {}): Run => ({ routine: r, at: when, past: when < NOW, day: dayIndex(MONDAY, when), ...extra })
const family = (routines: Routine[], runs: Run[] = []): Family => ({ key: `clara/${routines[0]!.name}`, name: routines[0]!.name, routines, runs })

describe('familyName', () => {
  it('drops the time of day from a name', () => {
    expect(familyName('Ronda WhatsApp 09:30')).toBe('Ronda WhatsApp')
    expect(familyName('09:00 · Ronda')).toBe('Ronda')
    expect(familyName('Resumo às 9h')).toBe('Resumo')
    expect(familyName('Resumo às 18h')).toBe('Resumo')
    expect(familyName('Fechamento 18h30')).toBe('Fechamento')
    expect(familyName('Daily at 9:00')).toBe('Daily')
  })

  it('drops a bare hour at the start or the end of the name', () => {
    expect(familyName('Ronda 9h')).toBe('Ronda')
    expect(familyName('9h Ronda')).toBe('Ronda')
  })

  it('keeps numbers that are not a time of day', () => {
    expect(familyName('Relatório 2024')).toBe('Relatório 2024')
    expect(familyName('Top 10 clientes')).toBe('Top 10 clientes')
    expect(familyName('5S da semana')).toBe('5S da semana')
  })

  it('keeps "24h": it is a length of time, not an hour', () => {
    expect(familyName('Backup 24h')).toBe('Backup 24h')
    expect(familyName('Plantão 24h')).toBe('Plantão 24h')
    expect(familyName('24h Plantão')).toBe('24h Plantão')
  })

  it('keeps a bare hour in the middle of a name and never leaves the name empty', () => {
    expect(familyName('Ronda 9h do time')).toBe('Ronda 9h do time')
    expect(familyName('09:30')).toBe('09:30')
  })

  it('puts "Ronda 09:00" and "Ronda 09:30" in one family', () => {
    expect(familyName('Ronda 09:00')).toBe(familyName('Ronda 09:30'))
  })
})

describe('the week by the calendar', () => {
  it('finds the Monday of a week, and of the ones around it', () => {
    expect(mondayOf(NOW, 0)).toBe(MONDAY)
    expect(mondayOf(NOW, 1)).toBe(new Date(2026, 10, 30).getTime())
    expect(mondayOf(NOW, -1)).toBe(new Date(2026, 10, 16).getTime())
  })

  it('keeps a Monday midnight on its own week and a Sunday night on the week before the next', () => {
    expect(mondayOf(MONDAY, 0)).toBe(MONDAY)
    expect(mondayOf(at(29, 23, 59), 0)).toBe(MONDAY)
    expect(mondayOf(at(30, 0, 1), 0)).toBe(new Date(2026, 10, 30).getTime())
  })

  it('adds days by the calendar, across a month', () => {
    expect(addDays(MONDAY, 1)).toBe(new Date(2026, 10, 24).getTime())
    expect(addDays(MONDAY, 7)).toBe(new Date(2026, 10, 30).getTime())
    expect(addDays(MONDAY, 10)).toBe(new Date(2026, 11, 3).getTime())
    expect(addDays(MONDAY, -1)).toBe(new Date(2026, 10, 22).getTime())
  })

  it('says which day of the week a time falls on, 0 Monday to 6 Sunday', () => {
    expect(dayIndex(MONDAY, NOW)).toBe(2)
    expect(dayIndex(MONDAY, at(23, 9))).toBe(0)
    expect(dayIndex(MONDAY, at(29, 18))).toBe(6)
  })

  it('puts a run just after midnight and one just before on their own days', () => {
    expect(dayIndex(MONDAY, at(24, 0, 1))).toBe(1)
    expect(dayIndex(MONDAY, at(23, 23, 59))).toBe(0)
    expect(dayIndex(MONDAY, at(29, 23, 59))).toBe(6)
  })

  it('puts a time in the next or the previous week outside 0 to 6', () => {
    expect(dayIndex(MONDAY, at(30, 0, 1))).toBe(7)
    expect(dayIndex(MONDAY, at(22, 23, 59))).toBe(-1)
  })

  it('moves a week back or forward with the shift', () => {
    expect(dayIndex(mondayOf(NOW, 1), at(30, 9))).toBe(0)
    expect(dayIndex(mondayOf(NOW, -1), at(20, 9))).toBe(4)
  })
})

describe('pastRuns', () => {
  const ronda = routine('r1', 'Ronda 12:00')
  const dayOf = (when: number): number => dayIndex(MONDAY, when)
  const week = (messages: Message[], routines = [ronda]): Run[] => pastRuns(messages, routines, MONDAY, addDays(MONDAY, 7), dayOf)

  it('makes a run of each message a routine posted, at the time it was posted', () => {
    const runs = week([posted('m1', 'r1', at(24, 12, 0))])
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ at: at(24, 12, 0), past: true, day: 1 })
    expect(runs[0]!.routine).toBe(ronda)
    expect(runs[0]!.failed).toBeUndefined()
  })

  it('keeps a run that ran late in the hour it was set for', () => {
    const runs = week([posted('m1', 'r1', at(24, 13, 16), at(24, 12, 0))])
    expect(runs[0]!.at).toBe(at(24, 12, 0))
  })

  it('leaves out what is before the range, and what is at or after its end', () => {
    const runs = week([posted('before', 'r1', at(22, 23, 59)), posted('start', 'r1', MONDAY), posted('end', 'r1', at(30, 0, 0)), posted('after', 'r1', at(30, 9))])
    expect(runs.map((r) => r.at)).toEqual([MONDAY])
  })

  it('puts a run on the week of the time it was set for, even when it came a few minutes after', () => {
    const runs = week([posted('m1', 'r1', at(29, 23, 50), at(30, 0, 5))])
    expect(runs).toEqual([])
  })

  it('marks a run failed when the reply that answers it failed, and carries the reply to open it', () => {
    const reply = answer('a1', 'm1', 'failed', { error: 'O WhatsApp pediu para entrar de novo.' })
    const [run] = week([posted('m1', 'r1', at(25, 9)), reply])
    expect(run).toMatchObject({ failed: true, reply: { id: 'a1', conversationId: 'c2', why: 'O WhatsApp pediu para entrar de novo.' } })
  })

  it('gives the status’s own words as the reason when the reply has none', () => {
    const [run] = week([posted('m1', 'r1', at(25, 9)), answer('a1', 'm1', 'failed')])
    expect(run!.failed).toBe(true)
    expect(run!.reply).toEqual({ id: 'a1', conversationId: 'c2', why: stoppedWords('failed') })
  })

  it('lets the latest reply decide: a run that failed and was then answered well is done', () => {
    const runs = week([posted('m1', 'r1', at(25, 9)), answer('a1', 'm1', 'failed', {}, at(25, 9, 10)), answer('a2', 'm1', 'done', {}, at(25, 9, 20))])
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ past: true })
    expect(runs[0]!.failed).toBeUndefined()
    expect(runs[0]!.reply).toBeUndefined()
  })

  it('marks a run failed when a later reply failed, after one that went well', () => {
    const [run] = week([posted('m1', 'r1', at(25, 9)), answer('a1', 'm1', 'done', {}, at(25, 9, 10)), answer('a2', 'm1', 'failed', {}, at(25, 9, 20))])
    expect(run).toMatchObject({ failed: true, reply: { id: 'a2', conversationId: 'c2' } })
  })

  it('counts a run that hit its limit or was interrupted as failed, with its reason', () => {
    const [limit] = week([posted('m1', 'r1', at(25, 9)), answer('a1', 'm1', 'limit_reached')])
    expect(limit).toMatchObject({ failed: true, reply: { id: 'a1', why: stoppedWords('limit_reached') } })
    const [cut] = week([posted('m1', 'r1', at(25, 9)), answer('a1', 'm1', 'interrupted', { error: 'Fechou o app.' })])
    expect(cut).toMatchObject({ failed: true, reply: { id: 'a1', why: 'Fechou o app.' } })
  })

  it('leaves a run whose latest reply is still working to come, and not failed', () => {
    const [run] = week([posted('m1', 'r1', at(25, 9)), answer('a1', 'm1', 'failed', {}, at(25, 9, 10)), answer('a2', 'm1', 'working', {}, at(25, 9, 20))])
    expect(run!.past).toBe(false)
    expect(run!.failed).toBeUndefined()
  })

  it('does not mark a run failed for another run’s failure, or for a reply that went well', () => {
    const runs = week([posted('m1', 'r1', at(25, 9)), posted('m2', 'r1', at(25, 10)), answer('a2', 'm2', 'failed'), answer('a1', 'm1', 'done')])
    expect(runs.find((r) => r.at === at(25, 9))!.failed).toBeUndefined()
    expect(runs.find((r) => r.at === at(25, 10))!.failed).toBe(true)
  })

  it('skips a message whose routine no longer exists, and anything a routine did not post', () => {
    const person: Message = { id: 'p', conversationId: 'c1', author: { kind: 'person', id: 'ana' }, text: 'oi', at: at(25, 9) }
    expect(week([posted('m1', 'gone', at(25, 9)), person])).toEqual([])
  })
})

describe('tally', () => {
  it('adds done, to come and failed up to the number of runs', () => {
    const r = routine('r1', 'Ronda')
    const runs = [runOf(r, at(25, 9)), runOf(r, at(25, 10)), runOf(r, at(25, 11), { failed: true }), runOf(r, at(25, 16)), runOf(r, at(25, 17))]
    const t = tally(runs)
    expect(t).toEqual({ n: 5, done: 2, later: 2, failed: 1 })
    expect(t.done + t.later + t.failed).toBe(t.n)
  })

  it('is all zeros with no runs', () => {
    expect(tally([])).toEqual({ n: 0, done: 0, later: 0, failed: 0 })
  })
})

describe('hoursOf', () => {
  const r1 = routine('r1', 'Ronda 09:00')
  const r2 = routine('r2', 'Ronda 09:30')
  const other = routine('r3', 'Ronda 09:00', { agentId: 'bia' })
  const resumo = routine('r4', 'Resumo')

  it('joins runs in the same hour by the same colleague and family into one chip with their count', () => {
    const rows = hoursOf([runOf(r1, at(25, 9, 0)), runOf(r2, at(25, 9, 30))])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ hour: 9, later: false })
    expect(rows[0]!.chips).toHaveLength(1)
    expect(rows[0]!.chips[0]).toMatchObject({ agentId: 'clara', name: 'Ronda', state: 'done' })
    expect(rows[0]!.chips[0]!.runs).toHaveLength(2)
  })

  it('keeps another colleague’s routine, or another family, as its own chip', () => {
    const rows = hoursOf([runOf(r1, at(25, 9, 0)), runOf(other, at(25, 9, 10)), runOf(resumo, at(25, 9, 20))])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.chips.map((c) => `${c.agentId}/${c.name}`)).toEqual(['clara/Ronda', 'bia/Ronda', 'clara/Resumo'])
  })

  it('splits an hour that is on both sides of now into two rows, what ran first', () => {
    const rows = hoursOf([runOf(r1, at(25, 15, 45)), runOf(r1, at(25, 15, 0), { past: true })])
    expect(rows.map((r) => [r.hour, r.later])).toEqual([
      [15, false],
      [15, true]
    ])
    expect(rows[0]!.chips[0]!.state).toBe('done')
    expect(rows[1]!.chips[0]!.state).toBe('later')
  })

  it('gives a failed run its own chip, beside the ones that went well', () => {
    const rows = hoursOf([runOf(r1, at(25, 9, 0)), runOf(r2, at(25, 9, 30), { failed: true })])
    expect(rows[0]!.chips.map((c) => c.state)).toEqual(['done', 'failed'])
    expect(rows[0]!.chips.map((c) => c.runs.length)).toEqual([1, 1])
  })

  it('comes in time order whatever order the runs came in', () => {
    const rows = hoursOf([runOf(r1, at(25, 11)), runOf(r1, at(25, 9)), runOf(r1, at(25, 10))])
    expect(rows.map((r) => r.hour)).toEqual([9, 10, 11])
  })

  it('is empty with no runs', () => {
    expect(hoursOf([])).toEqual([])
  })
})

describe('cellFace', () => {
  const r = routine('r1', 'Ronda')
  const done = (h: number, min = 0): Run => runOf(r, at(25, h, min), { past: true })
  const later = (h: number, min = 0): Run => runOf(r, at(25, h, min), { past: false })
  const failed = (h: number, min = 0): Run => runOf(r, at(25, h, min), { past: true, failed: true })

  it('says nothing for a day with no runs', () => {
    expect(cellFace([])).toEqual({ text: '', kind: 'none', fill: 0, failed: false })
  })

  it('says how many are still to come, or the time when it is one', () => {
    expect(cellFace([later(16), later(17), later(18)])).toEqual({ text: '3', kind: 'later', fill: 0, failed: false })
    expect(cellFace([later(17, 30)])).toEqual({ text: '17:30', kind: 'later', fill: 0, failed: false })
  })

  it('says how many ran when all did, or a check when it is one', () => {
    expect(cellFace([done(9), done(10), done(11)])).toEqual({ text: '3', kind: 'done', fill: 1, failed: false })
    expect(cellFace([done(9)])).toEqual({ text: '✓', kind: 'done', fill: 1, failed: false })
  })

  it('says done out of how many, with the fraction, while the day is under way', () => {
    expect(cellFace([done(9), done(10), later(16), later(17)])).toEqual({ text: '2/4', kind: 'partial', fill: 0.5, failed: false })
  })

  it('flags a failure among several runs', () => {
    expect(cellFace([done(9), failed(10), later(16), done(11)])).toEqual({ text: '2/4', kind: 'partial', fill: 0.5, failed: true })
  })

  it('says the time of a single run that failed, not 0/1', () => {
    expect(cellFace([failed(9, 5)])).toEqual({ text: '09:05', kind: 'partial', fill: 0, failed: true })
  })

  it('says 0/2 when two runs failed', () => {
    expect(cellFace([failed(9), failed(10)])).toMatchObject({ text: '0/2', kind: 'partial', fill: 0, failed: true })
  })
})

describe('daysWords', () => {
  it('says every day', () => {
    expect(daysWords([0, 1, 2, 3, 4, 5, 6], weekday)).toBe('todo dia')
  })

  it('says Monday to Friday as a range', () => {
    expect(daysWords([0, 1, 2, 3, 4], weekday)).toBe('de segunda a sexta')
  })

  it('says a single day', () => {
    expect(daysWords([2], weekday)).toBe('toda quarta')
  })

  it('lists scattered days, in order and once each', () => {
    expect(daysWords([4, 0, 4, 2], weekday)).toBe('segunda, quarta e sexta')
  })

  it('lists two days that follow each other instead of making a range', () => {
    expect(daysWords([0, 1], weekday)).toBe('segunda e terça')
  })

  it('says nothing for no days', () => {
    expect(daysWords([], weekday)).toBe('')
  })
})

describe('cadence: when a family runs, from its schedules', () => {
  it('uses the app’s own words for a family of one routine', () => {
    expect(cadence(family([routine('r1', 'Resumo')]), weekday)).toBe('seg a sex, 12:00')
  })

  it('is not moved by when the runs happened: a manual run at another time changes nothing', () => {
    const r = routine('r1', 'Resumo')
    const manual = runOf(r, at(24, 13, 16))
    expect(cadence(family([r], [manual, runOf(r, at(25, 0, 21))]), weekday)).toBe('seg a sex, 12:00')
  })

  it('says one time for routines that all run at the same time', () => {
    const a = routine('r1', 'Ronda 09:00', { schedule: { days: [1, 3], time: '09:00' } })
    const b = routine('r2', 'Ronda 09:00', { schedule: { days: [5], time: '09:00' } })
    expect(cadence(family([a, b]), weekday)).toBe('às 09:00, segunda, quarta e sexta')
  })

  it('says how many times a day, from the first to the last, for routines at different times', () => {
    const a = routine('r1', 'Ronda 09:00', { schedule: { days: [1, 2, 3, 4, 5], time: '09:00' } })
    const b = routine('r2', 'Ronda 15:00', { schedule: { days: [1, 2, 3, 4, 5], time: '15:00' } })
    expect(cadence(family([b, a]), weekday)).toBe('2 vezes por dia, das 09:00 às 15:00, de segunda a sexta')
  })

  it('counts the times of a routine that has several, once each, with the days of all of them', () => {
    const a = routine('r1', 'Ronda', { schedule: { days: [1, 2], time: '09:00', times: ['09:00', '12:00', '18:00'] } })
    const b = routine('r2', 'Ronda', { schedule: { days: [3, 4, 5], time: '12:00' } })
    expect(cadence(family([a, b]), weekday)).toBe('3 vezes por dia, das 09:00 às 18:00, de segunda a sexta')
  })

  it('leaves a paused routine out of the times and the days', () => {
    const a = routine('r1', 'Ronda 09:00', { schedule: { days: [1], time: '09:00' } })
    const b = routine('r2', 'Ronda 15:00', { schedule: { days: [2], time: '15:00' } })
    const off = routine('r3', 'Ronda 22:00', { schedule: { days: [3], time: '22:00' }, enabled: false })
    expect(cadence(family([a, b, off]), weekday)).toBe('2 vezes por dia, das 09:00 às 15:00, segunda e terça')
  })

  it('says a family where every routine is paused by its first routine’s words', () => {
    const a = routine('r1', 'Ronda 09:00', { schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }, enabled: false })
    const b = routine('r2', 'Ronda 15:00', { enabled: false })
    expect(cadence(family([a, b]), weekday)).toBe('seg a sex, 09:00')
  })

  it('says a routine set for a date, for once or for a day of the month in the app’s own words', () => {
    expect(cadence(family([routine('r1', 'Lembrete', { schedule: { days: [2], time: '09:00', date: '2026-12-02' } })]), weekday)).toMatch(/^uma vez, .*, 09:00$/)
    expect(cadence(family([routine('r1', 'Lembrete', { schedule: { days: [1], time: '09:00', once: true } })]), weekday)).toMatch(/^uma vez, /)
    expect(cadence(family([routine('r1', 'Fechamento', { schedule: { days: [], time: '09:00', monthDay: 5 } })]), weekday)).toBe('todo dia 5, 09:00')
  })

  it('says a family with a once-only routine by that routine, not by a mix', () => {
    const weekly = routine('r1', 'Lembrete 09:00', { schedule: { days: [1], time: '09:00' } })
    const once = routine('r2', 'Lembrete 15:00', { schedule: { days: [2], time: '15:00', once: true } })
    expect(cadence(family([weekly, once]), weekday)).toBe('segunda, 09:00')
  })

  it('says a routine that runs when something arrives, not a time', () => {
    const watch = routine('r1', 'Caixa de entrada', { trigger: { kind: 'webhook', token: 't' } })
    expect(cadence(family([watch]), weekday)).toBe('quando algo chega')
  })
})
