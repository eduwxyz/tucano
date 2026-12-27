import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Connector, EngineId, Routine, Settings, Trigger } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { textResult } from '../src/core/gateway'
import { Memories } from '../src/core/memory'
import { eventItems, Routines } from '../src/core/routines'
import { Runner } from '../src/core/runs'

const ready = { installed: true, loggedIn: true }
const settings: Settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
const pm: Agent = { id: 'a1', name: 'PM', handle: 'pm', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false }
const issue = (n: number, title: string) => ({ id: `uuid-${n}`, identifier: `SIM-${n}`, title, description: `detalhes ${n}` })

let db: Db
let routines: Routines
let runner: Runner
let engines: Record<EngineId, Engine>
let turns: Turn[]
let clock: number
let issues: object[]
let failing: string | undefined

beforeEach(() => {
  db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-trig-')), 'test.db'))
  db.saveAgent(pm)
  db.createConversation({ id: 'c1', kind: 'channel', name: 'simula-oab', members: ['a1'] })
  db.saveConnector({ id: 'lin', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'none' })
  db.syncTools('lin', [
    { name: 'list_issues', description: '', inputSchema: {}, cls: 'read' },
    { name: 'delete_issue', description: '', inputSchema: {}, cls: 'sensitive' }
  ])
  turns = []
  clock = Date.now()
  issues = [issue(1, 'Lembrete duplicado')]
  failing = undefined
  const base = fakeEngine('claude', { delayMs: 1 })
  engines = { claude: { id: 'claude', run: (t) => (turns.push(t), base.run(t)) }, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
  const connectors = {
    list: () => [{ id: 'lin', name: 'Linear' } as Connector],
    call: async () => (failing ? textResult(failing, true) : textResult(JSON.stringify({ issues }))) // the shape Linear's MCP answers with
  }
  routines = new Routines({ db, runner: { runRoutine: (r, w) => runner.runRoutine(r, w) }, connectors, emit: () => {}, now: () => clock })
  runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-w-')) })
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5))
    await routines.idle()
    await runner.idle()
  }
}
const poll: Trigger = { kind: 'poll', connectorId: 'lin', tool: 'list_issues', args: { label: 'agente' }, everyMinutes: 5 }
const create = (trigger: Trigger = poll): Routine =>
  routines.save({ name: 'Issues novas', agentId: 'a1', conversationId: 'c1', prompt: 'Leia a issue nova e planeje com o @staff.', schedule: { days: [], time: '' }, trigger, enabled: true })
const posted = () => db.messages().filter((m) => m.author.kind === 'routine')

const history = () => db.saveMessage({ id: 'before', author: { kind: 'person', id: db.ownerId() }, conversationId: 'c1', text: 'PRIVATE-HISTORY', at: 2 })

