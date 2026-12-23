import { expect, it } from 'vitest'
import { MemoryRoom } from '../src/core/memory-room'

it('opens little by little, waits when memory is short, and goes on when it frees up', () => {
  let free = 6000, now = 0
  const room = new MemoryRoom(1000, () => free, () => now)
  const open = (active: number): number => { let n = 0; while (n < 1000 && room.ok(active + n)) { room.took(); n++ } return n }
  expect(open(0)).toBe(14) // (6000 - 1000) / 350: the burst doesn't take it all
  free = 1200; now = 20_000
  expect(open(14)).toBe(0)
  expect(open(0)).toBe(1) // with nothing running one always goes
  free = 6000; now = 40_000
  expect(open(3)).toBe(14)
})
it('unset, or without a reading, it never holds a reply back', () => {
  expect(new MemoryRoom(0, () => 1).ok(50)).toBe(true)
  expect(new MemoryRoom(1000, () => undefined).ok(50)).toBe(true)
})
