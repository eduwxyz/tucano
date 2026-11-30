// The board's goals and epics (src/core/goals.ts) and a task's delivery with review (src/core/delivery.ts),
// through the real core with the fake engine: "entregue: …" in a task's notes makes its agent hand it in, and
// "(ajustar: …)" makes the reviewer send it back.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MAX_BRIEF_NOTES, MAX_REVIEW_ROUNDS, type Epic, type Goal, type GoalsState, type Reading } from '../src/shared/goals'
import type { Person, Task } from '../src/shared/types'
import { Db } from '../src/core/db'
import { epicBriefing } from '../src/core/goals'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 90_000 : 45_000 })

let core: TestCore
let ana: Client // the owner
let bia: Client // a member
let lia: string
let theo: string
let me: string
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const until = async (ok: () => Promise<boolean>, ms = 30_000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 25))
  }
}
const tasks = (): Promise<Task[]> => ana.call<Task[]>('tasks')
const taskOf = async (id: string): Promise<Task | undefined> => (await tasks()).find((t) => t.id === id)
const goals = (): Promise<GoalsState> => ana.call<GoalsState>('goals')
const goalOf = async (id: string): Promise<Goal | undefined> => (await goals()).goals.find((g) => g.id === id)
// A goal counted by its work, with one epic.
const newEpic = async (title: string): Promise<{ goal: Goal; epic: Epic }> => {
  const goal = await ana.call<Goal>('saveGoal', { title: `Objetivo de ${title}`, measure: { how: 'work' } })
  const epic = await ana.call<Epic>('saveEpic', { goalId: goal.id, title, why: 'Porque sim.' })
  return { goal, epic }
}
const newTask = (epicId: string, title: string, extra: Record<string, unknown> = {}): Promise<Task> => ana.call<Task>('saveTask', { task: { title, agentId: lia, epicId, ...extra } })
// Started, and waited for until it is where the test expects.
const run = async (t: Task, there: (t: Task) => boolean): Promise<Task> => {
  await ana.call('startTask', { id: t.id })
  await until(async () => there((await taskOf(t.id))!))
  return (await taskOf(t.id))!
}

beforeAll(async () => {
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  const snap = await ana.call<{ agents: { id: string; handle: string }[]; me?: { id: string } }>('snapshot')
  lia = snap.agents.find((a) => a.handle === 'lia')!.id
  theo = snap.agents.find((a) => a.handle === 'theo')!.id
  const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member' })
  const r = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name: 'Bia' }, 'join-result')
  bia = core.connect(r.data.person!.id)
  me = (await ana.call<Goal>('saveGoal', { title: 'De quem é', measure: { how: 'work' } })).owner
}, 30_000)
afterAll(() => {
  try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
})

describe('goals and epics', () => {
  it('a goal is a sentence and how we will know; each person has their own', async () => {
    const g = await ana.call<Goal>('saveGoal', { title: '  Clientes   satisfeitos ', measure: { how: 'number', label: 'NPS', start: 42, target: 60 } })
    expect(g).toMatchObject({ title: 'Clientes satisfeitos', state: 'active', owner: me, measure: { how: 'number', start: 42, target: 60 } })
    expect(await err(ana.call('saveGoal', { title: '   ', measure: { how: 'work' } }))).not.toBe('ok')
    expect((await bia.call<GoalsState>('goals')).goals).toEqual([])
    expect(await err(bia.call('saveEpic', { goalId: g.id, title: 'da Bia' }))).not.toBe('ok')
    expect(await err(bia.call('addReading', { goalId: g.id, value: 50 }))).not.toBe('ok')
    await bia.call('removeGoal', { id: g.id }).catch(() => {})
    expect(await goalOf(g.id)).toBeDefined()
  })

  it('the goal put in focus comes first', async () => {
    const list = (await goals()).goals.filter((g) => g.state === 'active')
    const last = list[list.length - 1]!
    await ana.call('focusGoal', { id: last.id })
    expect((await goals()).goals.filter((g) => g.state === 'active')[0]!.id).toBe(last.id)
  })

  it('a reading at the target reaches the goal, unless what must not get worse did', async () => {
    const guard = { label: 'espera', limit: 30, direction: 'below' }
    const g = await ana.call<Goal>('saveGoal', { title: 'Com proteção', measure: { how: 'number', label: 'NPS', start: 40, target: 60 }, guard })
    const first = await ana.call<Reading>('addReading', { goalId: g.id, value: 61, guardValue: 45, note: ' pesquisa de maio ' })
    expect(first).toMatchObject({ value: 61, guardValue: 45, note: 'pesquisa de maio', by: me })
    expect((await goalOf(g.id))!.state).toBe('active')
    await ana.call('addReading', { goalId: g.id, value: 61, guardValue: 20 })
    expect(await goalOf(g.id)).toMatchObject({ state: 'reached' })
    expect((await goalOf(g.id))!.reachedAt).toBeGreaterThan(0)
  })

  it('a goal counted by its work takes no reading, and a reading has to be a number', async () => {
    const { goal } = await newEpic('Sem número')
    expect(await err(ana.call('addReading', { goalId: goal.id, value: 3 }))).toMatch(/tarefas aceitas|accepted tasks/)
    const g = await ana.call<Goal>('saveGoal', { title: 'Com número', measure: { how: 'number', label: 'vendas', start: 0, target: 10 } })
    expect(await err(ana.call('addReading', { goalId: g.id, value: Number.NaN }))).not.toBe('ok')
  })

  it("removing a goal takes its epics and leaves their tasks on the list, in no epic", async () => {
    const { goal, epic } = await newEpic('Vai embora')
    const t = await newTask(epic.id, 'Fica na lista')
    expect(t.epicId).toBe(epic.id)
    await ana.call('removeGoal', { id: goal.id })
    const state = await goals()
    expect(state.goals.some((g) => g.id === goal.id)).toBe(false)
    expect(state.epics.some((e) => e.id === epic.id)).toBe(false)
    expect(await taskOf(t.id)).toMatchObject({ title: 'Fica na lista' })
    expect((await taskOf(t.id))!.epicId).toBeUndefined()
  })
})

