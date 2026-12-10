// What a number linked by QR code can do besides sending text and reading: react, mark as read, edit,
// delete, and ask the phone for earlier messages. Each one is a function on top of `driver.use`, which
// runs after the sends already waiting and gives a sentence (UserError) for whatever goes wrong.
// Nothing here keeps state.
import type * as Baileys from 'baileys'
import type { Transform } from 'node:stream'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { MAX_TEXT, MEDIA_IN_MAX, MEDIA_OUT_MAX, POLL_OPTIONS_MAX } from '../../shared/whatsapp'
import type { QrDriver } from './qr'
import type { ChatAnchor } from './store'
import { keep, logger, statusOf, withTimeout } from './wire'

const DOWNLOAD_TIMEOUT_MS = 60_000

// ---------- what goes out ----------

// One thing to send: text, or a file (its text is the caption), or a poll. `quoted` answers a message.
export interface Outgoing {
  text?: string
  quoted?: { id: string; fromMe: boolean; text: string }
  file?: { data: Buffer; mime: string; name: string; kind: 'image' | 'audio' | 'document' | 'video' }
  poll?: { name: string; values: string[]; selectableCount: number }
}

// The library's message for it, and the message to quote. Refuses what WhatsApp would: nothing to send, a file that is too big.
export function messageOf(out: Outgoing, chat: string): { content: Baileys.AnyMessageContent; quoted?: Baileys.WAMessage } {
  const text = out.text ?? ''
  let content: Baileys.AnyMessageContent
  if (out.poll) {
    const values = out.poll.values.map((v) => v.trim()).filter(Boolean)
    if (!out.poll.name.trim() || values.length < 2 || values.length > POLL_OPTIONS_MAX) throw new UserError(L('core.whatsapp.qrActions.pollNeedsAQuestionAnd2To', { pollOptionsMax: POLL_OPTIONS_MAX }))
    content = { poll: { name: out.poll.name.trim(), values, selectableCount: Math.min(values.length, Math.max(1, Math.round(out.poll.selectableCount) || 1)) } }
  } else if (out.file) {
    const { data, mime, name, kind } = out.file
    if (data.length === 0) throw new UserError(L('core.whatsapp.qrActions.thatFileIsEmpty'))
    if (data.length > MEDIA_OUT_MAX) throw new UserError(L('core.whatsapp.qrActions.fileIsOverRoundMbTheMost', { round: Math.round(MEDIA_OUT_MAX / 1048576) }))
    const caption = text.trim() ? { caption: text } : {}
    if (kind === 'image') content = { image: data, mimetype: mime, ...caption }
    else if (kind === 'video') content = { video: data, mimetype: mime, ...caption }
    // An ogg/opus audio is what a voice note is made of: it goes as one, with the little play bar.
    else if (kind === 'audio') content = /ogg|opus/i.test(mime) ? { audio: data, ptt: true, mimetype: 'audio/ogg; codecs=opus' } : { audio: data, mimetype: mime }
    else content = { document: data, mimetype: mime, fileName: name, ...caption }
  } else {
    if (!text.trim()) throw new UserError(L('core.whatsapp.qrActions.thereIsNothingToSend'))
    if (text.length > MAX_TEXT) throw new UserError(L('core.whatsapp.qrActions.messageIsTooLongForWhatsapp'))
    content = { text }
  }
  // The library quotes from a whole message; only the key and a line of text are needed (and the text can't be empty).
  const quoted: Baileys.WAMessage | undefined = out.quoted
    ? { key: { remoteJid: chat, id: out.quoted.id, fromMe: out.quoted.fromMe }, message: { conversation: out.quoted.text || '…' } }
    : undefined
  return { content, ...(quoted ? { quoted } : {}) }
}

// ---------- what comes in ----------

