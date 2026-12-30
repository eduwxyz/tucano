// Work handed down the tree (src/shared/org.ts). An agent with others below it gets `delegate`: the ask
// becomes a thread in the channel of whoever does it, opened by a message in the asker's name. When
// that thread comes to rest (a reply nobody takes further), what it ended with goes back to where
// the ask came from, and the asker gets the turn again, once for everything that came back together.
// A question left there goes up to the asker instead of to a person: it answers what it knows from
// its own conversation, and takes the rest to the person itself. Nothing else changes: approvals,
// limits and what each agent may do stay each agent's own.
import { cut as cutAt } from '../shared/cut'
import { L, locale } from '../shared/lang'
import { bossOf, channelsOf, directReports, entriesOf, headsOf, looseColleaguesOf, peersOf, reportsOf, sectorName, sectorOf, type AskKind } from '../shared/org'
import type { Agent, Connector, Conversation, Delegation, Message } from '../shared/types'
import type { ToolDef } from './gateway'
import { describeAgent } from './router'

export const MAX_DELEGATIONS_PER_REPLY = 10 // ten things asked at once, one request for each
// How many times one request goes to the same colleague and back before going on is for the person to say.
export const MAX_ROUNDS = 4
export const MAX_OPEN_DELEGATIONS = 24 // per asker, everywhere
const RESULT_MAX = 8_000 // what goes back to the asker's conversation; the thread keeps it whole
const TEXT_MAX = 6_000
const DONE_MAX = 600
const SUBJECT_MAX = 60
const PIECE_MAX = 30
const DUE_MAX_HOURS = 24 * 14

export const DELEGATE: ToolDef = {
  name: 'delegate',
  get description() {
    return L('core.delegations.handsAPieceOfWorkAPartOf')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        to: { type: 'string', description: L('core.delegations.agentWhoDoesItTheHandleOr') },
        request: { type: 'string', maxLength: TEXT_MAX, description: L('core.delegations.whatToDoWithEverythingThey') },
        subject: { type: 'string', maxLength: SUBJECT_MAX, description: L('core.delegations.subjectParam') },
        piece: { type: 'string', maxLength: PIECE_MAX, description: L('core.delegations.pieceParam') },
        done_when: { type: 'string', maxLength: DONE_MAX, description: L('core.delegations.optionalOnlyWhenTheRequest') },
        continues: {
          type: 'string',
          description: L('core.delegations.optionalTheCodeOfARequest')
        },
        due_hours: { type: 'number', description: L('core.delegations.inHowManyHoursYouWantItOptional') },
        channel: {
          type: 'string',
          description: L('core.delegations.optionalWithNothingSaidIf')
        }
      },
      required: ['to', 'request']
    }
  }
}

export const ANSWER_DELEGATION: ToolDef = {
  name: 'answer_delegation',
  get description() {
    return L('core.delegations.answersTheQuestionAnAgent')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        id: { type: 'string', description: L('core.delegations.requestsCodeInBracketsIn') },
        answer: { type: 'string', maxLength: TEXT_MAX, description: L('core.delegations.answerWholeTheyDoNotRead') }
      },
      required: ['id', 'answer']
    }
  }
}

export const CANCEL_DELEGATION: ToolDef = {
  name: 'cancel_delegation',
  get description() {
    return L('core.delegations.cancelsARequestOfYoursThat')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: { id: { type: 'string', description: L('core.delegations.requestsCodeInBracketsIn') }, reason: { type: 'string', description: L('core.delegations.whyInOneSentenceOptional') } },
      required: ['id']
    }
  }
}

export const DELEGATION_TOOLS = [DELEGATE, ANSWER_DELEGATION, CANCEL_DELEGATION]
export const DELEGATION_TOOL_NAMES = new Set(DELEGATION_TOOLS.map((t) => t.name))

// The code an agent names a request by: short enough to copy, long enough to tell its own apart.
export const codeOf = (d: Pick<Delegation, 'id'>): string => d.id.slice(0, 8)
export const byCode = (list: Delegation[], code: unknown): Delegation | undefined => {
  const c = typeof code === 'string' ? code.trim().replace(/^\[|\]$/g, '').toLowerCase() : ''
  return c.length >= 4 ? list.find((d) => d.id === c) ?? (list.filter((d) => d.id.startsWith(c)).length === 1 ? list.find((d) => d.id.startsWith(c)) : undefined) : undefined
}

