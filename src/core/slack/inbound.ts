// Inbound Slack events from Socket Mode: deduplicates message + app_mention pairs and reconnect
// replays, filters bot messages and non-conversational subtypes, enforces per-bot user allowlists
// and channel mention gating, hydrates thread history via conversations.replies, debounces bursts,
// and wakes the assigned agent.
import { accessFor, answererOf, isDmChannel, isGroupChannel, type SlackAccess, type SlackChannel, type SlackMessage } from '../../shared/slack'
import { slackTsToMs, type SlackApi } from './api'
import type { BotRow, SlackStore } from './store'
import { callsAgent } from './tools'

const WAKE_DEBOUNCE_MS = 3_000
const WAKE_MAX_WAIT_MS = 15_000
const WAKE_MAX_MESSAGES = 50
const WAKE_MAX_PER_HOUR = 30
const WAKE_WINDOW_MS = 3_600_000
export const SLACK_WAKE_MAX_AGE_MS = 10 * 60_000
const STORED_TEXT_MAX = 8_000
const CONTEXT_LIMIT = 20
const DEDUP_MAX = 2_000
const DEDUP_TTL_MS = 10 * 60_000

// Allowlist of conversational Slack message subtypes (matches Hermes's SlackAdapter):
// joins/leaves/topic/pin/etc. are dropped so housekeeping events never wake agents.
const ALLOWED_SUBTYPES = new Set(['', 'file_share', 'thread_broadcast', 'me_message'])

export interface SlackPending {
  botId: string
  channel: string
  threadTs?: string
  agentId: string
  messages: SlackMessage[]
  firstAt: number
  timer: NodeJS.Timeout
}

export interface SlackInbound {
  botId: string
  botName: string
  channel: SlackChannel
  threadTs?: string // present when the wake belongs to a thread (or replyInThread anchors a new thread at the first msg ts)
  replyInThread: boolean
  messages: SlackMessage[] // the triggering burst, oldest first
  recent?: SlackMessage[] // surrounding thread or channel history, oldest first
  send: 'ask' | 'auto'
}

export interface SlackWakeHost {
  deliver(p: SlackPending): void
  fail(e: unknown): void
}

export class SlackWakes {
  private pending = new Map<string, SlackPending>()
  private stamps = new Map<string, number[]>()

  constructor(
    private host: SlackWakeHost,
    private debounceMs = WAKE_DEBOUNCE_MS,
    private maxWaitMs = WAKE_MAX_WAIT_MS
  ) {}

  debounce(botId: string, channel: string, threadTs: string | undefined, agentId: string, msg: SlackMessage): void {
    const key = `${botId}\n${channel}\n${threadTs ?? ''}\n${agentId}`
    const old = this.pending.get(key)
    if (!old && !this.room(botId, channel)) return
    const now = Date.now()
    const firstAt = old?.firstAt ?? now
    if (old) clearTimeout(old.timer)
    const messages = [...(old?.messages ?? []), msg].slice(-WAKE_MAX_MESSAGES)
    const wait = Math.max(0, Math.min(this.debounceMs, firstAt + this.maxWaitMs - now))
    const timer = setTimeout(() => this.fire(key), wait)
    timer.unref()
    this.pending.set(key, { botId, channel, ...(threadTs ? { threadTs } : {}), agentId, messages, firstAt, timer })
    if (old && now - firstAt >= this.maxWaitMs) this.fire(key)
  }

  drop(match: (p: SlackPending) => boolean): void {
    for (const [key, p] of this.pending) {
      if (!match(p)) continue
      clearTimeout(p.timer)
      this.pending.delete(key)
    }
  }

  forgetMessage(botId: string, channel: string, ts: string): void {
    for (const [key, p] of this.pending) {
      if (p.botId !== botId || p.channel !== channel) continue
      const messages = p.messages.filter((m) => m.ts !== ts)
      if (messages.length === p.messages.length) continue
      if (messages.length === 0) {
        clearTimeout(p.timer)
        this.pending.delete(key)
      } else this.pending.set(key, { ...p, messages })
    }
  }

  forget(botId: string): void {
    for (const key of this.stamps.keys()) if (key.startsWith(`${botId}\n`)) this.stamps.delete(key)
  }

  clear(): void {
    for (const p of this.pending.values()) clearTimeout(p.timer)
    this.pending.clear()
    this.stamps.clear()
  }

  private fire(key: string): void {
    const p = this.pending.get(key)
    if (!p) return
    clearTimeout(p.timer)
    this.pending.delete(key)
    try {
      this.host.deliver(p)
    } catch (e) {
      this.host.fail(e)
    }
  }

