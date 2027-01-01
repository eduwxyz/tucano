// The two ends of a computer lent to a server (shared/node-link.ts says the way):
// - on the server, NodeLinks: a computer that calls in becomes a connector of its person's own, over the port
//   the server's HTTP side hands the core (one per link), and stops being reachable when it hangs up;
// - on the computer, NodeUplink: calls one server, keeps calling back when the line drops (sleep, a new
//   network), and answers the server's MCP messages with the node's tools (NodeServer).
import { randomUUID } from 'node:crypto'
import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { L } from '../shared/lang'
import { cleanDevice, cleanMachine, NODE_LINK_HEADER, NODE_LINK_MAX_BYTES, NODE_LINK_PATH, nodeOf, nodeUrl, type UplinkState, type UplinkStatus } from '../shared/node-link'
import type { Db } from './db'

// What the core gets from the server's HTTP side for each link (or a test's stand-in): Electron's port shape.
export interface LinkPort {
  postMessage(msg: unknown): void
  on(event: 'message', cb: (e: { data: unknown }) => void): unknown
  on(event: 'close', cb: () => void): unknown
  close(): void
  start?(): void
}

const isMessage = (m: unknown): m is JSONRPCMessage => !!m && typeof m === 'object' && (m as { jsonrpc?: unknown }).jsonrpc === '2.0'

// MCP over such a port: what the computer posts comes in as 'message', what the server sends goes out.
export class PortTransport implements Transport {
  onclose?: () => void
  onerror?: (e: Error) => void
  onmessage?: (m: JSONRPCMessage) => void
  private closed = false

  constructor(private port: LinkPort) {}

  async start(): Promise<void> {
    this.port.on('message', (e) => (isMessage(e.data) ? this.onmessage?.(e.data) : this.onerror?.(new Error('not a JSON-RPC message'))))
    this.port.on('close', () => this.end())
    this.port.start?.()
  }

  async send(m: JSONRPCMessage): Promise<void> {
    if (this.closed) throw new Error('Not connected')
    this.port.postMessage(m)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.port.close()
    this.end()
  }

  private end(): void {
    if (this.closed) return
    this.closed = true
    this.onclose?.()
  }
}

// ---------- on the server ----------

export interface NodeLinksDeps {
  db: Pick<Db, 'connectors' | 'saveConnector' | 'person' | 'ownerId' | 'keyCreatedAt' | 'nodeKeys' | 'setNodeKey' | 'sawNode'>
  attach(connectorId: string, transport: Transport): Promise<void> // the connector manager connects over it
  connected?(connectorId: string): boolean // whether a computer's connector is on a line now
  answers?(connectorId: string): Promise<boolean> // whether the computer on that line is really there (a dead line looks open for minutes)
  remove?(connectorId: string): Promise<void> // a computer's connector, gone (to make room for a new one)
  emitConnector?(id: string): void
}

// Computers one person may lend a server: a new one past this replaces the one of theirs away for the longest.
export const MAX_COMPUTERS = 5

export class NodeLinks {
  constructor(private deps: NodeLinksDeps) {}

  // One call at a time per person: telling whether a call is a computer already here may wait for that computer.
  private turns = new Map<string, Promise<unknown>>()

  // A computer called in: `person` signed in (undefined: the Tucano's owner, with its own token), `key` the hash of
  // the device key they signed in with (undefined with that token, which any number of computers may hold), `device`
  // its id, `name` what it calls itself. Its connector (made the first time, kept after) connects over the port.
  // Returns the connector's id, or undefined when the call isn't one (no device, an unknown person, hung up already).
  attach(port: LinkPort, o: { person?: string; key?: unknown; device?: unknown; name?: unknown }): Promise<string | undefined> {
    let gone = false
    port.on('close', () => (gone = true))
    const owner = o.person ?? this.deps.db.ownerId()
    const p = (this.turns.get(owner) ?? Promise.resolve()).then(() => this.take(port, owner, o, () => gone))
    const kept = p.catch(() => {})
    this.turns.set(owner, kept)
    void kept.then(() => this.turns.get(owner) === kept && this.turns.delete(owner))
    return p
  }

