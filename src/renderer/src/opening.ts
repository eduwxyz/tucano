// The window opens on a first part (src/core/opening.ts), and the rest comes while it's already in use: what is still
// on its way, what comes next, and how a part joins what's here. The store asks for the parts; nothing here talks to
// the core.
//
// What's here always wins over a part: the events keep it current, and a part can only be as new or older. A part only
// adds, and only to the conversations this opening had.
import type { OpeningPart, Params, Snapshot } from '../../shared/rpc'
import type { Approval, Message } from '../../shared/types'
import type { State } from './store'

export interface Coming {
  asOf: number // when the opening was made (Snapshot.rest): the parts are as of then, and what was said since came by itself
  conversations: ReadonlyMap<string, string> // the ones not all here yet, with from where they go on ('': nothing of it came)
  opened: ReadonlySet<string> // every conversation the opening had, less the ones gone since
  gone: ReadonlySet<string> // messages deleted since, for a part that was already on its way
  approvals: boolean // the ones already decided
  runs: boolean // the routines' runs from before each conversation's page
}

type Ask = NonNullable<Params<'openingPart'>>
const IN_ONE = 8 // conversations asked for in one part: it brings as many as fit
export const USUAL = 80 // messages asked for in one part

// How many for the next part, from how long this one took (ms). Fewer on a slow line, where whatever the person asks waits
// behind the parts on their way. More when they come at once: many small ones would cost more than they bring, most of
// all from a server that is fast but far.
export const nextSize = (size: number, took: number): number => (took > 1200 ? Math.max(40, size / 2) : took < 300 ? Math.min(320, size * 2) : size)

export function comingAfter({ rest, conversations }: Pick<Snapshot, 'rest' | 'conversations'>): Coming | null {
  if (!rest) return null
  const from = new Map(conversations.map((c) => [c.id, '']))
  if (rest.opened) from.delete(rest.opened)
  if (rest.stopped) from.set(rest.stopped.id, rest.stopped.from)
  return { asOf: rest.asOf, conversations: from, opened: new Set(conversations.map((c) => c.id)), gone: new Set(), approvals: true, runs: true }
}

const unlessOver = (c: Coming): Coming | null => (c.conversations.size || c.approvals || c.runs ? c : null)

// What to ask for next: the conversation on screen, then the unread ones (the bell reads them), then the latest talked in.
export function nextPart(s: Pick<State, 'coming' | 'conversations' | 'view'>, onTheWay: ReadonlySet<string>): Omit<Ask, 'asOf'> | undefined {
  const waits = s.conversations.filter((c) => s.coming?.conversations.has(c.id) && !onTheWay.has(c.id))
  if (!waits.length) return undefined
  const rank = (c: State['conversations'][number]): number => (s.view?.kind === 'conversation' && s.view.id === c.id ? 0 : c.unread ? 1 : 2)
  const [first, ...others] = waits.sort((a, b) => rank(a) - rank(b) || (b.lastAt ?? 0) - (a.lastAt ?? 0)).map((c) => c.id) as [string, ...string[]]
  const from = s.coming!.conversations.get(first)
  return { conversationIds: [first, ...others.filter((id) => !s.coming!.conversations.get(id)).slice(0, IN_ONE - 1)], ...(from ? { from } : {}) }
}

// `asked`: what this part answers.
export function withPart(s: State, part: OpeningPart, asked: Pick<Ask, 'conversationIds' | 'list' | 'from'>): State {
  const { coming } = s
  if (!coming) return s
  const more = new Map<string, Message[]>()
  for (const m of part.messages) if (coming.opened.has(m.conversationId) && !coming.gone.has(m.id)) more.set(m.conversationId, [...(more.get(m.conversationId) ?? []), m])
  const messages = { ...s.messages }
  for (const [id, list] of more) messages[id] = withEarlier(messages[id], list)
  const conversations = new Map(coming.conversations)
  const history = { ...s.history }
  const further = { ...s.further }
  for (const id of [...part.done, ...(part.stopped ? [part.stopped.id] : [])]) {
    const from = id === asked.conversationIds?.[0] ? (asked.from ?? '') : ''
    if (conversations.get(id) !== from) continue // gone, or this stretch of it came already
    if (part.done.includes(id)) conversations.delete(id)
    else conversations.set(id, part.stopped!.from)
    const until = part.since[id] ?? 0 // from when it's whole now (0: all of it)
    // On screen, what is shown stays as it is until the scroll gets there (loadOlder).
    if (from && history[id] && s.view?.kind === 'conversation' && s.view.id === id) further[id] = until
    else {
      delete further[id]
      if (until) history[id] = until
      else delete history[id]
    }
  }
  const over = !!asked.list && !part.stopped
  return {
    ...s,
    messages,
    history,
    further,
    approvals: withSettled(s.approvals, part.approvals),
    coming: unlessOver({ ...coming, conversations, ...(over ? { [asked.list!]: false } : {}) })
  }
}

// All of it in one piece, for a window whose parts the core can't give: what is still on its way comes from it.
export function withWhole(s: State, { messages, approvals, since = {} }: Pick<Snapshot, 'messages' | 'approvals' | 'since'>): State {
  const none = { messages: [], approvals: [], since, done: [] }
  const lists = withPart(withPart(s, { ...none, messages, approvals }, { list: 'approvals' }), none, { list: 'runs' })
  return [...(s.coming?.conversations ?? [])].reduce((now, [id, from]) => withPart(now, { ...none, done: [id] }, { conversationIds: [id], from }), lists)
}

// What is here stays as it is, in its order. Of two said in one millisecond, as a routine's request and its reply often are,
// the one a part brings goes first, unless the part itself has them the other way around.
function withEarlier(here: Message[] = [], more: Message[]): Message[] {
  const have = new Set(here.map((m) => m.id))
  const fresh = more.filter((m) => !have.has(m.id))
  if (!fresh.length) return here
  const place = new Map(more.map((m, i) => [m.id, i]))
  const all: Message[] = []
  let i = 0
  for (const m of fresh) {
    for (let h; (h = here[i]) && (h.at < m.at || (h.at === m.at && (place.get(h.id) ?? Infinity) < place.get(m.id)!)); i++) all.push(h)
    all.push(m)
  }
  return [...all, ...here.slice(i)]
}

function withSettled(here: Approval[], more: Approval[]): Approval[] {
  if (!more.length) return here
  const have = new Set(here.map((a) => a.id))
  const fresh = more.filter((a) => !have.has(a.id))
  return fresh.length ? [...fresh, ...here].sort((a, b) => a.createdAt - b.createdAt) : here
}

// What came since and wasn't shown yet, now that the scroll is there.
export function showFurther(s: State, id: string): State {
  const { [id]: until, ...further } = s.further
  const { [id]: _was, ...history } = s.history
  return { ...s, further, history: until ? { ...history, [id]: until } : history }
}

// Something was deleted, or left this person's sight, with parts still on their way: they don't bring it back.
export const withoutMessages = (c: Coming | null, ids: string[]): Coming | null => c && { ...c, gone: new Set([...c.gone, ...ids]) }
export function withoutConversation(c: Coming | null, id: string): Coming | null {
  if (!c) return c
  const conversations = new Map(c.conversations)
  conversations.delete(id)
  return unlessOver({ ...c, conversations, opened: new Set([...c.opened].filter((x) => x !== id)) })
}
