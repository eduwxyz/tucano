// Following a conversation without an @ (team mode). With more than one person here, a group's agent
// acts only when called by name; but "make the title bolder", written right after "@Nina make the
// covers", is for Nina. These pure rules find, without asking any model, whether a message with no @
// could be a continuation, and with which agent. Only when they find one is a classifier asked
// (src/core/continuation.ts), so what people say to each other never leaves the group. Shared by the
// core and the composer, which shows the person who would hear it before they send.
import { MENTION } from './mention-text'
import { CODE_SPANS, saidAt, type Agent, type Conversation, type Message, type Person } from './types'

// 'question': the agent is waiting for an answer in this thread. 'thread': an agent answered here lately.
// 'recent': outside threads, within FOLLOW_RECENT_MS of this person's last call of an agent, with no one else in between.
export type FollowKind = 'question' | 'thread' | 'recent'
export interface FollowCandidate {
  agentId: string
  kind: FollowKind
}

export const FOLLOW_THREAD_MS = 60 * 60_000
export const FOLLOW_RECENT_MS = 10 * 60_000

export interface FollowInput {
  conv: { kind: Conversation['kind']; pair?: unknown }
  several: boolean // more than one person in the Tucano now
  threadId?: string // root id of the thread being written in; undefined = outside threads
  writerId: string
  text: string
  messages: readonly Message[] // this conversation's recent messages, any order; the function filters/sorts
  people: readonly Pick<Person, 'id' | 'name'>[]
  agents: readonly Pick<Agent, 'id' | 'handle' | 'name'>[] // agents the writer may call here
  canAnswer?: (question: Message) => boolean // default: () => true
  now: number
}

// Accents and case aside, the way names and handles are compared everywhere.
export const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const plainWords = (s: string): string[] => fold(s).split(/\s+/).filter(Boolean)

// Whether the text has an @handle-looking token (code spans are quoted content, not a call).
export function hasMention(text: string): boolean {
  return !text.replace(CODE_SPANS, ' ').matchAll(MENTION).next().done
}

// A person spoken to at the very start: "Alan, olha isso", "Bruno: e aí", "Ana?". Their first name or
// their whole name, then a comma, colon, question or exclamation mark. The longest name wins.
export function addressedPerson(text: string, people: readonly Pick<Person, 'id' | 'name'>[]): Pick<Person, 'id' | 'name'> | undefined {
  const start = fold(text.trim()).replace(/\s+/g, ' ')
  let best: { p: Pick<Person, 'id' | 'name'>; len: number } | undefined
  for (const p of people) {
    const words = plainWords(p.name).map((w) => w.replace(/[^\p{L}\p{N}_-]/gu, '')).filter(Boolean)
    for (const name of new Set([words.join(' '), words[0] ?? ''])) {
      if (!name || !start.startsWith(name)) continue
      if (!/^\s?[,:?!]/.test(start.slice(name.length))) continue
      if (!best || name.length > best.len) best = { p, len: name.length }
    }
  }
  return best?.p
}

// The first agent of `agents` that the text calls with @handle.
function calledAgent(text: string, agents: FollowInput['agents']): string | undefined {
  for (const m of text.replace(CODE_SPANS, ' ').matchAll(MENTION)) {
    const a = agents.find((x) => x.handle.toLowerCase() === m[2]!.toLowerCase())
    if (a) return a.id
  }
  return undefined
}

export function followCandidate(i: FollowInput): FollowCandidate | undefined {
  if (i.conv.kind !== 'channel' || i.conv.pair || !i.several) return undefined
  if (hasMention(i.text) || addressedPerson(i.text, i.people)) return undefined
  const mine = new Set(i.agents.map((a) => a.id))
  const sorted = [...i.messages].sort((a, b) => a.at - b.at)
  const isMine = (m: Message): m is Message & { author: { kind: 'agent'; id: string } } => m.author.kind === 'agent' && mine.has(m.author.id)
  if (i.threadId) {
    const inThread = sorted.filter((m) => m.threadId === i.threadId || m.id === i.threadId).reverse()
    const waiting = inThread.filter(isMine).find((m) => m.run?.status === 'waiting_input' && (i.canAnswer?.(m) ?? true))
    if (waiting) return { agentId: waiting.author.id, kind: 'question' }
    const last = inThread.find(isMine)
    if (last && i.now - saidAt(last) < FOLLOW_THREAD_MS) return { agentId: last.author.id, kind: 'thread' }
    return undefined
  }
  // Outside threads: the writer's newest message that called an agent with @. Later messages of their own
  // with no @ (a second follow-up) still go on with it; only someone else's message in between ends it.
  const outside = sorted.filter((m): m is Message & { author: { kind: 'person'; id: string } } => !m.threadId && m.author.kind === 'person')
  const call = outside.findLast((m) => m.author.id === i.writerId && calledAgent(m.text, i.agents) !== undefined)
  if (!call || i.now - call.at >= FOLLOW_RECENT_MS) return undefined
  const agentId = calledAgent(call.text, i.agents)!
  if (outside.some((m) => m.at > call.at && m.author.id !== i.writerId)) return undefined
  return { agentId, kind: 'recent' }
}
