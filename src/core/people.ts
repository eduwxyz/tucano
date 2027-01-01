// The people of a Tucano: who a connection is, what each one may see, and how someone new
// comes in (an invite, then a key). A desktop has one person, its owner; a server has
// whoever was invited. A DM is its person's alone: not even the owner reads it.
import { nodeOf } from '../shared/node-link'
import { workplaceOnGrant } from '../shared/workplace'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { accountEmail } from '../shared/account-email'
import { isLang, L, type Lang } from '../shared/lang'
import { entryOf } from '../shared/connector-catalog'
import { MENTION } from '../shared/mention-text'
import type { CoreEvent, Snapshot, Wire } from '../shared/rpc'
import type { InboxDoc, InboxDocDate } from '../shared/docs'
import { CODE_SPANS, scopePerson, type Agent, type Approval, type Artifact, type BrowserView, type ComputerInfo, type Connector, type Conversation, type Delegation, type Inbox, type InboxProposal, type Invite, type InviteInfo, type Memory, type Message, type MiniApp, type Person, type PersonAccess, type Question, type Role, type RosterAgent, type RosterSnapshot, type Routine, type RoutineInput, type Settings, proposalsOf } from '../shared/types'
import type { Db } from './db'
import { can, isAdmin, isPersonalSetting, must } from './policy-people'
import { maskSecrets } from './step-text'
import { harnessSummary } from './mcp'
import { agentsFor, assertAgentVisible, pairLabelFor, peopleFor, seesAgent, viewedConversations, withinAccess } from './access-policy'
import { cleanAccess, covers, EVERYTHING, restricted, sharedAccess, visibleAgentIds } from '../shared/access'
import { requesterDecides } from '../shared/actions'

export { isAdmin }

export const INVITE_DAYS = 7
// How long "<Nome> entrou no time" waits in the inbox of whoever invited them, and how many dismissals are kept.
export const JOINED_NOTICE_DAYS = 14
const JOINED_SEEN_MAX = 50
// How many people and agents an invite's page lists.
const INVITE_PAGE_LIST = 6
// A picture an invite's page may show: an inline image only (its page loads nothing from anywhere).
const INLINE_PICTURE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/

// What a purge took: whose, their DMs, the routines that lived there, and the files to delete.
export type Purged = { person: string } & ReturnType<Db['purgePerson']>
// What a server keeps of the workspace for itself (serverView).
export type ServerView = Pick<Snapshot, 'you' | 'people' | 'computers'> & { team: string }
const purgedError = (): string => L('core.people.thatPersonsDataWasAlready')
export const MAX_NAME = 60
export const KEEP_REMOVED_DAYS = 30 // a removed person's DMs and memories, kept for a re-invite

// A person's key is `p_` and 43 characters; only its hash is kept, and the same for an invite's code.
export const newKey = (): string => `p_${randomBytes(32).toString('base64url')}`
export const newInviteCode = (): string => randomBytes(24).toString('base64url')
export const hashSecret = (secret: string): string => createHash('sha256').update(secret).digest('base64url')

// A DM is its person's (one without an owner, from before people, is the Tucano owner's); a channel is everyone's.
export const dmOwner = (c: Pick<Conversation, 'kind' | 'owner'>, ownerId: string): string | undefined => (c.kind === 'dm' ? (c.owner ?? ownerId) : undefined)

// The person an agent belongs to (its approvals are theirs), while they have access.
export const agentOwner = (db: Db, agentId: string): Person | undefined => {
  const id = db.agentOwnerId(agentId)
  const person = id ? db.person(id) : undefined
  return person && (!restricted(person) || db.once(`seesAgent:${person.id}:${agentId}`, () => seesAgent(db, person, agentId))) ? person : undefined
}

// Who may decide an agent's approvals: admins, the owner, the person the agent belongs to, and
// whoever covers for that person now.
export function deciders(db: Db, agentId: string, now = Date.now()): string[] {
  const owner = agentOwner(db, agentId)
  return db.people().filter((p) => isAdmin(p) || p.id === owner?.id || covers(owner, p, now)).map((p) => p.id)
}

// A routine's person: whose own it is (a channel routine is the team's: none).
export const routinePerson = (db: Db, r: Pick<Routine, 'scope' | 'owner'> | undefined): Person | undefined =>
  r && r.scope !== 'channel' && r.owner ? db.person(r.owner) : undefined

// A reply for several people at once: nobody's own (no lent computer, personal keys or admin powers),
// within what every one of them can see now. A removed one sees nothing.
export function sharedPerson(db: Db, ids: string[]): Person {
  const none: Person = { id: '', name: '', role: 'member', about: '', access: { mode: 'picked', sectors: [], agents: [], channels: [] } }
  const people = [...new Set(ids)].map((id) => db.person(id) ?? none)
  return { ...none, access: sharedAccess(people, db.agents()) ?? EVERYTHING }
}

// Whom a reply is for: a DM's person; in a channel, whoever wrote last in what it reads (a
// routine's person for a routine run; a channel routine, the Tucano's owner); in the thread of work
// an agent handed down (`delegate`) where no person wrote, the person that work was asked for, so a
// restricted person's ask stays within what they see all the way down; otherwise the owner.
export function requesterOf(db: Db, conv: Pick<Conversation, 'kind' | 'owner'>, history: Message[], threadId?: string): Person {
  const owner = db.owner()
  const dm = dmOwner(conv, owner.id)
  if (dm) return db.person(dm) ?? owner
  const last = [...history].reverse().find((m) => m.author.kind === 'person' || m.author.kind === 'routine')
  if (last?.author.kind === 'routine') return routinePerson(db, db.routine(last.author.id)) ?? owner
  if (last?.author.kind === 'person') return db.person(last.author.id) ?? owner
  const handed = threadId ? db.delegationAt(threadId) : undefined
  // Work handed on from a reply for several people stays theirs: not the owner's, with everything.
  if (handed && !handed.requestedBy && handed.askers?.length) return sharedPerson(db, handed.askers)
  return (handed && db.person(handed.requestedBy)) || owner
}

// Whom a reply is for, only when someone is named: a DM's person, the person who wrote last, a personal
// routine's person (one with no owner set is the Tucano owner's), or whom handed-down work was for. A channel
// routine, or nothing to go by, is no one: what's a person's own (their lent computer) isn't reached then.
export function namedRequester(db: Db, conv: Pick<Conversation, 'kind' | 'owner'>, history: Message[], threadId?: string): string | undefined {
  const dm = dmOwner(conv, db.ownerId())
  if (dm) return dm
  const last = [...history].reverse().find((m) => m.author.kind === 'person' || m.author.kind === 'routine')
  if (last?.author.kind === 'routine') {
    const r = db.routine(last.author.id)
    return r && r.scope !== 'channel' ? (r.owner ?? db.ownerId()) : undefined
  }
  if (last?.author.kind === 'person') return last.author.id
  const handed = threadId ? db.delegationAt(threadId) : undefined
  return handed?.requestedBy || undefined
}

// A lent computer's person, when a connector is one (shared/node-link.ts): unset owner is the Tucano owner.
export const computerOwner = (db: Db, connectorId: string | undefined): string | undefined => {
  const n = nodeOf(connectorId ? db.connectorUrl(connectorId) : undefined)
  return n ? (n.owner ?? db.ownerId()) : undefined
}

// A computer lent to this server (docs/local-node.md), for exactly the agents its person picks, to read and write.
// Its person decides even without being an admin: an agent reaches it only working for them (runs.ts), and the
// node's floors stay (a command never below "write"). An admin may too, as with any connector. Returns the
// agents that changed, saved; throws why not.
export function shareComputer(db: Db, person: Person, connectorId: string, agentIds: string[]): Agent[] {
  const owner = computerOwner(db, connectorId)
  if (!owner) throw new Error(L('core.people.thatIsntALentComputer'))
  if (owner !== person.id && !isAdmin(person)) throw new Error(L('core.people.onlyWhoeverLentTheComputer'))
  const want = new Set(agentIds)
  const connectors = db.connectors()
  const changed: Agent[] = []
  // Only the agents this person sees: someone who reaches part of the team touches only that part.
  for (const a of agentsFor(db, person, db.agents())) {
    if (a.archived || a.kind === 'tuca') continue
    const has = (a.grants[connectorId] ?? 'none') !== 'none'
    if (want.has(a.id) === has) continue
    const grants = { ...a.grants }
    if (want.has(a.id)) grants[connectorId] = 'read_write'
    else delete grants[connectorId]
    const workplace = want.has(a.id) ? workplaceOnGrant(a, connectors) : a.workplace
    db.saveAgent({ ...a, grants, ...(workplace ? { workplace } : {}) })
    changed.push(db.agent(a.id)!)
  }
  return changed
}

// The people whose memories ("about me") a reply gets: a DM's person; in a channel, the people who
// wrote in what it reads (a routine's person for its run), newest first; the requester otherwise.
export function presentPeople(db: Db, conv: Pick<Conversation, 'kind' | 'owner'>, history: Message[], requester: Person): string[] {
  const dm = dmOwner(conv, db.ownerId())
  if (dm) return [dm]
  const ids: string[] = []
  for (const m of [...history].reverse()) {
    const id = m.author.kind === 'person' ? m.author.id : m.author.kind === 'routine' ? routinePerson(db, db.routine(m.author.id))?.id : undefined
    if (id && !ids.includes(id) && db.person(id)) ids.push(id)
  }
  return ids.length ? ids : [requester.id]
}

// "Rotina da Ana", "rotina do #vendas": what an approval from a routine's run is for.
export function routineBehalf(db: Db, r: Routine, settings: Pick<Settings, 'workspaceName'>): string {
  const person = routinePerson(db, r)
  if (person) return L('core.people.workspacenameSRoutine', { workspaceName: person.id === db.ownerId() ? settings.workspaceName || person.name : person.name })
  const c = db.conversation(r.conversationId)
  return c?.kind === 'channel' ? L('core.people.nameRoutine', { name: c.name }) : L('core.people.teamsRoutine')
}

// What the team's log keeps of a routine: its name, unless it lives in a DM, a closed channel or a conversation
// between two people (the name is the words of the people there: "uma rotina pessoal" is all the log says).
export function routineDetail(db: Db, r: Pick<Routine, 'name' | 'conversationId' | 'scope'> | undefined): Record<string, unknown> {
  const c = r && db.conversationOwner(r.conversationId)
  const scope = r?.scope ?? 'me'
  return !r || !c || c.kind === 'dm' || !!c.people ? { name: L('core.people.personalRoutine'), scope } : { name: r.name, scope }
}

