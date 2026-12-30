import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { L } from '../src/shared/lang'
import { WhatsAppMedia } from '../src/core/whatsapp/media'
import { WhatsApp, WHATSAPP_TOOL_NAMES, type Inbound } from '../src/core/whatsapp'
import { Arrivals } from '../src/core/whatsapp/inbound'
import { LinkError, type LinkCommands, type LinkEvent, type LinkHooks, type LinkOptions } from '../src/core/whatsapp/link'
import { PACE, type Link } from '../src/core/whatsapp/qr'
import { shortId, WhatsAppStore } from '../src/core/whatsapp/store'
import { lineOf, listOf, pollOf } from '../src/core/whatsapp/tools'
import { contactPatchOf, describe as describeContent, keep, quotedOf } from '../src/core/whatsapp/wire'
import {
  accessFor,
  ALL_CHATS,
  answererOf,
  clampSettings,
  cleanAccess,
  dayStart,
  defaultSettings,
  judgeSend,
  LIMITS,
  MAX_TEXT,
  MEDIA_IN_MAX,
  oneAnswerer,
  phoneDigits,
  replyHolder,
  type SendQuestion,
  type WhatsAppAccess
} from '../src/shared/whatsapp'
import { keptAt, longAt } from './helpers/cuts'

const NOW = 1_800_000_000_000
const reply: WhatsAppAccess = { agentId: 'a1', chat: 'c1', level: 'reply', send: 'auto' }

// A question every rule says yes to, which each test bends one way.
const question = (over: Partial<SendQuestion> = {}): SendQuestion => ({
  settings: defaultSettings(),
  access: reply,
  sentToday: 0,
  newToday: 0,
  text: 'Oi!',
  chat: { inboundAt: NOW - 60_000, contactedToday: false },
  now: NOW,
  ...over
})

describe('judgeSend', () => {
  it('lets an answer to someone who wrote go alone when the conversation says so', () => {
    expect(judgeSend(question())).toEqual({ ok: true, ask: false, firstContact: false })
  })

  it('asks first when the conversation is set to ask', () => {
    expect(judgeSend(question({ access: { ...reply, send: 'ask' } }))).toEqual({ ok: true, ask: true, firstContact: false })
  })

  it('refuses without access, and with read-only access', () => {
    expect(judgeSend(question({ access: undefined }))).toEqual({ ok: false, why: 'no_access' })
    expect(judgeSend(question({ access: { ...reply, level: 'read' } }))).toEqual({ ok: false, why: 'read_only' })
  })

  it('refuses an empty message and one that is too long', () => {
    expect(judgeSend(question({ text: '   ' }))).toEqual({ ok: false, why: 'empty' })
    expect(judgeSend(question({ text: 'x'.repeat(MAX_TEXT + 1) }))).toEqual({ ok: false, why: 'too_long' })
    expect(judgeSend(question({ text: 'x'.repeat(MAX_TEXT) })).ok).toBe(true)
  })

  it('stops at the day limit', () => {
    const settings = { ...defaultSettings(), dailyLimit: 5 }
    expect(judgeSend(question({ settings, sentToday: 4 })).ok).toBe(true)
    expect(judgeSend(question({ settings, sentToday: 5 }))).toEqual({ ok: false, why: 'daily_limit' })
  })

  it('follows the conversation\'s rule for someone who never wrote, and limits how many new conversations a day', () => {
    const first = question({ chat: { contactedToday: false } })
    // "Sends on its own" means on its own, a first contact included; "asks me first" still asks.
    expect(judgeSend(first)).toEqual({ ok: true, ask: false, firstContact: true })
    expect(judgeSend({ ...first, access: { ...reply, send: 'ask' } })).toEqual({ ok: true, ask: true, firstContact: true })
    // On the official API, the template that opens a conversation still asks.
    expect(judgeSend({ ...first, cloud: { template: true } })).toEqual({ ok: true, ask: true, firstContact: true })
    expect(judgeSend({ ...first, newToday: defaultSettings().newChatsLimit })).toEqual({ ok: false, why: 'new_chats_limit' })
    // A conversation already started today does not count as a new one again.
    expect(judgeSend({ ...first, newToday: defaultSettings().newChatsLimit, chat: { contactedToday: true } }).ok).toBe(true)
  })

  it('leaves a conversation a person took over (answered from the phone) to a person', () => {
    expect(judgeSend(question({ chat: { inboundAt: NOW - 1000, pausedUntil: NOW + 60_000, contactedToday: false } }))).toEqual({ ok: true, ask: true, firstContact: false })
    expect(judgeSend(question({ chat: { inboundAt: NOW - 1000, pausedUntil: NOW - 1, contactedToday: false } }))).toEqual({ ok: true, ask: false, firstContact: false })
  })
})

describe('settings and access', () => {
  it('brings any number inside what is allowed', () => {
    const s = clampSettings({ dailyLimit: 99_999, newChatsLimit: 500, pauseOnHumanMin: -4 })
    expect(s.dailyLimit).toBe(LIMITS.dailyMax)
    expect(s.newChatsLimit).toBe(LIMITS.newChatsMax)
    expect(s.pauseOnHumanMin).toBe(0)
  })

  it('falls back to the defaults for what is missing or not a number', () => {
    expect(clampSettings(undefined)).toEqual(defaultSettings())
    expect(clampSettings({ dailyLimit: Number.NaN, inbound: 'nonsense' as never }).dailyLimit).toBe(LIMITS.daily)
  })

  it('never lets new conversations exceed the day limit', () => {
    expect(clampSettings({ dailyLimit: 3, newChatsLimit: 20 }).newChatsLimit).toBe(3)
  })

  it('uses the conversation row first, then the "every conversation" row', () => {
    const rows: WhatsAppAccess[] = [
      { agentId: 'a1', chat: ALL_CHATS, level: 'read', send: 'ask' },
      { agentId: 'a1', chat: 'c1', level: 'reply', send: 'auto' },
      { agentId: 'a2', chat: 'c1', level: 'read', send: 'ask' }
    ]
    expect(accessFor(rows, 'a1', 'c1')?.level).toBe('reply')
    expect(accessFor(rows, 'a1', 'c9')?.level).toBe('read')
    expect(accessFor(rows, 'a2', 'c9')).toBeUndefined()
    expect(accessFor(rows, 'a3', 'c1')).toBeUndefined()
  })

  it('keeps only rows of agents that exist, once each, with known values', () => {
    const rows = [
      { agentId: 'a1', chat: 'c1', level: 'reply', send: 'auto' },
      { agentId: 'a1', chat: 'c1', level: 'read', send: 'ask' },
      { agentId: 'gone', chat: 'c1', level: 'reply', send: 'auto' },
      { agentId: 'a1', chat: '', level: 'reply', send: 'auto' },
      { agentId: 'a1', chat: 'c2', level: 'read', send: 'auto' },
      { agentId: 'a1', chat: 'c3', level: 'weird', send: 'weird' },
      { agentId: 'a1', chat: '120363000000000001@g.us', level: 'reply', send: 'auto' }, // a group: the agent answers when called unless told otherwise
      { agentId: 'a1', chat: '120363000000000002@g.us', level: 'reply', send: 'ask', wake: 'every' },
      { agentId: 'a1', chat: 'c4', level: 'reply', send: 'ask', wake: 'every' }, // "wake" only means something in a group
      null
    ] as unknown as WhatsAppAccess[]
    expect(cleanAccess(rows, new Set(['a1']))).toEqual([
      { agentId: 'a1', chat: 'c1', level: 'reply', send: 'auto' },
      { agentId: 'a1', chat: 'c2', level: 'read', send: 'ask' }, // "send" only means something when answering
      { agentId: 'a1', chat: 'c3', level: 'read', send: 'ask' },
      { agentId: 'a1', chat: '120363000000000001@g.us', level: 'reply', send: 'auto', wake: 'called' },
      { agentId: 'a1', chat: '120363000000000002@g.us', level: 'reply', send: 'ask', wake: 'every' },
      { agentId: 'a1', chat: 'c4', level: 'reply', send: 'ask' }
    ])
  })

  it('keeps "mark as read" a yes or a no, off unless asked', () => {
    expect(defaultSettings()).toMatchObject({ markRead: false })
    expect(clampSettings({ markRead: true }).markRead).toBe(true)
    expect(clampSettings({ markRead: 'yes' as never }).markRead).toBe(false)
  })

  it('reads a phone number from how people write it', () => {
    expect(phoneDigits('+55 (11) 90000-0142')).toBe('5511900000142')
    expect(phoneDigits('123')).toBeUndefined()
    expect(phoneDigits('abc')).toBeUndefined()
  })
})

