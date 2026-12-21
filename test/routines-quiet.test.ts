// A routine that runs when its conversation goes quiet (src/core/routines.ts, quiet): it keeps a team
// at a piece of work, with brakes on what it spends and a way out when it no longer moves anything.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import { QUIET_DAY_MAX, QUIET_IDLE_STOP, type Agent, type EngineId, type Message, type Routine, type Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { newJob } from '../src/core/jobs'
import { Routines } from '../src/core/routines'
import { Runner } from '../src/core/runs'

const MIN = 60_000
const agent = (id: string, handle: string): Agent => ({ id, name: handle[0]!.toUpperCase() + handle.slice(1), handle, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false })
const settle = async (r: Routines): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((ok) => setTimeout(ok, 0))
  await r.idle()
}

let db: Db
let clock: number
let notes: { title: string; body: string }[]

beforeEach(() => {
  db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-quiet-')), 'test.db'))
  db.saveAgent(agent('a1', 'lia'))
  db.createConversation({ id: 'c1', kind: 'channel', name: 'missao', members: ['a1'] })
  clock = new Date(2026, 11, 21, 10, 0).getTime()
  notes = []
})

describe('when its conversation goes quiet', () => {
  let quietSince: number | undefined
  let back: number | undefined
  let runs: number
  let moves: boolean // whether the next run's work gets something done
  let skip: boolean // the runner starts nothing (paused, the agent studying)
  let routines: Routines

  beforeEach(() => {
    quietSince = clock - 31 * MIN
    back = undefined
    runs = 0
    moves = false
    skip = false
    routines = new Routines({
      db,
      runner: {
        // Each run: the routine's reply, and the job it set off with what got done (or nothing).
        runRoutine: async () => {
          if (skip) return undefined
          runs++
          const id = `reply-${runs}`
          const job = newJob({ id, conversationId: 'c1', text: 'segue' })
          if (moves) job.done = ['Lia: publicou a página']
          db.saveJob({ ...job, state: 'done' })
          const m: Message = { id, conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'ok', at: clock, run: { status: 'done', steps: [], job: id } }
          db.saveMessage(m)
          return m
        },
        quietSince: () => quietSince,
        planBack: async () => back
      },
      emit: () => {},
      now: () => clock,
      notify: (title, body) => void notes.push({ title, body })
    })
  })

  const make = (minutes = 30): Routine => routines.save({ name: 'Seguir a missão', agentId: 'a1', conversationId: 'c1', prompt: 'Continue a missão.', schedule: { days: [], time: '09:00' }, trigger: { kind: 'quiet', minutes }, enabled: true, scope: 'channel' })
  const pass = async (): Promise<void> => {
    clock += 31 * MIN
    quietSince = clock - 31 * MIN
    routines.tick()
    await settle(routines)
  }

  it('runs once nothing has happened there for its minutes, and not while something does', async () => {
    const r = make(30)
    quietSince = undefined // a reply running, or one waiting to try again
    routines.tick()
    await settle(routines)
    expect(runs).toBe(0)
    quietSince = clock - 20 * MIN
    routines.tick()
    await settle(routines)
    expect(runs).toBe(0)
    quietSince = clock - 30 * MIN
    routines.tick()
    await settle(routines)
    expect(runs).toBe(1)
    expect(db.routine(r.id)).toMatchObject({ lastMessageId: 'reply-1', trigger: { kind: 'quiet', minutes: 30, fired: [clock] } })
  })

  it('waits while every login the agent could use is out of its plan', async () => {
    make()
    back = clock + 2 * 3_600_000
    routines.tick()
    await settle(routines)
    expect(runs).toBe(0)
    back = clock - 1
    routines.tick()
    await settle(routines)
    expect(runs).toBe(1)
  })

  it(`turns itself off after ${QUIET_IDLE_STOP} runs in a row that moved nothing, and says so`, async () => {
    const r = make()
    moves = true
    await pass() // 1: moves
    moves = false
    await pass() // 2: nothing
    await pass() // 3: nothing
    await pass() // 4: nothing
    expect(runs).toBe(4)
    expect(db.routine(r.id)?.enabled).toBe(true)
    await pass() // judging run 4: the third in a row that moved nothing
    expect(runs).toBe(4)
    expect(db.routine(r.id)?.enabled).toBe(false)
    const note = db.messages().filter((m) => m.author.kind === 'system').at(-1)!
    expect(note.text).toMatch(/^\*\*Seguir a missão\*\* se desligou: as últimas 3 rodadas/)
    expect(notes.at(-1)?.title).toBe('Lia · Seguir a missão')

    // Turned back on, it starts over.
    routines.setEnabled(r.id, true)
    expect(db.routine(r.id)?.trigger).toMatchObject({ idle: 0 })
    await pass()
    expect(runs).toBe(5)
  })

  it('counts a run once, even when the next one did not start', async () => {
    const r = make()
    await pass() // 1: nothing moved
    skip = true
    await pass() // judges 1; this one comes to nothing (paused, say)
    await pass() // nothing new to judge
    expect(runs).toBe(1)
    expect(db.routine(r.id)!.trigger).toMatchObject({ idle: 1, judged: 'reply-1' })
  })

  it(`runs at most ${QUIET_DAY_MAX} times a day`, async () => {
    const r = make(5)
    db.saveRoutine({ ...db.routine(r.id)!, trigger: { kind: 'quiet', minutes: 5, fired: Array.from({ length: QUIET_DAY_MAX }, (_, i) => clock - i * MIN) } })
    routines.tick()
    await settle(routines)
    expect(runs).toBe(0)
    clock += 24 * 3_600_000
    quietSince = clock - 10 * MIN
    routines.tick()
    await settle(routines)
    expect(runs).toBe(1)
  })

  it('takes how long within bounds, and keeps what it ran today when saved again', async () => {
    const r = make(1)
    expect(db.routine(r.id)?.trigger).toEqual({ kind: 'quiet', minutes: 5 })
    await pass()
    const again = routines.save({ id: r.id, name: r.name, agentId: 'a1', conversationId: 'c1', prompt: r.prompt, schedule: r.schedule, trigger: { kind: 'quiet', minutes: 99_999 }, enabled: true })
    expect(again.trigger).toEqual({ kind: 'quiet', minutes: 24 * 60, fired: [clock] })
    expect(again.nextAt).toBeUndefined()
  })

  it('holds off without turning itself off when something still waits on a person, and resumes after new activity', async () => {
    const r = make(30)
    db.saveMessage({ id: 'asked', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'Posso publicar?', at: clock - 40 * MIN, run: { status: 'waiting_approval', depth: 1, steps: [] } })
    db.createApproval({ id: 'ap1', hash: 'h1', agentId: 'a1', conversationId: 'c1', messageId: 'asked', connectorId: 'computer', connectorName: 'Computador', tool: 'bash', args: { command: 'deploy' }, why: '', highRisk: false, state: 'pending', createdAt: clock - 40 * MIN, expiresAt: clock + 24 * 3_600_000 })
    await pass() // 1: nothing moved
    await pass() // 2: nothing moved
    await pass() // 3: nothing moved
    expect(runs).toBe(3)
    await pass() // judges 3: holds off, stays enabled, fires nothing
    expect(runs).toBe(3)
    expect(db.routine(r.id)?.enabled).toBe(true)
    expect(notes).toHaveLength(0)

    // Subsequent ticks while still quiet and waiting spend nothing.
    await pass()
    expect(runs).toBe(3)
    expect(db.routine(r.id)?.enabled).toBe(true)

    // A person replies/approves: a new message in the conversation resets idle, so after quiet minutes it resumes.
    const personReplyAt = clock + 5 * MIN
    db.saveMessage({ id: 'human-1', conversationId: 'c1', author: { kind: 'person', id: db.ownerId() }, text: 'Aprovado, pode seguir', at: personReplyAt })
    clock = personReplyAt + 31 * MIN
    quietSince = personReplyAt
    routines.tick()
    await settle(routines)
    expect(runs).toBe(4)
  })

  it('waits its full interval after a skipped fire instead of retrying every minute', async () => {
    make(30)
    skip = true
    quietSince = clock - 60 * MIN
    routines.tick()
    await settle(routines)
    clock += MIN // 1 minute later: still inside the 30-minute interval since fired
    routines.tick()
    await settle(routines)
    const r = db.routines()[0]!
    expect(r.trigger?.kind === 'quiet' ? r.trigger.fired?.length : 0).toBe(1)
  })

  it('does not fire if the conversation became active while checking planBack', async () => {
    let release!: () => void
    const slow = new Routines({
      db,
      runner: {
        runRoutine: async () => {
          runs++
          return undefined
        },
        quietSince: () => quietSince,
        planBack: () => new Promise<number | undefined>((res) => (release = () => res(undefined)))
      },
      emit: () => {},
      now: () => clock
    })
    slow.save({ name: 'Seguir', agentId: 'a1', conversationId: 'c1', prompt: 'Vai.', schedule: { days: [], time: '09:00' }, trigger: { kind: 'quiet', minutes: 30 }, enabled: true })
    quietSince = clock - 40 * MIN
    slow.tick()
    quietSince = undefined // a reply started while planBack was pending
    release()
    await settle(slow)
    expect(runs).toBe(0)
  })
})