// A channel's name, topic, agents and people: whoever looks after it (its maker, or whom it was passed to) and,
// in one open to everyone, the admins; everyone else just talks there. A closed one is its keeper's alone: an
// admin who isn't in it doesn't even see it. A conversation between two people has nothing to change.
export function mayEditChannel(person: Person, c: Pick<Conversation, 'kind' | 'createdBy' | 'people' | 'pair'> | undefined, ownerId: string): boolean {
  if (!c || c.kind !== 'channel' || c.pair) return false
  if ((c.createdBy ?? ownerId) === person.id) return true
  return !c.people && isAdmin(person)
}
export const channelEditError = (): string => L('core.people.onlyWhoeverCreatedTheChannel')

// "@bia", "@biasouza": how a person is called in a message. The first name, when no one else has
// it, or the whole name run together; accents and spaces gone, like a handle.
export const personHandles = (p: Pick<Person, 'name'>): { first: string; full: string } => {
  const plain = p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const words = plain.split(/\s+/).map((w) => w.replace(/[^a-z0-9_-]/g, '')).filter(Boolean)
  return { first: words[0] ?? '', full: words.join('') }
}

// The people as prompts name them: the owner by the workspace's name, so one person reads as always.
export function promptPeople(db: Db, settings: Pick<Settings, 'workspaceName'>, removed = false): Person[] {
  const owner = db.ownerId()
  return db.people({ removed }).map((p) => (p.id === owner && settings.workspaceName ? { ...p, name: settings.workspaceName } : p))
}

// The people a message calls with @name. An agent's handle is never a person: an agent named like
// someone keeps the @ (people are told apart by their full name then).
// A whole name typed out after the @ ("@Ana Teste") is that person, the longest name that fits
// winning: with "Ana" and "Ana Teste" both here, "@Ana Teste" is Ana Teste and "@Ana" is Ana.
export function mentionedPeople(text: string, people: Person[], agents: Pick<Agent, 'handle'>[]): Person[] {
  const agentHandles = new Set(agents.map((a) => a.handle.toLowerCase()))
  const handles = people.map((p) => ({ p, ...personHandles(p), words: plainWords(p.name) }))
  const found: Person[] = []
  const plain = text.replace(CODE_SPANS, ' ')
  for (const m of plain.matchAll(MENTION)) {
    const h = m[2]!.toLowerCase()
    if (agentHandles.has(h)) continue
    const start = m.index + m[1]!.length + 1
    const after = fold(plain.slice(start, start + 200)).replace(/[ \t]+/g, ' ')
    const spelled = handles
      .filter((x) => x.words.length > 1 && after.startsWith(x.words.join(' ')) && !/[a-z0-9_-]/.test(after[x.words.join(' ').length] ?? ''))
      .sort((a, b) => b.words.length - a.words.length)[0]
    // A handle two people share (names from before they had to differ) calls neither: no guessing.
    const fulls = handles.filter((x) => x.full === h)
    const firsts = handles.filter((x) => x.first === h)
    const hit = spelled ?? (fulls.length === 1 ? fulls[0] : !fulls.length && firsts.length === 1 ? firsts[0] : undefined)
    if (hit && !found.includes(hit.p)) found.push(hit.p)
  }
  return found
}
// Whether the message's @mentions name a person (anyone, even one who left, or a first name two
// people share) and no agent: it's written to people, whoever ends up told.
export function toPeopleOnly(text: string, everyone: Pick<Person, 'name'>[], agents: Pick<Agent, 'handle'>[]): boolean {
  const agentHandles = new Set(agents.map((a) => a.handle.toLowerCase()))
  const handles = everyone.map((p) => ({ ...personHandles(p), words: plainWords(p.name) }))
  const plain = text.replace(CODE_SPANS, ' ')
  let person = false
  for (const m of plain.matchAll(MENTION)) {
    const h = m[2]!.toLowerCase()
    if (agentHandles.has(h)) return false
    const start = m.index + m[1]!.length + 1
    const after = fold(plain.slice(start, start + 200)).replace(/[ \t]+/g, ' ')
    if (handles.some((x) => x.first === h || x.full === h || (x.words.length > 1 && after.startsWith(x.words.join(' '))))) person = true
  }
  return person
}
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const plainWords = (s: string): string[] => fold(s).split(/\s+/).filter(Boolean)

// A person ask_user names ("Bia", "@bia", "Bia Souza"), among those with access.
// Names as people read them: case, accents and spacing aside. Two people never share one (the
// agents, @mentions and the log tell people apart by name).
// Two names that read the same are the same: other ways of writing a letter (full width, ligatures),
// characters that show nothing (zero width, soft hyphen, direction marks, variation selectors), accents,
// case, spacing, and lookalikes from other alphabets (a Cyrillic "а" for a Latin "a").
// Spacing aside entirely: "Bia TesteSilva" is "Bia Teste Silva" (both are @biatestesilva).
// Punctuation aside too ("Lia.", "@lia", "Bia-Teste" are Lia, lia and Bia Teste): what tells names
// apart is their letters.
export const nameKey = (n: string): string =>
  [...cleanName(n).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '').replace(/rn/g, 'm')].map((c) => LOOKALIKE[c] ?? c).join('')
// A name as it's kept: the same letters written one way, nothing invisible, single spaces. Empty
// when nothing visible is left.
export const cleanName = (n: string): string => stripInvisible(n).replace(/\s+/g, ' ').trim()
// The same letters written one way, less what can't be seen; spacing as typed.
export const stripInvisible = (n: string): string => n.normalize('NFKC').replace(INVISIBLE, '')
// Format characters (zero width, soft hyphen, bidi controls), controls, variation selectors, the
// combining grapheme joiner, and the blank letters some scripts have.
const INVISIBLE = /[\p{Cf}\p{Cc}\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\uffa0\ufe00-\ufe0f]|\udb40[\udd00-\uddef]/gu
// Small skeleton (after NFKC, which already folds full width, mathematical and circled letters, and
// lowercasing): letters of other alphabets that look like a Latin one, the small capitals and
// phonetic letters that pass for one (U+1D00–1D7F, U+0250–02AF, U+A730–A7FF), and digits that pass for letters.
const LOOKALIKE: Record<string, string> = Object.fromEntries(
  [
    ['аa', 'вb', 'еe', 'ёe', 'һh', 'іi', 'їi', 'јj', 'кk', 'мm', 'нh', 'оo', 'рp', 'сc', 'тt', 'уy', 'үy', 'хx', 'ѕs', 'ԁd', 'ӏl', 'ԛq', 'ԝw', 'ьb'], // Cyrillic
    ['αa', 'βb', 'εe', 'ζz', 'ηh', 'ιi', 'κk', 'μm', 'νn', 'οo', 'ρp', 'τt', 'υy', 'χx', 'ϲc', 'ϳj'], // Greek
    ['ıi', 'ȷj', 'ɡg', '0o', '1l'], // Latin and digits
    ['ᴀa', 'ʙb', 'ᴃb', 'ᴄc', 'ᴅd', 'ᴆd', 'ᴇe', 'ꜰf', 'ɢg', 'ʜh', 'ɪi', 'ᴊj', 'ᴋk', 'ʟl', 'ᴍm', 'ɴn', 'ᴎn', 'ᴏo', 'ᴑo', 'ᴓo', 'ᴘp', 'ꞯq', 'ʀr', 'ʁr', 'ᴙr', 'ᴚr', 'ꜱs', 'ᴛt', 'ᴜu', 'ᴝu', 'ᴞu', 'ᴠv', 'ᴡw', 'ʏy', 'ᴢz', 'ᴣz'], // small capitals and phonetic letters
    ['ꞻa', 'ꞽi', 'ꞵb', 'ꞷo', 'ꭓx', 'ꭖx', 'ꭗx', 'ꭘx', 'ꭙx', 'ꭟe', 'ꬲe', 'ꬳe', 'ꬴe', 'ꬺm', 'ꬻn', 'ꬷl', 'ꬸl', 'ꬹl', 'ꬰa', 'ꬱa', 'ꬽo', 'ꬾo', 'ꬿo', 'ꭀo', 'ꭁo', 'ꭂo', 'ꭃo', 'ꭄo', 'ꭅp', 'ꭆr', 'ꭇr', 'ꭈr', 'ꭉr', 'ꭊr', 'ꭋr', 'ꭌr', 'ꭍs', 'ꭎu', 'ꭏu', 'ꭐu', 'ꭑu', 'ꭒu', 'ꭚy', 'ꭜu', 'ꭝl', 'ꭞu', 'ꭣu', 'ꭤa', 'ꭥo'] // Latin Extended-D/E lookalikes
  ].flat().map((pair) => {
    const [from, ...to] = [...pair] // by code point: a lookalike may be outside the BMP
    return [from!, to.join('')]
  })
)
export const nameLongError = (): string => L('core.people.useANameOfUpToMaxnameCharacters', { maxName: MAX_NAME })
export const nameTakenError = (): string => L('core.people.someoneHereAlreadyHasThat')

// How long a question answered for someone stays in their "Pra você", said so (they may be typing).
export const ANSWERED_SHOWN_MS = 30 * 60_000

export function personNamed(name: string, people: Person[]): Person | undefined {
  const want = personHandles({ name: name.replace(/^@/, '') })
  if (!want.full) return undefined
  const handles = people.map((p) => ({ p, ...personHandles(p) }))
  const fulls = handles.filter((x) => x.full === want.full)
  const firsts = handles.filter((x) => x.first === want.full || x.first === want.first)
  return (fulls.length === 1 ? fulls[0] : !fulls.length && firsts.length === 1 ? firsts[0] : undefined)?.p
}

export class People {
  // Documentos' part of the inbox, set by the core once Documentos is open (a People made elsewhere, to check access, has none).
  docsInbox?: (person: Person) => { documents: InboxDoc[]; docDates: InboxDocDate[] }
  // A person's own account on a connector that is each person's, set by the core with the connector manager:
  // how its connection is, or nothing when they connected none (a People made elsewhere knows of none).
  accountOf?: (connectorId: string, personId: string) => { status: Connector['status']; error?: string } | undefined

  constructor(private db: Db) {}

  owner(): Person {
    return this.db.owner()
  }

