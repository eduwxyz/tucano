// Usage data, when the person running this Tucano said yes (Settings › "Ajudar a melhorar o
// Tucano", or the introduction's last screen). What goes is in docs/telemetry.md: counts, durations and
// choices from closed lists (src/shared/usage-telemetry.ts checks each event as it leaves), never what
// anyone wrote, a name they gave, a file, an address or who someone is. The core sends it, not the window: the
// same person on the desktop and the phone is one person, and a window on someone else's server sends
// nothing of its own.
//
// It goes to Tucano's own OpenPanel (dados.pro.tucano.sh), one event per request, in batches every 30 s.
// Nothing here ever throws into a caller or makes anyone wait: a request that fails is tried once more
// and then dropped, and the queue keeps the newest MAX_QUEUE events.
import { randomUUID } from 'node:crypto'
import { cleanUsageEvent, USAGE_TERMS, type Surface, type UsageEventName, type UsageProps } from '../shared/usage-telemetry'
import type { Os } from '../shared/types'

export const USAGE_BASE = 'https://dados.pro.tucano.sh/api'
export const USAGE_CLIENT_ID = '392e8c7c-191e-4c13-bb3a-7f079f794a9c'
export const FLUSH_EVERY_MS = 30_000
export const QUIT_WAIT_MS = 1_000
export const MAX_QUEUE = 2_000
const MAX_HELD = 400 // events kept, unsent, while the introduction hasn't asked yet
const PER_FLUSH = 400 // a long queue goes over a few rounds, not in one burst
const AT_ONCE = 4 // requests under way together: each carries the time it happened, so their order doesn't matter
export const SESSION_IDLE_MS = 30 * 60_000 // this long without doing anything, and what comes next is another visit
const MAX_AGO = 24 * 60 * 60_000
const REQUEST_MS = 10_000

// The write-only key of that OpenPanel, put in the build (electron.vite.config.ts, from
// TUCANO_TELEMETRY_SECRET when it's built). A build without one sends nothing.
declare const __TUCANO_TELEMETRY_SECRET__: string | undefined
export const BUILD_SECRET: string = typeof __TUCANO_TELEMETRY_SECRET__ === 'string' ? __TUCANO_TELEMETRY_SECRET__ : ''

const yes = (v: string | undefined): boolean => ['1', 'true', 'yes', 'on'].includes((v ?? '').trim().toLowerCase())
const no = (v: string | undefined): boolean => ['0', 'false', 'no', 'off'].includes((v ?? '').trim().toLowerCase())

// Off whatever the settings say, and why: the person's environment asks for no tracking at all.
export type UsageLock = 'do_not_track' | 'env'
export function usageLock(env: NodeJS.ProcessEnv = process.env): UsageLock | undefined {
  if (yes(env['DO_NOT_TRACK'])) return 'do_not_track'
  if (no(env['TUCANO_TELEMETRY'])) return 'env'
  return undefined
}

// On, off, or not asked yet: a new install's introduction asks on its last screen, and until then what
// happens is kept here, unsent, and goes only if the answer is yes.
export type Consent = 'on' | 'off' | 'undecided'
// `stored`: settings.telemetry as saved. Unset is off on an install that updated (it was never asked)
// and on where TUCANO_TELEMETRY_DEFAULT=on (Tucano Pro, whose terms say so); anything but true or false is off.
export function consentOf(stored: unknown, env: NodeJS.ProcessEnv, onboardingDone: boolean | undefined): Consent {
  if (usageLock(env)) return 'off'
  if (stored === true) return 'on'
  if (stored !== undefined && stored !== null) return 'off'
  if (env['TUCANO_TELEMETRY_DEFAULT']?.trim().toLowerCase() === 'on') return 'on'
  return onboardingDone === false ? 'undecided' : 'off'
}

// The address a loopback override may point at, for tests and a local capture server: nothing else.
export function loopbackBase(raw: string | undefined): string | undefined {
  if (!raw?.trim()) return undefined
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'http:' || u.username || u.password) return undefined
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return undefined
    return u.toString().replace(/\/+$/, '')
  } catch {
    return undefined
  }
}

export interface Transport {
  url: string // where each event is POSTed
  secret: string
}

// Where events go, or nowhere: a build with its key that was packaged (or a server), or a loopback
// address set on purpose. Development and test runs send nothing anywhere else.
export function usageTransport(env: NodeJS.ProcessEnv, o: { packaged: boolean; secret: string }): Transport | undefined {
  const local = loopbackBase(env['TUCANO_TELEMETRY_URL'])
  if (local) return { url: `${local}/track`, secret: o.secret }
  if (!o.packaged || !o.secret) return undefined
  return { url: `${USAGE_BASE}/track`, secret: o.secret }
}

export interface UsageStore {
  get(key: string): string | undefined
  set(key: string, value: string): void
}

