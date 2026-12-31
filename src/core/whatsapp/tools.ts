// What an agent sees of WhatsApp: its tools, and the sentences they answer with. The rules
// (who may, how many, whether it asks first) live in src/shared/whatsapp.ts; the service in
// index.ts applies them. Here: the definitions, reading the agent's arguments, matching a number
// or a conversation by name, and turning a refusal into what the agent should do next.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { MAX_TEXT, POLL_OPTIONS_MAX, type SendRefusal, type WhatsAppAuthor, type WhatsAppMessage } from '../../shared/whatsapp'
import type { ToolDef } from '../gateway'
import { shortId } from './store'

export const WHATSAPP_TOOL_NAMES: ReadonlySet<string> = new Set(['whatsapp_chats', 'whatsapp_read', 'whatsapp_send', 'whatsapp_media', 'whatsapp_react', 'whatsapp_edit'])

export const READ_DEFAULT = 30
export const READ_MAX = 100
// A reaction that arrived is kept as a line of its own; its id starts with this so it is never mistaken for a message.
export const REACTION_PREFIX = 'rx:'

const numberProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.whatsapp.tools.nameOrIdOfTheNumberSeeWhatsapp') })
const chatProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.whatsapp.tools.nameOrIdOfTheConversation') })
const messageProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.whatsapp.tools.codeWhatsappReadShowsBetween') })