  // Who a new connection is: the person it names, when they have access; nothing named (a desktop,
  // or a server's owner token), the owner. A removed or unknown person gets nobody: the port closes.
  resolve(data: unknown): Person | undefined {
    const id = (data as { person?: unknown } | null | undefined)?.person
    if (id === undefined || id === null) return this.db.owner()
    return typeof id === 'string' ? this.db.person(id) : undefined
  }

  // ---------- what each one sees ----------

  // The settings as this person gets them: the owner's are the settings; anyone else's display
  // preferences are their own (the Tucano's theme and language until they pick).
  settingsFor(person: Pick<Person, 'id' | 'role'>, s: Settings): Settings {
    if (person.role === 'owner') return s
    // The introduction sets the Tucano up (models, agents): theirs only if they ask to see it again.
    // The wiki's folder is a path on the owner's machine.
    const { sounds: _s, looksSeen: _ls, holidayDecor: _hd, stepsOpen: _so, showThinking: _t, channelLayout: _c, folded: _f, sidebarHidden: _h, navOrder: _no, agentOrder: _ao, sectorOrder: _so2, viewMode: _vm, reachOut: _ro, timeZone: _tz, emailReminderAt: _reminder, onboarding: _o, wikiDir: _w, ...rest } = s
    // Which classifiers exist and which have a key is for those who manage them.
    const { classifiers: _cl, classifierJobs: _cj, classifierKeys: _ck, ...forMember } = rest
    return { ...(person.role === 'admin' ? rest : forMember), onboarding: { done: true }, ...this.db.prefs(person.id) }
  }

  // A settings change by this person: their display preferences are kept on them (the owner's are
  // the settings themselves); what's left is the Tucano's, for the caller to save.
  takePrefs<T extends Partial<Settings>>(person: Pick<Person, 'id' | 'role'>, patch: T): Partial<T> {
    if (person.role === 'owner') return patch
    const mine = Object.fromEntries(Object.entries(patch).filter(([k]) => isPersonalSetting(k))) as Partial<Settings>
    if (Object.keys(mine).length) this.db.setPrefs(person.id, mine)
    return Object.fromEntries(Object.entries(patch).filter(([k]) => !isPersonalSetting(k))) as Partial<T>
  }

  canSeeConversation(person: Person, c: (Pick<Conversation, 'kind' | 'owner'> & Partial<Pick<Conversation, 'id' | 'name' | 'people'>>) | undefined): boolean {
    if (!c) return false
    const dm = dmOwner(c, this.db.ownerId())
    return (dm === undefined || dm === person.id) && withinAccess(this.db, person, c)
  }

  // Whether a message is this person's to read, by when it was said: what a channel held before
  // the Tucano had more people (the heritage) stays the owner's. Not deleted, not anyone else's.
  // Alone, or before the heritage, everything is. A DM is its person's whole.
  visibleAt(person: Pick<Person, 'id' | 'role'>, m: Pick<Message, 'conversationId' | 'at'>): boolean {
    if (person.role === 'owner') return true
    const since = this.heritageAt()
    if (!since || m.at >= since) return true
    return this.conversationOf(m.conversationId)?.kind !== 'channel'
  }
  // A file an agent showed goes with the message it was shown in.
  artifactVisible(person: Pick<Person, 'id' | 'role'>, a: Pick<Artifact, 'conversationId' | 'messageId' | 'createdAt'>): boolean {
    return this.visibleAt(person, this.db.messageMoment(a.messageId) ?? { conversationId: a.conversationId, at: a.createdAt })
  }
  // A mini-app is seen by whoever sees the conversation it was made in, from when it was (src/core/mini-apps.ts).
  // An app of an agent their access leaves out isn't theirs either: it runs on that agent's access.
  miniAppVisible(person: Person, a: Pick<MiniApp, 'agentId' | 'conversationId' | 'messageId' | 'createdAt'>): boolean {
    return !this.agentHidden(person, a.agentId) && this.canSeeConversation(person, this.conversationOf(a.conversationId)) && this.visibleAt(person, this.db.messageMoment(a.messageId) ?? { conversationId: a.conversationId, at: a.createdAt })
  }
  // The apps this person sees, each with their own pin.
  miniAppsFor(person: Person, apps: MiniApp[]): MiniApp[] {
    const pins = new Set(this.db.miniAppPins(person.id))
    return apps.filter((a) => this.miniAppVisible(person, a)).map((a) => ({ ...a, pinned: pins.has(a.id) }))
  }
  heritageAt(): number {
    return this.db.once('heritageAt', () => Number(this.db.meta('heritageAt') ?? 0))
  }
  // Where a member's view of a channel starts: one line, in place of what came before.
  // A page of one conversation's messages (scrolling back, a thread) as this person reads it.
  pageFor(person: Pick<Person, 'id' | 'role'>, messages: Message[]): Message[] {
    const shown = messages.filter((m) => this.visibleAt(person, m))
    return shown.length < messages.length ? [this.boundaryLine(messages[0]!.conversationId), ...shown] : shown
  }

  private boundaryLine(conversationId: string): Message {
    return { id: `heritage:${conversationId}`, conversationId, author: { kind: 'system' }, text: L('core.people.earlierHistoryVisibleToThe'), at: this.heritageAt() }
  }

  // Why this person can't reach a conversation, or nothing when they can. Someone else's DM says
  // only that (decision 1: that it exists is no secret, what's in it is).
  conversationError(person: Person, id: string | undefined): string | undefined {
    const c = id ? this.conversationOf(id) : undefined
    if (!c) return L('core.people.thatConversationNoLonger')
    return this.canSeeConversation(person, c) ? undefined : L('core.people.thatConversationBelongsTo')
  }

  private conversationOf(id: string): Pick<Conversation, 'id' | 'kind' | 'name' | 'owner' | 'people' | 'pair'> | undefined {
    return this.db.once(`conversation:${id}`, () => this.db.conversationOwner(id))
  }

  // Whose lent computer a connector is (one that names nobody is the owner's), read once for a list of approvals.
  private lentBy(connectorId: string | undefined): string | undefined {
    return connectorId ? this.lent().get(connectorId) : undefined
  }
  private lent(): Map<string, string | undefined> {
    return this.db.once('lent', () => new Map(this.db.connectors().flatMap((c): [string, string | undefined][] => (nodeOf(c.url) ? [[c.id, computerOwner(this.db, c.id)]] : []))))
  }

  // An approval reaches who may decide it and who asked; one in a channel, everyone who reads the
  // channel too. One from a DM, or from a conversation between two people, never goes past its
  // deciders and requester.
  canSeeApproval(person: Person, a: Approval): boolean {
    // A call on someone's own account is theirs alone: no admin, not the agent's person, no one covering.
    if (a.account) return a.account === person.id
    if (a.requestedBy === person.id) return true
    // A command on someone's lent computer reaches them and who asked, as canDecide has it: no admin, not the agent's person.
    const computer = this.lentBy(a.connectorId)
    if (computer) {
      if (computer === person.id) return true
      const c = this.conversationOf(a.conversationId)
      return !!c && c.kind !== 'dm' && !c.pair && this.canSeeConversation(person, c)
    }
    if (this.db.once(`deciders:${a.agentId}`, () => deciders(this.db, a.agentId)).includes(person.id)) return true
    const c = this.conversationOf(a.conversationId)
    return !!c && c.kind !== 'dm' && !c.pair && this.canSeeConversation(person, c)
  }

  // A person's memories ("about me") are theirs; an agent's notes are everyone's, but one made in a
  // DM is that DM's person's alone.
  canSeeMemory(person: Person, m: Pick<Memory, 'scope' | 'privateTo'>): boolean {
    if (m.privateTo) return m.privateTo === person.id
    const of = scopePerson(m.scope)
    return of === undefined ? !this.agentHidden(person, m.scope) : of === person.id // an agent's notes: not of one they can't see
  }

  // The conversation and time of the reply a streamed piece belongs to, read once for everyone it may go to (emit).
  // Undefined for any other event, and for a message that's gone, whose last words reach no one.
  placeOf(event: CoreEvent): Pick<Message, 'conversationId' | 'at'> | undefined {
    return event.type === 'delta' || event.type === 'thinking' ? this.db.messagePlace(event.id) : undefined
  }

