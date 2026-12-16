/**
 * How the core talks HTTP, given to it by the platform (the core runs in React Native and, for its
 * tests, in node): a plain request, and a stream that comes down bit by bit (the server's events).
 *
 * - `xhrHttp`: React Native. XMLHttpRequest for both: RN's fetch can't read a body as it comes,
 *   but its XHR grows `responseText` as the bytes arrive (onprogress / readyState 3), which is how
 *   a stream is read there. Certificate pinning is below it, in the native OkHttp (Pin).
 * - `fetchHttp`: node (the tests): fetch, and the body's ReadableStream for the stream.
 *
 * `Http.default` is the one a Link or a Pairing uses when it isn't given one: the app sets it at
 * start (`Http.setDefault(xhrHttp)`); unset, it's xhrHttp where there is an XMLHttpRequest, else fetchHttp.
 *
 * A request that gets no answer at all (no network, refused, timed out, aborted) rejects, with
 * whatever error the platform gave; any status is an answer.
 */

/** What can go up: text, bytes, or a Blob (a file too big to hold in memory, read by the platform). */
export type HttpBody = string | Uint8Array | Blob

export interface HttpRequest {
  method?: 'GET' | 'POST'
  url: string
  headers?: Record<string, string>
  body?: HttpBody | null
  /** Gives up after this many milliseconds (the whole request). None: the platform's own. */
  timeout?: number
  signal?: AbortSignal
  /** How the answer's body is read: text (default) or bytes. */
  as?: 'text' | 'bytes'
}

export interface HttpResponse {
  status: number
  /** The body as text (empty when read as bytes). */
  text: string
  /** The body as bytes (empty when read as text). */
  bytes: Uint8Array
}

export interface HttpStreamRequest {
  url: string
  headers?: Record<string, string>
  /** Aborting it closes the stream: a `read` waiting on it rejects. */
  signal?: AbortSignal
}

/** A body coming down as it's written. */
export interface HttpStream {
  readonly status: number
  /** The next piece of text, as it came (not split into lines); null when the body ended. */
  read(): Promise<string | null>
  /** Done with it: the connection closes. */
  close(): void
}

export interface Http {
  request(req: HttpRequest): Promise<HttpResponse>
  /** Opens the stream: resolves once the status and headers are in. */
  stream(req: HttpStreamRequest): Promise<HttpStream>
  /** Drops the connections it keeps (OkHttp's connectionPool.evictAll), when the platform can. */
  evictAll?(): void
}

let current: Http | null = null

export const Http = {
  /** The one used when none is given. */
  get default(): Http {
    if (current !== null) return current
    return typeof (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest === 'function' ? xhrHttp : fetchHttp
  },
  set default(http: Http) {
    current = http
  },
  setDefault(http: Http | null): void {
    current = http
  },
}

/** An Error for a request that was aborted or timed out. */
export class HttpError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HttpError'
  }
}

/**
 * A query's value as OkHttp's addQueryParameter writes it: what may stand in a query stays, the
 * rest (and "+", so it never reads as a space) is percent-encoded as UTF-8.
 */
export function queryComponent(s: string): string {
  const encode = " !\"#$&'(),/:;<=>?@[]\\^`{|}~+%"
  let out = ''
  for (const ch of s) {
    const cp = ch.codePointAt(0)!
    if (cp >= 0x20 && cp < 0x7f && !encode.includes(ch)) {
      out += ch
      continue
    }
    const bytes = cp >= 0xd800 && cp <= 0xdfff ? [0x3f] : [...utf8(ch)]
    for (const b of bytes) out += '%' + b.toString(16).toUpperCase().padStart(2, '0')
  }
  return out
}

function utf8(ch: string): number[] {
  const cp = ch.codePointAt(0)!
  if (cp < 0x80) return [cp]
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 63)]
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)]
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)]
}

/** Pieces of text handed from where they arrive (a callback) to whoever reads them (a promise). */
class Pieces implements HttpStream {
  private readonly queue: string[] = []
  private ended = false
  private failure: unknown = null
  private waiter: { resolve: (s: string | null) => void; reject: (e: unknown) => void } | null = null

  constructor(
    readonly status: number,
    private readonly closer: () => void,
  ) {}

  push(s: string): void {
    if (this.ended || s.length === 0) return
    if (this.waiter) {
      const w = this.waiter
      this.waiter = null
      w.resolve(s)
    } else this.queue.push(s)
  }

  end(failure: unknown = null): void {
    if (this.ended) return
    this.ended = true
    this.failure = failure
    if (this.waiter) {
      const w = this.waiter
      this.waiter = null
      if (this.queue.length > 0) w.resolve(this.queue.shift()!)
      else if (failure !== null) w.reject(failure)
      else w.resolve(null)
    }
  }

  read(): Promise<string | null> {
    if (this.queue.length > 0) return Promise.resolve(this.queue.shift()!)
    if (this.ended) return this.failure !== null ? Promise.reject(this.failure) : Promise.resolve(null)
    return new Promise((resolve, reject) => {
      this.waiter = { resolve, reject }
    })
  }

  close(): void {
    this.end(new HttpError('closed'))
    this.closer()
  }
}

/** A body for fetch: Uint8Array goes as its bytes. */
function fetchBody(body: HttpBody | null | undefined): BodyInit | undefined {
  if (body === null || body === undefined) return undefined
  return body as BodyInit
}

