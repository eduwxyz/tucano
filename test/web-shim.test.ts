import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACCESS_SHIM, INSECURE_CONTEXT_SHIM, RELOAD_SHIM } from '../src/server/web-shim'

// Runs the page's shim against a stand-in browser that is not a secure context: no
// crypto.randomUUID, no navigator.clipboard.
function insecure(copied: { ok: boolean } = { ok: true }): { crypto: Record<string, unknown>; navigator: Record<string, unknown>; texts: string[] } {
  const texts: string[] = []
  const crypto = { getRandomValues: (a: Uint8Array) => (a.forEach((_, i) => (a[i] = (i * 37 + 11) & 255)), a) } as Record<string, unknown>
  const navigator: Record<string, unknown> = {}
  const document = {
    createElement: () => ({ setAttribute() {}, style: {}, value: '', select() {} }),
    body: { appendChild: (e: { value: string }) => texts.push(e.value), removeChild() {} },
    execCommand: () => copied.ok
  }
  new Function('crypto', 'navigator', 'document', 'Uint8Array', INSECURE_CONTEXT_SHIM)(crypto, navigator, document, Uint8Array)
  return { crypto, navigator, texts }
}

describe('the page shim for a browser outside a secure context', () => {
  it('can be followed by another script that starts with a parenthesis', () => {
    const ran: string[] = []
    const crypto = { randomUUID: () => 'x', getRandomValues: (a: Uint8Array) => a }
    new Function('crypto', 'navigator', 'document', 'Uint8Array', 'ran', `${INSECURE_CONTEXT_SHIM}(() => { ran.push('next') })()`)(crypto, { clipboard: {} }, {}, Uint8Array, ran)
    expect(ran).toEqual(['next'])
  })

  it('gives crypto.randomUUID, as a version 4 UUID', () => {
    const { crypto } = insecure()
    const id = (crypto['randomUUID'] as () => string)()
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('gives different ids when the random bytes differ', () => {
    let n = 0
    const crypto = { getRandomValues: (a: Uint8Array) => (a.forEach((_, i) => (a[i] = (i + ++n) & 255)), a) } as Record<string, unknown>
    new Function('crypto', 'navigator', 'document', 'Uint8Array', INSECURE_CONTEXT_SHIM)(crypto, {}, {}, Uint8Array)
    const f = crypto['randomUUID'] as () => string
    expect(f()).not.toBe(f())
  })

  it('leaves the browser’s own randomUUID and clipboard alone', () => {
    const own = () => 'own'
    const clipboard = { writeText: () => Promise.resolve() }
    const crypto = { randomUUID: own, getRandomValues: (a: Uint8Array) => a } as Record<string, unknown>
    const navigator: Record<string, unknown> = { clipboard }
    new Function('crypto', 'navigator', 'document', 'Uint8Array', INSECURE_CONTEXT_SHIM)(crypto, navigator, {}, Uint8Array)
    expect(crypto['randomUUID']).toBe(own)
    expect(navigator['clipboard']).toBe(clipboard)
  })

  it('copies text through a textarea when there is no clipboard', async () => {
    const { navigator, texts } = insecure()
    await (navigator['clipboard'] as { writeText: (t: string) => Promise<void> }).writeText('hello')
    expect(texts).toEqual(['hello'])
  })

  it('says so when the browser refuses the copy', async () => {
    const { navigator } = insecure({ ok: false })
    await expect((navigator['clipboard'] as { writeText: (t: string) => Promise<void> }).writeText('x')).rejects.toThrow()
  })
})

// A page whose person was removed (or whose key stopped opening anything): the server answers 401.
// The page says so plainly and stops, instead of keeping what it showed and dropping what's sent.
type Node = { tag: string; textContent: string; style: { cssText: string }; children: Node[]; append: (...n: Node[]) => void }
function page(lang: string, answer: () => Promise<{ status: number }>, account = false): { access: { gone: boolean; answer: (s: number) => boolean; check: () => Promise<boolean> }; body: Node[]; asked: string[] } {
  const body: Node[] = []
  const asked: string[] = []
  const el = (tag: string): Node => {
    const n: Node = { tag, textContent: '', style: { cssText: '' }, children: [], append: (...c) => void n.children.push(...c) }
    return n
  }
  const document = { documentElement: { lang }, title: 'Tucano', createElement: el, body: { replaceChildren: (...n: Node[]) => void body.splice(0, body.length, ...n) } }
  const fetch = (url: string) => (asked.push(url), answer())
  const access = new Function('document', 'fetch', 'window', `${ACCESS_SHIM}; return access`)(document, fetch, { __TUCANO_ACCOUNT__: account })
  return { access, body, asked }
}
const text = (n: Node): string => [n.textContent, ...n.children.map(text)].join(' ')

describe('the page when its access ends', () => {
  it('a 401 replaces the page with "you no longer have access", in the app’s language', () => {
    const pt = page('pt-BR', async () => ({ status: 200 }))
    expect(pt.access.answer(200)).toBe(false)
    expect(pt.body).toEqual([])
    expect(pt.access.answer(401)).toBe(true)
    expect(pt.access.gone).toBe(true)
    expect(text(pt.body[0]!)).toContain('Você não tem mais acesso a este Tucano')
    const en = page('en', async () => ({ status: 200 }))
    en.access.answer(401)
    expect(text(en.body[0]!)).toContain('You no longer have access to this Tucano')
  })

  it('offers the email sign-in where people sign in with their account, and only there', () => {
    const seen = (account: boolean): string => {
      const p = page('pt-BR', async () => ({ status: 200 }), account)
      p.access.answer(401)
      return text(p.body[0]!)
    }
    expect(seen(true)).toContain('Entrar com o e-mail')
    expect(seen(false)).not.toContain('Entrar com o e-mail')
  })

  it('a dropped line asks the server whether it still gets in; a network error is not a refusal', async () => {
    const out = page('pt', async () => ({ status: 401 }))
    expect(await out.access.check()).toBe(true)
    expect(out.asked).toHaveLength(1)
    const down = page('pt', () => Promise.reject(new Error('offline')))
    expect(await down.access.check()).toBe(false)
    expect(down.body).toEqual([])
    const fine = page('pt', async () => ({ status: 200 }))
    expect(await fine.access.check()).toBe(false)
  })

  it('the bridge uses it: a refused send, a line closed for good, and no reload once access is gone', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const web = server.slice(server.indexOf('const WEB = `'))
    expect(web).toContain('${ACCESS_SHIM}')
    expect(web).toMatch(/if \(access\.answer\(r\.status\)\) return/)
    expect(web).toMatch(/es\.onerror = /)
    expect(web).toMatch(/const restart = \(\) => \{\n\s+if \(access\.gone \|\| restarting\) return/)
  })
})

describe('the bridge script the server sends', () => {
  it('is JavaScript a browser can run, with the shims in it', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const start = server.indexOf('const WEB = `') + 'const WEB = `'.length
    // The template as JS reads it (its escapes, its two shims and the server's version), then the script it makes.
    const web = new Function('INSECURE_CONTEXT_SHIM', 'ACCESS_SHIM', 'RELOAD_SHIM', 'version', 'BOOT_SLOW_MS', 'accountsEnabled', 'return `' + server.slice(start, server.indexOf('\n`\n', start)) + '`')(INSECURE_CONTEXT_SHIM, ACCESS_SHIM, RELOAD_SHIM, '0.0.0', 8000, true) as string
    expect(web).toContain('window.__TUCANO_ACCOUNT__ = true')
    expect(() => new Function(web)).not.toThrow()
  })

  it('answers the right RPC on 413 or network failure, without retry', async () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const start = server.indexOf('    ch.port2.onmessage =')
    const handler = server.slice(start, server.indexOf('\n  }\n  // A notification', start))
    for (const status of [413, 0]) {
      const fetch = vi.fn(async () => { if (!status) throw new Error('offline'); return { status, ok: false } })
      const postMessage = vi.fn()
      const port2 = { postMessage, onmessage: (_: unknown) => {} }
      const restart = vi.fn()
      new Function('ch', 'access', 'fetch', 'restart', 'let firstAsk = 1, client = "c", loaded = true, firstTaken = false, beatsSince = 0;' + handler)({ port2 }, { answer: () => false }, fetch, restart)
      port2.onmessage({ data: { id: 42, method: 'sendMessage' } })
      await Promise.resolve()
      expect(postMessage).toHaveBeenCalledWith({ id: 42, transport: status })
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(restart).not.toHaveBeenCalled() // a page that has its state just says the send failed
    }
  })

  // The handler of the page's requests, with the first state not there yet.
  const firstState = (answer: (status: number) => boolean = () => false) => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const start = server.indexOf('    ch.port2.onmessage =')
    const handler = server.slice(start, server.indexOf('\n  }\n  // A notification', start))
    return (fetch: (...a: unknown[]) => Promise<unknown>) => {
      const postMessage = vi.fn()
      const restart = vi.fn()
      const startOver = vi.fn()
      const port2 = { postMessage, onmessage: (_: unknown) => {} }
      const state = new Function('ch', 'access', 'fetch', 'restart', 'startOver', 'es', 'let firstAsk = null, client = "c", loaded = false, firstTaken = false, beatsSince = 0;' + handler + '; return () => ({ firstAsk, firstTaken, beatsSince })')({ port2 }, { answer }, fetch, restart, startOver, { close: () => {} }) as () => { firstAsk: unknown; firstTaken: boolean; beatsSince: number }
      return { port2, postMessage, restart, startOver, state }
    }
  }

  it('starts the page over when the request for the first state fails, instead of a blank page', async () => {
    for (const fails of [async () => { throw new Error('offline') }, async () => ({ status: 502, ok: false }), async () => ({ status: 429, ok: false })]) {
      const page = firstState()(vi.fn(fails))
      page.port2.onmessage({ data: { id: 1, method: 'snapshot' } })
      await new Promise((r) => setTimeout(r, 0))
      expect(page.startOver).toHaveBeenCalledTimes(1)
      expect(page.restart).not.toHaveBeenCalled() // never at once: startOver waits, longer each time
      expect(page.postMessage).not.toHaveBeenCalled() // the state may still come (test/first-state.test.ts): the app goes on waiting
    }
  })

  it('waits 20 s for the first state’s request (a dead line after a sleep), 120 s for the others', async () => {
    const timeouts = vi.spyOn(AbortSignal, 'timeout')
    const page = firstState()(vi.fn(async () => ({ status: 204, ok: true })))
    page.port2.onmessage({ data: { id: 1, method: 'snapshot' } })
    page.port2.onmessage({ data: { id: 2, method: 'listRuns' } })
    expect(timeouts.mock.calls.map((c) => c[0])).toEqual([20000, 120000])
    timeouts.mockRestore()
    await new Promise((r) => setTimeout(r, 0))
    expect(page.state().firstTaken).toBe(true)
    expect(page.restart).not.toHaveBeenCalled()
    expect(page.startOver).not.toHaveBeenCalled()
  })

  it('a refused access shows its page, and does not start over', async () => {
    const page = firstState((s) => s === 401)(vi.fn(async () => ({ status: 401, ok: false })))
    page.port2.onmessage({ data: { id: 1, method: 'snapshot' } })
    await new Promise((r) => setTimeout(r, 0))
    expect(page.restart).not.toHaveBeenCalled()
    expect(page.startOver).not.toHaveBeenCalled()
  })

  it('does not start over on a refusal reloading cannot change (a proxy blocking the request): no reload loop', async () => {
    for (const status of [400, 403]) {
      const page = firstState()(vi.fn(async () => ({ status, ok: false })))
      page.port2.onmessage({ data: { id: 1, method: 'snapshot' } })
      await new Promise((r) => setTimeout(r, 0))
      expect(page.restart).not.toHaveBeenCalled()
      expect(page.startOver).not.toHaveBeenCalled()
      expect(page.postMessage).toHaveBeenCalledWith({ id: 1, transport: status })
    }
  })

  it('starts over when three beats come after the first state was asked and it never did', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const start = server.indexOf("    es.addEventListener('ping'")
    const listener = server.slice(start, server.indexOf('\n    })', start) + '\n    })'.length)
    const restart = vi.fn()
    const handlers: Record<string, () => void> = {}
    const es = { addEventListener: (name: string, fn: () => void) => (handlers[name] = fn) }
    // How many restarts after each beat.
    const run = (loaded: boolean, firstTaken: boolean): number[] => {
      restart.mockClear()
      new Function('es', 'startOver', `let heard = 0, loaded = ${loaded}, firstTaken = ${firstTaken}, beatsSince = 0;` + listener)(es, restart)
      return [1, 2, 3].map(() => (handlers['ping']!(), restart.mock.calls.length))
    }
    expect(run(false, true)).toEqual([0, 0, 1]) // the first two can have left before it: only the third says it was lost
    expect(run(true, true)).toEqual([0, 0, 0]) // it came
    expect(run(false, false)).toEqual([0, 0, 0]) // not asked yet
  })

  it('starts over a little later each time in a row (1 s, 2 s, 4 s… up to 30 s), so a refusing proxy is no tight loop', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const start = server.indexOf("  const TRIES = '")
    const def = server.slice(start, server.indexOf('\n  }\n', server.indexOf('const startOver', start)) + '\n  }\n'.length)
    const store = new Map<string, string>()
    const sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
    const delays: number[] = []
    const setTimeout = (_fn: () => void, ms: number) => void delays.push(ms)
    // Each reload is a new page: the count lives in the session, not in the script.
    const page = () => new Function('sessionStorage', 'setTimeout', 'restart', 'let loaded = false;' + def + '; return startOver')(sessionStorage, setTimeout, () => {}) as () => void
    for (let i = 0; i < 7; i++) page()()
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000])
    // A page whose storage is blocked (a private window) still starts over.
    delays.length = 0
    new Function('sessionStorage', 'setTimeout', 'restart', 'let loaded = false;' + def + '; return startOver')({ getItem: () => { throw new Error('blocked') }, setItem: () => {} }, setTimeout, () => {})()
    expect(delays).toEqual([1000])
  })

  it('starts over once per page, and not at all when the state arrives during the wait', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const start = server.indexOf("  const TRIES = '")
    const def = server.slice(start, server.indexOf('\n  }\n', server.indexOf('const startOver', start)) + '\n  }\n'.length)
    const timers: (() => void)[] = []
    const restart = vi.fn()
    const page = new Function('sessionStorage', 'setTimeout', 'restart', 'let loaded = false;' + def + '; return { startOver, arrive: () => (loaded = true) }')(
      { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      (fn: () => void) => void timers.push(fn),
      restart
    ) as { startOver: () => void; arrive: () => void }
    page.startOver()
    page.startOver() // a fourth beat during the wait
    expect(timers).toHaveLength(1)
    page.arrive() // the state came while it waited
    timers[0]!()
    expect(restart).not.toHaveBeenCalled()
  })

  it('forgets the count once a state arrives', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    expect(server).toMatch(/loaded = true\n\s+try \{\n\s+sessionStorage\.removeItem\(TRIES\)/)
  })

  // The four update functions of the bridge, as the page gets them, with the desktop app's bridge
  // (window.tucanoDesktop) there or not.
  const updates = (desktop: unknown): { updateState: () => Promise<unknown>; onUpdate: (cb: (s: unknown) => void) => void; checkUpdates: () => void; installUpdate: () => void } => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const start = server.indexOf('const WEB = `') + 'const WEB = `'.length
    const web = new Function('INSECURE_CONTEXT_SHIM', 'ACCESS_SHIM', 'RELOAD_SHIM', 'version', 'BOOT_SLOW_MS', 'accountsEnabled', 'return `' + server.slice(start, server.indexOf('\n`\n', start)) + '`')('', '', '', '0.0.0', 8000, true) as string
    const from = web.indexOf('    updateState:')
    const lines = web.slice(from, web.indexOf('\n', web.indexOf('    installUpdate:', from)))
    expect(from).toBeGreaterThan(0)
    return new Function('desktop', `return {\n${lines}\n}`)(desktop)
  }

  it("in a browser, says the server's version and that updates aren't its to do", async () => {
    const u = updates(undefined)
    expect(await u.updateState()).toEqual({ version: '0.0.0', status: 'off' })
    expect(() => (u.onUpdate(() => {}), u.checkUpdates(), u.installUpdate())).not.toThrow()
  })

  it("in the desktop app, shows the app's own updates, so a version that is ready is said with a server on screen", async () => {
    const asked: string[] = []
    let heard: ((s: unknown) => void) | undefined
    const ready = { version: '0.2.29', status: 'ready', next: '0.2.30' }
    const u = updates({
      updateState: async () => ready,
      onUpdate: (cb: (s: unknown) => void) => (heard = cb),
      checkUpdates: () => asked.push('check'),
      installUpdate: () => asked.push('install')
    })
    expect(await u.updateState()).toEqual(ready)
    const seen: unknown[] = []
    u.onUpdate((s) => seen.push(s))
    heard?.(ready)
    expect(seen).toEqual([ready])
    u.checkUpdates()
    u.installUpdate()
    expect(asked).toEqual(['check', 'install'])
  })

  it("with an older desktop app, whose bridge has no updates, or one that answers nothing, falls back to the server's", async () => {
    expect(await updates({ notify: () => {}, onOpen: () => {} }).updateState()).toEqual({ version: '0.0.0', status: 'off' })
    expect(await updates({ updateState: async () => null }).updateState()).toEqual({ version: '0.0.0', status: 'off' })
  })
})