describe('store', () => {
  let dir: string
  let store: WhatsAppStore
  const T = NOW
  const num = (id: string) => ({ id, name: `Número ${id}`, description: '', kind: 'qr' as const, settings: defaultSettings(), createdAt: 1 })
  const msg = (chat: string, id: string, at: number, agentId?: string) => ({ id, chat, fromMe: !!agentId, text: `m ${id}`, at, ...(agentId ? { agentId } : {}) })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wa-store-'))
    store = new WhatsAppStore(dir)
    store.addNumber(num('n1'))
  })
  afterEach(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('counts what agents sent today, the new conversations among them, and who was already written to', () => {
    store.upsertChat('n1', { id: 'ana', name: 'Ana', inboundAt: T - 5_000 })
    store.upsertChat('n1', { id: 'bia', name: 'Bia' })
    store.upsertChat('n1', { id: 'caio', name: 'Caio' })
    store.addMessage('n1', msg('ana', 'a1', T - 5_000)) // theirs, not an agent's
    store.addMessage('n1', msg('ana', 'a2', T, 'ag'))
    store.addMessage('n1', { ...msg('bia', 'b1', T, 'ag'), first: true }) // the first message to Bia: a new conversation
    store.addMessage('n1', msg('bia', 'b2', T + 1, 'ag'))
    store.addMessage('n1', msg('caio', 'c1', T - 2 * 86_400_000, 'ag')) // two days ago
    const since = T - 1_000
    expect(store.sentToday('n1', since)).toBe(3)
    expect(store.newToday('n1', since)).toBe(1) // Bia; Ana had written first, Caio was yesterday
    expect(store.contactedToday('n1', 'bia', since)).toBe(true)
    expect(store.contactedToday('n1', 'caio', since)).toBe(false)
    expect(store.sentToday('n1', T + 2)).toBe(0)
  })

  it('counts a day from this computer\'s midnight', () => {
    const start = dayStart(T)
    store.upsertChat('n1', { id: 'x' })
    store.addMessage('n1', msg('x', 'm1', start - 1, 'ag'))
    store.addMessage('n1', msg('x', 'm2', start, 'ag'))
    expect(store.sentToday('n1', start)).toBe(1)
  })

  it('keeps a message once, even when it arrives twice', () => {
    expect(store.addMessage('n1', msg('ana', 'm1', T))).toBe(true)
    expect(store.addMessage('n1', msg('ana', 'm1', T))).toBe(false)
    expect(store.messages('n1', 'ana', 10)).toHaveLength(1)
  })

  it('returns the latest messages, oldest first', () => {
    for (let i = 0; i < 5; i++) store.addMessage('n1', msg('ana', `m${i}`, T + i))
    expect(store.messages('n1', 'ana', 3).map((m) => m.id)).toEqual(['m2', 'm3', 'm4'])
  })

  it('merges what is known about a conversation: a name is never lost and times only move forward', () => {
    store.upsertChat('n1', { id: 'ana', name: 'Ana Souza', lastAt: T, inboundAt: T })
    store.upsertChat('n1', { id: 'ana', lastAt: T - 100, softName: '~ana' })
    expect(store.chat('n1', 'ana')).toMatchObject({ name: 'Ana Souza', lastAt: T, inboundAt: T })
    store.upsertChat('n1', { id: 'novo', softName: 'Fulano', phone: '5511900000001' })
    expect(store.chat('n1', 'novo')?.name).toBe('Fulano')
    expect(store.chat('n1', 'sem-nome' )).toBeUndefined()
    store.upsertChat('n1', { id: 'sem-nome', phone: '5511900000002' })
    expect(store.chat('n1', 'sem-nome')?.name).toBe('5511900000002') // the phone stands in for a missing name
  })

  it('knows which conversations an agent may read', () => {
    store.setAccess('n1', [{ agentId: 'ag', chat: 'ana', level: 'read', send: 'ask' }])
    expect(store.readable('n1', 'ana')).toBe(true)
    expect(store.readable('n1', 'bia')).toBe(false)
    store.setAccess('n1', [{ agentId: 'ag', chat: ALL_CHATS, level: 'read', send: 'ask' }])
    expect(store.readable('n1', 'bia')).toBe(true)
    expect(store.hasAgent('ag')).toBe(true)
    store.dropAgent('ag')
    expect(store.hasAgent('ag')).toBe(false)
    expect(store.readable('n1', 'bia')).toBe(false)
  })

  it('deletes everything of a number with it, and nothing of the others', () => {
    store.addNumber(num('n2'))
    for (const id of ['n1', 'n2']) {
      store.upsertChat(id, { id: 'ana', name: 'Ana' })
      store.setAccess(id, [{ agentId: 'ag', chat: 'ana', level: 'reply', send: 'ask' }])
      store.addMessage(id, msg('ana', 'm1', T, 'ag'))
    }
    store.removeNumber('n1')
    expect(store.number('n1')).toBeUndefined()
    expect(store.chats('n1')).toEqual([])
    expect(store.access('n1')).toEqual([])
    expect(store.messages('n1', 'ana', 10)).toEqual([])
    expect(store.number('n2')).toBeDefined()
    expect(store.chats('n2')).toHaveLength(1)
    expect(store.sentToday('n2', 0)).toBe(1)
  })

  it('drops messages older than 90 days when it opens again', () => {
    store.addMessage('n1', msg('ana', 'old', Date.now() - 91 * 86_400_000))
    store.addMessage('n1', msg('ana', 'new', Date.now() - 1_000))
    store.close()
    store = new WhatsAppStore(dir)
    expect(store.messages('n1', 'ana', 10).map((m) => m.id)).toEqual(['new'])
  })

  it('reads a number\'s settings back inside the limits even if the row was edited by hand', () => {
    store.updateNumber('n1', { settings: { ...defaultSettings(), dailyLimit: 5 } })
    expect(store.number('n1')?.settings.dailyLimit).toBe(5)
  })
})

