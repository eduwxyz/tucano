// The other ways out to the internet of an agent's browser: a person's own computer (the line, core/net-link.ts and
// core/tunnel.ts) and a proxy (core/exits.ts). Over real sockets, in one process; what a real Chrome does is last.
import { mkdtempSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import { connect, createServer as createTcp, type AddressInfo, type Server as TcpServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { Browser, type BotCheck, type BrowserHost } from '../src/core/browser'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'
import { Db } from '../src/core/db'
import { dialProxy, ExitGate, ProxyRefused } from '../src/core/exits'
import { HomeLines, NetUplink } from '../src/core/net-link'
import type { LinkPort } from '../src/core/node-link'
import { dialPublic, Tunnel } from '../src/core/tunnel'
import { NetLinkHttp } from '../src/server/net-link-http'
import { parseProxy, proxyLabel, type BrowserExit, type ProxyWhen } from '../src/shared/exit'
import { NODE_LINK_HEADER, NODE_NET_PATH, type UplinkStatus } from '../src/shared/node-link'
import type { Agent, BrowserReply } from '../src/shared/types'
import { readWall, type PageSigns } from '../src/shared/wall'
import { until } from './helpers/node-link'

const undo: (() => unknown)[] = []
afterEach(async () => {
  for (const f of undo.splice(0).reverse()) await f()
})
const portOf = (s: Server | TcpServer): number => (s.address() as AddressInfo).port
async function up<S extends Server | TcpServer>(s: S): Promise<S> {
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()))
  undo.push(() => ('closeAllConnections' in s && s.closeAllConnections(), new Promise((r) => s.close(r))))
  return s
}
const to = (port: number): Promise<Socket> => new Promise((ok, no) => { const s = connect(port, '127.0.0.1', () => ok(s)); s.once('error', no) })
const all = async (s: Duplex): Promise<Buffer> => {
  const parts: Buffer[] = []
  for await (const c of s) parts.push(c as Buffer)
  return Buffer.concat(parts)
}

// The two ends of a tunnel with nothing in between.
function pair(dial: (host: string, port: number) => Promise<Duplex>): { server: Tunnel; mac: Tunnel; onWay: () => number } {
  let way = 0
  const later = (t: () => Tunnel) => (f: Buffer): void => {
    way += f.length
    setImmediate(() => ((way -= f.length), t().receive(Buffer.from(f))))
  }
  const server: Tunnel = new Tunnel(later(() => mac))
  const mac: Tunnel = new Tunnel(later(() => server), dial)
  return { server, mac, onWay: () => way }
}

