import { request, createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createGunzip } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isPage, isPhone, messageJson, openEventStream, phoneApp, type EventStream } from '../src/server/event-stream'

const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const DESKTOP = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Tucano/0.6.0 Chrome/138.0 Electron/37.2.0 Safari/537.36'
const IPHONE = 'Tucano/12 CFNetwork/1568.100.1 Darwin/24.0.0' // URLSession's own: the app and its build
const IPHONE_BEFORE = 'Tucano/11 CFNetwork/1568.100.1 Darwin/24.0.0' // 1.3.0
const ANDROID = 'Tucano/1.4.0' // React Native's: the app's name and version
const ANDROID_BEFORE = 'okhttp/5.5.1' // the app before React Native

let server: Server | undefined
afterEach(() => vi.unstubAllEnvs())
afterEach(() => new Promise<void>((done) => (server ? (server.closeAllConnections(), server.close(() => done())) : done())))

// A server whose one stream the test writes to, and a client reading it as a page would: chunk by chunk,
// decompressing as it goes. `text()` is what has come so far.
async function line(headers: Record<string, string>): Promise<{ stream: EventStream; encoding: string | undefined; text: () => string; until: (s: string) => Promise<void> }> {
  let stream!: EventStream
  const opened = new Promise<void>((ready) => {
    server = createServer((req, res) => {
      stream = openEventStream(res, { acceptEncoding: req.headers['accept-encoding'], userAgent: req.headers['user-agent'] }, { 'content-type': 'text/event-stream' })
      ready()
    })
  })
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  const { port } = server!.address() as AddressInfo
  let got = ''
  const waiters: (() => void)[] = []
  const res = await new Promise<import('node:http').IncomingMessage>((r) => request({ port, host: '127.0.0.1', path: '/events', headers }, r).end())
  const body = res.headers['content-encoding'] === 'gzip' ? res.pipe(createGunzip()) : res
  body.setEncoding('utf8')
  body.on('data', (c: string) => {
    got += c
    waiters.splice(0).forEach((w) => w())
  })
  await opened
  const until = async (s: string): Promise<void> => {
    const by = Date.now() + 2000
    while (!got.includes(s)) {
      if (Date.now() > by) throw new Error(`never came: ${s}`)
      await new Promise<void>((r) => (waiters.push(r), setTimeout(r, 50)))
    }
  }
  return { stream, encoding: res.headers['content-encoding'], text: () => got, until }
}

