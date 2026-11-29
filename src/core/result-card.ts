// What an agent hands over, as a person reads it: a result card (entregar_resultado) at the end of the
// work, and on an approval, what it checked and where it got that from (two more fields next to
// _motivo). Both are the agent's words, kept short and plain, and only shown: nothing here runs.
import { L } from '../shared/lang'
import type { ApprovalSource, ResultCard } from '../shared/types'
import type { ToolDef } from './gateway'

const TITLE_MAX = 80
const BADGE_MAX = 40
const ROWS_MAX = 8
const LABEL_MAX = 30
const VALUE_MAX = 200
const ACTIONS_MAX = 3
const ACTION_MAX = 60
const CHECKED_MAX = 500
const SOURCES_MAX = 5
const SOURCE_NAME_MAX = 60
const LINK_MAX = 500

export const ENTREGAR_RESULTADO: ToolDef = {
  name: 'entregar_resultado',
  get description() {
    return L(
      'Mostra o que você resolveu num cartão, embaixo da sua resposta: um título, algumas linhas de rótulo e valor, e o que a pessoa pode querer em seguida. Use sempre que o pedido terminou numa coisa concreta que ela vai consultar de novo: algo que você fez (uma consulta marcada, uma compra feita, uma conta paga, algo apagado ou enviado) ou algo que você achou pra ela (um endereço e um horário, um voo escolhido, um prazo, um valor, um resumo com números). Não use numa conversa, numa explicação, num plano ainda em aberto ou numa pergunta. Só o que você fez ou confirmou: nada inventado, nada que ainda falta. As ações são o próximo passo que você faria se ela quiser, com o verbo ("Avisar minha mãe no WhatsApp"); um clique manda o texto como mensagem dela. Depois de chamar, encerre com no máximo uma frase, sem repetir o que está no cartão.',
      'Shows what you settled in a card under your reply: a title, a few label and value lines, and what the person might want next. Use it whenever the request ended in something concrete they will look up again: something you did (an appointment booked, a purchase made, a bill paid, something deleted or sent) or something you found for them (an address and opening hours, a flight picked, a deadline, an amount, a summary with numbers). Not for a chat, an explanation, a plan still open or a question. Only what you did or confirmed: nothing made up, nothing still missing. The actions are the next step you would take if they want, with the verb ("Let my mother know on WhatsApp"); a click sends the text as their message. After calling it, end with one sentence at most, without repeating what is on the card.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        titulo: { type: 'string', maxLength: TITLE_MAX, description: L('O que ficou resolvido, curto: "Consulta marcada".', 'What got settled, short: "Appointment booked".') },
        selo: { type: 'string', maxLength: BADGE_MAX, description: L('Opcional: onde isso está agora, bem curto: "já está na sua agenda".', 'Optional: where it stands now, very short: "already on your calendar".') },
        linhas: {
          type: 'array',
          minItems: 1,
          maxItems: ROWS_MAX,
          items: {
            type: 'object',
            properties: {
              rotulo: { type: 'string', maxLength: LABEL_MAX, description: L('"Quando", "Com quem", "Onde", "Valor".', '"When", "With whom", "Where", "Amount".') },
              valor: { type: 'string', maxLength: VALUE_MAX, description: L('"quinta, 3/12, às 14h".', '"Thursday, Dec 3, 2pm".') }
            },
            required: ['rotulo', 'valor']
          }
        },
        acoes: { type: 'array', maxItems: ACTIONS_MAX, items: { type: 'string', maxLength: ACTION_MAX }, description: L('Opcional: até 3 próximos passos, o primeiro é o que você faria.', 'Optional: up to 3 next steps, the first is the one you would take.') }
      },
      required: ['titulo', 'linhas']
    }
  }
}

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '')