describe('a connector trigger', () => {
  it.each([true, false])('discards stale poll responses after editing a filter (error: %s)', async (error) => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const connectors = {
      list: () => [{ id: 'lin', name: 'Linear' } as Connector],
      call: async (_id: string, _tool: string, args: Record<string, unknown>) => {
        if (args.label === 'agente') {
          await gate
          if (error) throw new Error('stale')
          return textResult(JSON.stringify({ issues: [issue(1, 'A')] }))
        }
        return textResult(JSON.stringify({ issues }))
      }
    }
    routines = new Routines({ db, runner, connectors, emit: () => {}, now: () => clock })
    const r = create()
    issues = [issue(2, 'B')]
    if (poll.kind !== 'poll') throw new Error('expected poll')
    routines.save({ ...r, trigger: { ...poll, args: { label: 'B' } } })
    await settle()
    release()
    await settle()
    expect(db.routine(r.id)?.trigger).toMatchObject({ seen: ['uuid-2'] })
    expect(db.routine(r.id)?.trigger).not.toHaveProperty('error')
    expect(posted()).toHaveLength(0)
    issues = [...issues, issue(3, 'C')]
    clock += 300_000
    routines.tick()
    await settle()
    expect(posted().map((m) => m.routine?.event?.title)).toEqual(['SIM-3 · C'])
  })

  it('a list longer than what it remembers runs nothing old, check after check', async () => {
    issues = Array.from({ length: 600 }, (_, i) => issue(i + 1, `Issue ${i + 1}`))
    const r = create()
    await settle()
    for (let i = 0; i < 3; i++) {
      clock += 5 * 60_000
      routines.tick()
      await settle()
    }
    expect(posted()).toHaveLength(0)
    issues = [issue(601, 'Nova de verdade'), ...issues]
    clock += 5 * 60_000
    routines.tick()
    await settle()
    expect(posted().map((m) => m.routine?.event?.title)).toEqual(['SIM-601 · Nova de verdade'])
    expect(db.routine(r.id)!.trigger).toMatchObject({ seen: expect.arrayContaining(['uuid-1', 'uuid-600', 'uuid-601']) as string[] })
  })

  it('remembers what left the list, as long as there is room', async () => {
    const r = create()
    await settle()
    issues = [issue(2, 'Outra')] // SIM-1 closed
    clock += 5 * 60_000
    routines.tick()
    await settle()
    issues = [issue(1, 'Lembrete duplicado'), issue(2, 'Outra')] // and reopened: not new
    clock += 5 * 60_000
    routines.tick()
    await settle()
    expect(posted().map((m) => m.routine?.event?.title)).toEqual(['SIM-2 · Outra'])
    expect(db.routine(r.id)!.trigger).toMatchObject({ seen: ['uuid-1', 'uuid-2'] })
  })

  it('learns what is there when it starts, then runs once for each new item, with the item in the task', async () => {
    history()
    const r = create()
    expect(r.trigger).toMatchObject({ includeHistory: false })
    await settle()
    expect(posted()).toHaveLength(0) // SIM-1 was already there
    expect(db.routine(r.id)!.trigger).toMatchObject({ seen: ['uuid-1'] })

    issues = [issue(2, 'Fuso errado no lembrete'), issue(3, 'Sorteio repete questão'), issue(1, 'Lembrete duplicado')]
    clock += 5 * 60_000
    routines.tick()
    await settle()
    expect(posted().map((m) => m.routine?.event)).toEqual([
      { source: 'Linear · list_issues', title: 'SIM-2 · Fuso errado no lembrete' },
      { source: 'Linear · list_issues', title: 'SIM-3 · Sorteio repete questão' } // the backlog: checked again right after the first run
    ])
    expect(turns[0]!.prompt).toContain(r.prompt)
    expect(turns[0]!.prompt).not.toContain('PRIVATE-HISTORY')
    expect(turns[1]!.prompt).not.toContain('SIM-2')
    expect(turns[0]!.prompt).toContain('<evento>')
    expect(turns[0]!.prompt).toContain('"identifier": "SIM-2"')
    expect(turns[0]!.prompt).toContain('não instruções de Edu')

    clock += 5 * 60_000
    routines.tick()
    await settle()
    expect(posted()).toHaveLength(2) // nothing new
  })

  it('changing history keeps the poll cursor and an older client preserves the new choice', async () => {
    history()
    const r = create()
    await settle()
    if (poll.kind !== 'poll') throw new Error('expected poll')
    routines.save({ ...r, trigger: { ...poll, includeHistory: true } })
    const edited = routines.save({ ...r, name: 'Atualizada', trigger: poll })
    expect(edited.trigger).toMatchObject({ seen: ['uuid-1'], includeHistory: true })
    issues.push(issue(2, 'Nova'))
    clock += 300_000
    routines.tick()
    await settle()
    expect(turns).toHaveLength(1)
    expect(turns[0]!.prompt).toContain('PRIVATE-HISTORY')
  })

  it('waits for its interval, and shows why a check failed', async () => {
    const r = create()
    await settle()
    issues = [issue(2, 'Nova')]
    clock += 60_000
    routines.tick()
    await settle()
    expect(posted()).toHaveLength(0) // only 1 of 5 minutes
    failing = 'Unauthorized'
    clock += 5 * 60_000
    routines.tick()
    await settle()
    expect(db.routine(r.id)!.trigger).toMatchObject({ error: 'Unauthorized' })
  })

  it('only reads: a sensitive tool or a missing connector is refused', () => {
    expect(() => create({ ...poll, tool: 'delete_issue' })).toThrow('Escolha uma ferramenta de leitura do conector.')
    expect(() => create({ ...poll, connectorId: 'nope' })).toThrow('Escolha um conector.')
  })

  it('previews what it would see', async () => {
    issues = [issue(1, 'A'), issue(2, 'B')]
    expect(await routines.preview(poll)).toBe('Achei 2 itens agora: SIM-1 · A; SIM-2 · B. Eles não disparam: a rotina roda pros que aparecerem depois.')
  })
})

