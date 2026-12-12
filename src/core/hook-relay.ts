// The desktop's side of the relay on tucano.sh (site/hook-relay.js). A computer has no address on
// the internet, so a routine's address from outside lives there: the outside service posts to it,
// and this keeps a line open to it (a WebSocket, as Telegram's long polling keeps one to Telegram)
// that brings each call here. With the computer off the relay keeps the call, up to 24 h, sealed
// with this address's public key: only the private key, which never leaves this computer, opens it.
// The relay knows this computer by a secret of the address's own, which it keeps only hashed.
import { constants, createDecipheriv, generateKeyPairSync, privateDecrypt, randomBytes } from 'node:crypto'

export const RELAY_URL = 'https://tucano.sh'
// The relay's base: TUCANO_RELAY_URL points it elsewhere (a relay running on this machine, for a test).
export const relayBase = (env: NodeJS.ProcessEnv = process.env): string => (env['TUCANO_RELAY_URL'] || RELAY_URL).replace(/\/+$/, '')

// One address's keys: the secret the relay checks, and the pair its calls are sealed with.
export interface RelayCreds {
  secret: string
  key: string // the private key, PKCS#8 PEM
  pub: string // the public key the relay seals with, SPKI DER in base64
}

export function newCreds(): RelayCreds {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 3072 })
  return { secret: randomBytes(32).toString('base64url'), key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), pub: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }
}

// A call as the relay sealed it: an AES-256-GCM key of its own, wrapped with RSA-OAEP (SHA-256);
// the headers, the body and the caller's address inside.
export interface Sealed {
  k: string // base64: the wrapped AES key
  iv: string // base64: 12 bytes
  c: string // base64: the ciphertext with GCM's 16-byte tag at its end (as WebCrypto makes it)
}
export interface RelayCall {
  id: string // the relay's id for this call: sent again after a dropped line, it fires once
  at: number // when it reached the relay
  late?: boolean // it waited there for this computer
  headers: Record<string, string>
  body: Buffer // the bytes as they arrived
  ip?: string
}

export function openSealed(s: Sealed, privateKey: string): { headers: Record<string, string>; body: Buffer; ip?: string } {
  const aes = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(s.k, 'base64'))
  const c = Buffer.from(s.c, 'base64')
  const d = createDecipheriv('aes-256-gcm', aes, Buffer.from(s.iv, 'base64'))
  d.setAuthTag(c.subarray(c.length - 16))
  const plain = JSON.parse(Buffer.concat([d.update(c.subarray(0, c.length - 16)), d.final()]).toString('utf8')) as { h?: Record<string, string>; b?: string; ip?: string }
  return { headers: plain.h ?? {}, body: Buffer.from(plain.b ?? '', 'base64'), ...(plain.ip ? { ip: plain.ip } : {}) }
}

type Fetch = typeof fetch
type Socket = Pick<WebSocket, 'send' | 'close' | 'addEventListener' | 'readyState'>
export type SocketFactory = (url: string) => Socket

export interface RelayLinkOptions {
  base: string
  id: string
  creds: RelayCreds
  kind?: RelayKind // what the address is for: the relay's limits follow it (a routine's, unless said)
  onCall: (call: RelayCall) => Promise<{ status: number; text: string }>
  onLimited?: (at: number) => void // the relay turned a call away: too many at once
  onStatus?: (online: boolean) => void
  fetch?: Fetch
  socket?: SocketFactory
  wait?: (ms: number) => Promise<void>
}

const PING_MS = 30_000
const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000]

// 'whatsapp': Meta's webhook, which calls far more often and with bigger bodies than a routine's service.
export type RelayKind = 'routine' | 'whatsapp'

// Tells the relay this address is this computer's: its public key, its secret (the relay keeps the hash)
// and what it is for.
export async function registerRelay(base: string, id: string, creds: RelayCreds, f: Fetch = fetch, kind?: RelayKind): Promise<void> {
  const r = await f(`${base}/api/gatilho/${id}/registro`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret: creds.secret, key: creds.pub, ...(kind && kind !== 'routine' ? { kind } : {}) }), signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new Error(`relay ${r.status}`)
}

