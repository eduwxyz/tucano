// Who gets an opening in parts, over the real core's API: a window that asks for it. A page from before this, a phone
// app, Leve and the introduction get everything in one piece, as always.
import { beforeAll, describe, expect, it } from 'vitest'
import type { OpeningPart, Snapshot } from '../src/shared/rpc'
import type { Message } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

let core: TestCore
let ana: Client
const open = (c: Client, params?: unknown): Promise<Snapshot> => c.call<Snapshot>('snapshot', params)
const until = async (ok: () => Promise<boolean>, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

beforeAll(async () => {
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('updateSettings', { patch: { onboarding: { done: true } } })
  await new Promise((r) => setTimeout(r, 1500)) // the agents' tool server
}, 30_000)

describe('an opening', () => {
  it('comes in one piece to whoever does not ask for parts', async () => {
    for (const params of [undefined, {}, { first: false }]) {
      const snap = await open(ana, params)
      expect(snap.rest).toBeUndefined()
      expect(snap.messages.length).toBeGreaterThan(0)
    }
  })

  it('comes in parts to a window that asks, and they add up to the same', async () => {
    const whole = await open(ana)
    const first = await open(ana, { first: true, open: whole.conversations.at(-1)!.id })
    expect(first.rest).toMatchObject({ opened: whole.conversations.at(-1)!.id })
    const { rest, messages, approvals: _a, since: _s, ...same } = first
    const { messages: _m, approvals: _b, since: _t, ...rows } = whole
    expect(same).toEqual(rows)
    const got = new Map(messages.map((m) => [m.id, m]))
    const wait = first.conversations.map((c) => c.id).filter((id) => id !== rest!.opened || rest!.stopped)
    while (wait.length) {
      const part = await ana.call<OpeningPart>('openingPart', { asOf: rest!.asOf, conversationIds: wait })
      for (const m of part.messages) got.set(m.id, m)
      for (const id of part.done) wait.splice(wait.indexOf(id), 1)
      expect(part.stopped).toBeUndefined() // a small one: it all fits
    }
    expect([...got.values()].sort((a, b) => a.at - b.at).map((m) => m.id).sort()).toEqual(whole.messages.map((m) => m.id).sort())
    for (const m of whole.messages) expect(got.get(m.id)).toEqual(m)
  })

  it('says in its first part what is under way in the conversations still to come', async () => {
    const { agents, conversations } = await open(ana)
    const lia = agents.find((a) => a.kind !== 'tuca')!
    const there = await ana.call<string>('createChannel', { name: 'at-work', agentIds: [lia.id] })
    const elsewhere = conversations.find((c) => c.id !== there)!.id
    const working = (s: Snapshot): Message | undefined => s.messages.find((m) => m.conversationId === there && m.run?.status === 'working')
    await ana.call('sendMessage', { conversationId: there, text: `@${lia.handle} hello` })
    let seen = false
    await until(async () => (seen ||= !!working(await open(ana, { first: true, open: elsewhere }))))
    await until(async () => (await open(ana)).messages.some((m) => m.conversationId === there && m.author.kind === 'agent' && m.run?.status === 'done'))
    expect(working(await open(ana, { first: true, open: elsewhere }))).toBeUndefined()
  })

  it('comes in one piece in Leve and in the introduction, which draw from everything at once', async () => {
    await ana.call('updateSettings', { patch: { viewMode: 'leve' } })
    expect((await open(ana, { first: true })).rest).toBeUndefined()
    await ana.call('updateSettings', { patch: { viewMode: 'completo', onboarding: { done: false } } })
    expect((await open(ana, { first: true })).rest).toBeUndefined()
    await ana.call('updateSettings', { patch: { onboarding: { done: true } } })
    expect((await open(ana, { first: true })).rest).toBeDefined()
  })

  it('takes parts that make no sense without breaking', async () => {
    await expect(ana.call('openingPart', { conversationIds: ['x'] })).rejects.toThrow() // as of when?
    await expect(ana.call('openingPart', { asOf: 1, list: 'everything' })).rejects.toThrow()
    expect(await ana.call('openingPart', { asOf: 1 })).toEqual({ messages: [], since: {}, approvals: [], done: [] })
    for (const from of ['', 'x', '1', '9:9:9', "0:' OR 1"]) {
      expect(await ana.call<OpeningPart>('openingPart', { asOf: 1, list: 'approvals', from })).toMatchObject({ messages: [] })
      expect(await ana.call<OpeningPart>('openingPart', { asOf: 1, list: 'runs', from })).toMatchObject({ messages: [] })
    }
  })
})