/** Node (and any platform with a streaming fetch): fetch, and the body's reader for the stream. */
export const fetchHttp: Http = {
  async request(req) {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    req.signal?.addEventListener('abort', onAbort, { once: true })
    if (req.signal?.aborted) controller.abort()
    const timer = req.timeout !== undefined ? setTimeout(() => controller.abort(), req.timeout) : null
    try {
      const r = await fetch(req.url, {
        method: req.method ?? 'GET',
        headers: req.headers,
        body: fetchBody(req.body),
        signal: controller.signal,
        redirect: 'follow',
      })
      if (req.as === 'bytes') return { status: r.status, text: '', bytes: new Uint8Array(await r.arrayBuffer()) }
      return { status: r.status, text: await r.text(), bytes: new Uint8Array(0) }
    } finally {
      if (timer !== null) clearTimeout(timer)
      req.signal?.removeEventListener('abort', onAbort)
    }
  },

  async stream(req) {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    req.signal?.addEventListener('abort', onAbort, { once: true })
    if (req.signal?.aborted) controller.abort()
    let r: Response
    try {
      r = await fetch(req.url, { method: 'GET', headers: req.headers, signal: controller.signal })
    } catch (e) {
      req.signal?.removeEventListener('abort', onAbort)
      throw e
    }
    const reader = r.body?.getReader() ?? null
    const decoder = new TextDecoder('utf-8')
    let done = false
    return {
      status: r.status,
      async read() {
        if (done || reader === null) return null
        while (true) {
          const { value, done: end } = await reader.read()
          if (end) {
            done = true
            const rest = decoder.decode()
            return rest.length > 0 ? rest : null
          }
          const text = decoder.decode(value, { stream: true })
          if (text.length > 0) return text
        }
      },
      close() {
        done = true
        req.signal?.removeEventListener('abort', onAbort)
        controller.abort()
        reader?.cancel().catch(() => {})
      },
    }
  },
}

/** The most a stream's text grows to in React Native before it's ended and opened again (it only grows). */
const STREAM_LIMIT = 8 * 1024 * 1024

/**
 * React Native: XMLHttpRequest, which RN's networking (OkHttp on Android) carries. A stream reads
 * the growing `responseText` on each progress: the listeners must be set before send(), which is
 * when RN decides to report the body as it comes.
 */
export const xhrHttp: Http = {
  request(req) {
    return new Promise<HttpResponse>((resolve, reject) => {
      const x = new XMLHttpRequest()
      x.open(req.method ?? 'GET', req.url, true)
      for (const [k, v] of Object.entries(req.headers ?? {})) x.setRequestHeader(k, v)
      x.responseType = req.as === 'bytes' ? 'arraybuffer' : 'text'
      if (req.timeout !== undefined) x.timeout = req.timeout
      const onAbort = () => x.abort()
      const done = () => req.signal?.removeEventListener('abort', onAbort)
      x.onload = () => {
        done()
        if (req.as === 'bytes') {
          const b = x.response as ArrayBuffer | null
          resolve({ status: x.status, text: '', bytes: b ? new Uint8Array(b) : new Uint8Array(0) })
        } else resolve({ status: x.status, text: typeof x.response === 'string' ? x.response : x.responseText ?? '', bytes: new Uint8Array(0) })
      }
      x.onerror = () => {
        done()
        reject(new HttpError('network'))
      }
      x.ontimeout = () => {
        done()
        reject(new HttpError('timeout'))
      }
      x.onabort = () => {
        done()
        reject(new HttpError('aborted'))
      }
      if (req.signal?.aborted) return reject(new HttpError('aborted'))
      req.signal?.addEventListener('abort', onAbort, { once: true })
      const body = req.body ?? null
      x.send(body as XMLHttpRequestBodyInit | null)
    })
  },

  stream(req) {
    return new Promise<HttpStream>((resolve, reject) => {
      const x = new XMLHttpRequest()
      let pieces: Pieces | null = null
      let seen = 0
      let settled = false
      const onAbort = () => x.abort()
      const finish = (failure: unknown) => {
        req.signal?.removeEventListener('abort', onAbort)
        if (!settled) {
          settled = true
          reject(failure ?? new HttpError('closed'))
        } else pieces?.end(failure)
      }
      const opened = () => {
        if (settled) return
        settled = true
        pieces = new Pieces(x.status, () => x.abort())
        resolve(pieces)
      }
      const pump = () => {
        if (x.readyState >= 2) opened()
        if (x.readyState >= 3 && pieces !== null) {
          const text = x.responseText ?? ''
          if (text.length > seen) {
            pieces.push(text.slice(seen))
            seen = text.length
          }
          // RN keeps all of it: past the limit, the line ends (cleanly) and the link opens another.
          if (seen > STREAM_LIMIT) {
            req.signal?.removeEventListener('abort', onAbort)
            pieces.end(null)
            x.abort()
          }
        }
      }
      x.onreadystatechange = () => {
        pump()
        if (x.readyState === 4 && x.status !== 0) {
          req.signal?.removeEventListener('abort', onAbort)
          pieces?.end(null)
        }
      }
      x.onprogress = pump
      x.onerror = () => finish(new HttpError('network'))
      x.ontimeout = () => finish(new HttpError('timeout'))
      x.onabort = () => finish(new HttpError('aborted'))
      x.open('GET', req.url, true)
      for (const [k, v] of Object.entries(req.headers ?? {})) x.setRequestHeader(k, v)
      x.responseType = 'text'
      if (req.signal?.aborted) return reject(new HttpError('aborted'))
      req.signal?.addEventListener('abort', onAbort, { once: true })
      x.send()
    })
  },
}
