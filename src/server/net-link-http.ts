// The server's end of a person's lent internet (shared/node-link.ts, NODE_NET_PATH): a WebSocket the desktop app
// opens, signed in by the caller. Only what that one line needs of RFC 6455: whole binary messages both ways, ping
// and close. The core gets a port per line, as it gets one per lent computer, and reads the frames (core/tunnel.ts).
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { cleanDevice, cleanMachine, NODE_LINK_HEADER, NODE_NET_PATH } from '../shared/node-link'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_MESSAGE = 1024 * 1024 // a frame of the tunnel is 32 KB at most: past this, it isn't one of ours
export const MAX_NET_LINES = 5 // one person's, open at once: a new one past this closes their oldest

// One WebSocket, as a port of the core's: what it posts goes out as a binary message, what comes in is a 'message'.
export class NetLinePort extends EventEmitter {
  private left: Buffer = Buffer.alloc(0)
  private parts: Buffer[] = []
  private size = 0
  private over = false

  constructor(private socket: Duplex, head: Buffer) {
    super()
    socket.on('data', (c: Buffer) => this.read(c))
    socket.on('close', () => this.end())
    socket.on('error', () => this.end())
    if (head.length) queueMicrotask(() => this.read(head))
  }

  start(): void {}

  postMessage(msg: unknown): void {
    if (!this.over && Buffer.isBuffer(msg)) this.write(2, msg)
  }

  close(): void {
    if (this.over) return
    this.write(8, Buffer.alloc(0))
    this.socket.end()
    this.end()
  }

  private write(op: number, body: Buffer): void {
    const n = body.length
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10)
    if (n >= 65536) {
      head[0] = 0x80 | op
      head[1] = 127
      head.writeBigUInt64BE(BigInt(n), 2)
    }
    this.socket.write(n ? Buffer.concat([head, body]) : head)
  }

  private end(): void {
    if (this.over) return
    this.over = true
    this.socket.destroy()
    this.emit('close')
  }

  private read(chunk: Buffer): void {
    if (this.over) return
    let b = this.left.length ? Buffer.concat([this.left, chunk]) : chunk
    while (!this.over && b.length >= 2) {
      const op = b[0]! & 15
      let n = b[1]! & 127
      let at = 2
      if (n === 126) {
        if (b.length < 4) break
        n = b.readUInt16BE(2)
        at = 4
      } else if (n === 127) {
        if (b.length < 10) break
        const big = b.readBigUInt64BE(2)
        n = big > BigInt(MAX_MESSAGE) ? MAX_MESSAGE + 1 : Number(big)
        at = 10
      }
      // An app's messages are masked and use no extension; anything else isn't one of ours.
      if (!(b[1]! & 128) || b[0]! & 0x70 || n + this.size > MAX_MESSAGE) return this.end()
      if (b.length < at + 4 + n) break
      const mask = b.subarray(at, at + 4)
      const body = Buffer.from(b.subarray(at + 4, at + 4 + n))
      for (let i = 0; i < n; i++) body[i]! ^= mask[i & 3]!
      const whole = !!(b[0]! & 128)
      b = b.subarray(at + 4 + n)
      if (op === 8) return this.close()
      if (op === 9) this.write(10, body)
      else if (op <= 2) {
        if ((op === 0) !== (this.parts.length > 0) || this.parts.length >= 1024) return this.end()
        this.parts.push(body)
        this.size += n
        if (!whole) continue
        const data = this.parts.length === 1 ? body : Buffer.concat(this.parts)
        this.parts = []
        this.size = 0
        this.emit('message', { data })
      }
    }
    this.left = b
  }
}

type Who = { owner?: boolean; person?: string }
export interface NetLinkNote {
  type: 'node-net'
  person?: string
  device: string
  name: string
  ip: string // where the computer calls from: its home's own address, never to be reached through it
}

export class NetLinkHttp {
  private lines: { who: Who; port: NetLinePort }[] = []

  constructor(private toCore: (data: NetLinkNote, port: NetLinePort) => void) {}

  handles(req: IncomingMessage): boolean {
    return (req.url ?? '').split('?')[0] === NODE_NET_PATH
  }

  // `signIn`: who the caller is, checked after what costs nothing to refuse.
  async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer, ip: string, signIn: () => Promise<Who | undefined>): Promise<void> {
    socket.on('error', () => socket.destroy())
    const no = (status: string): void => void socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
    const key = req.headers['sec-websocket-key']
    // A page can open a WebSocket to any site with the cookie on it, but can't add this header.
    if (req.headers[NODE_LINK_HEADER] !== '1' || req.method !== 'GET') return no('403 Forbidden')
    if (req.headers.upgrade?.toLowerCase() !== 'websocket' || !key) return no('400 Bad Request')
    const url = new URL(req.url ?? '/', 'http://x')
    const device = cleanDevice(url.searchParams.get('device'))
    if (!device) return no('400 Bad Request')
    const who = await signIn().catch(() => undefined)
    if (socket.destroyed) return
    if (!who) return no('401 Unauthorized')
    const mine = this.lines.filter((l) => !!l.who.owner === !!who.owner && l.who.person === who.person)
    for (const l of mine.slice(0, Math.max(0, mine.length - MAX_NET_LINES + 1))) l.port.close()
    const accept = createHash('sha1').update(key + GUID).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    const port = new NetLinePort(socket, head)
    const line = { who, port }
    this.lines.push(line)
    port.once('close', () => (this.lines = this.lines.filter((l) => l !== line)))
    this.toCore({ type: 'node-net', ...(who.owner ? {} : { person: who.person }), device, name: cleanMachine(url.searchParams.get('name')), ip }, port)
  }

  // Everyone's lines end (the server is going down), or one person's (they were removed, or lost a key).
  closeAll(person?: string): void {
    for (const l of [...this.lines]) if (person === undefined || l.who.person === person) l.port.close()
  }
}
