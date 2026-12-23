// The Tuca adding and removing agents in channels that exist, over the real core with fake engines:
// only the named agents change, all channels of a card or none, checked again when applied, and Undo
// takes back only what the card changed. One core for the whole file.
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Message, Person, Proposal, Settings } from '../src/shared/types'
import { proposalsOf } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let ana: Client
let paula: Client
let paulaId: string
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)
const until = async (ok: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}
type Snap = { agents: Agent[]; conversations: Conversation[]; messages: Message[]; settings: Settings }
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const snap = (who = ana): Promise<Snap> => who.call<Snap>('snapshot')
const call = (channels: unknown[]): string => `chame propose_channel_members com ${JSON.stringify({ channels })}`

const ids: Record<string, string> = {}
const tucaDm: Record<string, string> = {}
const newAgent = async (name: string, role = ''): Promise<void> => {
  const agent = { id: randomUUID(), name, handle: name.toLowerCase(), role, color: 'sky', instructions: `You are ${name}.`, modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
  await ana.call('saveAgent', { agent, channelIds: [] })
  ids[name.toLowerCase()] = (await snap()).agents.find((a) => a.name === name)!.id
}
const newChannel = async (name: string, members: string[], who = ana, extra: Record<string, unknown> = {}): Promise<void> => {
  ids[`#${name}`] = await who.call<string>('createChannel', { name, agentIds: members.map((m) => ids[m]), ...extra })
}
const channel = async (name: string): Promise<Conversation> => (await snap()).conversations.find((c) => c.id === ids[`#${name}`])!
const members = async (name: string): Promise<string[]> => [...(await channel(name)).members].sort()
const who = (...names: string[]): string[] => names.map((n) => ids[n]!).sort()
const setMembers = (name: string, names: string[]): Promise<void> => ana.call('setChannelMembers', { id: ids[`#${name}`], agentIds: names.map((n) => ids[n]) })
// Everything about a channel but who is in it, and the reading marks that move on their own.
const settingsOf = async (name: string): Promise<unknown> => {
  const { members: _m, unread: _u, lastReadAt: _r, ...rest } = (await channel(name)) as Conversation & Record<string, unknown>
  return rest
}

// The Tuca's reply to what this person just said, once it's done and what it proposed settled.
async function reply(said: string, client = ana, settles = true): Promise<Message> {
  const tuca = tucaDm[client === ana ? 'ana' : 'paula']!
  const mine = async (): Promise<Message[]> => (await snap(client)).messages.filter((m) => m.conversationId === tuca)
  const before = new Set((await mine()).map((m) => m.id))
  await client.call('sendMessage', { conversationId: tuca, text: said })
  let found: Message | undefined
  await until(async () => !!(found = (await mine()).find((m) => !before.has(m.id) && m.author.kind === 'agent' && m.run?.status === 'done'))).catch(async (e: Error) => {
    throw new Error(`${e.message}: ${JSON.stringify((await mine()).slice(-3).map((m) => [m.author.kind, m.text.slice(0, 200), m.run?.status, m.run?.error, m.run?.steps.map((x) => [x.label, x.detail?.slice(0, 80)])]))}`)
  })
  if (settles) await until(async () => proposalsOf((await msg(found!.id, client)).run).every((p) => !!p.state || !!p.error))
  return msg(found!.id, client)
}
const msg = async (id: string, client = ana): Promise<Message> => (await snap(client)).messages.find((m) => m.id === id)!
const card = async (m: Message, client = ana): Promise<Proposal | undefined> => proposalsOf((await msg(m.id, client)).run)[0]
const applyNow = (on: boolean): Promise<void> => ana.call('updateSettings', { patch: { tucaApplyNow: on ? null : false } })

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  process.env['TUCANO_SEED'] = '0'
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  // An empty install is still in its introduction, where nothing applies by itself.
  await ana.call('updateSettings', { patch: { onboarding: { done: true } } })
  tucaDm['ana'] = (await ana.call<{ conversationId: string }>('ensureTuca', {})).conversationId
  // Routing reads the role: with "Data" words the health agent wins once she is a candidate.
  await newAgent('Max', 'Conteúdo')
  await newAgent('Nora', 'Dados de saúde')
  await newAgent('Otis')
  await newChannel('wellness', ['nora'])
  await newChannel('general', ['max', 'otis'])
  await newChannel('random', ['otis'])
  // A first exchange, as a person starts: until the core is all up, a reply may fail on the network check.
  await until(async () => (await reply('oi').then(() => true, () => false)), 25_000)
}, 60_000)
afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  delete process.env['TUCANO_SEED']
  try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
  expect(crashes).toEqual([])
})

