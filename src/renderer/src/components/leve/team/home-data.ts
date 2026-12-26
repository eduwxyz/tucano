// Início with a team, worked out without React so it can be tested: whose request something is, what of mine
// waits on someone else, who asked today, who I answer for, who called me in a group, and the words for them.
// Only what this person's Tucano holds: a conversation they don't read isn't counted, because it never comes here.
import { L, locale } from '../../../../../shared/lang'
import { approvalKinds } from '../../../../../shared/actions'
import { covers } from '../../../../../shared/access'
import type { Agent, Approval, Conversation, Message, Person, Routine } from '../../../../../shared/types'
import { ago, askOf, clock, DAY, dayStart, eachList, type Call, type Done } from '../leve-data'
import { handleOf, talksOf } from './talk-data'

type Named = (id: string) => string

// Someone else's id, or nothing when it is mine (or no one's).
export const otherThan = (id: string | undefined, you: string): string | undefined => (id && id !== you ? id : undefined)

// Paying is never left to whoever asked: it waits for whoever looks after the colleague.
export const isPaying = (a: Pick<Approval, 'connectorId' | 'tool' | 'args'>): boolean => approvalKinds(a).includes('pay')

// Who looks after a colleague: the person it belongs to, or whoever owns the Tucano for one from before.
export function keeperOf(s: { agents: Pick<Agent, 'id' | 'owner'>[]; people: Person[] }, agentId: string): Person | undefined {
  const owner = s.agents.find((a) => a.id === agentId)?.owner
  return s.people.find((p) => p.id === owner) ?? s.people.find((p) => p.role === 'owner')
}

// ---------- what waits on someone else ----------

// What I asked for that someone else has to allow, the newest first.
export function waitingOn(approvals: Approval[], you: string, mine: (a: Approval) => boolean): Approval[] {
  return approvals.filter((a) => a.state === 'pending' && a.requestedBy === you && !mine(a)).sort((a, b) => b.createdAt - a.createdAt)
}

// What I asked for that someone else decided since `since` (today): what they said shows where it was waiting.
export function decidedForMe(approvals: Approval[], you: string, since: number): Approval[] {
  return approvals
    .filter((a) => (a.state === 'approved' || a.state === 'refused') && a.requestedBy === you && !!a.decidedBy && a.decidedBy !== you && (a.decidedAt ?? 0) >= since)
    .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0))
}

// Why an approval is mine to decide. Looking after the colleague comes first, then answering for whoever
// does, then looking after the Tucano; last, a kind of action the colleague leaves to whoever asked.
// (Answering for someone counts only for a colleague that is theirs by name, as the core has it.)
export type Why = { why: 'keeper' } | { why: 'cover'; of: Person } | { why: 'admin' } | { why: 'asker' }
export function whyMine(s: { agents: Pick<Agent, 'id' | 'owner'>[]; people: Person[]; you: string }, a: Pick<Approval, 'agentId' | 'requestedBy'>, now = Date.now()): Why | undefined {
  const me = s.people.find((p) => p.id === s.you)
  const owner = s.agents.find((x) => x.id === a.agentId)?.owner
  const own = s.people.find((p) => p.id === owner)
  if (!me || keeperOf(s, a.agentId)?.id === s.you) return { why: 'keeper' }
  if (own && covers(own, me, now)) return { why: 'cover', of: own }
  if (me.role === 'owner' || me.role === 'admin') return { why: 'admin' }
  return a.requestedBy === s.you ? { why: 'asker' } : undefined
}

// ---------- who asked ----------

// What a finished piece of work was for, as the line under it says: "pedido de Júlia", "rotina do grupo Financeiro".
export function forLine(d: Pick<Done, 'by' | 'routineId' | 'routine'>, s: { you: string; routines: Pick<Routine, 'id' | 'scope' | 'owner' | 'conversationId'>[]; conversations: Pick<Conversation, 'id' | 'name' | 'label' | 'kind'>[] }, name: Named): string | undefined {
  if (d.routineId || d.routine) {
    const r = s.routines.find((x) => x.id === d.routineId)
    const group = r?.scope === 'channel' ? s.conversations.find((c) => c.id === r.conversationId && c.kind === 'channel') : undefined
    if (group) return L('ui.leve.team.homeData.routineOfTheGroupLabel', { label: group.label || group.name })
    if (r?.owner === s.you) return L('ui.leve.team.homeData.yourRoutine')
    return r?.owner ? L('ui.leve.team.homeData.nameSRoutine', { name: name(r.owner) }) : L('ui.leve.team.homeData.routine')
  }
  if (!d.by) return undefined
  return d.by === s.you ? L('ui.leve.team.homeData.yourRequest') : L('ui.leve.team.homeData.nameSRequest', { name: name(d.by) })
}

// Whether a finished piece of work was for me: I asked, or it is a routine of mine or one I asked to hear of.
export function doneForMe(d: Pick<Done, 'by' | 'routineId'>, you: string, routines: Pick<Routine, 'id' | 'scope' | 'owner' | 'watchers'>[]): boolean {
  if (d.by) return d.by === you
  const r = d.routineId ? routines.find((x) => x.id === d.routineId) : undefined
  return !!r && (r.scope === 'channel' ? !!r.watchers?.includes(you) : r.owner === you)
}

