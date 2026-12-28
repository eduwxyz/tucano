// What agents do with Slack bots: listing open bots/channels, reading channel or thread history,
// sending messages as the bot and reacting with emoji. Every write is judged against per-channel
// access, daily limits and the runner's outside-content guard (hold), creating a standard Tucano
// approval card whenever required.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import {
  ALL_DMS,
  SLACK_REACTIONS_PER_DAY,
  accessFor,
  isDmChannel,
  judgeSlackSend,
  slackDayStart,
  type SlackBot,
  type SlackChannel,
  type SlackMessage
} from '../../shared/slack'
import { normalizeSlackEmoji, type SlackApi } from './api'
import type { SlackSocket, SocketStatus } from './socket'
import type { BotRow, SlackStore } from './store'
import {
  SLACK_READ_DEFAULT,
  SLACK_READ_MAX,
  SlackOutsideError,
  neverSends,
  pickSlack,
  slackChatKey,
  slackLinesOf,
  slackRefusalText,
  snippet,
  str
} from './tools'

export interface SlackToolOutcome {
  text: string
  isError?: boolean
  outside?: boolean
  seen?: string[]
  step: { label: string; detail: string }
  approval?: { args: Record<string, unknown>; why: string; detail: string }
}

export type SlackHold = 'auto' | 'ask' | 'off'

export interface SlackToolCtx {
  hold?(botId: string, channelId: string): SlackHold
}

export interface SlackRuntime {
  botToken?: string
  appToken?: string
  socket?: SlackSocket
  view: SocketStatus
  tail: Promise<unknown> // sends per bot go one at a time
}

export interface SlackAgentHost {
  store(): SlackStore
  api: SlackApi
  rt(id: string): SlackRuntime
  view(b: BotRow, since: number): SlackBot
  stub(id: string): SlackChannel
  changed(): void
  fail(e: unknown): void
}

interface Scope {
  chat?: string
}

const generic = (): string => L('core.slack.agent.somethingWentWrong')
const notConnected = (): UserError => new UserError(L('core.slack.agent.botNotConnected'))

export class SlackAgentTools {
  constructor(private h: SlackAgentHost) {}

  private agentBots(agentId: string): BotRow[] {
    return this.h.store().bots().filter((b) => this.h.store().access(b.id).some((a) => a.agentId === agentId))
  }

  private usable(b: BotRow, agentId: string): SlackChannel[] {
    const rows = this.h.store().access(b.id).filter((a) => a.agentId === agentId)
    const hasAllDms = rows.some((a) => a.channel === ALL_DMS)
    const out = new Map<string, SlackChannel>()
    for (const r of rows) {
      if (r.channel === ALL_DMS) continue
      out.set(r.channel, this.h.store().channel(b.id, r.channel) ?? this.h.stub(r.channel))
    }
    if (hasAllDms) {
      for (const ch of this.h.store().channels(b.id)) if (isDmChannel(ch.id) && !out.has(ch.id)) out.set(ch.id, ch)
    }
    return [...out.values()]
  }

  private pickBot(agentId: string, query: string): BotRow {
    const mine = this.agentBots(agentId)
    if (!query && mine.length === 1) return mine[0]!
    if (!query) throw new UserError(L('core.slack.agent.sayWhichBot'))
    return pickSlack(mine, query, 'bot')
  }

  private judge(b: BotRow, agentId: string, channelId: string, text: string) {
    const since = slackDayStart(Date.now())
    const fresh = this.h.store().bot(b.id) ?? b
    return judgeSlackSend({
      settings: fresh.settings,
      access: accessFor(this.h.store().access(b.id), agentId, channelId),
      sentToday: this.h.store().eventsSince(b.id, 'sent', since),
      text
    })
  }

