// The store's call on the real core (fake engines), as each person's page makes it: what comes back,
// what every open page hears, and who may make it.
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { StoreAdded } from '../src/shared/store-plan'
import type { Agent, Conversation, Person, Routine } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let ana: Client // the owner
type Snap = { you: string; agents: Agent[]; conversations: Conversation[]; routines: Routine[]; settings: { defaultLimit: number } }
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const join = async (role: 'member' | 'admin', name: string): Promise<Client> => {
  const { code } = await ana.call<{ code: string }>('createInvite', { role })
  const r = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name }, 'join-result')
  return core.connect(r.data.person!.id)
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
})
