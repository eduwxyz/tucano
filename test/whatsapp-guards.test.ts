// WhatsApp sends as the number's owner, so what may still stop a message does so up to the moment it leaves:
// the owner answering from the phone (even across a restart), a rule changed meanwhile, the agent's own rules,
// and the day's limit, fixes included. Also: a Connect pressed while a Disconnect is still logging out, what
// "always" changes, and which answers carry someone else's words. Through the service with a fake link program.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { L } from '../src/shared/lang'
import { chatKey, WhatsApp, type ToolCtx } from '../src/core/whatsapp'
import { ALL_CHATS, type WhatsAppAccess } from '../src/shared/whatsapp'
import { FakeLink, incoming } from './helpers/whatsapp-fake'

const ANA = '5511900000001@s.whatsapp.net'
const BIA = '5511900000002@s.whatsapp.net'
const agent = { id: 'ag', name: 'Vendas' }
const noFile: ToolCtx['file'] = () => undefined

let dir: string
let links: FakeLink[]
let typingMs: number
let wa: WhatsApp
const last = (): FakeLink => links.at(-1)!
const sentTexts = (): unknown[] => links.flatMap((l) => l.commands.filter((c) => c.cmd === 'send_text').map((c) => c.params['text']))

const make = (): WhatsApp =>
  new WhatsApp({
    dir,
    agents: () => [agent],
    changed: () => {},
    wake: () => {},
    artifact: () => undefined,
    link: (opts, hooks) => {
      const l = new FakeLink(opts, hooks, `#${links.length}`)
      if (links[0]) l.log = links[0].log
      links.push(l)
      return l
    },
    pace: { gapMs: [0, 0], typingMs: () => typingMs }
  })

