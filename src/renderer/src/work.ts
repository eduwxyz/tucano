// A piece of work as the screens read it: every reply of a job this window has (src/shared/work-view.ts), and which
// reply of a conversation carries its card.
import { useMemo } from 'react'
import { L } from '../../shared/lang'
import { shortTitle } from '../../shared/titles'
import type { Approval, Artifact, Delegation, Message } from '../../shared/types'
import { newestOf } from '../../shared/picture-versions'
import { workView, worthFollowing, type WorkStage, type WorkView } from '../../shared/work-view'
import { agentById, messageById, useStore, type State } from './store'
import { firstSentence } from './plain'
import { subjectsOf, type WorkSubject } from '../../shared/work-subjects'
import { useVisibleClock } from './visible-clock'

const NONE: Message[] = []

// The replies of each job in one conversation, worked out once per change of it.
const byJob = new WeakMap<Message[], Map<string, Message[]>>()
function jobsIn(list: Message[]): Map<string, Message[]> {
  const had = byJob.get(list)
  if (had) return had
  const made = new Map<string, Message[]>()
  for (const m of list) {
    const job = m.author.kind === 'agent' && !m.run?.delegation ? m.run?.job : undefined
    if (job) made.set(job, [...(made.get(job) ?? []), m])
  }
  byJob.set(list, made)
  return made
}
export const repliesOfJob = (s: Pick<State, 'messages'>, job: string): Message[] => Object.values(s.messages).flatMap((list) => jobsIn(list).get(job) ?? NONE)

// The reply that carries the work's card where it was asked: the newest there of whoever the person asked. What a
// colleague does, on a request, shows on that card and not on one of its own.
export const carriesWork = (s: Pick<State, 'messages'>, m: Message): boolean => {
  const job = m.run?.job
  if (!job || m.run!.handed) return false
  return (jobsIn(s.messages[m.conversationId] ?? NONE).get(job) ?? NONE).filter((x) => !x.run!.handed).reduce<Message | undefined>((a, b) => (a && a.at > b.at ? a : b), undefined)?.id === m.id
}

const askedInShort = (text: string): string => firstSentence(text.replace(/^@\S+?,\s*(um pedido|a request):\s*/i, ''), 60)
// (A title made of the request's own opening, ", um pedido", names nothing.)
export const partTitle = (s: State, d: Delegation): string => {
  // Named when it was asked: "Script: Bitter coffee".
  if (d.piece) return d.subject ? `${d.piece}: ${d.subject}` : d.piece
  const title = messageById(s, d.rootId, d.conversationId)?.title?.replace(/^,?\s*(um pedido|a request)\b[\s:]*/i, '')
  return title || askedInShort(d.text)
}

export function useWork(job: string | undefined): WorkView | undefined {
  const replies = useStore((s) => (job ? repliesOfJob(s, job) : NONE))
  const ids = useMemo(() => new Set(replies.map((m) => m.id)), [replies])
  const delegations = useStore((s): Delegation[] => (ids.size ? s.delegations.filter((d) => ids.has(d.originMessageId)) : []))
  const titles = useStore((s) => delegations.map((d) => partTitle(s, d)))
  const artifacts = useStore((s): Artifact[] => (ids.size ? s.artifacts.filter((a) => a.kind === 'image' && ids.has(a.messageId)) : []))
  const pending = useStore((s): Approval[] => s.approvals.filter((a) => a.state === 'pending' && ids.has(a.messageId)))
  return useMemo(() => {
    if (!job || !replies.length) return undefined
    const view = workView({
      job,
      replies,
      delegations,
      artifacts,
      titleOf: (d) => titles[delegations.indexOf(d)] || askedInShort(d.text),
      // A colleague's question goes up to whoever asked for its part, not to the person.
      waitsOnPerson: (m) => (m.run!.status === 'waiting_input' ? !m.run!.handed : pending.some((a) => a.messageId === m.id))
    })
    // A picture done again shows once, as it is now; the ones before it are its versions.
    return view && { ...view, stages: view.stages.map((x) => (x.images.length > 1 ? { ...x, images: newestOf(x.images, artifacts) } : x)) }
  }, [job, replies, delegations, titles, artifacts, pending])
}

