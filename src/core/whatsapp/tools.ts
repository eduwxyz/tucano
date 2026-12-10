// What an agent sees of WhatsApp: its tools, and the sentences they answer with. The rules
// (who may, how many, whether it asks first) live in src/shared/whatsapp.ts; the service in
// index.ts applies them. Here: the definitions, reading the agent's arguments, matching a number
// or a conversation by name, and turning a refusal into what the agent should do next.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { GROUP_ACTIONS_PER_DAY, GROUP_PEOPLE_PER_ACTION, MAX_TEXT, POLL_OPTIONS_MAX, type SendRefusal, type WhatsAppMessage } from '../../shared/whatsapp'
import type { ToolDef } from '../gateway'
import { shortId } from './store'

export const WHATSAPP_TOOL_NAMES: ReadonlySet<string> = new Set(['whatsapp_conversas', 'whatsapp_ler', 'whatsapp_enviar', 'whatsapp_midia', 'whatsapp_reagir', 'whatsapp_corrigir', 'whatsapp_grupo'])

export const READ_DEFAULT = 30
export const READ_MAX = 100
// A reaction that arrived is kept as a line of its own; its id starts with this so it is never mistaken for a message.
export const REACTION_PREFIX = 'rx:'
export const GROUP_ACTIONS = ['criar', 'adicionar', 'remover', 'convite', 'participantes'] as const
export type GroupAction = (typeof GROUP_ACTIONS)[number]

const numberProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.whatsapp.tools.nameOrIdOfTheNumberSeeWhatsapp') })
const chatProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.whatsapp.tools.nameOrIdOfTheConversation') })
const messageProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.whatsapp.tools.codeWhatsappLerShowsBetween') })

export function tools(): ToolDef[] {
  return [
    {
      name: 'whatsapp_conversas',
      get description() {
        return L('core.whatsapp.tools.listsTheWhatsappNumbersYou')
      },
      get inputSchema() {
        return { type: 'object' as const, properties: {} }
      }
    },
    {
      name: 'whatsapp_ler',
      get description() {
        return L('core.whatsapp.tools.readsTheLatestMessagesOf')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            numero: numberProp(),
            conversa: chatProp(),
            quantidade: { type: 'number', description: L('core.whatsapp.tools.howManyMessagesDefaultReaddefault', { readDefault: READ_DEFAULT, readMax: READ_MAX }) }
          },
          required: ['numero', 'conversa']
        }
      }
    },
    {
      name: 'whatsapp_enviar',
      get description() {
        return L('core.whatsapp.tools.sendsExactlyOneThingPerSend')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            numero: { type: 'string', description: L('core.whatsapp.tools.nameOrIdOfTheNumberToSend') },
            conversa: { type: 'string', description: L('core.whatsapp.tools.nameOrIdOfAnExistingConversation') },
            telefone: { type: 'string', description: L('core.whatsapp.tools.phoneWithCountryCodeToStart') },
            texto: { type: 'string', description: L('core.whatsapp.tools.textUpToMaxtextCharacters', { maxText: MAX_TEXT }) },
            responder_a: { ...messageProp(), description: L('core.whatsapp.tools.answersThatMessageTheCode') },
            mencionar: { type: 'array', items: { type: 'string' }, description: L('core.whatsapp.tools.groupsOnAQrNumberOnlyNames') },
            arquivo: { type: 'string', description: L('core.whatsapp.tools.nameOfAFileOfThisConversation') },
            enquete: {
              type: 'object',
              description: L('core.whatsapp.tools.qrNumberOnlyAPollInstead'),
              properties: {
                pergunta: { type: 'string', description: L('core.whatsapp.tools.question') },
                opcoes: { type: 'array', items: { type: 'string' }, description: L('core.whatsapp.tools.from2ToPolloptionsmaxDifferent', { pollOptionsMax: POLL_OPTIONS_MAX }) },
                multipla: { type: 'boolean', description: L('core.whatsapp.tools.letsPeoplePickMoreThanOne') }
              },
              required: ['pergunta', 'opcoes']
            },
            modelo: {
              type: 'object',
              description: L('core.whatsapp.tools.onlyOnAnOfficialApiNumber'),
              properties: {
                nome: { type: 'string', description: L('core.whatsapp.tools.templateName') },
                idioma: { type: 'string', description: L('core.whatsapp.tools.templateLanguageEGPtBr') },
                variaveis: { type: 'array', items: { type: 'string' }, description: L('core.whatsapp.tools.valuesFor12InOrder') }
              },
              required: ['nome', 'idioma']
            }
          },
          required: ['numero']
        }
      }
    },
    {
      name: 'whatsapp_midia',
      get description() {
        return L('core.whatsapp.tools.looksAtTheFileOfAWhatsapp')
      },
      get inputSchema() {
        return { type: 'object' as const, properties: { numero: numberProp(), conversa: chatProp(), mensagem: messageProp() }, required: ['numero', 'conversa', 'mensagem'] }
      }
    },
    {
      name: 'whatsapp_reagir',
      get description() {
        return L('core.whatsapp.tools.reactsToAMessageWithAnEmoji')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: { numero: numberProp(), conversa: chatProp(), mensagem: messageProp(), emoji: { type: 'string', description: L('core.whatsapp.tools.oneEmojiEGEmptyRemovesThe') } },
          required: ['numero', 'conversa', 'mensagem']
        }
      }
    },
    {
      name: 'whatsapp_corrigir',
      get description() {
        return L('core.whatsapp.tools.fixesOrDeletesAMessageYou')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: { numero: numberProp(), conversa: chatProp(), mensagem: messageProp(), texto: { type: 'string', description: L('core.whatsapp.tools.newTextLeaveItOutToDelete') } },
          required: ['numero', 'conversa', 'mensagem']
        }
      }
    },
    {
      name: 'whatsapp_grupo',
      get description() {
        return L('core.whatsapp.tools.whatsappGroupsOnAQrCodeNumber', { groupActionsPerDay: GROUP_ACTIONS_PER_DAY, groupPeoplePerAction: GROUP_PEOPLE_PER_ACTION })
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            numero: numberProp(),
            acao: { type: 'string', enum: [...GROUP_ACTIONS], description: L('core.whatsapp.tools.whatToDo') },
            grupo: { type: 'string', description: L('core.whatsapp.tools.nameOrIdOfTheGroupOneYou') },
            nome: { type: 'string', description: L('core.whatsapp.tools.nameOfTheNewGroupCriarOnly') },
            pessoas: { type: 'array', items: { type: 'string' }, description: L('core.whatsapp.tools.phonesWithCountryCodeOfWho') }
          },
          required: ['numero', 'acao']
        }
      }
    }
  ]
}

