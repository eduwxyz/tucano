// The program that links one WhatsApp number (native/whatsapp, Go + whatsmeow), run as a child
// process and spoken to in newline-delimited JSON (native/whatsapp/PROTOCOL.md). This file is only
// the transport: it starts the program, matches answers to requests, hands over events, and starts
// the program again, slower each time, if it dies. Every rule (who may send, approvals, limits,
// what is kept) is decided by the code that uses it.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

// ---------- where the program is ----------

export const LINK_BIN_ENV = 'TUCANO_WHATSAPP_BIN'
const binName = (platform: NodeJS.Platform = process.platform): string => (platform === 'win32' ? 'tucano-whatsapp.exe' : 'tucano-whatsapp')

// The program's path: the env override, else the copy packed in the app (Resources/whatsapp), else a
// dev build (build/whatsapp/<mac|win|linux>-<arch>, from scripts/whatsapp-link.mjs). undefined when none is there.
export function resolveLinkBinary(opts: { env?: NodeJS.ProcessEnv; resourcesPath?: string; roots?: string[]; platform?: NodeJS.Platform; arch?: string } = {}): string | undefined {
  const env = opts.env ?? process.env
  const fromEnv = env[LINK_BIN_ENV]?.trim()
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : undefined
  const platform = opts.platform ?? process.platform
  const name = binName(platform)
  const resources = opts.resourcesPath ?? (process as { resourcesPath?: string }).resourcesPath
  const candidates: string[] = []
  if (resources) candidates.push(join(resources, 'whatsapp', name))
  const os = ({ darwin: 'mac', win32: 'win' } as Record<string, string>)[platform] ?? platform
  const dev = join('build', 'whatsapp', `${os}-${opts.arch ?? process.arch}`, name)
  // The repo root: where the app runs from, or two folders up from out/main (the bundle) or three from src/core/whatsapp.
  const roots = opts.roots ?? [process.cwd(), join(import.meta.dirname, '..', '..'), join(import.meta.dirname, '..', '..', '..')]
  for (const root of roots) candidates.push(join(root, dev))
  return candidates.find((p) => existsSync(p))
}

// ---------- the protocol's shapes (PROTOCOL.md) ----------

export type LinkState = 'disconnected' | 'connecting' | 'pairing' | 'connected'
export type LinkMediaKind = 'image' | 'video' | 'audio' | 'sticker' | 'document'

export interface LinkMedia {
  kind: LinkMediaKind
  mime: string
  fileName?: string
  size?: number
  seconds?: number
  voice?: boolean
  ref?: string // opaque: what `download` needs; keep it with the message to download later
}

export interface LinkContent {
  type: 'text' | 'image' | 'video' | 'audio' | 'sticker' | 'document' | 'location' | 'contact' | 'poll'
  text?: string // the words, or a file's caption
  media?: LinkMedia
  poll?: { name: string; options: string[]; selectableCount: number }
}

// Who wrote (or did) something in a group. The id goes back to the program to answer, react to or mark that message.
export interface LinkAuthor {
  id: string
  phone?: string
  name?: string
}

export interface LinkMessage {
  event: 'message'
  id: string
  chat: string // phone@s.whatsapp.net, …@lid while the phone behind it is unknown, or …@g.us for a group
  phone?: string
  fromMe: boolean // sent from this number (by the phone, another device, or this program)
  ours: boolean // this program sent it
  pushName?: string
  author?: LinkAuthor // groups only, not when fromMe
  mentionsMe?: boolean // groups only: this number was mentioned with @
  at: number
  live: boolean // false: history the phone sent (after linking, or asked for)
  offline?: boolean // live, but part of the backlog delivered right after connecting
  content: LinkContent
  quoted?: { id: string; fromMe: boolean; sender?: string; content?: LinkContent }
}

export interface LinkChange {
  event: 'change'
  kind: 'edit' | 'delete' | 'reaction'
  chat: string
  phone?: string
  target: string
  fromMe: boolean
  author?: LinkAuthor // groups only, not when fromMe
  content?: LinkContent // edit
  emoji?: string // reaction: '' means taken back
  at: number
}

