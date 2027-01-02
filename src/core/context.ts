// Builds what a turn sends to the engine: a system prompt (stable per agent),
// the live context (what changes on its own: memories, the wiki, skills,
// routines, connectors down, the Tuca's view of the team) and a prompt with
// the conversation transcript. Everything the agent knows comes from here; a
// kept session (sessions.ts) gets it once, then only the blocks of what's new,
// and the live context again only when it changed.
import { L, locale } from '../shared/lang'
import { MENTION } from '../shared/mention-text'
import { cardText } from '../shared/result'
import { ACCESS_REQUEST, CODE_SPANS, describeSchedule, REQUEST_ACCOUNT, PROJECTS_DIR, proposalsOf, CONTINUE_IN_DM, type Agent, type AgentApp, type Conversation, type Memory, type Message, type Person, type Routine, type ScreenContext, type Settings, type Skill } from '../shared/types'
import type { ToolDef } from './gateway'
import { WORK_COPY } from './work-copies'
import { describeQuestions, hasOpenSteps, isNextSteps, questionsOf } from '../shared/questions'
import { osOf, shellCommand, systemName } from './platform'
import { kindLabel, levelOf, policyOf, type ActionKind, type Autonomy } from '../shared/actions'

export const HISTORY_LIMIT = 30

export type PromptOpts = {
  agent: Agent
  settings: Pick<Settings, 'workspaceName' | 'context' | 'autonomy' | 'outsideGuard'>
  forOther?: boolean // for someone who doesn't answer for the agent: "no guardrails" isn't theirs (policyOf)
  conversation: Conversation
  peers: Agent[]
  memories?: { aboutMe: Memory[]; own: Memory[]; searchable?: number }
  canRemember?: boolean
  hasComputer?: boolean
  computerOff?: string // it has a computer, but Docker is off right now: what the person has to do
  lentShell?: boolean // it runs commands on the computer its person lent the server, whether or not that one is on now
  workplace?: string // where it works, on a server (core/workplace.ts)
  stages?: boolean // its tools ask which stage of the work each step is in (step-stage.ts)
  noteMark?: string // what the app's own notes in a tool's answer start with (runs.ts, noteMark)
  underWay?: string // its own work still under way here (core/under-way.ts)
  copies?: string // the separate copies of a project it has open here (core/work-copies.ts)
  offline?: string[] // connectors it has access to that aren't connected right now
  // Connectors each person connects for themselves that give this reply no tools: `mine`, the person it is for
  // hasn't connected their account (their DM); `others`, the conversation isn't one person's alone.
  // `ask`: it may ask them to connect, in a card (request_account). `follow`: it may carry on in its DM with whoever
  // asked (continue_in_dm), where their account is used.
  ownAccounts?: { mine: string[]; others: string[]; ask?: boolean; follow?: boolean }
  macFolder?: string // a computer on this Mac (spec §23): where its commands start in this conversation
  web?: boolean
  // The app's own tool that reads a page, where the model has to be told of it: a harness that searches the web by
  // itself, reads no page, and shows its model the gateway's tools by name alone (Antigravity).
  pageTool?: string
  browser?: boolean // drives a browser of its own (spec §24)
  browserLogins?: string[] // the sites the Cofre has a login for it on (never the logins)
  // With several people its browser has a profile per person and one for the team: which one this conversation
  // uses. `person`: that of whoever it is for (their own DM); `team`: the team's. Unset alone: there is only one.
  browserProfile?: 'person' | 'team'
  apps?: AgentApp[] // the person's own apps it may use
  routines?: Routine[] // its own, when it can schedule
  skills?: Skill[] // the active ones it follows, when it has skill tools
  builder?: string // the Tuca's view of the workspace: models, connectors, the team (live)
  team?: string // the agents that answer to this one and what it has asked of them (src/core/delegations.ts, live)
  builderGuide?: string // how to propose agents, teams, routines and channels, and the Tuca's guide (stable)
  wiki?: { pages: number; kinds: string[] } // the wiki it may read
  docs?: { path: string; rule: string }[] // the Documentos folders it reaches (docs-tools.ts)
  docsRoutine?: boolean // this run is a routine's: the Documentos section adds the living-document advice
  connectors?: boolean // it has connector tools (Slack, Databricks…)
  lentShow?: string // the tool that shows a file of a computer lent to this server, when it has one
  people?: Person[] // the Tucano's people; with more than one, the agent is told who they are
  waiting?: Waiting[] // what waits on a person here: approvals asked and questions not answered yet
  doneAside?: string[] // what replies in versions of a message that aren't shown really did, a line each (runs.ts, doneAside)
  github?: GitHubAccess // a GitHub connector it has access to: how it publishes, and what waits for the person
}

