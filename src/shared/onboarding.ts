// The guided first run, as data and plain rules: the goals the Tuca offers and the agent each one
// starts (no model call, so the person never waits on one), which AI is ready, the models picked for
// the work behind the scenes, and the missions that make the sidebar grow on a new install.
import { L } from './lang'
import { codexValue, customModel, ENGINE_IDS, MODELS, type AgentColor, type EngineId, type EngineStatus, type Settings } from './types'
import type { Autonomy } from './actions'

// ---------- the goals ----------

export const GOAL_IDS = ['week', 'research', 'write', 'customers', 'sheets', 'code'] as const
export type GoalId = (typeof GOAL_IDS)[number]

export interface Goal {
  id: GoalId | 'own' // own: the person's own words, matched to none
  title: string // the tile
  name: string // the agent's
  role: string // short, for the sidebar
  tagline: string // under the name, as the person reads it ("Organiza a sua semana")
  color: AgentColor
  web: boolean
  instructions: string
  does: string[] // what it does, in plain words, one line each (how far it goes alone is chosen apart)
  task: string // the first message, after its @
  connector?: { id: string; label: string } // a catalog entry worth offering, optional: only one that signs in with one click in the browser (no app, token or address of the person's own)
}

export const GOALS = (): Goal[] => [
  {
    id: 'week',
    title: L('shared.onboarding.organizeMyWeek'),
    name: 'Lia',
    role: L('shared.onboarding.planning'),
    tagline: L('shared.onboarding.organizesYourWeek'),
    color: 'violet',
    web: true,
    instructions: L('shared.onboarding.youHelpThePersonOrganize'),
    does: [L('shared.onboarding.plansYourWeekFromWhatYou'), L('shared.onboarding.searchesTheWebWhenItNeeds'), L('shared.onboarding.asksYouWhenItIsntSure')],
    task: L('shared.onboarding.helpMePlanMyWeekFirstAsk'),
    connector: { id: 'todoist', label: L('shared.onboarding.seeYourTodoistTasks') }
  },
  {
    id: 'research',
    title: L('shared.onboarding.researchAndSummarize'),
    name: 'Iris',
    role: L('shared.onboarding.research'),
    tagline: L('shared.onboarding.researchesAndSumsUpForYou'),
    color: 'sky',
    web: true,
    instructions: L('shared.onboarding.youSearchTheWebBeforeAnswering'),
    does: [L('shared.onboarding.searchesTheWebAndReadsThe'), L('shared.onboarding.sumsUpInShortPointsWithThe'), L('shared.onboarding.saysWhenItFoundNothingReliable')],
    task: L('shared.onboarding.whatWereThe3MostImportant')
  },
  {
    id: 'write',
    title: L('shared.onboarding.writeEmailsAndPosts'),
    name: 'Nina',
    role: L('shared.onboarding.writing'),
    tagline: L('shared.onboarding.writesEmailsAndPostsInYour'),
    color: 'rose',
    web: true,
    instructions: L('shared.onboarding.youWriteEmailsPostsAndCopy'),
    does: [L('shared.onboarding.writesReadyToUseDrafts'), L('shared.onboarding.adjustsTheToneToWhatYouAsk'), L('shared.onboarding.asksYouWhoTheTextIsFor')],
    task: L('shared.onboarding.helpMeWriteAnEmailFirstAsk'),
    connector: { id: 'notion', label: L('shared.onboarding.readYourNotionPages') }
  },
  {
    id: 'customers',
    title: L('shared.onboarding.replyToCustomers'),
    name: 'Duda',
    role: L('shared.onboarding.support'),
    tagline: L('shared.onboarding.helpsYouReplyToYourCustomers'),
    color: 'teal',
    web: false,
    instructions: L('shared.onboarding.youHelpThePersonReplyToCustomers'),
    does: [L('shared.onboarding.writesReadyRepliesForYour'), L('shared.onboarding.asksWhenAPieceOfInformation'), L('shared.onboarding.learnsYourBrandsWayOfTalking')],
    task: L('shared.onboarding.helpMeReplyToMyCustomers')
  },
  {
    id: 'sheets',
    title: L('shared.onboarding.handleSpreadsheets'),
    name: 'Theo',
    role: L('shared.onboarding.spreadsheets'),
    tagline: L('shared.onboarding.looksAfterYourSpreadsheets'),
    color: 'amber',
    web: false,
    instructions: L('shared.onboarding.youHelpWithSpreadsheetsOrganizing'),
    does: [L('shared.onboarding.buildsFormulasAndDoesThe'), L('shared.onboarding.showsHowItGotEachNumber'), L('shared.onboarding.warnsYouWhenTheDataLooks')],
    task: L('shared.onboarding.helpMeWithASpreadsheetFirst')
  },
  {
    id: 'code',
    title: L('shared.onboarding.code'),
    name: 'Leo',
    role: L('shared.onboarding.code2'),
    tagline: L('shared.onboarding.codesWithYou'),
    color: 'indigo',
    web: true,
    instructions: L('shared.onboarding.youHelpWithCodeArchitecture'),
    does: [L('shared.onboarding.explainsWritesAndReviews'), L('shared.onboarding.describesThePlanBeforeAnything'), L('shared.onboarding.looksUpTheDocsWhenItNeeds')],
    task: L('shared.onboarding.helpMeWithAProjectFirstAsk'),
    connector: { id: 'linear', label: L('shared.onboarding.seeYourLinearIssues') }
  }
]