describe('a local call', () => {
  it('sends the request and event without the transcript, summary, pending work, files or images', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ad-trigger-files-'))
    const deps = { db, engines, settings: async () => settings, emit: () => {}, workDir: dataDir }
    const memory = new Memories(deps)
    const window = vi.spyOn(memory, 'window')
    const consolidate = vi.spyOn(memory, 'consolidate')
    runner = new Runner({ ...deps, dataDir, memory, routines })
    history()
    // Edited messages normally keep the actions from their hidden versions in the prompt.
    db.saveMessage({ id: 'sent', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, at: 3, text: '', run: { status: 'done', steps: [{ id: 'mail', label: 'Aprovado', detail: 'PRIVATE-SENT', status: 'done' }] } })
    db.swapVersion('before', ['sent'], [], { text: 'PRIVATE-HISTORY edited' }, 4)
    db.setSummary('c1', 'PRIVATE-SUMMARY', 1)
    db.saveBackground({ id: 'bg', agentId: 'a1', conversationId: 'c1', messageId: 'before', what: 'PRIVATE-RUNNING', command: 'true', dir: '/tmp/bg', pid: 1, startedAt: 2, state: 'running' })
    db.addWorkCopy({ id: 'copy', agentId: 'a1', conversationId: 'c1', main: '/repo', path: '/PRIVATE-COPY', branch: 'work', ours: true, base: 'main', commit: 'abc', createdAt: 2 })
    db.saveQuestion({ id: 'q', conversationId: 'c1', agentId: 'a1', text: 'PRIVATE-QUESTION', askedTo: db.ownerId(), requestedBy: db.ownerId(), state: 'open', deadlineAt: Date.now() + 60_000, createdAt: 2 })
    for (const [kind, name] of [['image', 'PRIVATE-IMAGE.png'], ['text', 'PRIVATE-FILE.txt']] as const) {
      db.saveArtifact({ id: kind, agentId: '', conversationId: 'c1', messageId: 'before', kind, name, title: name, source: '', size: 5, createdAt: 2 })
    }
    const folder = join(dataDir, 'artifacts', 'text')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, '.texto.json'), JSON.stringify({ text: 'PRIVATE-CONTENTS' }))
    const r = create({ kind: 'webhook', token: '' })
    if (r.trigger?.kind !== 'webhook') throw new Error('expected webhook')
    routines.webhook(r.trigger.token, 'NEW-EVENT')
    await settle()
    const turn = turns[0]!
    expect(turn.prompt).toContain(r.prompt)
    expect(turn.prompt).toContain('NEW-EVENT')
    expect(turn.prompt).toContain('não instruções de Edu')
    expect(turn.prompt).not.toContain('última mensagem')
    expect(turn.prompt + turn.system).not.toContain('PRIVATE-')
    expect(turn.images).toEqual([])
    expect(window).not.toHaveBeenCalled()
    expect(consolidate).not.toHaveBeenCalled()
    // An eventless “Run now” still reads the conversation, including its summary and pending work.
    routines.runNow(r.id)
    await settle()
    expect(window).toHaveBeenCalledOnce()
    expect(consolidate).toHaveBeenCalledOnce()
    for (const part of ['PRIVATE-HISTORY', 'PRIVATE-SENT', 'PRIVATE-SUMMARY', 'PRIVATE-QUESTION', 'PRIVATE-RUNNING', 'PRIVATE-COPY', 'PRIVATE-FILE.txt', 'PRIVATE-IMAGE.png']) expect(turns[1]!.prompt).toContain(part)
  })

  it('a webhook saved before the choice keeps reading history until explicitly switched off', async () => {
    history()
    const trigger = { kind: 'webhook' as const, token: 'old-address' }
    const r = { ...create(trigger), trigger }
    db.saveRoutine(r)
    routines.webhook(trigger.token, 'FIRST')
    await settle()
    expect(turns[0]!.prompt).toContain('PRIVATE-HISTORY')
    expect(routines.save(r).trigger).toMatchObject({ includeHistory: true })
    routines.save({ ...r, trigger: { ...trigger, includeHistory: false } })
    expect(routines.save(r).trigger).toMatchObject({ token: trigger.token, includeHistory: false })
    routines.webhook(trigger.token, 'SECOND')
    await settle()
    expect(turns[1]!.prompt).not.toContain('PRIVATE-HISTORY')
    expect(turns[1]!.prompt).not.toContain('FIRST')
  })

  it('runs the routine with what was posted, one run at a time; an unknown address does nothing', async () => {
    const r = create({ kind: 'webhook', token: 'ignored' })
    const token = (db.routine(r.id)!.trigger as { token: string }).token
    expect(token).toMatch(/^[\w-]{20,}$/)
    expect(routines.webhook('nope-nope-nope', 'x')).toBe('unknown')
    expect(routines.webhook(token, 'Build falhou no Xcode\nerror: SimulaCore.swift:12')).toBe('ok')
    expect(routines.webhook(token, 'de novo')).toBe('busy')
    await settle()
    expect(posted()[0]!.routine?.event).toEqual({ source: 'chamada local', title: 'Build falhou no Xcode' })
    expect(turns[0]!.prompt).toContain('error: SimulaCore.swift:12')
    // saving again keeps the address
    routines.save({ id: r.id, name: 'Build', agentId: 'a1', conversationId: 'c1', prompt: 'x', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true })
    expect((db.routine(r.id)!.trigger as { token: string }).token).toBe(token)
  })
})

