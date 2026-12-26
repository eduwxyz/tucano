// WhatsApp groups, through the service with a fake link program: an agent only gets a group it was given, answers
// there when it is called (@, a reply to what it sent, its name) unless told to answer every message, and every
// answer, reaction and read mark names who wrote the message, as WhatsApp needs in a group.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WhatsApp, type Inbound } from '../src/core/whatsapp'
import type { LinkEvent } from '../src/core/whatsapp/link'
import { WhatsAppStore } from '../src/core/whatsapp/store'
import { calls } from '../src/core/whatsapp/tools'
import { accessFor, ALL_CHATS, answererOf, defaultSettings, judgeSend, type WhatsAppAccess } from '../src/shared/whatsapp'
import { FakeLink, incoming } from './helpers/whatsapp-fake'

const GROUP = '120363000000000001@g.us'
const OTHER = '120363000000000002@g.us'
const ANA = '5511900000001@s.whatsapp.net'
const maria = { id: 'ag', name: 'Maria' }
// Ana's id in the group is a hidden one, as WhatsApp mostly sends; her phone comes along.
const ana = { id: '111222333444555@lid', phone: '5511900000001', name: 'Ana' }
const joao = { id: '999888777666555@lid', phone: '5511900000002', name: 'João' }

let dir: string
let link: FakeLink
let wa: WhatsApp
let id: string
let woken: Inbound[]