  private async take(port: LinkPort, owner: string, o: { key?: unknown; device?: unknown; name?: unknown }, gone: () => boolean): Promise<string | undefined> {
    const { db } = this.deps
    const device = cleanDevice(o.device)
    if (!device || !db.person(owner)) {
      port.close()
      return undefined
    }
    // Only a key that is this person's says anything about their computers.
    const key = typeof o.key === 'string' && db.keyCreatedAt(owner, o.key) !== undefined ? o.key : undefined
    const machine = cleanMachine(o.name) || L('core.nodeLink.computer')
    const theirs = (): Lent[] =>
      db.connectors().filter((c) => {
        const n = nodeOf(c.url)
        return !!n && (n.owner ?? db.ownerId()) === owner
      })
    const byDevice = (): Lent | undefined => theirs().find((c) => nodeOf(c.url)!.device === device)
    const nameOf = (person: string): string => (owner === db.ownerId() ? machine : L('core.nodeLink.machineNameSComputer', { machine, name: person }))
    const same = byDevice() ? undefined : await this.sameComputer(theirs(), key, nameOf(db.person(owner)!.name))
    // It hung up, or its person was removed, while the other line was being asked.
    const who = db.person(owner)
    if (gone() || !who) {
      port.close()
      return undefined
    }
    // The Tucano's owner's computer goes by its name; anyone else's says it's a computer, and whose.
    const name = nameOf(who.name)
    const url = nodeUrl(device, owner === db.ownerId() ? undefined : owner)
    const found = byDevice() ?? theirs().find((c) => c.id === same)
    // A new computer past the most one person lends: of theirs not on a line, the one away the longest makes
    // room; all on one, it's refused.
    const all = theirs()
    if (!found && all.length >= MAX_COMPUTERS) {
      const idle = all.filter((c) => !this.deps.connected?.(c.id)).sort((a, b) => (a.seenAt ?? 0) - (b.seenAt ?? 0))[0]
      if (!idle || !this.deps.remove) {
        port.close()
        return undefined
      }
      await this.deps.remove(idle.id)
      if (gone() || !db.person(owner)) {
        port.close()
        return undefined
      }
    }
    const id = found?.id ?? randomUUID()
    if (!found || found.name !== name || found.url !== url) db.saveConnector({ id, name, kind: 'remote', url, auth: 'none' })
    db.setNodeKey(id, key)
    db.sawNode(id)
    // Before the transport's own, which tells the pages the computer left: they read when it was last here.
    port.on('close', () => db.sawNode(id))
    if (found?.name !== name) this.deps.emitConnector?.(id)
    void this.deps.attach(id, new PortTransport(port)).catch((e: unknown) => {
      console.error('[node-link]', e)
      port.close()
    })
    return id
  }

  // A computer whose app lost its data comes back with another id and the same key: it is the same computer, and
  // keeps its connector with everything given to it (the agents' access, the tools' classes, what is always allowed).
  // Not when the computer there still answers: then two computers hold one key (a copied disk), and each has its own.
  private async sameComputer(theirs: Lent[], key: string | undefined, name: string): Promise<string | undefined> {
    if (!key) return undefined
    const keys = this.deps.db.nodeKeys()
    const held = theirs.filter((c) => keys.get(c.id) === key)
    // A key already known to be on two computers says which only along with the name; still two, none is guessed.
    const could = held.length > 1 ? held.filter((c) => c.name === name) : held
    if (could.length !== 1) return undefined
    const { id } = could[0]!
    return (await this.deps.answers?.(id)) ? undefined : id
  }
}

type Lent = ReturnType<Db['connectors']>[number]

// ---------- on the computer ----------

// Waits between calls back, growing; a refusal (the key no longer opens it) or an old server waits the longest.
const BACKOFF_MS = [1_000, 3_000, 10_000, 30_000, 60_000]
const SLOW_MS = 10 * 60_000
// The server sends a beat every 25 s: nothing for this long means the line is dead (a Mac that slept with it open).
const SILENT_MS = 70_000

