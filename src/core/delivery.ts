// An epic task's delivery: the agent hands the work in, another agent and/or the person look at it, and only what
// was accepted counts (src/shared/goals.ts). The review request goes to the reviewer's DM with the person, as an
// automatic message through `runner.send`: a delegation (`pedir`, src/core/delegations.ts) is opened from inside the
// asker's own reply and hands the asker a new turn when it ends, which is not what a review is.
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { L } from '../shared/lang'
import { UserError } from '../shared/errors'
import { MAX_EPIC_NOTE, MAX_REVIEW_ROUNDS, type Delivery } from '../shared/goals'
import { isTeam, MAX_TASK_RESULT, type Agent, type Artifact, type Task } from '../shared/types'
import { artifactKind } from './computer'
import type { Db } from './db'
import { addNote, dmWith, epicBriefing, settle, type GoalDeps } from './goals'
import { cleanTaskText, taskBody } from './task-tools'

export interface DeliveryDeps extends GoalDeps {
  // Posts a message as a person, in a conversation (and thread); `id`: the message's own.
  send: (conversationId: string, text: string, threadId: string | undefined, by: string, id?: string) => void
  dataDir?: string | undefined
}

export const MAX_DELIVERY_TEXT = 8_000
const MAX_DELIVERY_FILE = 2_000_000
const MAX_FILE_NAME = 120

const taskGone = (): UserError => new UserError(L('Essa tarefa não existe mais.', 'That task no longer exists.'))
const firstLine = (s: string): string => s.split('\n').find((l) => l.trim())?.trim() ?? ''
const oneLine = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

// ---------- which task a run is about ----------

// The epic task a run works on, for the person it answers: the one whose work message opened the thread this reply is in,
// or that this reply answers (outside a thread, the first reply is only linked by what it answers). Another person's
// task in a shared thread stays theirs: their briefing and tools don't reach whoever else replies there.
export function workingTask(db: Db, personId: string, keys: { threadId?: string; replyTo?: string }): Task | undefined {
  for (const k of [keys.threadId, keys.replyTo]) {
    const t = k ? db.taskByWorkMessage(k) : undefined
    if (t?.epicId && t.owner === personId) return t
  }
  return undefined
}

// The task whose delivery this reviewer was asked to look at, in the run that answers that request.
export function reviewedTask(db: Db, owner: string, agentId: string, keys: { threadId?: string; replyTo?: string }): Task | undefined {
  const at = [keys.threadId, keys.replyTo].filter((k): k is string => !!k)
  if (!at.length) return undefined
  return db.tasks(owner).find((t) => t.state === 'review' && t.reviewStage === 'agent' && t.reviewerAgentId === agentId && !!t.delivery?.requestId && at.includes(t.delivery.requestId))
}

// ---------- talking to the author ----------

// Said in the work thread as the person's own message, so the agent that did the work goes on.
function tellAuthor(deps: DeliveryDeps, task: Task, body: string): void {
  const { db } = deps
  const root = task.workMessageId
  const conversationId = root ? db.messageConversation(root) : undefined
  if (!root || !conversationId) return
  const agent = task.agentId ? db.agent(task.agentId) : undefined
  const channel = db.conversation(conversationId, task.owner)?.kind === 'channel'
  deps.send(conversationId, `${channel && agent ? `@${agent.handle} ` : ''}${body}`, root, task.owner)
}

// ---------- accepting ----------

// What follows an acceptance (by whoever): the epic remembers it, the goal may be reached, the screens hear of it.
export function afterAccept(deps: DeliveryDeps, task: Task, by: string): void {
  const { db, emit } = deps
  const epic = task.epicId ? db.epic(task.epicId) : undefined
  if (epic) {
    // Short on purpose: these notes are read at a glance on the epic's page and by every next agent.
    const first = oneLine(firstLine(task.result ?? task.delivery?.text ?? ''), 140)
    const title = oneLine(task.title, 60)
    addNote(deps, epic.id, oneLine(L(`Aceita: ${title}${first ? `. ${first}` : ''}`, `Accepted: ${title}${first ? `. ${first}` : ''}`), MAX_EPIC_NOTE), by, task.id)
    settle(deps, epic.goalId)
  }
  emit({ type: 'tasks', for: task.owner })
}

