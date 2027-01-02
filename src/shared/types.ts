// Domain types shared by the core (utility process) and the renderer.
import type { UplinkStatus } from './node-link'
import type { AvatarDefinition } from 'open-bot-avatar'
import type { ActionKind, ActionRules, Autonomy } from './actions'
import type { ClassifierConfig, ClassifierJob } from './classifiers'
import type { ChannelLayout } from './channel-layout'
import type { Answer, Decision } from './questions'
import type { InboxDoc, InboxDocDate } from './docs'
import type { CaptchaSeen, CaptchaVendor } from './captcha'
import type { PageSigns } from './wall'
import type { BrowserExit, ProxyWhen } from './exit'
import type { Skin } from './skins'
import type { Workplace } from './workplace'
import type { ChangeSet } from './patch'
import { L, locale, type Lang } from './lang'

export type AgentColor = 'sky' | 'indigo' | 'violet' | 'rose' | 'amber' | 'green' | 'teal' | 'graphite'
// A drawn avatar's finish: Tucano's felt, or one of open-bot-avatar's materials. Flat isn't stored.
// 'felt' is the plush one (its name from when it was felt, kept for what is already saved).
export type AvatarFinish = 'felt' | 'glass'
export const AVATAR_FINISHES: readonly AvatarFinish[] = ['felt', 'glass']
export type GrantLevel = 'none' | 'read' | 'read_write'
export type ToolClass = 'read' | 'write' | 'sensitive'
export type EngineId = 'claude' | 'codex' | 'opencode' | 'pi' | 'antigravity' | 'cursor' | 'grok' | 'cline' | 'hermes' | 'endpoint' | 'copilot' | 'dsh'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh'
export type MemoryMode = 'auto' | 'approve' | 'read' // how an agent's `remember` calls land

export interface Model {
  id: string // the value passed to the CLI's --model
  engine: EngineId
  label: string
  hint: string
}

// The system the app runs on (src/core/platform.ts).
export type Os = 'mac' | 'linux' | 'windows'

// Shortcuts use ⌘ on a Mac and Ctrl elsewhere, shown the way each system writes them.
export const shortcut = (os: Os, key: string): string => (os === 'mac' ? `⌘${key}` : `Ctrl+${key}`)

// The app's own updates (src/main/updates.ts): off when run from the code.
export interface UpdateState {
  version: string // the one running
  status: 'off' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'error'
  next?: string // the newer version, while it downloads and once it's ready
  percent?: number
  checkedAt?: number
  error?: string // what went wrong, for people
  errorKind?: 'offline' | 'other' // 'other': the app can be downloaded by hand from the releases page
}

export interface EngineStatus {
  installed: boolean
  path?: string
  version?: string
  loggedIn: boolean
  account?: string // how the CLI is logged in, e.g. "Assinatura Claude"
  warning?: string // e.g. logged in with an API key instead of a subscription
  // Where it sends requests, read from its own config: the person's plan, a gateway
  // (a company's, or a provider like OpenCode Go), an API key, or the providers it has logins for.
  route?: 'plan' | 'gateway' | 'apikey' | 'providers' | 'endpoint'
  gateway?: string // the gateway's host
  off?: boolean // the person didn't pick this harness: no agent runs on it
  soon?: boolean // the app can't run agents on it yet
  checking?: boolean // not checked yet: the app has just opened for the first time
  noModels?: boolean // signed in, but it listed no model to run (`account` says why): not a missing sign-in
  grokBuild?: boolean // Cursor's CLI after it became Grok Build: one name per model, and the effort apart
}

// A reserve model and the login it runs on (one of settings.accounts, of the model's harness; unset: its usual login).
export interface Reserve {
  modelId: string
  accountId?: string
}
export const MAX_RESERVES = 4 // the first one and three more

// An agent's reserves in the order they're tried: the first (fallbackModelId), then the others.
export function reservesOf(agent: Pick<Agent, 'fallbackModelId' | 'fallbackAccountId' | 'moreReserves'>): Reserve[] {
  if (!agent.fallbackModelId) return []
  const first: Reserve = { modelId: agent.fallbackModelId, ...(agent.fallbackAccountId ? { accountId: agent.fallbackAccountId } : {}) }
  return [first, ...(agent.moreReserves ?? [])].slice(0, MAX_RESERVES)
}

// The agents of the team: not archived, and not the Tuca, who belongs to the app.
export const isTeam = (a: Pick<Agent, 'archived' | 'kind'>): boolean => !a.archived && a.kind !== 'tuca'

export interface Agent {
  id: string
  name: string
  handle: string
  role: string
  color: AgentColor
  customColor?: string // a color of the person's own (#rrggbb), over `color`
  picture?: string // a small picture (data URL), over the face
  avatar?: AvatarDefinition // a drawn character (open-bot-avatar), over the face; a picture wins over it
  avatarFinish?: AvatarFinish // the drawn character's finish: plush or glass; unset: flat
  wiki?: WikiAccess // what it can do with the wiki; 'read' when unset
  instructions: string
  modelId: string
  // Where a reply goes when modelId's subscription is out (its 5-hour or weekly limit, a 429): tried
  // only when the main model failed before doing anything, and the next reply tries the main one again.
  fallbackModelId?: string
  // The login the reserve runs on: one of settings.accounts, of the reserve's harness; unset: that harness's usual login.
  // With it, the reserve can be the same model on another account, when the main account's limit is out.
  fallbackAccountId?: string
  // More reserves after that one, tried in order when the ones before are out too (reservesOf). Only with a first one.
  moreReserves?: Reserve[]
  accountId?: string // one of settings.accounts, for its harness; unset: the harness's own login
  effort: Effort
  limit: number // tokens per month
  // It goes by the team's model (settings.defaultModel) and limit (settings.defaultLimit), which are written on it all
  // the same: changing the team's changes it too (src/core/team-defaults.ts). Unset: a choice of its own.
  followsModel?: boolean
  followsLimit?: boolean
  maxRoutines?: number // routines on at once; unset: MAX_AGENT_ROUTINES
  used: number // tokens used this month, computed from receipts
  grants: Record<string, GrantLevel>
  memory: MemoryMode
  computer: boolean // has a computer (spec §13): see computerKind for which
  computerKind?: ComputerKind // 'linux' (default): an isolated container; 'mac': this Mac, as the user (spec §23)
  workplace?: Workplace // on a server, whether it works on the computer its person lent or on the server (src/shared/workplace.ts); unset: it picks
  web?: boolean // searches the web and reads pages with the CLI's own tools (spec §16); on unless false
  browser?: boolean // drives a browser of its own: opens, clicks, types (spec §24); off unless true
  apps?: AgentApp[] // the person's own apps it may use (Notes, Mail…), each to read or to read and change
  askRequester?: ActionKind[] // kinds of action whose ok the person who asked gives themselves; the rest (and paying, always) waits for whoever looks after the agent
  autoApprove?: string[] // "connectorId:tool" sensitive tools approved for good ("sempre permitir"), never high-risk ones
  askFirst?: string[] // connector ids whose every call that changes something waits for an approval, whatever its class: a connector with no read-only tool given "asking before each use"
  actionRules?: ActionRules // what it does about a commit, a push, a PR…: over settings.actionRules, kind by kind; unset kinds follow them
  autonomy?: Autonomy // how far it goes on its own (src/shared/actions.ts); unset: Settings' level
  outsideGuard?: boolean // false: what goes out (a send, a post, a payment) runs on its rules even after reading something from outside; unset: Settings'
  folders?: LentFolder[] // Mac folders lent to that computer (spec §13, M5.1); changed only through lendFolder/folderAction
  archived: boolean
  deleted?: true // deleted for good (deleteAgent): always archived too; only its name and look stay, for the messages it wrote
  kind?: 'tuca' // the agent that builds the others: it proposes, the person creates
  owner?: string // the person who gets its approvals: whoever created it (the Tucano's owner for older agents)
  reportsTo?: string // the agent it answers to (src/shared/org.ts): that one, and whoever is above it, may hand it work in its own channel; unset: no one
  sectorName?: string // on a sector's head (src/shared/org.ts headsOf): the sector's name; unset: "Setor de <name>"
  sectorDoes?: string // on a sector's head: what the sector handles, in one line, read by the other heads
  entry?: boolean // the person chose it as an entry point (src/shared/org.ts entriesOf): it answers to no agent, is in no sector, and the teams below it are sectors
  proactive?: boolean // false: the router never calls it in on its own when something is its to do (src/core/router.ts chimeIn), and it never writes to a person first (src/core/reach.ts); on unless false
  skillsAuto?: true // the skills it proposes, and its changes to them, apply on their own (src/core/skills.ts); unset: each waits for a yes
  oneAtATime?: true // its replies go one at a time, wherever they are: the next waits for the one running (src/core/runs.ts, enqueue)
  awaits?: AwaitedAccess[] // what it came from the store needing and nothing here serves yet; kept by the core apart from its row, so saving an agent never changes it
  specialty?: Specialty // what it studied to be a specialist in (src/core/specialty.ts); kept apart from the rest, so saving the agent never touches it
}

// A service an agent from the store works with and no connector here serves yet (src/core/store.ts):
// which one, by what it is for (a StoreService), and the level it asked for. When a connector for it
// comes to exist, the agent gets that access by itself, once, and stops waiting.
export interface AwaitedAccess {
  service: string
  level: Exclude<GrantLevel, 'none'>
}

// An agent made a specialist (src/core/specialty.ts): it studies each topic on the web and in the sources it
// was given, in a thread of its DM, and what it learned on each becomes a skill of its own, read when it needs it.
export const SPECIALTY_MAX_TOPICS = 10
export const SPECIALTY_MAX_SOURCES = 10
export interface SpecialtyTopic {
  title: string
  state: 'pending' | 'studying' | 'done' | 'failed'
  skillId?: string // the skill it became, once done
  sources?: number // the links it read and cited
  own?: true // the topic about this business: the workspace's context, its wiki and its documents
  source?: string // a link the person gave: this topic is reading it
  file?: string // a file the person gave: where its text is kept (the core's key); this topic is reading it
}
export interface Specialty {
  area: string // what it's a specialist in, as the person said it: "distribution for Tucano"
  topics: SpecialtyTopic[]
  sources: string[] // links the person gave: read first
  state: 'studying' | 'done' | 'stopped'
  by?: string // the person who started it: the DM it studies in is theirs
  threadId?: string // where it studies: a thread of that DM
  startedAt: number
  endedAt?: number
  weekly?: boolean // keeps studying: once a week it looks for what changed and adds it
  lastStudiedAt?: number
}

// One of the person's apps given to an agent, by the name the system shows.
export interface AgentApp {
  name: string
  level: 'read' | 'read_write'
}

// A folder of the Mac mounted in an agent's computer at /projetos/<name>.
export interface LentFolder {
  name: string
  path: string // absolute, on the Mac
  readOnly: boolean
}

export const PROJECTS_DIR = '/projetos'

// Where an agent's computer runs: an isolated Linux container, or the user's own Mac (spec §23).
export type ComputerKind = 'linux' | 'mac'
export const isMac = (a: Pick<Agent, 'computer' | 'computerKind'>): boolean => a.computer && a.computerKind === 'mac'

export interface Conversation {
  id: string
  kind: 'channel' | 'dm'
  name: string // channel name, or agent id for a DM
  topic?: string
  members: string[] // agent ids
  summary?: string // what the conversation covered before its recent messages
  summaryUntil?: number // `at` of the last message the summary covers
  summaryAt?: number
  unread?: number
  wikiCapture?: boolean // false: the wiki's curator leaves this conversation out
  threads?: boolean // true: each message's answers go in its thread; unset: in the conversation, like a chat
  owner?: string // a DM's person: one DM per agent and person, and only they read it
  createdBy?: string // a channel's maker: they (and admins) rename it, change its topic and its agents
  proactive?: boolean // false: no agent is called in here on its own, only who is mentioned or picked; on unless false
  title?: string // a conversation with the Tuca: what it is about, in a few words (the person has several, one per request)
  label?: string // a channel's name as it was typed ("Feira de dezembro"): what Leve shows; `name` stays the #slug
  people?: ChannelPerson[] // a closed channel: only these people read it (the owner and admins too, unless they are in it), oldest first; unset: everyone's
  pair?: boolean // a conversation between two people (its `people`), and no one else: no name, no agents of its own, no one added
  archived?: boolean // set aside by its last person: out of the lists, nothing runs in it, and only they bring it back
  keptAt?: number // when a closed channel last got a new keeper (someone left, or passed it on): they are told once
  createdAt?: number
  lastAt?: number // when something was last said there, as the core knew when it sent this
}

// One of a closed channel's people, and since when.
export interface ChannelPerson {
  id: string
  since: number
}

// A channel only its people read. Its maker (`createdBy`) looks after it: they alone put people in, take them out and
// change its settings, and it is never left with no one (src/core/people.ts).
export const closed = (c: Pick<Conversation, 'kind' | 'people'> | undefined): boolean => !!c && c.kind === 'channel' && !!c.people
export const inChannel = (c: Pick<Conversation, 'people'>, personId: string): boolean => !!c.people?.some((p) => p.id === personId)
// A pair's name is its two people, sorted: one conversation per two people.
export const pairName = (a: string, b: string): string => `pair-${[a, b].sort().join('-')}`

// "Lançamento do App" → "lancamento-do-app": lowercase, no accents, hyphens.
export const channelName = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 60)

