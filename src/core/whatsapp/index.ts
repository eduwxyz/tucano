// WhatsApp for agents: the numbers the team owns, which agent may read or answer which
// conversation, and the limits that keep a number from being blocked. A number is linked by QR
// code as one more device of a WhatsApp on a phone (qr.ts, through the link program in
// native/whatsapp: one process per number, its session in <data>/whatsapp-links/<id>.db), or is a
// number on Meta's official Cloud API (cloud.ts: its keys sealed in the app's secrets, what arrives
// through the webhook in cloud-hook.ts). A number linked by QR also has
// groups, each open to an agent only when it was given that group. This class is what the rest of the app talks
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
  phoneChat,
  cleanAccess,
  dayStart,
  defaultSettings,
  DESCRIPTION_MAX,
  NAME_MAX,
  oneAnswerer,
  pausesOnHuman,
  phoneDigits,
  type WhatsAppAccess,
  type WhatsAppChat,
  type WhatsAppNumber,
  type WhatsAppNumberInput,
  type WhatsAppCloudInfo,
  type WhatsAppSettings,
  type WhatsAppState,
  type WhatsAppTemplate
} from '../../shared/whatsapp'
import type { Secrets } from '../secrets'
import type { RelayLink, RelayLinkOptions } from '../hook-relay'
import * as cloud from './cloud'
import { CloudHook, type WebhookReply, type WebhookRequest } from './cloud-hook'
import { CloudNumber } from './cloud-number'
import { jidPhone, keep, isPn } from './wire'
import type { ToolDef } from '../gateway'
import { PACE, QrDriver, type LinkFactory, type Pace, type QrStatus } from './qr'
import { WhatsAppStore, type CloudRow, type NumberRow } from './store'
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
  // Meta's official API. Without `secrets` a cloud number can't be added (its keys would have nowhere sealed to go).
  secrets?: Pick<Secrets, 'get' | 'set' | 'getJson' | 'setJson'>
  graph?: cloud.Graph // Meta's Graph API (tests hand in a fake one)
  server?: string // this server's https address: Meta calls <server>/whatsapp/webhook; unset: the relay
  relay?: string // the relay's base (hook-relay.ts relayBase)
  relayLink?: (o: RelayLinkOptions) => Pick<RelayLink, 'start' | 'stop' | 'online'>
  relayFetch?: typeof fetch
  failed?(agentId: string, text: string): void // Meta could not deliver a message an agent sent: its person hears of it
}

const SUBSCRIBE_WAIT_MS = 10_000 // how long the relay's line may take to open before Meta is told the address
// Signed POSTs for one of this app's numbers that its app secret didn't sign, in a row: past this, the number's
// screen says Meta signs with another secret (one or two may be someone else's forgery; Meta's keep coming).
const BAD_SIGNATURES = 3

