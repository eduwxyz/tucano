// Leve with a team, the team when it grows: every colleague by area (the engine's sectors, src/shared/org.ts),
// the search over them, a new area, and, on a colleague's card, whose ok each kind of action waits for
// (src/shared/actions.ts). Worked out without React so it can be tested.
import { L } from '../../../../../shared/lang'
import { actionMode, policyOf, REQUESTER_KINDS, type ActionKind, type ActionRules, type Autonomy } from '../../../../../shared/actions'
import { headsOf, reportsOf, sectorName, sectorOf } from '../../../../../shared/org'
import { isTeam, type Agent, type Person } from '../../../../../shared/types'

// ---------- the team by area ----------

type Member = Pick<Agent, 'id' | 'name' | 'role' | 'archived'> & Partial<Pick<Agent, 'reportsTo' | 'kind' | 'entry' | 'sectorName' | 'sectorDoes'>>

export interface Area<T> {
  head: T // who leads it
  name: string
  solves: string // what it solves, in one line; empty when nobody wrote it
  team: T[] // the head first, then everyone below
}
export interface Org<T> {
  areas: Area<T>[]
  loose: T[] // colleagues in no area
  count: number // every colleague, in an area or not
}

// An area's name: the one written on whoever leads it, else that colleague's name.
export const areaName = (head: Pick<Agent, 'name'> & Partial<Pick<Agent, 'sectorName'>>): string => sectorName(head, L('ui.leve.team.orgData.areaOf'))

export function orgOf<T extends Member>(agents: T[]): Org<T> {
  const team = agents.filter(isTeam)
  const areas = headsOf(agents)
    .filter(isTeam)
    .map((head): Area<T> => ({ head, name: areaName(head), solves: head.sectorDoes?.trim() ?? '', team: [head, ...reportsOf(agents, head.id).filter(isTeam)] }))
  const placed = new Set(areas.flatMap((a) => a.team.map((c) => c.id)))
  return { areas, loose: team.filter((a) => !placed.has(a.id)), count: team.length }
}

// "Joao" finds "João": accents and capitals don't count.
export const fold = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

// The search: by a colleague's name, by what they do, and by area (an area that matches shows everyone in it).
export function searchOrg<T extends Member>(org: Org<T>, q: string): Org<T> {
  const want = fold(q.trim())
  if (!want) return org
  const hit = (c: T): boolean => fold(`${c.name} ${c.role}`).includes(want)
  return {
    areas: org.areas.map((a) => (fold(a.name).includes(want) ? a : { ...a, team: a.team.filter(hit) })).filter((a) => a.team.length > 0),
    loose: org.loose.filter(hit),
    count: org.count
  }
}

// The line under "Todo o time".
export function orgLead(count: number, areas: number): string {
  if (!count) return L('ui.leve.team.orgData.noOneOnTheTeamYet')
  const who = L('ui.leve.team.orgData.countColleagues', { count })
  if (!areas) return `${who}.`
  return L('ui.leve.team.orgData.whoInAreasAreas', { who, areas })
}

// Where a colleague is: their area and whether they lead it. None when they are in no area.
export function areaOf<T extends Member>(agents: T[], id: string): { name: string; leads: boolean } | undefined {
  const head = sectorOf(agents, id)
  return head ? { name: areaName(head), leads: head.id === id } : undefined
}

// The line under a colleague's name: "Contas e cobranças · Financeiro, lidera a área".
export function whereLine<T extends Member>(agents: T[], agent: T): string {
  const area = areaOf(agents, agent.id)
  const where = area ? (area.leads ? L('ui.leve.team.orgData.nameLeadsTheArea', { name: area.name }) : area.name) : ''
  return [agent.role.trim(), where].filter(Boolean).join(' · ')
}

// Who looks after a colleague: the person on it, else whoever owns the Tucano (as the engine reads one with none).
export const keeperOf = (agent: Pick<Agent, 'owner'>, people: Pick<Person, 'id' | 'role'>[]): string | undefined => agent.owner ?? people.find((p) => p.role === 'owner')?.id