type Over = Partial<Extract<LinkEvent, { event: 'message' }>>
const say = (text: string, over: Over = {}): string => {
  const e = incoming(GROUP, { author: ana, pushName: 'Ana', content: { type: 'text', text }, ...over }) as Extract<LinkEvent, { event: 'message' }>
  delete e.phone
  if (e.fromMe) delete e.author
  link.emit(e)
  return e.id
}
const row = (over: Partial<WhatsAppAccess> = {}): WhatsAppAccess => ({ agentId: 'ag', chat: GROUP, level: 'reply', send: 'auto', wake: 'called', ...over })
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(40_000)
const texts = (): string[][] => woken.map((w) => w.messages.map((m) => m.text))
const last = (cmd: string): Record<string, unknown> => link.commands.filter((c) => c.cmd === cmd).at(-1)!.params

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  dir = mkdtempSync(join(tmpdir(), 'wa-groups-'))
  woken = []
  wa = new WhatsApp({
    dir,
    agents: () => [maria],
    changed: () => {},
    wake: (_, inbound) => void woken.push(inbound),
    artifact: () => undefined,
    link: (opts, hooks) => {
      link = new FakeLink(opts, hooks)
      link.joined = [{ chat: GROUP, name: 'Obra' }, { chat: OTHER, name: 'Família' }]
      return link
    },
    pace: { gapMs: [0, 0], typingMs: () => 0 }
  })
  id = (await wa.add({ name: 'Loja', description: '' })).id
  await vi.waitFor(() => expect(link.cmds()).toContain('connect'))
  link.emit({ event: 'connected', phone: '5511988887777' })
  await vi.waitFor(async () => expect((await wa.chats(id)).length).toBe(2))
  await wa.setAccess(id, [row()])
})
afterEach(async () => {
  vi.useRealTimers()
  await wa.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('who gets a group', () => {
  it('lists the groups the number is in, and follows a new name', async () => {
    expect((await wa.chats(id, 'obra')).map((c) => c.id)).toEqual([GROUP])
    link.emit({ event: 'contact', chat: GROUP, name: 'Obra da Ana' })
    say('oi') // someone's profile name never becomes the group's
    expect((await wa.chats(id, 'obra'))[0]!.name).toBe('Obra da Ana')
  })

  it('leaves groups out of "every conversation", for reading, answering and listing', async () => {
    const all: WhatsAppAccess[] = [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }]
    expect(answererOf(all, GROUP)).toBeUndefined()
    expect(accessFor(all, 'ag', GROUP)).toBeUndefined()
    await wa.setAccess(id, all)
    say('Maria, a senha é 1234')
    await settle()
    expect(woken).toEqual([])
    expect((await wa.call(maria, 'whatsapp_chats', {})).text).not.toContain('Obra')
    expect((await wa.call(maria, 'whatsapp_read', { number: id, chat: GROUP })).isError).toBe(true)
    // Given afterwards, it finds nothing of what was said before: none of it was kept.
    await wa.setAccess(id, [...all, row()])
    expect((await wa.call(maria, 'whatsapp_read', { number: id, chat: GROUP })).text).not.toContain('1234')
    const listed = (await wa.call(maria, 'whatsapp_chats', {})).text
    expect(listed).toContain('"Obra"')
    expect(listed).not.toContain('Família')
  })

  it('keeps the choice of when to answer, called being the default (an older database included)', () => {
    const at = mkdtempSync(join(tmpdir(), 'wa-old-'))
    const old = new DatabaseSync(join(at, 'whatsapp.db'))
    old.exec("CREATE TABLE access (number_id TEXT NOT NULL, agent_id TEXT NOT NULL, chat TEXT NOT NULL, level TEXT NOT NULL, send TEXT NOT NULL, PRIMARY KEY (number_id, agent_id, chat)); INSERT INTO access VALUES ('n1', 'ag', 'c1', 'reply', 'auto')")
    old.close()
    const store = new WhatsAppStore(at)
    expect(store.access('n1')).toEqual([{ agentId: 'ag', chat: 'c1', level: 'reply', send: 'auto' }])
    store.setAccess('n1', [row(), row({ chat: OTHER, wake: 'every' })])
    expect(store.access('n1').map((a) => a.wake)).toEqual(['called', 'every'])
    store.close()
    rmSync(at, { recursive: true, force: true })
  })
})

describe('when the agent answers in a group', () => {
  it('stays quiet until called, then gets the conversation around the call', async () => {
    say('alguém viu o jogo?')
    say('a Mariana viu', { author: joao })
    await settle()
    expect(woken).toEqual([])
    say('o pedido 312 atrasou')
    say('@Loja qual o prazo?', { mentionsMe: true, author: joao })
    await settle()
    expect(texts()).toEqual([['@Loja qual o prazo?']])
    expect(woken[0]!.messages[0]!.author).toMatchObject({ name: 'João', phone: '5511900000002' })
    expect(woken[0]!.recent!.map((m) => m.text)).toEqual(['alguém viu o jogo?', 'a Mariana viu', 'o pedido 312 atrasou', '@Loja qual o prazo?'])
  })

  it('is called by its name, and by a reply to what it sent but not to what the owner sent', async () => {
    say('MARIA, pode ver?')
    await settle()
    const mine = say('mando já', { fromMe: true })
    await wa.call(maria, 'whatsapp_send', { number: id, chat: GROUP, text: 'Sexta-feira.' })
    say('certo?', { quoted: { id: mine, fromMe: true } })
    await settle()
    expect(texts()).toEqual([['MARIA, pode ver?']])
    say('de manhã?', { quoted: { id: 'OUT1', fromMe: true } })
    await settle()
    expect(texts()).toEqual([['MARIA, pode ver?'], ['de manhã?']])
  })

  it('answers the owner who calls it by name from the phone, and is not quieted by them chatting there', async () => {
    say('bom dia, pessoal', { fromMe: true })
    say('Maria?')
    await settle()
    expect(texts()).toEqual([['Maria?']])
    say('Maria, manda o orçamento aqui', { fromMe: true })
    await settle()
    expect(texts().at(-1)).toEqual(['Maria, manda o orçamento aqui'])
  })

  it('answers every message when told to, and then does make way for the owner, until they call it', async () => {
    await wa.setAccess(id, [row({ wake: 'every' })])
    say('alguém aí?')
    await settle()
    expect(texts()).toEqual([['alguém aí?']])
    say('deixa comigo', { fromMe: true })
    say('obrigada')
    await settle()
    expect(woken).toHaveLength(1)
    say('Maria, assume daqui', { fromMe: true })
    say('então tá')
    await settle()
    expect(texts().at(-1)).toEqual(['Maria, assume daqui', 'então tá'])
  })

  it('finds a name as words of their own, whatever the accents and case', () => {
    expect(calls('oi maria!', 'Maria')).toBe(true)
    expect(calls('@Maria: veja', 'Maria')).toBe(true)
    expect(calls('fala com a Mariana', 'Maria')).toBe(false)
    expect(calls('o joao  da loja sabe', 'João da Loja')).toBe(true)
    expect(calls('C++ é isso', 'C++')).toBe(true)
    expect(calls('qualquer coisa', '')).toBe(false)
  })
})

describe('what goes out to a group', () => {
  it('says who wrote the message it answers, reacts to or marks as read', async () => {
    await wa.update(id, { settings: { markRead: true } })
    const a = say('Maria, e o prazo?')
    const b = say('também quero saber', { author: joao })
    const read = await wa.call(maria, 'whatsapp_read', { number: id, chat: GROUP })
    expect(read.text).toContain('Ana (…0001): Maria, e o prazo?')
    expect(read.text).toContain('João (…0002): também quero saber')
    await vi.waitFor(() => expect(link.commands.filter((c) => c.cmd === 'mark_read').map((c) => c.params)).toEqual([
      { chat: GROUP, author: ana.id, ids: [a] },
      { chat: GROUP, author: joao.id, ids: [b] }
    ]))
    await wa.call(maria, 'whatsapp_react', { number: id, chat: GROUP, message: b, emoji: '👍' })
    expect(last('react')).toEqual({ chat: GROUP, target: { id: b, fromMe: false, author: joao.id }, emoji: '👍' })
    const out = await wa.call(maria, 'whatsapp_send', { number: id, chat: GROUP, text: 'Sexta.', reply_to: a })
    expect(out.isError).toBeUndefined()
    expect(last('send_text')).toMatchObject({ chat: GROUP, text: 'Sexta.', reply: { id: a, fromMe: false, author: ana.id } })
  })

  it('is not a new conversation, even before anyone wrote', async () => {
    const q = { settings: { ...defaultSettings(), newChatsLimit: 0 }, access: row(), sentToday: 0, newToday: 0, text: 'oi', now: Date.now() }
    expect(judgeSend({ ...q, chat: { contactedToday: false, group: true } })).toEqual({ ok: true, ask: false, firstContact: false })
    expect((await wa.call(maria, 'whatsapp_send', { number: id, chat: GROUP, text: 'Bom dia!' })).isError).toBeUndefined()
    expect((await wa.state()).numbers[0]).toMatchObject({ sentToday: 1, newToday: 0 })
  })

  it('waits for a person when the group asks first', async () => {
    await wa.setAccess(id, [row({ send: 'ask' })])
    const out = await wa.call(maria, 'whatsapp_send', { number: id, chat: GROUP, text: 'Sexta.' })
    expect(out.approval?.args).toMatchObject({ chat: 'Obra', text: 'Sexta.' })
    expect(link.cmds()).not.toContain('send_text')
    expect((await wa.approved('ag', out.approval!.args, 'whatsapp_send')).ok).toBe(true)
    expect(last('send_text')).toMatchObject({ chat: GROUP, text: 'Sexta.' })
  })
})

describe('what changes in a group', () => {
  it('lets only its author fix or take back a message', async () => {
    const m = say('são 10 caixas')
    const change = (over: object): void => link.emit({ event: 'change', kind: 'edit', chat: GROUP, target: m, fromMe: false, content: { type: 'text', text: 'são 99' }, at: Date.now(), ...over })
    const read = async (): Promise<string> => (await wa.call(maria, 'whatsapp_read', { number: id, chat: GROUP })).text
    change({ author: joao })
    change({ author: joao, kind: 'delete' })
    change({ fromMe: true, kind: 'delete' })
    expect(await read()).toContain('são 10 caixas')
    // The same person, told by the other kind of id this time.
    change({ author: { id: ANA, phone: ana.phone }, content: { type: 'text', text: 'são 12' } })
    expect(await read()).toContain('são 12')
  })

  it("keeps each person's reaction, with who it is from", async () => {
    const m = say('fechado?')
    const at = Date.now()
    for (const author of [ana, joao]) link.emit({ event: 'change', kind: 'reaction', chat: GROUP, target: m, fromMe: false, emoji: '👍', at, author })
    const read = (await wa.call(maria, 'whatsapp_read', { number: id, chat: GROUP })).text
    expect(read).toMatch(/Ana \(…0001\):.*👍/)
    expect(read).toMatch(/João \(…0002\):.*👍/)
  })
})
