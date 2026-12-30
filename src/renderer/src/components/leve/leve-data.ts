// Leve's view of the same data, worked out without React so it can be tested: what needs the
// person, what was done, how much the team did each day, and the words the screens use for them.
// Only what the Tucano really has: nothing here guesses money saved or e-mails sorted.
import { L, locale } from '../../../../shared/lang'
import { personScope, type Agent, type Approval, type Inbox, type Memory, type Message, type Routine, type RunStatus, type Skill } from '../../../../shared/types'
import { stillWaits } from '../../../../shared/run-progress'
import { nextRun } from '../../../../shared/types'
import type { InboxDoc } from '../../../../shared/docs'
import type { ActionKind, ActionRules } from '../../../../shared/actions'
import { ownValue } from '../../../../shared/own-value'

export const DAY = 24 * 60 * 60 * 1000

export const dayStart = (t: number): number => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

// How many days of the calendar ago: 1 is yesterday, and -1 tomorrow. Rounded: a day has 23 or 25 hours when the clocks change.
export const daysSince = (t: number, now: number): number => Math.round((dayStart(now) - dayStart(t)) / DAY)

// ---------- one look per change ----------

// What a screen takes from the messages the app holds, conversation by conversation. A conversation is gone over again only
// when it changed (the store never changes a list in place: a change makes a new one), and while nothing that was taken
// changed the answer is the same array: a step of a reply somewhere costs one look at that conversation and draws nothing.
// `work`: what one conversation gives; `key`: whatever else that depends on.
export function eachList<T>(work: (list: Message[], key: string) => T[], same: (a: T, b: T) => boolean = Object.is): (messages: Record<string, Message[]>, key?: string) => T[] {
  const taken = new WeakMap<Message[] | Record<string, Message[]>, { key: string; items: T[] }>()
  let last: T[] = []
  return (messages, key = '') => {
    const whole = taken.get(messages)
    if (whole?.key === key) return whole.items
    const items = Object.values(messages).flatMap((list) => {
      let one = taken.get(list)
      if (one?.key !== key) taken.set(list, (one = { key, items: work(list, key) }))
      return one.items
    })
    if (items.length !== last.length || items.some((x, i) => !same(x, last[i]!))) last = items
    taken.set(messages, { key, items: last })
    return last
  }
}

const byAgent = (m: Message, ...status: RunStatus[]): boolean => m.author.kind === 'agent' && !!m.run && status.includes(m.run.status)

// The replies at work or waiting for someone. One at work is taken as it was first seen: who, where and since when don't
// change, and its steps, which do, aren't for whoever reads this.
export const onIt = eachList(
  (list) => list.filter((m) => byAgent(m, 'working', 'waiting_input', 'waiting_approval')),
  (a, b) => a.id === b.id && a.at === b.at && a.run!.status === b.run!.status && a.run!.askedTo === b.run!.askedTo
)
export const waitingReplies = eachList((list) => list.filter((m) => byAgent(m, 'waiting_approval', 'waiting_input')))
// The replies that asked the person something.
export const questions = eachList((list) => list.filter((m) => m.author.kind === 'agent' && m.run?.question))
export const routineRuns = eachList((list) => list.filter((m) => m.author.kind === 'routine'))

// ---------- what needs me ----------

// With a team, two more: someone called me in a group ('call'), and a file waits for my yes ('file').
export type NeedKind = 'approval' | 'question' | 'memory' | 'stopped' | 'skill' | 'service' | 'ai' | 'call' | 'file'

// A service the team can't use until the person signs in again (or that stopped answering), by the name the
// person knows it by ("Google", not the connector's).
export interface ServiceTrouble {
  id: string
  name: string
  status: 'needs_auth' | 'error'
}

// The AI subscription at its limit: whose ("Claude"), and when it starts over.
export interface AiLimit {
  who: string
  resetsAt: number
}

// Someone called me (@name) in a group, in what I haven't read yet: who, where and what they wrote.
export interface Call {
  conversationId: string
  by: string // a person
  messageId: string
  text: string
  at: number
}

export interface Need {
  key: string
  kind: NeedKind
  agentId?: string
  at: number
  conversationId?: string
  messageId?: string
  approval?: Approval
  memory?: Memory
  skill?: Skill
  service?: ServiceTrouble
  ai?: AiLimit
  question?: Inbox['questions'][number] // with a team: the question as the inbox has it (who it's for, whose request)
  call?: Call
  file?: InboxDoc
  status?: RunStatus
  text: string // the question, the reason, what the agent noticed
  highRisk?: boolean
}