// A number linked and connected, where the agent answers as `rows` say (every conversation alone, by default),
// and where Ana and Bia already wrote (so an answer to them is not a first contact).
async function connected(rows: WhatsAppAccess[] = [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }]): Promise<string> {
  const n = await wa.add({ name: 'Loja', description: '' })
  await vi.waitFor(() => expect(last().cmds()).toContain('connect'))
  last().emit({ event: 'connected', phone: '5511988887777' })
  await wa.setAccess(n.id, rows)
  await wa.update(n.id, { settings: { inbound: 'store' } })
  last().emit(incoming(ANA, { pushName: 'Ana' }))
  last().emit(incoming(BIA, { pushName: 'Bia' }))
  return n.id
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wa-guards-'))
  links = []
  typingMs = 0
  wa = make()
})
afterEach(async () => {
  vi.useRealTimers()
  await wa.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('judged again right before it leaves', () => {
  it('does not send when the owner answers from the phone while the agent is "typing"', async () => {
    typingMs = 300
    const id = await connected()
    const sending = wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'resposta do agente' }, { file: noFile })
    await vi.waitFor(() => expect(last().commands).toContainEqual({ cmd: 'presence', params: { chat: ANA, state: 'composing' } }))
    last().emit(incoming(ANA, { fromMe: true, content: { type: 'text', text: 'deixa comigo' } }))
    const out = await sending
    expect(out.isError).toBe(true)
    expect(out.text).toBe(L('core.whatsapp.tools.personIsAnsweringInChatFrom', { chat: 'Ana' }))
    expect(last().cmds()).not.toContain('send_text')
    await vi.waitFor(() => expect(last().commands.at(-1)).toEqual({ cmd: 'presence', params: { chat: ANA, state: 'paused' } }))
    // Nothing was kept as sent, so nothing counts toward the day.
    expect((await wa.state()).numbers[0]!.sentToday).toBe(0)
  })

  it('does not send when the conversation was set to ask while the agent was "typing"', async () => {
    typingMs = 300
    const id = await connected()
    const sending = wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'resposta' }, { file: noFile })
    await vi.waitFor(() => expect(last().cmds()).toContain('presence'))
    await wa.setAccess(id, [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'ask' }])
    const out = await sending
    expect(out.isError).toBe(true)
    expect(out.text).toContain('Nada foi enviado')
    expect(last().cmds()).not.toContain('send_text')
  })

  it('does not send when the day filled up while it waited its turn', async () => {
    typingMs = 200
    const id = await connected()
    await wa.update(id, { settings: { dailyLimit: 1 } })
    const first = wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'um' }, { file: noFile })
    const second = wa.call(agent, 'whatsapp_send', { number: id, chat: BIA, text: 'dois' }, { file: noFile })
    expect((await first).isError).toBeUndefined()
    expect((await second).isError).toBe(true)
    expect(sentTexts()).toEqual(['um'])
  })

  it('sends a first message to someone new on its own when the rule says so, and asks when it says ask', async () => {
    const id = await connected()
    const alone = await wa.call(agent, 'whatsapp_send', { number: id, phone: '+55 11 90000-0009', text: 'oi, aqui é da loja' }, { file: noFile })
    expect(alone.isError).toBeUndefined()
    expect(alone.approval).toBeUndefined()
    expect(sentTexts()).toEqual(['oi, aqui é da loja'])
    await wa.setAccess(id, [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'ask' }])
    const asked = await wa.call(agent, 'whatsapp_send', { number: id, phone: '+55 11 90000-0008', text: 'oi de novo' }, { file: noFile })
    expect(asked.approval?.args['first_contact']).toBe(true)
    expect(sentTexts()).toEqual(['oi, aqui é da loja'])
  })

  it('does not send what was approved once the owner took the conversation over, and says so to whoever approved', async () => {
    const id = await connected([{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'ask' }])
    const asked = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'proposta' }, { file: noFile })
    expect(asked.approval).toBeDefined()
    last().emit(incoming(ANA, { fromMe: true, content: { type: 'text', text: 'eu respondo' } }))
    const done = await wa.approved(agent.id, asked.approval!.args, 'whatsapp_send')
    expect(done).toEqual({ ok: false, text: L('core.whatsapp.tools.personIsAnsweringInChatFrom', { chat: 'Ana' }) })
    expect(last().cmds()).not.toContain('send_text')
  })

  it('still sends what was approved for a conversation that asks first', async () => {
    const id = await connected([{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'ask' }])
    const asked = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'proposta' }, { file: noFile })
    expect((await wa.approved(agent.id, asked.approval!.args, 'whatsapp_send')).ok).toBe(true)
    expect(sentTexts()).toEqual(['proposta'])
  })
})

describe('a conversation the owner took over stays theirs across a restart', () => {
  it('reads the pause back from the last message the owner sent, so an answer waits for a person', async () => {
    const id = await connected()
    last().emit(incoming(ANA, { fromMe: true, content: { type: 'text', text: 'deixa comigo' } }))
    // An agent's own message is not the owner's: it pauses nothing, before or after a restart.
    await wa.call(agent, 'whatsapp_send', { number: id, chat: BIA, text: 'oi Bia' }, { file: noFile })
    await wa.stop()
    mkdirSync(join(dir, 'whatsapp-links'), { recursive: true })
    writeFileSync(join(dir, 'whatsapp-links', `${id}.db`), '')
    wa = make()
    await wa.start()
    await wa.connect(id)
    last().emit({ event: 'connected', phone: '5511988887777' })
    const chats = await wa.chats(id)
    expect(chats.find((c) => c.id === ANA)?.pausedUntil).toBeGreaterThan(Date.now() + 29 * 60_000)
    expect(chats.find((c) => c.id === BIA)?.pausedUntil).toBeUndefined()
    const out = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'resposta do agente' }, { file: noFile })
    expect(out.approval).toBeDefined()
    expect(sentTexts()).toEqual(['oi Bia'])
  })

  it('lets the pause end on time: an owner\'s answer older than the quiet time pauses nothing', async () => {
    const id = await connected()
    last().emit(incoming(ANA, { fromMe: true, live: false, at: Date.now() - 31 * 60_000, content: { type: 'text', text: 'ontem' } }))
    await wa.stop()
    wa = make()
    expect((await wa.chats(id)).find((c) => c.id === ANA)?.pausedUntil).toBeUndefined()
  })
})