  // The event as this person gets it: undefined when it isn't theirs to see. A conversation
  // carries its unread count, which is each person's own.
  eventFor(event: CoreEvent, person: Person, place = this.placeOf(event)): CoreEvent | undefined {
    const conversation = (id: string): boolean => this.canSeeConversation(person, this.conversationOf(id))
    switch (event.type) {
      case 'message':
        return conversation(event.message.conversationId) && this.visibleAt(person, event.message) ? event : undefined
      case 'delta':
      case 'thinking':
        // What the model is thinking reaches exactly who the reply's text reaches.
        return place && conversation(place.conversationId) && this.visibleAt(person, place) ? event : undefined
      case 'conversation': {
        if (!this.canSeeConversation(person, event.conversation)) return undefined
        const mine = this.db.conversation(event.conversation.id, person.id)
        const [conversation] = viewedConversations(this.db, person, [pairLabelFor(this.db, person.id, event.conversation)])
        return { type: 'conversation', conversation: { ...conversation!, unread: mine?.unread ?? 0 } }
      }
      case 'artifact':
        return conversation(event.artifact.conversationId) && this.artifactVisible(person, event.artifact) ? event : undefined
      // A mini-app, with this person's own pin (a pin's change goes to its person alone).
      case 'mini_app':
        if (event.for && event.for !== person.id) return undefined
        return this.miniAppVisible(person, event.app) ? { type: 'mini_app', app: { ...event.app, pinned: this.db.miniAppPins(person.id).includes(event.app.id) } } : undefined
      // A change to an app's own data: to whoever sees the app, for its open pages.
      case 'mini_app_data': {
        const app = this.db.miniApp(event.appId)
        return app && this.miniAppVisible(person, app) ? event : undefined
      }
      case 'routine':
        return conversation(event.routine.conversationId) ? event : undefined
      case 'approval':
        return this.canSeeApproval(person, event.approval) ? event : undefined
      case 'memory':
        return this.canSeeMemory(person, event.memory) ? event : undefined
      // A person's own profile of an agent's browser reaches them alone: for anyone else it isn't there at all.
      case 'browser':
        return this.agentHidden(person, event.view.agentId) || !this.browserReaches(person, event.view) ? undefined : { type: 'browser', view: this.browserFor(person, event.view) }
      // The screen of a browser working for an agent or a conversation this person doesn't see: not theirs.
      case 'browser_frame':
        return !this.agentHidden(person, event.agentId) && this.browserReaches(person, event) && (!event.conversationId || this.canSeeConversation(person, this.conversationOf(event.conversationId))) ? event : undefined
      // Where a person's own profiles are signed in changed: theirs to read again. The team's: everyone's (each
      // reads over the API what they may: the sites for an admin, a count for anyone else).
      case 'browser_sessions':
        return event.for !== undefined && event.for !== person.id ? undefined : { type: 'browser_sessions' }
      case 'computer':
        return this.agentHidden(person, event.computer.agentId) ? undefined : { type: 'computer', computer: this.computerFor(person, event.computer) }
      case 'inbox':
        return { type: 'inbox', inbox: this.inbox(person) }
      case 'delegations':
        return { type: 'delegations', delegations: this.delegations(person) }
      // What each one let the Tuca do himself: their own.
      case 'leaves':
        return { type: 'leaves', leaves: this.db.tucaLeaves(person.id) }
      // The invites are the admins' to list: a signal only, for them.
      case 'invites':
        return isAdmin(person) ? event : undefined
      // One's own to-dos: theirs alone.
      case 'tasks':
        return event.for === person.id ? event : undefined
      case 'settings':
        return { type: 'settings', settings: this.settingsFor(person, event.settings) }
      case 'messages_removed':
        return conversation(event.conversationId) ? event : undefined
      // Gone from a DM (or someone's own memory): only its person hears of it (its id is no one else's to know).
      case 'conversation_removed':
      case 'routine_removed':
      case 'memory_removed': {
        if (event.for !== undefined && event.for !== person.id) return undefined
        const { for: _f, ...rest } = event
        return rest
      }
      // The team's own things, and signals that carry nothing: everyone (each reads the details over the API, checked there).
      case 'connector':
        return { type: 'connector', connector: this.connectorFor(person, event.connector) }
      case 'agent':
        return this.agentHidden(person, event.agent.id) ? undefined : event
      case 'people':
        return { type: 'people', people: peopleFor(person, event.people), ...(event.former ? { former: event.former } : {}) }
      // This computer's lines to the servers it's lent to: its owner's only.
      case 'node':
        return person.role === 'owner' ? event : undefined
      // An agent taken back right after it was made: its id alone, so whoever had it drops it.
      case 'agent_removed':
      case 'store_catalog':
      case 'voice':
      case 'connector_removed':
      case 'skill':
      case 'skill_removed':
      case 'wiki':
      case 'docs': // a signal only: each page reads docs() again and gets what it may see
        return event
      // A number's state (its link code among it) is the admins' to read.
      case 'whatsapp':
        return isAdmin(person) ? event : undefined
      default: {
        // A kind of event no one decided on yet doesn't compile, and reaches no one.
        const unknown: never = event
        void unknown
        return undefined
      }
    }
  }

  // An agent this person's access leaves out: nothing about it reaches them.
  agentHidden(person: Person, agentId: string): boolean {
    return !seesAgent(this.db, person, agentId)
  }

  // One person's profile of an agent's browser (several people: what they signed in to) is theirs alone to
  // watch: not an admin's, not the owner's. The team's profile goes on to browserFor.
  browserReaches(person: Pick<Person, 'id'>, v: Pick<BrowserView, 'person'>): boolean {
    return !v.person || v.person === person.id
  }

  // An agent's browser working for a conversation this person doesn't see: that it exists, no more
  // (no page, no address, no log).
  browserFor(person: Person, v: BrowserView): BrowserView {
    if (!v.conversationId || this.canSeeConversation(person, this.conversationOf(v.conversationId))) return v
    return { agentId: v.agentId, lane: v.lane, ...(v.person ? { person: v.person } : {}), url: '', title: '', shown: false, log: [], at: v.at }
  }

  // A computer's services started for a conversation this person doesn't see aren't theirs to see.
  // Where a computer's files are on the machine is the owner's to know (a data folder, a home).
  computerFor(person: Person, c: ComputerInfo): ComputerInfo {
    const hidden = c.services.filter((s) => s.conversationId && !this.canSeeConversation(person, this.conversationOf(s.conversationId)))
    const out = hidden.length ? { ...c, services: c.services.filter((s) => !hidden.includes(s)) } : c
    return person.role === 'owner' ? out : { ...out, folder: '' }
  }

  // A connector as this person reads it: the owner, as it is; an admin, its command and address
  // with what looks like a secret masked (a token after --token, a key in the query); anyone else,
  // its name, kind, status and tools and nothing of how it's reached (no command, args, address, env).
  // On a connector that is each person's, everyone gets their own account's state (`mine`) and no one another's:
  // an admin learns who connected (`people`), never how anyone's account is, what it said or whose it is there.
  connectorFor(person: Pick<Person, 'role'> & Partial<Pick<Person, 'id'>>, c: Connector): Connector {
    const { mine: _mine, people: _people, ...team } = c // never taken from what came in: filled in here, for this reader
    const account = c.scope === 'person' && person.id ? this.accountOf?.(c.id, person.id) : undefined
    // Their own account's error, with what looks like a secret masked for anyone but the owner (as an admin reads a connector's).
    const own = account ? { mine: { status: account.status, ...(account.error ? { error: person.role === 'owner' ? account.error : maskSecrets(account.error) } : {}) } } : {}
    const who = c.scope === 'person' && isAdmin(person) ? { people: this.db.connectorAccounts(c.id) } : {}
    if (person.role === 'owner') return { ...team, ...own, ...who }
    // A service of the store that each person connects goes to them with the store's own address (a constant, never
    // the one kept here, which may carry a key): what they are asked to connect shows its name and mark, not a globe.
    const known = c.scope === 'person' ? entryOf(c) : undefined
    const store = known?.local ? { command: known.local.command, args: known.local.args.filter((a) => !a.includes('{')) } : known?.url && !known.url.includes('{') ? { url: known.url } : {}
    // A computer lent to this server: its address is an id and whose it is, no key. Its person needs it to know it as
    // theirs and pick its agents (shareComputer), whatever their role; anyone else's only an admin sees as a computer.
    const node = nodeOf(c.url)
    const lent = node && person.id && node.owner === person.id ? { url: c.url, ...(c.seenAt ? { seenAt: c.seenAt } : {}) } : {}
    if (!isAdmin(person)) return { id: c.id, name: c.name, kind: c.kind, auth: c.auth, status: c.status, tools: c.tools, ...(c.scope ? { scope: c.scope } : {}), ...store, ...lent, ...own }
    return { ...team, ...(c.args ? { args: redactArgs(c.args) } : {}), ...(c.url ? { url: node ? c.url : redactUrl(c.url) } : {}), ...(c.error ? { error: maskSecrets(c.error) } : {}), ...(c.errorDetail ? { errorDetail: maskSecrets(c.errorDetail) } : {}), ...own, ...who }
  }

  // Whether this person may see a file or page that came from a conversation (none: everyone).
  canSeeFrom(person: Person, conversationId: string | undefined): boolean {
    return !conversationId || this.canSeeConversation(person, this.conversationOf(conversationId))
  }

  // Saving a routine: where it goes and, for one that exists, where it is now must both be this
  // person's to reach (no one moves a routine out of someone else's DM), with the rules of both.
  routineSave(person: Person, routine: Pick<RoutineInput, 'id' | 'conversationId' | 'scope' | 'trigger'> & Partial<Pick<RoutineInput, 'agentId'>>): Routine | undefined {
    const reach = (id: string | undefined): void => {
      const why = this.conversationError(person, id)
      if (why) throw new Error(why)
    }
    if (routine.agentId) assertAgentVisible(this.db, person, routine.agentId)
    if (routine.conversationId) reach(routine.conversationId)
    const prev = routine.id ? this.db.routine(routine.id) : undefined
    if (prev) {
      reach(prev.conversationId)
      must(person, { kind: 'routine', routine: prev })
    }
    must(person, { kind: 'routine', routine: { scope: routine.scope ?? prev?.scope ?? 'me', owner: prev?.owner ?? person.id } })
    // A connector check (a trigger reading a connector) is the admins': connectors are.
    if (routine.trigger?.kind === 'poll' && JSON.stringify(routine.trigger) !== JSON.stringify(prev?.trigger)) must(person, { kind: 'admin' })
    return prev
  }

  // "Me avise": a channel routine, by someone who reads that channel (one's own routine always tells them).
  watch(person: Person, routineId: string): Routine {
    const r = this.db.routine(routineId)
    const why = this.conversationError(person, r?.conversationId)
    if (!r || why) throw new Error(why ?? L('core.people.thatRoutineNoLongerExists'))
    if (r.scope !== 'channel') throw new Error(L('core.people.onlyAChannelRoutineCanBe'))
    return r
  }

  // Taking an invite back: an admin's invite (only the owner makes those) is the owner's to take back.
  revokeInvite(by: Person, id: string): void {
    must(by, { kind: 'admin' })
    const invite = this.db.invite(id)
    if (invite?.role === 'admin') must(by, { kind: 'owner' })
    this.db.removeInvite(id)
    this.db.addActivity({ personId: by.id, kind: 'invite.revoked', target: id })
  }

  // Another link for an invite no one used yet (lost, or past its week): the old code stops, and the new one
  // says the same (role, what they do, name, whom it brings back, what they see) for another week. Whoever
  // made it is now whoever renewed it. Whoever may take it back may renew it.
  renewInvite(by: Person, id: string, now = Date.now()): { id: string; code: string; expiresAt: number } {
    must(by, { kind: 'admin' })
    const invite = this.db.invite(id)
    if (!invite || invite.usedAt) throw new Error(L('core.people.thatInviteIsNoLongerValid'))
    if (invite.role === 'admin') must(by, { kind: 'owner' })
    const back = invite.restore ? this.db.removedPerson(invite.restore) : undefined
    if (invite.restore && (!back || back.purgedAt)) throw new Error(purgedError())
    const code = newInviteCode()
    const expiresAt = now + INVITE_DAYS * 86_400_000
    const { usedAt: _u, usedBy: _ub, ...same } = invite
    const renewed: Omit<Invite, 'usedAt' | 'usedBy'> = { ...same, id: hashSecret(code), createdBy: by.id, createdAt: now, expiresAt }
    this.db.tx(() => {
      this.db.removeInvite(id)
      this.db.saveInvite(renewed)
      this.db.addActivity({ personId: by.id, kind: 'invite.renewed', target: renewed.id, detail: { from: id, role: invite.role }, at: now })
    })
    return { id: renewed.id, code, expiresAt }
  }

