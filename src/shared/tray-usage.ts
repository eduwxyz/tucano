// The panel under the toucan in a Mac's menu bar: every subscription's use added up against an even
// pace, and what the replies would cost on the API today and over 30 days. The core gathers it
// (src/core/tray-usage.ts), the main process carries it, the panel draws it (src/renderer/src/tray).
import type { Lang } from './lang'
import { windowNow } from './quota-window'
import type { CodexQuota, EngineId, Quota, Settings } from './types'

// The harnesses whose subscriptions report how much they have left.
export const QUOTA_ENGINES = ['claude', 'codex'] as const satisfies readonly EngineId[]
export type QuotaEngine = (typeof QUOTA_ENGINES)[number]

export interface QuotaWindow {
  minutes: number
  utilization: number // 0..1
  resetsAt: number // ms; 0 when the CLI didn't say
}

const quotaWindows = (q: Quota | CodexQuota | undefined): QuotaWindow[] | undefined => {
  if (!q) return undefined
  if ('windows' in q) return q.windows.length ? q.windows : undefined
  const windows = [...(q.fiveHour ? [{ minutes: 300, ...q.fiveHour }] : []), ...(q.sevenDay ? [{ minutes: 10_080, ...q.sevenDay }] : [])]
  return windows.length ? windows : undefined
}

// A window that already reset counts as empty: what it said was about the one before.
const usedOf = (w: QuotaWindow, now: number): number => windowNow(w, now).used
// Where a window's use would be now if it were spent evenly until the reset.
const evenPace = (w: QuotaWindow, now: number): number => (w.resetsAt <= now ? 0 : Math.min(1, Math.max(0, 1 - (w.resetsAt - now) / (w.minutes * 60_000))))

const PACE_OVER = 3 // points past the pace the use may run before it counts as over
const PACE_MIN_USED = 10 // below this many points used, a window that just opened is never over

export interface TrayLogin {
  name: string // the account's name; '' for the usual login
  windows?: QuotaWindow[] // unset until it has reported them
  at?: number // when they were read
}
export interface TrayEngine {
  engine: QuotaEngine
  logins: TrayLogin[]
}

// A harness's signed-in logins with what each last reported: the usual one (unless it pays by API key or
// gateway, which has no plan windows), then the accounts added in Settings › Models › Accounts.
export function trayLogins(settings: Pick<Settings, 'engines' | 'accounts' | 'quota' | 'codexQuota' | 'accountQuotas'>, engine: QuotaEngine): TrayLogin[] {
  const status = settings.engines[engine]
  const usual = engine === 'claude' ? settings.quota : settings.codexQuota
  const login = (name: string, q: Quota | CodexQuota | undefined): TrayLogin => {
    const windows = quotaWindows(q)
    return { name, ...(windows ? { windows, at: q!.at } : {}) }
  }
  return [
    ...(status?.loggedIn && (!status.route || status.route === 'plan') ? [login('', usual)] : []),
    ...(settings.accounts ?? []).filter((a) => a.engine === engine && a.loggedIn).map((a) => login(a.name, settings.accountQuotas?.[a.id]))
  ]
}
export interface TrayDay {
  start: number // local midnight, ms
  usd: number // what the day's replies would cost on the API, where the CLI tells
  tokens: number
}
// One harness's last 30 days. `priced`: it tells what its replies cost; a harness that doesn't (Codex,
// Cursor…) shows its tokens alone, never $0.
export interface TrayProvider {
  engine: string
  tokens: number
  usd: number
  priced: boolean
}
export interface TrayUsage {
  at: number
  language: Lang
  theme: Settings['theme']
  costLabel: 'worth' | 'billed' | 'list' // what the Claude Code price means: on the plan, on an API key, through a gateway
  engines: TrayEngine[]
  days: TrayDay[] // the last 30, oldest first; the last one is today
  providers: TrayProvider[] // the same 30 days by harness, most tokens first
}

export const TRAY_DAYS = 30

// One window as the panel shows it: the use, the pace (where the use would be if spent evenly until
// the reset), and when the next login's window resets.
export interface TrayMeter {
  minutes: number
  used: number // 0..1
  pace: number // 0..1
  over: boolean
  spare: number // points under the pace; negative when over
  next: number // ms of the soonest reset ahead; 0 when none is known
  together: boolean // every login resets then
}
export interface TrayBlock {
  engine: QuotaEngine
  logins: number // the logins added up when summed; otherwise every signed-in one
  summed: boolean // the meters add the logins up
  meters: TrayMeter[]
}