describe('what counts as a person acting, and what holding costs', () => {
  // A routine whose runs move nothing; `after` is said in the run's job right after its reply.
  const setup = (after?: (n: number) => Message) => {
    const counts = { runs: 0, saves: 0 }
    const routines = new Routines({
      db,
      runner: {
        runRoutine: async () => {
          const n = ++counts.runs
          const id = `r-${n}`
          db.saveJob({ ...newJob({ id, conversationId: 'c1', text: 'segue' }), state: 'done' })
          const m: Message = { id, conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: '@theo segue', at: clock, run: { status: 'done', steps: [], job: id } }
          db.saveMessage(m)
          if (after) db.saveMessage(after(n))
          return m
        },
        quietSince: () => db.lastMessageAt('c1'),
        planBack: async () => undefined
      },
      emit: (e) => void (e.type === 'routine' && counts.saves++),
      now: () => clock,
      notify: (title, body) => void notes.push({ title, body })
    })
    const r = routines.save({ name: 'Seguir', agentId: 'a1', conversationId: 'c1', prompt: 'Continue.', schedule: { days: [], time: '09:00' }, trigger: { kind: 'quiet', minutes: 30 }, enabled: true })
    const pass = async (): Promise<void> => {
      clock += 31 * MIN
      routines.tick()
      await settle(routines)
    }
    return { counts, routines, r, pass }
  }

  it('still turns itself off when its runs call teammates in and a job stops, with no person acting', async () => {
    db.saveAgent(agent('a2', 'theo'))
    const { counts, r, pass } = setup((n) => (n % 2 ? { id: `t-${n}`, conversationId: 'c1', author: { kind: 'agent', id: 'a2' }, text: 'Nada a fazer.', at: clock + 1000 } : { id: `s-${n}`, conversationId: 'c1', author: { kind: 'system' }, text: 'Parei este trabalho', at: clock + 1000 }))
    for (let i = 0; i < 8; i++) await pass()
    expect(counts.runs).toBe(QUIET_IDLE_STOP)
    expect(db.routine(r.id)?.enabled).toBe(false)
  })

  it('starts the count over when a person decides an approval asked there, not when it expires', async () => {
    clock = Date.now() - 10 * 3_600_000 // an approval is decided at the real time: the runs come before it
    const { counts, r, pass } = setup()
    db.saveMessage({ id: 'asked', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'Posso?', at: clock - 40 * MIN, run: { status: 'waiting_approval', depth: 1, steps: [] } })
    db.createApproval({ id: 'gone', hash: 'h0', agentId: 'a1', conversationId: 'c1', messageId: 'asked', connectorId: 'computer', connectorName: 'Computador', tool: 'bash', args: {}, why: '', highRisk: false, state: 'pending', createdAt: clock - 40 * MIN, expiresAt: clock + 2 * 3_600_000 })
    db.createApproval({ id: 'ok', hash: 'h1', agentId: 'a1', conversationId: 'c1', messageId: 'asked', connectorId: 'computer', connectorName: 'Computador', tool: 'bash', args: {}, why: '', highRisk: false, state: 'pending', createdAt: clock - 40 * MIN, expiresAt: clock + 48 * 3_600_000 })
    await pass()
    await pass()
    db.decideApproval('gone', 'expired')
    await pass()
    expect(db.routine(r.id)?.trigger).toMatchObject({ idle: 2 })
    db.decideApproval('ok', 'approved', undefined, db.ownerId())
    await pass()
    expect(db.routine(r.id)?.trigger).toMatchObject({ idle: 0 }) // the count started over, the run just judged included
    expect(counts.runs).toBe(4)
  })

  it('saves the hold once when it starts, then nothing while it holds for something that waits on a person', async () => {
    const { counts, r, pass } = setup()
    db.saveMessage({ id: 'asked', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'Posso?', at: clock - 40 * MIN, run: { status: 'waiting_approval', depth: 1, steps: [] } })
    db.createApproval({ id: 'ap', hash: 'h', agentId: 'a1', conversationId: 'c1', messageId: 'asked', connectorId: 'computer', connectorName: 'Computador', tool: 'bash', args: {}, why: '', highRisk: false, state: 'pending', createdAt: clock - 40 * MIN, expiresAt: clock + 24 * 3_600_000 })
    for (let i = 0; i < QUIET_IDLE_STOP; i++) await pass()
    const before = counts.saves
    const saved = vi.spyOn(db, 'saveRoutine')
    await pass() // judges the last run: holds, and keeps that once
    expect(counts.saves).toBe(before + 1)
    expect(saved).toHaveBeenCalledTimes(1)
    expect(db.routine(r.id)).toMatchObject({ enabled: true, trigger: { idle: QUIET_IDLE_STOP, judged: `r-${QUIET_IDLE_STOP}` } })
    for (let i = 0; i < 20; i++) await pass()
    expect(counts.runs).toBe(QUIET_IDLE_STOP)
    expect(counts.saves).toBe(before + 1)
    expect(saved).toHaveBeenCalledTimes(1)
  })

  it(`resumes once a person decides what it held for, with ${QUIET_IDLE_STOP} full runs before it stops again`, async () => {
    clock = Date.now() - 10 * 3_600_000 // an approval is decided at the real time: the runs come before it
    const { counts, r, pass } = setup()
    db.saveMessage({ id: 'asked', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'Posso?', at: clock - 40 * MIN, run: { status: 'waiting_approval', depth: 1, steps: [] } })
    db.createApproval({ id: 'ap', hash: 'h', agentId: 'a1', conversationId: 'c1', messageId: 'asked', connectorId: 'computer', connectorName: 'Computador', tool: 'bash', args: {}, why: '', highRisk: false, state: 'pending', createdAt: clock - 40 * MIN, expiresAt: clock + 48 * 3_600_000 })
    for (let i = 0; i < QUIET_IDLE_STOP + 3; i++) await pass() // three runs, then held
    expect(counts.runs).toBe(QUIET_IDLE_STOP)
    expect(db.routine(r.id)).toMatchObject({ enabled: true, trigger: { idle: QUIET_IDLE_STOP } })

    db.decideApproval('ap', 'approved', undefined, db.ownerId())
    clock = Date.now() + MIN // the runs from here come after the decision
    await pass()
    expect(counts.runs).toBe(QUIET_IDLE_STOP + 1)
    expect(db.routine(r.id)?.trigger).toMatchObject({ idle: 0 })
    for (let i = 0; i < 5; i++) await pass()
    expect(counts.runs).toBe(2 * QUIET_IDLE_STOP)
    expect(db.routine(r.id)?.enabled).toBe(false)
  })

  it(`gives the agent ${QUIET_IDLE_STOP} full runs when a person writes before the last run is judged`, async () => {
    const { counts, r, pass } = setup()
    await pass()
    await pass() // two runs that moved nothing
    db.saveMessage({ id: 'p-1', conversationId: 'c1', author: { kind: 'person', id: db.ownerId() }, text: 'Segue.', at: clock + 1000 })
    await pass() // judges run 2 with the person after it: the count starts over at 0
    expect(db.routine(r.id)?.trigger).toMatchObject({ idle: 0, judged: 'r-2' })
    for (let i = 0; i < 5; i++) await pass()
    expect(counts.runs).toBe(2 + QUIET_IDLE_STOP)
    expect(db.routine(r.id)?.enabled).toBe(false)
  })
})

