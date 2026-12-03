// The watch's reply inbox (src/core/db-inbox.ts, src/core/watch-inbox.ts): who keeps a reply, what is
// read, and what the watch lists. A real temp database.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { INBOX_KEEP_MS } from '../src/core/db-inbox'
import { People } from '../src/core/people'
import { briefText, inboxPage, repliesSummary } from '../src/core/watch-inbox'
import type { Agent, Message, Person } from '../src/shared/types'

const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000000, used: 0, grants: {}, memory: 'read', computer: false, archived: false })
const bia: Person = { id: 'bia', name: 'Bia', role: 'admin', about: '' }
const caio: Person = { id: 'caio', name: 'Caio', role: 'admin', about: '' }

function setup(): Db {
  const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-watch-inbox-')), 'test.db'))
  db.saveAgent(agent('lia'))
  for (const c of ['c1', 'c2']) db.createConversation({ id: c, kind: 'channel', name: c, members: ['lia'] })
  db.addPerson(bia)
  db.addPerson(caio)
  return db
}
const reply = (db: Db, id: string, at: number, text = 'Pronto, terminei.', conversationId = 'c1', author: Message['author'] = { kind: 'agent', id: 'lia' }): string => {
  db.saveMessage({ id, conversationId, author, text, at })
  return id
}

describe('reply_inbox', () => {
  it('keeps a finished agent reply for each person once, and skips empty or non-agent messages', () => {
    const db = setup()
    const t = Date.now()
    db.keepReply(reply(db, 'a', t), ['bia', 'caio', 'bia'], false)
    db.keepReply(reply(db, 'empty', t, '  '), ['bia'], false)
    db.keepReply(reply(db, 'person', t, 'oi', 'c1', { kind: 'person', id: 'bia' }), ['bia'], false)
    db.keepReply('missing', ['bia'], false)
    db.keepReply('a', [], false)
    expect(db.inboxRows('bia', { unread: true, limit: 10 }).map((r) => r.messageId)).toEqual(['a'])
    expect(db.inboxRows('caio', { unread: true, limit: 10 }).map((r) => r.messageId)).toEqual(['a'])
    db.keepReply('a', ['bia'], false) // again: still one row
    expect(db.inboxSummary('bia').unread).toBe(1)
  })

  it('keeps it as already read for whoever is looking at that conversation', () => {
    const db = setup()
    db.keepReply(reply(db, 'a', Date.now()), ['bia', 'caio'], true, ['caio'])
    expect(db.inboxSummary('bia').unread).toBe(1)
    expect(db.inboxSummary('caio').unread).toBe(0)
    expect(db.inboxRows('caio', { unread: false, limit: 10 })[0]).toMatchObject({ messageId: 'a', routine: true, unread: false })
  })

  it('marks one read for the person who has it, and says which conversation; another person\'s stays', () => {
    const db = setup()
    const t = Date.now()
    db.keepReply(reply(db, 'a', t, 'x', 'c1'), ['bia', 'caio'], false)
    expect(db.markReplyRead('bia', 'a')).toBe('c1')
    expect(db.markReplyRead('bia', 'nope')).toBeUndefined()
    expect(db.inboxSummary('bia')).toEqual({ unread: 0, latestId: null })
    expect(db.inboxSummary('caio')).toEqual({ unread: 1, latestId: 'a' })
  })

  it('marks all read, or only those up to a time (what the person had seen)', () => {
    const db = setup()
    const t = Date.now() - 10_000
    db.keepReply(reply(db, 'a', t, 'x', 'c1'), ['bia'], false)
    db.keepReply(reply(db, 'b', t + 1000, 'x', 'c2'), ['bia'], false)
    db.keepReply(reply(db, 'c', t + 2000, 'x', 'c2'), ['bia'], false)
    expect(db.markAllRepliesRead('bia', t + 1000)).toEqual({ conversations: expect.arrayContaining(['c1', 'c2']), count: 2 })
    expect(db.inboxSummary('bia')).toEqual({ unread: 1, latestId: 'c' })
    expect(db.markAllRepliesRead('bia')).toEqual({ conversations: ['c2'], count: 1 })
    expect(db.markAllRepliesRead('bia')).toEqual({ conversations: [], count: 0 })
  })

  it('counts unread per conversation, newest first', () => {
    const db = setup()
    const t = Date.now() - 10_000
    db.keepReply(reply(db, 'a', t, 'x', 'c1'), ['bia'], false)
    db.keepReply(reply(db, 'b', t + 1, 'x', 'c1'), ['bia'], false)
    db.keepReply(reply(db, 'c', t + 2, 'x', 'c2'), ['bia'], false)
    expect(db.unreadRepliesIn('bia', 'c1')).toBe(2)
    expect(db.unreadRepliesIn('bia', 'c2')).toBe(1)
    expect(db.unreadRepliesIn('caio', 'c1')).toBe(0)
    expect(db.inboxRows('bia', { unread: true, limit: 10 }).map((r) => r.messageId)).toEqual(['c', 'b', 'a'])
    expect(db.inboxSummary('bia')).toEqual({ unread: 3, latestId: 'c' })
  })

  it('lists read ones only inside the last week, and pages them with `before`', () => {
    const db = setup()
    const now = Date.now()
    db.keepReply(reply(db, 'old', now - INBOX_KEEP_MS - 5000, 'x'), ['bia'], false, ['bia'])
    db.keepReply(reply(db, 'r1', now - 3000, 'x'), ['bia'], false, ['bia'])
    db.keepReply(reply(db, 'r2', now - 2000, 'x'), ['bia'], false, ['bia'])
    expect(db.inboxRows('bia', { unread: false, limit: 10 }).map((r) => r.messageId)).toEqual(['r2', 'r1'])
    expect(db.inboxRows('bia', { unread: false, limit: 10, before: now - 2000 }).map((r) => r.messageId)).toEqual(['r1'])
  })

  it('only the agent asked for when an agent is given', () => {
    const db = setup()
    db.saveAgent(agent('dora'))
    const t = Date.now()
    db.keepReply(reply(db, 'a', t), ['bia'], false)
    db.keepReply(reply(db, 'b', t + 1, 'x', 'c1', { kind: 'agent', id: 'dora' }), ['bia'], false)
    expect(db.inboxRows('bia', { unread: true, limit: 10, agentId: 'dora' }).map((r) => r.messageId)).toEqual(['b'])
  })
})

