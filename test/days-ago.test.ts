// "3 days ago" counts days of the calendar, also in the week when the clocks change and one of its days has 23 or 25 hours.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ago } from '../src/renderer/src/components/ui'
import { setLang } from '../src/shared/lang'

const HOUR = 3_600_000
const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone

beforeEach(() => setLang('en'))
// Named, not deleted: on Windows, Node keeps the last zone when TZ goes away.
afterEach(() => void (process.env['TZ'] = zone))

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
})
