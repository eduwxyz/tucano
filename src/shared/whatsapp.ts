// WhatsApp for agents: numbers the team owns, and which agent may read or answer which
// conversation. What is shared by the core, the window and the tests lives here: the shapes
// and the rules that decide a send (who may, how many a day, whether it asks first).

// 'qr': a WhatsApp already on a phone, linked as one more device. 'cloud': a number on Meta's official
// WhatsApp Cloud API (a business talking to its customers: Meta's own rules, templates, a webhook).
export type WhatsAppKind = 'qr' | 'cloud'

// 'pairing': waiting for the phone to scan the code (or type the pairing code).
export type WhatsAppStatus = 'disconnected' | 'connecting' | 'pairing' | 'connected'

export type WhatsAppLevel = 'read' | 'reply'
export type WhatsAppSendMode = 'ask' | 'auto'

// Every conversation of a number, for an agent that answers whoever writes. It never covers a group:
// each group is given to an agent by itself, so linking a number opens nobody's family group.
export const ALL_CHATS = '*'

// In a group, what wakes the agent that answers there: only being called (mentioned with @, a reply to
// something it sent, its name), or every message.
export type WhatsAppWake = 'called' | 'every'

export interface WhatsAppAccess {
  agentId: string
  chat: string // a conversation's id, or ALL_CHATS
  level: WhatsAppLevel
  send: WhatsAppSendMode // only read when level is 'reply'
  wake?: WhatsAppWake // groups only, and only read when level is 'reply'; left out: 'called'
}

export interface WhatsAppSettings {
  inbound: 'store' | 'wake' // a new message is kept, or also wakes the agents that answer there
  pauseOnHumanMin: number // someone answered from the phone: agents stay quiet this long (0: never)
  dailyLimit: number // messages agents send from this number in a day
  newChatsLimit: number // of those, conversations with someone who never wrote to this number
  markRead: boolean // what an agent reads is marked as read on WhatsApp (the other side sees it)
}

export interface WhatsAppChat {
  id: string
  name: string
  phone?: string // the contact's number, when known: digits only
  lastAt?: number // the last message seen there
  inboundAt?: number // the last message they wrote: none means they never did
  pausedUntil?: number // agents are quiet here until then (someone answered from the phone)
}

// Who wrote a message in a group. The id is as WhatsApp gave it: answering that message needs it back.
export interface WhatsAppAuthor {
  id: string
  name: string
  phone?: string // digits only, when known
}

export interface WhatsAppMessage {
  id: string
  chat: string
  fromMe: boolean
  author?: WhatsAppAuthor // in a group, who wrote it (never when fromMe)
  text: string
  at: number
  agentId?: string // sent by this agent
  media?: WhatsAppMediaKind // it carries a file: `text` is its label and caption (or, for audio, what was said)
  fileName?: string
  quoted?: { id: string; text: string } // the message this one answers
  edited?: boolean
  deleted?: boolean
}

export type WhatsAppMediaKind = 'image' | 'audio' | 'video' | 'document' | 'sticker'

// Where Meta sends what arrives at a cloud number. 'ok': Meta was told to call `url` (subscribed_apps) and says it
// does; 'manual': that could not be done, and the person pastes `url` and `verifyToken` in Meta's panel;
// 'elsewhere': Meta was told, but delivers to `deliversTo` (an override on the number itself comes first).
export interface WhatsAppWebhook {
  url?: string // undefined: no address yet (the relay could not be reached)
  via: 'server' | 'relay'
  state: 'ok' | 'manual' | 'pending' | 'elsewhere'
  verifyToken?: string
  error?: string // why it is 'manual' or 'elsewhere', in words
  deliversTo?: string // 'elsewhere': where Meta delivers instead
  online?: boolean // 'relay': the line to tucano.sh is open
  badSignature?: boolean // Meta's calls for this number come signed with another app secret than the one saved
}

export interface WhatsAppCloudInfo {
  phoneId: string
  wabaId: string
  verifiedName?: string // the business name Meta shows for the number
  webhook: WhatsAppWebhook
}