export type StepStatus = 'running' | 'done' | 'error'
export interface Step {
  action?: 'skill.read'
  skillId?: string
  id: string
  label: string
  detail?: string
  note?: string // what the agent said while working, before this step's tool call
  error?: string // why it failed, in the tool's own words
  input?: string // what the call asked, the argument that says it (the SQL, the path), as it was sent
  output?: string // what came back, in a few words ("120 rows")
  outputMore?: true // the summary left text out, and the whole of it (masked, clipped) is kept apart from the message: stepOutput brings it to whoever asked for the work and to admins
  keys?: string[] // the Cofre's keys the command used, by name (src/core/vault.ts)
  tool?: string // the tool that ran, by its own name (no connector): set on tool calls since Execuções
  account?: string // the person whose own account the call ran on (a connector each person connects), or whose own profile of the agent's browser, for its label; unset: the team's
  status: StepStatus
  at?: number // when it started
  ms?: number
  stage?: string // the stage of the work it was in, in the agent's words (src/core/step-stage.ts)
  what?: string // what a command does, in the agent's words ("Listar os PRs abertos"): the row's name when it has one
  unasked?: 'always' | 'autonomy' // a change that ran without asking, and the rule that let it (always allowed, the agent's autonomy)
  card?: true // only says a card on the reply exists (a question, a memory, a request): the screen leaves it to the card
  made?: true // with `card`: what the card shows exists already (a routine, a mini-app), unlike a proposal waiting for a yes
  approvalId?: string // the approval this step asked, or decided
  // Not a tool call: something the person wrote. `steer` was handed to the reply while it ran,
  // between two calls, and its row carries their words (src/core/runs.ts, `steerIn`).
  kind?: 'steer'
  // What kind of work this step represents, independent of the app's language:
  // - 'think': only says the model is working / paused / closing (not work done; hidden from step rows)
  // - 'look': read, searched, asked, waited, or routed (not progress that moves a job forward)
  // Unset on steps that changed something (or on old saved runs, where labels are checked as fallback).
  work?: 'think' | 'look'
}

export interface Receipt {
  model: string
  inputTokens: number // everything sent, including cache reads
  cacheReadTokens: number
  outputTokens: number
  ms: number
  apiCostUsd?: number // what the same usage would cost on the API, when the CLI reports it
  responseModel?: string // the model id the harness says answered; `model` stays the one asked for
}

export type RunStatus = 'working' | 'waiting_input' | 'waiting_approval' | 'done' | 'stopped' | 'limit_reached' | 'failed' | 'interrupted' | 'paused'

// What the Tuca asks leave to do himself, when no one on the team does it (do_it_myself, src/core/tuca-leave.ts):
// on the reply whose question card asks it. `state`: how the person answered, once they did.
export interface LeaveAsk {
  kind: string // the kind of thing, in a few words ("pesquisa de preços"): what "no need to ask again" holds for
  what: string // what he said he would do, in one sentence
  web?: true // he will search and read web pages
  grants?: Record<string, GrantLevel> // the connectors he will use, by id
  instead?: string // the colleague whose part this is and who did not finish it: asked for this once only, or the person waits for them
  state?: 'once' | 'always' | 'colleague' | 'wait'
}

// What a person let the Tuca do himself. It is theirs, never his: each person's Tuca works with what that
// person allowed, and they take it back whenever they want.
export interface TucaLeave {
  id: string
  person: string
  conversationId?: string // given for that conversation only ("Pode fazer"); unset: for good, for that kind of thing
  kind: string
  what: string
  web?: true
  grants?: Record<string, GrantLevel>
  instead?: string // given in the place of a colleague who had not finished: it lets him use what he asked for there, and is no kind of thing he may do himself
  uses: number // times he did it himself under this leave
  suggested?: true // he was already told to suggest a colleague for this kind of thing
  free?: true // nothing the person allowed: a kind of thing he did with what he has anyway, kept to count it
  at: number
}

// What the Tuca wrote for the people who make Tucano (propose_feedback). Never sent by him: the card opens
// the "Enviar feedback" window with it, and the person sends it from there.
export interface FeedbackDraft {
  kind: 'bug' | 'idea' | 'other'
  message: string
}

// A command an agent left running (Run.background), as a screen shows it.
export interface BackgroundRef {
  id: string
  what: string // what it is, in the agent's words: "os testes"
  state: 'running' | 'done' | 'failed' | 'stopped' | 'lost'
  startedAt: number
  endedAt?: number
  step?: string // the step of the reply that started it: how it ended goes there too
}

export interface Run {
  cutReason?: 'loop' | 'errors' | 'stall' | 'sleeping'
  status: RunStatus
  steps: Step[]
  by?: string // the person this reply is for, when it is someone's own request (unset: a channel routine's, or nobody named)
  brief?: true // its steps came without what each sent and got back (src/shared/run-brief.ts): runSteps brings them whole
  endedAt?: number // when this reply ended, however it ended: where the conversation shows it (saidAt)
  startedAt?: number // when this attempt started, on a reply tried again (its message keeps the first `at`)
  receipt?: Receipt
  approvalId?: string
  readService?: true // the Tuca read someone's service (an email, a file) in this reply: his commands after it wait for an ok
  outside?: boolean // it read something from outside (a connector's answer, a page, an app, the web, a trigger's event): what goes out after asks first, with the guard on
  outsideChats?: string[] // with `outside`: all of it came from these WhatsApp conversations (chatKey), and nothing else from outside
  error?: string // what happened and what to do, for people (src/shared/errors.ts)
  errorDetail?: string // the raw text behind it (a CLI's stderr), shown folded
  depth?: number // 1 when a human message triggered it, +1 for each agent-to-agent hop
  replyTo?: string // the message (a person's) it answers, when one did
  handed?: string // the request (Delegation) this reply works on: what it ends with goes back to whoever asked
  answeredBy?: string // who answered its question (another person than the one asked, maybe)
  question?: string // asked with ask_user, as plain text (every decision, numbered); answered by the next human message here
  questions?: Decision[] // the same decisions, structured (one to four, with options): read them with questionsOf
  answers?: (Answer | null)[] // what was answered on the card so far, by decision, before sending
  stepsOpen?: true // its next-steps card can still be answered; the reply itself is done and waits on no one
  stepsReplaced?: true // the same agent proposed a newer card in the same place: this one closed unanswered, and nobody dismissed it
  cancelled?: true // the person dismissed the question on its card (Cancelar): no one answered it, and the agent wasn't woken
  answeredInText?: true // the reply had text of its own, beyond the decisions answered
  answerMessage?: string // the message that sent the decisions answered on the card (the agent reads it; the card shows it)
  answerTyped?: string // what that message had beyond them, written in the message box
  askedTo?: string // the person the question is for (unset with one person: whoever asked the agent)
  memoryIds?: string[] // memories saved or proposed with `remember` in this reply
  skillChanges?: SkillChange[] // skills it made or changed on its own in this reply (Agent.skillsAuto)
  wikiChanges?: string[] // what the wiki's curator kept from this exchange (change packages)
  artifactIds?: string[] // files and screenshots shown in this reply
  copies?: string[] // on a card that asks which separate copies of a project can be thrown away: the one of each option (src/core/work-copies.ts)
  background?: BackgroundRef[] // commands it left running when it ended (src/core/background.ts): it is called back when each ends
  services?: string[] // services started in this reply, by name, on the author's computer
  routineIds?: string[] // routines scheduled or changed with `schedule_routine` in this reply
  browser?: boolean // used its browser in this reply (the message links to the live view)
  budget?: number // 'paused': the per-reply budget it reached, in counted tokens
  job?: string // the job it is part of: what a message set off, until it's done (src/core/jobs.ts)
  trace?: { traceId: string; spanId: string; linkedTo?: { traceId: string; spanId: string } } // its OpenTelemetry span, when traces are on: a reply it asks for links here, and linkedTo is the one that asked for it
  autoContinued?: number // how many times in a row the work went on by itself to get to this reply (AUTO_CONTINUES caps it)
  retryAt?: number // 'failed' on something that passes (a network, a plan's window, a computer off): when it tries again by itself
  retries?: number // how many times it already tried again by itself
  task?: string // what this reply was asked beyond the conversation; kept only while it can be tried again or go on
  work?: string // the piece of work it counts toward, e.g. the issue "OAB-65" (spec §20)
  changes?: ChangeSet[] // the files it changed, without what changed in them: that is kept apart (src/core/changes.ts)
  result?: ResultCard // what this reply settled, as a card (deliver_result): a title, a few lines, what could come next
  appId?: string // the mini-app this reply made or changed (create_app, update_app): shown running under it
  agentDraft?: AgentDraft // an agent the Tuca proposed with propose_agent, shown as a card
  feedbackDraft?: FeedbackDraft // a bug or an idea for the people who make Tucano, written by the Tuca with propose_feedback: the person reviews and sends it
  leave?: LeaveAsk // the Tuca's question on this reply asks leave to do something himself (do_it_myself): what for, and how it was answered
  proposal?: Proposal // what an agent proposed, from before a reply could hold several (read both with proposalsOf)
  proposals?: Proposal[] // what an agent proposed in this reply (changes to agents, routines, channels, teams), shown as a group of cards
  postedFrom?: { conversationId: string; messageId: string } // a message an agent posted here from another conversation (post_in_channel): the reply it came from
  delegation?: DelegationRef // on the message that opens a piece of handed work in its agent's channel, on an answer given there in the asker's name, and on what brings its answer or its question back
  delegations?: DelegationRef[] // the work this reply handed to the agents below its author
  routineAsk?: string // a routine's run: the message the routine posted, which this reply answers
  blocked?: string // on handed work: why it couldn't do what was asked, in its own words (cant_do). The request goes back as not done
  lane?: string // work that started beside another reply of the same agent's there: what goes on from it keeps to itself, with its own session (src/core/followups.ts)
  continues?: string // the reply this one goes on from: woken by an approval it asked for, or by work it handed on coming back. The conversation shows them as one
  reach?: Reach // a message the agent wrote first, without being asked (src/core/reach.ts): what it goes on, shown under it
  own?: true // work nobody asked for: the agent came with it (src/core/stale.ts). It may look at things; whatever changes anything waits for a yes, at every level
  noNews?: true // a routine's run that found nothing new (it answered only noNewsPhrase): the conversation folds these into one line
}

// What an agent that wrote first goes on (src/core/reach.ts): the person's own words, the question still
// waiting, the routine that keeps failing, or something that changed and who it now answers. Shown as it was
// said, never as a model tells it.
export type ReachKind = 'deadline' | 'question' | 'routine' | 'change'
export interface ReachSource {
  kind: ReachKind
  at: number // when it was said or asked; a routine: when it last failed
  text: string // a deadline: the sentence that sets it; a question: the question; a routine: why it failed
  conversationId?: string // where to see it
  messageId?: string
  routineId?: string
  name?: string // a routine's
  times?: number // a routine's failures in a row
  waiting?: ReachWaiting[] // a change's: who left without what they wanted, and would get it today
}
export interface ReachWaiting {
  id: string
  who: string
  at: number
  text: string // the message it comes from, as it was written
  conversationId: string
  messageId: string
}
export interface Reach {
  sources: ReachSource[]
  muted?: true // the person asked not to hear of this again
}
export const REACH_PER_DAY = 3 // messages agents write first, all of them together, per person
export const REACH_IGNORED_STOP = 3 // in a row, over more than one day, with nothing done about them: agents stop writing first

// Where a piece of handed work lives, for a message to point at it: the thread `rootId` opened.
export interface DelegationRef {
  id: string
  to: string // the agent doing it
  conversationId: string
  rootId: string
  threadId?: string // the thread it is worked in, when it was asked inside another's (rootId is then the asking message)
  back?: 'result' // on the message that brought the answer back to where it was asked: shown folded there
  private?: true // the agent going on by itself in its DM with `person` (continue_in_dm): whoever can't open that DM sees only that
  subject?: string // as on the Delegation: kept here too, since that one leaves the window a day after it ends
  piece?: string
  person?: string
}

// A to-do on the board (Quadro): written before it starts, by one person, for an agent. Starting it posts it
// as that person's message to the agent (its DM, or a channel it's in), and from there it's that reply's card.
export interface Task {
  id: string
  owner: string // the person whose list it is
  title: string
  notes?: string // what the agent should know: it goes in the message, under the title
  agentId?: string // who does it; unset until picked
  conversationId?: string // where it's posted; unset: the agent's DM
  dueAt?: number
  position: number // its place in the list, smallest first
  createdAt: number
}
export type TaskInput = Pick<Task, 'title'> & Partial<Pick<Task, 'id' | 'notes' | 'agentId' | 'conversationId' | 'dueAt' | 'position'>>
export const MAX_TASK_TITLE = 300
export const MAX_TASK_NOTES = 8_000

// A piece of work an agent handed to one below it (src/shared/org.ts), in that one's channel: a thread
// there, opened by `rootId`. What it ends with goes back to where it was asked from, and whoever asked
// gets the turn again. `asking`: the one doing it left a question, which goes up to whoever asked.
export interface Delegation {
  id: string
  from: string // the agent that asked
  to: string // the agent asked
  conversationId: string // where the work is done
  rootId: string // the message that asked for it there: it opens its thread, or sits in `threadId`
  threadId?: string // the thread it is worked in, when asked inside one already there (a request's, in the same channel)
  originConversationId: string // where it was asked from
  originThreadId?: string
  originMessageId: string // the reply that asked
  requestedBy: string // the person that reply was for ('' when it was for several people)
  askers?: string[] // a reply for several people: who they were, so what's handed on stays within what they all see
  text: string // what to do
  subject?: string // of several things asked at once, the one it is part of ("Bitter coffee"), the same on every part of it
  piece?: string // what it delivers, in a word or two ("Script")
  done?: string // what counts as finished
  dueAt?: number
  state: 'open' | 'done' | 'failed' | 'cancelled'
  asking?: string // the message whose question waits for whoever asked
  askingTold?: boolean // whoever asked has heard of that question
  parkedTold?: boolean // whoever asked has heard it's held on an approval of theirs
  nudges?: number // how many times the one asked was knocked on after leaving no reply at all
  result?: string // the message it ended with
  told?: boolean // whoever asked has heard how it ended
  lateTold?: boolean // whoever asked has heard it's past its deadline
  approval?: string // the approval its work last stopped on, shown with the request where it was asked from
  // The agent going on, by itself, in its DM with whoever asked (continue_in_dm), for what needs that person's own
  // account: nothing it writes there goes back to where it was asked, only a fixed line that it ended.
  private?: true
  blocked?: string // why the one asked couldn't do it (cant_do): it ended without what was asked
  missed?: string // what the person wrote meanwhile to whoever asked, when this ended before reading it
  createdAt: number
  endedAt?: number
}

