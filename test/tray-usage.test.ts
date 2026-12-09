import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { trayUsage } from '../src/core/tray-usage'
import { menuBarTitle, trayBlock, trayBlocks, TRAY_DAYS } from '../src/shared/tray-usage'
import type { Settings } from '../src/shared/types'

const H = 3_600_000
const NOW = new Date(2026, 11, 1, 19, 47)
const now = NOW.getTime()
const windows = (five: [number, number], week: [number, number], at = now) => ({ windows: [{ minutes: 300, utilization: five[0], resetsAt: now + five[1] * H }, { minutes: 10_080, utilization: week[0], resetsAt: now + week[1] * H }], at })
const quota = (five: [number, number], week: [number, number], at = now) => ({ fiveHour: { utilization: five[0], resetsAt: now + five[1] * H }, sevenDay: { utilization: week[0], resetsAt: now + week[1] * H }, at })

const settingsWith = (patch: Partial<Settings>): Settings =>
  ({ language: 'pt', theme: 'system', engines: { claude: { loggedIn: true, route: 'plan' } }, accounts: [], ...patch }) as unknown as Settings

describe('the panel under the toucan', () => {
  it('sums the last 30 days of receipts by local day, today last', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-tray-')), 'test.db'))
    const add = (when: Date, tokens: number, apiCostUsd?: number, messageId = String(when.getTime())): void =>
      db.addReceipt({ agentId: 'lia', model: 'opus', engine: 'claude', inputTokens: tokens, cacheReadTokens: 0, outputTokens: 0, ms: 1000, apiCostUsd, messageId, at: when.getTime() })
    add(new Date(2026, 11, 1, 9), 1000, 0.5)
    add(new Date(2026, 11, 1, 18), 500, 0.25)
    add(new Date(2026, 10, 30, 23, 59), 300, 1)
    add(new Date(2026, 10, 2, 0, 1), 200, 2) // the first of the 30 days
    add(new Date(2026, 10, 1, 23), 9000, 9) // before them
    add(new Date(2026, 11, 1, 21), 999, 9) // after now

    const t = trayUsage(db, settingsWith({}), NOW)
    expect(t.days).toHaveLength(TRAY_DAYS)
    expect(t.days.at(-1)).toMatchObject({ start: new Date(2026, 11, 1).getTime(), usd: 0.75, tokens: 1500 })
    expect(t.days.at(-2)).toMatchObject({ usd: 1, tokens: 300 })
    expect(t.days[0]).toMatchObject({ start: new Date(2026, 10, 2).getTime(), usd: 2, tokens: 200 })
    expect(t.costLabel).toBe('worth')
    expect(t.engines).toEqual([{ engine: 'claude', logins: [{ name: '' }] }])
  })

  it('adds the accounts up against the pace, and says when the first one resets', () => {
    const settings = settingsWith({
      quota: quota([0.4, 2.5], [0.5, 84]),
      accounts: [{ id: 'a', engine: 'claude', name: 'Trabalho', loggedIn: true }],
      accountQuotas: { a: windows([0.9, 1], [0.7, 10]) }
    } as Partial<Settings>)
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-tray-')), 'test.db'))
    const t = trayUsage(db, settings, NOW)
    const block = trayBlock(t.engines[0]!, now)!
    expect(block).toMatchObject({ engine: 'claude', logins: 2, summed: true })
    const [five, week] = block.meters
    expect(five!.used).toBeCloseTo(0.65)
    expect(five!.pace).toBeCloseTo((0.5 + 0.8) / 2)
    expect(five!.over).toBe(false)
    expect(five!.next).toBe(now + H)
    expect(five!.together).toBe(false)
    expect(week!.used).toBeCloseTo(0.6)
    expect(week!.pace).toBeCloseTo((0.5 + (1 - 10 / 168)) / 2)
    expect(week!.spare).toBeGreaterThan(0)
  })

  it('shows the one login that reported on its own pace, and marks the title when over', () => {
    const settings = settingsWith({
      accounts: [{ id: 'a', engine: 'claude', name: 'Trabalho', loggedIn: true }],
      accountQuotas: { a: windows([0.92, 1.71], [0.86, 3.21]) }
    } as Partial<Settings>)
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-tray-')), 'test.db'))
    const t = trayUsage(db, settings, NOW)
    const [block] = trayBlocks(t, now)
    expect(block).toMatchObject({ summed: false, logins: 2 })
    expect(block!.meters[0]!.used).toBeCloseTo(0.92)
    expect(block!.meters[0]!.over).toBe(true) // 92% used, the window two-thirds gone
    expect(block!.meters[1]!.over).toBe(false)
    expect(menuBarTitle(t, now)).toBe('86% ↑')
  })

  it('without a plan that reports limits, adds each harness up and puts today in the menu bar', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-tray-')), 'test.db'))
    const add = (engine: string, hour: number, tokens: number, apiCostUsd?: number): void =>
      db.addReceipt({ agentId: 'lia', model: 'm', engine, inputTokens: tokens, cacheReadTokens: 0, outputTokens: 0, ms: 1000, apiCostUsd, messageId: `${engine}${hour}`, at: new Date(2026, 11, 1, hour).getTime() })
    add('opencode', 9, 4000, 1.5)
    add('opencode', 10, 2000, 0.7)
    add('cursor', 11, 9000)
    // Claude on an API key: its usual login has no windows to report.
    const t = trayUsage(db, settingsWith({ engines: { claude: { loggedIn: true, route: 'apikey' }, opencode: { loggedIn: true } } } as Partial<Settings>), NOW)
    expect(t.engines).toEqual([])
    expect(t.providers).toEqual([
      { engine: 'cursor', tokens: 9000, usd: 0, priced: false },
      { engine: 'opencode', tokens: 6000, usd: expect.closeTo(2.2), priced: true }
    ])
    expect(menuBarTitle(t, now)).toBe('US$ 2,20')
    expect(menuBarTitle({ ...t, days: t.days.map((d) => ({ ...d, usd: 0 })) }, now)).toBe(new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(15000))
  })

  it('has nothing to show before a login reports its windows', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-tray-')), 'test.db'))
    const t = trayUsage(db, settingsWith({}), NOW)
    expect(trayBlocks(t, now)).toEqual([])
    expect(menuBarTitle(t, now)).toBe('')
  })
})
