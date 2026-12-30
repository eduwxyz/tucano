// When no one on the team does what the person asked, the Tuca doesn't say it can't be done, and doesn't
// make a colleague nobody asked for: he does it himself. He is born with the web and a computer of his own
// (an isolated container), and reads every service an admin connected (tucaReach): for that he only says
// what he will do (do_it_myself), which goes straight through and is counted. Writing to a service is
// what he asks leave for, saying what he will use. The question is a card like any other (src/shared/questions.ts) with three answers: this
// once, from now on for that kind of thing, or a colleague instead. What the person allowed is kept as
// theirs (a leave), never on him: each person's Tuca has only what that person let him, and for a reply
// he works with it as if it were his own (withLeaves). A kind of thing he keeps doing himself is worth a
// colleague: at the third time he is told to suggest one.
// A colleague who did not finish their part is the one case of team work he may ask leave for (`instead`):
// the card then has two answers, this once or wait for them. Never "from now on": that would have him do
// that colleague's kind of work for good, with the colleague back.
import { randomUUID } from 'node:crypto'
import { cut } from '../shared/cut'
import { L } from '../shared/lang'
import type { Answer, Decision } from '../shared/questions'
import type { Agent, Connector, GrantLevel, LeaveAsk, TucaLeave } from '../shared/types'
import type { ToolDef } from './gateway'
import { nodeOf } from '../shared/node-link'

export const SUGGEST_AT = 3 // times the same kind of thing came to him before he suggests a colleague for it
const WHAT_MAX = 140 // the question is read at a glance (MAX_QUESTION_LENGTH), with its opening
const KIND_MAX = 60

export const DO_IT_MYSELF: ToolDef = {
  name: 'do_it_myself',
  get description() {
    return L('core.tucaLeave.saysYouWillDoYourselfAPiece')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        what: { type: 'string', maxLength: WHAT_MAX, description: L('core.tucaLeave.whatYouWillDoInOneSentence') },
        kind: { type: 'string', maxLength: KIND_MAX, description: L('core.tucaLeave.kindOfThingInAFewWordsAnd') },
        web: { type: 'boolean', description: L('core.tucaLeave.whetherYouWillSearchAndRead') },
        instead_of: { type: 'string', description: L('core.tucaLeave.onlyWhenThePartWasAColleagues') },
        connectors: {
          type: 'array',
          description: L('core.tucaLeave.systemsYouWillUseFromThe'),
          items: { type: 'object', properties: { connector: { type: 'string' }, level: { type: 'string', enum: ['read', 'write'] } }, required: ['connector'] }
        }
      },
      required: ['what', 'kind']
    }
  }
}

// "Pesquisa de Preços " and "pesquisa de precos" are the same kind of thing. Letters and digits of any
// script count (a kind named in another alphabet is still a kind); the rest is spacing.
export const kindKey = (kind: string): string =>
  kind
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

// A do_it_myself call as what it asks leave for, or what to fix. `admin`: whether the person he works for
// may give access to a connector at all (a member can't: that is an admin's, like any agent's connectors).
// `unfinished`: the colleagues whose part did not get done in this conversation, by name. Only in the place
// of one of them may he ask leave for work the team does.
export function leaveFrom(args: Record<string, unknown>, ctx: { connectors: Connector[]; admin: boolean; unfinished?: string[] }): { ask?: LeaveAsk; error?: string } {
  const text = (k: string, max: number): string => (typeof args[k] === 'string' ? cut((args[k] as string).replace(/\s+/g, ' ').trim(), max).text : '')
  const what = text('what', WHAT_MAX)
  const kind = text('kind', KIND_MAX)
  if (!what || !kindKey(kind)) return { error: L('core.tucaLeave.missingOQueWhatYouWillDo') }
  const whose = text('instead_of', 80)
  const instead = whose ? (ctx.unfinished ?? []).find((n) => kindKey(n) === kindKey(whose)) : undefined
  if (whose && !instead)
    return {
      error: L('core.tucaLeave.whoseLeftNoPartUnfinished', { whose })
    }
  const grants: Record<string, GrantLevel> = {}
  const unknown: string[] = []
  for (const c of Array.isArray(args['connectors']) ? (args['connectors'] as unknown[]) : []) {
    const r = (c ?? {}) as Record<string, unknown>
    const wanted = String(r['connector'] ?? '').trim()
    if (/^(?:a )?(?:web|internet)$/i.test(wanted)) continue // the web is its own argument: said here, it is only ignored
    const found = ctx.connectors.find((x) => x.name.toLowerCase() === wanted.toLowerCase())
    if (!found) unknown.push(wanted)
    else grants[found.id] = r['level'] === 'write' ? 'read_write' : 'read'
  }
  if (unknown.length) {
    const names = unknown.map((u) => `"${u}"`).join(', ')
    return {
      error: L('core.tucaLeave.theresNoConnectorNamesUse', { names })
    }
  }
  if (Object.keys(grants).length && !ctx.admin)
    return {
      error: L('core.tucaLeave.personYoureHelpingIsntAn')
    }
  const web = args['web'] === true || (Array.isArray(args['connectors']) && (args['connectors'] as unknown[]).some((c) => /^(?:a )?(?:web|internet)$/i.test(String((c as Record<string, unknown> | null)?.['connector'] ?? '').trim())))
  return { ask: { kind, what, ...(web ? { web: true } : {}), ...(Object.keys(grants).length ? { grants } : {}), ...(instead ? { instead } : {}) } }
}