describe('many connections on one line', () => {
  it('carries a big answer whole, beside others, and counts it', async () => {
    const big = Buffer.alloc(3_000_000, 'tucano')
    const site = await up(createTcp((s) => void s.once('data', (d) => s.end(d.toString() === 'big' ? big : `eco ${d.toString()}`))))
    const { server, mac } = pair(() => to(portOf(site)))
    const ask = async (what: string): Promise<Buffer> => {
      const s = await server.open('loja.example', 443)
      s.write(what)
      return all(s)
    }
    const [a, b, c] = await Promise.all([ask('big'), ask('oi'), ask('big')])
    expect(b.toString()).toBe('eco oi')
    expect(a.equals(big)).toBe(true)
    expect(c.equals(big)).toBe(true)
    expect(mac.bytes).toBeGreaterThan(6_000_000)
    await until(() => server.size === 0 && mac.size === 0)
  })

  it('a site that closes right after its last byte loses none of them on a slow line, and a cut is never an end', async () => {
    // Around what fits on the way: in some of these the last bytes still wait for their turn with the site long gone.
    const sizes = [900_000, 960_000, 1_000_000, 1_020_000, 1_040_000, 1_060_000, 1_080_000, 1_100_000]
    const site = await up(createTcp((s) => void s.on('error', () => {}).once('data', (d) => s.end(Buffer.alloc(Number(d), 'tucano')))))
    const { server, mac } = pair(() => to(portOf(site)))
    const got = await Promise.all(
      sizes.map(async (size) => {
        const s = await server.open('loja.example', 443)
        s.write(String(size))
        await new Promise((r) => setTimeout(r, 200))
        return (await all(s)).length
      })
    )
    expect(got).toEqual(sizes)
    await until(() => server.size === 0 && mac.size === 0)
    const cut = await server.open('loja.example', 443)
    cut.write('4000000')
    await new Promise((r) => cut.once('data', r))
    mac.close()
    server.receive(Buffer.concat([Buffer.from([6, 0, 0, 0, 9])])) // CLOSE with no END before it
    await expect(all(cut)).rejects.toThrow()
  })

  it('a page that stops reading holds up only itself, and never fills the memory', async () => {
    let sent = 0
    const site = await up(
      createTcp((s) => {
        s.on('error', () => {})
        const more = (): void => {
          while (!s.destroyed && sent < 50_000_000 && s.write(Buffer.alloc(64_000))) sent += 64_000
        }
        s.on('drain', more)
        more()
      })
    )
    const eco = await up(createTcp((s) => void s.end('oi')))
    const { server } = pair((h) => to(portOf(h === 'slow' ? site : eco)))
    const slow = await server.open('slow', 443)
    await new Promise((r) => setTimeout(r, 300))
    expect(sent).toBeLessThan(12_000_000) // what the two sockets and the window hold, of 50 MB
    expect((await all(await server.open('fast', 443))).toString()).toBe('oi')
    slow.destroy()
  })

  it('says why it couldn’t, and everything on it ends with the line', async () => {
    const quiet = await up(createTcp(() => {}))
    const { server, mac } = pair((h, p) => (h === 'casa' ? dialPublic('192.168.0.1', p) : to(portOf(quiet))))
    await expect(server.open('casa', 443)).rejects.toMatchObject({ code: 'refused' })
    const s = await server.open('loja.example', 443)
    const closed = new Promise((r) => s.once('close', r))
    server.close()
    mac.close()
    await closed
    await expect(server.open('loja.example', 443)).rejects.toMatchObject({ code: 'away' })
  })
})

describe('what a lent internet reaches', () => {
  const at = (...ips: string[]) => async () => ips.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))
  it('nothing inside: this computer, its network, the router’s own address, by number or by name', async () => {
    for (const host of ['127.0.0.1', '10.0.0.5', '192.168.0.1', '169.254.169.254', '100.100.1.1', '[::1]', '[fd00::1]', '[::ffff:192.168.0.1]']) await expect(dialPublic(host, 443), host).rejects.toMatchObject({ code: 'refused' })
    await expect(dialPublic('roteador.example', 443, { resolve: at('192.168.0.1') })).rejects.toMatchObject({ code: 'refused' })
    await expect(dialPublic('meio.example', 443, { resolve: at('8.8.8.8', '10.0.0.1') })).rejects.toMatchObject({ code: 'refused' }) // one inside is enough
    await expect(dialPublic('casa.example', 443, { resolve: at('200.1.2.3'), home: '200.1.2.3' })).rejects.toMatchObject({ code: 'refused' })
  })
  it('and only a website’s ports', async () => {
    for (const port of [22, 25, 445, 3306, 8080]) await expect(dialPublic('8.8.8.8', port), String(port)).rejects.toMatchObject({ code: 'refused' })
    await expect(dialPublic('nada.example', 443, { resolve: at() })).rejects.toMatchObject({ code: 'notfound' })
  })
})