describe("an epic's task", () => {
  it('a task in no epic still leaves the list when started', async () => {
    const t = await ana.call<Task>('saveTask', { task: { title: 'Sem épico', agentId: lia } })
    await ana.call('startTask', { id: t.id })
    expect(await taskOf(t.id)).toBeUndefined()
  })

  it("stays on the board when started, with the message that began the work; ending the reply doesn't hand it in", async () => {
    const { epic } = await newEpic('Fica no quadro')
    const t = await newTask(epic.id, 'Só conversar')
    const doing = await run(t, (x) => x.state === 'doing')
    expect(doing.workMessageId).toBeTruthy()
    expect(doing.startedAt).toBeGreaterThan(0)
    await new Promise((r) => setTimeout(r, 400)) // the agent's reply ends
    expect((await taskOf(t.id))!.state).toBe('doing')
    expect(await err(ana.call('startTask', { id: t.id }))).not.toBe('ok') // not twice
    // The person counts it as delivered: with nobody to say ok, it is accepted.
    await ana.call('deliverTask', { taskId: t.id })
    expect(await taskOf(t.id)).toMatchObject({ state: 'done' })
    expect((await taskOf(t.id))!.acceptedAt).toBeGreaterThan(0)
  })

  it('handed in with nobody to say ok: accepted at once, and the epic remembers', async () => {
    const { goal, epic } = await newEpic('Entrega direta')
    const t = await newTask(epic.id, 'Escrever a página', { notes: 'entregue: A página está pronta, com as três telas.' })
    const done = await run(t, (x) => x.state === 'done')
    expect(done).toMatchObject({ acceptedBy: lia, delivery: { text: 'A página está pronta, com as três telas.' } })
    expect(done.acceptedAt).toBeGreaterThan(0)
    const state = await goals()
    expect(state.notes.filter((n) => n.epicId === epic.id).map((n) => n.text).join('\n')).toMatch(/(Aceita|Accepted): Escrever a página/)
    // Its only task accepted: the goal that counts work is reached.
    expect(state.goals.find((g) => g.id === goal.id)!.state).toBe('reached')
  })

  it('a file handed in goes along as part of the delivery', async () => {
    const { epic } = await newEpic('Com arquivo')
    const t = await newTask(epic.id, 'Propor a tela', { notes: 'entregue: Proposta pronta.\narquivo tela.html: <h1>Oi</h1>' })
    const done = await run(t, (x) => x.state === 'done')
    expect(done.delivery!.artifactIds).toHaveLength(1)
  })

  it("a task that waits on another can't start until that one is accepted", async () => {
    const { epic } = await newEpic('Em ordem')
    const first = await newTask(epic.id, 'Primeiro', { notes: 'entregue: feito.' })
    const second = await newTask(epic.id, 'Depois', { blockedBy: first.id })
    expect(second.blockedBy).toBe(first.id)
    expect(await err(ana.call('startTask', { id: second.id }))).not.toBe('ok')
    expect((await taskOf(second.id))!.state).toBeUndefined()
    // Two tasks can't wait on each other.
    expect(await err(ana.call('saveTask', { task: { id: first.id, title: first.title, blockedBy: second.id } }))).not.toBe('ok')
    await run(first, (x) => x.state === 'done')
    await run(second, (x) => x.state === 'doing') // the link stays; it just holds nothing back anymore
  })

  it('a teammate reviews and passes it, then the person says ok: only then it counts', async () => {
    const { goal, epic } = await newEpic('Com revisão')
    const t = await newTask(epic.id, 'Proposta com revisão', { notes: 'entregue: Proposta pronta.', reviewerAgentId: theo, personOk: true })
    const waiting = await run(t, (x) => x.state === 'review' && x.reviewStage === 'person')
    expect(waiting.reviewNote).toBeTruthy()
    expect(waiting.acceptedAt).toBeUndefined()
    expect((await goalOf(goal.id))!.state).toBe('active')
    // Nobody else decides it.
    await bia.call('decideDelivery', { taskId: t.id, decision: 'accepted' }).catch(() => {})
    expect((await taskOf(t.id))!.state).toBe('review')
    await ana.call('decideDelivery', { taskId: t.id, decision: 'accepted' })
    expect(await taskOf(t.id)).toMatchObject({ state: 'done', acceptedBy: me })
    expect((await goalOf(goal.id))!.state).toBe('reached')
  })

  it('with only a teammate to say ok, its "passou" accepts the task', async () => {
    const { epic } = await newEpic('Só o colega')
    const t = await newTask(epic.id, 'Revisada pelo Theo', { notes: 'entregue: Pronto.', reviewerAgentId: theo })
    const done = await run(t, (x) => x.state === 'done')
    expect(done.acceptedBy).toBe(theo)
  })

  it(`sent back by the reviewer ${MAX_REVIEW_ROUNDS} times, it stops going back and forth and goes up to the person`, async () => {
    const { epic } = await newEpic('Vai e volta')
    const t = await newTask(epic.id, 'Nunca passa', { notes: 'entregue: Tentativa. (ajustar: falta o preço)', reviewerAgentId: theo })
    const up = await run(t, (x) => x.state === 'review' && x.reviewStage === 'person')
    expect(up.reviewRound).toBe(MAX_REVIEW_ROUNDS)
    expect(up.reviewNote).toMatch(/falta o preço/)
    expect(up.acceptedAt).toBeUndefined()
  })

  it('the person sends it back in their own words, and it comes back handed in again', async () => {
    const { epic } = await newEpic('Ajuste da pessoa')
    const t = await newTask(epic.id, 'Quase lá', { notes: 'entregue: Primeira versão.', personOk: true })
    const first = await run(t, (x) => x.state === 'review' && x.reviewStage === 'person')
    expect(await err(ana.call('decideDelivery', { taskId: t.id, decision: 'adjust', note: '   ' }))).not.toBe('ok')
    await ana.call('decideDelivery', { taskId: t.id, decision: 'adjust', note: 'Troque o título.' })
    await until(async () => {
      const x = (await taskOf(t.id))!
      return x.state === 'review' && x.reviewStage === 'person' && x.delivery!.at > first.delivery!.at
    })
    expect((await taskOf(t.id))!.acceptedAt).toBeUndefined()
  })
})