// An agent the Tuca proposes. Nothing exists until the person creates it.
export interface AgentDraft {
  id?: string // given when proposed: the core applies a card once by it (unset on cards from before)
  name: string
  role: string
  color: AgentColor
  instructions: string
  modelId: string
  effort: Effort
  maxRoutines?: number // routines on at once; unset: MAX_AGENT_ROUTINES
  web: boolean
  grants: Record<string, GrantLevel> // connector id → level; least access by default
  task?: string // a first task to try it with
  rehearsal?: string // what it would deliver on a real case, which the Tuca did once himself, reading only
  reason?: string
  state?: 'created' | 'dismissed' | 'undone'
  agentId?: string // once created
  auto?: true // created by itself when the Tuca proposed it (Settings.tucaApplyNow), not by a click
  undo?: UndoInfo // once created: how to take it back
}

// How long a change the Tuca applied can be taken back with Desfazer.
export const UNDO_HOURS = 24

// What taking an applied card back needs: until when, and what to check first, so a later change
// to the same thing is never thrown away. `prior`: an agent's fields as they were just before;
// `stamps`: what each thing it made looked like right after (an agent's or a routine's, by id).
export interface UndoInfo {
  until: number
  prior?: AgentChanges
  stamps?: Record<string, string>
  skillPriors?: Record<string, { before: string[]; after: string[] }> // skill id → its `agents` list before and right after the change
  routines?: Routine[] // the routines a card edited, deleted or turned on/off, as they were just before (an archive: those it turned off)
  mentions?: { routines: Record<string, TextChange>; agents: Record<string, TextChange> } // a new @handle: the routine prompts and instructions that said the old one, rewritten
}
// A text changed by a card: as it was and right after, so it's put back only while no one changed it since.
export interface TextChange {
  before: string
  after: string
}

// What the Tuca may propose to change in an agent that exists.
export type AgentChanges = Partial<Pick<Agent, 'name' | 'handle' | 'role' | 'color' | 'instructions' | 'modelId' | 'effort' | 'web' | 'grants' | 'limit' | 'computer' | 'computerKind' | 'browser' | 'folders' | 'fallbackModelId'>>
// What grants access or spends money: connectors, the month's limit, a computer (a shell), a
// browser, folders lent to the computer. Asked for on a card, these always wait for a person's click.
export const ACCESS_CHANGES: readonly string[] = ['grants', 'limit', 'computer', 'computerKind', 'browser', 'folders']
export const isAccessChange = (k: string): boolean => ACCESS_CHANGES.includes(k)
export const onlyAccessChanges = (c: AgentChanges): boolean => Object.keys(c).every(isAccessChange)

// A change an agent proposes to what exists, or a new routine, channel or team: a card under its message
// with Aplicar and Descartar. Nothing changes until the person applies it, except what the Tuca changes
// inside the app (Settings.tucaApplyNow): that applies when his reply ends, and the card offers Desfazer. `appliedId`: the agent,
// routine or channel it made or changed; `error`: why applying it didn't work.
// A reply may hold several (a group under it, each applied on its own or all at once). `needs`: agents
// proposed in the same reply (by name: propose_agent's card or a team's) that must exist first; a
// routine for one has no agentId until then, and a channel adds them to `members`.
export type Proposal = (
  | { kind: 'agent'; agentId: string; changes: AgentChanges; before?: AgentChanges; skills?: SkillAssignment[] } // before: those fields as they were; skills: which skills it starts/stops following
  | { kind: 'routine'; routine: RoutineInput; replaces?: string; was?: RoutineInput } // replaces: the routine it edits in place (its id), instead of making one more; was: that routine as it was proposed over, for the card
  | { kind: 'routines'; action: RoutinesAction; ids: string[]; names: string[] } // routines that exist, deleted or turned on or off at once; names: as they were, for the card
  | { kind: 'channel'; name: string; topic?: string; members: string[]; threads?: boolean }
  | { kind: 'archive'; agentIds: string[]; names: string[] } // agents archived at once; Desfazer brings them back, with the routines it turned off
  | { kind: 'team'; agents: AgentDraft[]; channel?: { name: string; topic?: string; threads?: boolean }; agentIds?: string[] } // several agents at once, and a channel with them; agentIds: the ones it made, in order
) & { id?: string; reason?: string; state?: 'applied' | 'dismissed' | 'undone'; appliedId?: string; error?: string; needs?: string[]; auto?: true; undo?: UndoInfo } // id: given when proposed, the core applies a card once by it (unset on cards from before); auto: applied by itself, as the Tuca proposed it; undo: how to take it back

export type RoutinesAction = 'delete' | 'enable' | 'disable'

// What "apply all" did, card by card: applied, failed (with why), sent to the admins (a member's
// agents and teams); `draft`: the reply's new-agent card, when it went too.
export interface ProposalsResult {
  applied: { index: number; id: string }[]
  failed: { index: number; error: string }[]
  forwarded: number[]
  draft?: { agentId?: string; error?: string }
}

// The most proposals one reply holds.
export const MAX_PROPOSALS = 20

// A reply's proposals: the list, or the one a reply from before had.
export const proposalsOf = (run: { proposal?: Proposal; proposals?: Proposal[] } | undefined): Proposal[] => run?.proposals ?? (run?.proposal ? [run.proposal] : [])

// What a proposal is about: a newer one about the same thing replaces it (in the reply, or a later one).
export function proposalKey(p: Proposal): string {
  if (p.kind === 'agent') return `agent:${p.agentId}`
  if (p.kind === 'routine') return p.replaces ? `routine:${p.replaces}` : `routine:${p.routine.agentId || p.needs?.[0] || ''}:${p.routine.name.toLowerCase()}`
  if (p.kind === 'routines') return `routines:${p.action}:${[...p.ids].sort().join(',')}`
  if (p.kind === 'archive') return `archive:${[...p.agentIds].sort().join(',')}`
  if (p.kind === 'channel') return `channel:${p.name}`
  return `team:${p.channel?.name ?? p.agents.map((a) => a.name.toLowerCase()).sort().join(',')}`
}

// The order "apply all" goes in: what makes agents first (a team), then changes to agents, then
// channels and routines, which may need an agent made just before; then what turns routines on, off
// or deletes them, and last what archives agents (which turns their routines off). Same kind: as proposed.
const RANK: Record<Proposal['kind'], number> = { team: 0, agent: 1, channel: 2, routine: 3, routines: 4, archive: 5 }
export const applyOrder = (ps: Proposal[]): number[] => ps.map((_, i) => i).sort((a, b) => RANK[ps[a]!.kind] - RANK[ps[b]!.kind] || a - b)

export type Author = { kind: 'person'; id: string } | { kind: 'agent'; id: string } | { kind: 'system' } | { kind: 'routine'; id: string }

// ---------- people ----------

// Every Tucano has people: a desktop has one, its owner; a server, whoever was invited.
export type Role = 'owner' | 'admin' | 'member'

// What everyone may know of a person: never their keys.
export interface Person {
  email?: string // what they sign in with on a server (the Tucano account). Sent to admins and to the person alone, like the two below
  emailBy?: string // who wrote that email for them (Pessoas › Pedir e-mail), until they say it is theirs; unset: they showed it is
  emailAt?: number // when that was: only a device of theirs from before it can say yes or no
  id: string
  name: string
  role: Role
  about: string // what they do, for the agents ("cuida do financeiro")
  delegateTo?: string // someone answering and approving for them…
  delegateUntil?: number // …until then
  seenAt?: number // when they last opened the Tucano with a key of theirs
  devices?: number // how many keys (browsers, apps) they have
  picture?: string // their own picture, a small square as a data URL; unset: their initials
  access?: PersonAccess // what they see; unset: everything. Sent to admins and to the person alone
}

// What a person sees of the team. 'all': everything, as always. 'picked': the agents and channels
// marked, plus every agent of a marked sector (by its head, so one who joins it later is in too).
// The owner and admins always see everything, whatever is stored here.
export interface PersonAccess {
  mode: 'all' | 'picked'
  sectors: string[] // sector heads' agent ids
  agents: string[]
  channels: string[]
}

// One of my own keys (a browser, the phone, the desktop app), as Settings › Pessoas lists them.
// `id` is the key's hash, never the key. No `seenAt`: it never signed in (a link preview's, say).
export interface Device {
  id: string
  label: string
  createdAt: number
  seenAt?: number
  current?: boolean // the one this page is signed in with
}

// Whether `of` has `who` covering for them right now.
export const delegating = (of: Pick<Person, 'delegateTo' | 'delegateUntil'> | undefined, who: string, now = Date.now()): boolean =>
  !!of && of.delegateTo === who && (of.delegateUntil ?? 0) > now

// A question an agent asked someone (ask_user). `confirm`: in a DM, a question to someone else
// waits first for the DM's person to say yes ('pending'); 'no' ends it there.
export interface Question {
  id: string // the agent's message that asked it
  conversationId: string
  threadId?: string
  agentId: string
  text: string
  askedTo: string // the person it's for
  requestedBy: string // whose request the agent was working on
  confirm?: 'pending' | 'yes' | 'no'
  state: 'open' | 'answered' | 'closed'
  deadlineAt: number // past it, the requester is told and may answer instead
  toldAt?: number
  answeredBy?: string
  answeredAt?: number
  createdAt: number
}

// What's waiting on a person: approvals they can decide and questions to them.
// A question from someone else's DM comes without where it was asked (they see the question only).
export interface Inbox {
  approvals: Approval[]
  // With the decisions asked (ask_user's options) and what was answered on the card so far.
  questions: (Omit<Question, 'conversationId' | 'threadId'> & { conversationId?: string; threadId?: string; decisions?: Decision[]; answers?: (Answer | null)[] })[]
  answered?: (Omit<Question, 'conversationId' | 'threadId'> & { conversationId?: string; threadId?: string; decisions?: Decision[]; answers?: (Answer | null)[] })[] // to me, answered by someone else a moment ago (the page keeps what I was typing)
  proposals?: InboxProposal[] // admins: what a member asked to apply (agents and teams are theirs)
  harness?: { name: string; text: string; at: number }[] // what my harnesses changed over MCP since I last looked ("Claude Code criou 3 agentes")
  documents?: InboxDoc[] // documents waiting for this person to approve
  docDates?: InboxDocDate[] // dates found in documents they look after, coming up
  joined?: { personId: string; at: number; restored?: boolean }[] // whoever came in with an invite I made, in the last 14 days, until I dismiss it
}

// A Tuca card a member couldn't apply, sent to the admins: the card alone, not the DM it came from.
export interface InboxProposal {
  id: string // the card's message
  index?: number // which of its proposals (unset: the first)
  agentId: string // who proposed it (the Tuca)
  proposal: Proposal
  by: string // the member who asked
  at: number
}

// The team's log, for owners and admins: who did what, never what a DM said.
export interface ActivityEntry {
  id: string
  at: number
  personId?: string // who did it (none: the app itself, a sweep)
  kind: string // 'person.joined', 'approval.decided', 'agent.created'…
  target?: string // what it was done to: an id
  detail?: Record<string, unknown>
}

// An invite as admins see it: never its code, which only its link carries.
export interface Invite {
  email?: string
  id: string // the code's hash
  role: Exclude<Role, 'owner'>
  about: string
  name?: string // whom it is for, as whoever made it wrote it: the invite page fills it in
  restore?: string // a removed person this brings back
  access?: PersonAccess // what whoever joins with it sees; unset: everything
  createdBy: string
  createdAt: number
  expiresAt: number
  usedAt?: number
  usedBy?: string
}

// What an invite's page shows before anyone comes in (src/server/people.ts), only for a code that
// still lets someone in: the team, who invited, whom for, and who and what is already there.
export interface InviteInfo {
  email?: string
  team?: string // the company's name (workspaceLabel)
  picture?: string // the team's picture, an inline image only
  by?: string // whoever made the invite
  name?: string // whom it is for: the name written on it, or the person it brings back
  about?: string // what they do, as whoever invited wrote it
  role?: Exclude<Role, 'owner'>
  access?: 'all' | 'picked'
  people?: { name: string; role: Role }[] // who is here already (a few)
  agents?: { name: string; role: string; picture?: string; tuca?: true }[] // the agents they will see (a few), the Tuca first
  leve?: boolean // whoever invited uses the Leve: the page speaks of colleagues and groups
}

// A person's own memories ("about me") live in this scope.
export const personScope = (personId: string): string => `person:${personId}`
export const scopePerson = (scope: string): string | undefined => (scope.startsWith('person:') ? scope.slice('person:'.length) : undefined)

export interface Message {
  id: string
  conversationId: string
  author: Author
  text: string
  at: number
  run?: Run
  routine?: RoutineRun // set on the message a routine posts (author kind 'routine')
  threadId?: string // a reply in a thread: the id of the message that started it (threads are one level deep)
  threadSummary?: ThreadSummary // on the message that started a thread: what the thread has covered
  title?: string // on a request: what it's about in a few words, made when work on it starts (src/core/titles.ts)
  via?: string // a person's message a harness sent over MCP: the harness key's name ("Claude Code"). The agent reads it; the screens don't show it
  stop?: { job: string } // the note left where a job stopped on its brakes (src/core/jobs.ts): it carries Continuar
  // A prompt of mine waiting its turn (its conversation had all its replies at once running, or its agent
  // goes one at a time): 'queue' while it waits, unset once its reply goes. Kept in the database, so it
  // outlives a restart (runs.ts, resumeQueued).
  sendMode?: 'queue'
  editedAt?: number // when its person last changed what it says, or which version of it is shown
  version?: { n: number; of: number } // edited after an agent answered: the version shown (and read by the agents), of how many
  threadArchivedAt?: number // on the message that started a thread: set aside, one line in the conversation until something new is said in it
  screen?: ScreenContext // asked from the screen (Tucano na tela): what was picked there. The DM shows where; the agent reads all of it
}

