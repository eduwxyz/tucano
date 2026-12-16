import { expect, test } from 'vitest'
import { holidayOn } from '../Holiday'

test('Christmas follows the local date and respects the personal switch', () => {
  expect(holidayOn(new Date(2026, 10, 30))).toBe(false)
  expect(holidayOn(new Date(2026, 11, 1))).toBe(true)
  expect(holidayOn(new Date(2026, 11, 25), false)).toBe(false)
  expect(holidayOn(new Date(2027, 0, 6))).toBe(true)
  expect(holidayOn(new Date(2027, 0, 7))).toBe(false)
})