// What an agent may do on GitHub through a connector, as this turn exposes it: the grant, the tools
// that publish (a branch, files, a PR) by the names the agent sees, and the kinds (push, pr) a rule
// makes ask first or turns off. Without it, an agent told only "you have no credentials" or "push
// only when asked", with Codex adding "read-only", answered "this session is read-only" (0.2.18).
export interface GitHubAccess {
  connector: string // its name, as the person sees it
  level: 'read' | 'read_write'
  tools: string[] // the publishing tools exposed this turn
  ask: ActionKind[]
  off: ActionKind[]
}

// How a reply reads: a work chat, not a document. Read on a screen in seconds, so the answer comes
// first; the app draws a draft for someone to send as a card ready to copy (the `rascunho` block).
export const writingGuide = (me: string): string =>
  L('core.context.writeLikeAnExperiencedPerson', { me })

// What doesn't change between replies unless the agent's setup does. A change here starts a new
// session (Claude Code keeps the first system prompt on resume), so whatever changes on its own
// goes in liveContext instead.
export function systemPrompt(opts: PromptOpts): string {
  const { agent, settings, conversation, peers, canRemember, hasComputer, computerOff, macFolder, web, pageTool, browser, browserLogins, browserProfile, apps, routines, skills, connectors, lentShow, builderGuide, people } = opts
  const me = settings.workspaceName || L('core.context.user')
  const policy = policyOf(agent, settings, opts.forOther)
  // A closed channel and a conversation between two people say who reads them: an agent that takes everyone
  // in the Tucano as present tells someone who is there that they "aren't in this conversation", or the reverse.
  const here = conversation.kind !== 'dm' && conversation.people ? conversation.people.map((x) => people?.find((p) => p.id === x.id)?.name).filter(Boolean).join(', ') : ''
  const where =
    conversation.kind === 'dm'
      ? L('core.context.youreInADirectConversation', { me })
      : conversation.pair && here
        ? L('core.context.youWereCalledIntoAConversation', { here })
      : `${L('core.context.youreInTheNameChannel', { name: conversation.name })}${here ? ` ${L('core.context.itIsAClosedChannelOnlyThese', { here })}` : ''}${peers.length ? ` ${L('core.context.otherAgentsHere')}: ${peers.map((p) => `${p.name} (@${p.handle}${p.role ? `, ${p.role}` : ''})`).join('; ')}.` : ''}`

  return [
    L('core.context.youAreNameHandleAnAiAgent', { name: agent.name, handle: agent.handle, me }),
    agent.role && L('core.context.yourRoleRole', { role: agent.role }),
    people && people.length > 1 && peopleSection(people),
    settings.context.trim() && `## ${L('core.context.about')} ${me}\n${settings.context.trim()}`,
    agent.instructions.trim() && `## ${L('core.context.yourInstructions')}\n${agent.instructions.trim()}`,
    hasComputer && macFolder && macSection(me, macFolder),
    computerOff &&
      [
        L('core.context.yourComputer'),
        L('core.context.itsDownRightNowComputeroff', { computerOff, me })
      ].join('\n'),
    hasComputer &&
      !macFolder &&
      [
        L('core.context.yourComputer'),
        L('core.context.youHaveALinuxComputerOfYour', { me, hasFoldersCount: !!agent.folders?.length }),
        agent.folders?.length &&
          [
            L('core.context.foldersOfMeSComputerLent', { me }),
            ...agent.folders.map((f) => `- ${PROJECTS_DIR}/${f.name}${f.readOnly ? L('core.context.readOnly') : ''}`),
            `${L('core.context.inThemChangeOnlyWhatMeAsked', { me })} ${
              L('core.context.thereAreNoCredentialsOnYour', { me })
            }`
          ].join('\n')
      ]
        .filter(Boolean)
        .join('\n'),
    opts.github && githubSection(me, opts.github, hasComputer ? (macFolder ? 'mac' : computerOff ? undefined : 'linux') : undefined),
    browser && browserSection(me, browserLogins ?? [], browserProfile),
    apps?.length && appsSection(me, apps),
    builderGuide,
    [
      L('core.context.howToReply'),
      `- ${where} ${L('core.context.replyToTheLastMessageOfThe')}`,
      L('core.context.writeOnlyTheTextOfYourChat'),
      writingGuide(me),
      replyLanguage(me),
      peers.length > 0 &&
        L('core.context.ifAnotherAgentInTheChannel'),
      L('core.context.doInsteadOfAskingBeforeAsking', { me }),
      // With no guardrails nothing waits for a yes: told that a send is theirs to decide, it would ask in words.
      levelOf(policy) === 'free' ? L('core.context.youActWithNoGuardrails', { me }) : L('core.context.whatIsMeSToDecideMoneySomething', { me }),
      L('core.context.doneMeansCheckedRunItTest'),
      L('core.context.beforeClosingAPieceOfWork', { me }),
      canRemember &&
        L('core.context.whenYouLearnSomethingThat', { me }),
      routines &&
        L('core.context.whenMeAsksForSomethingLater', { me }),
      web &&
        L('core.context.youCanSearchTheWebAndRead', { hasPageTool: !!pageTool, pageTool, me }),
      skills &&
        L('core.context.whenYouFindAWayOfDoingSomething', { me }),
      toolsLine(me, levelOf(policy), policy.guard),
      connectors && readingData(me),
      lentShow && L('core.context.toShowFromALentComputer', { lentShow }),
      opts.noteMark && L('core.context.noteMark', { me, mark: opts.noteMark }),
      opts.stages && L('core.stepStage.rule', { me }),
      (opts.lentShell || (hasComputer && agent.computerKind === 'mac')) && L('core.workCopy.rule', { me, tool: WORK_COPY.name }),
      hasComputer || opts.lentShell
        ? L('core.context.dontSayYouDidSomethingNone')
        : L('core.context.youHaveNoShellAndNoAccess')
    ]
      .filter(Boolean)
      .join('\n')
  ]
    .filter(Boolean)
    .join('\n\n')
}