export interface UplinkOptions {
  serverId: string
  origin: string
  token: string // the key this computer got when it was paired with the server
  device: string
  name: string // this computer's name, as the server shows it
  server: () => Server // a fresh MCP server with the node's tools, one per link
  onStatus?: (s: UplinkStatus) => void
  fetch?: typeof fetch // tests
  backoffMs?: number[] // tests
}

// One server this computer is lent to: a line that comes back by itself until stop().
export class NodeUplink {
  private stopped = false
  private abort: AbortController | null = null
  private tries = 0
  private timer: NodeJS.Timeout | null = null
  private status: UplinkStatus

  constructor(private o: UplinkOptions) {
    this.status = { serverId: o.serverId, origin: o.origin, state: 'connecting' }
  }

  get state(): UplinkStatus {
    return this.status
  }

  start(): void {
    this.stopped = false
    void this.run()
  }

  // Calls again now instead of at the end of its wait (the computer just woke, or came back on a network).
  nudge(): void {
    if (this.stopped || !this.timer) return
    clearTimeout(this.timer)
    this.timer = null
    this.tries = 0
    void this.run()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.abort?.abort()
  }

  private set(state: UplinkState, error?: string): void {
    this.status = { serverId: this.o.serverId, origin: this.o.origin, state, ...(error ? { error } : {}), ...(state === 'connected' ? { since: Date.now() } : {}) }
    this.o.onStatus?.(this.status)
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    // The key goes as the server's own cookie, the way its window there signs in: the server reads no other.
    return { cookie: `tucano=${this.o.token}`, [NODE_LINK_HEADER]: '1', ...extra }
  }

  private again(slow = false): void {
    if (this.stopped) return
    const waits = this.o.backoffMs ?? BACKOFF_MS
    const ms = slow ? SLOW_MS : waits[Math.min(this.tries, waits.length - 1)]!
    this.tries++
    this.timer = setTimeout(() => {
      this.timer = null
      void this.run()
    }, ms)
    this.timer.unref?.()
  }

  private async run(): Promise<void> {
    if (this.stopped) return
    const f = this.o.fetch ?? fetch
    const abort = new AbortController()
    this.abort = abort
    this.set('connecting')
    const url = new URL(NODE_LINK_PATH, this.o.origin)
    url.searchParams.set('device', this.o.device)
    url.searchParams.set('name', this.o.name)
    let res: Response
    try {
      res = await f(url, { headers: this.headers({ accept: 'text/event-stream' }), signal: abort.signal, redirect: 'error' }) // never on to another address, key and all
    } catch (e) {
      if (this.stopped) return
      this.set('error', L('core.nodeLink.couldntReachTheServerMessage', { message: (e as Error).message }))
      return this.again()
    }
    if (res.status === 401 || res.status === 403) {
      void res.body?.cancel()
      this.set('refused', L('core.nodeLink.serverDidntAcceptThisComputer'))
      return this.again(true)
    }
    if (res.status === 404) {
      void res.body?.cancel()
      this.set('outdated', L('core.nodeLink.thatServerDoesntKnowHowTo'))
      return this.again(true)
    }
    if (!res.ok || !res.body) {
      void res.body?.cancel()
      this.set('error', L('core.nodeLink.serverReturnedStatusRetrying', { status: res.status }))
      return this.again()
    }
    await this.serve(res.body, abort)
    if (this.stopped) return
    this.set('connecting')
    this.again()
  }