const routed = async (text: string): Promise<string> => {
  const at = async (): Promise<Message[]> => (await snap()).messages.filter((m) => m.conversationId === ids['#general'])
  const before = new Set((await at()).map((m) => m.id))
  await ana.call('sendMessage', { conversationId: ids['#general'], text })
  let note: Message | undefined
  await until(async () => !!(note = (await at()).find((m) => !before.has(m.id) && m.text.includes('**'))))
  await until(async () => (await at()).every((m) => !m.run || m.run.status !== 'working'))
  return note!.text
}

describe('A. one agent added to one channel', () => {
  let m: Message
  it('adds Nora to #general and leaves #wellness, the other members and the settings as they were', async () => {
    const before = [await settingsOf('wellness'), await settingsOf('general')]
    m = await reply(call([{ channel: 'general', add: ['nora'] }]))
    expect(await card(m)).toMatchObject({ kind: 'members', state: 'applied', auto: true })
    expect(await members('general')).toEqual(who('max', 'otis', 'nora'))
    expect(await members('wellness')).toEqual(who('nora'))
    expect([await settingsOf('wellness'), await settingsOf('general')]).toEqual(before)
    expect(m.run?.steps.some((s) => s.detail === '#general')).toBe(true)
  })

  it('makes her a candidate for the router in #general', async () => {
    expect(await routed('quantos passos eu dei ontem?')).toContain('**Nora**')
  })

  it('Undo takes her out again and keeps a member changed by hand since', async () => {
    await setMembers('general', ['max', 'nora']) // Otis taken out by hand after the card
    await ana.call('undoProposal', { messageId: m.id })
    expect(await members('general')).toEqual(who('max'))
    expect((await card(m))?.state).toBe('undone')
    await setMembers('general', ['max', 'otis'])
  })

  it('Undo is refused, saying why, when what the card changed was changed since', async () => {
    const again = await reply(call([{ channel: 'general', add: ['nora'] }, { channel: 'random', add: ['nora'] }]))
    await setMembers('random', ['otis']) // her removal by hand: the card's own change
    expect(await err(ana.call('undoProposal', { messageId: again.id }))).toContain('#random')
    expect(await members('general')).toEqual(who('max', 'otis', 'nora')) // nothing taken back
    expect((await card(again))?.state).toBe('applied')
    await setMembers('general', ['max', 'otis'])
  })
})

describe('B. several channels, adding and removing', () => {
  it('changes each as asked, and Undo puts each back', async () => {
    const m = await reply(call([{ channel: 'general', add: ['nora'], remove: ['otis'] }, { channel: 'random', add: ['max'], remove: ['otis'] }]))
    expect((await card(m))?.state).toBe('applied')
    expect(await members('general')).toEqual(who('max', 'nora'))
    expect(await members('random')).toEqual(who('max'))
    await ana.call('undoProposal', { messageId: m.id })
    expect(await members('general')).toEqual(who('max', 'otis'))
    expect(await members('random')).toEqual(who('otis'))
  })

  it('an archived member stays in the channel through the change and the Undo', async () => {
    await ana.call('archiveAgent', { id: ids['otis'], archived: true })
    const m = await reply(call([{ channel: 'general', add: ['nora'] }]))
    expect(await members('general')).toEqual(who('max', 'otis', 'nora'))
    await ana.call('undoProposal', { messageId: m.id })
    expect(await members('general')).toEqual(who('max', 'otis'))
    await ana.call('archiveAgent', { id: ids['otis'], archived: false })
  })
})

