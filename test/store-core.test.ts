// Adding from the store (src/core/store.ts), on a database the test throws away: what an item
// becomes here, and what it never touches.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CATALOG } from '../src/shared/connector-catalog'
import { setLang } from '../src/shared/lang'
import { storeItem, storeItems } from '../src/shared/store'
import { describeSchedule, nextRun, type Agent, type Routine } from '../src/shared/types'
import { Db } from '../src/core/db'
import { People, personHandles } from '../src/core/people'
import { NEEDS, admit } from '../src/core/policy-people'
import { Routines } from '../src/core/routines'
import { addFromStore, giveAwaited, reviewFromStore, turnRoutinesOn, type StoreAdd } from '../src/core/store'
import { exportTeam, importTeam } from '../src/core/team'

// The Loja over the test catalog: the one the app ships is empty while its items are chosen (test/fixtures/store.ts).
vi.mock('../src/shared/store', async (original) => ({ ...(await original<typeof import('../src/shared/store')>()), ...(await import('./fixtures/store')).fixtureStore() }))

const fresh = (): Db => new Db(join(mkdtempSync(join(tmpdir(), 'tucano-store-')), 'test.db'))
const start = { modelId: 'haiku', limit: 3_000_000 } satisfies Partial<StoreAdd>
const agent = (id: string, handle: string, extra: Partial<Agent> = {}): Agent => ({ id, name: handle, handle, role: '', color: 'sky', instructions: 'As it was.', modelId: 'opus', effort: 'high', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
// A connector as the catalog adds it (its address is how the app knows which entry it came from).
const connect = (db: Db, id: string, entry: string, scope?: 'person'): void => {
  const e = CATALOG.find((x) => x.id === entry)!
  db.saveConnector({ id, name: e.name, kind: e.local ? 'stdio' : 'remote', ...(e.local ? { command: e.local.command, args: e.local.args } : { url: e.url }), auth: 'oauth', ...(scope ? { scope } : {}) })
}

const SOLO = 'notas-pro-contador' // Duda, one agent
const TEAM = 'contabilidade' // Bia, Caio, Lia and Rui, with #fechamento

afterEach(() => setLang('pt'))

describe('adding from the store', () => {
  it('makes a single agent with its DM, its routine off and nothing switched on', () => {
    const db = fresh()
    const item = storeItem(SOLO)!
    const duda = item.agents[0]!
    const r = addFromStore(db, { item: SOLO, ...start })
    expect(r.agents).toHaveLength(1)
    const made = db.agent(r.agents[0]!)!
    expect(made).toMatchObject({ name: 'Duda', handle: 'duda', role: duda.role(), color: duda.color, instructions: duda.instructions(), modelId: 'haiku', effort: 'medium', limit: 3_000_000, computer: false, web: true, archived: false, grants: {}, owner: db.ownerId() })
    // Its DM with whoever added it is where it lands, and where its routine posts.
    expect(db.conversation(r.conversation)).toMatchObject({ kind: 'dm', name: made.id, owner: db.ownerId() })
    expect(r.conversations).toEqual([r.conversation])
    expect(r.channel).toBeUndefined()
    expect(db.conversations().filter((c) => c.kind === 'channel').map((c) => c.name)).not.toContain('fechamento')
    const routine = db.routines().find((x) => x.agentId === made.id)!
    expect(routine).toMatchObject({ name: duda.routines[0]!.name(), prompt: duda.routines[0]!.prompt(), conversationId: r.conversation, enabled: false, owner: db.ownerId(), schedule: duda.routines[0]!.schedule })
    expect(routine.nextAt).toBeUndefined()
    expect(r.routines).toEqual([routine.id])
    expect(describeSchedule(routine.schedule)).toBe('Todo dia 1 do mês às 8h')
    expect(r.handles).toEqual({})
  })

  it('makes a whole team in a channel of its own, with every routine there and off', () => {
    const db = fresh()
    const item = storeItem(TEAM)!
    const r = addFromStore(db, { item: TEAM, ...start })
    expect(r.agents.map((id) => db.agent(id)!.handle)).toEqual(['bia', 'caio', 'lia', 'rui'])
    const channel = db.conversation(r.conversation)!
    expect(channel).toMatchObject({ kind: 'channel', name: 'fechamento', topic: item.channel!.topic(), createdBy: db.ownerId() })
    expect([...channel.members].sort()).toEqual([...r.agents].sort())
    expect(r.channel).toBe('fechamento')
    expect(r.conversations).toEqual([channel.id]) // no DM is made when the team has its channel
    const routines = db.routines()
    expect(routines).toHaveLength(item.agents.flatMap((a) => a.routines).length)
    for (const x of routines) expect(x).toMatchObject({ conversationId: channel.id, enabled: false, owner: db.ownerId() })
    expect(routines.map((x) => x.schedule.monthDay).sort((a, b) => a! - b!)).toEqual([1, 5, 10, 20])
    expect(r.agents.every((id) => db.agent(id)!.computer === false)).toBe(true)
  })

  it('brings one of a team alone: no channel, its routine in the DM', () => {
    const db = fresh()
    const r = addFromStore(db, { item: TEAM, handles: ['caio'], ...start })
    expect(r.agents).toHaveLength(1)
    const caio = db.agent(r.agents[0]!)!
    expect(caio.handle).toBe('caio')
    expect(db.agents().map((a) => a.handle)).toEqual(['caio'])
    expect(db.conversations().some((c) => c.kind === 'channel' && c.name === 'fechamento')).toBe(false)
    expect(db.conversation(r.conversation)).toMatchObject({ kind: 'dm', name: caio.id })
    expect(db.routines()).toHaveLength(1)
    expect(db.routines()[0]).toMatchObject({ agentId: caio.id, conversationId: r.conversation, enabled: false })
    expect(r.channel).toBeUndefined()
  })

  it('brings a part of a team into the channel, and only their routines', () => {
    const db = fresh()
    const r = addFromStore(db, { item: TEAM, handles: ['rui', 'bia'], ...start })
    expect(r.agents.map((id) => db.agent(id)!.handle)).toEqual(['bia', 'rui']) // in the item's order
    expect(db.conversation(r.conversation)!.members).toHaveLength(2)
    expect(db.routines().map((x) => db.agent(x.agentId)!.handle).sort()).toEqual(['bia', 'rui'])
    expect(() => addFromStore(db, { item: TEAM, handles: [], ...start })).toThrow('Escolha pelo menos um agente.')
    expect(() => addFromStore(db, { item: TEAM, handles: ['ninguem'], ...start })).toThrow('Escolha pelo menos um agente.')
  })

  it('gives another @ when the one asked is taken, and never touches the agent that has it', () => {
    const db = fresh()
    db.saveAgent(agent('mine', 'bia', { name: 'Bia', archived: true })) // an archived agent keeps its @
    const before = db.agent('mine')
    const r = addFromStore(db, { item: TEAM, ...start })
    expect(r.handles).toEqual({ bia: 'bia-2' })
    expect(r.agents.map((id) => db.agent(id)!.handle)).toEqual(['bia-2', 'caio', 'lia', 'rui'])
    expect(db.agent('mine')).toEqual(before)
    expect(db.conversation(r.conversation)!.members).not.toContain('mine')
    expect(db.routines().some((x) => x.agentId === 'mine')).toBe(false)
  })

  it('gives the channel another #name when there is one already, and leaves that one alone', () => {
    const db = fresh()
    db.saveAgent(agent('old', 'antigo'))
    db.createConversation({ id: 'c1', kind: 'channel', name: 'fechamento', members: ['old'] })
    const r = addFromStore(db, { item: TEAM, ...start })
    expect(r.channel).toBe('fechamento-2')
    expect(db.conversation(r.conversation)!.name).toBe('fechamento-2')
    expect(db.conversation('c1')!.members).toEqual(['old'])
    expect(db.routines().every((x) => x.conversationId === r.conversation)).toBe(true)
  })

  it('adds the same item twice as a second agent, the first as it was', () => {
    const db = fresh()
    const one = addFromStore(db, { item: SOLO, ...start })
    db.saveAgent({ ...db.agent(one.agents[0]!)!, instructions: 'Mudei as instruções.' })
    const first = db.agent(one.agents[0]!)
    const firstRoutines = db.routines()
    const two = addFromStore(db, { item: SOLO, ...start })
    expect(two.agents[0]).not.toBe(one.agents[0])
    expect(two.handles).toEqual({ duda: 'duda-2' })
    expect(two.conversation).not.toBe(one.conversation)
    expect(db.agent(one.agents[0]!)).toEqual(first)
    expect(db.routines().filter((x) => x.agentId === one.agents[0])).toEqual(firstRoutines)
    expect(db.routines()).toHaveLength(2)
    // A team twice: four more agents and a second channel.
    const a = addFromStore(db, { item: TEAM, ...start })
    const b = addFromStore(db, { item: TEAM, ...start })
    expect(b.channel).toBe('fechamento-2')
    expect(b.handles).toEqual({ bia: 'bia-2', caio: 'caio-2', lia: 'lia-2', rui: 'rui-2' })
    expect(db.conversation(a.conversation)!.members).toHaveLength(4)
    expect(new Set([...a.agents, ...b.agents]).size).toBe(8)
  })

  it('grants a need on every connector here that serves it, and says which needs have none', () => {
    const db = fresh()
    connect(db, 'gm', 'gmail')
    connect(db, 'ms', 'microsoft-365') // mail, files and spreadsheets at once
    db.saveConnector({ id: 'lin', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'oauth' })
    const r = addFromStore(db, { item: TEAM, ...start })
    const by = (h: string): Agent => db.agents().find((a) => a.handle === h)!
    // Caio only reads the mail and writes files and spreadsheets: the one connector that serves all three keeps the wider.
    expect(by('caio').grants).toEqual({ gm: 'read', ms: 'read_write' })
    expect(by('bia').grants).toEqual({ gm: 'read_write', ms: 'read_write' })
    expect(by('rui').grants).toEqual({ ms: 'read' })
    expect(r.missing).toEqual([])

    const bare = fresh()
    connect(bare, 'gm', 'gmail')
    const left = addFromStore(bare, { item: TEAM, ...start })
    expect(left.missing.sort()).toEqual(['files', 'sheets'])
    expect(bare.agents().find((a) => a.handle === 'lia')!.grants).toEqual({}) // files and spreadsheets: nothing here serves them
    expect(bare.agents().find((a) => a.handle === 'bia')!.grants).toEqual({ gm: 'read_write' })
    expect(addFromStore(fresh(), { item: SOLO, ...start }).missing).toEqual(['email', 'files', 'sheets'])
  })

  it('grants on a connector that is each person’s too: the level is the agent’s, the account stays each one’s', () => {
    const db = fresh()
    connect(db, 'gm', 'gmail', 'person')
    const r = addFromStore(db, { item: SOLO, ...start })
    expect(db.agent(r.agents[0]!)!.grants).toEqual({ gm: 'read_write' })
    expect(db.connectorAccounts('gm')).toEqual([]) // no one's account came connected
    expect(r.missing).toEqual(['files', 'sheets'])
  })

  it('writes the English texts when the app is in English', () => {
    setLang('en')
    const db = fresh()
    const item = storeItem(TEAM)!
    const r = addFromStore(db, { item: TEAM, ...start })
    const bia = db.agent(r.agents[0]!)!
    expect(bia.role).toBe('Documents')
    expect(bia.instructions).toContain("You take care of the documents the firm's clients send every month.")
    expect(db.conversation(r.conversation)!.topic).toBe("Each client's month-end")
    expect(db.routines().map((x) => x.name)).toContain('Ask for the documents')
    expect(db.routines().find((x) => x.name === 'Ask for the documents')!.prompt).toBe(item.agents[0]!.routines[0]!.prompt())
    expect(() => addFromStore(db, { item: 'nope', ...start })).toThrow("That item isn't in the Store any more.")
  })

  it('is whoever adds it who owns what comes in', () => {
    const db = fresh()
    const people = new People(db)
    const r1 = people.join(people.createInvite(db.owner(), { role: 'admin' }).code, 'Dani')
    if (!('person' in r1)) throw new Error(r1.error)
    const dani = r1.person
    const solo = addFromStore(db, { item: SOLO, by: dani.id, ...start })
    expect(db.agent(solo.agents[0]!)!.owner).toBe(dani.id)
    expect(db.conversationOwner(solo.conversation)).toMatchObject({ kind: 'dm', owner: dani.id })
    expect(db.routines()[0]!.owner).toBe(dani.id)
    const team = addFromStore(db, { item: TEAM, by: dani.id, ...start })
    expect(db.conversation(team.conversation)!.createdBy).toBe(dani.id)
  })

  it('in a Tucano with people, never takes a person’s @ and refuses a person’s name before making anything', () => {
    const db = fresh()
    db.renamePerson(db.ownerId(), 'Ana')
    const people = new People(db)
    for (const name of ['Bia Souza', 'Rui']) {
      const r = people.join(people.createInvite(db.owner(), { role: 'member' }).code, name)
      if (!('person' in r)) throw new Error(r.error)
    }
    const called = db.people().flatMap((p) => Object.values(personHandles(p)))
    const guard = { taken: called, refuse: (a: { name: string; handle: string }) => people.agentNameError(a) }
    // Rui is a person here: the whole team is refused, with a way out, and nothing was made.
    expect(() => addFromStore(db, { item: TEAM, ...start, ...guard })).toThrow('Já tem uma pessoa chamada Rui aqui. Dê outro nome e outro @ ao agente. Desmarque Rui pra criar os outros.')
    expect(db.agents()).toEqual([])
    expect(db.routines()).toEqual([])
    expect(db.conversations().filter((c) => c.kind === 'channel' && c.name === 'fechamento')).toEqual([])
    // Without him, the others come in; @bia would call Bia Souza, so the agent gets another.
    const r = addFromStore(db, { item: TEAM, handles: ['bia', 'caio', 'lia'], ...start, ...guard })
    expect(r.handles).toEqual({ bia: 'bia-2' })
    expect(r.agents).toHaveLength(3)
  })

  it('is an admin’s to do, like creating an agent', () => {
    expect(NEEDS.addFromStore).toBe('admin')
    expect(NEEDS.addFromStore).toBe(NEEDS.saveAgent)
    const db = fresh()
    const people = new People(db)
    const join1 = (name: string, role: 'member' | 'admin') => {
      const r = people.join(people.createInvite(db.owner(), { role }).code, name)
      if (!('person' in r)) throw new Error(r.error)
      return r.person
    }
    expect(() => admit(join1('Bento', 'member'), 'addFromStore')).toThrow('Só um admin pode fazer isso.')
    expect(() => admit(join1('Dani', 'admin'), 'addFromStore')).not.toThrow()
    expect(() => admit(db.owner(), 'addFromStore')).not.toThrow()
  })

  it('leaves importing a team file as it was', () => {
    // The helper the two share (a person's DM with an agent) is found, not made twice.
    const db = fresh()
    const r = addFromStore(db, { item: SOLO, ...start })
    const file = ['```json tucano-team', JSON.stringify({ version: 1, agents: [], skills: [], channels: [], routines: [{ name: 'Outra', agent: 'duda', where: 'dm', prompt: 'Faça.', schedule: { days: [1], time: '09:00' } }] }), '```'].join('\n')
    expect(importTeam(db, file, 1)).toBe('Importei 1 rotina (desligadas).')
    expect(db.routines().find((x) => x.name === 'Outra')!.conversationId).toBe(r.conversation)
    expect(db.conversations().filter((c) => c.kind === 'dm')).toHaveLength(1)
  })

  it('works for every item the store holds', () => {
    for (const lang of ['pt', 'en'] as const) {
      setLang(lang)
      for (const item of [...storeItems('agent'), ...storeItems('team')]) {
        const db = fresh()
        const r = addFromStore(db, { item: item.id, ...start })
        expect(r.agents, item.id).toHaveLength(item.agents.length)
        expect(db.routines(), item.id).toHaveLength(item.agents.flatMap((a) => a.routines).length)
        expect(db.routines().every((x) => !x.enabled), item.id).toBe(true)
        expect(db.conversation(r.conversation)?.kind, item.id).toBe(item.agents.length > 1 && item.channel ? 'channel' : 'dm')
      }
    }
  })
})

// "The person adds an agent and that's it": what it needs and isn't connected yet is remembered, and
// its access comes by itself the day a connector for it exists here.
describe('access that arrives by itself', () => {
  const by = (db: Db, handle: string): Agent => db.agents().find((a) => a.handle === handle)!

  it('remembers, on the agent, each need nothing here serves, with its level', () => {
    const db = fresh()
    connect(db, 'gm', 'gmail')
    const r = addFromStore(db, { item: TEAM, ...start })
    expect(r.missing.sort()).toEqual(['files', 'sheets'])
    expect(by(db, 'bia').awaits).toEqual([{ service: 'sheets', level: 'read_write' }])
    expect(by(db, 'caio').awaits).toEqual([{ service: 'files', level: 'read_write' }, { service: 'sheets', level: 'read_write' }])
    expect(by(db, 'lia').awaits).toEqual([{ service: 'files', level: 'read' }, { service: 'sheets', level: 'read_write' }])
    expect(by(db, 'rui').awaits).toEqual([{ service: 'sheets', level: 'read' }])
    // The same through one agent's own read, and nothing else about the agent changed for it.
    expect(db.agent(by(db, 'rui').id)!.awaits).toEqual([{ service: 'sheets', level: 'read' }])
    expect(by(db, 'caio').grants).toEqual({ gm: 'read' })
  })

  it('remembers nothing when everything was connected', () => {
    const db = fresh()
    connect(db, 'gm', 'gmail')
    connect(db, 'ms', 'microsoft-365')
    const r = addFromStore(db, { item: TEAM, ...start })
    expect(r.missing).toEqual([])
    expect(db.agents().every((a) => a.awaits === undefined)).toBe(true)
    expect(db.awaited()).toEqual({})
    expect(giveAwaited(db)).toEqual([])
    // An agent that needs no service at all waits for none either.
    const webOnly = storeItems('agent').find((i) => i.agents[0]!.needs.length === 0)!
    const bare = fresh()
    expect(bare.agent(addFromStore(bare, { item: webOnly.id, ...start }).agents[0]!)!.awaits).toBeUndefined()
  })

  it('gives each waiting agent the level it asked for when a connector for the service comes, and stops the wait', () => {
    const db = fresh()
    addFromStore(db, { item: TEAM, ...start })
    expect(giveAwaited(db)).toEqual([]) // nothing came yet
    connect(db, 'sh', 'google-sheets')
    const given = giveAwaited(db)
    expect(given.map((g) => g.name).sort()).toEqual(['Bia', 'Caio', 'Lia', 'Rui'])
    expect(given.every((g) => g.services.join() === 'sheets' && g.connectors.join() === 'Google Sheets')).toBe(true)
    expect(by(db, 'bia').grants).toEqual({ sh: 'read_write' })
    expect(by(db, 'rui').grants).toEqual({ sh: 'read' }) // Rui only reads the spreadsheets
    expect(by(db, 'rui').awaits).toBeUndefined()
    expect(by(db, 'bia').awaits).toEqual([{ service: 'email', level: 'read_write' }])
    expect(by(db, 'lia').awaits).toEqual([{ service: 'files', level: 'read' }])
    // Once: asked again with nothing new, nothing happens.
    expect(giveAwaited(db)).toEqual([])
    // One connector that serves two of an agent's needs gives the wider of the two, on that connector.
    connect(db, 'ms', 'microsoft-365')
    expect(giveAwaited(db).map((g) => [g.name, g.services]).sort()).toEqual([['Bia', ['email']], ['Caio', ['email', 'files']], ['Lia', ['files']]])
    expect(by(db, 'caio').grants).toEqual({ sh: 'read_write', ms: 'read_write' }) // mail to read, files to write
    expect(by(db, 'lia').grants).toEqual({ sh: 'read_write', ms: 'read' })
    expect(db.awaited()).toEqual({})
  })

  it('never lowers an access the agent already has', () => {
    const db = fresh()
    addFromStore(db, { item: TEAM, handles: ['caio'], ...start }) // waits to read the mail
    const caio = by(db, 'caio')
    connect(db, 'gm', 'gmail')
    db.saveAgent({ ...caio, grants: { gm: 'read_write' } }) // given by hand, wider, before the wait was looked at
    expect(giveAwaited(db).map((g) => g.services)).toEqual([['email']])
    expect(by(db, 'caio').grants).toEqual({ gm: 'read_write' })
    expect(by(db, 'caio').awaits).toEqual([{ service: 'files', level: 'read_write' }, { service: 'sheets', level: 'read_write' }])
  })

  it('gives it once: what the person takes away afterwards does not come back', () => {
    const db = fresh()
    const r = addFromStore(db, { item: SOLO, ...start })
    connect(db, 'gm', 'gmail')
    giveAwaited(db)
    expect(db.agent(r.agents[0]!)!.grants).toEqual({ gm: 'read_write' })
    // The person lowers it, then takes it away: another connector for the mail changes nothing.
    db.saveAgent({ ...db.agent(r.agents[0]!)!, grants: { gm: 'read' } })
    expect(giveAwaited(db)).toEqual([])
    expect(db.agent(r.agents[0]!)!.grants).toEqual({ gm: 'read' })
    db.saveAgent({ ...db.agent(r.agents[0]!)!, grants: { gm: 'none' } })
    connect(db, 'ol', 'outlook') // mail and files
    expect(giveAwaited(db).map((g) => g.services)).toEqual([['files']]) // the files it still waited for; the mail was settled
    expect(db.agent(r.agents[0]!)!.grants).toEqual({ gm: 'none', ol: 'read_write' })
    expect(db.agent(r.agents[0]!)!.awaits).toEqual([{ service: 'sheets', level: 'read_write' }])
    // Saving the agent, as its page does with what it read, neither brings a wait back nor drops one.
    db.saveAgent({ ...db.agent(r.agents[0]!)!, awaits: [{ service: 'email', level: 'read_write' }], role: 'Outra' })
    expect(db.agent(r.agents[0]!)!.awaits).toEqual([{ service: 'sheets', level: 'read_write' }])
  })

  it('gives it on a connector that is each person’s too, and connects no one’s account', () => {
    const db = fresh()
    const r = addFromStore(db, { item: SOLO, ...start })
    connect(db, 'gm', 'gmail', 'person')
    expect(giveAwaited(db)).toMatchObject([{ agent: r.agents[0], services: ['email'], connectors: ['Gmail'] }])
    expect(db.agent(r.agents[0]!)!.grants).toEqual({ gm: 'read_write' })
    expect(db.connectorAccounts('gm')).toEqual([])
  })

  it('leaves an archived agent waiting, and gives it when it is back', () => {
    const db = fresh()
    const r = addFromStore(db, { item: SOLO, ...start })
    db.saveAgent({ ...db.agent(r.agents[0]!)!, archived: true })
    connect(db, 'gm', 'gmail')
    expect(giveAwaited(db)).toEqual([])
    expect(db.agent(r.agents[0]!)!.grants).toEqual({})
    expect(db.agent(r.agents[0]!)!.awaits).toHaveLength(3)
    db.saveAgent({ ...db.agent(r.agents[0]!)!, archived: false })
    expect(giveAwaited(db).map((g) => g.services)).toEqual([['email']])
    expect(db.agent(r.agents[0]!)!.grants).toEqual({ gm: 'read_write' })
  })

  it('forgets the wait of an agent deleted for good, and touches no agent that came another way', () => {
    const db = fresh()
    const r = addFromStore(db, { item: SOLO, ...start })
    db.saveAgent(agent('mine', 'meu', { grants: {} }))
    db.saveAgent({ ...db.agent(r.agents[0]!)!, archived: true })
    db.retireAgent(r.agents[0]!)
    expect(db.awaited()).toEqual({})
    connect(db, 'gm', 'gmail')
    expect(giveAwaited(db)).toEqual([])
    expect(db.agent('mine')!.grants).toEqual({}) // an agent made by hand gets nothing by itself
    expect(db.agent('mine')!.awaits).toBeUndefined()
  })

  it('stays out of a team file, and importing one is as it was', () => {
    const db = fresh()
    addFromStore(db, { item: SOLO, ...start })
    const file = exportTeam(db)
    expect(file).not.toMatch(/awaits|storeAwaited|"service"/)
    const other = fresh()
    connect(other, 'gm', 'gmail')
    expect(importTeam(other, file, 1)).toBe('Importei 1 agente, 1 rotina (desligadas).')
    // An imported agent is not a store agent: it waits for nothing, and nothing arrives for it.
    expect(other.agents()[0]!.awaits).toBeUndefined()
    expect(giveAwaited(other)).toEqual([])
    expect(other.agents()[0]!.grants).toEqual({})
  })
})

// The review asks the core, and the add makes what the core said: one plan, read twice.
describe('what the review is told', () => {
  it('is what adding then does, with people here: a person’s @, a closed channel’s #name, a name refused', () => {
    const db = fresh()
    db.renamePerson(db.ownerId(), 'Ana')
    const people = new People(db)
    for (const name of ['Bia Souza', 'Rui']) {
      const r = people.join(people.createInvite(db.owner(), { role: 'member' }).code, name)
      if (!('person' in r)) throw new Error(r.error)
    }
    // A closed channel only its people read, with the #name the team's channel asks for.
    db.createConversation({ id: 'closed', kind: 'channel', name: 'fechamento', members: [], people: [{ id: db.people()[1]!.id, since: 0 }] })
    db.saveAgent(agent('old', 'lia', { archived: true }))
    connect(db, 'gm', 'gmail')
    const guard = { taken: db.people().flatMap((p) => Object.values(personHandles(p))), refuse: (a: { name: string; handle: string }) => people.agentNameError(a) }

    const review = reviewFromStore(db, { item: TEAM, ...guard })
    expect(review).toEqual({
      handles: { bia: 'bia-2', caio: 'caio', lia: 'lia-2', rui: 'rui-2' },
      refused: { rui: 'Já tem uma pessoa chamada Rui aqui. Dê outro nome e outro @ ao agente.' },
      channel: 'fechamento-2',
      missing: ['sheets', 'files'],
      brings: []
    })
    expect(db.agents().map((a) => a.handle)).toEqual(['lia']) // asking made nothing
    // Adding what the review left ticked gives exactly those.
    const coming = Object.keys(review.handles).filter((h) => !review.refused[h])
    const added = addFromStore(db, { item: TEAM, handles: coming, ...start, ...guard })
    expect(added.agents.map((id) => db.agent(id)!.handle)).toEqual(coming.map((h) => review.handles[h]))
    expect(added.channel).toBe(review.channel)
    expect([...added.missing].sort()).toEqual([...review.missing].sort())
    expect(added.handles).toEqual({ bia: 'bia-2', lia: 'lia-2' })
  })

  it('agrees with the add for every item, alone on a computer', () => {
    for (const item of [...storeItems('agent'), ...storeItems('team')]) {
      const db = fresh()
      db.saveAgent(agent('x', item.agents[0]!.handle))
      connect(db, 'gm', 'gmail')
      const review = reviewFromStore(db, { item: item.id })
      const added = addFromStore(db, { item: item.id, ...start })
      expect(added.agents.map((id) => db.agent(id)!.handle), item.id).toEqual(item.agents.map((a) => review.handles[a.handle]))
      expect(added.channel, item.id).toBe(review.channel)
      expect(added.missing, item.id).toEqual(review.missing)
      expect(review.refused, item.id).toEqual({})
    }
    expect(() => reviewFromStore(fresh(), { item: 'nope' })).toThrow('Esse item não está mais na Loja.')
  })
})

// The review's switch, "Já ligar as rotinas": a routine arrives on only when its agent waits for no
// service, and it is turned on the way a person turns one on (the routines module's own save).
describe('routines that arrive on', () => {
  const NOW = new Date(2026, 11, 8, 12, 0).getTime()
  const by = (db: Db, handle: string): Agent => db.agents().find((a) => a.handle === handle)!
  // The add as the core's handler makes it: everything off, then the ready ones through the same save
  // the Routines page uses. `ran` fills if anything runs.
  const add = (db: Db, o: Omit<StoreAdd, 'modelId' | 'limit'>, turnOn?: (r: Routine) => void): { on: string[]; ready: string[]; ran: Routine[]; routines: string[]; agents: string[]; missing: string[] } => {
    const ran: Routine[] = []
    const routines = new Routines({ db, runner: { runRoutine: async (r) => void ran.push(r) }, emit: () => {}, now: () => NOW })
    const { ready, ...added } = addFromStore(db, { ...o, ...start })
    const on = turnRoutinesOn(db, ready, turnOn ?? ((r) => void routines.save({ id: r.id, name: r.name, agentId: r.agentId, conversationId: r.conversationId, prompt: r.prompt, schedule: r.schedule, enabled: true }, r.owner)))
    routines.tick() // nothing is due: a routine turned on waits for its time
    return { ...added, on, ready, ran }
  }

  it('turns on, at its schedule, the routine of an agent that has everything connected', () => {
    const db = fresh()
    connect(db, 'ms', 'microsoft-365') // mail, files and spreadsheets
    const r = add(db, { item: SOLO, routinesOn: true })
    expect(r.on).toEqual(r.routines)
    const routine = db.routines()[0]!
    const asked = storeItem(SOLO)!.agents[0]!.routines[0]!
    expect(routine).toMatchObject({ enabled: true, schedule: asked.schedule, name: asked.name(), prompt: asked.prompt(), owner: db.ownerId() })
    // Its next time is the schedule's (the 1st of next month at 8), not now: nothing ran by being made.
    expect(routine.nextAt).toBe(nextRun(asked.schedule, NOW))
    expect(routine.nextAt).toBe(new Date(2027, 0, 1, 8, 0).getTime())
    expect(r.ran).toEqual([])
    expect(db.routines()[0]!.lastAt).toBeUndefined()
  })

  it('leaves off the routine of an agent still waiting for a service, whatever the switch says', () => {
    const db = fresh()
    connect(db, 'gm', 'gmail') // the files and the spreadsheets are missing
    const r = add(db, { item: SOLO, routinesOn: true })
    expect(r.ready).toEqual([])
    expect(r.on).toEqual([])
    expect(db.routines()[0]).toMatchObject({ enabled: false })
    expect(db.routines()[0]!.nextAt).toBeUndefined()
    // The access arriving later does not turn it on: that stays the person's to do.
    connect(db, 'ms', 'microsoft-365')
    expect(giveAwaited(db)).toHaveLength(1)
    expect(db.agents()[0]!.awaits).toBeUndefined()
    expect(db.routines()[0]).toMatchObject({ enabled: false })
  })

  it('goes agent by agent in a team', () => {
    const db = fresh()
    connect(db, 'sh', 'google-sheets') // only Rui works with the spreadsheets alone
    const r = add(db, { item: TEAM, routinesOn: true })
    const state = Object.fromEntries(db.routines().map((x) => [db.agent(x.agentId)!.handle, x.enabled]))
    expect(state).toEqual({ bia: false, caio: false, lia: false, rui: true })
    expect(r.on).toHaveLength(1)
    expect(db.routine(r.on[0]!)!.agentId).toBe(by(db, 'rui').id)
    expect(db.routine(r.on[0]!)!.nextAt).toBe(nextRun({ days: [0, 1, 2, 3, 4, 5, 6], time: '08:00', monthDay: 20 }, NOW))
    // An agent with no needs at all has nothing to wait for.
    const webOnly = storeItems('agent').find((i) => i.agents[0]!.needs.length === 0 && i.agents[0]!.routines.length > 0)!
    const bare = fresh()
    expect(add(bare, { item: webOnly.id, routinesOn: true }).on).toHaveLength(webOnly.agents[0]!.routines.length)
  })

  it('leaves everything off when the switch is absent or off, as before', () => {
    for (const routinesOn of [undefined, false]) {
      const db = fresh()
      connect(db, 'ms', 'microsoft-365')
      const r = add(db, { item: TEAM, ...(routinesOn === undefined ? {} : { routinesOn }) })
      expect(r.ready).toEqual([])
      expect(r.on).toEqual([])
      expect(db.routines().map((x) => [x.enabled, x.nextAt])).toEqual([[false, undefined], [false, undefined], [false, undefined], [false, undefined]])
    }
  })

  it('keeps to what the agent may have on at once, and leaves off one that cannot be turned on', () => {
    // An agent with two routines, allowed one on at a time: the first goes on, the second stays off.
    const two = storeItems('agent').find((i) => i.agents[0]!.routines.length >= 2)!
    const db = fresh()
    for (const [i, e] of ['gmail', 'google-calendar', 'google-drive', 'google-sheets', 'github'].entries()) connect(db, `c${i}`, e)
    const { ready, ...added } = addFromStore(db, { item: two.id, routinesOn: true, ...start })
    expect(ready).toEqual(added.routines)
    db.saveAgent({ ...db.agent(added.agents[0]!)!, maxRoutines: 1 })
    const routines = new Routines({ db, runner: { runRoutine: async () => undefined }, emit: () => {}, now: () => NOW })
    const on = turnRoutinesOn(db, ready, (r) => void routines.save({ id: r.id, name: r.name, agentId: r.agentId, conversationId: r.conversationId, prompt: r.prompt, schedule: r.schedule, enabled: true }, r.owner))
    expect(on).toEqual([ready[0]])
    expect(db.routines().filter((x) => x.enabled)).toHaveLength(1)
    // What turning on by hand refuses is refused here too (an archived agent's routine), and the rest go on.
    const other = fresh()
    connect(other, 'sh', 'google-sheets')
    connect(other, 'gm', 'gmail')
    connect(other, 'dr', 'google-drive')
    const team = addFromStore(other, { item: TEAM, routinesOn: true, ...start })
    expect(team.ready).toHaveLength(4)
    other.saveAgent({ ...by(other, 'caio'), archived: true })
    const save = new Routines({ db: other, runner: { runRoutine: async () => undefined }, emit: () => {}, now: () => NOW })
    const went = turnRoutinesOn(other, team.ready, (r) => void save.save({ id: r.id, name: r.name, agentId: r.agentId, conversationId: r.conversationId, prompt: r.prompt, schedule: r.schedule, enabled: true }, r.owner))
    expect(went).toHaveLength(3)
    expect(other.routines().find((x) => x.agentId === by(other, 'caio').id)).toMatchObject({ enabled: false })
  })
})