export function tools(): ToolDef[] {
  return [
    {
      name: 'whatsapp_chats',
      get description() {
        return L('core.whatsapp.tools.listsTheWhatsappNumbersYou')
      },
      get inputSchema() {
        return { type: 'object' as const, properties: {} }
      }
    },
    {
      name: 'whatsapp_read',
      get description() {
        return L('core.whatsapp.tools.readsTheLatestMessagesOf')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            number: numberProp(),
            chat: chatProp(),
            count: { type: 'number', description: L('core.whatsapp.tools.howManyMessagesDefaultReaddefault', { readDefault: READ_DEFAULT, readMax: READ_MAX }) }
          },
          required: ['number', 'chat']
        }
      }
    },
    {
      name: 'whatsapp_send',
      get description() {
        return L('core.whatsapp.tools.sendsExactlyOneThingPerSend')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            number: { type: 'string', description: L('core.whatsapp.tools.nameOrIdOfTheNumberToSend') },
            chat: { type: 'string', description: L('core.whatsapp.tools.nameOrIdOfAnExistingConversation') },
            phone: { type: 'string', description: L('core.whatsapp.tools.phoneWithCountryCodeToStart') },
            text: { type: 'string', description: L('core.whatsapp.tools.textUpToMaxtextCharacters', { maxText: MAX_TEXT }) },
            reply_to: { ...messageProp(), description: L('core.whatsapp.tools.answersThatMessageTheCode') },
            file: { type: 'string', description: L('core.whatsapp.tools.nameOfAFileOfThisConversation') },
            poll: {
              type: 'object',
              description: L('core.whatsapp.tools.aPollInsteadOfTheText'),
              properties: {
                question: { type: 'string', description: L('core.whatsapp.tools.question') },
                options: { type: 'array', items: { type: 'string' }, description: L('core.whatsapp.tools.from2ToPolloptionsmaxDifferent', { pollOptionsMax: POLL_OPTIONS_MAX }) },
                multiple: { type: 'boolean', description: L('core.whatsapp.tools.letsPeoplePickMoreThanOne') }
              },
              required: ['question', 'options']
            },
            template: {
              type: 'object',
              description: L('core.whatsapp.tools.officialApiNumbersOnlyOne'),
              properties: {
                name: { type: 'string' },
                language: { type: 'string', description: L('core.whatsapp.tools.eGPtBr') },
                variables: { type: 'array', items: { type: 'string' }, description: L('core.whatsapp.tools.valuesOf12InOrder') }
              },
              required: ['name']
            }
          },
          required: ['number']
        }
      }
    },
    {
      name: 'whatsapp_media',
      get description() {
        return L('core.whatsapp.tools.looksAtTheFileOfAWhatsapp')
      },
      get inputSchema() {
        return { type: 'object' as const, properties: { number: numberProp(), chat: chatProp(), message: messageProp() }, required: ['number', 'chat', 'message'] }
      }
    },
    {
      name: 'whatsapp_react',
      get description() {
        return L('core.whatsapp.tools.reactsToAMessageWithAnEmoji')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: { number: numberProp(), chat: chatProp(), message: messageProp(), emoji: { type: 'string', description: L('core.whatsapp.tools.oneEmojiEGEmptyRemovesThe') } },
          required: ['number', 'chat', 'message']
        }
      }
    },
    {
      name: 'whatsapp_edit',
      get description() {
        return L('core.whatsapp.tools.fixesOrDeletesAMessageYou')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: { number: numberProp(), chat: chatProp(), message: messageProp(), text: { type: 'string', description: L('core.whatsapp.tools.newTextLeaveItOutToDelete') } },
          required: ['number', 'chat', 'message']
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
  question: string
  options: string[]
  multiple: boolean
}

// A poll as the agent wrote it (or as it was stored with an approval); undefined when there is none.
export function pollOf(v: unknown): Poll | undefined {
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'object' || Array.isArray(v)) throw new UserError(L('core.whatsapp.tools.pollNeedsQuestionAndOptions'))
  const o = v as Record<string, unknown>
  const question = str(o['question'])
  const options = listOf(o['options'], POLL_OPTIONS_MAX + 5)
  if (!question || options.length === 0) throw new UserError(L('core.whatsapp.tools.pollNeedsQuestionAndOptions'))
  if (question.length > 255) throw new UserError(L('core.whatsapp.tools.pollsQuestionIsOver255Characters'))
  if (options.length < 2 || options.length > POLL_OPTIONS_MAX) throw new UserError(L('core.whatsapp.tools.pollHas2ToPolloptionsmax', { pollOptionsMax: POLL_OPTIONS_MAX }))
  if (options.some((x) => x.length > 100)) throw new UserError(L('core.whatsapp.tools.eachPollOptionHasAtMost100'))
  if (new Set(options.map((x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase())).size !== options.length) throw new UserError(L('core.whatsapp.tools.pollOptionsMustBeDifferent'))
  return { question, options, multiple: o['multiple'] === true }
}

export const snippet = (t: string, n: number): string => {
  const one = t.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

// ---------- matching by name ----------

// A refusal that names conversations (their contacts' names come from outside): the runner counts it as text
// read from outside, from no one conversation in particular.
export class OutsideError extends UserError {}

// Whether a text says a name, as words of their own: "Ana" is not in "Mariana". Accents and case don't matter.
export function calls(text: string, name: string): boolean {
  const want = fold(name).split(/\s+/).filter(Boolean)
  if (want.join('').length < 2) return false
  const words = want.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  return new RegExp(`(?<![\\p{L}\\p{N}_])${words}(?![\\p{L}\\p{N}_])`, 'u').test(fold(text))
}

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
  // Listing conversations shows their names: someone else's words.
  const Refusal = what === 'chat' ? OutsideError : UserError
  if (!hits.length) {
    if (exact && loose.length) throw new Refusal(L('core.whatsapp.tools.toSendUseTheConversations', { query, options: options(loose) }))
    if (!items.length) throw new UserError(what === 'number' ? L('core.whatsapp.tools.youHaveNoWhatsappNumberOpen') : L('core.whatsapp.tools.youHaveNoConversationOpen'))
    throw new Refusal(
      what === 'number' ? L('core.whatsapp.tools.iCouldntFindTheNumberQuery', { query, options: options(items) }) : L('core.whatsapp.tools.iCouldntFindTheConversation', { query, options: options(items) })
    )
  }
  throw new Refusal(L('core.whatsapp.tools.moreThanOneMatchesQueryOptions', { query, options: options(hits) }))
}

// ---------- sentences ----------

// A conversation of a number, as the runner tells conversations apart (what was read where).
export const chatKey = (numberId: string, chatId: string): string => `${numberId}/${chatId}`

// The agent's own rules say it never sends messages: nothing goes, and nothing is asked.
export const neverSends = (): string => L('core.whatsapp.tools.iDidntSendingMessagesIsTurned')

const pad = (n: number): string => String(n).padStart(2, '0')

// "14/11 09:32", in this computer's time like the rest of the app.
export function stamp(at: number): string {
  const d = new Date(at)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const authorLabel = (a: WhatsAppAuthor): string => `${a.name} (…${(a.phone ?? a.id.split('@')[0] ?? '').slice(-4)})`

// One message as a line an agent reads: "[14/11 09:32] (#3EB0A1) Maria: [imagem] nota fiscal", with what it
// answers under it. In a group, who wrote it comes with the end of their phone ("Maria (…4821)"): names are
// chosen by their owners, so two can be alike, or say "Agent". `when` is the time as the caller shows it. A reaction is a line with no id of its own.
export function lineOf(m: WhatsAppMessage, chatName: string, when: string): string {
  const who = m.fromMe ? (m.agentId ? L('core.whatsapp.tools.agent') : L('core.whatsapp.tools.me')) : m.author ? authorLabel(m.author) : chatName
  if (m.id.startsWith(REACTION_PREFIX)) return `[${when}] ${who}: ${m.text}`
  const body = m.deleted ? L('core.whatsapp.tools.messageDeleted') : m.text
  const edited = m.edited && !m.deleted ? L('core.whatsapp.tools.edited') : ''
  const quoted = m.quoted && !m.deleted ? m.quoted : undefined
  const quote = quoted ? `\n    ↪ ${L('core.whatsapp.tools.replyingTo')} ${quoted.text ? `"${snippet(quoted.text, 80)}"` : L('core.whatsapp.tools.olderMessage')}` : ''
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
    case 'too_long':
      return L('core.whatsapp.tools.messageIsOverMaxtextCharacters', { maxText: MAX_TEXT })
    case 'empty':
      return L('core.whatsapp.tools.messageIsEmptyNothingWas')
    case 'paused':
      return L('core.whatsapp.tools.personIsAnsweringInChatFrom', { chat: c.chat })
    case 'needs_template':
      return L('core.whatsapp.tools.nothingWasSentChatHasntWritten', { chat: c.chat })
  }
}
