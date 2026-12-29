// Agents writing first. Now and then the app looks at what is stopped on a person: a day they set for
// themselves that is here, a question an agent asked and is still waiting on, a routine that keeps failing.
// Finding those costs no model at all. With something found, a cheap model, reading as the Tuca does, says
// which of it is worth a message now; most of the time none is. The Tuca doesn't say it: the agent whose
// conversation the subject lives in does, there, in its own words, and it can still find there's nothing to
// say. Only what takes two agents' conversations to say comes from the Tuca himself, so nothing told to one
// agent comes out of another's mouth.
//
// Something that changed and whom it answers (src/core/stale.ts) comes in here too, by the same hours and limits.
// It was weighed there, so no model picks it; and the agent gets a turn of its own to check and to have the message
// ready (Runner.bring), where it may look at anything it has and whatever leaves waits for a yes.
//
// What keeps it from becoming noise is here, not in a prompt: the hours, REACH_PER_DAY for the whole team,
// one message per subject ever, never on top of someone writing, only where that person alone reads, only
// about items this file found (a page or an email can't make one), and no tools for whoever writes it (but a
// change's, whose turn only reads until the person says yes).
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { L, locale } from '../shared/lang'
import { firstSentence } from '../shared/errors'
import type { CoreEvent } from '../shared/rpc'
import { ENGINES, modelInfo, REACH_IGNORED_STOP, REACH_PER_DAY, usable, type Agent, type Conversation, type EngineId, type Message, type Model, type Person, type Reach as ReachInfo, type ReachSource, type Settings } from '../shared/types'
import { agentsFor } from './access-policy'
import { clock, replyLanguage, snip } from './context'
import type { Db } from './db'
import { addDays, dayStart, dueDays, inConfidence, wallClock } from './due'
import type { Engine, Usage } from './engines/types'
import { dmOwner, People } from './people'
import type { Found } from './stale'

const HOUR = 3_600_000
const DAY = 24 * HOUR
export const REACH_FROM = 9 // o'clock, here
export const REACH_TO = 19
export const REACH_GAP_MS = 2 * HOUR // between one look that asked a model and the next
const IDLE_CHECK_MS = 10 * 60_000 // with nothing found, how long until looking again (no model either way)
const WRITING_MS = 10 * 60_000 // they wrote something this lately: they're here, and busy with it
const QUESTION_AFTER_MS = DAY
const FORGET_MS = 7 * DAY // a question or a failure older than this isn't brought up out of the blue
const SAID_WITHIN_MS = 30 * DAY
const SAID_BEFORE_MS = 4 * HOUR // a day set just now needs no reminder
const LATE_DAYS = 2 // a day that passed is still brought up this long after
const ROUTINE_FAILS = 2 // in a row
const ROUTINE_LOOK = 50
const IGNORED_AFTER_MS = 18 * HOUR
const KEEP_MS = 60 * DAY
const TEXT_MAX = 600
const NOTHING = 'NOTHING'

export interface ReachRow {
  key: string
  // held: worth saying, and something else went first; closed: settled, never raised; sent; muted: they asked
  // not to hear of it again; ignored: one of those left unanswered when the agents stopped writing first
  state: 'held' | 'closed' | 'sent' | 'muted' | 'ignored'
  at: number
  heldAt?: number
  conversationId?: string
  messageId?: string
}

export interface ReachDeps {
  db: Db
  engines: Record<EngineId, Engine>
  settings: () => Promise<Settings>
  workDir: string
  emit: (e: CoreEvent) => void
  notify?: (title: string, text: string, conversationId: string, threadId: string | undefined, to: string[]) => void
  blocked: () => boolean // paused, or quiet hours
  busy: (conversationId: string) => boolean // something runs there now
  on: (person: Person) => boolean
  turnOff: (person: Person) => void
  tuca: (person: Person) => { agent: Agent; conversationId: string } | undefined // his conversation with them
  zone?: (person: Person) => string | null | undefined // where they are, when it isn't where this runs; null: not known, so no hour is right
  now?: () => number
  // What changed and whom it answers, and the turn of the agent that brings it. Without them, agents don't.
  changes?: { found: (person: Person, now: number) => Found[]; settle: (found: Found, state: 'sent' | 'closed') => void; mute: (waiting: string[], on: boolean) => void }
  bring?: (o: { agent: Agent; conversationId: string; threadId?: string; person: Person; task: string; reach: ReachInfo; may: () => boolean }) => Promise<Brought>
  dm?: (agentId: string, personId: string) => string
}
// 'quiet': it looked, and there is nothing to say; 'put-off': it couldn't, or they started writing: another time.
export type Brought = { state: 'said'; message: Message } | { state: 'quiet' | 'put-off' }

