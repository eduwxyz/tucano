// The window opens on a first part of the workspace and the rest comes while people and agents go on: whatever the
// order of parts and events, it ends as a window that got everything in one piece at the same moment and heard the same.
// Two windows (the real store) on one database, each with a line of its own that keeps the order, as the real one does.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/core/db'
import { firstPart, openingPart, PAGE } from '../src/core/opening'
import { People } from '../src/core/people'
import { comingAfter, nextSize, withPart } from '../src/renderer/src/opening'
import type { CoreEvent, OpeningPart, Params, Snapshot } from '../src/shared/rpc'
import { briefSteps } from '../src/shared/run-brief'
import { answersInThread, tailOf } from '../src/shared/message-versions'
import type { Agent, Approval, Conversation, Message, Person, Run, Settings, Step } from '../src/shared/types'

type Store = typeof import('../src/renderer/src/store')

const random = (seed: number): (() => number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// A workspace with something for every way a conversation can come: longer than a page, with threads old and new, all of
// it routine runs, short, closed, and someone's own; and people and agents going on in it.
class Office {
  db = new Db(':memory:')
  people = new People(this.db)
  working = new Set<string>()
  lines: Line[] = []
  clock: number
  n = 0
  heritage = 0
  deleted = false

  // `deletes`: without them, nothing about the end state may differ at all.
  constructor(private rand: () => number, heritage = false, private deletes = true, private wild = false) {
    const db = this.db
    db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
    db.addPerson({ id: 'edu', name: 'Edu', role: 'member', about: '' })
    for (const id of ['lia', 'theo', 'hidden']) db.saveAgent({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'bia' } as Agent)
    const channel = (id: string, extra: Partial<Conversation> = {}): void => db.createConversation({ id, kind: 'channel', name: id, threads: true, members: ['lia', 'theo'], ...extra })
    channel('long')
    channel('threads')
    channel('runs')
    channel('closed', { people: [{ id: 'bia', since: 0 }], createdBy: 'bia' })
    channel('cut')
    for (const p of [db.ownerId(), 'bia']) db.createConversation({ id: `dm-${p}`, kind: 'dm', name: 'lia', members: ['lia'], owner: p })
    db.setPersonAccess('edu', { mode: 'picked', sectors: [], agents: ['lia'], channels: ['long', 'runs', 'cut'] })
    db.saveRoutine({ id: 'r1', name: 'R', agentId: 'lia', conversationId: 'runs', prompt: 'p', schedule: { days: [1], time: '09:00' }, enabled: false, createdAt: 1, owner: 'bia' })
    // What was said before anyone opens it. The clock ends now, as a real one: parts are asked for as of a moment.
    const before = 900
    this.clock = Date.now() - 10 * before - 60_000
    for (let i = 0; i < before; i++) {
      if (heritage && i === 500) db.setMeta('heritageAt', String((this.heritage = this.tick())))
      const c = this.pick(['long', 'long', 'threads', 'threads', 'runs', 'closed', 'cut', 'dm-bia'])
      if (c === 'runs') this.run(i > 850 ? undefined : 'done')
      else this.say(c, this.rand() < 0.5 ? this.someone() : { kind: 'agent', id: this.pick(['lia', 'theo']) }, this.threadIn(c))
      if (i % 40 === 0) this.ask(c)
    }
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rand() * list.length)]!
  }
  // `wild`: the computer's clock is set back now and then, by up to all that was said so far.
  tick = (): number => (this.clock += this.wild && this.rand() < 0.02 ? -Math.floor(this.rand() * 9000) : 1 + Math.floor(this.rand() * 8))
  someone = (): Message['author'] => ({ kind: 'person', id: this.pick([this.db.ownerId(), 'bia', 'edu']) })
  threadIn(c: string): string | undefined {
    if (c !== 'threads' || this.rand() < 0.3) return undefined
    const roots = this.db.openingRoots(c, this.rand() < 0.2 ? 400 : 12).page
    return roots.length ? this.pick(roots).id : undefined
  }
  say(conversationId: string, author: Message['author'], threadId?: string, extra: Partial<Message> = {}): Message {
    const at = this.tick()
    const steps: Step[] = Array.from({ length: Math.floor(this.rand() * 3) }, (_, i) => ({ id: `s${this.n}-${i}`, label: 'Read', output: 'the whole of it', status: 'done' }))
    const m: Message = { id: `m${this.n++}`, conversationId, author, text: `said ${this.n}`, at, ...(threadId ? { threadId } : {}), ...(author.kind === 'agent' ? { run: { status: 'done', depth: 1, startedAt: at, endedAt: at, steps } as unknown as Run } : {}), ...extra }
    this.save(m)
    return m
  }
  save(m: Message): void {
    this.db.saveMessage(m)
    this.working[m.run?.status === 'working' ? 'add' : 'delete'](m.id)
    if (!this.db.messageDeleted(m)) this.tell({ type: 'message', message: m })
  }
  // `together`: the reply is written in the millisecond of its request, as often happens.
  run(status: Run['status'] = 'working', together = this.rand() < 0.5): void {
    const ask = this.say('runs', { kind: 'routine', id: 'r1' })
    this.say('runs', { kind: 'agent', id: 'lia' }, undefined, { ...(together ? { at: ask.at } : {}), run: { status, steps: [], routineAsk: ask.id } as unknown as Run })
  }
  ask(c: string): void {
    const id = `ap${this.n}`
    const pending = this.rand() < 0.3
    const m = this.say(c, { kind: 'agent', id: 'lia' }, undefined, { run: { status: pending ? 'waiting_approval' : 'done', steps: [], approvalId: id } as unknown as Run })
    this.db.createApproval({ id, hash: id, agentId: this.pick(['lia', 'theo']), conversationId: c, messageId: m.id, connectorId: 'k', connectorName: 'K', tool: 't', args: {}, why: '', highRisk: false, state: 'pending', createdAt: m.at, expiresAt: m.at + 1, requestedBy: this.pick(['bia', 'edu']) } as Approval)
    if (!pending) this.db.decideApproval(id, 'approved', undefined, 'bia')
    this.tell({ type: 'approval', approval: this.db.approvals().find((a) => a.id === id)! })
  }

  tell(event: CoreEvent): void {
    for (const l of this.lines) {
      const mine = this.people.eventFor(event, l.person())
      if (mine) l.out.push(() => l.hear(mine))
    }
  }

  // Something happens, said as the core says it.
  happen(): void {
    const db = this.db
    const c = this.pick(db.conversations())
    const all = db.openingMessages(PAGE, [c.id]).messages
    const m = all.length ? this.pick(all) : undefined
    const what = this.rand()
    if (what < 0.25 || (!this.deletes && ((what >= 0.7 && what < 0.88) || (what >= 0.9 && what < 0.92)))) this.say(c.id, this.someone(), this.threadIn(c.id))
    else if (what < 0.35) this.say(c.id, { kind: 'agent', id: 'lia' }, this.threadIn(c.id), { run: { status: 'working', steps: [] } as unknown as Run })
    else if (what < 0.55) {
      // A reply under way goes on, by words or by a step, or ends.
      const id = this.pick([...this.working, undefined])
      const w = id && db.message(id)
      if (!w) return
      if (this.rand() < 0.4) return this.tell({ type: 'delta', id: w.id, text: ' more' })
      const ends = this.rand() < 0.4
      this.save({ ...w, text: `${w.text} and more`, run: { ...w.run!, status: ends ? 'done' : 'working', steps: [...w.run!.steps, { id: `s${this.n++}`, label: 'Ran', output: 'out', status: 'done' }] } })
    } else if (what < 0.62) {
      this.ask(c.id)
    } else if (what < 0.7) {
      const a = this.pick([...db.approvalsWaiting(), undefined])
      if (!a) return
      db.decideApproval(a.id, 'refused', undefined, 'bia')
      this.tell({ type: 'approval', approval: db.approvals().find((x) => x.id === a.id)! })
      const asked = db.message(a.messageId)
      if (asked?.run) this.save({ ...asked, run: { ...asked.run, status: 'done' } })
    } else if (what < 0.78 && m) {
      const ids = [m.id, ...db.threadReplyIds(m.id)]
      db.deleteMessages(ids)
      this.deleted = true
      this.tell({ type: 'messages_removed', conversationId: c.id, ids, artifacts: [] })
    } else if (what < 0.88 && m && m.author.kind === 'person' && !m.id.startsWith('heritage')) {
      // Edited and answered again: what followed goes away, or an older version comes back with what followed it.
      const tail = tailOf(m, db.messagesAfter(c.id, m.at - 1), answersInThread(c, true)).map((x) => x.id)
      this.deleted = true
      const { back } = db.swapVersion(m.id, tail, [], m.version && this.rand() < 0.6 ? { n: this.pick(Array.from({ length: m.version.of }, (_, i) => i + 1).filter((n) => n !== m.version!.n)) } : { text: `again ${this.n++}` }, this.tick())
      this.tell({ type: 'messages_removed', conversationId: c.id, ids: tail, artifacts: [] })
      this.tell({ type: 'message', message: db.message(m.id)! })
      for (const x of back) this.tell({ type: 'message', message: x })
    } else if (what < 0.9) {
      if (db.conversation('runs')) this.run()
    } else if (what < 0.92 && c.id !== 'long') {
      db.deleteConversation(c.id)
      this.deleted = true
      this.tell({ type: 'conversation_removed', id: c.id })
    } else if (what < 0.94) {
      const id = `new-${this.n++}`
      db.createConversation({ id, kind: 'channel', name: id, members: ['lia'] })
      this.tell({ type: 'conversation', conversation: db.conversation(id)! })
    } else if (what < 0.95) {
      const edu = db.person('edu')!
      const channels = edu.access!.channels
      const gone = this.pick(channels)
      if (gone === 'long' || !gone) return
      db.setPersonAccess('edu', { ...edu.access!, channels: channels.filter((x) => x !== gone) })
      this.tell({ type: 'conversation_removed', id: gone, for: 'edu' })
    }
  }

  snapshot(p: Person, ask: Params<'snapshot'>): Snapshot {
    const { db, people } = this
    return db.reading(() => {
      const first = ask?.first ? firstPart({ db, people }, p, ask.open, this.working) : undefined
      const snap = people.snapshotFor(p, { settings: { engines: {} } as Settings, agents: db.agents(), ...(first ?? db.openingMessages(PAGE, people.conversationsFor(p).map((c) => c.id))), connectors: [], approvals: first?.approvals ?? db.approvals(), memories: [], artifacts: [], miniApps: [], computers: [], browsers: [], routines: db.routines(), skills: [], platform: 'mac', packaged: false, isolatedComputers: true })
      return { ...snap, messages: snap.messages.map(briefSteps) }
    })
  }
  part = (p: Person, ask: NonNullable<Params<'openingPart'>>): OpeningPart => this.db.reading(() => openingPart(this, p, ask))
}

