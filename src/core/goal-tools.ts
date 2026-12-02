// The goals seen from the agents' side: `registrar_medida` (in the run of a goal's measuring routine) and
// `anotar_no_epico` (in a run that works on an epic's task). Same shape as task-tools.ts.
import { L } from '../shared/lang'
import { UserError } from '../shared/errors'
import { MAX_EPIC_NOTE, type Goal } from '../shared/goals'
import type { Agent, Task } from '../shared/types'
import { addNote, addReading, type GoalDeps } from './goals'
import type { ToolDef } from './gateway'
import { cleanTaskText } from './task-tools'

export const REGISTRAR_MEDIDA: ToolDef = {
  name: 'registrar_medida',
  get description() {
    return L(
      'Registra a medida de hoje do objetivo que esta rotina acompanha: o número (ou 1 se a condição vale, 0 se não vale), de onde ele veio e, se o objetivo tem uma proteção, o valor de hoje dela. Chame uma vez por rodada, só com dado que você de fato conferiu.',
      'Records today’s reading of the goal this routine follows: the number (or 1 if the condition holds, 0 if it does not), where it came from and, if the goal has a guard, its value today. Call it once per run, only with data you actually checked.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        valor: { type: 'number', description: L('O número de hoje. Se for uma condição: 1 se vale, 0 se não vale.', 'Today’s number. For a condition: 1 if it holds, 0 if it does not.') },
        prova: { type: 'string', description: L('De onde veio o número: a fonte, a consulta, o que você viu.', 'Where the number came from: the source, the query, what you saw.') },
        protecao: { type: 'number', description: L('Opcional: o valor de hoje do que não pode piorar, se o objetivo tem essa proteção.', 'Optional: today’s value of what must not get worse, if the goal has that guard.') }
      },
      required: ['valor']
    }
  }
}

export const ANOTAR_NO_EPICO: ToolDef = {
  name: 'anotar_no_epico',
  get description() {
    return L(
      `Guarda na memória do épico desta tarefa algo que a equipe decidiu ou aprendeu e que as próximas tarefas precisam saber (até ${MAX_EPIC_NOTE} caracteres). Uma ideia por nota; não guarde o que só vale pra esta conversa.`,
      `Saves to the memory of this task’s epic something the team decided or learned that the next tasks need to know (up to ${MAX_EPIC_NOTE} characters). One idea per note; do not save what only matters in this conversation.`
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: { nota: { type: 'string', maxLength: MAX_EPIC_NOTE, description: L('A decisão ou o aprendizado, numa ou duas frases.', 'The decision or what was learned, in one or two sentences.') } },
      required: ['nota']
    }
  }
}

export const GOAL_TOOL_NAMES = new Set([REGISTRAR_MEDIDA.name, ANOTAR_NO_EPICO.name])

type Outcome = { reply: string; error?: boolean; detail?: string }

// `registrar_medida`: from a run of the goal's measuring routine.
export function recordMeasure(deps: GoalDeps, goal: Goal | undefined, agent: Agent, args: Record<string, unknown>): Outcome {
  if (!goal || goal.state !== 'active') return { reply: L('Esta rotina não mede mais nenhum objetivo.', 'This routine no longer measures a goal.'), error: true }
  const value = typeof args['valor'] === 'number' ? args['valor'] : Number.NaN
  if (!Number.isFinite(value)) return { reply: L('Falta o valor (valor): um número.', 'The value (valor) is missing: a number.'), error: true }
  const guard = args['protecao']
  if (guard !== undefined && !(typeof guard === 'number' && Number.isFinite(guard))) return { reply: L('A proteção (protecao) precisa ser um número.', 'The guard (protecao) has to be a number.'), error: true }
  try {
    const r = addReading(deps, { goalId: goal.id, value, note: cleanTaskText(args['prova'], 600) || undefined, ...(typeof guard === 'number' ? { guardValue: guard } : {}) }, goal.owner, agent.id)
    const reached = deps.db.goal(goal.id)?.state === 'reached'
    return {
      detail: `${goal.title}: ${r.value}`,
      reply: reached
        ? L(`Medida registrada: ${r.value}. O objetivo "${goal.title}" chegou onde queria: a rotina de medição foi encerrada. Diga isso em uma linha.`, `Reading recorded: ${r.value}. The goal "${goal.title}" got where it wanted: the measuring routine was ended. Say so in one line.`)
        : L(`Medida registrada: ${r.value}. Não precisa fazer mais nada.`, `Reading recorded: ${r.value}. Nothing more to do.`)
    }
  } catch (e) {
    if (e instanceof UserError) return { reply: e.message, error: true }
    throw e
  }
}

// `anotar_no_epico`: from a run working on an epic's task.
export function noteToEpic(deps: GoalDeps, task: Task | undefined, agent: Agent, args: Record<string, unknown>): Outcome {
  const epic = task?.epicId ? deps.db.epic(task.epicId) : undefined
  if (!task || !epic) return { reply: L('Esta tarefa não está mais num épico.', 'This task is no longer in an epic.'), error: true }
  const note = cleanTaskText(args['nota'], MAX_EPIC_NOTE)
  if (!note) return { reply: L('Falta a nota (nota).', 'The note (nota) is missing.'), error: true }
  addNote(deps, epic.id, note, agent.id, task.id)
  return { detail: epic.title, reply: L('Anotado na memória do épico. As próximas tarefas dele vão ler isso.', 'Saved to the epic’s memory. Its next tasks will read it.') }
}