  // ---------- what waits on someone ----------

  canDecide(person: Person, a: Pick<Approval, 'agentId'> & Partial<Pick<Approval, 'connectorId' | 'tool' | 'args' | 'requestedBy' | 'account'>>): boolean {
    // A call on someone's own account (a connector each person connects) is theirs alone to allow.
    if (a.account) return a.account === person.id
    // A command or a click on someone's lent computer is theirs alone to allow.
    const computer = this.lentBy(a.connectorId)
    if (computer) return computer === person.id
    // A WhatsApp message goes out as the number's owner: admins alone, whoever asked or looks after the agent.
    if (a.connectorId === 'whatsapp') return isAdmin(person)
    // A kind of action the agent leaves to whoever asked: their own request is theirs to allow.
    if (a.requestedBy === person.id && a.connectorId && a.tool && requesterDecides(this.db.agent(a.agentId), { connectorId: a.connectorId, tool: a.tool, args: a.args ?? {} })) return true
    return can(person, { kind: 'approval', agentOwner: agentOwner(this.db, a.agentId) })
  }

  canAnswer(person: Person, q: Question, now = Date.now()): boolean {
    return can(person, { kind: 'question', question: q, askedTo: this.db.person(q.askedTo), now })
  }

  // Approvals this person can decide, and the questions waiting on them: asked to them (or to
  // someone they cover for), a DM's question waiting on their yes, or one past its deadline that
  // they had asked for. A question from a DM that isn't theirs comes without where it was asked.
  // Work handed down the tree that is open, or ended in the last day, in channels this person sees.
  // An agent carrying on in its DM with whoever asked (a private hand-off) is known where it was asked too: whoever
  // reads that conversation and not the DM gets only that it is being worked on, by whom, for whom, and how it
  // ended. Nothing of what was asked or said there, no question, no approval and no result go with it.
  delegations(person: Person, now = Date.now()): Delegation[] {
    return this.db.liveDelegations(now - 86_400_000).flatMap((d) => {
      if (this.canSeeConversation(person, this.conversationOf(d.conversationId))) return [d]
      if (!d.private || !this.canSeeConversation(person, this.conversationOf(d.originConversationId))) return []
      const bare: Delegation = { id: d.id, from: d.from, to: d.to, conversationId: d.conversationId, rootId: d.rootId, originConversationId: d.originConversationId, ...(d.originThreadId ? { originThreadId: d.originThreadId } : {}), originMessageId: d.originMessageId, requestedBy: d.requestedBy, text: '', state: d.state, private: true, createdAt: d.createdAt, ...(d.endedAt ? { endedAt: d.endedAt } : {}) }
      return [bare]
    })
  }

  inbox(person: Person, now = Date.now()): Inbox {
    const approvals = this.db.approvalsWaiting().filter((a) => this.canDecide(person, a) && this.canSeeApproval(person, a))
    // A question from a DM that isn't theirs comes without where it was asked.
    const shown = (q: Question): Inbox['questions'][number] => {
      if (this.canSeeConversation(person, this.conversationOf(q.conversationId))) return q
      const { conversationId: _c, threadId: _t, ...only } = q
      return only
    }
    const questions = this.db.openQuestions().flatMap((q) => {
      const waiting =
        q.confirm === 'pending'
          ? q.requestedBy === person.id
          : q.askedTo === person.id || covers(this.db.person(q.askedTo), person, now) || (now >= q.deadlineAt && q.requestedBy === person.id)
      if (!waiting) return []
      // Its decisions, to answer them on the card from here too (the question only, as its text is).
      const run = this.db.message(q.id)?.run
      return [{ ...shown(q), ...(run?.questions?.length ? { decisions: run.questions, ...(run.answers ? { answers: run.answers } : {}) } : {}) }]
    })
    // Asked to them and answered a moment ago by someone else (an admin, whoever covers for them).
    const answered = this.db.answeredQuestions(now - ANSWERED_SHOWN_MS).filter((q) => q.askedTo === person.id && q.answeredBy !== person.id).map(shown)
    const proposals = isAdmin(person) ? this.forwardedProposals() : []
    const harness = this.harnessNotices(person)
    const joined = this.joinedNotices(person, now)
    // Documents never break the inbox: if Documentos can't say, they are left out.
    let docs: { documents: InboxDoc[]; docDates: InboxDocDate[] } | undefined
    try {
      docs = this.docsInbox?.(person)
    } catch {}
    return { approvals, questions, ...(answered.length ? { answered } : {}), ...(proposals.length ? { proposals } : {}), ...(harness.length ? { harness } : {}), ...(joined.length ? { joined } : {}), ...(docs?.documents.length ? { documents: docs.documents } : {}), ...(docs?.docDates.length ? { docDates: docs.docDates } : {}) }
  }

  // What this person's harnesses changed over MCP since they last looked: one line per harness,
  // counting each thing once however often it changed ("Claude Code criou ou mudou 3 agentes e 2 rotinas").
  harnessNotices(person: Pick<Person, 'id'>): NonNullable<Inbox['harness']> {
    const seen = Number(this.db.meta(`harnessSeen:${person.id}`) ?? 0)
    // Per harness: what it made and what it changed, each thing once (made wins over changed).
    const by = new Map<string, { made: Map<string, Set<string>>; changed: Map<string, Set<string>>; at: number }>()
    for (const e of this.db.activity({ personId: person.id, limit: 200 })) {
      if (e.at <= seen) break
      const via = typeof e.detail?.['via'] === 'string' ? e.detail['via'] : undefined
      if (!via) continue
      const [kind = '', what = ''] = e.kind.split('.')
      const one = by.get(via) ?? { made: new Map<string, Set<string>>(), changed: new Map<string, Set<string>>(), at: e.at }
      if (!by.has(via)) by.set(via, one)
      const into = /^(created|added|proposed)$/.test(what) ? one.made : one.changed
      const set = into.get(kind) ?? new Set<string>()
      set.add(e.target ?? e.id)
      into.set(kind, set)
    }
    const count = (m: Map<string, Set<string>>, minus?: Map<string, Set<string>>): Record<string, number> =>
      Object.fromEntries([...m].map(([k, set]) => [k, [...set].filter((id) => !minus?.get(k)?.has(id)).length]))
    return [...by].map(([name, v]) => ({ name, at: v.at, text: harnessSummary(name, count(v.made), count(v.changed, v.made)) }))
  }

  harnessNoticeSeen(person: Pick<Person, 'id'>, now = Date.now()): void {
    this.db.setMeta(`harnessSeen:${person.id}`, String(now))
  }

  // Who came in with an invite this person made, in the last two weeks: newest first, one line each, while
  // they are still here and until this person dismisses it.
  joinedNotices(person: Pick<Person, 'id'>, now = Date.now()): NonNullable<Inbox['joined']> {
    const seen = new Set(this.joinedSeen(person))
    const since = now - JOINED_NOTICE_DAYS * 86_400_000
    const out: NonNullable<Inbox['joined']> = []
    for (const e of this.db.activity({ kind: 'person', limit: 200 })) {
      if (e.at < since) break
      if (e.kind !== 'person.joined' && e.kind !== 'person.restored') continue
      const id = e.target
      if (!id || e.detail?.['invitedBy'] !== person.id || seen.has(id) || out.some((x) => x.personId === id) || !this.db.person(id)) continue
      out.push({ personId: id, at: e.at, ...(e.kind === 'person.restored' ? { restored: true } : {}) })
    }
    return out
  }

  joinedNoticeSeen(person: Pick<Person, 'id'>, joinerId: string): void {
    const seen = this.joinedSeen(person).filter((id) => id !== joinerId)
    this.db.setMeta(`joinedSeen:${person.id}`, JSON.stringify([...seen, joinerId].slice(-JOINED_SEEN_MAX)))
  }