const gone = (): UserError => new UserError(L('core.whatsapp.index.thatWhatsappNumberNoLonger'))
const noKeys = (): string => L('core.whatsapp.index.iCouldntOpenThisNumbersMeta')
const secretKey = (id: string): string => `whatsapp:${id}:cloud`
// A Meta id: digits only.
const metaId = (v: string): boolean => /^\d{5,30}$/.test(v)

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
  private hook?: CloudHook // the address Meta calls, made with the first cloud number
  private graph: cloud.Graph
  private badSignatures = new Map<string, number>() // cloud number → POSTs for it in a row that its app secret didn't sign
  private unopened = new Set<string>() // cloud numbers whose keys could not be opened: said once, not on every webhook

  constructor(private deps: WhatsAppDeps) {
    this.graph = deps.graph ?? cloud.realGraph()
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
      speech: (data) => this.arrivals.speech(data),
      templates: (n, fresh) => this.templates(n.id, fresh)
    })
    const secrets = deps.secrets
    if (secrets)
      this.hook = new CloudHook({
        secrets,
        ...(deps.server?.startsWith('https://') ? { server: deps.server } : {}),
        relay: deps.relay ?? 'https://tucano.sh',
        ...(deps.relayLink ? { link: deps.relayLink } : {}),
        ...(deps.relayFetch ? { fetch: deps.relayFetch } : {}),
        handle: (req) => this.webhook(req),
        changed: () => this.changed()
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
      const access = this.store.access(id)
      for (const [chat, at] of this.store.lastHuman(id, now - ms)) if (at + ms > now && pausesOnHuman(access, chat)) paused.set(chat, Math.min(at, now) + ms)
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
        if (n.kind === 'cloud') await this.openKeys(n)
        else if (existsSync(this.sessionOf(n.id))) await this.link(n.id, undefined, true)
      } catch (e) {
        this.fail(e) // one number that won't open must not keep the others from starting
      }
    }
    // The address Meta calls: on the relay, its line opens now.
    if (rows.some((n) => n.kind === 'cloud') && this.hook) {
      const url = await this.hook.open().catch((e: unknown) => this.fail(e))
      // An address that changed (a backup brought to a server, a relay address made again): Meta is told the new one.
      if (url) for (const n of rows) if (n.kind === 'cloud' && n.cloud?.webhook?.state === 'ok' && n.cloud.webhook.url !== url) void this.subscribeNow(n.id).catch((e: unknown) => this.fail(e))
    }
  }

  // A cloud number's keys, opened from the app's secrets: it is "connected" from here on (Meta keeps no line open).
  // Keys that cannot be opened are said once (the log and the screen), not again on every webhook that finds them so:
  // `again` (a person pressed a button) tries them anew.
  private async openKeys(n: NumberRow, again = false): Promise<CloudNumber | undefined> {
    const r = this.rt(n.id)
    if (r.cloud) return r.cloud
    if (this.unopened.has(n.id) && !again) return undefined
    try {
      const keys = n.cloud ? await this.deps.secrets?.getJson<{ token?: string; appSecret?: string }>(secretKey(n.id)) : undefined
      if (!n.cloud || !keys?.token || !keys.appSecret) throw new Error('missing cloud keys')
      r.cloud = this.cloudNumber(n.id, { phoneId: n.cloud.phoneId, wabaId: n.cloud.wabaId, token: keys.token, appSecret: keys.appSecret })
      r.view = { status: 'connected' }
      this.unopened.delete(n.id)
    } catch (e) {
      if (!this.unopened.has(n.id)) this.fail(e) // keys that cannot be opened become a sentence on the screen, not a crash
      this.unopened.add(n.id)
      r.view = { status: 'disconnected', error: noKeys() }
    }
    this.changed()
    return r.cloud
  }

  private cloudNumber(id: string, creds: cloud.CloudCreds): CloudNumber {
    return new CloudNumber(creds, this.graph, this.deps.pace ?? PACE, {
      lastInbound: (chat) => this.store.lastInbound(id, chat),
      markRead: () => this.store.number(id)?.settings.markRead === true,
      badToken: (text) => {
        const r = this.runtimes.get(id)
        if (r) r.view = { status: 'disconnected', error: text }
        this.deps.log?.(L('core.whatsapp.index.whatsappAnOfficialApiNumber', { text }))
        this.changed()
      }
    })
  }

  // Stops every number's program (each keeps its link for the next start). Resolves when they are all gone.
  stop(): Promise<void> {
    this.closed = true
    if (this.notify) clearTimeout(this.notify)
    this.notify = undefined
    this.arrivals.clear()
    this.hook?.stop()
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
    const info = n.kind === 'cloud' && n.cloud ? this.cloudInfo(n.id, n.cloud) : undefined
    return {
      id: n.id,
      name: n.name,
      description: n.description,
      kind: n.kind,
      ...(info ? { cloud: info } : {}),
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

  // What a cloud number's screen shows of its webhook: where Meta calls, and whether Meta was told so.
  private cloudInfo(id: string, c: CloudRow): WhatsAppCloudInfo {
    const h = this.hook
    const url = h?.url
    const told = c.webhook && c.webhook.url === url ? c.webhook : undefined
    const token = h?.knownToken
    const last = told ?? c.webhook
    return {
      phoneId: c.phoneId,
      wabaId: c.wabaId,
      ...(c.verifiedName ? { verifiedName: c.verifiedName } : {}),
      webhook: {
        ...(url ? { url } : {}),
        via: h?.via ?? 'relay',
        state: told?.state ?? (c.webhook?.state === 'manual' ? 'manual' : 'pending'),
        ...(token ? { verifyToken: token } : {}),
        ...(last?.error ? { error: last.error } : {}),
        ...(told?.state === 'elsewhere' && told.deliversTo ? { deliversTo: told.deliversTo } : {}),
        ...(h?.via === 'relay' ? { online: h.online } : {}),
        ...((this.badSignatures.get(id) ?? 0) >= BAD_SIGNATURES ? { badSignature: true } : {})
      }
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
    if (this.hook && !this.hook.knownToken) await this.hook.verifyToken().catch((e: unknown) => this.fail(e))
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
    if (input.kind === 'cloud') return this.addCloud(name, description, input.cloud)
    if (input.kind !== undefined && input.kind !== 'qr') throw new UserError(L('core.whatsapp.index.chooseHowToLinkTheNumber'))
    const row: NumberRow = { id: randomUUID(), name, description, kind: 'qr', settings: defaultSettings(), createdAt: Date.now() }
    this.store.addNumber(row)
    this.rt(row.id)
    this.changed()
    // Linking starts now, so the screen already has the code to scan.
    void this.link(row.id).catch((e: unknown) => this.fail(e))
    return this.numberView(row.id)
  }

  // A number on Meta's official API: its keys are checked with Meta before anything is kept, then sealed,
  // and Meta is told where to send what arrives (or the screen shows how to tell it by hand).
  private async addCloud(name: string, description: string, c: unknown): Promise<WhatsAppNumber> {
    const secrets = this.deps.secrets
    if (!secrets || !this.hook) throw new UserError(L('core.whatsapp.index.metasOfficialApiIsntAvailable'))
    const o = c && typeof c === 'object' ? (c as Record<string, unknown>) : {}
    const keys: cloud.CloudCreds = {
      phoneId: field(o['phoneId'], 'Phone number ID', 40, true),
      wabaId: field(o['wabaId'], 'WhatsApp Business Account ID', 40, true),
      token: field(o['token'], L('core.whatsapp.index.accessToken'), 2_000, true),
      appSecret: field(o['appSecret'], L('core.whatsapp.index.appSecret'), 200, true)
    }
    if (!metaId(keys.phoneId) || !metaId(keys.wabaId)) throw new UserError(L('core.whatsapp.index.metasIdsAreNumbersOnlyCopy'))
    if (this.store.numbers().some((n) => n.cloud?.phoneId === keys.phoneId)) throw new UserError(L('core.whatsapp.index.thatMetaNumberWasAlready'))
    const checked = await cloud.check(this.graph, keys)
    const phone = phoneDigits(checked.phone)
    const row: NumberRow = {
      id: randomUUID(),
      name,
      description,
      kind: 'cloud',
      cloud: { phoneId: keys.phoneId, wabaId: keys.wabaId, ...(checked.name ? { verifiedName: checked.name } : {}) },
      ...(phone ? { phone } : {}),
      settings: defaultSettings('cloud'),
      createdAt: Date.now()
    }
    await secrets.setJson(secretKey(row.id), { token: keys.token, appSecret: keys.appSecret })
    try {
      this.store.addNumber(row)
    } catch (e) {
      await secrets.set(secretKey(row.id), undefined).catch(() => undefined)
      throw e
    }
    const r = this.rt(row.id)
    r.cloud = this.cloudNumber(row.id, keys)
    r.view = { status: 'connected' }
    await this.subscribeNow(row.id)
    this.changed()
    return this.numberView(row.id)
  }

  // Tells Meta where to call for this number's business account (an override of the app's callback, checked by
  // Meta with the handshake). What happened is kept for the screen: 'manual' says what to paste in Meta's panel.
  private async subscribeNow(id: string): Promise<void> {
    const n = this.store.number(id)
    const cn = this.rt(id).cloud
    if (!n?.cloud || !cn || !this.hook) return
    let webhook: NonNullable<CloudRow['webhook']>
    try {
      const url = await this.hook.open()
      const token = await this.hook.verifyToken()
      if (!(await this.hook.waitOnline(SUBSCRIBE_WAIT_MS))) throw new UserError(L('core.whatsapp.index.lineToTucanoShDidntOpenIn'))
      await cn.subscribe(url, token)
      // Read back where Meta delivers now: an override on the number itself (another integration's) wins over the
      // business account's that was just set.
      const at = await cn.deliversTo().catch((e: unknown) => (this.fail(e), undefined))
      webhook = at && at !== url ? { state: 'elsewhere', url, deliversTo: at, error: L('core.whatsapp.index.metaDeliversThisNumbersMessages', { at }) } : { state: 'ok', url }
    } catch (e) {
      if (!(e instanceof UserError)) this.fail(e)
      const url = this.hook.url
      webhook = { state: 'manual', ...(url ? { url } : {}), error: e instanceof UserError ? e.message : L('core.whatsapp.index.iCouldntTellMeta') }
    }
    if (this.store.number(id)) this.store.updateNumber(id, { cloud: { ...n.cloud, webhook } })
    this.changed()
  }

  // The screen's "Try again" on a cloud number's webhook.
  async subscribe(id: string): Promise<WhatsAppNumber> {
    const n = this.need(id)
    if (n.kind !== 'cloud') throw new UserError(L('core.whatsapp.index.onlyNumbersOnMetasOfficial'))
    if (!(await this.openKeys(n, true))) throw new UserError(noKeys())
    await this.subscribeNow(id)
    return this.numberView(id)
  }

  // "Replace keys" on a cloud number's screen: a new access token and/or app secret, checked with Meta as when the
  // number was added (the secret included), then sealed in place of the old ones. The number, its rules and its
  // conversations stay; Meta is told where to call again (the new token may be another app's).
  async replaceKeys(id: string, input: { token?: unknown; appSecret?: unknown }): Promise<WhatsAppNumber> {
    const n = this.need(id)
    const secrets = this.deps.secrets
    if (n.kind !== 'cloud' || !n.cloud) throw new UserError(L('core.whatsapp.index.onlyNumbersOnMetasOfficial'))
    if (!secrets) throw new UserError(L('core.whatsapp.index.metasOfficialApiIsntAvailable'))
    const o = input && typeof input === 'object' ? input : {}
    const token = field(o.token, L('core.whatsapp.index.accessToken'), 2_000, false)
    const appSecret = field(o.appSecret, L('core.whatsapp.index.appSecret'), 200, false)
    if (!token && !appSecret) throw new UserError(L('core.whatsapp.index.writeTheNewAccessTokenThe'))
    // What isn't replaced is the one saved now (when it can still be opened).
    const old = await secrets.getJson<{ token?: string; appSecret?: string }>(secretKey(id)).catch(() => undefined)
    const keys: cloud.CloudCreds = { phoneId: n.cloud.phoneId, wabaId: n.cloud.wabaId, token: token || old?.token || '', appSecret: appSecret || old?.appSecret || '' }
    if (!keys.token || !keys.appSecret) throw new UserError(L('core.whatsapp.index.iCouldntOpenThisNumbersSaved'))
    const checked = await cloud.check(this.graph, keys)
    if (!this.store.number(id) || this.removing.has(id)) throw gone()
    await secrets.setJson(secretKey(id), { token: keys.token, appSecret: keys.appSecret })
    const r = this.rt(id)
    r.cloud = this.cloudNumber(id, keys)
    r.view = { status: 'connected' }
    this.unopened.delete(id)
    this.badSignatures.delete(id)
    const phone = phoneDigits(checked.phone)
    this.store.updateNumber(id, { ...(phone ? { phone } : {}), cloud: { ...n.cloud, ...(checked.name ? { verifiedName: checked.name } : {}) } })
    this.changed()
    await this.subscribeNow(id)
    return this.numberView(id)
  }

  // A cloud number's approved templates (Meta is asked again at most every 10 minutes; `fresh` asks now).
  async templates(id: string, fresh = false): Promise<WhatsAppTemplate[]> {
    const n = this.need(id)
    if (n.kind !== 'cloud') throw new UserError(L('core.whatsapp.index.templatesOnlyExistOnNumbers'))
    const cn = await this.openKeys(n, true)
    if (!cn) throw new UserError(noKeys())
    return cn.templates(fresh)
  }

  async update(id: string, patch: { name?: string; description?: string; settings?: Partial<WhatsAppSettings> }): Promise<WhatsAppNumber> {
    const n = this.need(id)
    const p = patch ?? {}
    const name = p.name === undefined ? undefined : field(p.name, L('core.whatsapp.index.name'), NAME_MAX, true)
    const description = p.description === undefined ? undefined : field(p.description, L('core.whatsapp.index.description'), DESCRIPTION_MAX, false)
    const settings = p.settings && typeof p.settings === 'object' ? clampSettings({ ...n.settings, ...p.settings }, n.kind) : undefined
    this.store.updateNumber(id, { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), ...(settings ? { settings } : {}) })
    this.changed()
    return this.numberView(id)
  }

  // Returns what could not be undone at Meta (the number leaves either way), for the screen to say.
  async remove(id: string): Promise<{ warning?: string }> {
    const n = this.need(id)
    this.removing.add(id) // a connect() during the logout must not open a link for a number that is leaving
    let warning: string | undefined
    try {
      // The last of this app's numbers on its business account: Meta's own callback goes back on it, so the
      // account's messages stop coming to an address nobody reads (and another integration gets them again).
      const cn = n.kind === 'cloud' ? await this.openKeys(n).catch(() => undefined) : undefined
      if (cn && n.cloud && !this.store.numbers().some((x) => x.id !== id && x.kind === 'cloud' && x.cloud?.wabaId === n.cloud!.wabaId)) {
        await cn.unsubscribe().catch((e: unknown) => {
          const why = e instanceof UserError ? e.message : L('core.whatsapp.index.iCouldntTellMeta')
          warning = L('core.whatsapp.index.numberIsGoneButICouldntTake', { why })
          if (!(e instanceof UserError)) this.fail(e)
          this.deps.log?.(warning)
        })
      }
      const r = this.runtimes.get(id)
      this.runtimes.delete(id) // from here on, nothing that number's link says is heard
      this.badSignatures.delete(id)
      this.unopened.delete(id)
      this.arrivals.wakes.drop((p) => p.numberId === id)
      this.arrivals.wakes.forget(id)
      try {
        await r?.linking
        await r?.driver?.logout()
      } catch (e) {
        this.fail(e) // the number leaves either way
      }
      await this.dropSession(id)
      await this.deps.secrets?.set(secretKey(id), undefined).catch((e: unknown) => this.fail(e))
      await this.media.remove(this.store.removeNumber(id)) // its messages' files go with it
      await this.media.removeNumber(id)
      // The last cloud number gone: its address on the relay goes too.
      if (!this.store.numbers().some((x) => x.kind === 'cloud')) await this.hook?.drop().catch((e: unknown) => this.fail(e))
      this.changed()
    } finally {
      this.removing.delete(id)
    }
    return warning ? { warning } : {}
  }

  async connect(id: string, phone?: string): Promise<void> {
    const n = this.need(id)
    if (n.kind === 'cloud') {
      // "Reconnect" on a cloud number: its keys are opened and checked with Meta again, and Meta told where to call.
      const r = this.rt(id)
      const cn = await this.openKeys(n, true)
      if (!cn) throw new UserError(noKeys())
      await cn.check()
      r.view = { status: 'connected' }
      await this.subscribeNow(id)
      return
    }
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
    const n = this.need(id)
    if (n.kind === 'cloud') throw new UserError(L('core.whatsapp.index.numberOnTheOfficialApiDoesnt'))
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

  // The conversations of a number (contacts and groups), for the picker: filtered by what was typed, the latest first.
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
    let clean = cleanAccess(access, ids)
    if (n.kind === 'cloud') {
      // No contacts list on Meta's API: a conversation is someone's phone. One added by number is kept as one.
      clean = clean.filter((a) => a.chat === ALL_CHATS || (keep(a.chat) && isPn(a.chat)))
      for (const a of clean) {
        const digits = a.chat === ALL_CHATS ? undefined : jidPhone(a.chat)
        if (digits && !this.store.chat(n.id, a.chat)) this.store.upsertChat(n.id, { id: a.chat, phone: digits })
      }
    }
    const { rows, clashes } = oneAnswerer(clean, before)
    const clash = clashes.find((c) => !before.some((b) => b.agentId === c.agentId && b.chat === c.chat && b.level === 'reply'))
    if (clash) {
      const name = agents.find((a) => a.id === clash.holder)?.name ?? '?'
      if (clash.chat === ALL_CHATS) throw new UserError(L('core.whatsapp.index.agentNameAlreadyAnswersEvery', { name }))
      const chat = (this.store.chat(n.id, clash.chat) ?? this.stub(clash.chat)).name
      throw new UserError(L('core.whatsapp.index.agentNameAlreadyAnswersChat', { name, chat }))
    }
    this.store.setAccess(n.id, rows)
    const paused = this.rt(n.id).paused // a group now answered only when called has nothing to wait for
    for (const chat of paused.keys()) if (!pausesOnHuman(rows, chat)) paused.delete(chat)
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

  // What was written in one conversation (chatKey) between two moments, oldest first (src/core/stale.ts).
  between(key: string, from: number, to: number): { at: number; who: string; mine: boolean; text: string }[] {
    const cut = key.indexOf('/')
    const [numberId, chat] = [key.slice(0, cut), key.slice(cut + 1)]
    const name = this.store.chat(numberId, chat)?.name ?? ''
    return this.store.messages(numberId, chat, 60).flatMap((m) => (m.at > from && m.at <= to && !m.deleted && m.text.trim() ? [{ at: m.at, who: m.author?.name || name, mine: m.fromMe, text: m.text }] : []))
  }

  // ---------- earlier messages ----------

  // The screen's "bring earlier messages" button: the phone is asked and they arrive on their own.
  async history(id: string, chat: string): Promise<void> {
    await this.agent.history(this.need(id), chat)
  }

  // ---------- Meta's webhook ----------

  // One call to the address Meta calls (the server's route, or the relay). It never throws: Meta resends what it
  // thinks failed, so every case gets an answer. A POST is read only when one cloud number's app secret signed it.
  async webhook(req: WebhookRequest): Promise<WebhookReply> {
    try {
      if (this.closed || !this.hook) return { status: 503, body: 'unavailable' }
      const method = (req.method ?? '').toUpperCase()
      if (method === 'GET') return cloud.verify(new URLSearchParams(req.query ?? ''), await this.hook.verifyToken())
      if (method !== 'POST') return { status: 405, body: 'method not allowed' }
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
      if (!req.signature || raw.length > cloud.WEBHOOK_MAX) return { status: 401, body: 'invalid signature' }
      let json: unknown
      try {
        json = JSON.parse(raw.toString('utf8'))
      } catch {
        return { status: 400, body: 'bad request' } // Meta only ever sends JSON
      }
      // Cheap first: only the numbers the body names (by phone number id, or by business account for an event
      // with no number) have their app secret tried, so a flood of forged calls costs a parse, not every secret.
      const { phoneIds, wabaIds } = cloud.addressees(json)
      const named = this.store.numbers().filter((n) => n.kind === 'cloud' && n.cloud && !this.removing.has(n.id) && (phoneIds.has(n.cloud.phoneId) || wabaIds.has(n.cloud.wabaId)))
      const signers: { n: NumberRow; cn: CloudNumber }[] = []
      const opened: NumberRow[] = []
      for (const n of named) {
        const cn = await this.openKeys(n)
        if (!cn) continue
        opened.push(n)
        if (cloud.signed(cn.creds.appSecret, raw, req.signature)) signers.push({ n, cn })
      }
      this.countSignatures(opened.filter((n) => phoneIds.has(n.cloud!.phoneId)), signers, req.signature)
      // No number's app secret matches: nothing is read.
      if (!signers.length) return { status: 401, body: 'invalid signature' }
      const events = cloud.parse(json)
      const to = (phoneId: string): { n: NumberRow; cn: CloudNumber } | undefined => signers.find((s) => s.cn.creds.phoneId === phoneId)
      for (const m of events.messages) {
        const s = to(m.phoneId)
        if (!s) continue // a number this app doesn't know: ignored, and Meta is told all is well
        const chat = phoneChat(m.peer)
        const quoted = m.quotedId ? this.store.message(s.n.id, chat, m.quotedId) : undefined
        const media = m.media
        this.arrivals.message(s.n.id, {
          chat,
          id: m.id,
          fromMe: m.fromMe,
          ours: m.fromMe && !!this.store.message(s.n.id, chat, m.id)?.agentId,
          ...(m.name ? { chatName: m.name } : {}),
          text: m.text,
          at: m.at,
          live: true,
          stamped: true, // Meta's own time: an echo that waited pauses only what is left of its time, and wakes go by it too
          ...(media ? { media: { kind: media.kind, mime: media.mime, ...(media.fileName ? { fileName: media.fileName } : {}) }, download: (path: string, maxBytes: number) => s.cn.download(media.id, path, maxBytes) } : {}),
          ...(m.quotedId ? { quoted: { id: m.quotedId, text: quoted && !quoted.deleted ? quoted.text.replace(/\s+/g, ' ').slice(0, 200) : '' } } : {})
        })
      }
      // A message fixed or taken back changes what is stored; done by the owner from the phone, it is answering too.
      for (const c of events.edits) {
        const s = to(c.phoneId)
        if (!s) continue
        const chat = phoneChat(c.peer)
        this.arrivals.change(s.n.id, { chat, target: c.target, kind: c.kind, ...(c.text ? { text: c.text } : {}), fromMe: c.fromMe, at: c.at })
        if (c.fromMe) this.arrivals.ownerActed(s.n.id, chat, c.at)
      }
      // Reactions change what is stored; they never wake anyone.
      for (const c of events.reactions) {
        const s = to(c.phoneId)
        if (s) this.arrivals.change(s.n.id, { chat: phoneChat(c.peer), target: c.target, kind: 'reaction', emoji: c.emoji, fromMe: c.fromMe, at: c.at })
      }
      // A message an agent sent that Meta could not deliver: its person hears why.
      for (const f of events.failures) {
        const s = to(f.phoneId)
        if (!s) continue
        const sent = this.store.messageById(s.n.id, f.id)
        if (!sent?.agentId) continue
        const chat = this.store.chat(s.n.id, sent.chat)?.name ?? sent.chat.split('@')[0] ?? ''
        const text = L('core.whatsapp.index.metaDidntDeliverTheMessage', { chat, name: s.n.name, text: f.text })
        this.deps.log?.(text)
        try {
          this.deps.failed?.(sent.agentId, text)
        } catch (e) {
          this.fail(e)
        }
      }
      return { status: 200, body: 'ok' }
    } catch (e) {
      this.fail(e)
      return { status: 200, body: 'ok' } // a problem of ours: an error would only make Meta resend
    }
  }

  // A signed POST for one of this app's numbers that its own app secret didn't sign: Meta signs with another secret
  // (the app secret was mistyped, or reset at Meta). Past a few in a row the number's screen says so; one that
  // its secret signs clears it.
  private countSignatures(named: NumberRow[], signers: { n: NumberRow }[], signature: string): void {
    for (const n of named) {
      const before = this.badSignatures.get(n.id) ?? 0
      if (signers.some((x) => x.n.id === n.id)) {
        this.badSignatures.delete(n.id)
        if (before >= BAD_SIGNATURES) this.changed()
        continue
      }
      if (!/^sha256=[0-9a-f]{64}$/i.test(signature.trim())) continue
      this.badSignatures.set(n.id, before + 1)
      if (before + 1 === BAD_SIGNATURES) {
        this.deps.log?.(L('core.whatsapp.index.whatsappMetasCallsForName', { name: n.name }))
        this.changed()
      }
    }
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
