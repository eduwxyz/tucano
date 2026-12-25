// A page's line that drops and is taken up again (src/server/held-line.ts): what it missed and nothing else, only to
// whom it was for, within limits, and starting over whenever something is no longer there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import { personScope, type Agent, type Approval, type Memory, type Message, type Person, type PersonAccess } from '../src/shared/types'
import { Db } from '../src/core/db'
import { Hub, People } from '../src/core/people'
import { messageJson, type EventStream } from '../src/server/event-stream'
import { heardUpTo, HeldLine, HeldLines, LIMITS, sameHolder, type Holder } from '../src/server/held-line'
import { Grants, personNotice, Signins, Streams, Viewers, type Who } from '../src/server/people'
import { StepsIn, type LineWire } from '../src/shared/live-steps'
import { dice, replies, team } from './helpers/live-replies'

const ID = '0f0f0f0f-0000-4000-8000-00000000000a'
const OWNER: Holder = { who: { owner: true, role: 'owner' } }

// A connection as the server writes to it, and a page reading it: the last number heard, and each thing that came.
type Conn = EventStream & { text: string; ended: boolean; msgs: () => unknown[]; events: () => CoreEvent[]; last: () => number }
function conn(): Conn {
  const c: Conn = {
    compressed: false,
    text: '',
    ended: false,
    write: (t) => void (c.text += t),
    end: () => void (c.ended = true),
    msgs: () => [...c.text.matchAll(/^data: (.+)$/gm)].map((m) => JSON.parse(m[1]!) as unknown),
    events: () => c.msgs().flatMap((m) => (m as { event?: CoreEvent }).event ?? []),
    last: () => Number([...c.text.matchAll(/^id: .+:(\d+)$/gm)].at(-1)?.[1] ?? 0)
  }
  return c
}
function line(all = new HeldLines(), holder: Holder = OWNER, keeps = true, id = ID): { held: HeldLine; first: Conn; ended: () => number } {
  const first = conn()
  const ended = vi.fn()
  return { held: new HeldLine(id, holder, first, all, keeps, false, ended), first, ended: () => ended.mock.calls.length }
}
const delta = (text: string, id = 'm1'): { event: CoreEvent } => ({ event: { type: 'delta', id, text } })
const message = (text: string, more: Partial<Extract<CoreEvent, { type: 'message' }>> = {}, id = 'm1'): { event: CoreEvent } => ({ event: { type: 'message', message: { id, conversationId: 'ch', author: { kind: 'agent', id: 'a1' }, text, at: 1 }, ...more } })

afterEach(() => vi.useRealTimers())

