// The watch's usage screen: what the agents this person sees spent today, and the pace of the Claude
// subscription. Counted the way the desktop's Uso e limites does (src/core/usage.ts). Wire shapes: src/shared/watch.ts.
import { L } from '../shared/lang'
import { windowNow } from '../shared/quota-window'
import { countedTokens, type Person, type Quota, type Settings } from '../shared/types'
import type { WatchUsage, WatchUsageLogin, WatchUsageWindow } from '../shared/watch'
import { agentsFor } from './access-policy'
import type { Db } from './db'
import { agentHex, avatarOf } from './watch'

const DAY = 86_400_000

const familyOf = (model: string): string => {
  const m = model.toLowerCase()
  return ['opus', 'sonnet', 'haiku'].find((f) => m.includes(f)) ?? model
}

export function watchUsage(db: Db, person: Person, settings: Settings, now: number, tz: number): WatchUsage {
  const start = Math.floor((now + tz * 60_000) / DAY) * DAY - tz * 60_000
  const weekStart = start - 6 * DAY
  const seen = new Map(agentsFor(db, person, db.agents()).filter((a) => !a.deleted).map((a) => [a.id, a]))
  const receipts = db.receiptsSince(weekStart - DAY).filter((r) => seen.has(r.agentId))

  const week = Array.from({ length: 7 }, (_, i) => ({ start: weekStart + i * DAY, tokens: 0 }))
  const perAgent = new Map<string, { tokens: number; apiUsd: number }>()
  const perModel = new Map<string, number>()
  let total = 0
  let apiUsd = 0
  let sameHourYesterday = 0
  for (const r of receipts) {
    const t = countedTokens(r)
    if (r.at >= start - DAY && r.at <= now - DAY) sameHourYesterday += t
    if (r.at < weekStart || r.at > now) continue
    week[Math.min(6, Math.floor((r.at - weekStart) / DAY))]!.tokens += t
    if (r.at < start) continue
    total += t
    apiUsd += r.apiCostUsd ?? 0
    const a = perAgent.get(r.agentId) ?? { tokens: 0, apiUsd: 0 }
    a.tokens += t
    a.apiUsd += r.apiCostUsd ?? 0
    perAgent.set(r.agentId, a)
    const f = familyOf(r.model)
    perModel.set(f, (perModel.get(f) ?? 0) + t)
  }
  const agents = [...perAgent]
    .filter(([, v]) => v.tokens > 0)
    .map(([id, v]) => {
      const a = seen.get(id)!
      return { id, name: a.name, color: agentHex(a), avatar: avatarOf(a), tokens: v.tokens, apiUsd: v.apiUsd }
    })
    .sort((x, y) => y.tokens - x.tokens)
  const day = {
    start,
    total,
    apiUsd,
    sameHourYesterday,
    agents,
    week,
    models: [...perModel].map(([name, n]) => ({ name, share: total > 0 ? n / total : 0 })).sort((x, y) => y.share - x.share)
  }

  return { now, day, pace: paceNow(settings.quota, now) }
}

// The pace of the Claude subscription, from the windows of its last reply (Settings' quota): how much
// of each window is used against an even pace until it resets. One login: the usual one.
const PACE_OVER = 3 // points past the pace a window may run before it counts as over (as Uso e limites)
const PACE_MIN_USED = 10 // below this many points used, a window that just opened is never over
type Win = { minutes: number; utilization: number; resetsAt: number }

function paceNow(quota: Quota | undefined, now: number): WatchUsage['pace'] {
  const wins: Win[] = [...(quota?.fiveHour ? [{ minutes: 300, ...quota.fiveHour }] : []), ...(quota?.sevenDay ? [{ minutes: 10_080, ...quota.sevenDay }] : [])].filter((w) => w.resetsAt > 0)
  const windows = wins.map((w) => ({ minutes: w.minutes, used: windowNow(w, now).used, pace: paceAt(w, now), counted: 1, firstResetAt: w.resetsAt > now ? w.resetsAt : 0 }))
  const over = windows.some((w) => {
    const used = Math.round(w.used * 100)
    return used >= PACE_MIN_USED && used - Math.round(w.pace * 100) > PACE_OVER
  })
  const windowOf = (w: Win | undefined): WatchUsageWindow | null => (w ? { minutes: w.minutes, used: windowNow(w, now).used, pace: paceAt(w, now), resetsAt: w.resetsAt } : null)
  const logins: WatchUsageLogin[] = quota ? [{ id: 'claude', name: L('A de sempre', 'The usual one'), week: windowOf(wins.find((w) => w.minutes === 10_080)), short: windowOf(wins.find((w) => w.minutes === 300)), readAt: quota.at ?? null }] : []
  return { windows, verdict: windows.length ? (over ? 'over' : 'ok') : null, logins, spare: null }
}

// Where an even spend would be now: the share of the window already gone.
const paceAt = (w: Win, now: number): number => (w.resetsAt <= now ? 0 : Math.min(1, Math.max(0, 1 - (w.resetsAt - now) / (w.minutes * 60_000))))