describe("what the agent reads of its task's epic", () => {
  const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-epics-')), 'test.db'))
  const owner = db.ownerId()
  const now = Date.now()
  db.saveGoal({ id: 'g', owner, title: 'Clientes satisfeitos', measure: { how: 'work' }, position: 1, state: 'active', createdAt: now })
  db.saveEpic({ id: 'e', goalId: 'g', owner, title: 'Central de ajuda', why: 'Metade das conversas se repete.', doneWhen: 'Dez páginas no ar.', outOfScope: 'Vídeos.', position: 1, state: 'open', createdAt: now })
  const task = (t: Partial<Task> & { id: string; title: string }): Task => ({ owner, position: 1, createdAt: now, epicId: 'e', ...t })
  db.saveTask(task({ id: 't-done', title: 'Levantar as dúvidas', state: 'done', doneAt: now, acceptedAt: now, result: 'Dez dúvidas listadas.\nSegunda linha.' }))
  db.saveTask(task({ id: 't-now', title: 'Propor a tela' }))
  db.saveTask(task({ id: 't-next', title: 'Publicar a tela', blockedBy: 't-now' }))
  for (let i = 1; i <= MAX_BRIEF_NOTES + 2; i++) db.addEpicNote({ id: `n${i}`, epicId: 'e', at: now + i, text: `Decisão ${i}.`, by: owner })

  it('the goal, the why, the done-when, what is out, what was accepted and what waits on this task', () => {
    const text = epicBriefing(db, { id: 't-now', epicId: 'e' })!
    for (const piece of ['Central de ajuda', 'Clientes satisfeitos', 'Metade das conversas se repete.', 'Dez páginas no ar.', 'Vídeos.', 'Levantar as dúvidas: Dez dúvidas listadas.', 'Publicar a tela']) expect(text).toContain(piece)
    expect(text).not.toContain('Segunda linha')
    expect(text).toContain('entregar_tarefa')
  })

  it(`the last ${MAX_BRIEF_NOTES} things the team decided, oldest first`, () => {
    const text = epicBriefing(db, { id: 't-now', epicId: 'e' })!
    expect(text).not.toContain('Decisão 2.')
    expect(text.indexOf('Decisão 3.')).toBeGreaterThan(-1)
    expect(text.indexOf('Decisão 3.')).toBeLessThan(text.indexOf(`Decisão ${MAX_BRIEF_NOTES + 2}.`))
  })

  it("the reviewer reads the same without being told to hand in; a task in no epic has no briefing", () => {
    const text = epicBriefing(db, { id: 't-now', epicId: 'e' }, 'reviewer')!
    expect(text).toContain('Metade das conversas se repete.')
    expect(text).not.toContain('entregar_tarefa')
    expect(epicBriefing(db, { id: 'x' })).toBeUndefined()
    expect(epicBriefing(db, { id: 'x', epicId: 'gone' })).toBeUndefined()
  })
})