// One window's line: what it asks for waits its turn, and what the core says arrives in the order it was said.
class Line {
  asked: (() => void)[] = []
  out: (() => void)[] = []
  hear: (e: CoreEvent) => void = () => {}
  parts = 0
  store!: Store

  constructor(private office: Office, private who: string, private inParts: boolean, private between: () => void) {}
  person = (): Person => (this.who === 'owner' ? this.office.db.owner() : this.office.db.person(this.who)!)

  call = (method: string, params?: unknown): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const answer = (work: () => unknown): void => {
        const result = structuredClone(work())
        this.between() // something can be said between working an answer out and sending it
        this.out.push(() => resolve(result))
      }
      if (method === 'snapshot') this.asked.push(() => answer(() => this.office.snapshot(this.person(), this.inParts ? (params as Params<'snapshot'>) : {})))
      else if (method === 'openingPart') this.asked.push(() => (this.parts++, answer(() => this.office.part(this.person(), params as NonNullable<Params<'openingPart'>>))))
      else reject(new Error(`not here: ${method}`))
    })

  async open(): Promise<void> {
    vi.resetModules()
    vi.doMock('../src/renderer/src/rpc', () => ({ call: this.call, connect: async (hear: (e: CoreEvent) => void) => void (this.hear = hear), disconnect: () => {} }))
    this.store = await import('../src/renderer/src/store')
    this.office.lines.push(this)
    void this.store.start()
    await settled()
  }
}
const settled = (): Promise<void> => new Promise((r) => setImmediate(r))

