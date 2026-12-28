// Slack bots for agents: Socket Mode bots the team owns, per-channel/DM access for each agent,
// inbound wakes and send limits. Tokens (xoxb-... and xapp-...) are validated with Slack before
// saving and kept encrypted in the app's secrets store; everything else lives in <data>/slack.db.
import { createHash, randomUUID } from 'node:crypto'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import {
  ALL_DMS,
  SLACK_DESCRIPTION_MAX,
  SLACK_NAME_MAX,
  clampSlackSettings,
  cleanSlackAccess,
  defaultSlackSettings,
  isSlackChannelId,
  oneAnswerer,
  slackDayStart,
  type SlackAccess,
  type SlackBot,
  type SlackBotInput,
  type SlackBotSettings,
  type SlackChannel,
  type SlackState
} from '../../shared/slack'
import type { Secrets } from '../secrets'
import type { ToolDef } from '../gateway'
import { realSlackApi, type SlackApi } from './api'
import { SlackSocket, type SocketFactory, type SocketStatus } from './socket'
import { SlackStore, type BotRow } from './store'
import { SlackArrivals, type SlackInbound } from './inbound'
import { SlackAgentTools, type SlackRuntime, type SlackToolCtx, type SlackToolOutcome } from './agent'
import { fold, slackTools } from './tools'

export { SLACK_BOT, SLACK_TOOL_NAMES, slackChatKey, slackLineOf } from './tools'
export type { SlackToolOutcome, SlackToolCtx } from './agent'
export type { SlackInbound } from './inbound'
export type { SlackApi } from './api'
export type { SocketFactory, SocketLike } from './socket'

const CHANGED_EVERY_MS = 200
const secretKey = (id: string): string => `slack:${id}:tokens`
const hashToken = (t: string): string => createHash('sha256').update(t).digest('hex')

const gone = (): UserError => new UserError(L('core.slack.index.botNoLongerExists'))
const noTokens = (): string => L('core.slack.index.couldNotOpenTokens')

function field(v: unknown, label: string, max: number, required: boolean): string {
  if (v !== undefined && typeof v !== 'string') throw new UserError(L('core.slack.index.fieldMustBeText', { label }))
  const t = (v ?? '').trim()
  if (required && !t) throw new UserError(L('core.slack.index.writeField', { label: label.toLowerCase() }))
  if (t.length > max) throw new UserError(L('core.slack.index.fieldTooLong', { label, max }))
  return t
}

interface StoredTokens {
  botToken?: string
  appToken?: string
}

export interface SlackDeps {
  dir: string
  secrets?: Pick<Secrets, 'get' | 'set' | 'getJson' | 'setJson'>
  api?: SlackApi
  socketFactory?: SocketFactory
  agents(): { id: string; name: string; archived?: boolean }[]
  changed(): void
  wake(agentId: string, inbound: SlackInbound): void
  log?(text: string): void
  debounceMs?: number
  maxWaitMs?: number
}

export class Slack {
  private db?: SlackStore
  private runtimes = new Map<string, SlackRuntime>()
  private removing = new Set<string>()
  private notify?: NodeJS.Timeout
  private closed = false
  private api: SlackApi
  private arrivals: SlackArrivals
  private agent: SlackAgentTools

  constructor(private deps: SlackDeps) {
    this.api = deps.api ?? realSlackApi()
    this.arrivals = new SlackArrivals({
      store: () => this.store,
      api: this.api,
      botToken: (id) => this.runtimes.get(id)?.botToken,
      live: (id) => !this.closed && this.runtimes.has(id) && !this.removing.has(id),
      agents: () => this.deps.agents(),
      wake: (agentId, inbound) => this.deps.wake(agentId, inbound),
      changed: () => this.changed(),
      fail: (e) => this.fail(e),
      ...(deps.debounceMs !== undefined ? { debounceMs: deps.debounceMs } : {}),
      ...(deps.maxWaitMs !== undefined ? { maxWaitMs: deps.maxWaitMs } : {})
    })
    this.agent = new SlackAgentTools({
      store: () => this.store,
      api: this.api,
      rt: (id) => this.rt(id),
      view: (b, since) => this.view(b, since),
      stub: (id) => this.stub(id),
      changed: () => this.changed(),
      fail: (e) => this.fail(e)
    })
  }