describe("a page's line after a drop", () => {
  it('goes on from the last thing heard: what was missed, once and in order, and the answers of what it had asked', () => {
    const { held, first } = line()
    held.send({ id: 1, result: 'the workspace' })
    held.send(delta('um '))
    const heard = first.last()
    held.send(delta('dois ')) // written to a connection that was dead already: the page never got it
    expect(held.dropped(first)).toBe(true)
    held.send(delta('três '))
    held.send({ id: 2, result: 'sent' })
    const back = conn()
    expect(held.resume(OWNER, back, heard)).toBe(true)
    expect(back.text.startsWith('event: resumed\ndata: \n\n')).toBe(true)
    held.send(delta('quatro'))
    expect(back.msgs()).toEqual([delta('dois '), delta('três '), { id: 2, result: 'sent' }, delta('quatro')])
    expect(heardUpTo(`${ID}:${back.last()}`)).toEqual({ id: ID, n: 6 })
    // Again, from where it is now: only what came since.
    held.dropped(back)
    const third = conn()
    expect(held.resume(OWNER, third, back.last())).toBe(true)
    expect(third.msgs()).toEqual([])
  })

  it('a page that starts over is one that missed something no longer kept, or that heard what was never sent', () => {
    const all = new HeldLines({ ...LIMITS, line: 5_000 })
    const { held, first, ended } = line(all)
    for (let i = 0; i < 5; i++) held.send(delta(`${i}`))
    held.dropped(first)
    expect(held.resume(OWNER, conn(), 6)).toBe(false) // another server's count
    held.send({ id: 1, result: 'x'.repeat(4_000) }) // more than a line keeps: gone, with all before it
    expect(held.resume(OWNER, conn(), 5)).toBe(false)
    expect(ended()).toBe(1) // and with nothing left to give, it doesn't wait
    expect(all.size).toBe(0)
  })

  it('a number never goes missing in silence: whatever it dropped, the page gets the rest whole or starts over', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let r = seed
      const next = (n: number): number => (r = (r * 48271) % 2147483647) % n
      const { held, first } = line(new HeldLines({ ...LIMITS, line: 2_000 + next(6_000) }))
      let sent = 0
      let at = first
      let heard = 0 // the last thing the page has, of all that were sent
      const got: number[] = []
      const take = (c: Conn, all: boolean): void => {
        const came = c.msgs().map((m) => (m as { result: { n: number } }).result.n)
        // The end of what was written is lost with the connection.
        for (const n of all ? came : came.slice(0, came.length - next(3))) got.push(n), (heard = n)
      }
      for (let turn = 0; turn < 12; turn++) {
        for (let i = next(6); i > 0; i--) held.send({ id: ++sent, result: { n: sent, text: 'x'.repeat(next(400)) } })
        take(at, false)
        held.dropped(at)
        for (let i = next(8); i > 0; i--) held.send({ id: ++sent, result: { n: sent, text: 'x'.repeat(next(400)) } })
        at = conn()
        if (!held.resume(OWNER, at, heard)) break // starts over, as it did before there was any of this
      }
      expect(got).toEqual(Array.from({ length: got.length }, (_, i) => i + 1))
    }
  })

  it('a reply at work is kept once, with all its steps, and reads the same as for a page that never left', () => {
    // What the page makes of them (store.ts): a message is whole, a delta adds to it, an attempt that starts clears the thinking.
    const read = (events: CoreEvent[]): unknown => {
      const text = new Map<string, string>()
      const thought = new Map<string, string>()
      for (const e of events) {
        if (e.type === 'message') (e.attemptStart && thought.delete(e.message.id), text.set(e.message.id, e.message.text))
        if (e.type === 'delta') text.set(e.id, (text.get(e.id) ?? '') + e.text)
        if (e.type === 'thinking') thought.set(e.id, (thought.get(e.id) ?? '') + e.text)
      }
      return { text: [...text], thought: [...thought] }
    }
    const all = new HeldLines()
    const { held, first } = line(all)
    const stays = line(new HeldLines())
    const say = (m: unknown): void => (held.send(m), stays.held.send(m))
    say(message(''))
    const heard = first.last()
    held.dropped(first)
    let text = ''
    for (let step = 0; step < 100; step++) {
      if (step === 40) (say(message('', { attemptStart: true })), (text = ''))
      say({ event: { type: 'thinking', id: 'm1', text: `penso ${step} ` } })
      for (const word of ['passo ', `${step} `, 's'.repeat(900)]) (say(delta(word)), (text += word))
      say(message(text))
    }
    say(delta('fim'))
    const back = conn()
    expect(held.resume(OWNER, back, heard)).toBe(true)
    expect(read([...first.events(), ...back.events()])).toEqual(read(stays.first.events()))
    expect(back.events().filter((e) => e.type === 'message')).toHaveLength(2) // the attempt's start and the last of it
    expect(back.text.length).toBeLessThan(stays.first.text.length / 10)
  })

  it('comes in the order it was first said: a page puts what is new at the end of its list, whatever changed later', () => {
    for (const heard of [0, 1, 2, 3]) {
      const { held, first } = line()
      const said = [message('um', {}, 'm1'), message('dois', {}, 'm2'), message('um, de novo', {}, 'm1'), message('três', {}, 'm3'), message('um, enfim', {}, 'm1'), message('dois, de novo', {}, 'm2')]
      const list = (events: CoreEvent[]): Map<string, string> => new Map(events.flatMap((e) => (e.type === 'message' ? [[e.message.id, e.message.text] as const] : [])))
      held.send({ id: 1, result: 'the workspace' })
      said.slice(0, heard).forEach((m) => held.send(m))
      held.dropped(first)
      said.slice(heard).forEach((m) => held.send(m))
      const back = conn()
      expect(held.resume(OWNER, back, first.last())).toBe(true)
      expect([...list([...first.events(), ...back.events()])]).toEqual([['m1', 'um, enfim'], ['m2', 'dois, de novo'], ['m3', 'três']])
      expect(back.events().length).toBeLessThanOrEqual(5) // its first version and its last, at most
    }
  })

  it('the last connection has the line: the one before ends, and its late close changes nothing', () => {
    const { held, first } = line()
    held.send(delta('a'))
    const second = conn() // the first is dead, and the server hasn't noticed
    expect(held.resume(OWNER, second, 0)).toBe(true)
    expect(first.ended).toBe(true)
    const third = conn() // the browser's own retry, in the same moment
    expect(held.resume(OWNER, third, 0)).toBe(true)
    expect(second.ended).toBe(true)
    expect(held.dropped(first)).toBe(false)
    expect(held.dropped(second)).toBe(false)
    expect(held.away).toBeUndefined()
    held.send(delta('b'))
    expect(third.msgs()).toEqual([delta('a'), delta('b')])
    expect(second.msgs()).toEqual([delta('a')])
  })

  it("a notification is for the moment: a page that was away doesn't show it later", () => {
    const { held, first } = line()
    const note = { notify: { title: 'Lia', body: 'Oi' } }
    held.send(note)
    expect(first.text).toBe(`data: ${JSON.stringify(note)}\n\n`)
    held.send(delta('a'))
    held.dropped(first)
    held.send(note)
    const back = conn()
    expect(held.resume(OWNER, back, 1)).toBe(true)
    expect(back.msgs()).toEqual([])
  })

  it("a phone app, or a page from before this, gets the same bytes as always, and its line ends with the connection", () => {
    const all = new HeldLines()
    const { held, first, ended } = line(all, OWNER, false)
    const said = [{ id: 1, result: {} }, delta('a'), message('b'), { notify: { title: 'x' } }]
    for (const m of said) held.send(m)
    held.beat()
    expect(first.text).toBe(said.map((m) => `data: ${JSON.stringify(m)}\n\n`).join('') + 'event: ping\ndata: \n\n')
    expect(all.size).toBe(0)
    held.dropped(first)
    expect(ended()).toBe(1)
    expect(held.resume(OWNER, conn(), 0)).toBe(false)
  })
})

