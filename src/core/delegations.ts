// Work handed down the tree (src/shared/org.ts). An agent with others below it gets `delegate`: the ask
// becomes a thread in the channel of whoever does it, opened by a message in the asker's name. When
// that thread comes to rest (a reply nobody takes further), what it ended with goes back to where
// the ask came from, and the asker gets the turn again, once for everything that came back together.
// A question left there goes up to the asker instead of to a person: it answers what it knows from
// its own conversation, and takes the rest to the person itself. Nothing else changes: approvals,
// limits and what each agent may do stay each agent's own.
import { L, locale } from '../shared/lang'
import { bossOf, channelsOf, directReports, entriesOf, headsOf, looseColleaguesOf, peersOf, reportsOf, sectorName, sectorOf, type AskKind } from '../shared/org'
import type { Agent, Connector, Conversation, Delegation } from '../shared/types'
import type { ToolDef } from './gateway'
import { describeAgent } from './router'

export const MAX_DELEGATIONS_PER_REPLY = 5
// How many times one request goes to the same colleague and back before going on is for the person to say.
export const MAX_ROUNDS = 4
export const MAX_OPEN_DELEGATIONS = 12 // per asker, everywhere
const RESULT_MAX = 8_000 // what goes back to the asker's conversation; the thread keeps it whole
const TEXT_MAX = 6_000
const DONE_MAX = 600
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
export function parseAsk(args: Record<string, unknown>): { text: string; done?: string; dueAt?: number } | { error: string } {
  const text = typeof args['request'] === 'string' ? args['request'].trim().slice(0, TEXT_MAX) : ''
  if (!text) return { error: L('core.delegations.sayWhatToDoInPedido') }
  const done = typeof args['done_when'] === 'string' ? args['done_when'].trim().slice(0, DONE_MAX) : ''
  const hours = typeof args['due_hours'] === 'number' && Number.isFinite(args['due_hours']) && args['due_hours'] > 0 ? Math.min(args['due_hours'], DUE_MAX_HOURS) : 0
  return { text, ...(done ? { done } : {}), ...(hours ? { dueAt: Date.now() + Math.round(hours * 3_600_000) } : {}) }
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
  asked?: { by: string; text: string }
  split?: { to: string; text: string; state: Delegation['state']; code: string; mine?: boolean }[]
  delivered?: { to: string; text: string }[]
}
const DELIVERED_MAX = 2_000

export function askContext(c: AskContext): string {
  const parts: string[] = []
  // The whole of what was asked is context, not the job: the first to get a part starts before the others are
  // handed theirs, so the split below may not list them yet.
  if (c.asked?.text.trim())
    parts.push(
      `${L('core.delegations.whatByAskedToBeginWith', { by: c.asked.by })}:\n${quoted(c.asked.text.slice(0, TEXT_MAX))}\n${L('core.delegations.thisIsTheWholeRequestFor')}`
    )
  const others = (c.split ?? []).filter((x) => !x.mine)
  if (others.length) {
    const state = (x: { state: Delegation['state'] }): string => (x.state === 'open' ? L('core.delegations.underWay') : x.state === 'done' ? L('core.delegations.done') : x.state === 'failed' ? L('core.delegations.didNotFinish') : L('core.delegations.stopped'))
    parts.push(`${L('core.delegations.howTheWorkWasSplitTheRest')}:\n${others.map((x) => `- ${x.to} [${x.code}], ${state(x)}: ${x.text.replace(/\s+/g, ' ').slice(0, 200)}`).join('\n')}\n${L('core.delegations.doNotDoAnothersPartIfYours')}`)
  }
  if (c.delivered?.length) parts.push(`${L('core.delegations.alreadyDelivered')}:\n${c.delivered.map((x) => `- ${x.to}:\n${quoted(x.text.slice(0, DELIVERED_MAX))}`).join('\n')}`)
  return parts.length ? `\n\n${parts.join('\n\n')}` : ''
}

// The note a reply under way gets at its next step, when a part of the same work is delivered or added.
export function teammateNote(what: 'done' | 'asked', to: string, text: string): string {
  return what === 'done'
    ? L('core.delegations.whileYouWereWorkingToFinished', { to, text: text.replace(/\s+/g, ' ').trim().slice(0, 600) })
    : L('core.delegations.splitOfTheWorkGotOneMore', { to, text: text.replace(/\s+/g, ' ').trim().slice(0, 300) })
}