// What a leave lets him use, as people read it: "a web, Gmail (leitura)".
export function leaveTools(ask: Pick<LeaveAsk, 'web' | 'grants'>, connectors: Pick<Connector, 'id' | 'name'>[]): string {
  const list = [
    ...(ask.web ? [L('core.tucaLeave.web')] : []),
    ...Object.entries(ask.grants ?? {}).map(([id, g]) => `${connectors.find((c) => c.id === id)?.name ?? L('core.tucaLeave.removedConnector')} (${g === 'read_write' ? L('core.tucaLeave.readAndWrite') : L('core.tucaLeave.read')})`)
  ]
  return list.join(', ') || L('core.tucaLeave.nothingButWriting')
}

// The three answers, in the order the card shows them: what `leaveChoice` reads back. In a colleague's
// place there are two: this once, or wait for them.
export type LeaveChoice = 'once' | 'always' | 'colleague' | 'wait'
const CHOICES: LeaveChoice[] = ['once', 'always', 'colleague']
const INSTEAD: LeaveChoice[] = ['once', 'wait']
const labels = (): string[] => [L('core.tucaLeave.goAhead'), L('core.tucaLeave.goAheadAndNoNeedToAskAgain'), L('core.tucaLeave.idRatherHaveAColleagueFor')]
const waitLabel = (): string => L('core.tucaLeave.idRatherWait')

// The card: one decision, the first answer recommended (the card goes on with it in one click).
export function leaveDecision(ask: LeaveAsk, connectors: Pick<Connector, 'id' | 'name'>[]): Decision {
  const [once, always, colleague] = labels()
  if (ask.instead)
    return {
      question: cut(`${L('core.tucaLeave.insteadDidNotFinishMayIDo', { instead: ask.instead })} ${ask.what}`, 200).text,
      kind: 'single',
      options: [
        { label: once!, description: cut(L('core.tucaLeave.thisOnceIllUseLeavetools', { leaveTools: leaveTools(ask, connectors) }), 200).text, recommended: true },
        { label: waitLabel(), description: cut(L('core.tucaLeave.itStaysWithInsteadJustAsk', { instead: ask.instead }), 200).text }
      ]
    }
  return {
    question: cut(`${L('core.tucaLeave.noOneOnTheTeamDoesThisYet')} ${ask.what}`, 200).text,
    kind: 'single',
    options: [
      { label: once!, description: cut(L('core.tucaLeave.thisOnceIllUseLeavetools', { leaveTools: leaveTools(ask, connectors) }), 200).text, recommended: true },
      { label: always!, description: cut(L('core.tucaLeave.itHoldsForKind', { kind: ask.kind }), 200).text },
      { label: colleague!, description: L('core.tucaLeave.iBuildAColleagueWithThis') }
    ]
  }
}

