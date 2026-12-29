import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { Agent, Message, Run, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { Wiki } from '../src/core/wiki'
import { WikiCurator } from '../src/core/wiki-curator'

// What was said since a moment, and the question that waits, are asked at every message. Both used to open every
// message of the conversation; now the old ones come from two small indexes. The answers must not change.

const MIN = 60_000
const NOW = 1_760_000_000_000
const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const rawOf = (db: Db): DatabaseSync => (db as unknown as { db: DatabaseSync }).db
// The same numbers in every run.
const dice = (seed: number) => (): number => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff

// The two questions as they were asked before, on the index they went through.
const saidBefore = (raw: DatabaseSync, c: string, at: number): string[] =>
  (raw.prepare(`SELECT id FROM messages INDEXED BY messages_by_conversation WHERE conversation_id = ? AND MAX(COALESCE(json_extract(run, '$.endedAt'), at), COALESCE(edited_at, 0)) > ? ORDER BY at`).all(c, at) as { id: string }[]).map((r) => r.id)
const waitingBefore = (raw: DatabaseSync, c: string, thread: string | null): string | undefined =>
  (raw.prepare(`SELECT id FROM messages INDEXED BY messages_by_thread WHERE conversation_id = ? AND ${thread === null ? 'thread_id IS NULL' : 'thread_id = ?'} AND json_extract(run, '$.status') = 'waiting_input' ORDER BY at DESC LIMIT 1`).get(...(thread === null ? [c] : [c, thread])) as { id: string } | undefined)?.id

// #1038's, by an outside contributor: a database may have them too.
const OTHERS = `
  CREATE INDEX messages_active_run ON messages (json_extract(run, '$.status'), at) WHERE run IS NOT NULL AND json_extract(run, '$.status') <> 'done';
  CREATE INDEX messages_said_at ON messages (conversation_id, COALESCE(json_extract(run, '$.endedAt'), at));
  CREATE INDEX messages_queued ON messages (at) WHERE send_mode = 'queue';`

function empty(file = ':memory:'): Db {
  const db = new Db(file)
  for (const id of ['a1', 'a2']) db.saveAgent(agent(id))
  for (const id of ['c1', 'c2']) db.createConversation({ id, kind: 'channel', name: id, members: ['a1', 'a2'] })
  return db
}

// Conversations with everything that puts a message's end, or its last word, away from when it was written.
function fill(db: Db, n: number, rnd: () => number): Message[] {
  const all: Message[] = []
  const roots: Record<string, string[]> = { c1: [], c2: [] }
  let clock = NOW
  db.tx(() => {
    for (let i = 0; i < n; i++) {
      const x = rnd()
      // mostly forward; sometimes the same moment again, sometimes back (a clock set right, history brought from elsewhere)
      clock += x < 0.1 ? 0 : x < 0.13 ? -Math.floor(rnd() * 90 * MIN) : x < 0.15 ? -30 * 24 * 60 * MIN : x < 0.17 ? 31 * 24 * 60 * MIN : Math.floor(rnd() * 6 * MIN)
      const c = rnd() < 0.8 ? 'c1' : 'c2'
      const kind = rnd()
      const author: Message['author'] = kind < 0.4 ? { kind: 'person', id: db.ownerId() } : kind < 0.45 ? { kind: 'system' } : kind < 0.5 ? { kind: 'routine', id: 'r1' } : { kind: 'agent', id: rnd() < 0.5 ? 'a1' : 'a2' }
      const threadId = rnd() < 0.3 ? roots[c]![Math.floor(rnd() * roots[c]!.length)] : undefined
      const m: Message = { id: `m${i}`, conversationId: c, author, text: rnd() < 0.05 ? '  ' : `${i} ${'x'.repeat(Math.floor(rnd() * 80))}`, at: clock, ...(threadId ? { threadId } : {}) }
      if (author.kind === 'agent' || (author.kind === 'system' && rnd() < 0.3)) {
        const y = rnd()
        // done soon; exactly at the edge of "late"; long after; days after; before it began; still at it; from before ends were kept
        const took = y < 0.6 ? rnd() * 5 * MIN : y < 0.65 ? 10 * MIN + Math.floor(rnd() * 3) - 1 : y < 0.78 ? rnd() * 300 * MIN : y < 0.84 ? rnd() * 9 * 24 * 60 * MIN : y < 0.87 ? -rnd() * 60 * MIN : undefined
        const status: Run['status'] = took === undefined ? (y < 0.93 ? 'working' : 'done') : rnd() < 0.06 ? 'waiting_input' : rnd() < 0.1 ? 'failed' : 'done'
        m.run = { status, steps: [], ...(took === undefined ? {} : { endedAt: clock + Math.floor(took) }) }
      }
      db.saveMessage(m)
      if (!threadId && author.kind === 'person') roots[c]!.push(m.id)
      all.push(m)
    }
    // edited: soon after, at the edge, much later, and (a clock again) before they were written
    for (const m of all) if (m.author.kind === 'person' && rnd() < 0.15) db.editMessage(m.id, `${m.text} again`, m.at + [2 * MIN, 10 * MIN, 10 * MIN + 1, 20 * 24 * 60 * MIN, -MIN][Math.floor(rnd() * 5)]!)
    db.deleteMessages(all.filter(() => rnd() < 0.03).map((m) => m.id))
  })
  return all
}

// Every moment where the answer may turn, and one on each side of it.
function moments(all: Message[], rnd: () => number, n: number): number[] {
  const out = [0, NOW - 1, Math.max(...all.map((m) => m.at)), Number.MAX_SAFE_INTEGER]
  for (let i = 0; i < n; i++) {
    const m = all[Math.floor(rnd() * all.length)]!
    const near = [m.at, m.run?.endedAt ?? m.at, m.at + 10 * MIN][Math.floor(rnd() * 3)]!
    out.push(near - 1, near, near + 1)
  }
  return out
}

function same(db: Db, all: Message[], rnd: () => number, n: number): number {
  const raw = rawOf(db)
  const byId = new Map(db.messages().map((m) => [m.id, m]))
  let found = 0
  for (const c of ['c1', 'c2']) {
    for (const at of moments(all, rnd, n)) {
      const now = db.messagesSaidAfter(c, at)
      expect(now.map((m) => m.id), `${c} after ${at}`).toEqual(saidBefore(raw, c, at))
      if (now.length && now.length < all.length / 2) found++
      for (const m of now.slice(0, 3)) expect(m).toEqual(byId.get(m.id))
    }
    for (const t of [null, ...db.threadRoots(c)]) expect(db.waitingQuestion(c, t)?.id, `${c} ${t}`).toBe(waitingBefore(raw, c, t))
  }
  return found
}

// The statements the two methods really run, and how SQLite answers each.
function plans(db: Db): { late: string; rest: string; waiting: string; inThread: string } {
  const raw = rawOf(db)
  const prepare = raw.prepare
  const asked: string[] = []
  raw.prepare = ((sql: string) => (asked.push(sql), prepare.call(raw, sql))) as typeof raw.prepare
  try {
    db.messagesSaidAfter('c1', NOW)
    db.waitingQuestion('c1', null)
    db.waitingQuestion('c1', 'm1')
  } finally {
    raw.prepare = prepare
  }
  const [late, rest, waiting, inThread] = asked.map((sql) => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join(' | '))
  expect(asked).toHaveLength(4)
  return { late: late!, rest: rest!, waiting: waiting!, inThread: inThread! }
}
function boundedPlans(db: Db): void {
  const all = plans(db)
  // The visibility checks look up the conversation and root by id. Neither may scan a table.
  for (const plan of Object.values(all)) {
    expect(plan).not.toMatch(/\bSCAN\b/)
    expect(plan).toContain('SEARCH c USING INDEX sqlite_autoindex_conversations_1 (id=?)')
    expect(plan).toContain('SEARCH r USING INDEX sqlite_autoindex_messages_1 (id=?)')
  }
  expect(all.rest).not.toContain('TEMP B-TREE')
  const first = (plan: string): string => plan.split(' | ')[0]!.replace('SEARCH main.messages ', 'SEARCH messages ')
  const p = { late: first(all.late), rest: first(all.rest), waiting: first(all.waiting), inThread: first(all.inThread) }
  expect(p.late).toMatch(/^SEARCH messages USING INDEX messages_said_late \(conversation_id=\? AND <expr>>\?\)/)
  expect(p.rest).toBe('SEARCH messages USING INDEX messages_by_conversation (conversation_id=? AND at>?)')
  expect(p.waiting).toMatch(/^SEARCH messages USING INDEX messages_waiting \(conversation_id=\?\)/)
  expect(p.inThread).toMatch(/^SEARCH messages USING INDEX messages_waiting \(conversation_id=\?\)/)
}

describe('what was said since a moment, and the question that waits', () => {
  it('are the messages that opening every one of them finds, in the same order', () => {
    let found = 0
    for (let seed = 1; seed <= 12; seed++) {
      const rnd = dice(seed)
      const db = empty()
      const all = fill(db, 220, rnd)
      found += same(db, all, rnd, 25)
      db.close()
    }
    expect(found).toBeGreaterThan(500) // most moments split the conversation: an empty answer proves little
  })

  it('come from the indexes, with and without statistics, and with others around', () => {
    const db = empty()
    boundedPlans(db) // a new workspace
    const rnd = dice(99)
    const all = fill(db, 600, rnd)
    boundedPlans(db)
    rawOf(db).exec('ANALYZE')
    boundedPlans(db)
    rawOf(db).exec(OTHERS)
    boundedPlans(db)
    same(db, all, rnd, 10)
    rawOf(db).exec('ANALYZE')
    boundedPlans(db)
    same(db, all, rnd, 10)
    // Statistics from when nothing was late nor waiting.
    rawOf(db).exec("UPDATE messages SET run = NULL, edited_at = NULL; ANALYZE")
    boundedPlans(db)
    db.close()
  })

  it('a database from before gains the indexes when it opens, and answers the same', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tucano-said-')), 'tucano.db')
    const rnd = dice(5)
    let db = empty(file)
    const all = fill(db, 400, rnd)
    rawOf(db).exec('DROP INDEX messages_said_late; DROP INDEX messages_waiting')
    same(db, all, rnd, 10) // without them the answers are the same, only slower
    db.close()

    db = new Db(file)
    boundedPlans(db)
    same(db, all, rnd, 20)
    db.saveMessage({ ...all[0]!, id: 'later', author: { kind: 'agent', id: 'a1' }, run: { status: 'waiting_input', steps: [], endedAt: all[0]!.at + 40 * 24 * 60 * MIN } })
    same(db, all, rnd, 10)
    expect(rawOf(db).prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
    db.close()
  })

  it('of two questions from the same moment, the one written last waits', () => {
    const db = empty()
    const ask = (id: string, at: number, threadId?: string): void => db.saveMessage({ id, conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: id, at, run: { status: 'waiting_input', steps: [] }, ...(threadId ? { threadId } : {}) })
    ask('newer', NOW + 1)
    ask('older', NOW)
    expect(db.waitingQuestion('c1', null)?.id).toBe('newer')
    ask('z', NOW + 1)
    ask('a', NOW + 1)
    ask('inside', NOW + 2, 'newer')
    expect(db.waitingQuestion('c1', null)?.id).toBe('a')
    expect(waitingBefore(rawOf(db), 'c1', null)).toBe('a')
    expect(db.waitingQuestion('c1', 'newer')?.id).toBe('inside')
    db.close()
  })

  // SQLite uses each index only for a query with the same words, which the test above holds. A file keeps the index
  // it has by that name, though: change one of these and it needs another name (and the old one dropped).
  it('the indexes say what they said when files got them', () => {
    const db = empty()
    const sql = (name: string): string => (rawOf(db).prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name) as { sql: string }).sql
    const said = "MAX(COALESCE(json_extract(run, '$.endedAt'), at), COALESCE(edited_at, 0))"
    expect(sql('messages_said_late')).toBe(`CREATE INDEX messages_said_late ON messages (conversation_id, ${said}) WHERE ${said} > at + 600000`)
    expect(sql('messages_waiting')).toBe("CREATE INDEX messages_waiting ON messages (conversation_id) WHERE json_extract(run, '$.status') = 'waiting_input'")
    db.close()
  })
})

