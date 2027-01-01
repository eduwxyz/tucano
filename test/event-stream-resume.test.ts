import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGunzip } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  EventReplayBuffer,
  formatSseEvent,
  isReplayableEvent,
  messageJson,
  openEventStream,
  parseResumeCursor
} from '../src/server/event-stream'
import { HomeLink, type HomeCore } from '../src/main/home-link'
import { makeCertificate } from '../src/main/self-signed'
import type { Person } from '../src/shared/types'

type SseFrame = { event: string; id?: string; data: string }

function parseSseFrames(raw: string): SseFrame[] {
  const frames: SseFrame[] = []
  for (const block of raw.split('\n\n')) {
    if (!block.trim()) continue
    let event = 'message'
    let id: string | undefined
    const dataLines: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('id:')) id = line.slice(3).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    frames.push({ event, ...(id !== undefined ? { id } : {}), data: dataLines.join('\n') })
  }
  return frames
}

describe('EventReplayBuffer helpers', () => {
  it('parses resume cursors prioritizing ?since over Last-Event-ID', () => {
    expect(parseResumeCursor('aaaaaaaaaaaa:5', 'bbbbbbbbbbbb:2')).toBe('aaaaaaaaaaaa:5')
    expect(parseResumeCursor('  ', '  bbbbbbbbbbbb:2  ')).toBe('bbbbbbbbbbbb:2')
    expect(parseResumeCursor(null, ['cccccccccccc:7', 'dddddddddddd:1'])).toBe('cccccccccccc:7')
    expect(parseResumeCursor('', undefined)).toBeUndefined()
    expect(parseResumeCursor(null, '')).toBeUndefined()
  })

  it('classifies only event and notify messages as replayable (never RPC answers)', () => {
    expect(isReplayableEvent({ event: { type: 'delta', text: 'oi' } })).toBe(true)
    expect(isReplayableEvent({ notify: { title: 'Aviso' } })).toBe(true)
    expect(isReplayableEvent({ id: 1, result: { messages: [] } })).toBe(false)
    expect(isReplayableEvent({ id: 2, error: 'boom' })).toBe(false)
    expect(isReplayableEvent(null)).toBe(false)
    expect(isReplayableEvent('text')).toBe(false)
  })

  it('formats SSE events with optional id', () => {
    expect(formatSseEvent('{"a":1}', 'abcdef012345:3')).toBe('id: abcdef012345:3\ndata: {"a":1}\n\n')
    expect(formatSseEvent('{"a":1}')).toBe('data: {"a":1}\n\n')
  })
})

