// What a window opens with, in parts, so that it can be used before all of it is here. The first part has what the
// first screen draws; the page asks for the rest a few conversations at a time (src/renderer/src/opening.ts), each part
// an answer of its own, small enough that what the person asks meanwhile doesn't wait behind megabytes.
//
// Put together, the parts are the same messages and approvals the opening in one piece has (Db.openingMessages, which
// the phone apps and pages from before this still ask for), and each part goes through the same rules of who reads what.
import type { OpeningPart, Params, Snapshot } from '../shared/rpc'
import { briefSteps } from '../shared/run-brief'
import { isTeam, type Approval, type Message, type Person } from '../shared/types'
import type { Db } from './db'
import type { People } from './people'

export const PAGE = 100 // messages outside threads per conversation, per page sent to the window
const PART = { least: 20, usual: 80, most: 320 } // messages in one part; 80 are about 250 KB. The window asks for more or fewer as its network goes
const SCREEN = 60 // messages of the conversation the window opens on in the first part: more than the first screen draws
const SPARE = 10 // runs next to where a page ends that may come twice, so none is missed when some of the page was just deleted

type Core = { db: Db; people: People }

// The latest messages of these conversations, each with its threads, until `room` messages: a conversation goes whole,
// or the part ends inside it, after the last message it names. The newest first, so what came is always whole up to now.
function pages({ db, people }: Core, person: Person, { ids, from, asOf, room }: { ids: string[]; from?: string; asOf: number; room: number }): Omit<OpeningPart, 'approvals'> {
  const roots: string[] = []
  const since: Record<string, number> = {}
  const done: string[] = []
  let left = room
  let stopped: OpeningPart['stopped']
  for (const [i, id] of ids.entries()) {
    // Not theirs to read, or no longer there: nothing of it, and nothing more to ask.
    if (!people.reads(person, id)) {
      done.push(id)
      continue
    }
    const opening = db.openingRoots(id, PAGE, asOf)
    const all = [...opening.page.map((m) => m.id), ...opening.threads]
    const start = from && !i ? all.indexOf(from) + 1 : 0 // the last one that went was deleted since: from the start again
    const replies = db.replyCounts(all.slice(start))
    let end = start
    // At least one goes in a part, however long its thread.
    while (end < all.length && (left > 0 || (end === start && !roots.length))) left -= 1 + (replies.get(all[end++]!) ?? 0)
    if (end === start && all.length > start) break // no room left for any of it
    roots.push(...all.slice(start, end))
    if (end < opening.page.length) since[id] = opening.page[end - 1]!.at
    else if (opening.since !== undefined) since[id] = opening.since
    if (end < all.length) {
      stopped = { id, from: all[end - 1]! }
      break
    }
    done.push(id)
  }
  const read = people.messagesFor(person, new Set(ids.filter((id) => people.reads(person, id))), db.withReplies(roots), since)
  return { ...read, done, ...(stopped ? { stopped } : {}) }
}

// The approvals these messages show that are already decided: the ones still waiting came with the first part.
function shownIn({ db, people }: Core, person: Person, messages: Message[]): Approval[] {
  const ids = new Set(messages.flatMap((m) => [m.run?.approvalId, ...(m.run?.steps.map((s) => s.approvalId) ?? [])]).filter((id): id is string => !!id))
  return ids.size ? db.approvalsById([...ids]).filter((a) => a.state !== 'pending' && people.canSeeApproval(person, a)) : []
}

