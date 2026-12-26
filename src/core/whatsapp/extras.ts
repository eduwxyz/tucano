// What agents do on WhatsApp besides reading and sending plain text: seeing the file of a message,
// reacting, fixing or deleting what they sent, asking for earlier messages, marking what they read as
// read, and getting one send ready (a reply, a file or a poll are checked here, before the judging and
// the approval). Every refusal is a UserError with a sentence the agent can act on; the runner turns
// anything else into a generic one.
import { statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { MAX_IMAGE_BYTES } from '../../shared/types'
import { MAX_WIKI_FILE } from '../../shared/rpc-shapes'
import { accessFor, dayStart, EDIT_WINDOW_MS, MAX_TEXT, MEDIA_OUT_MAX, REACTIONS_PER_DAY, windowOpen, type WhatsAppAccess, type WhatsAppChat, type WhatsAppMessage } from '../../shared/whatsapp'
import { extractAttachment } from '../wiki-extract'
import type { Hold, Host, Scope, ToolOutcome } from './agent'
import { kindOf, mimeOfFile } from './media'
import type { QrDriver } from './qr'
import { edit, history, markRead as qrMarkRead, react as qrReact, remove, type MsgKey, type Outgoing } from './qr-actions'
import type { NumberRow, StoredMessage } from './store'
import { chatKey, neverSends, pick, REACTION_PREFIX, refusalText, str, type Poll } from './tools'
import { placeholder } from './wire'

const DOCUMENT_CHARS = 40_000
const CAPTION_MAX = 1_024 // WhatsApp's own limit for a file's caption
// The edit window, a minute shorter: the time kept for a sent message is taken after the send, so ours would end a little after WhatsApp's.
const EDIT_LIMIT_MS = EDIT_WINDOW_MS - 60_000

// What the agent tools share: picking a number and the conversations an agent may use there.
export interface Shared {
  pickNumber(agentId: string, query: string): NumberRow
  usable(n: NumberRow, agentId: string): WhatsAppChat[]
}

export const notConnected = (): UserError => new UserError(L('core.whatsapp.extras.thatNumberIsntConnectedTo'))

// The number's link, connected.
export function driverOf(h: Host, n: NumberRow): QrDriver {
  if (n.kind === 'cloud') throw cloudOnly()
  const r = h.rt(n.id)
  if (!r.driver || r.view.status !== 'connected') throw notConnected()
  return r.driver
}

export const keyOf = (m: StoredMessage): MsgKey => ({ id: m.id, fromMe: m.fromMe, ...(m.author ? { author: m.author.id } : {}) })

const megabytes = (bytes: number): string => `${(bytes / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`

// What a file really is, read from its first bytes. The type the sender's phone gave can be wrong, and a model
// rejects a whole reply when its "image" is not one.
export function sniffImage(data: Buffer): 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | undefined {
  const at = (offset: number, bytes: readonly number[]): boolean => bytes.every((b, i) => data[offset + i] === b)
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (at(0, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return 'image/gif'
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp'
  return undefined
}

// One of Meta's approved templates, as the agent filled it (cloud numbers): `text` is what the contact reads.
export interface TemplatePick {
  name: string
  language: string
  variables: string[]
  names: string[] // the template's own variable names, in order
  text: string // its header, filled body, footer and buttons
  body: string // the body with its variables in place
  header?: string
  footer?: string
  buttons?: string[]
  hash?: string // the template as Meta had it when it was filled (cloud.ts)
}

// What one send carries, as the agent asked for it (or as it was stored with an approval).
export interface Spec {
  text: string
  replyId?: string
  file?: { id: string; name: string; path: string }
  poll?: Poll
  template?: TemplatePick
}

// The same, checked and made ready: the message answered, the file read for size and type.
export interface Plan {
  text: string // as the agent wrote it: what goes out as the text (or caption)
  judged: string // what the day's limits and the "is it empty" rule look at
  reply?: StoredMessage
  file?: { id: string; name: string; path: string; size: number; mime: string; kind: 'image' | 'audio' | 'document' | 'video' }
  poll?: Poll
  template?: TemplatePick
}

const cloudOnly = (): UserError => new UserError(L('core.whatsapp.extras.onMetasOfficialApiAMessage'))

export class Extras {
  constructor(
    private h: Host,
    private s: Shared
  ) {}

  // The conversation a call is about; from here on, what the call says came from there (Scope).
  private chatFor(n: NumberRow, agentId: string, query: string, scope: Scope): WhatsAppChat {
    if (!query) throw new UserError(L('core.whatsapp.extras.sayWhichConversationChat'))
    const chat = pick(this.s.usable(n, agentId), query, 'chat')
    scope.chat = chatKey(n.id, chat.id)
    return chat
  }

  // The one way an agent's message id becomes a stored message: a reaction's row is never a message, whatever its id says.
  private stored(numberId: string, chatId: string, ref: string): StoredMessage | undefined {
    return ref && !ref.startsWith(REACTION_PREFIX) ? this.h.store().message(numberId, chatId, ref) : undefined
  }

  // A message of that conversation by the short id of whatsapp_read (or the full one): none or several is told to read again.
  private message(n: NumberRow, chat: WhatsAppChat, ref: string): StoredMessage {
    const m = this.stored(n.id, chat.id, ref)
    if (!m) throw new UserError(L('core.whatsapp.extras.iCouldntFindThatMessageIn', { name: chat.name }))
    return m
  }

  // Acting on a conversation (not only reading it) needs the "read and answer" level.
  private needReply(n: NumberRow, agentId: string, chat: WhatsAppChat): WhatsAppAccess {
    const access = accessFor(this.h.store().access(n.id), agentId, chat.id)
    if (access?.level !== 'reply') throw new UserError(refusalText(access ? 'read_only' : 'no_access', { chat: chat.name, number: n.name, daily: n.settings.dailyLimit, newChats: n.settings.newChatsLimit }))
    return access
  }

  private paused(n: NumberRow, chatId: string): boolean {
    const until = this.h.rt(n.id).paused.get(chatId)
    return !!until && until > Date.now()
  }

  // ---------- seeing a file ----------

  async media(agentId: string, args: Record<string, unknown>, label: string, scope: Scope): Promise<ToolOutcome> {
    const n = this.s.pickNumber(agentId, str(args['number']))
    const chat = this.chatFor(n, agentId, str(args['chat']), scope)
    const m = this.message(n, chat, str(args['message']))
    const step = { label, detail: `${n.name} · ${chat.name}` }
    const done = (text: string, extra: Partial<ToolOutcome> = {}): ToolOutcome => ({ text, outside: true, step, ...extra })
    if (m.deleted) return done(L('core.whatsapp.extras.thatMessageWasDeletedByWhoever'))
    if (!m.media) return done(L('core.whatsapp.extras.thatMessageHasNoFileItsText', { text: m.text }))
    const kinds = { image: L('core.whatsapp.extras.image'), audio: L('core.whatsapp.extras.audio'), video: L('core.whatsapp.extras.video'), document: L('core.whatsapp.extras.document'), sticker: L('core.whatsapp.extras.sticker') }
    const name = m.fileName ?? (m.file ? m.file.split('/').pop() : undefined) ?? kinds[m.media]
    const about = `${kinds[m.media]} "${name}"${m.size !== undefined ? ` (${megabytes(m.size)})` : ''}`
    if (!m.file) {
      if (m.agentId) return done(L('core.whatsapp.extras.thatKindsWasSentByYouItIs', { kinds: kinds[m.media] }))
      return done(L('core.whatsapp.extras.fileAboutWasNotKeptItWas', { about }))
    }
    const data = await this.h.media.read(m.file)
    if (m.media === 'image') {
      // The bytes say what the picture is: the type the sender's phone gave may be wrong.
      const type = sniffImage(data)
      if (!type || data.length > MAX_IMAGE_BYTES) return done(L('core.whatsapp.extras.iCantShowThatAboutHereOnly', { about, megabytes: megabytes(MAX_IMAGE_BYTES) }))
      return done(L('core.whatsapp.extras.imageFromSenderText', { sender: m.author?.name ?? chat.name, text: m.text }), { image: { data: data.toString('base64'), mimeType: type } })
    }
    if (m.media === 'document') {
      // extractAttachment reads up to MAX_WIKI_FILE: a bigger file is said to be too large, not that its kind can't be read.
      if (data.length > MAX_WIKI_FILE) return done(L('core.whatsapp.extras.fileNameMegabytesIsTooLarge', { name, megabytes: megabytes(data.length), megabytes2: megabytes(MAX_WIKI_FILE) }))
      // The extension decides how it is read: the name the sender gave may have none.
      const named = m.fileName && extname(m.fileName) ? m.fileName : `${m.fileName ?? 'file'}${extname(m.file)}`
      let text: string
      try {
        text = await extractAttachment(named, data)
      } catch {
        return done(L('core.whatsapp.extras.iCouldntReadThisKindOfFile', { about }))
      }
      const cut = text.length > DOCUMENT_CHARS
      return done(L('core.whatsapp.extras.textOfTheAboutText', { about, hasCut: !!cut, documentChars: DOCUMENT_CHARS, text: text.slice(0, DOCUMENT_CHARS) }))
    }
    if (m.media === 'audio') {
      if (m.text.includes('"')) return done(m.text) // the words were written down when it arrived
      // An audio that came as history is transcribed only now, when someone wants it.
      const said = await this.h.speech(data)
      if (said) {
        try {
          const text = `${m.text} "${said}"`.slice(0, 8_000)
          this.h.store().setText(n.id, chat.id, m.id, text, false)
          return done(text)
        } catch (e) {
          this.h.fail(e)
          return done(`${m.text} "${said}"`)
        }
      }
      return done(L('core.whatsapp.extras.iCouldntTranscribeThisAbout', { about }))
    }
    return done(L('core.whatsapp.extras.itIsAboutAKindICantOpenHere', { about }))
  }

  // ---------- reacting ----------

  async react(agentId: string, args: Record<string, unknown>, label: string, scope: Scope, hold?: (numberId: string, chatId: string) => Hold): Promise<ToolOutcome> {
    const n = this.s.pickNumber(agentId, str(args['number']))
    const chat = this.chatFor(n, agentId, str(args['chat']), scope)
    const step = { label, detail: `${n.name} · ${chat.name}` }
    const access = this.needReply(n, agentId, chat)
    const emoji = typeof args['emoji'] === 'string' ? args['emoji'].trim() : ''
    if (args['emoji'] !== undefined && typeof args['emoji'] !== 'string') throw new UserError(L('core.whatsapp.extras.emojiMustBeTextEGToRemove'))
    if (emoji && (/[\p{L}\p{N}]/u.test(emoji) || [...emoji].length > 12)) throw new UserError(L('core.whatsapp.extras.useASingleEmojiEGToRemove'))
    const m = this.message(n, chat, str(args['message']))
    if (m.deleted) throw new UserError(L('core.whatsapp.extras.thatMessageWasDeletedYou'))
    this.reactable(n, chat)
    // A reaction is seen by the other side like a message: it follows the conversation's rule and the agent's own.
    const held = hold?.(n.id, chat.id) ?? 'auto'
    if (held === 'off') return { text: neverSends(), isError: true, step }
    if (access.send !== 'auto' || held === 'ask') {
      return {
        text: L('core.whatsapp.extras.thisReactionWaitsForAPerson'),
        step,
        approval: { args: { number_id: n.id, number: n.name, chat_id: chat.id, chat: chat.name, message_id: m.id, message_text: m.text, emoji }, why: L('core.whatsapp.extras.reactToAMessageInNameFrom', { name: chat.name, name2: n.name }), detail: emoji ? `${emoji} · ${m.text}` : m.text }
      }
    }
    await this.sendReaction(n, chat.id, m, emoji)
    return { text: emoji ? L('core.whatsapp.extras.reactedWithEmoji', { emoji }) : L('core.whatsapp.extras.removedTheReaction'), step }
  }

  // What stops a reaction whoever decided it: a conversation someone took over, or the day's reactions used up.
  private reactable(n: NumberRow, chat: WhatsAppChat): void {
    // A reaction is a message on Meta's API: only inside the 24 h after the contact's last message.
    if (n.kind === 'cloud' && !windowOpen(this.h.store().chat(n.id, chat.id)?.inboundAt, Date.now())) throw new UserError(L('core.whatsapp.extras.itsBeenOver24HoursSinceThat'))
    if (this.paused(n, chat.id)) throw new UserError(refusalText('paused', { chat: chat.name, number: n.name, daily: 0, newChats: 0 }))
    if (this.h.store().reactionsToday(n.id, dayStart(Date.now())) >= REACTIONS_PER_DAY) throw new UserError(L('core.whatsapp.extras.numberNameAlreadyReacted', { name: n.name, reactionsPerDay: REACTIONS_PER_DAY }))
  }

  private async sendReaction(n: NumberRow, chatId: string, m: StoredMessage, emoji: string): Promise<void> {
    // Everything that can refuse is settled before the slot is taken, so a refusal does not use up one of the day's reactions.
    const r = this.h.rt(n.id)
    const cloud = n.kind === 'cloud' ? r.cloud : undefined
    if (n.kind === 'cloud' && (!cloud || r.view.status !== 'connected')) throw notConnected()
    const driver = cloud ? undefined : driverOf(this.h, n)
    // The slot is taken before the action starts, so reactions sent in parallel can't all pass the day's check.
    // A failure does not give it back: a reaction that timed out may have gone.
    try {
      this.h.store().addEvent(n.id, 'reaction')
    } catch (e) {
      this.h.fail(e) // the reaction still goes; only its count may be lost
    }
    if (cloud) await cloud.react(chatId, m.id, emoji)
    else await qrReact(driver!, chatId, keyOf(m), emoji)
  }

  // The reaction a person approved, checked again now: the access, the message, a takeover and the day's reactions.
  async approvedReact(agentId: string, args: Record<string, unknown>): Promise<string> {
    const n = this.h.store().number(str(args['number_id']))
    if (!n) throw new UserError(L('core.whatsapp.extras.thatWhatsappNumberNoLonger'))
    const chatId = str(args['chat_id'])
    const chat = this.h.store().chat(n.id, chatId) ?? { id: chatId, name: str(args['chat']) || chatId }
    const access = accessFor(this.h.store().access(n.id), agentId, chatId)
    if (access?.level !== 'reply') throw new UserError(refusalText(access ? 'read_only' : 'no_access', { chat: chat.name, number: n.name, daily: 0, newChats: 0 }))
    const m = chatId ? this.stored(n.id, chatId, str(args['message_id'])) : undefined
    if (!m) throw new UserError(L('core.whatsapp.extras.messageIsNoLongerKeptNothing'))
    if (m.deleted) throw new UserError(L('core.whatsapp.extras.thatMessageWasDeletedYou'))
    const emoji = str(args['emoji'])
    this.reactable(n, chat)
    await this.sendReaction(n, chatId, m, emoji)
    return emoji ? L('core.whatsapp.extras.reactedWithEmoji', { emoji }) : L('core.whatsapp.extras.removedTheReaction')
  }

  // ---------- fixing or deleting what the agent sent ----------

  private mine(m: StoredMessage, agentId: string): void {
    if (m.agentId !== agentId) throw new UserError(L('core.whatsapp.extras.youCanOnlyFixOrDeleteAMessage'))
    if (m.deleted) throw new UserError(L('core.whatsapp.extras.thatMessageWasAlreadyDeleted'))
  }

  // Only the words of a text message can be changed, shortly after it was sent.
  private editable(m: StoredMessage, text: string): void {
    if (m.media || m.text.startsWith(placeholder('poll'))) throw new UserError(L('core.whatsapp.extras.onlyTextMessagesCanBeFixed'))
    if (Date.now() - m.at > EDIT_LIMIT_MS) throw new UserError(L('core.whatsapp.extras.itHasBeenOverEditlimitms', { editLimitMs: EDIT_LIMIT_MS / 60_000 }))
    if (!text.trim()) throw new UserError(L('core.whatsapp.extras.newTextIsEmptyToDeleteThe'))
    if (text.length > MAX_TEXT) throw new UserError(L('core.whatsapp.extras.newTextIsOverMaxtextCharacters', { maxText: MAX_TEXT }))
    if (text.trim() === m.text.trim()) throw new UserError(L('core.whatsapp.extras.newTextIsTheSameAsWhatThe'))
  }

  async correct(agentId: string, args: Record<string, unknown>, label: string, scope: Scope, hold?: (numberId: string, chatId: string) => Hold): Promise<ToolOutcome> {
    const n = this.s.pickNumber(agentId, str(args['number']))
    driverOf(this.h, n) // a number that isn't connected (or is on Meta's API) can't edit or delete: said before anything else
    const chat = this.chatFor(n, agentId, str(args['chat']), scope)
    const step = { label, detail: `${n.name} · ${chat.name}` }
    const access = this.needReply(n, agentId, chat)
    const m = this.message(n, chat, str(args['message']))
    this.mine(m, agentId)
    const raw = args['text']
    if (raw === undefined || raw === null) {
      await remove(driverOf(this.h, n), chat.id, keyOf(m))
      try {
        const gone = this.h.store().setDeleted(n.id, chat.id, m.id)
        if (gone.file) void this.h.media.remove([gone.file])
        this.h.changed()
      } catch (e) {
        this.h.fail(e) // it is gone on WhatsApp either way
      }
      return { text: L('core.whatsapp.extras.deletedTheMessageForEveryone'), step }
    }
    // An empty text must not turn into a delete by accident.
    if (typeof raw !== 'string') throw new UserError(L('core.whatsapp.extras.newTextMustBeTextToDelete'))
    this.editable(m, raw)
    this.underCap(n)
    // A fix goes out to the other side like a message: the agent's own rules for sending have their say too.
    const held = hold?.(n.id, chat.id) ?? 'auto'
    if (held === 'off') return { text: neverSends(), isError: true, step }
    // A conversation a person took over is looked at first, whatever the rule.
    const ask = held === 'ask' || access.send !== 'auto' || this.paused(n, chat.id)
    if (ask) {
      return {
        text: L('core.whatsapp.extras.thisFixWaitsForAPersonTo'),
        step,
        approval: { args: { number_id: n.id, number: n.name, chat_id: chat.id, chat: chat.name, message_id: m.id, old_text: m.text, text: raw }, why: L('core.whatsapp.extras.fixAMessageInNameFromThe', { name: chat.name, name2: n.name }), detail: raw }
      }
    }
    await this.applyEdit(n, chat.id, m, raw)
    return { text: L('core.whatsapp.extras.fixedTheMessage'), step }
  }

  // A fix counts toward the day's messages: WhatsApp sends it again to the other side.
  private underCap(n: NumberRow): void {
    const fresh = this.h.store().number(n.id) ?? n
    if (this.h.store().sentToday(n.id, dayStart(Date.now())) >= fresh.settings.dailyLimit) throw new UserError(refusalText('daily_limit', { chat: '', number: n.name, daily: fresh.settings.dailyLimit, newChats: fresh.settings.newChatsLimit }))
  }

  private async applyEdit(n: NumberRow, chatId: string, m: StoredMessage, text: string): Promise<void> {
    this.underCap(n)
    const driver = driverOf(this.h, n)
    // The slot is taken before the fix goes, as a reaction's is: fixes in parallel can't all pass the day's check.
    try {
      this.h.store().addEvent(n.id, 'edit')
    } catch (e) {
      this.h.fail(e) // the fix still goes; only its count may be lost
    }
    await edit(driver, chatId, keyOf(m), text)
    try {
      this.h.store().setText(n.id, chatId, m.id, text, true)
      this.h.changed()
    } catch (e) {
      this.h.fail(e) // it changed on WhatsApp either way
    }
  }

  // The fix a person approved, checked again now: the access, the message and the time limit.
  async approvedEdit(agentId: string, args: Record<string, unknown>): Promise<string> {
    const n = this.h.store().number(str(args['number_id']))
    if (!n) throw new UserError(L('core.whatsapp.extras.thatWhatsappNumberNoLonger'))
    if (n.kind === 'cloud') throw cloudOnly()
    const chatId = str(args['chat_id'])
    const name = this.h.store().chat(n.id, chatId)?.name ?? (str(args['chat']) || chatId)
    const access = accessFor(this.h.store().access(n.id), agentId, chatId)
    if (access?.level !== 'reply') throw new UserError(refusalText(access ? 'read_only' : 'no_access', { chat: name, number: n.name, daily: 0, newChats: 0 }))
    const m = chatId ? this.stored(n.id, chatId, str(args['message_id'])) : undefined
    if (!m) throw new UserError(L('core.whatsapp.extras.messageIsNoLongerKeptNothing'))
    const text = typeof args['text'] === 'string' ? args['text'] : ''
    this.mine(m, agentId)
    this.editable(m, text)
    // The owner answered from the phone after the request was made: the conversation is theirs now.
    if (this.paused(n, chatId)) throw new UserError(refusalText('paused', { chat: name, number: n.name, daily: 0, newChats: 0 }))
    await this.applyEdit(n, chatId, m, text)
    return L('core.whatsapp.extras.fixedTheMessage')
  }

  // ---------- earlier messages ----------

  // Asks the phone for older messages of a conversation (the screen's button): they arrive on their own.
  async history(n: NumberRow, chatId: unknown): Promise<void> {
    const chat = typeof chatId === 'string' ? chatId.trim() : ''
    if (!chat) throw new UserError(L('core.whatsapp.extras.sayWhichConversationToBring'))
    if (n.kind === 'cloud') throw new UserError(L('core.whatsapp.extras.metasOfficialApiDoesntBring'))
    const driver = driverOf(this.h, n)
    const store = this.h.store()
    if (!store.readable(n.id, chat)) throw new UserError(L('core.whatsapp.extras.noAgentReadsThatConversation'))
    const anchor = store.anchor(n.id, chat)
    if (!anchor) throw new UserError(L('core.whatsapp.extras.noMessageHasArrivedInThat'))
    await history(driver, { ...anchor, chat }, 50)
  }

  // ---------- marking as read ----------

  // After an agent read a conversation, what it read is marked as read on WhatsApp, if the number is set to.
  // Nothing waits for it and a failure is only logged: the agent already has its answer.
  markRead(n: NumberRow, agentId: string, chat: WhatsAppChat, messages: readonly WhatsAppMessage[]): void {
    try {
      if (!n.settings.markRead || accessFor(this.h.store().access(n.id), agentId, chat.id)?.level !== 'reply') return
      const theirs = messages.filter((m) => !m.fromMe && !m.deleted && !m.id.startsWith(REACTION_PREFIX))
      if (!theirs.length) return
      const r = this.h.rt(n.id)
      if (n.kind === 'cloud') {
        // Marking their latest one read marks every earlier one too.
        const last = [...theirs].sort((a, b) => a.at - b.at).at(-1)
        if (r.cloud && last) void r.cloud.markRead(last.id).catch((e: unknown) => this.h.fail(e))
        return
      }
      if (!r.driver || r.view.status !== 'connected') return
      void qrMarkRead(
        r.driver,
        theirs.map((m) => ({ chat: chat.id, id: m.id, fromMe: false, ...(m.author ? { author: m.author.id } : {}) }))
      ).catch((e: unknown) => this.h.fail(e))
    } catch (e) {
      this.h.fail(e)
    }
  }

  // ---------- getting a send ready ----------

  // Checks everything a send carries and resolves it; throws the sentence of the first thing that is wrong.
  plan(n: NumberRow, target: { id: string; name: string }, spec: Spec): Plan {
    if (spec.file && spec.poll) throw new UserError(L('core.whatsapp.extras.sendOneThingAtATimeFileOrPoll'))
    if (spec.poll && n.kind === 'cloud') throw cloudOnly()
    if (spec.template) {
      if (n.kind !== 'cloud') throw new UserError(L('core.whatsapp.extras.templatesOnlyExistOnNumbers'))
      return { text: spec.template.text, judged: spec.template.text, template: spec.template }
    }
    if (spec.poll && spec.text.trim()) throw new UserError(L('core.whatsapp.extras.withPollTheQuestionGoes'))

    let file: Plan['file']
    if (spec.file) {
      let size: number
      try {
        size = statSync(spec.file.path).size
      } catch {
        throw new UserError(L('core.whatsapp.extras.iCouldntOpenTheFileNameIt', { name: spec.file.name }))
      }
      if (size === 0) throw new UserError(L('core.whatsapp.extras.fileNameIsEmpty', { name: spec.file.name }))
      if (size > MEDIA_OUT_MAX) throw new UserError(L('core.whatsapp.extras.fileNameIsMegabytesAndThe', { name: spec.file.name, megabytes: megabytes(size), megabytes2: megabytes(MEDIA_OUT_MAX) }))
      const mime = mimeOfFile(spec.file.name)
      file = { ...spec.file, size, mime, kind: kindOf(mime) }
      if (file.kind === 'audio' && spec.text.trim()) throw new UserError(L('core.whatsapp.extras.audioHasNoCaptionSendThe'))
      if (spec.text.length > CAPTION_MAX) throw new UserError(L('core.whatsapp.extras.filesCaptionIsAtMostCaptionmax', { captionMax: CAPTION_MAX }))
    }

    let reply: StoredMessage | undefined
    if (spec.replyId) {
      reply = this.stored(n.id, target.id, spec.replyId)
      if (!reply || reply.deleted) throw new UserError(L('core.whatsapp.extras.iCouldntFindTheMessageTo', { name: target.name }))
    }

    return { text: spec.text, judged: file ? spec.text || file.name : spec.poll ? spec.poll.question : spec.text, ...(reply ? { reply } : {}), ...(file ? { file } : {}), ...(spec.poll ? { poll: spec.poll } : {}) }
  }

  // The message as the link takes it. The program reads the file itself, when it goes.
  outgoing(plan: Plan): Outgoing {
    return {
      ...(plan.text.trim() && !plan.template ? { text: plan.text } : {}),
      ...(plan.reply ? { quoted: { id: plan.reply.id, fromMe: plan.reply.fromMe, ...(plan.reply.author ? { author: plan.reply.author.id } : {}), text: plan.reply.text } } : {}),
      ...(plan.file ? { file: { path: resolve(plan.file.path), mime: plan.file.mime, name: plan.file.name, kind: plan.file.kind } } : {}),
      ...(plan.poll ? { poll: { name: plan.poll.question, values: plan.poll.options, selectableCount: plan.poll.multiple ? plan.poll.options.length : 1 } } : {}),
      ...(plan.template ? { template: { name: plan.template.name, language: plan.template.language, variables: plan.template.variables, names: plan.template.names } } : {})
    }
  }
}

// How a sent message is written down, and what the window and the agent read back about it later.
export function describePlan(plan: Plan): Pick<StoredMessage, 'text' | 'media' | 'fileName' | 'mime' | 'size'> {
  if (plan.file) return { text: `${placeholder(plan.file.kind)} ${plan.text.trim() || plan.file.name}`, media: plan.file.kind, fileName: plan.file.name, mime: plan.file.mime, size: plan.file.size }
  if (plan.poll) return { text: `${placeholder('poll')} ${plan.poll.question} — ${plan.poll.options.join(' / ')}` }
  return { text: plan.text }
}