// A page that takes only what changed in a reply at work (src/shared/live-steps.ts), on a line that drops: the server
// works out a change from what that connection was sent, and the page puts it on what it has.
describe('a reply at work, for a page whose line drops', () => {
  type P = { postMessage: (m: unknown) => void; close: () => void }
  // What a page shows: each message with the words streamed since, where the window puts it (store.ts, upsertMessage).
  class Shown {
    private list: Message[] = []
    apply(e: CoreEvent): void {
      if (e.type === 'message') {
        const at = this.list.findIndex((m) => m.id === e.message.id)
        if (at >= 0) this.list[at] = e.message
        else {
          let i = this.list.length
          while (i > 0 && this.list[i - 1]!.at > e.message.at) i--
          this.list.splice(i, 0, e.message)
        }
      }
      if (e.type === 'delta') this.list = this.list.map((m) => (m.id === e.id ? { ...m, text: m.text + e.text } : m))
      if (e.type === 'messages_removed') this.list = this.list.filter((m) => !e.ids.includes(m.id))
      if (e.type === 'conversation_removed') this.list = this.list.filter((m) => m.conversationId !== e.id)
    }
    get all(): Message[] {
      return this.list
    }
    startFrom(other: Shown): void {
      this.list = [...other.list]
    }
  }

  it('shows, once back, what a page that never dropped shows, whatever the replies do and whenever it drops', () => {
    const count = { back: 0, missed: 0, over: 0, changes: 0, reads: 0 }
    for (const seed of [11, 12, 13]) {
      const t = team<P>(() => ({ postMessage: () => {}, close: () => {} }))
      const d = dice(seed * 7), all = new HeldLines()
      const watch = (person: string): (() => void) => {
        const by: Holder = { who: { person, role: 'member' } }
        const steady = new Shown(), shown = new Shown()
        let lines = 0, last = 0, ended = false
        let steps!: StepsIn, held!: HeldLine, up!: EventStream & { dead: boolean }, port: P | undefined
        // What the server writes reaches the page at once, until the connection dies: the server may not know yet.
        const connection = (): typeof up => {
          const c = { compressed: false, dead: false, end: () => {}, write: (text: string) => {
            for (const b of c.dead ? [] : text.split('\n\n')) {
              const n = Number(/^id: .+:(\d+)$/m.exec(b)?.[1] ?? 0)
              if (n <= last) continue // `resumed`, or heard already
              last = n
              const m = JSON.parse(b.slice(b.indexOf('\ndata: ') + 7)) as LineWire
              if ('steps' in m) (count.changes++, steps.change(m.steps))
              else steps.event(m.event, m.n)
            }
          } }
          return c
        }
        const start = (): void => {
          if (port) t.hub.delete(port)
          shown.startFrom(steady) // the workspace, read again
          steps = new StepsIn((e) => shown.apply(e), async () => (count.reads++, undefined))
          ;[last, ended, up] = [0, false, connection()]
          held = new HeldLine(`0f0f0f0f-0000-4000-8000-${String(++lines).padStart(12, '0')}`, by, up, all, true, true, () => (ended = true))
          port = { postMessage: (m) => held.send(m), close: () => {} }
          t.hub.add(port, { person })
        }
        t.hub.add({ postMessage: (m) => steady.apply((JSON.parse(messageJson(m)) as { event: CoreEvent }).event), close: () => {} }, { person })
        start()
        return () => {
          if (!up.dead) up.dead = d.chance(0.05)
          else if (d.chance(0.3)) held.dropped(up)
          else if (d.chance(0.25)) {
            const next = connection(), from = last
            if (!ended && held.resume(by, next, from)) (count.back++, (up = next), last > from && count.missed++)
            else (count.over++, start())
          }
          if (!up.dead) expect(shown.all).toEqual(steady.all)
        }
      }
      const pages = ['bia', 'bia', 'carla'].map(watch)
      for (const _ of replies(t, 120, seed, {})) for (const each of pages) each()
    }
    expect(count.back).toBeGreaterThan(400)
    expect(count.missed).toBeGreaterThan(300)
    expect(count.over).toBeGreaterThan(10)
    expect(count.changes).toBeGreaterThan(1_000)
    expect(count.reads).toBe(0) // it never had to ask for a reply's steps again
  }, 60_000)
})

