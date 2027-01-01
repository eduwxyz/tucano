// Closed channels (Leve's groups) and conversations between two people, as the real core answers each
// person over its API (fake engines). One core for the whole file: the tests run in order and build on each other.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Agent, Conversation, Message, Person } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

let core: TestCore
let ana: Client // the owner
let bruno: Client // a member
let carla: Client // an admin
let dani: Client // a member
const ids = { ana: '', bruno: '', carla: '', dani: '' }
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)

type Snap = { you: string; conversations: Conversation[]; messages: Message[]; agents: Agent[] }
const snap = (c: Client): Promise<Snap> => c.call<Snap>('snapshot')
const conv = async (c: Client, id: string): Promise<Conversation | undefined> => (await snap(c)).conversations.find((x) => x.id === id)
const said = async (c: Client, id: string): Promise<Message[]> => (await snap(c)).messages.filter((m) => m.conversationId === id)
const fails = async (p: Promise<unknown>): Promise<string> => p.then(() => '', (e: Error) => e.message || 'failed')

const until = async (ok: () => boolean | Promise<boolean>, ms = 6000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

async function join(role: 'member' | 'admin', name: string): Promise<Person> {
  const { code } = await ana.call<{ code: string }>('createInvite', { role })
  const r = await core.ask<{ data: { person?: Person; error?: string } }>({ type: 'join', code, name }, 'join-result')
  if (!r.data.person) throw new Error(r.data.error)
  return r.data.person
}

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  ids.ana = (await snap(ana)).you
  ids.bruno = (await join('member', 'Bruno')).id
  ids.carla = (await join('admin', 'Carla')).id
  ids.dani = (await join('member', 'Dani')).id
  bruno = core.connect(ids.bruno)
  carla = core.connect(ids.carla)
  dani = core.connect(ids.dani)
}, 30_000)
afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  expect(crashes).toEqual([])
})