// The Documentos section: the folders the agent reaches and how to use them.
function docsSection(folders: { path: string; rule: string }[], routine = false): string {
  const list = folders.slice(0, 12).map((f) => `- ${f.path}${f.rule.trim() ? `: ${f.rule.replace(/\s+/g, ' ').trim().slice(0, 160)}` : ''}`)
  const more = folders.length > 12 ? L('core.context.folderscountMoreFoldersSee', { foldersCount: folders.length - 12 }) : ''
  return L('core.context.documentsFoldersYouReach', { list: list.join('\n'), more, hasRoutine: !!routine })
}

// What changes on its own between replies: it goes at the top of the transcript, and a kept session
// gets it again (whole, after what it already has) only when it changed, so a new memory or a page
// in the wiki doesn't end every agent's session. '' when there's nothing.
export function liveContext(opts: Pick<PromptOpts, 'settings' | 'memories' | 'offline' | 'ownAccounts' | 'routines' | 'skills' | 'builder' | 'team' | 'wiki' | 'docs' | 'docsRoutine' | 'people' | 'waiting' | 'doneAside' | 'workplace' | 'underWay' | 'copies'>): string {
  const { settings, memories, offline, ownAccounts, routines, skills, builder, team, wiki, docs, docsRoutine, people, waiting, doneAside } = opts
  const me = settings.workspaceName || L('core.context.user')
  const parts = [
    builder,
    team,
    memories && (memories.aboutMe.length > 0 || memories.own.length > 0 || !!memories.searchable) && memorySection(me, memories, people),
    wiki &&
      L('core.context.wikiMeHasAWikiWithPagesPages', { me, pages: wiki.pages, kinds: wiki.kinds.join(', ') }),
    docs && docs.length > 0 && docsSection(docs, docsRoutine),
    skills &&
      skills.length > 0 &&
      `${L('core.context.yourSkillsRecipesMeApproved', { me })}\n${skills.map((k) => `- ${k.name}: ${k.description}`).join('\n')}`,
    routines &&
      routines.length > 0 &&
      `${L('core.context.yourRoutinesScheduledRequests')}\n${routines.map((r) => `- [${r.id}] ${r.name}: ${describeSchedule(r.schedule).toLowerCase()} · ${r.prompt.replace(/\s+/g, ' ').slice(0, 160)}`).join('\n')}`,
    waiting?.length && waitingSection(me, waiting),
    doneAside?.length && `${L('core.context.doneInAnotherVersion', { me })}\n${doneAside.map((line) => `- ${line}`).join('\n')}`,
    offline?.length &&
      L('core.context.disconnectedConnectorsYou', { offline: offline.join(', '), offlineCount: offline.length, me }),
    opts.workplace,
    opts.underWay,
    opts.copies,
    ownAccounts?.mine.length &&
      L('core.context.eachPersonsAccountsMineHere', { mine: ownAccounts.mine.join(', '), me, hasAsk: !!ownAccounts.ask, requestAccount: REQUEST_ACCOUNT }),
    ownAccounts?.others.length &&
      L('core.context.eachPersonsAccountsOthers', { others: ownAccounts.others.join(', '), hasFollow: !!ownAccounts.follow, me, continueInDm: CONTINUE_IN_DM })
  ].filter(Boolean)
  if (!parts.length) return ''
  return [LIVE_HEAD(), ...parts].join('\n\n')
}

