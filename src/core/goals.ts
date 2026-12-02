// The board's goals (Quadro): what a person wants to reach, the epics that lead there, the readings that say how
// far we are, and the briefing an agent reads when it works on an epic's task. Rules only: the handlers in index.ts
// and the agents' tools (goal-tools.ts, delivery-tools.ts) call in here.
import { randomUUID } from 'node:crypto'
import { L } from '../shared/lang'
import { UserError } from '../shared/errors'
import type { CoreEvent } from '../shared/rpc'
import {
  MAX_BRIEF_NOTES,
  MAX_EPIC_NOTE,
  MAX_EPIC_TEXT,
  MAX_EPIC_TITLE,
  MAX_GOAL_TITLE,
  progressOf,
  targetReached,
  tasksOfGoal,
  type Epic,
  type EpicInput,
  type EpicNote,
  type Goal,
  type GoalInput,
  type GoalsState,
  type Guard,
  type Measure,
  type Reading
} from '../shared/goals'
import { isTeam, MAX_TASK_RESULT, type Agent, type Routine, type Task, type TaskInput, type TaskState } from '../shared/types'
import type { Db } from './db'
import { dmOwner } from './people'
import type { Routines } from './routines'
import { cleanSchedule, cleanTaskText } from './task-tools'

export interface GoalDeps {
  db: Db
  emit: (e: CoreEvent) => void
  routines: Pick<Routines, 'save' | 'remove'>
}

const goalGone = (): UserError => new UserError(L('Esse objetivo não existe mais.', 'That goal no longer exists.'))
const epicGone = (): UserError => new UserError(L('Esse épico não existe mais.', 'That epic no longer exists.'))
const oneLine = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}
const firstLine = (s: string): string => s.split('\n').find((l) => l.trim())?.trim() ?? ''
const text = (s: unknown, max: number): string => cleanTaskText(s, max)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function listGoals(db: Db, owner: string): GoalsState {
  return { goals: db.goals(owner), epics: db.epics(owner), notes: db.epicNotes(owner), readings: db.readings(owner) }
}

const mineGoal = (db: Db, id: string, owner: string): Goal => {
  const g = db.goal(id)
  if (!g || g.owner !== owner) throw goalGone()
  return g
}
const mineEpic = (db: Db, id: string, owner: string): Epic => {
  const e = db.epic(id)
  if (!e || e.owner !== owner) throw epicGone()
  return e
}

// A team agent that is still around.
const teamAgent = (db: Db, id: string): Agent => {
  const a = db.agent(id)
  if (!a || a.archived || !isTeam(a)) throw new UserError(L('Escolha um agente do time.', 'Pick one of the team’s agents.'))
  return a
}

// The DM an agent has with a person, made when there isn't one yet (a measuring routine speaks there).
export function dmWith(deps: GoalDeps, agentId: string, personId: string): string {
  const { db, emit } = deps
  const had = db.conversations().find((c) => c.kind === 'dm' && c.name === agentId && dmOwner(c, db.ownerId()) === personId)
  if (had) return had.id
  const id = randomUUID()
  db.createConversation({ id, kind: 'dm', name: agentId, members: [agentId], owner: personId })
  emit({ type: 'conversation', conversation: db.conversation(id)! })
  return id
}

// ---------- goals ----------

function cleanMeasure(db: Db, input: Measure, prev: Measure | undefined): Measure {
  const how = input?.how
  if (how !== 'work' && how !== 'number' && how !== 'check') throw new UserError(L('Escolha como vamos saber que chegamos lá.', 'Pick how we will know we got there.'))
  if (how === 'work') return { how }
  const label = text(input.label, 200).replace(/\s+/g, ' ')
  const unit = text(input.unit, 40).replace(/\s+/g, ' ')
  if (how === 'number') {
    if (!finite(input.target)) throw new UserError(L('Diga o número que você quer alcançar.', 'Say the number you want to reach.'))
    if (input.start !== undefined && !finite(input.start)) throw new UserError(L('O número de partida não é válido.', 'The starting number is not valid.'))
  }
  if (input.agentId) teamAgent(db, input.agentId)
  if (input.agentId && input.schedule) cleanSchedule(input.schedule)
  return {
    how,
    ...(label ? { label } : {}),
    ...(how === 'number' && unit ? { unit } : {}),
    ...(how === 'number' && finite(input.start) ? { start: input.start } : {}),
    ...(how === 'number' ? { target: input.target } : {}),
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.agentId && input.schedule ? { schedule: cleanSchedule(input.schedule) } : {}),
    ...(prev?.routineId ? { routineId: prev.routineId } : {}) // only this module sets it: never taken from outside
  }
}