// What a question asked from the screen was about (src/main/screen-ask.ts): the app and window it came
// from, what was clicked, and the window's text as the system's accessibility read it. The picture
// goes with the message as an image.
export interface ScreenContext {
  app: string // "Slack", "Google Chrome"
  title?: string // the window's title
  url?: string // a browser's page
  element?: { role: string; name?: string; value?: string; editable?: true } // what was clicked (none: the whole window); editable: a field the person writes in, whole in `value`
  area?: { text?: string } // the person drew an area instead of clicking: the picture is only that, and `text` here is what is inside it
  text?: string // the window's visible text, up to 8,000 characters
}

// The agents a question from the screen may go to, as the bar draws them (the Tuca first).
export type ScreenAgent = Pick<Agent, 'id' | 'name' | 'handle' | 'role' | 'color' | 'customColor' | 'picture' | 'avatar' | 'avatarFinish' | 'kind'>

// Where a question from the screen went: its message, the DM, the agent, and why the router picked it.
export interface ScreenAsked {
  messageId: string
  conversationId: string
  agentId: string
  reason?: string
}

// A call waiting for the person's yes, in lines they read whole (src/shared/screen-approval.ts).
export interface ScreenApproval {
  id: string
  action: string // "send email"
  connector: string
  why?: string
  lines: { label: string; value: string }[]
  texts: { label: string; value: string }[] // the long ones: the message itself
}

// The answer to a question from the screen, as it stands: nothing yet, being written (the text so far and
// what the agent is doing), done, failed, or a question back to the person (answered in the DM).
export interface ScreenAnswer {
  state: 'waiting' | 'working' | 'done' | 'failed' | 'asking'
  text: string
  doing?: string // the step it is on, in a few words ("Lendo o GitHub")
  approval?: ScreenApproval // 'asking': a call the balloon can take the yes for
  inApp?: true // 'asking': something only Tucano's own window can take
  options?: string[] // 'asking': one question with these answers; picking one sends it as the next message
  error?: string
}

// When a message was said: a reply when it ended, anything else when it was written. `at` stays when it
// started, since that's what decides what it had read: agents read each other in that order.
export const saidAt = (m: Message): number => m.run?.endedAt ?? m.at

// A conversation as people read it: in the order things were said, and whoever is still working at the end.
export function asSaid(messages: Message[]): Message[] {
  const working = (m: Message): boolean => m.run?.status === 'working'
  return [...messages.filter((m) => !working(m)).sort((a, b) => saidAt(a) - saidAt(b)), ...messages.filter(working).sort((a, b) => a.at - b.at)]
}

// A thread's own summary, kept on its first message. `until`: the `at` of the last message it covers.
export interface ThreadSummary {
  text: string
  until: number
  at: number
}

// Dictation with whisper-cli. Unset paths are looked for in the usual places.
export interface VoiceSettings {
  bin?: string
  model?: string
  detect?: boolean // I speak other languages: whisper finds out which, instead of using the app's
  hidden?: boolean // no microphone button in the message field
}

export type VoiceModelId = 'recommended' | 'light' // the models the app downloads by itself

export interface VoiceStatus {
  bin?: string
  model?: string
  ready: boolean
  ownModel?: VoiceModelId // the model in use is one the app downloaded
  downloaded?: VoiceModelId[]
  downloading?: { model: VoiceModelId; received: number; total: number }
  error?: string // the last download failed
}

export interface LocalInfo {
  kind: 'image' | 'video' | 'pdf' | 'folder' | 'file'
  url?: string // to see it here: images and videos
  download?: string // on a server, where the file isn't on this computer: to save it here
}

export interface EndpointSettings {
  baseUrl: string // e.g. https://openrouter.ai/api/v1, http://localhost:11434/v1
  models: string[] // the ones the agents may run on
  hasKey?: boolean // computed: a key is saved
}

export interface Settings {
  node?: { apps?: AgentApp[]; folders?: string[]; device?: string } // this computer lent to servers' Tucanos (core/node-server.ts): the apps and folders it lends (its id there is core/node-device.ts's; `device`: where versions before kept it)
  workspaceName: string // the person's name: what the agents call them
  workspaceLabel?: string // the workspace's own name, in the switcher; unset: workspaceName
  workspacePicture?: string // on a server, the workspace's own picture at the top of the sidebar (a desktop's is in workspaces.json); unset: its initial
  context: string
  engines: Record<EngineId, EngineStatus>
  routerModel: string // a model id, or 'jev' for the classifier chosen in Settings › Classifiers (falls back to Haiku)
  defaultFallbackModel?: string // the reserve model of every agent with none of its own (Settings › Models)
  jevKey?: boolean // a TypeSafe key is saved (the key itself never leaves the core); kept for installs from before Settings › Classifiers
  classifiers?: ClassifierConfig[] // Settings › Classifiers: the model pairs that answer typed questions, one key each
  classifierJobs?: Partial<Record<ClassifierJob, string>> // which classifier serves each job; a job left out is off
  classifierKeys?: Record<string, boolean> // computed: which classifiers have a key saved (never the key itself)
  // An address in OpenAI's format the agents run on with no harness: its base URL and the models picked
  // from what it lists. The key is a secret (ENDPOINT_SECRET); `hasKey` only says one is saved.
  endpoint?: EndpointSettings
  voice?: VoiceSettings
  channelLayout?: ChannelLayout // the person's order and groups in the sidebar
  orgLayout?: Record<string, { x: number; y: number }> // the organogram's cards placed by hand (an agent's id, or 'me'); unset: laid out on its own
  browserProxy?: { when: ProxyWhen; label?: string } // the agents' browsers' own proxy: when it is used, and (computed) its address, with no user or password
  browserJev?: boolean // Jev finds what agents click in their browsers (each click sends the page to TypeSafe)
  memoryModel: string // summarizes conversations and extracts memories
  memoryLearning: 'approve' | 'auto' | 'off' // what extracted memories about me become
  repliesAtOnce?: number // replies running at once in one conversation (1 to 6); a new prompt past it waits its turn. Unset: 6, the most the app runs at once
  wikiCapture?: boolean // the curator reads the conversations and keeps what lasts; on when unset
  wikiEdits?: 'approve' | 'auto' // changing a page that exists: waits for me (the default) or goes in
  wikiReview?: 'weekly' | 'off' // reviews the wiki on its own once a week; by hand only otherwise (the default)
  wikiDir?: string // where the wiki's folder is (an Obsidian vault, say); inside the app's data when unset
  defaultModel?: string // the team's model: every agent's, unless its page picks its own (src/core/team-defaults.ts)
  defaultLimit: number // the team's monthly limit, per agent, unless its page sets its own
  approvalTtlHours: number
  questionDeadlineHours?: number // a question to someone else, unanswered this long: the requester is told (default 4)
  actionRules?: ActionRules // for every agent: which actions ask me first, which it does alone, which never (src/shared/actions.ts)
  autonomy?: Autonomy // every agent's level, unless its page sets its own (default normal)
  outsideGuard?: boolean // after reading something from outside, what goes out asks first even where rules let it run (default on)
  theme: 'system' | 'light' | 'dark'
  skin?: Skin // the look Completo wears: its colors and the landscape over the sidebar (src/shared/skins.ts). Unset: DEFAULT_SKIN
  holidayDecor?: boolean // Christmas: the hat, the snow and red for orange, Dec 1 to Jan 6 (shared/holiday.ts); unset: on
  language: Lang // the app's, and the language agents answer in
  emailReminderAt?: number
  viewMode?: 'leve' | 'completo' // how the app shows itself to this person: Leve (simple, no technical parts) or Completo (everything). Unset: Completo
  openAtLogin?: boolean // so routines run without me opening the app
  menuBarOnly?: boolean // a Mac: Tucano stays in the menu bar and out of the Dock
  runBudgetPct?: number // per reply, % of the agent's monthly limit before it pauses; default RUN_BUDGET_PCT
  reachOut?: boolean // agents may write to this person first, about a deadline they set, a question left open or a routine that keeps failing (src/core/reach.ts; default on)
  timeZone?: string // where this person is ("America/Sao_Paulo"), said by their window on a server, whose own clock is somewhere else
  autoContinue?: boolean // a reply that paused at its cap while it was getting somewhere, or that the app cut when it closed, goes on by itself (default on)
  runStallMinutes?: number // without any sign of life; default RUN_STALL_MINUTES
  telegram?: TelegramInfo // computed: the phone bot (spec §19)
  paused?: boolean // "Pausar tudo": no agent starts working, no routine runs
  quietHours?: { from: string; to: string } | null // "HH:MM": routines and triggers wait, and run late when it ends; null: off
  quota?: Quota // the Claude subscription's windows, from the last reply (spec §21)
  codexQuota?: CodexQuota // the Codex subscription's, read when the usage page is open
  opencodeQuota?: CodexQuota // the OpenCode Go subscription's, when OpenCode 2 tells (signed in through the OpenCode Console)
  // Each added login's (settings.accounts) subscription windows, by account id: a Codex one's read like
  // codexQuota; a Claude one's from the last reply that ran on it, as a 5-hour window and a week.
  accountQuotas?: Record<string, CodexQuota>
  // The harnesses agents may run on, picked in the introduction. Unset: every one that's ready.
  harnesses?: EngineId[]
  // The first-run introduction: unset on an existing install (no intro), done:false to show it (a new install, or "Rever a introdução")
  onboarding?: {
    done: boolean
    checklistHidden?: boolean // the missions, hidden from the sidebar
    workspaceManagerSeen?: boolean
    carried?: boolean // the general settings came from another workspace
    fresh?: boolean // a new install: the sidebar starts short and grows with the missions
    showAll?: boolean // "Mostrar tudo de uma vez": the whole sidebar, missions or not
    seen?: string[] // the sidebar parts a mission brought that the person already opened (no "new" tag)
    channel?: string // the channel the introduction made, where the first message waits
    tour?: { done?: string[]; skipped?: boolean } // the marks over the real screens, once each
    // Someone who came in with an invite: who invited them (name and id), what they do, when, and
    // whether the app already opened on their welcome from the Tuca (landed: once).
    guest?: { by?: string; byId?: string; about?: string; at?: number; landed?: true }
    teamNameSkipped?: true // "Agora não" to the team's name before the first invite (Completo): not asked again
    loneCardHidden?: true // "Agora não" on the Leve's "Trabalhe com o seu time aqui": alone on a server on purpose
  }
  folded?: string[] // the ids of what I folded in the sidebar
  sidebarHidden?: string[] // what I took out of the sidebar: top items (sidebar-top.ts TOP_ITEMS) and channels as `channel:<id>`; unset: none
  lastImageFolder?: string // the folder the last picture was saved to, so the next one goes there in one click
  navOrder?: string[] // my order for the items at the top of the sidebar (sidebar-top.ts TOP_ITEMS); unset: as they come
  agentOrder?: string[] // my order for the agents in the sidebar, by agent id, kept within each sector; unset: as they come
  sectorOrder?: string[] // my order for the sidebar's sectors, by the head's id ('none' for agents in no sector); unset: as they come
  sounds?: boolean // the toucan's chirp on a notification; unset: on
  stepsOpen?: boolean // a reply's whole list of steps open while the agent works; unset: off (its live line and last few steps show)
  // The model's reasoning, dim and small under the steps, as it arrives. Unset: off, so nobody
  // meets a reply's guts unless they went looking for them (it is the agent's, not the answer's).
  showThinking?: boolean
  seenVersion?: string // the last version whose news I closed; an update past it shows what's new once
  looksSeen?: boolean // I was shown the looks once (components/Looks.tsx), or came after they existed
  accounts?: Account[] // more logins of Claude Code or Codex, beside the one each already has
  primaryAccounts?: Partial<Record<AccountEngine, string>> // the primary login of a harness with accounts (its id, or unset: the usual login); the reply goes there first
  surveys?: boolean // the owner sees the small surveys in the sidebar's foot (core/feedback.ts); unset: on
  // Anonymous usage data to the people who make Tucano (core/usage-telemetry.ts, docs/telemetry.md): the
  // owner's choice, asked on the introduction's last screen. Unset: off (on where TUCANO_TELEMETRY_DEFAULT=on).
  telemetry?: boolean
  telemetryLock?: 'do_not_track' | 'env' // computed: the environment keeps it off (DO_NOT_TRACK, TUCANO_TELEMETRY=off)
  telemetryOn?: boolean // computed: whether it is on now (the setting, its default and the environment together)
  // The owner answered, whatever they said: on the card in the corner (UsageInvite), in the introduction or with the
  // switch. Only that they won't be asked again: consent is `telemetry` alone.
  telemetryInvited?: boolean
  tucaApplyNow?: boolean // what the Tuca changes inside the app (agents, teams, channels, routines) applies at once, with Desfazer; access waits for a click. Unset: on
}

// Which chirp a notification plays: a knock when an agent needs me, two notes when the work
// is done, none when I turned the sounds off. The system's own notification is always silent,
// so this is the only sound the app makes.
export function chirpOf(kind: 'approval' | 'question' | 'done' | undefined, sounds: boolean | undefined): 'chama' | 'pronto' | null {
  if (sounds === false) return null
  return kind === 'approval' || kind === 'question' ? 'chama' : 'pronto'
}

