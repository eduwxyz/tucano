// A WhatsApp number linked by QR code (or by typing a code on the phone): this app becomes one
// more device of a WhatsApp that already lives on a phone. The link itself is a small program
// (native/whatsapp, run through link.ts), one process per number, with its session in its own
// database. This driver owns one run of that program: it turns the program's events into the
// number's status and into messages, and it sends one message at a time, at a person's pace.
// Nothing the program says may throw out of here: every handler is wrapped, and a bad moment
// becomes a status the screen can read.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { isGroupChat, SEND_GAP_MS, type WhatsAppAuthor, type WhatsAppMediaKind, type WhatsAppStatus } from '../../shared/whatsapp'
import { LinkError, WhatsAppLink, type LinkChange, type LinkEvent, type LinkHooks, type LinkMessage, type LinkOptions } from './link'
import { requestOf, typedLength, type Outgoing } from './qr-actions'
import type { ChatPatch } from './store'
import { authorOf, cleanName, contactPatchOf, describe, downloadError, endText, keep, log, noop, quotedOf, sentenceOf, Unconfirmed } from './wire'

export { describe, jidPhone, Unconfirmed } from './wire'
export type { Outgoing } from './qr-actions'

// What the driver needs of the program's client (link.ts): tests hand in a fake that speaks the protocol.
export type Link = Pick<
  WhatsAppLink,
  'start' | 'stop' | 'connect' | 'logout' | 'sendText' | 'sendFile' | 'sendPoll' | 'react' | 'edit' | 'revoke' | 'markRead' | 'presence' | 'download' | 'requestHistory' | 'checkPhone' | 'contacts' | 'groups'
>
export type LinkFactory = (opts: LinkOptions, hooks: LinkHooks) => Link
export const realLink: LinkFactory = (opts, hooks) => new WhatsAppLink(opts, hooks)

// A person's pace: a pause between two sends of a number, and "typing…" for about as long as the words take.
export interface Pace {
  gapMs: [number, number]
  typingMs(chars: number): number
}
export const PACE: Pace = { gapMs: SEND_GAP_MS, typingMs: (chars) => Math.min(6_000, Math.max(1_500, 1_000 + chars * 45)) }

export interface QrStatus {
  status: WhatsAppStatus
  error?: string
  qr?: string
  pairingCode?: string
  phone?: string
}

// A message the phone's WhatsApp delivered, already read into plain fields.
export interface QrMessage {
  chat: string
  id: string
  fromMe: boolean
  ours: boolean // this app sent it (an agent), as opposed to a person answering from the phone
  author?: WhatsAppAuthor // in a group, who wrote it (not when fromMe)
  mentionsMe?: boolean // in a group: this number was mentioned with @
  chatName?: string // a contact's own profile name, for a conversation that has no other name
  text: string
  at: number
  live: boolean // it arrived now, not as history: only these wake agents or pause a conversation
  offline?: boolean // live, but part of the backlog delivered right after connecting
  stamped?: boolean // `at` is the server's own clock (Meta's), never the delivery's: what it pauses counts from then
  media?: { kind: WhatsAppMediaKind; mime: string; fileName?: string; size?: number } // it carries a file (its words are in `text`)
  quoted?: { id: string; text: string } // the message it answers
  // Writes the file to `path` (absolute) and returns its size; UserError past `maxBytes` or when it can't be had.
  download?: (path: string, maxBytes: number) => Promise<number>
}

// Something that happened to a message that already exists: someone edited it, took it back, or reacted to it.
export interface QrChange {
  chat: string
  target: string // the id of that message
  kind: 'edit' | 'delete' | 'reaction'
  text?: string // 'edit': the new words
  emoji?: string // 'reaction': empty means the reaction was taken back
  fromMe: boolean // done from the phone (or another device) of this number
  author?: WhatsAppAuthor // in a group, who did it (not when fromMe)
  at: number
}

export interface QrHooks {
  status(s: QrStatus): void
  chat(c: ChatPatch): void
  message(m: QrMessage): void
  change?(c: QrChange): void
}

export interface QrOptions {
  dbPath: string // this number's session database
  link?: LinkFactory
  pace?: Pace
}