describe('what is kept for pages that are away', () => {
  it('waits ten minutes, then the core’s end closes too; what is older goes even while the line is up', () => {
    vi.useFakeTimers()
    const all = new HeldLines()
    const { held, first, ended } = line(all)
    held.send(delta('a'))
    vi.advanceTimersByTime(LIMITS.away)
    held.beat()
    expect(all.size).toBe(0)
    expect(held.resume(OWNER, conn(), 0)).toBe(false) // a page asleep on a connection the server thought alive
    expect(ended()).toBe(0)
    held.dropped(first)
    vi.advanceTimersByTime(LIMITS.away - 1)
    held.beat()
    expect(ended()).toBe(0)
    vi.advanceTimersByTime(1)
    held.beat()
    expect(ended()).toBe(1)
    held.beat()
    held.send(delta('b'))
    held.dropped(first)
    expect(ended()).toBe(1) // once
    expect(held.resume(OWNER, conn(), 1)).toBe(false)
  })

  it('stays within a line’s limit and everyone’s: what was sent the longest ago goes first, and those away since then start over', () => {
    const all = new HeldLines({ ...LIMITS, line: 100_000, all: 1_000_000 })
    const tabs = Array.from({ length: 200 }, (_, i) => line(all, { who: { person: `p${i % 50}`, role: 'member' } }, true, `line-${i}`))
    const [early, late] = [tabs[0]!, tabs[1]!]
    let most = 0
    for (let i = 0; i < 100; i++) {
      if (i === 1) early.held.dropped(early.first)
      if (i === 99) late.held.dropped(late.first)
      for (const [t, tab] of tabs.entries()) {
        tab.held.send({ id: i, result: `for ${t} alone: ${'x'.repeat((i * 37) % 900)}` })
        expect(tab.held.size).toBeLessThanOrEqual(100_000)
        most = Math.max(most, all.size)
      }
    }
    expect(most).toBeLessThanOrEqual(1_000_000)
    expect(most).toBeGreaterThan(900_000)
    expect(early.ended()).toBe(1)
    expect(tabs.filter((t) => t.ended())).toHaveLength(1)
    expect(late.held.resume(late.held.holder, conn(), late.first.last())).toBe(true)
    for (const t of tabs) t.held.end()
    expect(all.size).toBe(0)
  })

  it('what goes to many is kept once, for as long as any of them has it', () => {
    const all = new HeldLines()
    const team = Array.from({ length: 50 }, (_, i) => line(all, { who: { person: `p${i}`, role: 'member' } }, true, `line-${i}`))
    for (const t of team) (t.held.send(delta('a')), t.held.dropped(t.first))
    const said = message('x'.repeat(50_000))
    for (const t of team) t.held.send(said)
    expect(all.size).toBeLessThan(2 * 65_000)
    for (const t of team.slice(1)) t.held.end()
    const back = conn()
    expect(team[0]!.held.resume(team[0]!.held.holder, back, 1)).toBe(true)
    expect(back.msgs()).toEqual([said])
    team[0]!.held.end()
    expect(all.size).toBe(0)
    // The same words twice in one line are two events.
    const { held, first } = line(all)
    held.send(delta('ha'))
    held.send(delta('ha'))
    held.dropped(first)
    const twice = conn()
    expect(held.resume(OWNER, twice, 0)).toBe(true)
    expect(twice.msgs()).toEqual([delta('ha'), delta('ha')])
    held.end()
    expect(all.size).toBe(0)
  })

  it('nothing waits for a page that never heard a thing: it has no place to go on from', () => {
    const { held, first, ended } = line()
    held.beat()
    held.dropped(first)
    expect(ended()).toBe(1)
  })

  it('a person has so many lines waiting: the one that waits the longest is let go, and no one else’s', () => {
    vi.useFakeTimers()
    const all = new HeldLines({ ...LIMITS, perPerson: 3 })
    const bia: Holder = { who: { person: 'bia', role: 'member' }, device: 'k1' }
    const other = line(all, { who: { person: 'carl', role: 'member' } })
    const tabs = Array.from({ length: 5 }, () => line(all, bia))
    for (const t of [other, ...tabs]) t.held.send(delta('a'))
    other.held.dropped(other.first)
    for (const t of tabs) (vi.advanceTimersByTime(1), t.held.dropped(t.first))
    expect(tabs.map((t) => t.ended())).toEqual([1, 1, 0, 0, 0])
    expect(other.ended()).toBe(0)
  })
})