export const goalById = (id: string): Goal | undefined => GOALS().find((g) => g.id === id)

// Words that point to each goal, without accents, in both languages: the person's own words go to the
// goal they name most; none, and they get a helper made from what they said.
const WORDS: Record<GoalId, string[]> = {
  week: ['semana', 'agenda', 'calendar', 'organiz', 'tarefa', 'compromisso', 'lembr', 'prazo', 'rotina', 'planej', 'week', 'schedule', 'task', 'remind', 'deadline', 'planning'],
  research: ['pesquis', 'resum', 'noticia', 'estud', 'compar', 'descobr', 'research', 'summar', 'news', 'study', 'compare', 'find out', 'learn'],
  write: ['escrev', 'e-mail', 'email', 'post', 'texto', 'linkedin', 'newsletter', 'artigo', 'legenda', 'write', 'blog', 'article', 'caption', 'copy'],
  customers: ['client', 'atend', 'respond', 'whatsapp', 'instagram', 'loja', 'venda', 'suporte', 'pedido', 'customer', 'support', 'reply', 'store', 'shop', 'order', 'sales'],
  sheets: ['planilh', 'excel', 'sheets', 'tabela', 'financ', 'orcamento', 'gasto', 'numero', 'spreadsheet', 'table', 'budget', 'expense', 'invoice', 'numbers'],
  code: ['program', 'codigo', 'bug', 'site', 'aplicativo', 'deploy', 'github', 'script', 'code', 'coding', 'software', 'api', 'app']
}

const plain = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// The goal the person's words name most (ties go to the first in the list), or none. A word counts
// at the start of one of theirs ("organiz" in "organizar"), never inside another ("app" in "happy").
export function goalFromText(text: string): GoalId | undefined {
  const t = plain(text)
  const has = (w: string): boolean => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t)
  let best: GoalId | undefined
  let score = 0
  for (const id of GOAL_IDS) {
    const n = WORDS[id].filter(has).length
    if (n > score) (best = id), (score = n)
  }
  return best
}

// What the person typed, as an agent: the goal it names, with their words added to what it knows and
// sent as its first task; matched to nothing, a helper that starts from those words.
export function goalForText(text: string): Goal {
  const said = text.trim().replace(/\s+/g, ' ')
  const id = goalFromText(said)
  const base = id ? goalById(id)! : ownGoal()
  const note = L('shared.onboarding.whatThePersonSaidTheyNeed', { said })
  return { ...base, instructions: `${base.instructions}\n${note}`, task: firstTaskFrom(said) }
}

const ownGoal = (): Goal => ({
  id: 'own',
  title: '',
  name: 'Bia',
  role: L('shared.onboarding.assistant'),
  tagline: L('shared.onboarding.helpsWithWhatYouAsked'),
  color: 'green',
  web: true,
  instructions: L('shared.onboarding.youHelpThePersonWithWhat'),
  does: [L('shared.onboarding.helpsWithWhatYouAsked'), L('shared.onboarding.searchesTheWebWhenItNeeds'), L('shared.onboarding.asksYouWhenItIsntSure')],
  task: ''
})

// The first message from what the person said: lower-case start (it follows the @), and a nudge to ask first.
function firstTaskFrom(said: string): string {
  const s = said.replace(/[.!?…]+$/, '')
  const body = s ? s[0]!.toLowerCase() + s.slice(1) : ''
  return body ? `${body}. ${L('shared.onboarding.beforeYouStartAskMeWhatever')}` : ''
}

// ---------- the AI ----------

// Whether the agents have something to think with yet: still being checked, ready, or nothing.
export type AiState = 'checking' | 'ready' | 'none'

