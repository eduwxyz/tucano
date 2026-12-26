// What the WhatsApp feature keeps: its own SQLite file (whatsapp.db), apart from the app's
// database, so a big message history never slows the rest. The link's session (its keys) is not
// here: each number's link program keeps its own database under whatsapp-links/ (see index.ts).
// Of a conversation or a group no agent was given, only its name and when it last moved are kept, never what is said.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { ALL_CHATS, clampSettings, isGroupChat, type WhatsAppKind, type WhatsAppAccess, type WhatsAppChat, type WhatsAppLevel, type WhatsAppMediaKind, type WhatsAppMessage, type WhatsAppSendMode, type WhatsAppSettings, type WhatsAppWake } from '../../shared/whatsapp'
import { REACTION_PREFIX } from './tools'

const KEEP_MS = 90 * 24 * 3_600_000 // messages older than this are dropped when the app starts
const EVENTS_KEEP_MS = 7 * 24 * 3_600_000 // the daily counters only look at today

// What is kept of a cloud number apart from its keys (those are sealed in the app's secrets, see index.ts).
export interface CloudRow {
  phoneId: string
  wabaId: string
  verifiedName?: string
  // The last time Meta was told where to call. 'elsewhere': told, but Meta delivers to `deliversTo` (a number's own override).
  webhook?: { state: 'ok' | 'manual' | 'elsewhere'; url?: string; deliversTo?: string; error?: string }
}

export interface NumberRow {
  id: string
  name: string
  description: string
  kind: WhatsAppKind
  cloud?: CloudRow // 'cloud' only
  phone?: string
  settings: WhatsAppSettings
  createdAt: number
}

// What is known about a conversation: a field left out keeps what was there.
export interface ChatPatch {
  id: string
  name?: string
  softName?: string // used only while the conversation has no name (a profile name never replaces a saved contact's)
  phone?: string
  lastAt?: number
  inboundAt?: number
}

// A message as it is kept: what the window shows, plus what is needed to answer it, react to it or read its file.
// `file` is a path inside the media folder (see media.ts), never one the other side chose.
export type StoredMessage = WhatsAppMessage & { first?: boolean; file?: string; mime?: string; size?: number }

// The oldest message seen in a conversation (stored or not): where "earlier messages" is asked backwards from.
export interface ChatAnchor {
  id: string
  fromMe: boolean
  at: number
}

type Row = Record<string, string | number | null>
type Param = string | number | null

const text = (v: string | number | null | undefined): string => (v === null || v === undefined ? '' : String(v))
const num = (v: string | number | null | undefined): number | undefined => (typeof v === 'number' ? v : undefined)

const MEDIA_KINDS: readonly WhatsAppMediaKind[] = ['image', 'audio', 'video', 'document', 'sticker']

// The id an agent sees and quotes: the last six characters, upper-case.
export const shortId = (id: string): string => id.slice(-6).toUpperCase()

// Columns a database made by an earlier build does not have yet: each is added once, at start.
const NEW_MESSAGE_COLUMNS: [string, string][] = [
  ['media', 'TEXT'],
  ['file', 'TEXT'],
  ['file_name', 'TEXT'],
  ['mime', 'TEXT'],
  ['size', 'INTEGER'],
  ['quoted_id', 'TEXT'],
  ['quoted_text', 'TEXT'],
  ['edited', 'INTEGER NOT NULL DEFAULT 0'],
  ['deleted', 'INTEGER NOT NULL DEFAULT 0'],
  ['author_id', 'TEXT'],
  ['author_name', 'TEXT'],
  ['author_phone', 'TEXT']
]

const likeEscape = (v: string): string => v.replace(/[\\%_]/g, (c) => `\\${c}`)

export class WhatsAppStore {
  private db: DatabaseSync
  private expired: string[] = [] // files of the messages the start-up prune dropped, until the service deletes them