  private get store(): SlackStore {
    if (this.closed) throw new UserError(L('core.slack.index.slackIsOff'))
    return (this.db ??= new SlackStore(this.deps.dir))
  }

  private rt(id: string): SlackRuntime {
    let r = this.runtimes.get(id)
    if (!r) {
      r = { view: { status: 'disconnected' }, tail: Promise.resolve() }
      this.runtimes.set(id, r)
    }
    return r
  }

  private fail(e: unknown): void {
    console.error('[slack]', e instanceof Error ? e.message : e)
  }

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

  private need(id: unknown): BotRow {
    const b = typeof id === 'string' && !this.removing.has(id) ? this.store.bot(id) : undefined
    if (!b) throw gone()
    return b
  }

  private stub(id: string): SlackChannel {
    return { id, name: id, kind: id.startsWith('D') ? 'dm' : id.startsWith('G') ? 'private' : 'channel' }
  }

  // ---------- lifecycle ----------

  async start(): Promise<void> {
    this.closed = false
    let rows: BotRow[] = []
    try {
      rows = this.store.bots()
    } catch (e) {
      this.fail(e)
      return
    }
    for (const b of rows) {
      try {
        await this.openAndConnect(b)
      } catch (e) {
        this.fail(e)
      }
    }
  }

  stop(): void {
    this.closed = true
    if (this.notify) clearTimeout(this.notify)
    this.notify = undefined
    this.arrivals.clear()
    for (const r of this.runtimes.values()) r.socket?.stop()
    this.runtimes.clear()
    this.db?.close()
    this.db = undefined
  }

  private async openAndConnect(b: BotRow): Promise<void> {
    const r = this.rt(b.id)
    r.socket?.stop()
    r.socket = undefined
    let tokens: StoredTokens | undefined
    try {
      tokens = await this.deps.secrets?.getJson<StoredTokens>(secretKey(b.id))
    } catch (e) {
      this.fail(e)
    }
    if (!tokens?.botToken || !tokens?.appToken) {
      r.view = { status: 'disconnected', error: noTokens() }
      this.changed()
      return
    }
    r.botToken = tokens.botToken
    r.appToken = tokens.appToken
    this.startSocket(b.id, tokens.appToken)
    void this.syncChannels(b.id, tokens.botToken).catch(() => undefined)
  }

  private startSocket(botId: string, appToken: string): void {
    const r = this.rt(botId)
    r.socket?.stop()
    const socket = new SlackSocket(
      {
        status: (s: SocketStatus) => {
          const cur = this.runtimes.get(botId)
          if (!cur || cur.socket !== socket) return
          cur.view = s
          this.changed()
        },
        event: (payload) => {
          void this.arrivals.handlePayload(botId, payload)
        },
        log: (text) => this.deps.log?.(text)
      },
      {
        api: this.api,
        appToken,
        ...(this.deps.socketFactory ? { socketFactory: this.deps.socketFactory } : {})
      }
    )
    r.socket = socket
    r.view = { status: 'connecting' }
    this.changed()
    socket.start()
  }

  private async syncChannels(botId: string, botToken: string): Promise<void> {
    if (this.closed || !this.runtimes.has(botId) || this.removing.has(botId)) return
    const list = await this.api.listChannels(botToken)
    if (this.closed || !this.runtimes.has(botId) || this.removing.has(botId)) return
    const store = this.store
    for (const ch of list) store.upsertChannel(botId, ch)
    this.changed()
  }

  // ---------- state ----------

  private view(b: BotRow, since: number): SlackBot {
    const access = this.store.access(b.id)
    const named = new Set(access.map((a) => a.channel).filter((c) => c !== ALL_DMS))
    const channels = [...named].map((id) => this.store.channel(b.id, id) ?? this.stub(id))
    const r = this.rt(b.id)
    return {
      id: b.id,
      name: b.name,
      description: b.description,
      ...(b.teamId ? { teamId: b.teamId } : {}),
      ...(b.teamName ? { teamName: b.teamName } : {}),
      ...(b.botUserId ? { botUserId: b.botUserId } : {}),
      ...(b.botName ? { botName: b.botName } : {}),
      status: r.view.status,
      ...(r.view.error ? { error: r.view.error } : {}),
      settings: b.settings,
      access,
      channels,
      sentToday: this.store.eventsSince(b.id, 'sent', since),
      createdAt: b.createdAt
    }
  }

