// What a linked number can do besides sending and reading: react, mark as read, edit, delete, ask
// the phone for earlier messages, and the shape of one send. Each action is a function on top of
// `driver.use`, which runs after the sends already waiting and gives a sentence (UserError) for
// whatever goes wrong. Nothing here keeps state.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { MAX_TEXT, POLL_OPTIONS_MAX } from '../../shared/whatsapp'
import type { LinkCommands } from './link'
import type { QrDriver } from './qr'
import type { ChatAnchor } from './store'
import { keep } from './wire'

// ---------- what goes out ----------

// One thing to send: text, or a file (its text is the caption), or a poll. `quoted` answers a message.
export interface Outgoing {
  text?: string
  quoted?: { id: string; fromMe: boolean; author?: string; text: string }
  file?: { path: string; mime: string; name: string; kind: 'image' | 'audio' | 'document' | 'video' } // `path`: absolute, read by the program
  poll?: { name: string; values: string[]; selectableCount: number }
  template?: { name: string; language: string; variables: string[]; names: string[] } // a cloud number only: one of Meta's approved templates
}

export type SendRequest =
  | { cmd: 'send_text'; params: LinkCommands['send_text'][0] }
  | { cmd: 'send_file'; params: LinkCommands['send_file'][0] }
  | { cmd: 'send_poll'; params: LinkCommands['send_poll'][0] }

// The program's request for it. Refuses what WhatsApp would: nothing to send, a text that is too long, a bad poll.
// The file's size and type were checked when the send was planned (extras.ts); the program checks them again.
export function requestOf(out: Outgoing, chat: string): SendRequest {
  const text = out.text ?? ''
  if (out.template) throw new UserError(L('core.whatsapp.qrActions.templatesOnlyExistOnNumbers'))
  const reply = out.quoted ? { reply: { id: out.quoted.id, fromMe: out.quoted.fromMe, ...(out.quoted.author ? { author: out.quoted.author } : {}), text: out.quoted.text } } : {}
  if (out.poll) {
    const options = out.poll.values.map((v) => v.trim()).filter(Boolean)
    if (!out.poll.name.trim() || options.length < 2 || options.length > POLL_OPTIONS_MAX) throw new UserError(L('core.whatsapp.qrActions.pollNeedsAQuestionAnd2To', { pollOptionsMax: POLL_OPTIONS_MAX }))
    return { cmd: 'send_poll', params: { chat, name: out.poll.name.trim(), options, selectableCount: Math.min(options.length, Math.max(1, Math.round(out.poll.selectableCount) || 1)) } }
  }
  if (out.file) {
    const { path, mime, name, kind } = out.file
    // An ogg/opus audio goes as a voice note (the program decides that from the type); an audio has no caption.
    return { cmd: 'send_file', params: { chat, path, kind, mime, fileName: name, ...(kind !== 'audio' && text.trim() ? { caption: text } : {}), ...reply } }
  }
  if (!text.trim()) throw new UserError(L('core.whatsapp.qrActions.thereIsNothingToSend'))
  if (text.length > MAX_TEXT) throw new UserError(L('core.whatsapp.qrActions.messageIsTooLongForWhatsapp'))
  return { cmd: 'send_text', params: { chat, text, ...reply } }
}

// The words a person would type for it: what the "typing…" pause is measured from.
export const typedLength = (out: Outgoing): number => (out.poll ? out.poll.name.length + out.poll.values.join(' ').length : (out.text ?? '').length)

// ---------- helpers ----------

export interface MsgKey {
  id: string
  fromMe: boolean
  author?: string // in a group: who wrote it, unless fromMe
}

// ---------- messages ----------

// An empty emoji takes the reaction back.
export async function react(driver: QrDriver, chat: string, key: MsgKey, emoji: string): Promise<void> {
  await driver.use((link) => link.react({ chat, target: { id: key.id, fromMe: key.fromMe, ...(key.author ? { author: key.author } : {}) }, emoji }))
}

// The blue ticks. Only what other people wrote can be marked; in a group, each person's apart.
export async function markRead(driver: QrDriver, keys: readonly (MsgKey & { chat: string })[]): Promise<void> {
  const groups = new Map<string, { chat: string; author?: string; ids: string[] }>()
  for (const k of keys) {
    if (k.fromMe || !k.id || !k.chat) continue
    const of = `${k.chat}\n${k.author ?? ''}`
    const g = groups.get(of) ?? { chat: k.chat, ...(k.author ? { author: k.author } : {}), ids: [] }
    g.ids.push(k.id)
    groups.set(of, g)
  }
  for (const g of groups.values()) await driver.use((link) => link.markRead({ ...g, ids: g.ids.slice(0, 200) }))
}

// Only a message this number sent can be edited or taken back.
const ours = (key: MsgKey): void => {
  if (!key.fromMe) throw new UserError(L('core.whatsapp.qrActions.onlyAMessageThisNumberSent'))
}

export async function edit(driver: QrDriver, chat: string, key: MsgKey, text: string): Promise<void> {
  ours(key)
  if (!text.trim()) throw new UserError(L('core.whatsapp.qrActions.newTextIsEmpty'))
  if (text.length > MAX_TEXT) throw new UserError(L('core.whatsapp.qrActions.messageIsTooLongForWhatsapp'))
  await driver.use((link) => link.edit({ chat, target: key.id, text }))
}

// Deletes for everyone.
export async function remove(driver: QrDriver, chat: string, key: MsgKey): Promise<void> {
  ours(key)
  await driver.use((link) => link.revoke({ chat, target: key.id }))
}

// Asks the phone for messages older than the anchor; they come back later through the driver's `message` hook (not live).
// The phone decides how many it sends (at most 50).
export async function history(driver: QrDriver, anchor: ChatAnchor & { chat: string }, count = 50): Promise<void> {
  if (!keep(anchor.chat)) throw new UserError(L('core.whatsapp.qrActions.thatConversationCantBeAsked'))
  const n = Math.min(50, Math.max(1, Math.round(count) || 50))
  await driver.use((link) => link.requestHistory({ chat: anchor.chat, before: { id: anchor.id, fromMe: anchor.fromMe, at: anchor.at }, count: n }))
}