export interface UsageDeps {
  consent: () => Consent
  terms?: () => number // what the yes was to (settings.telemetryTerms); unset: the first terms
  session?: (person: string) => Record<string, unknown> // what a visit starts with: the way they came in and how the app looks to them
  store: UsageStore // the core's own notes (db meta): the install's id and what was sent today
  personId: (person: string) => string // that person's id for this, made the first time (db.telemetryId)
  forgetPeople: () => void // every person gets a new one (db.resetTelemetryIds)
  about: { surface: Surface; version: string; os: Os }
  transport: Transport | undefined
  fetch?: typeof fetch
  now?: () => number
  pending?: (any: boolean) => void // the queue went from empty to not, or back (the desktop waits for it on quit)
}

type Queued = { name: UsageEventName; properties: UsageProps; profileId?: string; at: number }
type Held = { name: UsageEventName; properties: UsageProps; person?: string; at: number }

// What a person does, and what comes of it by itself: a reply ending doesn't keep a visit going.
const BY_ITSELF: readonly UsageEventName[] = ['turn_completed', 'work_done', 'agent_first_reply', 'app_opened', 'engine_connected', 'error_shown']

const INSTALL_KEY = 'telemetry.install'
const DAILY_KEY = 'telemetry.daily'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// "2026-12-11", on this computer's calendar.
export const localDay = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export class UsageTelemetry {
  private queue: Queued[] = []
  private held: Held[] = []
  private sending: Promise<void> | undefined
  private timer: NodeJS.Timeout | undefined
  private last: Consent
  private hadPending = false
  private sessions = new Map<string, { id: string; last: number }>() // each person's visit, while it lasts

  constructor(private deps: UsageDeps) {
    this.last = this.safeConsent()
  }

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }

  private safeConsent(): Consent {
    try {
      return this.deps.consent()
    } catch {
      return 'off'
    }
  }

  get consent(): Consent {
    return this.safeConsent()
  }

  // Whether the yes covers the path, the computer and the models' names (USAGE_TERMS).
  get terms(): number {
    try {
      return this.deps.terms?.() ?? 1
    } catch {
      return 1
    }
  }

  // Whether anything would be sent now: on, and somewhere to send it.
  get on(): boolean {
    return !!this.deps.transport && this.safeConsent() === 'on'
  }

  start(): void {
    this.timer ??= setInterval(() => void this.flush(), FLUSH_EVERY_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  // Something happened. Checked against its event's list (what isn't there is dropped), then queued,
  // kept for the introduction's answer, or dropped when the answer is no. `person`: who did it (an
  // internal id, which never leaves: their id for this goes instead). `ago`: how long before now it happened, for
  // what a window hands over a few seconds later: the order things were done in is in their times.
  track(name: UsageEventName, props: Record<string, unknown> = {}, person?: string, ago = 0): void {
    try {
      const c = this.settle()
      if (c === 'off') return
      // Not asked yet: kept as today's terms would have it, and checked against the answer when it comes.
      const checked = cleanUsageEvent(name, props, false, c === 'undecided' ? USAGE_TERMS : this.terms)
      if (!checked) return
      const at = this.now() - (Number.isFinite(ago) ? Math.min(Math.max(ago, 0), MAX_AGO) : 0)
      if (c === 'undecided') {
        this.held.push({ name: checked.name, properties: checked.properties, ...(person ? { person } : {}), at })
        if (this.held.length > MAX_HELD) this.held.splice(0, this.held.length - MAX_HELD)
        return
      }
      this.enqueue(checked.name, checked.properties, person, at)
    } catch (e) {
      console.error('[usage]', e instanceof Error ? e.message : e)
    }
  }

  // At most once a day (this computer's), by key: true the first time today, when it's on.
  firstToday(key: string): boolean {
    try {
      if (this.settle() === 'off') return false
      const today = localDay(this.now())
      let seen: Record<string, string> = {}
      try {
        const raw = JSON.parse(this.deps.store.get(DAILY_KEY) ?? '{}') as unknown
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) seen = raw as Record<string, string>
      } catch {}
      if (seen[key] === today) return false
      // Only today's are kept: the map doesn't grow with the days.
      const kept = Object.fromEntries(Object.entries(seen).filter(([, day]) => day === today))
      this.deps.store.set(DAILY_KEY, JSON.stringify({ ...kept, [key]: today }))
      return true
    } catch {
      return false
    }
  }

  // The setting (or the introduction) may have changed: what that means happens now. Call it after a
  // settings change; `track` calls it too.
  settle(): Consent {
    const now = this.safeConsent()
    const before = this.last
    if (now === before) return now
    this.last = now
    if (before === 'on' && now !== 'on') {
      // Turned off: one last event saying so, and then nothing. What was already queued was said while it was on.
      this.enqueue('telemetry_disabled', {}, undefined, this.now())
      void this.flush()
    } else if (now === 'on') {
      // On again after being off: a fresh start, nothing tying it to before.
      if (before === 'off') this.freshIds()
      const held = this.held
      this.held = []
      for (const h of held) this.enqueue(h.name, h.properties, h.person, h.at)
    } else if (now === 'off') this.held = []
    return now
  }

  private freshIds(): void {
    this.deps.store.set(INSTALL_KEY, randomUUID())
    this.deps.forgetPeople()
    this.sessions.clear()
  }

  private installId(): string {
    const id = this.deps.store.get(INSTALL_KEY)
    if (id && UUID.test(id)) return id
    const made = randomUUID()
    this.deps.store.set(INSTALL_KEY, made)
    return made
  }

  // The visit this belongs to: the one going on, or a new one when the person had been away. A new one says how they
  // came in. What happens by itself is told in the visit it falls in, and starts none.
  private sessionOf(person: string, name: UsageEventName, at: number): string | undefined {
    const going = this.sessions.get(person)
    const live = going && at - going.last < SESSION_IDLE_MS ? going : undefined
    if (BY_ITSELF.includes(name)) return live?.id
    if (live) {
      live.last = Math.max(live.last, at)
      return live.id
    }
    const made = { id: randomUUID(), last: at }
    this.sessions.set(person, made)
    this.enqueue('session_started', cleanUsageEvent('session_started', this.deps.session?.(person) ?? {}, false, this.terms)?.properties ?? {}, person, at - 1)
    return made.id
  }

  private enqueue(name: UsageEventName, properties: UsageProps, person: string | undefined, at: number): void {
    if (!this.deps.transport) return
    const { surface, version, os } = this.deps.about
    const terms = this.terms
    const session = person && terms >= USAGE_TERMS ? this.sessionOf(person, name, at) : undefined
    const full = cleanUsageEvent(name, { ...properties, install_id: this.installId(), surface, app_version: version, os, schema: Math.min(terms, USAGE_TERMS), ...(session ? { session } : {}) }, true, terms)
    if (!full) return
    const profileId = person ? this.deps.personId(person) : undefined
    this.queue.push({ name: full.name, properties: full.properties, ...(profileId ? { profileId } : {}), at })
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE)
    this.tellPending()
  }

  private tellPending(): void {
    const any = this.queue.length > 0 || !!this.sending
    if (any === this.hadPending) return
    this.hadPending = any
    try {
      this.deps.pending?.(any)
    } catch {}
  }

  get pending(): boolean {
    return this.queue.length > 0 || !!this.sending
  }

  // What's queued goes now (one round at a time; a call while one runs waits for that one).
  flush(): Promise<void> {
    if (this.sending) return this.sending
    if (!this.queue.length || !this.deps.transport) return Promise.resolve()
    const batch = this.queue.splice(0, PER_FLUSH)
    this.sending = this.sendAll(batch)
      .catch(() => {})
      .finally(() => {
        this.sending = undefined
        this.tellPending()
      })
    this.tellPending()
    return this.sending
  }

  // The app is closing: what's queued gets up to `ms` to leave, never more.
  async quit(ms = QUIT_WAIT_MS): Promise<void> {
    this.stop()
    let timer: NodeJS.Timeout | undefined
    await Promise.race([this.flush().then(() => this.flush()), new Promise<void>((done) => (timer = setTimeout(done, ms)))])
    clearTimeout(timer)
  }

  private async sendAll(batch: Queued[]): Promise<void> {
    // Those that didn't go are tried once more; then they're dropped.
    const round = async (events: Queued[]): Promise<Queued[]> => {
      const failed: Queued[] = []
      const left = [...events]
      const one = async (): Promise<void> => {
        for (let e = left.shift(); e; e = left.shift()) if (!(await this.post(e))) failed.push(e)
      }
      await Promise.all(Array.from({ length: AT_ONCE }, one))
      return failed
    }
    await round(await round(batch))
  }

  private async post(e: Queued): Promise<boolean> {
    const t = this.deps.transport
    if (!t) return false
    try {
      const r = await (this.deps.fetch ?? fetch)(t.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'openpanel-client-id': USAGE_CLIENT_ID,
          ...(t.secret ? { 'openpanel-client-secret': t.secret } : {}),
          'user-agent': `Tucano/${this.deps.about.version || '0.0.0'} (${this.deps.about.os})`
        },
        body: JSON.stringify({
          type: 'track',
          payload: { name: e.name, ...(e.profileId ? { profileId: e.profileId } : {}), properties: { ...e.properties, __timestamp: new Date(e.at).toISOString() } }
        }),
        signal: AbortSignal.timeout(REQUEST_MS)
      })
      // A refusal (a bad key, a malformed event) won't pass the second time either.
      return r.ok || (r.status >= 400 && r.status < 500)
    } catch {
      return false
    }
  }
}