const judged = (minutes: number, used: number, pace: number, ws: QuotaWindow[], now: number): TrayMeter => {
  const usedPct = Math.round(used * 100)
  const spare = Math.round(pace * 100) - usedPct
  const ahead = ws.map((w) => w.resetsAt).filter((t) => t > now)
  const next = ahead.length ? Math.min(...ahead) : 0
  return { minutes, used, pace, spare, over: usedPct >= PACE_MIN_USED && -spare > PACE_OVER, next, together: ahead.length === ws.length && ahead.every((t) => t === next) }
}

// One login's window against the time gone in it.
export const windowMeter = (w: QuotaWindow, now: number): TrayMeter => judged(w.minutes, usedOf(w, now), evenPace(w, now), [w], now)

// The logins added up, window by window. Windows are matched by length (the 5-hour of one login with the
// 5-hour of the others); a length fewer than two logins reported says nothing about a sum, so it is left
// out. The shortest and the longest are kept.
function summedMeters(reported: TrayLogin[], now: number): TrayMeter[] {
  const groups = new Map<number, QuotaWindow[]>()
  for (const l of reported)
    for (const w of l.windows ?? []) {
      if (w.resetsAt <= 0) continue
      groups.set(w.minutes, [...(groups.get(w.minutes) ?? []), w])
    }
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length
  const meters = [...groups.entries()]
    .filter(([, ws]) => ws.length >= 2)
    .sort(([a], [b]) => a - b)
    .map(([minutes, ws]) => judged(minutes, mean(ws.map((w) => usedOf(w, now))), mean(ws.map((w) => evenPace(w, now))), ws, now))
  return meters.filter((_, i) => i === 0 || i === meters.length - 1)
}

// A login's own windows: the shortest and the longest.
function ownMeters(windows: QuotaWindow[], now: number): TrayMeter[] {
  const known = windows.filter((w) => w.resetsAt > 0).sort((a, b) => a.minutes - b.minutes)
  return known.filter((_, i) => i === 0 || i === known.length - 1).map((w) => windowMeter(w, now))
}

// A reply that finds a login out goes on to the next (src/shared/primary-login.ts), so the logins that
// reported are one budget: the panel shows their sum. With a single one, or when no window length is
// shared by two, it shows the login closest to its limit.
export function trayBlock(e: TrayEngine, now: number): TrayBlock | null {
  const reported = e.logins.filter((l) => l.windows?.length)
  if (!reported.length) return null
  if (reported.length >= 2) {
    const meters = summedMeters(reported, now)
    if (meters.length) return { engine: e.engine, logins: reported.length, summed: true, meters }
  }
  const tightest = reported.reduce((a, b) => (Math.max(...b.windows!.map((w) => usedOf(w, now))) > Math.max(...a.windows!.map((w) => usedOf(w, now))) ? b : a))
  const meters = ownMeters(tightest.windows!, now)
  return meters.length ? { engine: e.engine, logins: e.logins.length, summed: false, meters } : null
}

export const trayBlocks = (t: TrayUsage, now: number): TrayBlock[] => t.engines.flatMap((e) => trayBlock(e, now) ?? [])

// Next to the toucan: the longest window's use of the first subscription with one ("64%"), marked when
// some window of any subscription runs over the pace. With no subscription that reports its limits
// (only OpenCode, Cursor…), today's spend: its value where the harnesses tell it, else its tokens.
export function menuBarTitle(t: TrayUsage, now: number): string {
  const blocks = trayBlocks(t, now)
  const longest = blocks[0]?.meters.at(-1)
  if (!longest) {
    const today = t.days.at(-1)
    const where = t.language === 'en' ? 'en-US' : 'pt-BR'
    if (!today) return ''
    if (today.usd >= 0.01) return `${t.language === 'en' ? '$' : 'US$ '}${today.usd.toLocaleString(where, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    return today.tokens ? new Intl.NumberFormat(where, { notation: 'compact', maximumFractionDigits: 1 }).format(today.tokens) : ''
  }
  const over = blocks.some((b) => b.meters.some((m) => m.over))
  return `${Math.round(longest.used * 100)}%${over ? ' ↑' : ''}`
}