afterEach(() => void vi.doUnmock('../src/renderer/src/rpc'))

async function lived(seed: number, who: string, heritage: boolean, wild = false): Promise<{ office: Office; parts: Line; whole: Line }> {
  Object.assign(globalThis, { window: { tucano: { onNavigate() {}, viewing() {} } } })
  const rand = random(seed)
  const office = new Office(rand, heritage, seed % 2 === 0, wild)
  let opening = true
  const parts = new Line(office, who, true, () => void (!opening && rand() < 0.3 && office.happen()))
  const whole = new Line(office, who, false, () => {})
  await parts.open()
  await whole.open()
  // Both ask at the same moment.
  parts.asked.shift()!()
  whole.asked.shift()!()
  opening = false
  for (let i = 0; i < 40; i++) {
    const what = rand()
    if (what < 0.45) office.happen()
    else if (what < 0.65) parts.asked.shift()?.()
    else if (what < 0.95) parts.out.shift()?.()
    else if (parts.store.getState().ready) {
      // The person goes somewhere, and scrolls up there: the same in both, once both are there.
      const to = office.pick(['long', 'threads', 'runs'])
      if (parts.store.getState().conversations.some((c) => c.id === to)) parts.store.navigate({ kind: 'conversation', id: to })
    }
    await settled()
  }
  while (parts.asked.length || parts.out.length) {
    ;(rand() < 0.5 || !parts.out.length ? parts.asked.shift() : parts.out.shift())?.()
    await settled()
  }
  while (whole.out.length) {
    whole.out.shift()!()
    await settled()
  }
  return { office, parts, whole }
}

