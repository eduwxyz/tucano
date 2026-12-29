// The door an agent's browser goes out by when it isn't the usual one (shared/exit.ts). A Chrome that may need
// another way is started with this small proxy on loopback, and which way its connections go is changed here,
// without starting it again. Each lane signs in with a password of its own: another program on the computer (a
// command an agent runs) can't borrow someone's home through it.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { connect, isIP, type AddressInfo, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { connect as tlsConnect } from 'node:tls'
import { blockedAddress } from '../shared/net'
import type { BrowserExit, ProxyAddress } from '../shared/exit'
import { join, PORTS, type Tunnel } from './tunnel'

const CONNECT_MS = 20_000
// Asked for once by each Chrome, right after it starts, so it has the password before any page (core/chrome.ts).
export const HELLO = 'http://tucano.invalid/'

export interface GateDeps {
  home: (lane: string) => Tunnel | undefined // the computer of whoever the lane works for, if it is on a line
  proxy: () => ProxyAddress | undefined
}

interface Lane {
  pass: Buffer
  way: BrowserExit
  open: Set<Duplex>
}

// A name only this computer or its network answers: it never goes out another way.
export const inside = (host: string): boolean => (isIP(host) ? blockedAddress(host) : !host.includes('.') || /\.(local|localhost|internal|lan|home\.arpa)$/i.test(host))

export class ExitGate {
  private lanes = new Map<string, Lane>()
  private server?: Server
  private listening?: Promise<number>

  constructor(private deps: GateDeps) {}

  // Where a lane's Chrome finds it, and how it signs in there.
  async for(lane: string): Promise<{ url: string; username: string; password: string }> {
    const port = await (this.listening ??= this.listen())
    let l = this.lanes.get(lane)
    if (!l) this.lanes.set(lane, (l = { pass: Buffer.from(randomBytes(24).toString('base64url')), way: 'direct', open: new Set() }))
    return { url: `http://127.0.0.1:${port}`, username: Buffer.from(lane).toString('base64url'), password: l.pass.toString() }
  }

  way(lane: string): BrowserExit {
    return this.lanes.get(lane)?.way ?? 'direct'
  }

  // From now on that lane goes out this way. What it had open the other way ends: a page half from one address
  // and half from another is what a site suspects most.
  turn(lane: string, way: BrowserExit): void {
    const l = this.lanes.get(lane)
    if (!l || l.way === way) return
    l.way = way
    for (const s of [...l.open]) s.destroy()
  }

  forget(lane: string): void {
    this.turn(lane, 'direct')
    this.lanes.delete(lane)
  }

  close(): void {
    this.server?.close()
    this.server?.closeAllConnections()
    for (const l of this.lanes.values()) for (const s of l.open) s.destroy()
    this.lanes.clear()
    this.listening = undefined
  }