describe('whose line it is', () => {
  it('only the same person, role and device take it up, even with its id in hand', () => {
    const bia: Holder = { who: { person: 'bia', role: 'member' }, device: 'k1' }
    const others: [string, Holder][] = [
      ['another person', { who: { person: 'carl', role: 'member' }, device: 'k2' }],
      ['another person with the same device name', { who: { person: 'carl', role: 'member' }, device: 'k1' }],
      ['another device of the same person', { who: { person: 'bia', role: 'member' }, device: 'k2' }],
      ['no device', { who: { person: 'bia', role: 'member' } }],
      ['the same person, with another role now', { who: { person: 'bia', role: 'admin' }, device: 'k1' }],
      ['the owner token', OWNER]
    ]
    const { held, first } = line(new HeldLines(), bia)
    held.send(delta('segredo da Bia'))
    held.dropped(first)
    for (const [who, by] of others) {
      const c = conn()
      expect(held.resume(by, c, 0), who).toBe(false)
      expect(c.text, who).toBe('')
    }
    expect(held.away).toBeDefined() // the others' tries changed nothing: it still waits for her
    expect(held.resume({ who: { person: 'bia', role: 'member' }, device: 'k1' }, conn(), 0)).toBe(true)
    // The owner by the token and the owner by a key of their own are two sign-ins: neither has the other's line.
    expect(sameHolder(OWNER, { who: { person: 'ana', role: 'owner' }, device: 'k' })).toBe(false)
    expect(sameHolder(OWNER, { who: { owner: true, role: 'owner' } })).toBe(true)
  })

  it('reads a cursor for what it is, and anything else as nothing', () => {
    expect(heardUpTo(`${ID}:12`)).toEqual({ id: ID, n: 12 })
    for (const bad of ['', ID, `${ID}:`, `${ID}:-1`, `${ID}:1.5`, `${ID}:1e9`, `${ID}:12 `, `x${ID}:12`, `${ID}:${'9'.repeat(20)}`]) expect(heardUpTo(bad), bad).toBeUndefined()
  })
})