describe('Connect pressed while Disconnect is still logging out', () => {
  it('starts the new program only after the old one logged out and its session was erased, and keeps the new session', async () => {
    const id = await connected()
    const session = join(dir, 'whatsapp-links', `${id}.db`)
    mkdirSync(join(dir, 'whatsapp-links'), { recursive: true })
    writeFileSync(session, 'old link')
    last().slowLogout = 200
    const d = wa.disconnect(id)
    expect((await wa.state()).numbers[0]!.status).toBe('disconnected')
    const c = wa.connect(id)
    await c
    writeFileSync(session, 'new link') // the new program makes its session
    await d
    expect(links[0]!.log).toEqual(['connect #0', 'logout #0', 'logged out #0', 'stop #0', 'connect #1'])
    expect(existsSync(session)).toBe(true)
  })
})

describe('"always send" changes the row that lets the agent answer there, and makes none', () => {
  it('turns the number\'s "every conversation" row to send alone when that is the one, and says so in the request', async () => {
    const id = await connected([{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'ask' }])
    const asked = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'oi' }, { file: noFile })
    expect(asked.approval?.args['every_chat']).toBe(true)
    wa.always(agent.id, asked.approval!.args)
    expect((await wa.state()).numbers[0]!.access).toEqual([{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }])
    // Taken back to read only later, nothing left behind still answers Ana.
    await wa.setAccess(id, [{ agentId: 'ag', chat: ALL_CHATS, level: 'read', send: 'ask' }])
    expect((await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'oi' }, { file: noFile })).isError).toBe(true)
  })

  it('turns the conversation\'s own row when the agent has one there', async () => {
    const id = await connected([{ agentId: 'ag', chat: ANA, level: 'reply', send: 'ask' }])
    const asked = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'oi' }, { file: noFile })
    expect(asked.approval?.args['every_chat']).toBeUndefined()
    wa.always(agent.id, asked.approval!.args)
    expect((await wa.state()).numbers[0]!.access).toEqual([{ agentId: 'ag', chat: ANA, level: 'reply', send: 'auto' }])
  })
})