  private botView(id: string): SlackBot {
    return this.view(this.need(id), slackDayStart(Date.now()))
  }

  state(): SlackState {
    const since = slackDayStart(Date.now())
    return { bots: this.store.bots().map((b) => this.view(b, since)) }
  }

  // ---------- management ----------

  private checkTokenFormats(botToken: string, appToken: string): void {
    if (!botToken.startsWith('xoxb-')) throw new UserError(L('core.slack.index.botTokenPrefix'))
    if (!appToken.startsWith('xapp-')) throw new UserError(L('core.slack.index.appTokenPrefix'))
  }

  async add(input: SlackBotInput): Promise<SlackBot> {
    if (!input || typeof input !== 'object') throw new UserError(L('core.slack.index.detailsMissing'))
    if (!this.deps.secrets) throw new UserError(L('core.slack.index.secretsUnavailable'))
    const name = field(input.name, L('core.slack.index.name'), SLACK_NAME_MAX, true)
    const description = field(input.description, L('core.slack.index.description'), SLACK_DESCRIPTION_MAX, false)
    const botToken = field(input.botToken, 'Bot Token', 500, true)
    const appToken = field(input.appToken, 'App-Level Token', 500, true)
    this.checkTokenFormats(botToken, appToken)

    const appHash = hashToken(appToken)
    if (this.store.bots().some((b) => b.appHash === appHash)) throw new UserError(L('core.slack.index.duplicateAppToken'))

    // Validate both tokens against Slack before persisting anything.
    const auth = await this.api.authTest(botToken)
    await this.api.openSocket(appToken)

    const row: BotRow = {
      id: randomUUID(),
      name,
      description,
      teamId: auth.teamId,
      teamName: auth.teamName,
      botUserId: auth.botUserId,
      botName: auth.botName,
      appHash,
      settings: defaultSlackSettings(),
      createdAt: Date.now()
    }
    await this.deps.secrets.setJson(secretKey(row.id), { botToken, appToken })
    try {
      this.store.addBot(row)
    } catch (e) {
      await this.deps.secrets.set(secretKey(row.id), undefined).catch(() => undefined)
      throw e
    }
    const r = this.rt(row.id)
    r.botToken = botToken
    r.appToken = appToken
    this.startSocket(row.id, appToken)
    void this.syncChannels(row.id, botToken).catch(() => undefined)
    return this.botView(row.id)
  }