describe('EventReplayBuffer', () => {
  it('records replayable events per principal and ignores RPC responses', () => {
    const buf = new EventReplayBuffer({ epoch: 'a1b2c3d4e5f6' })
    expect(buf.record('owner', { id: 1, result: { ok: true } })).toBeUndefined()
    const c1 = buf.record('owner', { event: { seq: 1 } })
    const c2 = buf.record('owner', { event: { seq: 2 } })
    const c3 = buf.record('owner', { notify: { title: 'ping' } })
    expect([c1, c2, c3]).toEqual(['a1b2c3d4e5f6:1', 'a1b2c3d4e5f6:2', 'a1b2c3d4e5f6:3'])

    // Exact up-to-date cursor returns 0 missed events.
    expect(buf.resume('owner', c3!)).toEqual({ ok: true, events: [], cursor: c3, from: c3 })

    // Reconnecting from c1 delivers only c2 and c3.
    const delta = buf.resume('owner', c1!)
    expect(delta.ok).toBe(true)
    if (delta.ok) {
      expect(delta.cursor).toBe(c3)
      expect(delta.events.map((e) => e.cursor)).toEqual([c2, c3])
      expect(delta.events.map((e) => JSON.parse(e.json))).toEqual([{ event: { seq: 2 } }, { notify: { title: 'ping' } }])
    }
  })

  it('deduplicates identical event object references delivered to multiple tabs of the same principal', () => {
    const buf = new EventReplayBuffer({ epoch: 'a1b2c3d4e5f6' })
    const shared = { event: { type: 'message', id: 'm1' } }
    const first = buf.record('person:ana', shared)
    const duplicate = buf.record('person:ana', shared)
    expect(duplicate).toBe(first)
    const second = buf.record('person:ana', { event: { type: 'message', id: 'm2' } })
    expect(second).toBe('a1b2c3d4e5f6:2')
    const res = buf.resume('person:ana', first!)
    expect(res.ok && res.events.map((e) => e.cursor)).toEqual([second])
  })

  it('enforces maxEvents, maxBytes, oversized event handling, epoch and format checks', () => {
    const byCount = new EventReplayBuffer({ epoch: '111111111111', maxEventsPerPrincipal: 2 })
    const a = byCount.record('owner', { event: { n: 1 } })!
    const b = byCount.record('owner', { event: { n: 2 } })!
    const c = byCount.record('owner', { event: { n: 3 } })!
    const d = byCount.record('owner', { event: { n: 4 } })!
    expect(byCount.resume('owner', a)).toEqual({ ok: false, reason: 'expired', cursor: d })
    const fromB = byCount.resume('owner', b)
    expect(fromB.ok && fromB.events.map((e) => e.cursor)).toEqual([c, d])

    // Oversized single event forces fallback for any earlier cursor.
    const byBytes = new EventReplayBuffer({ epoch: '222222222222', maxBytesPerPrincipal: 80 })
    const s1 = byBytes.record('owner', { event: { t: 'ok' } })!
    const s2 = byBytes.record('owner', { event: { t: 'x'.repeat(200) } })!
    expect(byBytes.resume('owner', s1)).toEqual({ ok: false, reason: 'expired', cursor: s2 })
    expect(byBytes.resume('owner', s2)).toEqual({ ok: true, events: [], cursor: s2, from: s2 })

    // Invalid format, wrong epoch (restart), and future sequence.
    expect(byCount.resume('owner', 'bad-cursor')).toEqual({ ok: false, reason: 'invalid', cursor: d })
    expect(byCount.resume('owner', '999999999999:2')).toEqual({ ok: false, reason: 'epoch', cursor: d })
    expect(byCount.resume('owner', '111111111111:99')).toEqual({ ok: false, reason: 'expired', cursor: d })
  })

  it('isolates principals strictly (owner vs member, person A vs person B), honors revoke and canDeliver', () => {
    const buf = new EventReplayBuffer({ epoch: 'abcdefabcdef' })
    const a1 = buf.record('person:a', { event: { secret: 'alice-1' } })!
    buf.record('person:a', { event: { secret: 'alice-2' } })
    const o1 = buf.record('owner', { event: { secret: 'owner-1' } })!
    buf.record('owner', { event: { secret: 'owner-2' } })

    // Person B tries to replay using Alice's cursor -> expired (zero leakage).
    expect(buf.resume('person:b', a1)).toEqual({ ok: false, reason: 'expired', cursor: 'abcdefabcdef:0' })

    // Even if Person B has more events than Alice, B only ever receives B's own events.
    buf.record('person:b', { event: { mine: 'bob-1' } })
    buf.record('person:b', { event: { mine: 'bob-2' } })
    const bTry = buf.resume('person:b', a1)
    expect(bTry.ok).toBe(true)
    if (bTry.ok) {
      expect(bTry.events.map((e) => JSON.parse(e.json))).toEqual([{ event: { mine: 'bob-2' } }])
      expect(bTry.events.some((e) => e.json.includes('alice'))).toBe(false)
    }

    // Owner vs member remain completely separate.
    const ownerRes = buf.resume('owner', o1)
    expect(ownerRes.ok && ownerRes.events.map((e) => JSON.parse(e.json))).toEqual([{ event: { secret: 'owner-2' } }])
    expect(buf.resume('person:a', o1).ok).toBe(true) // seq=1 exists in A's own buffer
    const aRes = buf.resume('person:a', o1)
    if (aRes.ok) {
      expect(aRes.events.every((e) => !e.json.includes('owner'))).toBe(true)
    }

    // canDeliver filters out events the viewer is no longer allowed to see.
    const filtered = buf.resume('person:a', a1, (msg) => {
      const m = msg as { event?: { secret?: string } }
      return m.event?.secret !== 'alice-2'
    })
    expect(filtered.ok && filtered.events).toEqual([])

    // Invalidation (role change / removal) rejects any pre-invalidation cursor, even after new events arrive.
    buf.invalidate('person:a')
    const afterRevoke = buf.record('person:a', { event: { secret: 'alice-3' } })!
    expect(buf.resume('person:a', a1)).toEqual({ ok: false, reason: 'revoked', cursor: afterRevoke })
    expect(buf.resume('person:a', afterRevoke)).toEqual({ ok: true, events: [], cursor: afterRevoke, from: afterRevoke })
  })

  it('expire marks an observation gap so pre-gap cursors never yield a false resumed count: 0', () => {
    const buf = new EventReplayBuffer({ epoch: 'cafebabecafe' })
    const e1 = buf.record('owner', { event: { n: 1 } })!
    buf.expire('owner')
    // Must report expired, never ok:true count:0.
    expect(buf.resume('owner', e1)).toEqual({ ok: false, reason: 'expired', cursor: e1 })

    // New events recorded after the gap remain resumable for new cursors, while pre-gap cursors stay expired.
    const e2 = buf.record('owner', { event: { n: 2 } })!
    const e3 = buf.record('owner', { event: { n: 3 } })!
    expect(buf.resume('owner', e1)).toEqual({ ok: false, reason: 'expired', cursor: e3 })
    const afterGap = buf.resume('owner', e2)
    expect(afterGap.ok && afterGap.events.map((e) => e.cursor)).toEqual([e3])

    // Revocation takes precedence over expiration.
    buf.invalidate('owner')
    expect(buf.resume('owner', e1)).toEqual({ ok: false, reason: 'revoked', cursor: e3 })
    expect(buf.resume('owner', e3)).toEqual({ ok: false, reason: 'revoked', cursor: e3 })
  })
})

