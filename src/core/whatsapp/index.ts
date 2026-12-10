// WhatsApp for agents: the numbers the team owns, which agent may read or answer which
// conversation, and the limits that keep a number from being blocked. A number is linked by QR
// code as one more device of a WhatsApp on a phone (qr.ts, through the link program in
// native/whatsapp: one process per number, its session in <data>/whatsapp-links/<id>.db), and agents only ever see its one-to-one
// conversations with contacts: groups are left out. This class is what the rest of the app talks
// to. Its rule is that nothing a person types, an agent asks or WhatsApp sends ever becomes a crash:
// bad input is a UserError with a sentence, and what arrives from outside is wrapped and logged.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import {
  ALL_CHATS,
  clampSettings,
  cleanAccess,
  dayStart,
  defaultSettings,
  DESCRIPTION_MAX,
  NAME_MAX,
  oneAnswerer,
  phoneDigits,
  type WhatsAppAccess,
  type WhatsAppChat,
  type WhatsAppNumber,
  type WhatsAppNumberInput,
  type WhatsAppSettings,
  type WhatsAppState
} from '../../shared/whatsapp'
import type { ToolDef } from '../gateway'
import { QrDriver, type LinkFactory, type Pace, type QrStatus } from './qr'
import { WhatsAppStore, type NumberRow } from './store'
import { AgentTools, type Runtime, type ToolCtx, type ToolOutcome } from './agent'
import { fold, tools as toolDefs } from './tools'
import { Arrivals, type Inbound } from './inbound'
import { WhatsAppMedia } from './media'

export { WHATSAPP_TOOL_NAMES, chatKey, lineOf } from './tools'
export { shortId } from './store'
export type { ToolOutcome, ToolCtx } from './agent'
export type { Inbound } from './inbound'

export const WHATSAPP = 'whatsapp' // the "connector" of its send approvals

const CHANGED_EVERY_MS = 300

export interface WhatsAppDeps {
  dir: string // the data folder
  link?: LinkFactory // the link program's client (tests hand in a fake)
  pace?: Pace // how long a send waits and "types" (tests make it instant)
  agents(): { id: string; name: string; archived?: boolean }[]
  changed(): void // a number's state changed: the screen reads again
  wake(agentId: string, inbound: Inbound): void
  artifact(id: string): { path: string; name: string } | undefined // a file of a conversation: where it is on disk
  transcribe?: (wav: Buffer) => Promise<string | undefined> // the words of a 16 kHz WAV; undefined: dictation isn't set up
  log?(text: string): void
}

const gone = (): UserError => new UserError(L('core.whatsapp.index.thatWhatsappNumberNoLonger'))

// A field the screen sends, checked: text, trimmed, within its size.
function field(v: unknown, label: string, max: number, required: boolean): string {
  if (v !== undefined && typeof v !== 'string') throw new UserError(L('core.whatsapp.index.labelMustBeText', { label }))
  const t = (v ?? '').trim()
  if (required && !t) throw new UserError(L('core.whatsapp.index.writeLabel', { label: label.toLowerCase() }))
  if (t.length > max) throw new UserError(L('core.whatsapp.index.labelIsOverMaxCharacters', { label, max }))
  return t
}

export class WhatsApp {
  private db?: WhatsAppStore
  private runtimes = new Map<string, Runtime>()
  private removing = new Set<string>() // numbers being removed: nothing may link them again meanwhile
  private notify?: NodeJS.Timeout
  private closed = false
  private media: WhatsAppMedia // the files of messages
  private arrivals: Arrivals // what comes in: stored, filed, and turned into wakes
  private agent: AgentTools

  constructor(private deps: WhatsAppDeps) {
    this.media = new WhatsAppMedia(deps.dir)
    const transcribe = deps.transcribe
    this.arrivals = new Arrivals({
      store: () => this.store,
      rt: (id) => this.rt(id),
      live: (id) => this.runtimes.has(id),
      agents: () => this.deps.agents(),
      media: this.media,
      ...(transcribe ? { transcribe } : {}),
      withPause: (id, c) => this.withPause(id, c),
      wake: (agentId, inbound) => this.deps.wake(agentId, inbound),
      changed: () => this.changed(),
      fail: (e) => this.fail(e)
    })
    this.agent = new AgentTools({
      store: () => this.store,
      rt: (id) => this.rt(id),
      view: (n, since) => this.view(n, since),
      stub: (id) => this.stub(id),
      changed: () => this.changed(),
      fail: (e) => this.fail(e),
      media: this.media,
      artifact: (id) => this.deps.artifact(id),
      speech: (data) => this.arrivals.speech(data)
    })
  }