// A server with the line's door on it, as src/server/index.ts has it, and a computer calling with that key.
async function lend(o: { keys?: Record<string, { owner?: boolean; person?: string }>; token?: string; device?: string; dial: () => Promise<Socket>; lines?: HomeLines }): Promise<{ lines: HomeLines; net: NetLinkHttp; uplink: NetUplink; seen: UplinkStatus[]; sites: string[]; pages: string[]; origin: string }> {
  const lines = o.lines ?? new HomeLines({ owner: () => 'edu', known: (p) => ['edu', 'ana'].includes(p) })
  const net = new NetLinkHttp((note, port) => void lines.attach(port as unknown as LinkPort, note))
  const keys = o.keys ?? { chave: { owner: true } }
  const http = await up(createServer((_req, res) => void res.writeHead(keys[/tucano=(\w+)/.exec(_req.headers.cookie ?? '')?.[1] ?? ''] ? 426 : 401).end()))
  http.on('upgrade', (req, socket, head) => void (net.handles(req) ? net.upgrade(req, socket, head, '200.1.2.3', async () => keys[/tucano=(\w+)/.exec(req.headers.cookie ?? '')?.[1] ?? '']) : socket.destroy()))
  undo.push(() => net.closeAll())
  const seen: UplinkStatus[] = []
  const sites: string[] = []
  const pages: string[] = []
  const origin = `http://127.0.0.1:${portOf(http)}`
  const uplink = new NetUplink({ serverId: 's1', origin, token: o.token ?? 'chave', device: o.device ?? 'mac-1', name: 'MacBook do Edu', dial: o.dial, onStatus: (s) => seen.push(s), onSite: (h) => sites.push(h), onPage: (p) => pages.push(p), backoffMs: [20] })
  uplink.start()
  undo.push(() => uplink.stop())
  return { lines, net, uplink, seen, sites, pages, origin }
}

describe('a computer’s internet, on a line to the server', () => {
  it('opens a site from the computer, tells it the address it calls from, and comes back when the line drops', async () => {
    const site = await up(createTcp((s) => void s.end('da casa')))
    const { lines, net, uplink, seen, sites, pages } = await lend({ dial: () => to(portOf(site)) })
    await until(() => seen.at(-1)?.state === 'connected')
    expect(lines.of('edu')?.name).toBe('MacBook do Edu')
    expect(lines.of('ana')).toBeUndefined()
    expect((await all(await lines.of('edu')!.tunnel.open('loja.example', 443))).toString()).toBe('da casa')
    expect(sites).toEqual(['loja.example'])
    lines.of('edu')!.page('loja.example <b>')
    await until(() => pages.length === 1)
    expect(pages).toEqual(['loja.exampleb'])
    const before = uplink.bytes
    net.closeAll()
    await until(() => seen.filter((s) => s.state === 'connected').length === 2)
    expect(uplink.bytes).toBeGreaterThanOrEqual(before)
    expect((await all(await lines.of('edu')!.tunnel.open('loja.example', 443))).toString()).toBe('da casa')
    uplink.stop()
    await until(() => !lines.of('edu'))
  })

  it('is each person’s own, and ends when they are removed', async () => {
    const lines = new HomeLines({ owner: () => 'edu', known: (p) => ['edu', 'ana'].includes(p) })
    const { net, seen } = await lend({ lines, keys: { daana: { person: 'ana' } }, token: 'daana', dial: () => Promise.reject(new Error('no')) })
    await until(() => seen.at(-1)?.state === 'connected')
    expect(lines.of('edu')).toBeUndefined()
    expect(lines.of(undefined)).toBeUndefined()
    expect(lines.of('ana')).toBeDefined()
    net.closeAll('edu')
    expect(lines.of('ana')).toBeDefined()
    net.closeAll('ana')
    expect(lines.of('ana')).toBeUndefined()
  })

  it('says a key was refused, and never opens for a page of another site', async () => {
    const { seen, origin } = await lend({ token: 'outra', dial: () => Promise.reject(new Error('no')) })
    await until(() => seen.at(-1)?.state === 'refused')
    const status = await new Promise<number | undefined>((r) => {
      const q = request(`${origin}${NODE_NET_PATH}?device=x`, { headers: { cookie: 'tucano=chave', connection: 'upgrade', upgrade: 'websocket', 'sec-websocket-key': 'eA==', 'sec-websocket-version': '13' } }, (res) => r(res.statusCode))
      q.on('upgrade', (_res, s) => (s.destroy(), r(101)))
      q.end()
    })
    expect(status).toBe(403)
    expect(NODE_LINK_HEADER).toBe('x-tucano-node')
  })
})