  private listen(): Promise<number> {
    const server = (this.server = createServer((req, res) => void this.plain(req, res)))
    server.on('connect', (req: IncomingMessage, socket: Socket, head: Buffer) => void this.tunnel(req, socket, head))
    server.on('clientError', (_e, socket) => socket.destroy())
    server.unref()
    return new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
    })
  }

  private who(req: IncomingMessage): Lane | undefined {
    const said = /^Basic (.+)$/i.exec(String(req.headers['proxy-authorization'] ?? ''))?.[1]
    if (!said) return undefined
    const text = Buffer.from(said, 'base64').toString('utf8')
    const cut = text.indexOf(':')
    const l = this.lanes.get(Buffer.from(text.slice(0, cut), 'base64url').toString('utf8'))
    const pass = Buffer.from(text.slice(cut + 1))
    return l && pass.length === l.pass.length && timingSafeEqual(pass, l.pass) ? l : undefined
  }

  private laneOf(l: Lane): string {
    for (const [name, one] of this.lanes) if (one === l) return name
    return ''
  }

  // A connection to that place, the way the lane goes now. A person's computer that just left leaves the usual
  // way; a proxy that fails is a failure: whoever chose one doesn't want the site to see the other address.
  private async dial(l: Lane, host: string, port: number): Promise<Duplex> {
    if (l.way !== 'direct' && !inside(host)) {
      if (l.way === 'proxy') {
        const proxy = this.deps.proxy()
        if (!proxy) throw new Error('no proxy')
        return dialProxy(proxy, host, port)
      }
      const home = this.deps.home(this.laneOf(l))
      // A person's computer opens a website's ports only (tunnel.ts): what a page has on another one still loads.
      if (home && PORTS.includes(port)) return home.open(host, port)
      if (!home) l.way = 'direct'
    }
    return plug(connect({ host, port, autoSelectFamily: true }), 'connect')
  }

  private keep(l: Lane, s: Duplex): void {
    l.open.add(s)
    s.once('close', () => l.open.delete(s))
  }

  private async tunnel(req: IncomingMessage, socket: Socket, head: Buffer): Promise<void> {
    socket.on('error', () => socket.destroy())
    const l = this.who(req)
    if (!l) return void socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="tucano"\r\nContent-Length: 0\r\n\r\n')
    const place = /^(\[[0-9a-f:.]+\]|[^:]+):(\d+)$/i.exec(req.url ?? '')
    if (!place) return void socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
    const way = l.way
    try {
      const far = await this.dial(l, place[1]!.replace(/^\[|\]$/g, ''), Number(place[2]))
      if (socket.destroyed || (l.way !== way && l.way !== 'direct')) return void (far.destroy(), socket.destroy())
      this.keep(l, far)
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) far.write(head)
      join(socket, far)
    } catch {
      socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n')
    }
  }

  // An address with no TLS: the request itself comes here.
  private async plain(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const l = this.who(req)
    if (!l) return void res.writeHead(407, { 'proxy-authenticate': 'Basic realm="tucano"', 'content-type': 'text/html' }).end()
    if (req.url === HELLO) return void res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end()
    let url: URL
    try {
      url = new URL(req.url ?? '')
    } catch {
      return void res.writeHead(400).end()
    }
    try {
      const far = await this.dial(l, url.hostname.replace(/^\[|\]$/g, ''), Number(url.port) || 80)
      this.keep(l, far)
      const headers = { ...req.headers }
      delete headers['proxy-authorization']
      delete headers['proxy-connection']
      headers['connection'] = 'close'
      const up = request({ createConnection: () => far as Socket, method: req.method, path: `${url.pathname}${url.search}`, headers, setHost: false }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers)
        r.pipe(res)
        r.on('error', () => res.destroy())
      })
      up.on('socket', () => far.resume()) // one that came through a proxy is paused, so none of its bytes were lost
      up.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()))
      res.on('close', () => far.destroy())
      req.pipe(up)
    } catch {
      if (!res.headersSent) res.writeHead(502).end()
    }
  }
}

// A socket once it is connected (or its TLS is up), or why not.
function plug<S extends Socket>(s: S, event: 'connect' | 'secureConnect'): Promise<S> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => no(new Error('timeout')), CONNECT_MS)
    const no = (e: Error): void => (clearTimeout(timer), s.destroy(), reject(e))
    s.once('error', no)
    s.once(event, () => {
      clearTimeout(timer)
      s.off('error', no)
      s.setNoDelay(true)
      resolve(s)
    })
  })
}

// Reads just what is asked for from a socket, and leaves the rest in it.
async function read(s: Socket, enough: (b: Buffer) => number): Promise<Buffer> {
  let got = Buffer.alloc(0)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error('timeout')), CONNECT_MS)
    const done = (r: Buffer | Error): void => {
      clearTimeout(timer)
      s.off('data', on)
      s.off('close', gone)
      s.pause()
      if (r instanceof Error) (s.destroy(), reject(r))
      else resolve(r)
    }
    const gone = (): void => done(new Error('closed'))
    const on = (c: Buffer): void => {
      got = Buffer.concat([got, c])
      const n = enough(got)
      if (n > 64 * 1024 || (!n && got.length > 64 * 1024)) return done(new Error('too long'))
      if (!n || got.length < n) return
      done(got.subarray(0, n))
      if (got.length > n) s.unshift(got.subarray(n)) // after it stopped listening: put back before, it would come round again
    }
    s.on('data', on)
    s.once('close', gone)
    s.resume() // the read before this one paused it
  })
}

