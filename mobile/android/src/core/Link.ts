import { type Http, type HttpBody, type HttpStream, Http as HttpDefault, queryComponent } from './Http'
import { CancellationError, delay, L } from './L'
import { type DecodableLike, type JSON, at, decoder, encodeJSON, obj, parseJSON, plain } from './Models'
import { Pin } from './Pin'
import { Incoming, Request, SSEParser } from './Wire'

/**
 * The line to a Tucano on a server, as its own page talks to it (src/server): the core's events
 * come down GET /events, requests go up POST /rpc?c=<connection>, their answers come down the
 * stream. Signed in with the server's cookie. A line that goes quiet (the phone slept, the network
 * changed) is noticed by the beat the server sends every 25 s, and opened again.
 *
 * pin: the certificate's fingerprint, for a computer at home (Pin); null for a server with a real certificate.
 *
 * What comes down (Kotlin's `incoming(): Flow<Incoming>`), two ways, both reading the same line:
 *
 *     const events = link.incoming()               // a Channel: for await (const i of events) …, or await events.receive()
 *     events.cancel()                              // no one reads any more: the line closes
 *
 *     const stop = link.incoming((i) => handle(i)) // each one handed over in order (awaited if it returns a promise)
 *     stop()                                       // the same as cancelling
 *
 * Calling incoming() again opens a new line for the new reader (the old one hears no more).
 * Breaking out of a `for await` cancels it too.
 */
export class Link {
  /** How long an attempt to open the line waits for the server's answer, in milliseconds. */
  static readonly OPENING = 15_000

  /**
   * The most a line's text grows to, in characters, where the platform keeps all of it (React
   * Native), before the line is ended and opened again. It counts from the snapshot every line
   * starts with, which can be bigger than this by itself, and the line ends only where nothing
   * is cut: between events, with no answer still to come.
   */
  static readonly HELD = 8 * 1024 * 1024

  /**
   * Coming back to the app: whether the line it had is taken for dead without asking. Away for
   * more than a moment, the system froze it; quiet for longer than the server's beat (25 s), it
   * is dead already. In seconds.
   */
  static stale(away: number, quiet: number): boolean {
    return away > 5 || quiet > 25
  }

  /** A computer at home (pinned): reached on its Wi-Fi only, or not at all. */
  private readonly home: boolean
  private client: string | null = null
  private seq = 0
  private readonly waiting = new Map<number, Deferred<JSON | null>>()
  private stream: AbortController | null = null
  private heard = now()
  private channel: Channel<Incoming> | null = null
  /** Which run() is the current one: an old one, cancelled, leaves the state alone. */
  private generation = 0
  /** Requests for a snapshot, whose answer is marked in the stream (Synced). */
  private readonly snapshots = new Set<number>()
  private readonly base: string
  private readonly given: Http | null

  constructor(
    readonly origin: string,
    private readonly token: string,
    pin: string | null = null,
    private readonly opening: number = Link.OPENING,
    http?: Http,
  ) {
    this.home = pin !== null
    this.base = origin.replace(/\/+$/, '') + '/'
    this.given = http ?? null
    // The certificate the computer at home must show, before anything goes there.
    if (pin !== null) Pin.register(origin, pin)
  }

  /** The Http it was given, or the app's (Http.default) as it is now. */
  private get http(): Http {
    return this.given ?? HttpDefault.default
  }

  /** Everything that comes down, for as long as it's read (once). Reconnects on its own. */
  incoming(): Channel<Incoming>
  incoming(handler: (incoming: Incoming) => void | Promise<void>): () => void
  incoming(handler?: (incoming: Incoming) => void | Promise<void>): Channel<Incoming> | (() => void) {
    const ch = new Channel<Incoming>()
    this.stream?.abort()
    this.channel = ch
    this.generation += 1
    this.start(this.generation)
    // No one reads it any more: the line closes (only if it's still this one's).
    ch.onClose = () => {
      const current = this.channel === ch
      if (current) this.channel = null
      if (current) this.stop()
    }
    if (handler === undefined) return ch
    void (async () => {
      try {
        for await (const i of ch) await handler(i)
      } catch {
        ch.cancel()
      }
    })()
    return () => ch.cancel()
  }