export function aiState(engines: Record<EngineId, EngineStatus>): AiState {
  const all = ENGINE_IDS.map((e) => engines[e])
  if (all.some((s) => s.loggedIn && !s.soon && !s.off)) return 'ready'
  return all.some((s) => s.checking) ? 'checking' : 'none'
}

// Installed but not signed in (Codex runs on a login of Tucano's own): one click away.
export const needsSignIn = (engines: Record<EngineId, EngineStatus>): EngineId[] => (['claude', 'codex'] as const).filter((e) => engines[e].installed && !engines[e].loggedIn && !engines[e].soon)

// The models for the two small jobs behind the scenes (who replies in a channel, and memory),
// picked for the person: the fastest one of a ready harness. A gateway names its own models,
// so there the person picks (undefined).
const FAST = /haiku|mini|flash|lite|fast|luna|spark|small/i
export const isFastModel = (id: string): boolean => FAST.test(id)

export function backgroundModel(engines: Record<EngineId, EngineStatus>, listed: Partial<Record<EngineId, string[]>> = {}): string | undefined {
  const ready = (e: EngineId): boolean => engines[e].loggedIn && !engines[e].soon && !engines[e].off && engines[e].route !== 'gateway'
  if (ready('claude')) return 'haiku'
  if (ready('codex')) {
    const catalog = listed.codex ?? []
    const fast = catalog.find((m) => FAST.test(m)) ?? catalog[0]
    return fast ? codexValue(fast) : MODELS.find((m) => m.engine === 'codex')!.id
  }
  for (const e of ENGINE_IDS) {
    if (e === 'claude' || e === 'codex' || !ready(e)) continue
    const models = listed[e] ?? []
    const pick = models.find((m) => FAST.test(m)) ?? models[0]
    if (pick) return customModel(e, pick)
  }
  return undefined
}

// The agent's own model: the everyday one of the first ready harness on a plan, or the first it lists.
export function agentModel(engines: Record<EngineId, EngineStatus>, listed: Partial<Record<EngineId, string[]>> = {}): string | undefined {
  const ready = (e: EngineId): boolean => engines[e].loggedIn && !engines[e].soon && !engines[e].off && engines[e].route !== 'gateway'
  if (ready('claude')) return 'sonnet'
  if (ready('codex')) return MODELS.find((m) => m.engine === 'codex')!.id
  for (const e of ENGINE_IDS) {
    const first = listed[e]?.[0]
    if (e !== 'claude' && e !== 'codex' && ready(e) && first) return customModel(e, first)
  }
  return undefined
}

// ---------- missions ----------

export const MISSION_IDS = ['talk', 'approve', 'connect', 'second', 'auto', 'remember'] as const
export type MissionId = (typeof MISSION_IDS)[number]

// The parts of the sidebar a new install starts without, each brought by a mission or by having something in it.
export type SidebarPart = 'board' | 'memory' | 'wiki' | 'routines' | 'skills' | 'report' | 'usage' | 'connectors' | 'channels'

// What the missions look at, from the app's state (the renderer works it out).
export interface MissionFacts {
  replied: boolean // an agent finished a reply
  decided: boolean // an approval decided, or an agent's question answered
  connectors: number
  agents: number // the team's, not the Tuca
  routines: number
  memories: number // kept (active)
}

export interface Mission {
  id: MissionId
  title: (agent: string) => string
  how: string
  unlocks: SidebarPart[]
  unlockName: string // what it brings, as the sidebar names it
  done: (f: MissionFacts) => boolean
}

export const MISSIONS = (): Mission[] => [
  { id: 'talk', title: (a) => L('shared.onboarding.talkToA', { a }), how: L('shared.onboarding.sendAMessageAndWatchTheReply'), unlocks: ['board', 'usage', 'report'], unlockName: L('shared.onboarding.boardAndUsage'), done: (f) => f.replied },
  { id: 'approve', title: () => L('shared.onboarding.approveSomething'), how: L('shared.onboarding.whenAnAgentWantsToDoSomething'), unlocks: [], unlockName: '', done: (f) => f.decided },
  { id: 'connect', title: () => L('shared.onboarding.connectAnAccount'), how: L('shared.onboarding.yourCalendarEmailOrAnother'), unlocks: ['connectors'], unlockName: L('shared.onboarding.connectors'), done: (f) => f.connectors > 0 },
  { id: 'second', title: () => L('shared.onboarding.buildASecondAgent'), how: L('shared.onboarding.twoAgentsInAChannelWorkTogether'), unlocks: ['channels', 'skills'], unlockName: L('shared.onboarding.channels'), done: (f) => f.agents >= 2 },
  { id: 'auto', title: () => L('shared.onboarding.putSomethingOnAutopilot'), how: L('shared.onboarding.taskThatRunsOnItsOwnEvery'), unlocks: ['routines'], unlockName: L('shared.onboarding.routines'), done: (f) => f.routines > 0 },
  { id: 'remember', title: () => L('shared.onboarding.keepSomethingThatMatters'), how: L('shared.onboarding.whatTheTeamAlwaysNeedsTo'), unlocks: ['memory', 'wiki'], unlockName: L('shared.onboarding.memoryAndWiki'), done: (f) => f.memories > 0 }
]