describe('the conversation, as the runner sees it', () => {
  const ready = { installed: true, loggedIn: true }
  const settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as unknown as Settings
  let gateway: Gateway
  let turns: Turn[]
  let runner: Runner
  let routines: Routines
  let quota: Settings['quota']

  beforeEach(async () => {
    turns = []
    quota = undefined
    const base = fakeEngine('claude', { delayMs: 1 })
    const claude: Engine = { id: 'claude', run: (t) => (turns.push(t), base.run(t)) }
    const engines = { claude, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') } as Record<EngineId, Engine>
    const emit = (_: CoreEvent): void => {}
    gateway = new Gateway()
    await gateway.start()
    routines = new Routines({ db, runner: { runRoutine: (r, when) => runner.runRoutine(r, when), quietSince: (id) => runner.quietSince(id), planBack: (id) => runner.planBack(id) }, emit, now: () => Date.now() })
    runner = new Runner({ db, engines, settings: async () => ({ ...settings, quota }), emit, workDir: mkdtempSync(join(tmpdir(), 'ad-quiet-w-')), gateway, routines })
  })

  afterEach(async () => {
    await gateway.stop()
  })

  it('is quiet since its last message or reply, and not while a reply runs or waits to try again', async () => {
    expect(runner.quietSince('c1')).toBe(0)
    const sent = runner.send('c1', '@lia oi')
    await new Promise((ok) => setTimeout(ok, 0))
    expect(runner.quietSince('c1')).toBeUndefined()
    await sent
    await runner.idle()
    const since = runner.quietSince('c1')!
    expect(since).toBeGreaterThanOrEqual(db.messages().at(-1)!.at)
    expect(Date.now() - since).toBeLessThan(5_000)
    const reply = db.messages().at(-1)!
    db.saveMessage({ ...reply, run: { ...reply.run!, status: 'failed', retryAt: Date.now() + MIN } })
    expect(runner.quietSince('c1')).toBeUndefined()
  })

  const day = 24 * 3_600_000
  const wake = async (): Promise<number> => {
    routines.tick()
    await settle(routines)
    await runner.idle()
    return turns.length
  }
  const quietOne = () => routines.save({ name: 'Seguir', agentId: 'a1', conversationId: 'c1', prompt: 'Continue.', schedule: { days: [], time: '09:00' }, trigger: { kind: 'quiet', minutes: 30 }, enabled: true })

  it('does not hold for a week only nearly full', async () => {
    quota = { fiveHour: { utilization: 0.4, resetsAt: Date.now() + 3_600_000 }, sevenDay: { utilization: 0.99, resetsAt: Date.now() + 5 * day }, at: Date.now() }
    expect(await runner.planBack('a1')).toBeUndefined()
    quietOne()
    expect(await wake()).toBe(1)
  })

  it('holds for a week at 100% until it resets', async () => {
    const sevenDay = { utilization: 1, resetsAt: Date.now() + 5 * day }
    quota = { fiveHour: { utilization: 0.99, resetsAt: Date.now() + 3_600_000 }, sevenDay, at: Date.now() }
    expect(await runner.planBack('a1')).toBe(sevenDay.resetsAt)
    quietOne()
    expect(await wake()).toBe(0)
    quota = { ...quota, sevenDay: { utilization: 1, resetsAt: Date.now() - 1 } } // the week reset
    expect(await runner.planBack('a1')).toBeUndefined()
    expect(await wake()).toBe(1)
  })

  it('tells the agent it was woken to keep the work going', async () => {
    const r = routines.save({ name: 'Seguir a missão', agentId: 'a1', conversationId: 'c1', prompt: 'Continue a missão.', schedule: { days: [], time: '09:00' }, trigger: { kind: 'quiet', minutes: 30 }, enabled: true })
    db.saveRoutine({ ...r, trigger: { kind: 'quiet', minutes: 30 } })
    routines.runNow(r.id)
    await settle(routines)
    await runner.idle()
    expect(turns.at(-1)!.prompt).toContain('faz 30 minutos que nada acontece aqui, e ela te acorda pra o trabalho seguir')
    expect(turns.at(-1)!.prompt).toContain('Continue a missão.')
  })
})