export class QrDriver {
  private link?: Link
  private ended = false // single use: after stop() or logout() it does nothing more
  private ready = false // the program said `ready` once: a later one is a restart
  private phone?: string
  private contactsRead = false
  private groupsRead = false
  private view: QrStatus = { status: 'disconnected' }
  private tail: Promise<unknown> = Promise.resolve()
  private lastSentAt = 0
  private waiting = new Set<() => void>()
  private readonly pace: Pace

  constructor(
    private hooks: QrHooks,
    private opts: QrOptions
  ) {
    this.pace = opts.pace ?? PACE
  }

  get status(): QrStatus {
    return { ...this.view }
  }

  // `phone` links by typing a code on the phone instead of scanning; `onlyLinked` is the app starting:
  // a number that never finished linking stays quiet instead of showing a code nobody asked for.
  async start(phone?: string, onlyLinked = false): Promise<void> {
    if (this.ended) return
    this.phone = phone
    this.set({ status: 'connecting', error: undefined, qr: undefined, pairingCode: undefined })
    try {
      const link = (this.link ??= (this.opts.link ?? realLink)({ dbPath: this.opts.dbPath }, { event: (e) => this.onEvent(e), exit: (i) => this.onExit(i), log: (line) => console.error('[whatsapp]', line) }))
      await link.start()
      if (this.ended) return
      const res = await link.connect(onlyLinked ? { onlyLinked: true } : phone ? { phone } : {})
      if (this.ended) return
      // Starting with no saved link: nothing to open, and the program has nothing to do.
      if (onlyLinked && !res.linked) await this.finish(undefined)
    } catch (e) {
      if (this.ended) return
      const notThere = e instanceof LinkError && e.code === 'spawn_failed'
      if (!notThere) log(e)
      await this.finish(notThere ? L('core.whatsapp.qr.whatsappProgramIsntInstalled') : L('core.whatsapp.qr.iCouldNotConnectToWhatsapp'))
    }
  }

  private set(patch: Partial<QrStatus>): void {
    if (this.ended) return
    // A field set to undefined is a field that no longer applies.
    const next = Object.fromEntries(Object.entries({ ...this.view, ...patch }).filter(([, v]) => v !== undefined)) as unknown as QrStatus
    this.view = next
    try {
      this.hooks.status({ ...next })
    } catch (e) {
      log(e)
    }
  }

  // Ends this driver with a sentence for the person; the number stays disconnected until Connect is pressed.
  private async finish(error: string | undefined): Promise<void> {
    this.set({ status: 'disconnected', qr: undefined, pairingCode: undefined, error })
    await this.stop()
  }

  // ---------- what the program says ----------

  private onEvent(e: LinkEvent): void {
    if (this.ended) return
    try {
      switch (e.event) {
        case 'ready':
          // The program came back after dying while a link was being made: that link is lost.
          if (this.ready && !e.linked) void this.finish(L('core.whatsapp.qr.iCouldNotConnectToWhatsapp'))
          this.ready = true
          return
        case 'connecting':
          if (this.view.status !== 'pairing') this.set({ status: 'connecting' })
          return
        case 'qr':
          this.set({ status: 'pairing', qr: e.code, pairingCode: undefined, error: undefined })
          return
        case 'pairing_code':
          this.set({ status: 'pairing', pairingCode: e.code, qr: undefined, error: undefined })
          return
        case 'paired':
          this.set({ status: 'connecting', qr: undefined, pairingCode: undefined, error: undefined, ...(e.phone ? { phone: e.phone } : {}) })
          return
        case 'connected':
          this.set({ status: 'connected', qr: undefined, pairingCode: undefined, error: undefined, ...(e.phone ? { phone: e.phone } : {}) })
          this.readContacts()
          this.readGroups()
          return
        case 'disconnected':
          // A drop the program mends on its own: the number says so and waits.
          if (e.reconnecting) {
            this.set({ status: 'connecting', error: L('core.whatsapp.qr.connectionDroppedTryingAgain') })
            return
          }
          // Anything else is the end of this run: the program idles until the next Connect, so it is let go.
          void this.finish(endText(e.reason, e.detail, !!this.phone))
          return
        case 'message':
          this.incoming(e)
          return
        case 'change':
          this.changed(e)
          return
        case 'contact': {
          const p = contactPatchOf(e)
          if (p) this.hooks.chat(p)
          return
        }
        case 'history':
          return
      }
    } catch (err) {
      log(err)
    }
  }