// Which of the three the person picked: on the card (the option's index), or by writing its words (a phone,
// a harness). Anything else they wrote is just their message: nothing is allowed by it.
// A pick sent together with something written in the field allows nothing either: what they wrote may narrow
// or take back what they picked ("só desta vez", "sem o Linear"), and he reads both and asks again.
// `instead`: the card asked in a colleague's place, with its two answers; no other one is read from it.
export function leaveChoice(answers: (Answer | null)[] | undefined, typed: string, instead = false): LeaveChoice | undefined {
  const choices = instead ? INSTEAD : CHOICES
  const picked = answers?.[0]?.chosen
  const said = typed.trim().replace(/[.!\s]+$/, '').toLowerCase()
  if (!said) return picked?.length === 1 && !answers?.[0]?.other ? choices[picked[0]!] : undefined
  // In either language: the card may have been drawn in one and answered from an app in the other.
  const all: [LeaveChoice, string][] = [
    ['once', 'Pode fazer'],
    ['once', 'Go ahead'],
    ['always', 'Pode, e não precisa perguntar de novo pra esse tipo de coisa'],
    ['always', 'Go ahead, and no need to ask again for this kind of thing'],
    ['colleague', 'Prefiro um colega pra isso'],
    ['colleague', "I'd rather have a colleague for this"],
    ['wait', 'Prefiro esperar'],
    ['wait', "I'd rather wait"]
  ]
  const found = all.find(([, label]) => label.toLowerCase() === said)?.[0]
  return found && choices.includes(found) ? found : undefined
}

// A leave made from what was asked and how it was answered. `conversationId`: where it holds, for "this once".
export function newLeave(ask: LeaveAsk, person: string, choice: 'once' | 'always', conversationId: string, at = Date.now()): TucaLeave {
  return { id: randomUUID(), person, ...(choice === 'once' ? { conversationId } : {}), kind: ask.kind, what: ask.what, ...(ask.web ? { web: true } : {}), ...(ask.grants ? { grants: ask.grants } : {}), ...(ask.instead ? { instead: ask.instead } : {}), uses: 1, at }
}

// The leaves that hold in a conversation: the ones for good, and the ones given there.
export const leavesFor = (leaves: TucaLeave[], conversationId: string): TucaLeave[] => leaves.filter((l) => !l.conversationId || l.conversationId === conversationId)

// A connector is an admin's to give, and only while they are one: what a person allowed when they could
// holds no connector once they can't (demoted since). The web, anyone gives.
export const forRole = <T extends Pick<LeaveAsk, 'grants'>>(leaves: T[], admin: boolean): T[] => (admin ? leaves : leaves.map(({ grants: _g, ...rest }) => rest as T))

const reaches = (l: Pick<TucaLeave, 'web' | 'grants'>, ask: Pick<LeaveAsk, 'web' | 'grants'>): boolean =>
  (!ask.web || !!l.web) && Object.entries(ask.grants ?? {}).every(([id, g]) => l.grants?.[id] === 'read_write' || (g === 'read' && l.grants?.[id] === 'read'))

// The leave that already covers what he asks now: the same kind of thing, using nothing more than was allowed.
// One given for good comes before one given in this conversation. One given in a colleague's place covers
// nothing after it: that kind of thing is the colleague's, and the next time is asked again.
export function covering(leaves: TucaLeave[], ask: LeaveAsk): TucaLeave | undefined {
  const same = leaves.filter((l) => !l.instead && kindKey(l.kind) === kindKey(ask.kind) && reaches(l, ask))
  return same.find((l) => !l.conversationId) ?? same[0]
}

// How many times this kind of thing came to him and he did it himself, for this person. Not what he did in
// a colleague's place: someone on the team already does that.
export const timesDone = (leaves: TucaLeave[], kind: string): number => leaves.filter((l) => !l.instead && kindKey(l.kind) === kindKey(kind)).reduce((n, l) => n + l.uses, 0)

// Whether it is time to suggest a colleague for this kind of thing: it came SUGGEST_AT times, and he
// wasn't told before (once is enough: a suggestion at every request would be nagging).
export const shouldSuggest = (leaves: TucaLeave[], kind: string): boolean => timesDone(leaves, kind) >= SUGGEST_AT && !leaves.some((l) => kindKey(l.kind) === kindKey(kind) && l.suggested)

export const suggestNote = (kind: string, times: number, me: string): string =>
  L('core.tucaLeave.thisIsTheTimesThTimeMeAsks', { times, me, kind, times2: !(times === 1) ? (times === 2) : undefined, times3: !(times === 1) && !(times === 2) ? (times === 3) : undefined })

// What the Tuca has without asking: reading every connector, while the person he works for is an admin
// (who gives connectors at all). The web and his own computer are on him from birth. Only for the reply.
export function tucaReach(agent: Agent, connectors: Pick<Connector, 'id' | 'url'>[], admin: boolean): Agent {
  if (agent.kind !== 'tuca' || !admin) return agent
  const grants: Record<string, GrantLevel> = { ...agent.grants }
  // Not a computer someone lent to this server: its person picks which agents reach it, and never the Tuca.
  for (const c of connectors) if (!nodeOf(c.url)) grants[c.id] ??= 'read'
  return { ...agent, grants }
}