describe('WhatsApp service: bad input is a sentence, never a crash', () => {
  let dir: string
  let wa: WhatsApp
  let changes: number

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wa-service-'))
    changes = 0
    wa = new WhatsApp({ dir, agents: () => [{ id: 'ag', name: 'Vendas' }], changed: () => void changes++, wake: () => {}, artifact: () => undefined })
  })
  afterEach(() => {
    wa.stop()
    rmSync(dir, { recursive: true, force: true })
  })

  it('refuses a number without a name, and a name too long', async () => {
    await expect(wa.add({ name: '  ', description: '' })).rejects.toThrow('Escreva o nome')
    await expect(wa.add({ name: 'x'.repeat(200), description: '' })).rejects.toThrow('passa de')
    await expect(wa.add(undefined as never)).rejects.toThrow()
    expect(await wa.state()).toEqual({ numbers: [] })
  })

  it('answers every call about a number that does not exist with the same sentence', async () => {
    const gone = 'não existe mais'
    await expect(wa.update('nope', { name: 'x' })).rejects.toThrow(gone)
    await expect(wa.remove('nope')).rejects.toThrow(gone)
    await expect(wa.connect('nope')).rejects.toThrow(gone)
    await expect(wa.disconnect('nope')).rejects.toThrow(gone)
    await expect(wa.chats('nope')).rejects.toThrow(gone)
    await expect(wa.setAccess('nope', [])).rejects.toThrow(gone)
    await expect(wa.history('nope', 'x')).rejects.toThrow(gone)
    await expect(wa.update(undefined as never, {})).rejects.toThrow(gone)
  })

  it('tells an agent with no number that nothing is open to it, and refuses the rest in words', async () => {
    const agent = { id: 'ag', name: 'Vendas' }
    expect(wa.has('ag')).toBe(false)
    const none = await wa.call(agent, 'whatsapp_chats', {})
    expect(none.isError).toBeUndefined()
    expect(none.text).toContain('Nenhum número')
    const read = await wa.call(agent, 'whatsapp_read', { number: 'x', chat: 'y' })
    expect(read).toMatchObject({ isError: true })
    const send = await wa.call(agent, 'whatsapp_send', { number: 'x', chat: 'y', text: 'oi' })
    expect(send).toMatchObject({ isError: true })
    expect(send.approval).toBeUndefined()
    expect((await wa.call(agent, 'whatsapp_send', undefined as never)).isError).toBe(true)
    expect((await wa.approved('ag', { number_id: 'nope', chat_id: 'x', text: 'oi' })).ok).toBe(false)
  })

  it('answers the new tools and approvals with a sentence when nothing is open to the agent', async () => {
    const agent = { id: 'ag', name: 'Vendas' }
    const asks: [string, Record<string, unknown>][] = [
      ['whatsapp_media', { number: 'x', chat: 'y', message: 'ABC123' }],
      ['whatsapp_react', { number: 'x', chat: 'y', message: 'ABC123', emoji: '👍' }],
      ['whatsapp_edit', { number: 'x', chat: 'y', message: 'ABC123' }],
      ['whatsapp_send', { number: 'x', chat: 'y', file: { not: 'a name' } }],
      ['whatsapp_media', 'not an object' as never]
    ]
    for (const [name, args] of asks) {
      const out = await wa.call(agent, name, args, { file: () => undefined })
      expect(out, name).toMatchObject({ isError: true })
      expect(out.approval, name).toBeUndefined()
    }
    expect((await wa.call(agent, 'whatsapp_group', { number: 'x' })).isError).toBe(true) // groups are out: no such tool
    for (const tool of ['whatsapp_edit', 'whatsapp_send']) expect((await wa.approved('ag', { number_id: 'nope' }, tool)).ok, tool).toBe(false)
    expect(wa.what({ chat: 'Ana', number: 'Loja', file: { id: 'f', name: 'tabela.pdf' } })).toContain('tabela.pdf')
    expect(wa.what({ chat: 'Ana', number: 'Loja', poll: { question: 'Que dia?', options: ['a', 'b'] } })).toContain('Que dia?')
    expect(wa.what({ chat: 'Ana', number: 'Loja', text: 'até amanhã' }, 'whatsapp_edit')).toContain('até amanhã')
    // A long one is cut with no half of an emoji.
    for (const [i, text] of longAt(80).entries()) {
      expect(wa.what({ chat: 'Ana', number: 'Loja', text }, 'whatsapp_send')).toContain(`${keptAt(80)[i]}…`)
    }
  })
})

