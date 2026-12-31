// A stand-in for the WhatsApp link program's client (src/core/whatsapp/link.ts), for the tests that drive the
// service: it records every command, answers like the program would, and lets a test emit the program's events.
// `slowLogout` makes logging out take that long, as a phone that answers late would.
import { writeFileSync } from 'node:fs'
import { LinkError, type LinkCommands, type LinkEvent, type LinkHooks, type LinkOptions } from '../../src/core/whatsapp/link'
import type { Link } from '../../src/core/whatsapp/qr'

export class FakeLink implements Link {
  commands: { cmd: string; params: Record<string, unknown> }[] = []
  stopped = false
  linked = false
  slowLogout = 0
  log: string[] = [] // what happened in order, across links when they share one
  private sent = 0
  constructor(
    readonly opts: LinkOptions,
    readonly hooks: LinkHooks,
    readonly name = 'link'
  ) {}
  emit(e: LinkEvent): void {
    this.hooks.event(e)
  }
  cmds(): string[] {
    return this.commands.map((c) => c.cmd)
  }
  private rec<T>(cmd: string, params: object, result: T): Promise<T> {
    this.commands.push({ cmd, params: params as Record<string, unknown> })
    return this.stopped ? Promise.reject(new LinkError('stopped', 'stopped')) : Promise.resolve(result)
  }
  private out(cmd: string, params: object): Promise<{ messageId: string; at: number }> {
    return this.rec(cmd, params, { messageId: `OUT${++this.sent}`, at: Date.now() })
  }
  start(): Promise<Extract<LinkEvent, { event: 'ready' }>> {
    const ready = { event: 'ready' as const, version: 'fake', whatsmeow: 'none', linked: this.linked }
    this.emit(ready)
    return Promise.resolve(ready)
  }
  async stop(): Promise<void> {
    this.commands.push({ cmd: 'stop', params: {} })
    this.log.push(`stop ${this.name}`)
    this.stopped = true
  }
  connect(p: LinkCommands['connect'][0] = {}) {
    this.log.push(`connect ${this.name}`)
    return this.rec('connect', p, { linked: this.linked, started: !(p.onlyLinked && !this.linked), state: 'connecting' as const })
  }
  async logout() {
    this.log.push(`logout ${this.name}`)
    if (this.slowLogout) await new Promise((r) => setTimeout(r, this.slowLogout))
    this.log.push(`logged out ${this.name}`)
    return this.rec('logout', {}, { told: true })
  }
  sendText(p: LinkCommands['send_text'][0]) {
    return this.out('send_text', p)
  }
  sendFile(p: LinkCommands['send_file'][0]) {
    return this.out('send_file', p)
  }
  sendPoll(p: LinkCommands['send_poll'][0]) {
    return this.out('send_poll', p)
  }
  react(p: LinkCommands['react'][0]) {
    return this.out('react', p)
  }
  edit(p: LinkCommands['edit'][0]) {
    return this.out('edit', p)
  }
  revoke(p: LinkCommands['revoke'][0]) {
    return this.out('revoke', p)
  }
  markRead(p: LinkCommands['mark_read'][0]) {
    return this.rec('mark_read', p, {})
  }
  presence(p: LinkCommands['presence'][0]) {
    return this.rec('presence', p, {})
  }
  async download(p: LinkCommands['download'][0]) {
    const data = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
    writeFileSync(p.path, data, { mode: 0o600 })
    return this.rec('download', p, { path: p.path, size: data.length, mime: 'image/png' })
  }
  requestHistory(p: LinkCommands['request_history'][0]) {
    return this.rec('request_history', p, {})
  }
  checkPhone(phone: string) {
    return this.rec('check_phone', { phone }, { exists: true, chat: `${phone}@s.whatsapp.net`, phone })
  }
  joined: { chat: string; name?: string }[] = [] // the groups the number is in
  groups() {
    return this.rec('groups', {}, { groups: this.joined }).then((r) => r.groups)
  }
  contacts() {
    return this.rec('contacts', {}, { contacts: [] as { chat: string; name: string }[] }).then((r) => r.contacts)
  }
}

let seq = 0
// A message a contact (or, fromMe, the phone's owner) wrote, as the program reports it.
export const incoming = (chat: string, over: Partial<Extract<LinkEvent, { event: 'message' }>> = {}): LinkEvent => ({
  event: 'message',
  id: `M${++seq}${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
  chat,
  phone: chat.split('@')[0],
  fromMe: false,
  ours: false,
  pushName: 'Contato',
  at: Date.now(),
  live: true,
  content: { type: 'text', text: 'oi' },
  ...over
})
