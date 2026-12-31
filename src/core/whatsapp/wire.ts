// Reads what the link program (link.ts, native/whatsapp) says about ids, messages and contacts into
// what the rest of the feature keeps. Nothing in this file talks to the program, so the rules of
// reading are kept apart from the connection.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { isGroupChat, MEDIA_IN_MAX, MEDIA_OUT_MAX, type WhatsAppAuthor } from '../../shared/whatsapp'
import { LinkError, type LinkAuthor, type LinkContact, type LinkContent, type LinkDisconnectReason } from './link'
import type { ChatPatch } from './store'

// A conversation with a contact, or a group (@g.us). Status updates, channels and broadcasts are not kept.
export const keep = (jid: string): boolean => /^[^@\s]+@(s\.whatsapp\.net|lid|g\.us)$/.test(jid)
export const isLid = (jid: string): boolean => jid.endsWith('@lid')
export const isPn = (jid: string): boolean => jid.endsWith('@s.whatsapp.net')

// A contact's phone (digits), when the id is one; a hidden (LID) id has none.
export const jidPhone = (jid: string): string | undefined => {
  if (!isPn(jid)) return undefined
  const user = (jid.split('@')[0] ?? '').split(':')[0] ?? ''
  return /^\d+$/.test(user) ? user : undefined
}

// What stands in for a message that has no text, for the agent and for the person reading.
export function placeholder(kind: 'image' | 'audio' | 'sticker' | 'document' | 'video' | 'location' | 'contact' | 'poll'): string {
  switch (kind) {
    case 'poll':
      return L('core.whatsapp.wire.poll')
    case 'image':
      return L('core.whatsapp.wire.image')
    case 'audio':
      return L('core.whatsapp.wire.audio')
    case 'sticker':
      return L('core.whatsapp.wire.sticker')
    case 'document':
      return L('core.whatsapp.wire.document')
    case 'video':
      return L('core.whatsapp.wire.video')
    case 'location':
      return L('core.whatsapp.wire.location')
    case 'contact':
      return L('core.whatsapp.wire.contact')
  }
}

// A name from the other side is only ever a label: never a path, never long.
export const cleanName = (name: string | null | undefined): string | undefined => {
  const base = (name ?? '').split(/[\\/]/).pop()?.replace(/\p{Cc}/gu, '').trim().slice(0, 120)
  return base || undefined
}

// The words of a message, a short label for what has none ("[image] caption"), and nothing for what
// carries nothing to read.
export function describe(content: LinkContent | undefined): string | undefined {
  if (!content) return undefined
  const words = content.text?.trim() ?? ''
  const withCaption = (label: string, caption: string | undefined): string => (caption ? `${label} ${caption}` : label)
  switch (content.type) {
    case 'text':
      return content.text?.trim() ? content.text : undefined
    case 'image':
    case 'video':
      return withCaption(placeholder(content.type), words)
    case 'audio':
    case 'sticker':
    case 'location':
    case 'contact':
      return placeholder(content.type)
    case 'document':
      return withCaption(placeholder('document'), words || cleanName(content.media?.fileName))
    case 'poll': {
      const p = content.poll
      const options = (p?.options ?? []).map((o) => o.trim()).filter(Boolean)
      return `${placeholder('poll')} ${p?.name?.trim() ?? ''}${options.length ? ` — ${options.join(' / ')}` : ''}`.trim()
    }
    default:
      return undefined
  }
}

// The message one answers: its id and what it said, in a few words.
export function quotedOf(q: { id: string; content?: LinkContent } | undefined): { id: string; text: string } | undefined {
  if (!q?.id) return undefined
  return { id: q.id, text: (describe(q.content) ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) }
}

// Who wrote in a group, with something to call them by: their name, else their phone, else the digits of their id.
export function authorOf(a: LinkAuthor | undefined): WhatsAppAuthor | undefined {
  if (!a?.id) return undefined
  const phone = a.phone && /^\d+$/.test(a.phone) ? a.phone : jidPhone(a.id)
  const name = a.name?.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim().slice(0, 60)
  return { id: a.id, name: name || (phone ? `+${phone}` : (a.id.split('@')[0] ?? a.id)), ...(phone ? { phone } : {}) }
}