// Something asked of a person that they haven't answered: an approval, or a question. It leaves the
// transcript as the conversation goes on, while it still waits; without it an agent asks the same
// thing again, or stops as if nothing were pending.
export interface Waiting {
  kind: 'approval' | 'question'
  by: string // the agent that asked
  to?: string // the person a question is for
  at: number
  what: string
}

export const MAX_WAITING = 8 // the newest; more than that is a pile, not news

// `me`: whom a question is for, when it names no one.
function waitingSection(me: string, items: Waiting[]): string {
  const line = (w: Waiting): string =>
    w.kind === 'approval' ? L('core.context.waitingApproval', { by: w.by, at: clock(w.at), what: w.what }) : L('core.context.waitingQuestion', { by: w.by, to: w.to ?? me, at: clock(w.at), what: w.what })
  return `${L('core.context.waitingOnPeople')}\n${items.slice(-MAX_WAITING).map((w) => `- ${line(w)}`).join('\n')}`
}

const LIVE_HEAD = (): string =>
  L('core.context.contextRightNowThisComes')

// A kept session saw a live context that is now empty: what tells it the old one is gone.
export const NO_LIVE = (): string =>
  L('core.context.contextRightNowTheEarlier')

// With more than one person, who they are: names in the transcript are theirs, and `me` (what the
// rest of the prompt calls "the person") is whoever this reply is for.
function peopleSection(people: Person[]): string {
  const role = (p: Person): string => (p.role === 'owner' ? L('core.context.tucanosOwner') : p.role === 'admin' ? 'admin' : L('core.context.member'))
  return [
    L('core.context.people'),
    L('core.context.thisTucanoBelongsToATeam'),
    ...people.map((p) => `- ${p.name} (${role(p)})${p.about.trim() ? `: ${p.about.trim()}` : ''}`)
  ].join('\n')
}

// Reading a channel, a history, logs or a table: only the window the task needs, and no waiting by hand.
// Without it an agent asked about "the alarm" pages through the whole channel and sleeps on slow queries.
// What waits for an approval at the agent's autonomy level (src/shared/actions.ts), in one line: the
// gateway holds the call either way and its result says so; this keeps the agent from promising,
// or asking in words, what the level already decides.
export function toolsLine(me: string, level: Autonomy, guard = true): string {
  const granted = L('core.context.yourOtherToolsAreTheOnes', { me })
  const after = L('core.context.andYouGetTheResultAfterThe')
  if (level === 'careful') return `${granted} ${L('core.context.meWantsToApproveAnything', { me })} ${after}`
  if (level === 'free') return `${granted} ${L('core.context.meLetsYouActWithoutAsking', { me, hasGuard: guard })} ${after}`
  return `${granted} ${L('core.context.sensitiveActionsSendingDeleting')} ${after}`
}

export function readingData(me: string): string {
  return [
    L('core.context.toReadAChannelAHistoryLogs', { me }),
    L('core.context.queryThatComesBackStillRunning')
  ].join('\n')
}

// Agents answer in the language the person writes in. The app's is only for when there is no telling.
export function replyLanguage(me: string): string {
  return L('core.context.replyLanguage', { me })
}

// The person's own apps: which, how to read and act, and what waits for the person.
export function appsSection(me: string, apps: AgentApp[], os = osOf()): string {
  const list = apps.map((a) => `${a.name} (${a.level === 'read_write' ? L('core.context.readAndChange') : L('core.context.readOnly2')})`).join(', ')
  const mod = os === 'mac' ? 'cmd' : 'ctrl'
  // Windows has no right click that leaves the mouse alone; its menus live in the window.
  const items =
    os === 'windows'
      ? L('core.context.menusLiveInsideTheWindow')
      : L('core.context.manyCommandsLiveInTheMenus')
  return [
    L('core.context.computersApps'),
    L('core.context.youCanUseTheseAppsOnMeSComputer', { me, systemName: systemName(os), list, items, mod }),
    L('core.context.clickThatSendsPaysPublishes', { me })
  ].join('\n')
}

// Its own browser: what it's for, logins (saved ones it types without seeing, the rest handed to me),
// verification codes, downloads, and the clicks that wait for me. With several people, also whose profile
// this conversation uses: an agent that isn't told asks someone to sign in where the others would find it open.
function browserSection(me: string, logins: string[], profile?: 'person' | 'team'): string {
  return [
    L('core.context.yourBrowser'),
    L('core.context.youHaveABrowserOfYourOwn', { me }),
    profile === 'person'
      ? L('core.context.inThisConversationYourBrowser', { me })
      : profile === 'team'
        ? L('core.context.hereYourBrowserIsTheTeams', { continueInDm: CONTINUE_IN_DM })
        : '',
    logins.length
      ? L('core.context.cofreHasALoginGivenToYou', { logins: logins.join(', ') })
      : '',
    L('core.context.ifThePageAsksForALoginPassword', { hasLoginsCount: !!logins.length, me }),
    L('core.context.whatYouDownloadInTheBrowser', { me })
  ]
    .filter(Boolean)
    .join('\n')
}

