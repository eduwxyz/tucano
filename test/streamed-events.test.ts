// The pieces of a reply as it streams (delta, thinking): many a second, each one asked about for everyone connected.
// Who gets one is what the message's own rules say (canSeeConversation, visibleAt), and asking never reads the message.
import { describe, expect, it, vi } from 'vitest'
import type { Agent, Message, Person, PersonAccess } from '../src/shared/types'
import type { CoreEvent, Wire } from '../src/shared/rpc'
import { Db } from '../src/core/db'
import { Hub, People, type PortLike } from '../src/core/people'

class Page implements PortLike {
  wires: Wire[] = []
  postMessage(msg: unknown): void {
    this.wires.push(msg as Wire)
  }
  close(): void {}
  take(): CoreEvent[] {
    return this.wires.splice(0).flatMap((w) => ('event' in w ? [w.event] : []))
  }
}

const SINCE = 1_000 // when the team began (the heritage date)
const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const picked = (agents: string[], channels: string[]): PersonAccess => ({ mode: 'picked', sectors: [], agents, channels })
const steps = (n: number): NonNullable<Message['run']>['steps'] => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, label: 'Looked up', status: 'done' as const, input: 'x'.repeat(500) }))
const pieces = (id: string): CoreEvent[] => [{ type: 'delta', id, text: 'mais' }, { type: 'thinking', id, text: 'hum' }]

// Everyone there can be, everywhere a reply can be, said before, at and after the heritage date.
function team(heritage: boolean) {
  const db = new Db(':memory:')
  const people = new People(db)
  const ana = db.owner()
  const joined = (p: Person): Person => (db.addPerson(p), db.person(p.id)!)
  const carla = joined({ id: 'carla', name: 'Carla', role: 'admin', about: '' })
  const bia = joined({ id: 'bia', name: 'Bia', role: 'member', about: '' })
  const rui = joined({ id: 'rui', name: 'Rui', role: 'member', about: '', access: picked(['a1'], ['open']) })
  const nina = joined({ id: 'nina', name: 'Nina', role: 'member', about: '', access: picked([], []) })
  for (const a of ['a1', 'a2']) db.saveAgent(agent(a))
  const channel = (id: string, more: object = {}): void => db.createConversation({ id, kind: 'channel', name: id, members: ['a1'], ...more })
  channel('open')
  channel('other')
  channel('closed', { createdBy: bia.id, people: [{ id: bia.id, since: 1 }, { id: rui.id, since: 1 }] })
  channel('pair', { createdBy: bia.id, pair: true, people: [{ id: bia.id, since: 1 }, { id: carla.id, since: 1 }] })
  for (const [id, name, owner] of [['ana-a1', 'a1', ana.id], ['bia-a1', 'a1', bia.id], ['rui-a1', 'a1', rui.id], ['rui-a2', 'a2', rui.id], ['nina-a1', 'a1', nina.id]]) db.createConversation({ id: id!, kind: 'dm', name: name!, members: [name!], owner })
  const ids: string[] = []
  for (const c of db.conversations()) for (const at of [SINCE - 1, SINCE, SINCE + 1]) {
    const id = `${c.id}@${at}`
    db.saveMessage({ id, conversationId: c.id, author: { kind: 'agent', id: 'a1' }, text: '', at, run: { status: 'working', steps: steps(3) } })
    ids.push(id)
  }
  if (heritage) db.setMeta('heritageAt', String(SINCE))
  const everyone = [ana, carla, bia, rui, nina]
  const hub = new Hub<Page>(people, db)
  const pages = everyone.flatMap((p) => [0, 1].map(() => ({ person: p.id, page: new Page() }))) // each on two pages
  for (const x of pages) hub.add(x.page, { person: x.person })
  // Who the hub gives a piece to: both of someone's pages, or neither.
  const reached = (e: CoreEvent): string[] => {
    hub.emit(e)
    const got = pages.map((x) => ({ person: x.person, events: x.page.take() }))
    for (const g of got) expect(g.events).toEqual(g.events.length ? [e] : [])
    const both = everyone.map((p) => got.filter((g) => g.person === p.id && g.events.length).length)
    expect(both.every((n) => n !== 1)).toBe(true)
    return everyone.filter((_, i) => both[i]).map((p) => p.id)
  }
  return { db, people, hub, everyone, ana, carla, bia, rui, nina, ids, pages, reached }
}

// The rules one message at a time, read whole from the database: what every piece has to agree with.
function mayRead({ db, people }: { db: Db; people: People }, person: Person, id: string): boolean {
  const c = db.messageConversation(id)
  return !!c && people.canSeeConversation(person, db.conversationOwner(c)) && people.visibleAt(person, db.message(id) ?? { conversationId: c, at: Infinity })
}