function cleanGuard(g: GoalInput['guard']): Guard | undefined {
  if (!g) return undefined
  const label = text(g.label, 200).replace(/\s+/g, ' ')
  if (!label) throw new UserError(L('Diga o que não pode piorar.', 'Say what must not get worse.'))
  if (!finite(g.limit)) throw new UserError(L('Diga até onde isso pode ir.', 'Say how far that may go.'))
  if (g.direction !== 'below' && g.direction !== 'above') throw new UserError(L('Diga se o limite é pra baixo ou pra cima.', 'Say whether the limit is a ceiling or a floor.'))
  return { label, limit: g.limit, direction: g.direction }
}

// What the measuring routine tells the agent each time it runs.
const measuringPrompt = (goal: Goal): string => {
  const m = goal.measure
  const what = m.label || goal.title
  const unit = m.unit ? ` ${m.unit}` : ''
  const guard = goal.guard
  return L(
    `Meça o objetivo "${goal.title}". ${m.how === 'number' ? `O que medir: ${what}${unit}. A meta é ${m.target}${unit}. Descubra o número de hoje.` : `Confira se isto vale hoje: ${what}.`} Registre com a ferramenta registrar_medida: valor (${m.how === 'check' ? '1 se vale, 0 se não vale' : 'o número'}), prova (de onde veio o dado)${guard ? ` e protecao (o valor de hoje de "${guard.label}", que precisa ficar ${guard.direction === 'below' ? 'abaixo' : 'acima'} de ${guard.limit})` : ''}. Se não conseguir medir, diga por quê em uma linha e não invente.`,
    `Measure the goal "${goal.title}". ${m.how === 'number' ? `What to measure: ${what}${unit}. The target is ${m.target}${unit}. Find today's number.` : `Check whether this holds today: ${what}.`} Record it with the registrar_medida tool: valor (${m.how === 'check' ? '1 if it holds, 0 if it does not' : 'the number'}), prova (where the data came from)${guard ? ` and protecao (today's value of "${guard.label}", which has to stay ${guard.direction === 'below' ? 'below' : 'above'} ${guard.limit})` : ''}. If you cannot measure it, say why in one line and do not make it up.`
  )
}

// The routine that takes the readings follows the goal: made, changed or removed with it.
// Returns the id to keep (undefined: none).
function syncRoutine(deps: GoalDeps, goal: Goal, prev: Goal | undefined): string | undefined {
  const m = goal.measure
  const wanted = goal.state === 'active' && m.how !== 'work' && !!m.agentId && !!m.schedule
  const had = prev?.measure.routineId
  if (!wanted) {
    if (had) deps.routines.remove(had)
    return undefined
  }
  try {
    const routine: Routine = deps.routines.save(
      { id: had, name: L(`Medir: ${goal.title}`, `Measure: ${goal.title}`), agentId: m.agentId!, conversationId: dmWith(deps, m.agentId!, goal.owner), prompt: measuringPrompt(goal), schedule: m.schedule!, enabled: true },
      goal.owner
    )
    return routine.id
  } catch (e) {
    throw new UserError(e instanceof Error ? e.message : String(e))
  }
}