// GitHub through its connector: what to publish with, what the computer adds (the person's own git
// credentials on this computer, none on Linux), and what waits for the person or never runs. Ends
// with what to say when something doesn't go: exactly what and why, never "the session is read-only".
export function githubSection(me: string, gh: GitHubAccess, computer?: 'mac' | 'linux'): string {
  const labels = (ks: ActionKind[]): string => ks.map((k) => kindLabel(k).toLocaleLowerCase(locale())).join(', ')
  const git =
    computer === 'mac'
      ? L('core.context.onMeSComputerGitPushRuns', { me })
      : computer === 'linux'
        ? L('core.context.yourLinuxComputerHasNoCredentials')
        : ''
  const ask = gh.ask.length ? L('core.context.theseAskMeForApprovalBefore', { me, labels: labels(gh.ask) }) : ''
  const off = gh.off.length ? L('core.context.turnedOffForYouLabelsMeDecides', { labels: labels(gh.off), me }) : ''
  const say = L('core.context.dontSayTheSessionIsReadOnly', { me })
  const body =
    gh.level === 'read'
      ? L('core.context.youOnlyReadGithubThrough', { connector: gh.connector, accessRequest: ACCESS_REQUEST })
      : gh.tools.length
        ? L('core.context.youReadAndWriteGithubThrough', { connector: gh.connector, tools: gh.tools.join(', ') })
        : gh.off.length
          ? L('core.context.youReadAndWriteGithubThrough2', { connector: gh.connector })
          : L('core.context.youReadAndWriteGithubThrough3', { connector: gh.connector, me })
  return [L('core.context.github'), [body, git, ask, off, say].filter(Boolean).join(' ')].join('\n')
}

// An agent whose computer is the user's own: no isolation, so the care is in the instructions.
function macSection(me: string, cwd: string): string {
  const os = osOf()
  const sys = systemName(os)
  const systemWide = os === 'mac' ? 'brew, pip ou npm global' : os === 'windows' ? 'winget, pip ou npm global' : 'apt, sudo, pip ou npm global'
  const systemWideEn = os === 'mac' ? 'brew, pip or global npm' : os === 'windows' ? 'winget, pip or global npm' : 'apt, sudo, pip or global npm'
  return [
    L('core.context.yourComputerMeSComputerSys', { me, sys }),
    L('core.context.yourCommandsRunStraightOn', { me, sys, cwd }),
    ...(os === 'windows' ? [windowsShell()] : []),
    L('core.context.butItsMeSRealComputerWith', { me, systemWide, systemWideEn })
  ].join('\n')
}

// On Windows the model has to know which shell the bash tool opens.
function windowsShell(): string {
  return shellCommand('').kind === 'bash'
    ? L('core.context.onWindowsTheBashToolRuns')
    : L('core.context.onWindowsTheBashToolRuns2')
}

// About several people (a channel where they talk): each one's memories under their name.
function memorySection(me: string, m: { aboutMe: Memory[]; own: Memory[]; searchable?: number }, people: Person[] = []): string {
  const list = (ms: Memory[]): string => ms.map((x) => `- [${x.id}] ${x.text}`).join('\n')
  const scopes = [...new Set(m.aboutMe.map((x) => x.scope))]
  const about =
    scopes.length > 1
      ? scopes.map((scope) => {
          const name = people.find((p) => `person:${p.id}` === scope)?.name ?? me
          return `${L('core.context.aboutNameEveryAgentSeesThese', { name })}:\n${list(m.aboutMe.filter((x) => x.scope === scope))}`
        })
      : [m.aboutMe.length > 0 && `${L('core.context.aboutMeEveryAgentSeesThese', { me })}:\n${list(m.aboutMe)}`]
  return [
    L('core.context.whatYouRemember'),
    L('core.context.memoriesFromEarlierConversations', { me }),
    ...about,
    m.own.length > 0 && `${L('core.context.yourWorkingNotes')}:\n${list(m.own)}`,
    !!m.searchable &&
      L('core.context.thereAreSearchableOlderMemories', { searchable: m.searchable, me })
  ]
    .filter(Boolean)
    .join('\n\n')
}