// `by`: the person's id or the agent's.
function accept(deps: DeliveryDeps, task: Task, by: string): Task {
  const now = Date.now()
  const result = cleanTaskText(task.delivery?.text ?? task.result ?? '', MAX_TASK_RESULT)
  const saved: Task = { ...task, state: 'done', doneAt: now, acceptedAt: now, acceptedBy: by, reviewStage: undefined, ...(result ? { result } : {}) }
  deps.db.saveTask(saved)
  afterAccept(deps, saved, by)
  return saved
}

// ---------- handing in ----------

// Where a delivery goes next. Neither a reviewer nor the person's ok: accepted at once. Otherwise it waits in "review".
function route(deps: DeliveryDeps, task: Task): Task {
  const { db, emit } = deps
  const reviewer = task.reviewerAgentId ? db.agent(task.reviewerAgentId) : undefined
  const asks = !!reviewer && !reviewer.archived && isTeam(reviewer)
  // A reviewer configured but gone (deleted, archived, no longer on the team) can't look: the person decides instead.
  const gone = !asks && !!task.reviewerAgentId
  if (!asks && !task.personOk && !gone) return accept(deps, task, task.agentId ?? task.owner)
  if (!asks) {
    const saved: Task = {
      ...task,
      state: 'review',
      reviewStage: 'person',
      ...(gone ? { reviewNote: L('O revisor desta entrega não está mais no time. Você decide se aceita.', 'The reviewer of this delivery is no longer on the team. You decide whether to accept it.') } : {})
    }
    db.saveTask(saved)
    emit({ type: 'tasks', for: task.owner })
    return saved
  }
  const requestId = randomUUID()
  const saved: Task = { ...task, state: 'review', reviewStage: 'agent', delivery: { ...task.delivery!, requestId } }
  db.saveTask(saved)
  emit({ type: 'tasks', for: task.owner })
  const conversationId = dmWith(deps, reviewer!.id, task.owner)
  deps.send(conversationId, reviewRequest(db, saved, reviewer!), undefined, task.owner, requestId)
  return saved
}