// ---------- reading arguments ----------

export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

// A list the agent wrote: an array of texts, or one text with commas. Anything else is an empty list;
// `max` stops a huge list from being walked at all.
export function listOf(v: unknown, max = 200): string[] {
  const raw = Array.isArray(v) ? v.slice(0, max) : typeof v === 'string' ? v.split(',').slice(0, max) : []
  return raw.map(str).filter(Boolean)
}

export interface Poll {
  pergunta: string
  opcoes: string[]
  multipla: boolean
}

// A poll as the agent wrote it (or as it was stored with an approval); undefined when there is none.
export function pollOf(v: unknown): Poll | undefined {
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'object' || Array.isArray(v)) throw new UserError(L('core.whatsapp.tools.pollNeedsPerguntaAndOpcoes'))
  const o = v as Record<string, unknown>
  const pergunta = str(o['pergunta'])
  const opcoes = listOf(o['opcoes'], POLL_OPTIONS_MAX + 5)
  if (!pergunta || opcoes.length === 0) throw new UserError(L('core.whatsapp.tools.pollNeedsPerguntaAndOpcoes'))
  if (pergunta.length > 255) throw new UserError(L('core.whatsapp.tools.pollsQuestionIsOver255Characters'))
  if (opcoes.length < 2 || opcoes.length > POLL_OPTIONS_MAX) throw new UserError(L('core.whatsapp.tools.pollHas2ToPolloptionsmax', { pollOptionsMax: POLL_OPTIONS_MAX }))
  if (opcoes.some((x) => x.length > 100)) throw new UserError(L('core.whatsapp.tools.eachPollOptionHasAtMost100'))
  if (new Set(opcoes.map((x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase())).size !== opcoes.length) throw new UserError(L('core.whatsapp.tools.pollOptionsMustBeDifferent'))
  return { pergunta, opcoes, multipla: o['multipla'] === true }
}

export const snippet = (t: string, n: number): string => {
  const one = t.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

export interface Template {
  nome: string
  idioma: string
  variaveis: string[]
}

// A template as the agent wrote it (or as it was stored with an approval); undefined when there is none.
export function templateOf(v: unknown): Template | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const nome = str(o['nome'])
  const idioma = str(o['idioma'])
  if (!nome && !idioma) return undefined
  if (!nome || !idioma) throw new UserError(L('core.whatsapp.tools.templateNeedsANameAndALanguage'))
  const variaveis = Array.isArray(o['variaveis']) ? o['variaveis'].map(str) : []
  return { nome, idioma, variaveis }
}

// ---------- matching by name ----------

export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

