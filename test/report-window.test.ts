import { expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Db } from '../src/core/db'
import { report, weekStart } from '../src/core/report'
import type { Agent, Run } from '../src/shared/types'
import { testDir } from './helpers/temp'

it('counts mixed languages, renamed skills and multiple reads once, using bounded queries', () => {
  const file = join(testDir('report-'), 't.db')
  const db = new Db(file)
  try {
    db.saveAgent({ id: 'a', name: 'Ana', handle: 'ana', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 10_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false } satisfies Agent)
    db.createConversation({ id: 'c', kind: 'dm', name: 'a', members: ['a'] })
    db.saveSkill({ id: 'k', name: 'now', description: 'x', body: 'y', agents: [], state: 'active', createdAt: 1, updatedAt: 1 })
    const now = weekStart(Date.now())
    const save = (i: number, run: Run) => db.saveMessage({ id: String(i), conversationId: 'c', author: { kind: 'agent', id: 'a' }, text: '', at: now + i, run })
    for (const [i, [label, error]] of [
      ['Leu a skill', 'Parei: 8 ferramentas falharam seguidas.'],
      ['Read the skill', 'I stopped: 8 tools failed in a row.']
    ].entries()) save(i, { status: 'failed', error, steps: [{ id: 's', label: label!, status: 'done', detail: 'now' }] })
    save(2, { status: 'failed', error: 'new wording', cutReason: 'stall', steps: ['x', 'y'].map((id) => ({ id, label: 'new', detail: 'before', status: 'done', action: 'skill.read', skillId: 'k' })) })
    save(3, { status: 'failed', error: 'something else', steps: [{ id: 'z', label: 'Read the skill', detail: 'now', status: 'error' }] })
    save(8 * 86_400_000, { status: 'done', steps: [] })
    save(-100 * 86_400_000, { status: 'done', steps: [] })
    vi.spyOn(db, 'messages').mockImplementation(() => { throw new Error('unbounded history') })
    vi.spyOn(db, 'approvals').mockImplementation(() => { throw new Error('unbounded approvals') })
    const r = report(db, now)
    expect(r.agents[0]).toMatchObject({ cut: 3, failed: 1, total: { replies: 4 } })
    expect(r.skills[0]?.reads.replies).toBe(3)
    const raw = new DatabaseSync(file)
    try {
      // Measure a constant reporting window as the unrelated history grows. Check the plan
      // rather than enforcing a timing threshold that depends on CI hardware.
      let previous = 0
      for (const count of [0, 10_000, 50_000]) {
        if (count) raw.prepare(`
          WITH RECURSIVE seq(n) AS (SELECT ? UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
          INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run)
          SELECT 'old-' || n, 'c', 'agent', 'a', '', ?, '{"status":"done","steps":[]}' FROM seq
        `).run(previous + 1, count, now - 100 * 86_400_000)
        previous = count
        expect(report(db, now)).toEqual(r)
        const samples = Array.from({ length: 5 }, () => {
          const start = performance.now()
          report(db, now)
          return performance.now() - start
        }).sort((a, b) => a - b)
        console.info(`[report] ${count} historical rows, median ${samples[2]!.toFixed(3)} ms`)
      }
      const plan = (sql: string) => raw.prepare('EXPLAIN QUERY PLAN ' + sql).all(0, now).map((x) => x.detail).join(' ')
      expect(plan("SELECT run FROM messages WHERE author_kind = 'agent' AND at >= ? AND at < ? ORDER BY at")).toContain('SEARCH messages USING INDEX messages_agent_replies')
      expect(plan('SELECT state FROM approvals WHERE created_at >= ? AND created_at < ?')).toContain('SEARCH approvals USING INDEX approvals_report_time')
    } finally { raw.close() }
  } finally { db.close() }
})