// The bytes of a file that arrived. The limit is checked before the download when the size is known, and while
// reading when it is not, so a file that lies about its size can't fill the memory. Never hangs (60 s).
export async function downloadFile(B: typeof Baileys, sock: Baileys.WASocket, msg: Baileys.WAMessage, size: number | undefined): Promise<Buffer> {
  const tooBig = new UserError(L('core.whatsapp.qrActions.fileIsOverRoundMbAndWasNot', { round: Math.round(MEDIA_IN_MAX / 1048576) }))
  if (size !== undefined && size > MEDIA_IN_MAX) throw tooBig
  let stream: Transform | undefined
  let finished = false // the read is over, or the time limit gave up: a stream that comes later is destroyed
  let failed = false
  const timer = setTimeout(() => stream?.destroy(), DOWNLOAD_TIMEOUT_MS)
  timer.unref()
  try {
    const got = B.downloadMediaMessage(msg, 'stream', {}, { logger, reuploadRequest: sock.updateMediaMessage })
    // Every stream gets an 'error' listener as soon as it is here, so a late network error cannot become an unhandled
    // 'error' event; a stream that fails is one that failed, whatever the read got before it.
    got.then(
      (s) => {
        s.on('error', () => {
          failed = true
        })
        if (finished) s.destroy()
      },
      () => {}
    )
    stream = await withTimeout(got, DOWNLOAD_TIMEOUT_MS)
    const parts: Buffer[] = []
    let total = 0
    for await (const chunk of stream) {
      const part = chunk as Buffer
      total += part.length
      if (total > MEDIA_IN_MAX) throw tooBig
      parts.push(part)
    }
    if (failed) throw new Error('download stream failed')
    return Buffer.concat(parts)
  } catch (e) {
    if (e instanceof UserError) throw e
    // The library's own message can carry the signed address of the file: only a fixed sentence and the status are logged.
    const code = statusOf(e)
    console.error(`[whatsapp] a file could not be downloaded${code !== undefined ? ` (status ${code})` : ''}`)
    throw new UserError(L('core.whatsapp.qrActions.iCouldntDownloadThatFile'))
  } finally {
    finished = true
    clearTimeout(timer)
    stream?.destroy()
  }
}

// ---------- helpers ----------

export interface MsgKey {
  id: string
  fromMe: boolean
}

const waKey = (chat: string, k: MsgKey): Baileys.WAMessageKey => ({ remoteJid: chat, id: k.id, fromMe: k.fromMe })

// Its own id: sent through the driver's list of ours, so the copy WhatsApp echoes back is not taken for someone typing on the phone.
const ownId = (driver: QrDriver, sock: Baileys.WASocket, B: typeof Baileys): string => {
  const id = B.generateMessageIDV2(sock.user?.id)
  driver.markSent(id)
  return id
}

// ---------- messages ----------

// An empty emoji takes the reaction back.
export async function react(driver: QrDriver, chat: string, key: MsgKey, emoji: string): Promise<void> {
  await driver.use(async (sock, B) => {
    await sock.sendMessage(chat, { react: { text: emoji, key: waKey(chat, key) } }, { messageId: ownId(driver, sock, B) })
  })
}

// The blue ticks. Only what other people wrote can be marked.
export async function markRead(driver: QrDriver, keys: readonly (MsgKey & { chat: string })[]): Promise<void> {
  const theirs = keys.filter((k) => !k.fromMe && k.id && k.chat).slice(0, 200)
  if (theirs.length === 0) return
  await driver.use(async (sock) => {
    await sock.readMessages(theirs.map((k) => waKey(k.chat, k)))
  })
}

// Only a message this number sent can be edited or taken back.
const ours = (key: MsgKey): void => {
  if (!key.fromMe) throw new UserError(L('core.whatsapp.qrActions.onlyAMessageThisNumberSent'))
}

export async function edit(driver: QrDriver, chat: string, key: MsgKey, text: string): Promise<void> {
  ours(key)
  if (!text.trim()) throw new UserError(L('core.whatsapp.qrActions.newTextIsEmpty'))
  if (text.length > MAX_TEXT) throw new UserError(L('core.whatsapp.qrActions.messageIsTooLongForWhatsapp'))
  await driver.use(async (sock, B) => {
    await sock.sendMessage(chat, { text, edit: waKey(chat, key) }, { messageId: ownId(driver, sock, B) })
  })
}

// Deletes for everyone.
export async function remove(driver: QrDriver, chat: string, key: MsgKey): Promise<void> {
  ours(key)
  await driver.use(async (sock, B) => {
    await sock.sendMessage(chat, { delete: waKey(chat, key) }, { messageId: ownId(driver, sock, B) })
  })
}

// Asks the phone for messages older than the anchor; they come back later through the driver's `message` hook (not live).
// The phone decides how many it sends (at most 50).
export async function history(driver: QrDriver, anchor: ChatAnchor & { chat: string }, count = 50): Promise<void> {
  if (!keep(anchor.chat)) throw new UserError(L('core.whatsapp.qrActions.thatConversationCantBeAsked'))
  const n = Math.min(50, Math.max(1, Math.round(count) || 50))
  await driver.use(async (sock) => {
    await sock.fetchMessageHistory(n, waKey(anchor.chat, anchor), anchor.at)
  })
}