// The things asked at once, when it was more than one: what the person follows then is each of them, not each reply.
export function useSubjects(work: WorkView | undefined): WorkSubject[] {
  const replies = useStore((s) => (work ? repliesOfJob(s, work.job) : NONE))
  const refs = useMemo(() => new Set(replies.flatMap((m) => (m.run!.delegations ?? []).map((d) => d.id))), [replies])
  const delegations = useStore((s): Delegation[] => (refs.size ? s.delegations.filter((d) => refs.has(d.id)) : []))
  const pending = useStore((s): Approval[] => (refs.size ? s.approvals.filter((a) => a.state === 'pending') : []))
  const live = !!work && isLive(work)
  return useMemo(() => subjectsOf({ replies, delegations, live, waitsOnPerson: (m) => pending.some((a) => a.messageId === m.id) }), [replies, delegations, pending, live])
}

export const isLive = (w: WorkView): boolean => w.state === 'working' || w.state === 'waiting'

// The work to draw a card for, or nothing while it is a reply like any other. The clock goes on by itself.
export function useFollowed(job: string | undefined): { work: WorkView; now: number } | undefined {
  const work = useWork(job)
  const now = useVisibleClock(!!work && isLive(work))
  return work && worthFollowing(work, now) ? { work, now } : undefined
}

// What the work is about, in a few words: the request's own title and, once it is over, what its result is called, as on
// the card it is opened from. (A request often says what was the matter then: "waiting for your decision".)
export function workTitle(s: State, work: WorkView): string {
  const result = isLive(work) ? undefined : repliesOfJob(s, work.job).filter((m) => m.run?.result && !m.run.handed).sort((a, b) => a.at - b.at).at(-1)?.run?.result?.title
  if (result) return result
  const asked = messageById(s, work.job)
  if (asked?.author.kind === 'routine') return asked.routine?.name || shortTitle(asked.text)
  if (asked) return asked.title || shortTitle(asked.text) || L('ui.work.work')
  return L('ui.work.work')
}

const lowerFirst = (t: string): string => (/^\p{Lu}\p{Ll}/u.test(t) ? t.charAt(0).toLocaleLowerCase() + t.slice(1) : t)

// Where it stands, in a line: what it needs from the person, or who is on what right now.
export function workNow(s: State, work: WorkView): string {
  const you = work.stages.findLast((x) => x.state === 'you')
  if (you) return you.asks || L('ui.work.waitingForYou')
  const name = (id: string): string => agentById(s, id)?.name ?? L('ui.conversation.agent')
  // The stage each one is in (of two at once, the newer) and, with one agent alone, what it is running, as the app sees it.
  const on = work.stages.filter((x) => x.state === 'now' && x.endedAt === undefined && !x.running).sort((a, b) => a.spans.at(-1)!.from - b.spans.at(-1)!.from)
  const one = new Map(on.map((x) => [x.agentId, x]))
  if (one.size > 2) return L('ui.work.atWork', { names: listed([...one.keys()].map(name)) })
  const said = (x: WorkStage): string => lowerFirst(x.title || x.doing || L('ui.conversation.thinking')) + (one.size === 1 && !x.part && x.title && x.doing && x.doing !== x.title ? ` · ${lowerFirst(x.doing)}` : '')
  if (one.size) return [...one.values()].map((x) => `${name(x.agentId)}: ${said(x)}`).join(' · ')
  if (work.waits.length) return L('ui.background.waiting', { what: work.waits.at(-1)!.what })
  return L('ui.work.workingOnIt')
}
const listed = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${L('ui.waiting.and')} ${names.at(-1)}` : (names[0] ?? ''))

// Where what the person says about the work goes: where they asked for it.
export function workPlace(s: Pick<State, 'messages'>, job: string): { conversationId: string; threadId?: string; lead: Message } | undefined {
  const lead = repliesOfJob(s, job).filter((m) => !m.run!.handed).sort((a, b) => a.at - b.at).at(-1)
  return lead && { conversationId: lead.conversationId, ...(lead.threadId ? { threadId: lead.threadId } : {}), lead }
}
