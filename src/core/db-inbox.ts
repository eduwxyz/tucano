// The watch's reply inbox (reply_inbox): every finished agent reply meant for a person, with its own
// read state, kept a week once read. Rows in, rows out: who may read a reply is checked by the caller
// (watch-inbox.ts). Db (db.ts) hands its handle to these.
import type { DatabaseSync } from 'node:sqlite'

export const INBOX_KEEP_MS = 7 * 24 * 60 * 60 * 1000
export const UNREAD_KEEP_MS = 30 * 24 * 60 * 60 * 1000

export interface InboxRow {
  messageId: string
  conversationId: string
  agentId: string | null
  at: number
  routine: boolean
  unread: boolean
}

type Row = Record<string, unknown>

const toRow = (r: Row): InboxRow => ({
  messageId: String(r['message_id']),
  conversationId: String(r['conversation_id']),
  agentId: typeof r['agent_id'] === 'string' ? r['agent_id'] : null,
  at: Number(r['at']),
  routine: Number(r['routine']) === 1,
  unread: r['read_at'] === null || r['read_at'] === undefined
})

// Keeps an agent's finished reply for each person; one that is empty, missing or not an agent's is skipped.
// Those already looking at its conversation (`seen`) get it as read.
export function keepReply(db: DatabaseSync, messageId: string, personIds: string[], routine: boolean, now: number, seen: string[] = []): void {
  if (!personIds.length) return
  const m = db.prepare("SELECT conversation_id, author_id, at, text FROM messages WHERE id = ? AND author_kind = 'agent'").get(messageId) as Row | undefined
  if (!m || !String(m['text'] ?? '').trim()) return
  const insert = db.prepare('INSERT OR IGNORE INTO reply_inbox (person_id, message_id, conversation_id, agent_id, at, routine, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  // Read rows go after a week; unread ones after a month, so a person who never reads doesn't keep them forever.
  const prune = db.prepare('DELETE FROM reply_inbox WHERE person_id = ? AND ((read_at IS NOT NULL AND at < ?) OR at < ?)')
  const watching = new Set(seen)
  for (const p of new Set(personIds)) {
    insert.run(p, messageId, String(m['conversation_id']), typeof m['author_id'] === 'string' ? m['author_id'] : null, Number(m['at']), routine ? 1 : 0, watching.has(p) ? now : null)
    prune.run(p, now - INBOX_KEEP_MS, now - UNREAD_KEEP_MS)
  }
}

// Unread rows (newest first), or read ones of the last week, older than `before` when given.
export function inboxRows(db: DatabaseSync, personId: string, o: { before?: number; agentId?: string; unread: boolean; limit: number; now: number }): InboxRow[] {
  const where = ['person_id = ?']
  const args: (string | number)[] = [personId]
  if (o.unread) where.push('read_at IS NULL')
  else {
    where.push('read_at IS NOT NULL', 'at >= ?')
    args.push(o.now - INBOX_KEEP_MS)
    if (o.before !== undefined) {
      where.push('at < ?')
      args.push(o.before)
    }
  }
  if (o.agentId) {
    where.push('agent_id = ?')
    args.push(o.agentId)
  }
  const rows = db.prepare(`SELECT * FROM reply_inbox WHERE ${where.join(' AND ')} ORDER BY at DESC, message_id DESC LIMIT ?`).all(...args, o.limit) as Row[]
  return rows.map(toRow)
}

export function inboxSummary(db: DatabaseSync, personId: string): { unread: number; latestId: string | null } {
  const n = db.prepare('SELECT COUNT(*) AS n FROM reply_inbox WHERE person_id = ? AND read_at IS NULL').get(personId) as Row
  const latest = db.prepare('SELECT message_id FROM reply_inbox WHERE person_id = ? AND read_at IS NULL ORDER BY at DESC, message_id DESC LIMIT 1').get(personId) as Row | undefined
  return { unread: Number(n['n']), latestId: latest ? String(latest['message_id']) : null }
}

// Marks one reply read; its conversation, or undefined when this person has no such row.
export function markReplyRead(db: DatabaseSync, personId: string, messageId: string, now: number): string | undefined {
  const r = db.prepare('SELECT conversation_id FROM reply_inbox WHERE person_id = ? AND message_id = ?').get(personId, messageId) as Row | undefined
  if (!r) return undefined
  db.prepare('UPDATE reply_inbox SET read_at = ? WHERE person_id = ? AND message_id = ? AND read_at IS NULL').run(now, personId, messageId)
  return String(r['conversation_id'])
}

// Marks every unread reply read, or only those up to `upTo` (what the person had seen).
export function markAllRepliesRead(db: DatabaseSync, personId: string, now: number, upTo?: number): { conversations: string[]; count: number } {
  const upToSql = upTo === undefined ? '' : ' AND at <= ?'
  const args: number[] = upTo === undefined ? [] : [upTo]
  const rows = db.prepare(`SELECT conversation_id, COUNT(*) AS n FROM reply_inbox WHERE person_id = ? AND read_at IS NULL${upToSql} GROUP BY conversation_id`).all(personId, ...args) as Row[]
  db.prepare(`UPDATE reply_inbox SET read_at = ? WHERE person_id = ? AND read_at IS NULL${upToSql}`).run(now, personId, ...args)
  return { conversations: rows.map((r) => String(r['conversation_id'])), count: rows.reduce((n, r) => n + Number(r['n']), 0) }
}

export function unreadRepliesIn(db: DatabaseSync, personId: string, conversationId: string): number {
  return Number((db.prepare('SELECT COUNT(*) AS n FROM reply_inbox WHERE person_id = ? AND conversation_id = ? AND read_at IS NULL').get(personId, conversationId) as Row)['n'])
}

// Reading a conversation on the computer clears what the watch holds for it (up to now).
export function readConversationReplies(db: DatabaseSync, personId: string, conversationId: string, now: number): void {
  db.prepare('UPDATE reply_inbox SET read_at = ? WHERE person_id = ? AND conversation_id = ? AND read_at IS NULL AND at <= ?').run(now, personId, conversationId, now)
}
