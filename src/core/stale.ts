// Answers that got old. Someone wanted something and left without it ("we're out of the 38"); days later that
// changes, in another conversation, and nobody goes back to tell them. Here the app keeps both, little by little:
// who is waiting and on what terms, and what is different now. When something changes it looks for whom that
// change answers, and only then an agent is called (src/core/reach.ts says when, and which one).
//
// A model runs on two occasions and no other: to read the conversations that went quiet, all together, at most
// READS_PER_DAY times a day and never with nothing new; and to compare, once there is a change and someone waiting.
//
// What keeps it honest is here and not in a prompt: a note needs a message that says it; a change needs the word of
// someone on the team or of an event they set up, never of someone from outside; and what one person can read is
// only ever compared with what that same person can read.
import { randomUUID } from 'node:crypto'
import { L } from '../shared/lang'
import { modelInfo, usable, type Agent, type Conversation, type Message, type Person, type Settings } from '../shared/types'
import { clock, snip } from './context'
import type { Db } from './db'
import { dayStart, inConfidence, wallClock } from './due'
import { dmOwner, People } from './people'

const HOUR = 3_600_000
const DAY = 24 * HOUR
export const READS_PER_DAY = 4
export const READ_GAP_MS = 2.5 * HOUR
const READ_FROM = 7 // o'clock, theirs: what was said at night is read in the morning, with the day's reads still there
const READ_TO = 20
export const QUIET_MS = 10 * 60_000 // a conversation is read once nothing was said in it for this long
const HORIZON_MS = 7 * DAY // nothing older is read, nor told
export const WAITING_MS = 180 * DAY
const CHANGE_KEEP_MS = 60 * DAY
const TRY_AGAIN_MS = 30 * 60_000 // a model that failed isn't asked again every minute
const IDLE_MS = 5 * 60_000
export const STRETCHES_MAX = 30 // one reading; what is left goes in the next
const STRETCH_CHARS = 6_000
const READ_CHARS = 90_000
const LINE_CHARS = 1_500
const LISTED_MAX = 60 // people already waiting, as a reading or a comparison is told
const TEXT_MAX = 300

export interface Waiting {
  id: string
  personId: string // who hears of it: whoever had that conversation
  conversationId: string
  messageId: string
  agentId?: string // whose conversation it was
  who: string
  wants: string // with every condition they set
  told: string
  said: string // the message it comes from, as it was written
  state: 'open' | 'done' | 'muted'
  at: number
}
export interface Change {
  id: string
  personId: string
  conversationId: string
  messageId: string
  what: string
  said: string
  at: number
}
// `check`: the change may answer them and doesn't say so; the agent looks for the proof before anything.
export interface Match {
  changeId: string
  waitingId: string
  verdict: 'yes' | 'check'
  missing: string
  state: 'found' | 'sent' | 'closed'
  at: number
}
export interface Stretch {
  conversationId: string
  stretch: string // its thread, or '' for what is said outside them
  last: number
  until: number // what was read of it already
}
// A change and whom it answers, of one agent's: what is brought to a person at once.
export interface Found {
  change: Change
  agentId?: string
  waiting: { waiting: Waiting; match: Match }[]
}

export interface StaleDeps {
  db: Db
  settings: () => Promise<Settings>
  ask: (o: { settings: Settings; models: (string | undefined)[]; system: string; prompt: string; messageId: string; now: number }) => Promise<string | undefined>
  blocked: () => boolean
  busy: (conversationId: string) => boolean
  on: (person: Person) => boolean
  zone?: (person: Person) => string | null | undefined
  // What was written in a WhatsApp conversation (chatKey) between two moments: an agent's reply there says what it did,
  // not what the contact wrote.
  chat?: (key: string, from: number, to: number) => { at: number; who: string; mine: boolean; text: string }[]
  now?: () => number
}

interface Line {
  n: number
  message: Message
  who: string
  text: string
  at: number
  notes: boolean // someone may be noted as waiting from it
  tells: boolean // it may say that something changed
}
type Read = { stretch: Stretch; conversation: Conversation; lines: Line[] }

export class Stale {
  private working = false
  private idleUntil = new Map<string, number>()
  private failedAt = new Map<string, number>()

