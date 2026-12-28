// Dedicated SQLite store (slack.db) for Slack bots, separate from tucano.db so message history
// never slows the rest of the app. Bot tokens and app tokens are never stored here: they stay
// encrypted in the app's secrets store (see index.ts).
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import {
  ALL_DMS,
  clampSlackSettings,
  isDmChannel,
  isGroupChannel,
  type SlackAccess,
  type SlackBotSettings,
  type SlackChannel,
  type SlackChannelKind,
  type SlackLevel,
  type SlackMessage,
  type SlackSendMode,
  type SlackWake
} from '../../shared/slack'

const KEEP_MS = 90 * 24 * 3_600_000
const EVENTS_KEEP_MS = 7 * 24 * 3_600_000
const USER_TTL_MS = 24 * 3_600_000

export interface BotRow {
  id: string
  name: string
  description: string
  teamId?: string
  teamName?: string
  botUserId?: string
  botName?: string
  appHash: string // SHA-256 of the app token, to prevent duplicate Socket Mode connections in one workspace
  settings: SlackBotSettings
  createdAt: number
}

export interface ChannelPatch {
  id: string
  name?: string
  kind?: SlackChannelKind
  lastAt?: number
  inboundAt?: number
}

export interface CachedUser {
  id: string
  name: string
  isBot: boolean
  updatedAt: number
}

type Row = Record<string, string | number | null>
type Param = string | number | null

const text = (v: string | number | null | undefined): string => (v === null || v === undefined ? '' : String(v))
const num = (v: string | number | null | undefined): number | undefined => (typeof v === 'number' ? v : undefined)

const KINDS: readonly SlackChannelKind[] = ['channel', 'private', 'dm', 'mpim']
const kindOf = (raw: string, id: string): SlackChannelKind => {
  const k = KINDS.find((x) => x === raw)
  if (k) return k
  return id.startsWith('D') ? 'dm' : id.startsWith('G') ? 'private' : 'channel'
}

export class SlackStore {
  private db: DatabaseSync