// Another login of a harness (a work account beside a personal one), in a folder of its own
// in the app's data: Claude Code's CLAUDE_CONFIG_DIR (with its own Keychain entry), Codex's
// CODEX_HOME, Antigravity's home (HOME) with no keychain in it, where agy keeps the login in a file
// (only on a Mac: elsewhere its login goes to the system's store, whatever the home).
// The person signs in through the CLI itself; the app never sees the credentials.
export const ACCOUNT_ENGINES = ['claude', 'codex', 'antigravity'] as const satisfies readonly EngineId[]
// Where a harness may have another account: Antigravity's only on a Mac.
export const accountsOn = (engine: AccountEngine, os: Os): boolean => engine !== 'antigravity' || os === 'mac'
export type AccountEngine = (typeof ACCOUNT_ENGINES)[number]
export interface Account {
  id: string
  engine: AccountEngine
  name: string // what the person calls it ("Trabalho")
  loggedIn?: boolean // computed, from the CLI's own status
  detail?: string // computed: the plan it's on, as the CLI says
}

// What the main process does in an agent's browser for the core, and what it answers (spec §24).
export type BrowserOp =
  | 'open'
  | 'snapshot'
  | 'click'
  | 'at' // what a click at { x, y } would land on
  | 'type'
  | 'fill'
  | 'key'
  | 'scroll'
  | 'back'
  | 'text'
  | 'frame'
  | 'show'
  | 'hide'
  | 'close'
  | 'clear'
  | 'input'
  | 'headful' // the page is a bot check: the same lane, in a real window (chrome.ts)
  | 'exit' // from now on it goes out to the internet this way ({ way }), and opens { url } again
  | 'captcha' // looks at the page's captcha, ticks its box ({ tick }) or answers its puzzle ({ moves }): chrome-captcha.ts
  | 'forget' // signs the profile out of one site ({ site }): its cookies and what it stored go, the rest stays

// What I do on the agent's browser from the panel, when it has no window of its own
// (Tucano as a server): x and y are fractions of the screen. A mouse sends its press, its moves and its release
// as they happen, so a drag is a drag on the page too; `click` is both at once (the phone's tap). `at`: when it
// was made, by the sender's clock, so a drag that arrives in bunches still plays at the pace of the hand.
export type BrowserInput = { kind: 'click'; x: number; y: number } | { kind: 'down' | 'move' | 'up'; x: number; y: number; at?: number } | { kind: 'text'; text: string } | { kind: 'key'; key: string } | { kind: 'scroll'; dx?: number; dy: number }

export interface BrowserElement {
  ref: number // its number in the last snapshot of the page
  role: string // botão, link, campo, lista, checkbox… or the ARIA role
  label: string
  value?: string // what a field or list holds now (passwords masked)
  checked?: boolean
  disabled?: boolean
  inView: boolean
  focused?: boolean // where a key goes now
  multiline?: boolean // a text area or an editable block: Enter there often sends (a comment, a message)
  submits?: string // a field in a form: the label of the button that sends it (what Enter does)
  loose?: boolean // nothing in the page says it is a control: a plain box the cursor turns into a hand over
  says?: string // of a loose one whose label is cut: all its words
}

// What a click at a point of the screen would land on (shared/page.ts, AT). No label: the page doesn't say.
export interface BrowserUnder {
  label: string
  says: string // every word that may tell what it does
  mark: string // which element, and where: the same one again later
}

export interface BrowserReply {
  url: string
  title: string
  frame?: string // base64 JPEG of what's on screen
  w?: number // the viewport, in CSS pixels
  h?: number
  scrollY?: number
  scrollH?: number
  elements?: BrowserElement[]
  under?: BrowserUnder // for the 'at' op
  text?: string
  shown?: boolean // the window is open for me
  headful?: boolean // drawn in a real window because this site only lets a real browser through (not a takeover)
  point?: { x: number; y: number } // where it just clicked or typed, as a fraction of the viewport
  signs?: PageSigns // what the page is when it isn't the page: a bot check, a refusal, a wall (shared/wall.ts)
  captcha?: CaptchaSeen // a captcha on the page that still wants an answer (shared/captcha.ts)
  captchaWas?: CaptchaVendor // the one the 'captcha' op found when it started, passed since or not
  captchaWrong?: boolean // whether it said the answer just handed in was wrong, where it says so
  picture?: { data: string; w: number; h: number } // the one still there alone, base64 JPEG, for that op
  exit?: BrowserExit // the way it goes out to the internet now, when it isn't the usual one (core/exits.ts)
}

// An agent's browser as the side panel shows it (spec §24): the last frame and what it did.
// With several people an agent has one per person and one for the team (shared/lane.ts): `lane` tells
// them apart, and a person's own reaches no one else.
export interface BrowserView {
  agentId: string
  lane: string // which profile of the agent this is
  person?: string // whose profile, when it is one person's (several people); unset: the team's, or the only one
  url: string
  title: string
  frame?: string // data:image/jpeg URL of the page as it is now
  shown: boolean // the window is open for me ("Assumir"): I'm driving
  log: { label: string; detail: string; at: number }[] // the latest actions, oldest first
  doing?: { label: string; detail: string } // the action under way ("Clicando em", "Buscar")
  cursor?: { x: number; y: number; at: number } // where the agent last clicked or typed, as a fraction of the screen
  conversationId?: string // the conversation whose reply drives it now: only who sees that one sees the page
  exit?: { way: Exclude<BrowserExit, 'direct'>; name: string } // going out through the person's computer (its name) or a proxy (its address)
  at: number
}

// A site an agent's browser is signed in to, in one profile ("where you signed in").
export interface BrowserSession {
  agentId: string
  site: string // the host, without www
  since: number
  used: number // when that profile was last on it
}

// What a person reads of the open sessions: their own profiles' (alone, everything); the team's, an admin;
// anyone else with several people, only how many there are.
export interface BrowserSessions {
  mine: BrowserSession[]
  team?: BrowserSession[]
  teamCount?: { sites: number; agents: number }
}

export interface Quota {
  fiveHour?: { utilization: number; resetsAt: number } // 0..1, ms
  sevenDay?: { utilization: number; resetsAt: number }
  at: number
}

// The Codex subscription's windows, as its app-server tells (account/rateLimits/read): how long
// each is depends on the plan (Plus has only the week).
export interface CodexQuota {
  windows: { minutes: number; utilization: number; resetsAt: number; name?: 'rolling' | 'month' }[] // 0..1, ms; name: a window told by name, not length
  plan?: string // "plus", "pro"…
  at: number
}

// Claude Code's windows in the shape of the others: the 5-hour one and the week, the ones it reported.
export function claudeWindows(q: Quota): CodexQuota | undefined {
  const windows = [
    ...(q.fiveHour ? [{ minutes: 300, ...q.fiveHour }] : []),
    ...(q.sevenDay ? [{ minutes: 10_080, ...q.sevenDay }] : [])
  ]
  return windows.length ? { windows, at: q.at } : undefined
}

// Whether `now` falls in the quiet hours (which may cross midnight).
export function inQuietHours(q: Settings['quietHours'], now = new Date()): boolean {
  if (!q || !validTime(q.from) || !validTime(q.to) || q.from === q.to) return false
  const m = now.getHours() * 60 + now.getMinutes()
  const [fh, fm] = q.from.split(':').map(Number) as [number, number]
  const [th, tm] = q.to.split(':').map(Number) as [number, number]
  const from = fh * 60 + fm
  const to = th * 60 + tm
  return from < to ? m >= from && m < to : m >= from || m < to
}

export interface TelegramInfo {
  bot?: string // @username, when a token is saved
  chat?: string // the paired chat's name
  code?: string // to pair: send "/start <code>" to the bot
  error?: string
}

// Guards per reply (spec §3), so nothing runs away unattended (a routine at 3 a.m.)
// without cutting long work that is going somewhere.
// Routines an agent can have on at once, so it can't schedule itself without end. Each agent can
// change it on its page (no upper bound: the monthly limit still holds); this is the default.
export const MAX_AGENT_ROUTINES = 10
// A whole number, at least 1: what the core enforces, whatever reached it.
export const routineCap = (n: number | undefined): number => (Number.isFinite(n) ? Math.max(1, Math.round(n as number)) : MAX_AGENT_ROUTINES)

export const RUN_BUDGET_PCT = 10 // past this share of the month, the reply pauses and asks to continue
export const AUTO_CONTINUES = 10 // times in a row a reply that paused while getting somewhere goes on by itself: a backstop, since each time it must have moved
export const RUN_STALL_MINUTES = 20 // no text, no tokens, no tool finishing: stuck
export const REPEAT_WARN = 3 // the same call with the same result: the agent is told to change course
export const REPEAT_STOP = 5 // ...and then the reply stops
export const ERRORS_STOP = 8 // tool calls failing in a row
export const SAME_TOOL_WARN = 15 // one connector tool called this many times in a reply (paging a whole history): told to narrow it
export const SAME_TOOL_STOP = 60 // ...and past it, that tool is refused for the rest of the reply
export const SLEEPS_FREE = 1 // commands that start by sleeping 20 s or more: the first runs, the next ones are refused
export const SLEEPS_STOP = 4 // refused sleeps in a reply before it stops
export const PENDING_WAIT_MINUTES = 5 // a connector result still running (a SQL statement) is awaited by the app this long

// What a reply counts against limits: a token read from the cache costs about a
// tenth of a new one, so it counts a tenth. The input counts the cache reads in; more cache reads than
// input means they came apart from it (an Antigravity receipt): the input is all new then.
export const CACHE_READ_WEIGHT = 0.1
export const countedTokens = (u: { inputTokens: number; cacheReadTokens: number; outputTokens: number }): number =>
  Math.round((u.cacheReadTokens > u.inputTokens ? u.inputTokens + u.cacheReadTokens * CACHE_READ_WEIGHT : u.inputTokens - u.cacheReadTokens * (1 - CACHE_READ_WEIGHT)) + u.outputTokens)
// Every token, as the CLI counts it, cache reads at full weight: the same rule for when they came apart.
export const rawTokens = (u: { inputTokens: number; cacheReadTokens: number; outputTokens: number }): number =>
  (u.cacheReadTokens > u.inputTokens ? u.inputTokens + u.cacheReadTokens : u.inputTokens) + u.outputTokens