describe('what the watch shows of the inbox', () => {
  it('lists unread first, then read, each cut to a lead and a reading time', () => {
    const db = setup()
    const people = new People(db)
    const t = Date.now() - 10_000
    db.keepReply(reply(db, 'read', t, 'Antiga. Segunda frase.'), ['bia'], false, ['bia'])
    db.keepReply(reply(db, 'new', t + 5000, '**Pronto!** Terminei o relatório. Veja https://example.com/x'), ['bia'], false)
    const page = inboxPage(db, people, bia, {})
    expect(page.items.map((i) => [i.id, i.unread])).toEqual([['new', true], ['read', false]])
    expect(page.items[0]).toMatchObject({ agentId: 'lia', minutes: 1, lead: 'Pronto!' })
    expect(page.more).toBe(false)
    const s = repliesSummary(db, people, bia)
    expect(s.unread).toBe(1)
    expect(s.latest?.id).toBe('new')
    expect(repliesSummary(db, people, caio)).toEqual({ unread: 0, latest: null })
  })

  it('marks read a reply that vanished, so it stops counting', () => {
    const db = setup()
    const people = new People(db)
    const t = Date.now() - 1000
    db.keepReply(reply(db, 'a', t), ['bia'], false)
    db.saveMessage({ id: 'a', conversationId: 'c1', author: { kind: 'agent', id: 'lia' }, text: ' ', at: t }) // emptied afterwards
    expect(repliesSummary(db, people, bia)).toEqual({ unread: 0, latest: null })
  })
})

describe('briefText', () => {
  it('says the agent name and the first sentences of the first paragraph, up to about 320 characters', () => {
    expect(briefText('Lia', '# Título\n\nTerminei. Tudo certo.\n\nOutro parágrafo.')).toBe('Lia. Terminei. Tudo certo.')
    const long = Array.from({ length: 30 }, (_, i) => `Frase número ${i}.`).join(' ')
    const out = briefText('Lia', long)
    expect(out.length).toBeLessThanOrEqual(330)
    expect(out.endsWith('.')).toBe(true)
  })

  it('cuts one very long sentence at a word and leaves links out', () => {
    expect(briefText('Lia', 'palavra '.repeat(80)).endsWith('…')).toBe(true)
    expect(briefText('Lia', 'Abri https://github.com/o/r/pull/413 agora.')).toBe('Lia. Abri PR 413 agora.')
  })
})