// Replies that stopped and want the person: failed, cut at the limit, cut when the app closed.
// The last day's only, and only while nothing newer from that agent in that conversation went well.
const STOPPED: readonly RunStatus[] = ['failed', 'limit_reached', 'interrupted']

export function needsOf(input: {
  approvals: Approval[]
  messages: Record<string, Message[]>
  memories: Memory[]
  you: string
  team: boolean
  inbox: Inbox
  now: number
  skills?: Skill[] // proposals from the agents: a way of doing something to keep
  services?: ServiceTrouble[] // what an admin has to sign in to again
  ai?: AiLimit[] // subscriptions at their limit
  calls?: Call[] // with a team: who called me in a group
  files?: InboxDoc[] // with a team: files waiting for my yes
}): Need[] {
  const { approvals, messages, memories, you, team, inbox, now, skills = [], services = [], ai = [], calls = [], files = [] } = input
  const out: Need[] = []
  const pending = team ? inbox.approvals : approvals.filter((a) => a.state === 'pending')
  for (const a of pending)
    out.push({ key: `a:${a.id}`, kind: 'approval', agentId: a.agentId, at: a.createdAt, conversationId: a.conversationId, messageId: a.messageId, approval: a, text: a.why, highRisk: a.highRisk })
  const asked = new Map(inbox.questions.map((q) => [q.id, q]))
  const shown = new Set<string>()
  for (const list of Object.values(messages)) {
    for (let i = 0; i < list.length; i++) {
      const m = list[i]!
      if (m.author.kind !== 'agent' || !m.run) continue
      if (m.run.status === 'waiting_input' && (!team || asked.has(m.id))) {
        const q = team ? asked.get(m.id) : undefined
        shown.add(m.id)
        out.push({ key: `q:${m.id}`, kind: 'question', agentId: m.author.id, at: m.at, conversationId: m.conversationId, messageId: m.id, text: m.run.question || m.text, ...(q ? { question: q } : {}) })
      } else if (STOPPED.includes(m.run.status) && now - (m.run.endedAt ?? m.at) < DAY) {
        const later = list.slice(i + 1).some((n) => n.author.kind === 'agent' && m.author.kind === 'agent' && n.author.id === m.author.id && n.run && (n.run.status === 'done' || n.run.status === 'working'))
        if (!later) out.push({ key: `s:${m.id}`, kind: 'stopped', agentId: m.author.id, at: m.run.endedAt ?? m.at, conversationId: m.conversationId, messageId: m.id, status: m.run.status, text: '' })
      }
    }
  }
  if (team) {
    // A question asked where I don't read (someone else's conversation with the colleague): the inbox has it, the messages don't.
    for (const q of inbox.questions)
      if (!shown.has(q.id)) out.push({ key: `q:${q.id}`, kind: 'question', agentId: q.agentId, at: q.createdAt, ...(q.conversationId ? { conversationId: q.conversationId } : {}), messageId: q.id, text: q.text, question: q })
    for (const c of calls) out.push({ key: `g:${c.messageId}`, kind: 'call', at: c.at, conversationId: c.conversationId, messageId: c.messageId, call: c, text: c.text })
    for (const f of files) out.push({ key: `f:${f.doc.id}`, kind: 'file', at: f.doc.updatedAt, file: f, text: f.doc.summary })
  }
  const mine = personScope(you)
  for (const mem of memories)
    if (mem.state === 'pending' && (mem.scope === mine || mem.scope === 'me' || mem.agentId)) out.push({ key: `m:${mem.id}`, kind: 'memory', agentId: mem.agentId, at: mem.createdAt, memory: mem, text: mem.text })
  for (const k of skills) if (k.state === 'pending' && k.proposedBy) out.push({ key: `k:${k.id}`, kind: 'skill', agentId: k.proposedBy, at: k.updatedAt || k.createdAt, skill: k, text: k.description })
  // What stops the whole team goes first: a service to sign in to again, the AI at its limit.
  const top = [...services.map((c): Need => ({ key: `c:${c.id}:${c.status}`, kind: 'service', at: now, service: c, text: '' })), ...ai.filter((a) => a.resetsAt > now).map((a): Need => ({ key: `ai:${a.who}`, kind: 'ai', at: now, ai: a, text: '' }))]
  return [...top, ...out.sort((a, b) => b.at - a.at)]
}