export interface WhatsAppNumber {
  id: string
  name: string
  description: string // what the number is for: agents read it to pick one
  kind: WhatsAppKind
  cloud?: WhatsAppCloudInfo // 'cloud' only
  phone?: string // digits only, once known
  status: WhatsAppStatus
  error?: string // why it isn't connected, in words
  qr?: string // 'pairing': the text of the code to draw
  pairingCode?: string // 'pairing' by phone number: the 8 characters to type on the phone
  settings: WhatsAppSettings
  access: WhatsAppAccess[]
  chats: WhatsAppChat[] // only the ones in `access`, for their names
  sentToday: number
  newToday: number
  createdAt: number
}

export interface WhatsAppState {
  numbers: WhatsAppNumber[]
}

export interface WhatsAppCloudInput {
  phoneId: string // "Phone number ID" in Meta's panel
  wabaId: string // "WhatsApp Business Account ID": where its templates live
  token: string // a system user's permanent access token
  appSecret: string // signs what Meta sends to the webhook
}

export interface WhatsAppNumberInput {
  name: string
  description: string
  kind?: WhatsAppKind // 'qr' when left out
  cloud?: WhatsAppCloudInput
}

// One of Meta's approved templates of a cloud number: the only thing that may open a conversation, or
// write again more than 24 h after the contact's last message.
export interface WhatsAppTemplate {
  name: string
  language: string
  body: string // its text, with {{1}} (or {{name}}) where a variable goes
  variables: string[] // the names between the braces, in order ("1", "2", or "first_name")
  header?: string // a text header, as Meta shows it above the body
  footer?: string
  buttons?: string[] // the buttons' labels
  hash?: string // what Meta has now (header, body, footer, buttons): an approval is sent only while it is the same
  unsupported?: string // why agents can't send it here (a header with a variable or a picture, a button that needs a value)
}

// ---------- limits ----------

// A linked device isn't made for bulk sending: WhatsApp blocks numbers that behave like a
// sender. The ceilings below can't be raised from the screen.
export const LIMITS = { daily: 60, dailyMax: 300, newChats: 10, newChatsMax: 30 } as const
// The official API is the one made for volume, inside what Meta allows (templates, opt-in, its own tiers).
export const CLOUD_LIMITS = { daily: 250, dailyMax: 100_000, newChats: 250, newChatsMax: 100_000 } as const
export const limitsOf = (kind: WhatsAppKind = 'qr'): { daily: number; dailyMax: number; newChats: number; newChatsMax: number } => (kind === 'cloud' ? CLOUD_LIMITS : LIMITS)
// The official API: free-form messages only this long after the contact's last message; past it, a template.
export const SERVICE_WINDOW_MS = 24 * 3_600_000

export const MAX_TEXT = 4096 // WhatsApp's own limit for one message
export const NAME_MAX = 60
export const DESCRIPTION_MAX = 300
export const PAUSE_MAX_MIN = 24 * 60
export const MEDIA_IN_MAX = 25 * 1024 * 1024 // a file that arrives: bigger ones are noted, not kept
export const MEDIA_NUMBER_MAX = 2 * 1024 * 1024 * 1024 // every file one number keeps: past it the oldest ones go
export const MEDIA_OUT_MAX = 16 * 1024 * 1024 // a file an agent sends
export const REACTIONS_PER_DAY = 200 // a reaction isn't a message, but a number that reacts all day looks like a bot
export const POLL_OPTIONS_MAX = 12
export const EDIT_WINDOW_MS = 15 * 60_000 // WhatsApp lets a message be edited this long after it was sent
export const ACCESS_MAX = 2_000 // rows of who-may-use-what one number keeps
export const CHAT_ID_MAX = 200

// Between two sends of a number: a person's pace, never a burst.
export const SEND_GAP_MS: [number, number] = [4_000, 9_000]

const int = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback
  return Math.min(max, Math.max(min, n))
}

export function defaultSettings(kind: WhatsAppKind = 'qr'): WhatsAppSettings {
  const l = limitsOf(kind)
  return { inbound: 'wake', pauseOnHumanMin: 30, dailyLimit: l.daily, newChatsLimit: l.newChats, markRead: false }
}

