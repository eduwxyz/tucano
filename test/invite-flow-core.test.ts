// An invite from start to end over the real core (fake engines), as a server meets it: whom it's for, what its
// page shows before anyone comes in, another link for it, the person coming in with what they do and their
// language, the Tuca's welcome waiting in their DM, and the one who invited them told. The describes build on
// each other; the time-bound parts (a week, two weeks) run on a database of their own at the end.
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Inbox, Invite, InviteInfo, Message, Person, Settings } from '../src/shared/types'
import type { CoreEvent } from '../src/shared/rpc'
import { Db } from '../src/core/db'
import { hashSecret, INVITE_DAYS, JOINED_NOTICE_DAYS, People } from '../src/core/people'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let ana: Client // the owner
let bruno: Client // a member
let carla: Client // an admin
const ids = { ana: '', bruno: '', carla: '', julia: '' }
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)
const until = async (ok: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}
type Snap = { agents: Agent[]; conversations: Conversation[]; messages: Message[]; settings: Settings; inbox: Inbox; you: string; people: Person[] }
const snap = (c: Client): Promise<Snap> => c.call<Snap>('snapshot')
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const info = async (code: string): Promise<InviteInfo> => (await core.ask<{ data: InviteInfo }>({ type: 'invite-info', code }, 'invite-info-result')).data
const join = async (code: string, name: string, more: { about?: string; lang?: string } = {}): Promise<{ person?: Person; error?: string }> =>
  (await core.ask<{ data: { person?: Person; error?: string } }>({ type: 'join', code, name, ...more }, 'join-result')).data
const kinds = (c: Client): string[] => c.events.map((e: CoreEvent) => e.type)

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  ids.ana = (await snap(ana)).you
  await ana.call('updateSettings', { patch: { workspaceLabel: 'Costa & Lima', onboarding: { done: true } } })
  // The owner's introduction is over: the Tuca is there to welcome whoever comes in.
  await until(async () => (await snap(ana)).agents.some((a) => a.kind === 'tuca'))
  for (const [who, role] of [
    ['bruno', 'member'],
    ['carla', 'admin']
  ] as const) {
    const { code } = await ana.call<{ code: string }>('createInvite', { role })
    const r = await join(code, who === 'bruno' ? 'Bruno' : 'Carla')
    if (!r.person) throw new Error(r.error)
    ids[who] = r.person.id
  }
  bruno = core.connect(ids.bruno)
  carla = core.connect(ids.carla)
}, 60_000)
afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  try {
    rmSync(core.dataDir, { recursive: true, force: true })
  } catch {} // Windows: still open
  expect(crashes).toEqual([])
})

let code = ''
let inviteId = ''
describe('an invite for someone by name', () => {
  it('keeps the name, and refuses one that is someone else’s here or too long', async () => {
    ;({ code } = await ana.call<{ code: string }>('createInvite', { role: 'member', name: '  Júlia ', about: 'cuida do comercial' }))
    const mine = (await ana.call<Invite[]>('listInvites')).find((i) => i.name === 'Júlia')!
    expect(mine).toMatchObject({ role: 'member', about: 'cuida do comercial', name: 'Júlia', createdBy: ids.ana })
    inviteId = mine.id
    expect(await err(ana.call('createInvite', { role: 'member', name: 'bruno' }))).toMatch(/com esse nome|already/)
    expect(await err(ana.call('createInvite', { role: 'member', name: 'Lia' }))).toMatch(/com esse nome|already/) // an agent's
    expect(await err(ana.call('createInvite', { role: 'member', name: 'x'.repeat(61) }))).toMatch(/60/)
  })

  it('tells the admins it changed, and no one else', async () => {
    const before = { ana: kinds(ana).length, carla: kinds(carla).length, bruno: kinds(bruno).length }
    await ana.call('createInvite', { role: 'member', about: 'só pra ver' })
    await until(() => kinds(carla).slice(before.carla).includes('invites'))
    expect(kinds(ana).slice(before.ana)).toContain('invites')
    expect(kinds(bruno).slice(before.bruno)).not.toContain('invites')
  })
})