// ---------- a new area ----------

// In the engine an area is a colleague with others answering to them. Who may go in a new one: whoever is in
// no area yet. An entry point stays out: it is in no area by choice, and passes work on to all of them.
export const areaCandidates = <T extends Member>(org: Org<T>): T[] => org.loose.filter((a) => a.entry !== true)

export interface NewArea {
  name: string
  solves: string
  head: string // who leads it
  others: string[] // who else is in it: at least one
}

export const newAreaReady = (a: NewArea): boolean => !!a.name.trim() && !!a.head && a.others.some((id) => id !== a.head)

// What saving a new area changes, one colleague at a time: the others answer to whoever leads, and the name
// and what it solves go on whoever leads.
export function newAreaPatches(a: NewArea): { id: string; patch: Partial<Agent> }[] {
  const others = [...new Set(a.others)].filter((id) => id !== a.head)
  return [...others.map((id) => ({ id, patch: { reportsTo: a.head } })), { id: a.head, patch: { sectorName: a.name.trim(), sectorDoes: a.solves.trim() } }]
}

// ---------- when a colleague needs an ok ----------

// The four answers Leve has for a kind of action.
export const OK_STATES = ['alone', 'requester', 'keeper', 'never'] as const
export type OkState = (typeof OK_STATES)[number]

// The kinds Leve shows, in its order. The ones about code (commit, push, pr, merge) and the computer's apps
// stay in Completo.
export const LEVE_KINDS: readonly ActionKind[] = ['send', 'delete', 'publish', 'browser', 'pay']

type Ruled = Pick<Agent, 'actionRules' | 'askRequester' | 'autonomy' | 'outsideGuard'>
type Defaults = { actionRules?: ActionRules; autonomy?: Autonomy; outsideGuard?: boolean }

// What a kind does today: the colleague's own rule, else its level, else the settings' rule and level
// (actionMode). Where nothing decides, these kinds ask, as the normal level always has. An ok that is asked
// goes to whoever asked when the colleague leaves that kind to them, else to whoever looks after the colleague.
// Paying is never left to whoever asked.
export function okState(kind: ActionKind, agent: Ruled, settings: Defaults): OkState {
  const mode = actionMode(kind, policyOf(agent, settings))
  if (mode === 'auto') return 'alone'
  if (mode === 'off') return 'never'
  return kind !== 'pay' && !!agent.askRequester?.includes(kind) ? 'requester' : 'keeper'
}

// What a kind the level alone lets through does for someone who doesn't look after the colleague ("no guardrails"
// is its keeper's): their ok or the keeper's. Undefined: the same for everyone.
export function okForOthers(kind: ActionKind, agent: Ruled, settings: Defaults): 'requester' | 'keeper' | undefined {
  if (okState(kind, agent, settings) !== 'alone' || actionMode(kind, policyOf(agent, settings, true)) === 'auto') return undefined
  return kind !== 'pay' && agent.askRequester?.includes(kind) ? 'requester' : 'keeper'
}

// What a row lets the person pick. Paying: only whoever looks after the colleague.
export const okChoices = (kind: ActionKind): readonly OkState[] => (kind === 'pay' ? ['keeper'] : OK_STATES)

// Whether "does it alone" still asks after the colleague read something from outside (the guard, on unless turned off).
export const guardOn = (agent: Ruled, settings: Defaults): boolean => policyOf(agent, settings).guard !== false

// What picking a state saves: the colleague's own rule for that kind, written out so it holds whatever the
// level becomes, and whether that kind's ok is left to whoever asked.
export function okPatch(kind: ActionKind, next: OkState, agent: Pick<Agent, 'actionRules' | 'askRequester'>): { actionRules: ActionRules; askRequester: ActionKind[] } {
  const state: OkState = kind === 'pay' && next === 'requester' ? 'keeper' : next
  const actionRules: ActionRules = { ...(agent.actionRules ?? {}), [kind]: state === 'alone' ? 'auto' : state === 'never' ? 'off' : 'ask' }
  const asked = new Set(agent.askRequester ?? [])
  if (state === 'requester') asked.add(kind)
  else asked.delete(kind)
  return { actionRules, askRequester: REQUESTER_KINDS.filter((k) => asked.has(k)) }
}