// "UTC-03:00": message times are local, and the tools that filter by time often want UTC or Unix seconds.
const utcOffset = (d: Date): string => {
  const m = -d.getTimezoneOffset()
  const a = Math.abs(m)
  return `UTC${m < 0 ? '-' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`
}
const zone = (at: number): string => `${utcOffset(new Date(at))}, unix ${Math.floor(at / 1000)}`

const now = (): string => `${new Date().toLocaleString(locale(), { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (${zone(Date.now())})`

// "sáb 18/10 14:02": with the weekday, so "toda segunda" and "amanhã" can be worked out.
export const clock = (at: number): string => {
  const d = new Date(at)
  const day = d.toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')
  return `${day} ${d.toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')}`
}

// A message's time in the transcript: the clock with the year, the offset and the Unix seconds, so
// "the last hour" goes straight into a tool's time filter. It never changes, so the cache still holds.
export const stamp = (at: number): string => `${clock(at).replace(/^(\S+ \d{2}\/\d{2})/, `$1/${new Date(at).getFullYear()}`)} (${zone(at)})`

// The conversation as blocks, one per message, oldest first. Nothing in them
// changes between turns (no "now", no closing line), so a kept session can tell
// what it already saw by its block. `task` (to continue after an approval, a
// routine…) goes last, with the time, since it may come later.
// `images`: the names of the images attached to each message (by id). `thread`: the message
// that started the thread this reply is in (`messages` is then that thread, root first, and
// `summary` the thread's own). `searchable`: the agent has search_threads and read_thread.
type TranscriptOpts = {
  agent: Agent
  conversation: Conversation
  messages: Message[]
  agents: Agent[]
  me: string
  task?: string
  summary?: string
  images?: Map<string, string[]>
  files?: Map<string, string[]> // the names of the files (not images) attached to each message
  thread?: Message
  before?: Message[] // a thread a person opened writing in the conversation: the messages outside threads just before theirs
  searchable?: boolean
  unix?: boolean // message times with the year, the offset and the Unix seconds: for an agent whose tools filter by time
  live?: string // liveContext: the first block
  people?: Pick<Person, 'id' | 'name'>[] // who wrote each human message; one not found reads as `me`
  routineOwner?: string | ((routineId: string) => string | undefined) // who scheduled each routine here (undefined: the channel's); `me` when unset
  answering?: Message // a routed reply's message: said in so many words, so it answers that one. After it come only what the others called on it before this one answered
}

export function transcript(opts: TranscriptOpts): string[] {
  return transcriptBlocks(opts).blocks
}

// A thread a routine started: its person's (as it always read), or the channel's.
const routineStarter = (by: string | undefined): string => (by === undefined ? L('core.context.byAChannelRoutine') : L('core.context.byARoutineOfByS', { by }))