  // The program ended. It is started again on its own (and opens the saved link again), unless it can't be.
  private onExit(info: { code: number | null; restartInMs?: number }): void {
    if (this.ended) return
    if (info.restartInMs !== undefined) this.set({ status: 'connecting', error: L('core.whatsapp.qr.connectionDroppedTryingAgain') })
    else this.set({ status: 'disconnected', qr: undefined, pairingCode: undefined, error: L('core.whatsapp.qr.whatsappProgramStoppedAnd') })
  }

  // The names on the phone, once per run: what the database already holds, even before any sync.
  private readContacts(): void {
    if (this.contactsRead || !this.link) return
    this.contactsRead = true
    void this.link
      .contacts()
      .then((cs) => {
        if (this.ended) return
        for (const c of cs) {
          const p = contactPatchOf(c)
          if (p) this.hooks.chat(p)
        }
      })
      .catch(log)
  }

  // The groups the number is in, once per run (new ones and new names come as events). One that failed is
  // asked again on the next connection.
  private readGroups(): void {
    if (this.groupsRead || !this.link) return
    this.groupsRead = true
    void this.link
      .groups()
      .then((gs) => {
        if (this.ended) return
        for (const g of gs) {
          const p = contactPatchOf(g)
          if (p) this.hooks.chat(p)
        }
      })
      .catch((e: unknown) => {
        this.groupsRead = false
        log(e)
      })
  }

  // ---------- what arrives ----------

  private incoming(m: LinkMessage): void {
    if (!keep(m.chat) || !m.id) return // status updates, channels and broadcasts are not conversations here
    const group = isGroupChat(m.chat)
    const author = group && !m.fromMe ? authorOf(m.author) : undefined
    if (group && !m.fromMe && !author) return // nobody to answer
    const text = describe(m.content)
    if (!text?.trim()) return
    const media = m.content.media
    const quoted = quotedOf(m.quoted)
    const ref = media?.ref
    const fileName = cleanName(media?.fileName)
    this.hooks.message({
      chat: m.chat,
      id: m.id,
      fromMe: m.fromMe,
      ours: m.ours,
      ...(author ? { author } : {}),
      ...(group && m.mentionsMe ? { mentionsMe: true } : {}),
      ...(!group && !m.fromMe && m.pushName ? { chatName: m.pushName } : {}),
      text,
      at: m.at || Date.now(),
      live: m.live,
      ...(m.offline ? { offline: true } : {}),
      ...(media
        ? {
            media: { kind: media.kind, mime: media.mime, ...(fileName ? { fileName } : {}), ...(typeof media.size === 'number' && media.size >= 0 ? { size: media.size } : {}) },
            ...(ref ? { download: (path: string, maxBytes: number) => this.download(ref, path, maxBytes) } : {})
          }
        : {}),
      ...(quoted ? { quoted } : {})
    })
  }

  private changed(c: LinkChange): void {
    if (!keep(c.chat) || !c.target) return
    const author = isGroupChat(c.chat) && !c.fromMe ? authorOf(c.author) : undefined
    const base = { chat: c.chat, target: c.target, fromMe: c.fromMe, ...(author ? { author } : {}), at: c.at || Date.now() }
    if (c.kind === 'delete') this.hooks.change?.({ ...base, kind: 'delete' })
    else if (c.kind === 'reaction') this.hooks.change?.({ ...base, kind: 'reaction', emoji: c.emoji ?? '' })
    else {
      const words = describe(c.content)
      if (words) this.hooks.change?.({ ...base, kind: 'edit', text: words })
    }
  }

  private async download(ref: string, path: string, maxBytes: number): Promise<number> {
    if (this.ended || !this.link) throw new UserError(L('core.whatsapp.qr.connectionToWhatsappWasClosed'))
    try {
      return (await this.link.download({ ref, path, maxBytes })).size
    } catch (e) {
      throw downloadError(e)
    }
  }

