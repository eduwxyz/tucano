// Connecting an Apple Watch by a 6-digit code (src/server/pair-watch.ts): the code, the claim, the one key
// the watch gets, and the limits that keep the codes from being guessed or flooded.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Doors } from '../src/server/guard'
import { watchPairClaim, watchPairPublic, WatchPairs, WATCH_LABEL, type WatchPairDoor } from '../src/server/pair-watch'

describe('WatchPairs', () => {
  it('makes a 6-digit code that lasts 5 minutes, and never gives two waiting watches the same one', () => {
    const pairs = new WatchPairs(() => 1_000_000)
    const made = Array.from({ length: 50 }, () => pairs.start()!)
    for (const m of made) {
      expect(m.short).toMatch(/^\d{6}$/)
      expect(m.expiresAt).toBe(1_000_000 + 5 * 60_000)
    }
    expect(new Set(made.map((m) => m.short)).size).toBe(50)
    expect(new Set(made.map((m) => m.pairId)).size).toBe(50)
  })

  it('finds the watch by its digits, only once', () => {
    const pairs = new WatchPairs()
    const { pairId, short } = pairs.start()!
    expect(pairs.find('12345')).toBeUndefined()
    expect(pairs.find(123456)).toBeUndefined()
    expect(pairs.find(short)).toBe(pairId)
    expect(pairs.find(short)).toBeUndefined() // being claimed: no second claim
    pairs.release(pairId)
    expect(pairs.find(short)).toBe(pairId) // the key failed: the code is good again
  })

  it('forgets a code after 5 minutes', () => {
    let now = 0
    const pairs = new WatchPairs(() => now)
    const { pairId, short } = pairs.start()!
    now = 5 * 60_000 + 1
    expect(pairs.find(short)).toBeUndefined()
    expect(pairs.poll(pairId)).toEqual({ status: 410 })
  })

  it('answers the watch: waiting, then the key once, then gone', () => {
    const pairs = new WatchPairs()
    const { pairId, short } = pairs.start()!
    expect(pairs.poll(pairId)).toEqual({ status: 202 })
    pairs.give(pairs.find(short)!, 'p_key')
    expect(pairs.poll(pairId)).toEqual({ status: 200, key: 'p_key' })
    expect(pairs.poll(pairId)).toEqual({ status: 410 })
    expect(pairs.poll(42)).toEqual({ status: 410 })
  })

  it('keeps a key made at the last second for the watch\'s next poll', () => {
    let now = 0
    const pairs = new WatchPairs(() => now)
    const { pairId, short } = pairs.start()!
    now = 5 * 60_000 - 1
    pairs.give(pairs.find(short)!, 'k')
    now = 5 * 60_000 + 30_000 // the code itself has run out, the key has not
    expect(pairs.poll(pairId)).toEqual({ status: 200, key: 'k' })
  })

  it('refuses a new code when 200 watches are already waiting', () => {
    const pairs = new WatchPairs()
    for (let i = 0; i < 200; i++) expect(pairs.start()).toBeDefined()
    expect(pairs.start()).toBeUndefined()
  })
})

