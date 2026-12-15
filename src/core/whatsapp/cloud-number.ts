// One number on Meta's official API, with its keys open: what the agents' sends, reactions and "read"
// marks go through. Sends go one at a time, each one after the pace of a person typing, and `still` is
// asked right before the message leaves, as on a linked number: the owner may have answered from the
// phone meanwhile. Only then, and only on a number that marks what it reads as read, does "typing…" go
// (the read mark with Meta's typing indicator on the contact's last message). A Meta refusal is a sentence.
import { readFile } from 'node:fs/promises'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import type { WhatsAppTemplate } from '../../shared/whatsapp'
import * as cloud from './cloud'
import type { Outgoing } from './qr-actions'
import { jidPhone } from './wire'
import type { Pace } from './qr'

const TEMPLATES_FRESH_MS = 10 * 60_000
const TYPING_WAIT_MS = 2_000 // how long the "typing…" mark may hold the message it comes before
const noop = (): void => {}

export interface CloudNumberHooks {
  lastInbound(chat: string): string | undefined // the id of the contact's latest message there, for the read mark
  markRead(): boolean // the number's "mark as read" setting, as it is now
  badToken(text: string): void // Meta said the token no longer works: the number's screen says so
}

export class CloudNumber {
  private tail: Promise<unknown> = Promise.resolve()
  private cached?: { at: number; list: WhatsAppTemplate[] }
  error?: string // the last thing that stopped every call (an expired token), until one works again

  constructor(
    readonly creds: cloud.CloudCreds,
    private g: cloud.Graph,
    private pace: Pace,
    private hooks: CloudNumberHooks
  ) {}

  // Every call goes through here: a bad token is said on the screen, a call that works clears it.
  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const out = await fn()
      this.error = undefined
      return out
    } catch (e) {
      if (e instanceof cloud.MetaRefusal && e.badToken) {
        this.error = e.message
        this.hooks.badToken(e.message)
      }
      throw e
    }
  }

  private to(chat: string): string {
    const to = jidPhone(chat)
    if (!to) throw new UserError(L('core.whatsapp.cloudNumber.thatConversationHasNoPhone'))
    return to
  }

  send(chat: string, out: Outgoing, still?: () => void): Promise<string> {
    const run = this.tail.then(() => this.sendNow(chat, out, still))
    this.tail = run.catch(noop)
    return run
  }

  private async sendNow(chat: string, out: Outgoing, still?: () => void): Promise<string> {
    const to = this.to(chat)
    if (out.poll) throw new UserError(L('core.whatsapp.cloudNumber.pollsDontExistOnMetasOfficial'))
    still?.()
    // The pace of a person typing, waited quietly: nothing reaches the contact until the last check passed.
    const typed = out.template ? 0 : (out.text ?? '').length
    if (typed) await new Promise<void>((resolve) => setTimeout(resolve, this.pace.typingMs(typed)).unref())
    still?.()
    // "typing…" is Meta's typing indicator on a read mark: it tells the contact their message was read, so it goes
    // only when the number marks what it reads as read, and only once the message is sure to leave. Not waited for
    // long: a slow answer must not hold the message.
    const last = this.hooks.lastInbound(chat)
    if (last && !out.template && this.hooks.markRead()) await Promise.race([cloud.markRead(this.g, this.creds, last, true).catch(noop), new Promise<void>((resolve) => setTimeout(resolve, TYPING_WAIT_MS).unref())])
    const replyTo = out.quoted?.id
    return this.run(async () => {
      if (out.template) return cloud.sendTemplate(this.g, this.creds, to, out.template, out.template.names)
      if (out.file) {
        let data: Buffer
        try {
          data = await readFile(out.file.path)
        } catch {
          throw new UserError(L('core.whatsapp.cloudNumber.iCouldntOpenTheFileName', { name: out.file.name }))
        }
        const id = await cloud.upload(this.g, this.creds, data, out.file.mime, out.file.name)
        return cloud.sendMedia(this.g, this.creds, to, out.file.kind, id, out.text?.trim() || undefined, out.file.name, replyTo)
      }
      const text = out.text ?? ''
      if (!text.trim()) throw new UserError(L('core.whatsapp.cloudNumber.thereIsNothingToSend'))
      return cloud.sendText(this.g, this.creds, to, text, replyTo)
    })
  }

  // After the sends already waiting, so a reaction never jumps ahead of a message.
  react(chat: string, messageId: string, emoji: string): Promise<void> {
    const run = this.tail.then(async () => {
      await this.run(() => cloud.react(this.g, this.creds, this.to(chat), messageId, emoji))
    })
    this.tail = run.catch(noop)
    return run
  }

  // Marking one message read marks every earlier one too.
  markRead(messageId: string): Promise<void> {
    return this.run(() => cloud.markRead(this.g, this.creds, messageId))
  }

  check(): Promise<{ phone: string; name?: string }> {
    return this.run(() => cloud.check(this.g, this.creds))
  }

  subscribe(url: string, verifyToken: string): Promise<void> {
    return this.run(() => cloud.subscribe(this.g, this.creds, url, verifyToken))
  }

  // Where Meta delivers this number's webhooks now.
  deliversTo(): Promise<string | undefined> {
    return this.run(() => cloud.deliversTo(this.g, this.creds))
  }

  // Meta's own callback back on the business account (the last of its numbers left).
  unsubscribe(): Promise<void> {
    return this.run(() => cloud.unsubscribe(this.g, this.creds))
  }

  download(mediaId: string, path: string, maxBytes: number): Promise<number> {
    return this.run(() => cloud.download(this.g, this.creds, mediaId, path, maxBytes))
  }

  // The approved templates, read again from Meta at most every 10 minutes (`fresh` reads them now).
  async templates(fresh = false): Promise<WhatsAppTemplate[]> {
    if (!fresh && this.cached && Date.now() - this.cached.at < TEMPLATES_FRESH_MS) return this.cached.list
    const list = await this.run(() => cloud.templates(this.g, this.creds))
    this.cached = { at: Date.now(), list }
    return list
  }
}