// Through someone's proxy: the site's name goes to it, so it is looked up from there.
export async function dialProxy(p: ProxyAddress, host: string, port: number): Promise<Duplex> {
  const s = p.scheme === 'https' ? await plug(tlsConnect({ host: p.host, port: p.port, ...(isIP(p.host) ? {} : { servername: p.host }) }), 'secureConnect') : await plug(connect({ host: p.host, port: p.port }), 'connect')
  s.on('error', () => s.destroy())
  if (p.scheme !== 'socks5') {
    const at = `${host.includes(':') ? `[${host}]` : host}:${port}`
    const auth = p.user ? `Proxy-Authorization: Basic ${Buffer.from(`${p.user}:${p.password ?? ''}`).toString('base64')}\r\n` : ''
    s.write(`CONNECT ${at} HTTP/1.1\r\nHost: ${at}\r\n${auth}\r\n`)
    const head = await read(s, (b) => (b.includes('\r\n\r\n') ? b.indexOf('\r\n\r\n') + 4 : 0))
    const status = /^HTTP\/1\.[01] (\d{3})/.exec(head.toString('latin1'))?.[1]
    if (status !== '200') throw (s.destroy(), new ProxyRefused(status === '407' ? 'auth' : 'refused'))
    return s
  }
  s.write(Buffer.from(p.user ? [5, 2, 0, 2] : [5, 1, 0]))
  const method = (await read(s, () => 2))[1]
  if (method === 2 && p.user) {
    const [u, w] = [Buffer.from(p.user), Buffer.from(p.password ?? '')]
    if (u.length > 255 || w.length > 255) throw (s.destroy(), new ProxyRefused('auth'))
    s.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([w.length]), w]))
    if ((await read(s, () => 2))[1] !== 0) throw (s.destroy(), new ProxyRefused('auth'))
  } else if (method !== 0) throw (s.destroy(), new ProxyRefused('auth'))
  const name = Buffer.from(host)
  if (name.length > 255) throw (s.destroy(), new ProxyRefused('refused'))
  s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]))
  // Its answer ends with an address of a length that depends on its kind.
  const answer = await read(s, (b) => (b.length < 5 ? 0 : b[3] === 1 ? 10 : b[3] === 4 ? 22 : 7 + b[4]!))
  if (answer[1] !== 0) throw (s.destroy(), new ProxyRefused('refused'))
  return s
}

// Tries a proxy before it is saved: one plain request through it, and the address and country a site sees.
export async function tryProxy(p: ProxyAddress): Promise<{ ip: string; country?: string }> {
  const host = 'www.cloudflare.com'
  const far = await dialProxy(p, host, 443)
  const s = await plug(tlsConnect({ socket: far as Socket, servername: host }), 'secureConnect')
  const text = await new Promise<string>((resolve, reject) => {
    let got = ''
    const timer = setTimeout(() => s.destroy(new Error('timeout')), CONNECT_MS)
    s.setEncoding('utf8')
    s.on('data', (c: string) => (got += c).length > 64 * 1024 && s.destroy())
    s.once('error', reject)
    s.once('close', () => (clearTimeout(timer), resolve(got)))
    s.write(`GET /cdn-cgi/trace HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)
  })
  const ip = /^ip=([0-9a-f:.]+)\s*$/im.exec(text)?.[1]
  if (!ip) throw new ProxyRefused('refused')
  const country = /^loc=([A-Z]{2})\s*$/m.exec(text)?.[1]
  return { ip, ...(country ? { country } : {}) }
}

export class ProxyRefused extends Error {
  constructor(readonly why: 'auth' | 'refused') {
    super(why)
  }
}