// The automatic request the reviewer reads: the epic's briefing, the task and what was delivered.
function reviewRequest(db: Db, task: Task, reviewer: Agent): string {
  const author = task.agentId ? db.agent(task.agentId)?.name : undefined
  const files = (task.delivery?.artifactIds ?? []).map((id) => db.artifact(id)?.title).filter((t): t is string => !!t)
  const round = task.reviewRound ?? 0
  return [
    L(
      `Pedido automático de revisão do quadro (não é uma conversa, ninguém escreveu isto agora). ${reviewer.name}, revise a entrega da tarefa "${task.title}"${author ? `, feita por ${author}` : ''}${round ? ` (já voltou ${round} ${round === 1 ? 'vez' : 'vezes'} para ajuste)` : ''}. Responda chamando revisar_entrega: veredito "passou" se cumpre o que a tarefa e o épico pedem, ou "ajustar" com uma nota do que falta (e pontos, se quiser listar). Peça ajuste só pelo que falta de fato.`,
      `Automatic review request from the board (not a conversation, nobody wrote this just now). ${reviewer.name}, review the delivery of the task "${task.title}"${author ? `, done by ${author}` : ''}${round ? ` (already sent back ${round} ${round === 1 ? 'time' : 'times'} for changes)` : ''}. Answer by calling revisar_entrega: verdict "passou" (passed) if it meets what the task and the epic ask for, or "ajustar" (adjust) with a note on what is missing (and points, if you want to list them). Ask for changes only for what is truly missing.`
    ),
    epicBriefing(db, task, 'reviewer') ?? '',
    `${L('## A tarefa', '## The task')}\n${taskBody(task)}`,
    `${L('## A entrega', '## The delivery')}\n${task.delivery?.text ?? ''}`,
    files.length ? `${L('Arquivos entregues', 'Files delivered')}: ${files.join(', ')}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')
}

// A file the agent hands in with the work, kept as an artifact of the conversation the run is in.
function keepFile(deps: DeliveryDeps, agent: Agent, run: { conversationId: string; messageId: string }, file: { nome: string; conteudo: string; tipo: 'html' | 'markdown' }): Artifact {
  const { db, emit, dataDir } = deps
  if (!dataDir) throw new UserError(L('Não consigo guardar arquivos aqui.', 'I cannot keep files here.'))
  const ext = file.tipo === 'html' ? (/\.html?$/i.test(file.nome) ? '' : '.html') : /\.(md|markdown)$/i.test(file.nome) ? '' : '.md'
  // The name is cut to a safe length, keeping its extension (the one added here, or the one it already has).
  const stem = file.nome.replace(/[\\/]/g, '_').replace(/^\.+/, '').trim() || L('entrega', 'delivery')
  const name = `${stem}${ext}`
  const tail = ext || /\.(html?|md|markdown)$/i.exec(stem)?.[0] || ''
  const safe = name.length <= MAX_FILE_NAME ? name : `${name.slice(0, MAX_FILE_NAME - tail.length)}${tail}`
  const id = randomUUID()
  mkdirSync(join(dataDir, 'artifacts', id), { recursive: true })
  writeFileSync(join(dataDir, 'artifacts', id, safe), file.conteudo)
  const artifact: Artifact = { id, agentId: agent.id, conversationId: run.conversationId, messageId: run.messageId, kind: artifactKind(safe), name: safe, title: oneLine(file.nome, 120), source: 'entregar_tarefa', size: Buffer.byteLength(file.conteudo), createdAt: Date.now() }
  db.saveArtifact(artifact)
  emit({ type: 'artifact', artifact })
  return artifact
}

export type HandInFile = { nome: string; conteudo: string; tipo: 'html' | 'markdown' }

// `entregar_tarefa`: the agent hands the work in. `produced`: the artifacts this run made so far.
export function handIn(deps: DeliveryDeps, task: Task, agent: Agent, args: { resultado: string; arquivo?: HandInFile }, produced: string[], run: { conversationId: string; messageId: string }): { task: Task; artifact?: Artifact } {
  if (task.state !== 'doing') throw new UserError(L('Esta tarefa não está em andamento: já foi entregue ou aceita.', 'This task is not in progress: it was already handed in or accepted.'))
  const text = cleanTaskText(args.resultado, MAX_DELIVERY_TEXT)
  if (!text) throw new UserError(L('Falta o resultado (resultado): diga o que ficou feito.', 'The result (resultado) is missing: say what got done.'))
  if (args.arquivo && args.arquivo.conteudo.length > MAX_DELIVERY_FILE) throw new UserError(L('O arquivo é grande demais pra entregar assim.', 'The file is too big to hand in this way.'))
  const artifact = args.arquivo ? keepFile(deps, agent, run, args.arquivo) : undefined
  const delivery: Delivery = { text, artifactIds: [...new Set([...produced, ...(artifact ? [artifact.id] : [])])], at: Date.now() }
  const saved = route(deps, { ...task, delivery, reviewNote: undefined })
  return { task: saved, ...(artifact ? { artifact } : {}) }
}

// ---------- looking at it ----------

// Sent back to the agent for changes; from the 2nd refusal by the reviewer it goes up to the person.
export type Verdict = 'passou' | 'ajustar'

// `revisar_entrega`: the reviewer's answer.
export function reviewVerdict(deps: DeliveryDeps, task: Task, reviewer: Agent, verdict: Verdict, note: string): Task {
  const { db, emit } = deps
  if (task.state !== 'review' || task.reviewStage !== 'agent' || task.reviewerAgentId !== reviewer.id) throw new UserError(L('Essa entrega não está esperando a sua revisão.', 'This delivery is not waiting for your review.'))
  if (verdict === 'passou') {
    if (task.personOk) {
      const saved: Task = { ...task, reviewStage: 'person', reviewNote: note }
      db.saveTask(saved)
      emit({ type: 'tasks', for: task.owner })
      return saved
    }
    return accept(deps, { ...task, reviewNote: note }, reviewer.id)
  }
  const round = (task.reviewRound ?? 0) + 1
  if (round >= MAX_REVIEW_ROUNDS) {
    // No more bouncing between agents: the person decides, with the reviewer's note in front of them.
    const saved: Task = { ...task, reviewStage: 'person', reviewRound: round, reviewNote: note }
    db.saveTask(saved)
    emit({ type: 'tasks', for: task.owner })
    return saved
  }
  const saved: Task = { ...task, state: 'doing', reviewStage: undefined, reviewRound: round, reviewNote: note }
  db.saveTask(saved)
  emit({ type: 'tasks', for: task.owner })
  tellAuthor(
    deps,
    saved,
    L(
      `Revisão automática de "${task.title}" (${reviewer.name}): pede ajustes.\n\n${note}\n\nFaça os ajustes e entregue de novo com entregar_tarefa.`,
      `Automatic review of "${task.title}" (${reviewer.name}): changes requested.\n\n${note}\n\nMake the changes and hand it in again with entregar_tarefa.`
    )
  )
  return saved
}

// `decideDelivery` (the person): accepts or sends back a delivery in review, at either stage. The person may decide
// while a reviewer agent is still looking, so a reviewer that never answers can't leave the task stuck.
export function decideDelivery(deps: DeliveryDeps, p: { taskId: string; decision: 'accepted' | 'adjust'; note?: string }, owner: string): void {
  const { db, emit } = deps
  const task = db.task(p.taskId)
  if (!task || task.owner !== owner) throw taskGone()
  if (task.state !== 'review') throw new UserError(L('Essa entrega não está em revisão.', 'This delivery is not under review.'))
  if (p.decision === 'accepted') {
    accept(deps, task, owner)
    return
  }
  const note = cleanTaskText(p.note, 1_500)
  if (!note) throw new UserError(L('Diga o que precisa ajustar.', 'Say what needs changing.'))
  const saved: Task = { ...task, state: 'doing', reviewStage: undefined, reviewRound: (task.reviewRound ?? 0) + 1, reviewNote: note }
  db.saveTask(saved)
  emit({ type: 'tasks', for: owner })
  tellAuthor(deps, saved, L(`Ajuste pedido na entrega de "${task.title}":\n\n${note}\n\nFaça os ajustes e entregue de novo com entregar_tarefa.`, `Changes requested on the delivery of "${task.title}":\n\n${note}\n\nMake the changes and hand it in again with entregar_tarefa.`))
}

// ---------- the person steps in ----------

const doingEpicTask = (db: Db, id: string, owner: string): Task => {
  const t = db.task(id)
  if (!t || t.owner !== owner) throw taskGone()
  if (!t.epicId || t.state !== 'doing') throw new UserError(L('Essa tarefa não está em andamento num épico.', 'This task is not in progress in an epic.'))
  return t
}

// The agent finished without handing in: the person counts its last reply as the delivery.
export function deliverTask(deps: DeliveryDeps, taskId: string, owner: string): void {
  const { db } = deps
  const task = doingEpicTask(db, taskId, owner)
  const root = task.workMessageId
  const conversationId = root ? db.messageConversation(root) : undefined
  if (!root || !conversationId) throw new UserError(L('Não achei a conversa dessa tarefa.', 'I could not find this task’s conversation.'))
  const replies = db
    .recentMessages(conversationId, 200)
    .filter((m) => m.author.kind === 'agent' && m.author.id === task.agentId && (m.threadId === root || m.run?.replyTo === root))
  const last = [...replies].reverse().find((m) => m.text.trim())
  if (!last) throw new UserError(L('O agente ainda não respondeu nessa tarefa.', 'The agent has not answered on this task yet.'))
  if (replies.some((m) => m.run?.status === 'working')) throw new UserError(L('O agente ainda está trabalhando nessa tarefa.', 'The agent is still working on this task.'))
  const delivery: Delivery = { text: cleanTaskText(last.text, MAX_DELIVERY_TEXT), artifactIds: [...new Set(last.run?.artifactIds ?? [])], at: Date.now() }
  route(deps, { ...task, delivery, reviewNote: undefined })
}

// The person asks the agent to hand the work in itself.
export function askDelivery(deps: DeliveryDeps, taskId: string, owner: string): void {
  const task = doingEpicTask(deps.db, taskId, owner)
  tellAuthor(deps, task, L(`Entregue o trabalho da tarefa "${task.title}" com entregar_tarefa: o resultado e, se houver, o arquivo.`, `Hand in the work of the task "${task.title}" with entregar_tarefa: the result and, if there is one, the file.`))
}
