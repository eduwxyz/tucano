import { afterEach, describe, expect, test } from 'vitest'
import { queryComponent, xhrHttp } from '../Http'

/**
 * Not a Kotlin test: React Native's XMLHttpRequest, as RN drives it (readyState 2 with the status,
 * then 3 with a growing responseText, then 4), so xhrHttp's stream can be checked under node.
 */
class FakeXHR {
  static last: FakeXHR | null = null
  readyState = 0
  status = 0
  responseText = ''
  response: unknown = ''
  responseType = ''
  timeout = 0
  headers: Record<string, string> = {}
  sent: unknown = undefined
  onreadystatechange: (() => void) | null = null
  onprogress: (() => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null

  open(_method: string, _url: string) {
    FakeXHR.last = this
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  send(body?: unknown) {
    this.sent = body
  }
  abort() {
    this.readyState = 4
    this.status = 0
    this.onreadystatechange?.()
    this.onabort?.()
  }
  // the server's side
  headersIn(status: number) {
    this.status = status
    this.readyState = 2
    this.onreadystatechange?.()
  }
  more(text: string) {
    this.responseText += text
    this.readyState = 3
    this.onreadystatechange?.()
    this.onprogress?.()
  }
  done() {
    this.readyState = 4
    this.response = this.responseText
    this.onreadystatechange?.()
    this.onload?.()
  }
}

describe('xhrHttp', () => {
  const g = globalThis as { XMLHttpRequest?: unknown }
  afterEach(() => {
    delete g.XMLHttpRequest
  })

  test('a stream comes down in the pieces the growing responseText adds', async () => {
    g.XMLHttpRequest = FakeXHR
    const opening = xhrHttp.stream({ url: 'https://x/events', headers: { Cookie: 'tucano=k' } })
    const x = FakeXHR.last!
    expect(x.headers.Cookie).toBe('tucano=k')
    x.headersIn(200)
    const s = await opening
    expect(s.status).toBe(200)
    x.more('event: hello\ndata: c1\n')
    x.more('\n')
    expect(await s.read()).toBe('event: hello\ndata: c1\n')
    expect(await s.read()).toBe('\n')
    x.done()
    expect(await s.read()).toBeNull()
  })

  test('a long stream is never ended where it stands: it says how much is held, and keeps coming', async () => {
    g.XMLHttpRequest = FakeXHR
    const opening = xhrHttp.stream({ url: 'https://x/events' })
    const x = FakeXHR.last!
    x.headersIn(200)
    const s = await opening
    // One answer bigger than what a line should hold, as it comes: in pieces, its end still to come.
    const piece = 'x'.repeat(3 * 1024 * 1024)
    for (let i = 0; i < 3; i++) {
      x.more(piece)
      expect(await s.read()).toBe(piece)
    }
    expect(s.held?.()).toBe(9 * 1024 * 1024)
    x.more('"}\n\n')
    expect(await s.read()).toBe('"}\n\n')
  })

  test('an aborted stream fails the read waiting on it', async () => {
    g.XMLHttpRequest = FakeXHR
    const ac = new AbortController()
    const opening = xhrHttp.stream({ url: 'https://x/events', signal: ac.signal })
    FakeXHR.last!.headersIn(200)
    const s = await opening
    const reading = s.read()
    ac.abort()
    await expect(reading).rejects.toThrow()
  })

  test('a request answers with its status and body', async () => {
    g.XMLHttpRequest = FakeXHR
    const r = xhrHttp.request({ method: 'POST', url: 'https://x/rpc', body: '{}', timeout: 30_000 })
    const x = FakeXHR.last!
    expect(x.sent).toBe('{}')
    expect(x.timeout).toBe(30_000)
    x.status = 204
    x.done()
    expect((await r).status).toBe(204)
  })

  test("a query's value is written as OkHttp writes it", () => {
    expect(queryComponent('nota 1+1.txt')).toBe('nota%201%2B1.txt')
    expect(queryComponent('ação/é?')).toBe('a%C3%A7%C3%A3o%2F%C3%A9%3F')
  })
})