  async call(agent: { id: string; name: string }, name: string, args: Record<string, unknown>, ctx?: SlackToolCtx): Promise<SlackToolOutcome> {
    const labels: Record<string, string> = {
      slack_channels: L('core.slack.agent.stepChannels'),
      slack_read: L('core.slack.agent.stepRead'),
      slack_send: L('core.slack.agent.stepSend'),
      slack_react: L('core.slack.agent.stepReact')
    }
    const label = labels[name] ?? L('core.slack.agent.stepChannels')
    const a = args && typeof args === 'object' ? args : {}
    const scope: Scope = {}
    const from = (out: SlackToolOutcome): SlackToolOutcome => (scope.chat && !out.seen ? { ...out, outside: true, seen: [scope.chat] } : out)
    try {
      if (name === 'slack_channels') return this.listTool(agent.id, label)
      if (name === 'slack_read') return from(await this.readTool(agent.id, a, label, scope))
      if (name === 'slack_send') return from(await this.sendTool(agent.id, a, label, ctx, scope))
      if (name === 'slack_react') return from(await this.reactTool(agent.id, a, label, ctx, scope))
      return { text: L('core.slack.agent.unknownTool'), isError: true, step: { label, detail: name } }
    } catch (e) {
      if (!(e instanceof UserError)) this.h.fail(e)
      const out: SlackToolOutcome = { text: e instanceof UserError ? e.message : generic(), isError: true, step: { label, detail: str(a['channel']) || str(a['bot']) || name } }
      return e instanceof SlackOutsideError ? { ...out, outside: true } : from(out)
    }
  }

  private listTool(agentId: string, label: string): SlackToolOutcome {
    const since = slackDayStart(Date.now())
    const lines: string[] = []
    const seen: string[] = []
    for (const b of this.agentBots(agentId)) {
      const v = this.h.view(b, since)
      const state = v.status === 'connected' ? L('core.slack.agent.connected') : v.status === 'connecting' ? L('core.slack.agent.connecting') : L('core.slack.agent.disconnected')
      lines.push(L('core.slack.agent.botHeader', { name: b.name, id: b.id, state, hasDescription: !!b.description, description: b.description }))
      lines.push(L('core.slack.agent.botQuota', { sentToday: v.sentToday, dailyLimit: b.settings.dailyLimit, left: Math.max(0, b.settings.dailyLimit - v.sentToday) }))
      const access = this.h.store().access(b.id)
      const allDms = access.some((x) => x.agentId === agentId && x.channel === ALL_DMS)
      if (allDms) lines.push(L('core.slack.agent.allDmsOpen'))
      const channels = this.usable(b, agentId).slice(0, 50)
      for (const ch of channels) {
        seen.push(slackChatKey(b.id, ch.id))
        const row = accessFor(access, agentId, ch.id)
        const level = row?.level === 'reply' ? L('core.slack.agent.canReply') : L('core.slack.agent.readOnly')
        const prefix = ch.kind === 'dm' ? 'DM' : ch.kind === 'mpim' ? 'Group DM' : '#'
        const shown = prefix === '#' ? `#${ch.name}` : `${prefix} ${ch.name}`
        lines.push(`- ${shown} (id ${ch.id}) · ${level}`)
      }
      if (!channels.length && !allDms) lines.push(L('core.slack.agent.noChannelOpenYet'))
    }
    return {
      text: lines.length ? lines.join('\n') : L('core.slack.agent.noBotOpen'),
      ...(seen.length ? { outside: true, seen } : {}),
      step: { label, detail: '' }
    }
  }

  private async fetchAndStore(b: BotRow, channelId: string, threadTs: string | undefined, count: number): Promise<SlackMessage[]> {
    const r = this.h.rt(b.id)
    if (!r.botToken) return []
    const raw = threadTs
      ? await this.h.api.replies(r.botToken, channelId, threadTs, count).catch(() => [])
      : await this.h.api.history(r.botToken, channelId, count).catch(() => [])
    const store = this.h.store()
    const out: SlackMessage[] = []
    for (const m of raw) {
      const fromBot = !!m.botId || (!!b.botUserId && m.userId === b.botUserId)
      let userName: string | undefined = fromBot ? (b.botName || b.name) : undefined
      if (m.userId && !fromBot) {
        const cached = store.user(b.id, m.userId)
        if (cached) userName = cached.name
        else {
          const info = await this.h.api.userInfo(r.botToken, m.userId).catch(() => undefined)
          if (info) {
            store.upsertUser(b.id, info)
            userName = info.name
          }
        }
      }
      const msg: SlackMessage = {
        ts: m.ts,
        channel: channelId,
        ...(m.threadTs ? { threadTs: m.threadTs } : threadTs ? { threadTs } : {}),
        fromBot,
        ...(m.userId ? { userId: m.userId } : {}),
        ...(userName ? { userName } : {}),
        text: m.text,
        at: m.at
      }
      store.addMessage(b.id, msg)
      out.push(msg)
    }
    return out
  }

