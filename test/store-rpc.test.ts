// The store's call on the real core (fake engines), as each person's page makes it: what comes back,
// what every open page hears, and who may make it.
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { CATALOG } from '../src/shared/connector-catalog'
import type { StoreAdded, StoreReview } from '../src/shared/store-plan'
import type { ActivityEntry, Agent, Connector, Conversation, Person, Routine } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

// The Loja over the test catalog: the one the app ships is empty while its items are chosen (test/fixtures/store.ts).
// The core boots in this test's own process (helpers/core.ts), so it reads this catalog too.
vi.mock('../src/shared/store', async (original) => ({ ...(await original<typeof import('../src/shared/store')>()), ...(await import('./fixtures/store')).fixtureStore() }))

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let ana: Client // the owner
type Snap = { you: string; agents: Agent[]; conversations: Conversation[]; routines: Routine[]; connectors: Connector[]; messages: { conversationId: string }[]; settings: { defaultLimit: number } }
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const join = async (role: 'member' | 'admin', name: string): Promise<Client> => {
  const { code } = await ana.call<{ code: string }>('createInvite', { role })
  const r = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name }, 'join-result')
  if (!r.data.person) throw new Error(JSON.stringify(r.data))
  return core.connect(r.data.person.id)
}

beforeAll(async () => {
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
}, 30_000)
afterAll(() => {
  try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
})