describe('a closed channel', () => {
  let group = ''
  let lia = ''

  it('is read by its people alone: not by the owner, not by an admin', async () => {
    lia = (await snap(ana)).agents.find((a) => a.handle === 'lia')!.id
    group = await bruno.call<string>('createChannel', { name: '', label: 'Feira de dezembro', topic: 'O estande e os gastos', people: [ids.dani], agentIds: [lia] })
    const mine = (await conv(bruno, group))!
    expect(mine).toMatchObject({ kind: 'channel', name: 'feira-de-dezembro', label: 'Feira de dezembro', topic: 'O estande e os gastos', createdBy: ids.bruno, members: [lia] })
    expect(mine.people!.map((p) => p.id).sort()).toEqual([ids.bruno, ids.dani].sort())
    expect(await conv(dani, group)).toBeTruthy()
    expect(await conv(ana, group)).toBeUndefined()
    expect(await conv(carla, group)).toBeUndefined()
    expect(await fails(ana.call('sendMessage', { conversationId: group, text: 'oi' }))).not.toBe('')
    expect(await fails(carla.call('setChannelPeople', { id: group, people: [ids.carla] }))).not.toBe('')
    expect(await fails(carla.call('deleteConversation', { id: group }))).not.toBe('')
  })

  it('never tells someone outside it that its name is taken', async () => {
    const typed = await ana.call<string>('createChannel', { name: '', label: 'Feira de dezembro' })
    expect((await conv(ana, typed))!.name).toBe('feira-de-dezembro-2')
    const byHand = await carla.call<string>('createChannel', { name: 'feira-de-dezembro' })
    expect((await conv(carla, byHand))!.name).toBe('feira-de-dezembro-3')
    // One they do see says so, as always.
    expect(await fails(carla.call('createChannel', { name: 'feira-de-dezembro-2' }))).toMatch(/feira-de-dezembro-2/)
  })

  it('counts what one person writes as unread for the others in it, and for no one else', async () => {
    await bruno.call('sendMessage', { conversationId: group, text: '@dani o estande está confirmado?' })
    await until(async () => ((await conv(dani, group))?.unread ?? 0) > 0)
    expect((await conv(bruno, group))!.unread ?? 0).toBe(0)
    expect((await said(ana, group)).length).toBe(0)
    expect(ana.events.some((e) => e.type === 'message' && e.message.conversationId === group)).toBe(false)
    expect(carla.events.some((e) => e.type === 'message' && e.message.conversationId === group)).toBe(false)
  })

  it('keeps an agent in it when an admin who cannot see it saves that agent', async () => {
    const agent = (await snap(carla)).agents.find((a) => a.id === lia)!
    await carla.call('saveAgent', { agent, channelIds: [] })
    expect((await conv(bruno, group))!.members).toEqual([lia])
  })

  it("doesn't open to everyone once someone else was in it", async () => {
    expect(await fails(bruno.call('setChannelPeople', { id: group, people: null }))).not.toBe('')
    expect((await conv(bruno, group))!.people).toHaveLength(2)
  })

  it('lets someone leave, and whoever looks after it only after naming who does next', async () => {
    await dani.call('leaveChannel', { id: group })
    expect(await conv(dani, group)).toBeUndefined()
    expect((await conv(bruno, group))!.people!.map((p) => p.id)).toEqual([ids.bruno])
    await bruno.call('setChannelPeople', { id: group, people: [ids.dani, ids.carla] })
    expect((await conv(carla, group))!.people!.map((p) => p.id)).toEqual([ids.bruno, ids.dani, ids.carla])
    expect(await fails(bruno.call('leaveChannel', { id: group }))).not.toBe('')
    expect(await fails(bruno.call('leaveChannel', { id: group, to: ids.ana }))).not.toBe('')
    await bruno.call('leaveChannel', { id: group, to: ids.dani })
    expect(await conv(bruno, group)).toBeUndefined()
    const now = (await conv(dani, group))!
    expect(now.createdBy).toBe(ids.dani)
    expect(now.people!.map((p) => p.id)).toEqual([ids.dani, ids.carla])
    expect((await said(dani, group)).some((m) => m.author.kind === 'system' && m.text.includes('Dani'))).toBe(true)
    // Only its keeper changes it now.
    expect(await fails(carla.call('setTopic', { id: group, topic: 'outro' }))).not.toBe('')
    await dani.call('setTopic', { id: group, topic: 'A feira' })
    expect((await conv(carla, group))!.topic).toBe('A feira')
  })

  it('passes to whoever has been in it the longest when its keeper is removed', async () => {
    await ana.call('removePerson', { id: ids.dani })
    await until(async () => (await conv(carla, group))?.createdBy === ids.carla)
    const now = (await conv(carla, group))!
    expect(now.people!.map((p) => p.id)).toEqual([ids.carla])
    expect((await said(carla, group)).some((m) => m.author.kind === 'system' && m.text.includes('Carla'))).toBe(true)
    // The owner who removed them still doesn't read it.
    expect(await conv(ana, group)).toBeUndefined()
  })

  it('is set aside when its only person leaves, and comes back only by them', async () => {
    await carla.call('leaveChannel', { id: group })
    expect((await conv(carla, group))!.archived).toBe(true)
    expect(await fails(carla.call('sendMessage', { conversationId: group, text: 'oi' }))).not.toBe('')
    await ana.call('restoreChannel', { id: group })
    expect((await conv(carla, group))!.archived).toBe(true)
    await carla.call('restoreChannel', { id: group })
    expect((await conv(carla, group))!.archived).toBeUndefined()
  })
})

describe('a conversation between two people', () => {
  let pair = ''

  it('is one per two people, and no one else reads it', async () => {
    pair = await bruno.call<string>('openPair', { personId: ids.carla })
    expect(await carla.call<string>('openPair', { personId: ids.bruno })).toBe(pair)
    const c = (await conv(bruno, pair))!
    expect(c.pair).toBe(true)
    // Each reads it named for the other: an app that doesn't know pairs shows that, not "pair-…".
    expect(c.label).toBe('Carla')
    expect(c.name).toBe('Carla')
    expect((await conv(carla, pair))!.label).toBe('Bruno')
    expect(c.people!.map((p) => p.id).sort()).toEqual([ids.bruno, ids.carla].sort())
    expect(await conv(ana, pair)).toBeUndefined()
    expect(await fails(ana.call('sendMessage', { conversationId: pair, text: 'oi' }))).not.toBe('')
    expect(await fails(bruno.call('openPair', { personId: ids.bruno }))).not.toBe('')
    expect(await fails(bruno.call('deleteConversation', { id: pair }))).not.toBe('')
    await bruno.call('setChannelPeople', { id: pair, people: [ids.ana] }) // nothing to change there
    expect(await conv(ana, pair)).toBeUndefined()
    expect((await conv(bruno, pair))!.people).toHaveLength(2)
  })

  it('has no agent answering on its own, and counts as unread for the other person', async () => {
    await bruno.call('sendMessage', { conversationId: pair, text: 'Você viu o orçamento da feira?' })
    await until(async () => ((await conv(carla, pair))?.unread ?? 0) === 1)
    await new Promise((r) => setTimeout(r, 300))
    const all = await said(carla, pair)
    expect(all.filter((m) => m.author.kind === 'agent')).toHaveLength(0)
    expect(all.filter((m) => m.author.kind === 'system')).toHaveLength(0)
    expect(core.toMain.some((m) => m['type'] === 'notify' && m['conversationId'] === pair && JSON.stringify(m['to']) === JSON.stringify([ids.carla]))).toBe(true)
  })

  it('answers when one of them calls an agent in with @', async () => {
    await carla.call('sendMessage', { conversationId: pair, text: '@lia quanto já gastamos?' })
    await until(async () => (await said(bruno, pair)).some((m) => m.author.kind === 'agent'))
    expect(ana.events.some((e) => e.type === 'message' && e.message.conversationId === pair)).toBe(false)
  })
})

