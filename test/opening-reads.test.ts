// What a person's opening is made of is read once (Db.reading), and what it holds is still exactly what each rule says
// about each row on its own: for the owner, an admin, a member and restricted members, with and without a heritage.
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { visibleAgentIds } from '../src/shared/access'
import type { Snapshot } from '../src/shared/rpc'
import { personScope, type Agent, type Approval, type BrowserView, type ComputerInfo, type Message, type Person, type PersonAccess, type Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { agentOwner, computerOwner, People } from '../src/core/people'

const T0 = 1_000_000 // the first message; one more each 10 ms
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const picked = (p: Partial<PersonAccess>): PersonAccess => ({ mode: 'picked', sectors: [], agents: [], channels: [], ...p })
const AGENTS = ['head', 'lead', 'worker', 'old', 'solo', 'hidden', 'tuca']
const PEOPLE = ['ana', 'dani', 'carl', 'bia', 'edu', 'fay'] as const

// Ana owns it, Dani is an admin, Carl a member who covers for Fay, Bia sees one sector and one channel, Edu two agents.
// Channels (open, closed, between two people), everyone's DMs, threads, routines, and one of everything asked and kept
// in each place, some of it by an agent or in a conversation that is no longer here.
function office(rows = 1): { db: Db; people: People; who: Record<(typeof PEOPLE)[number], Person> } {
  const db = new Db(':memory:')
  const people = new People(db)
  const ana = db.ownerId()
  db.renamePerson(ana, 'Ana')
  db.addPerson({ id: 'dani', name: 'Dani', role: 'admin', about: '' })
  for (const id of ['carl', 'bia', 'edu', 'fay']) db.addPerson({ id, name: id, role: 'member', about: '' })
  db.saveAgent(agent('head', { owner: 'fay' }))
  db.saveAgent(agent('lead', { reportsTo: 'head', owner: 'bia' }))
  db.saveAgent(agent('worker', { reportsTo: 'lead', owner: 'carl' }))
  db.saveAgent(agent('old', { reportsTo: 'head', archived: true }))
  db.saveAgent(agent('solo', { entry: true }))
  db.saveAgent(agent('hidden', { owner: 'edu' }))
  db.saveAgent(agent('tuca', { kind: 'tuca' }))
  const channel = (id: string, extra = {}): void => db.createConversation({ id, kind: 'channel', name: id, threads: true, members: ['worker', 'head', 'hidden'], ...extra })
  channel('open')
  channel('other')
  channel('closed', { people: [{ id: 'carl', since: 0 }, { id: 'bia', since: 0 }], createdBy: 'carl' })
  channel('pair', { people: [{ id: 'bia', since: 0 }, { id: 'edu', since: 0 }], createdBy: 'bia', pair: true })
  for (const p of [ana, 'dani', 'carl', 'bia', 'edu', 'fay']) for (const a of ['worker', 'hidden']) db.createConversation({ id: `${p}-${a}`, kind: 'dm', name: a, members: [a], owner: p })
  db.setPersonAccess('bia', picked({ sectors: ['head'], channels: ['open'] }))
  db.setPersonAccess('edu', picked({ agents: ['solo', 'hidden'], channels: ['other'] }))
  db.setDelegation('fay', 'carl', Date.now() + 86_400_000)
  db.saveConnector({ id: 'lent', name: "Carl's computer", kind: 'remote', url: 'tucano-node://mac?owner=carl', auth: 'none' })
  db.saveConnector({ id: 'mail', name: 'Mail', kind: 'remote', url: 'https://mail.invalid', auth: 'none' })
  db.saveRoutine({ id: 'r1', name: 'R', agentId: 'worker', conversationId: 'other', prompt: 'p', schedule: { days: [1], time: '09:00' }, enabled: false, createdAt: 1, owner: ana })

  const conversations = db.conversations().map((c) => c.id)
  const everyone = [ana, 'dani', 'carl', 'bia', 'edu', 'fay']
  let n = 0
  const say = (conversationId: string, author: Message['author'], extra: Partial<Message> = {}): Message => {
    const m: Message = { id: `m${n}`, conversationId, author, text: `t${n}`, at: T0 + 10 * n++, ...extra }
    db.saveMessage(m)
    return m
  }
  for (let round = 0; round < 6 * rows; round++)
    for (const [i, c] of conversations.entries()) {
      const root = say(c, { kind: 'person', id: everyone[(i + round) % 6]! })
      const reply = say(c, { kind: 'agent', id: AGENTS[(i + round) % 7]! }, round % 2 ? { threadId: root.id } : {})
      if (c === 'other') say(c, { kind: 'routine', id: 'r1' })
      const id = `${c}-${round}`
      const by = everyone[(i + round) % 6]!
      db.createApproval({ id, hash: id, agentId: [...AGENTS, 'gone'][(i + round) % 8]!, conversationId: c, messageId: reply.id, connectorId: ['mail', 'lent', 'whatsapp', 'none'][round % 4]!, connectorName: 'K', tool: 't', args: {}, why: '', highRisk: false, state: round % 3 ? 'pending' : 'refused', createdAt: Math.floor(round / 2), expiresAt: 1, ...(round % 2 ? { requestedBy: by } : {}), ...(round === 5 ? { account: by } : {}) })
      db.saveMemory({ id, scope: round % 2 ? personScope(by) : [...AGENTS, 'gone'][(i + round) % 8]!, text: 'x', state: 'active', origin: 'agent', messageIds: [], createdAt: round, confirmedAt: 1, ...(round % 5 === 2 ? { privateTo: by } : {}) })
      db.saveArtifact({ id, agentId: 'worker', conversationId: c, messageId: round % 4 ? reply.id : 'gone', kind: 'file', name: 'a.md', title: 'A', source: 'x', size: 1, createdAt: reply.at })
      db.saveMiniApp({ id, agentId: AGENTS[(i + round) % 7]!, conversationId: c, messageId: round % 4 ? reply.id : 'gone', title: 'A', tools: [], version: 1, versionId: `v-${id}`, createdAt: reply.at, updatedAt: 1 })
    }
  const lost = { hash: 'l', messageId: 'gone', connectorId: 'mail', connectorName: 'K', tool: 't', args: {}, why: '', highRisk: false, state: 'pending' as const, createdAt: 1, expiresAt: 1 }
  db.createApproval({ ...lost, id: 'lost', agentId: 'gone', conversationId: 'gone' })
  const who = Object.fromEntries(PEOPLE.map((id) => [id, id === 'ana' ? db.owner() : db.person(id)!])) as Record<(typeof PEOPLE)[number], Person>
  return { db, people, who }
}

const browsers = (): BrowserView[] => AGENTS.flatMap((agentId) => ['open', 'closed', 'bia-worker', undefined].map((conversationId, i) => ({ agentId, lane: `${agentId}-${i}`, url: 'https://x.invalid', title: 'x', shown: false, log: [], at: 1, ...(conversationId ? { conversationId } : {}), ...(i === 1 ? { person: 'carl' } : {}) })))
const computers = (): ComputerInfo[] => AGENTS.map((agentId) => ({ agentId, state: 'off', folder: `/x/${agentId}`, services: [] }))
type Base = Parameters<People['snapshotFor']>[1]
const base = (db: Db, opening: ReturnType<Db['openingMessages']>): Base =>
  ({ settings: {} as Settings, agents: db.agents(), ...opening, connectors: [], approvals: db.approvals(), memories: db.memories(), artifacts: db.artifacts(), miniApps: db.miniApps(), computers: computers(), browsers: browsers(), routines: db.routines(), skills: [], platform: 'mac', packaged: false, isolatedComputers: true }) as unknown as Base
// As index.ts builds it.
const open = (db: Db, people: People, p: Person, n = 3): Snapshot => db.reading(() => people.snapshotFor(p, base(db, db.openingMessages(n, people.conversationsFor(p).map((c) => c.id)))))
const idsOf = (list: { id: string }[]): string[] => list.map((x) => x.id)

describe.each([['no heritage', undefined], ['a heritage half way', T0 + 10 * 100], ['a heritage after everything', T0 * 2]])('an opening, with %s', (_, heritage) => {
  const { db, people, who } = office()
  if (heritage) db.setMeta('heritageAt', String(heritage))
  const all = db.openingMessages(3)

  it.each(PEOPLE)('is for %s, row by row, what each rule says of that row alone', (name) => {
    const p = who[name]
    const snap = open(db, people, p)
    // Asked one at a time, outside `reading`: each answer read from the database on its own.
    const reads = (id: string): boolean => people.canSeeConversation(p, db.conversationOwner(id))
    expect(idsOf(snap.conversations)).toEqual(idsOf(db.conversations(p.id)).filter(reads))
    const said = snap.messages.filter((m) => !m.id.startsWith('heritage:'))
    expect(said).toEqual(all.messages.filter((m) => reads(m.conversationId) && people.visibleAt(p, m)))
    const cut = new Set(all.messages.filter((m) => reads(m.conversationId) && !people.visibleAt(p, m)).map((m) => m.conversationId))
    expect(snap.messages.filter((m) => m.id.startsWith('heritage:')).map((m) => m.conversationId)).toEqual([...cut])
    expect(snap.since).toEqual(Object.fromEntries(Object.entries(all.since).filter(([id]) => reads(id) && !cut.has(id))))
    expect(idsOf(snap.approvals)).toEqual(idsOf(db.approvals().filter((a) => people.canSeeApproval(p, a))))
    expect(idsOf(snap.memories)).toEqual(idsOf(db.memories().filter((m) => people.canSeeMemory(p, m))))
    expect(idsOf(snap.artifacts)).toEqual(idsOf(db.artifacts().filter((a) => reads(a.conversationId) && people.artifactVisible(p, a))))
    expect(idsOf(snap.miniApps ?? [])).toEqual(idsOf(db.miniApps().filter((a) => people.miniAppVisible(p, a))))
    expect(idsOf(snap.routines)).toEqual(idsOf(db.routines().filter((r) => reads(r.conversationId))))
    expect(idsOf(snap.agents)).toEqual(AGENTS.filter((id) => !people.agentHidden(p, id)))
    expect(snap.browsers).toEqual(browsers().filter((v) => !people.agentHidden(p, v.agentId) && people.browserReaches(p, v)).map((v) => people.browserFor(p, v)))
    expect(snap.computers).toEqual(computers().filter((c) => !people.agentHidden(p, c.agentId)).map((c) => people.computerFor(p, c)))
    expect(idsOf(snap.inbox.approvals)).toEqual(idsOf(db.approvals().filter((a) => a.state === 'pending' && people.canDecide(p, a) && people.canSeeApproval(p, a))))
  })

  it.each(PEOPLE)('is for %s the same bytes as with nothing kept and every message read', (name) => {
    const alone = people.snapshotFor(who[name], base(db, all))
    expect(JSON.stringify(open(db, people, who[name]))).toBe(JSON.stringify(alone))
  })
})

describe('what an opening holds', () => {
  it('nothing of a conversation, an agent or a person a restricted member does not see', () => {
    const { db, people, who } = office()
    db.setChannelDefaultAgent('open', 'hidden')
    db.setChannelDefaultAgent('closed', 'worker')
    const bia = open(db, people, who.bia)
    expect(idsOf(bia.conversations).sort()).toEqual(['bia-worker', 'closed', 'open', 'pair'])
    expect(bia.conversations.find((c) => c.id === 'open')).not.toHaveProperty('defaultAgentId')
    expect(bia.conversations.find((c) => c.id === 'closed')).toHaveProperty('defaultAgentId', 'worker')
    expect(new Set(bia.messages.map((m) => m.conversationId))).toEqual(new Set(['bia-worker', 'closed', 'open', 'pair']))
    expect(idsOf(bia.agents)).toEqual(['head', 'lead', 'worker', 'tuca'])
    expect(bia.memories.filter((m) => m.scope === 'hidden' || m.scope === 'solo' || (m.privateTo ?? 'bia') !== 'bia')).toEqual([])
    // The lead is hers to decide for; the rest she asked for herself, or reads the channel.
    expect(bia.approvals.every((a) => (a.account ? a.account === 'bia' : a.requestedBy === 'bia' || a.agentId === 'lead' || ['open', 'closed'].includes(a.conversationId)))).toBe(true)
    const edu = open(db, people, who.edu)
    expect(idsOf(edu.conversations).sort()).toEqual(['edu-hidden', 'other', 'pair'])
    expect(idsOf(edu.agents)).toEqual(['solo', 'hidden', 'tuca'])
  })

  it('is worked out without writing anything', () => {
    const { db, people, who } = office()
    ;(db as unknown as { db: DatabaseSync }).db.exec('PRAGMA query_only = ON')
    for (const name of PEOPLE) expect(() => open(db, people, who[name])).not.toThrow()
  })

  it('asks the database as many things for a long history as for a short one', () => {
    const asked = (rows: number): number[] => {
      const { db, people, who } = office(rows)
      const raw = (db as unknown as { db: DatabaseSync }).db
      raw.exec("UPDATE approvals SET state = 'refused'") // the ones waiting are few, and the inbox looks at each
      db.setMeta('heritageAt', String(T0 + 50))
      const whole = { ...base(db, db.openingMessages(1000)), artifacts: [], miniApps: [] } // each file asks when its message was said
      const prepare = raw.prepare
      let n = 0
      raw.prepare = (sql, options) => (n++, prepare.call(raw, sql, options))
      return PEOPLE.map((name) => {
        n = 0
        db.reading(() => people.snapshotFor(who[name], whole))
        return n
      })
    }
    expect(asked(8)).toEqual(asked(1))
  })
})

describe('Db.reading', () => {
  it('keeps an answer while it runs, and nothing after', () => {
    const { db, people, who } = office()
    let asked = 0
    const ask = (): number => db.once('x', () => ++asked)
    expect([ask(), ask()]).toEqual([1, 2])
    expect(db.reading(() => [ask(), db.reading(ask), ask()])).toEqual([3, 3, 3])
    expect(ask()).toBe(4)
    expect(() => db.reading(() => { ask(); throw new Error('no') })).toThrow('no')
    expect(ask()).toBe(6)
    // Nothing found is an answer too.
    expect(db.reading(() => [db.once('y', () => void asked++), db.once('y', () => void asked++)])).toEqual([undefined, undefined])
    expect(asked).toBe(7)

    // What changes between two openings is in the second.
    const hidden = (): string[] => idsOf(open(db, people, db.person('bia')!).approvals).filter((id) => id.startsWith('other-'))
    const before = hidden()
    db.setPersonAccess('bia', picked({ channels: ['open', 'other'] }))
    expect(hidden().length).toBeGreaterThan(before.length)
    db.setMeta('heritageAt', String(T0 * 2))
    expect(open(db, people, who.carl).messages.filter((m) => m.conversationId === 'open').map((m) => m.id)).toEqual(['heritage:open'])
    db.saveAgent({ ...db.agent('hidden')!, reportsTo: 'head' })
    db.setPersonAccess('bia', picked({ sectors: ['head'] }))
    expect(idsOf(open(db, people, db.person('bia')!).agents)).toContain('hidden')
  })
})

describe('the short reads', () => {
  it('say what the whole row says', () => {
    const { db, people, who } = office()
    expect(db.agentTree()).toEqual(db.agents().map((a) => ({ id: a.id, archived: a.archived, ...(a.kind ? { kind: a.kind } : {}), ...(a.reportsTo ? { reportsTo: a.reportsTo } : {}), ...(a.entry ? { entry: a.entry } : {}) })))
    ;(db as unknown as { db: DatabaseSync }).db.exec("UPDATE agents SET owner = NULL WHERE id = 'solo'") // put there by another tool: the owner's
    for (const id of [...AGENTS, 'gone']) {
      expect(db.agentOwnerId(id)).toBe(db.agent(id)?.owner)
      expect(agentOwner(db, id)).toEqual(db.agent(id) && db.person(db.agent(id)!.owner!))
      for (const name of PEOPLE) expect(people.agentHidden(who[name], id)).toBe(!(visibleAgentIds(who[name], db.agents())?.has(id) ?? true))
    }
    for (const id of ['lent', 'mail', 'whatsapp']) expect(db.connectorUrl(id)).toBe(db.connector(id)?.url)
    expect([computerOwner(db, 'lent'), computerOwner(db, 'mail'), computerOwner(db, 'whatsapp'), computerOwner(db, undefined)]).toEqual(['carl', undefined, undefined, undefined])
    for (const id of ['m0', 'm7', 'gone']) {
      const m = db.message(id)
      expect(db.messageMoment(id)).toEqual(m && { conversationId: m.conversationId, at: m.at })
    }
    expect(db.approvalsWaiting()).toEqual(db.approvals().filter((a: Approval) => a.state === 'pending'))
    for (const p of Object.values(who)) for (const c of db.conversations(p.id)) expect(c).toEqual(db.conversation(c.id, p.id))
  })
})