describe("the invite's page, before anyone comes in", () => {
  it('shows the team, who invited and whom for, who is here and the agents, the Tuca first', async () => {
    const i = await info(code)
    expect(i).toMatchObject({ team: 'Costa & Lima', by: 'Ana', name: 'Júlia', about: 'cuida do comercial', role: 'member', access: 'all' })
    expect(i.people!.map((p) => p.name)).toEqual(expect.arrayContaining(['Ana', 'Bruno', 'Carla']))
    expect(i.agents![0]).toMatchObject({ name: 'Tuca', tuca: true })
    expect(i.agents!.length).toBeGreaterThan(1)
    expect(i.agents!.length).toBeLessThanOrEqual(6)
    expect(i.leve).toBeUndefined()
  })

  it('shows only the agents the invite lets them see', async () => {
    const lia = (await snap(ana)).agents.find((a) => a.handle === 'lia')!
    const { code: picked } = await ana.call<{ code: string }>('createInvite', { role: 'member', access: { mode: 'picked', sectors: [], agents: [lia.id], channels: [] } })
    const i = await info(picked)
    expect(i.access).toBe('picked')
    expect(i.agents!.map((a) => a.name)).toEqual(['Tuca', lia.name])
  })

  it('shows nothing for a code that lets no one in', async () => {
    expect(await info('made-up')).toEqual({})
    expect(await info('')).toEqual({})
  })
})

describe('another link for the same invite', () => {
  let renewed = ''
  it('is an admin’s: a member is refused, and an admin can’t renew an invite to be an admin', async () => {
    expect(await err(bruno.call('renewInvite', { id: inviteId }))).toMatch(/admin/i)
    const admins = await ana.call<{ code: string }>('createInvite', { role: 'admin' })
    const adminInvite = (await ana.call<Invite[]>('listInvites')).find((i) => i.role === 'admin' && !i.usedAt)!
    expect(admins.code).toBeTruthy()
    expect(await err(carla.call('renewInvite', { id: adminInvite.id }))).not.toBe('ok')
  })

  it('stops the old link, says the same with the new one, and is made by whoever renewed it', async () => {
    const r = await carla.call<{ id: string; code: string; expiresAt: number }>('renewInvite', { id: inviteId })
    expect(r.id).not.toBe(inviteId)
    expect(r.expiresAt).toBeGreaterThan(Date.now() + (INVITE_DAYS - 1) * 86_400_000)
    expect(await info(code)).toEqual({})
    expect((await join(code, 'Júlia')).error).toBeTruthy()
    const list = await ana.call<Invite[]>('listInvites')
    expect(list.find((i) => i.id === inviteId)).toBeUndefined()
    expect(list.find((i) => i.id === r.id)).toMatchObject({ name: 'Júlia', about: 'cuida do comercial', role: 'member', createdBy: ids.carla })
    expect(await info(r.code)).toMatchObject({ by: 'Carla', name: 'Júlia', about: 'cuida do comercial' })
    renewed = r.code
    inviteId = r.id
  })

  it('(then) the person comes in with the new link, in their own words and language', async () => {
    const before = core.toMain.length
    const r = await join(renewed, 'Júlia', { about: 'vendas e parcerias', lang: 'en' })
    expect(r.person).toMatchObject({ name: 'Júlia', role: 'member', about: 'vendas e parcerias' })
    ids.julia = r.person!.id
    // Whoever invited them (Carla renewed it) is told, and no one else.
    const told = core.toMain.slice(before).find((m) => m['type'] === 'notify')
    expect(told).toMatchObject({ title: 'Júlia entrou no time', to: [ids.carla] })
  })

  it('a link already used is refused', async () => {
    expect(await err(ana.call('renewInvite', { id: inviteId }))).not.toBe('ok')
  })
})