  constructor(private deps: StaleDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  // Every minute; almost always there is nothing to do, and finding that out costs no model.
  async sweep(): Promise<void> {
    if (this.working || this.deps.blocked()) return
    this.working = true
    try {
      // What was said before this existed isn't read: a whole history at once is dear, and mostly over.
      if (!this.deps.db.meta('stale.start')) this.deps.db.setMeta('stale.start', String(this.now()))
      for (const person of this.deps.db.people()) await this.look(person).catch((e: unknown) => console.error('[stale]', e))
    } finally {
      this.working = false
    }
  }

  private async look(person: Person): Promise<void> {
    const { db } = this.deps
    const now = this.now()
    if (!this.deps.on(person) || (this.idleUntil.get(person.id) ?? 0) > now || now - (this.failedAt.get(person.id) ?? -Infinity) < TRY_AGAIN_MS) return
    // Left from before: the app closed, or the model failed, between a reading and the comparison.
    if (db.newChanges(person.id, now - HORIZON_MS).length && !(await this.match(person))) return void this.failedAt.set(person.id, now)
    if (!this.mayRead(person, now)) return
    const batch = this.batch(person, now)
    if (!batch.length) return void this.idleUntil.set(person.id, now + IDLE_MS)
    if (!(await this.read(person, batch)) || !(await this.match(person))) this.failedAt.set(person.id, now)
  }

  private wall(person: Person, at: number): number {
    return wallClock(at, this.deps.zone?.(person) ?? undefined)
  }

  // ---------- when ----------

  private reads(person: Person, now: number): { day: number; n: number; last: number } {
    const day = dayStart(this.wall(person, now))
    try {
      const kept = JSON.parse(this.deps.db.meta(readsKey(person)) ?? '') as { day: number; n: number; last: number }
      return kept.day === day ? kept : { day, n: 0, last: kept.last }
    } catch {
      return { day, n: 0, last: 0 }
    }
  }

  private mayRead(person: Person, now: number): boolean {
    const hour = new Date(this.wall(person, now)).getHours()
    const { n, last } = this.reads(person, now)
    return hour >= READ_FROM && hour < READ_TO && n < READS_PER_DAY && now - last >= READ_GAP_MS
  }

  // ---------- what ----------

  // Who hears of what comes out of a stretch: a DM's person, or the last one who wrote in it, else the owner.
  private whose(c: Conversation, said: Message[]): string {
    const { db } = this.deps
    const dm = dmOwner(c, db.ownerId())
    if (dm) return dm
    const wrote = said.findLast((m) => m.author.kind === 'person' && !!db.person(m.author.id))
    return wrote?.author.kind === 'person' ? wrote.author.id : db.ownerId()
  }

  private batch(person: Person, now: number): Read[] {
    const { db } = this.deps
    const since = Math.max(Number(db.meta('stale.start') ?? now), now - HORIZON_MS)
    const sees = new People(db)
    const names = new Map(db.people({ removed: true }).map((p) => [p.id, p.name]))
    const agents = new Map(db.agents().map((a) => [a.id, a.name]))
    const out: Read[] = []
    let n = 0
    let size = 0
    for (const stretch of db.quietStretches(now - QUIET_MS, since)) {
      if (out.length >= STRETCHES_MAX || size >= READ_CHARS) break
      const c = db.conversation(stretch.conversationId)
      // Two people talking to each other isn't work for an agent to note.
      if (!c || c.pair || this.deps.busy(c.id)) continue
      const root = stretch.stretch ? db.message(stretch.stretch) : undefined
      const all = [...(root ? [root] : []), ...db.recentMessages(c.id, 200, stretch.stretch || null)].filter((m, i, l) => l.findIndex((x) => x.id === m.id) === i && (stretch.stretch ? true : !m.threadId))
      const fresh = all.filter((m) => m.at > Math.max(stretch.until, since) && m.author.kind !== 'system')
      if (this.whose(c, all) !== person.id || !sees.canSeeConversation(person, c)) continue
      if (fresh.some((m) => m.run?.status === 'working' || m.run?.retryAt)) continue
      const lines: Line[] = []
      let chars = 0
      const from = fresh[0]?.at ?? 0
      // A contact's words can precede the reply they woke, but never reach back across a clear.
      let heard = Math.max(from - HOUR, c.clearedAt ?? 0)
      // The last few already read, for the new ones to make sense: nothing is noted from them again.
      for (const m of all.filter((x) => x.at <= stretch.until && x.author.kind !== 'system' && x.text.trim() && !inConfidence(x.text)).slice(-3))
        lines.push({ n: ++n, message: m, who: m.author.kind === 'agent' ? `${agents.get(m.author.id) ?? ''} · ${L('core.stale.agent')}` : m.author.kind === 'person' ? (names.get(m.author.id) ?? '') : L('core.stale.routine'), text: snip(m.text, 400), at: m.at, notes: false, tells: false })
      for (const m of fresh) {
        const add = (l: Pick<Line, 'who' | 'text' | 'at' | 'notes' | 'tells'>): void => {
          const text = snip(l.text, LINE_CHARS)
          if (!text || inConfidence(text) || chars > STRETCH_CHARS) return
          chars += text.length
          lines.push({ ...l, text, n: ++n, message: m })
        }
        const own = !!m.run?.own || !!m.run?.reach
        const chat = m.run?.outsideChats?.length === 1 ? m.run.outsideChats[0]! : undefined
        const till = Math.max(m.run?.endedAt ?? m.at, m.at)
        if (chat && this.deps.chat) {
          for (const w of this.deps.chat(chat, heard, till)) add({ who: w.mine ? L('core.stale.usThere') : `${w.who} · ${L('core.stale.fromOutside')}`, text: w.text, at: w.at, notes: !own, tells: false })
          heard = till
        }
        const event = m.author.kind === 'routine' && m.routine?.event ? ` · ${m.routine.event.title}` : ''
        const who =
          m.author.kind === 'person'
            ? (names.get(m.author.id) ?? L('core.context.user'))
            : m.author.kind === 'agent'
              ? `${agents.get(m.author.id) ?? ''} · ${L('core.stale.agent')}${m.run?.outside ? ` · ${L('core.stale.readOutside')}` : ''}`
              : `${L('core.stale.routine')}${event}`
        // A person's word, an agent's on what it did itself, or what a routine they set up came with. An agent that
        // read something from outside may only be repeating it.
        const tells = !own && (m.author.kind === 'person' ? !m.via : m.author.kind === 'agent' ? !m.run?.outside || !!m.run.routineAsk : !!event)
        add({ who, text: m.text || m.run?.question || '', at: m.at, notes: !own, tells })
      }
      if (chars < 12) {
        db.saveStaleRead(stretch, stretch.last)
        continue
      }
      size += chars
      out.push({ stretch, conversation: c, lines })
    }
    return out
  }

  // ---------- reading ----------

  private async read(person: Person, batch: Read[]): Promise<boolean> {
    const { db } = this.deps
    const now = this.now()
    const time = (at: number): string => clock(this.wall(person, at))
    const known = this.open(person, now).slice(0, LISTED_MAX)
    const prompt = [
      ...batch.map((b, i) => [`=== ${L('core.stale.stretch')} ${i + 1}`, ...b.lines.map((l) => `(${l.n}) [${l.who}, ${time(l.at)}] ${l.text}`)].join('\n')),
      known.length ? [`=== ${L('core.stale.alreadyWaiting')}`, ...known.map((w, i) => `[w${i + 1}] ${w.who}: ${w.wants}`)].join('\n') : '',
      L('core.reach.answerWithJson')
    ]
      .filter(Boolean)
      .join('\n\n')
    // A clear invalidates the whole prompt, including notes from other stretches. Leave the rest unread.
    const cleared = (): boolean => batch.some(({ conversation: c }) => db.conversation(c.id)?.clearedAt !== c.clearedAt) || known.some((w) => db.wasCleared(w.messageId))
    const settings = await this.deps.settings()
    if (cleared()) return true
    // Before asking: what fails counts too, so a day never costs more than its reads.
    const reads = this.reads(person, now)
    db.setMeta(readsKey(person), JSON.stringify({ day: reads.day, n: reads.n + 1, last: now }))
    const first = batch[0]!.lines[0]!.message.id
    const text = await this.deps.ask({ settings, models: this.models(settings, batch.map((b) => b.conversation)), system: L('core.stale.read'), prompt, messageId: first, now })
    if (cleared()) return true
    const got = text === undefined ? undefined : parseRead(text)
    if (!got) return false
    const lines = new Map(batch.flatMap((b) => b.lines.map((l) => [l.n, { ...l, read: b }] as const)))
    // Written while the model read: a message edited or deleted meanwhile says nothing any more.
    const still = (l: Line): boolean => {
      const m = db.message(l.message.id)
      return !!m && (m.author.kind !== 'person' || m.text === l.message.text)
    }
    db.tx(() => {
      for (const w of got.waiting) {
        const l = lines.get(w.from)
        if (!l?.notes || !still(l)) continue
        const same = known[w.same - 1]
        const agentId = this.agentOf(l.read, l)
        db.saveWaiting({ id: same?.id ?? randomUUID(), personId: person.id, conversationId: l.message.conversationId, messageId: l.message.id, ...(agentId ? { agentId } : {}), who: w.who, wants: w.wants, told: w.told, said: snip(l.text, TEXT_MAX), state: 'open', at: l.at })
      }
      for (const c of got.changed) {
        const l = lines.get(c.from)
        if (l?.tells && still(l)) db.saveChange({ id: randomUUID(), personId: person.id, conversationId: l.message.conversationId, messageId: l.message.id, what: c.what, said: snip(l.text, TEXT_MAX), at: l.at })
      }
      // The news that would answer someone isn't them knowing of it: that line settles no one.
      const again = new Set(got.waiting.map((w) => w.same))
      const news = new Set(got.changed.map((c) => c.from))
      for (const { id, from } of got.settled) if (known[id - 1] && lines.has(from) && !again.has(id) && !news.has(from)) db.saveWaiting({ ...known[id - 1]!, state: 'done' })
      for (const b of batch) db.saveStaleRead(b.stretch, b.stretch.last)
      db.dropStaleBefore(now - WAITING_MS, now - CHANGE_KEEP_MS)
    })
    return true
  }

  // Whose conversation it was: a DM's agent, or, in a channel, the one that answered.
  private agentOf(read: Read, line: Line): string | undefined {
    if (read.conversation.kind === 'dm') return read.conversation.name
    const agent = (l: Line): string | undefined => (l.message.author.kind === 'agent' ? l.message.author.id : undefined)
    return agent(line) ?? read.lines.filter((l) => l.n > line.n).map(agent).find(Boolean) ?? this.deps.db.answeredBy(line.message)
  }

  // The best the person already works with: these are few calls, and the cheap ones missed what mattered when measured.
  private models(settings: Settings, conversations: Conversation[]): (string | undefined)[] {
    const agents = this.deps.db.agents().filter((a: Agent) => !a.archived && !a.accountId)
    const here = new Set(conversations.flatMap((c) => (c.kind === 'dm' ? [c.name] : c.members)))
    const ids = [...agents.filter((a) => here.has(a.id)), ...agents].map((a) => a.modelId)
    return [...[...new Set(ids)].sort((a, b) => strength(b) - strength(a)), settings.memoryModel, settings.routerModel, 'haiku']
  }

  // ---------- comparing ----------

  // Those still waiting whose message still says so.
  private open(person: Person, now: number): Waiting[] {
    return this.deps.db.openWaiting(person.id, now - WAITING_MS).filter((w) => this.stands(person, w))
  }

  private stands(person: Person, x: Pick<Waiting, 'conversationId' | 'messageId' | 'said'>): boolean {
    const { db } = this.deps
    const m = db.message(x.messageId)
    const c = db.conversation(x.conversationId)
    return !!m && !!c && new People(db).canSeeConversation(person, c) && (m.author.kind !== 'person' || snip(m.text, TEXT_MAX) === x.said)
  }

  private async match(person: Person): Promise<boolean> {
    const { db } = this.deps
    const now = this.now()
    const changes = db.newChanges(person.id, now - HORIZON_MS)
    if (!changes.length) return true
    const valid = changes.filter((c) => this.stands(person, c))
    const waiting = this.open(person, now).filter((w) => valid.some((c) => c.at > w.at)).slice(0, LISTED_MAX * 2)
    if (!waiting.length) {
      for (const c of changes) db.changeMatched(c.id)
      return true
    }
    const prompt = [
      [`# ${L('core.stale.whatChanged')}`, ...valid.map((c, i) => `[c${i + 1}] ${c.what}\n    “${c.said}”`)].join('\n'),
      [`# ${L('core.stale.whoIsWaiting')}`, ...waiting.map((w, i) => `[w${i + 1}] ${w.who}: ${w.wants}${w.told ? ` (${L('core.stale.wasTold', { told: w.told })})` : ''}`)].join('\n'),
      L('core.reach.answerWithJson')
    ].join('\n\n')
    const cleared = (): boolean => [...valid, ...waiting].some((x) => db.wasCleared(x.messageId))
    const settings = await this.deps.settings()
    if (cleared()) return true
    const text = await this.deps.ask({ settings, models: this.models(settings, []), system: L('core.stale.match'), prompt, messageId: valid[0]!.messageId, now })
    if (cleared()) return true
    const pairs = text === undefined ? undefined : parseMatch(text)
    if (!pairs) return false
    db.tx(() => {
      for (const p of pairs) {
        const change = valid[p.change - 1]
        const w = waiting[p.waiting - 1]
        if (!change || !w || change.at <= w.at || !db.change(change.id) || !db.waiting(w.id)) continue
        db.saveMatch({ changeId: change.id, waitingId: w.id, verdict: p.fits, missing: p.missing, state: 'found', at: now })
      }
      for (const c of changes) db.changeMatched(c.id)
    })
    return true
  }

  // ---------- for whoever brings it (src/core/reach.ts) ----------

  found(person: Person, now: number): Found[] {
    const { db } = this.deps
    const groups = new Map<string, Found>()
    for (const match of db.matches(person.id, 'found')) {
      if (now - match.at > HORIZON_MS) continue
      const change = db.change(match.changeId)
      const waiting = db.waiting(match.waitingId)
      if (!change || waiting?.state !== 'open' || !this.stands(person, change) || !this.stands(person, waiting)) continue
      const key = `${change.id}:${waiting.agentId ?? ''}`
      const g = groups.get(key) ?? { change, ...(waiting.agentId ? { agentId: waiting.agentId } : {}), waiting: [] }
      g.waiting.push({ waiting, match })
      groups.set(key, g)
    }
    return [...groups.values()]
  }

  // Brought to the person, or found to be nothing: this change isn't raised about them again.
  settle(found: Found, state: 'sent' | 'closed'): void {
    const { db } = this.deps
    if (!db.change(found.change.id)) return
    for (const { match } of found.waiting) if (db.waiting(match.waitingId)) db.saveMatch({ ...match, state, at: this.now() })
  }

  // They were written to: nothing else is raised about what they were waiting for.
  told(id: string): void {
    const w = this.deps.db.waiting(id)
    if (w?.state === 'open') this.deps.db.saveWaiting({ ...w, state: 'done' })
  }

  // "Não me avise disso", and taking it back.
  mute(ids: string[], on: boolean): void {
    for (const id of ids) {
      const w = this.deps.db.waiting(id)
      if (w && w.state === (on ? 'open' : 'muted')) this.deps.db.saveWaiting({ ...w, state: on ? 'muted' : 'open' })
    }
  }
}

const readsKey = (person: Person): string => `stale.reads:${person.id}`

// How much a model catches, roughly, by its name: the small ones left people out when measured (28/12/2026).
export function strength(id: string): number {
  const name = `${id} ${usable(modelInfo(id))?.label ?? ''}`.toLowerCase()
  if (/haiku|luna|mini|flash|nano|lite|small/.test(name)) return 0
  if (/opus|sol\b|ultra/.test(name)) return 3
  return /sonnet|terra|fable|pro\b/.test(name) ? 2 : 1
}

// ---------- what the models answer ----------

const json = (text: string): Record<string, unknown> | undefined => {
  try {
    const v: unknown = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
const words = (v: unknown): string => (typeof v === 'string' ? snip(v, TEXT_MAX) : '')
// "w3", "[w3]", 3
const number = (v: unknown): number => Number(/\d+/.exec(String(v ?? ''))?.[0] ?? 0)

export interface ReadAnswer {
  waiting: { who: string; wants: string; told: string; from: number; same: number }[] // same: already on the list, by its number; 0: new
  changed: { what: string; from: number }[]
  settled: { id: number; from: number }[]
}
export function parseRead(text: string): ReadAnswer | undefined {
  const o = json(text)
  if (!o) return undefined
  return {
    waiting: rows(o['waiting']).flatMap((w) => (words(w['who']) && words(w['wants']) ? [{ who: words(w['who']).slice(0, 80), wants: words(w['wants']), told: words(w['told']), from: number(w['from']), same: number(w['same']) }] : [])),
    changed: rows(o['changed']).flatMap((c) => (words(c['what']) ? [{ what: words(c['what']), from: number(c['from']) }] : [])),
    settled: rows(o['settled']).map((x) => ({ id: number(x['id']), from: number(x['from']) }))
  }
}

// Only whom the change answers, or may answer. "short" (a condition isn't met) is as good as no: quiet.
export function parseMatch(text: string): { change: number; waiting: number; fits: 'yes' | 'check'; missing: string }[] | undefined {
  const o = json(text)
  if (!o) return undefined
  return rows(o['pairs']).flatMap((p) => {
    const fits = p['fits']
    return fits === 'yes' || fits === 'check' ? [{ change: number(p['change']), waiting: number(p['waiting']), fits, missing: words(p['missing']) }] : []
  })
}