// Whether an ask needs no card: nothing more than what he has without asking, and not in a colleague's place
// (that one is the person's to choose: him this once, or wait).
export const freeAsk = (ask: LeaveAsk, ctx: { admin: boolean; web: boolean }): boolean => !ask.instead && (!ask.web || ctx.web) && Object.values(ask.grants ?? {}).every((g) => g === 'read' && ctx.admin)

// The record of a kind of thing he did with what he has anyway: kept to count it (a colleague is suggested at
// the third time), never shown as something the person allowed.
export function freeLeave(ask: LeaveAsk, person: string, at = Date.now()): TucaLeave {
  return { id: randomUUID(), person, kind: ask.kind, what: ask.what, ...(ask.web ? { web: true as const } : {}), ...(ask.grants ? { grants: ask.grants } : {}), free: true, uses: 1, at }
}

// The Tuca as he works for this person in this reply: with the web and the connectors their leaves give.
// Only for the reply: nothing of it is saved on him.
export function withLeaves(agent: Agent, leaves: TucaLeave[]): Agent {
  if (!leaves.length) return agent
  const grants: Record<string, GrantLevel> = { ...agent.grants }
  for (const l of leaves) for (const [id, g] of Object.entries(l.grants ?? {})) if (grants[id] !== 'read_write') grants[id] = g
  return { ...agent, web: agent.web === true || leaves.some((l) => l.web), grants }
}

// What he is told when the person answers the card: what to do next, in so many words.
export function leaveTask(ask: LeaveAsk, choice: LeaveChoice, ctx: { me: string; connectors: Pick<Connector, 'id' | 'name'>[]; suggest?: number }): string {
  const tools = leaveTools(ask, ctx.connectors)
  const me = ctx.me
  if (choice === 'wait')
    return L('core.tucaLeave.meWouldRatherWaitForInstead', { me, instead: ask.instead ?? '' })
  if (choice === 'colleague')
    return L('core.tucaLeave.meWouldRatherHaveAColleague', { me, what: ask.what, tools })
  const scope =
    choice === 'always'
      ? L('core.tucaLeave.meLetYouDoThisYourselfAnd', { me, kind: ask.kind })
      : ask.instead
        ? L('core.tucaLeave.meLetYouDoThisYourselfThis', { me, instead: ask.instead })
        : L('core.tucaLeave.meLetYouDoThisYourselfThis2', { me })
  return `${scope}: "${ask.what}". ${L('core.tucaLeave.youAlreadyHaveWhatYouAsked', { tools })}${ctx.suggest ? suggestNote(ask.kind, ctx.suggest, me) : ''}`
}

// What he sees of his leaves in a conversation (live: it changes when the person answers a card or takes one back).
export function leaveSection(leaves: TucaLeave[], ctx: { me: string; conversationId: string; connectors: Pick<Connector, 'id' | 'name'>[] }): string {
  const { me } = ctx
  const row = (l: TucaLeave): string => `- ${l.kind} · ${L('core.tucaLeave.using')}: ${leaveTools(l, ctx.connectors)}${l.uses > 1 ? L('core.tucaLeave.doneUsesTimes', { uses: l.uses }) : ''}`
  // What was given in a colleague's place is no kind of thing he may do himself: it is not listed.
  const standing = leaves.filter((l) => !l.conversationId && !l.instead && !l.free)
  const here = leaves.filter((l) => l.conversationId === ctx.conversationId && !l.instead && !l.free)
  const head = L('core.tucaLeave.whatYouMayDoYourself')
  if (!standing.length && !here.length)
    return `${head}\n${L('core.tucaLeave.nothingBeyondWhatYouAlready')}`
  return [
    head,
    standing.length &&
      `${L('core.tucaLeave.meAlreadyAllowedTheseWith', { me })}\n${standing.map(row).join('\n')}`,
    here.length && `${L('core.tucaLeave.inThisConversationOnly')}:\n${here.map(row).join('\n')}`,
    L('core.tucaLeave.anyOtherKindOfThingNoOne'),
    L('core.tucaLeave.ifWhoeverDoesItOnTheTeam', { me })
  ]
    .filter(Boolean)
    .join('\n')
}