  /**
   * Opens the line again now, on the same stream: when the app comes back after a while, the
   * line it had is likely dead, and waiting for the watchdog leaves a minute of stale screens.
   */
  reconnect(): void {
    if (this.channel === null) return
    this.stream?.abort()
    this.client = null
    this.failAll(new Link.Failure.Offline())
    this.generation += 1
    this.start(this.generation)
    // The connections it kept may be as dead as the line (the phone slept, the network or a VPN
    // changed under them): the new line opens on a new one, not on one that never answers.
    this.http.evictAll?.()
  }

  /** How long since the server last said anything on the line, in seconds. */
  quiet(): number {
    return this.client === null ? Infinity : this.quietFor()
  }

  /**
   * The conversation this phone has open (or null): the server keeps it read and its
   * notifications quiet, as for its own page. False when the server didn't take it: it no longer
   * has this line (410), or didn't answer in time (now: within 5 s). Coming back to the app, that
   * is the sign to open a new line now instead of waiting for the watchdog.
   */
  async viewing(conversationId: string | null, now = false): Promise<boolean> {
    const client = this.client
    if (client === null) return false
    const url = this.base + 'viewing?c=' + queryComponent(client)
    const body = encodeJSON({ conversationId })
    try {
      const r = await this.http.request({
        method: 'POST',
        url,
        headers: { ...this.signed(), 'Content-Type': JSON_TYPE },
        body,
        timeout: now ? 5_000 : 20_000,
      })
      return r.status === 204
    } catch {
      return false
    }
  }

  stop(): void {
    this.stream?.abort()
    this.stream = null
    this.generation += 1
    this.client = null
    this.failAll(new Link.Failure.Offline())
  }

  private start(g: number): void {
    const stream = new AbortController()
    this.stream = stream
    this.run(g, stream.signal).catch(() => {})
  }

  private async run(g: number, signal: AbortSignal): Promise<void> {
    let wait = 1
    while (!signal.aborted && this.current(g)) {
      // A computer at home that hasn't answered in a few seconds is out of reach (another
      // Wi-Fi, asleep): said, so the app shows it, while this attempt goes on.
      const slow = this.home ? setTimeout(() => this.stillConnecting(g), 10_000) : null
      try {
        await this.listen(g, signal)
        if (slow !== null) clearTimeout(slow)
        wait = 1
      } catch (e) {
        if (slow !== null) clearTimeout(slow)
        if (signal.aborted || e instanceof CancellationError) return
        if (e instanceof Link.Failure.SignedOut) {
          this.send(g, { kind: 'notify', title: '', body: 'signed-out', conversationId: null })
          await delay(30_000, signal)
        } else {
          // Said, so the app stops showing "connecting" to a server it can't reach.
          this.send(g, { kind: 'down' })
          await delay(wait * 1000, signal)
          wait = Math.min(wait * 2, 15)
        }
      }
      if (g !== this.generation) return
      this.client = null
      this.failAll(new Link.Failure.Offline())
    }
  }

  private current(g: number): boolean {
    return g === this.generation
  }

  private send(g: number, incoming: Incoming): void {
    if (g === this.generation) this.channel?.trySend(incoming)
  }

  private stillConnecting(g: number): void {
    if (this.client === null) this.send(g, { kind: 'down' })
  }

  private async listen(g: number, signal: AbortSignal): Promise<void> {
    // The line is closed when its run is cancelled (a read on it doesn't notice by itself).
    const call = new AbortController()
    const closer = () => call.abort()
    signal.addEventListener('abort', closer, { once: true })
    // An attempt on a path that swallows it (a VPN still waking, a network that just changed)
    // is dropped and made again, instead of being waited on while the app shows what it had.
    const deadline = setTimeout(() => call.abort(), this.opening)
    let response: HttpStream | null = null
    let watchdog: ReturnType<typeof setInterval> | null = null
    let idle: ReturnType<typeof setTimeout> | null = null
    try {
      response = await this.http.stream({
        url: this.base + 'events',
        headers: { ...this.signed(), Accept: 'text/event-stream' },
        signal: call.signal,
      })
      clearTimeout(deadline)
      if (response.status === 401) throw new Link.Failure.SignedOut()
      if (response.status !== 200) throw new Link.Failure.Offline()
      this.heard = now()
      watchdog = setInterval(() => {
        if (this.quietFor() > 60) {
          call.abort() // the line died without closing: open it again
          if (watchdog !== null) clearInterval(watchdog)
        }
      }, 10_000)
      // A line that gets nothing gives up in under a minute, not an hour: the server beats every
      // 25 s, so a line that's open never goes this long without a word.
      const quietLimit = () => {
        if (idle !== null) clearTimeout(idle)
        idle = setTimeout(() => call.abort(), 45_000)
      }
      quietLimit()
      await this.read(g, response, quietLimit)
    } finally {
      clearTimeout(deadline)
      if (watchdog !== null) clearInterval(watchdog)
      if (idle !== null) clearTimeout(idle)
      signal.removeEventListener('abort', closer)
      response?.close()
    }
  }

