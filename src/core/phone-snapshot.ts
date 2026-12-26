// The snapshot as a phone app gets it: the same rows as the window's, without what the installed apps
// never read. They can't be changed, so what goes out here was checked against their own sources
// (test/phone-snapshot.test.ts reads it with the Android app's decoder and against the iPhone's fields).
import type { Snapshot } from '../shared/rpc'
import type { Approval, Message, Step } from '../shared/types'

export type PhoneApp = 'ios' | 'android'
export const isPhoneApp = (v: unknown): v is PhoneApp => v === 'ios' || v === 'android'

// Of a finished reply's step the apps read the label, how it went, its detail and its time; its id only tells
// the rows of one reply apart, so its place will do. The rest of it (what it sent, its tool, the long id) was
// over a third of the snapshot, and the apps never ask for it again (they don't call runSteps).
const phoneStep = ({ label, status, detail, ms }: Step, i: number): Step => ({ id: String(i), label, status, detail, ms })

// A reply still working goes whole, as in briefSteps: its live line reads the step it is on.
export const phoneSteps = (m: Message): Message => (m.run?.brief ? { ...m, run: { ...m.run, steps: m.run.steps.map(phoneStep) } } : m)

// The Android app ends a line once its text passes this (STREAM_LIMIT in mobile/android/src/core/Http.ts) and
// opens another. A longer snapshot never gets there: the app asks for it again and again, and never opens.
export const ANDROID_LINE = 8 * 1024 * 1024
// What a snapshot may take of it: the events that follow, and older messages asked for, come down the same line.
export const ANDROID_ROOM = (ANDROID_LINE * 3) / 4
// The app offers "Show earlier" only in a conversation showing this many messages (Chat.tsx): with fewer here,
// the ones before them could never be read.
export const ANDROID_PAGE = 50
const DECIDED = 50 // how many of the approvals already decided a snapshot cut to fit keeps

const chars = (v: unknown): number => JSON.stringify(v).length

export function phoneSnapshot(whole: Snapshot, phone: PhoneApp): Snapshot {
  const { storeCatalog: _store, miniApps: _apps, ...read } = whole
  const snap: Snapshot = { ...read, messages: whole.messages.map(phoneSteps) }
  if (phone !== 'android') return snap
  const long = chars(snap)
  // An app that opened with all of it before keeps all of it.
  if (long <= ANDROID_ROOM || (long <= ANDROID_LINE && chars(whole) <= ANDROID_LINE)) return snap
  const cut = latest(snap)
  // Still too long: the steps of older replies go too. Their text stays, which is what a phone is for.
  for (let keep = 32; chars(cut) > ANDROID_ROOM; keep = Math.floor(keep / 2)) {
    cut.messages = withoutOldSteps(cut.messages, keep)
    if (!keep) break
  }
  return cut
}

// Each conversation's messages, the newest first.
function byConversation(messages: Message[]): Map<string, Message[]> {
  const lists = new Map<string, Message[]>()
  for (const m of messages.toSorted((a, b) => b.at - a.at)) {
    const list = lists.get(m.conversationId)
    if (list) list.push(m)
    else lists.set(m.conversationId, [m])
  }
  return lists
}

// Each conversation's latest ANDROID_PAGE messages outside threads, and the threads its latest replies are in, as
// db.openingMessages picks them, but without a routine's old runs. `since` says from when each conversation is
// whole, and the app asks for the ones before it (olderMessages) at "Show earlier".
function latest(snap: Snapshot): Snapshot {
  const since = { ...snap.since }
  const roots = new Set<string>()
  // What only sent a card's answers is on the card: the app neither shows nor counts it (`shown` in Chat.tsx).
  const onCards = new Set(snap.messages.flatMap(({ run }) => (run?.answerMessage && !run.answerTyped?.trim() ? [run.answerMessage] : [])))
  for (const [id, newest] of byConversation(snap.messages)) {
    const outside = newest.filter((m) => !m.threadId && m.at >= (since[id] ?? -Infinity))
    // Every message of the last one's millisecond stays: older ones are asked for strictly before it.
    const from = outside.filter((m) => !onCards.has(m.id))[ANDROID_PAGE - 1]?.at ?? -Infinity
    for (const m of outside) if (m.at >= from) roots.add(m.id)
    if (outside.some((m) => m.at < from)) since[id] = from
    for (const m of newest.filter((m) => m.threadId).slice(0, ANDROID_PAGE)) roots.add(m.threadId!)
  }
  const when = (a: Approval): number => a.decidedAt ?? a.createdAt
  const decided = new Set(snap.approvals.filter((a) => a.state !== 'pending').sort((a, b) => when(b) - when(a)).slice(0, DECIDED))
  return {
    ...snap,
    since,
    messages: snap.messages.filter((m) => roots.has(m.threadId ?? m.id)),
    approvals: snap.approvals.filter((a) => a.state === 'pending' || decided.has(a))
  }
}

// Only a reply that ended well loses them: on one that was cut, they say whether it can go on (Run.canContinue).
function withoutOldSteps(messages: Message[], keep: number): Message[] {
  const old = new Set([...byConversation(messages).values()].flatMap((newest) => newest.filter((m) => m.run?.steps.length).slice(keep)))
  return messages.map((m) => (old.has(m) && m.run?.status === 'done' ? { ...m, run: { ...m.run, steps: [] } } : m))
}
