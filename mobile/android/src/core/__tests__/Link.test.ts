import { createHash } from 'node:crypto'
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, test } from 'vitest'
import { type Http, fetchHttp } from '../Http'
import { delay, L } from '../L'
import { Channel, Link } from '../Link'
import { Artifact, type JSON, Skill, Snapshot, encodeJSON, obj, parseJSON, plain } from '../Models'
import { Pin } from '../Pin'
import type { Incoming } from '../Wire'
import { receiveWithin } from './live'

/**
 * A Tucano server as the Link sees it (src/server/index.ts): GET /events with a hello and the
 * answers, POST /rpc?c=<stream>, /viewing, /upload, files. (Over plain http: the certificate of a
 * computer at home is checked natively, see the pin test below.)
 */
class FakeServer {
  readonly token = 'secret-token-for-tests'
  eventsStatus = 200
  /** The line is taken and never answered (a path that swallows it). */
  eventsHang = false
  /** Attempts to open the line. */
  opens = 0
  /** The core's answer to a method: the fields after "id" (null: it never answers). */
  answer: (method: string, params: JSON | undefined) => string | null = () => '"result":{"ok":true}'
  /** Streams /rpc no longer knows (410). */
  readonly gone = new Set<string>()
  /** (stream, request) */
  readonly calls: [string, JSON][] = []
  readonly viewing: [string, JSON][] = []
  /** Their queries. */
  readonly uploads: string[] = []
  uploadStatus = 200
  private readonly streams = new Map<string, ServerResponse>()
  private made = 0
  private readonly server: Server
  origin = ''

  constructor() {
    this.server = createServer((req, res) => {
      this.handle(req, res).catch(() => res.destroy())
    })
  }

  async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve))
    this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
    return this
  }

  private signedIn(req: IncomingMessage): boolean {
    return req.headers.cookie === `tucano=${this.token}`
  }

  private static rawQuery(req: IncomingMessage): string | null {
    const q = (req.url ?? '').indexOf('?')
    return q < 0 ? null : (req.url ?? '').slice(q + 1)
  }

  private static query(req: IncomingMessage, name: string): string | null {
    const part = FakeServer.rawQuery(req)?.split('&').find((p) => p.startsWith(`${name}=`))
    return part === undefined ? null : part.slice(part.indexOf('=') + 1)
  }

  private static async body(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    return Buffer.concat(chunks)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.signedIn(req)) {
      res.writeHead(401).end()
      return
    }
    const path = (req.url ?? '').split('?')[0]
    switch (path) {
      case '/events': {
        this.opens += 1
        if (this.eventsHang) return // never answered
        if (this.eventsStatus !== 200) {
          res.writeHead(this.eventsStatus).end()
          return
        }
        this.made += 1
        const id = `c${this.made}`
        this.streams.set(id, res)
        res.on('close', () => {
          if (this.streams.get(id) === res) this.streams.delete(id)
        })
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write(`event: hello\ndata: ${id}\n\n`)
        return
      }
      case '/rpc': {
        const c = FakeServer.query(req, 'c') ?? ''
        const stream = this.streams.get(c)
        const body = await FakeServer.body(req)
        if (stream === undefined || this.gone.has(c)) {
          res.writeHead(410).end()
          return
        }
        const request = parseJSON(body.toString('utf8'))
        this.calls.push([c, request])
        res.writeHead(204).end()
        const o = obj(request)!
        const fields = this.answer(plain(o.method)!, o.params)
        if (fields === null) return
        stream.write(`data: {"id":${plain(o.id)},${fields}}\n\n`)
        return
      }
      case '/viewing': {
        const c = FakeServer.query(req, 'c') ?? ''
        const body = await FakeServer.body(req)
        if (!this.streams.has(c) || this.gone.has(c)) {
          res.writeHead(410).end()
          return
        }
        this.viewing.push([c, parseJSON(body.toString('utf8'))])
        res.writeHead(204).end()
        return
      }
      case '/upload': {
        this.uploads.push(FakeServer.rawQuery(req) ?? '')
        await FakeServer.body(req)
        if (this.uploadStatus !== 200) {
          res.writeHead(this.uploadStatus).end()
          return
        }
        const body = Buffer.from('{"path":"~/Enviados/a.txt"}')
        res.writeHead(200, { 'Content-Length': body.length }).end(body)
        return
      }
      case '/artifact/a1/foto%20nova.png':
      case '/artifact/a1/foto nova.png':
        res.writeHead(200, { 'Content-Length': 4 }).end(Buffer.from([1, 2, 3, 4]))
        return
      default:
        res.writeHead(404).end()
    }
  }

  /** Something down the stream, as the server writes it. */
  push(stream: string, chunk: string): void {
    this.streams.get(stream)?.write(chunk)
  }

  close(): void {
    for (const s of this.streams.values()) s.end()
    this.server.closeAllConnections()
    this.server.close()
  }
}