// The replies needsOf looks for among all the messages: the questions, and what stopped with nothing that went well after
// it from the same agent there. It finds the same in these alone.
export const heldUp = eachList((list) => {
  const out: Message[] = []
  const well = new Set<string>()
  for (const m of [...list].reverse()) {
    if (m.author.kind !== 'agent' || !m.run) continue
    if (m.run.status === 'waiting_input' || (STOPPED.includes(m.run.status) && !well.has(m.author.id))) out.push(m)
    if (m.run.status === 'done' || m.run.status === 'working') well.add(m.author.id)
  }
  return out.reverse()
})

// The plain words for a reply that stopped. The technical reason stays behind "Ver".
export function stoppedWords(status: RunStatus | undefined): string {
  if (status === 'limit_reached') return L('ui.leve.leveData.itHitTheMonthlyLimitAndStopped')
  if (status === 'interrupted') return L('ui.leve.leveData.appClosedInTheMiddleOfThe')
  return L('ui.leve.leveData.somethingWentWrongAndItStopped')
}

// ---------- what was done ----------

export interface Done {
  id: string
  agentId: string
  conversationId: string
  at: number
  text: string // the reply's first line
  failed: boolean
  routine?: boolean // done on its own, for a routine, not asked by a person
  by?: string // the person whose message it answers
  routineId?: string // the routine whose run it answers
}

// The message a reply answers: the one its run names, else the last thing a person or a routine said
// there before it.
export function askOf(list: Message[], reply: Message): Message | undefined {
  const named = reply.run?.replyTo ? list.find((m) => m.id === reply.run!.replyTo) : undefined
  if (named && (named.author.kind === 'person' || named.author.kind === 'routine')) return named
  return list.findLast((m) => (m.author.kind === 'person' || m.author.kind === 'routine') && m.at <= reply.at && m.id !== reply.id)
}

