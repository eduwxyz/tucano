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
export const areaName = (head: Pick<Agent, 'name'> & Partial<Pick<Agent, 'sectorName'>>): string => sectorName(head, L('Área de', 'Area of'))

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
  if (!count) return L('Ainda não tem ninguém no time.', 'No one on the team yet.')
  const who = L(`${count} ${count === 1 ? 'colega' : 'colegas'}`, `${count} ${count === 1 ? 'colleague' : 'colleagues'}`)
  if (!areas) return `${who}.`
  return L(`${who} em ${areas} ${areas === 1 ? 'área' : 'áreas'}.`, `${who} in ${areas} ${areas === 1 ? 'area' : 'areas'}.`)
}

// Where a colleague is: their area and whether they lead it. None when they are in no area.
export function areaOf<T extends Member>(agents: T[], id: string): { name: string; leads: boolean } | undefined {
  const head = sectorOf(agents, id)
  return head ? { name: areaName(head), leads: head.id === id } : undefined
}

// The line under a colleague's name: "Contas e cobranças · Financeiro, lidera a área".
export function whereLine<T extends Member>(agents: T[], agent: T): string {
  const area = areaOf(agents, agent.id)
  const where = area ? (area.leads ? L(`${area.name}, lidera a área`, `${area.name}, leads the area`) : area.name) : ''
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
    alone: L('Faz sozinho', 'Does it alone'),
    requester: L('Pede a quem pediu', 'Asks whoever asked'),
    keeper: L('Pede a quem cuida', 'Asks who looks after it'),
    never: L('Nunca', 'Never')
  })[s]

export const kindWords = (k: ActionKind): string =>
  k === 'send'
    ? L('Mandar e-mail e mensagem', 'Send email and messages')
    : k === 'delete'
      ? L('Apagar', 'Delete')
      : k === 'publish'
        ? L('Publicar ou colocar no ar', 'Publish or put online')
        : k === 'browser'
          ? L('Clique sem volta no navegador', 'A click with no way back in the browser')
          : L('Pagar ou transferir', 'Pay or transfer')

// What a state means for a kind, in one line. `name`: the colleague's. `guard`: with it on, what goes out
// after reading something from outside asks first even where the rule says alone.
export function okMeans(kind: ActionKind, state: OkState, name: string, guard = true): string {
  const outside = guard ? L(' Depois de ler algo de fora, pede antes.', ' After reading something from outside, it asks first.') : ''
  if (kind === 'pay') {
    if (state === 'alone') return L(`${name} paga sem perguntar a ninguém.`, `${name} pays without asking anyone.`) + outside
    if (state === 'never') return L(`${name} nunca paga nada.`, `${name} never pays anything.`)
    return L('Pagar é sempre com quem cuida.', 'Paying is always with whoever looks after it.')
  }
  if (kind === 'send') {
    if (state === 'alone') return L('Manda sem perguntar a ninguém.', 'Sends without asking anyone.') + outside
    if (state === 'requester') return L('Quem pediu lê antes e diz se pode mandar.', 'Whoever asked reads it first and says whether it can go.')
    if (state === 'keeper') return L('Espera o ok de quem cuida antes de mandar.', 'Waits for the ok of whoever looks after it before sending.')
    return L(`${name} não manda nada pra fora.`, `${name} sends nothing out.`)
  }
  if (kind === 'delete') {
    if (state === 'alone') return L('Apaga sem perguntar a ninguém.', 'Deletes without asking anyone.') + outside
    if (state === 'requester') return L('Quem pediu confirma antes de apagar.', 'Whoever asked confirms before it deletes.')
    if (state === 'keeper') return L('Espera o ok de quem cuida antes de apagar.', 'Waits for the ok of whoever looks after it before deleting.')
    return L(`${name} nunca apaga nada.`, `${name} never deletes anything.`)
  }
  if (kind === 'publish') {
    if (state === 'alone') return L('Publica sem perguntar a ninguém.', 'Publishes without asking anyone.') + outside
    if (state === 'requester') return L('Quem pediu confirma antes de publicar.', 'Whoever asked confirms before it publishes.')
    if (state === 'keeper') return L('Espera o ok de quem cuida antes de publicar.', 'Waits for the ok of whoever looks after it before publishing.')
    return L(`${name} nunca publica nada.`, `${name} never publishes anything.`)
  }
  if (state === 'alone') return L('Clica sem perguntar a ninguém.', 'Clicks without asking anyone.') + outside
  if (state === 'requester') return L('Quem pediu confirma antes do clique.', 'Whoever asked confirms before the click.')
  if (state === 'keeper') return L('Espera o ok de quem cuida antes do clique.', 'Waits for the ok of whoever looks after it before the click.')
  return L(`${name} nunca dá esse clique.`, `${name} never makes that click.`)
}