describe('GET /events SSE delta resume (gzip server pipeline)', () => {
  let server: Server | undefined
  afterEach(() => new Promise<void>((done) => (server ? (server.closeAllConnections(), server.close(() => done())) : done())))

  it('replays missed events with ?since= and Last-Event-ID over gzip and enforces revocation', async () => {
    const replay = new EventReplayBuffer({ epoch: 'deadbeef0001' })
    const sinks = new Map<string, { principal: string; write: (msg: unknown) => void; serverClose: () => void }>()
    let nextId = 0

    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const who = req.headers['x-who'] === 'owner' ? 'owner' : `person:${String(req.headers['x-who'] ?? 'anon')}`
      const resumeCursor = parseResumeCursor(url.searchParams.get('since'), req.headers['last-event-id'])
      let clientClosed = false
      const line = openEventStream(
        res,
        { acceptEncoding: req.headers['accept-encoding'], userAgent: req.headers['user-agent'] },
        { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }
      )
      const id = `c${++nextId}`
      const write = (msg: unknown): void => {
        const text = messageJson(msg)
        if (isReplayableEvent(msg)) line.write(formatSseEvent(text, replay.record(who, msg)))
        else line.write(formatSseEvent(text))
      }
      const serverClose = (): void => {
        if (!clientClosed) replay.invalidate(who)
        sinks.delete(id)
        line.end()
      }
      sinks.set(id, { principal: who, write, serverClose })
      line.write(`event: hello\ndata: ${id}\n\n`)
      if (resumeCursor !== undefined) {
        const r = replay.resume(who, resumeCursor)
        if (r.ok) {
          line.write(`event: resumed\ndata: ${JSON.stringify({ since: resumeCursor, cursor: r.cursor, count: r.events.length })}\n\n`)
          for (const e of r.events) line.write(formatSseEvent(e.json, e.cursor))
        } else {
          line.write(`event: reset\ndata: ${JSON.stringify({ reason: r.reason, cursor: r.cursor })}\n\n`)
        }
      }
      req.on('close', () => {
        clientClosed = true
        sinks.delete(id)
        line.end()
      })
    })

    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    const { port } = server!.address() as AddressInfo

    const open = (
      path: string,
      headers: Record<string, string>,
      until: (raw: string) => boolean
    ): Promise<{ raw: string; encoding?: string }> =>
      new Promise((resolve, reject) => {
        const req = httpRequest(
          {
            host: '127.0.0.1',
            port,
            path,
            headers: { 'user-agent': 'Tucano/1.4.0', 'accept-encoding': 'gzip', ...headers }
          },
          (res: IncomingMessage) => {
            const encoding = res.headers['content-encoding']
            const body = encoding === 'gzip' ? res.pipe(createGunzip()) : res
            let raw = ''
            body.setEncoding('utf8')
            body.on('data', (chunk: string) => {
              raw += chunk
              if (until(raw)) {
                req.destroy()
                resolve({ raw, encoding })
              }
            })
            body.on('error', (err) => (raw && until(raw) ? resolve({ raw, encoding }) : reject(err)))
          }
        )
        req.on('error', (err) => (err.message.includes('socket hang up') ? undefined : reject(err)))
        req.end()
      })

    // 1. Fresh connection without cursor: no resumed/reset frames; RPC responses have no id.
    const firstPromise = open('/events', { 'x-who': 'alice' }, (t) => t.includes('"m1"'))
    await new Promise((r) => setTimeout(r, 30))
    const c1 = sinks.get('c1')!
    c1.write({ id: 99, result: { snapshot: true } })
    c1.write({ event: { type: 'message', id: 'm1' } })
    const first = await firstPromise
    expect(first.encoding).toBe('gzip')
    const firstFrames = parseSseFrames(first.raw)
    expect(firstFrames.some((f) => f.event === 'resumed' || f.event === 'reset')).toBe(false)
    const rpcFrame = firstFrames.find((f) => f.data.includes('"snapshot":true'))
    expect(rpcFrame?.id).toBeUndefined()
    const m1Frame = firstFrames.find((f) => f.data.includes('"m1"'))
    expect(m1Frame?.id).toBe('deadbeef0001:1')

    // Client disconnect must not invalidate the replay buffer.
    await new Promise((r) => setTimeout(r, 30))
    replay.record('person:alice', { event: { type: 'message', id: 'm2' } })
    replay.record('person:alice', { event: { type: 'message', id: 'm3' } })

    // 2. Reconnect with ?since= receives ONLY m2 and m3.
    const resumed = await open('/events?since=' + encodeURIComponent(m1Frame!.id!), { 'x-who': 'alice' }, (t) => t.includes('"m3"'))
    const resumedFrames = parseSseFrames(resumed.raw)
    expect(resumedFrames[1]?.event).toBe('resumed')
    expect(JSON.parse(resumedFrames[1]!.data)).toEqual({
      since: 'deadbeef0001:1',
      cursor: 'deadbeef0001:3',
      count: 2
    })
    expect(resumedFrames.slice(2).map((f) => JSON.parse(f.data).event.id)).toEqual(['m2', 'm3'])

    // 3. Reconnect with HTTP Last-Event-ID header at latest cursor receives count: 0.
    const upToDate = await open('/events', { 'x-who': 'alice', 'last-event-id': 'deadbeef0001:3' }, (t) => t.includes('event: resumed'))
    expect(JSON.parse(parseSseFrames(upToDate.raw)[1]!.data)).toEqual({
      since: 'deadbeef0001:3',
      cursor: 'deadbeef0001:3',
      count: 0
    })

    // 4. Cross-user isolation: bob cannot replay alice's cursor.
    const cross = await open('/events?since=' + encodeURIComponent(m1Frame!.id!), { 'x-who': 'bob' }, (t) => t.includes('event: reset'))
    expect(JSON.parse(parseSseFrames(cross.raw)[1]!.data).reason).toBe('expired')

    // 5. Server-side close (permission revocation) invalidates cursor -> reason: 'revoked'.
    const liveEnded = new Promise<void>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path: '/events',
          headers: { 'user-agent': 'Tucano/1.4.0', 'accept-encoding': 'gzip', 'x-who': 'alice' }
        },
        (res: IncomingMessage) => {
          const body = res.headers['content-encoding'] === 'gzip' ? res.pipe(createGunzip()) : res
          body.resume()
          body.on('end', () => resolve())
          body.on('error', reject)
        }
      )
      req.on('error', reject)
      req.end()
    })
    for (let i = 0; i < 50 && ![...sinks.values()].some((s) => s.principal === 'person:alice'); i++) {
      await new Promise((r) => setTimeout(r, 10))
    }
    const liveSink = [...sinks.values()].find((s) => s.principal === 'person:alice')!
    liveSink.serverClose()
    await liveEnded
    const revoked = await open('/events?since=' + encodeURIComponent('deadbeef0001:3'), { 'x-who': 'alice' }, (t) => t.includes('event: reset'))
    expect(JSON.parse(parseSseFrames(revoked.raw)[1]!.data).reason).toBe('revoked')
  })
})

