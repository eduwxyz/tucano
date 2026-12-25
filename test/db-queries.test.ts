import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import type { Agent, Approval, Message, Run } from '../src/shared/types'

const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const run = (status: Run['status']): Run => ({ status, steps: [{ id: 's1', label: 'lendo', status: 'running' }] })
const msg = (id: string, conversationId: string, at: number, extra: Partial<Message> = {}): Message => ({ id, conversationId, author: { kind: 'agent', id: 'a1' }, text: id, at, ...extra })
const approval = (id: string, state: Approval['state']): Approval => ({ id, hash: id, agentId: 'a1', conversationId: 'c1', messageId: 'm1', connectorId: 'k', connectorName: 'K', tool: 't', args: {}, why: '', highRisk: false, state, createdAt: 1, expiresAt: Date.now() + 60_000 })

function seeded(): Db {
  const db = new Db(':memory:')
  for (const id of ['a1', 'a2', 'a3']) db.saveAgent(agent(id))
  db.createConversation({ id: 'c1', kind: 'channel', name: 'geral', members: ['a3', 'a1'] })
  db.createConversation({ id: 'c2', kind: 'dm', name: 'a2', members: ['a2'], threads: true })
  db.saveMessage(msg('m1', 'c1', 1, { run: run('working') }))
  db.saveMessage(msg('m2', 'c1', 2, { run: run('done') }))
  db.saveMessage(msg('m3', 'c2', 3, { run: run('waiting_approval') }))
  db.saveMessage(msg('m4', 'c2', 4))
  for (const id of ['m1', 'm2', 'm3']) db.recordActivity(db.message(id)!, null)
  return db
}

describe('reading just what is asked', () => {
  it('one conversation, the same as in the full list', () => {
    const db = seeded()
    for (const c of db.conversations()) expect(db.conversation(c.id)).toEqual(c)
    expect(db.conversation('c1')).toMatchObject({ members: ['a3', 'a1'], unread: 1 }) // members in the order they joined
    expect(db.conversation('c2')).toMatchObject({ unread: 1 })
    expect(db.conversation('c2')?.threads).toBeUndefined() // a DM is a chat, whatever it was set to before
    expect(db.conversation('nope')).toBeUndefined()
    db.markRead('c1')
    expect(db.conversation('c1')?.unread).toBe(0)
  })

  it('the replies by the state of their run', () => {
    const db = seeded()
    expect(db.messagesWithRun(['working']).map((m) => m.id)).toEqual(['m1'])
    expect(db.messagesWithRun(['working', 'waiting_approval']).map((m) => m.id)).toEqual(['m1', 'm3'])
    expect(db.messagesWithRun([])).toEqual([])
  })

  it('a start marks only the working replies as interrupted', () => {
    const db = seeded()
    expect(db.interruptStaleRuns()).toHaveLength(1)
    expect(db.message('m1')?.run).toMatchObject({ status: 'interrupted', steps: [{ status: 'error' }] })
    expect(db.message('m2')?.run?.status).toBe('done')
    expect(db.message('m3')?.run?.status).toBe('waiting_approval')
    expect(db.interruptStaleRuns()).toHaveLength(0)
  })

  it('the pending approvals, counted', () => {
    const db = seeded()
    db.createApproval(approval('p1', 'pending'))
    db.createApproval(approval('p2', 'pending'))
    db.createApproval(approval('d1', 'refused'))
    expect(db.pendingApprovals()).toBe(2)
    db.decideApproval('p1', 'approved')
    expect(db.pendingApprovals()).toBe(db.approvals().filter((a) => a.state === 'pending').length)
  })

  it('one artifact by its id', () => {
    const db = seeded()
    const a = { id: 'f1', agentId: 'a1', conversationId: 'c1', messageId: 'm1', kind: 'file' as const, name: 'notas.md', title: 'Notas', source: 'x', size: 3, createdAt: 5 }
    db.saveArtifact(a)
    db.saveArtifact({ ...a, id: 'f2', name: 'outro.md' })
    expect(db.artifact('f1')).toEqual(a)
    expect(db.artifact('f1')).toEqual(db.artifacts().find((x) => x.id === 'f1'))
    expect(db.artifact('nope')).toBeUndefined()
  })
})