// What the screen (or an old row) asks for, brought inside what's allowed: never an error.
export function clampSettings(s: Partial<WhatsAppSettings> | undefined, kind: WhatsAppKind = 'qr'): WhatsAppSettings {
  const d = defaultSettings(kind)
  const l = limitsOf(kind)
  const dailyLimit = int(s?.dailyLimit, d.dailyLimit, 1, l.dailyMax)
  return {
    inbound: s?.inbound === 'store' ? 'store' : 'wake',
    pauseOnHumanMin: int(s?.pauseOnHumanMin, d.pauseOnHumanMin, 0, PAUSE_MAX_MIN),
    dailyLimit,
    newChatsLimit: Math.min(dailyLimit, int(s?.newChatsLimit, d.newChatsLimit, 0, l.newChatsMax)),
    markRead: s?.markRead === true
  }
}

// A group conversation's id. Only numbers linked by QR have groups.
export const isGroupChat = (id: string): boolean => id.endsWith('@g.us')

// ---------- access ----------

// The one agent that answers a conversation of a number, if any. Others may read it, but only one answers:
// the agent given that very conversation to answer comes first; else the one that answers every
// conversation, unless its own row for this conversation says read only (a group is only ever answered by
// its own row). With ALL_CHATS: the agent that answers every conversation. Rows saved before this rule may name two: the first one in the list answers.
export function answererOf(access: readonly WhatsAppAccess[], chat: string): string | undefined {
  const own = access.find((a) => a.chat === chat && a.level === 'reply')
  if (own) return own.agentId
  if (isGroupChat(chat)) return undefined
  return access.find((a) => a.chat === ALL_CHATS && a.level === 'reply' && !access.some((b) => b.agentId === a.agentId && b.chat === chat))?.agentId
}

// Another agent that answers this very conversation (or, for ALL_CHATS, every conversation): while it
// does, this agent may only read there. An agent that answers every conversation doesn't hold one
// given to someone else: the conversation's own row wins.
export function replyHolder(access: readonly WhatsAppAccess[], agentId: string, chat: string): string | undefined {
  return access.find((a) => a.chat === chat && a.level === 'reply' && a.agentId !== agentId)?.agentId
}

// What an agent may do in a conversation: its own row there, else the number's "every conversation" row (not in a group).
// A 'reply' there counts only when this agent is the one that answers (answererOf): otherwise it reads.
export function accessFor(access: readonly WhatsAppAccess[], agentId: string, chat: string): WhatsAppAccess | undefined {
  const mine = access.filter((a) => a.agentId === agentId)
  const row = mine.find((a) => a.chat === chat) ?? (isGroupChat(chat) ? undefined : mine.find((a) => a.chat === ALL_CHATS))
  if (!row || row.level !== 'reply' || answererOf(access, chat) === agentId) return row
  return { ...row, level: 'read', send: 'ask' }
}

// Whether someone answering from the phone quiets the agents in this conversation. Not in a group where the
// agent only speaks when called: the owner chats there too, and that is not taking anything over.
export const pausesOnHuman = (access: readonly WhatsAppAccess[], chat: string): boolean =>
  !isGroupChat(chat) || access.some((a) => a.chat === chat && a.level === 'reply' && a.wake === 'every')

// A 'reply' asked for where another agent already answers: `agentId` wanted to answer `chat`, `holder` does.
export interface AnswerClash {
  chat: string
  agentId: string
  holder: string
}

// One agent answers a conversation, and one answers "every conversation" of a number: a second 'reply' for
// the same one is turned into read only and reported. An agent that already answered there (`before`, the
// rows kept until now) keeps it over one asked for now; otherwise the first in the list wins.
export function oneAnswerer(rows: readonly WhatsAppAccess[], before: readonly WhatsAppAccess[] = []): { rows: WhatsAppAccess[]; clashes: AnswerClash[] } {
  const holders = new Map<string, string>()
  const answered = (r: WhatsAppAccess): boolean => before.some((b) => b.agentId === r.agentId && b.chat === r.chat && b.level === 'reply')
  for (const r of rows) if (r.level === 'reply' && answered(r) && !holders.has(r.chat)) holders.set(r.chat, r.agentId)
  const clashes: AnswerClash[] = []
  const out = rows.map((r) => {
    if (r.level !== 'reply') return r
    const holder = holders.get(r.chat)
    if (holder === undefined) holders.set(r.chat, r.agentId)
    if (holder === undefined || holder === r.agentId) return r
    clashes.push({ chat: r.chat, agentId: r.agentId, holder })
    return { ...r, level: 'read' as const, send: 'ask' as const }
  })
  return { rows: out, clashes }
}

