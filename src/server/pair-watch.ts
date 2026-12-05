// Connecting an Apple Watch by a short code: the watch has no camera, so it shows 6 digits that the
// person types into Settings › Pessoas › Conectar um relógio, signed in.
//   POST /pair/watch/start  (no login)  → {pairId, short, expiresAt}: good 5 minutes, once.
//   GET  /pair/watch/poll?pairId=       → 202 waiting · 200 {key}, once · 410 expired or used.
//   POST /pair/watch/claim  {short}     (signed in) → the watch's key is made for that person.
// The wrong-code guesses at the claim count at the invite's door (guard.ts), and starting is capped.
import { randomBytes, randomInt } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { BASE_HEADERS, body, type Doors, sameOrigin } from './guard'

export const WATCH_LABEL = 'Apple Watch · watchos'
const CODE_MS = 5 * 60_000
const KEY_MS = 2 * 60_000 // a key made at the last second still waits for the watch's next poll
const MAX_LIVE = 200
const STARTS_PER_IP = 10 // starts per IP in the window
const STARTS_MS = 10 * 60_000
const FAILS_ALL = 50 // wrong codes, across every IP, in the window: then every claim waits
const FAILS_MS = 10 * 60_000

interface Pair {
  short: string
  expiresAt: number
  claiming?: boolean // someone typed it and the key is being made: no second claim
  key?: string
  keyUntil?: number
}

export class WatchPairs {
  private pairs = new Map<string, Pair>()

  constructor(private now: () => number = Date.now) {}

  private sweep(): void {
    const t = this.now()
    for (const [id, p] of this.pairs) if (p.key ? t > (p.keyUntil ?? 0) : t > p.expiresAt) this.pairs.delete(id)
  }

  // undefined: too many waiting at once.
  start(): { pairId: string; short: string; expiresAt: number } | undefined {
    this.sweep()
    if (this.pairs.size >= MAX_LIVE) return undefined
    const live = new Set([...this.pairs.values()].map((p) => p.short))
    let short = String(randomInt(0, 1_000_000)).padStart(6, '0')
    while (live.has(short)) short = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const pairId = randomBytes(24).toString('base64url')
    const expiresAt = this.now() + CODE_MS
    this.pairs.set(pairId, { short, expiresAt })
    return { pairId, short, expiresAt }
  }

  poll(pairId: unknown): { status: 202 } | { status: 200; key: string } | { status: 410 } {
    this.sweep()
    const p = typeof pairId === 'string' ? this.pairs.get(pairId) : undefined
    if (!p) return { status: 410 }
    if (!p.key) return { status: 202 }
    this.pairs.delete(pairId as string) // once: the next poll finds nothing
    return { status: 200, key: p.key }
  }

  // The waiting watch this code is on, or undefined (wrong, late or already claimed).
  find(short: unknown): string | undefined {
    this.sweep()
    if (typeof short !== 'string' || !/^\d{6}$/.test(short)) return undefined
    for (const [id, p] of this.pairs)
      if (!p.key && !p.claiming && p.short === short) {
        p.claiming = true
        return id
      }
    return undefined
  }

  // The key couldn't be made: the code is good again.
  release(pairId: string): void {
    const p = this.pairs.get(pairId)
    if (p) p.claiming = false
  }

  // The watch's key, made: kept for its next poll.
  give(pairId: string, key: string): void {
    const p = this.pairs.get(pairId)
    if (p) Object.assign(p, { key, keyUntil: this.now() + KEY_MS })
  }
}

const json = (res: ServerResponse, status: number, value?: unknown): void =>
  void res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(value === undefined ? undefined : JSON.stringify(value))

// Starts per IP: a fixed window of STARTS_MS, so a flood of codes can't fill the waiting list.
const starts = new Map<string, { count: number; resetAt: number }>()
function startAllowed(ip: string, t: number): boolean {
  if (starts.size > 1000) for (const [k, v] of starts) if (t >= v.resetAt) starts.delete(k)
  const s = starts.get(ip)
  if (!s || t >= s.resetAt) {
    starts.set(ip, { count: 1, resetAt: t + STARTS_MS })
    return true
  }
  if (s.count >= STARTS_PER_IP) return false
  s.count++
  return true
}

// Wrong codes from everywhere: once FAILS_ALL land in one window, every claim waits for it to reset.
const fails = { count: 0, resetAt: 0 }
const claimsPaused = (t: number): boolean => t < fails.resetAt && fails.count >= FAILS_ALL
function failedClaim(t: number): void {
  if (t >= fails.resetAt) {
    fails.count = 0
    fails.resetAt = t + FAILS_MS
  }
  fails.count++
}

export interface WatchPairDoor {
  pairs: WatchPairs
  doors: Doors
  // The core's key for a new device of this person (null: the owner), or undefined.
  mint(person: string | null, label: string): Promise<string | undefined>
}

// Before any login: the watch asks for a code, then asks if it was claimed.
export function watchPairPublic(door: WatchPairDoor, req: IncomingMessage, res: ServerResponse, url: URL, ip: string): boolean {
  if (url.pathname === '/pair/watch/start' && req.method === 'POST') {
    if (door.doors.blocked('join', ip)) return res.writeHead(429, { ...BASE_HEADERS, 'retry-after': '600' }).end(), true
    if (!startAllowed(ip, Date.now())) return json(res, 429, { error: 'slow-down' }), true
    const made = door.pairs.start()
    if (!made) return res.writeHead(503, { ...BASE_HEADERS, 'retry-after': '60' }).end(), true
    json(res, 200, made)
    return true
  }
  if (url.pathname === '/pair/watch/poll' && req.method === 'GET') {
    const r = door.pairs.poll(url.searchParams.get('pairId'))
    if (r.status === 200) json(res, 200, { key: r.key })
    else json(res, r.status)
    return true
  }
  return false
}

// Signed in: the person types the watch's digits. A wrong one is a guess; the right one makes the watch's key.
export async function watchPairClaim(door: WatchPairDoor, req: IncomingMessage, res: ServerResponse, ip: string, person: string | null): Promise<void> {
  if (!sameOrigin(req)) return void res.writeHead(403, BASE_HEADERS).end()
  if (door.doors.blocked('join', ip)) return void res.writeHead(429, { ...BASE_HEADERS, 'retry-after': '600' }).end()
  if (claimsPaused(Date.now())) return void json(res, 429, { error: 'slow-down' })
  let short: unknown
  try {
    short = (JSON.parse(await body(req, 1024)) as { short?: unknown }).short
  } catch {
    return void json(res, 400, { error: 'bad request' })
  }
  const pairId = door.pairs.find(typeof short === 'string' ? short.replace(/\s+/g, '') : short)
  if (!pairId) {
    door.doors.fail('join', ip)
    failedClaim(Date.now())
    return void json(res, 410, { error: 'Esse código não vale mais. Peça outro no relógio. · That code is no longer good. Ask the watch for another.' })
  }
  let key: string | undefined
  try {
    key = await door.mint(person, WATCH_LABEL)
  } catch (e) {
    door.pairs.release(pairId) // the code is good again: the person can type it once more
    console.error('[watch] pair', e instanceof Error ? e.name : 'failed')
    return void json(res, 500, { error: 'failed' })
  }
  if (!key) {
    door.pairs.release(pairId)
    return void json(res, 503, { error: 'O Tucano não respondeu. Tente de novo. · Tucano didn’t answer. Try again.' })
  }
  door.pairs.give(pairId, key)
  json(res, 200, { ok: true })
}