describe('short ids and what happens to a message that is kept', () => {
  let dir: string
  let store: WhatsAppStore
  const T = NOW
  const base = { fromMe: false, at: T }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wa-ids-'))
    store = new WhatsAppStore(dir)
    store.addNumber({ id: 'n1', name: 'Loja', description: '', kind: 'qr', settings: defaultSettings(), createdAt: 1 })
  })
  afterEach(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('shows the last six characters in upper case', () => {
    expect(shortId('3EB0a1b2c3d4e5f6')).toBe('D4E5F6')
    expect(shortId('ab')).toBe('AB')
  })

  it('finds a message by its full id or by a short one, and by nothing that is unknown or ambiguous', () => {
    store.addMessage('n1', { ...base, id: 'wamid.AAAA111111', chat: 'ana', text: 'um' })
    store.addMessage('n1', { ...base, id: 'wamid.BBBB222222', chat: 'ana', text: 'dois' })
    store.addMessage('n1', { ...base, id: 'x-ZZZ999', chat: 'ana', text: 'três' })
    store.addMessage('n1', { ...base, id: 'y-ZZZ999', chat: 'ana', text: 'quatro' })
    store.addMessage('n1', { ...base, id: 'wamid.AAAA111111', chat: 'bia', text: 'de outra conversa' })
    expect(store.message('n1', 'ana', 'wamid.BBBB222222')?.text).toBe('dois')
    expect(store.message('n1', 'ana', shortId('wamid.BBBB222222'))?.text).toBe('dois')
    expect(['#' + shortId('wamid.BBBB222222'), '(#' + shortId('wamid.BBBB222222') + ')'].map((k) => store.message('n1', 'ana', k)?.text)).toEqual(['dois', 'dois']) // as the list shows it, or as an agent copies it
    expect(store.message('n1', 'ana', ' b222222 ')?.text).toBe('dois') // any case, spaces ignored
    expect(store.message('n1', 'ana', 'wamid.aaaa')?.text).toBe('um') // a unique start is enough
    expect(store.message('n1', 'bia', 'wamid.AAAA111111')?.text).toBe('de outra conversa')
    expect(store.message('n1', 'ana', 'ZZZ999')).toBeUndefined() // two messages end the same way
    expect(store.message('n1', 'ana', 'AB')).toBeUndefined() // too short to mean one
    expect(store.message('n1', 'ana', 'NOPE0000')).toBeUndefined()
    expect([store.message('n1', 'ana', ''), store.message('n1', 'ana', 'x'.repeat(500))]).toEqual([undefined, undefined])
    expect(store.message('n1', 'ana', '100%_%')).toBeUndefined() // a pattern is only text
  })

  it('gives back a message\'s file and what it answers', () => {
    store.addMessage('n1', { ...base, id: 'f1', chat: 'ana', text: '[imagem] foto', media: 'image', mime: 'image/jpeg', size: 10, file: 'n1/f1.jpg', fileName: 'foto.jpg', quoted: { id: 'q0', text: 'antes' } })
    expect(store.message('n1', 'ana', 'f1')).toMatchObject({ media: 'image', mime: 'image/jpeg', size: 10, file: 'n1/f1.jpg', quoted: { id: 'q0', text: 'antes' } })
    expect(store.messages('n1', 'ana', 5)[0]).toMatchObject({ media: 'image', fileName: 'foto.jpg', quoted: { id: 'q0' } })
  })

  it('marks an edit, and takes a message back keeping its marker but not its words or file', () => {
    store.addMessage('n1', { ...base, id: 'm1', chat: 'ana', text: '[imagem] foto', media: 'image', file: 'n1/m1.jpg' })
    expect([store.setText('n1', 'ana', 'm1', 'nova legenda', true), store.setText('n1', 'ana', 'nope', 'x', true)]).toEqual([true, false])
    expect(store.messages('n1', 'ana', 5)[0]).toMatchObject({ text: 'nova legenda', edited: true })
    expect(store.setDeleted('n1', 'ana', 'nope')).toEqual({ found: false })
    expect(store.setDeleted('n1', 'ana', 'm1')).toEqual({ found: true, file: 'n1/m1.jpg' })
    expect(store.message('n1', 'ana', 'm1')).toMatchObject({ deleted: true, text: '' })
    expect(store.message('n1', 'ana', 'm1')?.file).toBeUndefined()
    expect(store.setFile('n1', 'ana', 'm1', 'n1/late.jpg', 5)).toBe(false) // the file that came too late is not attached
  })

  it('attaches a file that arrives after its message', () => {
    store.addMessage('n1', { ...base, id: 'm2', chat: 'ana', text: '[documento]', media: 'document' })
    expect(store.setFile('n1', 'ana', 'm2', 'n1/m2.pdf', 321)).toBe(true)
    expect(store.message('n1', 'ana', 'm2')).toMatchObject({ file: 'n1/m2.pdf', size: 321 })
  })

  it('keeps the oldest message seen as the place to ask earlier ones from, and only moves it back', () => {
    expect(store.anchor('n1', 'ana')).toBeUndefined()
    store.setAnchor('n1', 'ana', { id: 'm5', fromMe: false, at: T })
    store.setAnchor('n1', 'ana', { id: 'm9', fromMe: true, at: T + 5 }) // newer: ignored
    expect(store.anchor('n1', 'ana')).toEqual({ id: 'm5', fromMe: false, at: T })
    store.setAnchor('n1', 'ana', { id: 'm1', fromMe: false, at: T - 50 })
    expect(store.anchor('n1', 'ana')).toEqual({ id: 'm1', fromMe: false, at: T - 50 })
    store.upsertChat('n1', { id: 'ana', name: 'Ana', lastAt: T })
    expect(store.anchor('n1', 'ana')?.id).toBe('m1') // updating the conversation keeps it
  })

  it('counts the day\'s reactions apart from messages', () => {
    const since = dayStart(T)
    store.addEvent('n1', 'reaction', since + 1)
    store.addEvent('n1', 'reaction', since + 2)
    store.addEvent('n1', 'reaction', since - 1) // yesterday
    expect(store.reactionsToday('n1', since)).toBe(2)
    expect(store.sentToday('n1', since)).toBe(0)
  })

  it('hands back the files of what it deletes with a number, and of what it prunes', () => {
    store.addNumber({ id: 'n2', name: 'Outro', description: '', kind: 'qr', settings: defaultSettings(), createdAt: 2 })
    store.addMessage('n1', { ...base, id: 'a', chat: 'ana', text: 'x', file: 'n1/a.jpg', media: 'image' })
    store.addMessage('n1', { ...base, id: 'b', chat: 'ana', text: 'y' })
    store.addMessage('n2', { ...base, id: 'c', chat: 'ana', text: 'z', file: 'n2/c.jpg', media: 'image' })
    store.addMessage('n2', { ...base, id: 'old', chat: 'ana', text: 'z', file: 'n2/old.jpg', media: 'image', at: T - 100 * 86_400_000 })
    expect(store.prune(T)).toEqual(['n2/old.jpg'])
    expect(store.removeNumber('n1')).toEqual(['n1/a.jpg'])
    expect(store.messages('n2', 'ana', 5).map((m) => m.id)).toEqual(['c'])
  })
})

describe('wire: what the link program says, read into what is kept', () => {
  it('labels what has no words, keeps a caption, and never a path for a name', () => {
    expect(describeContent({ type: 'text', text: 'oi' })).toBe('oi')
    expect(describeContent({ type: 'text', text: '   ' })).toBeUndefined()
    expect(describeContent({ type: 'image', text: 'foto', media: { kind: 'image', mime: 'image/png', ref: 'r' } })).toBe(`${L('core.whatsapp.wire.image')} foto`)
    expect(describeContent({ type: 'audio', media: { kind: 'audio', mime: 'audio/ogg', voice: true } })).toBe(L('core.whatsapp.wire.audio'))
    expect(describeContent({ type: 'document', media: { kind: 'document', mime: 'application/pdf', fileName: '../../etc/passwd' } })).toBe(`${L('core.whatsapp.wire.document')} passwd`)
    expect(describeContent({ type: 'poll', poll: { name: 'Que dia?', options: ['Seg', 'Ter'], selectableCount: 1 } })).toBe(`${L('core.whatsapp.wire.poll')} Que dia? — Seg / Ter`)
    expect(describeContent(undefined)).toBeUndefined()
  })

  it('reads the message that one answers', () => {
    expect(quotedOf({ id: 'Q1', content: { type: 'text', text: 'vamos?' } })).toEqual({ id: 'Q1', text: 'vamos?' })
    expect(quotedOf({ id: 'Q2' })).toEqual({ id: 'Q2', text: '' })
    expect(quotedOf(undefined)).toBeUndefined()
  })

  it('keeps the name saved on the phone over the one a person chose, and a phone only from a phone id', () => {
    expect(contactPatchOf({ chat: '5511900000001@s.whatsapp.net', name: 'Ana Souza', pushName: 'Aninha', lastAt: 5 })).toEqual({ id: '5511900000001@s.whatsapp.net', name: 'Ana Souza', softName: 'Aninha', phone: '5511900000001', lastAt: 5 })
    expect(contactPatchOf({ chat: '123456@lid', pushName: 'Bia' })).toEqual({ id: '123456@lid', softName: 'Bia' })
    expect(contactPatchOf({ chat: '5511900000002@s.whatsapp.net', businessName: 'Loja X' })).toMatchObject({ name: 'Loja X' })
  })
})

