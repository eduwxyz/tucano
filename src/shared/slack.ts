// Slack bots for agents: Socket Mode bots the team owns, and which agent may read or answer which
// channel or direct message. What is shared by the core, the window and the tests lives here: the
// shapes, the app manifest link and the rules that decide a send (who may, how many a day, whether
// it asks first).
import { L } from './lang'

export type SlackStatus = 'disconnected' | 'connecting' | 'connected'

export type SlackLevel = 'read' | 'reply'
export type SlackSendMode = 'ask' | 'auto'

// In a channel, what wakes the agent that answers there: only being called (@bot mention, its name,
// or a reply in a thread the bot already joined), or every message.
export type SlackWake = 'called' | 'every'

// Every 1:1 direct message sent to the bot. It never covers public or private channels: each
// channel is granted to an agent individually so adding a bot never opens every channel it is in.
export const ALL_DMS = 'dm:*'

export type SlackChannelKind = 'channel' | 'private' | 'dm' | 'mpim'

export interface SlackAccess {
  agentId: string
  channel: string // a Slack channel/DM id (C..., G..., D...), or ALL_DMS
  level: SlackLevel
  send: SlackSendMode // only read when level is 'reply'
  wake?: SlackWake // channels only, and only read when level is 'reply'; left out: 'called'
}

export interface SlackBotSettings {
  inbound: 'store' | 'wake' // a new message is kept, or also wakes the agent that answers there
  dailyLimit: number // messages agents send from this bot in a day
  allowedUsers: string[] // optional Slack Member IDs (U... / W...); empty means any human in an allowed channel/DM
  replyInThread: boolean // in channels, instruct agents to reply in the message's thread
  reactOnWake: boolean // best-effort :eyes: reaction when a message wakes an agent
}

export interface SlackChannel {
  id: string
  name: string
  kind: SlackChannelKind
  lastAt?: number // the last message seen there
  inboundAt?: number // the last message a person wrote there
}

export interface SlackMessage {
  ts: string // Slack's message timestamp id, e.g. "1791568995.474509"
  channel: string
  threadTs?: string // parent thread timestamp when inside a thread
  fromBot: boolean
  userId?: string
  userName?: string
  text: string
  at: number
  agentId?: string // sent by this agent
  edited?: boolean
  deleted?: boolean
}

export interface SlackBot {
  id: string
  name: string
  description: string // what the bot is for: agents read it to pick one
  teamId?: string
  teamName?: string
  botUserId?: string
  botName?: string
  status: SlackStatus
  error?: string // why it isn't connected, in words
  settings: SlackBotSettings
  access: SlackAccess[]
  channels: SlackChannel[] // the channels/DMs in `access`, for their names
  sentToday: number
  createdAt: number
}

export interface SlackState {
  bots: SlackBot[]
}

export interface SlackBotInput {
  name: string
  description: string
  botToken: string // xoxb-... (Bot User OAuth Token)
  appToken: string // xapp-... (App-Level Token with connections:write)
}

// ---------- limits ----------

export const SLACK_LIMITS = { daily: 250, dailyMax: 10_000 } as const
export const SLACK_MAX_TEXT = 12_000 // split automatically into <=3,900-char Slack messages when sending
export const SLACK_CHUNK_MAX = 3_900
export const SLACK_NAME_MAX = 60
export const SLACK_DESCRIPTION_MAX = 300
export const SLACK_REACTIONS_PER_DAY = 300
export const SLACK_ACCESS_MAX = 2_000
export const SLACK_CHANNEL_ID_MAX = 64
export const SLACK_ALLOWED_USERS_MAX = 500

const USER_ID = /^[UW][A-Z0-9]{6,20}$/
const CHANNEL_ID = /^[CGD][A-Z0-9]{6,24}$/

const int = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback
  return Math.min(max, Math.max(min, n))
}