describe.each([['without a heritage date', false], ['with a heritage date', true]])('who gets a piece of a reply, %s', (_, heritage) => {
  it('is who may read its message: owner, admin, member and restricted members, in every kind of conversation', () => {
    const t = team(heritage)
    const got: Record<string, string[]> = {}
    for (const id of t.ids) for (const e of pieces(id)) {
      const may = t.everyone.filter((p) => mayRead(t, p, id)).map((p) => p.id)
      expect(t.reached(e), `${e.type} ${id}`).toEqual(may)
      expect(t.everyone.filter((p) => t.people.eventFor(e, p) === e).map((p) => p.id), `${e.type} ${id}`).toEqual(may)
      got[id] = may
    }
    // Written out, so a rule that let everyone (or no one) through wouldn't pass above on both sides.
    const [ana, all] = [t.ana.id, t.everyone.map((p) => p.id)]
    const before = SINCE - 1
    expect(got[`open@${SINCE}`]).toEqual([ana, 'carla', 'bia', 'rui'])
    expect(got[`open@${before}`]).toEqual(heritage ? [ana] : [ana, 'carla', 'bia', 'rui'])
    expect(got[`other@${SINCE + 1}`]).toEqual([ana, 'carla', 'bia'])
    expect(got[`closed@${SINCE + 1}`]).toEqual(['bia', 'rui'])
    expect(got[`closed@${before}`]).toEqual(heritage ? [] : ['bia', 'rui'])
    expect(got[`pair@${SINCE + 1}`]).toEqual(['carla', 'bia'])
    expect(got[`bia-a1@${before}`]).toEqual(['bia']) // a DM is its person's whole
    expect(got[`rui-a1@${SINCE + 1}`]).toEqual(['rui'])
    expect(got[`rui-a2@${SINCE + 1}`]).toEqual([]) // their own DM, with an agent their access leaves out
    expect(got[`nina-a1@${SINCE + 1}`]).toEqual([])
    expect(all.some((id) => t.ids.every((m) => got[m]!.includes(id)))).toBe(false)
  })

  it('changes from one piece to the next: a message deleted, an access cut, a channel left, a person removed', () => {
    const t = team(heritage)
    const open = `open@${SINCE + 1}`, closed = `closed@${SINCE + 1}`
    const now = (id: string): string[] => {
      const [text, thought] = pieces(id).map((e) => t.reached(e))
      const may = t.everyone.filter((p) => t.db.person(p.id) && mayRead(t, t.db.person(p.id)!, id)).map((p) => p.id)
      expect([text, thought]).toEqual([may, may])
      return may
    }
    expect(now(open)).toEqual([t.ana.id, 'carla', 'bia', 'rui'])
    t.db.setPersonAccess('rui', picked(['a1'], []))
    expect(now(open)).toEqual([t.ana.id, 'carla', 'bia'])
    t.db.removePerson('bia') // her lines are still up when the next piece comes
    expect(now(open)).toEqual([t.ana.id, 'carla'])
    t.hub.closeFor('bia')
    expect(now(open)).toEqual([t.ana.id, 'carla'])
    expect(now(closed)).toEqual(['rui'])
    t.db.setChannelPeople('closed', ['carla'])
    expect(now(closed)).toEqual(['carla'])
    t.db.deleteMessages([open])
    expect(now(open)).toEqual([])
    expect(now('never-was')).toEqual([])
  })
})

describe('what a piece costs', () => {
  it('its message is asked for once, never read whole, whoever is connected and however many steps it has', () => {
    const t = team(true)
    const id = `open@${SINCE + 1}`
    t.db.saveMessage({ ...t.db.message(id)!, run: { status: 'working', steps: steps(200) } })
    const whole = vi.spyOn(t.db, 'message'), place = vi.spyOn(t.db, 'messagePlace'), person = vi.spyOn(t.db, 'person')
    for (const e of pieces(id)) expect(t.reached(e)).toHaveLength(4)
    expect(whole).not.toHaveBeenCalled()
    expect(place).toHaveBeenCalledTimes(2) // one a piece
    expect(person).toHaveBeenCalledTimes(2 * t.everyone.length) // and each person once, on two pages or on one
  })

  it('everyone who gets it gets one object, for a server to write out once; what is made for a person stays theirs', () => {
    const t = team(true)
    const id = `open@${SINCE + 1}`
    for (const e of [...pieces(id), { type: 'message', message: t.db.message(id)! } satisfies CoreEvent]) {
      t.hub.emit(e)
      const wires = t.pages.flatMap((x) => x.page.wires.splice(0))
      expect(wires).toHaveLength(8)
      expect(new Set(wires).size).toBe(1)
    }
    // An unread count is each one's own.
    t.db.recordActivity({ ...t.db.message(id)!, author: { kind: 'person', id: 'bia' } }, null)
    t.hub.emit({ type: 'conversation', conversation: t.db.conversation('open')! })
    const got = new Map(t.pages.map((x) => [x.page, x.page.wires.splice(0)]))
    for (const x of t.pages) for (const y of t.pages) {
      const [a, b] = [got.get(x.page)![0], got.get(y.page)![0]]
      if (a && x.person !== y.person) expect(a).not.toBe(b)
    }
    const unread = Object.fromEntries(t.pages.flatMap((x) => got.get(x.page)!.map((w) => [x.person, (w as { event: { conversation: { unread: number } } }).event.conversation.unread])))
    expect(unread['bia']).toBe(0)
    expect(unread['carla']).toBe(1)
  })
})