describe('what agents write and read', () => {
  it('reads a poll, and says what is wrong with one that is not', () => {
    expect(pollOf(undefined)).toBeUndefined()
    expect(pollOf({ question: ' Que dia? ', options: ['Seg', ' Ter ', ''], multiple: true })).toEqual({ question: 'Que dia?', options: ['Seg', 'Ter'], multiple: true })
    expect(pollOf({ question: 'Que dia?', options: 'Seg, Ter' })).toEqual({ question: 'Que dia?', options: ['Seg', 'Ter'], multiple: false })
    expect(() => pollOf({ question: 'Que dia?', options: ['Só uma'] })).toThrow('2 a')
    expect(() => pollOf({ question: 'Que dia?', options: ['Seg', 'seg'] })).toThrow('diferentes')
    expect(() => pollOf({ question: 'Que dia?', options: Array.from({ length: 13 }, (_, i) => `o${i}`) })).toThrow('2 a')
    expect(() => pollOf({ question: '', options: ['a', 'b'] })).toThrow('question')
    expect(() => pollOf({ question: 'x'.repeat(256), options: ['a', 'b'] })).toThrow('255')
    expect(() => pollOf('uma enquete')).toThrow('question')
  })

  it('reads a list given as an array or as a text with commas, and nothing else', () => {
    expect(listOf(['a', ' b ', 3, null, ''])).toEqual(['a', 'b', '3'])
    expect(listOf('a, b,,c')).toEqual(['a', 'b', 'c'])
    expect(listOf(42)).toEqual([])
    expect(listOf(undefined)).toEqual([])
    expect(listOf(['a', 'b', 'c'], 2)).toEqual(['a', 'b'])
  })

  it('shows a message with its short id, what it answers and its marks', () => {
    const m = { id: 'wamid.XY3EB0A1', chat: 'c', fromMe: false, text: '[imagem] nota fiscal', at: NOW, quoted: { id: 'q', text: 'manda a nota?' } }
    const line = lineOf(m, 'Marina', '14/11 09:32')
    expect(line).toContain('[14/11 09:32] (#3EB0A1) Marina: [imagem] nota fiscal')
    expect(line).toContain('↪')
    expect(line).toContain('"manda a nota?"')
    expect(lineOf({ ...m, quoted: undefined, edited: true }, 'Marina', 'x')).toContain('editada')
    expect(lineOf({ ...m, quoted: undefined, deleted: true, text: '' }, 'Marina', 'x')).toContain('apagada')
    expect(lineOf({ ...m, quoted: { id: 'q', text: '' } }, 'Marina', 'x')).toContain('mais antiga')
    const reaction = lineOf({ ...m, id: 'rx:q:Marina:1', text: '[reagiu 👍 a "nota"]', quoted: { id: 'q', text: 'nota' } }, 'Marina', 'x')
    expect(reaction).toBe('[x] Marina: [reagiu 👍 a "nota"]') // a reaction has no id of its own and no quote line
    expect(lineOf({ ...m, fromMe: true, agentId: 'ag' }, 'Marina', 'x')).toContain('Agente')
  })
})

