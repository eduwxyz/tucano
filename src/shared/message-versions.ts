// Editing a message an agent already answered is sending it again: the answer is made anew, and what the message
// said before stays as another version of it, with everything that followed it there. The version shown is the one
// the conversation goes on from: what is written next, and what the agents read, follow it. One rule for the core,
// which enforces it, and for the page, which only offers what will go through.
import { isWorkless } from './run-progress'
import type { Conversation, Message, Run, Step } from './types'

// Whether what answers a message goes in its own thread (src/core/runs.ts, send): then nothing written below it
// in the conversation has to do with it. `several`: more than one person in the Tucano.
export const answersInThread = (c: Pick<Conversation, 'kind' | 'threads' | 'pair'>, several: boolean): boolean => c.kind === 'channel' && (!!c.threads || (several && !c.pair))

// Everything that followed a message where it was written, and so goes with the version of it that is shown: its
// thread, what the agents said to it, and, in a conversation or a thread that goes straight on, what was written
// after it. Not a routine's posts, nor an answer to something said before it that only ended later, nor what an
// agent wrote first (Run.reach) about something else.
// `all`: the conversation's messages from this one on, in any order, threads included.
export function tailOf(m: Message, all: Message[], inThread: boolean): Message[] {
  const later = all.filter((x) => x.id !== m.id && x.at >= m.at).sort((a, b) => a.at - b.at)
  const mine = new Set([m.id])
  const straight = !!m.threadId || !inThread
  const follows = (x: Message): boolean => {
    if (x.threadId && mine.has(x.threadId)) return true
    if ((x.threadId ?? undefined) !== (m.threadId ?? undefined)) return false
    if (x.author.kind === 'person') return straight
    if (x.author.kind === 'routine' || x.run?.routineAsk || x.id.startsWith('wa-')) return false
    if (x.run?.reach) return x.run.reach.sources.some((s) => !!s.messageId && mine.has(s.messageId))
    if (x.author.kind === 'system') return straight
    const from = [x.run?.replyTo, x.run?.continues, x.run?.job].filter((id): id is string => !!id && id !== x.id)
    return from.length ? from.some((id) => mine.has(id)) : straight
  }
  return later.filter((x) => follows(x) && !!mine.add(x.id))
}

export const answeredBy = (m: Pick<Message, 'id'>, tail: Message[]): Message[] => tail.filter((x) => x.author.kind === 'agent' && !!x.run)

// Edited while nobody wrote after it: past that, it would take the ground from under what they said. A message to
// people alone (no agent answered it, among several) is only words, corrected whenever.
export const editable = (m: Message, tail: Message[], c: Pick<Conversation, 'kind'>, several: boolean): boolean =>
  !tail.some((x) => x.author.kind === 'person') || (several && c.kind === 'channel' && !tail.some((x) => x.run?.replyTo === m.id))

// Another version can be shown while nothing works on this one, and only by who wrote everything that would leave with it.
export const underWay = (m: Message, tail: Message[]): boolean => !!m.sendMode || tail.some((x) => !!x.sendMode || !!x.run?.retryAt || x.run?.status === 'working' || x.run?.status === 'waiting_approval')
export const onlyMine = (personId: string, tail: Message[]): boolean => tail.every((x) => x.author.kind !== 'person' || x.author.id === personId)

// What a reply really did, beyond reading and thinking: sent, wrote, ran, changed. Editing takes none of it back.
export const deeds = (run: Pick<Run, 'steps'> | undefined): Step[] => (run?.steps ?? []).filter((s) => s.status === 'done' && s.work !== 'look' && s.kind !== 'steer' && (!s.card || !!s.made) && s.action !== 'skill.read' && !isWorkless(s))
