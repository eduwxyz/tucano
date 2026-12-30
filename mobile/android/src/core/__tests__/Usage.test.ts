import { describe, expect, test } from 'vitest'
import { UsageReport, decodeWith, parseJSON } from '../Models'

/** This month's usage (UsageTests.swift). */
describe('UsageTests', () => {
  const report = (json: string): UsageReport => decodeWith(parseJSON(json), UsageReport)

  test('shows every token and the cache share, compared with last month the same way', () => {
    const r = report('{"total":4000,"raw":15700,"cacheRead":13000,"lastMonth":1100,"lastMonthRaw":2000}')
    expect(r.month).toBe(15_700)
    expect(r.monthBefore).toBe(2_000)
    expect(r.cacheShare).toBe(83)
  })

  test('falls back to the weighted total from a server from before raw, with no cache line', () => {
    const r = report('{"total":4000,"lastMonth":1100}')
    expect(r.month).toBe(4_000)
    expect(r.monthBefore).toBe(1_100)
    expect(r.cacheShare).toBeNull()
    expect(report('{"total":0,"raw":0,"cacheRead":0}').cacheShare).toBeNull()
  })
})
