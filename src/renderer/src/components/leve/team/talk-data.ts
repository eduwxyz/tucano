// Conversas, in Leve with a team: what the list shows of each conversation between people (a group, or two
// people), worked out from what the store already holds. Pure, no React.
import { L } from '../../../../../shared/lang'
import type { Agent, Conversation, Message, Person } from '../../../../../shared/types'
import { seesChannel } from '../../../../../shared/access'

type S = { conversations: Conversation[]; messages: Record<string, Message[]>; people: Person[]; you: string; agents: Agent[] }

const fold = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// When something was last said there: what the core told, or a newer message that came since.
export function lastAt(s: Pick<S, 'messages'>, c: Conversation): number {
  const loaded = (s.messages[c.id] ?? []).at(-1)?.at ?? 0
  return Math.max(loaded, c.lastAt ?? 0, c.createdAt ?? 0)
}

// The conversations between people this person reads: the two-people ones, the groups, and the groups set aside.
// The one last talked in first.
export function talksOf(s: Pick<S, 'conversations' | 'messages'>): { pairs: Conversation[]; groups: Conversation[]; saved: Conversation[] } {
  const all = s.conversations.filter((c) => c.kind === 'channel').sort((a, b) => lastAt(s, b) - lastAt(s, a))
  return { pairs: all.filter((c) => c.pair), groups: all.filter((c) => !c.pair && !c.archived), saved: all.filter((c) => !c.pair && c.archived) }
}

// How many messages wait on me in Conversas (the sidebar's count).
export const talksUnread = (s: Pick<S, 'conversations'>): number => s.conversations.filter((c) => c.kind === 'channel' && !c.archived).reduce((n, c) => n + (c.unread ?? 0), 0)

// The last thing said there, outside the replies to a message: who said it and its first line.
export function lastLine(s: Pick<S, 'messages'>, c: Conversation): Message | undefined {
  return (s.messages[c.id] ?? []).findLast((m) => !m.threadId && (m.author.kind === 'person' || m.author.kind === 'agent') && m.text.trim() && m.run?.status !== 'working')
}

// "@bia", or "@biasouza" when another Bia is here: how a person is called (the same rule the core uses).
export function handleOf(people: Pick<Person, 'id' | 'name'>[], id: string): string | undefined {
  const words = people.map((p) => fold(p.name).split(/\s+/).map((w) => w.replace(/[^a-z0-9_-]/g, '')).filter(Boolean))
  const i = people.findIndex((p) => p.id === id)
  if (i < 0) return undefined
  const first = words[i]![0] ?? ''
  const shared = words.filter((w) => w[0] === first).length > 1
  return (shared ? words[i]!.join('') : first) || undefined
}

// Who called me there, among what I haven't read yet: the newest of them.
export function calledMe(s: Pick<S, 'messages' | 'people' | 'you'>, c: Conversation): string | undefined {
  const mine = handleOf(s.people, s.you)
  if (!mine || !c.unread) return undefined
  const fresh = (s.messages[c.id] ?? []).filter((m) => m.author.kind === 'person' && m.author.id !== s.you).slice(-c.unread)
  const calls = new RegExp(`(^|[^\\w@])@${mine}\\b`, 'i')
  const by = fresh.findLast((m) => calls.test(fold(m.text)))
  return by?.author.kind === 'person' ? by.author.id : undefined
}

// "4 pessoas e 3 colegas", "toda a empresa e 2 colegas".
export function groupCount(c: Pick<Conversation, 'people' | 'members'>): string {
  const who = c.people ? (c.people.length === 1 ? L('1 pessoa', '1 person') : L(`${c.people.length} pessoas`, `${c.people.length} people`)) : L('toda a empresa', 'the whole company')
  const n = c.members.length
  if (!n) return who
  return L(`${who} e ${n} ${n === 1 ? 'colega' : 'colegas'}`, `${who} and ${n} ${n === 1 ? 'colleague' : 'colleagues'}`)
}

// The people whose faces a group shows: its own, or the first of everyone when it is the whole company's.
// An open group is read by everyone who may see it: someone restricted to other groups isn't there (as far as
// this person can tell: who sees what is known only to whoever looks after the Tucano).
export function groupPeople(c: Pick<Conversation, 'id' | 'people'>, people: Pick<Person, 'id' | 'role' | 'access'>[], max = Infinity): string[] {
  return (c.people ? c.people.map((p) => p.id) : people.filter((p) => seesChannel(p, c.id)).map((p) => p.id)).slice(0, max)
}

// A group's own colour, for its tile: its first colleague's, or one of a few by its id.
const TINTS = ['#c84e12', '#2a7bd1', '#0f8a86', '#d98a00', '#7a5af5', '#d9488b']
export function groupTint(c: Pick<Conversation, 'id'>): string {
  let n = 0
  for (const ch of c.id) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  return TINTS[n % TINTS.length]!
}

// Whoever has been in a closed group the longest, me aside: who comes picked to look after it next.
export function longestIn(c: Pick<Conversation, 'people'>, me: string): string | undefined {
  return c.people?.find((p) => p.id !== me)?.id
}