export function cleanUserIds(raw: unknown): string[] {
  const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,;]+/) : []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (out.length >= SLACK_ALLOWED_USERS_MAX) break
    const id = typeof item === 'string' ? item.trim().toUpperCase() : ''
    if (!USER_ID.test(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export const isSlackChannelId = (id: string): boolean => CHANNEL_ID.test(id.trim().toUpperCase())
export const isDmChannel = (id: string): boolean => id === ALL_DMS || id.startsWith('D')
export const isGroupChannel = (id: string): boolean => !isDmChannel(id)

export function defaultSlackSettings(): SlackBotSettings {
  return {
    inbound: 'wake',
    dailyLimit: SLACK_LIMITS.daily,
    allowedUsers: [],
    replyInThread: true,
    reactOnWake: true
  }
}

export function clampSlackSettings(s: Partial<SlackBotSettings> | undefined): SlackBotSettings {
  const d = defaultSlackSettings()
  return {
    inbound: s?.inbound === 'store' ? 'store' : 'wake',
    dailyLimit: int(s?.dailyLimit, d.dailyLimit, 1, SLACK_LIMITS.dailyMax),
    allowedUsers: s?.allowedUsers !== undefined ? cleanUserIds(s.allowedUsers) : d.allowedUsers,
    replyInThread: s?.replyInThread !== false,
    reactOnWake: s?.reactOnWake !== false
  }
}

// ---------- access ----------

// The one agent that answers a Slack channel or DM of a bot, if any. Others may read it, but only
// one answers: the agent given that specific channel/DM comes first; for 1:1 DMs, the agent given
// ALL_DMS answers unless its own row for that DM says read only (channels never inherit ALL_DMS).
export function answererOf(access: readonly SlackAccess[], channel: string): string | undefined {
  const own = access.find((a) => a.channel === channel && a.level === 'reply')
  if (own) return own.agentId
  if (!isDmChannel(channel) || channel === ALL_DMS) return undefined
  return access.find((a) => a.channel === ALL_DMS && a.level === 'reply' && !access.some((b) => b.agentId === a.agentId && b.channel === channel))?.agentId
}

// Another agent that already answers this exact channel/DM (or ALL_DMS): while it does, this agent
// may only read there.
export function replyHolder(access: readonly SlackAccess[], agentId: string, channel: string): string | undefined {
  return access.find((a) => a.channel === channel && a.level === 'reply' && a.agentId !== agentId)?.agentId
}

// What an agent may do in a channel or DM: its own row there, else the bot's ALL_DMS row (DMs only).
// A 'reply' counts only when this agent is the one that answers (answererOf); otherwise it reads.
export function accessFor(access: readonly SlackAccess[], agentId: string, channel: string): SlackAccess | undefined {
  const mine = access.filter((a) => a.agentId === agentId)
  const row = mine.find((a) => a.channel === channel) ?? (isDmChannel(channel) ? mine.find((a) => a.channel === ALL_DMS) : undefined)
  if (!row || row.level !== 'reply' || answererOf(access, channel) === agentId) return row
  return { ...row, level: 'read', send: 'ask' }
}

export interface SlackAnswerClash {
  channel: string
  agentId: string
  holder: string
}

// One agent answers a channel/DM (and one answers ALL_DMS): a second 'reply' for the same channel
// becomes read-only and is reported. An agent that already answered there (`before`) keeps it.
export function oneAnswerer(rows: readonly SlackAccess[], before: readonly SlackAccess[] = []): { rows: SlackAccess[]; clashes: SlackAnswerClash[] } {
  const holders = new Map<string, string>()
  const answered = (r: SlackAccess): boolean => before.some((b) => b.agentId === r.agentId && b.channel === r.channel && b.level === 'reply')
  for (const r of rows) if (r.level === 'reply' && answered(r) && !holders.has(r.channel)) holders.set(r.channel, r.agentId)
  const clashes: SlackAnswerClash[] = []
  const out = rows.map((r) => {
    if (r.level !== 'reply') return r
    const holder = holders.get(r.channel)
    if (holder === undefined) holders.set(r.channel, r.agentId)
    if (holder === undefined || holder === r.agentId) return r
    clashes.push({ channel: r.channel, agentId: r.agentId, holder })
    return { ...r, level: 'read' as const, send: 'ask' as const }
  })
  return { rows: out, clashes }
}

export function cleanSlackAccess(rows: readonly SlackAccess[], agentIds: ReadonlySet<string>): SlackAccess[] {
  const seen = new Set<string>()
  const out: SlackAccess[] = []
  for (const r of rows) {
    if (out.length >= SLACK_ACCESS_MAX) break
    if (!r || typeof r.agentId !== 'string' || typeof r.channel !== 'string' || !r.channel || r.channel.length > SLACK_CHANNEL_ID_MAX || !agentIds.has(r.agentId)) continue
    const ch = r.channel === ALL_DMS ? ALL_DMS : r.channel.trim().toUpperCase()
    if (ch !== ALL_DMS && !CHANNEL_ID.test(ch)) continue
    const key = `${r.agentId}\n${ch}`
    if (seen.has(key)) continue
    seen.add(key)
    const level: SlackLevel = r.level === 'reply' ? 'reply' : 'read'
    out.push({
      agentId: r.agentId,
      channel: ch,
      level,
      send: level === 'reply' && r.send === 'auto' ? 'auto' : 'ask',
      ...(isGroupChannel(ch) ? { wake: r.wake === 'every' ? 'every' : 'called' } : {})
    })
  }
  return out
}

// ---------- a send, judged ----------

export type SlackSendRefusal = 'no_access' | 'read_only' | 'daily_limit' | 'too_long' | 'empty'

export interface SlackSendQuestion {
  settings: SlackBotSettings
  access: SlackAccess | undefined
  sentToday: number
  text: string
}

export type SlackSendVerdict = { ok: false; why: SlackSendRefusal } | { ok: true; ask: boolean }

export function judgeSlackSend(q: SlackSendQuestion): SlackSendVerdict {
  if (!q.access) return { ok: false, why: 'no_access' }
  if (q.access.level !== 'reply') return { ok: false, why: 'read_only' }
  if (!q.text.trim()) return { ok: false, why: 'empty' }
  if (q.text.length > SLACK_MAX_TEXT) return { ok: false, why: 'too_long' }
  if (q.sentToday >= q.settings.dailyLimit) return { ok: false, why: 'daily_limit' }
  return { ok: true, ask: q.access.send !== 'auto' }
}

// ---------- Slack app manifest for one-click Socket Mode bot creation ----------

export const SLACK_BOT_SCOPES = [
  'app_mentions:read',
  'channels:history',
  'channels:read',
  'chat:write',
  'groups:history',
  'groups:read',
  'im:history',
  'im:read',
  'im:write',
  'mpim:history',
  'mpim:read',
  'reactions:read',
  'reactions:write',
  'users:read'
] as const

export const SLACK_BOT_EVENTS = ['app_mention', 'message.channels', 'message.groups', 'message.im', 'message.mpim'] as const

export function slackBotManifest(name = 'Tucano Bot'): Record<string, unknown> {
  const clean = name.trim().slice(0, 35) || 'Tucano Bot'
  return {
    _metadata: { major_version: 1, minor_version: 1 },
    display_information: {
      name: clean,
      description: L('shared.slack.tucanoBotManifestDescription')
    },
    features: {
      app_home: {
        home_tab_enabled: false,
        messages_tab_enabled: true,
        messages_tab_read_only_enabled: false
      },
      bot_user: {
        display_name: clean,
        always_online: true
      }
    },
    oauth_config: {
      scopes: {
        bot: [...SLACK_BOT_SCOPES]
      }
    },
    settings: {
      event_subscriptions: {
        bot_events: [...SLACK_BOT_EVENTS]
      },
      interactivity: {
        is_enabled: false
      },
      org_deploy_enabled: false,
      socket_mode_enabled: true,
      token_rotation_enabled: false
    }
  }
}

export const slackBotAppLink = (name?: string): string => `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(slackBotManifest(name)))}`

// Start of today in this computer's local time, matching WhatsApp's daily counter boundary.
export function slackDayStart(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