export function saveGoal(deps: GoalDeps, input: GoalInput, owner: string): Goal {
  const { db, emit } = deps
  const prev = input.id ? mineGoal(db, input.id, owner) : undefined
  const title = text(input.title, MAX_GOAL_TITLE).replace(/\s+/g, ' ')
  if (!title) throw new UserError(L('Escreva o que você quer alcançar.', 'Write what you want to reach.'))
  const measure = cleanMeasure(db, input.measure, prev?.measure)
  const guard = input.guard === undefined ? prev?.guard : cleanGuard(input.guard)
  // A work goal's readings come from its tasks, so nothing could ever feed a guard on it.
  if (guard && measure.how === 'work') throw new UserError(L('Uma meta medida pelas tarefas não aceita guarda: nada alimenta o guarda. Tire o guarda ou meça com número ou condição.', 'A goal measured by its tasks cannot take a guard: nothing can feed it. Remove the guard, or measure with a number or a condition.'))
  const mine = db.goals(owner)
  // Reached is only ever set by the board itself; a person reopens a goal or archives it.
  const asked = input.state === 'active' || input.state === 'archived' ? input.state : prev?.state
  const state = asked ?? 'active'
  const now = Date.now()
  const base: Goal = {
    id: prev?.id ?? randomUUID(),
    owner,
    title,
    measure,
    ...(guard ? { guard } : {}),
    position: prev?.position ?? (mine.length ? Math.max(...mine.map((g) => g.position)) + 1 : 0),
    state,
    createdAt: prev?.createdAt ?? now,
    ...(state === 'reached' && prev?.reachedAt ? { reachedAt: prev.reachedAt } : {})
  }
  const routineId = syncRoutine(deps, base, prev)
  const { routineId: _old, ...bare } = base.measure
  const saved: Goal = { ...base, measure: routineId ? { ...bare, routineId } : bare }
  db.saveGoal(saved)
  // Reopened by hand: it may already be at its target, so look again.
  if (saved.state === 'active') settle(deps, saved.id)
  emit({ type: 'goals', for: owner })
  return db.goal(saved.id) ?? saved
}

export function removeGoal(deps: GoalDeps, id: string, owner: string): void {
  const { db, emit } = deps
  const g = db.goal(id)
  if (!g || g.owner !== owner) return
  if (g.measure.routineId) deps.routines.remove(g.measure.routineId)
  db.removeGoal(id)
  emit({ type: 'goals', for: owner })
  emit({ type: 'tasks', for: owner }) // its tasks leave the epics
}

// The first goal is the one in focus.
export function focusGoal(deps: GoalDeps, id: string, owner: string): void {
  const { db, emit } = deps
  const g = mineGoal(db, id, owner)
  const first = db.goals(owner)[0]
  if (first && first.id !== g.id) db.saveGoal({ ...g, position: first.position - 1 })
  emit({ type: 'goals', for: owner })
}

// ---------- epics ----------

export function saveEpic(deps: GoalDeps, input: EpicInput, owner: string): Epic {
  const { db, emit } = deps
  const prev = input.id ? mineEpic(db, input.id, owner) : undefined
  const goal = db.goal(input.goalId)
  if (!goal || goal.owner !== owner) throw goalGone()
  const title = text(input.title, MAX_EPIC_TITLE).replace(/\s+/g, ' ')
  if (!title) throw new UserError(L('Dê um nome ao épico.', 'Give the epic a name.'))
  const pick = (given: string | undefined, before: string | undefined): string | undefined => (given === undefined ? before : text(given, MAX_EPIC_TEXT) || undefined)
  const why = pick(input.why, prev?.why)
  const doneWhen = pick(input.doneWhen, prev?.doneWhen)
  const outOfScope = pick(input.outOfScope, prev?.outOfScope)
  const agentId = input.agentId === undefined ? prev?.agentId : input.agentId || undefined
  if (agentId && agentId !== prev?.agentId) teamAgent(db, agentId)
  const bet = input.bet === undefined ? prev?.bet : input.bet === null ? undefined : finite(input.bet) ? input.bet : undefined
  if (input.bet !== undefined && input.bet !== null && !finite(input.bet)) throw new UserError(L('A aposta precisa ser um número.', 'The bet has to be a number.'))
  const state = input.state ?? prev?.state ?? 'open'
  if (state !== 'open' && state !== 'done') throw new UserError(L('Estado de épico inválido.', 'Invalid epic state.'))
  const now = Date.now()
  const mine = db.epics(owner)
  const position = finite(input.position) ? input.position : (prev?.position ?? (mine.length ? Math.max(...mine.map((e) => e.position)) + 1 : 0))
  const doneAt = state === 'done' ? (prev?.state === 'done' && prev.doneAt ? prev.doneAt : now) : undefined
  const saved: Epic = {
    id: prev?.id ?? randomUUID(),
    goalId: goal.id,
    owner,
    title,
    ...(why ? { why } : {}),
    ...(doneWhen ? { doneWhen } : {}),
    ...(outOfScope ? { outOfScope } : {}),
    ...(agentId ? { agentId } : {}),
    ...(bet !== undefined ? { bet } : {}),
    position,
    state,
    createdAt: prev?.createdAt ?? now,
    ...(doneAt ? { doneAt } : {})
  }
  db.saveEpic(saved)
  emit({ type: 'goals', for: owner })
  return saved
}