  private get store(): WhatsAppStore {
    if (this.closed) throw new UserError(L('core.whatsapp.index.whatsappIsOffRightNow'))
    return (this.db ??= new WhatsAppStore(this.deps.dir))
  }

  // A number's session: the link program's own database, apart from whatsapp.db (ids are made here, never typed).
  private sessionOf(id: string): string {
    return join(this.deps.dir, 'whatsapp-links', `${id}.db`)
  }

  private async dropSession(id: string): Promise<void> {
    const db = this.sessionOf(id)
    for (const f of [db, `${db}-wal`, `${db}-shm`, `${db}-journal`]) await rm(f, { force: true }).catch((e: unknown) => this.fail(e))
  }

  private rt(id: string): Runtime {
    let r = this.runtimes.get(id)
    if (!r) {
      r = { view: { status: 'disconnected' }, paused: this.pausedFromStore(id), tail: Promise.resolve() }
      this.runtimes.set(id, r)
    }
    return r
  }

  // The conversations someone answered from the phone lately stay quiet after a restart too: the pause is read
  // back from the last message a person sent there (never an agent's), plus the number's quiet time.
  private pausedFromStore(id: string): Map<string, number> {
    const paused = new Map<string, number>()
    try {
      const n = this.closed ? undefined : this.store.number(id)
      const ms = (n?.settings.pauseOnHumanMin ?? 0) * 60_000
      if (!n || ms <= 0) return paused
      const now = Date.now()
      for (const [chat, at] of this.store.lastHuman(id, now - ms)) if (at + ms > now) paused.set(chat, Math.min(at, now) + ms)
    } catch (e) {
      this.fail(e)
    }
    return paused
  }

  private fail(e: unknown): void {
    console.error('[whatsapp]', e instanceof Error ? e.message : e)
  }

  // The screen reads again, at most once every 300 ms however many things changed.
  private changed(): void {
    if (this.notify || this.closed) return
    this.notify = setTimeout(() => {
      this.notify = undefined
      try {
        this.deps.changed()
      } catch (e) {
        this.fail(e)
      }
    }, CHANGED_EVERY_MS)
    this.notify.unref()
  }

  private need(id: unknown): NumberRow {
    const n = typeof id === 'string' && !this.removing.has(id) ? this.store.number(id) : undefined
    if (!n) throw gone()
    return n
  }

  // ---------- life ----------

  // Links again every number that was linked before.
  async start(): Promise<void> {
    this.closed = false
    let rows: NumberRow[] = []
    try {
      rows = this.store.numbers()
    } catch (e) {
      this.fail(e)
      return
    }
    // The files of what the 90-day clean-up dropped when the data opened.
    void this.media.remove(this.store.takeExpired()).catch((e: unknown) => this.fail(e))
    for (const n of rows) {
      try {
        if (existsSync(this.sessionOf(n.id))) await this.link(n.id, undefined, true)
      } catch (e) {
        this.fail(e) // one number that won't open must not keep the others from starting
      }
    }
  }

  // Stops every number's program (each keeps its link for the next start). Resolves when they are all gone.
  stop(): Promise<void> {
    this.closed = true
    if (this.notify) clearTimeout(this.notify)
    this.notify = undefined
    this.arrivals.clear()
    const stopping = [...this.runtimes.values()].map((r) => r.driver?.stop().catch((e: unknown) => this.fail(e)))
    this.runtimes.clear()
    this.db?.close()
    this.db = undefined
    return Promise.all(stopping).then(() => undefined)
  }

  // A new run of the number's link program. The one before is stopped first, so two never share a session.
  private link(id: string, phone?: string, onlyLinked = false): Promise<void> {
    const r = this.rt(id)
    const old = r.driver
    const driver: QrDriver = new QrDriver(
      {
        status: (s) => this.onStatus(id, driver, s),
        chat: (c) => {
          if (this.runtimes.has(id)) this.store.upsertChat(id, c)
        },
        message: (m) => this.arrivals.message(id, m),
        change: (c) => this.arrivals.change(id, c)
      },
      { dbPath: this.sessionOf(id), ...(this.deps.link ? { link: this.deps.link } : {}), ...(this.deps.pace ? { pace: this.deps.pace } : {}) }
    )
    r.driver = driver
    r.view = { status: 'connecting' }
    this.changed()
    const run = (r.linking ?? Promise.resolve()).then(async () => {
      await old?.stop()
      await driver.start(phone, onlyLinked)
    })
    r.linking = run.catch(() => undefined)
    return run
  }