  private joinedSeen(person: Pick<Person, 'id'>): string[] {
    try {
      const list: unknown = JSON.parse(this.db.meta(`joinedSeen:${person.id}`) ?? '[]')
      return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  }

  // The cards members sent to the admins that no one has applied or dismissed yet (a reply's cards
  // each on its own: `index`, which of them).
  forwardedProposals(): InboxProposal[] {
    const out: InboxProposal[] = []
    for (const e of this.db.activity({ kind: 'proposal.forwarded', limit: 200 })) {
      const m = e.target ? this.db.message(e.target) : undefined
      const index = typeof e.detail?.['index'] === 'number' ? e.detail['index'] : 0
      const p = proposalsOf(m?.run)[index]
      if (!m || !p || p.state || m.author.kind !== 'agent' || out.some((x) => x.id === m.id && (x.index ?? 0) === index)) continue
      out.push({ id: m.id, ...(index ? { index } : {}), agentId: m.author.id, proposal: p, by: e.personId ?? '', at: e.at })
    }
    return out
  }

  // An admin reaches a card a member sent them, even from that member's DM (the card, not the DM).
  forwarded(person: Person, messageId: string, index = 0): boolean {
    return isAdmin(person) && this.forwardedProposals().some((p) => p.id === messageId && (p.index ?? 0) === index)
  }

  // The conversations this person reads.
  conversationsFor(person: Person): Conversation[] {
    return this.db.once(`conversationsFor:${person.id}`, () => this.db.conversations(person.id).filter((c) => this.canSeeConversation(person, c)))
  }

  // The snapshot as this person gets it: no one else's DMs, their messages or their memories. Inside Db.reading (see
  // index.ts), so the rules below read what they ask about once, not once per message, approval and memory.
  snapshotFor(person: Person, base: Omit<Snapshot, 'people' | 'former' | 'you' | 'needsName' | 'conversations' | 'inbox' | 'delegations' | 'leaves'>, opts: { server?: boolean } = {}): Snapshot {
    const conversations = viewedConversations(this.db, person, this.conversationsFor(person).map((c) => pairLabelFor(this.db, person.id, c)))
    const seen = new Set(conversations.map((c) => c.id))
    const messages: Message[] = []
    // A channel with messages from before the heritage: a member reads one line where they were.
    const cut = new Set<string>()
    for (const m of base.messages) {
      if (!seen.has(m.conversationId)) continue
      if (this.visibleAt(person, m)) messages.push(m)
      else cut.add(m.conversationId)
    }
    // The demo connector is a path on the owner's machine: the owner's to add.
    const { demoServer, ...shared } = base
    return {
      ...shared,
      ...(person.role === 'owner' && demoServer ? { demoServer } : {}),
      settings: this.settingsFor(person, base.settings),
      conversations,
      ...(base.since ? { since: Object.fromEntries(Object.entries(base.since).filter(([id]) => seen.has(id) && !cut.has(id))) } : {}),
      messages: cut.size ? [...[...cut].map((id) => this.boundaryLine(id)), ...messages] : messages,
      connectors: base.connectors.map((c) => this.connectorFor(person, c)),
      artifacts: base.artifacts.filter((a) => seen.has(a.conversationId) && this.artifactVisible(person, a)),
      ...(base.miniApps ? { miniApps: this.miniAppsFor(person, base.miniApps.filter((a) => seen.has(a.conversationId))) } : {}),
      routines: base.routines.filter((r) => seen.has(r.conversationId)),
      approvals: base.approvals.filter((a) => this.canSeeApproval(person, a)),
      memories: base.memories.filter((m) => this.canSeeMemory(person, m)),
      agents: agentsFor(this.db, person, base.agents),
      browsers: base.browsers.filter((v) => !this.agentHidden(person, v.agentId) && this.browserReaches(person, v)).map((v) => this.browserFor(person, v)),
      computers: base.computers.filter((c) => !this.agentHidden(person, c.agentId)).map((c) => this.computerFor(person, c)),
      people: peopleFor(person, this.db.people()),
      ...(this.db.formerPeople().length ? { former: this.db.formerPeople() } : {}),
      you: person.id,
      inbox: this.inbox(person),
      delegations: this.delegations(person),
      leaves: this.db.tucaLeaves(person.id),
      ...(opts.server && person.role === 'owner' && !this.db.ownerNamed() ? { needsName: true } : {})
    }
  }

  // Lightweight read-only agent roster for instant mobile/voice startup.
  // Uses the exact same visibility rules as snapshotFor/conversationsFor without loading message bodies,
  // instructions, grants, connectors, pictures, memories or secrets.
  rosterFor(person: Person, opts: { includeArchived?: boolean } = {}): RosterSnapshot {
    const generatedAt = Date.now()
    const visibleAgents = agentsFor(this.db, person, this.db.agents()).filter((a) => !a.deleted && (opts.includeArchived || !a.archived))
    const bestDm = new Map<string, Conversation>()
    for (const c of this.conversationsFor(person)) {
      if (c.kind !== 'dm') continue
      const prev = bestDm.get(c.name)
      if (!prev) {
        bestDm.set(c.name, c)
        continue
      }
      const cAt = c.lastAt ?? 0
      const pAt = prev.lastAt ?? 0
      const cCreated = c.createdAt ?? 0
      const pCreated = prev.createdAt ?? 0
      if (cAt !== pAt ? cAt > pAt : cCreated !== pCreated ? cCreated > pCreated : c.id < prev.id) {
        bestDm.set(c.name, c)
      }
    }
    const agents: RosterAgent[] = visibleAgents.map((a) => {
      const dm = bestDm.get(a.id)
      const lastActivityAt = dm?.lastAt !== undefined && dm.lastAt > 0 ? dm.lastAt : undefined
      return {
        id: a.id,
        name: a.name,
        handle: a.handle,
        role: a.role,
        color: a.color,
        ...(a.customColor !== undefined ? { customColor: a.customColor } : {}),
        ...(a.avatarFinish !== undefined ? { avatarFinish: a.avatarFinish } : {}),
        ...(a.kind === 'tuca' ? { kind: 'tuca' as const } : {}),
        ...(a.sectorName !== undefined ? { sectorName: a.sectorName } : {}),
        ...(a.entry ? { entry: true } : {}),
        archived: Boolean(a.archived),
        ...(dm ? { dmConversationId: dm.id } : {}),
        ...(lastActivityAt !== undefined ? { lastActivityAt } : {})
      }
    })
    agents.sort((a, b) => {
      if (a.archived !== b.archived) return a.archived ? 1 : -1
      const aAt = a.lastActivityAt ?? 0
      const bAt = b.lastActivityAt ?? 0
      if (aAt !== bAt) return bAt - aAt
      if (Boolean(a.entry) !== Boolean(b.entry)) return a.entry ? -1 : 1
      if ((a.kind === 'tuca') !== (b.kind === 'tuca')) return a.kind === 'tuca' ? -1 : 1
      const aName = fold(a.name)
      const bName = fold(b.name)
      if (aName !== bName) return aName < bName ? -1 : 1
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
    const defaultAgentId = agents.find((a) => !a.archived)?.id
    return {
      version: 1,
      generatedAt,
      agents,
      ...(defaultAgentId !== undefined ? { defaultAgentId } : {})
    }
  }

  // The team's name for a server's sign-in pages, who is who, and the pages the agents serve: as the owner's
  // snapshot has them, without building the rest of it.
  serverView(settings: Pick<Settings, 'workspaceLabel'>, computers: ComputerInfo[]): ServerView {
    const owner = this.db.owner()
    return {
      team: settings.workspaceLabel?.trim() ?? '',
      you: owner.id,
      people: peopleFor(owner, this.db.people()),
      computers: computers.filter((c) => !this.agentHidden(owner, c.agentId)).map((c) => this.computerFor(owner, c))
    }
  }

  // ---------- coming in ----------

  // The person a key opens, while they have access.
  authenticate(key: unknown): Person | undefined {
    if (typeof key !== 'string' || !/^p_[\w-]{43}$/.test(key)) return undefined
    return this.db.personByKey(hashSecret(key))
  }

  // Whether a key was a person's who was removed since (their browser is signed out, not guessing).
  removedKey(key: unknown): boolean {
    return typeof key === 'string' && /^p_[\w-]{43}$/.test(key) && this.db.removedKey(hashSecret(key))
  }

  // An email someone else wrote for a person (emailBy) is theirs only once they say so, and only a
  // device they had before it was written can say it: whoever came in through that email can't vouch
  // for it. No device named (the owner's own token, the server at its start): trusted.
  private hadDevice(person: Person, device?: string): boolean {
    if (!person.emailBy || device === undefined) return true
    const made = this.db.keyCreatedAt(person.id, device)
    return made !== undefined && made < (person.emailAt ?? 0)
  }

  // Someone came in with the email written for them. With no device of theirs from before it (they
  // had lost access, which is what Pedir e-mail is for) there is nobody else to ask: it is theirs.
  // With one, it waits for that device's yes.
  cameInByEmail(id: string): void {
    const p = this.db.person(id)
    if (!p?.email || !p.emailBy) return
    if (!this.db.personKeys(p.id).some((k) => k.createdAt < (p.emailAt ?? 0))) this.db.setEmail(p.id, p.email)
  }

  // The person showed the email is theirs (a ticket from the Tucano account). `device`: the key they
  // are signed in with here. One they confirmed stays, unless `replace` (the owner's, from the CLI).
  linkEmail(id: unknown, value: unknown, replace = false, device?: string): { ok: true } | { error: string } {
    const email = accountEmail(value)
    const person = typeof id === 'string' && this.db.person(id)
    if (!email || !person) return { error: L('core.people.invalidEmail') }
    if (!this.hadDevice(person, device)) return { error: L('core.people.confirmOnAnOlderDevice') }
    if (person.email === email) {
      if (person.emailBy) this.db.setEmail(person.id, email)
      return { ok: true }
    }
    const other = this.db.personByEmail(email)
    if ((!replace && person.email && !person.emailBy) || (other && other.id !== person.id)) return { error: L('core.people.emailTaken') }
    this.db.setEmail(person.id, email)
    return { ok: true }
  }

  // Pessoas › Pedir e-mail: whoever looks after someone writes the email they'll sign in with, for
  // someone who has none, or to fix one written for them that they haven't confirmed. An email the
  // person showed is theirs is never changed by anyone else: it would let whoever writes it come in
  // as them. The person is told (index.ts), and what was written waits for their yes (answerMyEmail).
  // Never the owner's (the purchase's, or `server.js email`) and never one's own (confirmed by signing in).
  setPersonEmail(by: Person, id: string, value: unknown, now = Date.now()): Person {
    const p = this.db.person(id)
    if (!p) throw new Error(L('core.people.thatPersonIsNoLongerHere'))
    must(by, { kind: 'person', target: p })
    const email = accountEmail(value)
    if (!email) throw new Error(L('core.people.invalidEmail'))
    if (p.email && !p.emailBy) throw new Error(L('core.people.theyConfirmedTheirEmail', { name: p.name }))
    const other = this.db.personByEmail(email)
    if (other && other.id !== p.id) throw new Error(L('core.people.emailTaken'))
    // Writing again over one still waiting (a typo fixed, or the same one saved twice) keeps when the
    // first was written: a device that came in through it stays newer than it, so it can never pass for
    // one she had before and say yes in her place.
    this.db.setEmail(p.id, email, by.id, p.emailBy ? (p.emailAt ?? now) : now)
    this.db.addActivity({ personId: by.id, kind: 'person.email', target: id, at: now })
    return this.db.person(id)!
  }

  // The person's answer to an email someone wrote for them. Yes: it is theirs. No: it goes, and so do
  // the devices that came in since it was written (their hashes, for their lines to be closed).
  answerMyEmail(person: Person, mine: boolean, device?: string): { removed: string[] } {
    const p = this.db.person(person.id)
    if (!p?.email || !p.emailBy) return { removed: [] }
    if (!this.hadDevice(p, device)) throw new Error(L('core.people.confirmOnAnOlderDevice'))
    if (mine) {
      this.db.setEmail(p.id, p.email)
      return { removed: [] }
    }
    const removed = this.db.removePersonKeysSince(p.id, p.emailAt ?? 0)
    this.db.setEmail(p.id, null)
    this.db.addActivity({ personId: p.id, kind: 'person.email.refused', target: p.id, detail: { by: p.emailBy } })
    return { removed }
  }

  createInvite(by: Person, p: { role: Exclude<Role, 'owner'>; about?: string; name?: string; email?: string; restore?: string; access?: PersonAccess }, now = Date.now()): { code: string; expiresAt: number } {
    must(by, { kind: 'admin' })
    if (p.role !== 'admin' && p.role !== 'member') throw new Error(L('core.people.pickAdminOrMember'))
    // Only the owner makes an admin.
    if (p.role === 'admin') must(by, { kind: 'owner' })
    const back = p.restore ? this.db.removedPerson(p.restore) : undefined
    if (p.restore && !back) throw new Error(L('core.people.thatPersonWasntRemoved'))
    if (back?.purgedAt) throw new Error(purgedError())
    if (back) must(by, { kind: 'person', target: back, role: p.role })
    const email = accountEmail(p.email ?? (process.env['TUCANO_ACCOUNT'] === 'on' ? back?.email : undefined))
    if (p.email !== undefined && !email) throw new Error(L('core.people.invalidEmail'))
    if (email && this.db.personByEmail(email)) throw new Error(L('core.people.emailTaken'))
    // The name it's for is only what the page fills in (they may change it there), but a name already
    // someone else's here would only be refused when they come in: said now instead.
    const name = cleanName(typeof p.name === 'string' ? p.name : '')
    if (name.length > MAX_NAME) throw new Error(nameLongError())
    if (name && this.nameTaken(name, back?.id, true)) throw new Error(nameTakenError())
    const code = newInviteCode()
    const expiresAt = now + INVITE_DAYS * 86_400_000
    const access = p.role === 'member' && p.access?.mode === 'picked' ? this.cleanAccess(p.access) : undefined
    this.db.saveInvite({ id: hashSecret(code), ...(email ? { email } : {}), role: p.role, about: (p.about ?? '').trim().slice(0, 500), ...(name ? { name } : {}), ...(p.restore ? { restore: p.restore } : {}), ...(access ? { access } : {}), createdBy: by.id, createdAt: now, expiresAt })
    this.db.addActivity({ personId: by.id, kind: 'invite.created', target: hashSecret(code), detail: { role: p.role, ...(p.restore ? { restore: p.restore } : {}) }, at: now })
    return { code, expiresAt }
  }

  // What an invite's page shows before anyone comes in: nothing for a code that doesn't let anyone in now
  // (a made-up one learns nothing). For one that does: the team, who invited and whom for, the people
  // already here, and the agents the invite lets them see (the Tuca first), a few of each.
  inviteInfo(code: unknown, settings: Pick<Settings, 'workspaceLabel' | 'workspacePicture'>, now = Date.now()): InviteInfo {
    if (!this.inviteOpen(code, now)) return {}
    const invite = this.db.invite(hashSecret(code as string))!
    const by = this.db.person(invite.createdBy)?.name
    const name = invite.name || this.inviteName(code, now)
    const team = settings.workspaceLabel?.trim()
    const picture = settings.workspacePicture && INLINE_PICTURE.test(settings.workspacePicture) ? settings.workspacePicture : undefined
    const all = this.db.agents()
    const seen = visibleAgentIds({ role: invite.role, ...(invite.access ? { access: invite.access } : {}) }, all)
    const agents = all
      .filter((a) => !a.archived && !a.deleted && (!seen || seen.has(a.id)))
      .sort((a, b) => Number(b.kind === 'tuca') - Number(a.kind === 'tuca'))
      .slice(0, INVITE_PAGE_LIST)
      .map((a) => ({ name: a.name, role: a.role, ...(a.picture && INLINE_PICTURE.test(a.picture) ? { picture: a.picture } : {}), ...(a.kind === 'tuca' ? { tuca: true as const } : {}) }))
    const people = this.db
      .people()
      .slice(0, INVITE_PAGE_LIST)
      .map((p) => ({ name: p.name, role: p.role }))
    return {
      ...(team ? { team } : {}),
      ...(picture ? { picture } : {}),
      ...(by ? { by } : {}),
      ...(name ? { name } : {}),
      ...(invite.email ? { email: invite.email } : {}),
      ...(invite.about ? { about: invite.about } : {}),
      role: invite.role,
      access: invite.access?.mode === 'picked' ? 'picked' : 'all',
      people,
      agents,
      ...(this.db.viewModeOf(invite.createdBy) === 'leve' ? { leve: true } : {})
    }
  }

  // Whom a good invite brings back (one that restores someone not purged), by their name.
  // Whether an invite's code still lets someone in: it exists, unused, within its week.
  inviteOpen(code: unknown, now = Date.now()): boolean {
    const invite = typeof code === 'string' && code ? this.db.invite(hashSecret(code)) : undefined
    return !!invite && !invite.usedAt && invite.expiresAt > now
  }

  inviteName(code: unknown, now = Date.now()): string | undefined {
    const invite = typeof code === 'string' && code ? this.db.invite(hashSecret(code)) : undefined
    if (!invite?.restore || invite.usedAt || invite.expiresAt <= now) return undefined
    const back = this.db.removedPerson(invite.restore)
    return back && !back.purgedAt ? back.name : undefined
  }

  // An invite's code and a name: the person comes in (or back, when the invite restores them) with
  // a key of their own, shown once. A code that's wrong, used or past its week gets no one in.
  // `routines`: the ones of a person back that were on (the caller schedules them again). `about`: what they
  // do in their own words (the page shows the invite's, to change); unset, the invite's. `lang`: the
  // language the page was read in, theirs from now on.
  join(code: unknown, name: unknown, now = Date.now(), more: { email?: unknown; about?: unknown; lang?: unknown } = {}): { person: Person; key: string; routines?: string[]; invite: Invite } | { error: string } {
    const clean = typeof name === 'string' ? cleanName(name) : ''
    const invite = typeof code === 'string' && code ? this.db.invite(hashSecret(code)) : undefined
    if (!invite || invite.usedAt || invite.expiresAt <= now) return { error: L('core.people.thatInviteIsNoLongerValid') }
    if (invite.email && accountEmail(more.email) !== invite.email) return { error: L('core.people.wrongEmail') }
    if (invite.email && this.db.personByEmail(invite.email)) return { error: L('core.people.emailTaken') }
    if (!clean) return { error: L('core.people.tellUsYourName') }
    if (clean.length > MAX_NAME) return { error: nameLongError() }
    const about = typeof more.about === 'string' ? more.about.trim().slice(0, 500) : invite.about
    const lang: Lang | undefined = isLang(more.lang) ? more.lang : undefined
    return this.db.tx(() => {
      const back = invite.restore ? this.db.removedPerson(invite.restore) : undefined
      // Their data is gone (purged): they can't come back as themselves, and the code isn't spent.
      if (invite.restore && (!back || back.purgedAt)) return { error: purgedError() }
      // Someone else's name isn't theirs to take; the code stays good for another.
      if (this.nameTaken(clean, back?.id, true)) return { error: nameTakenError() }
      const id = back?.id ?? randomUUID()
      if (!this.db.useInvite(invite.id, id, now)) return { error: L('core.people.thatInviteIsNoLongerValid') }
      const routines = back ? this.db.restorePerson(id, { name: clean, role: invite.role, about }) : undefined
      if (!back) this.db.addPerson({ id, name: clean, role: invite.role, about, ...(invite.access ? { access: invite.access } : {}) })
      else this.db.setPersonAccess(id, invite.access ?? EVERYTHING) // back: what this invite says, not what they had
      if (invite.email) this.db.setEmail(id, invite.email) // shown to be theirs: the invite's ticket
      // Someone new starts on the Tuca's welcome (who invited them and for what, where to begin), once; the tour
      // picks up after the first request. They see the Tucano as whoever invited them does (Leve or Completo),
      // in the language they read the invite in; both can change in their settings.
      const view = this.db.viewModeOf(invite.createdBy)
      const by = this.db.person(invite.createdBy)
      if (!back)
        this.db.setPrefs(id, {
          looksSeen: true, // news only to who was here before the looks
          onboarding: { done: true, tour: { done: ['first'] }, guest: { ...(by ? { by: by.name, byId: by.id } : {}), ...(about ? { about } : {}), at: now } },
          ...(view === 'leve' ? { viewMode: view } : {}),
          ...(lang ? { language: lang } : {})
        })
      const key = newKey()
      this.db.addPersonKey(hashSecret(key), id, 'convite')
      this.db.addActivity({ personId: id, kind: back ? 'person.restored' : 'person.joined', target: id, detail: { role: invite.role, invitedBy: invite.createdBy }, at: now })
      return { person: this.db.person(id)!, key, ...(routines?.length ? { routines } : {}), invite }
    })
  }

  // A one-time pairing code spent on a server (src/server/pair-codes.ts): a new key for that person
  // (unset: the owner), for one device. Someone removed, or no one, gets none.
  deviceKey(personId: unknown, label: unknown): { person: Person; key: string } | undefined {
    const person = personId === undefined || personId === null ? this.db.owner() : typeof personId === 'string' ? this.db.person(personId) : undefined
    if (!person) return undefined
    const key = newKey()
    this.db.addPersonKey(hashSecret(key), person.id, typeof label === 'string' && label ? label.slice(0, 120) : 'aparelho')
    return { person: this.db.person(person.id) ?? person, key }
  }

  // Whether this name would read as someone else's: a person here, one removed who may still come
  // back (until purged), or, once there are people to call, an agent (by its name or its handle: @lia
  // would call both). A Tucano of one calls no person: its owner may be a Nina next to the agent Nina.
  nameTaken(name: string, except?: string, team = this.db.people().length > 1): boolean {
    const k = nameKey(name)
    if (!k) return false
    const people = [...this.db.people(), ...this.db.removedPeople()]
    // One @handle is one person: "Bia.Teste" would be @biateste, as "Bia Teste" is.
    const h = personHandles({ name: cleanName(name) }).full
    return people.some((p) => p.id !== except && (nameKey(p.name) === k || (!!h && personHandles(p).full === h))) || (team && this.db.agents().some((a) => nameKey(a.name) === k || nameKey(a.handle) === k))
  }

  // Why an agent may not be called this, or nothing. Its @handle is one agent's: an archived agent
  // keeps its handle (its history is written under it; back from the archive, it's still @lia).
  // Once there are people to call (see nameTaken), neither its name nor its handle may read as a
  // person's here or one removed who may come back: @lia would call both, and the log couldn't tell them apart.
  agentNameError(a: { id?: string; name: string; handle: string }): string | undefined {
    const handle = a.handle.trim().toLowerCase()
    const other = this.db.agents().find((x) => x.id !== a.id && x.handle.toLowerCase() === handle)
    if (other) return L('core.people.theresAlreadyAnAgentWith', { handle, hasArchived: !!other.archived })
    if (!this.db.teamMode()) return undefined
    const keys = new Set([nameKey(a.name), nameKey(handle)].filter(Boolean))
    const people = [...this.db.people(), ...this.db.removedPeople()]
    const clash = people.find((p) => keys.has(nameKey(p.name)) || (!!handle && (personHandles(p).full === handle || personHandles(p).first === handle)))
    return clash ? L('core.people.theresAlreadyAPersonCalled', { name: clash.name }) : undefined
  }

  // Their access ends now: keys go (open connections are the caller's to close). Their agents and
  // routines go to the owner; their DMs and memories wait KEEP_REMOVED_DAYS for a re-invite.
  remove(by: Person, id: string, now = Date.now()): { person: Person; agents: string[]; routines: string[]; channels: { id: string; to: string }[] } {
    const p = this.db.person(id)
    if (!p) throw new Error(L('core.people.thatPersonIsNoLongerHere'))
    if (p.role === 'owner') throw new Error(L('core.people.tucanosOwnerCantBeRemoved'))
    if (!can(by, { kind: 'person', target: p })) {
      if (p.role === 'admin' && by.role === 'admin' && p.id !== by.id) throw new Error(L('core.people.onlyTheOwnerRemovesAnAdmin'))
      must(by, { kind: 'person', target: p })
    }
    return this.db.tx(() => {
      this.db.removePerson(id)
      const given = this.db.handOver(id)
      this.db.addActivity({ personId: by.id, kind: 'person.removed', target: id, detail: { name: p.name, agents: given.agents.length, routines: given.routines.length }, at: now })
      return { person: p, ...given }
    })
  }

  // Someone leaves on their own (the phone app's "Sair deste Tucano", the account deletion app
  // stores ask for): access ends now, and what was theirs alone goes now too, not in 30 days (their
  // DMs, memories, own routines). What they made for the team (agents, a channel's routines) goes
  // to the owner, as when someone is removed; what they said in channels stays the channel's. The
  // owner can't leave their own Tucano.
  leave(by: Person, now = Date.now()): { agents: string[]; routines: string[]; channels: { id: string; to: string }[]; purged: Purged } {
    if (by.role === 'owner') throw new Error(L('core.people.ownerCantLeaveTheirOwnTucano'))
    const out = this.db.tx(() => {
      this.db.removePerson(by.id)
      const given = this.db.handOver(by.id)
      const purged = { person: by.id, ...this.db.purgePerson(by.id, now) }
      this.db.addActivity({ personId: by.id, kind: 'person.left', target: by.id, detail: { name: by.name, agents: given.agents.length, routines: given.routines.length }, at: now })
      return { ...given, purged }
    })
    this.db.scrub()
    return out
  }

  // Member ⇄ admin. Only the owner touches admins (or makes one); no one, the owner.
  setRole(by: Person, id: string, role: Exclude<Role, 'owner'>): Person {
    const p = this.db.person(id)
    if (!p) throw new Error(L('core.people.thatPersonIsNoLongerHere'))
    if (role !== 'admin' && role !== 'member') throw new Error(L('core.people.pickAdminOrMember'))
    must(by, { kind: 'person', target: p, role })
    if (p.role === role) return p
    this.db.setRole(id, role)
    this.db.addActivity({ personId: by.id, kind: 'person.role', target: id, detail: { from: p.role, to: role } })
    return this.db.person(id)!
  }

  // What a member sees (the owner and admins always see everything). Admins change members', the owner anyone's.
  setPersonAccess(by: Person, id: string, access: PersonAccess): Person {
    const p = this.db.person(id)
    if (!p) throw new Error(L('core.people.thatPersonIsNoLongerHere'))
    must(by, { kind: 'person', target: p })
    if (p.role !== 'member') throw new Error(L('core.people.adminsAndTheOwnerAlwaysSee'))
    this.db.setPersonAccess(id, this.cleanAccess(access))
    const now = this.db.person(id)!
    if (restricted(now)) this.db.dropCoversBy(id) // someone restricted covers for no one (see covers)
    this.db.addActivity({ personId: by.id, kind: 'person.access', target: id, detail: { mode: now.access?.mode ?? 'all', agents: now.access?.agents.length ?? 0, sectors: now.access?.sectors.length ?? 0, channels: now.access?.channels.length ?? 0 } })
    return now
  }

  private cleanAccess(a: PersonAccess): PersonAccess {
    return cleanAccess(a, this.db.agents().map((x) => x.id), this.db.conversations().filter((c) => c.kind !== 'dm').map((c) => c.id))
  }

  // Someone answering and approving for me until then (`to` null: no one).
  setDelegation(by: Person, to: string | null, until: number | undefined, now = Date.now()): void {
    if (to === null) {
      this.db.setDelegation(by.id)
      this.db.addActivity({ personId: by.id, kind: 'person.delegation', target: by.id, detail: { to: null }, at: now })
      return
    }
    const who = this.db.person(to)
    if (to === by.id || !who) throw new Error(L('core.people.pickSomeoneElseInThisTucano'))
    if (restricted(who)) throw new Error(L('core.people.nameDoesntSeeTheWholeTeam', { name: who.name }))
    if (typeof until !== 'number' || !Number.isFinite(until) || until <= now) throw new Error(L('core.people.pickUntilWhen'))
    this.db.setDelegation(by.id, to, until)
    this.db.addActivity({ personId: by.id, kind: 'person.delegation', target: by.id, detail: { to, until }, at: now })
  }

  // A removed person's DMs and memories, gone for good (the owner, before the 30 days). What went
  // comes back: the caller stops what ran there and deletes the files.
  purge(by: Person, id: string, now = Date.now()): Purged {
    must(by, { kind: 'owner' })
    if (!this.db.removedPerson(id)) throw new Error(L('core.people.onlyARemovedPersonsDataCan'))
    const name = this.db.removedPerson(id)?.name
    const out = { person: id, ...this.db.purgePerson(id, now) }
    this.db.addActivity({ personId: by.id, kind: 'person.purged', target: id, ...(name ? { detail: { name } } : {}), at: now })
    this.db.scrub()
    return out
  }

  // Once a day: the people removed more than KEEP_REMOVED_DAYS ago lose what was kept for them.
  sweep(now = Date.now()): Purged[] {
    const out: Purged[] = []
    for (const id of this.db.purgeable(now - KEEP_REMOVED_DAYS * 86_400_000)) {
      const name = this.db.removedPerson(id)?.name
      out.push({ person: id, ...this.db.purgePerson(id, now) })
      this.db.addActivity({ kind: 'person.purged', target: id, ...(name ? { detail: { name } } : {}), at: now })
    }
    if (out.length) this.db.scrub()
    return out
  }
}

// A connector's arguments for an admin: the value after a flag that names a secret (--token x,
// --api-key=x, -p x), and any value shaped like one (long, random-looking), masked.
const SECRET_FLAG = /^-{1,2}(?:[\w-]*(?:token|secret|key|pass(?:word)?|auth|credential|bearer|apikey|api-key|session|cookie)[\w-]*|p)$/i
const SECRET_SHAPE = /^[A-Za-z0-9_\-.]{20,}$/ // a token, a hash: not a word, not a path
export function redactArgs(args: string[]): string[] {
  const out: string[] = []
  let hide = false
  for (const a of args) {
    const eq = /^(-{1,2}[\w-]+)=(.*)$/.exec(a)
    if (hide) (out.push('****'), (hide = false))
    else if (eq && SECRET_FLAG.test(eq[1]!)) out.push(`${eq[1]}=****`)
    else if (SECRET_FLAG.test(a)) (out.push(a), (hide = true))
    else out.push(!a.startsWith('-') && !a.includes('/') && SECRET_SHAPE.test(a) && /\d/.test(a) ? '****' : a)
  }
  return out
}
// A connector's address for an admin: the host and path stay; every query value and any user info go.
export function redactUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.username || u.password) (u.username = '****'), (u.password = '')
    const keys = [...u.searchParams.keys()]
    for (const k of keys) u.searchParams.set(k, '****')
    return decodeURIComponent(u.toString())
  } catch {
    return url.replace(/\?.*$/, '?****')
  }
}