export function removeEpic(deps: GoalDeps, id: string, owner: string): void {
  const { db, emit } = deps
  const e = db.epic(id)
  if (!e || e.owner !== owner) return
  db.removeEpic(id)
  emit({ type: 'goals', for: owner })
  emit({ type: 'tasks', for: owner })
}

// An epic's memory: what the team decided or learned while working on it.
export function addNote(deps: GoalDeps, epicId: string, noteText: string, by: string, taskId?: string): EpicNote {
  const note: EpicNote = { id: randomUUID(), epicId, at: Date.now(), text: noteText, by, ...(taskId ? { taskId } : {}) }
  deps.db.addEpicNote(note)
  const owner = deps.db.epic(epicId)?.owner
  if (owner) deps.emit({ type: 'goals', for: owner })
  return note
}

// ---------- readings and "reached" ----------

// Marks the goal reached once its target holds (and the guard does): never the other way around by itself.
export function settle(deps: GoalDeps, goalId: string): void {
  const { db, emit } = deps
  const goal = db.goal(goalId)
  if (!goal || goal.state !== 'active') return
  const tasks = tasksOfGoal(db.tasks(goal.owner), db.epics(goal.owner), goalId)
  if (!targetReached(goal, db.readingsOf(goalId), tasks)) return
  // It stops measuring: the routine is removed even if this runs inside one of its own runs.
  if (goal.measure.routineId) deps.routines.remove(goal.measure.routineId)
  const { routineId: _gone, ...measure } = goal.measure
  db.saveGoal({ ...goal, measure, state: 'reached', reachedAt: Date.now() })
  emit({ type: 'goals', for: goal.owner })
}

// `by`: the person's id or the agent's.
export function addReading(deps: GoalDeps, p: { goalId: string; value: number; note?: string; guardValue?: number }, owner: string, by: string): Reading {
  const { db, emit } = deps
  const goal = mineGoal(db, p.goalId, owner)
  if (goal.state === 'archived') throw new UserError(L('Esse objetivo está arquivado.', 'That goal is archived.'))
  if (goal.measure.how === 'work') throw new UserError(L('Esse objetivo conta as tarefas aceitas: não tem número pra registrar.', 'This goal counts accepted tasks: there is no number to record.'))
  if (!finite(p.value)) throw new UserError(L('O valor precisa ser um número.', 'The value has to be a number.'))
  if (p.guardValue !== undefined && !finite(p.guardValue)) throw new UserError(L('O valor da proteção precisa ser um número.', 'The guard value has to be a number.'))
  const note = text(p.note, 600)
  const reading: Reading = {
    id: randomUUID(),
    goalId: goal.id,
    at: Date.now(),
    value: goal.measure.how === 'check' ? (p.value !== 0 ? 1 : 0) : p.value,
    ...(note ? { note } : {}),
    by,
    ...(p.guardValue !== undefined ? { guardValue: p.guardValue } : {})
  }
  db.addReading(reading)
  settle(deps, goal.id)
  emit({ type: 'goals', for: owner })
  return reading
}

// The goal a routine takes readings for (undefined: it measures nothing).
export function goalOfRoutine(db: Db, routine: Pick<Routine, 'id' | 'owner'> | undefined): Goal | undefined {
  if (!routine?.owner) return undefined
  return db.goals(routine.owner).find((g) => g.state === 'active' && g.measure.routineId === routine.id)
}

// ---------- epic work ----------

// The task that has to be accepted first, while it isn't.
export function blockerOf(db: Db, task: Pick<Task, 'blockedBy'>): Task | undefined {
  const b = task.blockedBy ? db.task(task.blockedBy) : undefined
  return b && b.state !== 'done' ? b : undefined
}
export const isBlocked = (db: Db, task: Pick<Task, 'blockedBy'>): boolean => !!blockerOf(db, task)