export const missionsDone = (f: MissionFacts): Set<MissionId> => new Set(MISSIONS().filter((m) => m.done(f)).map((m) => m.id))

// The short sidebar is a new install's alone (never an existing one's), until "Mostrar tudo de uma vez".
export const shortSidebar = (o: Settings['onboarding']): boolean => !!o?.fresh && !o.showAll

// Whether a part of the sidebar shows: always, outside the short sidebar; in it, once its mission
// is done or once it has something in it.
export function partShows(part: SidebarPart, o: Settings['onboarding'], done: Set<MissionId>, has: Partial<Record<SidebarPart, boolean>> = {}): boolean {
  if (!shortSidebar(o) || has[part]) return true
  return MISSIONS().some((m) => m.unlocks.includes(part) && done.has(m.id))
}

// What a mission just brought that the person hasn't opened yet: marked new in the sidebar.
export const freshParts = (o: Settings['onboarding'], done: Set<MissionId>): SidebarPart[] =>
  shortSidebar(o) ? MISSIONS().filter((m) => done.has(m.id)).flatMap((m) => m.unlocks).filter((p) => !(o?.seen ?? []).includes(p)) : []

// ---------- the tour ----------

// The marks over the real screens, in the order they can come: the first message, the first request
// (whenever an agent makes one), the Tuca, and the missions.
export type TourMark = 'first' | 'ask' | 'tuca' | 'missions'

export const tourOn = (o: Settings['onboarding'], mark: TourMark): boolean => !!o?.tour && !o.tour.skipped && !(o.tour.done ?? []).includes(mark)

// "Tour · 2 de 3": the marks after the first message, numbered as they come.
export const tourCount = (o: Settings['onboarding'], withMissions: boolean): { at: number; of: number } => {
  const after = (o?.tour?.done ?? []).filter((m) => m !== 'first').length
  return { at: after + 1, of: withMissions ? 3 : 2 }
}

// ---------- how far the first agent goes on its own ----------
// "Quanto {nome} faz por conta própria?": three plain answers, each one of the autonomy levels
// (src/shared/actions.ts). Normal is the recommended one and comes picked.

export const FIRST_AUTONOMY: Autonomy = 'normal'

export interface AutonomyChoice {
  level: Autonomy
  title: string
  recommended?: boolean
}

export const AUTONOMY_CHOICES = (): AutonomyChoice[] => [
  { level: 'careful', title: L('shared.onboarding.asksMeBeforeChangingAnything') },
  { level: 'normal', title: L('shared.onboarding.handlesTheDayToDayAndAsks'), recommended: true },
  { level: 'free', title: L('shared.onboarding.doesEverythingOnItsOwnEven') }
]

// What still asks, in one line. True to verdict(): a high-risk action (or an app action that can't be
// placed) asks at any level, and with the outside-content guard on (the default), what goes out after
// reading something from outside asks too.
export function autonomyChoiceHint(level: Autonomy, guard = true): string {
  if (level === 'careful') return L('shared.onboarding.asksBeforeWritingInAnApp')
  if (level === 'normal') return L('shared.onboarding.readsSearchesAndOrganizes')
  return guard
    ? L('shared.onboarding.stillAsksForWhatsHighRisk')
    : L('shared.onboarding.stillAsksForWhatsHighRisk2')
}

// What the agent keeps: Normal while Settings say Normal is left unset ("Padrão"), so the agent follows
// later changes in Settings; any other answer (or Normal when Settings say otherwise) is its own.
export const storedAutonomy = (choice: Autonomy, settingsLevel: Autonomy | undefined): Autonomy | undefined => (choice === 'normal' && (settingsLevel ?? 'normal') === 'normal' ? undefined : choice)

// The answer shown for an agent: its own level, else Settings', else Normal.
export const autonomyChosen = (agentLevel: Autonomy | undefined, settingsLevel: Autonomy | undefined): Autonomy => agentLevel ?? settingsLevel ?? 'normal'