  private async read(g: number, response: HttpStream, onBytes: () => void): Promise<void> {
    const parser = new SSEParser()
    // A line still coming, in the pieces that brought it: joined once, when its end comes. Kept as
    // one string, every piece would cost the whole line again (to add it, and to look for the end).
    const coming: string[] = []
    // What the platform held when the line's first snapshot had come: HELD counts from there.
    let base: number | null = null
    // Whether the last line read ended an event: none is half read.
    let whole = true
    const line = (raw: string) => {
      whole = raw.length === 0
      const item = parser.feed(raw)
      if (item === null) return
      const incoming = Incoming.parse(item.event, item.data)
      if (g !== this.generation) throw new CancellationError('an old line')
      this.heard = now()
      if (incoming === null) return
      switch (incoming.kind) {
        case 'hello':
          this.client = incoming.client
          this.channel?.trySend(incoming)
          break
        case 'response': {
          const d = this.waiting.get(incoming.id)
          if (d !== undefined) {
            this.waiting.delete(incoming.id)
            if (incoming.error !== null) d.reject(new Link.Failure.Refused(incoming.error))
            else d.resolve(incoming.result)
          }
          if (this.snapshots.delete(incoming.id)) {
            this.channel?.trySend({ kind: 'synced' })
            base ??= response.held?.() ?? 0
          }
          break
        }
        default:
          this.channel?.trySend(incoming)
      }
    }
    while (true) {
      const piece = await response.read()
      if (piece === null) {
        // The last line, without its newline (okio's readUtf8Line gives it too).
        const last = coming.join('')
        if (last.length > 0) line(last.endsWith('\r') ? last.slice(0, -1) : last)
        return
      }
      onBytes()
      let from = 0
      let nl: number
      while ((nl = piece.indexOf('\n', from)) >= 0) {
        coming.push(piece.slice(from, nl))
        let raw = coming.join('')
        coming.length = 0
        from = nl + 1
        if (raw.endsWith('\r')) raw = raw.slice(0, -1)
        line(raw)
      }
      if (from < piece.length) coming.push(piece.slice(from))
      // The platform holds too much of this line: it ends here, where nothing is cut, and run() opens another.
      if (whole && coming.length === 0 && this.waiting.size === 0 && (response.held?.() ?? 0) - (base ?? 0) > Link.HELD) return
    }
  }

  private quietFor(): number {
    return (now() - this.heard) / 1000
  }

  private failAll(failure: Link.Failure): void {
    const all = [...this.waiting.values()]
    this.waiting.clear()
    this.snapshots.clear()
    for (const d of all) d.reject(failure)
  }

  /**
   * A method of the core (src/shared/rpc.ts Api), its answer as JSON (null: it answered nothing).
   * With a type, its answer as one of the app's types: `link.call("snapshot", Snapshot)`,
   * `link.call("wikiPage", { title }, WikiPage)`; an empty answer is then refused.
   */
  call(method: string, params?: Record<string, JSON>): Promise<JSON | null>
  call<T>(method: string, type: DecodableLike<T>): Promise<T>
  call<T>(method: string, params: Record<string, JSON>, type: DecodableLike<T>): Promise<T>
  async call<T>(method: string, a?: Record<string, JSON> | DecodableLike<T>, b?: DecodableLike<T>): Promise<JSON | null | T> {
    let params: Record<string, JSON> = {}
    let type: DecodableLike<T> | undefined = b
    if (a !== undefined) {
      if (typeof a === 'function' || typeof (a as { decode?: unknown }).decode === 'function') type = a as DecodableLike<T>
      else params = a as Record<string, JSON>
    }
    const json = await this.callJSON(method, params)
    if (type === undefined) return json
    if (json === null) throw new Link.Failure.Refused(L.t('vazio'))
    return decoder(type)(json)
  }

