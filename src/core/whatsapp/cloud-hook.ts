// The address Meta calls for the workspace's cloud numbers. On a server with an https address
// (TUCANO_URL) it is the server's own route, /whatsapp/webhook (src/server/whatsapp-http.ts). A desktop
// has no address on the internet, so it claims one on the relay on tucano.sh (hook-relay.ts), the same way
// a routine's address from outside does: its keys are sealed in the app's secrets and only the private key,
// which never leaves this computer, opens what the relay brings. Meta's GET handshake comes through the relay
// as an empty call with `x-relay-method: GET` and `x-relay-query`; its POSTs come as they were sent.
// One address serves every cloud number of the workspace: each POST is told apart by its signature (the
// app secret) and its phone number id. The verify token is the workspace's own, made once and sealed.
import { randomBytes } from 'node:crypto'
import type { Secrets } from '../secrets'
import { newCreds, RelayLink, unregisterRelay, type RelayCall, type RelayCreds, type RelayLinkOptions } from '../hook-relay'

const TOKEN_KEY = 'whatsapp:verify-token'
const RELAY_KEY = 'whatsapp:relay'

// One call to the webhook, from the server's route or from the relay.
export interface WebhookRequest {
  method: string
  query: string // the raw query string, without "?"
  body: Buffer
  signature?: string // X-Hub-Signature-256
}
export interface WebhookReply {
  status: number
  body: string
}

export interface CloudHookDeps {
  secrets: Pick<Secrets, 'get' | 'set' | 'getJson' | 'setJson'>
  server?: string // this server's https address; unset: the relay
  relay: string // the relay's base
  link?: (o: RelayLinkOptions) => Pick<RelayLink, 'start' | 'stop' | 'online'>
  fetch?: typeof fetch
  handle(req: WebhookRequest): Promise<WebhookReply>
  changed(): void // the line to the relay opened or closed
}

export class CloudHook {
  private token?: string
  private relayed?: { id: string; creds: RelayCreds }
  private link?: Pick<RelayLink, 'start' | 'stop' | 'online'>
  private stopped = false
  private waiters = new Set<() => void>()

  constructor(private d: CloudHookDeps) {}

  get via(): 'server' | 'relay' {
    return this.d.server ? 'server' : 'relay'
  }

  // The verify token as last read (undefined before `verifyToken` ran once).
  get knownToken(): string | undefined {
    return this.token
  }

  async verifyToken(): Promise<string> {
    if (this.token) return this.token
    const have = await this.d.secrets.get(TOKEN_KEY)
    if (have) return (this.token = have)
    const fresh = randomBytes(24).toString('base64url')
    await this.d.secrets.set(TOKEN_KEY, fresh)
    return (this.token = fresh)
  }

  // The address as it is now, without making one.
  get url(): string | undefined {
    if (this.d.server) return `${this.d.server.replace(/\/+$/, '')}/whatsapp/webhook`
    return this.relayed ? `${this.d.relay}/api/gatilho/${this.relayed.id}` : undefined
  }

  get online(): boolean {
    return this.via === 'server' || !!this.link?.online
  }

  // The address, made (and its line to the relay opened) when there isn't one yet.
  async open(): Promise<string> {
    this.stopped = false
    await this.verifyToken()
    if (this.via === 'relay') {
      this.relayed ??= await this.d.secrets.getJson<{ id: string; creds: RelayCreds }>(RELAY_KEY).catch(() => undefined)
      if (!this.relayed?.id || !this.relayed.creds) {
        this.relayed = { id: randomBytes(18).toString('base64url'), creds: newCreds() }
        await this.d.secrets.setJson(RELAY_KEY, this.relayed)
      }
      if (!this.link) {
        const r = this.relayed
        this.link = (this.d.link ?? ((o) => new RelayLink(o)))({
          base: this.d.relay,
          id: r.id,
          creds: r.creds,
          kind: 'whatsapp', // the relay takes Meta's pace and body sizes on this address
          onCall: (call) => this.fromRelay(call),
          onStatus: (on) => {
            if (on) for (const w of [...this.waiters]) w()
            this.d.changed()
          },
          ...(this.d.fetch ? { fetch: this.d.fetch } : {})
        })
        this.link.start()
      }
    }
    return this.url!
  }

  // Resolves when the line to the relay is open, or after `ms` (Meta checks the address as soon as it is told of it).
  waitOnline(ms: number): Promise<boolean> {
    if (this.online) return Promise.resolve(true)
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(t)
        this.waiters.delete(done)
        resolve(this.online)
      }
      const t = setTimeout(done, ms)
      t.unref()
      this.waiters.add(done)
    })
  }

  private async fromRelay(call: RelayCall): Promise<{ status: number; text: string }> {
    const h = call.headers
    const method = (h['x-relay-method'] ?? 'POST').toUpperCase()
    const out = await this.d.handle({ method, query: method === 'GET' ? (h['x-relay-query'] ?? '') : '', body: call.body, ...(h['x-hub-signature-256'] ? { signature: h['x-hub-signature-256'] } : {}) })
    return { status: out.status, text: out.body }
  }

  // The last cloud number left: the relay address goes, with whatever calls it still keeps.
  async drop(): Promise<void> {
    this.link?.stop()
    this.link = undefined
    const r = this.relayed ?? (await this.d.secrets.getJson<{ id: string; creds: RelayCreds }>(RELAY_KEY).catch(() => undefined))
    this.relayed = undefined
    if (!r?.id) return
    if (await unregisterRelay(this.d.relay, r.id, r.creds.secret, this.d.fetch)) await this.d.secrets.set(RELAY_KEY, undefined)
  }

  stop(): void {
    this.stopped = true
    this.link?.stop()
    this.link = undefined
    for (const w of [...this.waiters]) w()
  }

  get isStopped(): boolean {
    return this.stopped
  }
}
