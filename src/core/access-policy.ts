// What a restricted member (PersonAccess) may reach, on the server. The rule itself is in
// src/shared/access.ts, the same one the page shows; this is where the core asks it: which agents
// a request may use, which conversations it may open, and the error for what is out of reach.
import { L } from '../shared/lang'
import { restricted, seesChannel, visibleAgentIds } from '../shared/access'
import type { Agent, Conversation, Person, Routine } from '../shared/types'
import type { Db } from './db'

type Who = Pick<Person, 'role' | 'access'>

export const hiddenAgentError = (): string => L('core.accessPolicy.thatAgentIsntAvailableTo')

// The agents this person sees, over the whole team as it is now; undefined: all of them. Asked for each row of an
// opening (Db.reading), so it is worked out once there, per access.
const agentsSeenBy = (db: Db, person: Who | undefined): Set<string> | undefined =>
  restricted(person) ? db.once(`agentsSeen:${JSON.stringify(person!.access)}`, () => visibleAgentIds(person, db.agentTree())) : undefined
export const seesAgent = (db: Db, person: Who | undefined, agentId: string): boolean => agentsSeenBy(db, person)?.has(agentId) ?? true

// The agents this person may use (all of them when nothing is cut). `keep`: one that stays anyway,
// like the agent answering, so a prompt built from the list still has it. What they see is read over the
// whole team: a sector is found by its head, who may not be in the list asked about (a DM has only its agent).
export function agentsFor<T extends Pick<Agent, 'id' | 'reportsTo'> & Partial<Pick<Agent, 'archived' | 'kind' | 'entry'>>>(db: Db, person: Who | undefined, agents: T[], keep?: string): T[] {
  const seen = agentsSeenBy(db, person)
  return seen ? agents.filter((a) => seen.has(a.id) || a.id === keep) : agents
}

// Throws for an agent a restricted person can't reach (or that no longer exists). Anyone who sees
// everything goes on exactly as before.
export function assertAgentVisible(db: Db, person: Who, agentId: string): void {
  if (!restricted(person)) return
  if (!db.agent(agentId) || !seesAgent(db, person, agentId)) throw new Error(hiddenAgentError())
}

// Whether a conversation is within this person's access: a closed channel they are in (and no one else, the
// owner and admins included); an open channel they were given; a DM with an agent they see. (Whose a DM is,
// stays with dmOwner.) An open channel and a DM aren't asked for someone who sees everything.
export function withinAccess(db: Db, person: Who & Pick<Person, 'id'>, c: Pick<Conversation, 'kind'> & Partial<Pick<Conversation, 'id' | 'name' | 'people'>>): boolean {
  if (c.kind !== 'dm' && c.people) return c.people.some((p) => p.id === person.id)
  if (!restricted(person)) return true
  if (c.kind === 'dm') return !!c.name && seesAgent(db, person, c.name)
  return !!c.id && seesChannel(person, c.id)
}

// A channel a restricted member makes is theirs to see: it joins their access.
export function grantOwnChannel(db: Db, person: Person, channelId: string): void {
  const now = db.person(person.id) ?? person // read again: one request may make more than one channel
  if (restricted(now)) db.setPersonAccess(now.id, { ...now.access!, channels: [...now.access!.channels, channelId] })
}

// The members a restricted person asks for in a channel: only agents they see; the ones they can't see stay as they were.
export function membersFor(db: Db, person: Person, current: string[], asked: string[]): string[] {
  const seen = agentsSeenBy(db, person)
  return seen ? [...asked.filter((a) => seen.has(a)), ...current.filter((a) => !seen.has(a))] : asked
}

// What a person is told of another: their access only goes to admins and to themself.
export function accessVisibleTo(viewer: Pick<Person, 'id' | 'role'>, who: Pick<Person, 'id'>): boolean {
  return viewer.role === 'owner' || viewer.role === 'admin' || viewer.id === who.id
}

export function peopleFor(viewer: Pick<Person, 'id' | 'role'>, people: Person[]): Person[] {
  return people.map((p) => {
    if ((!p.access && !p.email) || accessVisibleTo(viewer, p)) return p
    const { access: _a, email: _email, emailBy: _by, emailAt: _at, ...rest } = p
    return rest
  })
}

