// A person's internet lent to their Tucano on a server, the two ends of the line (shared/node-link.ts says the way):
// - on the server, HomeLines: whose computers are on a line now, for the browsers that work for that person;
// - on the computer, NetUplink: calls one server, keeps calling back when the line drops, and makes the
//   connections it is asked for, to public websites only (dialPublic).
import { isIP, type Socket } from 'node:net'
import { L } from '../shared/lang'
import { NODE_LINK_HEADER, NODE_NET_PATH, type UplinkState, type UplinkStatus } from '../shared/node-link'
import type { LinkPort } from './node-link'
import { dialPublic, Tunnel } from './tunnel'

// Not a connection's frame: a beat, so each end knows the other is there. The server's first says the address
// the computer calls from.
const BEAT = 0
const PAGE = 8 // server → computer: the site of the page being opened, for the person to read (a page brings dozens more)
const BEAT_MS = 25_000
const SILENT_MS = 70_000 // nothing for this long: the line is dead (a Mac that slept with it open)
const beat = (home = ''): Buffer => Buffer.concat([Buffer.from([BEAT, 0, 0, 0, 0]), Buffer.from(home)])

export interface HomeLine {
  person: string
  device: string
  name: string
  tunnel: Tunnel
  hangUp: () => void
  page: (site: string) => void
}

// ---------- on the server ----------

export class HomeLines {
  private lines: HomeLine[] = []

  constructor(private deps: { owner: () => string; known: (person: string) => boolean; changed?: (person: string) => void }) {}

  attach(port: LinkPort, o: { person?: string; device: string; name: string; ip?: string }): HomeLine | undefined {
    const person = o.person ?? this.deps.owner()
    if (!this.deps.known(person)) return void port.close()
    const line: HomeLine = { person, device: o.device, name: o.name || L('core.nodeLink.computer'), tunnel: new Tunnel((f) => port.postMessage(f)), hangUp: () => port.close(), page: (site) => port.postMessage(Buffer.concat([Buffer.from([PAGE, 0, 0, 0, 0]), Buffer.from(site)])) }
    let heard = Date.now()
    port.on('message', (e) => {
      heard = Date.now()
      if (Buffer.isBuffer(e.data) && e.data[0] !== BEAT) line.tunnel.receive(e.data)
    })
    const timer = setInterval(() => (Date.now() - heard > SILENT_MS ? port.close() : port.postMessage(beat())), BEAT_MS)
    timer.unref?.()
    port.on('close', () => {
      clearInterval(timer)
      line.tunnel.close()
      this.lines = this.lines.filter((l) => l !== line)
      this.deps.changed?.(person)
    })
    // The same computer calling again before its old line was known to be dead takes its place.
    for (const l of [...this.lines]) if (l.person === person && l.device === line.device) l.hangUp()
    this.lines.push(line)
    port.start?.()
    port.postMessage(beat(o.ip && isIP(o.ip) ? o.ip : ''))
    this.deps.changed?.(person)
    return line
  }

  // That person's computer on a line now: the last to call.
  of(person: string | undefined): HomeLine | undefined {
    return person === undefined ? undefined : this.lines.findLast((l) => l.person === person)
  }
}

// ---------- on the computer ----------

const BACKOFF_MS = [1_000, 3_000, 10_000, 30_000, 60_000]
const SLOW_MS = 10 * 60_000

export interface NetUplinkOptions {
  serverId: string
  origin: string
  token: string // the key this computer got when it was paired with the server
  device: string
  name: string
  onStatus?: (s: UplinkStatus) => void
  onSite?: (host: string, ok: boolean) => void // a site a server's browser asked for, for the person to see
  onPage?: (site: string) => void // the page they were for, as the server says it
  dial?: (host: string, port: number, home?: string) => Promise<Socket> // tests
  backoffMs?: number[] // tests
}

export class NetUplink {
  private stopped = false
  private socket: WebSocket | null = null
  private timer: NodeJS.Timeout | null = null
  private tries = 0
  private status: UplinkStatus
  private carried = 0 // by the lines before this one
  private tunnel?: Tunnel

  constructor(private o: NetUplinkOptions) {
    this.status = { serverId: o.serverId, origin: o.origin, state: 'connecting' }
  }

  get state(): UplinkStatus {
    return this.status
  }

  // Carried since the app opened, both ways.
  get bytes(): number {
    return this.carried + (this.tunnel?.bytes ?? 0)
  }

  start(): void {
    this.stopped = false
    this.run()
  }