describe('a proxy’s address', () => {
  it('is read as they are sold, and shown without who signs in', () => {
    expect(parseProxy('socks5://ana:s%40nha@p.example:1080')).toEqual({ scheme: 'socks5', host: 'p.example', port: 1080, user: 'ana', password: 's@nha' })
    expect(parseProxy('p.example:8000:ana:a:b')).toEqual({ scheme: 'http', host: 'p.example', port: 8000, user: 'ana', password: 'a:b' })
    expect(parseProxy('ana:x@p.example:3128')).toMatchObject({ scheme: 'http', user: 'ana', port: 3128 })
    expect(parseProxy('https://p.example')).toEqual({ scheme: 'https', host: 'p.example', port: 443 })
    expect(proxyLabel(parseProxy('socks5://ana:x@p.example:1080')!)).toBe('socks5://p.example:1080')
    for (const bad of ['', 'ftp://x:1', 'http://a b:1', 'http://x:99999', 'http://']) expect(parseProxy(bad), bad).toBeUndefined()
  })
})

// A SOCKS5 proxy that asks for a user and a password, and says where it was asked to go.
async function socks(asked: string[], target: () => number): Promise<number> {
  const s = await up(
    createTcp((c) => {
      c.on('error', () => {})
      const step = (n: number): Promise<Buffer> => new Promise((r) => c.once('data', (d: Buffer) => (expect(d.length).toBeGreaterThanOrEqual(n), r(d))))
      void (async () => {
        await step(3)
        c.write(Buffer.from([5, 2]))
        const who = await step(5)
        const ok = who.toString('latin1').includes('ana') && who.toString('latin1').includes('senha')
        c.write(Buffer.from([1, ok ? 0 : 1]))
        if (!ok) return c.end()
        const d = await step(7)
        asked.push(`${d.subarray(5, 5 + d[4]!).toString()}:${d.readUInt16BE(5 + d[4]!)}`)
        const far = connect(target(), '127.0.0.1', () => {
          c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
          c.pipe(far).pipe(c)
        })
        far.on('error', () => c.destroy())
      })()
    })
  )
  return portOf(s)
}

// A request through the gate, as a Chrome makes it.
async function through(gate: { url: string; username: string; password: string }, url: string, pass = gate.password): Promise<{ status?: number; text: string }> {
  return new Promise((ok, no) => {
    const g = new URL(gate.url)
    request({ host: g.hostname, port: g.port, path: url, headers: { host: new URL(url).host, 'proxy-authorization': `Basic ${Buffer.from(`${gate.username}:${pass}`).toString('base64')}` } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => ok({ status: res.statusCode, text }))
    })
      .on('error', no)
      .end()
  })
}