describe('what the wiki reads', () => {
  it('is the same, reading after reading, while replies end late and messages are edited', async () => {
    let read = 0
    for (let seed = 1; seed <= 6; seed++) {
      const rnd = dice(seed * 31)
      const db = empty()
      const byId = (id: string): Message => db.message(id)!
      // One curator asks as the app does; the other gets what opening every message finds.
      const reader = (said: (c: string, at: number) => Message[]) => {
        const root = mkdtempSync(join(tmpdir(), 'tucano-said-wiki-'))
        const wiki = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
        wiki.init(false)
        const prompts: string[] = []
        const curator = new WikiCurator({
          wiki,
          db: { conversation: (id) => db.conversation(id), messagesAfter: (c, at) => db.messagesAfter(c, at), messagesSaidAfter: said, message: (id) => db.message(id), saveMessage: () => {}, agents: () => db.agents() },
          settings: () => ({}) as Settings,
          llm: async (_system, prompt) => (prompts.push(prompt), JSON.stringify({ worth: false, changes: [] })),
          emitMessage: () => {}
        })
        return { wiki, prompts, curator }
      }
      const now = reader((c, at) => db.messagesSaidAfter(c, at))
      const before = reader((c, at) => saidBefore(rawOf(db), c, at).map(byId))
      const working: Message[] = []
      const people: Message[] = []
      let clock = NOW
      for (let i = 0; i < 160; i++) {
        clock += Math.floor(rnd() * 8 * MIN) - (rnd() < 0.04 ? 60 * MIN : 0)
        const x = rnd()
        if (x < 0.35) people.push({ id: `p${i}`, conversationId: 'c1', author: { kind: 'person', id: db.ownerId() }, text: `${i} ${'pergunta '.repeat(1 + Math.floor(rnd() * 12))}`, at: clock }), db.saveMessage(people.at(-1)!)
        else if (x < 0.6) working.push({ id: `r${i}`, conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: '', at: clock, run: { status: 'working', steps: [] } }), db.saveMessage(working.at(-1)!)
        else if (x < 0.85 && working.length) {
          const m = working.splice(Math.floor(rnd() * working.length), 1)[0]! // the first to start isn't always the first to end
          db.saveMessage({ ...m, text: `${m.id} ${'resposta '.repeat(1 + Math.floor(rnd() * 20))}`, run: { status: rnd() < 0.1 ? 'failed' : 'done', steps: [], endedAt: clock } })
        } else if (x < 0.9 && people.length) db.editMessage(people[Math.floor(rnd() * people.length)]!.id, `editada ${i} ${'outra '.repeat(8)}`, clock)
        if (rnd() < 0.12) {
          await now.curator.read('c1')
          await before.curator.read('c1')
          expect(now.wiki.mark('c1')).toBe(before.wiki.mark('c1'))
        }
      }
      expect(now.prompts).toEqual(before.prompts)
      read += now.prompts.length
      db.close()
    }
    expect(read).toBeGreaterThan(30)
  })
})