const clock = (at: number): string => new Date(at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

// "Clara", "@clara", "clara" → the one of the team it names (a name two share names no one).
export function teamMember(team: Agent[], who: unknown): Agent | undefined {
  const w = typeof who === 'string' ? who.trim().replace(/^@/, '').toLowerCase() : ''
  if (!w) return undefined
  const byHandle = team.find((a) => a.handle.toLowerCase() === w)
  if (byHandle) return byHandle
  const byName = team.filter((a) => a.name.toLowerCase() === w)
  return byName.length === 1 ? byName[0] : undefined
}

// "dm", "DM", "na dm" → the request is for the agent's DM, not a channel.
export const wantsDm = (name: unknown): boolean => typeof name === 'string' && /^(na |in (the |their )?)?(dm|direct|direta)$/i.test(name.trim())

// "#clientes", "clientes" → that channel, among the ones the agent works in.
export function channelNamed<C extends Pick<Conversation, 'name'>>(channels: C[], name: unknown): C | undefined {
  const n = typeof name === 'string' ? name.trim().replace(/^#/, '').toLowerCase() : ''
  return n ? channels.find((c) => c.name.toLowerCase() === n) : undefined
}

// What was asked, read as the tool's arguments: the hours of a deadline within reason, text cut to size.
export interface Ask {
  text: string
  subject?: string
  piece?: string
  done?: string
  dueAt?: number
}
export function parseAsk(args: Record<string, unknown>): Ask | { error: string } {
  const text = typeof args['request'] === 'string' ? cutAt(args['request'].trim(), TEXT_MAX).text : ''
  if (!text) return { error: L('core.delegations.sayWhatToDoInPedido') }
  const done = typeof args['done_when'] === 'string' ? cutAt(args['done_when'].trim(), DONE_MAX).text : ''
  const hours = typeof args['due_hours'] === 'number' && Number.isFinite(args['due_hours']) && args['due_hours'] > 0 ? Math.min(args['due_hours'], DUE_MAX_HOURS) : 0
  const line = (k: string, max: number): string => (typeof args[k] === 'string' ? args[k].replace(/\s+/g, ' ').trim().replace(/[.:;,]+$/, '').slice(0, max).trim() : '')
  const subject = line('subject', SUBJECT_MAX)
  const piece = line('piece', PIECE_MAX)
  return { text, ...(subject ? { subject } : {}), ...(piece ? { piece } : {}), ...(done ? { done } : {}), ...(hours ? { dueAt: Date.now() + Math.round(hours * 3_600_000) } : {}) }
}

// Whether two parts are of the same thing asked (both of none counts: work that is one thing only).
const plainName = (s: string | undefined): string => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export const sameSubject = (a: Pick<Delegation, 'subject'>, b: Pick<Delegation, 'subject'>): boolean => plainName(a.subject) === plainName(b.subject)

// The subject a new part names, written as it was the first time. An agent asked to repeat a name word for word doesn't
// always ("Gelo na airfryer", then "Gelo airfryer"), and the person would follow two things where there is one.
// `later`: asked once something came back, when parts go on with what there is: a shorter name ("avião") of just one of
// them is that one. In the first split it may be a thing of its own ("Ana", "Ana Paula").
const SMALL = new Set('a o as os e de do da dos das no na nos nas em um uma the an of in on and to for'.split(' '))
const nameWords = (s: string): Set<string> => new Set(plainName(s).split(' ').filter((w) => w && !SMALL.has(w)))
const within = (a: Set<string>, b: Set<string>): boolean => a.size > 0 && [...a].every((w) => b.has(w))
export function knownSubject(asked: string, known: readonly string[], later: boolean): string {
  const words = nameWords(asked)
  const all = [...new Set(known)]
  const same = all.find((k) => plainName(k) === plainName(asked)) ?? all.find((k) => within(words, nameWords(k)) && within(nameWords(k), words))
  if (same) return same
  const near = later ? all.filter((k) => within(words, nameWords(k)) || within(nameWords(k), words)) : []
  return near.length === 1 ? near[0]! : asked
}

// Whether what is asked now is the same part of the same thing as one asked before, elsewhere: the names are an agent's,
// so one may be shorter ("Capa", "Capa e edição"). One asked alone has no name of its own: `about` is what the person wrote.
export function samePart(ask: Pick<Delegation, 'subject' | 'piece'>, d: Pick<Delegation, 'subject' | 'piece'>, about: string): boolean {
  const near = (a: string | undefined, b: string | undefined): boolean => within(nameWords(a ?? ''), nameWords(b ?? '')) || within(nameWords(b ?? ''), nameWords(a ?? ''))
  if (!ask.subject || !(plainName(ask.piece) === plainName(d.piece) || near(ask.piece, d.piece))) return false
  return d.subject ? near(ask.subject, d.subject) : within(nameWords(ask.subject), nameWords(about))
}

// A request asked inside a thread others are worked in too.
export const sharesThread = (d: Pick<Delegation, 'threadId' | 'private'> | undefined): boolean => !!d?.threadId && !d.private

// Of several things asked at once, each has a lane of its own there (Run.lane): the same agent does them side by side,
// each with a session that never saw the others. Two requests on the same thing go one after the other, as they may
// touch the same files, or the second may build on the first; so do the ones that name none.
export const laneOfAsk = (d: Pick<Delegation, 'threadId' | 'private' | 'subject'> | undefined): string | undefined => (d && sharesThread(d) && plainName(d.subject)) || undefined

// Where the files of one thing go, when the same agent does several at once: all its replies work on one computer, in
// one folder, and four of them saving "video.mp4" there were one video, the last one's. '' when nothing runs beside.
export const folderOfAsk = (d: Parameters<typeof laneOfAsk>[0]): string => (laneOfAsk(d) ?? '').replace(/ /g, '-')

// What whoever does a request asked inside a thread reads of that thread. "The message above" is its request, and with
// several asked at once the last one there was someone else's: each did the last one's work, or all of it. So the other
// requests stay out (how the work was split is told apart, askContext), and what was already delivered on the same
// subject comes before its own request, which is then the last thing above.
export function threadForAsk(messages: readonly Message[], d: Delegation, find: (id: string) => Delegation | undefined): Message[] {
  const before: Message[] = []
  const own: Message[] = []
  for (const m of messages) {
    const ref = m.run?.delegation
    const work = m.run?.handed
    const other = ref ? ref.id !== d.id : !!work && work !== d.id
    if (!other) own.push(m)
    // A part it handed on itself while on this request, and what came of it, is its own work.
    else {
      const x = find(ref?.id ?? work!)
      if (x && x.from === d.to && messages.some((o) => o.id === x.originMessageId && o.run?.handed === d.id)) own.push(m)
      else if (!ref && x?.state === 'done' && x.result === m.id && sameSubject(x, d)) before.push(m)
    }
  }
  const at = own.findIndex((m) => m.run?.delegation?.id === d.id)
  return at < 0 ? [...before, ...own] : [...own.slice(0, at), ...before, ...own.slice(at)]
}

// The message that opens the thread, in the asker's name: what the one doing it reads, and what a person sees there.
export function askMessage(to: Agent, ask: { text: string; done?: string; dueAt?: number }): string {
  // What counts as finished is for whoever does it (askTask), not a line for everyone to read.
  return [`@${to.handle}, ${L('core.delegations.request')}:`, ask.text, ask.dueAt && `**${L('core.delegations.by')}:** ${clock(ask.dueAt)}`].filter(Boolean).join('\n\n')
}

// A private hand-off (continue_in_dm): the agent goes on, in its DM with whoever asked, with what was asked where
// other people read. Where that was, as a sentence says it; the message that opens its thread there, in the
// agent's name; and what the agent is told beyond it.
export const fromPlace = (c: (Pick<Conversation, 'kind' | 'name'> & Partial<Pick<Conversation, 'pair'>>) | undefined): string =>
  !c ? L('core.delegations.inAnotherConversation') : c.pair ? L('core.delegations.inAConversationBetweenTwo') : L('core.delegations.inName', { name: c.name })

export const followMessage = (from: string, text: string): string => `${L('core.delegations.goingOnHereWithWhatYouAsked', { from })}:\n\n${text}`

export function followTask(me: string, from: string): string {
  return L('core.delegations.messageAboveIsYoursYouBrought', { me, from })
}

// What the one doing it is told beyond the thread: whose request it is, and where its answer and its doubts go.
export function askTask(from: Agent, me: string, done?: string, kind: AskKind = 'down', sector?: string, head = true, context?: AskContext): string {
  const until = done ? ` ${L('core.delegations.itCountsAsFinishedWhenDone', { done: done.replace(/[.\s]+$/, '') })}` : ''
  // How the message above is introduced: whose it is, and what is expected of whoever gets it.
  const intro = {
    down: L('core.delegations.requestFromNameWhomYouAnswer', { name: from.name }),
    peer: L('core.delegations.requestFromNameYourTeammate', { name: from.name }),
    // Only a sector's head takes it elsewhere; a boss in the middle solves it or says what is left.
    up: head
      ? L('core.delegations.fromNameOfYourTeamWhoPassed', { name: from.name })
      : L('core.delegations.fromNameOfYourTeamWhoPassed2', { name: from.name }),
    sector: L('core.delegations.requestFromAnotherSector', { sector, hasSector: sector != null, name: from.name }),
    other: L('core.delegations.requestFromNameFromOutside', { name: from.name }),
    // Through the Tuca: the person's own request, which he took and passed on. A head decides who in its team does it.
    front: head
      ? L('core.delegations.requestFromMeWhichCameThrough', { me, name: from.name })
      : L('core.delegations.requestFromMeWhichCameThrough2', { me, name: from.name })
  }[kind]
  return L('core.delegations.messageAboveIsIntroWhenYou', { intro, name: from.name, me }) + until + (context ? askContext(context) : '')
}

// What goes with a request so whoever does a part doesn't lose the whole: what the person asked to begin
// with, how the work was split (who does what, how each stands) and what the others already delivered.
export interface AskContext {
  folder?: string // for whoever works with files: where this thing's go, as others of its replies write beside it
  asked?: { by: string; text: string }
  split?: { to: string; text: string; state: Delegation['state']; code: string; mine?: boolean; own?: boolean }[] // own: another request to the same agent, which another reply of its does
  delivered?: { to: string; text: string }[]
}
const DELIVERED_MAX = 2_000

export function askContext(c: AskContext): string {
  const parts: string[] = []
  // The whole of what was asked is context, not the job: the first to get a part starts before the others are
  // handed theirs, so the split below may not list them yet.
  if (c.asked?.text.trim())
    parts.push(
      `${L('core.delegations.whatByAskedToBeginWith', { by: c.asked.by })}:\n${quoted(cutAt(c.asked.text, TEXT_MAX).text)}\n${L('core.delegations.thisIsTheWholeRequestFor')}`
    )
  const others = (c.split ?? []).filter((x) => !x.mine)
  if (others.length) {
    const state = (x: { state: Delegation['state'] }): string => (x.state === 'open' ? L('core.delegations.underWay') : x.state === 'done' ? L('core.delegations.done') : x.state === 'failed' ? L('core.delegations.didNotFinish') : L('core.delegations.stopped'))
    parts.push(`${L('core.delegations.howTheWorkWasSplitTheRest')}:\n${others.map((x) => `- ${x.own ? L('core.delegations.anotherReplyOfYours') : x.to} [${x.code}], ${state(x)}: ${cutAt(x.text.replace(/\s+/g, ' '), 200).text}`).join('\n')}\n${L('core.delegations.doNotDoAnothersPartIfYours')}`)
  }
  if (c.folder) parts.push(L('core.delegations.filesInTheirOwnFolder', { folder: c.folder }))
  if (c.delivered?.length) parts.push(`${L('core.delegations.alreadyDelivered')}:\n${c.delivered.map((x) => `- ${x.to}:\n${quoted(cutAt(x.text, DELIVERED_MAX).text)}`).join('\n')}`)
  return parts.length ? `\n\n${parts.join('\n\n')}` : ''
}

// The note a reply under way gets at its next step, when a part of the same work is delivered or added.
export function teammateNote(what: 'done' | 'asked', to: string, text: string): string {
  return what === 'done'
    ? L('core.delegations.whileYouWereWorkingToFinished', { to, text: cutAt(text.replace(/\s+/g, ' ').trim(), 600).text })
    : L('core.delegations.splitOfTheWorkGotOneMore', { to, text: cutAt(text.replace(/\s+/g, ' ').trim(), 300).text })
}

const cut = (text: string): string => {
  const kept = cutAt(text, RESULT_MAX)
  return kept.cut ? `${kept.text}\n\n${L('core.delegations.cutTheRestIsInTheRequests', { textCount: text.length - kept.text.length })}` : text
}

// Where a request was delivered, as it's named in a list ("#dados", "DM") and in a sentence ("em #dados", "na DM").
// A channel when its agent is in one; otherwise the DM its agent has with whoever the work is for.
type Place = Pick<Conversation, 'kind' | 'name'> | undefined
export const placeOf = (c: Place): string => (!c ? '?' : c.kind === 'dm' ? 'DM' : `#${c.name}`)
export const inPlace = (c: Place): string => (c?.kind === 'dm' ? L('core.delegations.inTheirDm') : L('core.delegations.inPlaceof', { placeOf: placeOf(c) }))

export interface Returned {
  d: Delegation
  to: string // the name of whoever was doing it
  channel: string // where it was delivered, as placeOf names it
  what: 'done' | 'failed' | 'cancelled' | 'asking' | 'late'
  why?: string // a failure's reason
  text?: string // what it ended with (done), or what it wrote before asking (asking)
  question?: string // what it asks (asking)
}

// " (Bitter coffee, Script)": which of the things asked it is part of, and what it delivers.
const aboutOf = (d: Pick<Delegation, 'subject' | 'piece'>): string => (d.subject || d.piece ? ` (${[d.subject, d.piece].filter(Boolean).join(', ')})` : '')

// What came back, quoted in the asker's task: nothing of it is a message where the asker works.
const quoted = (text: string): string =>
  cut(text.trim())
    .split('\n')
    .map((l) => `  > ${l}`)
    .join('\n')

// What the asker is told when it gets the turn back: each thing that came back, by its code, and what to do with it.
// `front`: the asker is the one who takes the person's requests (the Tuca). He does none of the team's work on
// his own and the person reads what was made in his reply, not in the colleague's conversation.
export function returnTask(returned: Returned[], open: { d: Delegation; to: string; channel: string; parked?: boolean }[], me: string, front = false): string {
  const line = (r: Returned): string => {
    const head = `- [${codeOf(r.d)}] ${r.to}, ${r.channel}${aboutOf(r.d)}`
    if (r.what === 'done')
      return `${head}: ${L('core.delegations.finishedWhatTheyAnswered')}${r.text?.trim() ? `:\n${quoted(r.text)}` : ` ${L('core.delegations.isInTheRequestsThread')}.`}${r.d.missed ? `\n  ${L('core.delegations.endedBeforeReading', { to: r.to, text: r.d.missed.replace(/\s+/g, ' ') })}` : ''}`
    if (r.what === 'failed')
      return `${head}: ${front ? L('core.delegations.didNotFinishTellMeInOneLine', { hasWhy: !!r.why, why: r.why ? r.why.replace(/[.\s]+$/, '') : undefined, hasText: !!r.text?.trim(), quoted: r.text?.trim() ? quoted(r.text) : undefined, me, to: r.to }) : L('core.delegations.didNotFinishDecideTheWay', { hasWhy: !!r.why, why: r.why ? r.why.replace(/[.\s]+$/, '') : undefined, hasText: !!r.text?.trim(), quoted: r.text?.trim() ? quoted(r.text) : undefined, me })}.`
    if (r.what === 'cancelled') return `${head}: ${L('core.delegations.wasStoppedBeforeItFinished')}.`
    if (r.what === 'late') return `${head}: ${L('core.delegations.isPastItsDeadlineAndHasNot', { me })}.`
    const so = r.text?.trim() ? `\n${L('core.delegations.whatItWroteSoFar')}:\n${quoted(r.text)}` : ''
    const q = r.question?.trim() ? `\n${L('core.delegations.question')}:\n${quoted(r.question)}` : ''
    return `${head}: ${L('core.delegations.leftAQuestionAndWaitsSoQ', { so, q, me, to: r.to })}.`
  }
  const still = open.length ? `\n\n${L('core.delegations.stillGoing')}: ${open.map((o) => `[${codeOf(o.d)}] ${o.to}, ${o.channel}${aboutOf(o.d)}${o.parked ? ` (${L('core.delegations.heldOnAnApprovalThatWaits', { me })})` : ''}`).join('; ')}.` : ''
  // Of several things asked at once, each goes on by itself: what one waited for came back, and the others don't hold it.
  const next = open.some((o) => !returned.some((r) => sameSubject(r.d, o.d))) ? ` ${L('core.delegations.goOnWithThese')}` : ''
  const close = returned.some((r) => r.what === 'asking')
    ? ''
    : front
      ? `\n\n${(open.length ? L('core.delegations.tellMeOnlyWhatCameBackNow', { me }) : L('core.delegations.deliverToMeWhatMeAskedTo', { me }))}`
      : `\n\n${L('core.delegations.closeTheSubjectWithMeSay', { hasOpenCount: !!open.length, me })}${next}`
  return `${L('core.delegations.backFromWhatYouAskedOfYour')}:\n${returned.map(line).join('\n')}${still}${close}`
}

// The asker's view of whom it may hand work to, for the live context: who answers to it and who answers
// to the same agent as it does, what each does and reaches, the channels each works in (with their
// topic: where a subject belongs) and what is still open.
// `elsewhere`: its requests still open in this conversation from another subject. Not this one's to go on with or
// ask again, so they're listed apart: only for when the person brings them up (to cancel one, say).
export function teamSection(opts: { agent: Agent; agents: Agent[]; conversations: Conversation[]; connectors: Connector[]; open: Delegation[]; ended?: Delegation[]; elsewhere?: Delegation[]; me: string }): string | undefined {
  const { agent, agents, conversations, connectors, open, ended = [], me } = opts
  if (agent.kind === 'tuca') return frontSection(opts)
  const team = reportsOf(agents, agent.id)
  const boss = bossOf(agents, agent)
  const heads = headsOf(agents)
  const isHead = heads.some((h) => h.id === agent.id)
  const isEntry = entriesOf(agents).some((e) => e.id === agent.id)
  // Another sector's head that answers to the same agent is told as a sector, below, not as a colleague.
  const peers = peersOf(agents, agent.id).filter((p) => !team.some((t) => t.id === p.id) && !(isHead && heads.some((h) => h.id === p.id)))
  // In no tree: the others in none are its colleagues, with no one over any of them.
  const loose = looseColleaguesOf(agents, agent.id)
  // Everyone else: out of its way in the tree, but no fence. A question or a small part goes to them directly.
  const near = new Set([agent.id, ...team.map((a) => a.id), ...peers.map((a) => a.id), ...loose.map((a) => a.id), ...(boss ? [boss.id] : []), ...(isHead || isEntry ? heads.map((h) => h.id) : [])])
  const top0 = boss && !isHead ? sectorOf(agents, agent.id) : undefined
  if (top0) near.add(top0.id)
  const others = agents.filter((a) => !near.has(a.id) && !a.archived && a.kind !== 'tuca')
  if (!team.length && !peers.length && !loose.length && !boss && !isHead && !others.length) return undefined
  const direct = new Set(directReports(agents, agent.id).map((a) => a.id))
  const name = (id: string): string => agents.find((a) => a.id === id)?.name ?? L('core.delegations.removedAgent')
  const channel = (id: string): string => placeOf(conversations.find((c) => c.id === id))
  const row = (a: Agent, mine: boolean): string => {
    const channels = channelsOf(conversations, a.id)
    const where = channels.length ? channels.map((c) => `#${c.name}${c.topic ? ` (${cutAt(c.topic.replace(/\s+/g, ' '), 100).text})` : ''}`).join(', ') : L('core.delegations.none')
    const under = !mine || direct.has(a.id) ? '' : ` · ${L('core.delegations.under')} ${name(a.reportsTo!)}`
    return `- @${a.handle} · ${describeAgent(a, connectors)}${under} · ${L('core.delegations.channels')}: ${where}`
  }
  const asked = open.filter((d) => d.from === agent.id)
  const going = asked.length
    ? `\n\n${L('core.delegations.yourOpenRequestsWhatAdds')}:\n${asked
        .map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${L('core.delegations.since')} ${clock(d.createdAt)}${d.dueAt ? `, ${L('core.delegations.by2')} ${clock(d.dueAt)}` : ''}${d.asking ? `, ${L('core.delegations.waitingForAnAnswerFromYou')}` : ''}: ${cutAt(d.text.replace(/\s+/g, ' '), 140).text}`)
        .join('\n')}`
    : ''
  const apartOpen = (opts.elsewhere ?? []).filter((d: Delegation) => d.from === agent.id && d.state === 'open')
  const apartList = apartOpen.length
    ? `\n\n${L('core.delegations.otherOpenRequestsHereFromAnother', { me })}:\n${apartOpen.map((d: Delegation) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}: ${cutAt(d.text.replace(/\s+/g, ' '), 140).text}`).join('\n')}`
    : ''
  const place = L('core.delegations.whoeverIsInThisConversation', { me })
  const mine = team.length
    ? `${L('core.delegations.yourTeamTheseAgentsAnswer', { me, place })}\n${team.map((a) => row(a, true)).join('\n')}`
    : ''
  const beside = peers.length
    ? `${L('core.delegations.yourColleaguesTheseAgents', { me, hasTeamCount: !!team.length, place })}\n${peers.map((a) => row(a, false)).join('\n')}`
    : ''
  const side = loose.length
    ? `${L('core.delegations.yourColleaguesYouAreATeam', { me, place })}\n${loose.map((a) => row(a, false)).join('\n')}`
    : ''
  // Its sector's head, when that isn't its boss: what isn't the sector's goes straight there, past whoever is between.
  const top = boss && !isHead ? sectorOf(agents, agent.id) : undefined
  const far = top && top.id !== boss?.id ? top : undefined
  const who = (a: Agent): string => `@${a.handle} · ${a.name}${a.role ? `, ${cutAt(a.role.replace(/\s+/g, ' '), 100).text}` : ''}`
  const up = boss
    ? `${
        far
          ? L('core.delegations.yourBossWhoPassToThemWith', { who: who(boss), who2: who(far) })
          : L('core.delegations.yourBossWhoPassToThemWith2', { who: who(boss) })
      }`
    : ''
  const does = (a: Agent): string => a.sectorDoes?.replace(/\s+/g, ' ').trim() || L('core.delegations.notDescribed')
  const sectors = isHead
    ? `${L('core.delegations.yourSectorYourSectorSectorname2', { sectorName: sectorName(agent), does: does(agent), sectorName2: sectorName(agent, 'Sector of') })}${
        heads.some((h) => h.id !== agent.id)
          ? `\n\n${L('core.delegations.otherSectorsABigJobOfAnother', { me })}\n${heads.filter((h) => h.id !== agent.id).map((h) => `- @${h.handle} · ${sectorName(h, L('core.delegations.sectorOf'))} · ${L('core.delegations.solves')}: ${does(h)}`).join('\n')}`
          : ''
      }`
    : ''
  // The entry point: the person talks to it, and each team below it is a sector with a head of its own.
  const below = isEntry
    ? `${L('core.delegations.sectorsYouAreTheEntryPoint', { me })}\n${heads.map((h) => `- @${h.handle} · ${sectorName(h, L('core.delegations.sectorOf'))} · ${L('core.delegations.solves')}: ${does(h)}`).join('\n')}`
    : ''
  // What came back to this very place: a follow-up on one of these goes on in its thread, with what was done there in view.
  const back = ended.filter((d) => d.from === agent.id && d.state !== 'open').slice(-5)
  const again = back.length
    ? `\n\n${L('core.delegations.requestsThatCameBackHere', { me })}\n${back.map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${d.state === 'done' ? L('core.delegations.finished') : d.state === 'failed' ? L('core.delegations.didNotFinish') : L('core.delegations.wasStopped')}: ${cutAt(d.text.replace(/\s+/g, ' '), 140).text}`).join('\n')}`
    : ''
  const rest = others.length
    ? `${L('core.delegations.otherAgentsOutOfYourWayIn')}\n${others.map((a) => row(a, false)).join('\n')}`
    : ''
  return `${[mine, beside, side, up, sectors, below, rest].filter(Boolean).join('\n\n')}${going}${apartList}${again}`
}

// The Tuca's view of the team: he is in no tree, and the person's requests come to him first. Whom each
// goes to: the entry point when the person chose one, a sector's head for what is the sector's, and
// anyone else by what they do. With no one yet, he says so and builds the first.
function frontSection(opts: { agent: Agent; agents: Agent[]; conversations: Conversation[]; connectors: Connector[]; open: Delegation[]; ended?: Delegation[]; elsewhere?: Delegation[]; me: string }): string {
  const { agent, agents, conversations, connectors, open, ended = [], me } = opts
  const team = agents.filter((a) => !a.archived && a.kind !== 'tuca')
  const name = (id: string): string => agents.find((a) => a.id === id)?.name ?? L('core.delegations.removedAgent')
  const channel = (id: string): string => placeOf(conversations.find((c) => c.id === id))
  if (!team.length)
    return L('core.delegations.teamThereIsNoOneOnTheTeam', { me })
  const entries = entriesOf(agents)
  const heads = headsOf(agents)
  const does = (a: Agent): string => a.sectorDoes?.replace(/\s+/g, ' ').trim() || L('core.delegations.notDescribed')
  const tag = (a: Agent): string => {
    if (entries.some((e) => e.id === a.id)) return ` · ${L('core.delegations.entryPoint')}`
    if (heads.some((h) => h.id === a.id)) return ` · ${L('core.delegations.headOf')} ${sectorName(a, L('core.delegations.sectorOf'))} (${L('core.delegations.solves')}: ${does(a)})`
    const boss = bossOf(agents, a)
    return boss ? ` · ${L('core.delegations.answersTo')} ${boss.name}` : ''
  }
  const rows = team.map((a) => `- @${a.handle} · ${describeAgent(a, connectors)}${tag(a)}`)
  const how = [
    L('core.delegations.youTakeMeSRequestsAndPass', { me }),
    entries.length
      ? L('core.delegations.entriesIsTheEntryPointMe', { entries: entries.map((e) => e.name).join(', '), me })
      : '',
    heads.length ? L('core.delegations.whatIsASectorsAskItsHead') : '',
    L('core.delegations.eachWorksInAPrivateConversation', { me })
  ]
    .filter(Boolean)
    .join(' ')
  const asked = open.filter((d) => d.from === agent.id)
  const going = asked.length
    ? `\n\n${L('core.delegations.yourOpenRequestsWhatAdds')}:\n${asked
        .map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${L('core.delegations.since')} ${clock(d.createdAt)}${d.dueAt ? `, ${L('core.delegations.by2')} ${clock(d.dueAt)}` : ''}${d.asking ? `, ${L('core.delegations.waitingForAnAnswerFromYou')}` : ''}: ${cutAt(d.text.replace(/\s+/g, ' '), 140).text}`)
        .join('\n')}`
    : ''
  const apartOpen = (opts.elsewhere ?? []).filter((d: Delegation) => d.from === agent.id && d.state === 'open')
  const apartList = apartOpen.length
    ? `\n\n${L('core.delegations.otherOpenRequestsHereFromAnother', { me })}:\n${apartOpen.map((d: Delegation) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}: ${cutAt(d.text.replace(/\s+/g, ' '), 140).text}`).join('\n')}`
    : ''
  const back = ended.filter((d) => d.from === agent.id && d.state !== 'open').slice(-5)
  const again = back.length
    ? `\n\n${L('core.delegations.requestsThatCameBackHere', { me })}\n${back.map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${d.state === 'done' ? L('core.delegations.finished') : d.state === 'failed' ? L('core.delegations.didNotFinish') : L('core.delegations.wasStopped')}: ${cutAt(d.text.replace(/\s+/g, ' '), 140).text}`).join('\n')}`
    : ''
  return `${L('core.delegations.team')}\n${how}\n${rows.join('\n')}${going}${apartList}${again}`
}