// The one item the agent means by an id or a name (exact first, then part of a name or phone);
// when it is none or several, the error lists the options so the agent can try again. Sending
// passes exact: a part of a name is then never enough, since "Ana" must not reach "Mariana".
export function pick<T extends { id: string; name: string; phone?: string }>(items: readonly T[], query: string, what: 'number' | 'chat', exact = false): T {
  const q = fold(query)
  const options = (list: readonly T[]): string =>
    list
      .slice(0, 15)
      .map((i) => `"${i.name}" (id ${i.id})`)
      .join(', ')
  const digits = query.replace(/\D/g, '')
  const byId = items.filter((i) => fold(i.id) === q)
  const byName = items.filter((i) => fold(i.name) === q)
  const loose = items.filter((i) => fold(i.name).includes(q) || (digits.length >= 6 && !!i.phone?.includes(digits)))
  const hits = byId.length ? byId : byName.length ? byName : exact ? [] : loose
  if (hits.length === 1) return hits[0]!
  if (!hits.length) {
    if (exact && loose.length) throw new UserError(L('core.whatsapp.tools.toSendUseTheConversations', { query, options: options(loose) }))
    if (!items.length) throw new UserError(what === 'number' ? L('core.whatsapp.tools.youHaveNoWhatsappNumberOpen') : L('core.whatsapp.tools.youHaveNoConversationOpen'))
    throw new UserError(
      what === 'number' ? L('core.whatsapp.tools.iCouldntFindTheNumberQuery', { query, options: options(items) }) : L('core.whatsapp.tools.iCouldntFindTheConversation', { query, options: options(items) })
    )
  }
  throw new UserError(L('core.whatsapp.tools.moreThanOneMatchesQueryOptions', { query, options: options(hits) }))
}

// ---------- sentences ----------

const pad = (n: number): string => String(n).padStart(2, '0')

// "14/11 09:32", in this computer's time like the rest of the app.
export function stamp(at: number): string {
  const d = new Date(at)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// One message as a line an agent reads: "[14/11 09:32] (#3EB0A1) Maria: [imagem] nota fiscal", with what it
// answers under it. `when` is the time as the caller shows it. A reaction is a line with no id of its own.
export function lineOf(m: WhatsAppMessage, chatName: string, when: string): string {
  const who = m.fromMe ? (m.agentId ? L('core.whatsapp.tools.agent') : L('core.whatsapp.tools.me')) : (m.sender ?? chatName)
  if (m.id.startsWith(REACTION_PREFIX)) return `[${when}] ${who}: ${m.text}`
  const body = m.deleted ? L('core.whatsapp.tools.messageDeleted') : m.text
  const edited = m.edited && !m.deleted ? L('core.whatsapp.tools.edited') : ''
  const quoted = m.quoted && !m.deleted ? m.quoted : undefined
  const quote = quoted ? `\n    ↪ ${L('core.whatsapp.tools.replyingTo')} ${quoted.text ? `${quoted.sender ? `${quoted.sender}: ` : ''}"${snippet(quoted.text, 80)}"` : L('core.whatsapp.tools.olderMessage')}` : ''
  return `[${when}] (#${shortId(m.id)}) ${who}: ${body}${edited}${quote}`
}

// The messages as lines an agent reads.
export function linesOf(messages: readonly WhatsAppMessage[], chatName: string): string {
  return messages.map((m) => lineOf(m, chatName, stamp(m.at))).join('\n')
}

export interface RefusalContext {
  chat: string
  number: string
  daily: number
  newChats: number
}

// A refusal, said so that the agent knows what to do next (and that nothing was sent).
export function refusalText(why: SendRefusal, c: RefusalContext): string {
  switch (why) {
    case 'no_access':
      return L('core.whatsapp.tools.youHaveNoAccessToChatOnThe', { chat: c.chat, number: c.number })
    case 'read_only':
      return L('core.whatsapp.tools.youCanOnlyReadChatNotAnswer', { chat: c.chat })
    case 'daily_limit':
      return L('core.whatsapp.tools.numberNumberAlreadySentTodays', { number: c.number, daily: c.daily })
    case 'new_chats_limit':
      return L('core.whatsapp.tools.numberNumberAlreadyStarted', { number: c.number, newChats: c.newChats })
    case 'needs_template':
      return L('core.whatsapp.tools.chatHasNotWrittenInTheLast', { chat: c.chat })
    case 'too_long':
      return L('core.whatsapp.tools.messageIsOverMaxtextCharacters', { maxText: MAX_TEXT })
    case 'empty':
      return L('core.whatsapp.tools.messageIsEmptyNothingWas')
    case 'paused':
      return L('core.whatsapp.tools.personIsAnsweringInChatFrom', { chat: c.chat })
  }
}