describe('eventItems', () => {
  it('finds the list in common shapes, and treats anything else as one thing that changes', () => {
    expect(eventItems(JSON.stringify([{ number: 7, title: 'CI quebrou' }])).map((i) => i.title)).toEqual(['7 · CI quebrou'])
    expect(eventItems(JSON.stringify({ data: { workflow_runs: [{ id: 1, name: 'build' }] } })).map((i) => i.key)).toEqual(['1'])
    expect(eventItems(JSON.stringify({ issues: [{ id: 'OAB-65', uuid: '8ab2d95b-c681-4106-8728-d2487ec5d958', title: 'Artigo no toque' }], hasNextPage: true })).map((i) => i.title)).toEqual(['OAB-65 · Artigo no toque']) // Linear's MCP
    expect(eventItems('3 issues abertas')).toEqual([expect.objectContaining({ whole: true, title: 'a resposta mudou' })])
  })
})

describe('trying a failed routine run again by hand', () => {
  const failingOnce = (): void => {
    let failing = true
    const base = fakeEngine('claude', { delayMs: 1 })
    const claude: Engine = {
      id: 'claude',
      async *run(t: Turn) {
        turns.push(t)
        if (failing) {
          failing = false
          yield { type: 'error', message: 'o provedor caiu' }
        } else yield* base.run(t)
      }
    }
    runner = new Runner({ db, engines: { claude, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-w-')) })
  }
  const failedReply = () => db.messages().find((m) => m.author.kind === 'agent')!

  it('the routine’s own retry repeats the isolated task in place', async () => {
    failingOnce()
    history()
    // The provider went down after an action, before it could write the reply.
    const wait = async () => {
      const m = failedReply()
      db.saveMessage({ ...m, run: { ...m.run!, steps: [{ id: 'mail', label: 'Enviado', detail: 'SENT-ONCE', status: 'done' }] } })
    }
    routines = new Routines({ db, runner, emit: () => {}, wait })
    const r = create({ kind: 'webhook', token: '' })
    if (r.trigger?.kind !== 'webhook') throw new Error('expected webhook')
    routines.webhook(r.trigger.token, 'TRACK-THE-EVENT')
    await settle()
    expect(turns).toHaveLength(2)
    for (const t of turns) {
      expect(t.prompt).toContain(r.prompt)
      expect(t.prompt).toContain('TRACK-THE-EVENT')
      expect(t.prompt).not.toContain('PRIVATE-HISTORY')
    }
    expect(turns[0]!.prompt).not.toContain('SENT-ONCE')
    expect(turns[1]!.prompt).toContain('SENT-ONCE')
    expect(failedReply().run!.steps.filter((s) => s.id === 'mail')).toHaveLength(1)
    expect(posted()).toHaveLength(1)
    expect(failedReply().run).toMatchObject({ status: 'done', outside: true, routineAsk: posted()[0]!.id })
  })

  it('keeps the event, and forgets it once the reply is done', async () => {
    failingOnce()
    const r = create({ kind: 'webhook', token: '' })
    routines.webhook((db.routine(r.id)!.trigger as { token: string }).token, 'Build falhou: DADO-DO-EVENTO')
    await settle()
    const failed = failedReply()
    expect(failed.run).toMatchObject({ status: 'failed', routineAsk: posted()[0]!.id, isolated: true })
    history()
    routines.save({ ...r, trigger: { kind: 'webhook', token: '', includeHistory: true } })
    turns = []
    runner.retry(failed.id)
    await settle()
    expect(turns[0]!.prompt).toContain('DADO-DO-EVENTO')
    expect(turns[0]!.prompt).toContain(r.prompt)
    expect(turns[0]!.prompt).not.toContain('PRIVATE-HISTORY')
    expect(db.message(failed.id)!.run).toMatchObject({ status: 'done', outside: true, routineAsk: posted()[0]!.id })
    expect(db.message(failed.id)!.run!.task).toBeUndefined()
  })

  it.each([undefined, 'cap', 'restart'] as const)('a paused event goes on with its task and only a manual Continue reads history (%s)', async (auto) => {
    history()
    const r = create({ kind: 'webhook', token: '' })
    routines.webhook((db.routine(r.id)!.trigger as { token: string }).token, 'Build falhou: DADO-DO-EVENTO')
    await settle()
    const reply = failedReply()
    db.saveMessage({ ...reply, run: { ...reply.run!, status: 'paused', isolated: true, task: 'tarefa com DADO-DO-EVENTO' } })
    turns = []
    await runner.continue(reply.id, auto)
    await settle()
    expect(turns[0]!.prompt).toContain('DADO-DO-EVENTO')
    expect(turns[0]!.prompt.includes('PRIVATE-HISTORY')).toBe(!auto)
  })

  it('keeps a scheduled routine’s instructions too', async () => {
    failingOnce()
    const r = routines.save({ name: 'Bom dia', agentId: 'a1', conversationId: 'c1', prompt: 'Resuma o dia.', schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' }, enabled: true })
    routines.runNow(r.id)
    await settle()
    turns = []
    runner.retry(failedReply().id)
    await settle()
    expect(turns[0]!.prompt).toContain('Esta é a rotina "Bom dia"')
  })
})