// Something that could be brought up: who has the subject, where, and what it goes on.
export interface Item {
  key: string
  agent?: Agent // unset: no agent has it, so the Tuca does
  conversationId?: string
  threadId?: string
  source: ReachSource
  since: number // what was said from here on may have settled it
  day?: number // a deadline's, by their clock
  found?: Found // a change's
}

const FAILED = new Set(['failed', 'limit_reached'])

export class Reach {
  private looking = false
  private idleUntil = new Map<string, number>()

  constructor(private deps: ReachDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  // Every minute. One person at a time, and one look at a time.
  async sweep(): Promise<void> {
    if (this.looking) return
    this.looking = true
    try {
      for (const person of this.deps.db.people()) await this.look(person).catch((e: unknown) => console.error('[reach]', e))
    } finally {
      this.looking = false
    }
  }

  // A moment as their clock shows it: what decides the hour, the day and the weekday, and what a model reads.
  private wall(person: Person, at: number): number {
    return wallClock(at, this.deps.zone?.(person) ?? undefined)
  }

  mayWrite(person: Person, now: number): boolean {
    const hour = new Date(this.wall(person, now)).getHours()
    return !this.deps.blocked() && this.deps.zone?.(person) !== null && this.deps.on(person) && hour >= REACH_FROM && hour < REACH_TO && !this.deps.db.wroteSince(person.id, now - WRITING_MS, 1).length
  }

  async look(person: Person): Promise<Message | undefined> {
    const { db } = this.deps
    const now = this.now()
    if ((this.idleUntil.get(person.id) ?? 0) > now || !this.mayWrite(person, now)) return undefined
    const rows = db.reaches(person.id)
    const day = (at: number): number => dayStart(this.wall(person, at))
    const left = this.ignored(person, rows, now)
    if (left) return void this.stop(person, rows, left)
    const today = new Set(rows.filter((r) => r.messageId && day(r.at) >= day(now)).map((r) => r.messageId))
    const lastLook = Number(db.meta(lookKey(person)) ?? 0)
    if (today.size >= REACH_PER_DAY || now - lastLook < REACH_GAP_MS) return undefined
    const items = this.items(person, now)
    if (!items.length) {
      this.idleUntil.set(person.id, now + IDLE_CHECK_MS)
      return undefined
    }
    // A change was weighed already: it goes, unless the last one today was one too and something else waits its turn.
    const change = items.find((i) => i.found)
    const others = items.filter((i) => !i.found)
    if (change) {
      const last = rows.filter((r) => r.messageId && day(r.at) >= day(now)).sort((a, b) => b.at - a.at)[0]
      if (!others.length || !last?.key.startsWith('change:')) {
        db.setMeta(lookKey(person), String(now))
        return this.bring(person, change)
      }
      items.splice(0, items.length, ...others)
    }
    // The same items, and nothing said since it was last decided that none is worth it: the answer stands.
    const seen = (left: Item[]): string => [day(now), new Date(this.wall(person, now)).getHours() < 14 ? 'am' : 'pm', db.wroteSince(person.id, now - SAID_WITHIN_MS, 1)[0]?.id, ...left.map((i) => i.key)].join('|')
    if (db.meta(seenKey(person)) === seen(items)) {
      this.idleUntil.set(person.id, now + IDLE_CHECK_MS)
      return undefined
    }
    // Before asking: a model that fails isn't asked again every minute.
    db.setMeta(lookKey(person), String(now))
    db.dropReachesBefore(now - KEEP_MS)
    const picked = await this.pick(person, items, now)
    if (!picked) return undefined
    for (const i of picked.close) db.saveReach(person.id, { key: i.key, state: 'closed', at: now })
    // What waited since another day for its turn goes before today's: the limit puts things off, it doesn't lose them.
    const heldAt = new Map(rows.filter((r) => r.state === 'held').map((r) => [r.key, r.heldAt ?? r.at]))
    const waited = (i: Item): boolean => day(heldAt.get(i.key) ?? now) < day(now)
    const queue = [...picked.raise.filter((r) => waited(r.item)), ...picked.raise.filter((r) => !waited(r.item))]
    const next = queue[0]
    if (!next) {
      db.setMeta(seenKey(person), seen(items.filter((i) => !picked.close.includes(i))))
      return undefined
    }
    const together = [next.item, ...next.with]
    for (const r of queue.slice(1)) if (!together.includes(r.item)) db.saveReach(person.id, { key: r.item.key, state: 'held', at: now, heldAt: heldAt.get(r.item.key) ?? now })
    return this.write(person, together)
  }

  // ---------- what there is to bring up, with no model ----------

  items(person: Person, now: number): Item[] {
    const { db } = this.deps
    const rows = db.reaches(person.id)
    const settled = new Set(rows.filter((r) => r.state !== 'held').map((r) => r.key))
    const muted = new Set(rows.filter((r) => r.state === 'muted').map((r) => subject(r.key)))
    const all = [...this.changes(person, now), ...this.questions(person, now), ...this.routines(person, now), ...this.deadlines(person, now)]
    const weekend = [0, 6].includes(new Date(this.wall(person, now)).getDay())
    return all.filter((i) => !settled.has(i.key) && !muted.has(subject(i.key)) && (!weekend || i.source.kind === 'deadline') && !(i.conversationId && this.deps.busy(i.conversationId)))
  }

  // A conversation only this person reads: a DM of theirs, or a channel while they're alone in the Tucano.
  private theirs(person: Person, conversationId: string): Conversation | undefined {
    const { db } = this.deps
    const c = db.conversation(conversationId)
    if (!c || c.archived || !new People(db).canSeeConversation(person, c)) return undefined
    if (c.kind === 'dm') return dmOwner(c, db.ownerId()) === person.id ? c : undefined
    return !c.pair && c.proactive !== false && !db.severalPeople() ? c : undefined
  }

  // An agent that may write to them first.
  private writer(person: Person, agentId: string | undefined): Agent | undefined {
    const { db } = this.deps
    const a = agentId ? db.agent(agentId) : undefined
    return a && !a.archived && !a.deleted && a.proactive !== false && a.specialty?.state !== 'studying' && agentsFor(db, person, [a]).length ? a : undefined
  }

  // What changed and whom it answers. The agent they left without an answer brings it, where that was, or in its DM
  // when others read there. Told to another agent alone, it isn't this one's to know: the Tuca brings it.
  private changes(person: Person, now: number): Item[] {
    const { db } = this.deps
    if (!this.deps.bring) return []
    return (this.deps.changes?.found(person, now) ?? []).flatMap((found): Item[] => {
      const { change, waiting } = found
      const told = db.conversation(change.conversationId)
      const agent = this.writer(person, found.agentId)
      if (found.agentId && !agent && !db.agent(found.agentId)?.archived) return []
      const elsewhere = told?.kind === 'dm' && told.name !== agent?.id
      const first = waiting[0]!.waiting
      const same = waiting.every((w) => w.waiting.conversationId === first.conversationId)
      const from = agent && !elsewhere ? { agent, conversationId: same && this.theirs(person, first.conversationId) ? first.conversationId : this.deps.dm?.(agent.id, person.id) } : undefined
      const m = db.message(first.messageId)
      const threadId = from?.conversationId === first.conversationId && waiting.length === 1 ? (m?.threadId ?? (db.conversation(first.conversationId)?.threads ? m?.id : undefined)) : undefined
      return [
        {
          key: `change:${change.id}:${found.agentId ?? ''}`,
          ...(from?.conversationId ? { agent: from.agent, conversationId: from.conversationId, ...(threadId ? { threadId } : {}) } : {}),
          since: change.at,
          found,
          source: {
            kind: 'change',
            at: change.at,
            text: change.said,
            conversationId: change.conversationId,
            messageId: change.messageId,
            waiting: waiting.map(({ waiting: w }) => ({ id: w.id, who: w.who, at: w.at, text: w.said, conversationId: w.conversationId, messageId: w.messageId }))
          }
        }
      ]
    })
  }

  private questions(person: Person, now: number): Item[] {
    return this.deps.db.openQuestions().flatMap((q): Item[] => {
      if (q.askedTo !== person.id || q.confirm === 'pending' || now - q.createdAt < QUESTION_AFTER_MS || now - q.createdAt > FORGET_MS) return []
      const agent = this.writer(person, q.agentId)
      if (!agent || !this.theirs(person, q.conversationId)) return []
      return [
        {
          key: `question:${q.id}`,
          agent,
          conversationId: q.conversationId,
          ...(q.threadId ? { threadId: q.threadId } : {}),
          since: q.createdAt,
          source: { kind: 'question', at: q.createdAt, text: snip(q.text, 400), conversationId: q.conversationId, messageId: q.id }
        }
      ]
    })
  }

  private routines(person: Person, now: number): Item[] {
    const { db } = this.deps
    return db.routines().flatMap((r): Item[] => {
      if (!r.enabled || r.scope === 'channel' || (r.owner ?? db.ownerId()) !== person.id) return []
      const agent = this.writer(person, r.agentId)
      if (!agent || !this.theirs(person, r.conversationId)) return []
      const runs = db.routineReplies(r.id, ROUTINE_LOOK)
      const last = runs[0]
      if (!last?.run || !FAILED.has(last.run.status) || last.run.retryAt || now - last.at > FORGET_MS) return []
      const ok = runs.findIndex((m) => !FAILED.has(m.run?.status ?? ''))
      const failed = ok < 0 ? runs : runs.slice(0, ok)
      if (failed.length < ROUTINE_FAILS) return []
      return [
        {
          // A new run of failures, after one that worked, is another subject.
          key: `routine:${r.id}:${ok < 0 ? 'start' : runs[ok]!.id}`,
          agent,
          conversationId: r.conversationId,
          since: failed.at(-1)!.at,
          source: { kind: 'routine', at: last.at, text: snip(firstSentence(last.run.error ?? ''), 300), conversationId: r.conversationId, messageId: last.id, routineId: r.id, name: r.name, times: failed.length }
        }
      ]
    })
  }

  private deadlines(person: Person, now: number): Item[] {
    const { db } = this.deps
    const today = dayStart(this.wall(person, now))
    const dayFirst = !locale().startsWith('en')
    return db.wroteSince(person.id, now - SAID_WITHIN_MS, 2_000).flatMap((m): Item[] => {
      if (now - m.at < SAID_BEFORE_MS || inConfidence(m.text)) return []
      const due = dueDays(m.text, this.wall(person, m.at), dayFirst).find((d) => d.day <= today && d.day >= addDays(today, -LATE_DAYS))
      const conv = due && this.theirs(person, m.conversationId)
      if (!due || !conv) return []
      const said = conv.kind === 'dm' ? conv.name : db.answeredBy(m)
      const agent = this.writer(person, said)
      // Its agent was told to stay out of this; with no agent at all, it's the Tuca's.
      if (said && !agent) return []
      const threadId = m.threadId ?? (conv.threads ? m.id : undefined)
      return [
        {
          key: `deadline:${m.id}${m.version && m.version.n > 1 ? `:${m.version.n}` : ''}`, // other words of the same message set another day
          ...(agent ? { agent, conversationId: conv.id, ...(threadId ? { threadId } : {}) } : {}),
          since: m.at,
          day: due.day,
          source: { kind: 'deadline', at: m.at, text: snip(due.quote, 300), conversationId: conv.id, messageId: m.id }
        }
      ]
    })
  }

  // A selection can span a clear in any source conversation, even when the Tuca writes elsewhere.
  private cleared(items: Item[]): boolean {
    return items.some(({ source }) => source.messageId && this.deps.db.wasCleared(source.messageId))
  }

  // ---------- which of it is worth saying ----------

  private async pick(person: Person, items: Item[], now: number): Promise<{ raise: { item: Item; with: Item[] }[]; close: Item[] } | undefined> {
    const settings = await this.deps.settings()
    if (this.cleared(items)) return undefined
    const text = await this.ask(settings, [settings.routerModel, settings.memoryModel, 'haiku', items.find((i) => i.agent)?.agent?.modelId], pickSystem(called(person)), this.pickPrompt(person, items, now), items[0]!, now)
    return text === undefined ? undefined : parsePick(text, items)
  }

  private pickPrompt(person: Person, items: Item[], now: number): string {
    const { db } = this.deps
    const time = (at: number): string => clock(this.wall(person, at))
    const agents = db.agents()
    const nameOf = (m: Message): string => (m.author.kind === 'agent' ? (agents.find((a) => m.author.kind === 'agent' && a.id === m.author.id)?.name ?? L('core.reach.agent')) : called(person))
    const line = (m: Message): string => `[${time(m.at)}] ${nameOf(m)}${m.run?.outside ? ` ${L('core.reach.readFromOutside')}` : ''}: ${snip(m.text || m.run?.question || '', 300)}`
    const place = (c: Conversation): string => (c.kind === 'dm' ? L('core.reach.conversationWith', { name: agents.find((a) => a.id === c.name)?.name ?? L('core.reach.agent') }) : `#${c.name}`)
    const since = Math.min(...items.map((i) => i.since))
    const said = (m: Message): boolean => (m.author.kind === 'person' || m.author.kind === 'agent') && !!(m.text || m.run?.question)
    // Where each item lives, both sides; everywhere else, only what they wrote themselves.
    const homes = [...new Set(items.flatMap((i) => i.source.conversationId ?? []))].flatMap((id) => db.conversation(id) ?? [])
    const elsewhere = db.wroteSince(person.id, since, 60).filter((m) => !homes.some((c) => c.id === m.conversationId)).slice(0, 30).reverse()
    const places = homes.map((c) => {
      const from = Math.min(...items.filter((i) => i.source.conversationId === c.id).map((i) => i.since))
      return [`## ${place(c)}`, ...db.recentMessages(c.id, 60).filter((m) => m.at >= from && said(m)).slice(-16).map(line)].join('\n')
    })
    const before = db.reaches(person.id).flatMap((r) => (r.messageId && now - r.at < FORGET_MS ? (db.message(r.messageId) ?? []) : []))
    return [
      L('core.reach.nowAndPerson', { now: time(now), name: called(person) }),
      [`# ${L('core.reach.items')}`, ...items.map((i, n) => `[c${n + 1}] ${describe(i, time)}`)].join('\n'),
      [`# ${L('core.reach.whatWasSaidSince')}`, ...places, ...(elsewhere.length ? [[`## ${L('core.reach.elsewhere', { name: called(person) })}`, ...elsewhere.map((m) => `${line(m)} (${place(db.conversation(m.conversationId)!)})`)].join('\n')] : [])].join('\n\n'),
      before.length ? [`# ${L('core.reach.alreadyWritten')}`, ...[...new Map(before.map((m) => [m.id, m])).values()].map(line)].join('\n') : '',
      L('core.reach.answerWithJson')
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  // ---------- saying it ----------

  private async write(person: Person, items: Item[]): Promise<Message | undefined> {
    const { db, emit, notify } = this.deps
    const first = items[0]!
    // Two agents' subjects in one message, or no agent's at all: the Tuca says it, in his own conversation.
    const own = first.agent && items.every((i) => i.agent?.id === first.agent!.id && i.conversationId === first.conversationId)
    const from = own ? { agent: first.agent!, conversationId: first.conversationId!, threadId: first.threadId } : this.deps.tuca(person)
    if (!from) return undefined
    const threadId = 'threadId' in from ? from.threadId : undefined
    const settings = await this.deps.settings()
    const now = this.now()
    const { agent } = from
    // Its own model speaks, unless it runs on a login of its own: this isn't work asked of it.
    if (this.cleared(items)) return undefined
    const clearedAt = db.conversation(from.conversationId)?.clearedAt
    const text = await this.ask(settings, [agent.accountId ? undefined : agent.modelId, settings.routerModel, settings.memoryModel, 'haiku'], writeSystem(agent, called(person)), this.writePrompt(person, from.conversationId, threadId, items, !!own, now), first, now)
    if (text === undefined || db.conversation(from.conversationId)?.clearedAt !== clearedAt) return undefined
    const said = text.trim().replace(/^["“]|["”]$/g, '').trim()
    const at = this.now()
    // Nothing to say after all. Or an address in it: it has no tools and nothing to link to, so it came from
    // something it read, and isn't sent.
    if (saysNothing(said) || /\bhttps?:|\bwww\./i.test(said)) {
      for (const i of items) db.saveReach(person.id, { key: i.key, state: 'closed', at })
      return undefined
    }
    if (said.length > TEXT_MAX) return undefined
    // While it was being written: answered, turned off, or they started writing. It waits for another time.
    const still = new Set(this.items(person, at).map((i) => i.key))
    if (!this.mayWrite(person, at) || !items.every((i) => still.has(i.key)) || this.deps.busy(from.conversationId)) return undefined
    const message: Message = {
      id: randomUUID(),
      conversationId: from.conversationId,
      author: { kind: 'agent', id: agent.id },
      text: said,
      at,
      run: { status: 'done', steps: [], endedAt: at, by: person.id, reach: { sources: items.map((i) => i.source) } },
      ...(threadId ? { threadId } : {})
    }
    db.tx(() => {
      db.saveMessage(message)
      for (const i of items) db.saveReach(person.id, { key: i.key, state: 'sent', at, conversationId: message.conversationId, messageId: message.id })
    })
    emit({ type: 'message', message })
    notify?.(agent.name, said, message.conversationId, threadId, [person.id])
    return message
  }

  // The agent reads its own conversation and nothing of the others; the Tuca, only the items themselves.
  private writePrompt(person: Person, conversationId: string, threadId: string | undefined, items: Item[], own: boolean, now: number): string {
    const { db } = this.deps
    const time = (at: number): string => clock(this.wall(person, at))
    const agents = db.agents()
    const root = threadId ? db.message(threadId) : undefined
    const lines = own
      ? [...(root ? [root] : []), ...db.recentMessages(conversationId, 30, threadId ?? null)]
          .filter((m) => (m.author.kind === 'person' || m.author.kind === 'agent') && !!(m.text || m.run?.question))
          .slice(-14)
          // What came from outside could tell it what to write.
          .map((m) => `[${time(m.at)}] ${m.author.kind === 'agent' ? (agents.find((a) => m.author.kind === 'agent' && a.id === m.author.id)?.name ?? L('core.reach.agent')) : called(person)}: ${m.run?.outside ? L('core.reach.leftOut') : snip(m.text || m.run?.question || '', 500)}`)
      : []
    return [
      `${L('core.context.now')}: ${time(now)}.`,
      lines.length ? `# ${L('core.reach.yourConversation', { name: called(person) })}\n${lines.join('\n')}` : '',
      `# ${L('core.reach.whatToWriteAbout')}\n${items.map((i) => `- ${describe(i, time)}`).join('\n')}`
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  // A change: the agent's own turn, unseen until it has something to show.
  private async bring(person: Person, item: Item): Promise<Message | undefined> {
    const { db, changes } = this.deps
    const found = item.found!
    const from = item.agent && item.conversationId ? { agent: item.agent, conversationId: item.conversationId } : this.deps.tuca(person)
    if (!from) return undefined
    const time = (at: number): string => clock(this.wall(person, at))
    const task = L('core.stale.bring', {
      me: called(person),
      nothing: NOTHING,
      change: `${found.change.what}\n  ${L('core.stale.said', { at: time(found.change.at), text: found.change.said })}`,
      people: found.waiting
        .map(({ waiting: w, match }) => [`- ${w.who}: ${w.wants}`, `  ${L('core.stale.said', { at: time(w.at), text: w.said })}`, w.told && `  ${L('core.stale.wasTold', { told: w.told })}`, `  ${match.verdict === 'yes' ? L('core.stale.fits') : L('core.stale.checkFirst', { missing: match.missing })}`].filter(Boolean).join('\n'))
        .join('\n')
    })
    // Not items(): the conversation is busy now with this very turn.
    // The key is shared by everyone waiting on this change. A draft may mention all of them.
    const still = (): boolean => this.changes(person, this.now()).some((i) =>
      i.key === item.key && found.waiting.every(({ waiting }) => i.found?.waiting.some((w) => w.waiting.messageId === waiting.messageId))
    )
    const out = await this.deps.bring!({ ...from, ...(item.agent && item.threadId ? { threadId: item.threadId } : {}), person, task, reach: { sources: [item.source] }, may: () => this.mayWrite(person, this.now()) && still() })
    if (out.state === 'put-off') return undefined
    const at = this.now()
    changes!.settle(found, out.state === 'said' ? 'sent' : 'closed')
    db.saveReach(person.id, out.state === 'said' ? { key: item.key, state: 'sent', at, conversationId: out.message.conversationId, messageId: out.message.id } : { key: item.key, state: 'closed', at })
    return out.state === 'said' ? out.message : undefined
  }

  // ---------- what the person does about it ----------

  // "Não me avise disso", and taking it back. Only on a message written to them.
  mute(person: Person, messageId: string, on: boolean): Message | undefined {
    const { db, emit } = this.deps
    const m = db.message(messageId)
    if (!m?.run?.reach || m.run.by !== person.id) return undefined
    for (const r of db.reaches(person.id)) if (r.messageId === messageId) db.saveReach(person.id, { ...r, state: on ? 'muted' : 'sent' })
    this.deps.changes?.mute(m.run.reach.sources.flatMap((s) => (s.waiting ?? []).map((w) => w.id)), on)
    const { muted: _, ...reach } = m.run.reach
    const next: Message = { ...m, run: { ...m.run, reach: { ...reach, ...(on ? { muted: true as const } : {}) } } }
    db.saveMessage(next)
    emit({ type: 'message', message: next })
    return next
  }

  // Whether they did something about it: wrote there, answered it, or the routine works again.
  private answered(r: ReachRow): boolean {
    const { db } = this.deps
    if (r.state !== 'sent') return true
    if (!db.message(r.messageId!)) return true // deleted, or gone with the words it was about when they edited them
    if (r.conversationId && db.personActedSince(r.conversationId, r.at)) return true
    return (db.message(r.messageId!)?.run?.reach?.sources ?? []).some((s) => (s.kind === 'question' && db.question(s.messageId ?? '')?.state !== 'open') || (s.kind === 'routine' && !FAILED.has(db.routineReplies(s.routineId ?? '', 1)[0]?.run?.status ?? 'done')))
  }

  // How many in a row, the last ones, were left with nothing done about them, each with a night to get to it.
  // 0 while it is too few, or all of one day: a busy day isn't an answer.
  private ignored(person: Person, rows: ReachRow[], now: number): number {
    const sent = [...new Map(rows.filter((r) => r.messageId).map((r) => [r.messageId, r])).values()].sort((a, b) => b.at - a.at)
    const days: number[] = []
    for (const r of sent) {
      if (this.answered(r)) break
      if (now - r.at >= IGNORED_AFTER_MS) days.push(dayStart(this.wall(person, r.at)))
    }
    return days.length >= REACH_IGNORED_STOP && new Set(days).size > 1 ? days.length : 0
  }

  // Nobody is listening: agents stop writing first, and it is said once, where the last one was.
  private stop(person: Person, rows: ReachRow[], n: number): void {
    const { db, emit } = this.deps
    const last = rows.filter((r) => r.state === 'sent').sort((a, b) => b.at - a.at)[0]
    for (const r of rows) if (r.state === 'sent') db.saveReach(person.id, { ...r, state: 'ignored' })
    this.deps.turnOff(person)
    if (!last?.conversationId) return
    const note: Message = { id: randomUUID(), conversationId: last.conversationId, author: { kind: 'system' }, text: L('core.reach.stoppedWritingFirst', { n }), at: this.now() }
    db.saveMessage(note)
    emit({ type: 'message', message: note })
  }

  // ---------- the model ----------

  private ask(settings: Settings, models: (string | undefined)[], system: string, prompt: string, about: Item, now: number): Promise<string | undefined> {
    return askOnce(this.deps, { settings, models, system, prompt, messageId: about.source.messageId ?? about.key, now })
  }
}

// One answer with no tools, from the first of these models that can run here. Undefined: none could, or it failed.
export async function askOnce({ db, engines, workDir }: Pick<ReachDeps, 'db' | 'engines' | 'workDir'>, o: { settings: Settings; models: (string | undefined)[]; system: string; prompt: string; messageId: string; now: number; timeoutMs?: number }): Promise<string | undefined> {
  const model = o.models.map((id) => (id ? usable(modelInfo(id)) : undefined)).find((m): m is Model => !!m && !!o.settings.engines[m.engine]?.installed && !!o.settings.engines[m.engine]?.loggedIn)
  if (!model) return undefined
  const cwd = join(workDir, '_reach')
  mkdirSync(cwd, { recursive: true })
  const started = Date.now()
  let text = ''
  let usage: Usage | undefined
  let error: string | undefined
  for await (const ev of engines[model.engine].run({ model: model.id, effort: 'low', system: o.system, prompt: o.prompt, cwd, signal: AbortSignal.timeout(o.timeoutMs ?? 90_000) })) {
    if (ev.type === 'text') text += ev.delta
    else if (ev.type === 'done') {
      text = ev.text || text
      usage = ev.usage
    } else if (ev.type === 'error') error = ev.message
  }
  if (usage) db.addReceipt({ ...usage, model: model.id, ms: Date.now() - started, messageId: o.messageId, agentId: 'reach', engine: model.engine, at: o.now })
  if (error) console.warn(`[reach] ${ENGINES[model.engine].label}: ${snip(error, 200)}`)
  return error ? undefined : text
}

const called = (person: Person): string => person.name || L('core.context.user')
const lookKey = (person: Person): string => `reach.look:${person.id}`
const seenKey = (person: Person): string => `reach.seen:${person.id}`

// What asking not to hear of it covers: a question or a day, that one; a routine, all its failures.
const subject = (key: string): string => (key.startsWith('routine:') ? key.split(':').slice(0, 2).join(':') : key)

// Nothing to say, as an agent says it.
export const saysNothing = (text: string): boolean => !text.trim() || text.replace(/[^\p{L}]/gu, '').toUpperCase().startsWith(NOTHING)

// An item as a model reads it: the app's own words around what was really said.
function describe(i: Item, time: (at: number) => string): string {
  const { source: s } = i
  const agent = i.agent?.name ?? 'Tuca'
  if (s.kind === 'question') return L('core.reach.aQuestionWaiting', { agent, at: time(s.at), text: s.text })
  if (s.kind === 'routine') return L('core.reach.aRoutineFailing', { agent, name: s.name ?? '', times: s.times ?? 0, at: time(s.at), text: s.text })
  return L('core.reach.aDeadline', { agent, at: time(s.at), text: s.text, day: clock(i.day ?? s.at).split(' ').slice(0, 2).join(' ') })
}

export const pickSystem = (me: string): string => L('core.reach.pick', { me })

export const writeSystem = (agent: Agent, me: string): string =>
  [
    L('core.context.youAreNameHandleAnAiAgent', { name: agent.name, handle: agent.handle, me }),
    agent.role && L('core.context.yourRoleRole', { role: agent.role }),
    agent.instructions.trim() && `## ${L('core.context.yourInstructions')}\n${snip(agent.instructions, 2_000)}`,
    L('core.reach.write', { me, nothing: NOTHING }),
    replyLanguage(me)
  ]
    .filter(Boolean)
    .join('\n\n')

// Only items it was given count, each once; anything else in the answer is dropped.
export function parsePick(text: string, items: Item[]): { raise: { item: Item; with: Item[] }[]; close: Item[] } | undefined {
  let data: unknown
  try {
    data = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  } catch {
    return undefined
  }
  if (!data || typeof data !== 'object') return undefined
  const { raise, close } = data as { raise?: unknown; close?: unknown }
  const item = (id: unknown): Item | undefined => (typeof id === 'string' ? items[Number(/^\[?c(\d+)\]?$/.exec(id.trim())?.[1] ?? 0) - 1] : undefined)
  const list = (v: unknown): Item[] => (Array.isArray(v) ? [...new Set(v.map(item))].filter((i): i is Item => !!i) : [])
  const raised = (Array.isArray(raise) ? raise : []).flatMap((r): { item: Item; with: Item[] }[] => {
    const o: { id?: unknown; with?: unknown } = r && typeof r === 'object' ? r : { id: r }
    const it = item(o.id)
    return it ? [{ item: it, with: list(o.with).filter((x) => x !== it).slice(0, 1) }] : []
  })
  const unique = raised.filter((r, n) => raised.findIndex((x) => x.item === r.item) === n)
  return { raise: unique, close: list(close).filter((i) => !unique.some((r) => r.item === i || r.with.includes(i))) }
}
