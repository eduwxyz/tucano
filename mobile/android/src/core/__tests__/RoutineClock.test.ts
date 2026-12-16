import { describe, expect, test } from 'vitest'
import { RoutineClock } from '../RoutineClock'

/** A routine's time, between the server's clock and the phone's. */
describe('RoutineClockTests', () => {
  // 2026-11-09 12:00 UTC, a Monday
  const noonUTC = 1_794_225_600_000

  test("the server's offset, read from a routine's next run", () => {
    expect(RoutineClock.serverOffset('12:00', noonUTC)).toBe(0) // a server on UTC
    expect(RoutineClock.serverOffset('09:00', noonUTC)).toBe(-180) // São Paulo
    expect(RoutineClock.serverOffset('21:00', noonUTC)).toBe(540) // Tokyo
    expect(RoutineClock.serverOffset('17:30', noonUTC)).toBe(330) // India
    expect(RoutineClock.serverOffset('04:00', noonUTC)).toBe(-480) // Los Angeles
    expect(RoutineClock.serverOffset('01:00', noonUTC)).toBe(780) // New Zealand in summer
    expect(RoutineClock.serverOffset('9:00', noonUTC)).toBe(-180)
    expect(RoutineClock.serverOffset('25:00', noonUTC)).toBeNull()
    expect(RoutineClock.serverOffset('12:00', 0)).toBeNull()
  })

  test('a time moved to another clock, with its days when it crosses midnight', () => {
    // 9:00 in São Paulo, weekdays, onto a UTC server: 12:00, the same days
    const utc = RoutineClock.shift(new Set([1, 2, 3, 4, 5]), 9 * 60, 180)
    expect(utc).toEqual(new RoutineClock.Shifted(new Set([1, 2, 3, 4, 5]), 12 * 60))
    // 22:30 in São Paulo onto UTC: 01:30 the next day, Saturday wraps to Sunday
    const late = RoutineClock.shift(new Set([5, 6]), 22 * 60 + 30, 180)
    expect(late).toEqual(new RoutineClock.Shifted(new Set([6, 0]), 90))
    // and back: 01:30 Saturday and Sunday on UTC is 22:30 Friday and Saturday in São Paulo
    const back = RoutineClock.shift(late.days, late.minutes, -180)
    expect(back).toEqual(new RoutineClock.Shifted(new Set([5, 6]), 22 * 60 + 30))
    // nothing to move
    expect(RoutineClock.shift(new Set([0, 3]), 600, 0)).toEqual(new RoutineClock.Shifted(new Set([0, 3]), 600))
  })

  test('times as the server writes them', () => {
    expect(RoutineClock.time(0)).toBe('00:00')
    expect(RoutineClock.time(9 * 60 + 5)).toBe('09:05')
    expect(RoutineClock.minutes('23:59')).toBe(1439)
  })
})