const plan = (raw: DatabaseSync, sql: string): string => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join(' | ')
const rawOf = (db: Db): DatabaseSync => (db as unknown as { db: DatabaseSync }).db

// The plan of the query a method of Db sends, as it sends it.
function planOf(db: Db, ask: () => unknown): string {
  const raw = rawOf(db)
  const { prepare } = raw
  const sent: string[] = []
  raw.prepare = (sql, options) => (sent.push(sql), prepare.call(raw, sql, options))
  try {
    ask()
  } finally {
    raw.prepare = prepare
  }
  expect(sent).toHaveLength(1)
  return plan(raw, sent[0]!)
}
// With statistics, some versions of SQLite go to the last replies of each conversation or thread instead: as good.
const QUIET_PLAN = /SEARCH messages USING INDEX messages_(by_thread_id|recent_threads) \(.*SEARCH r USING INDEX sqlite_autoindex_messages_1 \(id=\?\)/
const RETRY_PLAN = 'SCAN messages USING INDEX messages_retry' // every reply waiting to try again: a handful

describe('indexes for what runs often', () => {
  it('an existing database gains them, keeps its data, and the hot queries use them', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tucano-idx-')), 'tucano.db')
    // A database from before the indexes: those migrations undone (and the ones after them: cls_auto, the Antigravity rename, the delegations and tasks tables, the harness keys, the jobs table, the agent replies index, the Tuca's limit and the accounts each person connects and where the browsers are signed in and the usage data's ids, which have nothing to undo), with messages in it.
    const db0 = new Db(file)
    db0.saveAgent(agent('a1'))
    db0.createConversation({ id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] })
    db0.saveMessage(msg('root', 'c1', 1))
    db0.saveMessage(msg('reply', 'c1', 2, { threadId: 'root' }))
    db0.close()
    const raw = new DatabaseSync(file)
    const { user_version } = raw.prepare('PRAGMA user_version').get() as { user_version: number }
    raw.exec(`DROP INDEX messages_by_thread_id; DROP INDEX messages_by_author; DROP INDEX receipts_by_message; DROP INDEX messages_retry; ALTER TABLE connector_tools DROP COLUMN cls_auto; PRAGMA user_version = ${user_version - 21}`)
    expect(plan(raw, "SELECT conversation_id FROM messages WHERE author_kind = 'agent' AND author_id = 'a1' ORDER BY at DESC LIMIT 1")).toContain('SCAN messages')
    raw.close()

    const db = new Db(file)
    expect(db.message('reply')?.threadId).toBe('root')
    expect(db.lastConversationOf('a1')).toBe('c1')
    expect(db.quietThreads(10, 0).map((t) => t.id)).toEqual(['root'])
    db.close()

    const after = new DatabaseSync(file)
    expect((after.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(user_version)
    expect(plan(after, "SELECT conversation_id FROM messages WHERE author_kind = 'agent' AND author_id = 'a1' ORDER BY at DESC LIMIT 1")).toContain('messages_by_author')
    expect(plan(after, "SELECT COALESCE(ROUND(SUM(output_tokens)), 0) FROM receipts WHERE message_id = 'm1'")).toContain('receipts_by_message')
    after.close()
    const again = new Db(file)
    expect(planOf(again, () => again.quietThreads(10, 0))).toMatch(QUIET_PLAN)
    expect(planOf(again, () => again.retryingIn('c1'))).toBe(RETRY_PLAN)
    again.close()
  })

  it('the replies Execuções reads come from their own index, already in order', () => {
    const inner = (seeded() as unknown as { db: DatabaseSync }).db

    const read = plan(inner, "SELECT id FROM messages WHERE author_kind = 'agent' AND run IS NOT NULL AND at >= 1 ORDER BY at DESC, id DESC")

    expect(read).toContain('messages_agent_replies')
    expect(read).not.toContain('TEMP B-TREE')
  })

  it('a query asked again reuses its compiled statement, which holds nothing between uses', () => {
    const db = seeded()
    const inner = (db as unknown as { db: DatabaseSync }).db
    expect(inner.prepare('SELECT * FROM messages WHERE id = ?')).toBe(inner.prepare('SELECT * FROM messages WHERE id = ?'))
    expect(db.message('m1')?.id).toBe('m1')
    expect(db.message('m2')?.id).toBe('m2')
    expect(inner.isTransaction).toBe(false)
    db.tx(() => db.saveMessage(msg('m5', 'c1', 5))) // a write right after a get still goes through
    expect(db.message('m5')?.text).toBe('m5')
  })
})

// Asked by the clocks (memory.sweep each minute, a routine that waits for quiet each 30 seconds), with nobody there.
describe('what is read while nothing happens', () => {
  // The answer worked out from every reply ever written, as it was until 0.9.0.
  const fromEveryReply = (db: Db, before: number, since: number): { id: string; conversationId: string; last: number }[] =>
    rawOf(db)
      .prepare(
        `SELECT r.id, r.conversation_id AS conversationId, t.last, COALESCE(json_extract(r.thread_summary, '$.until'), 0) AS until
         FROM (SELECT thread_id, MAX(at) AS last FROM messages WHERE thread_id IS NOT NULL AND author_kind != 'system' GROUP BY thread_id) t
         CROSS JOIN messages r ON r.id = t.thread_id
         WHERE r.thread_id IS NULL AND t.last < ? AND t.last > ? AND t.last > until ORDER BY t.last`
      )
      .all(before, since)
      .map((r) => ({ id: String(r['id']), conversationId: String(r['conversationId']), last: Number(r['last']) }))

  // The same numbers in every run.
  const dice = (seed: number) => (n: number): number => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % n
  }

  // Threads whose replies fall on the same few moments, in no order, so that windows start and end right on them:
  // a clock that went back, an import with one date for everything. Some end in a note from the system, some lost
  // their first message, hang from a reply, or have a summary up to some moment.
  function manyThreads(): Db {
    const db = seeded()
    const roll = dice(7)
    db.tx(() => {
      for (let t = 0; t < 400; t++) {
        const id = `t${t}`
        const c = `c${1 + roll(2)}`
        const imported = roll(8) === 0 ? roll(300) : undefined
        db.saveMessage(msg(id, c, imported ?? roll(300), roll(20) === 0 ? { threadId: 't0' } : {}))
        for (let i = roll(7); i > 0; i--) {
          const system = roll(4) === 0
          db.saveMessage(msg(`${id}-${i}`, c, (imported ?? roll(300)) + (system ? roll(40) : 0), { threadId: id, ...(system ? { author: { kind: 'system' } } : {}) }))
        }
        if (roll(3) === 0) db.setThreadSummary(id, 'até aqui', roll(300))
        if (roll(15) === 0) rawOf(db).prepare('DELETE FROM messages WHERE id = ?').run(id)
      }
    })
    return db
  }

  it('the quiet threads of a window, each by what decides it', () => {
    const db = seeded()
    const thread = (id: string, replies: [at: number, system?: 'system'][], until?: number): void => {
      db.saveMessage(msg(id, 'c1', 5))
      replies.forEach(([at, system], i) => db.saveMessage(msg(`${id}-${i}`, 'c1', at, { threadId: id, ...(system ? { author: { kind: 'system' } } : {}) })))
      if (until !== undefined) db.setThreadSummary(id, 'até aqui', until)
    }
    thread('inside', [[20], [150]])
    thread('at-since', [[100]])
    thread('just-after-since', [[101]])
    thread('at-before', [[200]])
    thread('just-before-before', [[199]])
    thread('still-going', [[150], [250]])
    thread('long-quiet', [[20], [30]])
    thread('ends-in-a-note', [[150], [250, 'system']]) // the note isn't something said
    thread('only-a-note', [[20], [150, 'system']])
    thread('summarized', [[150]], 150)
    thread('said-more', [[140], [160]], 150)
    thread('clock-went-back', [[170], [60]])
    thread('no-first-message', [[150]])
    rawOf(db).exec("DELETE FROM messages WHERE id = 'no-first-message'")

    expect(db.quietThreads(200, 100).map((t) => [t.id, t.last])).toEqual([['just-after-since', 101], ['ends-in-a-note', 150], ['inside', 150], ['said-more', 160], ['clock-went-back', 170], ['just-before-before', 199]])
    expect(db.quietThreads(200, 100)).toEqual(fromEveryReply(db, 200, 100))
  })

  it('the quiet threads of any window, the same as reading every reply', () => {
    const db = manyThreads()
    const roll = dice(11)
    let found = 0
    for (let i = 0; i < 1_500; i++) {
      const since = roll(340) - 20
      const before = since + roll(i % 3 ? 60 : 340) - 5 // some end before they start
      const threads = db.quietThreads(before, since)
      expect(threads, `after ${since}, before ${before}`).toEqual(fromEveryReply(db, before, since))
      found += threads.length
    }
    expect(found).toBeGreaterThan(10_000)
  })

  it('whether a reply waits to try again, in its own conversation only', () => {
    const db = seeded()
    expect(db.retryingIn('c1')).toBe(false)
    db.saveMessage(msg('failed', 'c1', 10, { run: { status: 'failed', steps: [], retryAt: 99 } }))
    expect(['c1', 'c2', 'nope'].map((c) => db.retryingIn(c))).toEqual([true, false, false])
    db.saveMessage(msg('failed', 'c1', 10, { run: { status: 'failed', steps: [] } })) // it tried
    expect(db.retryingIn('c1')).toBe(false)
  })

  // With and without statistics, and with more indexes to pick from.
  const more = `
    CREATE INDEX IF NOT EXISTS messages_active_run ON messages (json_extract(run, '$.status'), at) WHERE run IS NOT NULL AND json_extract(run, '$.status') <> 'done';
    CREATE INDEX IF NOT EXISTS messages_said_at ON messages (conversation_id, COALESCE(json_extract(run, '$.endedAt'), at));
    CREATE INDEX IF NOT EXISTS messages_queued ON messages (at) WHERE send_mode = 'queue';`
  const shapes = { 'as it is': '', 'statistics': 'ANALYZE', 'more indexes': more, 'more indexes and statistics': `${more} ANALYZE` }

  it.each(Object.entries(shapes))('both go through their indexes: %s', (_, shape) => {
    const db = manyThreads()
    rawOf(db).exec(shape)
    expect(planOf(db, () => db.quietThreads(200, 100))).toMatch(QUIET_PLAN)
    expect(planOf(db, () => db.retryingIn('c1'))).toBe(RETRY_PLAN)
    db.saveMessage(msg('waits', 'c1', 1, { run: { status: 'failed', steps: [], retryAt: 99 } }))
    rawOf(db).exec(shape)
    expect(planOf(db, () => db.retryingIn('c1'))).toBe(RETRY_PLAN)
  })

  it.each(Object.entries(shapes))('only the replies of the window are opened: %s', (_, shape) => {
    const db = manyThreads()
    const raw = rawOf(db)
    raw.exec(shape)
    let opened = 0
    raw.function('opened', (kind) => (opened++, kind))
    // Stands in for the table on this connection: reading who wrote a message, which no index of threads has, is counted.
    raw.exec('CREATE TEMP VIEW messages AS SELECT id, conversation_id, thread_id, thread_summary, at, opened(author_kind) AS author_kind FROM main.messages')

    expect(db.quietThreads(400, 280).length).toBeGreaterThan(0)

    const replies = (where: string): number => Number(raw.prepare(`SELECT COUNT(*) AS n FROM main.messages WHERE thread_id IS NOT NULL AND ${where}`).get()!['n'])
    expect(opened).toBe(replies('at > 280'))
    expect(opened).toBeLessThan(replies('1') / 5)
  })
})
