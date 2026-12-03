// The watch's usage screen (src/core/watch-usage.ts): today's tokens per agent, and the subscription's pace.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { watchUsage } from '../src/core/watch-usage'
import type { Agent, Person, Settings } from '../src/shared/types'

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000000, used: 0, grants: {}, memory: 'read', computer: false, archived: false, ...extra })
const owner: Person = { id: 'o', name: 'Owner', role: 'owner', about: '' }
const member: Person = { id: 'm', name: 'Bia', role: 'member', about: '', access: { mode: 'picked', sectors: [], agents: ['lia'], channels: [] } }
const settings = (quota?: Settings['quota']): Settings => ({ quota }) as Settings
const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 11, 3, 15) // 3 Dec 2026, 15:00 UTC; tz 0, so the day started at 00:00 UTC
const DAY_START = Date.UTC(2026, 11, 3)

function setup(): Db {
  const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-watch-usage-')), 'test.db'))
  db.saveAgent(agent('lia', { name: 'Lia' }))
  db.saveAgent(agent('dora', { name: 'Dora' }))
  return db
}
let n = 0
const spend = (db: Db, agentId: string, tokens: number, at: number, model = 'claude-sonnet-4'): void =>
  db.addReceipt({ agentId, model, engine: 'claude', inputTokens: tokens, cacheReadTokens: 0, outputTokens: 0, ms: 1, messageId: `m${n++}`, at })

describe('watchUsage: the day', () => {
  it('sums today per agent, biggest first, and counts yesterday up to the same hour', () => {
    const db = setup()
    spend(db, 'lia', 1000, DAY_START + 2 * HOUR)
    spend(db, 'lia', 500, DAY_START + 9 * HOUR)
    spend(db, 'dora', 3000, DAY_START + 10 * HOUR, 'claude-opus-4')
    spend(db, 'dora', 700, DAY_START - DAY + 10 * HOUR) // yesterday 10:00: before the same hour
    spend(db, 'dora', 9000, DAY_START - 8 * HOUR) // yesterday 16:00: after the same hour, not counted
    spend(db, 'lia', 200, NOW + HOUR) // the future
    const u = watchUsage(db, owner, settings(), NOW, 0)
    expect(u.day.start).toBe(DAY_START)
    expect(u.day.total).toBe(4500)
    expect(u.day.agents.map((a) => [a.id, a.tokens])).toEqual([['dora', 3000], ['lia', 1500]])
    expect(u.day.sameHourYesterday).toBe(700)
    expect(u.day.models.map((m) => [m.name, m.share])).toEqual([['opus', 3000 / 4500], ['sonnet', 1500 / 4500]])
    expect(u.day.week).toHaveLength(7)
    expect(u.day.week[6]!.tokens).toBe(4500)
  })

  it('counts only the agents this person sees', () => {
    const db = setup()
    spend(db, 'lia', 1000, DAY_START + HOUR)
    spend(db, 'dora', 5000, DAY_START + HOUR)
    const u = watchUsage(db, member, settings(), NOW, 0)
    expect(u.day.total).toBe(1000)
    expect(u.day.agents.map((a) => a.id)).toEqual(['lia'])
  })

  it('starts the day at local midnight when the phone is not on UTC', () => {
    const db = setup()
    const tz = -180 // minutes east of UTC (UTC-3), the opposite sign of JS getTimezoneOffset()
    const localStart = DAY_START + 3 * HOUR // 00:00 at UTC-3
    spend(db, 'lia', 100, localStart - HOUR) // 23:00 the day before, local
    spend(db, 'lia', 400, localStart + HOUR)
    const u = watchUsage(db, owner, settings(), NOW, tz)
    expect(u.day.start).toBe(localStart)
    expect(u.day.total).toBe(400)
  })

  it('has an empty day when nothing was spent', () => {
    const u = watchUsage(setup(), owner, settings(), NOW, 0)
    expect(u.day).toMatchObject({ total: 0, agents: [], models: [], sameHourYesterday: 0 })
  })
})

describe('watchUsage: the pace', () => {
  const pace = (quota: Settings['quota']): ReturnType<typeof watchUsage>['pace'] => watchUsage(setup(), owner, settings(quota), NOW, 0).pace

  it('has no verdict and no login without a quota', () => {
    expect(pace(undefined)).toEqual({ windows: [], verdict: null, logins: [], spare: null })
  })

  it('reads the 5h and 7d windows against an even pace', () => {
    const p = pace({ at: NOW, fiveHour: { utilization: 0.5, resetsAt: NOW + 2.5 * HOUR }, sevenDay: { utilization: 0.2, resetsAt: NOW + 3.5 * DAY } })
    expect(p.windows.map((w) => [w.minutes, w.used, w.pace])).toEqual([[300, 0.5, 0.5], [10_080, 0.2, 0.5]])
    expect(p.verdict).toBe('ok') // 50 used at a 50 pace, and 20 under 50
    expect(p.logins).toHaveLength(1)
    expect(p.logins[0]!.short?.minutes).toBe(300)
    expect(p.logins[0]!.week?.minutes).toBe(10_080)
  })

  it('says over when a window runs more than 3 points past the pace and is past 10 used', () => {
    const over = pace({ at: NOW, fiveHour: { utilization: 0.8, resetsAt: NOW + 2.5 * HOUR } })
    expect(over.verdict).toBe('over')
    const near = pace({ at: NOW, fiveHour: { utilization: 0.53, resetsAt: NOW + 2.5 * HOUR } }) // 3 points: still ok
    expect(near.verdict).toBe('ok')
    const fresh = pace({ at: NOW, fiveHour: { utilization: 0.09, resetsAt: NOW + 4.99 * HOUR } }) // just opened, under 10 used
    expect(fresh.verdict).toBe('ok')
  })

  it('counts a window that already reset as empty, with no pace and no reset to wait for', () => {
    const p = pace({ at: NOW - DAY, fiveHour: { utilization: 0.9, resetsAt: NOW - HOUR }, sevenDay: { utilization: 0.1, resetsAt: NOW + 3.5 * DAY } })
    const short = p.windows.find((w) => w.minutes === 300)!
    expect(short).toMatchObject({ used: 0, pace: 0, firstResetAt: 0 })
    expect(p.verdict).toBe('ok')
  })

  it('ignores a window with no reset time', () => {
    expect(pace({ at: NOW, fiveHour: { utilization: 0.9, resetsAt: 0 } }).windows).toEqual([])
  })
})
