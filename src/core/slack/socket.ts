// Slack Socket Mode client over Node 24's built-in WebSocket (zero external dependencies).
// Opens an outbound wss:// link via apps.connections.open, immediately ACKs every envelope
// (including unhandled types so Slack never auto-disables Event Subscriptions), forwards
// events_api payloads, and reconnects cleanly with exponential backoff on disconnects or drops.
import { L } from '../../shared/lang'
import { SlackRefusal, type SlackApi } from './api'

export interface SocketLike {
  readonly readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onerror: ((ev: unknown) => void) | null
  onclose: ((ev: unknown) => void) | null
}

export type SocketFactory = (url: string) => SocketLike

export interface SocketStatus {
  status: 'disconnected' | 'connecting' | 'connected'
  error?: string
}

export interface SocketCallbacks {
  status(s: SocketStatus): void
  event(payload: Record<string, unknown>): void
  log?(text: string): void
}

export interface SocketOptions {
  api: Pick<SlackApi, 'openSocket'>
  appToken: string
  socketFactory?: SocketFactory
  baseRetryMs?: number
  maxRetryMs?: number
}

const WS_OPEN = 1
const DEFAULT_BASE_RETRY_MS = 2_000
const DEFAULT_MAX_RETRY_MS = 60_000

const defaultFactory: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike

function textOf(data: unknown): string {
  if (typeof data === 'string') return data
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8')
  return ''
}

export class SlackSocket {
  private ws?: SocketLike
  private stopped = false
  private retryTimer?: NodeJS.Timeout
  private attempt = 0
  private generation = 0
  private factory: SocketFactory
  private baseRetryMs: number
  private maxRetryMs: number

  constructor(
    private cb: SocketCallbacks,
    private opts: SocketOptions
  ) {
    this.factory = opts.socketFactory ?? defaultFactory
    this.baseRetryMs = opts.baseRetryMs ?? DEFAULT_BASE_RETRY_MS
    this.maxRetryMs = opts.maxRetryMs ?? DEFAULT_MAX_RETRY_MS
  }

  start(): void {
    this.stopped = false
    this.attempt = 0
    void this.connect(++this.generation)
  }

  stop(): void {
    this.stopped = true
    this.generation++
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    this.dropSocket()
  }

  private dropSocket(): void {
    const ws = this.ws
    this.ws = undefined
    if (!ws) return
    ws.onopen = null
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
    try {
      ws.close(1000, 'closing')
    } catch {
      // already closed
    }
  }

  private scheduleReconnect(gen: number, immediate = false, error?: string): void {
    if (this.stopped || gen !== this.generation) return
    if (this.retryTimer) clearTimeout(this.retryTimer)
    const delay = immediate ? 250 : Math.min(this.maxRetryMs, this.baseRetryMs * Math.pow(2, Math.min(this.attempt, 6)))
    if (!immediate) this.attempt++
    this.cb.status({ status: 'connecting', ...(error ? { error } : {}) })
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      if (!this.stopped && gen === this.generation) void this.connect(gen)
    }, delay)
    this.retryTimer.unref()
  }

  private async connect(gen: number): Promise<void> {
    if (this.stopped || gen !== this.generation) return
    this.dropSocket()
    this.cb.status({ status: 'connecting' })
    let url: string
    try {
      const opened = await this.opts.api.openSocket(this.opts.appToken)
      url = opened.url
    } catch (e) {
      if (this.stopped || gen !== this.generation) return
      const msg = e instanceof Error ? e.message : L('core.slack.api.couldNotReachSlack')
      if (e instanceof SlackRefusal && e.permanent) {
        this.cb.status({ status: 'disconnected', error: msg })
        return
      }
      this.cb.log?.(`socket open failed: ${msg}`)
      this.scheduleReconnect(gen, false, msg)
      return
    }
    if (this.stopped || gen !== this.generation) return

    let ws: SocketLike
    try {
      ws = this.factory(url)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      this.cb.log?.(`websocket create failed: ${msg}`)
      this.scheduleReconnect(gen, false, msg)
      return
    }
    this.ws = ws

    ws.onopen = () => {
      if (this.stopped || gen !== this.generation || this.ws !== ws) return
      this.attempt = 0
    }

    ws.onmessage = (ev) => {
      if (this.stopped || gen !== this.generation || this.ws !== ws) return
      this.handleFrame(gen, ws, textOf(ev.data))
    }

    ws.onerror = () => {
      // onclose fires right after onerror in WHATWG WebSocket; reconnect happens there.
    }

    ws.onclose = () => {
      if (this.stopped || gen !== this.generation || this.ws !== ws) return
      this.ws = undefined
      this.scheduleReconnect(gen, false)
    }
  }

  private handleFrame(gen: number, ws: SocketLike, raw: string): void {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }

    // ACK every envelope immediately (<3s SLA) before running any handler so Slack never retries
    // or auto-disables Event Subscriptions for unhandled event types.
    const envelopeId = typeof msg['envelope_id'] === 'string' ? msg['envelope_id'] : ''
    if (envelopeId && ws.readyState === WS_OPEN) {
      try {
        ws.send(JSON.stringify({ envelope_id: envelopeId }))
      } catch {
        // socket already closing; onclose will reconnect
      }
    }

    const type = typeof msg['type'] === 'string' ? msg['type'] : ''
    if (type === 'hello') {
      this.attempt = 0
      this.cb.status({ status: 'connected' })
      return
    }

    if (type === 'disconnect') {
      const reason = typeof msg['reason'] === 'string' ? msg['reason'] : ''
      this.dropSocket()
      if (reason === 'link_disabled') {
        this.cb.status({ status: 'disconnected', error: L('core.slack.socket.socketModeDisabled') })
        return
      }
      this.scheduleReconnect(gen, true)
      return
    }

    if (type === 'events_api' && msg['payload'] && typeof msg['payload'] === 'object') {
      try {
        this.cb.event(msg['payload'] as Record<string, unknown>)
      } catch (e) {
        this.cb.log?.(`event handler error: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }
}