// SEEDS=500 for a long run of it.
const seeds = Array.from({ length: Number(process.env['SEEDS'] ?? 4) }, (_, i) => i + 1)
describe.each([['the owner', 'owner', false, false], ['a member', 'bia', false, false], ['a restricted member', 'edu', false, false], ['a member, with a heritage', 'bia', true, false], ['a restricted member, with a heritage', 'edu', true, false], ['the owner, whose clock goes back', 'owner', false, true]] as const)('a window opened in parts, for %s', (_, who, heritage, wild) => {
  it.each(seeds)('ends as one opened in one piece (%i)', async (seed) => {
    const { office, parts, whole } = await lived(seed, who, heritage, wild)
    const a = parts.store.getState()
    const b = whole.store.getState()
    expect(whole.parts).toBe(0)
    expect(parts.parts).toBeGreaterThan(3)
    expect(a.coming).toBeNull()
    expect(a.conversations.map((c) => c.id)).toEqual(b.conversations.map((c) => c.id))
    const person = parts.person()
    // Less what isn't theirs to see anymore: a conversation that went, or that they lost, before its approvals came.
    const now = new Map(office.db.approvals().filter((x) => office.people.canSeeApproval(person, x)).map((x) => [x.id, x.state]))
    // (With a clock set back, one asked for since is where its time says, as in the next opening; in one piece it stays last until then.)
    const settled = (list: Approval[]): Approval[] => (wild ? list.toSorted((x, y) => x.createdAt - y.createdAt) : list).filter((x) => now.has(x.id))
    expect(settled(a.approvals).map((x) => [x.id, x.state])).toEqual(settled(b.approvals).map((x) => [x.id, x.state]))
    expect(a.approvals.filter((x) => !b.approvals.some((y) => y.id === x.id))).toEqual([])
    expect(a.inbox).toEqual(b.inbox)
    const read = (m: Message): boolean => office.people.visibleAt(person, m)
    const said = (m: Message | undefined): unknown => [m?.id, m?.text, m?.version, m?.run?.status, m?.run?.steps.length]
    for (const c of b.conversations) {
      const here = parts.store.messagesIn(a, c.id)
      const there = whole.store.messagesIn(b, c.id)
      const line = `heritage:${c.id}`
      const ids = new Set(here.map((m) => m.id))
      const from = a.further[c.id] ?? a.history[c.id] ?? 0
      // All of what one piece brought is here, the same, in the same order (less an old run whose request was deleted before its part was made, or whose answer is now another one, said by a clock set back).
      const same = there.filter((m) => (m.id !== line || ids.has(line)) && !(m.at < from && !ids.has(m.id) && (wild || (m.run?.routineAsk && !office.db.message(m.run.routineAsk)))))
      // (In the order of each place: outside threads, and in each thread.)
      const places = (list: Message[]): Record<string, Message[]> => Object.fromEntries(['', ...new Set(list.map((m) => m.threadId ?? ''))].map((t) => [t, list.filter((m) => (m.threadId ?? '') === t)]))
      expect(places(here.filter((m) => same.some((x) => x.id === m.id)))).toEqual(places(same))
      // The line for what a member may not read: a run from before it puts it there in one piece, with some of the page still to
      // read above it; in parts, only the page does.
      if (there.some((m) => m.id === line) && !ids.has(line)) expect(from).toBeGreaterThanOrEqual(office.heritage)
      // From as far back, give or take what was deleted before its part was made, and really all of it.
      else if (!office.deleted) expect([c.id, from]).toEqual([c.id, b.history[c.id] ?? 0])
      const all = office.db.messagesAfter(c.id, from - 1).filter(read)
      expect(here.filter((m) => m.at >= from && !m.threadId && m.id !== line).map(said)).toEqual(all.filter((m) => !m.threadId).map(said))
      // Nothing else is here (a part made after something was deleted goes a little further back), and all of it is true and theirs to read.
      expect(office.deleted && seed % 2 === 1).toBe(false)
      if (!office.deleted && !wild) expect(places(here.filter((m) => m.id !== line))).toEqual(places(there.filter((m) => m.id !== line)))
      for (const m of here) if (m.id !== line) expect([said(m), read(m)]).toEqual([said(office.db.message(m.id)), true])
      expect(here.map((m) => m.at)).toEqual(here.map((m) => m.at).sort((x, y) => x - y))
    }
    expect(Object.keys(a.messages).filter((id) => !a.conversations.some((c) => c.id === id) && a.messages[id]!.length)).toEqual(Object.keys(b.messages).filter((id) => !b.conversations.some((c) => c.id === id) && b.messages[id]!.length))
  })
})