export interface LinkContact {
  chat: string
  phone?: string
  name?: string // saved on the phone
  pushName?: string // chosen by the person
  businessName?: string
}

export type LinkDisconnectReason = 'network' | 'logged_out' | 'replaced' | 'temp_banned' | 'client_outdated' | 'connect_failed' | 'qr_timeout' | 'pair_failed' | 'requested'

export type LinkEvent =
  | { event: 'ready'; version: string; whatsmeow: string; linked: boolean; phone?: string }
  | { event: 'connecting' }
  | { event: 'qr'; code: string; timeoutMs: number }
  | { event: 'pairing_code'; code: string }
  | { event: 'paired'; phone: string; lid?: string; platform?: string; businessName?: string }
  | { event: 'connected'; phone: string; lid?: string; pushName?: string }
  | { event: 'disconnected'; reason: LinkDisconnectReason; loggedOut: boolean; reconnecting: boolean; detail?: string; expiresInSec?: number }
  | LinkMessage
  | LinkChange
  | ({ event: 'contact'; lastAt?: number } & LinkContact)
  | { event: 'history'; type: string; chats: number; messages: number; progress?: number }

export interface LinkGroup {
  chat: string
  name?: string
}

export interface LinkReply {
  id: string
  fromMe: boolean
  author?: string // in a group: who wrote it (LinkAuthor.id), unless fromMe
  text: string // the line shown in the quote
}

export interface Sent {
  messageId: string
  at: number
}

// Each command: what it takes and what it answers.
export interface LinkCommands {
  ping: [Record<string, never>, { pong: true; version: string }]
  status: [Record<string, never>, { state: LinkState; linked: boolean; phone?: string; lid?: string; pushName?: string }]
  connect: [{ phone?: string; onlyLinked?: boolean }, { linked: boolean; started: boolean; state: LinkState }]
  disconnect: [Record<string, never>, Record<string, never>]
  logout: [Record<string, never>, { told: boolean }]
  shutdown: [Record<string, never>, Record<string, never>]
  send_text: [{ chat: string; text: string; reply?: LinkReply }, Sent]
  send_file: [{ chat: string; path: string; kind: 'image' | 'video' | 'audio' | 'document'; mime: string; fileName?: string; caption?: string; voice?: boolean; reply?: LinkReply }, Sent]
  send_poll: [{ chat: string; name: string; options: string[]; selectableCount: number }, Sent]
  react: [{ chat: string; target: { id: string; fromMe: boolean; author?: string }; emoji: string }, Sent]
  edit: [{ chat: string; target: string; text: string }, Sent]
  revoke: [{ chat: string; target: string }, Sent]
  mark_read: [{ chat: string; ids: string[]; author?: string }, Record<string, never>]
  presence: [{ chat: string; state: 'composing' | 'recording' | 'paused' }, Record<string, never>]
  download: [{ ref: string; path: string; maxBytes?: number }, { path: string; size: number; mime: string }]
  request_history: [{ chat: string; before: { id: string; fromMe: boolean; at: number }; count?: number }, Record<string, never>]
  check_phone: [{ phone: string }, { exists: boolean; chat?: string; phone?: string }]
  contacts: [Record<string, never>, { contacts: LinkContact[] }]
  contact: [{ chat: string }, { contact: LinkContact | null }]
  groups: [Record<string, never>, { groups: LinkGroup[] }]
}
export type LinkCommand = keyof LinkCommands

// The program's error codes, plus this side's own: no_answer (no response in time), exited (the
// program died with the request open), stopped (stop() was called), not_running, spawn_failed.
export type LinkErrorCode =
  | 'bad_request'
  | 'unknown_command'
  | 'not_connected'
  | 'not_linked'
  | 'unsupported_chat'
  | 'too_large'
  | 'not_found'
  | 'timeout'
  | 'unconfirmed'
  | 'media_expired'
  | 'failed'
  | 'internal'
  | 'no_answer'
  | 'exited'
  | 'stopped'
  | 'not_running'
  | 'spawn_failed'