describe("a page's or a phone's event stream", () => {
  it('tells a page (a browser, the desktop app) from the phone apps by the user agent', () => {
    expect(isPage(BROWSER)).toBe(true)
    expect(isPage(DESKTOP)).toBe(true)
    for (const phone of [IPHONE, IPHONE_BEFORE, ANDROID, ANDROID_BEFORE]) {
      expect(isPage(phone)).toBe(false)
      expect(isPhone(phone)).toBe(true)
    }
    for (const other of [BROWSER, DESKTOP, 'curl/8.7.1', 'node', undefined]) expect(isPhone(other)).toBe(false)
    expect(isPage(undefined)).toBe(false)
  })

  it('names the app a phone runs, but not one from before those whose code was read: that one gets what it always got', () => {
    const named = { [IPHONE]: 'ios', 'Tucano/130.1 CFNetwork/3860.500.112 Darwin/25.3.0': 'ios', [IPHONE_BEFORE]: undefined, [ANDROID]: 'android', [ANDROID_BEFORE]: undefined, [DESKTOP]: undefined, 'Tucano/12': undefined }
    for (const [ua, app] of Object.entries(named)) expect([ua, phoneApp(ua)]).toEqual([ua, app])
    expect(phoneApp(undefined)).toBeUndefined()
  })

  it.each([
    ['a page', DESKTOP, 'gzip, deflate, br'],
    ['the iPhone app', IPHONE, 'gzip, deflate, br'],
    ['the Android app', ANDROID, 'gzip'],
    ['the Android app from before', ANDROID_BEFORE, 'gzip']
  ])('goes compressed to %s, and each event arrives at once, whole, while the line stays open', async (_, userAgent, accept) => {
    const l = await line({ 'user-agent': userAgent, 'accept-encoding': accept })
    expect(l.stream.compressed).toBe(true)
    expect(l.encoding).toBe('gzip')
    l.stream.write('event: hello\ndata: abc\n\n')
    await l.until('data: abc\n\n')
    const big = JSON.stringify({ id: 1, result: { messages: Array.from({ length: 3000 }, (_, i) => ({ id: i, text: 'mensagem '.repeat(20) })) } })
    l.stream.write(`data: ${big}\n\n`)
    await l.until(`${big}\n\n`)
    l.stream.write('event: ping\ndata: \n\n')
    await l.until('event: ping')
    expect(l.text()).toBe(`event: hello\ndata: abc\n\ndata: ${big}\n\nevent: ping\ndata: \n\n`)
    l.stream.end()
  })

  it('goes as it is to whoever takes no gzip, and to a client it does not know', async () => {
    const each: Record<string, string>[] = [{ 'user-agent': BROWSER, 'accept-encoding': 'identity' }, { 'user-agent': ANDROID }, { 'user-agent': 'python-requests/2.32', 'accept-encoding': 'gzip, deflate' }]
    for (const headers of each) {
      const l = await line(headers)
      expect(l.stream.compressed).toBe(false)
      expect(l.encoding).toBeUndefined()
      l.stream.write('event: hello\ndata: x\n\n')
      await l.until('data: x\n\n')
      l.stream.end()
      server!.closeAllConnections()
      await new Promise<void>((r) => server!.close(() => r()))
      server = undefined
    }
  })

  it('goes as it is to the phones on a server told so (TUCANO_PHONE_GZIP=0), and still compressed to a page', async () => {
    vi.stubEnv('TUCANO_PHONE_GZIP', '0')
    for (const [userAgent, compressed] of [[IPHONE, false], [IPHONE_BEFORE, false], [ANDROID, false], [ANDROID_BEFORE, false], [BROWSER, true]] as const) {
      const l = await line({ 'user-agent': userAgent, 'accept-encoding': 'gzip, deflate' })
      expect([userAgent, l.stream.compressed, l.encoding]).toEqual([userAgent, compressed, compressed ? 'gzip' : undefined])
      l.stream.write('data: 1\n\n')
      await l.until('data: 1\n\n')
      l.stream.end()
      server!.closeAllConnections()
      await new Promise<void>((r) => server!.close(() => r()))
      server = undefined
    }
  })

  it('writes nothing after it ended, and ending twice is fine', async () => {
    const each: Record<string, string>[] = [{ 'user-agent': BROWSER, 'accept-encoding': 'gzip' }, { 'user-agent': ANDROID, 'accept-encoding': 'gzip' }, { 'user-agent': ANDROID }]
    for (const headers of each) {
      const l = await line(headers)
      l.stream.write('data: 1\n\n')
      await l.until('data: 1')
      l.stream.end()
      l.stream.end()
      expect(() => l.stream.write('data: 2\n\n')).not.toThrow()
      await new Promise((r) => setTimeout(r, 100))
      expect(l.text()).toBe('data: 1\n\n')
      server!.closeAllConnections()
      await new Promise<void>((r) => server!.close(() => r()))
      server = undefined
    }
  })

  it('opens nothing for a page that left while it was being signed in', () => {
    const res = { destroyed: true, closed: true, writeHead: () => { throw new Error('no headers for a closed line') } } as unknown as import('node:http').ServerResponse
    const s = openEventStream(res, { userAgent: BROWSER, acceptEncoding: 'gzip' }, {})
    expect(s.compressed).toBe(false)
    expect(() => (s.write('data: x\n\n'), s.end())).not.toThrow()
  })
})

describe('the text of what the core sends a page', () => {
  // Counts how many times it's written out.
  const counted = (value: unknown): { value: unknown; times: () => number } => {
    let n = 0
    return { value: { toJSON: () => (n++, value) }, times: () => n }
  }

  it('is the same bytes as ever, made once for an event that goes to many pages', () => {
    const said = counted({ type: 'delta', id: 'm1', text: 'olá, “mundo” 🦜\n' })
    const wire = { event: said.value }
    const pages = Array.from({ length: 50 }, () => messageJson(wire))
    expect(new Set(pages)).toEqual(new Set([JSON.stringify({ event: { type: 'delta', id: 'm1', text: 'olá, “mundo” 🦜\n' } })]))
    expect(said.times()).toBe(1)
  })

  it('is each object’s own: one that only looks like another, or changed since, is never sent in its place', () => {
    const a = { event: { type: 'conversation', unread: 1 } }, b = { event: { type: 'conversation', unread: 2 } }
    expect([a, b, a, b].map((x) => JSON.parse(messageJson(x)).event.unread)).toEqual([1, 2, 1, 2])
    const event = { type: 'message', text: 'um' }
    expect(messageJson({ event })).toContain('"um"')
    event.text = 'dois' // the core goes on writing the same message: each time it's sent is an object of its own
    expect(messageJson({ event })).toContain('"dois"')
  })

  it('an answer to a call isn’t kept: only its page asked for it, and it can be the whole workspace', () => {
    const snapshot = counted({ messages: [] })
    const answer = { id: 1, result: snapshot.value }
    expect(messageJson(answer)).toBe('{"id":1,"result":{"messages":[]}}')
    messageJson(answer)
    expect(snapshot.times()).toBe(2)
  })
})