describe('clearConversation access', () => {
  it('allows a member in their own DM only and removes cached messages on other devices', async () => {
    const agentId = (await snap(bruno)).agents.find((a) => a.handle === 'lia')!.id
    const id = await bruno.call<string>('openDm', { agentId })
    await bruno.call('sendMessage', { conversationId: id, text: 'private history' })
    await until(async () => (await said(bruno, id)).some((m) => m.run?.status === 'done'))
    const first = (await said(bruno, id))[0]!
    await expect(ana.call('clearConversation', { id })).rejects.toThrow()
    expect((await said(bruno, id)).length).toBeGreaterThan(0)
    const phone = core.connect(ids.bruno)
    await snap(phone)
    await bruno.call('clearConversation', { id })
    expect((await conv(phone, id))?.clearedAt).toBeGreaterThanOrEqual(first.at)
    expect(await said(phone, id)).toEqual([])
    expect(phone.events.some((e) => e.type === 'messages_removed' && e.ids.includes(first.id))).toBe(true)
    expect(await phone.call('threadMessages', { rootId: first.id })).toEqual([])
    await expect(phone.call('sendMessage', { conversationId: id, threadId: first.id, text: 'keep draft' })).rejects.toThrow(/limp|cleared/i)
    expect(await said(phone, id)).toEqual([])
    expect(await phone.call('olderMessages', { conversationId: id, before: Date.now() })).toEqual({ messages: [], since: 0 })
  })

  it('records only the actor and target for a successful clear', async () => {
    const id = await ana.call<string>('createChannel', { name: 'audit-clear' })
    await bruno.call('sendMessage', { conversationId: id, text: 'private text' })
    await expect(bruno.call('clearConversation', { id })).rejects.toThrow()
    await carla.call('clearConversation', { id })
    const entries = await ana.call<{ personId: string; target: string; detail?: unknown }[]>('activity', { kind: 'conversation.cleared' })
    const here = entries.filter((e) => e.target === id)
    expect(here).toMatchObject([{ personId: ids.carla }])
    expect(here[0]?.detail).toBeUndefined()
  })

  it('allows admins in open channels, only the keeper in closed ones and neither person in a pair', async () => {
    const id = await ana.call<string>('createChannel', { name: 'clear-test' })
    await bruno.call('sendMessage', { conversationId: id, text: 'still here' })
    await expect(bruno.call('clearConversation', { id })).rejects.toThrow()
    expect((await said(ana, id))[0]?.text).toBe('still here')
    await carla.call('clearConversation', { id })
    expect(await said(ana, id)).toEqual([])
    const pair = await ana.call<string>('openPair', { personId: ids.carla })
    await expect(ana.call('clearConversation', { id: pair })).rejects.toThrow()
    const closed = await bruno.call<string>('createChannel', { name: 'private-test', people: [ids.carla] })
    await expect(ana.call('clearConversation', { id: closed })).rejects.toThrow()
    await expect(carla.call('clearConversation', { id: closed })).rejects.toThrow()
    await bruno.call('clearConversation', { id: closed })
    expect((await conv(bruno, closed))?.clearedAt).toBeDefined()
  })
})
