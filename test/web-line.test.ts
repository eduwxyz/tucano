// The page's side of its line to a server (the bridge script in src/server/index.ts): after a drop it goes on from the
// last event heard, and starts over whenever the server can't do that.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCESS_SHIM, INSECURE_CONTEXT_SHIM, RELOAD_SHIM } from '../src/server/web-shim'

const ID = '0f0f0f0f-0000-4000-8000-00000000000a'

class FakeSource {
  static all: FakeSource[] = []
  readyState = 0
  closed = false
  onmessage: ((e: { data: string; lastEventId: string }) => void) | null = null
  onerror: (() => void) | null = null
  private on: Record<string, (e: { data: string }) => void> = {}
  private lastId = ''
  constructor(readonly url: string) {
    FakeSource.all.push(this)
  }
  addEventListener(name: string, fn: (e: { data: string }) => void): void {
    this.on[name] = fn
  }
  close(): void {
    this.closed = true
    this.readyState = 2
  }
  // What the server does, as the browser tells it to the page.
  say(name: string, data = ''): void {
    if (this.closed) return
    this.readyState = 1
    this.on[name]?.({ data })
  }
  event(msg: unknown, n?: number): void {
    if (this.closed) return
    if (n !== undefined) this.lastId = `${ID}:${n}`
    this.onmessage?.({ data: JSON.stringify(msg), lastEventId: this.lastId })
  }
  fails(state: 0 | 2): void {
    if (this.closed) return
    this.readyState = state
    this.onerror?.()
  }
}

type Page = { got: unknown[]; asked: string[]; beacons: [string, string][]; reloads: number; fire: (name: string) => void; tucano: { connect: () => void; viewing: (id: string | null) => void }; ask: (m: unknown) => void; source: () => FakeSource; answers: (url: string) => { status: number } }

