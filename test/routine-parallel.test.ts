// TUCANO_ROUTINE_PARALLEL: calls to ONE webhook routine run beside each other, each call once. Fake engine only.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => { process.env['TUCANO_ROUTINE_PARALLEL'] = '20'; process.env['TUCANO_MAX_CONCURRENT'] = '20' })
import type { Agent, EngineId, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Routines } from '../src/core/routines'
import { Runner } from '../src/core/runs'

afterAll(() => { delete process.env['TUCANO_ROUTINE_PARALLEL']; delete process.env['TUCANO_MAX_CONCURRENT'] })
const ready = { installed: true, loggedIn: true }
const ids = ['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as EngineId[]
const settings = { workspaceName: 'Edu', context: '', engines: Object.fromEntries(ids.map((i) => [i, ready])), routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as unknown as Settings
const anah = { id: 'a1', name: 'Anah', handle: 'anah', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 100_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false } as Agent

function world() {
  const db = new Db(join(mkdtempSync(join(tmpdir(), 'par-')), 'test.db'))
  db.saveAgent(anah)
  db.createConversation({ id: 'c1', kind: 'channel', name: 'leads', members: ['a1'] })
  let now = 0, most = 0, turns = 0
  const engines = Object.fromEntries(ids.map((id) => {
    const e = fakeEngine(id, { delayMs: 1 })
    return [id, { ...e, run: async function* (turn: Parameters<Engine['run']>[0]) {
      turns++; most = Math.max(most, ++now)
      try { await new Promise((r) => setTimeout(r, 150)); yield* e.run(turn) } finally { now-- }
    } }]
  })) as unknown as Record<EngineId, Engine>
  const runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'par-w-')) })
  const routines = new Routines({ db, runner: { runRoutine: (r, w) => runner.runRoutine(r, w) }, emit: () => {} })
  const r = routines.save({ name: 'Lead', agentId: 'a1', conversationId: 'c1', prompt: 'Atenda.', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true })
  const settle = async () => { for (let i = 0; i < 12; i++) { await new Promise((x) => setTimeout(x, 20)); await routines.idle(); await runner.idle() } }
  return { db, routines, id: r.id, settle, seen: () => ({ most, turns }) }
}
const call = (n: number) => ({ source: 'CRM', title: `turno ${n}`, body: `{"turn_id":"${n}"}` })

describe('one webhook routine, many calls at once', () => {
  it('runs 20 beside each other, each once', async () => {
    const w = world()
    for (let n = 0; n < 20; n++) expect(w.routines.fromOutside(w.id, call(n))).toBe('ok')
    await w.settle()
    const asks = w.db.messages().filter((m) => m.author.kind === 'routine')
    expect(new Set(asks.map((m) => m.routine?.event?.title)).size).toBe(20)
    expect(asks.length).toBe(20)
    expect(w.seen()).toEqual({ most: 20, turns: 20 })
    expect(w.db.nextRoutineEvent(w.id)).toBeUndefined()
  }, 20_000)

  it('past the ceiling the rest wait and still run, once each', async () => {
    const w = world()
    for (let n = 0; n < 45; n++) expect(w.routines.fromOutside(w.id, call(n))).toBe('ok')
    await w.settle()
    expect(w.seen().turns).toBe(45)
    expect(w.seen().most).toBeLessThanOrEqual(20)
  }, 20_000)

  it('one at a time stays the default', async () => {
    process.env['TUCANO_ROUTINE_PARALLEL'] = ''
    const w = world()
    for (let n = 0; n < 4; n++) w.routines.fromOutside(w.id, call(n))
    await w.settle()
    expect(w.seen()).toEqual({ most: 1, turns: 4 })
    process.env['TUCANO_ROUTINE_PARALLEL'] = '20'
  }, 20_000)
})