// Every part someone's window asks for, one after the other.
function inParts(office: Office, p: Person, open?: string): { first: Snapshot; parts: OpeningPart[] } {
  const first = office.snapshot(p, { first: true, ...(open ? { open } : {}) })
  const { asOf, opened, stopped } = first.rest!
  const parts: OpeningPart[] = []
  const waits = first.conversations.map((c) => c.id).filter((id) => id !== opened || stopped)
  if (stopped) waits.unshift(...waits.splice(waits.indexOf(stopped.id), 1))
  for (let from = stopped?.from; waits.length; ) {
    const part = office.part(p, { asOf, conversationIds: waits.slice(0, 5), ...(from ? { from } : {}) })
    parts.push(part)
    for (const id of part.done) waits.splice(waits.indexOf(id), 1)
    from = part.stopped?.from
  }
  for (const list of ['approvals', 'runs'] as const) {
    let from: string | undefined
    do {
      const part = office.part(p, { asOf, list, ...(from ? { from } : {}) })
      parts.push(part)
      from = part.stopped?.from
    } while (from)
  }
  return { first, parts }
}
const NOBODY: Omit<OpeningPart, 'done'> = { messages: [], since: {}, approvals: [] }

describe.each([['no heritage', false], ['a heritage half way', true]])('the parts of an opening, with %s', (_, heritage) => {
  const office = new Office(random(7), heritage)
  office.db.addPerson({ id: 'dani', name: 'Dani', role: 'admin', about: '' })
  const { db, people } = office

  it.each(['owner', 'dani', 'bia', 'edu'])('are for %s, row by row, what each rule says of that row alone', (name) => {
    const p = name === 'owner' ? db.owner() : db.person(name)!
    const { first, parts } = inParts(office, p)
    const whole = office.snapshot(p, {})
    expect(whole.rest).toBeUndefined()
    // Asked one at a time, outside `reading`: each answer read from the database on its own.
    const reads = (id: string): boolean => people.canSeeConversation(p, db.conversationOwner(id))
    const messages = [first, ...parts].flatMap((x) => x.messages).filter((m) => !m.id.startsWith('heritage:'))
    expect(messages.filter((m) => !reads(m.conversationId) || !people.visibleAt(p, m))).toEqual([])
    const approvals = [first, ...parts].flatMap((x) => x.approvals)
    expect(approvals.filter((a) => !people.canSeeApproval(p, a))).toEqual([])
    // Nothing of the opening in one piece is left out, nor different.
    const by = new Map(messages.map((m) => [m.id, m]))
    for (const m of whole.messages) if (!m.id.startsWith('heritage:')) expect(by.get(m.id)).toEqual(m)
    expect(new Set(approvals.map((a) => a.id))).toEqual(new Set(whole.approvals.map((a) => a.id)))
    // The line where a member's reading begins: in the conversations whose page has something from before, and those alone.
    const lines = new Set([first, ...parts].flatMap((x) => x.messages).filter((m) => m.id.startsWith('heritage:')).map((m) => m.conversationId))
    const cut = db.conversations().map((c) => c.id).filter((id) => {
      const { page, threads } = db.openingRoots(id, PAGE)
      return reads(id) && db.withReplies([...page.map((m) => m.id), ...threads]).some((m) => !people.visibleAt(p, m))
    })
    expect([...lines].sort()).toEqual(cut.sort())
    if (heritage && name === 'bia') expect(cut).not.toEqual([])
    // Small enough to be taken up again by a line that drops, and for what is asked meanwhile not to wait.
    expect(Math.max(...parts.map((x) => x.messages.length))).toBeLessThan(150)
  })

  it('have about as many messages as asked for, within reason', () => {
    const p = db.owner()
    const asOf = db.lastMessage()
    const many = (size?: number): number => office.part(p, { asOf, conversationIds: ['long', 'dm-' + p.id, 'cut'], ...(size === undefined ? {} : { size }) }).messages.length
    expect([many(-5), many(0), many(20.4)]).toEqual([many(20), many(20), many(20)])
    expect(many(20)).toBeGreaterThanOrEqual(20)
    expect(many(20)).toBeLessThan(40)
    expect(many(40)).toBeLessThan(many())
    expect(many()).toBe(many(80))
    expect(many(1e9)).toBe(many(320))
  })

  it('bring nothing of a conversation that is not theirs, and say no more than of one that never was', () => {
    const edu = db.person('edu')!
    const asOf = db.lastMessage()
    const owners = `dm-${db.ownerId()}`
    for (const id of [owners, 'dm-bia', 'closed', 'threads', 'never']) expect(office.part(edu, { asOf, conversationIds: [id] })).toEqual({ ...NOBODY, done: [id] })
    expect(office.part(edu, { asOf, conversationIds: ['closed'], from: db.openingRoots('closed', 5).page[2]!.id })).toEqual({ ...NOBODY, done: ['closed'] })
    // The owner's own page asks for someone's DM: the same.
    expect(office.part(db.owner(), { asOf, conversationIds: ['dm-bia'] })).toEqual({ ...NOBODY, done: ['dm-bia'] })
    // Opened on one that isn't theirs, it opens where it would have.
    expect(office.snapshot(edu, { first: true, open: 'closed' })).toEqual(office.snapshot(edu, { first: true }))
    expect(office.snapshot(edu, { first: true, open: 'runs' }).rest).toMatchObject({ opened: 'runs' })
  })
})