// The address goes, with whatever calls the relay still keeps for it. Gone already counts as done.
export async function unregisterRelay(base: string, id: string, secret: string, f: Fetch = fetch): Promise<boolean> {
  try {
    const r = await f(`${base}/api/gatilho/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(15_000) })
    return r.ok || r.status === 404
  } catch {
    return false
  }
}

// One address's line to the relay: registered, then a WebSocket that calls back after it drops.
export class RelayLink {
  online = false
  private stopped = false
  private socket?: Socket
  private ping?: NodeJS.Timeout
  private tries = 0

  constructor(private o: RelayLinkOptions) {}

  start(): void {
    void this.loop()
  }

  stop(): void {
    this.stopped = true
    this.drop()
  }

  private drop(): void {
    clearInterval(this.ping)
    this.ping = undefined
    // Forgotten before it's closed: its close event comes back here, and finds nothing left to do.
    const socket = this.socket
    this.socket = undefined
    try {
      socket?.close()
    } catch {
      // already closed
    }
    this.status(false)
  }

  private status(online: boolean): void {
    if (this.online === online) return
    this.online = online
    this.o.onStatus?.(online)
  }

  private wait(ms: number): Promise<void> {
    return this.o.wait ? this.o.wait(ms) : new Promise((resolve) => setTimeout(resolve, ms).unref())
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      try {
        await registerRelay(this.o.base, this.o.id, this.o.creds, this.o.fetch, this.o.kind)
        if (this.stopped) return
        await this.connect()
      } catch (e) {
        if (this.tries === 0) console.warn('[relay]', this.o.id.slice(0, 6), e instanceof Error ? e.message : e)
      }
      if (this.stopped) return
      await this.wait(BACKOFF_MS[Math.min(this.tries++, BACKOFF_MS.length - 1)]!)
    }
  }

  // Resolves when the line closes.
  private connect(): Promise<void> {
    const url = `${this.o.base.replace(/^http/, 'ws')}/api/gatilho/${this.o.id}/app`
    const ws = (this.o.socket ?? ((u: string) => new WebSocket(u)))(url)
    this.socket = ws
    return new Promise((resolve) => {
      ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'hello', secret: this.o.creds.secret })))
      ws.addEventListener('message', (ev) => void this.message(ws, String((ev as MessageEvent).data)))
      ws.addEventListener('close', () => {
        if (this.socket === ws) this.drop()
        resolve()
      })
      ws.addEventListener('error', () => {
        // a close follows
      })
    })
  }

  private async message(ws: Socket, data: string): Promise<void> {
    if (data === 'pong') return
    let m: { type?: string; id?: string; at?: number; late?: boolean } & Partial<Sealed>
    try {
      m = JSON.parse(data) as typeof m
    } catch {
      return
    }
    if (m.type === 'ready') {
      this.tries = 0
      this.status(true)
      clearInterval(this.ping)
      // Cloudflare's relay answers "ping" with "pong" without waking up: this keeps the line from looking idle.
      this.ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), PING_MS)
      this.ping.unref()
      return
    }
    if (m.type === 'limited') return this.o.onLimited?.(typeof m.at === 'number' ? m.at : Date.now())
    if (m.type !== 'call' || typeof m.id !== 'string' || !m.k || !m.iv || !m.c) return
    let out: { status: number; text: string }
    let opened = false
    try {
      const open = openSealed({ k: m.k, iv: m.iv, c: m.c }, this.o.creds.key)
      opened = true
      out = await this.o.onCall({ id: m.id, at: typeof m.at === 'number' ? m.at : Date.now(), ...(m.late ? { late: true } : {}), ...open })
    } catch (e) {
      // One that doesn't open was sealed with another key (an address made again): nothing to do with it.
      console.warn('[relay] call failed:', e instanceof Error ? e.message : e)
      out = { status: opened ? 503 : 400, text: '' }
    }
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ack', id: m.id, status: out.status, text: out.text }))
  }
}
