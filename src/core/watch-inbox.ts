// The watch's "Respostas": the finished replies kept for a person (db-inbox.ts), cut for the wrist.
// Every row is checked again for who may read it, so a person never gets more than the app shows them.
import type { Person } from '../shared/types'
import type { WatchRepliesSummary, WatchReplyItem, WatchReplyPage } from '../shared/watch'
import type { Db } from './db'
import type { InboxRow } from './db-inbox'
import type { People } from './people'
import { leadOf, plainText, readableMessage, readMinutes, replyBlocks, sentences, spokenParts, withoutLinks } from './watch-reply'

const UNREAD_MAX = 50
const READ_PAGE = 20
const BRIEF_MAX = 320

// One row as the watch lists it, or null when the message is gone, empty, or not this person's to read.
export function toItem(db: Db, people: People, person: Person, row: InboxRow): WatchReplyItem | null {
  const m = readableMessage(db, people, person, row.messageId)
  if (!m || !m.text.trim()) return null
  const blocks = replyBlocks(m.text)
  return { id: m.id, agentId: row.agentId, at: m.at, lead: withoutLinks(leadOf(blocks), true), minutes: readMinutes(spokenParts(blocks)), routine: row.routine, unread: row.unread }
}

// An unread row that can't be shown is marked read, so it stops counting.
const items = (db: Db, people: People, person: Person, rows: InboxRow[]): WatchReplyItem[] => rows.flatMap((r) => {
  const it = toItem(db, people, person, r)
  if (!it && r.unread) db.markReplyRead(person.id, r.messageId)
  return it ? [it] : []
})

// The first page: every unread reply (up to 50), then the last week's read ones, 20 at a time; with `before`, only read ones older than it.
export function inboxPage(db: Db, people: People, person: Person, o: { before?: number; agentId?: string }): WatchReplyPage {
  const out: WatchReplyItem[] = []
  if (o.before === undefined) out.push(...items(db, people, person, db.inboxRows(person.id, { ...(o.agentId ? { agentId: o.agentId } : {}), unread: true, limit: UNREAD_MAX })))
  const read: WatchReplyItem[] = []
  let before = o.before
  let more = false
  // Rows that can't be shown are dropped, so go on until the page is full or the week is over.
  while (read.length < READ_PAGE) {
    const rows = db.inboxRows(person.id, { ...(before !== undefined ? { before } : {}), ...(o.agentId ? { agentId: o.agentId } : {}), unread: false, limit: READ_PAGE + 1 })
    more = rows.length > READ_PAGE
    const page = rows.slice(0, READ_PAGE)
    for (const it of items(db, people, person, page)) if (read.length < READ_PAGE) read.push(it)
    if (!more || !page.length) break
    before = page[page.length - 1]!.at
  }
  return { items: [...out, ...read], more }
}

// What the state carries: how many are unread and the newest of them. Polled every 20 s, so it reads
// the newest unread rows in small batches and stops at the first one that can be shown.
export function repliesSummary(db: Db, people: People, person: Person): WatchRepliesSummary {
  const s = db.inboxSummary(person.id)
  if (!s.unread) return { unread: 0, latest: null }
  let latest: WatchReplyItem | null = null
  while (!latest) {
    const rows = db.inboxRows(person.id, { unread: true, limit: 5 })
    if (!rows.length) break
    // Rows that can't be shown are marked read, so the next batch goes on past them.
    for (const r of rows) {
      const it = toItem(db, people, person, r)
      if (it) {
        latest = it
        break
      }
      db.markReplyRead(person.id, r.messageId)
    }
  }
  return { unread: db.inboxSummary(person.id).unread, latest }
}

// What a brief says aloud: the agent's name and the first sentences of the first paragraph, up to ~320 characters.
export function briefText(agentName: string, text: string): string {
  const blocks = replyBlocks(text)
  const first = blocks.find((b) => b.kind === 'p') ?? blocks.find((b) => b.kind !== 'code')
  const all = first ? sentences(plainText(first.text)) : []
  let body = ''
  for (const s of all) {
    const next = body ? `${body} ${s}` : s
    if (next.length > BRIEF_MAX) break
    body = next
  }
  if (!body && all[0]) body = `${all[0].slice(0, BRIEF_MAX - 1).replace(/\s+\S*$/, '')}…` // one long sentence: cut at a word
  return withoutLinks(`${agentName}. ${body}`.trim())
}