  private async readTool(agentId: string, args: Record<string, unknown>, label: string, scope: Scope): Promise<SlackToolOutcome> {
    const b = this.pickBot(agentId, str(args['bot']))
    const q = str(args['channel'])
    if (!q) throw new UserError(L('core.slack.agent.sayWhichChannelToRead'))
    const ch = pickSlack(this.usable(b, agentId), q, 'channel')
    scope.chat = slackChatKey(b.id, ch.id)
    const threadTs = str(args['thread_ts']) || undefined
    const asked = Number(args['count'])
    const count = Number.isFinite(asked) && asked >= 1 ? Math.min(SLACK_READ_MAX, Math.floor(asked)) : SLACK_READ_DEFAULT
    const store = this.h.store()
    let messages = threadTs ? store.threadMessages(b.id, ch.id, threadTs, count) : store.messages(b.id, ch.id, count)
    // If local history is empty (or thread was not hydrated yet), fetch live from Slack API.
    if (messages.length === 0 || (threadTs && messages.length < 2)) {
      const live = await this.fetchAndStore(b, ch.id, threadTs, count)
      if (live.length > messages.length) messages = threadTs ? store.threadMessages(b.id, ch.id, threadTs, count) : store.messages(b.id, ch.id, count)
    }
    const text = messages.length ? slackLinesOf(messages) : L('core.slack.agent.noMessagesInChannel')
    const detail = `${b.name} · ${ch.kind === 'dm' ? ch.name : `#${ch.name}`}${threadTs ? ` (thread ${threadTs})` : ''}`
    return { text, outside: true, seen: [scope.chat], step: { label, detail } }
  }

  private deliverSend(b: BotRow, agentId: string, ch: SlackChannel, text: string, threadTs: string | undefined, approved: boolean): Promise<string> {
    const r = this.h.rt(b.id)
    const run = r.tail.then(async () => {
      const fresh = this.h.store().bot(b.id)
      if (!fresh) throw new UserError(L('core.slack.agent.botNoLongerExists'))
      const v = this.judge(fresh, agentId, ch.id, text)
      if (!v.ok) throw new UserError(slackRefusalText(v.why, { channel: ch.name, bot: fresh.name, daily: fresh.settings.dailyLimit }))
      if (v.ask && !approved) throw new UserError(L('core.slack.agent.nowNeedsApproval', { channel: ch.name }))
      if (!r.botToken || r.view.status !== 'connected') throw notConnected()
      const sent = await this.h.api.postMessage(r.botToken, ch.id, text, threadTs)
      const now = Date.now()
      const ts = sent.ts || `${Math.floor(now / 1000)}.000000`
      this.h.store().upsertChannel(b.id, { id: ch.id, name: ch.name, kind: ch.kind, lastAt: now })
      this.h.store().addMessage(b.id, {
        ts,
        channel: ch.id,
        ...(threadTs ? { threadTs } : {}),
        fromBot: true,
        ...(fresh.botUserId ? { userId: fresh.botUserId } : {}),
        userName: fresh.botName || fresh.name,
        text,
        at: now,
        agentId
      })
      this.h.store().recordEvent(b.id, 'sent', now)
      this.h.changed()
      const left = Math.max(0, fresh.settings.dailyLimit - this.h.store().eventsSince(b.id, 'sent', slackDayStart(now)))
      return L('core.slack.agent.sentToChannel', { channel: ch.kind === 'dm' ? ch.name : `#${ch.name}`, bot: fresh.name, ts, left })
    })
    r.tail = run.catch(() => undefined)
    return run
  }