export class LinkError extends Error {
  constructor(
    readonly code: LinkErrorCode,
    message: string,
    readonly messageId?: string // unconfirmed: the id the message went out with (it may have arrived)
  ) {
    super(message)
    this.name = 'LinkError'
  }
}

// ---------- the client ----------

export interface LinkHooks {
  event(e: LinkEvent): void
  // The program ended. restartInMs: when it will be started again (undefined: it won't, stop() or it can't start).
  exit?(info: { code: number | null; signal: NodeJS.Signals | null; restartInMs?: number }): void
  log?(line: string): void // its stderr, a line at a time
}

export interface LinkOptions {
  dbPath: string // this number's session database (the program creates it 0600)
  bin?: string // default: resolveLinkBinary()
  binArgs?: string[] // before the program's own flags (tests run a script through node)
  logLevel?: 'debug' | 'info' | 'warn' | 'error' | 'none'
  deviceName?: string // what the phone lists under linked devices
  timeoutMs?: Partial<Record<LinkCommand, number>> // per command, over the defaults below
  restartFirstMs?: number
  restartMaxMs?: number
  stableMs?: number // alive this long: the next death starts the backoff from the first step again
  readyTimeoutMs?: number
  stopTimeoutMs?: number
}

const TIMEOUTS: Partial<Record<LinkCommand, number>> = {
  // A little over the program's own limits, so its answer (with a precise code) comes first.
  send_text: 75_000,
  send_poll: 75_000,
  send_file: 200_000,
  download: 150_000,
  react: 45_000,
  edit: 45_000,
  revoke: 45_000,
  logout: 20_000,
  check_phone: 25_000
}
const DEFAULT_TIMEOUT_MS = 40_000

interface Pending {
  resolve(v: unknown): void
  reject(e: LinkError): void
  timer: NodeJS.Timeout
}

type Child = ChildProcessWithoutNullStreams

export class WhatsAppLink {
  private child?: Child
  private pending = new Map<number, Pending>()
  private nextId = 1
  private stopping = false
  private failures = 0
  private restartTimer?: NodeJS.Timeout
  private startedAt = 0
  private resume?: { onlyLinked: true } // a connect was asked: after a restart, the stored link is opened again
  private readyWaiters: { resolve(e: Extract<LinkEvent, { event: 'ready' }>): void; reject(e: LinkError): void }[] = []
  private exited?: Promise<void>

  constructor(
    private readonly opts: LinkOptions,
    private readonly hooks: LinkHooks
  ) {}

  get running(): boolean {
    return !!this.child
  }

  // Starts the program; resolves with its first `ready` event (whether the database holds a link).
  start(): Promise<Extract<LinkEvent, { event: 'ready' }>> {
    this.stopping = false
    const ready = this.waitReady()
    if (!this.child) this.spawnChild()
    return ready
  }