const cut = (text: string): string =>
  text.length <= RESULT_MAX ? text : `${text.slice(0, RESULT_MAX)}\n\n${L('core.delegations.cutTheRestIsInTheRequests', { textCount: text.length - RESULT_MAX })}`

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
    const head = `- [${codeOf(r.d)}] ${r.to}, ${r.channel}`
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
  const still = open.length ? `\n\n${L('core.delegations.stillGoing')}: ${open.map((o) => `[${codeOf(o.d)}] ${o.to}, ${o.channel}${o.parked ? ` (${L('core.delegations.heldOnAnApprovalThatWaits', { me })})` : ''}`).join('; ')}.` : ''
  const close = returned.some((r) => r.what === 'asking')
    ? ''
    : front
      ? `\n\n${(open.length ? L('core.delegations.tellMeOnlyWhatCameBackNow', { me }) : L('core.delegations.deliverToMeWhatMeAskedTo', { me }))}`
      : `\n\n${L('core.delegations.closeTheSubjectWithMeSay', { hasOpenCount: !!open.length, me })}`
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
    const where = channels.length ? channels.map((c) => `#${c.name}${c.topic ? ` (${c.topic.replace(/\s+/g, ' ').slice(0, 100)})` : ''}`).join(', ') : L('core.delegations.none')
    const under = !mine || direct.has(a.id) ? '' : ` · ${L('core.delegations.under')} ${name(a.reportsTo!)}`
    return `- @${a.handle} · ${describeAgent(a, connectors)}${under} · ${L('core.delegations.channels')}: ${where}`
  }
  const asked = open.filter((d) => d.from === agent.id)
  const going = asked.length
    ? `\n\n${L('core.delegations.yourOpenRequestsWhatAdds')}:\n${asked
        .map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${L('core.delegations.since')} ${clock(d.createdAt)}${d.dueAt ? `, ${L('core.delegations.by2')} ${clock(d.dueAt)}` : ''}${d.asking ? `, ${L('core.delegations.waitingForAnAnswerFromYou')}` : ''}: ${d.text.replace(/\s+/g, ' ').slice(0, 140)}`)
        .join('\n')}`
    : ''
  const apartOpen = (opts.elsewhere ?? []).filter((d: Delegation) => d.from === agent.id && d.state === 'open')
  const apartList = apartOpen.length
    ? `\n\n${L('core.delegations.otherOpenRequestsHereFromAnother', { me })}:\n${apartOpen.map((d: Delegation) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}: ${d.text.replace(/\s+/g, ' ').slice(0, 140)}`).join('\n')}`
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
  const who = (a: Agent): string => `@${a.handle} · ${a.name}${a.role ? `, ${a.role.replace(/\s+/g, ' ').slice(0, 100)}` : ''}`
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
    ? `\n\n${L('core.delegations.requestsThatCameBackHere', { me })}\n${back.map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${d.state === 'done' ? L('core.delegations.finished') : d.state === 'failed' ? L('core.delegations.didNotFinish') : L('core.delegations.wasStopped')}: ${d.text.replace(/\s+/g, ' ').slice(0, 140)}`).join('\n')}`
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
        .map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${L('core.delegations.since')} ${clock(d.createdAt)}${d.dueAt ? `, ${L('core.delegations.by2')} ${clock(d.dueAt)}` : ''}${d.asking ? `, ${L('core.delegations.waitingForAnAnswerFromYou')}` : ''}: ${d.text.replace(/\s+/g, ' ').slice(0, 140)}`)
        .join('\n')}`
    : ''
  const apartOpen = (opts.elsewhere ?? []).filter((d: Delegation) => d.from === agent.id && d.state === 'open')
  const apartList = apartOpen.length
    ? `\n\n${L('core.delegations.otherOpenRequestsHereFromAnother', { me })}:\n${apartOpen.map((d: Delegation) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}: ${d.text.replace(/\s+/g, ' ').slice(0, 140)}`).join('\n')}`
    : ''
  const back = ended.filter((d) => d.from === agent.id && d.state !== 'open').slice(-5)
  const again = back.length
    ? `\n\n${L('core.delegations.requestsThatCameBackHere', { me })}\n${back.map((d) => `- [${codeOf(d)}] ${name(d.to)}, ${channel(d.conversationId)}, ${d.state === 'done' ? L('core.delegations.finished') : d.state === 'failed' ? L('core.delegations.didNotFinish') : L('core.delegations.wasStopped')}: ${d.text.replace(/\s+/g, ' ').slice(0, 140)}`).join('\n')}`
    : ''
  return `${L('core.delegations.team')}\n${how}\n${rows.join('\n')}${going}${apartList}${again}`
}