describe('C. applying right away turned off', () => {
  beforeAll(() => applyNow(false))
  afterAll(() => applyNow(true))

  it('waits on the card, then applies what still needs doing', async () => {
    const m = await reply(call([{ channel: 'general', add: ['nora'] }, { channel: 'random', add: ['nora'] }]), ana, false)
    expect((await card(m))?.state).toBeUndefined()
    expect(await members('general')).toEqual(who('max', 'otis'))
    await setMembers('random', ['otis', 'nora']) // done by hand meanwhile: not the card's to take back
    await ana.call('applyProposal', { messageId: m.id })
    expect(await members('general')).toEqual(who('max', 'otis', 'nora'))
    expect(await card(m)).toMatchObject({ state: 'applied', channels: [{ name: 'general' }] })
    await ana.call('undoProposal', { messageId: m.id })
    expect(await members('general')).toEqual(who('max', 'otis'))
    expect(await members('random')).toEqual(who('otis', 'nora'))
    await setMembers('random', ['otis'])
  })

  it('writes nothing when one channel of the card can no longer be changed', async () => {
    await newChannel('garden', ['max'])
    const m = await reply(call([{ channel: 'general', add: ['nora'] }, { channel: 'garden', add: ['nora'] }]), ana, false)
    await ana.call('deleteConversation', { id: ids['#garden'] })
    expect(await err(ana.call('applyProposal', { messageId: m.id }))).toContain('#garden')
    expect(await members('general')).toEqual(who('max', 'otis'))
    expect(await card(m)).toMatchObject({ error: expect.stringContaining('#garden') })
    expect((await card(m))?.state).toBeUndefined()
  })

  // A real failure half way through the write: the second channel's insert is refused by the database.
  it('rolls the first channel back when the second one fails to be written, and applies on a new try', async () => {
    const m = await reply(call([{ channel: 'general', add: ['nora'] }, { channel: 'random', add: ['nora'] }]), ana, false)
    const sql = (statement: string): void => {
      const db = new DatabaseSync(join(core.dataDir, 'tucano.db'))
      db.exec(statement)
      db.close()
    }
    sql(`CREATE TRIGGER fail_second BEFORE INSERT ON members WHEN NEW.conversation_id = '${ids['#random']}' BEGIN SELECT RAISE(ABORT, 'second write failed'); END`)
    try {
      expect(await err(ana.call('applyProposal', { messageId: m.id }))).not.toBe('ok') // told in the app's own words
      expect(await members('general')).toEqual(who('max', 'otis'))
      expect(await members('random')).toEqual(who('otis'))
      expect((await card(m))?.state).toBeUndefined()
    } finally {
      sql('DROP TRIGGER fail_second')
    }
    await ana.call('applyProposal', { messageId: m.id })
    expect((await card(m))?.state).toBe('applied')
    expect(await members('general')).toEqual(who('max', 'otis', 'nora'))
    expect(await members('random')).toEqual(who('otis', 'nora'))
    await ana.call('undoProposal', { messageId: m.id })
    expect(await members('general')).toEqual(who('max', 'otis'))
    expect(await members('random')).toEqual(who('otis'))
  })

  it('a double click applies it once, and one Undo takes it all back', async () => {
    const m = await reply(call([{ channel: 'general', add: ['nora'], remove: ['otis'] }]), ana, false)
    const clicks = await Promise.all([err(ana.call('applyProposal', { messageId: m.id })), err(ana.call('applyProposal', { messageId: m.id }))])
    expect(clicks[0]).toBe('ok')
    expect(clicks[1]).toMatch(/já foi aplicada|already applied/)
    expect(await members('general')).toEqual(who('max', 'nora'))
    expect((await card(m))?.state).toBe('applied')
    await Promise.all([ana.call('undoProposal', { messageId: m.id }), ana.call('undoProposal', { messageId: m.id })])
    expect(await members('general')).toEqual(who('max', 'otis'))
    expect((await card(m))?.state).toBe('undone')
  })

  it('refuses the whole card when an agent to add was archived after it was proposed', async () => {
    const m = await reply(call([{ channel: 'general', add: ['max', 'nora'] }, { channel: 'random', add: ['max'] }]), ana, false)
    await ana.call('archiveAgent', { id: ids['nora'], archived: true })
    try {
      expect(await err(ana.call('applyProposal', { messageId: m.id }))).toContain('Nora')
      expect(await members('general')).toEqual(who('max', 'otis'))
      expect(await members('random')).toEqual(who('otis'))
      expect((await card(m))?.state).toBeUndefined()
    } finally {
      await ana.call('archiveAgent', { id: ids['nora'], archived: false })
    }
  })

  // Chosen on purpose (#1040): taking an archived agent out does no harm and is what was asked.
  it('still takes out an agent that was archived after its removal was proposed', async () => {
    const m = await reply(call([{ channel: 'general', remove: ['otis'] }]), ana, false)
    await ana.call('archiveAgent', { id: ids['otis'], archived: true })
    try {
      await ana.call('applyProposal', { messageId: m.id })
      expect((await card(m))?.state).toBe('applied')
      expect(await members('general')).toEqual(who('max'))
      await ana.call('undoProposal', { messageId: m.id })
      expect(await members('general')).toEqual(who('max', 'otis'))
    } finally {
      await ana.call('archiveAgent', { id: ids['otis'], archived: false })
    }
  })
})