  private async callJSON(method: string, params: Record<string, JSON>): Promise<JSON | null> {
    try {
      return await this.post(method, params)
    } catch (e) {
      if (!(e instanceof Link.Failure.Gone)) throw e
      // The line it named was gone (the app slept): it never reached the core, so once more
      // on the new line is safe.
      try {
        return await this.post(method, params)
      } catch (e2) {
        if (e2 instanceof Link.Failure.Gone) throw new Link.Failure.Offline()
        throw e2
      }
    }
  }

  private async post(method: string, params: Record<string, JSON>): Promise<JSON | null> {
    for (let i = 0; i < 50; i++) {
      if (this.client !== null) break
      await delay(100)
    }
    const answer = new Deferred<JSON | null>()
    const client = this.client
    if (client === null) throw new Link.Failure.Offline()
    this.seq += 1
    const id = this.seq
    if (method === 'snapshot') this.snapshots.add(id)
    this.waiting.set(id, answer)
    const url = this.base + 'rpc?c=' + queryComponent(client)
    const body = new Request(id, method, Object.keys(params).length === 0 ? null : params).encode()
    const post = new AbortController()
    void (async () => {
      try {
        const r = await this.http.request({
          method: 'POST',
          url,
          headers: { ...this.signed(), 'Content-Type': JSON_TYPE },
          body,
          timeout: 30_000,
          signal: post.signal,
        })
        const status = r.status
        // 410: the line this request named is gone (the app slept): open a new one.
        if (status === 410) {
          this.answer(id, new Link.Failure.Gone())
          this.reconnect()
          return
        }
        if (status !== 204 && status !== 200) this.answer(id, status === 401 ? new Link.Failure.SignedOut() : new Link.Failure.Offline())
      } catch {
        this.answer(id, new Link.Failure.Offline())
      }
    })()
    const timer = setTimeout(() => {
      post.abort() // not left to land later, after the person was told it didn't
      this.snapshots.delete(id)
      this.answer(id, new Link.Failure.Timeout())
    }, 60_000)
    unref(timer)
    return answer.promise
  }

  /** A file of the server's (an artifact, a cited file), signed in with the cookie. */
  async fetch(path: string): Promise<Uint8Array> {
    let url: string
    try {
      url = new URL(path, this.base).toString()
    } catch {
      throw new Link.Failure.Offline()
    }
    const r = await this.http.request({ method: 'GET', url, headers: this.signed(), as: 'bytes', timeout: 3_600_000 })
    if (r.status !== 200) throw r.status === 401 ? new Link.Failure.SignedOut() : new Link.Failure.Refused(`HTTP ${r.status}`)
    return r.bytes
  }

  /**
   * A file up to the server (POST /upload): for a message it lands in ~/Enviados, where the
   * agents find it. Returns where it landed. `data`: its bytes, or a Blob (a file too big to
   * hold in memory, which the platform streams).
   */
  async upload(data: HttpBody, name: string, forMessage: boolean): Promise<string> {
    let url = this.base + 'upload?name=' + queryComponent(name)
    if (forMessage) url += '&for=message'
    const r = await this.http.request({
      method: 'POST',
      url,
      headers: { ...this.signed(), 'Content-Type': 'application/octet-stream' },
      body: data,
      timeout: 600_000,
    })
    if (r.status === 413) throw new Link.Failure.Refused(L.t('O arquivo passa de 1 GB.'))
    let path: string | null = null
    if (r.status === 200) {
      let parsed: JSON | null = null
      try {
        parsed = parseJSON(r.text)
      } catch {
        parsed = null
      }
      path = plain(at(obj(parsed), 'path')) ?? null
    }
    if (path === null) throw new Link.Failure.Refused(L.t('Não consegui enviar o arquivo.'))
    return path
  }