describe('the first part of an opening', () => {
  it('has the latest of the conversation it opens on, and what is under way and waits on someone anywhere', () => {
    const office = new Office(random(3))
    const { db } = office
    const root = office.say('threads', { kind: 'person', id: 'bia' })
    for (let i = 0; i < 300; i++) office.say('threads', { kind: 'person', id: 'bia' })
    const under = office.say('threads', { kind: 'agent', id: 'lia' }, root.id, { run: { status: 'working', steps: [] } as unknown as Run })
    // One waiting in the page (it goes back 100, whatever the first part has of it), and one from before it.
    const opening = db.openingRoots('threads', PAGE)
    const inPage = opening.page.at(-1)!
    const before = db.openingRoots('threads', 400).page.findLast((m) => m.at < inPage.at && !opening.threads.includes(m.id))!
    for (const m of [inPage, before]) db.createApproval({ id: `waits-${m.id}`, hash: m.id, agentId: 'lia', conversationId: 'threads', messageId: m.id, connectorId: 'k', connectorName: 'K', tool: 't', args: {}, why: '', highRisk: false, state: 'pending', createdAt: 1, expiresAt: 2 } as Approval)
    const first = office.snapshot(db.owner(), { first: true })
    expect(first.rest).toMatchObject({ opened: 'long', stopped: { id: 'long' } })
    const here = first.messages.filter((m) => m.conversationId === 'long')
    expect(here.length).toBeGreaterThanOrEqual(60)
    expect(here.length).toBeLessThan(90)
    // From when it says it's whole, it is.
    expect(here.filter((m) => m.at >= first.since!['long']! && !m.threadId).map((m) => m.id)).toEqual(db.messagesAfter('long', first.since!['long']! - 1).filter((m) => !m.threadId).map((m) => m.id))
    expect(first.messages.map((m) => m.id)).toEqual(expect.arrayContaining([root.id, under.id, inPage.id]))
    expect(first.messages.map((m) => m.id)).not.toContain(before.id)
    expect(first.approvals.map((a) => a.id)).toEqual(expect.arrayContaining([`waits-${before.id}`, ...db.approvalsWaiting().map((a) => a.id)]))
    expect(first.approvals.length).toBeLessThan(db.approvals().length)
    // A new install's first steps count a reply that ended, and something decided.
    expect(first.messages.some((m) => m.author.kind === 'agent' && m.run?.status === 'done')).toBe(true)
    expect(first.approvals.some((a) => a.state !== 'pending')).toBe(true)
  })

  it('brings 800 conversations, and one with a thread of 500 replies, a few at a time', () => {
    const office = new Office(random(9))
    const { db } = office
    for (let i = 0; i < 800; i++) {
      db.createConversation({ id: `c${i}`, kind: 'channel', name: `c${i}`, members: ['lia'], threads: true })
      office.say(`c${i}`, { kind: 'person', id: 'bia' })
    }
    const root = office.say('c400', { kind: 'person', id: 'bia' })
    for (let i = 0; i < 500; i++) office.say('c400', { kind: 'agent', id: 'lia' }, root.id)
    for (const open of ['long', 'c400']) {
      const { first, parts } = inParts(office, db.owner(), open)
      const got = new Set([first, ...parts].flatMap((x) => x.messages).map((m) => m.id))
      expect(office.snapshot(db.owner(), {}).messages.filter((m) => !got.has(m.id))).toEqual([])
      // The thread goes whole, in one part; every other part is small.
      expect([first, ...parts].filter((x) => x.messages.length > 200)).toHaveLength(1)
      expect(parts.length).toBeLessThan(400)
    }
  })

  it('says a conversation is all here when it is, whatever a clock set back wrote since', () => {
    const office = new Office(random(11))
    const { db } = office
    db.createConversation({ id: 'short', kind: 'channel', name: 'short', members: ['lia'], threads: true })
    // The page ends inside a millisecond with nothing before it.
    const { at } = office.say('short', { kind: 'person', id: 'bia' })
    for (let i = 0; i < PAGE; i++) office.say('short', { kind: 'person', id: 'bia' }, undefined, i ? {} : { at })
    const asOf = db.lastMessage()
    office.clock -= 1e6
    office.say('short', { kind: 'person', id: 'bia' })
    const part = office.part(db.owner(), { asOf, conversationIds: ['short'], size: 320 })
    expect(part).toMatchObject({ since: {}, done: ['short'] })
    expect(part.messages).toHaveLength(PAGE + 1)
  })

  it('leaves no run out when something of the page is deleted before the runs come', () => {
    const office = new Office(random(5))
    const { db } = office
    for (let i = 0; i < 90; i++) office.run('done', false)
    const p = db.owner()
    const asOf = db.lastMessage()
    const got = new Set<string>()
    const take = (part: OpeningPart): string | undefined => (part.messages.forEach((m) => got.add(m.id)), part.stopped?.from)
    for (let from: string | undefined, more = true; more; more = !!from) from = take(office.part(p, { asOf, conversationIds: ['runs'], ...(from ? { from } : {}) }))
    db.deleteMessages(db.openingRoots('runs', 5).page.map((m) => m.id))
    for (let from: string | undefined, more = true; more; more = !!from) from = take(office.part(p, { asOf, list: 'runs', ...(from ? { from } : {}) }))
    expect(db.openingMessages(PAGE, ['runs']).messages.map((m) => m.id).filter((id) => !got.has(id))).toEqual([])
  })
})