describe('media: the room one number gets', () => {
  it('drops the oldest files once a number passes its limit, and keeps the newest', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-media-'))
    try {
      const media = new WhatsAppMedia(dir, 1000)
      const rels: string[] = []
      for (let i = 0; i < 4; i++) {
        const rel = await media.save('n1', `m${i}`, Buffer.alloc(300, i), 'image/png')
        if (i < 3) utimesSync(join(dir, 'whatsapp-media', rel), 1_000 + i, 1_000 + i) // an older file each: the last keeps "now"
        rels.push(rel)
      }
      // 1200 bytes passed 1000: the oldest went until a fifth of the room was free (600 left).
      expect(readdirSync(join(dir, 'whatsapp-media', 'n1')).sort()).toEqual(['m2.png', 'm3.png'])
      expect((await media.read(rels[3]!)).length).toBe(300)
      await expect(media.read(rels[0]!)).rejects.toThrow()
      await media.save('n2', 'x', Buffer.alloc(900), 'image/png') // another number has its own room
      expect(readdirSync(join(dir, 'whatsapp-media', 'n1')).length).toBe(2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the tools agents get', () => {
  it('are exactly six, named in English, and ask only for arguments they describe', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-tools-'))
    const wa = new WhatsApp({ dir, agents: () => [], changed: () => {}, wake: () => {}, artifact: () => undefined })
    try {
      const defs = wa.tools()
      const names = ['whatsapp_chats', 'whatsapp_read', 'whatsapp_send', 'whatsapp_media', 'whatsapp_react', 'whatsapp_edit']
      expect(defs.map((t) => t.name)).toEqual(names)
      expect([...WHATSAPP_TOOL_NAMES]).toEqual(names)
      for (const t of defs) {
        const schema = t.inputSchema as { properties: Record<string, unknown>; required?: string[] }
        for (const r of schema.required ?? []) expect(Object.keys(schema.properties), `${t.name}.${r}`).toContain(r)
      }
      const send = defs.find((t) => t.name === 'whatsapp_send')!.inputSchema as { properties: Record<string, unknown> }
      expect(Object.keys(send.properties)).toEqual(['number', 'chat', 'phone', 'text', 'reply_to', 'file', 'poll', 'template'])
    } finally {
      wa.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('groups nobody was given', () => {
  const GROUP = '120363000000000001@g.us'
  const CONTACT = '5511900000001@s.whatsapp.net'
  let dir: string
  let store: WhatsAppStore
  let woken: Inbound[]
  let arrivals: Arrivals

  beforeEach(() => {
    vi.useFakeTimers()
    dir = mkdtempSync(join(tmpdir(), 'wa-groups-'))
    store = new WhatsAppStore(dir)
    store.addNumber({ id: 'n1', name: 'Loja', description: '', kind: 'qr', settings: defaultSettings(), createdAt: 1 })
    // The agent answers every conversation of the number, which never covers a group.
    store.setAccess('n1', [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }])
    woken = []
    const runtime = { view: { status: 'connected' as const }, paused: new Map<string, number>(), tail: Promise.resolve() }
    arrivals = new Arrivals({
      store: () => store,
      rt: () => runtime,
      live: () => true,
      agents: () => [{ id: 'ag', name: 'Vendas' }],
      media: new WhatsAppMedia(dir),
      withPause: (_, c) => c,
      wake: (_, inbound) => void woken.push(inbound),
      changed: () => {},
      fail: (e) => {
        throw e
      }
    })
  })
  afterEach(() => {
    arrivals.clear()
    vi.useRealTimers()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('are never opened by "every conversation": nothing said there is stored and no agent wakes', () => {
    const base = { fromMe: false, ours: false, text: 'oi Vendas', at: Date.now(), live: true }
    arrivals.message('n1', { ...base, id: 'g1', chat: GROUP, author: { id: CONTACT, name: 'Ana' }, mentionsMe: true })
    arrivals.change('n1', { chat: GROUP, target: 'g1', kind: 'reaction', emoji: '👍', fromMe: false, at: Date.now() })
    arrivals.message('n1', { ...base, id: 'c1', chat: CONTACT, chatName: 'Ana' })
    vi.advanceTimersByTime(60_000)
    expect(store.messages('n1', GROUP, 10)).toEqual([])
    expect(store.messages('n1', CONTACT, 10).map((m) => m.id)).toEqual(['c1'])
    expect(woken.map((w) => w.chat.id)).toEqual([CONTACT])
  })

  it('keep only their name, for the person to pick them by', () => {
    expect(keep(GROUP)).toBe(true)
    expect(keep('status@broadcast')).toBe(false)
    expect(keep(CONTACT)).toBe(true)
    expect(contactPatchOf({ chat: GROUP, name: 'Família', pushName: 'Ana', phone: '5511900000001' })).toEqual({ id: GROUP, name: 'Família' })
    expect(contactPatchOf({ chat: CONTACT, name: 'Ana' })).toMatchObject({ id: CONTACT, name: 'Ana', phone: '5511900000001' })
  })
})

describe('one agent answers a conversation', () => {
  const row = (agentId: string, chat: string, level: 'read' | 'reply' = 'reply'): WhatsAppAccess => ({ agentId, chat, level, send: level === 'reply' ? 'auto' : 'ask' })

  it('lets a conversation given to an agent beat another agent that answers every conversation', () => {
    const rows = [row('a1', ALL_CHATS), row('a2', 'c1'), row('a3', 'c1', 'read')]
    expect(answererOf(rows, 'c1')).toBe('a2')
    expect(answererOf(rows, 'c2')).toBe('a1')
    // The one that answers everything only reads where someone else answers.
    expect(accessFor(rows, 'a1', 'c1')).toEqual({ agentId: 'a1', chat: ALL_CHATS, level: 'read', send: 'ask' })
    expect(accessFor(rows, 'a1', 'c2')?.level).toBe('reply')
    expect(accessFor(rows, 'a2', 'c1')?.level).toBe('reply')
    expect(accessFor(rows, 'a3', 'c1')?.level).toBe('read')
    expect(replyHolder(rows, 'a3', 'c1')).toBe('a2')
    expect(replyHolder(rows, 'a3', 'c2')).toBeUndefined() // answering every conversation doesn't hold one given to someone else
    expect(replyHolder(rows, 'a3', ALL_CHATS)).toBe('a1')
  })

  it('leaves a conversation unanswered when the one that answers everything only reads it', () => {
    const rows = [row('a1', ALL_CHATS), row('a1', 'c1', 'read')]
    expect(answererOf(rows, 'c1')).toBeUndefined()
    expect(answererOf(rows, 'c2')).toBe('a1')
  })

  it('makes a second answer in the same conversation, or in every conversation, read only', () => {
    const asked = [row('a1', 'c1'), row('a2', 'c1'), row('a1', ALL_CHATS), row('a2', ALL_CHATS), row('a3', 'c1', 'read')]
    const { rows, clashes } = oneAnswerer(asked)
    expect(rows.filter((r) => r.level === 'reply').map((r) => `${r.agentId} ${r.chat}`)).toEqual(['a1 c1', `a1 ${ALL_CHATS}`])
    expect(rows.find((r) => r.agentId === 'a2' && r.chat === 'c1')).toEqual({ agentId: 'a2', chat: 'c1', level: 'read', send: 'ask' })
    expect(clashes).toEqual([
      { chat: 'c1', agentId: 'a2', holder: 'a1' },
      { chat: ALL_CHATS, agentId: 'a2', holder: 'a1' }
    ])
  })

  it('keeps the agent that already answered over one asked for now, wherever it is in the list', () => {
    const { rows, clashes } = oneAnswerer([row('a1', 'c1'), row('a2', 'c1')], [row('a2', 'c1')])
    expect(rows.map((r) => r.level)).toEqual(['read', 'reply'])
    expect(clashes).toEqual([{ chat: 'c1', agentId: 'a1', holder: 'a2' }])
  })
})

describe('WhatsApp service: one agent answers a conversation', () => {
  let dir: string
  let wa: WhatsApp
  const agents = [{ id: 'a1', name: 'Vendas' }, { id: 'a2', name: 'Suporte' }]
  const row = (agentId: string, chat: string, level: 'read' | 'reply' = 'reply'): WhatsAppAccess => ({ agentId, chat, level, send: 'ask' })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wa-answer-'))
    const store = new WhatsAppStore(dir)
    store.addNumber({ id: 'n1', name: 'Loja', description: '', kind: 'qr', settings: defaultSettings(), createdAt: 1 })
    store.upsertChat('n1', { id: 'ana', name: 'Ana' })
    store.close()
    wa = new WhatsApp({ dir, agents: () => agents, changed: () => {}, wake: () => {}, artifact: () => undefined })
  })
  afterEach(() => {
    wa.stop()
    rmSync(dir, { recursive: true, force: true })
  })

  it('refuses a second agent answering the same conversation, in words, and keeps what was there', async () => {
    await wa.setAccess('n1', [row('a1', 'ana')])
    await expect(wa.setAccess('n1', [row('a1', 'ana'), row('a2', 'ana')])).rejects.toThrow('O agente Vendas já responde Ana neste número')
    // Asked in the other order, the one that already answered still wins.
    await expect(wa.setAccess('n1', [row('a2', 'ana'), row('a1', 'ana')])).rejects.toThrow('Vendas já responde Ana')
    const kept = (await wa.state()).numbers[0]!.access
    expect(kept).toEqual([row('a1', 'ana')])
    // Reading the same conversation is fine.
    const both = await wa.setAccess('n1', [row('a1', 'ana'), row('a2', 'ana', 'read')])
    expect(both.access.map((a) => `${a.agentId} ${a.level}`)).toEqual(['a1 reply', 'a2 read'])
  })

  it('lets one agent answer every conversation of a number, and another take a single conversation over', async () => {
    await wa.setAccess('n1', [row('a1', ALL_CHATS)])
    await expect(wa.setAccess('n1', [row('a1', ALL_CHATS), row('a2', ALL_CHATS)])).rejects.toThrow('Vendas já responde todas as conversas')
    const n = await wa.setAccess('n1', [row('a1', ALL_CHATS), row('a2', 'ana')])
    expect(answererOf(n.access, 'ana')).toBe('a2')
    expect(answererOf(n.access, 'bia')).toBe('a1')
  })
})

describe('arrivals: the answering agent wakes, and a person on the phone quiets it', () => {
  const ANA = '5511900000001@s.whatsapp.net'
  const BIA = '5511900000002@s.whatsapp.net'
  let dir: string
  let store: WhatsAppStore
  let woken: { agentId: string; chat: string }[]
  let arrivals: Arrivals
  let runtime: { view: { status: 'connected' }; paused: Map<string, number>; tail: Promise<unknown> }
  const pause = 30

  beforeEach(() => {
    vi.useFakeTimers()
    dir = mkdtempSync(join(tmpdir(), 'wa-wake-'))
    store = new WhatsAppStore(dir)
    store.addNumber({ id: 'n1', name: 'Loja', description: '', kind: 'qr', settings: { ...defaultSettings(), pauseOnHumanMin: pause }, createdAt: 1 })
    // Vendas answers everyone; Suporte answers Ana; Financeiro only reads Ana.
    store.setAccess('n1', [
      { agentId: 'vendas', chat: ALL_CHATS, level: 'reply', send: 'auto' },
      { agentId: 'suporte', chat: ANA, level: 'reply', send: 'ask' },
      { agentId: 'financeiro', chat: ANA, level: 'read', send: 'ask' }
    ])
    woken = []
    runtime = { view: { status: 'connected' }, paused: new Map(), tail: Promise.resolve() }
    arrivals = new Arrivals({
      store: () => store,
      rt: () => runtime,
      live: () => true,
      agents: () => [{ id: 'vendas', name: 'Vendas' }, { id: 'suporte', name: 'Suporte' }, { id: 'financeiro', name: 'Financeiro' }],
      media: new WhatsAppMedia(dir),
      withPause: (_, c) => c,
      wake: (agentId, inbound) => void woken.push({ agentId, chat: inbound.chat.id }),
      changed: () => {},
      fail: (e) => {
        throw e
      }
    })
  })
  afterEach(() => {
    arrivals.clear()
    vi.useRealTimers()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  let seq = 0
  const say = (chat: string, over: { fromMe?: boolean; live?: boolean } = {}): void =>
    arrivals.message('n1', { id: `m${++seq}`, chat, fromMe: over.fromMe ?? false, ours: false, text: 'oi', at: Date.now(), live: over.live ?? true, ...(over.fromMe ? {} : { chatName: 'Cliente' }) })

  it('wakes only the agent that answers each conversation', () => {
    say(ANA)
    say(BIA)
    vi.advanceTimersByTime(60_000)
    expect(woken).toEqual([
      { agentId: 'suporte', chat: ANA },
      { agentId: 'vendas', chat: BIA }
    ])
  })

  it('stays quiet in a conversation the owner answered from the phone, and comes back on its own', () => {
    say(ANA, { fromMe: true }) // typed on the phone: not one of the agents' sends
    say(ANA)
    say(BIA) // another conversation goes on as usual
    vi.advanceTimersByTime(60_000)
    expect(woken).toEqual([{ agentId: 'vendas', chat: BIA }])
    expect(runtime.paused.get(ANA)).toBeGreaterThan(Date.now())
    vi.advanceTimersByTime(pause * 60_000)
    say(ANA)
    vi.advanceTimersByTime(60_000)
    expect(woken.at(-1)).toEqual({ agentId: 'suporte', chat: ANA })
  })

  it('drops a wake already waiting when the owner steps in, and is not paused by old messages from the phone', () => {
    say(ANA)
    say(ANA, { fromMe: true })
    vi.advanceTimersByTime(60_000)
    expect(woken).toEqual([])
    runtime.paused.clear()
    say(BIA, { fromMe: true, live: false }) // history delivered after a reconnect
    say(BIA)
    vi.advanceTimersByTime(60_000)
    expect(woken).toEqual([{ agentId: 'vendas', chat: BIA }])
  })
})

// ---------- the service, driven through a fake link program ----------

// A stand-in for link.ts: it records every command, answers them like the program would, and lets a
// test emit the program's events. One per run of a number's program (the service makes a new one per link).
class FakeLink implements Link {
  commands: { cmd: string; params: Record<string, unknown> }[] = []
  stopped = false
  linked = false
  private sent = 0
  constructor(
    readonly opts: LinkOptions,
    readonly hooks: LinkHooks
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
    this.stopped = true
  }
  connect(p: LinkCommands['connect'][0] = {}) {
    return this.rec('connect', p, { linked: this.linked, started: !(p.onlyLinked && !this.linked), state: 'connecting' as const })
  }
  logout() {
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
  // The program writes the file whole at `path`: here, a few bytes of a PNG.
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
  groups() {
    return this.rec('groups', {}, { groups: [] as { chat: string; name?: string }[] }).then((r) => r.groups)
  }
  contacts() {
    return this.rec('contacts', {}, { contacts: [{ chat: '5511900000009@s.whatsapp.net', name: 'Caio (agenda)' }] }).then((r) => r.contacts)
  }
}

describe('WhatsApp service through the link program', () => {
  const ANA = '5511900000001@s.whatsapp.net'
  const agent = { id: 'ag', name: 'Vendas' }
  let dir: string
  let wa: WhatsApp
  let links: FakeLink[]
  let woken: Inbound[]

  const make = (): WhatsApp =>
    new WhatsApp({
      dir,
      agents: () => [agent],
      changed: () => {},
      wake: (_, inbound) => void woken.push(inbound),
      artifact: () => undefined,
      link: (opts, hooks) => {
        const l = new FakeLink(opts, hooks)
        links.push(l)
        return l
      },
      pace: { gapMs: [0, 0], typingMs: () => 0 }
    })
  const last = (): FakeLink => links.at(-1)!
  const number = async (id: string) => (await wa.state()).numbers.find((n) => n.id === id)!
  const message = (over: Partial<Extract<LinkEvent, { event: 'message' }>> = {}): LinkEvent => ({
    event: 'message',
    id: `M${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
    chat: ANA,
    phone: '5511900000001',
    fromMe: false,
    ours: false,
    pushName: 'Ana',
    at: Date.now(),
    live: true,
    content: { type: 'text', text: 'oi, tudo bem?' },
    ...over
  })

  // A number added, linked by QR and connected, with the agent answering every conversation alone.
  async function connected(): Promise<string> {
    const n = await wa.add({ name: 'Loja', description: '' })
    await vi.waitFor(() => expect(last().cmds()).toContain('connect'))
    last().emit({ event: 'connected', phone: '5511988887777' })
    await wa.setAccess(n.id, [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }])
    return n.id
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wa-link-service-'))
    links = []
    woken = []
    wa = make()
  })
  afterEach(async () => {
    vi.useRealTimers()
    await wa.stop()
    rmSync(dir, { recursive: true, force: true })
  })

  it('shows the QR code, then the phone once connected, with the session in its own file', async () => {
    const n = await wa.add({ name: 'Loja', description: '' })
    await vi.waitFor(() => expect(last().commands).toContainEqual({ cmd: 'connect', params: {} }))
    expect(last().opts.dbPath).toBe(join(dir, 'whatsapp-links', `${n.id}.db`))
    last().emit({ event: 'connecting' })
    last().emit({ event: 'qr', code: 'QR-CODE-1', timeoutMs: 60_000 })
    expect(await number(n.id)).toMatchObject({ status: 'pairing', qr: 'QR-CODE-1' })
    last().emit({ event: 'paired', phone: '5511988887777' })
    last().emit({ event: 'connected', phone: '5511988887777' })
    const after = await number(n.id)
    expect(after).toMatchObject({ status: 'connected', phone: '5511988887777' })
    expect(after.qr).toBeUndefined()
    // The names saved on the phone are read once it is connected.
    await vi.waitFor(async () => expect((await wa.chats(n.id)).map((c) => c.name)).toContain('Caio (agenda)'))
  })

  it('wakes the agent that answers when a contact writes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const id = await connected()
    last().emit(message())
    await vi.advanceTimersByTimeAsync(10_000)
    expect(woken).toHaveLength(1)
    expect(woken[0]).toMatchObject({ numberId: id, chat: { id: ANA }, send: 'auto' })
    expect(woken[0]!.messages[0]!.text).toBe('oi, tudo bem?')
  })

  it('keeps but does not answer what waited on the phone for more than 10 minutes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const id = await connected()
    last().emit(message({ offline: true, at: Date.now() - 11 * 60_000, content: { type: 'text', text: 'ontem à noite' } }))
    last().emit(message({ offline: true, at: Date.now() - 9 * 60_000, content: { type: 'text', text: 'ainda aí?' } }))
    await vi.advanceTimersByTimeAsync(40_000)
    expect(woken).toHaveLength(1)
    expect(woken[0]!.messages.map((m) => m.text)).toEqual(['ainda aí?'])
    const read = await wa.call(agent, 'whatsapp_read', { number: id, chat: ANA })
    expect(read.text).toContain('ontem à noite')
  })

  it('stays quiet in a conversation the owner answered from the phone, but not after its own sends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const id = await connected()
    last().emit(message({ fromMe: true, ours: true, content: { type: 'text', text: 'enviado por um agente' } }))
    expect((await wa.chats(id)).find((c) => c.id === ANA)?.pausedUntil).toBeUndefined()
    last().emit(message({ fromMe: true, ours: false, content: { type: 'text', text: 'deixa comigo' } })) // typed on the phone
    expect((await wa.chats(id)).find((c) => c.id === ANA)?.pausedUntil).toBeGreaterThan(Date.now())
    last().emit(message())
    await vi.advanceTimersByTimeAsync(60_000)
    expect(woken).toEqual([])
  })

  it('sends like a person: "typing…" in that conversation, then the text', async () => {
    const id = await connected()
    last().emit(message()) // Ana wrote first, so the answer goes without asking
    const out = await wa.call(agent, 'whatsapp_send', { number: id, chat: ANA, text: 'Oi Ana, tudo ótimo!' })
    expect(out.isError).toBeUndefined()
    expect(out.approval).toBeUndefined()
    const cmds = last().commands.filter((c) => c.cmd === 'presence' || c.cmd === 'send_text')
    expect(cmds.slice(0, 2)).toEqual([
      { cmd: 'presence', params: { chat: ANA, state: 'composing' } },
      { cmd: 'send_text', params: { chat: ANA, text: 'Oi Ana, tudo ótimo!' } }
    ])
    await vi.waitFor(() => expect(last().commands.at(-1)).toEqual({ cmd: 'presence', params: { chat: ANA, state: 'paused' } }))
    const read = await wa.call(agent, 'whatsapp_read', { number: id, chat: ANA })
    expect(read.text).toContain('Oi Ana, tudo ótimo!')
  })

  it('types for about as long as the words take, within 1.5 to 6 seconds', () => {
    expect(PACE.typingMs(0)).toBe(1_500)
    expect(PACE.typingMs(40)).toBeGreaterThan(1_500)
    expect(PACE.typingMs(5_000)).toBe(6_000)
  })

  it('downloads a file into the number\'s media folder, under the size limit', async () => {
    const id = await connected()
    last().emit(message({ id: 'IMG1', content: { type: 'image', text: 'a nota', media: { kind: 'image', mime: 'image/png', size: 12, ref: 'REF-1' } } }))
    await vi.waitFor(() => expect(last().cmds()).toContain('download'))
    const asked = last().commands.find((c) => c.cmd === 'download')!.params
    expect(asked).toMatchObject({ ref: 'REF-1', maxBytes: MEDIA_IN_MAX })
    expect(String(asked['path']).startsWith(join(dir, 'whatsapp-media', id) + sep)).toBe(true)
    await vi.waitFor(async () => expect((await wa.call(agent, 'whatsapp_media', { number: id, chat: ANA, message: 'IMG1' })).image?.mimeType).toBe('image/png'))
  })

  it('says the number needs linking again when WhatsApp ends the link, and lets the program go', async () => {
    const id = await connected()
    last().emit({ event: 'disconnected', reason: 'logged_out', loggedOut: true, reconnecting: false })
    expect(await number(id)).toMatchObject({ status: 'disconnected', error: L('core.whatsapp.wire.whatsappSignedOutOfThisNumber') })
    await vi.waitFor(() => expect(last().stopped).toBe(true))
  })

  it('waits on its own while the program mends a dropped connection', async () => {
    const id = await connected()
    last().emit({ event: 'disconnected', reason: 'network', loggedOut: false, reconnecting: true })
    expect(await number(id)).toMatchObject({ status: 'connecting' })
    expect(last().stopped).toBe(false)
    last().emit({ event: 'connected', phone: '5511988887777' })
    expect((await number(id)).status).toBe('connected')
  })

  it('unlinks on disconnect but keeps the number and its rules; removing deletes the session files', async () => {
    const id = await connected()
    const session = join(dir, 'whatsapp-links', `${id}.db`)
    mkdirSync(join(dir, 'whatsapp-links'), { recursive: true })
    for (const f of [session, `${session}-wal`, `${session}-shm`]) writeFileSync(f, 'x')
    const first = last()
    await wa.disconnect(id)
    expect(first.cmds().slice(-2)).toEqual(['logout', 'stop'])
    expect(existsSync(session)).toBe(false)
    expect(await number(id)).toMatchObject({ status: 'disconnected', access: [{ agentId: 'ag', chat: ALL_CHATS }] })

    await wa.connect(id)
    for (const f of [session, `${session}-wal`, `${session}-shm`]) writeFileSync(f, 'x')
    const second = last()
    expect(second).not.toBe(first)
    await wa.remove(id)
    expect(second.cmds()).toContain('logout')
    expect(second.stopped).toBe(true)
    for (const f of [session, `${session}-wal`, `${session}-shm`]) expect(existsSync(f), f).toBe(false)
    expect((await wa.state()).numbers).toEqual([])
  })

  it('opens again at start only the numbers that have a session, and lets go of one that never finished linking', async () => {
    const n = await wa.add({ name: 'Loja', description: '' })
    const other = await wa.add({ name: 'Outro', description: '' })
    await wa.stop()
    mkdirSync(join(dir, 'whatsapp-links'), { recursive: true })
    writeFileSync(join(dir, 'whatsapp-links', `${n.id}.db`), '')
    links = []
    wa = make()
    await wa.start()
    expect(links.map((l) => l.opts.dbPath)).toEqual([join(dir, 'whatsapp-links', `${n.id}.db`)])
    expect(last().commands[0]).toEqual({ cmd: 'connect', params: { onlyLinked: true } })
    expect(last().stopped).toBe(true) // the fake has no link saved
    expect((await number(n.id)).status).toBe('disconnected')
    expect((await number(other.id)).status).toBe('disconnected')
  })

  it('says in words when the WhatsApp program is missing', async () => {
    const before = process.env['TUCANO_WHATSAPP_BIN']
    process.env['TUCANO_WHATSAPP_BIN'] = join(dir, 'not-here')
    const real = new WhatsApp({ dir, agents: () => [agent], changed: () => {}, wake: () => {}, artifact: () => undefined })
    try {
      const n = await real.add({ name: 'Loja', description: '' })
      await vi.waitFor(async () => expect((await real.state()).numbers[0]).toMatchObject({ id: n.id, status: 'disconnected', error: L('core.whatsapp.qr.whatsappProgramIsntInstalled') }))
    } finally {
      await real.stop()
      if (before === undefined) delete process.env['TUCANO_WHATSAPP_BIN']
      else process.env['TUCANO_WHATSAPP_BIN'] = before
    }
  })
})