describe('the watch pairing doors over HTTP', () => {
  let server: Server | undefined
  afterEach(() => void server?.close())

  const serve = async (door: WatchPairDoor, person: string | null = 'bia'): Promise<string> => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://x')
      const ip = String(req.headers['x-ip'] ?? '1.1.1.1')
      if (url.pathname === '/pair/watch/claim') return void watchPairClaim(door, req, res, ip, person)
      if (!watchPairPublic(door, req, res, url, ip)) res.writeHead(404).end()
    })
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }
  const make = (mint: WatchPairDoor['mint'] = async () => 'p_made'): WatchPairDoor => ({ pairs: new WatchPairs(), doors: new Doors(), mint })
  const post = (base: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })

  it('start → claim with the digits → poll gives the watch its key, made for that person with the watch label', async () => {
    const minted: [string | null, string][] = []
    const base = await serve(make(async (p, l) => (minted.push([p, l]), 'p_abc')), 'bia')
    const start = (await (await post(base, '/pair/watch/start')).json()) as { pairId: string; short: string }
    expect(start.short).toMatch(/^\d{6}$/)
    expect((await fetch(`${base}/pair/watch/poll?pairId=${start.pairId}`)).status).toBe(202)
    const spaced = `${start.short.slice(0, 3)} ${start.short.slice(3)}` // typed with a space, as a person would
    const claim = await post(base, '/pair/watch/claim', { short: spaced })
    expect(claim.status).toBe(200)
    expect(minted).toEqual([['bia', WATCH_LABEL]])
    const poll = await fetch(`${base}/pair/watch/poll?pairId=${start.pairId}`)
    expect(await poll.json()).toEqual({ key: 'p_abc' })
    expect((await fetch(`${base}/pair/watch/poll?pairId=${start.pairId}`)).status).toBe(410)
  })

  it('answers a wrong code with 410 and counts it against that address', async () => {
    const door = make()
    const base = await serve(door)
    const wrong = await post(base, '/pair/watch/claim', { short: '000000' }, { 'x-ip': '9.9.9.9' })
    expect(wrong.status).toBe(410)
    expect(((await wrong.json()) as { error: string }).error).toContain('código')
    expect(door.doors.blocked('join', '9.9.9.9')).toBe(false)
    for (let i = 0; i < 19; i++) door.doors.fail('join', '9.9.9.9')
    expect(door.doors.blocked('join', '9.9.9.9')).toBe(true)
    // Blocked: even the right code waits.
    const { short } = (await (await post(base, '/pair/watch/start')).json()) as { short: string }
    expect((await post(base, '/pair/watch/claim', { short }, { 'x-ip': '9.9.9.9' })).status).toBe(429)
    expect((await post(base, '/pair/watch/start', undefined, { 'x-ip': '9.9.9.9' })).status).toBe(429)
  })

  it('refuses a claim from another site, and a body that is not JSON', async () => {
    const base = await serve(make())
    expect((await post(base, '/pair/watch/claim', { short: '123456' }, { origin: 'https://evil.example' })).status).toBe(403)
    const bad = await fetch(`${base}/pair/watch/claim`, { method: 'POST', body: 'not json' })
    expect(bad.status).toBe(400)
  })

  it('frees the code when the key cannot be made, so the person can type it again', async () => {
    let ok = false
    const base = await serve(make(async () => (ok ? 'p_k' : undefined)))
    const { short } = (await (await post(base, '/pair/watch/start')).json()) as { short: string }
    expect((await post(base, '/pair/watch/claim', { short })).status).toBe(503)
    ok = true
    expect((await post(base, '/pair/watch/claim', { short })).status).toBe(200)
  })

  it('lets one address start only 10 codes in a window', async () => {
    const base = await serve(make())
    const ip = { 'x-ip': '7.7.7.7' }
    for (let i = 0; i < 10; i++) expect((await post(base, '/pair/watch/start', undefined, ip)).status).toBe(200)
    expect((await post(base, '/pair/watch/start', undefined, ip)).status).toBe(429)
    expect((await post(base, '/pair/watch/start', undefined, { 'x-ip': '7.7.7.8' })).status).toBe(200)
  })

  it('pauses every claim after 50 wrong codes from anywhere', async () => {
    vi.resetModules() // the count is module state: start it from zero
    const fresh = await import('../src/server/pair-watch')
    const door: WatchPairDoor = { pairs: new fresh.WatchPairs(), doors: new Doors(), mint: async () => 'k' }
    server = createServer((req, res) => void fresh.watchPairClaim(door, req, res, String(req.headers['x-ip']), null))
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    for (let i = 0; i < 50; i++) expect((await post(base, '/', { short: '000000' }, { 'x-ip': `10.0.0.${i}` })).status).toBe(410)
    expect((await post(base, '/', { short: '000000' }, { 'x-ip': '10.1.1.1' })).status).toBe(429)
  })
})