  // ---------- what goes out ----------

  private wait(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
      const cancel = (): void => {
        clearTimeout(t)
        this.waiting.delete(cancel)
        reject(new UserError(L('core.whatsapp.qr.connectionWasClosedBefore')))
      }
      const t = setTimeout(() => {
        this.waiting.delete(cancel)
        resolve()
      }, ms)
      t.unref()
      this.waiting.add(cancel)
    })
  }

  private live(): Link {
    if (!this.link || this.view.status !== 'connected' || this.ended) throw new UserError(L('core.whatsapp.qr.thatNumberIsntConnectedTo'))
    return this.link
  }

  // One message at a time, like a person: a pause since the last one, "typing…" for about as long as the
  // words take, then the message. A string is plain text; an `Outgoing` can also quote, carry a file or be a poll.
  // `still` is asked right before the message leaves (after the pause and the typing): what it throws stops the
  // send, "typing…" ends, and nothing goes. The owner may have answered from the phone meanwhile.
  send(chat: string, content: string | Outgoing, still?: () => void): Promise<string> {
    const out: Outgoing = typeof content === 'string' ? { text: content } : content
    const run = this.tail.then(() => this.sendNow(chat, out, still))
    this.tail = run.catch(noop)
    return run
  }

  // Runs something on the live link after the sends already waiting (so it never jumps ahead of a message);
  // anything it throws that is not already a sentence becomes one.
  use<T>(fn: (link: Link) => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      const link = this.live()
      try {
        return await fn(link)
      } catch (e) {
        throw sentenceOf(e, () => L('core.whatsapp.qr.whatsappDidNotAcceptTheRequest'))
      }
    })
    this.tail = run.catch(noop)
    return run
  }

  private async sendNow(chat: string, out: Outgoing, still?: () => void): Promise<string> {
    const req = requestOf(out, chat) // refuses what can't go, before any pause
    this.live()
    still?.()
    const [low, high] = this.pace.gapMs
    await this.wait(this.lastSentAt + low + Math.random() * (high - low) - Date.now())
    const link = this.live()
    const state = out.file?.kind === 'audio' ? 'recording' : 'composing'
    // Not waited for: the request is on its way before the send, and a slow answer must not hold the message.
    void link.presence({ chat, state }).catch(noop)
    try {
      await this.wait(this.pace.typingMs(typedLength(out)))
      const live = this.live()
      still?.()
      const sent = req.cmd === 'send_text' ? await live.sendText(req.params) : req.cmd === 'send_file' ? await live.sendFile(req.params) : await live.sendPoll(req.params)
      return sent.messageId
    } catch (e) {
      throw sentenceOf(e, () => L('core.whatsapp.qr.whatsappDidNotAcceptTheMessage'))
    } finally {
      this.lastSentAt = Date.now()
      if (!this.ended) void link.presence({ chat, state: 'paused' }).catch(noop)
    }
  }

  // The conversation id of a phone number, or undefined when that number is not on WhatsApp.
  async resolvePhone(digits: string): Promise<string | undefined> {
    const link = this.live()
    try {
      const found = await link.checkPhone(digits)
      return found.exists && found.chat && keep(found.chat) && !isGroupChat(found.chat) ? found.chat : undefined
    } catch (e) {
      if (e instanceof Unconfirmed || e instanceof UserError) throw e
      log(e)
      throw new UserError(L('core.whatsapp.qr.iCouldntCheckThatNumberOn'))
    }
  }

  // Unlinks the number: WhatsApp removes it from the phone's devices, the program erases its keys, and it stops.
  async logout(): Promise<void> {
    const link = this.link
    this.ended = true
    this.cancelWaits()
    try {
      await link?.logout()
    } catch (e) {
      if (!(e instanceof LinkError && (e.code === 'not_running' || e.code === 'stopped'))) log(e) // the phone may already have removed it
    }
    await link?.stop()
  }

  // Stops the program and keeps the link (the app is closing, or the number is being replaced).
  async stop(): Promise<void> {
    this.ended = true
    this.cancelWaits()
    await this.link?.stop()
  }

  private cancelWaits(): void {
    for (const cancel of [...this.waiting]) cancel()
  }
}