  private room(botId: string, channel: string): boolean {
    const key = `${botId}\n${channel}`
    const now = Date.now()
    const recent = (this.stamps.get(key) ?? []).filter((t) => now - t < WAKE_WINDOW_MS)
    const full = recent.length >= WAKE_MAX_PER_HOUR
    if (!full) recent.push(now)
    this.stamps.set(key, recent)
    return !full
  }
}

export interface SlackArrivalsHost {
  store(): SlackStore
  api: SlackApi
  botToken(botId: string): string | undefined
  live(botId: string): boolean
  agents(): { id: string; name: string; archived?: boolean }[]
  wake(agentId: string, inbound: SlackInbound): void
  changed(): void
  fail(e: unknown): void
  debounceMs?: number
  maxWaitMs?: number
}

// Extracts attached file labels from a file_share event so the agent knows files were attached.
function fileLabels(event: Record<string, unknown>): string {
  const files = Array.isArray(event['files']) ? (event['files'] as Record<string, unknown>[]) : []
  const names = files
    .map((f) => (typeof f?.['name'] === 'string' && f['name'].trim()) || (typeof f?.['title'] === 'string' && f['title'].trim()) || '')
    .filter(Boolean)
    .slice(0, 10)
  return names.map((n) => `[file: ${n}]`).join(' ')
}

export class SlackArrivals {
  readonly wakes: SlackWakes
  private dedup = new Map<string, number>() // `${botId}\n${channel}\n${ts}` -> seenAt

  constructor(private h: SlackArrivalsHost) {
    this.wakes = new SlackWakes({ deliver: (p) => this.deliver(p), fail: (e) => h.fail(e) }, h.debounceMs, h.maxWaitMs)
  }

  clear(): void {
    this.wakes.clear()
    this.dedup.clear()
  }

  // Entry point from SlackSocket: never throws.
  async handlePayload(botId: string, payload: Record<string, unknown>): Promise<void> {
    try {
      if (!this.h.live(botId)) return
      const event = payload['event']
      if (!event || typeof event !== 'object') return
      await this.handleEvent(botId, event as Record<string, unknown>)
    } catch (e) {
      this.h.fail(e)
    }
  }

  private seenRecently(key: string): boolean {
    const now = Date.now()
    const prev = this.dedup.get(key)
    if (prev !== undefined && now - prev < DEDUP_TTL_MS) return true
    this.dedup.set(key, now)
    if (this.dedup.size > DEDUP_MAX) {
      for (const [k, t] of this.dedup) {
        if (now - t >= DEDUP_TTL_MS || this.dedup.size > DEDUP_MAX) this.dedup.delete(k)
        if (this.dedup.size <= DEDUP_MAX / 2) break
      }
    }
    return false
  }

  private async resolveUser(botId: string, userId: string): Promise<{ name: string; isBot: boolean }> {
    const store = this.h.store()
    const cached = store.user(botId, userId)
    if (cached) return { name: cached.name, isBot: cached.isBot }
    const token = this.h.botToken(botId)
    if (!token) return { name: userId, isBot: false }
    const fetched = await this.h.api.userInfo(token, userId).catch(() => undefined)
    if (!fetched) return { name: userId, isBot: false }
    store.upsertUser(botId, fetched)
    return { name: fetched.name, isBot: fetched.isBot }
  }

