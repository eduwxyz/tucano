// The title of the week in Routines goes from its Monday to its Sunday, also when
// the clocks change and one of its days has 23 or 25 hours.
import { afterEach, describe, expect, it } from 'vitest'

import { shiftWeek, weekRange } from '../src/renderer/src/components/ui'
import { setLang } from '../src/shared/lang'

const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone

// The zone is named, not deleted: on Windows, Node keeps the last one when TZ goes away.
afterEach(() => {
  process.env['TZ'] = zone
  setLang('pt')
})

// `monday` is [year, month, day], with the month from 0, as Date takes it.
describe.each([
  {
    change: 'a Sunday of 23 hours',
    en: 'March 2 – 8',
    monday: [2026, 2, 2],
    pt: '2 a 8 de março',
    tz: 'America/New_York'
  },
  {
    change: 'a Sunday of 23 hours',
    en: 'March 23 – 29',
    monday: [2026, 2, 23],
    pt: '23 a 29 de março',
    tz: 'Europe/Lisbon'
  },
  {
    change: 'a Sunday that begins at 1:00',
    en: 'Aug 31 – Sep 6',
    monday: [2026, 7, 31],
    pt: '31 de ago a 6 de setembro',
    tz: 'America/Santiago'
  },
  {
    change: 'a Sunday of 23 hours, the 1st of a month',
    en: 'Sep 25 – Oct 1',
    monday: [2028, 8, 25],
    pt: '25 de set a 1 de outubro',
    tz: 'Australia/Sydney'
  },
  {
    change: 'a Sunday of 25 hours',
    en: 'Oct 26 – Nov 1',
    monday: [2026, 9, 26],
    pt: '26 de out a 1 de novembro',
    tz: 'America/New_York'
  },
  {
    change: 'a Saturday of 25 hours',
    en: 'Mar 30 – Apr 5',
    monday: [2026, 2, 30],
    pt: '30 de mar a 5 de abril',
    tz: 'America/Santiago'
  },
  {
    change: 'a Friday of 23 hours',
    en: 'April 20 – 26',
    monday: [2026, 3, 20],
    pt: '20 a 26 de abril',
    tz: 'Africa/Cairo'
  },
  {
    change: 'no change',
    en: 'March 2 – 8',
    monday: [2026, 2, 2],
    pt: '2 a 8 de março',
    tz: 'America/Sao_Paulo'
  }
] as const)('the week with $change, in $tz', ({ en, monday: [year, month, day], pt, tz }) => {
  it.each([
    ['en', en],
    ['pt', pt]
  ] as const)('goes from its Monday to its Sunday, in %s', (lang, title) => {
    process.env['TZ'] = tz
    setLang(lang)
    const monday = new Date(year, month, day).getTime()
    expect(weekRange(monday)).toBe(title)
    // The same week, reached with the arrows from the ones beside it.
    expect(weekRange(shiftWeek(new Date(year, month, day - 7).getTime(), 1))).toBe(title)
    expect(weekRange(shiftWeek(new Date(year, month, day + 7).getTime(), -1))).toBe(title)
  })
})