function page(): Page {
  const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
  const start = server.indexOf('const WEB = `') + 'const WEB = `'.length
  const web = new Function('INSECURE_CONTEXT_SHIM', 'ACCESS_SHIM', 'RELOAD_SHIM', 'version', 'BOOT_SLOW_MS', 'accountsEnabled', 'return `' + server.slice(start, server.indexOf('\n`\n', start)) + '`')(INSECURE_CONTEXT_SHIM, ACCESS_SHIM, RELOAD_SHIM, '0.0.0', 8000, false) as string
  const listeners: Record<string, (() => void)[]> = {}
  const listen = (name: string, fn: () => void): void => void (listeners[name] ??= []).push(fn)
  const p: Page = { got: [], asked: [], beacons: [], reloads: 0, fire: (name) => listeners[name]?.forEach((fn) => fn()), tucano: undefined!, ask: () => {}, source: () => FakeSource.all.at(-1)!, answers: () => ({ status: 204 }) }
  class Channel {
    port1 = {}
    port2 = { postMessage: (m: unknown) => void p.got.push(m), onmessage: (_: { data: unknown }) => {} }
    constructor() {
      p.ask = (data) => this.port2.onmessage({ data })
    }
  }
  const window: Record<string, unknown> = { addEventListener: listen, dispatchEvent: () => {}, postMessage: () => {} }
  const document = { addEventListener: listen, visibilityState: 'visible', hasFocus: () => true, querySelector: () => null, documentElement: { lang: 'en' }, body: { replaceChildren: () => {} }, createElement: () => ({ style: {}, append: () => {} }) }
  const fetch = async (url: string): Promise<{ status: number; ok: boolean }> => {
    p.asked.push(url)
    const { status } = p.answers(url)
    return { status, ok: status < 300 }
  }
  const navigator = { clipboard: {}, sendBeacon: (url: string, body: string) => (p.beacons.push([url, body]), true) }
  new Function('window', 'document', 'EventSource', 'fetch', 'navigator', 'MessageChannel', 'location', 'sessionStorage', web)(window, document, FakeSource, fetch, navigator, Channel, { reload: () => void p.reloads++ }, { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  p.tucano = window['tucano'] as Page['tucano']
  return p
}

// A page with its workspace there: the snapshot came as event 1.
function loaded(): Page {
  const p = page()
  p.tucano.connect()
  p.source().say('hello', ID)
  p.ask({ id: 1, method: 'snapshot' })
  p.source().event({ id: 1, result: {} }, 1)
  p.source().event({ event: 'a' }, 2)
  p.got.length = 0
  return p
}
const flush = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  FakeSource.all = []
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe("the page's line after a drop", () => {
  it('says it can take its line up again, and does so with what it heard: the browser’s own retry needs no reload', async () => {
    const p = loaded()
    expect(p.source().url).toBe('./events?steps=1&resume=')
    p.tucano.viewing('c1')
    p.asked.length = 0
    p.source().fails(0) // the network went; the browser tries again by itself, on the same EventSource
    p.source().say('resumed')
    p.source().event({ event: 'b' }, 3)
    await flush()
    expect(p.got).toEqual([{ event: 'b' }])
    expect(p.asked).toEqual([`./viewing?c=${ID}`]) // what it has open, said again: the server forgot it at the drop
    expect(p.reloads).toBe(0)
    expect(FakeSource.all).toHaveLength(1)
  })

  it('starts over when the server answers with another line: it restarted, or no longer keeps it all', async () => {
    const p = loaded()
    p.source().fails(0)
    p.source().say('hello', 'another')
    await flush()
    expect(p.reloads).toBe(1)
    expect(p.source().closed).toBe(true)
    p.fire('pagehide') // the reload: neither line waits for a page that won't come back
    expect(p.beacons.map(([url]) => url)).toEqual([`./viewing?c=${ID}`, './viewing?c=another'])
  })

  it('a quiet line (a sleep) is asked for again from where it was, once; still nothing, and the page starts over', async () => {
    const p = loaded()
    await vi.advanceTimersByTimeAsync(70_000)
    expect(FakeSource.all).toHaveLength(2)
    expect(FakeSource.all[0]!.closed).toBe(true)
    expect(p.source().url).toBe(`./events?steps=1&resume=${encodeURIComponent(`${ID}:2`)}`)
    expect(p.reloads).toBe(0)
    p.source().say('resumed')
    p.source().event({ event: 'b' }, 3)
    expect(p.got).toEqual([{ event: 'b' }])
    await vi.advanceTimersByTimeAsync(70_000) // quiet again, and this time nothing comes of asking
    expect(FakeSource.all).toHaveLength(3)
    expect(p.reloads).toBe(0)
    await vi.advanceTimersByTimeAsync(70_000)
    expect(FakeSource.all).toHaveLength(3)
    expect(p.reloads).toBe(1)
  })

  it('a network that swallows everything (a tunnel) is waited for, asking again each minute', async () => {
    const p = loaded()
    p.answers = () => {
      throw new Error('nothing comes back')
    }
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(p.reloads).toBe(0)
    expect(FakeSource.all.length).toBeGreaterThanOrEqual(5)
    expect(FakeSource.all.filter((s) => !s.closed)).toEqual([p.source()])
    p.source().say('resumed')
    p.source().event({ event: 'b' }, 3)
    expect(p.got).toEqual([{ event: 'b' }])
  })

  it('a network that is down for long is waited for, not started over', async () => {
    const p = loaded()
    for (let i = 0; i < 100; i++) {
      p.source().fails(0) // the browser's tries, every 3 s
      await vi.advanceTimersByTimeAsync(3_000)
    }
    expect(FakeSource.all).toHaveLength(1)
    p.source().say('resumed')
    p.source().event({ event: 'b' }, 3)
    expect(p.got).toEqual([{ event: 'b' }])
    expect(p.reloads).toBe(0)
  })

  it('a try the server refuses (a proxy’s 502) is made again, later each time, from the same place', async () => {
    const p = loaded()
    p.answers = () => ({ status: 502 })
    for (const wait of [1_000, 2_000, 4_000]) {
      const before = FakeSource.all.length
      p.source().fails(2)
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(FakeSource.all).toHaveLength(before)
      await vi.advanceTimersByTimeAsync(1)
      expect(FakeSource.all).toHaveLength(before + 1)
      expect(p.source().url).toContain(encodeURIComponent(`${ID}:2`))
    }
    p.source().say('resumed')
    p.source().fails(2)
    await vi.advanceTimersByTimeAsync(1_000) // back to one second once it worked
    expect(FakeSource.all).toHaveLength(5)
    expect(p.reloads).toBe(0)
  })

  it('without access anymore it stops: no other try, no reload', async () => {
    const p = loaded()
    p.answers = () => ({ status: 401 })
    p.source().fails(2)
    await vi.advanceTimersByTimeAsync(300_000)
    expect(FakeSource.all).toHaveLength(1)
    expect(p.reloads).toBe(0)
  })

  it('the network coming back asks at once, and only for a page that has its workspace', async () => {
    const p = loaded()
    p.fire('online')
    expect(FakeSource.all).toHaveLength(2)
    expect(FakeSource.all[0]!.closed).toBe(true)
    FakeSource.all = []
    const early = page()
    early.tucano.connect()
    early.source().say('hello', ID)
    early.source().event({ event: 'a' }, 1) // the workspace is still coming down that connection
    early.fire('online')
    expect(FakeSource.all).toHaveLength(1)
  })

  it('what it heard already, sent again, goes nowhere (a proxy that drops the Last-Event-ID header)', () => {
    const p = loaded()
    p.source().event({ event: 'b' }, 3)
    p.source().fails(0)
    p.source().say('resumed')
    for (const [e, n] of [['a', 2], ['b', 3], ['c', 4]] as const) p.source().event({ event: e }, n)
    expect(p.got).toEqual([{ event: 'b' }, { event: 'c' }])
  })

  it('closing says so, so the server keeps nothing for it', () => {
    const p = loaded()
    p.fire('pagehide')
    expect(p.beacons).toEqual([[`./viewing?c=${ID}`, '{"closed":true}']])
  })

  it('with a server from before this (no numbers), it starts over after a drop or a minute of silence, as always', async () => {
    for (const how of ['drop', 'quiet']) {
      FakeSource.all = []
      const p = page()
      p.tucano.connect()
      p.source().say('hello', ID)
      p.ask({ id: 1, method: 'snapshot' })
      p.source().event({ id: 1, result: {} })
      p.source().event({ event: 'a' })
      p.source().event({ event: 'b' })
      expect(p.got).toHaveLength(3)
      if (how === 'drop') (p.source().fails(0), p.source().say('hello', 'another'))
      await vi.advanceTimersByTimeAsync(how === 'drop' ? 0 : 70_000)
      expect(p.reloads, how).toBe(1)
      expect(FakeSource.all, how).toHaveLength(1)
    }
  })
})