  update(id: string, patch: { name?: string; description?: string; settings?: Partial<SlackBotSettings> }): SlackBot {
    const b = this.need(id)
    const p = patch ?? {}
    const name = p.name === undefined ? undefined : field(p.name, L('core.slack.index.name'), SLACK_NAME_MAX, true)
    const description = p.description === undefined ? undefined : field(p.description, L('core.slack.index.description'), SLACK_DESCRIPTION_MAX, false)
    const settings = p.settings && typeof p.settings === 'object' ? clampSlackSettings({ ...b.settings, ...p.settings }) : undefined
    this.store.updateBot(id, { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), ...(settings ? { settings } : {}) })
    this.changed()
    return this.botView(id)
  }

  async replaceTokens(id: string, input: { botToken?: unknown; appToken?: unknown }): Promise<SlackBot> {
    const b = this.need(id)
    if (!this.deps.secrets) throw new UserError(L('core.slack.index.secretsUnavailable'))
    const o = input && typeof input === 'object' ? input : {}
    const nextBot = field(o.botToken, 'Bot Token', 500, false)
    const nextApp = field(o.appToken, 'App-Level Token', 500, false)
    if (!nextBot && !nextApp) throw new UserError(L('core.slack.index.writeNewToken'))
    const old = await this.deps.secrets.getJson<StoredTokens>(secretKey(id)).catch(() => undefined)
    const botToken = nextBot || old?.botToken || ''
    const appToken = nextApp || old?.appToken || ''
    if (!botToken || !appToken) throw new UserError(noTokens())
    this.checkTokenFormats(botToken, appToken)

    const appHash = hashToken(appToken)
    if (this.store.bots().some((x) => x.id !== id && x.appHash === appHash)) throw new UserError(L('core.slack.index.duplicateAppToken'))

    const auth = await this.api.authTest(botToken)
    await this.api.openSocket(appToken)
    if (!this.store.bot(id) || this.removing.has(id)) throw gone()

    await this.deps.secrets.setJson(secretKey(id), { botToken, appToken })
    this.store.updateBot(id, { teamId: auth.teamId, teamName: auth.teamName, botUserId: auth.botUserId, botName: auth.botName, appHash })
    const r = this.rt(id)
    r.botToken = botToken
    r.appToken = appToken
    this.startSocket(id, appToken)
    void this.syncChannels(id, botToken).catch(() => undefined)
    return this.botView(id)
  }

  async remove(id: string): Promise<void> {
    this.need(id)
    this.removing.add(id)
    try {
      const r = this.runtimes.get(id)
      this.runtimes.delete(id)
      r?.socket?.stop()
      this.arrivals.wakes.drop((p) => p.botId === id)
      this.arrivals.wakes.forget(id)
      await this.deps.secrets?.set(secretKey(id), undefined).catch((e: unknown) => this.fail(e))
      this.store.removeBot(id)
      this.changed()
    } finally {
      this.removing.delete(id)
    }
  }

  async connect(id: string): Promise<void> {
    const b = this.need(id)
    await this.openAndConnect(b)
  }

  disconnect(id: string): void {
    this.need(id)
    const r = this.rt(id)
    r.socket?.stop()
    r.socket = undefined
    r.view = { status: 'disconnected' }
    this.arrivals.wakes.drop((p) => p.botId === id)
    this.changed()
  }

  async channels(id: string, q?: string): Promise<SlackChannel[]> {
    const b = this.need(id)
    const r = this.rt(id)
    // Refresh from Slack when connected (or when we have a botToken) so newly invited channels show up.
    if (r.botToken && !q) {
      await this.syncChannels(b.id, r.botToken).catch(() => undefined)
    }
    const query = typeof q === 'string' ? fold(q.replace(/^#/, '')) : ''
    return this.store
      .channels(b.id)
      .filter((c) => !query || fold(c.name).includes(query) || fold(c.id).includes(query))
      .slice(0, 300)
  }

  setAccess(id: string, access: SlackAccess[]): SlackBot {
    const b = this.need(id)
    if (!Array.isArray(access)) throw new UserError(L('core.slack.index.permissionsMissing'))
    const agents = this.deps.agents().filter((a) => !a.archived)
    const ids = new Set(agents.map((a) => a.id))
    const before = this.store.access(b.id)
    const clean = cleanSlackAccess(access, ids)
    const { rows, clashes } = oneAnswerer(clean, before)
    const clash = clashes.find((c) => !before.some((x) => x.agentId === c.agentId && x.channel === c.channel && x.level === 'reply'))
    if (clash) {
      const name = agents.find((a) => a.id === clash.holder)?.name ?? '?'
      if (clash.channel === ALL_DMS) throw new UserError(L('core.slack.index.agentAlreadyAnswersAllDms', { name }))
      const ch = (this.store.channel(b.id, clash.channel) ?? this.stub(clash.channel)).name
      throw new UserError(L('core.slack.index.agentAlreadyAnswersChannel', { name, channel: ch }))
    }
    // Ensure manually entered channel IDs exist in the channels table so the UI shows them immediately.
    for (const r of rows) {
      if (r.channel !== ALL_DMS && isSlackChannelId(r.channel) && !this.store.channel(b.id, r.channel)) {
        this.store.upsertChannel(b.id, this.stub(r.channel))
      }
    }
    this.store.setAccess(b.id, rows)
    this.changed()
    return this.botView(id)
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

  // ---------- for the runner ----------

  has(agentId: string): boolean {
    try {
      return !this.closed && this.store.hasAgent(agentId)
    } catch {
      return false
    }
  }

  tools(): ToolDef[] {
    return slackTools()
  }

  call(agent: { id: string; name: string }, name: string, args: Record<string, unknown>, ctx?: SlackToolCtx): Promise<SlackToolOutcome> {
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
