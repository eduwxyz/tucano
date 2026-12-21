import { describe, expect, it } from 'vitest'
import { freesUpAt, outUntil, planWindowsOf } from '../src/shared/plan-reset'
import type { Settings } from '../src/shared/types'

const w = (utilization: number, resetsAt: number, minutes = 300) => ({ minutes, utilization, resetsAt })

describe('when a plan that ran out is back', () => {
  it('is the latest reset among windows at 100% on a login', () => {
    expect(freesUpAt({ windows: [w(1, 500), w(1, 9000, 10_080)], at: 0 }, 100)).toBe(9000)
    expect(freesUpAt({ windows: [w(1, 500), w(0.4, 9000, 10_080)], at: 0 }, 100)).toBe(500)
  })

  it('does not sit out a week on a window only nearly full: the earliest reset, tried then', () => {
    expect(freesUpAt({ windows: [w(1, 500), w(0.99, 9000, 10_080)], at: 0 }, 100)).toBe(500)
    expect(freesUpAt({ windows: [w(0.98, 500), w(0.99, 9000, 10_080)], at: 0 }, 100)).toBe(500)
    expect(freesUpAt({ windows: [w(0.4, 500), w(0.99, 9000, 10_080)], at: 0 }, 100)).toBe(9000)
  })

  it('with windows at 100% and nearly full mixed, waits on the ones at 100% only', () => {
    const mixed = { windows: [w(1, 500), w(0.99, 9000, 10_080), w(1, 700, 60)], at: 0 }
    expect(freesUpAt(mixed, 100)).toBe(700)
    expect(freesUpAt({ windows: [w(0.99, 500), w(1, 9000, 10_080)], at: 0 }, 100)).toBe(9000)
  })

  it('checked ahead, is out only on windows at 100%: nearly full ones may still take a reply', () => {
    expect(outUntil({ windows: [w(0.5, 500), w(0.99, 9000, 10_080)], at: 0 }, 100)).toBeUndefined()
    expect(outUntil({ windows: [w(0.98, 500), w(0.99, 9000, 10_080)], at: 0 }, 100)).toBeUndefined()
    expect(outUntil({ windows: [w(1, 500), w(0.99, 9000, 10_080)], at: 0 }, 100)).toBe(500)
    expect(outUntil({ windows: [w(0.99, 500), w(1, 9000, 10_080)], at: 0 }, 100)).toBe(9000)
    expect(outUntil({ windows: [w(1, 500), w(1, 9000, 10_080)], at: 0 }, 100)).toBe(9000)
    expect(outUntil({ windows: [w(1, 50)], at: 0 }, 100)).toBeUndefined()
    expect(outUntil(undefined, 100)).toBeUndefined()
  })

  it('is unknown when no window is full, or the full one already reset', () => {
    expect(freesUpAt({ windows: [w(0.7, 500)], at: 0 }, 100)).toBeUndefined()
    expect(freesUpAt({ windows: [w(1, 50)], at: 0 }, 100)).toBeUndefined()
    expect(freesUpAt(undefined, 100)).toBeUndefined()
  })

  it("reads an added login's windows by its id, and the usual login's by harness", () => {
    const s = { quota: { fiveHour: { utilization: 1, resetsAt: 7 }, at: 0 }, codexQuota: { windows: [w(1, 8)], at: 0 }, accountQuotas: { a: { windows: [w(1, 9)], at: 0 } } } as unknown as Settings
    expect(planWindowsOf(s, 'claude', '')?.windows[0]?.resetsAt).toBe(7)
    expect(planWindowsOf(s, 'codex', '')?.windows[0]?.resetsAt).toBe(8)
    expect(planWindowsOf(s, 'claude', 'a')?.windows[0]?.resetsAt).toBe(9)
    expect(planWindowsOf(s, 'pi', '')).toBeUndefined()
  })
})
