// A reproducible chat install for comparing what each person sees when the chat opens. Fictional people,
// agents and messages with fixed text and fixed offsets in time, written by the real Db, and the real core's
// invite, join and snapshot paths. docs/chat-baseline.md describes the scenario and how to measure it.
import { AsyncLocalStorage } from 'node:async_hooks'
import { join } from 'node:path'
import { StatementSync, DatabaseSync } from 'node:sqlite'
import { performance } from 'node:perf_hooks'
import { Db } from '../../src/core/db'
import type { Agent, Conversation, Message, Person, Routine, Run } from '../../src/shared/types'
import { bootCore, type Client, type TestCore } from './core'

const T0 = Date.UTC(2026, 0, 5, 12) // the install's history before its first invite
const SECOND = 1000

export type Who = 'owner' | 'admin' | 'member' | 'peer'
const NAMES: Record<Who, string> = { owner: 'Owen', admin: 'Ada', member: 'Mia', peer: 'Pat' }

const agent = (id: string, name: string): Agent => ({ id, name, handle: id, role: 'Fictional helper', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const AGENTS = [agent('scribe', 'Scribe'), agent('planner', 'Planner')]

export interface Install {
  core: TestCore
  ids: Record<Who, string>
  clients: Record<Who, Client>
  conversations: Map<string, string> // conversation id → label
  heritageAt: number
  routineId: string
  db: () => Db // a second connection to the same file, for writing history with fixed times
}

// Before the core opens the folder: the owner's settings, the agents, an open channel and the owner's DM, and
// what was said there while the owner was alone.
function prepare(dir: string): void {
  const db = new Db(join(dir, 'tucano.db'))
  try {
    db.setSettings({ language: 'en' })
    for (const a of AGENTS) db.saveAgent(a)
    db.createConversation({ id: 'general', kind: 'channel', name: 'general', members: ['scribe'] })
    db.createConversation({ id: 'dm-owner', kind: 'dm', name: 'scribe', members: ['scribe'] })
    const owner = db.ownerId()
    const at = (s: number): number => T0 + s * SECOND
    write(db, { id: 'pre-1', conversationId: 'general', author: { kind: 'person', id: owner }, text: 'before invite: budget draft', at: at(1) })
    write(db, { id: 'pre-2', conversationId: 'general', author: { kind: 'agent', id: 'scribe' }, text: 'before invite: budget notes', at: at(2), run: done(at(3)) })
    write(db, { id: 'pre-root', conversationId: 'general', author: { kind: 'person', id: owner }, text: 'before invite: launch plan', at: at(4) })
    write(db, { id: 'pre-dm', conversationId: 'dm-owner', author: { kind: 'person', id: owner }, text: 'owner dm: salary review', at: at(5) })
    write(db, { id: 'pre-dm-reply', conversationId: 'dm-owner', author: { kind: 'agent', id: 'scribe' }, text: 'owner dm: salary notes', at: at(6), run: done(at(7)) })
  } finally {
    db.close()
  }
}

const done = (endedAt: number): Run => ({ status: 'done', steps: [], endedAt })

// A message as the core keeps one, then the unread marks it leaves for whoever reads that conversation
// (nobody has it open).
export function write(db: Db, m: Message): void {
  db.saveMessage(m)
  db.recordActivity(m, null)
}

const joinAs = async (core: TestCore, owner: Client, role: 'admin' | 'member', name: string): Promise<Person> => {
  const { code } = await owner.call<{ code: string }>('createInvite', { role })
  const r = await core.ask<{ data: { person?: Person; error?: string } }>({ type: 'join', code, name }, 'join-result')
  if (!r.data.person) throw new Error(r.data.error)
  return r.data.person
}

// Boots one core (one per test file: the module runs once) on a new install with the scenario's people and
// conversations. Messages after the invite are left to `writeHistory` or the caller.
export async function bootInstall(): Promise<Install> {
  process.env['TUCANO_LOCALE'] = 'en'
  const core = await bootCore({ server: true, prepare })
  const owner = core.connect()
  await owner.call('setMyName', { name: NAMES.owner })
  const ids = { owner: (await owner.call<{ you: string }>('snapshot')).you } as Record<Who, string>
  ids.admin = (await joinAs(core, owner, 'admin', NAMES.admin)).id
  ids.member = (await joinAs(core, owner, 'member', NAMES.member)).id
  ids.peer = (await joinAs(core, owner, 'member', NAMES.peer)).id
  const clients = { owner, admin: core.connect(ids.admin), member: core.connect(ids.member), peer: core.connect(ids.peer) }
  const conversations = new Map<string, string>([['general', '#general'], ['dm-owner', 'dm:owner/scribe']])
  conversations.set(await owner.call<string>('createChannel', { name: 'ops', people: [ids.member] }), '#ops (owner, member)')
  conversations.set(await clients.member.call<string>('createChannel', { name: 'project-x', people: [ids.admin], agentIds: ['planner'] }), '#project-x (member, admin)')
  conversations.set(await clients.member.call<string>('openPair', { personId: ids.peer }), 'pair:member/peer')
  conversations.set(await clients.member.call<string>('openDm', { agentId: 'scribe' }), 'dm:member/scribe')
  conversations.set(await clients.peer.call<string>('openDm', { agentId: 'scribe' }), 'dm:peer/scribe')
  const routine = await owner.call<Routine>('saveRoutine', { routine: { name: 'Daily digest', agentId: 'scribe', conversationId: 'general', prompt: 'Summarize the day', schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: '08:00' }, enabled: true, scope: 'channel' } })
  const db = (): Db => new Db(join(core.dataDir, 'tucano.db'))
  const probe = db()
  const heritageAt = Number(probe.meta('heritageAt'))
  probe.close()
  if (!heritageAt) throw new Error('the first invite set no history limit')
  return { core, ids, clients, conversations, heritageAt, routineId: routine.id, db }
}

const label = (install: Install, conversationId: string): string => install.conversations.get(conversationId) ?? `unknown:${conversationId}`
export const idOf = (install: Install, wanted: string): string => {
  for (const [id, l] of install.conversations) if (l === wanted) return id
  throw new Error(`no conversation ${wanted}`)
}

// The history after the invite, at fixed offsets from it. In #general: a thread started early that gets the
// newest reply, a routine's run, then enough messages to push both out of the core's first page (the newest
// 100 outside threads), with two at the same millisecond across the page's edge and two more tied in the middle.
export const FILLERS = 110
export function writeHistory(install: Install): void {
  const db = install.db()
  const { ids, heritageAt: h } = install
  const at = (s: number): number => h + s * SECOND
  const person = (w: Who): Message['author'] => ({ kind: 'person', id: ids[w] })
  const scribe: Message['author'] = { kind: 'agent', id: 'scribe' }
  const planner: Message['author'] = { kind: 'agent', id: 'planner' }
  const general = 'general'
  try {
    write(db, { id: 'pre-root-reply', conversationId: general, author: person('admin'), text: 'reply after invite to a thread from before it', at: at(1), threadId: 'pre-root' })
    write(db, { id: 'old-root', conversationId: general, author: person('admin'), text: 'old thread: release checklist', at: at(2) })
    write(db, { id: 'old-reply-1', conversationId: general, author: person('peer'), text: 'old thread: first reply', at: at(3), threadId: 'old-root' })
    write(db, { id: 'routine-ask', conversationId: general, author: { kind: 'routine', id: install.routineId }, text: 'Summarize the day', at: at(4), routine: { name: 'Daily digest', scheduledAt: at(4), late: false } })
    write(db, { id: 'routine-reply', conversationId: general, author: scribe, text: 'routine reply: nothing urgent today', at: at(5), run: done(at(6)) })
    const who: Who[] = ['owner', 'admin', 'member', 'peer']
    // Newest first, the first page is fillers 11 to 110: 10 and 11 share a millisecond, so 10 comes too.
    const fillerAt = (i: number): number => (i === 10 ? at(10 + 11) : i === 51 ? at(10 + 50) : at(10 + i))
    for (let i = 1; i <= FILLERS; i++) {
      write(db, { id: `filler-${i}`, conversationId: general, author: person(who[i % who.length]!), text: `general ${String(i).padStart(3, '0')}`, at: fillerAt(i) })
    }
    write(db, { id: 'old-reply-2', conversationId: general, author: person('member'), text: 'old thread: newest reply', at: at(500), threadId: 'old-root' })

    const ops = idOf(install, '#ops (owner, member)')
    write(db, { id: 'ops-1', conversationId: ops, author: person('owner'), text: 'ops: vendor shortlist', at: at(201) })
    write(db, { id: 'ops-2', conversationId: ops, author: person('member'), text: 'ops: shortlist checked', at: at(202) })

    const project = idOf(install, '#project-x (member, admin)')
    write(db, { id: 'px-1', conversationId: project, author: person('member'), text: 'project-x: confidential scope', at: at(211) })
    write(db, { id: 'px-2', conversationId: project, author: planner, text: 'project-x: planner estimate', at: at(212), run: done(at(213)) })
    write(db, { id: 'px-3', conversationId: project, author: person('admin'), text: 'project-x: admin approves', at: at(214) })

    const pair = idOf(install, 'pair:member/peer')
    write(db, { id: 'pair-1', conversationId: pair, author: person('member'), text: 'pair: private between member and peer', at: at(221) })
    write(db, { id: 'pair-2', conversationId: pair, author: person('peer'), text: 'pair: peer answers privately', at: at(222) })
    write(db, { id: 'pair-3', conversationId: pair, author: person('peer'), text: 'pair: same millisecond A', at: at(223) })
    write(db, { id: 'pair-4', conversationId: pair, author: person('peer'), text: 'pair: same millisecond B', at: at(223) })

    write(db, { id: 'dm-owner-1', conversationId: 'dm-owner', author: person('owner'), text: 'owner dm: after invite', at: at(231) })
    const memberDm = idOf(install, 'dm:member/scribe')
    write(db, { id: 'dm-member-1', conversationId: memberDm, author: person('member'), text: 'member dm: draft my review', at: at(241) })
    write(db, { id: 'dm-member-2', conversationId: memberDm, author: scribe, text: 'member dm: review drafted', at: at(242), run: done(at(243)) })
    const peerDm = idOf(install, 'dm:peer/scribe')
    write(db, { id: 'dm-peer-1', conversationId: peerDm, author: person('peer'), text: 'peer dm: plan my week', at: at(251) })
    write(db, { id: 'dm-peer-2', conversationId: peerDm, author: scribe, text: 'peer dm: week planned', at: at(252), run: done(at(253)) })
  } finally {
    db.close()
  }
}

// ---------- what a person's opening holds, with ids and times left out ----------

export interface Snap {
  you: string
  conversations: Conversation[]
  messages: Message[]
  since?: Record<string, number>
  routines: Routine[]
  agents: Agent[]
  people: Person[]
}

export interface View {
  conversations: { label: string; kind: string; closed: boolean; pair: boolean; unread: number; older: boolean }[]
  messages: Record<string, string[]>
  routines: string[]
  agents: string[]
  people: string[]
}

export function viewOf(install: Install, snap: Snap): View {
  const whoIs = new Map(Object.entries(install.ids).map(([w, id]) => [id, w]))
  const text = new Map(snap.messages.map((m) => [m.id, m.text]))
  const author = (m: Message): string => {
    const a = m.author
    if (a.kind === 'person') return whoIs.get(a.id) ?? 'someone'
    if (a.kind === 'agent') return a.id
    if (a.kind === 'routine') return 'routine'
    return 'system'
  }
  const messages: Record<string, string[]> = {}
  for (const m of snap.messages) {
    const line = `${author(m)}${m.threadId ? ` [thread: ${text.get(m.threadId) ?? 'not shown'}]` : ''}: ${m.text}`
    ;(messages[label(install, m.conversationId)] ??= []).push(line)
  }
  return {
    conversations: snap.conversations.map((c) => ({ label: label(install, c.id), kind: c.kind, closed: !!c.people, pair: !!c.pair, unread: c.unread ?? 0, older: snap.since?.[c.id] !== undefined })),
    messages,
    routines: snap.routines.map((r) => `${r.name} in ${label(install, r.conversationId)}`),
    agents: snap.agents.map((a) => a.id),
    people: snap.people.map((p) => whoIs.get(p.id) ?? 'someone')
  }
}

// ---------- counting the queries ----------

// Count statements across all databases for one opening. Timers started by the core at boot and
// other people's concurrent openings have their own async contexts.
export interface Queries {
  total: number
  bySql: Map<string, number>
}
const opening = new AsyncLocalStorage<Queries>()
const tally = (sql: string): void => {
  const counting = opening.getStore()
  if (!counting) return
  counting.total++
  const key = sql.replace(/\s+/g, ' ').trim()
  counting.bySql.set(key, (counting.bySql.get(key) ?? 0) + 1)
}
const statement = StatementSync.prototype as unknown as Record<string, (...a: unknown[]) => unknown>
for (const method of ['all', 'get', 'run', 'iterate']) {
  const original = statement[method]!
  statement[method] = function (this: StatementSync, ...args: unknown[]) {
    tally(this.sourceSQL)
    return original.apply(this, args)
  }
}
const database = DatabaseSync.prototype as unknown as Record<string, (sql: unknown) => unknown>
const exec = database['exec']!
database['exec'] = function (this: DatabaseSync, sql: unknown) {
  tally(String(sql))
  return exec.call(this, sql)
}

// A full opening, as a page does it: connect as the person, then ask for the snapshot.
export async function open(core: TestCore, person: string | undefined): Promise<{ snap: Snap; queries: Queries; ms: number }> {
  const queries: Queries = { total: 0, bySql: new Map() }
  return opening.run(queries, async () => {
    const start = performance.now()
    const client = core.connect(person)
    const snap = await client.call<Snap>('snapshot')
    const ms = performance.now() - start
    return { snap, queries: { total: queries.total, bySql: new Map(queries.bySql) }, ms }
  })
}