// A reply by an agent this person can't see is not theirs to retry or continue.
export function assertReplyVisible(db: Db, person: Who, messageId: string): void {
  const author = db.message(messageId)?.author
  if (author?.kind === 'agent' && !seesAgent(db, person, author.id)) throw new Error(hiddenAgentError())
}

// A routine whose person (its owner) can no longer see its agent, or the channel it posts in: it doesn't run.
export function routineCut(db: Db, r: Pick<Routine, 'agentId' | 'owner' | 'conversationId'> & Partial<Pick<Routine, 'scope'>>): boolean {
  const owner = r.owner ? db.person(r.owner) : undefined
  // A person's own routine in a closed channel they are no longer in. The channel's routines are its people's,
  // whoever made them: they go on for the ones still there.
  const where = owner ? db.conversationOwner(r.conversationId) : undefined
  if (owner && r.scope !== 'channel' && where?.kind === 'channel' && where.people && !where.people.some((p) => p.id === owner.id)) return true
  if (!restricted(owner)) return false
  if (!seesAgent(db, owner, r.agentId)) return true
  const c = db.conversation(r.conversationId)
  return !!c && !withinAccess(db, owner!, c)
}

// The people whose view is cut down now: their open pages read it again when what they see changes.
export const restrictedIds = (db: Db): string[] => db.people().filter((p) => restricted(p)).map((p) => p.id)

// The agents either person of a conversation between two people may call in there: the ones both see (never the
// Tuca, who is each person's own).
export function pairAgents(db: Db, c: Pick<Conversation, 'people'>): Agent[] {
  const all = db.once('agents', () => db.agents()).filter((a) => !a.archived && a.kind !== 'tuca')
  const two = (c.people ?? []).map((p) => db.person(p.id)).filter((p): p is Person => !!p)
  return two.reduce((left, p) => agentsFor(db, p, left), all)
}

// A conversation between two people, named for whoever reads it: the other person's name, as its label and its
// name. A screen that knows pairs names it itself; one that doesn't (the phone app, which shows a channel's name)
// shows that instead of its "pair-…" slug. What the core keeps is the slug: this is only what goes out.
export function pairLabelFor<T extends Partial<Pick<Conversation, 'pair' | 'people' | 'label' | 'name'>>>(db: Db, viewerId: string, c: T): T {
  if (!c.pair) return c
  const other = c.people?.find((p) => p.id !== viewerId)?.id
  const name = other ? (db.person(other) ?? db.removedPerson(other))?.name : undefined
  return name ? { ...c, label: name, name } : c
}

// A restricted viewer's channels, with the members they can't see left out (a DM is its one agent's, decided
// elsewhere). A conversation between two people has no agents of its own: what it shows as members is who may be
// called in there.
export function viewedConversations<T extends Pick<Conversation, 'kind' | 'members'> & Partial<Pick<Conversation, 'pair' | 'people' | 'defaultAgentId'>>>(db: Db, person: Who | undefined, cs: T[]): T[] {
  const withPairs = cs.map((c) => (c.pair ? { ...c, members: pairAgents(db, c).map((a) => a.id) } : c))
  const seen = agentsSeenBy(db, person)
  if (!seen) return withPairs
  return withPairs.map((c) => {
    if (c.kind === 'dm') return c
    const visible = { ...c, members: c.members.filter((m) => seen.has(m)) }
    if (visible.defaultAgentId && !seen.has(visible.defaultAgentId)) delete visible.defaultAgentId
    return visible
  })
}

// Changing a channel (its name, topic, agents): only one this person still sees, even one they made.
// Read again: the same request may have just given it to them (a channel card makes one, then fills it).
export function assertChannelVisible(db: Db, person: Person, c: Pick<Conversation, 'id' | 'kind'> & Partial<Pick<Conversation, 'people'>>): void {
  const now = db.person(person.id) ?? person
  if (!withinAccess(db, now, c)) throw new Error(L('core.accessPolicy.thatChannelIsntAvailable'))
}
