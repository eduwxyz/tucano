// What a closed channel (or a conversation between two people) keeps to its people beyond who reads it: the
// routines made there, the team's log and file, a question to someone outside, and who looks after it when the
// people who made it are gone. The database and People directly, plus the real core over its API.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { People, routineDetail } from '../src/core/people'
import { routineCut } from '../src/core/access-policy'
import { exportTeam } from '../src/core/team'
import type { Agent, Conversation, Person, Routine } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const routine = (id: string, conversationId: string, owner: string, extra: Partial<Routine> = {}): Routine => ({ id, name: `Rotina ${id}`, agentId: 'lia', conversationId, prompt: 'faça', schedule: { days: [1], time: '09:00' }, enabled: true, createdAt: 1, owner, scope: 'me', ...extra })

function team(): { db: Db; people: People; ana: Person; bia: Person; carl: Person } {
  const db = new Db(':memory:')
  db.renamePerson(db.ownerId(), 'Ana')
  const people = new People(db)
  const ana = db.owner()
  const join = (name: string): Person => {
    const r = people.join(people.createInvite(ana, { role: 'member' }).code, name)
    if (!('person' in r)) throw new Error(r.error)
    return r.person
  }
  db.saveAgent(agent('lia'))
  return { db, people, ana, bia: join('Bia'), carl: join('Carl') }
}

describe('routines in a closed channel', () => {
  it('keep their name out of the team log, and out of a team file', () => {
    const { db, bia, carl } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'feira', members: ['lia'], createdBy: bia.id })
    db.setChannelPeople('g', [bia.id, carl.id])
    db.createConversation({ id: 'open', kind: 'channel', name: 'geral', members: ['lia'] })
    db.saveRoutine(routine('r1', 'g', bia.id, { name: 'Gastos da feira' }))
    db.saveRoutine(routine('r2', 'open', bia.id, { name: 'Resumo do dia' }))
    expect(routineDetail(db, db.routine('r1'))).toMatchObject({ name: 'uma rotina pessoal' })
    expect(routineDetail(db, db.routine('r2'))).toMatchObject({ name: 'Resumo do dia' })
    const file = exportTeam(db)
    expect(file).not.toContain('Gastos da feira')
    expect(file).not.toContain('#feira')
    expect(file).toContain('Resumo do dia')
  })

  it("of the channel keep running for its people when the one who made them leaves it; a person's own stop", () => {
    const { db, bia, carl } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'feira', members: ['lia'], createdBy: carl.id })
    db.setChannelPeople('g', [carl.id])
    const mine = routine('r1', 'g', bia.id)
    const ours = routine('r2', 'g', bia.id, { scope: 'channel' })
    expect(routineCut(db, mine)).toBe(true)
    expect(routineCut(db, ours)).toBe(false)
  })

  it('go to whoever looks after it next when its keeper is removed, and stay held with its only person', async () => {
    const { db, people, ana, bia, carl } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'feira', members: ['lia'], createdBy: bia.id })
    db.setChannelPeople('g', [bia.id, carl.id])
    db.createConversation({ id: 'solo', kind: 'channel', name: 'meu', members: ['lia'], createdBy: bia.id })
    db.setChannelPeople('solo', [bia.id])
    db.saveRoutine(routine('r1', 'g', bia.id))
    db.saveRoutine(routine('r2', 'solo', bia.id))
    people.remove(ana, bia.id)
    expect(db.routine('r1')).toMatchObject({ owner: carl.id, enabled: true })
    expect(db.conversation('solo')?.archived).toBe(true)
    expect(db.routine('r2')).toMatchObject({ owner: bia.id, enabled: false })
    // Back in the team, the set-aside channel's routine waits for the channel.
    db.restorePerson(bia.id, { name: 'Bia', role: 'member', about: '' })
    expect(db.routine('r2')?.enabled).toBe(false)
    db.setArchived('solo', false)
    expect(db.routine('r2')?.enabled).toBe(true)
  })
})