describe('D. who may change which channel', () => {
  // A change of access or role drops the person's open connections a moment after: theirs is opened again.
  const reconnect = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 400))
    paula = core.connect(paulaId)
  }
  // Paula comes in only here: with two people, a channel message that mentions no one calls no agent.
  beforeAll(async () => {
    const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member' })
    const joined = await core.ask<{ data: { person?: Person; error?: string } }>({ type: 'join', code, name: 'Paula' }, 'join-result')
    paulaId = joined.data.person!.id
    paula = core.connect(paulaId)
    tucaDm['paula'] = (await paula.call<{ conversationId: string }>('ensureTuca', {})).conversationId
  })

  it("a member can't change a channel they didn't make, and nothing of the request goes in", async () => {
    await newChannel('paularoom', ['max'], paula)
    const m = await reply(call([{ channel: 'paularoom', add: ['nora'] }, { channel: 'general', add: ['nora'] }]), paula)
    expect(proposalsOf(m.run)).toEqual([])
    expect(await members('paularoom')).toEqual(who('max'))
    expect(await members('general')).toEqual(who('max', 'otis'))
    // Their own they may.
    const own = await reply(call([{ channel: 'paularoom', add: ['nora'] }]), paula)
    expect((await card(own, paula))?.state).toBe('applied')
    expect(await members('paularoom')).toEqual(who('max', 'nora'))
    await paula.call('undoProposal', { messageId: own.id })
    expect(await members('paularoom')).toEqual(who('max'))
  })

  it("a closed channel is its people's: to anyone else it does not exist", async () => {
    await newChannel('closed', ['max'], ana, { people: [] })
    const m = await reply(call([{ channel: 'closed', add: ['nora'] }]), paula)
    const none = await reply(call([{ channel: 'nowhere', add: ['nora'] }]), paula)
    expect(proposalsOf(m.run)).toEqual([])
    expect(m.text.replaceAll('closed', '·')).toBe(none.text.replaceAll('nowhere', '·'))
    // Its keeper may.
    const mine = await reply(call([{ channel: 'closed', add: ['nora'] }]))
    expect((await card(mine))?.state).toBe('applied')
    expect((await channel('closed')).people?.length).toBe(1)
    await ana.call('undoProposal', { messageId: mine.id })
  })

  it('keeps the members the person does not see, and refuses once an agent of the card is out of their reach', async () => {
    await newChannel('paulahouse', ['max', 'otis'], paula)
    const all = (await snap()).conversations.filter((c) => c.kind === 'channel').map((c) => c.id)
    const cut = async (agents: string[] | null): Promise<void> => {
      await ana.call('setPersonAccess', { id: paulaId, access: { mode: agents ? 'picked' : 'all', sectors: [], agents: (agents ?? []).map((a) => ids[a]), channels: agents ? all : [] } })
      await reconnect()
    }
    await cut(['max', 'nora'])
    // The restriction is on: Otis, a member of her channel, is out of her sight.
    expect((await snap(paula)).conversations.find((c) => c.id === ids['#paulahouse'])!.members).toEqual([ids['max']])
    const unseen = await reply(call([{ channel: 'paulahouse', remove: ['otis'] }]), paula)
    const nobody = await reply(call([{ channel: 'paulahouse', remove: ['nobody'] }]), paula)
    expect(unseen.text.replaceAll('otis', '·')).toBe(nobody.text.replaceAll('nobody', '·'))
    const seen = await reply(call([{ channel: 'paulahouse', add: ['nora'], remove: ['max'] }]), paula)
    expect((await card(seen, paula))?.state).toBe('applied')
    expect(await members('paulahouse')).toEqual(who('nora', 'otis'))
    await paula.call('undoProposal', { messageId: seen.id })
    expect(await members('paulahouse')).toEqual(who('max', 'otis'))
    await applyNow(false)
    const pending = await reply(call([{ channel: 'paulahouse', add: ['nora'] }]), paula, false)
    await cut(['max'])
    expect(await err(paula.call('applyProposal', { messageId: pending.id }))).not.toBe('ok')
    expect(await members('paulahouse')).toEqual(who('max', 'otis'))
    await applyNow(true)
    await cut(null)
  })

  it('refuses a card whose channel permission was lost between proposing and applying', async () => {
    await ana.call('setRole', { id: paulaId, role: 'admin' })
    await reconnect()
    await applyNow(false)
    const m = await reply(call([{ channel: 'general', add: ['nora'] }]), paula, false)
    await ana.call('setRole', { id: paulaId, role: 'member' })
    await reconnect()
    expect(await err(paula.call('applyProposal', { messageId: m.id }))).toContain('#general')
    expect(await members('general')).toEqual(who('max', 'otis'))
    await applyNow(true)
  })

  it('refuses the Undo once the person may no longer change the channel', async () => {
    await ana.call('setRole', { id: paulaId, role: 'admin' })
    await reconnect()
    const m = await reply(call([{ channel: 'general', add: ['nora'] }]), paula)
    expect((await card(m, paula))?.state).toBe('applied')
    await ana.call('setRole', { id: paulaId, role: 'member' })
    await reconnect()
    expect(await err(paula.call('undoProposal', { messageId: m.id }))).toContain('#general')
    expect(await members('general')).toEqual(who('max', 'otis', 'nora'))
    expect((await card(m, paula))?.state).toBe('applied')
    await setMembers('general', ['max', 'otis'])
  })

  it("an admin inside a closed channel someone else keeps can't change it", async () => {
    await ana.call('setRole', { id: paulaId, role: 'admin' })
    await reconnect()
    await newChannel('boardroom', ['max'], ana, { people: [paulaId] })
    expect((await snap(paula)).conversations.some((c) => c.id === ids['#boardroom'])).toBe(true)
    const m = await reply(call([{ channel: 'boardroom', add: ['nora'] }]), paula)
    expect(proposalsOf(m.run)).toEqual([])
    expect(m.text).toContain('#boardroom')
    expect(await members('boardroom')).toEqual(who('max'))
    await ana.call('setRole', { id: paulaId, role: 'member' })
    await reconnect()
  })
})