describe('HomeLink SSE delta resume', () => {
  let dir = ''
  let link: HomeLink | undefined
  afterEach(async () => {
    await link?.stop()
    link = undefined
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  function setupHomeLink(resumeGraceMs?: number) {
    dir = mkdtempSync(join(tmpdir(), 'home-resume-'))
    const owner: Person = { id: 'owner-1', name: 'Eduardo', role: 'owner' } as Person
    const key = `p_${'r'.repeat(43)}`
    let openCount = 0
    let activeOnMessage: ((m: unknown) => void) | undefined
    let activeOnClose: (() => void) | undefined
    let portClosed = false
    const core: HomeCore = {
      auth: async (k) => (k === key ? owner : undefined),
      deviceKey: async () => key,
      docFile: async () => undefined,
      dataDir: () => dir,
      open: (_person, onMessage, o) => {
        openCount++
        portClosed = false
        activeOnMessage = onMessage
        activeOnClose = o?.onClose
        return {
          post: () => {},
          close: () => {
            if (portClosed) return
            portClosed = true
            activeOnMessage = undefined
            activeOnClose?.()
          }
        }
      }
    }
    const tls = makeCertificate('Tucano', ['localhost'])
    const makeLink = () => new HomeLink({ tls, codesFile: join(dir, 'codes.json'), core: () => core, ...(resumeGraceMs !== undefined ? { resumeGraceMs } : {}) })
    link = makeLink()
    return {
      key,
      makeLink,
      get openCount() {
        return openCount
      },
      get portClosed() {
        return portClosed
      },
      emit: (m: unknown) => activeOnMessage?.(m),
      coreClose: () => {
        portClosed = true
        activeOnClose?.()
      }
    }
  }

  const readStream = (port: number, key: string, path: string, headers: Record<string, string>, until: (raw: string) => boolean): Promise<string> =>
    new Promise((resolve, reject) => {
      const req = httpsRequest(
        { host: '127.0.0.1', port, path, rejectUnauthorized: false, headers: { cookie: `tucano=${key}`, ...headers } },
        (res) => {
          let raw = ''
          res.on('data', (c) => {
            raw += c
            if (until(raw)) {
              req.destroy()
              resolve(raw)
            }
          })
        }
      )
      req.on('error', (err) => (err.message.includes('socket hang up') ? undefined : reject(err)))
      req.end()
    })

  it('buffers offline events while 0 clients are connected, reuses the retained port, and supports deliver()', async () => {
    const h = setupHomeLink(5_000)
    const port = await link!.start(47410, '127.0.0.1')

    const firstPromise = readStream(port, h.key, '/events', {}, (t) => t.includes('"e2"'))
    for (let i = 0; i < 50 && link!.connected < 1; i++) await new Promise((r) => setTimeout(r, 10))
    h.emit({ id: 1, result: { ok: true } })
    h.emit({ event: { type: 'delta', id: 'e1' } })
    h.emit({ event: { type: 'delta', id: 'e2' } })
    const first = parseSseFrames(await firstPromise)
    expect(first.some((f) => f.event === 'resumed' || f.event === 'reset')).toBe(false)
    const e1 = first.find((f) => f.data.includes('"e1"'))!
    const e2 = first.find((f) => f.data.includes('"e2"'))!
    expect(e1.id).toBeTruthy()
    expect(e2.id).toBeTruthy()
    expect(first.find((f) => f.data.includes('"result"'))?.id).toBeUndefined()

    // Wait until the sole client is fully gone (0 connected clients!).
    for (let i = 0; i < 50 && link!.connected > 0; i++) await new Promise((r) => setTimeout(r, 10))
    expect(link!.connected).toBe(0)
    expect(h.portClosed).toBe(false) // retained in buffering-only mode!

    // Emit events AND a notification while ZERO clients are connected.
    h.emit({ event: { type: 'delta', id: 'offline-1' } })
    link!.deliver({ notify: { title: 'offline-note' } })
    h.emit({ event: { type: 'delta', id: 'offline-2' } })

    // Reconnect via ?since=e2 -> MUST receive all 3 offline events, reusing the exact same port (openCount === 1).
    const resumed = parseSseFrames(
      await readStream(port, h.key, '/events?since=' + encodeURIComponent(e2.id!), {}, (t) => t.includes('"offline-2"'))
    )
    expect(h.openCount).toBe(1)
    expect(resumed[1]?.event).toBe('resumed')
    const meta = JSON.parse(resumed[1]!.data) as { since: string; cursor: string; count: number }
    expect(meta.since).toBe(e2.id)
    expect(meta.count).toBe(3)
    expect(resumed.slice(2).map((f) => JSON.parse(f.data))).toEqual([
      { event: { type: 'delta', id: 'offline-1' } },
      { notify: { title: 'offline-note' } },
      { event: { type: 'delta', id: 'offline-2' } }
    ])

    // Reconnect via Last-Event-ID at e1 receives e2 + all 3 offline events (4 total).
    for (let i = 0; i < 50 && link!.connected > 0; i++) await new Promise((r) => setTimeout(r, 10))
    const viaHeader = parseSseFrames(await readStream(port, h.key, '/events', { 'last-event-id': e1.id! }, (t) => t.includes('"offline-2"')))
    expect(h.openCount).toBe(1)
    expect(JSON.parse(viaHeader[1]!.data).count).toBe(4)
  })

  it('returns reset(expired) after graceMs elapses instead of a false resumed count: 0', async () => {
    const h = setupHomeLink(40)
    const port = await link!.start(47420, '127.0.0.1')

    const firstPromise = readStream(port, h.key, '/events', {}, (t) => t.includes('"e1"'))
    for (let i = 0; i < 50 && link!.connected < 1; i++) await new Promise((r) => setTimeout(r, 10))
    h.emit({ event: { type: 'delta', id: 'e1' } })
    const e1 = parseSseFrames(await firstPromise).find((f) => f.data.includes('"e1"'))!

    // Let grace period expire while 0 clients are connected.
    for (let i = 0; i < 50 && !h.portClosed; i++) await new Promise((r) => setTimeout(r, 15))
    expect(h.portClosed).toBe(true)

    const afterExpire = parseSseFrames(
      await readStream(port, h.key, '/events?since=' + encodeURIComponent(e1.id!), {}, (t) => t.includes('event: reset'))
    )
    expect(JSON.parse(afterExpire[1]!.data).reason).toBe('expired')
  })

  it('returns reset(revoked) when the core closes the retained port during the grace period', async () => {
    const h = setupHomeLink(5_000)
    const port = await link!.start(47430, '127.0.0.1')

    const firstPromise = readStream(port, h.key, '/events', {}, (t) => t.includes('"e1"'))
    for (let i = 0; i < 50 && link!.connected < 1; i++) await new Promise((r) => setTimeout(r, 10))
    h.emit({ event: { type: 'delta', id: 'e1' } })
    const e1 = parseSseFrames(await firstPromise).find((f) => f.data.includes('"e1"'))!

    // Wait for disconnect (port stays retained in buffering-only mode).
    for (let i = 0; i < 50 && link!.connected > 0; i++) await new Promise((r) => setTimeout(r, 10))
    expect(h.portClosed).toBe(false)

    // Core revokes the person/device while offline -> must invalidate replay buffer immediately.
    h.coreClose()

    const afterRevoke = parseSseFrames(
      await readStream(port, h.key, '/events?since=' + encodeURIComponent(e1.id!), {}, (t) => t.includes('event: reset'))
    )
    expect(JSON.parse(afterRevoke[1]!.data).reason).toBe('revoked')
  })

  it('rotates epoch on HomeLink stop() + start() so stale cursors receive reset(epoch)', async () => {
    const h = setupHomeLink(5_000)
    const port = await link!.start(47440, '127.0.0.1')

    const firstPromise = readStream(port, h.key, '/events', {}, (t) => t.includes('"e1"'))
    for (let i = 0; i < 50 && link!.connected < 1; i++) await new Promise((r) => setTimeout(r, 10))
    h.emit({ event: { type: 'delta', id: 'e1' } })
    const e1 = parseSseFrames(await firstPromise).find((f) => f.data.includes('"e1"'))!

    await link!.stop()
    const restartedPort = await link!.start(47440, '127.0.0.1')
    const afterRestart = parseSseFrames(
      await readStream(restartedPort, h.key, '/events?since=' + encodeURIComponent(e1.id!), {}, (t) => t.includes('event: reset'))
    )
    expect(JSON.parse(afterRestart[1]!.data).reason).toBe('epoch')
  })
})