// A contact as the store keeps it: the name saved on the phone (or a business's) wins; the one the
// person chose for themselves only fills a gap. A group has its own name and nothing else.
export function contactPatchOf(c: LinkContact & { lastAt?: number }): ChatPatch | undefined {
  if (!c.chat || !keep(c.chat)) return undefined
  const name = c.name?.trim() || c.businessName?.trim()
  if (isGroupChat(c.chat)) return { id: c.chat, ...(name ? { name } : {}), ...(c.lastAt ? { lastAt: c.lastAt } : {}) }
  const phone = jidPhone(c.chat) ?? (c.phone && /^\d+$/.test(c.phone) ? c.phone : undefined)
  return { id: c.chat, ...(name ? { name } : {}), ...(c.pushName?.trim() ? { softName: c.pushName.trim() } : {}), ...(phone ? { phone } : {}), ...(c.lastAt ? { lastAt: c.lastAt } : {}) }
}

// Why a number stopped, in words for its screen; undefined when nobody needs to be told (it was asked for).
export function endText(reason: LinkDisconnectReason, detail: string | undefined, byPhone: boolean): string | undefined {
  switch (reason) {
    case 'requested':
      return undefined
    case 'logged_out':
      return detail === 'requested' ? undefined : L('core.whatsapp.wire.whatsappSignedOutOfThisNumber')
    case 'replaced':
      return L('core.whatsapp.wire.thisNumberWasOpenedSomewhere')
    case 'temp_banned':
      return L('core.whatsapp.wire.whatsappBlockedThisNumber')
    case 'client_outdated':
      return L('core.whatsapp.wire.thisVersionOfTucanoIsToo')
    case 'qr_timeout':
      return L('core.whatsapp.qr.codeExpiredBeforeItWasRead')
    case 'pair_failed':
      return byPhone ? L('core.whatsapp.qr.whatsappDidNotAcceptThat') : L('core.whatsapp.wire.whatsappRefusedThisNumbers')
    default:
      return L('core.whatsapp.qr.iCouldNotConnectToWhatsapp')
  }
}

// What the program refused, as a sentence: what is not one already becomes `fallback`.
export function sentenceOf(e: unknown, fallback: () => string): UserError {
  if (e instanceof UserError) return e
  if (!(e instanceof LinkError)) {
    log(e)
    return new UserError(fallback())
  }
  switch (e.code) {
    case 'unconfirmed':
      return new Unconfirmed(e.messageId ?? '')
    case 'not_connected':
    case 'not_running':
    case 'stopped':
    case 'exited':
      return new UserError(L('core.whatsapp.qr.thatNumberIsntConnectedTo'))
    case 'timeout':
    case 'no_answer':
      return new UserError(L('core.whatsapp.wire.whatsappTookTooLongToAnswer'))
    case 'too_large':
      return new UserError(L('core.whatsapp.qrActions.fileIsOverRoundMbTheMost', { round: Math.round(MEDIA_OUT_MAX / 1048576) }))
    default:
      log(e)
      return new UserError(fallback())
  }
}

// The same for a file that arrived: too big is said as such, anything else as a download that failed.
export function downloadError(e: unknown): UserError {
  if (e instanceof LinkError && e.code === 'too_large') return new UserError(L('core.whatsapp.qrActions.fileIsOverRoundMbAndWasNot', { round: Math.round(MEDIA_IN_MAX / 1048576) }))
  // The program never puts the file's address in its errors; only the code is logged anyway.
  console.error(`[whatsapp] a file could not be downloaded${e instanceof LinkError ? ` (${e.code})` : ''}`)
  return new UserError(L('core.whatsapp.qrActions.iCouldntDownloadThatFile'))
}

// ---------- what the driver and its actions share ----------

export const noop = (): void => {}

export const log = (e: unknown): void => console.error('[whatsapp]', e instanceof Error ? e.message : e)

// The message was handed to WhatsApp but no confirmation came back in time: it may have been delivered.
export class Unconfirmed extends UserError {
  constructor(readonly id: string) {
    super(L('core.whatsapp.wire.whatsappDidNotConfirmThe'))
  }
}