// The first part's messages and approvals: the conversation the window opens on (the one it asks for, else the first
// channel, as the window itself picks it), and, wherever they are, the replies under way and what waits on someone, for
// the marks in the sidebar. `working`: the messages of the replies under way.
// A finished reply and something already decided, if there are any, tell a new install which first steps are done.
export function firstPart(core: Core, person: Person, open: string | undefined, working: Iterable<string>): Pick<Snapshot, 'messages' | 'approvals'> & Required<Pick<Snapshot, 'since' | 'rest'>> {
  const { db, people } = core
  const asOf = db.lastMessage()
  const mine = people.conversationsFor(person)
  const opened = (mine.find((c) => c.id === open) ?? mine.find((c) => c.kind === 'channel') ?? mine[0])?.id
  const part = pages(core, person, { ids: opened ? [opened] : [], asOf, room: SCREEN })
  const waiting = db.approvalsWaiting()
  // Only what the opening has: a message from before its conversation's page isn't here for a mark, as it never was.
  const has = (id: string): Set<string> =>
    db.once(`opening:${id}`, () => {
      const { page, threads } = db.openingRoots(id, PAGE, asOf)
      return new Set([...page.map((m) => m.id), ...threads])
    })
  const seen = (m: Message): boolean => people.reads(person, m.conversationId) && people.visibleAt(person, m) && has(m.conversationId).has(m.threadId ?? m.id)
  const team = new Set(db.once('agents', () => db.agents()).filter(isTeam).map((a) => a.id))
  const finished = db.recentReplies({ limit: 50 }).find((m) => m.run?.status === 'done' && m.author.kind === 'agent' && team.has(m.author.id) && seen(m))
  const answered = db.answeredQuestions(0, 20).map((q) => db.message(q.id)).find((m) => m?.run?.question && m.run.status !== 'waiting_input' && seen(m))
  const decided = db.approvalsLatestSettled(20).find((a) => people.canSeeApproval(person, a))
  const elsewhere = db.messagesAndRoots([...working, ...db.openQuestions().map((q) => q.id), ...waiting.map((a) => a.messageId)])
  // And what each of them answers: the lines about them say it (the replies at work over the field, a request handed on).
  const asks = db.messagesAndRoots(elsewhere.flatMap((m) => m.run?.replyTo ?? m.run?.routineAsk ?? []))
  const found = new Map([...[...elsewhere, ...asks].filter(seen), finished, answered, ...part.messages].flatMap((m) => (m ? [[m.id, m]] : [])))
  // As they were written: what was asked and its answer often have the same millisecond.
  const order = new Map(db.inOrder([...found.keys()]).map((id, i) => [id, i]))
  const messages = [...found.values()].sort((a, b) => a.at - b.at || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  const approvals = [...waiting.filter((a) => people.canSeeApproval(person, a)), ...shownIn(core, person, messages), ...(decided ? [decided] : [])]
  return {
    messages,
    since: part.since,
    approvals: [...new Map(approvals.map((a) => [a.id, a])).values()].sort((a, b) => a.createdAt - b.createdAt),
    rest: { asOf, ...(opened ? { opened } : {}), ...(part.stopped ? { stopped: part.stopped } : {}) }
  }
}

// The rest: some conversations (going on inside the first of them after the message `from`), or a stretch of a list.
export function openingPart(core: Core, person: Person, { asOf, conversationIds = [], list, from, size = PART.usual }: NonNullable<Params<'openingPart'>>): OpeningPart {
  const room = Math.round(Math.min(PART.most, Math.max(PART.least, size)))
  if (list === 'approvals') return settledPart(core, person, from, 2 * room)
  const part = list === 'runs' ? runsPart(core, person, { from, asOf, room }) : pages(core, person, { ids: conversationIds.slice(0, 200), from, asOf, room })
  return { ...part, messages: part.messages.map(briefSteps), approvals: shownIn(core, person, part.messages) }
}

// Where a stretch of a list ended: what the list goes by, and the row.
const cursor = (key: string | number, row: number): string => `${row}:${key}`
const parsed = (from = '0:'): { key: string; row: number } => ({ row: parseInt(from) || 0, key: from.slice(from.indexOf(':') + 1) })

// Every approval already decided.
function settledPart({ db, people }: Core, person: Person, from: string | undefined, room: number): OpeningPart {
  const { key, row } = parsed(from)
  const rows = db.approvalsSettled({ at: Number(key) || 0, row }, room)
  const last = rows.length === room ? rows.at(-1)! : undefined
  return {
    messages: [],
    since: {},
    done: [],
    approvals: rows.map((r) => r.approval).filter((a) => people.canSeeApproval(person, a)),
    ...(last ? { stopped: { id: 'approvals', from: cursor(last.approval.createdAt, last.row) } } : {})
  }
}

// The routines' runs from before each conversation's page.
function runsPart({ db, people }: Core, person: Person, { from, asOf, room }: { from?: string; asOf: number; room: number }): Omit<OpeningPart, 'approvals'> {
  const start = parsed(from)
  let after = { author: start.key, row: start.row }
  const asks: string[] = []
  let more = true
  while (more && asks.length < room / 2) {
    const batch = db.routineAsks(after, room, asOf)
    more = batch.length === room
    for (const [i, a] of batch.entries()) {
      after = { author: a.author, row: a.row }
      if (people.reads(person, a.conversationId)) {
        const page = db.once(`pageFrom:${a.conversationId}`, () => db.nthLatest(a.conversationId, PAGE - SPARE, asOf))
        if (a.threadId || (page !== undefined && a.at <= page)) asks.push(a.id)
      }
      if (asks.length < room / 2) continue
      more ||= i < batch.length - 1
      break
    }
  }
  const messages = db.withReplies(asks).filter((m) => people.reads(person, m.conversationId) && people.visibleAt(person, m))
  return { messages, since: {}, done: [], ...(more ? { stopped: { id: 'runs', from: cursor(after.author, after.row) } } : {}) }
}