  private async humanizeMentions(botId: string, text: string, botUserId?: string): Promise<string> {
    if (!text.includes('<@')) return text
    let out = botUserId ? text.replace(new RegExp(`<@${botUserId}(?:\\|[^>]*)?>`, 'g'), '').trim() : text
    const ids = new Set<string>()
    for (const m of out.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)) if (m[1]) ids.add(m[1])
    for (const uid of ids) {
      const { name } = await this.resolveUser(botId, uid)
      out = out.replace(new RegExp(`<@${uid}(?:\\|[^>]*)?>`, 'g'), () => `@${name}`)
    }
    return out
  }

  private async ensureChannel(botId: string, channelId: string, channelType: string): Promise<SlackChannel> {
    const store = this.h.store()
    const existing = store.channel(botId, channelId)
    if (existing && existing.name !== channelId) return existing
    const token = this.h.botToken(botId)
    if (token) {
      const info = await this.h.api.channelInfo(token, channelId).catch(() => undefined)
      if (info) {
        store.upsertChannel(botId, info)
        return store.channel(botId, channelId) ?? info
      }
    }
    const kind = channelType === 'im' || channelId.startsWith('D') ? 'dm' : channelType === 'mpim' ? 'mpim' : channelType === 'group' || channelId.startsWith('G') ? 'private' : 'channel'
    store.upsertChannel(botId, { id: channelId, name: channelId, kind })
    return store.channel(botId, channelId) ?? { id: channelId, name: channelId, kind }
  }

  private async hydrateThread(botId: string, bot: BotRow, channelId: string, threadTs: string): Promise<void> {
    const token = this.h.botToken(botId)
    if (!token) return
    const store = this.h.store()
    // If we already have multiple messages stored for this thread, no need to fetch again.
    if (store.threadMessages(botId, channelId, threadTs, 3).length >= 2) return
    const raw = await this.h.api.replies(token, channelId, threadTs, CONTEXT_LIMIT).catch(() => [])
    for (const r of raw) {
      if (!r.ts || store.message(botId, channelId, r.ts)) continue
      const fromBot = !!r.botId || (!!bot.botUserId && r.userId === bot.botUserId)
      const user = r.userId && !fromBot ? await this.resolveUser(botId, r.userId) : undefined
      const clean = await this.humanizeMentions(botId, r.text, bot.botUserId)
      store.addMessage(botId, {
        ts: r.ts,
        channel: channelId,
        ...(r.threadTs ? { threadTs: r.threadTs } : { threadTs }),
        fromBot,
        ...(r.userId ? { userId: r.userId } : {}),
        ...(user ? { userName: user.name } : fromBot ? { userName: bot.botName || bot.name } : {}),
        text: clean.slice(0, STORED_TEXT_MAX),
        at: r.at
      })
    }
  }

  private async handleEvent(botId: string, event: Record<string, unknown>): Promise<void> {
    const store = this.h.store()
    const bot = store.bot(botId)
    if (!bot) return

    const type = typeof event['type'] === 'string' ? event['type'] : ''
    if (type !== 'message' && type !== 'app_mention') return

    const channelId = typeof event['channel'] === 'string' ? event['channel'].trim().toUpperCase() : ''
    if (!channelId) return

    const subtype = typeof event['subtype'] === 'string' ? event['subtype'] : ''

    // Message edits and deletions update stored messages without waking agents (avoids unfurl loops).
    if (subtype === 'message_deleted') {
      const deletedTs = typeof event['deleted_ts'] === 'string' ? event['deleted_ts'] : ''
      if (deletedTs && store.readable(botId, channelId) && store.setDeleted(botId, channelId, deletedTs)) {
        this.wakes.forgetMessage(botId, channelId, deletedTs)
        this.h.changed()
      }
      return
    }
    if (subtype === 'message_changed') {
      const inner = event['message'] && typeof event['message'] === 'object' ? (event['message'] as Record<string, unknown>) : undefined
      const editedTs = typeof inner?.['ts'] === 'string' ? inner['ts'] : ''
      const editedText = typeof inner?.['text'] === 'string' ? inner['text'] : ''
      if (editedTs && editedText && store.readable(botId, channelId)) {
        const clean = await this.humanizeMentions(botId, editedText, bot.botUserId)
        if (store.setText(botId, channelId, editedTs, clean.slice(0, STORED_TEXT_MAX), true)) this.h.changed()
      }
      return
    }

    if (!ALLOWED_SUBTYPES.has(subtype)) return

    const ts = typeof event['ts'] === 'string' ? event['ts'] : ''
    if (!ts) return

    // Deduplicate message + app_mention (same ts) and Socket Mode reconnect redeliveries.
    if (this.seenRecently(`${botId}\n${channelId}\n${ts}`)) return

    // Anti-loop: ignore our own messages and other bots' messages.
    const userId = typeof event['user'] === 'string' ? event['user'].trim() : ''
    if (event['bot_id'] || subtype === 'bot_message') return
    if (bot.botUserId && userId === bot.botUserId) return
    if (!userId) return

    const user = await this.resolveUser(botId, userId)
    if (user.isBot) return

    const channelType = typeof event['channel_type'] === 'string' ? event['channel_type'] : ''
    const at = slackTsToMs(ts)
    const ch = await this.ensureChannel(botId, channelId, channelType)
    store.upsertChannel(botId, { id: ch.id, name: ch.name, kind: ch.kind, lastAt: at, inboundAt: at })

    const rawText = typeof event['text'] === 'string' ? event['text'] : ''
    const mentionsBot = type === 'app_mention' || (!!bot.botUserId && rawText.includes(`<@${bot.botUserId}>`))
    const files = fileLabels(event)
    const humanized = await this.humanizeMentions(botId, rawText, bot.botUserId)
    const text = [humanized, files].filter(Boolean).join('\n').trim().slice(0, STORED_TEXT_MAX)
    if (!text) return

    const rawThreadTs = typeof event['thread_ts'] === 'string' && event['thread_ts'] ? event['thread_ts'] : undefined
    const msg: SlackMessage = {
      ts,
      channel: channelId,
      ...(rawThreadTs ? { threadTs: rawThreadTs } : {}),
      fromBot: false,
      userId,
      userName: user.name,
      text,
      at
    }

    const readable = store.readable(botId, channelId)
    if (readable) {
      store.addMessage(botId, msg)
      this.h.changed()
    }
    if (!readable) return

    if (Date.now() - at > SLACK_WAKE_MAX_AGE_MS) return
    const target = await this.targetOf(botId, bot, channelId, rawThreadTs, ts, userId, text, mentionsBot)
    if (!target) return

    // Hydrate parent thread messages before waking so the agent sees full thread context.
    if (rawThreadTs && rawThreadTs !== ts) await this.hydrateThread(botId, bot, channelId, rawThreadTs)

    // Best-effort :eyes: acknowledgement on the triggering message (ignored if reactions:write is absent).
    if (bot.settings.reactOnWake) {
      const token = this.h.botToken(botId)
      if (token) void this.h.api.addReaction(token, channelId, ts, 'eyes').catch(() => undefined)
    }

    // For channel replies when replyInThread is on, anchor top-level mentions onto their own thread_ts = ts.
    const wakeThreadTs = rawThreadTs ?? (isGroupChannel(channelId) && bot.settings.replyInThread ? ts : undefined)
    this.wakes.debounce(botId, channelId, wakeThreadTs, target, msg)
  }

  private liveAccess(botId: string): SlackAccess[] {
    const live = new Set(this.h.agents().filter((a) => !a.archived).map((a) => a.id))
    return this.h.store().access(botId).filter((a) => live.has(a.agentId))
  }

  private async targetOf(
    botId: string,
    bot: BotRow,
    channelId: string,
    threadTs: string | undefined,
    ts: string,
    userId: string,
    text: string,
    mentionsBot: boolean
  ): Promise<string | undefined> {
    if (bot.settings.inbound !== 'wake') return undefined
    if (bot.settings.allowedUsers.length > 0 && !bot.settings.allowedUsers.includes(userId.toUpperCase())) return undefined
    const access = this.liveAccess(botId)
    const agentId = answererOf(access, channelId)
    if (!agentId) return undefined
    if (isDmChannel(channelId)) return agentId

    // In a channel (public/private/mpim): obey wake mode ('called' by default, or 'every').
    const row = accessFor(access, agentId, channelId)
    if (row?.wake === 'every') return agentId
    if (mentionsBot) return agentId
    const agentName = this.h.agents().find((a) => a.id === agentId)?.name ?? ''
    if (callsAgent(text, agentName)) return agentId
    if (threadTs && threadTs !== ts) {
      const store = this.h.store()
      if (store.botInThread(botId, channelId, threadTs)) return agentId
      // First follow-up in a thread created before restart: check Slack replies once.
      await this.hydrateThread(botId, bot, channelId, threadTs)
      if (store.botInThread(botId, channelId, threadTs)) return agentId
    }
    return undefined
  }

  private deliver(p: SlackPending): void {
    const store = this.h.store()
    const bot = store.bot(p.botId)
    const channel = store.channel(p.botId, p.channel)
    const access = this.liveAccess(p.botId)
    const a = accessFor(access, p.agentId, p.channel)
    if (!bot || !channel || a?.level !== 'reply' || answererOf(access, p.channel) !== p.agentId) return
    const messages = [...p.messages].sort((x, y) => x.at - y.at)
    const recent = p.threadTs
      ? store.threadMessages(p.botId, p.channel, p.threadTs, CONTEXT_LIMIT)
      : isGroupChannel(p.channel)
        ? store.messages(p.botId, p.channel, CONTEXT_LIMIT)
        : undefined
    this.h.wake(p.agentId, {
      botId: bot.id,
      botName: bot.name,
      channel,
      ...(p.threadTs ? { threadTs: p.threadTs } : {}),
      replyInThread: bot.settings.replyInThread,
      messages,
      ...(recent && recent.length > messages.length ? { recent } : {}),
      send: a.send
    })
  }
}