// `windows`: the install command for PowerShell, where the POSIX one doesn't run.
export const ENGINES: Record<EngineId, { label: string; cli: string; login: string; install: string; min?: string; windows?: string; site: string }> = {
  claude: { label: 'Claude Code', cli: 'claude', login: 'claude auth login', install: 'curl -fsSL https://claude.ai/install.sh | bash', windows: 'irm https://claude.ai/install.ps1 | iex', site: 'https://code.claude.com' },
  codex: { label: 'Codex', cli: 'codex', login: 'codex login', install: 'npm install -g @openai/codex', site: 'https://github.com/openai/codex' },
  opencode: { label: 'OpenCode', cli: 'opencode', login: 'opencode auth login', install: 'curl -fsSL https://opencode.ai/install | bash', windows: 'npm install -g opencode-ai', site: 'https://opencode.ai' },
  pi: { label: 'Pi', cli: 'pi', login: 'pi', install: 'npm install -g @earendil-works/pi-coding-agent', site: 'https://pi.dev' },
  antigravity: { label: 'Antigravity CLI', cli: 'agy', login: 'agy', install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash', windows: 'irm https://antigravity.google/cli/install.ps1 | iex', site: 'https://antigravity.google/docs/cli/overview' },
  cursor: { label: 'Cursor CLI', cli: 'cursor-agent', login: 'cursor-agent login', install: 'curl https://cursor.com/install -fsS | bash', windows: "irm 'https://cursor.com/install?win32=true' | iex", site: 'https://cursor.com/cli' },
  grok: { label: 'Grok', cli: 'grok', login: 'grok login', install: 'curl -fsSL https://x.ai/cli/install.sh | bash', site: 'https://x.ai/cli' },
  cline: { label: 'Cline CLI', cli: 'cline', login: 'cline auth', install: 'npm install -g cline', site: 'https://docs.cline.bot/cli/cli-reference' },
  hermes: { label: 'Hermes', cli: 'hermes', login: 'hermes setup', install: 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash', min: '0.22.0', site: 'https://hermes-agent.nousresearch.com' },
  // No program to install: the app itself talks to an address in OpenAI's format (OpenRouter, OmniRoute,
  // Ollama, LM Studio, vLLM…) with a key, and runs each reply's tools itself (src/core/engines/endpoint.ts).
  endpoint: { label: 'Endpoint', cli: '', login: '', install: '', site: 'https://openrouter.ai' },
  copilot: { label: 'GitHub Copilot', cli: 'copilot', login: 'copilot login', install: 'npm install -g @github/copilot', site: 'https://github.com/features/copilot/cli' },
  // No sign-in command: the DeepSeek API key, or OpenCode Go's, goes in `dsh web` (Models), or DEEPSEEK_API_KEY /
  // OPENCODE_API_KEY in the environment.
  dsh: { label: 'DeepSeek Harness', cli: 'dsh', login: 'dsh web', install: 'npm install -g @deepseek-ai/dsh', site: 'https://github.com/deepseek-ai/deepseek-harness' }
}
export const ENGINE_IDS = Object.keys(ENGINES) as EngineId[]

// Codex or Claude Code being set up from the introduction, with no terminal (src/core/engine-setup.ts):
// getting the CLI, then the CLI's own sign-in (the screen does the test reply after).
export type SetupEngine = 'claude' | 'codex'
export interface SetupState {
  engine: SetupEngine
  step: 'install' | 'login'
  state: 'running' | 'done' | 'error' | 'cancelled'
  progress?: number // 0..1, while downloading
  url?: string // the sign-in page, in case the browser didn't open
  error?: string
}

// A harness's sign-in in the server's own terminal (src/core/login-terminal.ts), shown on a page or a phone.
export interface LoginScreen {
  id: string
  engine: EngineId
  account?: string // another login's id (Settings › Accounts); unset: the harness's usual one
  lines: string[]
  url?: string // the page to open, as the CLI shows it
  code?: string // a code to type on that page
  hint?: string // what to do first, for a harness whose sign-in starts inside its own screen
  state: 'running' | 'done' | 'failed' | 'cancelled'
  error?: string
}
export const LOGIN_KEYS = ['enter', 'up', 'down', 'left', 'right', 'esc', 'tab', 'backspace', 'space'] as const
export type LoginKey = (typeof LOGIN_KEYS)[number]

// A harness starts picked only when it can actually run: one not installed or not
// signed in yet starts off.
export const startsPicked = (st: EngineStatus): boolean => !st.soon && st.loggedIn

// Hints and labels read the language when shown (getters), so a list made once still switches.
const model = (id: string, engine: EngineId, label: string, hint: string): Model => ({
  id,
  engine,
  label,
  get hint() {
    return L(hint)
  }
})

export const MODELS: Model[] = [
  model('sonnet', 'claude', 'Sonnet', 'shared.types.modelHint.sonnet'),
  model('opus', 'claude', 'Opus', 'shared.types.modelHint.opus'),
  model('fable', 'claude', 'Fable', 'shared.types.modelHint.fable'),
  model('haiku', 'claude', 'Haiku', 'shared.types.modelHint.haiku'),
  model('gpt-5.6-luna', 'codex', 'GPT-5.6 Luna', 'shared.types.modelHint.gpt56Luna'),
  model('gpt-5.6-terra', 'codex', 'GPT-5.6 Terra', 'shared.types.modelHint.gpt56Terra'),
  model('gpt-5.6-sol', 'codex', 'GPT-5.6 Sol', 'shared.types.modelHint.gpt56Sol')
]

const effort = (id: Effort, label: string): { id: Effort; label: string } => ({
  id,
  get label() {
    return L(label)
  }
})

export const EFFORTS: { id: Effort; label: string }[] = [effort('low', 'shared.types.effort.low'), effort('medium', 'shared.types.effort.medium'), effort('high', 'shared.types.effort.high'), effort('xhigh', 'shared.types.effort.xhigh')]

// A model the app doesn't list, by the name a company gateway gives it: kept as "<engine>:<name>".
export const customModel = (engine: EngineId, name: string): string => `${engine}:${name.trim()}`
// A model to run with: a custom one with no name yet falls back to the default.
export const usable = (m: Model | undefined): Model | undefined => (m?.id ? m : undefined)

// Models a harness lists on its own (Codex's catalog), known once it's read: their names
// show everywhere (an agent's page, Tuca's list), not just in the picker.
const found = new Map<string, Model>()
export const rememberModels = (list: Model[]): void => {
  for (const m of list) found.set(customModel(m.engine, m.id), m)
}
// A Codex model as an agent keeps it: the app's own ids stay as they were, the rest go by name.
export const codexValue = (slug: string): string => (MODELS.some((m) => m.id === slug) ? slug : customModel('codex', slug))

export const modelInfo = (id: string): Model | undefined => {
  const listed = MODELS.find((m) => m.id === id)
  if (listed) return listed
  const known = found.get(id)
  if (known) return known
  const engine = ENGINE_IDS.find((e) => id.startsWith(`${e}:`))
  if (!engine) return undefined
  const name = id.slice(engine.length + 1).trim()
  return { id: name, engine, label: name, hint: L('shared.types.customName') }
}

export interface ConnectorTool {
  name: string
  description: string
  cls: ToolClass
  enabled: boolean
  highRisk: boolean
  isNew: boolean // appeared after the first sync; starts disabled until reviewed
  floor?: ToolClass // the server says it's at least this (a node's command or file write): the class can't go below it
  lockedHighRisk?: boolean // the server marks it high risk (a computer's owner did, on a node): it can't be unmarked here
}

export type ConnectorAuth = 'none' | 'token' | 'oauth'
export type ConnectorStatus = 'connected' | 'connecting' | 'needs_auth' | 'error' | 'disconnected'
// Bounds for a custom connector's per-call timeout (seconds). 900 s matches the Claude/Codex gateway timeout.
export const CONNECTOR_TIMEOUT_DEFAULT_S = 120
export const CONNECTOR_TIMEOUT_MIN_S = 1
export const CONNECTOR_TIMEOUT_MAX_S = 900
// Whose a connector's account is: the team's (one account, connected by an admin) or each person's (everyone
// connects their own, used only in their own DM; there is no team account on it).
export type ConnectorScope = 'team' | 'person'

export interface Connector {
  id: string
  name: string
  kind: 'remote' | 'stdio'
  url?: string // remote
  command?: string // stdio
  args?: string[]
  envKeys?: string[] // names only; values are secrets
  auth: ConnectorAuth
  // The picture this connector wears in the app, as a data URL (an image picked by the person): a
  // server added by hand is otherwise a terminal or a globe. Empty: the store's mark, or its kind's icon.
  icon?: string
  scope?: ConnectorScope // unset: the team's
  // Custom per-call timeout in seconds (custom connectors only); unset uses CONNECTOR_TIMEOUT_DEFAULT_S (120 s).
  timeoutSeconds?: number
  seenAt?: number // a computer lent to this server: when it was last connected (unset: not since this was kept)
  // On a connector that is each person's, `status` and `error` say nothing (there is no team account):
  // `mine` is the reader's own account, when they connected one, and `people` who connected theirs (admins only).
  mine?: { status: ConnectorStatus; error?: string }
  people?: string[]
  status: ConnectorStatus
  error?: string
  setupRequired?: boolean // The service needs a settings change before reconnecting.
  errorDetail?: string // the raw error and its causes (a certificate's code, the DNS's), under "Ver detalhes"
  tools: ConnectorTool[]
}

export interface ConnectorInput {
  name: string
  kind: 'remote' | 'stdio'
  url?: string
  auth?: ConnectorAuth
  token?: string
  command?: string
  args?: string[]
  env?: Record<string, string>
  timeoutSeconds?: number
}

// What changes in a connector added by hand (ConnectorManager.update). Its kind never does.
export interface ConnectorPatch {
  name?: string
  url?: string
  auth?: ConnectorAuth
  token?: string
  command?: string
  args?: string[]
  env?: Record<string, string | null> // the whole list: null keeps a saved value, a name left out goes
}

// An MCP server found in a harness's own setup (Claude Code, Codex,
// OpenCode), to add as a connector. Names only: its secrets stay in the core.
export interface HarnessMcp {
  key: string // the same server in two harnesses has one key
  name: string
  kind: 'remote' | 'stdio'
  address: string // url, or command and args
  harnesses: EngineId[]
  envKeys?: string[]
  missing?: string[] // headers the app can't send (only a Bearer token)
  added?: boolean // already a connector
}

export type ApprovalState = 'pending' | 'approved' | 'refused' | 'expired'

// What became of the call once it was approved: it ran and went through, it ran and came back an
// error, or nothing ran (a computer that was off, an access that changed, a refusal). Left out
// while the call is on its way, so a card can say "approved, waiting" without inventing a result.
export type ApprovalResult = 'done' | 'error' | 'not_run'

// The approval an agent asks with request_access: a grant, not a tool call.
export const ACCESS_REQUEST = 'request_access'

// An agent asking a person to connect their own account on a connector that is each person's (request_account):
// an approval on that connector whose tool is CONNECT_ACCOUNT and whose `account` is that person. No one says yes
// to it: it is settled when their account there connects, or refused ("not now") by them.
export const REQUEST_ACCOUNT = 'request_account'
export const CONNECT_ACCOUNT = 'connect_account'

// An agent asking for a service of the store that isn't connected here yet (request_access, by its name): an approval
// with no connector behind it, `args.service` being the store's id. Its card connects the service right there; the yes
// only counts once it is connected, and gives the agent its access to it.
export const CONNECT_SERVICE = 'connect_service'
export const serviceAsked = (a: Pick<Approval, 'tool' | 'args'>): string | undefined => (a.tool === CONNECT_SERVICE && typeof a.args['service'] === 'string' ? a.args['service'] : undefined)

// The tool an agent carries on with in its DM with whoever asked, from a conversation other people read, when
// what was asked needs that person's own account. It leaves a private request (Delegation.private).
export const CONTINUE_IN_DM = 'continue_in_dm'

// A result an agent hands over as a card (deliver_result, src/core/result-card.ts): what was settled,
// in a few lines a person reads at a glance, and what they might want next. A click on one of those
// sends it as their message, in the same conversation.
export interface ResultCard {
  title: string // "Consulta marcada"
  state?: 'done' | 'stopped' // finished, or stopped halfway. Unset on a card from before proofs
  badge?: string // where it stands, short: "já está na sua agenda"
  proof?: ResultProof // what shows it works
  unchecked?: string // the agent didn't check it, and why: the card says so
  rows: { label: string; value: string }[] // "Quando" · "quinta, 3/12, às 14h"
  needs?: string // what is left for the person to do
  link?: { url: string; label?: string } // a page to open (http or https), apart from the actions
  actions?: string[] // "Avisar minha mãe no WhatsApp": the first is the one it would do
}

// What shows a result is real. The pictures and the step are things the app saw happen in the work the
// card ends (src/core/result-card.ts seenIn); before and now are the agent's words for what came out of them.
export interface ResultProof {
  image?: string // an artifact: how it is now
  imageBefore?: string // an artifact: how it was
  before?: string // "lembrou em 0 de 3 testes"
  now?: string // "lembrou em 3 de 3"
  step?: { messageId: string; id: string; what: string; failed?: true } // the step that checked it, and the reply it's in; failed: it ended in an error
}

// A mini-app an agent made in a conversation (create_app, src/core/mini-apps.ts): a page of its own
// HTML that runs isolated (src/shared/mini-app-kit.ts) and reaches Tucano only through the connector
// tools it was made with. Reading runs at once; anything that writes is confirmed by the person in
// Tucano's own window first. It fetches its data each time it opens, so it's up to date without the agent.
export interface MiniApp {
  id: string
  agentId: string // who made it: its connectors and access are what the app runs with
  conversationId: string // where it was made: whoever sees that conversation sees the app
  messageId: string // the reply that made it
  title: string
  tools: MiniAppTool[]
  version: number // 1 when made; each update_app adds one
  versionId: string // the current version's page (src/core/mini-apps.ts appFile)
  createdBy?: string // the person it was made for
  summary?: string // the line the app shows of itself on cards and the Home ("4 pra fazer"), set by the page
  createdAt: number
  updatedAt: number
  pinned?: boolean // in this person's sidebar (a person's own: filled for each one)
}

// One thing a mini-app keeps of its own (src/core/mini-apps.ts dataMiniApp): a list's item, a tick.
export interface MiniAppRecord {
  id: string
  value: unknown
  by?: string // who set it last: a person's id, or an agent's
  at: number
}

// A tool a mini-app may call, by the name the agent used when it made it ("asaas__list_payments").
export interface MiniAppTool {
  name: string
  connectorId: string
  tool: string
  write: boolean // anything but reading: confirmed by the person before it runs
}

// Where a mini-app's page is served: the desktop's tucano:// scheme, or a server's own /app path.
export const miniAppUrl = (a: Pick<MiniApp, 'versionId'>, theme: 'light' | 'dark'): string =>
  `${(globalThis as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__ ? './app/' : 'tucano://app/'}${a.versionId}/index.html?theme=${theme}`

// Where an agent got what an approval rests on: an e-mail, a file, a page. `link`: a page's address,
// or the id of a document in Meus arquivos; without one it's a name only.
export interface ApprovalSource {
  name: string
  link?: string
}

export interface Approval {
  id: string
  hash: string // sha256 of connector, tool and canonical arguments
  agentId: string
  conversationId: string
  messageId: string
  connectorId: string
  connectorName: string
  tool: string
  args: Record<string, unknown>
  why: string
  highRisk: boolean
  state: ApprovalState
  reason?: string
  outcome?: string // short summary of what happened when it ran
  result?: ApprovalResult // what became of the call: not written until it's over
  createdAt: number
  expiresAt: number
  decidedAt?: number
  requestedBy?: string // the person whose request the agent was working on
  decidedBy?: string // the person who decided it
  behalf?: string // what it's for, when not a person's message: "rotina da Ana", "rotina do #vendas"
  account?: string // the person whose own account the call runs on: theirs alone to see and decide
  checked?: string // what the agent checked before asking, in its words: "Veio 12% acima de outubro…"
  sources?: ApprovalSource[] // where it got that from
  canAlways?: boolean // whether "always allow" means anything for it (src/shared/always.ts); said for the phones
}

// A person's memories are `person:<id>` (personScope); otherwise the scope is the id of the one agent they belong to.
export type MemoryScope = string
export type MemoryState = 'active' | 'pending' | 'archived' | 'forgotten'

export interface Memory {
  id: string
  scope: MemoryScope
  text: string
  state: MemoryState
  origin: 'agent' | 'extraction' | 'me'
  agentId?: string // the agent that saved it, when origin is 'agent'
  conversationId?: string
  messageIds: string[] // evidence
  replaces?: string // the memory this one supersedes; it becomes archived when this one is active
  reason?: string // why it was forgotten
  privateTo?: string // an agent's note made in a DM: that DM's person's alone
  createdAt: number
  confirmedAt: number // creation, edit, "still valid", or reinforced by a later conversation
}

export const SUMMARY_WINDOW = 30 // messages kept verbatim after a consolidation
export const SUMMARY_MAX_AFTER = 50 // more than this after the summary triggers one
export const STALE_DAYS = 60

// Code in a message, a fenced block or inline code, is quoted content: a @handle there neither
// calls the agent (mentioned() in the core) nor is bolded on screen (the message view). A fence
// closes on the same run of backticks or tildes it opened with, so a ```` block can show a ``` one.
export const CODE_SPANS = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)|`[^`\n]*`/g

// How much of each memory scope goes in every prompt, in characters. The most
// recently confirmed fill it; the older ones past it aren't lost: agents search
// them with search_memories, offered only while some memory is past the budget.
export const MEMORY_PROMPT_BUDGET = 8_000
export function splitForPrompt(active: Memory[]): { prompt: Memory[]; searchable: Memory[] } {
  const sorted = [...active].sort((a, b) => b.confirmedAt - a.confirmedAt)
  let used = 0
  const cut = sorted.findIndex((m) => (used += m.text.length + 1) > MEMORY_PROMPT_BUDGET)
  return cut < 0 ? { prompt: sorted, searchable: [] } : { prompt: sorted.slice(0, cut), searchable: sorted.slice(cut) }
}
export const isStale = (m: Memory, now = Date.now()): boolean => m.state === 'active' && now - m.confirmedAt > STALE_DAYS * 86_400_000

// ---------- the agent's computer ----------

export type ComputerState = 'off' | 'starting' | 'running' | 'stopped' | 'no_docker' | 'error'

export interface Service {
  name: string
  command: string
  port: number // inside the computer (on a Mac computer: on the Mac)
  url?: string // on the Mac (127.0.0.1), while the computer runs
  running: boolean
  startedAt: number
  conversationId?: string // started by a reply there: only who sees that conversation sees it
}

export interface ComputerInfo {
  agentId: string
  state: ComputerState
  detail?: string // what is happening, or what went wrong
  folder: string // /work, on the Mac (on a Mac computer: its default working folder)
  services: Service[]
  kind?: ComputerKind
}

export type ArtifactKind = 'image' | 'video' | 'markdown' | 'html' | 'pdf' | 'csv' | 'text' | 'file'

export interface Artifact {
  id: string
  agentId: string
  conversationId: string
  messageId: string
  kind: ArtifactKind
  name: string // file name, also its path in the app's artifact store
  title: string
  source: string // where it came from: a path in the computer, or a URL for screenshots
  size: number
  createdAt: number
}

// An image I attach to a message (dropped, pasted or picked), on its way to the core.
export interface ImageUpload {
  name: string
  mime: string // image/png, image/jpeg, image/gif or image/webp
  data: string // base64
  marks?: string // it is a picture an agent showed (an artifact), with the person's marks on it
}
export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024 // what the models take per image
export const MAX_IMAGES_PER_MESSAGE = 10

// A file I attach to a message that isn't an image (a PDF, a Word doc, a spreadsheet, text): kept with
// the message, and what it says goes to the agents as text (any engine, with a computer or not).
export interface FileUpload {
  name: string
  data: string // base64
}
export const MAX_FILE_BYTES = 20 * 1024 * 1024 // as the wiki takes
export const MAX_FILES_PER_MESSAGE = 5

// In a browser (Tucano as a server) the server itself serves them, under /artifact.
export const artifactUrl = (a: Pick<Artifact, 'id' | 'name'>): string =>
  `${(globalThis as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__ ? './artifact/' : 'tucano://artifact/'}${a.id}/${encodeURIComponent(a.name)}`

// ---------- routines (spec §14) ----------

export interface Schedule {
  days: number[] // 0 = Sunday … 6 = Saturday
  time: string // "HH:MM", Mac local time; with `times`, the first of them
  times?: string[] // several times a day (a week's days or a day of the month): every one, sorted, two or more; unset with one
  once?: boolean // runs at the next matching time, then turns itself off
  date?: string // "YYYY-MM-DD": that day only, at `time` (always once; `days` is its weekday)
  monthDay?: number // 1–31: every month on that day (a shorter month's last day), at `time`
}

// What starts a routine other than the clock (spec §17): it checks a connector every few minutes,
// or listens on the Mac itself for a script, a git hook, Xcode… A call from the internet reaches a
// webhook only when its person turns on "Receber de fora" (`outside`, src/core/hooks-outside.ts).
export type Trigger =
  | {
      kind: 'poll'
      connectorId: string
      tool: string // a read tool of that connector, e.g. Linear's list_issues
      args: Record<string, unknown>
      everyMinutes: number
      seen?: string[] // ids of the items already handled (or there when it started)
      checkedAt?: number
      error?: string // why the last check failed
    }
  | { kind: 'webhook'; token: string; outside?: HookOutside } // POST http://127.0.0.1:WEBHOOK_PORT/gatilho/<token>
  | {
      // The conversation went quiet: nothing running there, nothing waiting to try again, no message for
      // `minutes`. A team left on a piece of work is woken to keep at it (src/core/routines.ts, quiet).
      kind: 'quiet'
      minutes: number
      fired?: number[] // when it ran in the last day (QUIET_DAY_MAX)
      idle?: number // runs in a row whose work moved nothing (QUIET_IDLE_STOP)
      judged?: string // the last run's reply, once counted in `idle`
    }

export const WEBHOOK_PORT = 47_717

export const QUIET_MINUTES = [15, 30, 60, 120, 240] // what the form offers
export const QUIET_MIN = 5 // the least the core takes, whatever reached it
export const QUIET_MAX = 24 * 60
export const QUIET_DAY_MAX = 48 // runs in a day, at most: a backstop on what it spends
export const QUIET_IDLE_STOP = 3 // runs in a row that moved nothing: it turns itself off

// The services a call from outside can say it came from, by its headers; 'standard' is the Standard
// Webhooks signature (webhook-signature or svix-signature), which many services send.
export type HookService = 'github' | 'stripe' | 'linear' | 'standard'
// What a call must carry: a service's signature, or a password in the header (Authorization:
// Bearer …) for an automation tool or a script. Until one is saved the address takes no call.
export type HookCheck = HookService | 'bearer'

// A webhook that takes calls from the internet. The address is its own random id, never the local
// token. Its secrets (the signature's, the relay's key) are in the core's secret store, never here.
export interface HookOutside {
  id: string // ≥ 128 bits: https://<server>/gatilho/<id> or the relay's https://tucano.sh/api/gatilho/<id>
  url: string // the whole address, for the screen
  via: 'server' | 'relay' // the server's own https address, or the relay on tucano.sh (a desktop)
  pausedAt?: number // too many calls at once: the address stopped taking them until it's turned on again
  service?: HookService // where the calls come from: its person's pick, or what the first calls said
  check?: HookCheck // the secret saved; unset: the address takes no call at all (off the relay, too)
}

// One call from outside, as the routine shows it (the last ~50 are kept).
export type HookResult = 'fired' | 'duplicate' | 'refused' | 'unset' | 'limited' | 'busy' | 'off'
export interface RoutineCall {
  at: number
  result: HookResult
  from?: string // the service ("GitHub · push"), or nothing for a plain call
  ip?: string
  waited?: boolean // kept by the relay while this computer was off, delivered when it came back
}
export interface RoutineCalls {
  calls: RoutineCall[] // newest first
  waited: number // of those, how many waited for the computer to come back
  online?: boolean // the relay's line is up (a desktop); undefined on a server
}

// An issue key in a message ("OAB-65", "SIM-12"): replies about it count toward it.
export const workIn = (text: string): string | undefined => /\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b/.exec(text)?.[1]
export const POLL_MINUTES = [1, 5, 15, 60]

export interface Routine {
  id: string
  name: string
  agentId: string
  conversationId: string // the agent's DM or a channel it belongs to
  prompt: string
  schedule: Schedule // unused when there's a trigger
  trigger?: Trigger
  enabled: boolean
  nextAt?: number // undefined while off
  lastAt?: number
  lastMessageId?: string // the agent's reply in the last run
  createdBy?: string // the agent that scheduled it with `schedule_routine`; undefined when I did
  createdAt: number
  scope?: 'me' | 'channel' // a person's own (unset), or the team's: admins make those, and they notify only who watches
  owner?: string // the person a 'me' routine belongs to, runs for and notifies
  watchers?: string[] // who asked to be told of a channel routine's runs ("me avise")
}

export type RoutineInput = Pick<Routine, 'name' | 'agentId' | 'conversationId' | 'prompt' | 'schedule' | 'enabled' | 'trigger'> & { id?: string; createdBy?: string; scope?: Routine['scope'] }

// What the routine's message in the conversation remembers about that run.
export interface RoutineRun {
  name: string
  scheduledAt: number
  late: boolean // ran after the app came back, not at the time
  event?: { source: string; title: string } // what triggered it, when not the clock
}

// Sunday first, seven names separated by commas in each catalog.
const DAY_LONG = (): string[] => L('shared.types.dayNames').split(',')
const DAY_SHORT = (): string[] => L('shared.types.dayShortNames').split(',')
const EVERY_DAY = (): string[] => L('shared.types.everyDayNames').split(',')

export const validTime = (t: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)

// "2026-11-17", a day that exists.
export const validDate = (d: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d)
  if (!m) return false
  const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return at.getFullYear() === Number(m[1]) && at.getMonth() === Number(m[2]) - 1 && at.getDate() === Number(m[3])
}

// A date's local time on this computer ("2026-11-17", "09:00").
export const dateAt = (date: string, time: string): number => {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number]
  const [h, m] = time.split(':').map(Number) as [number, number]
  return new Date(y, mo - 1, d, h, m).getTime()
}

// "2026-11-17" of a local time.
export const isoDay = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// How many times one routine runs a day, at most.
export const MAX_TIMES = 12

// A schedule's times of day: `times` when it has several, else its one `time`.
export const timesOf = (s: Pick<Schedule, 'time' | 'times'>): string[] => (s.times && s.times.length > 1 ? s.times : [s.time])

// Times as a schedule keeps them: valid, each once, in order.
export const cleanTimes = (list: string[]): string[] => [...new Set(list.map((t) => t.trim()).filter(validTime))].sort()

// The first time after `after` that matches the schedule (the earliest of its times).
export function nextRun(s: Schedule, after: number): number | undefined {
  if (s.times && s.times.length > 1 && s.date === undefined && !s.once) {
    const all = s.times.map((time) => nextRun({ ...s, time, times: undefined }, after)).filter((t): t is number => t !== undefined)
    return all.length ? Math.min(...all) : undefined
  }
  if (!validTime(s.time)) return undefined
  if (s.date !== undefined) {
    if (!validDate(s.date)) return undefined
    const at = dateAt(s.date, s.time)
    return at > after ? at : undefined
  }
  const [h, m] = s.time.split(':').map(Number) as [number, number]
  if (s.monthDay !== undefined) {
    if (!Number.isInteger(s.monthDay) || s.monthDay < 1 || s.monthDay > 31) return undefined
    const d = new Date(after)
    for (let i = 0; i <= 12; i++) {
      const last = new Date(d.getFullYear(), d.getMonth() + i + 1, 0).getDate()
      const at = new Date(d.getFullYear(), d.getMonth() + i, Math.min(s.monthDay, last), h, m).getTime()
      if (at > after) return at
    }
    return undefined
  }
  if (s.days.length === 0) return undefined
  const d = new Date(after)
  for (let i = 0; i <= 7; i++) {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, h, m).getTime()
    if (at > after && s.days.includes(new Date(at).getDay())) return at
  }
  return undefined
}

const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

export function describeSchedule(s: Schedule): string {
  const days = [...new Set(s.days)].sort()
  const and = L('shared.types.and')
  const one = (t: string): string => {
    const [hour = '', minutes = ''] = t.replace(/^0(\d)/, '$1').split(':')
    return L('shared.types.hour', { hour, minutes })
  }
  const hour = (s.date === undefined && !s.once ? timesOf(s) : [s.time]).map(one).join(', ').replace(/, ([^,]+)$/, `${and}$1`)
  const when =
    days.length === 7
      ? L('shared.types.everyDay')
      : days.join() === '1,2,3,4,5'
        ? L('shared.types.weekdays')
        : days.join() === '0,6'
          ? L('shared.types.weekends')
          : days.length === 1
            ? EVERY_DAY()[days[0]!]
            : days
                .map((d) => DAY_SHORT()[d])
                .join(', ')
                .replace(/, ([^,]+)$/, `${and}$1`)
                .replace(/^./, (c) => c.toUpperCase())
  if (s.date !== undefined && validDate(s.date)) {
    const day = new Date(dateAt(s.date, '12:00')).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', ...(Number(s.date.slice(0, 4)) !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).replace(/\./g, '')
    return L('shared.types.onceDayAtHour', { day, hour })
  }
  if (s.monthDay !== undefined) return L('shared.types.everyMonthOnTheOrdinalAt', { monthDay: s.monthDay, hour, ordinal: ordinal(s.monthDay) })
  if (s.once) return days.length === 7 ? L('shared.types.onceAtHour', { hour }) : L('shared.types.onceDays2AtHour', { days: days.map((d) => DAY_LONG()[d]).join(' ou '), hour, days2: days.map((d) => DAY_LONG()[d]).join(' or ') })
  return L('shared.types.whenAtHour', { when, hour })
}

// ---------- skills (spec §18) ----------

// A recipe an agent follows for a kind of task ("how to run the Core tests").
// Every agent it applies to sees its name and when to use it; the body is read
// on demand. One an agent writes or changes waits for me, with a diff.
export interface Skill {
  id: string
  name: string // short and unique among active skills, e.g. "testes-do-core"
  description: string // when to use it, one line; goes in every prompt
  body: string // the recipe, in Markdown
  agents: string[] // the agents it applies to; empty: all
  state: 'active' | 'pending' | 'archived'
  replaces?: string // a pending change to this active skill
  proposedBy?: string // the agent that proposed it (pending)
  reason?: string // why, in the agent's words
  source?: string // linked to a SKILL.md of the user's Claude Code or Codex: read from there, not edited here
  createdAt: number
  updatedAt: number
}

// This computer lent to servers' Tucanos: what it lends, and how each server's line is doing.
export interface NodeInfo {
  apps: AgentApp[] // the apps the node lends the servers' agents
  folders: string[] // the folders it lends: the servers' file tools reach only these (absolute, real paths)
  links: UplinkStatus[] // one per server it's lent to (Settings › Servers)
  nets?: NetLent[] // one per server that uses this computer's internet
}
export interface NetLent {
  status: UplinkStatus
  bytes: number // carried since the app opened, both ways
  pages: string[] // the sites its agents opened through here, newest first
  sites: { host: string; at: number; ok: boolean }[] // and every address those pages asked for, as this computer saw them
}

// One call the server made on this computer as a node, kept here for the owner to read (newest first).
export interface NodeLogEntry {
  at: number // when it started (ms)
  tool: string // node_bash, node_read_file, browser_click, premiere_pro__export…
  summary: string // the command, the path, or the arguments, cut short and with secrets masked
  ok: boolean
  ms: number
  error?: string // why it failed or was refused (outside the lent folders…)
}

// A skill already on this Mac (Claude Code, its plugins, Codex), that can be linked.
export interface LocalSkill {
  source: string // the SKILL.md
  name: string
  description: string
  bodyLength: number // recipe characters, excluding frontmatter
  origin: string // "Claude Code", "Plugin <name>", "Codex"
  files: string[] // its other text files, relative to its folder
  scripts: boolean // it has scripts: an agent needs a computer to run them
}

// A skill an agent made or changed without waiting for a yes (Agent.skillsAuto), as the reply keeps it for
// Desfazer: back to `version`, or archived when it was new. `at`: its updatedAt then, so a later change is told apart.
export interface SkillChange {
  id: string
  at: number
  version?: number
}

export interface SkillVersion {
  id: number
  skillId: string
  name: string
  description: string
  body: string
  by: string // 'me' or the agent whose proposal it was
  at: number
}

export type SkillInput = Pick<Skill, 'name' | 'description' | 'body' | 'agents'> & { id?: string; source?: string }

export const skillApplies = (s: Skill, agentId: string): boolean => s.state === 'active' && (s.agents.length === 0 || s.agents.includes(agentId))

// A skill an agent starts (on: true) or stops (on: false) following, as the agent page ticks it.
export interface SkillAssignment {
  skillId: string
  on: boolean
}

// A skill this agent can't be taken off: what would be left is an empty list, which means everyone. That's
// the last one who follows it, and also a skill for all when this agent is the whole team. The agent page
// and the Tuca's card both ask this, so they refuse the same cases; archiving the skill is the way out.
export const lastFollower = (k: { agents: string[] }, agentId: string, everyone: string[]): boolean =>
  (k.agents.length === 0 || k.agents.includes(agentId)) && skillAgentsFor(k, agentId, false, everyone).length === 0
export const lastFollowerError = (agent: string, skill: string): string =>
  L('shared.types.onlyAgentFollowsTheSkill', { agent, skill })

// The `agents` list a skill gets once this agent follows it (on) or no longer follows it (off),
// exactly as the agent page computes it (src/renderer/src/components/Pages.tsx, AgentSkills.toggle).
export const skillAgentsFor = (k: { agents: string[] }, agentId: string, on: boolean, everyone: string[]): string[] => {
  let agents = on ? (k.agents.length === 0 ? [] : [...k.agents, agentId]) : (k.agents.length === 0 ? everyone : k.agents).filter((x) => x !== agentId)
  // Ticking the last one left is how "everyone again" is reached, not a list of everyone by hand.
  if (on && agents.length >= everyone.length && everyone.every((id) => agents.includes(id))) agents = []
  return [...new Set(agents)]
}

// ---------- report (spec §20) ----------

// How each agent and skill is doing, from what is already recorded: whether
// replies end well, what they cost, loops cut, approvals refused.
export interface Rate {
  replies: number
  ok: number // ended answering, asking or waiting for approval (not failed, cut, paused or stopped)
}

export interface AgentReport {
  agentId: string
  total: Rate
  failed: number
  cut: number // stopped by a guard: a loop, failures in a row, stuck
  paused: number // reached the budget
  approvals: { asked: number; refused: number }
  avgTokens: number // counted, per reply
  avgMs: number
  problems: Problem[] // the week's latest, newest first
  weeks: { start: number; rate: Rate; avgTokens: number }[] // the six weeks up to this one, oldest first
}

// Something that went wrong, pointing at the reply (or the approval's message) it happened in.
export interface Problem {
  kind: 'failed' | 'cut' | 'paused' | 'refused'
  at: number
  conversationId: string
  messageId: string
  detail?: string
}

export interface SkillReport {
  skillId: string
  name: string
  reads: Rate // replies that read it
  changedAt?: number // its last change
  before?: Rate // replies that read it before that change
  since?: Rate // and after
}

// Uso e limites: this month's receipts by day, by who spent them and by model.
// Who is an agent id, or 'router', 'memory' and 'reach' (agents writing first) for the app's own turns.
export interface UsageReport {
  monthStart: number
  daysInMonth: number
  total: number // counted tokens
  raw: number // every token, cache reads at full weight
  cacheRead: number // of raw, tokens re-read from the cache
  replies: number // agent replies with a receipt
  apiUsd: number // what the same usage would cost on the API, where the CLI tells
  avgMs: number // per agent reply
  lastMonth?: number // counted tokens in the same stretch of last month: phones from before `raw` still read it
  lastMonthRaw?: number // raw tokens in the same stretch of last month; undefined before the first receipt then
  days: Record<string, number>[] // one per day so far, raw tokens by who
  who: { id: string; tokens: number; replies: number; avgMs: number }[] // biggest first
  models: { model: string; engine: EngineId; tokens: number }[] // biggest first
}

// Uso e limites › Execuções: finished agent replies, one row each (src/core/executions.ts).
export interface ExecutionRow {
  id: string // the reply's message
  conversationId: string
  agentId: string
  preview: string // the reply's first line
  status: RunStatus
  at: number
  model?: string
  ms?: number
  tokens?: number // counted; unset when it ended before reporting usage
  tools: number
  routine?: true // a routine's run: what the team did alone (Leve counts it apart)
  noWork?: true // it stopped to ask (an ok, a question) or had nothing new: Leve doesn't count it as work done
  askedBy?: string // work another agent handed it: that agent's id
  blocked?: string // it said it couldn't do that work, and why (cant_do)
}

// A step as Execuções shows it: what ran, how long and how it ended, without what the agent said or got back.
export type ExecutionStep = Pick<Step, 'id' | 'label' | 'detail' | 'tool' | 'status' | 'ms' | 'error'>

// A tool over a week, in the Boletim. Only steps since tools were recorded count.
export interface ToolStat {
  tool: string
  uses: number
  p95?: number // ms; unset if none of its calls has a time
  errorRate: number // 0 to 1
}

export const EXECUTION_DAYS: readonly number[] = [1, 7, 30] // the periods Execuções offers
export const EXECUTION_MAX_DAYS = 35 // Leve's five weeks read further back than Execuções offers

// Settings › Connections › Traces, as an admin's page sees it. Headers are never sent back: only whether some are saved.
export interface TracesView {
  on: boolean
  endpoint: string // the base address, as typed: /v1/traces is added when sending
  text: boolean // the prompt and final reply go too
  headers: boolean
  fromEnv?: string // the server's environment configures traces: its endpoint's origin, and the screen is read-only
}

export type TracesTest = { ok: true } | { ok: false; status?: number } // status: what the backend answered; none: it couldn't be reached
export const OK_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>(['done', 'waiting_input', 'waiting_approval']) // a reply that went fine
export type ExecutionFilter = 'ok' | 'failed' | 'stopped'
export interface ExecutionQuery {
  days: number // how far back
  rows?: number // this many rows (600 at most) and nothing worked out over the rest, for a screen that counts them itself; unset, a page of 50
  agentId?: string
  status?: ExecutionFilter
  beforeAt?: number // with beforeId: the page after this row
  beforeId?: string
}
export type ExecutionCursor = Pick<ExecutionRow, 'at' | 'id'>

export interface ExecutionPage {
  rows: ExecutionRow[]
  next?: ExecutionCursor // there's more after this page
  count?: number // all that the filters select, past this page; unset when only rows were asked for
  p50?: number // ms; unset with nothing selected
  p95?: number
  errorRate?: number // 0 to 1
}

// One calendar week; skills are rated over the six weeks up to it.
export interface Report {
  since: number // Monday 00:00
  until: number // the next Monday
  agents: AgentReport[]
  skills: SkillReport[]
  work: { work: string; tokens: number; replies: number; agents: string[]; last: number }[]
  tools: ToolStat[] // in replies the viewer may read
}

// ---------- the wiki ----------
export type WikiAccess = 'none' | 'read'
export const wikiAccess = (a: Pick<Agent, 'wiki' | 'kind'>): WikiAccess => a.wiki ?? 'read'
export interface WikiPageInfo {
  title: string
  kind: string // the page's tipo, from its frontmatter
  summary: string // its first line worth reading
  updatedAt: number
  updatedBy: string // 'me', an agent's id, or 'outside' (changed in another app)
}
export interface WikiPage extends WikiPageInfo {
  body: string // the Markdown, without the frontmatter
  meta: Record<string, string>
  hash: string // of the file as read: a save made on an older copy is refused
  links: string[] // the titles it links to
  missing: string[] // of those, the ones with no page yet
  backlinks: string[] // the pages that link to it
  file: string // where it is, inside the wiki's folder
}
export interface WikiHit {
  title: string
  kind: string
  snippet: string // the matching part, with **marks**
}
export interface WikiVersion {
  id: number
  title: string
  at: number
  by: string
  action: 'create' | 'edit' | 'delete'
  before: string | null
  after: string | null
  reason?: string
}
export interface WikiSource {
  id: string
  file: string // "fontes/<date> <title>", inside the wiki's folder (a [[link]] target)
  title: string
  kind: 'conversation' | 'message' | 'note' | 'file' | 'link'
  origin: { conversationId?: string; messageIds?: string[]; url?: string; original?: string } // original: the file as it came, inside the wiki's folder
  status?: 'reading' | 'done' | 'failed' // a file, a link or a note while the curator reads it
  error?: string
  changes?: number // how many change packages it became
  addedBy: string // 'me', 'auto' (the curator) or an agent's id
  addedAt: number
  private?: boolean // from someone else's DM, as an admin sees it: that it exists, nothing more (decision 1)
}
// One change in a package: write a new page, add under a section of one, or swap an exact passage.
export interface WikiOp {
  op: 'create' | 'append' | 'replace'
  page: string
  kind?: string // for a new page
  section?: string // for append: the ## heading it goes under (made if missing)
  text?: string // create, append
  old?: string // replace
  new?: string // replace
}
export interface WikiChange {
  id: string
  at: number
  by: string // 'auto' (the curator) or 'me'
  state: 'pending' | 'applied' | 'refused' | 'conflict' | 'undone'
  ops: WikiOp[]
  reason?: string // why the curator thought it worth keeping
  source?: { id: string; title: string; file: string }
  decidedAt?: number
}
// What a review of the wiki found: something broken, missing or that no longer adds up.
export interface WikiFinding {
  id: string
  at: number
  kind: 'broken' | 'missing' | 'orphan' | 'contradiction' | 'stale' | 'duplicate' | 'link' | 'log' | 'git' // log: a page that reads like a record of what was done; git: what the sync with the repository ran into (a conflict, a file too big, read-only)
  pages: string[] // the pages it is about
  text: string // what's wrong, in a sentence (Markdown, with [[links]])
  name?: string // broken, missing: the page it would take
  change?: WikiChange // the fix it suggests, waiting for approval
}
// What came in from an Obsidian vault.
export interface WikiImport {
  from: string // the vault's name
  pages: number
  attachments: number // images, PDFs and the like, copied along
  skipped: string[] // files already in the wiki, left as they were
  links: number // links between pages, in the whole wiki now
  missing: number // links to pages nobody wrote yet
  kinds: [string, number][] // the kinds the new pages got (their tipo, folder or first tag)
}
// The wiki's folder kept in a git repository (src/core/wiki-git.ts), as Wiki settings show it.
export type WikiGitHost = 'github' | 'gitlab' | 'bitbucket' | 'gitea'
export interface WikiGitSetup {
  sshUrl: string // what Tucano clones and pushes (git@host:owner/repo.git)
  converted?: boolean // an https address was given: this is its SSH one
  host: string
  provider?: WikiGitHost
  publicKey: string // the deploy key to add to the repository
  deployKeyUrl?: string // the page that adds it, when the host is known
}
export interface WikiGitTest {
  branch: string
  empty: boolean // a repository with nothing in it yet
  pages: number // Markdown notes in it
  pdfs: number
  docx: number
  currentPages: number // pages the wiki has now: with some, connecting asks how
}
export type WikiGitError = { kind: 'auth' | 'network' | 'notfound' | 'hostkey' | 'nogit' | 'other'; message: string }
export interface WikiGitStatus {
  state: 'off' | 'setup' | 'ok' | 'syncing' | 'error' // setup: a key made, not connected yet
  setup?: WikiGitSetup
  test?: WikiGitTest // the last test, until it's connected
  branch?: string
  readOnly: boolean // the key can't push: the wiki shows the repository and takes no writes
  lastSync?: number
  nextTry?: number // after a failure, when it tries again on its own
  error?: WikiGitError
  skipped: { path: string; mb: number }[] // files over 50 MB, kept out of the repository
  git: boolean // git was found on this computer
}
export interface WikiReview {
  at?: number // the last review
  running: boolean
  error?: string // the last review failed
  findings: WikiFinding[] // still open
}

// A whole Tucano in one .zip (Settings › General › Export everything), and what a server finds in
// one before restoring it (src/core/restore.ts).
export interface RestorePreview extends BackupSummary {
  restoreId: string
  databaseOnly: boolean
}

export interface BackupSummary {
  version: 1
  madeAt: number
  app: string
  workspace: string
  schema: number
  agents: number
  channels: number
  messages: number
  memories: number
  wikiPages: number
  files: number
  filesLeftOut: number // the agents' files that didn't fit in one upload
}

// A message the ⌘K search found (core/message-search.ts).
export interface MessageHit {
  conversationId: string
  messageId: string
  threadId?: string // a reply in a thread: the message that started it
  at: number
  author: string // empty for an agent this person doesn't see
  where: string // "#channel", the DM's agent, or the other person
  snippet: string // the words around what was found, on one line
}