describe('the door a browser goes out by', () => {
  it('needs the lane’s own password, and turns one lane without the others', async () => {
    const site = await up(createServer((req, res) => void res.end(`${req.headers.host}${req.url} ${req.headers['proxy-authorization'] ?? 'sem senha'}`)))
    const { server } = pair(() => to(portOf(site)))
    const gate = new ExitGate({ home: (lane) => (lane === 'a' ? server : undefined), proxy: () => undefined })
    undo.push(() => gate.close())
    const a = await gate.for('a')
    const b = await gate.for('b')
    expect((await through(a, 'http://loja.example/x', 'errada')).status).toBe(407)
    expect((await through({ ...a, username: b.username }, 'http://loja.example/x')).status).toBe(407)
    gate.turn('a', 'home')
    expect(await through(a, 'http://loja.example/x?y=1')).toEqual({ status: 200, text: 'loja.example/x?y=1 sem senha' })
    expect(gate.way('b')).toBe('direct')
    // This computer's own addresses stay here, whichever way the rest goes.
    expect((await through(a, `http://127.0.0.1:${portOf(site)}/z`)).text).toContain('/z')
  })

  it('a computer that left leaves the usual way; a proxy that fails never does', async () => {
    const direct = await up(createServer((_req, res) => void res.end('direto')))
    let home: Tunnel | undefined = pair(() => to(portOf(direct))).server
    const gate = new ExitGate({ home: () => home, proxy: () => ({ scheme: 'http', host: '127.0.0.1', port: 1 }) })
    undo.push(() => gate.close())
    const a = await gate.for('a')
    gate.turn('a', 'home')
    expect((await through(a, 'http://loja.example/')).text).toBe('direto')
    home = undefined
    await through(a, 'http://nao-existe.invalid/')
    expect(gate.way('a')).toBe('direct')
    gate.turn('a', 'proxy')
    expect((await through(a, 'http://example.com/')).status).toBe(502)
    expect(gate.way('a')).toBe('proxy')
  })

  it('goes through a SOCKS5 and an HTTP proxy that ask who it is', async () => {
    const site = await up(createTcp((s) => void s.end('chegou')))
    const asked: string[] = []
    const port = await socks(asked, () => portOf(site))
    expect((await all(await dialProxy({ scheme: 'socks5', host: '127.0.0.1', port, user: 'ana', password: 'senha' }, 'loja.example', 443))).toString()).toBe('chegou')
    expect(asked).toEqual(['loja.example:443'])
    await expect(dialProxy({ scheme: 'socks5', host: '127.0.0.1', port, user: 'ana', password: 'x' }, 'loja.example', 443)).rejects.toEqual(new ProxyRefused('auth'))
    const http = await up(createServer())
    http.on('connect', (req, s) => {
      if (req.headers['proxy-authorization'] !== `Basic ${Buffer.from('ana:senha').toString('base64')}`) return void s.end('HTTP/1.1 407 No\r\n\r\n')
      asked.push(req.url!)
      s.end('HTTP/1.1 200 OK\r\n\r\nchegou') // the first bytes of the site right behind the answer
    })
    expect((await all(await dialProxy({ scheme: 'http', host: '127.0.0.1', port: portOf(http), user: 'ana', password: 'senha' }, 'loja.example', 443))).toString()).toBe('chegou')
    expect(asked[1]).toBe('loja.example:443')
    await expect(dialProxy({ scheme: 'http', host: '127.0.0.1', port: portOf(http) }, 'loja.example', 443)).rejects.toMatchObject({ why: 'auth' })
  })
})

// ---------- when the agent's browser takes it ----------

const lia: Agent = { id: 'lia', name: 'Lia', handle: 'lia', role: '', color: 'rose', instructions: '', modelId: 'opus', effort: 'high', limit: 1, used: 0, grants: {}, memory: 'read', computer: false, browser: true, archived: false }
const ctx = { conversationId: 'c1', messageId: 'm1' }
const REFUSED: PageSigns = { chars: 60, more: false, words: "you've been blocked by network security. to continue, log in", links: 2, fields: 0, buttons: 0, password: 0, frames: [], marks: [] }
const FINE: PageSigns = { ...REFUSED, chars: 5000, more: true, words: 'brasil é terra indígena', links: 160 }

// A browser on a site that refuses every address but the ones in `lets`.
function site(o: { lets: BrowserExit[]; home?: string; proxy?: ProxyWhen; server?: boolean }): { open: (url?: string) => Promise<string>; ops: string[]; checks: BotCheck[]; at: { home?: string }; browser: Browser } {
  const ops: string[] = []
  const checks: BotCheck[] = []
  const at = { ...(o.home ? { home: o.home } : {}) } as { home?: string }
  let way: BrowserExit = 'direct'
  let url = ''
  const host: BrowserHost = async (_lane, op, args = {}): Promise<BrowserReply> => {
    if (op === 'exit') way = args['way'] as BrowserExit
    if (typeof args['url'] === 'string') url = args['url']
    if (op === 'open' || op === 'exit') ops.push(op === 'open' ? `open ${way}` : `exit ${way}`)
    const exit = way === 'direct' ? {} : { exit: way }
    if (op === 'headful') return { url, title: '', headful: false }
    return { url, title: 'página', signs: !url.includes('recusa') || o.lets.includes(way) ? FINE : REFUSED, elements: [], ...exit }
  }
  const db = new Db(join(mkdtempSync(join(tmpdir(), 'exits-')), 't.db'))
  undo.push(() => db.close())
  const browser = new Browser({
    host, db, dataDir: tmpdir(), emit: () => {}, me: () => 'Edu', wallWaitMs: 0, onCheck: (e) => checks.push(e),
    exits: { server: o.server ?? true, home: () => at.home, proxy: () => (o.proxy ? { when: o.proxy, label: 'socks5://p.example:1080' } : undefined) }
  })
  const open = async (u = 'https://recusa.example/'): Promise<string> => ((await browser.call(lia, 'browser_open', { url: u }, ctx)).result.content[0] as { text: string }).text
  return { open, ops, checks, at, browser }
}