describe('LinkTests', { timeout: 30_000 }, () => {
  const closing: { close(): void }[] = []
  afterEach(() => {
    for (const c of closing.splice(0)) c.close()
    L.translate = (s) => s
    Pin.install = null
  })

  const server = async () => {
    const s = await new FakeServer().start()
    closing.push(s)
    return s
  }

  const link = (origin: string, token: string, pin: string | null = null, opening = Link.OPENING) => new Link(origin, token, pin, opening, fetchHttp)

  const next = async (events: Channel<Incoming>): Promise<Incoming> => {
    const i = await receiveWithin(events, 10_000)
    if (i === null) throw new Error('nothing came down in 10 s')
    return i
  }

  /** What a promise failed with (null when it didn't). */
  const failure = async (p: Promise<unknown>): Promise<unknown> => p.then(() => null, (e: unknown) => e)

  /** A line handed over in the pieces the test chooses, as a network cuts it anywhere (null: the body ended). */
  const pieces = () => {
    const queue: (string | null)[] = []
    let waiter: ((piece: string | null) => void) | null = null
    const push = (piece: string | null) => {
      const w = waiter
      waiter = null
      if (w !== null) w(piece)
      else queue.push(piece)
    }
    const http: Http = {
      request: async () => ({ status: 204, text: '', bytes: new Uint8Array(0) }),
      stream: async (r) => {
        r.signal?.addEventListener('abort', () => push(null), { once: true })
        return { status: 200, read: () => (queue.length > 0 ? Promise.resolve(queue.shift()!) : new Promise((resolve) => (waiter = resolve))), close: () => {} }
      },
    }
    return { push, link: new Link('http://tucano.test', 'k', null, Link.OPENING, http) }
  }

  test("a call's answer comes down the stream, and a snapshot's is marked there", async () => {
    const s = await server()
    const l = link(s.origin, s.token)
    const events = l.incoming()
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    expect(await l.call('snapshot')).toEqual({ ok: true })
    expect(await next(events)).toEqual({ kind: 'synced' })
    s.push('c1', 'event: ping\ndata: \n\n')
    expect(await next(events)).toEqual({ kind: 'ping' }) // the answer itself never reaches the stream
    await l.call('wiki', { x: 1 })
    s.push('c1', 'data: {"event":{"type":"wiki"}}\n\n')
    expect(await next(events)).toEqual({ kind: 'event', event: { kind: 'wiki' } }) // no Synced for another method
    expect(encodeJSON(s.calls[0][1])).toBe('{"id":1,"method":"snapshot"}') // no params when there are none
    expect(encodeJSON(s.calls[1][1])).toBe('{"id":2,"method":"wiki","params":{"x":1}}')
    expect(l.quiet()).toBeLessThan(5)
    l.stop()
    expect(l.quiet()).toBe(Infinity)
    events.cancel()
  })

  test('events come whole wherever the line was cut into pieces', async () => {
    const { push, link: l } = pieces()
    const events = l.incoming()
    // Inside a word, between a line's \r and its \n, with two events in one piece, at a blank line.
    for (const piece of ['event: hel', 'lo\r', '\ndata: c1\r\n\r\n', 'event: ping\ndata: \n\ndata: {"event":', '{"type":', '"wiki"}}\n', '\n']) push(piece)
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    expect(await next(events)).toEqual({ kind: 'ping' })
    expect(await next(events)).toEqual({ kind: 'event', event: { kind: 'wiki' } })
    // The body ends on a line with no newline: read too (here the blank line that ends the event).
    for (const piece of ['event: ping\r\ndata: \r\n', '\r', null]) push(piece)
    expect(await next(events)).toEqual({ kind: 'ping' })
    l.stop()
    events.cancel()
  })

  test('a long line is read once, not once again for every piece that brings it', async () => {
    const { push, link: l } = pieces()
    const events = l.incoming()
    push('event: hello\ndata: c1\n\n')
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    // A snapshot's answer: 8 MB on one line, in the 8 KB pieces React Native's networking hands over.
    const piece = 'x'.repeat(8 * 1024)
    const t = performance.now()
    push('data: {"event":{"type":"wiki"},"pad":"')
    for (let i = 0; i < 1024; i++) push(piece)
    push('"}\n\n')
    expect(await next(events)).toEqual({ kind: 'event', event: { kind: 'wiki' } })
    expect(performance.now() - t).toBeLessThan(500) // ~0.02 s here, ~2.3 s when every piece searched the whole line again
    l.stop()
    events.cancel()
  })

  test("the core's no is refused with its words, and an empty answer as a type is refused", async () => {
    const s = await server()
    const l = link(s.origin, s.token)
    const events = l.incoming()
    await next(events)
    s.answer = (m) => (m === 'bad' ? '"error":"Não pode"' : '"x":1')
    const no = await failure(l.call('bad'))
    expect(no).toBeInstanceOf(Link.Failure.Refused)
    expect((no as Link.Failure.Refused).why).toBe('Não pode')
    expect(await l.call('empty')).toBeNull()
    L.translate = (it) => (it === 'vazio' ? 'empty' : it)
    const empty = await failure(l.call('empty', Snapshot))
    expect(empty).toBeInstanceOf(Link.Failure.Refused)
    expect((empty as Link.Failure).equals(new Link.Failure.Refused('empty'))).toBe(true)
    s.answer = () => '"result":[{"id":"s1","name":"Pesquisa"},{"id":"s2"}]'
    expect((await l.call('skills', Skill.list)).map((k) => k.name)).toEqual(['Pesquisa', ''])
    l.stop()
    events.cancel()
  })

  test("a call on a line that's gone opens a new one and goes once more there", async () => {
    const s = await server()
    const l = link(s.origin, s.token)
    const events = l.incoming()
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    s.gone.add('c1')
    expect(await l.call('snapshot')).toEqual({ ok: true })
    expect(s.calls.map((c) => c[0])).toEqual(['c2'])
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c2' })
    // Gone twice: offline, not a third try.
    s.gone.add('c2')
    s.gone.add('c3')
    const e = await failure(l.call('x'))
    expect(e).toBeInstanceOf(Link.Failure.Offline)
    l.stop()
    events.cancel()
  })

  test("what's waiting fails when the line stops, and reconnect opens a new one on the same stream", async () => {
    const s = await server()
    s.answer = () => null
    const l = link(s.origin, s.token)
    const events = l.incoming()
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    const waiting = failure(l.call('slow'))
    while (s.calls.length === 0) await delay(10)
    l.reconnect()
    expect(await waiting).toBeInstanceOf(Link.Failure.Offline)
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c2' })
    await l.viewing('conv-1')
    await l.viewing(null)
    expect(s.viewing.map(([c, j]) => [c, encodeJSON(j)])).toEqual([
      ['c2', '{"conversationId":"conv-1"}'],
      ['c2', '{"conversationId":null}'],
    ])
    l.stop()
    events.cancel()
  })

  test('a line the platform keeps whole is opened again past the limit, where nothing is cut', async () => {
    const s = await server()
    // React Native's side: how much of the line it says it still holds.
    let held = 0
    const keeping: Http = { ...fetchHttp, stream: async (r) => ({ ...(await fetchHttp.stream(r)), held: () => held }) }
    const l = new Link(s.origin, s.token, null, Link.OPENING, keeping)
    const events = l.incoming()
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    // The snapshot a line starts with is bigger than the limit by itself: the line stays.
    held = Link.HELD + 1
    expect(await l.call('snapshot')).toEqual({ ok: true })
    expect(await next(events)).toEqual({ kind: 'synced' })
    s.push('c1', 'event: ping\ndata: \n\n')
    expect(await next(events)).toEqual({ kind: 'ping' })
    // Past the limit since then, with an answer still to come: the line stays.
    s.answer = () => null
    const pulled = l.call('snapshot')
    while (s.calls.length < 2) await delay(10)
    held += Link.HELD + 1
    s.push('c1', 'event: ping\ndata: \n\n')
    expect(await next(events)).toEqual({ kind: 'ping' })
    // The answer came whole, with the start of the next event behind it: the line still stays.
    s.push('c1', 'data: {"id":2,"result":{"ok":true}}\n\nevent: pi')
    expect(await pulled).toEqual({ ok: true })
    expect(await next(events)).toEqual({ kind: 'synced' })
    s.push('c1', 'ng\n')
    await delay(50)
    // That event ended too: only now the line ends, and another opens.
    s.push('c1', 'data: \n\n')
    expect(await next(events)).toEqual({ kind: 'ping' })
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c2' })
    expect(s.opens).toBe(2)
    l.stop()
    events.cancel()
  })

  test('coming back, a line is taken for dead after more than a moment away or a beat without a word', () => {
    expect(Link.stale(0, 3)).toBe(false)
    expect(Link.stale(4, 24)).toBe(false)
    expect(Link.stale(6, 1)).toBe(true) // frozen by the system: quiet says nothing yet
    expect(Link.stale(0, 26)).toBe(true)
    expect(Link.stale(0, Infinity)).toBe(true) // no line at all
  })

  test('viewing says whether the server still has the line', async () => {
    const s = await server()
    const l = link(s.origin, s.token)
    const events = l.incoming()
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    expect(await l.viewing('conv-1', true)).toBe(true)
    s.gone.add('c1')
    expect(await l.viewing('conv-1', true)).toBe(false)
    expect(await l.viewing('conv-1')).toBe(false)
    l.stop()
    events.cancel()
    expect(await l.viewing('conv-1')).toBe(false) // no line: nothing to tell
  })

  test('an attempt to open the line that gets no answer is dropped and made again', async () => {
    const s = await server()
    s.eventsHang = true
    const l = link(s.origin, s.token, null, 300)
    const events = l.incoming()
    expect(await next(events)).toEqual({ kind: 'down' })
    const until = Date.now() + 10_000
    while (s.opens < 2) {
      if (Date.now() > until) throw new Error('no second attempt')
      await delay(20)
    }
    // The path answers again: the next attempt is the line.
    s.eventsHang = false
    while ((await next(events)).kind !== 'hello') {
      /* the downs before it */
    }
    l.stop()
    events.cancel()
  })

  test("a key the server doesn't take says signed-out, and a server not there says down", async () => {
    const s = await server()
    const wrong = link(s.origin, 'not-the-key')
    const events = wrong.incoming()
    expect(await next(events)).toEqual({ kind: 'notify', title: '', body: 'signed-out', conversationId: null })
    wrong.stop()
    events.cancel()

    const nowhere = link('http://127.0.0.1:1', 'k')
    const down = nowhere.incoming()
    expect(await next(down)).toEqual({ kind: 'down' })
    const e = await failure(nowhere.call('x'))
    expect(e).toBeInstanceOf(Link.Failure.Offline)
    nowhere.stop()
    down.cancel()
  })

  test('no one reading any more stops the line', async () => {
    const s = await server()
    const l = link(s.origin, s.token)
    const events = l.incoming()
    await next(events)
    events.cancel()
    const until = Date.now() + 5_000
    while (l.quiet() !== Infinity) {
      if (Date.now() > until) throw new Error('the line is still open')
      await delay(10)
    }
  })

  test('the same, read with a handler: stopping it stops the line', async () => {
    const s = await server()
    const l = link(s.origin, s.token)
    const seen: Incoming[] = []
    const stop = l.incoming((i) => {
      seen.push(i)
    })
    while (seen.length === 0) await delay(10)
    expect(seen[0]).toEqual({ kind: 'hello', client: 'c1' })
    stop()
    expect(l.quiet()).toBe(Infinity)
  })

  test('files come and go with the cookie', async () => {
    const s = await server()
    const l = link(s.origin, s.token)
    expect(await l.fetch(new Artifact({ id: 'a1', name: 'foto nova.png' }).path)).toEqual(new Uint8Array([1, 2, 3, 4]))
    const missing = await failure(l.fetch('nothing'))
    expect((missing as Link.Failure).equals(new Link.Failure.Refused('HTTP 404'))).toBe(true)
    expect(await l.upload(new TextEncoder().encode('oi'), 'nota 1+1.txt', true)).toBe('~/Enviados/a.txt')
    expect(s.uploads[s.uploads.length - 1]).toBe('name=nota%201%2B1.txt&for=message')
    s.uploadStatus = 413
    const big = await failure(l.upload(new Uint8Array(1), 'big', false))
    expect((big as Link.Failure).equals(new Link.Failure.Refused('O arquivo passa de 1 GB.'))).toBe(true)
    s.uploadStatus = 500
    const failed = await failure(l.upload(new Uint8Array(1), 'x', false))
    expect((failed as Link.Failure).equals(new Link.Failure.Refused('Não consegui enviar o arquivo.'))).toBe(true)
    expect(await failure(link(s.origin, 'wrong').fetch('artifact/a1/x'))).toBeInstanceOf(Link.Failure.SignedOut)
  })

  // The Kotlin test also opens the line over https to a server with a self-signed certificate:
  // the pinned link is taken, a wrong pin and no pin say Down. That check is native here (the
  // OkHttp under React Native's networking, modules/tucano-pin), so it can't run under node; what
  // the core does for it is: the pin is registered for the origin before the line opens, and its
  // fingerprint has the QR code's shape.
  test('a computer at home - its own certificate is the only one taken', async () => {
    const s = await server()
    const der = new Uint8Array(Array.from({ length: 300 }, (_, i) => (i * 7) % 256)) // a certificate's bytes, for the shape
    const pin = await Pin.fingerprint(der)
    expect(pin).toMatch(/^[A-Za-z0-9_-]{43}$/) // the shape a QR code's fp has
    expect(pin).toBe(createHash('sha256').update(der).digest('base64url'))
    let installed: Record<string, string> = {}
    Pin.install = (pins) => {
      installed = pins
    }
    const port = new URL(s.origin).port
    const l = link(s.origin, s.token, pin)
    expect(installed[`127.0.0.1:${port}`]).toBe(pin) // before anything went there
    const events = l.incoming()
    expect(await next(events)).toEqual({ kind: 'hello', client: 'c1' })
    expect(await l.call('snapshot')).toEqual({ ok: true })
    l.stop()
    events.cancel()
    expect(Pin.answer(pin, pin) && !Pin.answer(pin, 'A'.repeat(43)) && !Pin.answer(pin, null)).toBe(true)
    Pin.register(s.origin, null)
    expect(installed[`127.0.0.1:${port}`]).toBeUndefined()
  })
})
