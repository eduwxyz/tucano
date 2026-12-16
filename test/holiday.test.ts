// Christmas: the app dresses up on its own from December 1st to January 6th, each person can turn
// it off, and a short snow falls at a few moments, never so often that it gets in the way.
import { describe, expect, it } from 'vitest'
import { CLEARED_SNOW_EVERY_MS, dayKey, holidayOn, isChristmasDay, isHolidaySeason, shouldSnowForCleared, shouldSnowForDay } from '../src/shared/holiday'
import { settingsPatchError } from '../src/core/settings-patch'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { can } from '../src/core/policy-people'
import type { Settings } from '../src/shared/types'

const day = (m: number, d: number, y = 2026): Date => new Date(y, m - 1, d, 12)

describe('the season', () => {
  it('runs from December 1st through January 6th, every year', () => {
    expect(isHolidaySeason(day(11, 30))).toBe(false)
    expect(isHolidaySeason(day(12, 1))).toBe(true)
    expect(isHolidaySeason(day(12, 31))).toBe(true)
    expect(isHolidaySeason(day(1, 6, 2027))).toBe(true)
    expect(isHolidaySeason(day(1, 7, 2027))).toBe(false)
    expect(isHolidaySeason(day(7, 15))).toBe(false)
    expect(isHolidaySeason(day(12, 10, 2030))).toBe(true)
  })

  it('is on unless the person turned it off, and only in season', () => {
    expect(holidayOn(undefined, day(12, 5))).toBe(true)
    expect(holidayOn(true, day(12, 5))).toBe(true)
    expect(holidayOn(false, day(12, 5))).toBe(false)
    expect(holidayOn(undefined, day(2, 1))).toBe(false)
    expect(holidayOn(true, day(2, 1))).toBe(false)
  })

  it('snows all day only on Christmas Eve and Christmas Day', () => {
    expect(isChristmasDay(day(12, 23))).toBe(false)
    expect(isChristmasDay(day(12, 24))).toBe(true)
    expect(isChristmasDay(day(12, 25))).toBe(true)
    expect(isChristmasDay(day(12, 26))).toBe(false)
  })
})

describe('when a short snow falls', () => {
  it('the first time the app opens on a day, not again that day', () => {
    expect(shouldSnowForDay(null, day(12, 5))).toBe(true)
    expect(shouldSnowForDay(dayKey(day(12, 4)), day(12, 5))).toBe(true)
    expect(shouldSnowForDay(dayKey(day(12, 5)), day(12, 5))).toBe(false)
    expect(dayKey(day(1, 2, 2027))).toBe('2027-01-02')
  })

  it('when what waits on me goes down to nothing, at most once an hour', () => {
    const now = day(12, 5).getTime()
    expect(shouldSnowForCleared(2, 0, null, now)).toBe(true)
    expect(shouldSnowForCleared(1, 0, now - CLEARED_SNOW_EVERY_MS, now)).toBe(true)
    // Snowed for it a few minutes ago: not again yet.
    expect(shouldSnowForCleared(1, 0, now - 10 * 60 * 1000, now)).toBe(false)
    // Something left, or nothing was waiting to begin with.
    expect(shouldSnowForCleared(3, 1, null, now)).toBe(false)
    expect(shouldSnowForCleared(0, 0, null, now)).toBe(false)
    expect(shouldSnowForCleared(0, 2, null, now)).toBe(false)
  })
})

describe('the switch', () => {
  it('is a yes or no setting, and null puts it back to on', () => {
    expect(settingsPatchError({ holidayDecor: false })).toBeUndefined()
    expect(settingsPatchError({ holidayDecor: null })).toBeUndefined()
    expect(settingsPatchError({ holidayDecor: 'off' })).toBeDefined()
  })

  it("is each person's own: a member turning it off doesn't turn it off for anyone else", () => {
    const db = new Db(':memory:')
    const people = new People(db)
    const ana = db.owner()
    const r = people.join(people.createInvite(ana, { role: 'member' }).code, 'Bia')
    if (!('person' in r)) throw new Error(r.error)
    const bia = r.person
    expect(can(bia, { kind: 'settings', keys: ['holidayDecor'] })).toBe(true)
    const base = { workspaceName: 'Ana', theme: 'light', language: 'pt', holidayDecor: false } as Settings
    // The owner turned it off on their desktop: Bia still has it.
    expect(people.settingsFor(bia, base).holidayDecor).toBeUndefined()
    expect(people.takePrefs(bia, { holidayDecor: false })).toEqual({})
    expect(people.settingsFor(bia, { ...base, holidayDecor: true }).holidayDecor).toBe(false)
  })
})