describe('someone who just came in', () => {
  let julia: Client
  beforeAll(() => {
    julia = core.connect(ids.julia)
  })

  it('reads the app in the language of the page, starts on the welcome once, and skips the introduction', async () => {
    const s = await snap(julia)
    expect(s.settings.language).toBe('en')
    expect(s.settings.onboarding).toMatchObject({ done: true, tour: { done: ['first'] }, guest: { by: 'Carla', byId: ids.carla, about: 'vendas e parcerias' } })
    expect(s.settings.onboarding?.guest?.landed).toBeUndefined()
  })

  it("finds the Tuca's welcome in their own DM: one message, no run, in their language", async () => {
    const s = await snap(julia)
    const tuca = s.agents.find((a) => a.kind === 'tuca')!
    const dm = s.conversations.find((c) => c.kind === 'dm' && c.name === tuca.id && c.owner === ids.julia)!
    expect(dm).toBeTruthy()
    const msgs = s.messages.filter((m) => m.conversationId === dm.id)
    expect(msgs).toHaveLength(1)
    expect(msgs[0]!.author).toEqual({ kind: 'agent', id: tuca.id })
    expect(msgs[0]!.run).toBeUndefined()
    expect(msgs[0]!.text).toContain('Hi, Júlia! Glad to have you on the Costa & Lima team.')
    expect(msgs[0]!.text).toContain('Carla invited you.')
    expect(msgs[0]!.text).toContain('What you do here: vendas e parcerias.')
    expect(msgs[0]!.text).toMatch(/Who's here already: .*Ana/)
    // Nobody else reads it, the owner included.
    expect((await snap(ana)).conversations.some((c) => c.id === dm.id)).toBe(false)
    // And the welcome went in their language only: the Tucano still speaks Portuguese to the others.
    expect((await snap(ana)).settings.language ?? 'pt').toBe('pt')
  })
})

describe('the inbox of whoever invited them', () => {
  it('has "<Nome> entrou no time" for the one who made the invite only', async () => {
    expect((await snap(carla)).inbox.joined).toEqual([{ personId: ids.julia, at: expect.any(Number) }])
    // Ana made the invites Bruno and Carla came in with: those are hers, Júlia's isn't.
    expect((await snap(ana)).inbox.joined?.map((j) => j.personId).sort()).toEqual([ids.bruno, ids.carla].sort())
    expect((await snap(bruno)).inbox.joined).toBeUndefined()
  })

  it('is gone once dismissed, and stays gone', async () => {
    await carla.call('joinedNoticeSeen', { personId: ids.julia })
    expect((await snap(carla)).inbox.joined).toBeUndefined()
    expect((await carla.call<Inbox>('inbox')).joined).toBeUndefined()
  })
})

describe('in time', () => {
  const setup = (): { db: Db; people: People; owner: Person } => {
    const db = new Db(':memory:')
    db.renamePerson(db.ownerId(), 'Ana', false)
    return { db, people: new People(db), owner: db.owner() }
  }

  it("an invite past its week, or used, shows nothing on its page; another link brings it back", () => {
    const { people, owner } = setup()
    const settings = { workspaceLabel: 'Costa & Lima' }
    const old = people.createInvite(owner, { role: 'member', name: 'Júlia' }, 1_000)
    expect(people.inviteInfo(old.code, settings, 2_000)).toMatchObject({ name: 'Júlia', team: 'Costa & Lima' })
    const late = 1_000 + INVITE_DAYS * 86_400_000 + 1
    expect(people.inviteInfo(old.code, settings, late)).toEqual({})
    const id = hashSecret(old.code)
    const again = people.renewInvite(owner, id, late)
    expect(people.inviteInfo(again.code, settings, late + 1)).toMatchObject({ name: 'Júlia' })
    const joined = people.join(again.code, 'Júlia', late + 2)
    expect('person' in joined).toBe(true)
    expect(people.inviteInfo(again.code, settings, late + 3)).toEqual({})
  })

  it('"<Nome> entrou no time" waits two weeks, and not for someone who left since', () => {
    const { db, people, owner } = setup()
    const t0 = Date.now() - (JOINED_NOTICE_DAYS - 1) * 86_400_000
    const a = people.join(people.createInvite(owner, { role: 'member' }, t0).code, 'Bia', t0)
    const b = people.join(people.createInvite(owner, { role: 'member' }, t0).code, 'Caio', t0)
    if (!('person' in a) || !('person' in b)) throw new Error('not in')
    expect(people.inbox(owner).joined?.map((j) => j.personId).sort()).toEqual([a.person.id, b.person.id].sort())
    // Past two weeks: gone.
    expect(people.inbox(owner, t0 + (JOINED_NOTICE_DAYS + 1) * 86_400_000).joined).toBeUndefined()
    // Someone who left since: gone.
    db.removePerson(b.person.id)
    expect(people.inbox(owner).joined).toEqual([{ personId: a.person.id, at: t0 }])
  })
})

it('carries verified emails through the core and keeps them out of other members’ snapshots and events', async () => {
  const email = 'bia@example.org'
  const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member', email: 'Bia@Example.org' })
  expect((await info(code)).email).toBe(email)
  expect(await join(code, 'Bia')).toHaveProperty('error')
  const { data } = await core.ask<{ data: { person: Person } }>({ type: 'join', code, name: 'Bia', email }, 'join-result')
  const id = data.person.id
  expect(data.person.email).toBe(email)
  const person = async (client: Client) => (await snap(client)).people.find((p) => p.id === id)
  expect((await person(carla))?.email).toBe(email)
  expect((await person(core.connect(id)))?.email).toBe(email)
  expect(await person(bruno)).not.toHaveProperty('email')
  const event = bruno.events.findLast((e) => e.type === 'people')
  expect(event?.type === 'people' && event.people.find((p) => p.id === id)).not.toHaveProperty('email')
  const emailReminderAt = Date.now() + 7 * 86_400_000
  await bruno.call('updateSettings', { patch: { emailReminderAt } })
  expect((await snap(bruno)).settings.emailReminderAt).toBe(emailReminderAt)
  expect((await snap(ana)).settings.emailReminderAt).toBeUndefined()
})