// The real core's hub and people over held lines, as src/server/index.ts joins them: what is sent again was this
// person's to see when it happened, and still is when they come back.
describe('what a person gets when they come back', () => {
  const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
  const approval = (id: string, conversationId: string, requestedBy: string, agentId: string): Approval => ({ id, hash: id, agentId, conversationId, messageId: 'x', connectorId: 'c', connectorName: 'Linear', tool: 'create_issue', args: {}, why: '', highRisk: false, state: 'pending', createdAt: 1, expiresAt: Date.now() + 60_000, requestedBy })
  type P = { postMessage: (m: unknown) => void; close: () => void }
  let db: Db
  let people: People
  let hub: Hub<P>
  let who: Record<'ana' | 'dani' | 'bia' | 'rui' | 'rui2', Person>
  let streams: Streams
  let all: HeldLines

  beforeEach(() => {
    db = new Db(':memory:')
    db.renamePerson(db.ownerId(), 'Ana')
    people = new People(db)
    hub = new Hub<P>(people, db)
    streams = new Streams()
    all = new HeldLines()
    const join = (name: string, role: 'member' | 'admin', access?: PersonAccess): Person => {
      const r = people.join(people.createInvite(db.owner(), { role, ...(access ? { access } : {}) }).code, name)
      if (!('person' in r)) throw new Error(r.error)
      return r.person
    }
    db.saveAgent(agent('a1'))
    db.saveAgent(agent('a2'))
    db.createConversation({ id: 'ch', kind: 'channel', name: 'geral', members: ['a1'] })
    db.createConversation({ id: 'ch2', kind: 'channel', name: 'vendas', members: ['a2'] })
    const picked: PersonAccess = { mode: 'picked', sectors: [], agents: ['a1'], channels: ['ch'] }
    who = { ana: db.owner(), dani: join('Dani', 'admin'), bia: join('Bia', 'member'), rui: join('Rui', 'member', picked), rui2: join('Rita', 'member', picked) }
    for (const p of Object.values(who)) db.createConversation({ id: `dm-${p.id}`, kind: 'dm', name: 'a1', members: ['a1'], owner: p.id })
    db.createConversation({ id: 'closed', kind: 'channel', name: 'reserva', members: ['a1'], createdBy: who.ana.id, people: [{ id: who.ana.id, since: 0 }, { id: who.bia.id, since: 0 }] })
  })

  let lines = 0
  // A page of this person's: its line in the hub and in the server's streams, joined as /events does.
  const open = (p: Person, device = `key-of-${p.id}`): { held: HeldLine; port: P; by: Holder; first: Conn } => {
    const id = `${ID.slice(0, -4)}${String(++lines).padStart(4, '0')}`
    const by: Holder = { who: p.role === 'owner' ? { owner: true, role: 'owner' } : { person: p.id, role: p.role }, ...(p.role === 'owner' ? {} : { device }) }
    const first = conn()
    const held: HeldLine = new HeldLine(id, by, first, all, true, false, () => port.close())
    const port: P = { postMessage: (m) => held.send(m), close: () => (hub.delete(port), streams.delete(id), held.end()) }
    streams.add(id, { who: by.who as Who, send: (m) => port.postMessage(m), end: () => port.close(), forget: () => held.forget() })
    hub.add(port, p.role === 'owner' ? {} : { person: p.id, device })
    return { held, port, by, first }
  }
  const say = (id: string, conversationId: string, text: string, at = Date.now()): Message => {
    const m: Message = { id, conversationId, author: { kind: 'agent', id: 'a1' }, text, at }
    db.saveMessage(m)
    return m
  }
  const notice = (type: 'person-changed' | 'person-removed', id: string): boolean => personNotice({ type, id }, { signins: new Signins(async () => undefined), grants: new Grants(async () => false), viewers: new Viewers(), streams })

  it('is what they may see, thing by thing, for an owner, an admin, a member and a restricted one', () => {
    for (const heritage of [false, true]) {
      const since = Date.now() - 60_000
      db.setMeta('heritageAt', heritage ? String(since) : '0')
      const pages = Object.values(who).map((p) => ({ p, away: open(p), stays: open(p, `other-${p.id}`) }))
      for (const { away, stays } of pages) (away.held.send(delta('a')), stays.held.send(delta('a')), away.held.dropped(away.first))
      const n = heritage ? 'h' : 'n'
      const messages = ['ch', 'ch2', 'closed', ...Object.values(who).map((p) => `dm-${p.id}`)].flatMap((c) => [say(`${n}-old-${c}`, c, `antes em ${c}`, since - 1_000), say(`${n}-new-${c}`, c, `agora em ${c}`)])
      const approvals = ['ch', 'ch2', 'closed', `dm-${who.bia.id}`].flatMap((c) => ['a1', 'a2'].map((a) => approval(`${n}-${c}-${a}`, c, who.bia.id, a)))
      const memories = [...Object.values(who).map((p): Memory => ({ id: `${n}-me-${p.id}`, scope: personScope(p.id), text: `de ${p.name}`, state: 'active', origin: 'me', messageIds: [], createdAt: 1, confirmedAt: 1 })), ...['a1', 'a2'].map((a): Memory => ({ id: `${n}-${a}`, scope: a, text: `de ${a}`, state: 'active', origin: 'agent', messageIds: [], createdAt: 1, confirmedAt: 1 })), { id: `${n}-private`, scope: 'a1', text: 'da DM', state: 'active', origin: 'agent', messageIds: [], createdAt: 1, confirmedAt: 1, privateTo: who.bia.id } satisfies Memory]
      for (const m of messages) (hub.emit({ type: 'message', message: m }), hub.emit({ type: 'delta', id: m.id, text: `+${m.id}` }))
      for (const a of approvals) hub.emit({ type: 'approval', approval: a })
      for (const m of memories) hub.emit({ type: 'memory', memory: m })
      for (const { p, away, stays } of pages) {
        const back = conn()
        expect(away.held.resume(away.by, back, 1), p.name).toBe(true)
        const got = back.events()
        expect(got, p.name).toEqual(stays.first.events().slice(1)) // the same as their page that never left
        const seen = messages.filter((m) => people.canSeeConversation(p, db.conversation(m.conversationId)) && people.visibleAt(p, m)).map((m) => m.id)
        expect(got.flatMap((e) => (e.type === 'message' ? e.message.id : [])), p.name).toEqual(seen)
        expect(got.flatMap((e) => (e.type === 'delta' ? e.id : [])), p.name).toEqual(seen)
        expect(got.flatMap((e) => (e.type === 'approval' ? e.approval.id : [])), p.name).toEqual(approvals.filter((a) => people.canSeeApproval(p, a)).map((a) => a.id))
        expect(got.flatMap((e) => (e.type === 'memory' ? e.memory.id : [])), p.name).toEqual(memories.filter((m) => people.canSeeMemory(p, m)).map((m) => m.id))
        away.port.close()
        stays.port.close()
      }
    }
  })

  // Something was said while the page was away; then their access changed.
  const missed = (p: Person, conversationId = 'ch'): ReturnType<typeof open> => {
    const x = open(p)
    hub.emit({ type: 'message', message: say(`before-${conversationId}-${lines}`, conversationId, 'ouvido') })
    x.held.dropped(x.first)
    hub.emit({ type: 'message', message: say(`missed-${conversationId}-${lines}`, conversationId, 'segredo') })
    return x
  }
  const nothing = (x: ReturnType<typeof open>, why: string): void => {
    const c = conn()
    expect(x.held.resume(x.by, c, x.first.last()), why).toBe(false)
    expect(c.text, why).toBe('')
    expect(all.size, why).toBe(0)
  }

  it('is nothing for someone removed, signed out of that device, or whose role or access changed', () => {
    const removed = missed(who.bia)
    hub.closeFor(who.bia.id) // removePerson
    nothing(removed, 'removed')
    const removedBySrv = missed(who.bia)
    notice('person-removed', who.bia.id)
    nothing(removedBySrv, 'removed, as the server hears it')
    const signedOut = missed(who.bia)
    hub.closeDevice(signedOut.by.device!) // removeDevice
    nothing(signedOut, 'signed out')
    // A new role or access closes their pages 200 ms later: a page back in between gets none of it either.
    const changed = missed(who.rui)
    notice('person-changed', who.rui.id)
    nothing(changed, 'role or access changed')
    const kept = missed(who.bia)
    notice('person-changed', who.rui.id)
    expect(kept.held.resume(kept.by, conn(), kept.first.last()), "someone else's change").toBe(true)
  })

  it('is nothing from before a message was deleted, they left a closed channel, or the people changed', () => {
    const gone: [string, CoreEvent, string][] = [
      ['a message deleted', { type: 'messages_removed', conversationId: 'closed', ids: ['x'], artifacts: [] }, 'closed'],
      ['out of a closed channel', { type: 'conversation_removed', id: 'closed', for: who.bia.id }, 'closed'],
      ['a memory of theirs deleted', { type: 'memory_removed', id: 'k', for: who.bia.id }, 'ch'],
      ["someone's role, access or cover", { type: 'people', people: db.people() }, 'ch']
    ]
    for (const [why, event, conversationId] of gone) {
      const x = missed(who.bia, conversationId)
      hub.emit(event)
      nothing(x, why)
      // A page that had heard everything until then goes on, and hears that it went.
      const y = open(who.bia)
      hub.emit({ type: 'message', message: say(`heard-${lines}`, conversationId, 'ouvido') })
      y.held.dropped(y.first)
      hub.emit(event)
      const back = conn()
      expect(y.held.resume(y.by, back, y.first.last()), why).toBe(true)
      expect(back.events().map((e) => e.type), why).toEqual([event.type])
      y.port.close()
    }
    // What leaves someone else's sight is not news to them, and takes nothing from them.
    const x = missed(who.bia)
    hub.emit({ type: 'conversation_removed', id: `dm-${who.rui.id}`, for: who.rui.id })
    expect(x.held.resume(x.by, conn(), x.first.last())).toBe(true)
  })
})