// Who asked a colleague for something today, and how many times: each message of a person that a colleague
// (or the Tuca) took up counts once, however many answered it. Whoever asked the most first.
export function askedToday(messages: Record<string, Message[]>, now: number): { id: string; count: number }[] {
  const asks = new Map<string, Set<string>>()
  for (const { by, ask } of asksFrom(messages, String(dayStart(now)))) asks.set(by, (asks.get(by) ?? new Set<string>()).add(ask))
  return [...asks].map(([id, set]) => ({ id, count: set.size })).sort((a, b) => b.count - a.count)
}
// Each reply since `from` to something a person asked since then: who asked, and with which message.
const asksFrom = eachList<{ by: string; ask: string }>(
  (list, key) => {
    const from = Number(key)
    return list.flatMap((m) => {
      if (m.author.kind !== 'agent' || !m.run || m.at < from) return []
      const ask = askOf(list, m)
      return ask && ask.author.kind === 'person' && ask.at >= from ? [{ by: ask.author.id, ask: ask.id }] : []
    })
  },
  (a, b) => a.by === b.by && a.ask === b.ask
)

// ---------- who I answer for ----------

// The people who left their questions and their oks with me, until when: the one that ends first, first.
export function coveringFor(people: Person[], you: string, now: number): Person[] {
  const me = people.find((p) => p.id === you)
  return people.filter((p) => p.id !== you && covers(p, me, now)).sort((a, b) => (a.delegateUntil ?? 0) - (b.delegateUntil ?? 0))
}

// ---------- who called me ----------

const fold = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// The groups where someone called me (@name) in what I haven't read: the newest call of each, with what they wrote. A
// group is read again only when it changed, or what I haven't read of it, and the same message is the same call.
const heard = new WeakMap<Message[], { key: string; m: Message | undefined }>()
const made = new WeakMap<Message, Call>()
export function callsOf(s: { conversations: Conversation[]; messages: Record<string, Message[]>; people: Person[]; you: string }): Call[] {
  const mine = handleOf(s.people, s.you)
  if (!mine) return []
  const calls = new RegExp(`(^|[^\\w@])@${mine}\\b`, 'i')
  const out: Call[] = []
  for (const c of talksOf(s).groups) {
    const list = s.messages[c.id]
    if (!c.unread || !list) continue
    const key = `${c.unread} ${mine} ${s.you}`
    let had = heard.get(list)
    if (had?.key !== key) {
      const fresh = list.filter((m) => m.author.kind === 'person' && m.author.id !== s.you).slice(-c.unread)
      heard.set(list, (had = { key, m: fresh.findLast((x) => calls.test(fold(x.text))) }))
    }
    const { m } = had
    if (!m || m.author.kind !== 'person') continue
    let call = made.get(m)
    if (!call) made.set(m, (call = { conversationId: c.id, by: m.author.id, messageId: m.id, text: m.text, at: m.at }))
    out.push(call)
  }
  return out
}

// ---------- words ----------

// "4/12" (pt) or "12/4" (en): a day, short.
const shortDate = (t: number): string => {
  const d = new Date(t)
  return L('ui.leve.team.homeData.getmonthGetdate', { getDate: d.getDate(), getMonth: d.getMonth() + 1 })
}

// "há 20 min", and past the hour "desde 13:10": how long something has been with someone.
export function sinceWords(t: number, now: number): string {
  return now - t < 60 * 60_000 ? ago(t, now) : L('ui.leve.team.homeData.sinceAgo', { ago: ago(t, now) })
}

// "hoje às 13:02", "ontem às 9:40", "em 27/11 às 13:02": when someone said something.
export function whenWords(t: number, now: number): string {
  const day = dayStart(t)
  if (day === dayStart(now)) return L('ui.leve.team.homeData.todayAtClock', { clock: clock(t) })
  if (day === dayStart(now) - DAY) return L('ui.leve.team.homeData.yesterdayAtClock', { clock: clock(t) })
  if (day === dayStart(now) + DAY) return L('ui.leve.team.homeData.tomorrowAtClock', { clock: clock(t) })
  return L('ui.leve.team.homeData.onShortdateAtClock', { shortDate: shortDate(t), clock: clock(t) })
}

// "sexta, 4/12": the day something lasts until.
export function untilWords(t: number, now: number): string {
  if (dayStart(t) === dayStart(now)) return L('ui.leve.team.homeData.todayClock', { clock: clock(t) })
  if (dayStart(t) === dayStart(now) + DAY) return L('ui.leve.team.homeData.tomorrow')
  const weekday = new Date(t).toLocaleDateString(locale(), { weekday: 'long' }).replace('-feira', '')
  return `${weekday}, ${shortDate(t)}`
}

export const requestsWords = (n: number): string => (n === 1 ? L('ui.leve.team.homeData.n1Request') : L('ui.leve.team.homeData.nRequests', { n }))