// What `saveTask` takes from outside about epics, links and who looks at the work, checked. Left out keeps
// what the task had; null clears.
export function taskLinks(db: Db, owner: string, prev: Task | undefined, input: TaskInput): Pick<Task, 'epicId' | 'blockedBy' | 'reviewerAgentId' | 'personOk'> {
  const epicId = input.epicId === undefined ? prev?.epicId : input.epicId || undefined
  if (epicId && epicId !== prev?.epicId) mineEpic(db, epicId, owner)
  const blockedBy = input.blockedBy === undefined ? prev?.blockedBy : input.blockedBy || undefined
  if (blockedBy && blockedBy !== prev?.blockedBy) {
    const b = db.task(blockedBy)
    if (!b || b.owner !== owner) throw new UserError(L('Essa tarefa não existe mais.', 'That task no longer exists.'))
    // Neither itself nor a loop of tasks waiting on each other.
    for (let at: Task | undefined = b, hops = 0; at && hops < 50; at = at.blockedBy ? db.task(at.blockedBy) : undefined, hops++)
      if (prev && at.id === prev.id) throw new UserError(L('Uma tarefa não pode esperar por ela mesma, nem por uma que espera por ela.', 'A task cannot wait for itself, or for one that waits for it.'))
  }
  const reviewerAgentId = input.reviewerAgentId === undefined ? prev?.reviewerAgentId : input.reviewerAgentId || undefined
  if (reviewerAgentId && reviewerAgentId !== prev?.reviewerAgentId) teamAgent(db, reviewerAgentId)
  const personOk = input.personOk === undefined ? prev?.personOk : input.personOk || undefined
  return { ...(epicId ? { epicId } : {}), ...(blockedBy ? { blockedBy } : {}), ...(reviewerAgentId ? { reviewerAgentId } : {}), ...(personOk ? { personOk: true } : {}) }
}

// What a task keeps through a hand edit: where its work stands. Leaving review by hand ends the wait.
export function carriedWork(prev: Task | undefined, state: TaskState | undefined): Partial<Task> {
  if (!prev) return {}
  return {
    ...(prev.workMessageId ? { workMessageId: prev.workMessageId } : {}),
    ...(prev.startedAt ? { startedAt: prev.startedAt } : {}),
    ...(prev.delivery ? { delivery: prev.delivery } : {}),
    ...(prev.reviewRound ? { reviewRound: prev.reviewRound } : {}),
    ...(prev.reviewNote ? { reviewNote: prev.reviewNote } : {}),
    ...(prev.acceptedAt ? { acceptedAt: prev.acceptedAt } : {}),
    ...(prev.acceptedBy ? { acceptedBy: prev.acceptedBy } : {}),
    ...(state === 'review' && prev.reviewStage ? { reviewStage: prev.reviewStage } : {})
  }
}

// Starting an epic's task keeps its row (the work's dates draw the burndown): it goes to "doing" with the id of the
// message that opens the work. Returns that id, for `runner.send` to use.
export function beginEpicWork(db: Db, task: Task): string {
  const blocker = blockerOf(db, task)
  if (blocker) throw new UserError(L(`Essa tarefa espera por "${blocker.title}", que ainda não foi aceita.`, `This task waits for "${blocker.title}", which has not been accepted yet.`))
  if (task.state === 'done') throw new UserError(L('Essa tarefa já foi aceita.', 'This task was already accepted.'))
  if (task.state === 'review') throw new UserError(L('Essa tarefa já foi entregue e está esperando o ok.', 'This task was already handed in and is waiting for the ok.'))
  // Started already: a second start would open another conversation for the same work, with the first still going.
  if (task.state === 'doing' && task.workMessageId) throw new UserError(L('Essa tarefa já começou.', 'This task has already started.'))
  const id = randomUUID()
  db.saveTask({ ...task, state: 'doing', doneAt: undefined, result: undefined, workMessageId: id, startedAt: Date.now() })
  return id
}

// ---------- the briefing ----------

const describeMeasure = (g: Goal): string => {
  const m = g.measure
  if (m.how === 'work') return L('contando as tarefas aceitas', 'counting the accepted tasks')
  const what = m.label || g.title
  if (m.how === 'check') return L(`conferindo se isto vale: ${what}`, `checking whether this holds: ${what}`)
  const unit = m.unit ? ` ${m.unit}` : ''
  return L(`${what}${m.start !== undefined ? `, de ${m.start}${unit}` : ''} até ${m.target}${unit}`, `${what}${m.start !== undefined ? `, from ${m.start}${unit}` : ''} to ${m.target}${unit}`)
}

