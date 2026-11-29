// A task's delivery seen from the agents' side: `entregar_tarefa` (the agent that works on an epic's task hands
// it in) and `revisar_entrega` (the reviewer agent answers the automatic review request). Same shape as task-tools.ts.
import { L } from '../shared/lang'
import { UserError } from '../shared/errors'
import type { Agent, Artifact, Task } from '../shared/types'
import { handIn, reviewVerdict, MAX_DELIVERY_TEXT, type DeliveryDeps, type HandInFile } from './delivery'
import type { ToolDef } from './gateway'
import { cleanTaskText } from './task-tools'

export const ENTREGAR_TAREFA: ToolDef = {
  name: 'entregar_tarefa',
  get description() {
    return L(
      'Entrega o trabalho da tarefa do quadro em que você está, quando ele está pronto: o resultado e, se houver, um arquivo (uma página html ou um texto em markdown). Os arquivos que você já gerou nesta resposta vão junto. Depois da entrega, quem revisa olha; se pedir ajuste, você recebe a nota e entrega de novo. Só chame quando terminou.',
      'Hands in the work of the board task you are on, when it is ready: the result and, if there is one, a file (an html page or a markdown text). The files you already made in this reply go along. After the delivery, whoever reviews looks at it; if they ask for changes, you get the note and hand it in again. Only call it when finished.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        resultado: { type: 'string', maxLength: MAX_DELIVERY_TEXT, description: L('O que ficou feito, em poucas linhas: é o que a pessoa e o revisor leem.', 'What got done, in a few lines: it is what the person and the reviewer read.') },
        arquivo: {
          type: 'object',
          description: L('Opcional: um arquivo que faz parte da entrega.', 'Optional: a file that is part of the delivery.'),
          properties: {
            nome: { type: 'string', description: L('O nome do arquivo.', 'The file name.') },
            conteudo: { type: 'string', description: L('O conteúdo inteiro do arquivo.', 'The whole content of the file.') },
            tipo: { type: 'string', enum: ['html', 'markdown'] }
          },
          required: ['nome', 'conteudo', 'tipo']
        }
      },
      required: ['resultado']
    }
  }
}

export const REVISAR_ENTREGA: ToolDef = {
  name: 'revisar_entrega',
  get description() {
    return L(
      'Responde ao pedido automático de revisão de uma entrega: "passou" se ela cumpre o que a tarefa e o épico pedem, ou "ajustar" com uma nota objetiva do que falta. Chame uma vez, no fim da sua revisão.',
      'Answers the automatic request to review a delivery: "passou" (passed) if it meets what the task and the epic ask for, or "ajustar" (adjust) with an objective note on what is missing. Call it once, at the end of your review.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        veredito: { type: 'string', enum: ['passou', 'ajustar'] },
        nota: { type: 'string', description: L('O motivo, em uma ou duas frases: é o que o autor (ou a pessoa) lê.', 'The reason, in one or two sentences: it is what the author (or the person) reads.') },
        pontos: { type: 'array', items: { type: 'string' }, description: L('Opcional: o que ajustar, um ponto por item.', 'Optional: what to change, one point per item.') }
      },
      required: ['veredito', 'nota']
    }
  }
}

export const DELIVERY_TOOL_NAMES = new Set([ENTREGAR_TAREFA.name, REVISAR_ENTREGA.name])

type Outcome = { reply: string; error?: boolean; task?: Task; artifact?: Artifact }

// `entregar_tarefa`. `produced`: the artifacts this run made so far.
export function deliverWork(deps: DeliveryDeps, task: Task | undefined, agent: Agent, args: Record<string, unknown>, produced: string[], run: { conversationId: string; messageId: string }): Outcome {
  if (!task) return { reply: L('Esta conversa não trabalha numa tarefa de épico do quadro.', 'This conversation is not working on an epic task of the board.'), error: true }
  const file = args['arquivo']
  let arquivo: HandInFile | undefined
  if (file !== undefined && file !== null) {
    const f = file as Record<string, unknown>
    const tipo = f['tipo']
    if (typeof f['nome'] !== 'string' || !f['nome'].trim() || typeof f['conteudo'] !== 'string' || !f['conteudo'] || (tipo !== 'html' && tipo !== 'markdown')) return { reply: L('O arquivo precisa de nome, conteudo e tipo ("html" ou "markdown").', 'The file needs nome, conteudo and tipo ("html" or "markdown").'), error: true }
    arquivo = { nome: f['nome'].trim(), conteudo: f['conteudo'], tipo }
  }
  try {
    const out = handIn(deps, task, agent, { resultado: typeof args['resultado'] === 'string' ? args['resultado'] : '', arquivo }, produced, run)
    const reply =
      out.task.state === 'done'
        ? L('Entregue e aceita: a tarefa está concluída. Não precisa fazer mais nada.', 'Handed in and accepted: the task is done. Nothing more to do.')
        : out.task.reviewStage === 'agent'
          ? L('Entregue. Um colega vai revisar; se pedir ajuste, você recebe a nota nesta conversa. Encerre por aqui.', 'Handed in. A teammate will review it; if they ask for changes, you get the note in this conversation. Stop here.')
          : L('Entregue. Agora espera o ok da pessoa. Encerre por aqui.', 'Handed in. Now it waits for the person’s ok. Stop here.')
    return { reply, task: out.task, ...(out.artifact ? { artifact: out.artifact } : {}) }
  } catch (e) {
    if (e instanceof UserError) return { reply: e.message, error: true }
    throw e
  }
}

// `revisar_entrega`.
export function reviewWork(deps: DeliveryDeps, task: Task | undefined, reviewer: Agent, args: Record<string, unknown>): Outcome {
  if (!task) return { reply: L('Não há entrega esperando a sua revisão aqui.', 'There is no delivery waiting for your review here.'), error: true }
  const verdict = args['veredito']
  if (verdict !== 'passou' && verdict !== 'ajustar') return { reply: L('O veredito (veredito) é "passou" ou "ajustar".', 'The verdict (veredito) is "passou" or "ajustar".'), error: true }
  const points = Array.isArray(args['pontos']) ? args['pontos'].map((p) => cleanTaskText(p, 300)).filter(Boolean).slice(0, 8) : []
  const note = [cleanTaskText(args['nota'], 1_000), ...points.map((p) => `- ${p}`)].filter(Boolean).join('\n')
  if (!cleanTaskText(args['nota'], 1_000)) return { reply: L('Falta a nota (nota): diga o motivo.', 'The note (nota) is missing: say the reason.'), error: true }
  try {
    const saved = reviewVerdict(deps, task, reviewer, verdict, note)
    const reply =
      saved.state === 'done'
        ? L('Revisão registrada: passou e a tarefa foi aceita. Não precisa fazer mais nada.', 'Review recorded: it passed and the task was accepted. Nothing more to do.')
        : saved.state === 'doing'
          ? L('Revisão registrada: a tarefa voltou pro autor com a sua nota. Não precisa fazer mais nada.', 'Review recorded: the task went back to the author with your note. Nothing more to do.')
          : L('Revisão registrada. Agora a decisão é da pessoa, que lê a sua nota. Não precisa fazer mais nada.', 'Review recorded. The decision is now the person’s, who reads your note. Nothing more to do.')
    return { reply, task: saved }
  } catch (e) {
    if (e instanceof UserError) return { reply: e.message, error: true }
    throw e
  }
}
