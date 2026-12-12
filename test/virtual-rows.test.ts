import { expect, it } from 'vitest'
import { rowRange } from '../src/renderer/src/virtual-rows'

it('bounds the DOM in either direction while keeping a focus target and the tail reachable', () => {
  expect(rowRange(10000, 9984, -1)).toEqual({ from: 9984, to: 10000 })
  for (const center of [0, 10, 300, 9940, 9999]) {
    const { from, to } = rowRange(10000, 0, center)
    expect(to - from).toBe(48)
    expect(from).toBeLessThanOrEqual(center)
    expect(to).toBeGreaterThan(center)
  }
  expect(rowRange(10000, 0, -1).to).toBe(10000)
})