// The connections to the core (a desktop window, a server's browser tabs), each one a person's.
// Every event goes through what that person may see.
export interface PortLike {
  postMessage(msg: unknown): void
  close(): void
}

export class Hub<P extends PortLike> {
  private ports = new Map<P, string>() // port → person id
  private devices = new Map<P, string>() // port → the hash of the key it signed in with (a server's browser)

  constructor(private people: People, private db: Db) {}

  // The person this port is, or undefined (the port was closed).
  add(port: P, data: unknown): Person | undefined {
    const person = this.people.resolve(data)
    if (!person) {
      port.close()
      return undefined
    }
    this.ports.set(port, person.id)
    const device = (data as { device?: unknown } | null | undefined)?.device
    if (typeof device === 'string') this.devices.set(port, device)
    return person
  }

  delete(port: P): void {
    this.ports.delete(port)
    this.devices.delete(port)
  }

  deviceOf(port: P): string | undefined {
    return this.devices.get(port)
  }

  // A device disconnected: the connections it opened end at once.
  closeDevice(hash: string): void {
    for (const [port, h] of [...this.devices]) {
      if (h !== hash) continue
      this.delete(port)
      port.close()
    }
  }

  personOf(port: P): Person | undefined {
    const id = this.ports.get(port)
    return id === undefined ? undefined : this.db.person(id)
  }

  emit(event: CoreEvent): void {
    // Worked out once per person, not per port. Everyone who gets the event as it is gets the same object, which a
    // server writes out once for all of them (server/event-stream.ts); one made for a person goes to no one else.
    const place = this.people.placeOf(event)
    const asIs: Wire = { event }
    const each = new Map<string, Wire | undefined>()
    for (const [port, id] of this.ports) {
      if (!each.has(id)) {
        const person = this.db.person(id)
        const shown = person && this.people.eventFor(event, person, place)
        each.set(id, shown && (shown === event ? asIs : { event: shown }))
      }
      const wire = each.get(id)
      if (wire) port.postMessage(wire)
    }
  }

  // A removed person's connections end at once.
  closeFor(personId: string): void {
    for (const [port, id] of [...this.ports]) {
      if (id !== personId) continue
      this.delete(port)
      port.close()
    }
  }
}
