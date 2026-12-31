// "3 days ago" counts days of the calendar, also in the week when the clocks change and one of its days has 23 or 25 hours.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ago as agoInLeve, dayStart, dayTitle, shortAgo } from '../src/renderer/src/components/leve/leve-data'
import { dayWord } from '../src/renderer/src/components/leve/Done'
import { when } from '../src/renderer/src/components/leve/Routine'
import { untilWords, whenWords } from '../src/renderer/src/components/leve/team/home-data'
import { when as whenInRoutines } from '../src/renderer/src/components/Routines'
import { ago } from '../src/renderer/src/components/ui'
import { setLang } from '../src/shared/lang'

const HOUR = 3_600_000
const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone

beforeEach(() => setLang('en'))
// Named, not deleted: on Windows, Node keeps the last zone when TZ goes away.
afterEach(() => {
  process.env['TZ'] = zone
  vi.useRealTimers()
})

describe.each([
  { change: [2, 8], hours: 23, tz: 'America/New_York' },
  { change: [2, 29], hours: 23, tz: 'Europe/Lisbon' },
  { change: [9, 25], hours: 25, tz: 'Europe/Lisbon' },
  { change: [10, 1], hours: 25, tz: 'America/New_York' }
] as const)('after a day of $hours hours in $tz', ({ change: [month, date], hours, tz }) => {
  const at = (day: number, hour = 0, minute = 0): number => new Date(2026, month, date + day, hour, minute).getTime()

  it.each([[0, 1], [12, 0], [23, 59]])('counts days of the calendar at %i:%i', (hour, minute) => {
    process.env['TZ'] = tz
    // Without the change of the clocks, the rest would prove nothing.
    expect((at(1) - at(0)) / HOUR).toBe(hours)

    for (const today of [1, 2, 3, 4, 5, 6, 7]) {
      const said = [2, 3, 4, 5, 6, 7].map((days) => ago(at(today - days, hour, minute), at(today, hour, minute)))
      expect(said).toEqual(['2 days ago', '3 days ago', '4 days ago', '5 days ago', '6 days ago', '1 week ago'])
    }
  })

  it('says yesterday only of the day before', () => {
    process.env['TZ'] = tz
    expect((at(1) - at(0)) / HOUR).toBe(hours)

    expect(ago(at(0, 12), at(1, 12))).toBe('yesterday')
    expect(ago(at(-1, 12), at(1, 12))).toBe('2 days ago')
  })

  it.each([[0, 30], [23, 30]])('says them of a routine at %i:%i on that day', (hour, minute) => {
    process.env['TZ'] = tz
    expect((at(1) - at(0)) / HOUR).toBe(hours)

    for (const today of [-1, 0, 1]) {
      vi.useFakeTimers({ now: at(today, hour, minute) })
      expect(whenInRoutines(at(today - 1, 9))).toMatch(/^yesterday/i)
      expect(whenInRoutines(at(today + 1, 9))).toMatch(/^tomorrow/i)
      expect(whenInRoutines(at(today, 9))).toMatch(/^today/i)
      expect(whenInRoutines(at(today + 2, 9))).not.toMatch(/today|tomorrow/i)
    }
  })

  // Leve says the hour too, and has a wording of its own in each place.
  it.each([-1, 0, 1, 2])('says yesterday and tomorrow in Leve, %i days on', (day) => {
    process.env['TZ'] = tz
    expect((at(1) - at(0)) / HOUR).toBe(hours)
    const now = at(day, 9)

    for (const say of [agoInLeve, whenWords, when, (t: number) => dayTitle(dayStart(t), now), shortAgo]) {
      expect(say(at(day - 1, 9), now)).toMatch(/^yesterday/i)
      expect(say(at(day - 2, 9), now)).not.toMatch(/yesterday/i)
    }
    for (const say of [whenWords, when, untilWords, dayWord]) {
      expect(say(at(day + 1, 9), now)).toMatch(/^tomorrow/i)
      expect(say(at(day + 2, 9), now)).not.toMatch(/tomorrow/i)
    }
  })
})

// Hours go on until the day is over: what happened today is never yesterday, however early it was.
describe.each([
  { day: [2026, 10, 16], hours: 24, tz: 'America/Sao_Paulo' },
  { day: [2026, 9, 25], hours: 25, tz: 'Europe/Lisbon' },
  { day: [2026, 10, 1], hours: 25, tz: 'America/New_York' }
] as const)('on a day of $hours hours in $tz', ({ day: [year, month, date], hours, tz }) => {
  const at = (day: number, hour: number, minute: number): number => new Date(year, month, date + day, hour, minute).getTime()

  it('never says yesterday of what happened today', () => {
    process.env['TZ'] = tz
    expect((at(1, 0, 0) - at(0, 0, 0)) / HOUR).toBe(hours)

    for (const minute of [0, 1, 10, 20, 29, 30, 59]) {
      for (const now of [at(0, 23, 29), at(0, 23, 30), at(0, 23, 40), at(0, 23, 59)]) {
        const then = at(0, 0, minute)
        expect(ago(then, now)).toBe(`${Math.round(Math.round((now - then) / 60_000) / 60)} h ago`)
      }
    }
  })

  it('goes on as it was the day after', () => {
    process.env['TZ'] = tz
    expect(ago(at(0, 23, 50), at(1, 0, 20))).toBe('30 min ago')
    expect(ago(at(0, 12, 0), at(1, 9, 0))).toBe('21 h ago')
    expect(ago(at(0, 0, 1), at(1, 0, 1))).toBe('yesterday')
    expect(ago(at(0, 0, 1), at(1, 23, 59))).toBe('yesterday')
    expect(ago(at(0, 23, 59), at(2, 0, 0))).toBe('2 days ago')
  })
})