// Rows as the screen sends them, made safe to keep: one per agent and conversation, known values only.
export function cleanAccess(rows: readonly WhatsAppAccess[], agentIds: ReadonlySet<string>): WhatsAppAccess[] {
  const seen = new Set<string>()
  const out: WhatsAppAccess[] = []
  for (const r of rows) {
    if (out.length >= ACCESS_MAX) break
    if (!r || typeof r.agentId !== 'string' || typeof r.chat !== 'string' || !r.chat || r.chat.length > CHAT_ID_MAX || !agentIds.has(r.agentId)) continue
    const key = `${r.agentId}\n${r.chat}`
    if (seen.has(key)) continue
    seen.add(key)
    const level: WhatsAppLevel = r.level === 'reply' ? 'reply' : 'read'
    out.push({ agentId: r.agentId, chat: r.chat, level, send: level === 'reply' && r.send === 'auto' ? 'auto' : 'ask', ...(isGroupChat(r.chat) ? { wake: r.wake === 'every' ? 'every' : 'called' } : {}) })
  }
  return out
}

// ---------- a send, judged ----------

export type SendRefusal = 'no_access' | 'read_only' | 'daily_limit' | 'new_chats_limit' | 'too_long' | 'empty' | 'paused' | 'needs_template'

export interface SendQuestion {
  settings: WhatsAppSettings
  access: WhatsAppAccess | undefined // accessFor(...)
  sentToday: number
  newToday: number
  text: string
  chat: { inboundAt?: number; pausedUntil?: number; contactedToday: boolean; group?: boolean } // contactedToday: an agent already wrote there today
  now: number
  cloud?: { template: boolean } // a number on Meta's official API; `template`: this send is one of its approved templates
}

// Whether a cloud number may still write free-form to someone: they wrote within the last 24 h.
export const windowOpen = (inboundAt: number | undefined, now: number): boolean => inboundAt !== undefined && now - inboundAt < SERVICE_WINDOW_MS

export type SendVerdict = { ok: false; why: SendRefusal } | { ok: true; ask: boolean; firstContact: boolean }

// Whether a message may go, and whether it waits for a person first. The order is what an
// agent should hear first: what it can't do at all, then what's full, then what needs a yes.
export function judgeSend(q: SendQuestion): SendVerdict {
  if (!q.access) return { ok: false, why: 'no_access' }
  if (q.access.level !== 'reply') return { ok: false, why: 'read_only' }
  if (!q.text.trim()) return { ok: false, why: 'empty' }
  if (q.text.length > MAX_TEXT) return { ok: false, why: 'too_long' }
  // Nobody is a stranger in a group this number is already in.
  const firstContact = q.chat.inboundAt === undefined && !q.chat.group
  // Meta's rule: outside the day after their last message (or before they ever wrote), only a template goes.
  if (q.cloud && !q.cloud.template && !windowOpen(q.chat.inboundAt, q.now)) return { ok: false, why: 'needs_template' }
  if (q.sentToday >= q.settings.dailyLimit) return { ok: false, why: 'daily_limit' }
  if (firstContact && !q.chat.contactedToday && q.newToday >= q.settings.newChatsLimit) return { ok: false, why: 'new_chats_limit' }
  if (q.chat.pausedUntil !== undefined && q.chat.pausedUntil > q.now) return { ok: true, ask: true, firstContact }
  // The conversation's rule decides, a first contact included: "sends on its own" means on its own.
  // On the official API a first contact is a template sent in the business's name: a person still looks at it.
  return { ok: true, ask: q.access.send !== 'auto' || (!!q.cloud && firstContact), firstContact }
}

// ---------- small helpers ----------

// "+55 (11) 90000-0142" → "5511900000142"; nothing usable → undefined.
export function phoneDigits(v: string): string | undefined {
  const d = v.replace(/\D/g, '')
  return d.length >= 8 && d.length <= 15 ? d : undefined
}

// The start of a day in this computer's time: what "today" counts from.
export function dayStart(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

// The conversation id of a phone number (digits): the same form a linked number uses, so both kinds keep
// their conversations alike. A cloud number has no contacts list: a conversation is made this way.
export const phoneChat = (digits: string): string => `${digits}@s.whatsapp.net`