describe('the store, over the API', () => {
  it('runs on the test catalog: the mock reaches the core in this process', async () => {
    const { FIXTURE_STORE } = await import('./fixtures/store')
    for (const item of FIXTURE_STORE) expect((await ana.call<StoreReview>('reviewFromStore', { item: item.id })).handles, item.id).toBeDefined()
  })

  it('makes an agent for the owner and tells the open pages', async () => {
    const before = await ana.call<Snap>('snapshot')
    ana.events.length = 0
    const r = await ana.call<StoreAdded>('addFromStore', { item: 'notas-pro-contador' })
    const after = await ana.call<Snap>('snapshot')
    const duda = after.agents.find((a) => a.id === r.agents[0])!
    // A new agent's start in this install: its default limit, a model the app picked, nothing switched on.
    expect(duda).toMatchObject({ name: 'Duda', effort: 'medium', limit: before.settings.defaultLimit, computer: false, owner: after.you })
    expect(duda.modelId).toBeTruthy()
    expect(after.conversations.find((c) => c.id === r.conversation)).toMatchObject({ kind: 'dm', name: duda.id })
    expect(after.routines.filter((x) => x.agentId === duda.id)).toMatchObject([{ enabled: false, conversationId: r.conversation }])
    expect(ana.events.some((e) => e.type === 'agent' && e.agent.id === duda.id)).toBe(true)
    expect(ana.events.some((e) => e.type === 'conversation' && e.conversation.id === r.conversation)).toBe(true)
    expect(ana.events.some((e) => e.type === 'routine' && e.routine.id === r.routines[0])).toBe(true)
    // The same agents as before, plus one.
    expect(after.agents.map((a) => a.id).sort()).toEqual([...before.agents.map((a) => a.id), duda.id].sort())
  })

  it('makes a team with the handles picked, and refuses what is not a list of them', async () => {
    const r = await ana.call<StoreAdded>('addFromStore', { item: 'contabilidade', handles: ['bia', 'lia'] })
    const snap = await ana.call<Snap>('snapshot')
    expect(r.agents.map((id) => snap.agents.find((a) => a.id === id)!.name)).toEqual(['Bia', 'Lia'])
    expect(snap.conversations.find((c) => c.id === r.conversation)).toMatchObject({ kind: 'channel', name: r.channel })
    expect(await err(ana.call('addFromStore', { item: 'contabilidade', handles: 'bia' }))).not.toBe('ok')
    expect(await err(ana.call('addFromStore', {}))).not.toBe('ok')
    expect(await err(ana.call('addFromStore', { item: 'nao-existe' }))).toBe('Esse item não está mais na Loja.')
  })

  it('is refused to a member and allowed to an admin', async () => {
    const bento = await join('member', 'Bento')
    const dani = await join('admin', 'Dani')
    for (const [method, params] of [
      ['accountState'], ['accountCode', { email: 'b@example.org', lang: 'pt' }], ['accountEnter', { email: 'b@example.org', code: '123456', lang: 'pt' }], ['accountUnlink', { id: 'x' }],
      ['storeMine'], ['storePublish', { submission: {} }], ['storeWithdraw', { slug: 'x' }], ['accountLeave']
    ] as const) expect(await err(bento.call(method, params))).toBe('Só um admin pode fazer isso.')
    expect(await err(bento.call('storeReport', { slug: 'x', reason: 'Confira' }))).toContain('conexão') // fake engines stay offline
    expect(await err(dani.call('addFromStore', { item: 'notas-pro-contador', version: 4 }))).toContain('mudou')
    const count = (await ana.call<Snap>('snapshot')).agents.length
    expect(await err(bento.call('addFromStore', { item: 'notas-pro-contador' }))).toBe('Só um admin pode fazer isso.')
    expect((await ana.call<Snap>('snapshot')).agents).toHaveLength(count)
    const r = await dani.call<StoreAdded>('addFromStore', { item: 'notas-pro-contador' })
    const mine = (await dani.call<Snap>('snapshot'))
    expect(mine.agents.find((a) => a.id === r.agents[0])).toMatchObject({ owner: mine.you })
    expect(r.handles).toEqual({ duda: 'duda-2' }) // the owner's Duda keeps her @
    // The DM is the admin's own: the owner doesn't get it.
    expect((await ana.call<Snap>('snapshot')).conversations.some((c) => c.id === r.conversation)).toBe(false)
  })

  it('tells the review what the add then does, with people here: a person’s @ is never an agent’s', async () => {
    await join('member', 'Caio Prado') // @caio is his from now on
    const before = (await ana.call<Snap>('snapshot')).agents.length
    const review = await ana.call<StoreReview>('reviewFromStore', { item: 'contabilidade' })
    expect(review.handles['caio']).toBe('caio-2')
    expect(review.refused).toEqual({})
    expect((await ana.call<Snap>('snapshot')).agents).toHaveLength(before) // asking made nothing
    const r = await ana.call<StoreAdded>('addFromStore', { item: 'contabilidade', handles: ['caio', 'rui'] })
    const snap = await ana.call<Snap>('snapshot')
    expect(r.agents.map((id) => snap.agents.find((a) => a.id === id)!.handle)).toEqual([review.handles['caio'], review.handles['rui']])
    expect(r.channel).toBe(review.channel)
    // A person called as one of the agents is refused in the review, and by the add for the same reason.
    await join('member', 'Mel')
    const solo = await ana.call<StoreReview>('reviewFromStore', { item: 'agenda-e-emails' })
    expect(solo.refused['mel']).toContain('Já tem uma pessoa chamada Mel aqui.')
    expect(await err(ana.call('addFromStore', { item: 'agenda-e-emails' }))).toBe(solo.refused['mel'])
    const bento = await join('member', 'Benta')
    expect(await err(bento.call('reviewFromStore', { item: 'contabilidade' }))).toBe('Só um admin pode fazer isso.')
  })

  it('gives a waiting agent its access by itself when a connector for the service is added, and says so in the activity', async () => {
    const waiting = (await ana.call<Snap>('snapshot')).agents.filter((a) => a.awaits?.some((w) => w.service === 'email'))
    expect(waiting.length).toBeGreaterThan(0)
    ana.events.length = 0
    // Gmail as the catalog adds it. With people here it comes in as each person's: no account is connected.
    const gmail = await ana.call<string>('addConnector', { input: { name: 'Gmail', kind: 'remote', url: CATALOG.find((e) => e.id === 'gmail')!.url, auth: 'oauth' } })
    const snap = await ana.call<Snap>('snapshot')
    expect(snap.connectors.find((c) => c.id === gmail)).toMatchObject({ scope: 'person' })
    for (const was of waiting) {
      const now = snap.agents.find((a) => a.id === was.id)!
      expect(now.grants[gmail], now.handle).toBe(was.awaits!.find((w) => w.service === 'email')!.level)
      expect(now.awaits?.some((w) => w.service === 'email') ?? false, now.handle).toBe(false)
      expect(ana.events.some((e) => e.type === 'agent' && e.agent.id === was.id && e.agent.grants[gmail] !== undefined), now.handle).toBe(true)
    }
    // An agent that waited for nothing got nothing.
    for (const a of snap.agents.filter((x) => !waiting.some((w) => w.id === x.id))) expect(a.grants[gmail], a.handle).toBeUndefined()
    const log = await ana.call<ActivityEntry[]>('activity', {})
    const auto = log.filter((e) => e.kind === 'agent.updated' && !e.personId)
    expect(auto.map((e) => e.target).sort()).toEqual(waiting.map((a) => a.id).sort())
    expect(auto[0]!.detail).toMatchObject({ access: 'Gmail' })
    // The person takes it away from one: a second mail connector does not bring it back.
    const one = snap.agents.find((a) => a.id === waiting[0]!.id)!
    await ana.call('saveAgent', { agent: { ...one, grants: { ...one.grants, [gmail]: 'none' } }, channelIds: [] })
    const again = await ana.call<string>('addConnector', { input: { name: 'Gmail 2', kind: 'remote', url: CATALOG.find((e) => e.id === 'gmail')!.url, auth: 'oauth' } })
    const after = (await ana.call<Snap>('snapshot')).agents.find((a) => a.id === one.id)!
    expect(after.grants[gmail]).toBe('none')
    expect(after.grants[again]).toBeUndefined()
  })

  it('turns the routines on when the review asks, the way the Routines page does, and only for an agent that waits for nothing', async () => {
    // Teo works with the web alone: nothing to wait for.
    ana.events.length = 0
    const teo = await ana.call<StoreAdded>('addFromStore', { item: 'preco-dos-concorrentes', routinesOn: true })
    expect(teo.on).toEqual(teo.routines)
    const snap = await ana.call<Snap>('snapshot')
    const routine = snap.routines.find((r) => r.id === teo.routines[0])!
    expect(routine).toMatchObject({ enabled: true, owner: snap.you, conversationId: teo.conversation })
    expect(routine.nextAt).toBeGreaterThan(Date.now()) // at its next time, like any routine turned on by hand
    expect(routine.lastAt).toBeUndefined()
    expect(snap.messages.filter((m) => m.conversationId === teo.conversation)).toEqual([]) // nothing ran by being made
    expect(ana.events.some((e) => e.type === 'routine' && e.routine.id === routine.id && e.routine.enabled)).toBe(true)
    // In the activity: made, then turned on, by the person, as when they flip the switch themselves.
    const log = (await ana.call<ActivityEntry[]>('activity', {})).filter((e) => e.target === routine.id)
    expect(log.map((e) => e.kind).sort()).toEqual(['routine.created', 'routine.updated'])
    expect(log.every((e) => e.personId === snap.you)).toBe(true)
    // Duda still waits for her files and spreadsheets: asked on, her routine arrives off.
    const duda = await ana.call<StoreAdded>('addFromStore', { item: 'notas-pro-contador', routinesOn: true })
    expect(duda.missing.length).toBeGreaterThan(0)
    expect(duda.on).toEqual([])
    expect((await ana.call<Snap>('snapshot')).routines.find((r) => r.id === duda.routines[0])).toMatchObject({ enabled: false })
    // Left out, the switch is off: as every caller before it.
    const nina = await ana.call<StoreAdded>('addFromStore', { item: 'posts-da-semana' })
    expect(nina.on).toEqual([])
    expect((await ana.call<Snap>('snapshot')).routines.filter((r) => nina.routines.includes(r.id)).every((r) => !r.enabled)).toBe(true)
    expect(await err(ana.call('addFromStore', { item: 'posts-da-semana', routinesOn: 'sim' }))).not.toBe('ok')
  })
})