  private async sendTool(agentId: string, args: Record<string, unknown>, label: string, ctx: SlackToolCtx | undefined, scope: Scope): Promise<SlackToolOutcome> {
    const b = this.pickBot(agentId, str(args['bot']))
    const q = str(args['channel'])
    if (!q) throw new UserError(L('core.slack.agent.sayWhichChannelToSend'))
    const ch = pickSlack(this.usable(b, agentId), q, 'channel', true)
    scope.chat = slackChatKey(b.id, ch.id)
    const text = typeof args['text'] === 'string' ? args['text'] : ''
    const threadTs = str(args['thread_ts']) || undefined
    const shownChannel = ch.kind === 'dm' ? ch.name : `#${ch.name}`
    const step = { label, detail: `${b.name} · ${shownChannel}` }
    const v = this.judge(b, agentId, ch.id, text)
    if (!v.ok) return { text: slackRefusalText(v.why, { channel: shownChannel, bot: b.name, daily: b.settings.dailyLimit }), isError: true, step }
    const held = ctx?.hold?.(b.id, ch.id) ?? 'auto'
    if (held === 'off') return { text: neverSends(), isError: true, step }
    if (v.ask || held === 'ask') {
      const own = this.h.store().access(b.id).some((x) => x.agentId === agentId && x.channel === ch.id)
      const parent = threadTs ? this.h.store().message(b.id, ch.id, threadTs) : undefined
      return {
        text: L('core.slack.agent.waitsForApproval'),
        step,
        approval: {
          args: {
            bot_id: b.id,
            bot: b.name,
            channel_id: ch.id,
            channel: shownChannel,
            text,
            ...(own ? {} : { all_dms: true }),
            ...(threadTs ? { thread_ts: threadTs, ...(parent ? { thread_text: snippet(parent.text, 120) } : {}) } : {})
          },
          why: L('core.slack.agent.sendWhy', { channel: shownChannel, bot: b.name }),
          detail: snippet(text, 120)
        }
      }
    }
    return { text: await this.deliverSend(b, agentId, ch, text, threadTs, false), step }
  }

  private deliverReact(b: BotRow, agentId: string, ch: SlackChannel, ts: string, emoji: string, approved: boolean): Promise<string> {
    const r = this.h.rt(b.id)
    const run = r.tail.then(async () => {
      const fresh = this.h.store().bot(b.id)
      if (!fresh) throw new UserError(L('core.slack.agent.botNoLongerExists'))
      const row = accessFor(this.h.store().access(b.id), agentId, ch.id)
      if (!row) throw new UserError(slackRefusalText('no_access', { channel: ch.name, bot: fresh.name, daily: fresh.settings.dailyLimit }))
      if (row.level !== 'reply') throw new UserError(slackRefusalText('read_only', { channel: ch.name, bot: fresh.name, daily: fresh.settings.dailyLimit }))
      if (row.send !== 'auto' && !approved) throw new UserError(L('core.slack.agent.nowNeedsApproval', { channel: ch.name }))
      const since = slackDayStart(Date.now())
      if (this.h.store().eventsSince(b.id, 'react', since) >= SLACK_REACTIONS_PER_DAY) throw new UserError(L('core.slack.agent.reactionLimitReached', { max: SLACK_REACTIONS_PER_DAY }))
      if (!r.botToken || r.view.status !== 'connected') throw notConnected()
      const clean = normalizeSlackEmoji(emoji)
      if (!clean) throw new UserError(L('core.slack.agent.sayWhichEmoji'))
      await this.h.api.addReaction(r.botToken, ch.id, ts, clean)
      this.h.store().recordEvent(b.id, 'react', Date.now())
      return L('core.slack.agent.reactedInChannel', { emoji: clean, channel: ch.kind === 'dm' ? ch.name : `#${ch.name}` })
    })
    r.tail = run.catch(() => undefined)
    return run
  }