  // Reads the stream until it ends: the first event names the link, then each event is a message from the server.
  private async serve(body: ReadableStream<Uint8Array>, abort: AbortController): Promise<void> {
    const f = this.o.fetch ?? fetch
    let link = ''
    let transport: UplinkTransport | null = null
    let server: Server | null = null
    let silent: NodeJS.Timeout | null = null
    const beat = (): void => {
      if (silent) clearTimeout(silent)
      silent = setTimeout(() => abort.abort(), SILENT_MS)
      silent.unref?.()
    }
    beat()
    const post = async (m: JSONRPCMessage): Promise<void> => {
      const url = new URL(NODE_LINK_PATH, this.o.origin)
      url.searchParams.set('id', link)
      const send = async (body: string): Promise<Response> => {
        const r = await f(url, { method: 'POST', headers: this.headers({ 'content-type': 'application/json' }), body, signal: abort.signal, redirect: 'error' })
        void r.body?.cancel()
        return r
      }
      // An answer too big for the line (or for a proxy in front of the server) goes as the reason, so the call
      // ends there with it instead of waiting for an answer that never comes.
      const body = JSON.stringify(m)
      const over = Buffer.byteLength(body) > NODE_LINK_MAX_BYTES
      let r = await send(over ? JSON.stringify(tooLong(m, body.length)) : body)
      if (r.status === 413 && !over) r = await send(JSON.stringify(tooLong(m, body.length)))
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
    }
    try {
      for await (const ev of events(body)) {
        beat()
        if (ev.event === 'hello') {
          if (transport) continue // one line, one link: a second hello changes nothing
          link = ev.data.trim()
          transport = new UplinkTransport(post)
          server = this.o.server()
          await server.connect(transport)
          this.tries = 0
          this.set('connected')
        } else if (ev.event === 'message' && transport && ev.data) {
          try {
            transport.receive(JSON.parse(ev.data) as JSONRPCMessage)
          } catch (e) {
            console.error('[node-link] a message it could not read', e)
          }
        }
      }
    } catch (e) {
      if (!this.stopped && !abort.signal.aborted) console.error('[node-link]', (e as Error).message)
    } finally {
      if (silent) clearTimeout(silent)
      transport?.end()
      await server?.close().catch(() => {})
    }
  }
}

// The same answer, when it doesn't fit: a tool's says so as its result, any other as an error.
function tooLong(m: JSONRPCMessage, bytes: number): JSONRPCMessage {
  if (!('id' in m) || !('result' in m)) return m
  const text = L('core.nodeLink.answerTooBig', { mb: (bytes / 1_000_000).toFixed(1) })
  return Array.isArray((m.result as { content?: unknown }).content)
    ? { jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text }], isError: true } }
    : { jsonrpc: '2.0', id: m.id, error: { code: -32000, message: text } }
}

// The computer's side of MCP: what comes down the stream goes in, answers go up as posts.
class UplinkTransport implements Transport {
  onclose?: () => void
  onerror?: (e: Error) => void
  onmessage?: (m: JSONRPCMessage) => void
  private closed = false
  constructor(private post: (m: JSONRPCMessage) => Promise<void>) {}
  async start(): Promise<void> {}
  async send(m: JSONRPCMessage): Promise<void> {
    if (this.closed) throw new Error('Not connected')
    await this.post(m)
  }
  receive(m: JSONRPCMessage): void {
    if (isMessage(m)) this.onmessage?.(m)
  }
  async close(): Promise<void> {
    this.end()
  }
  end(): void {
    if (this.closed) return
    this.closed = true
    this.onclose?.()
  }
}

// The longest event a server may send down a line (a tool call's arguments): past it, the line is dropped.
const MAX_EVENT_CHARS = 16 * 1024 * 1024

// Server-sent events from a byte stream: each event's name (message by default) and its data lines joined.
export async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: string }> {
  const decoder = new TextDecoder()
  let buffer = ''
  let event = 'message'
  let data: string[] = []
  const reader = body.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buffer += decoder.decode(value, { stream: true })
      if (buffer.length > MAX_EVENT_CHARS) throw new Error('an event too long')
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '')
        buffer = buffer.slice(nl + 1)
        if (line === '') {
          if (data.length || event !== 'message') yield { event, data: data.join('\n') }
          event = 'message'
          data = []
        } else if (line.startsWith(':')) {
          // a comment
        } else {
          const at = line.indexOf(':')
          const field = at < 0 ? line : line.slice(0, at)
          const value = at < 0 ? '' : line.slice(at + 1).replace(/^ /, '')
          if (field === 'event') event = value
          else if (field === 'data') data.push(value)
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}