  private onStatus(id: string, driver: QrDriver, s: QrStatus): void {
    const r = this.runtimes.get(id)
    if (!r || r.driver !== driver) return
    try {
      r.view = s
      if (s.phone) this.store.updateNumber(id, { phone: s.phone })
      if (s.status === 'disconnected' && s.error) this.deps.log?.(L('core.whatsapp.index.whatsappANumberDisconnected', { error: s.error }))
    } catch (e) {
      this.fail(e)
    }
    this.changed()
  }

  // ---------- what the screen reads ----------

  private view(n: NumberRow, since: number): WhatsAppNumber {
    const access = this.store.access(n.id)
    const named = new Set(access.map((a) => a.chat).filter((c) => c !== ALL_CHATS))
    const chats = [...named].map((id) => this.withPause(n.id, this.store.chat(n.id, id) ?? this.stub(id)))
    const r = this.rt(n.id)
    const phone = r.view.phone ?? n.phone
    return {
      id: n.id,
      name: n.name,
      description: n.description,
      ...(phone ? { phone } : {}),
      status: r.view.status,
      ...(r.view.error ? { error: r.view.error } : {}),
      ...(r.view.qr ? { qr: r.view.qr } : {}),
      ...(r.view.pairingCode ? { pairingCode: r.view.pairingCode } : {}),
      settings: n.settings,
      access,
      chats,
      sentToday: this.store.sentToday(n.id, since),
      newToday: this.store.newToday(n.id, since),
      createdAt: n.createdAt
    }
  }

  private stub(id: string): WhatsAppChat {
    return { id, name: id.split('@')[0] || id }
  }

  private withPause(numberId: string, c: WhatsAppChat): WhatsAppChat {
    const until = this.rt(numberId).paused.get(c.id)
    return until && until > Date.now() ? { ...c, pausedUntil: until } : c
  }

  async state(): Promise<WhatsAppState> {
    const since = dayStart(Date.now())
    return { numbers: this.store.numbers().map((n) => this.view(n, since)) }
  }

  private numberView(id: string): WhatsAppNumber {
    return this.view(this.need(id), dayStart(Date.now()))
  }

  // ---------- numbers ----------

  async add(input: WhatsAppNumberInput): Promise<WhatsAppNumber> {
    if (!input || typeof input !== 'object') throw new UserError(L('core.whatsapp.index.numbersDetailsAreMissing'))
    const name = field(input.name, L('core.whatsapp.index.name'), NAME_MAX, true)
    const description = field(input.description, L('core.whatsapp.index.description'), DESCRIPTION_MAX, false)
    const row: NumberRow = { id: randomUUID(), name, description, settings: defaultSettings(), createdAt: Date.now() }
    this.store.addNumber(row)
    this.rt(row.id)
    this.changed()
    // Linking starts now, so the screen already has the code to scan.
    void this.link(row.id).catch((e: unknown) => this.fail(e))
    return this.numberView(row.id)
  }