it('two messages of one millisecond are joined in the order they were written, whichever came first', () => {
  const said = (id: string): Message => ({ id, conversationId: 'c', author: { kind: 'person', id: 'bia' }, text: id, at: 5 })
  const coming = comingAfter({ rest: { asOf: 9 }, conversations: [{ id: 'c' }] } as unknown as Snapshot)!
  const joined = (here: string[], part: string[]): string[] =>
    withPart({ coming, messages: { c: here.map(said) }, approvals: [], history: {}, further: {}, view: null } as unknown as Parameters<typeof withPart>[0], { messages: part.map(said), since: {}, approvals: [], done: ['c'] }, { conversationIds: ['c'] }).messages['c']!.map((m) => m.id)
  expect(joined(['reply'], ['request', 'reply'])).toEqual(['request', 'reply'])
  expect(joined(['request'], ['request', 'reply'])).toEqual(['request', 'reply'])
  expect(joined(['new'], ['request', 'reply'])).toEqual(['request', 'reply', 'new']) // said since
  expect(joined(['request', 'new'], ['request', 'reply'])).toEqual(['request', 'reply', 'new'])
})

it('a part has more messages in it while they come at once, and fewer on a slow line', () => {
  let size = 80
  const next = (took: number): number => (size = nextSize(size, took))
  expect([next(20), next(150), next(150), next(500), next(1500), next(2500), next(3000), next(2500), next(700)]).toEqual([160, 320, 320, 320, 160, 80, 40, 40, 40])
})