  private answer(id: number, failure: Link.Failure): void {
    const d = this.waiting.get(id)
    if (d === undefined) return
    this.waiting.delete(id)
    d.reject(failure)
  }

  private signed(): Record<string, string> {
    return { Cookie: `tucano=${this.token}` }
  }
}

export namespace Link {
  export class Failure extends Error {
    constructor(message: string) {
      super(message)
      this.name = 'Link.Failure'
    }

    equals(other: unknown): boolean {
      return other instanceof Failure && other.constructor === this.constructor && other.message === this.message
    }

    toString(): string {
      return this.name + (this instanceof Failure.Refused ? `(${this.why})` : '')
    }
  }

  export namespace Failure {
    export class Offline extends Failure {
      constructor() {
        super('offline')
        this.name = 'Link.Failure.Offline'
      }
    }

    export class Refused extends Failure {
      constructor(readonly why: string) {
        super(why)
        this.name = 'Link.Failure.Refused'
      }
    }

    export class Timeout extends Failure {
      constructor() {
        super('timeout')
        this.name = 'Link.Failure.Timeout'
      }
    }

    export class SignedOut extends Failure {
      constructor() {
        super('signed out')
        this.name = 'Link.Failure.SignedOut'
      }
    }

    export class Gone extends Failure {
      constructor() {
        super('gone')
        this.name = 'Link.Failure.Gone'
      }
    }
  }
}

const JSON_TYPE = 'application/json; charset=utf-8'

/** A monotonic clock, in milliseconds (System.nanoTime). */
function now(): number {
  const p = (globalThis as { performance?: { now(): number } }).performance
  return p !== undefined ? p.now() : Date.now()
}

/** A timer that doesn't keep node running by itself (in React Native, a no-op). */
function unref(t: ReturnType<typeof setTimeout>): void {
  ;(t as unknown as { unref?: () => void }).unref?.()
}

/** A promise to settle later, once (CompletableDeferred). */
class Deferred<T> {
  readonly promise: Promise<T>
  resolve!: (v: T) => void
  reject!: (e: unknown) => void

  constructor() {
    this.promise = new Promise<T>((resolve, reject) => {
      this.resolve = resolve
      this.reject = reject
    })
    // A failure no one waits on any more isn't an unhandled rejection.
    this.promise.catch(() => {})
  }
}

/** What a channel's receive throws once it's closed. */
export class ClosedError extends Error {
  constructor() {
    super('closed')
    this.name = 'ClosedError'
  }
}

/**
 * What comes down, kept until it's read (Kotlin's Channel(UNLIMITED)): `receive()` the next, or
 * `for await` over it. `cancel()` closes it, and the line with it.
 */
export class Channel<T> implements AsyncIterable<T> {
  private readonly items: T[] = []
  private readonly waiters: { resolve: (v: T) => void; reject: (e: unknown) => void }[] = []
  private closed = false
  /** Called once, when it's closed. */
  onClose: (() => void) | null = null

  get isClosed(): boolean {
    return this.closed
  }

  /** Hands one over; false when it's closed. */
  trySend(item: T): boolean {
    if (this.closed) return false
    const w = this.waiters.shift()
    if (w !== undefined) w.resolve(item)
    else this.items.push(item)
    return true
  }

  /** The next one, waiting for it. Throws ClosedError once it's closed. */
  receive(): Promise<T> {
    if (this.items.length > 0) return Promise.resolve(this.items.shift()!)
    if (this.closed) return Promise.reject(new ClosedError())
    return new Promise<T>((resolve, reject) => this.waiters.push({ resolve, reject }))
  }

  /** No one reads it any more. */
  cancel(): void {
    if (this.closed) return
    this.closed = true
    this.items.length = 0
    for (const w of this.waiters.splice(0)) w.reject(new ClosedError())
    const f = this.onClose
    this.onClose = null
    f?.()
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: async (): Promise<IteratorResult<T>> => {
        try {
          return { value: await this.receive(), done: false }
        } catch (e) {
          if (e instanceof ClosedError) return { value: undefined, done: true }
          throw e
        }
      },
      return: async (): Promise<IteratorResult<T>> => {
        this.cancel()
        return { value: undefined, done: true }
      },
    }
  }
}
