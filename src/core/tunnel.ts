// A person's own internet, lent to their Tucano on a server (docs/local-node.md): the server's browsers open a
// site through the computer at home, so it sees a home's address and not a data center's. One line between the two
// carries many connections at once, each a stream here. Bytes only: a page's TLS is still the browser's own, so
// neither end can read it.
//
// The computer's end decides what may be reached: public addresses on a website's ports, and never its own
// network (dialPublic). The server only asks.
import { lookup } from 'node:dns/promises'
import { BlockList, connect, isIP, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { Duplex } from 'node:stream'
import { blockedAddress } from '../shared/net'

// A frame: what it is, whose (the connection's number), and the rest.
const OPEN = 1 // server → computer: "host:port"
const READY = 2 // computer → server: it is connected
const FAIL = 3 // computer → server: it isn't, and why
const DATA = 4
const END = 5 // no more bytes this way
const CLOSE = 6 // the connection is over, both ways
const CREDIT = 7 // how many more bytes the other end may send
const HEAD = 5

export const MAX_STREAMS = 128 // a page heavy with other sites opens some 60
const WINDOW = 512 * 1024 // unread bytes one connection may have on the way: a slow page never fills the memory
const MAX_FRAME = 32 * 1024 // small enough that one download doesn't hold up the rest

export type DialError = 'refused' | 'notfound' | 'unreachable' | 'busy' | 'away'
const DIAL_ERRORS: readonly DialError[] = ['refused', 'notfound', 'unreachable', 'busy', 'away']
export class DialFailed extends Error {
  constructor(readonly code: DialError) {
    super(code)
  }
}

class TunnelStream extends Duplex {
  private credit = WINDOW
  private queue?: Buffer
  private sent?: (e?: Error | null) => void
  private owed = 0 // bytes taken in and not told back yet
  private full = false
  whole = false // the other end said that was all: a close before it is a cut, not an end

  constructor(private put: (type: number, payload?: Buffer) => void, private gone: () => void) {
    super({ readableHighWaterMark: WINDOW, writableHighWaterMark: 64 * 1024 })
  }

  override _write(chunk: Buffer, _enc: BufferEncoding, cb: (e?: Error | null) => void): void {
    this.queue = chunk
    this.sent = cb
    this.flush()
  }

  private flush(): void {
    while (this.queue?.length && this.credit > 0) {
      const n = Math.min(this.queue.length, this.credit, MAX_FRAME)
      this.put(DATA, this.queue.subarray(0, n))
      this.credit -= n
      this.queue = this.queue.subarray(n)
    }
    if (this.queue && !this.queue.length) {
      const done = this.sent
      this.queue = undefined
      this.sent = undefined
      done?.()
    }
  }

  more(bytes: number): void {
    this.credit += bytes
    this.flush()
  }

  came(data: Buffer): void {
    if (this.destroyed) return
    this.owed += data.length
    this.full = !this.push(data)
    if (!this.full) this.tell()
  }

  private tell(): void {
    if (this.owed < WINDOW / 8) return
    const n = Buffer.alloc(4)
    n.writeUInt32BE(this.owed)
    this.owed = 0
    this.put(CREDIT, n)
  }

  override _read(): void {
    if (!this.full) return
    this.full = false
    this.tell()
  }

  override _final(cb: (e?: Error | null) => void): void {
    this.put(END)
    cb()
  }

  override _destroy(e: Error | null, cb: (e?: Error | null) => void): void {
    this.sent = undefined
    this.queue = undefined
    this.gone()
    cb(e)
  }
}

// One end of the line. `send` puts a frame on it; `receive` takes one that came. `dial`: only the computer's end
// has it, and answers with the connection it made.
export class Tunnel {
  private streams = new Map<number, TunnelStream>()
  private asked = new Map<number, { stream: TunnelStream; ok: (s: Duplex) => void; no: (e: Error) => void }>()
  private n = 0
  private over = false
  bytes = 0 // carried, both ways

  constructor(
    private send: (frame: Buffer) => void,
    private dial?: (host: string, port: number) => Promise<Duplex>
  ) {}

  get size(): number {
    return this.streams.size
  }

  private put(type: number, id: number, payload?: Buffer): void {
    if (this.over) return
    const head = Buffer.alloc(HEAD)
    head[0] = type
    head.writeUInt32BE(id, 1)
    if (type === DATA) this.bytes += payload!.length
    this.send(payload ? Buffer.concat([head, payload]) : head)
  }

  private make(id: number): TunnelStream {
    const s = new TunnelStream(
      (type, payload) => this.streams.get(id) === s && this.put(type, id, payload),
      () => {
        if (this.streams.get(id) !== s) return
        this.put(CLOSE, id)
        this.streams.delete(id)
      }
    )
    s.on('error', () => {}) // whoever uses it hears it too; alone, it must not end the app
    this.streams.set(id, s)
    return s
  }

  // The server's end: a connection to that place, made by the computer.
  open(host: string, port: number, timeoutMs = 20_000): Promise<Duplex> {
    if (this.over) return Promise.reject(new DialFailed('away'))
    if (this.streams.size >= MAX_STREAMS) return Promise.reject(new DialFailed('busy'))
    const id = (this.n = (this.n + 1) >>> 0 || 1)
    const stream = this.make(id)
    return new Promise<Duplex>((resolve, reject) => {
      const timer = setTimeout(() => (this.asked.delete(id), stream.destroy(), reject(new DialFailed('unreachable'))), timeoutMs)
      timer.unref?.()
      this.asked.set(id, { stream, ok: (s) => (clearTimeout(timer), resolve(s)), no: (e) => (clearTimeout(timer), stream.destroy(), reject(e)) })
      this.put(OPEN, id, Buffer.from(`${host}\n${port}`))
    })
  }

  receive(frame: Buffer): void {
    if (this.over || frame.length < HEAD) return
    const type = frame[0]!
    const id = frame.readUInt32BE(1)
    const rest = frame.subarray(HEAD)
    if (type === OPEN) return void this.answer(id, rest.toString('utf8'))
    const s = this.streams.get(id)
    if (!s) return
    if (type === DATA) {
      this.bytes += rest.length
      s.came(rest)
    } else if (type === CREDIT && rest.length === 4) s.more(rest.readUInt32BE(0))
    else if (type === END) (s.whole = true), s.push(null)
    else if (type === READY || type === FAIL) {
      const a = this.asked.get(id)
      this.asked.delete(id)
      const why = rest.toString('utf8') as DialError
      if (type === READY) a?.ok(s)
      else a?.no(new DialFailed(DIAL_ERRORS.includes(why) ? why : 'unreachable'))
    } else if (type === CLOSE) {
      this.streams.delete(id)
      this.asked.get(id)?.no(new DialFailed('unreachable'))
      this.asked.delete(id)
      // Cut in the middle, whoever reads it must know. All sent, what is still to be read comes before the close.
      if (!s.whole) s.destroy(new DialFailed('unreachable'))
      else if (s.readableEnded) s.destroy()
      else s.once('end', () => s.destroy())
    }
  }

  // The computer's end: asked for a connection, it makes it or says why not.
  private async answer(id: number, place: string): Promise<void> {
    if (!this.dial || this.streams.has(id)) return
    const cut = place.lastIndexOf('\n')
    const fail = (e: unknown): void => this.put(FAIL, id, Buffer.from(e instanceof DialFailed ? e.code : 'unreachable'))
    if (this.streams.size >= MAX_STREAMS) return fail(new DialFailed('busy'))
    const s = this.make(id)
    try {
      const far = await this.dial(place.slice(0, cut), Number(place.slice(cut + 1)))
      if (s.destroyed || this.over) return void far.destroy()
      this.put(READY, id)
      join(s, far)
    } catch (e) {
      if (this.streams.get(id) !== s) return
      this.streams.delete(id) // the reason says it is over: no CLOSE after it
      s.destroy()
      fail(e)
    }
  }

  // The line dropped: everything on it ends.
  close(): void {
    if (this.over) return
    this.over = true
    for (const a of this.asked.values()) a.no(new DialFailed('away'))
    this.asked.clear()
    for (const s of [...this.streams.values()]) s.destroy()
    this.streams.clear()
  }
}

// Two connections made one: bytes both ways, and either one's end is the other's. One that closed after giving all
// it had leaves the other the time to pass it on: a site closes long before a slow line has carried its last bytes.
export function join(a: Duplex, b: Duplex): void {
  a.on('error', () => b.destroy())
  b.on('error', () => a.destroy())
  const after = (gone: Duplex, left: Duplex): void => {
    if (!gone.readableEnded || left.writableFinished) left.destroy()
    else left.once('finish', () => left.destroy())
  }
  a.on('close', () => after(a, b))
  b.on('close', () => after(b, a))
  a.pipe(b)
  b.pipe(a)
}

// ---------- what the computer lets through ----------

type Found = { address: string; family: number }
export const PORTS = [80, 443]
const CONNECT_MS = 15_000

// The networks this computer sits on: a home's IPv6 addresses are public, and its printer has one.
function ownNetworks(): BlockList {
  const own = new BlockList()
  for (const list of Object.values(networkInterfaces()))
    for (const i of list ?? []) {
      const bits = Number(i.cidr?.split('/')[1])
      if (!i.internal && Number.isInteger(bits)) own.addSubnet(i.address.split('%')[0]!, bits, i.family === 'IPv6' ? 'ipv6' : 'ipv4')
    }
  return own
}

// A connection to a website from here, and to nothing else. Every address the name has must be public, and the
// connection goes to one of those checked, so a name that changes its answer in between gets nowhere.
// `home`: the address this computer has on the internet, which is the router's own door.
export async function dialPublic(
  host: string,
  port: number,
  o: { home?: string; resolve?: (host: string) => Promise<Found[]>; blocked?: (ip: string) => boolean; ports?: number[] } = {}
): Promise<Socket> {
  if (!(o.ports ?? PORTS).includes(port)) throw new DialFailed('refused')
  const bare = host.replace(/^\[|\]$/g, '')
  const family = isIP(bare)
  const found = family ? [{ address: bare, family }] : await (o.resolve ?? ((h) => lookup(h, { all: true, verbatim: true })))(bare).catch(() => [])
  if (!found.length) throw new DialFailed('notfound')
  const own = ownNetworks()
  const inside = (a: Found): boolean => (o.blocked ?? blockedAddress)(a.address) || a.address === o.home || own.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4')
  if (found.some(inside)) throw new DialFailed('refused')
  return new Promise((resolve, reject) => {
    const s = connect({
      host: bare,
      port,
      autoSelectFamily: true,
      lookup: ((_h: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) => (opts?.all ? cb(null, found) : cb(null, found[0]!.address, found[0]!.family))) as never
    })
    const no = (): void => (clearTimeout(timer), s.destroy(), reject(new DialFailed('unreachable')))
    const timer = setTimeout(no, CONNECT_MS)
    s.once('error', no)
    s.once('connect', () => {
      clearTimeout(timer)
      s.off('error', no)
      s.setNoDelay(true)
      resolve(s)
    })
  })
}