  constructor(dir: string) {
    try {
      mkdirSync(dir, { recursive: true })
      this.db = new DatabaseSync(join(dir, 'slack.db'))
      this.db.exec('PRAGMA journal_mode = WAL')
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS bots (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          team_id TEXT,
          team_name TEXT,
          bot_user_id TEXT,
          bot_name TEXT,
          app_hash TEXT NOT NULL,
          settings TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS channels (
          bot_id TEXT NOT NULL,
          id TEXT NOT NULL,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          last_at INTEGER,
          inbound_at INTEGER,
          PRIMARY KEY (bot_id, id)
        );
        CREATE TABLE IF NOT EXISTS access (
          bot_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          channel TEXT NOT NULL,
          level TEXT NOT NULL,
          send TEXT NOT NULL,
          wake TEXT,
          PRIMARY KEY (bot_id, agent_id, channel)
        );
        CREATE TABLE IF NOT EXISTS messages (
          bot_id TEXT NOT NULL,
          channel TEXT NOT NULL,
          ts TEXT NOT NULL,
          thread_ts TEXT,
          from_bot INTEGER NOT NULL,
          user_id TEXT,
          user_name TEXT,
          text TEXT NOT NULL,
          at INTEGER NOT NULL,
          agent_id TEXT,
          edited INTEGER NOT NULL DEFAULT 0,
          deleted INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (bot_id, channel, ts)
        );
        CREATE INDEX IF NOT EXISTS slack_messages_by_channel ON messages (bot_id, channel, at);
        CREATE INDEX IF NOT EXISTS slack_messages_by_thread ON messages (bot_id, channel, thread_ts, at);
        CREATE TABLE IF NOT EXISTS users (
          bot_id TEXT NOT NULL,
          id TEXT NOT NULL,
          name TEXT NOT NULL,
          is_bot INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (bot_id, id)
        );
        CREATE TABLE IF NOT EXISTS events (
          bot_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS slack_events_by_bot ON events (bot_id, kind, at);
      `)
      this.db.prepare('DELETE FROM messages WHERE at < ?').run(Date.now() - KEEP_MS)
      this.db.prepare('DELETE FROM events WHERE at < ?').run(Date.now() - EVENTS_KEEP_MS)
    } catch (e) {
      console.error('[slack]', e)
      throw new UserError(L('core.slack.store.couldNotOpenData'))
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

  // ---------- bots ----------

  private botOf(r: Row): BotRow {
    let settings: Partial<SlackBotSettings> | undefined
    try {
      settings = JSON.parse(text(r['settings'])) as Partial<SlackBotSettings>
    } catch {
      settings = undefined
    }
    return {
      id: text(r['id']),
      name: text(r['name']),
      description: text(r['description']),
      ...(r['team_id'] ? { teamId: text(r['team_id']) } : {}),
      ...(r['team_name'] ? { teamName: text(r['team_name']) } : {}),
      ...(r['bot_user_id'] ? { botUserId: text(r['bot_user_id']) } : {}),
      ...(r['bot_name'] ? { botName: text(r['bot_name']) } : {}),
      appHash: text(r['app_hash']),
      settings: clampSlackSettings(settings),
      createdAt: num(r['created_at']) ?? 0
    }
  }

  bots(): BotRow[] {
    return this.all('SELECT * FROM bots ORDER BY created_at, id').map((r) => this.botOf(r))
  }

  bot(id: string): BotRow | undefined {
    const r = this.one('SELECT * FROM bots WHERE id = ?', id)
    return r ? this.botOf(r) : undefined
  }

  addBot(b: BotRow): void {
    this.run(
      'INSERT INTO bots (id, name, description, team_id, team_name, bot_user_id, bot_name, app_hash, settings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      b.id,
      b.name,
      b.description,
      b.teamId ?? null,
      b.teamName ?? null,
      b.botUserId ?? null,
      b.botName ?? null,
      b.appHash,
      JSON.stringify(b.settings),
      b.createdAt
    )
  }

  updateBot(
    id: string,
    patch: {
      name?: string
      description?: string
      teamId?: string
      teamName?: string
      botUserId?: string
      botName?: string
      appHash?: string
      settings?: SlackBotSettings
    }
  ): void {
    const cur = this.bot(id)
    if (!cur) return
    this.run(
      'UPDATE bots SET name = ?, description = ?, team_id = ?, team_name = ?, bot_user_id = ?, bot_name = ?, app_hash = ?, settings = ? WHERE id = ?',
      patch.name ?? cur.name,
      patch.description ?? cur.description,
      patch.teamId ?? cur.teamId ?? null,
      patch.teamName ?? cur.teamName ?? null,
      patch.botUserId ?? cur.botUserId ?? null,
      patch.botName ?? cur.botName ?? null,
      patch.appHash ?? cur.appHash,
      JSON.stringify(patch.settings ?? cur.settings),
      id
    )
  }

  removeBot(id: string): void {
    this.db.exec('BEGIN')
    try {
      for (const table of ['channels', 'access', 'messages', 'users', 'events']) this.run(`DELETE FROM ${table} WHERE bot_id = ?`, id)
      this.run('DELETE FROM bots WHERE id = ?', id)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  // ---------- channels ----------

  private channelOf(r: Row): SlackChannel {
    const id = text(r['id'])
    const lastAt = num(r['last_at'])
    const inboundAt = num(r['inbound_at'])
    return {
      id,
      name: text(r['name']) || id,
      kind: kindOf(text(r['kind']), id),
      ...(lastAt !== undefined ? { lastAt } : {}),
      ...(inboundAt !== undefined ? { inboundAt } : {})
    }
  }

  channels(botId: string): SlackChannel[] {
    return this.all('SELECT * FROM channels WHERE bot_id = ? ORDER BY COALESCE(last_at, 0) DESC, name', botId).map((r) => this.channelOf(r))
  }

  channel(botId: string, id: string): SlackChannel | undefined {
    const r = this.one('SELECT * FROM channels WHERE bot_id = ? AND id = ?', botId, id)
    return r ? this.channelOf(r) : undefined
  }

  upsertChannel(botId: string, p: ChannelPatch): void {
    if (!p.id) return
    const old = this.one('SELECT * FROM channels WHERE bot_id = ? AND id = ?', botId, p.id)
    const later = (a: number | undefined, b: number | undefined): number | null => (a === undefined ? (b ?? null) : b === undefined ? a : Math.max(a, b))
    const kind = p.kind ?? (old ? kindOf(text(old['kind']), p.id) : kindOf('', p.id))
    const nextName = p.name?.trim() && p.name.trim() !== p.id ? p.name.trim() : text(old?.['name']) || p.name?.trim() || p.id
    this.run(
      'INSERT OR REPLACE INTO channels (bot_id, id, name, kind, last_at, inbound_at) VALUES (?, ?, ?, ?, ?, ?)',
      botId,
      p.id,
      nextName,
      kind,
      later(num(old?.['last_at']), p.lastAt),
      later(num(old?.['inbound_at']), p.inboundAt)
    )
  }

  // ---------- access ----------

  access(botId: string): SlackAccess[] {
    return this.all('SELECT * FROM access WHERE bot_id = ? ORDER BY agent_id, channel', botId).map((r) => {
      const channel = text(r['channel'])
      return {
        agentId: text(r['agent_id']),
        channel,
        level: (r['level'] === 'reply' ? 'reply' : 'read') as SlackLevel,
        send: (r['send'] === 'auto' ? 'auto' : 'ask') as SlackSendMode,
        ...(isGroupChannel(channel) ? { wake: (r['wake'] === 'every' ? 'every' : 'called') as SlackWake } : {})
      }
    })
  }

  setAccess(botId: string, rows: readonly SlackAccess[]): void {
    this.db.exec('BEGIN')
    try {
      this.run('DELETE FROM access WHERE bot_id = ?', botId)
      for (const a of rows) this.run('INSERT OR REPLACE INTO access (bot_id, agent_id, channel, level, send, wake) VALUES (?, ?, ?, ?, ?, ?)', botId, a.agentId, a.channel, a.level, a.send, a.wake ?? null)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  setSend(botId: string, agentId: string, channel: string, send: SlackSendMode): void {
    this.run("UPDATE access SET send = ? WHERE bot_id = ? AND agent_id = ? AND channel = ? AND level = 'reply'", send, botId, agentId, channel)
  }

  hasAgent(agentId: string): boolean {
    return this.one('SELECT 1 AS x FROM access WHERE agent_id = ? LIMIT 1', agentId) !== undefined
  }

  dropAgent(agentId: string): void {
    this.run('DELETE FROM access WHERE agent_id = ?', agentId)
  }

  readable(botId: string, channel: string): boolean {
    if (isDmChannel(channel)) {
      return this.one('SELECT 1 AS x FROM access WHERE bot_id = ? AND (channel = ? OR channel = ?) LIMIT 1', botId, channel, ALL_DMS) !== undefined
    }
    return this.one('SELECT 1 AS x FROM access WHERE bot_id = ? AND channel = ? LIMIT 1', botId, channel) !== undefined
  }

  // ---------- messages ----------

  addMessage(botId: string, m: SlackMessage): boolean {
    return (
      this.run(
        'INSERT OR IGNORE INTO messages (bot_id, channel, ts, thread_ts, from_bot, user_id, user_name, text, at, agent_id, edited, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        botId,
        m.channel,
        m.ts,
        m.threadTs ?? null,
        m.fromBot ? 1 : 0,
        m.userId ?? null,
        m.userName ?? null,
        m.text,
        m.at,
        m.agentId ?? null,
        m.edited ? 1 : 0,
        m.deleted ? 1 : 0
      ) > 0
    )
  }

  private messageOf(r: Row): SlackMessage {
    return {
      ts: text(r['ts']),
      channel: text(r['channel']),
      ...(r['thread_ts'] ? { threadTs: text(r['thread_ts']) } : {}),
      fromBot: r['from_bot'] === 1,
      ...(r['user_id'] ? { userId: text(r['user_id']) } : {}),
      ...(r['user_name'] ? { userName: text(r['user_name']) } : {}),
      text: text(r['text']),
      at: num(r['at']) ?? 0,
      ...(r['agent_id'] ? { agentId: text(r['agent_id']) } : {}),
      ...(r['edited'] === 1 ? { edited: true } : {}),
      ...(r['deleted'] === 1 ? { deleted: true } : {})
    }
  }

  messages(botId: string, channel: string, limit: number): SlackMessage[] {
    return this.all('SELECT * FROM messages WHERE bot_id = ? AND channel = ? ORDER BY at DESC, ts DESC LIMIT ?', botId, channel, limit)
      .reverse()
      .map((r) => this.messageOf(r))
  }

  threadMessages(botId: string, channel: string, threadTs: string, limit: number): SlackMessage[] {
    return this.all('SELECT * FROM messages WHERE bot_id = ? AND channel = ? AND (ts = ? OR thread_ts = ?) ORDER BY at DESC, ts DESC LIMIT ?', botId, channel, threadTs, threadTs, limit)
      .reverse()
      .map((r) => this.messageOf(r))
  }

  message(botId: string, channel: string, ts: string): SlackMessage | undefined {
    const r = this.one('SELECT * FROM messages WHERE bot_id = ? AND channel = ? AND ts = ?', botId, channel, ts)
    return r ? this.messageOf(r) : undefined
  }

  setText(botId: string, channel: string, ts: string, nextText: string, edited = true): boolean {
    return this.run('UPDATE messages SET text = ?, edited = ? WHERE bot_id = ? AND channel = ? AND ts = ? AND deleted = 0', nextText, edited ? 1 : 0, botId, channel, ts) > 0
  }

  setDeleted(botId: string, channel: string, ts: string): boolean {
    return this.run('UPDATE messages SET deleted = 1 WHERE bot_id = ? AND channel = ? AND ts = ? AND deleted = 0', botId, channel, ts) > 0
  }

  botInThread(botId: string, channel: string, threadTs: string): boolean {
    return this.one('SELECT 1 AS x FROM messages WHERE bot_id = ? AND channel = ? AND from_bot = 1 AND (ts = ? OR thread_ts = ?) LIMIT 1', botId, channel, threadTs, threadTs) !== undefined
  }

  // ---------- users cache ----------

  user(botId: string, id: string, now = Date.now()): CachedUser | undefined {
    const r = this.one('SELECT * FROM users WHERE bot_id = ? AND id = ?', botId, id)
    if (!r) return undefined
    const updatedAt = num(r['updated_at']) ?? 0
    if (now - updatedAt > USER_TTL_MS) return undefined
    return { id: text(r['id']), name: text(r['name']) || id, isBot: r['is_bot'] === 1, updatedAt }
  }

  upsertUser(botId: string, u: { id: string; name: string; isBot: boolean }, now = Date.now()): void {
    this.run('INSERT OR REPLACE INTO users (bot_id, id, name, is_bot, updated_at) VALUES (?, ?, ?, ?, ?)', botId, u.id, u.name, u.isBot ? 1 : 0, now)
  }

  // ---------- daily counters ----------

  recordEvent(botId: string, kind: 'sent' | 'react', at = Date.now()): void {
    this.run('INSERT INTO events (bot_id, kind, at) VALUES (?, ?, ?)', botId, kind, at)
  }

  eventsSince(botId: string, kind: 'sent' | 'react', since: number): number {
    const r = this.one('SELECT COUNT(*) AS n FROM events WHERE bot_id = ? AND kind = ? AND at >= ?', botId, kind, since)
    return num(r?.['n']) ?? 0
  }
}