describe('the agent\'s own rules (ToolCtx.hold) and the conversation\'s rule, for sends, reactions and fixes', () => {
  const hold = (h: 'auto' | 'ask' | 'off'): ToolCtx => ({ file: noFile, hold: () => h })

  it('sends alone only when both let it; asks when the agent\'s rules ask; refuses, asking nothing, when they say never', async () => {
    const id = await connected()
    expect((await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'a' }, hold('ask'))).approval).toBeDefined()
    const off = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'b' }, hold('off'))
    expect(off).toMatchObject({ isError: true })
    expect(off.approval).toBeUndefined()
    expect(sentTexts()).toEqual([])
    expect((await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'c' }, hold('auto'))).approval).toBeUndefined()
    expect(sentTexts()).toEqual(['c'])
  })

  it('asks before a reaction in a conversation that asks first, and reacts once it is approved', async () => {
    const id = await connected([{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'ask' }])
    const msg = (await wa.call(agent, 'whatsapp_read', { number: id, chat: ANA })).text.match(/\(#(\w+)\)/)![1]!
    const asked = await wa.call(agent, 'whatsapp_react', { number: id, chat: ANA, message: msg, emoji: '👍' }, hold('auto'))
    expect(asked.approval?.args).toMatchObject({ chat_id: ANA, emoji: '👍' })
    expect(last().cmds()).not.toContain('react')
    expect(await wa.approved(agent.id, asked.approval!.args, 'whatsapp_react')).toMatchObject({ ok: true })
    expect(last().cmds()).toContain('react')
    expect(wa.what(asked.approval!.args, 'whatsapp_react')).toContain('👍')
  })

  it('asks before a reaction when the agent\'s rules ask, and never reacts when they say never', async () => {
    const id = await connected()
    const msg = (await wa.call(agent, 'whatsapp_read', { number: id, chat: ANA })).text.match(/\(#(\w+)\)/)![1]!
    expect((await wa.call(agent, 'whatsapp_react', { number: id, chat: ANA, message: msg, emoji: '👍' }, hold('ask'))).approval).toBeDefined()
    expect((await wa.call(agent, 'whatsapp_react', { number: id, chat: ANA, message: msg, emoji: '👍' }, hold('off'))).isError).toBe(true)
    expect(last().cmds()).not.toContain('react')
    expect((await wa.call(agent, 'whatsapp_react', { number: id, chat: ANA, message: msg, emoji: '👍' }, hold('auto'))).isError).toBeUndefined()
    expect(last().cmds()).toContain('react')
  })

  it('asks before a fix when the agent\'s rules ask, and counts a fix toward the day\'s limit', async () => {
    const id = await connected()
    await wa.update(id, { settings: { dailyLimit: 2 } })
    await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'preço: 10' }, hold('auto'))
    const mine = (await wa.call(agent, 'whatsapp_read', { number: id, chat: ANA })).text.match(/\(#(\w+)\) [^:]+: preço/)![1]!
    expect((await wa.call(agent, 'whatsapp_edit', { number: id, chat: ANA, message: mine, text: 'preço: 12' }, hold('ask'))).approval).toBeDefined()
    expect((await wa.call(agent, 'whatsapp_edit', { number: id, chat: ANA, message: mine, text: 'preço: 12' }, hold('auto'))).isError).toBeUndefined()
    expect((await wa.state()).numbers[0]!.sentToday).toBe(2)
    // The day is full: neither another fix nor another message goes.
    expect((await wa.call(agent, 'whatsapp_edit', { number: id, chat: ANA, message: mine, text: 'preço: 13' }, hold('auto'))).isError).toBe(true)
    expect((await wa.call(agent, 'whatsapp_send', { number: id, chat: BIA, text: 'oi' }, hold('auto'))).isError).toBe(true)
    expect(last().cmds().filter((c) => c === 'edit')).toHaveLength(1)
  })
})

describe('what carries someone else\'s words, and from which conversation', () => {
  it('marks reading, listing and answering a conversation as outside, from that conversation', async () => {
    const id = await connected()
    expect(await wa.call(agent, 'whatsapp_read', { number: id, chat: ANA })).toMatchObject({ outside: true, seen: [chatKey(id, ANA)] })
    const list = await wa.call(agent, 'whatsapp_chats', {})
    expect(list.outside).toBe(true)
    expect(new Set(list.seen)).toEqual(new Set([chatKey(id, ANA), chatKey(id, BIA)]))
    expect(await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'oi' }, { file: noFile })).toMatchObject({ outside: true, seen: [chatKey(id, ANA)] })
    const msg = (await wa.call(agent, 'whatsapp_read', { number: id, chat: BIA })).text.match(/\(#(\w+)\)/)![1]!
    expect(await wa.call(agent, 'whatsapp_media', { number: id, chat: BIA, message: msg })).toMatchObject({ outside: true, seen: [chatKey(id, BIA)] })
  })

  it('marks a refusal that names a contact as outside: from its conversation, or from none when it lists several', async () => {
    const id = await connected([{ agentId: 'ag', chat: ANA, level: 'read', send: 'ask' }, { agentId: 'ag', chat: BIA, level: 'reply', send: 'auto' }])
    const readOnly = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'oi' }, { file: noFile })
    expect(readOnly).toMatchObject({ isError: true, outside: true, seen: [chatKey(id, ANA)] })
    const unknown = await wa.call(agent, 'whatsapp_read', { number: id, chat: 'Zé' })
    expect(unknown.isError).toBe(true)
    expect(unknown.text).toContain('Bia')
    expect(unknown.outside).toBe(true)
    expect(unknown.seen).toBeUndefined()
    // A refusal that names no one is the agent's own business.
    expect((await wa.call(agent, 'whatsapp_read', { number: id })).outside).toBeUndefined()
  })
})