  private waitReady(): Promise<Extract<LinkEvent, { event: 'ready' }>> {
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve: (e: Extract<LinkEvent, { event: 'ready' }>) => {
          clearTimeout(timer)
          resolve(e)
        },
        reject: (e: LinkError) => {
          clearTimeout(timer)
          reject(e)
        }
      }
      const timer = setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((w) => w !== waiter)
        reject(new LinkError('no_answer', 'the WhatsApp program did not start in time'))
      }, this.opts.readyTimeoutMs ?? 15_000)
      timer.unref()
      this.readyWaiters.push(waiter)
    })
  }

  private spawnChild(): void {
    const bin = this.opts.bin ?? resolveLinkBinary()
    if (!bin) {
      this.failReady(new LinkError('spawn_failed', 'the WhatsApp program is not installed'))
      this.hooks.exit?.({ code: null, signal: null })
      return
    }
    const args = [...(this.opts.binArgs ?? []), '-db', this.opts.dbPath, '-log-level', this.opts.logLevel ?? 'warn', '-device-name', this.opts.deviceName ?? 'Tucano']
    let child: Child
    try {
      child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch (e) {
      this.failReady(new LinkError('spawn_failed', `the WhatsApp program could not start: ${(e as Error).message}`))
      this.hooks.exit?.({ code: null, signal: null })
      return
    }
    this.child = child
    this.startedAt = Date.now()
    let spawned = false
    let gone = false
    let resolveExit!: () => void
    this.exited = new Promise((r) => (resolveExit = r))
    child.once('spawn', () => (spawned = true))
    child.stdin.on('error', () => {}) // a write to a program that just died: its exit says what happened
    createInterface({ input: child.stdout }).on('line', (line) => this.onLine(line))
    createInterface({ input: child.stderr }).on('line', (line) => (this.hooks.log ? this.hooks.log(line) : console.error('[whatsapp]', line)))
    const onGone = (code: number | null, signal: NodeJS.Signals | null, err?: Error): void => {
      if (gone) return
      gone = true
      resolveExit()
      if (this.child === child) this.child = undefined
      this.rejectAll(this.stopping ? new LinkError('stopped', 'the WhatsApp program was stopped') : new LinkError('exited', 'the WhatsApp program ended'))
      // Never started (missing, not executable): trying again won't help.
      if (!spawned || this.stopping) {
        this.failReady(new LinkError(spawned ? 'stopped' : 'spawn_failed', err ? `the WhatsApp program could not start: ${err.message}` : 'the WhatsApp program ended'))
        this.hooks.exit?.({ code, signal })
        return
      }
      if (Date.now() - this.startedAt >= (this.opts.stableMs ?? 60_000)) this.failures = 0
      const first = this.opts.restartFirstMs ?? 1_000
      const delay = Math.min(this.opts.restartMaxMs ?? 60_000, first * 2 ** Math.min(this.failures++, 16))
      this.hooks.exit?.({ code, signal, restartInMs: delay })
      this.restartTimer = setTimeout(() => {
        this.restartTimer = undefined
        if (this.stopping || this.child) return
        this.spawnChild()
        if (this.resume) void this.request('connect', this.resume).catch(() => {}) // its events say how it went
      }, delay)
      this.restartTimer.unref()
    }
    child.once('error', (err) => onGone(null, null, err))
    child.once('exit', (code, signal) => onGone(code, signal))
  }

  private failReady(e: LinkError): void {
    const waiters = this.readyWaiters
    this.readyWaiters = []
    for (const w of waiters) w.reject(e)
  }

  private rejectAll(e: LinkError): void {
    const all = [...this.pending.values()]
    this.pending.clear()
    for (const p of all) {
      clearTimeout(p.timer)
      p.reject(e)
    }
  }

  private onLine(line: string): void {
    const text = line.trim()
    if (!text) return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(text) as Record<string, unknown>
    } catch {
      console.error('[whatsapp] the program wrote a line that is not JSON')
      return
    }
    if (typeof msg['event'] === 'string') {
      const e = msg as unknown as LinkEvent
      if (e.event === 'ready') {
        const waiters = this.readyWaiters
        this.readyWaiters = []
        for (const w of waiters) w.resolve(e)
      }
      try {
        this.hooks.event(e)
      } catch (err) {
        console.error('[whatsapp] an event handler failed:', err instanceof Error ? err.message : err)
      }
      return
    }
    const id = msg['id']
    if (typeof id !== 'number') return // id null: the program could not read a line we sent
    const p = this.pending.get(id)
    if (!p) return // answered after its time limit
    this.pending.delete(id)
    clearTimeout(p.timer)
    if (msg['ok'] === true) {
      p.resolve(msg['result'] ?? {})
      return
    }
    const err = (msg['error'] ?? {}) as { code?: string; message?: string; messageId?: string }
    p.reject(new LinkError((err.code as LinkErrorCode) ?? 'failed', err.message ?? 'the WhatsApp program refused the request', err.messageId))
  }

  // Sends one request and waits for its one answer.
  request<C extends LinkCommand>(cmd: C, params: LinkCommands[C][0], timeoutMs?: number): Promise<LinkCommands[C][1]> {
    const child = this.child
    if (!child || this.stopping) return Promise.reject(new LinkError(this.stopping ? 'stopped' : 'not_running', 'the WhatsApp program is not running'))
    if (cmd === 'connect') this.resume = { onlyLinked: true }
    if (cmd === 'logout' || cmd === 'disconnect') this.resume = undefined
    const id = this.nextId++
    const ms = timeoutMs ?? this.opts.timeoutMs?.[cmd] ?? TIMEOUTS[cmd] ?? DEFAULT_TIMEOUT_MS
    return new Promise<LinkCommands[C][1]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new LinkError('no_answer', `the WhatsApp program did not answer ${cmd} in time`))
      }, ms)
      timer.unref()
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      child.stdin.write(`${JSON.stringify({ ...params, id, cmd })}\n`)
    })
  }

  // ---------- the commands, typed ----------

  connect(params: LinkCommands['connect'][0] = {}): Promise<LinkCommands['connect'][1]> {
    return this.request('connect', params)
  }
  disconnect(): Promise<LinkCommands['disconnect'][1]> {
    return this.request('disconnect', {})
  }
  logout(): Promise<LinkCommands['logout'][1]> {
    return this.request('logout', {})
  }
  status(): Promise<LinkCommands['status'][1]> {
    return this.request('status', {})
  }
  sendText(p: LinkCommands['send_text'][0]): Promise<Sent> {
    return this.request('send_text', p)
  }
  sendFile(p: LinkCommands['send_file'][0]): Promise<Sent> {
    return this.request('send_file', p)
  }
  sendPoll(p: LinkCommands['send_poll'][0]): Promise<Sent> {
    return this.request('send_poll', p)
  }
  react(p: LinkCommands['react'][0]): Promise<Sent> {
    return this.request('react', p)
  }
  edit(p: LinkCommands['edit'][0]): Promise<Sent> {
    return this.request('edit', p)
  }
  revoke(p: LinkCommands['revoke'][0]): Promise<Sent> {
    return this.request('revoke', p)
  }
  markRead(p: LinkCommands['mark_read'][0]): Promise<LinkCommands['mark_read'][1]> {
    return this.request('mark_read', p)
  }
  presence(p: LinkCommands['presence'][0]): Promise<LinkCommands['presence'][1]> {
    return this.request('presence', p)
  }
  download(p: LinkCommands['download'][0]): Promise<LinkCommands['download'][1]> {
    return this.request('download', p)
  }
  requestHistory(p: LinkCommands['request_history'][0]): Promise<LinkCommands['request_history'][1]> {
    return this.request('request_history', p)
  }
  checkPhone(phone: string): Promise<LinkCommands['check_phone'][1]> {
    return this.request('check_phone', { phone })
  }
  contacts(): Promise<LinkContact[]> {
    return this.request('contacts', {}).then((r) => r.contacts)
  }
  contact(chat: string): Promise<LinkContact | null> {
    return this.request('contact', { chat }).then((r) => r.contact)
  }

  groups(): Promise<LinkGroup[]> {
    return this.request('groups', {}).then((r) => r.groups)
  }

  // ---------- stopping ----------

  // Stops the program and keeps the link (the app is closing, or the number is being replaced):
  // asks it to shut down, closes its input, and kills it if it hasn't gone after stopTimeoutMs.
  async stop(): Promise<void> {
    this.stopping = true
    this.resume = undefined
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = undefined
    this.failReady(new LinkError('stopped', 'the WhatsApp program was stopped'))
    const child = this.child
    if (!child) return
    const exited = this.exited ?? Promise.resolve()
    try {
      child.stdin.write(`${JSON.stringify({ id: 0, cmd: 'shutdown' })}\n`)
      child.stdin.end()
    } catch {
      // already closed
    }
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<'late'>((r) => {
      timer = setTimeout(() => r('late'), this.opts.stopTimeoutMs ?? 6_000)
    })
    if ((await Promise.race([exited, late])) === 'late') {
      child.kill('SIGKILL')
      await exited
    }
    clearTimeout(timer)
  }
}