// The real core, over its API.
let core: TestCore
let ana: Client
let bruno: Client
let carla: Client
const ids = { ana: '', bruno: '', carla: '', dani: '' }
type Snap = { you: string; conversations: Conversation[]; agents: Agent[]; inbox: { questions: { id: string; askedTo: string; requestedBy: string; confirm?: string }[] } }
const snap = (c: Client): Promise<Snap> => c.call<Snap>('snapshot')
const until = async (ok: () => Promise<boolean>, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 30))
  }
}
async function join(role: 'member' | 'admin', name: string): Promise<Person> {
  const { code } = await ana.call<{ code: string }>('createInvite', { role })
  const r = await core.ask<{ data: { person?: Person; error?: string } }>({ type: 'join', code, name }, 'join-result')
  if (!r.data.person) throw new Error(r.data.error)
  return r.data.person
}

describe('the core, with several people', () => {
  beforeAll(async () => {
    core = await bootCore({ server: true })
    ana = core.connect()
    await ana.call('setMyName', { name: 'Ana' })
    ids.ana = (await snap(ana)).you
    ids.bruno = (await join('member', 'Bruno')).id
    ids.carla = (await join('admin', 'Carla')).id
    ids.dani = (await join('member', 'Dani')).id
    bruno = core.connect(ids.bruno)
    carla = core.connect(ids.carla)
    // The agents' tool server comes up a moment after the core does.
    await new Promise((r) => setTimeout(r, 1500))
  }, 30_000)
  afterAll(() => undefined)

  it("asks the yes of whoever is in a closed channel before a question goes to someone outside it", async () => {
    const lia = (await snap(ana)).agents.find((a) => a.kind !== 'tuca')!
    const g = await bruno.call<string>('createChannel', { name: '', label: 'Sala', people: [ids.carla], agentIds: [lia.id] })
    await bruno.call('sendMessage', { conversationId: g, text: `@${lia.handle} pergunte a Dani` })
    await until(async () => (await snap(bruno)).inbox.questions.some((q) => q.askedTo === ids.dani))
    const q = (await snap(bruno)).inbox.questions.find((x) => x.askedTo === ids.dani)!
    expect(q).toMatchObject({ requestedBy: ids.bruno, confirm: 'pending' })
    const dani = core.connect(ids.dani)
    expect((await snap(dani)).inbox.questions).toEqual([])
  })

  it('shows the company name on an invite page only for a code that still lets someone in', async () => {
    await ana.call('updateSettings', { patch: { workspaceLabel: 'Costa & Lima' } })
    const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member' })
    const good = await core.ask<{ data: { team?: string } }>({ type: 'invite-info', code }, 'invite-info-result')
    const made = await core.ask<{ data: { team?: string } }>({ type: 'invite-info', code: 'inventado' }, 'invite-info-result')
    expect(good.data.team).toBe('Costa & Lima')
    expect(made.data.team).toBeUndefined()
  })

  it('starts someone new in the view of whoever invited them', async () => {
    const before = await join('member', 'Eva')
    expect((await core.connect(before.id).call<{ settings: { viewMode?: string } }>('snapshot')).settings.viewMode).toBeUndefined()
    await ana.call('updateSettings', { patch: { viewMode: 'leve' } })
    const after = await join('member', 'Fabi')
    expect((await core.connect(after.id).call<{ settings: { viewMode?: string } }>('snapshot')).settings.viewMode).toBe('leve')
    await ana.call('updateSettings', { patch: { viewMode: 'completo' } })
  })

  it('lets whoever closes a channel whose maker left look after it', async () => {
    const dani = core.connect(ids.dani)
    const v = await dani.call<string>('createChannel', { name: 'vendas' })
    await ana.call('removePerson', { id: ids.dani })
    await carla.call('setChannelPeople', { id: v, people: [ids.carla, ids.bruno] })
    const now = (await snap(carla)).conversations.find((c) => c.id === v)!
    expect(now.createdBy).toBe(ids.carla)
    expect(now.people?.map((p) => p.id).sort()).toEqual([ids.bruno, ids.carla].sort())
    // And can still change it.
    await carla.call('renameChannel', { id: v, name: 'vendas-sul' })
    expect((await snap(carla)).conversations.find((c) => c.id === v)?.name).toBe('vendas-sul')
  })
})
