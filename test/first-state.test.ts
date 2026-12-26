// The first thing the app asks for, when its request fails: the page's bridge (WEB in src/server/index.ts) as
// the server sends it, with the app's own calls behind it (src/renderer/src/rpc.ts), in a stand-in browser. The
// server may have taken a request that failed for the page, and then the state still comes on the line.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCESS_SHIM, RELOAD_SHIM } from '../src/server/web-shim'

const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
const start = server.indexOf('const WEB = `') + 'const WEB = `'.length
const BRIDGE = new Function('INSECURE_CONTEXT_SHIM', 'ACCESS_SHIM', 'RELOAD_SHIM', 'version', 'BOOT_SLOW_MS', 'accountsEnabled', 'return `' + server.slice(start, server.indexOf('\n`\n', start)) + '`')('', ACCESS_SHIM, RELOAD_SHIM, '0.0.0', 8000, false) as string

type Hear = (e: { data: string }) => void
// The line of events.
class Line {
  hears = new Map<string, Hear>()
  onmessage?: Hear
  readyState = 1
  addEventListener(name: string, hear: Hear): void {
    this.hears.set(name, hear)
  }
  close(): void {
    this.readyState = 2
  }
  says(name: string, data = ''): void {
    this.hears.get(name)?.({ data })
  }
}

// What one end sends, the other hears a moment later.
type End = { onmessage?: (e: { data: unknown }) => void; postMessage: (data: unknown) => void }
function channel(): { port1: End; port2: End } {
  const port1: End = { postMessage: (data) => queueMicrotask(() => port2.onmessage?.({ data })) }
  const port2: End = { postMessage: (data) => queueMicrotask(() => port1.onmessage?.({ data })) }
  return { port1, port2 }
}

// What the browser keeps from one load of the page to the next.
let kept: Map<string, string>
const tries = (): string | undefined => kept.get('tucano:first-state-tries')
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0)
const STATE = { you: 'ana' }

// A page just loaded, whose app asked for its first state and heard `status` (0: the network went).
async function load(status: number) {
  const { document } = parseHTML("<html lang='en'><body></body></html>")
  const line = new Line()
  let asked = 0
  let reloads = 0
  const window = Object.assign(new EventTarget(), {
    postMessage: (data: string, _to: string, ports: End[]) => window.dispatchEvent(Object.assign(new Event('message'), { data, ports, source: window }))
  })
  vi.stubGlobal('window', window)
  const browser = {
    EventSource: function EventSource() {
      return line
    },
    MessageChannel: channel,
    document,
    fetch: async (url: string) => {
      if (!url.startsWith('./rpc?')) return { ok: true, status: 200 }
      asked++
      if (!status) throw new TypeError('Failed to fetch')
      return { ok: status < 300, status }
    },
    location: { reload: () => reloads++ },
    navigator: {},
    sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) },
    window
  }
  new Function(...Object.keys(browser), BRIDGE)(...Object.values(browser))
  vi.resetModules() // each load of the page is a new app
  const { call, connect } = await import('../src/renderer/src/rpc')
  const connected = connect(() => {})
  line.says('hello', 'line-1')
  await connected
  // What the app heard of its first state: nothing yet, the state or an error.
  let app: unknown = 'waiting'
  call('snapshot').then((s) => (app = s), (e: unknown) => (app = e))
  await settle()
  return {
    app: () => app,
    asked: () => asked,
    reloads: () => reloads,
    // As the server sends it to the request with this number.
    stateComes: async () => {
      if (line.readyState === 1) line.onmessage?.({ data: JSON.stringify({ id: 1, result: STATE }) })
      await settle()
    }
  }
}

describe("the page's first request", () => {
  beforeEach(() => {
    kept = new Map()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each([
    ['the network went', 0],
    ['a proxy gave up on it', 408],
    ["a proxy lost the server's answer", 502]
  ])('opens with the state that comes all the same after %s, without loading again', async (_what, status) => {
    const page = await load(status)
    await vi.advanceTimersByTimeAsync(900)
    await page.stateComes()
    expect(page.app()).toEqual(STATE)
    expect(tries()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(page.reloads()).toBe(0)
    expect(page.asked()).toBe(1)
  })

  // How many loads in a row failed before, and the wait of this one.
  it.each([
    [0, 0, 1000],
    [502, 0, 1000],
    [502, 3, 8000],
    [502, 6, 30_000]
  ])('after a %i with %i before it, loads again once, %i ms later, when no state comes', async (status, before, wait) => {
    if (before) kept.set('tucano:first-state-tries', String(before))
    const page = await load(status)
    await vi.advanceTimersByTimeAsync(wait - 1)
    expect(page.reloads()).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(page.reloads()).toBe(1)
    expect(tries()).toBe(String(before + 1))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(page.reloads()).toBe(1)
    expect(page.app()).toBe('waiting')
  })

  it.each([400, 403])("stays, and tells the app, after a %i that loading again can't change", async (status) => {
    const page = await load(status)
    expect(page.app()).toBeInstanceOf(Error)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(page.reloads()).toBe(0)
  })
})
