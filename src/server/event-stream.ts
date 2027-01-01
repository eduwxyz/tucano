// The event stream of a page or a phone app (GET /events). Its first answer is the whole workspace (the
// snapshot), several megabytes of JSON on a big one, and every time a page or a phone comes back after a
// sleep it asks for it again: as is, a slow connection waits minutes on an empty screen. Compressed (gzip,
// flushed at each event so nothing waits in the compressor), it's about a third of that.
//
// The phone apps read this stream with their own code (mobile/ios Link.swift, mobile/android Http.ts), but
// the system's HTTP under it asks for gzip and undoes it by itself, handing over each event as it arrives.
// Those apps can't be changed once installed: TUCANO_PHONE_GZIP=0 has a server send them the stream as it
// is again, with no new version (docs/server.md).
import { randomBytes } from 'node:crypto'
import { constants, createGzip } from 'node:zlib'
import type { ServerResponse } from 'node:http'
import { accepts } from './app-files'

export type EventStream = { write: (text: string) => void; end: () => void; compressed: boolean }

export const isPage = (userAgent: string | undefined): boolean => /\bMozilla\//.test(userAgent ?? '')

// The iPhone's network library names itself (CFNetwork). On Android, React Native names the app
// ("Tucano/1.4.0"), and the app from before it, OkHttp ("okhttp/4.12.0"). Any other client gets the stream as is.
export const isPhone = (userAgent: string | undefined): boolean => /\bCFNetwork\/|^(?:okhttp|Tucano)\//.test(userAgent ?? '')

export function openEventStream(res: ServerResponse, req: { acceptEncoding?: string; userAgent?: string }, headers: Record<string, string>): EventStream {
  // Gone while signing in was being checked: nothing to open, and no compressor left behind.
  if (res.destroyed || res.closed) return { compressed: false, write: () => {}, end: () => {} }
  const phone = isPhone(req.userAgent) && process.env['TUCANO_PHONE_GZIP'] !== '0'
  const gzip = (phone || isPage(req.userAgent)) && accepts(req.acceptEncoding, 'gzip')
  if (!gzip) {
    res.writeHead(200, headers).flushHeaders()
    return {
      compressed: false,
      write: (text) => void (!res.writableEnded && !res.destroyed && res.write(text)),
      end: () => void (!res.writableEnded && res.end())
    }
  }
  // Sent now, not with the first bytes the compressor lets out: whoever opened it knows at once the line is up.
  res.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' }).flushHeaders()
  // Z_SYNC_FLUSH on every write: each event leaves at once, whole, as it would uncompressed.
  const z = createGzip({ level: 6, flush: constants.Z_SYNC_FLUSH })
  z.on('error', () => res.destroy())
  z.pipe(res)
  let ended = false
  res.on('close', () => {
    ended = true
    z.destroy()
  })
  return {
    compressed: true,
    write: (text) => void (!ended && !z.destroyed && z.write(text)),
    end: () => {
      if (ended) return
      ended = true
      z.end()
    }
  }
}

// What the core sends a page, as JSON. An event reaches everyone who gets it as it is as one object (Hub.emit,
// core/people.ts), page after page: the text made for the first serves the rest. Known by the object itself, so no
// page ever gets the text of another's. An answer to a call (the whole workspace, say) is one page's alone and isn't
// kept.
let last: { message: object; json: string } | undefined
export function messageJson(message: unknown): string {
  if (last && last.message === message) return last.json
  const json = JSON.stringify(message)
  if (typeof message === 'object' && message !== null && 'event' in message) last = { message, json }
  return json
}

// SSE delta resume (`?since=<cursor>` or `Last-Event-ID`): bounded, per-principal ring buffers so a
// reconnecting client can catch up on missed events without pulling a full snapshot, and never sees
// events belonging to another principal or from before a permission revocation / server restart.
const CURSOR_RE = /^([a-f0-9]{12}):([1-9]\d*|0)$/

/** Default time a disconnected principal's core port stays buffered for seamless SSE delta resume. */
export const DEFAULT_SSE_GRACE_MS = 5 * 60_000

export function isReplayableEvent(message: unknown): boolean {
  return typeof message === 'object' && message !== null && ('event' in message || 'notify' in message)
}

export function parseResumeCursor(querySince: string | null, lastEventIdHeader: string | string[] | undefined): string | undefined {
  const fromQuery = querySince?.trim()
  if (fromQuery) return fromQuery
  const rawHeader = Array.isArray(lastEventIdHeader) ? lastEventIdHeader[0] : lastEventIdHeader
  const fromHeader = rawHeader?.trim()
  return fromHeader || undefined
}

export function formatSseEvent(json: string, cursor?: string): string {
  return cursor ? `id: ${cursor}\ndata: ${json}\n\n` : `data: ${json}\n\n`
}

export type ReplayEvent = {
  cursor: string
  json: string
  seq: number
}

export type ReplayResetReason = 'invalid' | 'epoch' | 'revoked' | 'expired'

export type ReplayResumeResult =
  | { ok: true; events: ReplayEvent[]; cursor: string; from: string }
  | { ok: false; reason: ReplayResetReason; cursor: string }

export type EventReplayOptions = {
  maxEventsPerPrincipal?: number
  maxBytesPerPrincipal?: number
  maxPrincipals?: number
  epoch?: string
}

type ReplayEntry = {
  seq: number
  cursor: string
  json: string
  bytes: number
  message: unknown
}

type PrincipalBuffer = {
  latestSeq: number
  floorSeq: number
  revoked: boolean
  revokedBeforeSeq: number
  expired: boolean
  expiredBeforeSeq: number
  totalBytes: number
  lastMessage?: object
  lastCursor?: string
  events: ReplayEntry[]
}