// What entregar_resultado sent, as kept: text cut short, empty lines left out, at most what the card holds.
export function parseResult(args: Record<string, unknown>): ResultCard | { error: string } {
  const title = clip(args['titulo'], TITLE_MAX)
  if (!title) return { error: L('Falta o título do cartão, em "titulo".', 'The card needs a title, in "titulo".') }
  const raw = Array.isArray(args['linhas']) ? (args['linhas'] as unknown[]) : []
  const rows = raw
    .flatMap((r) => (r && typeof r === 'object' ? [{ label: clip((r as Record<string, unknown>)['rotulo'], LABEL_MAX), value: clip((r as Record<string, unknown>)['valor'], VALUE_MAX) }] : []))
    .filter((r) => r.label && r.value)
    .slice(0, ROWS_MAX)
  if (!rows.length) return { error: L('O cartão precisa de pelo menos uma linha, com rotulo e valor.', 'The card needs at least one line, with rotulo and valor.') }
  const badge = clip(args['selo'], BADGE_MAX)
  const actions = (Array.isArray(args['acoes']) ? (args['acoes'] as unknown[]) : [])
    .map((a) => clip(a, ACTION_MAX))
    .filter((a, i, all) => a && all.indexOf(a) === i)
    .slice(0, ACTIONS_MAX)
  return { title, ...(badge ? { badge } : {}), rows, ...(actions.length ? { actions } : {}) }
}

// The two fields an approval carries beyond _motivo, on every tool that may turn into one.
export const CHECKED_PARAM = '_conferi'
export const SOURCES_PARAM = '_fontes'

export function approvalContextSchema(person: string): Record<string, unknown> {
  return {
    [CHECKED_PARAM]: {
      type: 'string',
      maxLength: CHECKED_MAX,
      description: L(
        `Opcional, se vira pedido de aprovação: o que você conferiu antes, em uma ou duas frases, pra ${person} decidir sem abrir nada ("Veio 12% acima de outubro; o consumo subiu, bate com os dias de calor. Não vi cobrança estranha.").`,
        `Optional, if it becomes an approval request: what you checked first, in one or two sentences, so ${person} decides without opening anything ("12% above October; usage went up, in line with the hot days. No odd charge.").`
      )
    },
    [SOURCES_PARAM]: {
      type: 'array',
      maxItems: SOURCES_MAX,
      description: L('Opcional, se vira pedido de aprovação: de onde você tirou isso, só o que você leu de verdade.', 'Optional, if it becomes an approval request: where you got it from, only what you really read.'),
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string', maxLength: SOURCE_NAME_MAX, description: L('Curto: "E-mail da Enel de 18/11", "A conta em PDF".', 'Short: "Enel e-mail of Nov 18", "The bill as a PDF".') },
          link: { type: 'string', description: L('Opcional: o endereço da página (https://…) ou o id do documento em Meus arquivos.', 'Optional: the page’s address (https://…) or the document’s id in My files.') }
        },
        required: ['nome']
      }
    }
  }
}

// A link kept: a web page's address, or what could be a document's id (no spaces, no scheme). Anything else
// (a file path, javascript:, a made-up scheme) goes, and the source stays a name only.
function cleanLink(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  if (!t || t.length > LINK_MAX) return undefined
  if (/^https?:\/\/[^\s]+$/i.test(t)) {
    try {
      return new URL(t).href
    } catch {
      return undefined
    }
  }
  return /^[A-Za-z0-9_-]{6,80}$/.test(t) ? t : undefined
}

// What an approval keeps of the two fields: the note cut short, sources with a name, at most five.
export function approvalContext(args: Record<string, unknown>): { checked?: string; sources?: ApprovalSource[] } {
  const checked = typeof args[CHECKED_PARAM] === 'string' ? (args[CHECKED_PARAM] as string).trim().slice(0, CHECKED_MAX).trim() : ''
  const raw = Array.isArray(args[SOURCES_PARAM]) ? (args[SOURCES_PARAM] as unknown[]) : []
  const sources = raw
    .flatMap((s): ApprovalSource[] => {
      if (typeof s === 'string') return clip(s, SOURCE_NAME_MAX) ? [{ name: clip(s, SOURCE_NAME_MAX) }] : []
      if (!s || typeof s !== 'object') return []
      const o = s as Record<string, unknown>
      const name = clip(o['nome'] ?? o['name'], SOURCE_NAME_MAX)
      const link = cleanLink(o['link'])
      return name ? [{ name, ...(link ? { link } : {}) }] : []
    })
    .slice(0, SOURCES_MAX)
  return { ...(checked ? { checked } : {}), ...(sources.length ? { sources } : {}) }
}

// The call without the fields that are only for the person (_motivo and these two): what is judged and run.
export function withoutContext(args: Record<string, unknown>, reasonParam: string): Record<string, unknown> {
  const { [reasonParam]: _why, [CHECKED_PARAM]: _checked, [SOURCES_PARAM]: _sources, ...call } = args
  return call
}