// One line of text, cut at `max` characters.
export const snip = (text: string, max: number): string => {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

// A question asked from the screen (Tucano na tela): where it came from and what was clicked, and,
// while it is recent (`full`), the window's text as the system's accessibility read it.
export function screenBlock(s: ScreenContext, full: boolean): string {
  const quote = (t: string): string => `"${snip(t, 400)}"`
  // What is on screen may hold the marks around it: they are its own only here.
  const fenced = (t: string): string => `<<<\n${t.replace(/<<<|>>>/g, '')}\n>>>`
  const el = s.element
  const picked = el ? [el.role, el.name && quote(el.name), el.value && el.value !== el.name && `= ${quote(el.value)}`].filter(Boolean).join(' ') : ''
  return [
    s.area ? L('core.context.screenAskedFromArea', { app: s.app }) : L('core.context.screenAskedFrom', { app: s.app }),
    s.title && L('core.context.screenWindow', { title: s.title }),
    s.url && L('core.context.screenPage', { url: s.url }),
    !s.area && (picked ? L('core.context.screenPicked', { what: picked }) : L('core.context.screenWholeWindow')),
    el?.editable && L('core.context.screenEditable'),
    full && s.area?.text && `${L('core.context.screenAreaText')}\n${fenced(s.area.text)}`,
    full && s.text && `${s.area ? L('core.context.screenAround') : L('core.context.screenText')}\n${fenced(s.text)}`,
    L('core.context.screenIsData')
  ]
    .filter(Boolean)
    .join('\n')
}

// The blocks, and which block each message became (where its images go).
export function transcriptBlocks(opts: TranscriptOpts): { blocks: string[]; blockOf: Map<string, number> } {
  const { agent, conversation, messages, agents, me, task, summary, images, files, thread, before = [], searchable, unix, people, live } = opts
  const scheduler = (id: string): string | undefined => (typeof opts.routineOwner === 'function' ? opts.routineOwner(id) : (opts.routineOwner ?? me))
  const personName = (id: string): string => people?.find((p) => p.id === id)?.name || me
  const name = (m: Message): string | null => {
    // Sent by a harness over MCP: the answer is read there (src/core/mcp.ts).
    if (m.author.kind === 'person') return m.via ? L('core.context.personnameThroughVia', { personName: personName(m.author.id), via: m.via }) : personName(m.author.id)
    if (m.author.kind === 'system') return null
    if (m.author.kind === 'routine') {
      const by = scheduler(m.author.id)
      return by === undefined ? L('core.context.routineDeletedTheChannels', { name: m.routine?.name, hasName: m.routine?.name != null }) : L('core.context.routineDeletedScheduledBy', { name: m.routine?.name, hasName: m.routine?.name != null, by })
    }
    const id = m.author.id
    const a = agents.find((x) => x.id === id)
    return a ? `${a.name}${a.id === agent.id ? L('core.context.you') : ''} · ${L('core.context.agent')}` : L('core.context.removedAgent')
  }

  // The next steps it proposed are part of what it said. Proposed is not asked for: unless they came
  // back ticked (in a message of the person's), they're not work to do.
  const nextStepsLine = (m: Message): string => {
    const steps = questionsOf(m.run).flatMap((q) => (q.options ?? []).map((o) => o.label)).join(' | ')
    if (m.run?.cancelled) return L('core.context.nextStepsYouProposedAndThe', { steps })
    if (m.run?.stepsReplaced) return L('core.context.nextStepsYouProposedOnACard', { steps })
    if (hasOpenSteps(m.run)) return L('core.context.nextStepsYouProposedOnACard2', { steps })
    return L('core.context.nextStepsYouProposedOnACard3', { steps })
  }

  // The cards an agent proposed and how each stands now: one the person set aside isn't still waiting.
  const cardsLine = (m: Message): string | false => {
    if (m.author.kind !== 'agent') return false
    const state = (st: string | undefined): string =>
      st === 'applied' || st === 'created' ? L('core.context.applied') : st === 'dismissed' ? L('core.context.personSetItAsideDontInsist') : st === 'undone' ? L('core.context.undoneByThePerson') : L('core.context.waitingForThePerson')
    const cards = [
      ...(m.run?.agentDraft ? [`${L('core.context.newAgent')} ${m.run.agentDraft.name} (${state(m.run.agentDraft.state)})`] : []),
      ...proposalsOf(m.run).map((p) => {
        const what =
          p.kind === 'agent'
            ? L('core.context.changeAnAgent', { name: agents.find((a) => a.id === p.agentId)?.name, hasName: agents.find((a) => a.id === p.agentId)?.name != null })
            : p.kind === 'routine'
              ? p.replaces
                ? L('core.context.changeTheRoutineName', { name: p.routine.name })
                : L('core.context.routineName', { name: p.routine.name })
              : p.kind === 'routines'
                ? `${{ delete: L('core.context.delete'), enable: L('core.context.turnOn'), disable: L('core.context.turnOff') }[p.action]} ${p.names.join(', ')}`
                : p.kind === 'archive'
                  ? L('core.context.archiveNames', { names: p.names.join(', ') })
                  : p.kind === 'channel'
                    ? `#${p.name}`
                    : L('core.context.team')
        return `${what} (${state(p.state)})`
      })
    ]
    return cards.length > 0 && L('core.context.cardsYouProposedCards', { cards: cards.join('; ') })
  }

  // A question asked with ask_user is part of what the agent said.
  // The window's text goes with the last few messages only: older ones say where they came from.
  const recent = new Set(messages.slice(-4).map((m) => m.id))
  const body = (m: Message): string =>
    [
      m.text.trim(),
      m.run?.result && L('core.context.resultCardUnderIt', { card: cardText(m.run.result) }),
      m.screen && screenBlock(m.screen, recent.has(m.id)),
      ...(images?.get(m.id) ?? []).map((n) => L('core.context.attachedImageN', { n })),
      ...(files?.get(m.id) ?? []).map((n) => L('core.context.attachedFileN', { n })),
      questionsOf(m.run).some(isNextSteps) && nextStepsLine(m),
      questionsOf(m.run).length > 0 && !questionsOf(m.run).some(isNextSteps) && L('core.context.questionSentToPersonname', { personName: m.run?.askedTo ? personName(m.run.askedTo) : me, describeQuestions: describeQuestions(questionsOf(m.run)) }),
      m.run?.cancelled && !questionsOf(m.run).some(isNextSteps) && L('core.context.questionWasCancelledNoOne'),
      cardsLine(m),
      ...(m.run?.reach?.sources ?? []).map((s) => L('core.context.wroteFirst', { kind: s.kind, text: s.text, name: s.name ?? '' }))
    ]
      .filter(Boolean)
      .join('\n\n')

  const shown = messages.filter((m) => m.author.kind !== 'system' && body(m))
  const line = (m: Message): string => `[${name(m)} · ${unix ? stamp(m.at) : clock(m.at)}]\n${body(m)}`
  const above = thread ? before.filter((m) => m.author.kind !== 'system' && body(m)) : []
  const where = conversation.kind === 'dm' ? L('core.context.dmWithMe', { me }) : `#${conversation.name}`
  // Who started the thread this reply is in.
  const starter = thread?.author
  const starterName = starter?.kind === 'agent' ? agents.find((a) => a.id === starter.id)?.name : undefined
  const by =
    starter?.kind === 'person'
      ? L('core.context.byPersonname', { personName: personName(starter.id) })
      : starter?.kind === 'agent'
        ? starter.id === agent.id
          ? L('core.context.byYou')
          : L('core.context.byAnAgent', { starterName, hasStarterName: starterName != null })
        : starter?.kind === 'routine'
          ? routineStarter(scheduler(starter.id))
          : L('core.context.byTheApp')
  // A thread is a conversation of its own: the others reach it only when looked up.
  const lookUp = L('core.context.ifMeMentionsAnotherConversation', { me })
  const apart = searchable
    ? thread
      ? ` ${L('core.context.itsAConversationOfItsOwn', { where })} ${lookUp}`
      : ` ${L('core.context.threadsAreKeptApartFromHere')} ${lookUp}`
    : ''
  const head = [
    live?.trim(),
    summary?.trim() &&
      (thread
        ? `${L('core.context.summaryOfThisThreadsBeginning')}:\n${summary.trim()}`
        : `${L('core.context.summaryOfWhatCameBeforeIn', { where })}:\n${summary.trim()}`),
    !thread && apart.trim(),
    ...(above.length && starter?.kind === 'person'
      ? [
          L('core.context.beforeThisThreadTheLatest', { where, personName: personName(starter.id) }),
          ...above.map(line)
        ]
      : []),
    thread
      ? L('core.context.youreReplyingInAThreadIn', { where, by, apart })
      : `${summary?.trim() ? L('core.context.messagesSinceTheSummary') : L('core.context.conversationInWhere', { where })}, ${L('core.context.oldestToNewest')}:`
  ].filter((b): b is string => !!b)
  const blockOf = new Map(shown.map((m, i) => [m.id, head.length + i]))
  const answer = opts.answering
  // Those called on the same message before this one, who already answered it (shown after it).
  const at = answer ? shown.findIndex((m) => m.id === answer.id) : -1
  const ahead = at >= 0 ? [...new Set(shown.slice(at + 1).flatMap((m) => {
        const by = m.author.kind === 'agent' ? m.author.id : undefined
        return agents.filter((x) => x.id === by).map((x) => x.name)
      }))] : []
  const andThen = L('core.context.and')
  const answering = answer
    ? [
        L('core.context.youreAnsweringThisMessage', { name: name(answer) ?? me, snip: snip(answer.text, 300) }) +
          (ahead.length
            ? ` ${L('core.context.aheadAlreadyAnsweredItBefore', { ahead: ahead.join(andThen), aheadCount: ahead.length })}`
            : '')
      ]
    : []
  const blocks = [...head, ...shown.map(line), ...answering, ...(task ? [`${task}\n\n${L('core.context.now')}: ${now()}.`] : [])]
  return { blocks, blockOf }
}

export const SEARCH_THREADS: ToolDef = {
  name: 'search_threads',
  get description() {
    return L('core.context.searchesTheOtherThreadsOf')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        query: { type: 'string', description: L('core.context.keywordsEGCalendarRoutines') },
        limit: { type: 'number', description: L('core.context.howManyToBring1To10Default') }
      },
      required: ['query']
    }
  }
}

export const READ_THREAD: ToolDef = {
  name: 'read_thread',
  get description() {
    return L('core.context.readsAnotherThreadOfTheConversations')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: { id: { type: 'string', description: L('core.context.threadIdAsBuscarThreadsShows') } },
      required: ['id']
    }
  }
}

// @handles in the text that belong to the given agents, in order of appearance. Handles inside
// code are quoted content, not a call (CODE_SPANS): a prompt shown in a fenced block, say.
export function mentioned(text: string, agents: Agent[]): Agent[] {
  const found: Agent[] = []
  for (const m of text.replace(CODE_SPANS, ' ').matchAll(MENTION)) {
    const a = agents.find((x) => x.handle.toLowerCase() === m[2]!.toLowerCase())
    if (a && !found.includes(a)) found.push(a)
  }
  return found
}