  private async reactTool(agentId: string, args: Record<string, unknown>, label: string, ctx: SlackToolCtx | undefined, scope: Scope): Promise<SlackToolOutcome> {
    const b = this.pickBot(agentId, str(args['bot']))
    const q = str(args['channel'])
    const ts = str(args['message_ts'])
    const emoji = normalizeSlackEmoji(str(args['emoji']))
    if (!q) throw new UserError(L('core.slack.agent.sayWhichChannelToReact'))
    if (!ts) throw new UserError(L('core.slack.agent.sayWhichMessageTs'))
    if (!emoji) throw new UserError(L('core.slack.agent.sayWhichEmoji'))
    const ch = pickSlack(this.usable(b, agentId), q, 'channel', true)
    scope.chat = slackChatKey(b.id, ch.id)
    const shownChannel = ch.kind === 'dm' ? ch.name : `#${ch.name}`
    const step = { label, detail: `${b.name} · ${shownChannel}` }
    const row = accessFor(this.h.store().access(b.id), agentId, ch.id)
    if (!row) return { text: slackRefusalText('no_access', { channel: shownChannel, bot: b.name, daily: b.settings.dailyLimit }), isError: true, step }
    if (row.level !== 'reply') return { text: slackRefusalText('read_only', { channel: shownChannel, bot: b.name, daily: b.settings.dailyLimit }), isError: true, step }
    const held = ctx?.hold?.(b.id, ch.id) ?? 'auto'
    if (held === 'off') return { text: neverSends(), isError: true, step }
    if (row.send !== 'auto' || held === 'ask') {
      const target = this.h.store().message(b.id, ch.id, ts)
      return {
        text: L('core.slack.agent.waitsForApproval'),
        step,
        approval: {
          args: {
            bot_id: b.id,
            bot: b.name,
            channel_id: ch.id,
            channel: shownChannel,
            message_ts: ts,
            emoji,
            ...(target ? { message_text: snippet(target.text, 120) } : {})
          },
          why: L('core.slack.agent.reactWhy', { emoji, channel: shownChannel, bot: b.name }),
          detail: `:${emoji}:`
        }
      }
    }
    return { text: await this.deliverReact(b, agentId, ch, ts, emoji, false), step }
  }

  async approved(agentId: string, args: Record<string, unknown>, tool?: string): Promise<{ ok: boolean; text: string }> {
    try {
      const b = this.h.store().bot(str(args['bot_id']))
      if (!b) return { ok: false, text: L('core.slack.agent.botNoLongerExists') }
      const channelId = str(args['channel_id'])
      if (!channelId) return { ok: false, text: generic() }
      const ch = this.h.store().channel(b.id, channelId) ?? { ...this.h.stub(channelId), name: str(args['channel']).replace(/^#/, '') || channelId }
      if (tool === 'slack_react') {
        const ts = str(args['message_ts'])
        const emoji = str(args['emoji'])
        return { ok: true, text: await this.deliverReact(b, agentId, ch, ts, emoji, true) }
      }
      const text = typeof args['text'] === 'string' ? args['text'] : ''
      const threadTs = str(args['thread_ts']) || undefined
      const v = this.judge(b, agentId, channelId, text)
      if (!v.ok) return { ok: false, text: slackRefusalText(v.why, { channel: ch.name, bot: b.name, daily: b.settings.dailyLimit }) }
      return { ok: true, text: await this.deliverSend(b, agentId, ch, text, threadTs, true) }
    } catch (e) {
      if (!(e instanceof UserError)) this.h.fail(e)
      return { ok: false, text: e instanceof UserError ? e.message : generic() }
    }
  }

  always(agentId: string, args: Record<string, unknown>): void {
    try {
      const b = this.h.store().bot(str(args['bot_id']))
      const channelId = str(args['channel_id'])
      const access = b ? this.h.store().access(b.id) : []
      if (!b || !channelId || accessFor(access, agentId, channelId)?.level !== 'reply') return
      const mine = access.filter((a) => a.agentId === agentId)
      const row = mine.find((a) => a.channel === channelId) ?? (isDmChannel(channelId) ? mine.find((a) => a.channel === ALL_DMS) : undefined)
      if (!row || row.level !== 'reply') return
      this.h.store().setSend(b.id, agentId, row.channel, 'auto')
      this.h.changed()
    } catch (e) {
      this.h.fail(e)
    }
  }

  what(args: Record<string, unknown>, tool?: string): string {
    const channel = str(args['channel']) || str(args['channel_id'])
    const bot = str(args['bot']) || str(args['bot_id'])
    if (tool === 'slack_react') {
      const emoji = str(args['emoji'])
      return L('core.slack.agent.whatReact', { emoji, channel, bot })
    }
    const text = typeof args['text'] === 'string' ? args['text'].trim() : ''
    const shown = text.length > 80 ? `${text.slice(0, 80)}…` : text
    return L('core.slack.agent.whatSend', { shown, channel, bot })
  }
}