export class EventReplayBuffer {
  readonly epoch: string
  private readonly maxEventsPerPrincipal: number
  private readonly maxBytesPerPrincipal: number
  private readonly maxPrincipals: number
  private buffers = new Map<string, PrincipalBuffer>()

  constructor(options: EventReplayOptions = {}) {
    this.epoch = options.epoch ?? randomBytes(6).toString('hex')
    this.maxEventsPerPrincipal = Math.max(0, options.maxEventsPerPrincipal ?? 500)
    this.maxBytesPerPrincipal = Math.max(0, options.maxBytesPerPrincipal ?? 2 * 1024 * 1024)
    this.maxPrincipals = Math.max(1, options.maxPrincipals ?? 256)
  }

  private cursorFor(seq: number): string {
    return `${this.epoch}:${seq}`
  }

  private touch(principal: string, buf: PrincipalBuffer): void {
    this.buffers.delete(principal)
    this.buffers.set(principal, buf)
  }

  private getOrCreate(principal: string): PrincipalBuffer {
    const existing = this.buffers.get(principal)
    if (existing) {
      this.touch(principal, existing)
      return existing
    }
    while (this.buffers.size >= this.maxPrincipals) {
      const oldestKey = this.buffers.keys().next().value
      if (oldestKey === undefined) break
      this.buffers.delete(oldestKey)
    }
    const created: PrincipalBuffer = {
      latestSeq: 0,
      floorSeq: 0,
      revoked: false,
      revokedBeforeSeq: 0,
      expired: false,
      expiredBeforeSeq: 0,
      totalBytes: 0,
      events: []
    }
    this.buffers.set(principal, created)
    return created
  }

  /** Records a replayable event for `principal` and returns its cursor (`<epoch>:<seq>`). */
  record(principal: string, message: unknown): string | undefined {
    if (!isReplayableEvent(message)) return undefined
    const buf = this.getOrCreate(principal)
    if (typeof message === 'object' && message !== null && buf.lastMessage === message && buf.lastCursor) {
      return buf.lastCursor
    }
    const json = messageJson(message)
    const bytes = Buffer.byteLength(json, 'utf8')
    buf.latestSeq += 1
    const seq = buf.latestSeq
    const cursor = this.cursorFor(seq)
    if (typeof message === 'object' && message !== null) {
      buf.lastMessage = message
      buf.lastCursor = cursor
    }

    if (this.maxEventsPerPrincipal === 0 || bytes > this.maxBytesPerPrincipal) {
      buf.events = []
      buf.totalBytes = 0
      buf.floorSeq = seq
      return cursor
    }

    buf.events.push({ seq, cursor, json, bytes, message })
    buf.totalBytes += bytes
    while (buf.events.length > this.maxEventsPerPrincipal || buf.totalBytes > this.maxBytesPerPrincipal) {
      const dropped = buf.events.shift()
      if (!dropped) break
      buf.totalBytes -= dropped.bytes
      buf.floorSeq = dropped.seq
    }
    return cursor
  }

  /** Returns missed events strictly after `cursor` for `principal`, or a reset reason. */
  resume(principal: string, cursor: string, canDeliver?: (message: unknown) => boolean): ReplayResumeResult {
    const buf = this.buffers.get(principal)
    const currentCursor = this.cursorFor(buf?.latestSeq ?? 0)
    const match = CURSOR_RE.exec(cursor)
    if (!match) return { ok: false, reason: 'invalid', cursor: currentCursor }

    const [, epoch, seqText] = match
    if (epoch !== this.epoch) return { ok: false, reason: 'epoch', cursor: currentCursor }

    const seq = Number(seqText)
    if (!Number.isSafeInteger(seq) || seq < 0) return { ok: false, reason: 'invalid', cursor: currentCursor }

    if (buf?.revoked && seq <= buf.revokedBeforeSeq) {
      return { ok: false, reason: 'revoked', cursor: currentCursor }
    }

    if (buf?.expired && seq <= buf.expiredBeforeSeq) {
      return { ok: false, reason: 'expired', cursor: currentCursor }
    }

    if (!buf) {
      if (seq === 0) return { ok: true, events: [], cursor: currentCursor, from: cursor }
      return { ok: false, reason: 'expired', cursor: currentCursor }
    }

    if (seq > buf.latestSeq || seq < buf.floorSeq) {
      return { ok: false, reason: 'expired', cursor: currentCursor }
    }

    if (seq === buf.latestSeq) {
      return { ok: true, events: [], cursor: currentCursor, from: cursor }
    }

    const events: ReplayEvent[] = []
    for (const entry of buf.events) {
      if (entry.seq <= seq) continue
      if (canDeliver && !canDeliver(entry.message)) continue
      events.push({ cursor: entry.cursor, json: entry.json, seq: entry.seq })
    }
    return { ok: true, events, cursor: currentCursor, from: cursor }
  }

  /** Clears buffered events for `principal` and rejects any cursor from before this call. */
  invalidate(principal: string): void {
    const buf = this.getOrCreate(principal)
    buf.events = []
    buf.totalBytes = 0
    buf.lastMessage = undefined
    buf.lastCursor = undefined
    buf.revoked = true
    buf.revokedBeforeSeq = buf.latestSeq
    buf.floorSeq = buf.latestSeq
  }

  /** Marks an observation gap (e.g. grace period ended) so earlier cursors return `expired`, never a false `count: 0`. */
  expire(principal: string): void {
    const buf = this.getOrCreate(principal)
    buf.events = []
    buf.totalBytes = 0
    buf.lastMessage = undefined
    buf.lastCursor = undefined
    buf.expired = true
    buf.expiredBeforeSeq = buf.latestSeq
    buf.floorSeq = buf.latestSeq
  }
}