  nudge(): void {
    if (this.stopped || !this.timer) return
    clearTimeout(this.timer)
    this.tries = 0
    this.run()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.socket?.close()
  }

  private set(state: UplinkState, error?: string): void {
    this.status = { serverId: this.o.serverId, origin: this.o.origin, state, ...(error ? { error } : {}), ...(state === 'connected' ? { since: Date.now() } : {}) }
    this.o.onStatus?.(this.status)
  }

  private again(slow = false): void {
    if (this.stopped) return
    const waits = this.o.backoffMs ?? BACKOFF_MS
    this.timer = setTimeout(() => ((this.timer = null), this.run()), slow ? SLOW_MS : waits[Math.min(this.tries++, waits.length - 1)]!)
    this.timer.unref?.()
  }

  private run(): void {
    if (this.stopped) return
    this.timer = null
    this.set('connecting')
    const url = new URL(NODE_NET_PATH, this.o.origin)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('device', this.o.device)
    url.searchParams.set('name', this.o.name)
    // Node's WebSocket takes headers, which the browser's type doesn't know. The key goes as the server's own cookie.
    const ws = new (WebSocket as unknown as new (u: URL, o: { headers: Record<string, string> }) => WebSocket)(url, { headers: { cookie: `tucano=${this.o.token}`, [NODE_LINK_HEADER]: '1' } })
    ws.binaryType = 'arraybuffer'
    this.socket = ws
    let home: string | undefined
    let opened = false
    let heard = Date.now()
    const tunnel = new Tunnel(
      (f) => ws.readyState === WebSocket.OPEN && ws.send(f as Uint8Array<ArrayBuffer>),
      async (host, port) => {
        try {
          const s = await (this.o.dial ?? ((h, p, at) => dialPublic(h, p, { home: at })))(host, port, home)
          this.o.onSite?.(host, true)
          return s
        } catch (e) {
          this.o.onSite?.(host, false)
          throw e
        }
      }
    )
    this.tunnel = tunnel
    const alive = setInterval(() => (Date.now() - heard > SILENT_MS ? done() : ws.readyState === WebSocket.OPEN && ws.send(beat() as Uint8Array<ArrayBuffer>)), BEAT_MS)
    alive.unref?.()
    let over = false
    const done = (): void => {
      if (over) return
      over = true
      clearInterval(alive)
      tunnel.close()
      this.carried += tunnel.bytes
      if (this.tunnel === tunnel) this.tunnel = undefined
      ws.close()
      if (this.stopped || this.socket !== ws) return
      if (opened) {
        this.set('connecting')
        return this.again()
      }
      // A WebSocket never says why it was refused: a plain request to the same place does.
      void this.why().then(([state, error, slow]) => {
        if (this.stopped || this.socket !== ws) return
        this.set(state, error)
        this.again(slow)
      })
    }
    ws.addEventListener('open', () => {
      opened = true
      heard = Date.now()
    })
    ws.addEventListener('message', (e) => {
      heard = Date.now()
      const frame = Buffer.from(e.data as ArrayBuffer)
      if (frame[0] === PAGE) return this.o.onPage?.(frame.subarray(5).toString('utf8').replace(/[^\p{L}\p{N}.:-]/gu, '').slice(0, 100))
      if (frame[0] !== BEAT) return tunnel.receive(frame)
      const said = frame.subarray(5).toString('utf8')
      if (isIP(said)) home = said
      if (this.status.state !== 'connected') {
        this.tries = 0
        this.set('connected')
      }
    })
    ws.addEventListener('close', done)
    ws.addEventListener('error', done)
  }

  private async why(): Promise<[UplinkState, string, boolean]> {
    try {
      const res = await fetch(new URL(NODE_NET_PATH, this.o.origin), { headers: { cookie: `tucano=${this.o.token}`, [NODE_LINK_HEADER]: '1' }, redirect: 'error', signal: AbortSignal.timeout(15_000) })
      void res.body?.cancel()
      if (res.status === 401 || res.status === 403) return ['refused', L('core.nodeLink.serverDidntAcceptThisComputer'), true]
      // A server that knows this line says a plain request isn't one (426); an older one has some page there, or none.
      if (res.status !== 426 && res.status < 500) return ['outdated', L('core.nodeLink.thatServerDoesntKnowHowTo'), true]
      return ['error', L('core.nodeLink.serverReturnedStatusRetrying', { status: res.status }), false]
    } catch (e) {
      return ['error', L('core.nodeLink.couldntReachTheServerMessage', { message: (e as Error).message }), false]
    }
  }
}