describe('a site that refuses the server', () => {
  it('is told from a page that didn’t load', () => {
    const page = (words: string): PageSigns => ({ ...REFUSED, words, links: 0, buttons: 1 })
    expect(readWall(page('this page isn’t working if the problem continues, contact the site owner. http error 429 reload'), { url: 'chrome-error://chromewebdata/' })?.kind).toBe('blocked')
    expect(readWall(page('this site can’t be reached dns_probe_finished_nxdomain'), { url: 'chrome-error://chromewebdata/' })?.kind).toBe('failed')
    expect(readWall(page('olá! para continuar, acesse sua conta'), { url: 'https://www.mercadolivre.com.br/gz/account-verification?go=x' })?.kind).toBe('blocked')
    expect(readWall({ ...FINE, words: 'skip navigation sign in sign in to confirm you’re not a bot this helps protect our community' }, { url: 'https://www.youtube.com/watch?v=x' })?.kind).toBe('blocked')
    expect(readWall({ ...FINE, words: 'how to fix “sign in to confirm you’re not a bot”' }, { url: 'https://forum.example/watch' })).toBeUndefined()
    expect(readWall(page("your browsing activity has been paused we've detected unusual behavior"), { url: 'https://www.ticketmaster.com.br/' })?.kind).toBe('blocked')
  })

  it('never sees the server’s address while the person’s computer is there: every site goes through it', async () => {
    const s = site({ lets: ['home'], home: 'MacBook do Edu' })
    expect(await s.open('https://outro.example/')).not.toMatch(/Barreira|Wall/)
    expect(await s.open()).not.toMatch(/Barreira|Wall/)
    expect(s.ops).toEqual(['exit home', 'open home', 'open home'])
    expect(s.browser.view('lia')?.exit).toEqual({ way: 'home', name: 'MacBook do Edu' })
    // The app closed: the server's own connection, and back when the computer is.
    delete s.at.home
    await s.open('https://outro.example/')
    expect(s.ops.slice(3)).toEqual(['exit direct', 'open direct'])
    s.at.home = 'MacBook do Edu'
    await s.open('https://outro.example/')
    expect(s.ops.slice(5)).toEqual(['exit home', 'open home'])
  })

  it('leaves the server’s own pages, and ports a home doesn’t open, to the server', async () => {
    const s = site({ lets: ['home'], home: 'MacBook do Edu' })
    for (const u of ['http://localhost:3000/', 'http://192.168.0.10/', 'https://outro.example:8443/']) await s.open(u)
    expect(s.ops).toEqual(['open direct', 'open direct', 'open direct'])
    await s.open('https://outro.example:443/')
    expect(s.ops.slice(3)).toEqual(['exit home', 'open home'])
  })

  it('tells the agent how the person can lend theirs, only on a server and only when there is none', async () => {
    expect(await site({ lets: ['home'] }).open()).toMatch(/Usar a internet deste computador|Use this computer’s internet/)
    expect(await site({ lets: ['home'], server: false }).open()).not.toMatch(/internet deste computador|this computer’s internet/)
    const s = site({ lets: ['home'] })
    await s.open()
    s.at.home = 'MacBook do Edu' // lent right after: the same page, asked again, goes through it
    expect(await s.open()).not.toMatch(/Barreira|Wall/)
  })

  it('that refuses that way too is left alone, and doesn’t keep the lane there', async () => {
    const s = site({ lets: [], home: 'MacBook do Edu' })
    expect(await s.open()).toMatch(/por qualquer caminho|whichever way/)
    expect(s.ops).toEqual(['exit home', 'open home'])
    await s.open()
    expect(s.ops.slice(2)).toEqual(['open home'])
  })

  it('that refuses the person’s computer goes through their proxy, and only that site does', async () => {
    const s = site({ lets: ['proxy'], home: 'MacBook do Edu', proxy: 'blocked' })
    expect(await s.open()).not.toMatch(/Barreira|Wall/)
    expect(s.ops).toEqual(['exit home', 'open home', 'exit proxy'])
    await s.open('https://outro.example/')
    expect(s.ops.slice(3)).toEqual(['exit home', 'open home'])
    await s.open()
    expect(s.ops.slice(5)).toEqual(['exit proxy', 'open proxy'])
    const none = site({ lets: [], home: 'MacBook do Edu', proxy: 'blocked' })
    await none.open()
    expect(none.ops).toEqual(['exit home', 'open home', 'exit proxy', 'exit home'])
  })

  it('goes through a proxy when no computer is there, or on every site when it is for always', async () => {
    const s = site({ lets: ['proxy'], proxy: 'blocked', server: false })
    await s.open()
    expect(s.ops).toEqual(['open direct', 'exit proxy'])
    const always = site({ lets: ['proxy'], proxy: 'always', home: 'MacBook do Edu' })
    await always.open('https://outro.example/')
    expect(always.ops).toEqual(['exit proxy', 'open proxy'])
  })
})