  async update(id: string, patch: { name?: string; description?: string; settings?: Partial<WhatsAppSettings> }): Promise<WhatsAppNumber> {
    const n = this.need(id)
    const p = patch ?? {}
    const name = p.name === undefined ? undefined : field(p.name, L('core.whatsapp.index.name'), NAME_MAX, true)
    const description = p.description === undefined ? undefined : field(p.description, L('core.whatsapp.index.description'), DESCRIPTION_MAX, false)
    const settings = p.settings && typeof p.settings === 'object' ? clampSettings({ ...n.settings, ...p.settings }) : undefined
    this.store.updateNumber(id, { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), ...(settings ? { settings } : {}) })
    this.changed()
    return this.numberView(id)
  }

  async remove(id: string): Promise<void> {
    this.need(id)
    this.removing.add(id) // a connect() during the logout must not open a link for a number that is leaving
    try {
      const r = this.runtimes.get(id)
      this.runtimes.delete(id) // from here on, nothing that number's link says is heard
      this.arrivals.wakes.drop((p) => p.numberId === id)
      this.arrivals.wakes.forget(id)
      try {
        await r?.linking
        await r?.driver?.logout()
      } catch (e) {
        this.fail(e) // the number leaves either way
      }
      await this.dropSession(id)
      await this.media.remove(this.store.removeNumber(id)) // its messages' files go with it
      await this.media.removeNumber(id)
      this.changed()
    } finally {
      this.removing.delete(id)
    }
  }

  async connect(id: string, phone?: string): Promise<void> {
    this.need(id)
    let digits: string | undefined
    if (typeof phone === 'string' && phone.trim()) {
      digits = phoneDigits(phone)
      if (!digits) throw new UserError(L('core.whatsapp.index.thatPhoneDoesNotLookValid'))
    }
    if (this.rt(id).view.status === 'connected' && !digits) return
    await this.link(id, digits)
  }

  // Unlinks the number: it leaves the phone's linked devices and its session is erased here. The number,
  // its conversations and its rules stay.
  async disconnect(id: string): Promise<void> {
    this.need(id)
    const r = this.rt(id)
    const driver = r.driver
    r.driver = undefined
    r.view = { status: 'disconnected' }
    this.arrivals.wakes.drop((p) => p.numberId === id)
    this.changed()
    // In the number's line of link changes: a Connect pressed meanwhile starts its program only after this one
    // has logged out and its session is erased, so two programs never share a session and the new one's is kept.
    const run = (r.linking ?? Promise.resolve()).then(async () => {
      try {
        await driver?.logout()
      } catch (e) {
        this.fail(e)
      }
      await this.dropSession(id)
    })
    r.linking = run.catch(() => undefined)
    await run
    this.changed()
  }

  // The conversations of a number (contacts only), for the picker: filtered by what was typed, the latest first.
  async chats(id: string, q?: string): Promise<WhatsAppChat[]> {
    const n = this.need(id)
    const query = typeof q === 'string' ? fold(q) : ''
    const digits = typeof q === 'string' ? q.replace(/\D/g, '') : ''
    return this.store
      .chats(n.id)
      .filter((c) => !query || fold(c.name).includes(query) || (digits.length >= 3 && !!c.phone?.includes(digits)))
      .slice(0, 300)
      .map((c) => this.withPause(n.id, c))
  }

  async setAccess(id: string, access: WhatsAppAccess[]): Promise<WhatsAppNumber> {
    const n = this.need(id)
    if (!Array.isArray(access)) throw new UserError(L('core.whatsapp.index.permissionsToSaveAreMissing'))
    const agents = this.deps.agents().filter((a) => !a.archived)
    const ids = new Set(agents.map((a) => a.id))
    // One agent answers a conversation. Asking a second one to answer where another already does is refused
    // in words; two that both answered before this rule existed are settled quietly (the first keeps it).
    const before = this.store.access(n.id)
    const { rows, clashes } = oneAnswerer(cleanAccess(access, ids), before)
    const clash = clashes.find((c) => !before.some((b) => b.agentId === c.agentId && b.chat === c.chat && b.level === 'reply'))
    if (clash) {
      const name = agents.find((a) => a.id === clash.holder)?.name ?? '?'
      if (clash.chat === ALL_CHATS) throw new UserError(L('core.whatsapp.index.agentNameAlreadyAnswersEvery', { name }))
      const chat = (this.store.chat(n.id, clash.chat) ?? this.stub(clash.chat)).name
      throw new UserError(L('core.whatsapp.index.agentNameAlreadyAnswersChat', { name, chat }))
    }
    this.store.setAccess(n.id, rows)
    this.changed()
    return this.numberView(id)
  }

  agentGone(agentId: string): void {
    try {
      this.store.dropAgent(agentId)
      this.arrivals.wakes.drop((p) => p.agentId === agentId)
      this.changed()
    } catch (e) {
      this.fail(e)
    }
  }

  // ---------- earlier messages ----------

  // The screen's "bring earlier messages" button: the phone is asked and they arrive on their own.
  async history(id: string, chat: string): Promise<void> {
    await this.agent.history(this.need(id), chat)
  }

  // ---------- what an agent does (src/core/runs.ts calls these) ----------

  has(agentId: string): boolean {
    try {
      return this.store.hasAgent(agentId)
    } catch {
      return false
    }
  }

  tools(): ToolDef[] {
    return toolDefs()
  }

  call(agent: { id: string; name: string }, name: string, args: Record<string, unknown>, ctx?: ToolCtx): Promise<ToolOutcome> {
    return this.agent.call(agent, name, args, ctx)
  }

  approved(agentId: string, args: Record<string, unknown>, tool?: string): Promise<{ ok: boolean; text: string }> {
    return this.agent.approved(agentId, args, tool)
  }

  always(agentId: string, args: Record<string, unknown>): void {
    this.agent.always(agentId, args)
  }

  what(args: Record<string, unknown>, tool?: string): string {
    return this.agent.what(args, tool)
  }
}