// The first line of a reply, plain: no markdown marks, no link targets, cut to a sentence or so.
export function firstLine(text: string, max = 140): string {
  const line =
    text
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l && !/^```/.test(l)) ?? ''
  const plain = line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    // ids are for machines: "(id 1d37…)", a bare uuid
    .replace(/\s*\((?:id:?\s*)?[0-9a-f]{8}-[0-9a-f-]{27,}\)/gi, '')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain
}

const ENDED_OK: readonly RunStatus[] = ['done']

// The Tuca passes work on, and his replies about it aren't work. What he did himself is: a result he handed
// over as a card, a reminder he set, something he went to do himself (do_it_myself).
const HIMSELF = new Set(['Foi fazer ele mesmo', 'Went to do it himself'])
export const tucaDidIt = (run: Message['run']): boolean => !!run && !run.delegations?.length && (!!run.result || !!run.routineIds?.length || run.steps.some((s) => HIMSELF.has(s.label)))

// What the team finished, newest first, from the messages the app has, the Tuca's own work among it.
export function doneOf(messages: Record<string, Message[]>, agents: Pick<Agent, 'id' | 'kind' | 'specialty'>[], since: number): Done[] {
  // A colleague's study (src/core/specialty.ts) is no work done for anyone: its replies, in its thread, stay out.
  const key: Apart = { tuca: agents.filter((a) => a.kind === 'tuca').map((a) => a.id), studies: agents.flatMap((a) => (a.specialty?.threadId ? [a.specialty.threadId] : [])) }
  return doneIn(messages, JSON.stringify(key))
    .filter((d) => d.at >= since)
    .sort((a, b) => b.at - a.at)
}

interface Apart {
  tuca: string[]
  studies: string[]
}
// A reply's line, read once: the text of one that ended is long, and stays.
const lines = new WeakMap<Message, string>()
function lineOf(m: Message): string {
  let line = lines.get(m)
  if (line === undefined) lines.set(m, (line = firstLine(m.title ? `${m.title}` : m.text)))
  return line
}

const doneIn = eachList<Done>(
  (list, key) => {
    const apart = JSON.parse(key) as Apart
    const out: Done[] = []
    // Who asked: the message the reply says it answers, else the last person or routine that spoke in the
    // conversation before the reply.
    const byId = new Map(list.map((m) => [m.id, m]))
    let last: Message | undefined
    // Work that stopped for an ok or for an answer goes on in the agent's next reply: it is still whose it was,
    // not of whoever gave the ok or the answer (someone else, in a team).
    const waiting = new Map<string, { asker: Message['author'] | undefined; answeredBy?: string }>()
    for (const m of list) {
      if (m.author.kind === 'person' || m.author.kind === 'routine') last = m
      if (m.author.kind !== 'agent' || !m.run || (apart.tuca.includes(m.author.id) && !tucaDidIt(m.run))) continue
      const named = m.run.replyTo ? byId.get(m.run.replyTo) : undefined
      const from = named && (named.author.kind === 'person' || named.author.kind === 'routine') ? named.author : last?.author
      const held = waiting.get(m.author.id)
      // It goes on from an ok (a reply that answers no message) or from the answer of the person it asked.
      const goesOn = !!held && (!named || (from?.kind === 'person' && from.id === held.answeredBy))
      const asker = goesOn ? held.asker : from
      if (held) waiting.delete(m.author.id)
      if (m.run.approvalId || m.run.question) waiting.set(m.author.id, { asker, ...(m.run.answeredBy ? { answeredBy: m.run.answeredBy } : {}) })
      const at = m.run.endedAt ?? m.at
      const ok = ENDED_OK.includes(m.run.status)
      const failed = m.run.status === 'failed'
      if (!ok && !failed) continue
      if (ok && m.run.noNews) continue
      // It waits for something it left running: what it did is in the reply after that.
      if (ok && stillWaits(m.run)) continue
      // A reply that stopped to ask for an ok, or to ask a question, finished nothing: what was done is in the
      // reply after the decision or the answer.
      if (ok && (m.run.approvalId || m.run.question)) continue
      if (m.threadId && apart.studies.includes(m.threadId)) continue
      const text = lineOf(m)
      if (!text) continue
      out.push({ id: m.id, agentId: m.author.id, conversationId: m.conversationId, at, text, failed, ...(asker?.kind === 'routine' ? { routine: true, routineId: asker.id } : {}), ...(asker?.kind === 'person' ? { by: asker.id } : {}) })
    }
    return out
  },
  (a, b) => a.id === b.id && a.at === b.at && a.text === b.text && a.failed === b.failed && a.by === b.by && a.routineId === b.routineId
)

// The older rows that aren't among the messages. A reply the app holds was already judged by doneOf (one with no news, or
// one that only asked for an ok, is left out on purpose): the run list doesn't bring it back.
const ids = new WeakMap<Message[], Set<string>>()
export function notHere(older: Done[], messages: Record<string, Message[]>): Done[] {
  return older.filter((d) => {
    const list = messages[d.conversationId]
    if (!list) return true
    let here = ids.get(list)
    if (!here) ids.set(list, (here = new Set(list.map((m) => m.id))))
    return !here.has(d.id)
  })
}

// ---------- the numbers ----------

// How many things each agent finished on each day: day start → agent id → count.
export type DayCounts = Map<number, Map<string, number>>

export function countByDay(done: Pick<Done, 'agentId' | 'at' | 'failed'>[]): DayCounts {
  const out: DayCounts = new Map()
  for (const d of done) {
    if (d.failed) continue
    const day = dayStart(d.at)
    const per = out.get(day) ?? new Map<string, number>()
    per.set(d.agentId, (per.get(d.agentId) ?? 0) + 1)
    out.set(day, per)
  }
  return out
}

export const totalOf = (per: Map<string, number> | undefined): number => [...(per?.values() ?? [])].reduce((a, b) => a + b, 0)

// A big team in a small chart: everyone when they fit, else the `max` who did the most, most first (the
// team's order on a tie), and the rest apart, in the team's order, to show together.
export function mostActive<T>(agents: T[], rank: (a: T) => number, max: number): { top: T[]; rest: T[] } {
  if (agents.length <= max) return { top: agents, rest: [] }
  const top = agents
    .map((a, i) => ({ a, i, n: rank(a) }))
    .sort((x, y) => y.n - x.n || x.i - y.i)
    .slice(0, max)
    .map((x) => x.a)
  const keep = new Set(top)
  return { top, rest: agents.filter((a) => !keep.has(a)) }
}

// The agent who did the most that day (the first one on a tie, in the team's order).
export function leaderOf(per: Map<string, number> | undefined, order: string[]): string | undefined {
  let best: string | undefined
  let most = 0
  for (const id of order) {
    const n = per?.get(id) ?? 0
    if (n > most) (best = id), (most = n)
  }
  return best
}

// The last seven days, oldest first, ending today.
export function lastDays(now: number, n = 7): number[] {
  const today = dayStart(now)
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(today)
    d.setDate(d.getDate() - (n - 1 - i))
    return d.getTime()
  })
}

// The days of this month, as day starts.
export function monthDays(now: number): number[] {
  const d = new Date(now)
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  const days: number[] = []
  for (let x = new Date(first); x.getMonth() === first.getMonth(); x.setDate(x.getDate() + 1)) days.push(x.getTime())
  return days
}

// What a routine will still do today, at what time: for the day line.
export function laterToday(routines: Routine[], now: number): { routine: Routine; at: number }[] {
  const end = dayStart(now) + DAY
  const out: { routine: Routine; at: number }[] = []
  for (const r of routines) {
    if (!r.enabled || r.trigger) continue
    let after = now
    for (let i = 0; i < 6; i++) {
      const at = nextRun(r.schedule, after)
      if (!at || at >= end) break
      out.push({ routine: r, at })
      after = at + 60_000
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

// ---------- words ----------

export function greeting(now: number, name: string): string {
  const h = new Date(now).getHours()
  const first = name.trim().split(/\s+/)[0] ?? ''
  const hi = h < 12 ? L('ui.leve.leveData.goodMorning') : h < 18 ? L('ui.leve.leveData.goodAfternoon') : L('ui.leve.leveData.goodEvening')
  return first ? `${hi}, ${first}.` : `${hi}.`
}

export const longDate = (t: number): string => {
  const s = new Date(t).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1)
}

export const clock = (t: number): string => new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

export function ago(t: number, now: number): string {
  const min = Math.max(0, Math.round((now - t) / 60_000))
  if (min < 1) return L('ui.leve.leveData.now')
  if (min < 60) return L('ui.leve.leveData.minMinAgo', { min })
  if (dayStart(t) === dayStart(now)) return clock(t)
  if (daysSince(t, now) === 1) return L('ui.leve.leveData.yesterdayClock', { clock: clock(t) })
  return new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' })
}

// The shortest "when", for a narrow column (the sidebar's requests): "agora", "5 min", "3 h", "ontem",
// the weekday within a week ("seg"), then the date.
export function shortAgo(t: number, now: number): string {
  const min = Math.max(0, Math.round((now - t) / 60_000))
  if (min < 1) return L('ui.leve.leveData.now')
  if (min < 60) return `${min} min`
  if (dayStart(t) === dayStart(now)) return `${Math.floor(min / 60)} h`
  const days = daysSince(t, now)
  if (days === 1) return L('ui.leve.leveData.yesterday')
  if (days < 7) return new Date(t).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')
  return new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' })
}

// How long ago by the day, for what lasts days or weeks (where a browser is signed in): "hoje", "ontem",
// "há 6 dias", "há 3 semanas", and past two months the date ("em 03/09").
export function daysAgo(t: number, now: number): string {
  const days = Math.max(0, daysSince(t, now))
  if (days === 0) return L('ui.leve.leveData.today')
  if (days === 1) return L('ui.leve.leveData.yesterday')
  if (days < 14) return L('ui.leve.leveData.daysDaysAgo', { days })
  if (days < 60) return L('ui.leve.leveData.floorWeeksAgo', { floor: Math.floor(days / 7) })
  const date = new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' })
  return L('ui.leve.leveData.onDate', { date })
}

export function dayTitle(day: number, now: number): string {
  if (day === dayStart(now)) return L('ui.leve.leveData.today2')
  if (daysSince(day, now) === 1) return L('ui.leve.leveData.yesterday2')
  const s = new Date(day).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).replace('-feira', '') // "Segunda, 23 de novembro"
  return s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1)
}

export const things = (n: number): string => (n === 1 ? L('ui.leve.leveData.n1ThingDone') : L('ui.leve.leveData.nThingsDone', { n }))

// What an agent asks the person first and what it does alone, in plain lists, true to verdict()
// (the same as autonomyChoiceHint): a high-risk action asks at any level, and with the guard on,
// what goes out after reading something from outside asks too.
const capital = (t: string): string => t.charAt(0).toLocaleUpperCase(locale()) + t.slice(1)

// The two lists on a colleague's card, true to what the core does (verdict in src/shared/actions.ts): the level's
// defaults, with the rules set for a kind of action (the colleague's own, else the Tucano's) over them. A kind turned
// off is said apart (`never`).
const KIND_VERBS: [ActionKind, string, string][] = [
  ['send', 'enviar', 'sending'],
  ['publish', 'publicar', 'publishing'],
  ['pay', 'pagar', 'paying'],
  ['delete', 'apagar', 'deleting']
]
export function rulesOf(level: 'careful' | 'normal' | 'free', guard = true, rules: ActionRules = {}): { asks: string[]; alone: string[]; never: string[] } {
  const base = (k: ActionKind): 'ask' | 'auto' => (level === 'free' ? 'auto' : 'ask')
  const mode = (k: ActionKind): 'ask' | 'auto' | 'off' => rules[k] ?? base(k)
  const or = (words: string[], and: string): string => (words.length > 1 ? `${words.slice(0, -1).join(', ')} ${and} ${words.at(-1)}` : words[0] ?? '')
  const asking = KIND_VERBS.filter(([k]) => mode(k) === 'ask')
  const before = asking.length ? [L('ui.leve.leveData.beforeOr2', { or: or(asking.map(([, pt]) => pt), 'ou'), or2: or(asking.map(([, , en]) => en), 'or') })] : []
  const risky = (rules.browser ?? 'ask') === 'ask' ? [L('ui.leve.leveData.beforeARiskyClick')] : []
  const freed = KIND_VERBS.filter(([k]) => rules[k] === 'auto' && base(k) === 'ask')
  const own = freed.length ? [L('ui.leve.leveData.capital2WithoutAsking', { capital: capital(or(freed.map(([, pt]) => pt), 'e')), capital2: capital(or(freed.map(([, , en]) => en), 'and')) })] : []
  const off = KIND_VERBS.filter(([k]) => mode(k) === 'off')
  const never = off.length ? [L('ui.leve.leveData.neverOr2', { or: or(off.map(([, pt]) => pt), 'nem'), or2: or(off.map(([, , en]) => en), 'nor') })] : []
  if (level === 'careful')
    return { asks: [L('ui.leve.leveData.beforeWritingInAnyService'), ...before, ...risky], alone: [L('ui.leve.leveData.readingAndSearching'), ...own], never }
  if (level === 'normal') return { asks: [...before, ...risky], alone: [L('ui.leve.leveData.readingSearchingAndOrganizing'), ...own], never }
  return {
    asks: [
      ...before,
      ...(rules.browser === 'ask' ? risky : []),
      L('ui.leve.leveData.whatYouMarkedAsHighRisk'),
      ...(guard ? [L('ui.leve.leveData.afterReadingSomethingFrom')] : [])
    ],
    alone: [L('ui.leve.leveData.everythingElseWithoutAsking')],
    never
  }
}

// The three counts under each of the numbers, between `from` and `to`: what the team did that the
// person asked, what it did alone (routines), and how many times it needed the person (an approval
// or a question).
export function tallyOf(done: Pick<Done, 'at' | 'failed' | 'routine'>[], approvals: Pick<Approval, 'createdAt'>[], messages: Record<string, Message[]>, from: number, to: number): { asked: number; alone: number; needed: number } {
  const inside = (t: number): boolean => t >= from && t < to
  const ok = done.filter((d) => !d.failed && inside(d.at))
  let questions = 0
  for (const list of Object.values(messages)) for (const m of list) if (m.author.kind === 'agent' && m.run?.question && inside(m.at)) questions++
  return { asked: ok.filter((d) => !d.routine).length, alone: ok.filter((d) => d.routine).length, needed: approvals.filter((a) => inside(a.createdAt)).length + questions }
}

// A service's action named in Portuguese, from its tool's English name ("delete_task" → "Apagar a
// tarefa"): Leve shows what someone wants to do, not the tool. Undefined when the words aren't known
// (or the app is in English, where the tool's own words already read).
const VERBS: Record<string, string> = {
  delete: 'Apagar', remove: 'Apagar', trash: 'Apagar', destroy: 'Apagar',
  create: 'Criar', add: 'Criar', new: 'Criar', insert: 'Criar',
  update: 'Mudar', edit: 'Mudar', modify: 'Mudar', patch: 'Mudar', set: 'Mudar', rename: 'Renomear',
  send: 'Enviar', reply: 'Responder', forward: 'Encaminhar', post: 'Publicar', publish: 'Publicar', share: 'Compartilhar',
  move: 'Mover', archive: 'Arquivar', cancel: 'Cancelar', schedule: 'Agendar', book: 'Reservar',
  pay: 'Pagar', buy: 'Comprar', purchase: 'Comprar', order: 'Pedir', transfer: 'Transferir', refund: 'Devolver',
  upload: 'Subir', write: 'Escrever', complete: 'Concluir', close: 'Fechar', assign: 'Atribuir', invite: 'Convidar', merge: 'Juntar'
}
// The thing, with its article.
const THINGS: Record<string, string> = {
  task: 'a tarefa', tasks: 'as tarefas', todo: 'a tarefa', issue: 'a tarefa', ticket: 'o chamado',
  email: 'o e-mail', emails: 'os e-mails', mail: 'o e-mail', message: 'a mensagem', messages: 'as mensagens', draft: 'o rascunho', thread: 'a conversa',
  event: 'o evento', events: 'os eventos', meeting: 'a reunião', calendar: 'a agenda',
  file: 'o arquivo', files: 'os arquivos', folder: 'a pasta', document: 'o documento', doc: 'o documento', page: 'a página', sheet: 'a planilha', spreadsheet: 'a planilha', row: 'a linha', rows: 'as linhas',
  comment: 'o comentário', contact: 'o contato', label: 'a etiqueta', note: 'a nota', record: 'o registro', item: 'o item', list: 'a lista', project: 'o projeto', post: 'a publicação',
  payment: 'o pagamento', invoice: 'a fatura', bill: 'a conta', order: 'o pedido', subscription: 'a assinatura', customer: 'o cliente', user: 'a pessoa', member: 'a pessoa'
}
export function plainTool(name: string, lang: string): string | undefined {
  if (lang !== 'pt') return undefined
  const words = name
    .replace(/^mcp__[^_]+__/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_\-.]+/)
    .map((w) => w.toLowerCase())
    .filter(Boolean)
  const verb = words.map((w) => ownValue(VERBS, w)).find(Boolean)
  if (!verb) return undefined
  const at = words.findIndex((w) => ownValue(VERBS, w))
  // English puts the thing last ("email draft" is a draft): the last one after the verb, else before it.
  const thing = [...words.slice(at + 1)].reverse().map((w) => ownValue(THINGS, w)).find(Boolean) ?? words.slice(0, at).map((w) => ownValue(THINGS, w)).find(Boolean)
  return thing ? `${verb} ${thing}` : verb
}

// A wiki page in sections, for Leve's reading view (leve/WikiPage.tsx).
export type Block = { kind: 'row'; label: string; value: string } | { kind: 'text'; text: string }
export interface Section {
  title?: string
  blocks: Block[]
}

// "- **Telefone:** (13) 9…", "Telefone: …" → a row; anything else stays Markdown, a paragraph at a time.
const ROW = /^(?:[-*]\s+)?\*\*([^*:]{1,40}):?\*\*:?\s+(.+)$|^(?:[-*]\s+)?([A-ZÁÉÍÓÚÂÊÔÃÕÇ][^:]{0,30}):\s+(.+)$/
export function sectionsOf(body: string): Section[] {
  const out: Section[] = [{ blocks: [] }]
  let text: string[] = []
  const flush = (): void => {
    if (text.join('').trim()) out.at(-1)!.blocks.push({ kind: 'text', text: text.join('\n').trim() })
    text = []
  }
  for (const line of body.split('\n')) {
    const h = /^#{1,3}\s+(.+)$/.exec(line)
    if (h) {
      flush()
      out.push({ title: h[1]!.trim(), blocks: [] })
      continue
    }
    const r = ROW.exec(line.trim())
    if (r) {
      flush()
      out.at(-1)!.blocks.push({ kind: 'row', label: (r[1] ?? r[3])!.trim(), value: (r[2] ?? r[4])!.trim() })
      continue
    }
    text.push(line)
  }
  flush()
  return out.filter((s) => s.title || s.blocks.length)
}