describe.skipIf(!hasChrome())('a real Chrome', () => {
  it('starts behind the door when its lane needs it, keeps its cookies, and changes way without starting again', async () => {
    const seen: string[] = []
    const web = await up(createServer((req, res) => {
      seen.push(`${req.headers.host}${req.url} ${req.headers.cookie ?? '-'}`)
      res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'sessao=1; Max-Age=9999' }).end(`<title>${req.headers.host}</title><p>oi`)
    }))
    const { server } = pair(() => to(portOf(web)))
    const gate = new ExitGate({ home: () => server, proxy: () => undefined })
    undo.push(() => gate.close())
    const chrome = new ChromeBrowsers(mkdtempSync(join(tmpdir(), 'tucano-exit-')), () => {}, undefined, undefined, true, undefined, undefined, undefined, undefined, false, undefined, gate)
    undo.push(() => chrome.quit())
    const local = `http://127.0.0.1:${portOf(web)}/`
    expect((await chrome.run('a', 'open', { url: local })).exit).toBeUndefined()
    const first = [...(chrome as unknown as { procs: Map<unknown, unknown> }).procs.keys()]
    // The first time it starts again, behind the door, on the page asked for.
    expect(await chrome.run('a', 'exit', { way: 'home', url: 'http://loja.example/a' })).toMatchObject({ url: 'http://loja.example/a', exit: 'home' })
    expect((await chrome.run('a', 'text')).text).toContain('oi')
    const second = [...(chrome as unknown as { procs: Map<unknown, unknown> }).procs.keys()]
    expect(second).not.toEqual(first)
    expect(seen.some((s) => s.startsWith('loja.example/a'))).toBe(true)
    // The profile is the same: the page it had before still knows it.
    await chrome.run('a', 'open', { url: local })
    expect(seen.at(-1)).toMatch(/sessao=1/)
    // From then on the way changes under it.
    await chrome.run('a', 'exit', { way: 'direct' })
    await chrome.run('a', 'open', { url: 'http://loja.example/b' })
    expect(seen.some((s) => s.startsWith('loja.example/b'))).toBe(false)
    await chrome.run('a', 'exit', { way: 'home', url: 'http://loja.example/c' })
    expect(seen.some((s) => s.startsWith('loja.example/c'))).toBe(true)
    expect([...(chrome as unknown as { procs: Map<unknown, unknown> }).procs.keys()]).toEqual(second)
    await chrome.run('a', 'close')
  }, 120_000)
})