// ---------- the words ----------

export const okLabel = (s: OkState): string =>
  ({
    alone: L('ui.leve.team.orgData.doesItAlone'),
    requester: L('ui.leve.team.orgData.asksWhoeverAsked'),
    keeper: L('ui.leve.team.orgData.asksWhoLooksAfterIt'),
    never: L('ui.leve.team.orgData.never')
  })[s]

export const kindWords = (k: ActionKind): string =>
  k === 'send'
    ? L('ui.leve.team.orgData.sendEmailAndMessages')
    : k === 'delete'
      ? L('ui.leve.team.orgData.delete')
      : k === 'publish'
        ? L('ui.leve.team.orgData.publishOrPutOnline')
        : k === 'browser'
          ? L('ui.leve.team.orgData.clickWithNoWayBackInTheBrowser')
          : L('ui.leve.team.orgData.payOrTransfer')

// What a state means for a kind, in one line. `name`: the colleague's. `guard`: with it on, what goes out
// after reading something from outside asks first even where the rule says alone.
// `others`: whose ok someone who doesn't look after the colleague waits for (okForOthers).
export function okMeans(kind: ActionKind, state: OkState, name: string, guard = true, others?: 'requester' | 'keeper'): string {
  const outside = (guard ? L('ui.leve.team.orgData.afterReadingSomethingFrom') : '') + (others === 'keeper' ? L('ui.leve.team.orgData.forOthersItAsks') : others ? L('ui.leve.team.orgData.forOthersTheyConfirm') : '')
  if (kind === 'pay') {
    if (state === 'alone') return L('ui.leve.team.orgData.namePaysWithoutAskingAnyone', { name }) + outside
    if (state === 'never') return L('ui.leve.team.orgData.nameNeverPaysAnything', { name })
    return L('ui.leve.team.orgData.payingIsAlwaysWithWhoever')
  }
  if (kind === 'send') {
    if (state === 'alone') return L('ui.leve.team.orgData.sendsWithoutAskingAnyone') + outside
    if (state === 'requester') return L('ui.leve.team.orgData.whoeverAskedReadsItFirst')
    if (state === 'keeper') return L('ui.leve.team.orgData.waitsForTheOkOfWhoeverLooks')
    return L('ui.leve.team.orgData.nameSendsNothingOut', { name })
  }
  if (kind === 'delete') {
    if (state === 'alone') return L('ui.leve.team.orgData.deletesWithoutAskingAnyone') + outside
    if (state === 'requester') return L('ui.leve.team.orgData.whoeverAskedConfirmsBefore')
    if (state === 'keeper') return L('ui.leve.team.orgData.waitsForTheOkOfWhoeverLooks2')
    return L('ui.leve.team.orgData.nameNeverDeletesAnything', { name })
  }
  if (kind === 'publish') {
    if (state === 'alone') return L('ui.leve.team.orgData.publishesWithoutAskingAnyone') + outside
    if (state === 'requester') return L('ui.leve.team.orgData.whoeverAskedConfirmsBefore2')
    if (state === 'keeper') return L('ui.leve.team.orgData.waitsForTheOkOfWhoeverLooks3')
    return L('ui.leve.team.orgData.nameNeverPublishesAnything', { name })
  }
  if (state === 'alone') return L('ui.leve.team.orgData.clicksWithoutAskingAnyone') + outside
  if (state === 'requester') return L('ui.leve.team.orgData.whoeverAskedConfirmsBefore3')
  if (state === 'keeper') return L('ui.leve.team.orgData.waitsForTheOkOfWhoeverLooks4')
  return L('ui.leve.team.orgData.nameNeverMakesThatClick', { name })
}