const standing = (db: Db, g: Goal): string => {
  if (g.measure.how === 'work') {
    const p = progressOf(tasksOfGoal(db.tasks(g.owner), db.epics(g.owner), g.id))
    return L(`${p.accepted} de ${p.total} tarefas aceitas`, `${p.accepted} of ${p.total} tasks accepted`)
  }
  const latest = db.readingsOf(g.id).at(-1)
  if (!latest) return L('ainda sem nenhuma medida', 'no reading yet')
  if (g.measure.how === 'check') return latest.value === 1 ? L('hoje vale', 'holds today') : L('hoje ainda não vale', 'does not hold yet')
  const unit = g.measure.unit ? ` ${g.measure.unit}` : ''
  return L(`hoje em ${latest.value}${unit}, meta ${g.measure.target}${unit}`, `now at ${latest.value}${unit}, target ${g.measure.target}${unit}`)
}

// What an agent reads when it works on a task of an epic: where the work leads, what was already decided and
// delivered, what waits on it, and how to hand it in (a reviewer, or a routine's run, isn't told that). Undefined: the task has no epic.
export function epicBriefing(db: Db, task: Pick<Task, 'id' | 'epicId'>, reader: 'author' | 'reviewer' | 'routine' = 'author'): string | undefined {
  const epic = task.epicId ? db.epic(task.epicId) : undefined
  if (!epic) return undefined
  const goal = db.goal(epic.goalId)
  const all = db.tasksOfEpic(epic.id)
  const before = all
    .filter((t) => t.id !== task.id && t.state === 'done')
    .sort((a, b) => (b.acceptedAt ?? b.doneAt ?? 0) - (a.acceptedAt ?? a.doneAt ?? 0))
    .slice(0, 5)
  const next = all.filter((t) => t.blockedBy === task.id && t.state !== 'done')
  const notes = db.notesOf(epic.id).slice(0, MAX_BRIEF_NOTES).reverse() // newest first in the db; read oldest to newest
  const parts = [
    L(`## O épico desta tarefa: "${epic.title}"`, `## This task's epic: "${epic.title}"`),
    goal ? L(`Serve ao objetivo "${goal.title}", que medimos ${describeMeasure(goal)}. Situação: ${standing(db, goal)}.`, `It serves the goal "${goal.title}", which we measure ${describeMeasure(goal)}. Standing: ${standing(db, goal)}.`) : '',
    epic.why ? L(`Por quê: ${epic.why}`, `Why: ${epic.why}`) : '',
    epic.doneWhen ? L(`Pronto quando: ${epic.doneWhen}`, `Done when: ${epic.doneWhen}`) : '',
    epic.outOfScope ? L(`Fora do escopo: ${epic.outOfScope}`, `Out of scope: ${epic.outOfScope}`) : '',
    before.length ? `${L('Já aceito neste épico', 'Already accepted in this epic')}:\n${before.map((t) => `- ${t.title}${t.result ? `: ${oneLine(firstLine(t.result), 140)}` : ''}`).join('\n')}` : '',
    next.length ? `${L('O que vem depois (espera esta tarefa)', 'What comes next (waits on this task)')}:\n${next.map((t) => `- ${t.title}`).join('\n')}` : '',
    reader !== 'author'
      ? ''
      : L(
      'Esta tarefa só conta como feita depois que você chamar entregar_tarefa (o resultado, e um arquivo se houver): responder na conversa não entrega. Chame entregar_tarefa antes de encerrar, mesmo numa tarefa curta. O que a equipe decidiu e vale guardar para as próximas tarefas, registre com anotar_no_epico.',
      'This task only counts as done once you call entregar_tarefa (the result, and a file if there is one): answering in the conversation does not hand it in. Call entregar_tarefa before you finish, even on a short task. What the team decided and is worth keeping for the next tasks, record with anotar_no_epico.'
    ),
    notes.length ? `${L('O que a equipe já decidiu neste épico', 'What the team already decided in this epic')}:\n${notes.map((n) => `- ${oneLine(n.text, MAX_EPIC_NOTE)}`).join('\n')}` : ''
  ]
  return parts.filter(Boolean).join('\n')
}

// A task's result as kept when it is accepted.
export const resultOf = (s: string): string => cleanTaskText(s, MAX_TASK_RESULT)