// After the line dropped (the computer slept), the page starts again only once the server answers:
// reloaded while the network is still coming back, it would fail to load and leave a blank window.
describe('starting the page again after a drop', () => {
  afterEach(() => vi.useRealTimers())
  const browser = (answers: (() => Promise<{ ok: boolean; status: number }>)[]): { reloader: { start: () => void; nudge: () => void }; asked: { url: string; method?: string }[]; reloads: () => number } => {
    const asked: { url: string; method?: string }[] = []
    let reloads = 0
    const fetch = (url: string, init?: { method?: string }) => (asked.push({ url, method: init?.method }), (answers.shift() ?? (() => Promise.reject(new Error('offline'))))())
    const location = { reload: () => void reloads++ }
    const reloader = new Function('fetch', 'location', 'AbortController', `${RELOAD_SHIM}; return reloader`)(fetch, location, AbortController)
    return { reloader, asked, reloads: () => reloads }
  }
  const down = () => Promise.reject(new Error('offline'))
  const up = (status = 200) => () => Promise.resolve({ ok: status < 300, status })
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  }

  it('reloads at once when the server answers', async () => {
    vi.useFakeTimers()
    const b = browser([up()])
    b.reloader.start()
    await flush()
    expect(b.asked).toEqual([{ url: './', method: 'HEAD' }])
    expect(b.reloads()).toBe(1)
  })

  it('while the network is back, asks again, waiting longer each time, and reloads only then', async () => {
    vi.useFakeTimers()
    const b = browser([down, down, up(502), up()])
    b.reloader.start()
    await flush()
    expect(b.reloads()).toBe(0)
    await vi.advanceTimersByTimeAsync(999)
    expect(b.asked).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(b.asked).toHaveLength(2) // 1 s later
    await vi.advanceTimersByTimeAsync(2000)
    expect(b.asked).toHaveLength(3) // then 2 s: a proxy's 502 isn't the Tucano yet
    expect(b.reloads()).toBe(0)
    await vi.advanceTimersByTimeAsync(4000)
    expect(b.asked).toHaveLength(4) // then 4 s
    expect(b.reloads()).toBe(1)
  })

  it('the network coming back asks at once; starting twice asks once; a refusal still reloads (the page shows it)', async () => {
    vi.useFakeTimers()
    const b = browser([down, up(401)])
    b.reloader.start()
    b.reloader.start()
    await flush()
    expect(b.asked).toHaveLength(1)
    b.reloader.nudge()
    await flush()
    expect(b.asked).toHaveLength(2)
    expect(b.reloads()).toBe(1)
    const idle = browser([])
    idle.reloader.nudge() // nothing to start again: nothing asked
    expect(idle.asked).toHaveLength(0)
  })

  it('the bridge starts it instead of reloading, and the network coming back nudges it', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    const web = server.slice(server.indexOf('const WEB = `'))
    expect(web).toContain('${RELOAD_SHIM}')
    const restart = web.slice(web.indexOf('const restart = '), web.indexOf('\n  }\n', web.indexOf('const restart = ')))
    expect(restart).toContain('reloader.start()')
    expect(restart).not.toContain('location.reload()')
    expect(web).toMatch(/addEventListener\('online', \(\) => \(reloader\.nudge\(\)/)
  })
})