  constructor(dir: string) {
    try {
      mkdirSync(dir, { recursive: true })
      this.db = new DatabaseSync(join(dir, 'whatsapp.db'))
      this.db.exec('PRAGMA journal_mode = WAL')
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS numbers (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, phone TEXT, settings TEXT NOT NULL, created_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS chats (number_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT, last_at INTEGER, inbound_at INTEGER, anchor TEXT, PRIMARY KEY (number_id, id));
        CREATE TABLE IF NOT EXISTS access (number_id TEXT NOT NULL, agent_id TEXT NOT NULL, chat TEXT NOT NULL, level TEXT NOT NULL, send TEXT NOT NULL, wake TEXT, PRIMARY KEY (number_id, agent_id, chat));
        CREATE TABLE IF NOT EXISTS messages (number_id TEXT NOT NULL, chat TEXT NOT NULL, id TEXT NOT NULL, from_me INTEGER NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, agent_id TEXT, "first" INTEGER NOT NULL DEFAULT 0, ${NEW_MESSAGE_COLUMNS.map(([n, t]) => `${n} ${t}`).join(', ')}, PRIMARY KEY (number_id, chat, id));
        CREATE INDEX IF NOT EXISTS messages_by_chat ON messages (number_id, chat, at);
        -- Link keys an earlier build kept here: the link program keeps its own session now.
        DROP TABLE IF EXISTS auth;
        CREATE TABLE IF NOT EXISTS events (number_id TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS events_by_number ON events (number_id, kind, at);
      `)
      // A database made by an earlier build lacks the columns added since: each is added once, here.
      const have = (table: string): Set<string> => new Set(this.all(`PRAGMA table_info(${table})`).map((r) => text(r['name'])))
      const message = have('messages')
      if (!message.has('first')) this.db.exec('ALTER TABLE messages ADD COLUMN "first" INTEGER NOT NULL DEFAULT 0')
      for (const [name, type] of NEW_MESSAGE_COLUMNS) if (!message.has(name)) this.db.exec(`ALTER TABLE messages ADD COLUMN ${name} ${type}`)
      if (!have('chats').has('anchor')) this.db.exec('ALTER TABLE chats ADD COLUMN anchor TEXT')
      if (!have('access').has('wake')) this.db.exec('ALTER TABLE access ADD COLUMN wake TEXT')
      const number = have('numbers')
      if (!number.has('kind')) this.db.exec("ALTER TABLE numbers ADD COLUMN kind TEXT NOT NULL DEFAULT 'qr'")
      if (!number.has('cloud')) this.db.exec('ALTER TABLE numbers ADD COLUMN cloud TEXT')
      this.expired = this.prune()
      this.db.prepare('DELETE FROM events WHERE at < ?').run(Date.now() - EVENTS_KEEP_MS)
    } catch (e) {
      console.error('[whatsapp]', e)
      throw new UserError(L('core.whatsapp.store.iCouldntOpenTheWhatsappData'))
    }
  }

  close(): void {
    try {
      this.db.close()
    } catch {
      // already closed
    }
  }

  private all(sql: string, ...p: Param[]): Row[] {
    return this.db.prepare(sql).all(...p) as unknown as Row[]
  }

  private one(sql: string, ...p: Param[]): Row | undefined {
    return this.db.prepare(sql).get(...p) as unknown as Row | undefined
  }

  private run(sql: string, ...p: Param[]): number {
    return Number(this.db.prepare(sql).run(...p).changes)
  }

  // ---------- numbers ----------

  private numberOf(r: Row): NumberRow {
    let settings: Partial<WhatsAppSettings> | undefined
    try {
      settings = JSON.parse(text(r['settings'])) as Partial<WhatsAppSettings>
    } catch {
      settings = undefined // an unreadable row falls back to the defaults
    }
    const kind: WhatsAppKind = r['kind'] === 'cloud' ? 'cloud' : 'qr'
    let cloud: CloudRow | undefined
    if (kind === 'cloud') {
      try {
        const c = JSON.parse(text(r['cloud'])) as Partial<CloudRow> | null
        if (c && typeof c.phoneId === 'string' && typeof c.wabaId === 'string') cloud = { phoneId: c.phoneId, wabaId: c.wabaId, ...(typeof c.verifiedName === 'string' ? { verifiedName: c.verifiedName } : {}), ...(c.webhook && typeof c.webhook === 'object' ? { webhook: c.webhook } : {}) }
      } catch {
        cloud = undefined // an unreadable row: the number says its keys can't be opened
      }
    }
    return {
      id: text(r['id']),
      name: text(r['name']),
      description: text(r['description']),
      kind,
      ...(cloud ? { cloud } : {}),
      ...(r['phone'] ? { phone: text(r['phone']) } : {}),
      settings: clampSettings(settings, kind),
      createdAt: num(r['created_at']) ?? 0
    }
  }

  numbers(): NumberRow[] {
    return this.all('SELECT * FROM numbers ORDER BY created_at, id').map((r) => this.numberOf(r))
  }

  number(id: string): NumberRow | undefined {
    const r = this.one('SELECT * FROM numbers WHERE id = ?', id)
    return r ? this.numberOf(r) : undefined
  }

  addNumber(n: NumberRow): void {
    this.run('INSERT INTO numbers (id, name, description, phone, settings, created_at, kind, cloud) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', n.id, n.name, n.description, n.phone ?? null, JSON.stringify(n.settings), n.createdAt, n.kind, n.cloud ? JSON.stringify(n.cloud) : null)
  }

  updateNumber(id: string, patch: { name?: string; description?: string; phone?: string; settings?: WhatsAppSettings; cloud?: CloudRow }): void {
    const cur = this.number(id)
    if (!cur) return
    const cloud = patch.cloud ?? cur.cloud
    this.run('UPDATE numbers SET name = ?, description = ?, phone = ?, settings = ?, cloud = ? WHERE id = ?', patch.name ?? cur.name, patch.description ?? cur.description, patch.phone ?? cur.phone ?? null, JSON.stringify(patch.settings ?? cur.settings), cloud ? JSON.stringify(cloud) : null, id)
  }

  // A number leaves with everything that belonged to it: conversations, rules and messages.
  // Returns the files its messages had, for the service to delete.
  removeNumber(id: string): string[] {
    this.db.exec('BEGIN')
    try {
      const files = this.all('SELECT file FROM messages WHERE number_id = ? AND file IS NOT NULL', id).map((r) => text(r['file']))
      for (const table of ['chats', 'access', 'messages', 'events']) this.run(`DELETE FROM ${table} WHERE number_id = ?`, id)
      this.run('DELETE FROM numbers WHERE id = ?', id)
      this.db.exec('COMMIT')
      return files
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  // Drops the messages older than 90 days; returns the files they had, for the service to delete.
  prune(now = Date.now()): string[] {
    const cutoff = now - KEEP_MS
    const files = this.all('SELECT file FROM messages WHERE at < ? AND file IS NOT NULL', cutoff).map((r) => text(r['file']))
    this.run('DELETE FROM messages WHERE at < ?', cutoff)
    return files
  }

  // What the prune at start-up dropped: handed over once.
  takeExpired(): string[] {
    const files = this.expired
    this.expired = []
    return files
  }

  // ---------- conversations ----------

  private chatOf(r: Row): WhatsAppChat {
    const lastAt = num(r['last_at'])
    const inboundAt = num(r['inbound_at'])
    return {
      id: text(r['id']),
      name: text(r['name']) || text(r['phone']) || text(r['id']).split('@')[0] || text(r['id']),
      ...(r['phone'] ? { phone: text(r['phone']) } : {}),
      ...(lastAt !== undefined ? { lastAt } : {}),
      ...(inboundAt !== undefined ? { inboundAt } : {})
    }
  }

  chats(numberId: string): WhatsAppChat[] {
    return this.all('SELECT * FROM chats WHERE number_id = ? ORDER BY COALESCE(last_at, 0) DESC, name', numberId).map((r) => this.chatOf(r))
  }

  chat(numberId: string, id: string): WhatsAppChat | undefined {
    const r = this.one('SELECT * FROM chats WHERE number_id = ? AND id = ?', numberId, id)
    return r ? this.chatOf(r) : undefined
  }

  // Merges into what is already known: a missing name never erases one, times only move forward.
  upsertChat(numberId: string, p: ChatPatch): void {
    if (!p.id) return
    const old = this.one('SELECT * FROM chats WHERE number_id = ? AND id = ?', numberId, p.id)
    const later = (a: number | undefined, b: number | undefined): number | null => (a === undefined ? (b ?? null) : b === undefined ? a : Math.max(a, b))
    this.run(
      'INSERT OR REPLACE INTO chats (number_id, id, name, phone, last_at, inbound_at, anchor) VALUES (?, ?, ?, ?, ?, ?, ?)',
      numberId,
      p.id,
      p.name?.trim() || text(old?.['name']) || p.softName?.trim() || '',
      p.phone ?? (old?.['phone'] ? text(old['phone']) : null),
      later(num(old?.['last_at']), p.lastAt),
      later(num(old?.['inbound_at']), p.inboundAt),
      old?.['anchor'] ? text(old['anchor']) : null // the row is replaced, so what it already holds is carried over
    )
  }

  // The oldest message seen in a conversation. A message not older than the one already kept changes nothing,
  // so the anchor only ever moves back in time (history arrives in any order).
  setAnchor(numberId: string, chat: string, a: ChatAnchor): void {
    if (!chat || !a.id) return
    const cur = this.anchor(numberId, chat)
    if (cur && cur.at <= a.at) return
    if (!this.chat(numberId, chat)) this.upsertChat(numberId, { id: chat })
    this.run('UPDATE chats SET anchor = ? WHERE number_id = ? AND id = ?', JSON.stringify({ id: a.id, fromMe: a.fromMe, at: a.at }), numberId, chat)
  }

  anchor(numberId: string, chat: string): ChatAnchor | undefined {
    const raw = this.one('SELECT anchor FROM chats WHERE number_id = ? AND id = ?', numberId, chat)?.['anchor']
    if (!raw) return undefined
    try {
      const a = JSON.parse(text(raw)) as Partial<ChatAnchor> | null
      if (!a || typeof a.id !== 'string' || !a.id || typeof a.at !== 'number') return undefined
      return { id: a.id, fromMe: a.fromMe === true, at: a.at }
    } catch {
      return undefined // an unreadable anchor is as good as none
    }
  }

  // ---------- who may do what ----------

  access(numberId: string): WhatsAppAccess[] {
    return this.all('SELECT * FROM access WHERE number_id = ? ORDER BY agent_id, chat', numberId).map((r) => ({
      agentId: text(r['agent_id']),
      chat: text(r['chat']),
      level: (r['level'] === 'reply' ? 'reply' : 'read') as WhatsAppLevel,
      send: (r['send'] === 'auto' ? 'auto' : 'ask') as WhatsAppSendMode,
      ...(isGroupChat(text(r['chat'])) ? { wake: (r['wake'] === 'every' ? 'every' : 'called') as WhatsAppWake } : {})
    }))
  }

  setAccess(numberId: string, rows: readonly WhatsAppAccess[]): void {
    this.db.exec('BEGIN')
    try {
      this.run('DELETE FROM access WHERE number_id = ?', numberId)
      for (const a of rows) this.run('INSERT OR REPLACE INTO access (number_id, agent_id, chat, level, send, wake) VALUES (?, ?, ?, ?, ?, ?)', numberId, a.agentId, a.chat, a.level, a.send, a.wake ?? null)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  // How an existing "read and answer" row sends. A row that isn't there, or only reads, is left as it is: nothing is made here.
  setSend(numberId: string, agentId: string, chat: string, send: WhatsAppSendMode): void {
    this.run("UPDATE access SET send = ? WHERE number_id = ? AND agent_id = ? AND chat = ? AND level = 'reply'", send, numberId, agentId, chat)
  }

  hasAgent(agentId: string): boolean {
    return this.one('SELECT 1 AS x FROM access WHERE agent_id = ? LIMIT 1', agentId) !== undefined
  }

  dropAgent(agentId: string): void {
    this.run('DELETE FROM access WHERE agent_id = ?', agentId)
  }

  // Whether some agent may read this conversation, or every conversation of the number (which leaves groups out).
  readable(numberId: string, chat: string): boolean {
    return this.one('SELECT 1 AS x FROM access WHERE number_id = ? AND (chat = ? OR chat = ?) LIMIT 1', numberId, chat, isGroupChat(chat) ? chat : ALL_CHATS) !== undefined
  }

  // ---------- messages ----------

  // False when the message was already there (WhatsApp delivers the same one twice now and then).
  // "first" marks an agent's message that opened a conversation with someone who had not written: it counts toward the day's new conversations for good.
  addMessage(numberId: string, m: StoredMessage): boolean {
    return (
      this.run(
        'INSERT OR IGNORE INTO messages (number_id, chat, id, from_me, text, at, agent_id, "first", media, file, file_name, mime, size, quoted_id, quoted_text, edited, deleted, author_id, author_name, author_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        numberId,
        m.chat,
        m.id,
        m.fromMe ? 1 : 0,
        m.text,
        m.at,
        m.agentId ?? null,
        m.first ? 1 : 0,
        m.media ?? null,
        m.file ?? null,
        m.fileName ?? null,
        m.mime ?? null,
        m.size ?? null,
        m.quoted?.id ?? null,
        m.quoted?.text ?? null,
        m.edited ? 1 : 0,
        m.deleted ? 1 : 0,
        m.author?.id ?? null,
        m.author?.name ?? null,
        m.author?.phone ?? null
      ) > 0
    )
  }

  private messageOf(r: Row): WhatsAppMessage {
    const media = MEDIA_KINDS.find((k) => k === r['media'])
    return {
      id: text(r['id']),
      chat: text(r['chat']),
      fromMe: r['from_me'] === 1,
      text: text(r['text']),
      at: num(r['at']) ?? 0,
      ...(r['author_id'] ? { author: { id: text(r['author_id']), name: text(r['author_name']), ...(r['author_phone'] ? { phone: text(r['author_phone']) } : {}) } } : {}),
      ...(r['agent_id'] ? { agentId: text(r['agent_id']) } : {}),
      ...(media ? { media } : {}),
      ...(r['file_name'] ? { fileName: text(r['file_name']) } : {}),
      ...(r['quoted_id'] ? { quoted: { id: text(r['quoted_id']), text: text(r['quoted_text']) } } : {}),
      ...(r['edited'] === 1 ? { edited: true } : {}),
      ...(r['deleted'] === 1 ? { deleted: true } : {})
    }
  }

  // The latest messages of a conversation, oldest first.
  messages(numberId: string, chat: string, limit: number): WhatsAppMessage[] {
    return this.all('SELECT * FROM messages WHERE number_id = ? AND chat = ? ORDER BY at DESC, rowid DESC LIMIT ?', numberId, chat, limit)
      .reverse()
      .map((r) => this.messageOf(r))
  }

  // One message, by its full id or by the short one agents see (the last six characters, any case): the match must be unique.
  message(numberId: string, chat: string, idOrShort: string): StoredMessage | undefined {
    // Agents copy the short id as the list shows it, "(#ABC123)", or without the brackets or the hash: those are not part of it.
    const key = idOrShort.trim().replace(/^\(?#?/, '').replace(/\)$/, '')
    if (!key || key.length > 200) return undefined
    let r = this.one('SELECT * FROM messages WHERE number_id = ? AND chat = ? AND id = ?', numberId, chat, key)
    if (!r && key.length >= 6) {
      const like = likeEscape(key.toUpperCase())
      const found = this.all("SELECT * FROM messages WHERE number_id = ? AND chat = ? AND (UPPER(id) LIKE ? ESCAPE '\\' OR UPPER(id) LIKE ? ESCAPE '\\') LIMIT 2", numberId, chat, `${like}%`, `%${like}`)
      if (found.length === 1) r = found[0]
    }
    if (!r) return undefined
    const size = num(r['size'])
    return {
      ...this.messageOf(r),
      ...(r['first'] === 1 ? { first: true } : {}),
      ...(r['file'] ? { file: text(r['file']) } : {}),
      ...(r['mime'] ? { mime: text(r['mime']) } : {}),
      ...(size !== undefined ? { size } : {})
    }
  }

  // The contact's latest message in a conversation (not a reaction), for a cloud number's read mark.
  lastInbound(numberId: string, chat: string): string | undefined {
    const r = this.one("SELECT id FROM messages WHERE number_id = ? AND chat = ? AND from_me = 0 AND deleted = 0 AND instr(id, ?) <> 1 ORDER BY at DESC, rowid DESC LIMIT 1", numberId, chat, REACTION_PREFIX)
    return r ? text(r['id']) : undefined
  }

  // A message by its exact id in any conversation of a number: what a failed status from Meta names.
  messageById(numberId: string, id: string): StoredMessage | undefined {
    const r = this.one('SELECT chat FROM messages WHERE number_id = ? AND id = ? LIMIT 1', numberId, id)
    return r ? this.message(numberId, text(r['chat']), id) : undefined
  }

  // An edit that arrived or was made: the words change and the message is marked as edited.
  setText(numberId: string, chat: string, id: string, newText: string, edited: boolean): boolean {
    return this.run('UPDATE messages SET text = ?, edited = ? WHERE number_id = ? AND chat = ? AND id = ?', newText, edited ? 1 : 0, numberId, chat, id) > 0
  }

  // The file of a message arrived after the message was stored. False when the message is gone or was taken
  // back meanwhile: the caller then deletes the file it just saved.
  setFile(numberId: string, chat: string, id: string, file: string, size: number): boolean {
    return this.run('UPDATE messages SET file = ?, size = ? WHERE number_id = ? AND chat = ? AND id = ? AND deleted = 0', file, size, numberId, chat, id) > 0
  }

  // A message taken back for everyone: it stays as a marker, but its words and file are gone (the sender
  // meant to retract them). Returns the file it had, for the service to delete.
  setDeleted(numberId: string, chat: string, id: string): { found: boolean; file?: string } {
    const r = this.one('SELECT file FROM messages WHERE number_id = ? AND chat = ? AND id = ?', numberId, chat, id)
    if (!r) return { found: false }
    this.run("UPDATE messages SET deleted = 1, text = '', file = NULL, file_name = NULL, quoted_text = NULL WHERE number_id = ? AND chat = ? AND id = ?", numberId, chat, id)
    // What was taken back does not survive elsewhere: a reply keeps its own words but not the words it quoted...
    this.run('UPDATE messages SET quoted_text = NULL WHERE number_id = ? AND chat = ? AND quoted_id = ?', numberId, chat, id)
    // ...and the reactions to it go with it (their ids are the reaction prefix, the id, then who and when).
    this.run('DELETE FROM messages WHERE number_id = ? AND chat = ? AND instr(id, ?) = 1', numberId, chat, `${REACTION_PREFIX}${id}:`)
    return { found: true, ...(r['file'] ? { file: text(r['file']) } : {}) }
  }

  // ---------- counting (what the daily limits look at) ----------

  // What agents sent today: their messages, and the fixes they made to them (each one is sent again to everyone).
  sentToday(numberId: string, since: number): number {
    return (num(this.one('SELECT COUNT(*) AS n FROM messages WHERE number_id = ? AND agent_id IS NOT NULL AND at >= ?', numberId, since)?.['n']) ?? 0) + this.eventsToday(numberId, 'edit', since)
  }

  // Conversations an agent started today with someone who had never written to this number. Marked when sent,
  // so the count stays the same after that person answers.
  newToday(numberId: string, since: number): number {
    return num(this.one('SELECT COUNT(DISTINCT chat) AS n FROM messages WHERE number_id = ? AND agent_id IS NOT NULL AND "first" = 1 AND at >= ?', numberId, since)?.['n']) ?? 0
  }

  contactedToday(numberId: string, chat: string, since: number): boolean {
    return this.one('SELECT 1 AS x FROM messages WHERE number_id = ? AND chat = ? AND agent_id IS NOT NULL AND at >= ? LIMIT 1', numberId, chat, since) !== undefined
  }

  // Things an agent did that are not messages but still count against a number (a reaction).
  addEvent(numberId: string, kind: 'reaction' | 'edit', at = Date.now()): void {
    this.run('INSERT INTO events (number_id, kind, at) VALUES (?, ?, ?)', numberId, kind, at)
  }

  private eventsToday(numberId: string, kind: string, since: number): number {
    return num(this.one('SELECT COUNT(*) AS n FROM events WHERE number_id = ? AND kind = ? AND at >= ?', numberId, kind, since)?.['n']) ?? 0
  }

  reactionsToday(numberId: string, since: number): number {
    return this.eventsToday(numberId, 'reaction', since)
  }

  // The last message a person wrote from the phone in each conversation of a number (not an agent's, not a
  // reaction) since `since`: a conversation someone took over stays theirs for a while, across a restart too.
  lastHuman(numberId: string, since: number): Map<string, number> {
    const rows = this.all("SELECT chat, MAX(at) AS at FROM messages WHERE number_id = ? AND from_me = 1 AND agent_id IS NULL AND instr(id, ?) <> 1 AND at >= ? GROUP BY chat", numberId, REACTION_PREFIX, since)
    return new Map(rows.map((r) => [text(r['chat']), num(r['at']) ?? 0]))
  }
}
