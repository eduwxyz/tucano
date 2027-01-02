import { answersInThread, tailOf } from '../../shared/message-versions'
import type { EnvPair, KeyRequestAnswer, VaultKey, VaultKeyInput, VaultLogin, VaultLoginInput, VaultUse } from '../../shared/vault'
// Renderer state. Everything except the current view comes from the core and
// is kept in sync by its events; actions go to the core over RPC.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ThoughtCache, type RetainedThought } from './thoughts'
import { archiveSelectedSkills } from './skill-archive'
import type { Connectable, HarnessConnect, HarnessKey, HarnessLevel, McpInfo } from '../../shared/harness-keys'
import { L, setLang } from '../../shared/lang'
import type { Answer } from '../../shared/questions'
import type { HermesPreview } from '../../shared/hermes-import'
import type { CoreEvent, Method, MiniAppCallResult, MiniAppDataChange, MiniAppDataOp, ModelRefreshResult, Params, Snapshot } from '../../shared/rpc'
import type { AppProvider } from '../../shared/connector-catalog'
import {
  artifactUrl,
  asSaid,
  type TucaLeave,
  type Account,
  type AccountEngine,
  MAX_AGENT_ROUTINES,
  MODELS,
  modelInfo,
  type EngineId,
  type BrowserInput,
  type BrowserSessions,
  type Agent,
  type Approval,
  type Artifact,
  type BrowserView,
  type ComputerInfo,
  type Connector,
  type ConnectorInput,
  type ConnectorScope,
  type ConnectorTool,
  type ConnectorPatch,
  type HarnessMcp,
  type Conversation,
  type GrantLevel,
  type LocalSkill,
  type Memory,
  type MemoryScope,
  type Message,
  type Model,
  type Person,
  type PersonAccess,
  type Delegation,
  type Task,
  type Inbox,
  type Device,
  type Invite,
  type ActivityEntry,
  type Routine,
  type RoutineInput,
  type Settings,
  type SetupEngine,
  type SetupState,
  type LoginKey,
  type LoginScreen,
  type Skill,
  type SkillInput,
  type SkillVersion,
  type Report,
  type UsageReport,
  type Trigger,
  type ImageUpload,
  type FileUpload,
  type Os,
  type LocalInfo,
  type VoiceModelId,
  type VoiceStatus,
  type ProposalsResult,
  type BackupSummary,
  type RestorePreview,
  type NodeInfo,
  type FeedbackDraft
} from '../../shared/types'
import { covers } from '../../shared/access'
import { setStore, storeItem } from '../../shared/store'
import { fromData } from '../../shared/store-data'
import type { StoreAdded, StoreReview } from '../../shared/store-plan'
import { laneSuffix, TEAM_LANE } from '../../shared/lane'
import { requesterDecides } from '../../shared/actions'
import { call, callWithTimeout, connect, disconnect } from './rpc'
import { restoredIds, scopeSession, readSession, writeSession } from './session'
import { keepDraft, scopeDrafts } from './drafts'
import { hashToView, viewToHash } from './address'

import type { MiniApp } from '../../shared/types'
import { lentPage } from './lent'
import type { ExecutionPage, ExecutionQuery, ExecutionStep, HookCheck, HookService, Routine as RoutineRow, RoutineCalls, TracesTest, TracesView } from '../../shared/types'
import { FELT_LOOK } from '../../shared/felt'
export * from '../../shared/types'

export type View =
  | { kind: 'conversation'; id: string; message?: string } // `message`: scroll to it and flash it
  | { kind: 'agent'; id: string; from?: string; study?: boolean; back?: 'settings' } // back: opened from Settings, which is where its way back goes; from: the conversation it was opened from (Leve's way back); study: in Leve, its study's page
  | { kind: 'new-agent'; draft?: Agent; fromMessage?: string } // a draft from a Tuca card, to edit before creating
  | { kind: 'tuca'; from?: View; making?: boolean; byHand?: boolean } // the Tuca's screen; closing goes back to `from`. making: opened to make an agent, so the proposal is beside the chat. byHand: opened on the templates form ("Quem vai trabalhar com você?")
  | { kind: 'approvals' }
  | { kind: 'usage'; executions?: { agentId?: string; days?: number } } // `executions`: go to that list, filtered
  | { kind: 'connectors'; mine?: boolean; open?: string } // open: a connector's id, to land on its page; mine: in Leve, the reader's own accounts (Ajustes › Suas contas)
  | { kind: 'vault'; tab?: 'keys' | 'logins' | 'sessions' | 'log' } // the Cofre (components/Vault.tsx); in Leve, Logins guardados, and Onde você entrou for 'sessions'
  | { kind: 'memory' }
  | { kind: 'wiki'; title?: string; edit?: boolean; tab?: 'pages' | 'pending' | 'sources' | 'review'; source?: string } // the wiki's home (a tab), a page (being edited), or a source
  | { kind: 'routines' }
  | { kind: 'skills' }
  | { kind: 'documents'; folder?: string; doc?: string; q?: string } // Documentos: the home, a folder, or a document (components/docs)
  | { kind: 'report' }
  | { kind: 'org' } // who answers to whom (src/shared/org.ts)
  | { kind: 'board' } // every agent's work as cards (components/Board.tsx)
  | { kind: 'settings' }
  | { kind: 'missions' } // what to try next, each bringing a part of the sidebar on a new install
  | { kind: 'store'; item?: string; tab?: 'agents' | 'teams' | 'mine' } // the Loja (components/store): its home on one kind (agents when unset), the person's own publications, or an item's page
  | { kind: 'app'; id: string } // a mini-app on its own (components/MiniApp.tsx)
  | { kind: 'apps' } // every mini-app this person sees
  // Leve (settings.viewMode 'leve'), the simple face over the same data (components/leve):
  | { kind: 'home' } // Início: what needs me, what was done, the team now
  | { kind: 'pedidos' } // Pedidos ao Tuca: every request to the Tuca; one opens as a conversation
  | { kind: 'feito'; tab?: 'feito' | 'rotinas'; agent?: string } // O que foi feito: the history, and the routines' week
  | { kind: 'rotina'; id: string } // one routine, in Leve: what it does, when, its last runs
  | { kind: 'arquivos'; tab?: 'arquivos' | 'sabe'; page?: string } // Meus arquivos: the files, and what the team knows (page: a wiki page open)
  | { kind: 'decide'; id: string } // one approval, on its own: what the agent wants to do, its browser if it has one, and the buttons
  // Leve with a team (more people in the same Tucano):
  | { kind: 'conversas'; saved?: boolean } // Conversas: people and groups in one list (saved: the groups set aside)
  | { kind: 'time' } // Todo o time: every colleague, by area
  | { kind: 'pessoas'; id?: string } // Pessoas: who is here, what each one sees (id: the person open)
  | { kind: 'espera'; id: string } // an approval I asked for that waits on someone else
  | { kind: 'pergunta'; id: string } // a colleague's question for me, on its own

export interface State {
  webhookPort: number
  defaultWorkspace: boolean
  node: NodeInfo | null // this computer's lines to the servers it's lent to (Settings › Servers), as they change
  ready: boolean
  threadSeen: Record<string, number> // thread root id → when I last had it open (what came after is new)
  openThreads: Record<string, string> // conversation id → the thread open in it, to reopen when it's back
  navOpen: boolean // on a phone, the sidebar slid in over the view
  view: View | null
  recents: string[]
  navBack: View[] // the screens behind this one, newest last: the ← button walks back through them
  navForward: View[] // the screens ahead after going back, newest last: the → button walks forward
  me: { name: string; initials: string }
  you: string // the person this window is (snapshot.you)
  people: Person[]
  former: Pick<Person, 'id' | 'name'>[] // those who left: their names, for what they wrote before
  inbox: Inbox // what waits on me: approvals I can decide, questions to me, (admins) cards members sent, documents to approve and dates coming up
  delegations: Delegation[] // work handed down the tree (src/shared/org.ts): open, or ended in the last day
  leaves: TucaLeave[] // what I let the Tuca do himself (src/core/tuca-leave.ts)
  tasks: Task[] | null // my to-dos on the board (Quadro), in order; null until the board first asks
  needsName: boolean // a server's first access: the owner says what the agents call them
  settings: Settings
  models: Model[]
  agents: Agent[]
  connectors: Connector[]
  lightbox: { items: LightboxItem[]; index: number } | null
  conversations: Conversation[]
  messages: Record<string, Message[]> // per conversation, oldest first; read through messagesIn and the indexes below
  history: Record<string, number> // per conversation with older messages still in the core: from when it's here whole
  approvals: Approval[]
  memories: Memory[]
  artifacts: Artifact[]
  miniApps: MiniApp[] // the mini-apps I see, with my own pins (src/core/mini-apps.ts)
  computers: ComputerInfo[]
  browsers: BrowserView[]
  routines: Routine[]
  skills: Skill[]
  selectedSkills: ReadonlySet<string>
  skillArchive: { ids: ReadonlySet<string>; phase: 'confirming' | 'archiving' } | null
  wikiRev: number // goes up when a wiki page changes: the wiki screens read again
  whatsappRev: number // goes up when a WhatsApp number changes: its screen reads again
  docsRev: number // goes up when a folder or a document changes: Documentos reads again
  invitesRev: number // goes up when an invite is made, taken back, renewed or used: useInvites reads again (admins)
  browserSessionsRev: number // goes up when where the agents' browsers are signed in changes: whoever lists it reads again
  voiceRev: number // goes up when dictation's model changes (downloading, done, removed)
  platform: Os
  packaged: boolean
  isolatedComputers: boolean
  panel: Panel | null // the side panel next to a conversation
  panelWide: boolean // that panel over the whole page, the conversation set aside until it's shrunk or closed
  panelUnder: Panel | null // the thread a file, service or browser was opened over: closing that goes back to it
  dialog: Dialog | null // a small window: a channel's members, name or topic; archived agents; new channel; search
  tabs: Record<string, string> // the open tab of each page with tabs, kept while the app is open
  demoServer?: { command: string; args: string[] }
  toasts: Toast[] // short notes at the bottom: an action that didn't go through
  coreDown: boolean // the core's process ended; a banner offers to reopen
}

export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void } // one thing to do about it, right there ("Desfazer")
  leaving?: boolean // fading out
}

// 'invite': a new invite (its form, and first the team's name when it has none); 'invite-ready': an invite's
// link to send, shown once (`summary`: its role, what they do and what they see); 'person-access': what a
// member sees, by their id.
export type Dialog = { kind: 'members' | 'settings' | 'channel-people'; id: string } | { kind: 'archived' | 'new-channel' | 'shortcuts' | 'invite' } | { kind: 'search'; conversationId?: string } | { kind: 'invite-ready'; link: string; name?: string; summary: string } | { kind: 'person-access'; personId: string } | { kind: 'workspaces'; create?: boolean; edit?: string; copy?: string } | { kind: 'oauth'; id: string; url: string } | { kind: 'feedback'; image?: { type: 'image/png' | 'image/jpeg'; data: string }; draft?: FeedbackDraft; from?: string } // image: the window, taken before it opened; draft: what the Tuca wrote, from his message `from`

// `thread`: the replies to a message (its id), next to the conversation.
export type Panel = { kind: 'artifact'; id: string } | { kind: 'service'; agentId: string; name: string } | { kind: 'browser'; agentId: string } | { kind: 'thread'; id: string; focus?: string; token?: number } | { kind: 'work'; job: string; at?: WorkPlace; token?: number } | { kind: 'picture'; id: string }

// What a piece of work's panel opens on: its stages, or something inside them.
export type WorkPlace = { view: 'files'; messageId: string; set: string; path?: string } | { view: 'steps'; stage: string; failed?: true } | { view: 'picture'; id: string } | { view: 'subject'; key: string }

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || 'EU'

// When each thread was last seen, in this window's storage: only a convenience, so it may be empty.
const SEEN_KEY = 'tucano.threadSeen'
const loadSeen = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

let state: State = {
  webhookPort: 47717,
  defaultWorkspace: true,
  node: null,
  ready: false,
  threadSeen: loadSeen(),
  openThreads: {},
  wikiRev: 0,
  whatsappRev: 0,
  docsRev: 0,
  invitesRev: 0,
  browserSessionsRev: 0,
  voiceRev: 0,
  navOpen: false,
  view: null,
  recents: [],
  navBack: [],
  navForward: [],
  me: { name: 'Eu', initials: 'EU' },
  you: '',
  people: [],
  former: [],
  inbox: { approvals: [], questions: [] },
  delegations: [],
  leaves: [],
  tasks: null,
  needsName: false,
  settings: {
    workspaceName: '',
    context: '',
    engines: { claude: { installed: false, loggedIn: false }, codex: { installed: false, loggedIn: false }, opencode: { installed: false, loggedIn: false }, pi: { installed: false, loggedIn: false }, antigravity: { installed: false, loggedIn: false }, cursor: { installed: false, loggedIn: false }, grok: { installed: false, loggedIn: false }, cline: { installed: false, loggedIn: false }, hermes: { installed: false, loggedIn: false }, endpoint: { installed: false, loggedIn: false }, copilot: { installed: false, loggedIn: false }, dsh: { installed: false, loggedIn: false } },
    routerModel: 'haiku',
    memoryModel: 'haiku',
    memoryLearning: 'approve',
    defaultLimit: 0,
    approvalTtlHours: 24,
    theme: 'system',
    language: 'pt'
  },
  models: MODELS,
  agents: [],
  connectors: [],
  lightbox: null,
  conversations: [],
  messages: {},
  history: {},
  approvals: [],
  memories: [],
  artifacts: [],
  miniApps: [],
  computers: [],
  browsers: [],
  routines: [],
  skills: [],
  selectedSkills: new Set(),
  skillArchive: null,
  platform: 'mac',
  packaged: false,
  isolatedComputers: true,
  panel: null,
  panelWide: false,
  panelUnder: null,
  dialog: null,
  tabs: {},
  toasts: [],
  coreDown: false
}

// ---------- store plumbing ----------

const listeners = new Set<() => void>()

function set(update: (s: State) => State): void {
  const previous = state
  state = update(state)
  if (previous.view !== state.view && state.view?.kind === 'conversation' && state.ready) {
    const id = state.view.id
    if (state.recents[0] !== id) {
      const recents = [id, ...state.recents.filter((c) => c !== id)].slice(0, 12)
      state = { ...state, recents }
      writeSession('recent', JSON.stringify(recents))
    }
  }
  listeners.forEach((l) => l())
}

export const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

// Selectors may build new arrays (filter/map); the snapshot is cached and kept
// referentially stable while the result is shallow-equal, so React doesn't loop.
export function useStore<T>(select: (s: State) => T): T {
  const cache = useRef<{ state: State; select: (s: State) => T; value: T } | null>(null)
  const getSnapshot = (): T => {
    const c = cache.current
    if (c && c.state === state && c.select === select) return c.value
    const next = select(state)
    const value = c && shallowEqual(c.value, next) ? c.value : next
    cache.current = { state, select, value }
    return value
  }
  return useSyncExternalStore(subscribe, getSnapshot)
}

export const getState = (): State => state

const upsert = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]

// ---------- messages ----------
// Kept per conversation, oldest first, so a change copies one conversation and not all of them.
// What the screens ask of them (a thread's replies, who's at work) is worked out once per change,
// in an index each list gets the first time something reads it.

const NO_MESSAGES: Message[] = []
export const messagesIn = (s: State, conversationId: string): Message[] => s.messages[conversationId] ?? NO_MESSAGES

const byConversation = (list: Message[]): Record<string, Message[]> => {
  const out: Record<string, Message[]> = {}
  for (const m of list) (out[m.conversationId] ??= []).push(m)
  return out
}

// A new message almost always goes last; one that changed stays where it was.
function upsertMessage(list: Message[], m: Message): Message[] {
  for (let i = list.length - 1; i >= 0; i--)
    if (list[i]!.id === m.id) {
      const next = list.slice()
      next[i] = m
      return next
    }
  let i = list.length
  while (i > 0 && list[i - 1]!.at > m.at) i--
  return [...list.slice(0, i), m, ...list.slice(i)]
}

// What came from further back joins in time order; what's here already stays (events keep it current).
function mergeMessages(list: Message[], more: Message[]): Message[] {
  const have = indexOf(list).byId
  const fresh = more.filter((m) => !have.has(m.id))
  return fresh.length ? [...list, ...fresh].sort((a, b) => a.at - b.at) : list
}

interface ConversationIndex {
  byId: Map<string, Message>
  timeline: Message[] // what's outside threads
  replies: Map<string, Message[]> // a thread's first message → its replies
  working: Message[] // replies at work, and notes still pending
  waiting: Message[] // questions waiting on me
  browser: Map<string, string> // an agent → its latest message that used the browser
  receipts: Message[]
  agentDone: boolean // some agent finished a reply here
  shown?: { from: number; list: Message[] }
}

const indexes = new WeakMap<Message[], ConversationIndex>()
const lastIndex = new Map<string, ConversationIndex>() // per conversation: the replies that didn't change keep their array
const sameList = (a: Message[], b: Message[]): boolean => a.length === b.length && a.every((m, i) => m === b[i])

function indexOf(list: Message[]): ConversationIndex {
  const had = indexes.get(list)
  if (had) return had
  const ix: ConversationIndex = { byId: new Map(), timeline: [], replies: new Map(), working: [], waiting: [], browser: new Map(), receipts: [], agentDone: false }
  // In the order things were said (a reply when it ended), whoever is still working at the end.
  for (const m of asSaid(list)) {
    ix.byId.set(m.id, m)
    if (!m.threadId) ix.timeline.push(m)
    else {
      const r = ix.replies.get(m.threadId)
      if (r) r.push(m)
      else ix.replies.set(m.threadId, [m])
    }
    const status = m.run?.status
    if (status === 'working') ix.working.push(m)
    else if (status === 'waiting_input') ix.waiting.push(m)
    if (m.run?.receipt) ix.receipts.push(m)
    if (m.author.kind === 'agent') {
      if (m.run?.browser) ix.browser.set(m.author.id, m.id)
      if (status === 'done') ix.agentDone = true
    }
  }
  // The same array for a thread that didn't change, so its row doesn't draw again.
  const prev = list[0] && lastIndex.get(list[0].conversationId)
  if (prev)
    for (const [root, r] of ix.replies) {
      const old = prev.replies.get(root)
      if (old && sameList(old, r)) ix.replies.set(root, old)
    }
  indexes.set(list, ix)
  if (list[0]) lastIndex.set(list[0].conversationId, ix)
  return ix
}

export const conversationIndex = (s: State, conversationId: string): ConversationIndex => indexOf(messagesIn(s, conversationId))

// The timeline as it shows: what's outside threads, from where it's here whole (older messages
// kept for a routine's run or a thread wait until the scroll gets there).
export function timelineOf(s: State, conversationId: string): Message[] {
  const ix = conversationIndex(s, conversationId)
  const from = s.history[conversationId] ?? 0
  if (!from) return ix.timeline
  if (ix.shown?.from !== from) ix.shown = { from, list: ix.timeline.filter((m) => m.at >= from) }
  return ix.shown.list
}

export const repliesOf = (s: State, conversationId: string, rootId: string): Message[] => conversationIndex(s, conversationId).replies.get(rootId) ?? NO_MESSAGES

// What follows a message where it was written, and goes with the version of it that is shown
// (src/shared/message-versions.ts). Kept while the conversation's list is the same one: rows ask at every change.
const followed = new WeakMap<Message[], Map<string, Message[]>>()
export const answersApart = (s: State, conversationId: string): boolean => {
  const c = s.conversations.find((x) => x.id === conversationId)
  return !!c && answersInThread(c, mentionsOnly(s))
}
export function tailIn(s: State, m: Message): Message[] {
  const list = messagesIn(s, m.conversationId)
  const apart = answersApart(s, m.conversationId)
  const key = `${m.id}:${apart}`
  let had = followed.get(list)
  if (!had) followed.set(list, (had = new Map()))
  let tail = had.get(key)
  if (!tail) had.set(key, (tail = tailOf(m, list, apart)))
  return tail
}

export function messageById(s: State, id: string, conversationId?: string): Message | undefined {
  if (conversationId) return conversationIndex(s, conversationId).byId.get(id)
  for (const list of Object.values(s.messages)) {
    const m = indexOf(list).byId.get(id)
    if (m) return m
  }
  return undefined
}

export const isWorking = (s: State, conversationId: string): boolean => conversationIndex(s, conversationId).working.length > 0
// The agents' replies at work in a place: in a thread, or outside threads.
export const workingIds = (s: State, conversationId: string, threadId?: string): string[] =>
  conversationIndex(s, conversationId)
    .working.filter((m) => m.threadId === threadId && m.author.kind === 'agent')
    .map((m) => m.id)
export const allWorkingIds = (s: State, conversationId: string): string[] =>
  conversationIndex(s, conversationId)
    .working.filter((m) => m.author.kind === 'agent')
    .map((m) => m.id)
export const askerIn = (s: State, conversationId: string, threadId?: string): Message | undefined => conversationIndex(s, conversationId).waiting.findLast((m) => m.threadId === threadId)
// The questions still open inside this conversation's threads, oldest first: from the channel, a
// question asked in a thread is otherwise only a mark on that thread's link, pages up behind the work.
export const threadAsksIn = (s: State, conversationId: string): Message[] => conversationIndex(s, conversationId).waiting.filter((m) => m.threadId)
// The approvals still waiting on this person here, oldest first: what the reminder over the field
// counts, and what Review goes back to. In the thread it counts only the ones asked in it. Whose
// decision it is comes from the inbox, the core's own answer: a command on someone's lent computer
// is theirs alone, even for an admin.
export const approvalsIn = (s: State, conversationId: string, threadId?: string): Approval[] =>
  s.approvals
    .filter((a) => a.state === 'pending' && a.conversationId === conversationId && s.inbox.approvals.some((i) => i.id === a.id))
    .filter((a) => (s.messages[conversationId]?.find((m) => m.id === a.messageId)?.threadId ?? undefined) === threadId)
    .sort((a, b) => a.createdAt - b.createdAt)
export const lastBrowserIn = (s: State, conversationId: string, agentId: string): string | undefined => conversationIndex(s, conversationId).browser.get(agentId)

// Across conversations, once per change.
interface Everywhere {
  workingAgents: Set<string>
  workingOn: Map<string, Message> // an agent → the reply it is on (the latest, with several)
  receipts: Message[]
  agentDone: boolean
}
const everywhere = new WeakMap<Record<string, Message[]>, Everywhere>()
function across(s: State): Everywhere {
  const had = everywhere.get(s.messages)
  if (had) return had
  const all: Everywhere = { workingAgents: new Set(), workingOn: new Map(), receipts: [], agentDone: false }
  for (const list of Object.values(s.messages)) {
    const ix = indexOf(list)
    for (const m of ix.working)
      if (m.author.kind === 'agent') {
        all.workingAgents.add(m.author.id)
        if ((all.workingOn.get(m.author.id)?.at ?? 0) <= m.at) all.workingOn.set(m.author.id, m)
      }
    all.receipts.push(...ix.receipts)
    all.agentDone ||= ix.agentDone
  }
  everywhere.set(s.messages, all)
  return all
}
export const workingAgents = (s: State): Set<string> => across(s).workingAgents
export const workingOn = (s: State): Map<string, Message> => across(s).workingOn
export const receipts = (s: State): Message[] => across(s).receipts
export const anyReplyDone = (s: State): boolean => across(s).agentDone

// What I attached to my own messages, by message, once per change of the artifacts.
const NO_ARTIFACTS: Artifact[] = []
const attached = new WeakMap<Artifact[], Map<string, Artifact[]>>()
export function attachedTo(s: State, messageId: string): Artifact[] {
  let byMessage = attached.get(s.artifacts)
  if (!byMessage) {
    byMessage = new Map()
    for (const a of s.artifacts) {
      if (a.agentId !== '' || !a.messageId) continue
      const list = byMessage.get(a.messageId)
      if (list) list.push(a)
      else byMessage.set(a.messageId, [a])
    }
    attached.set(s.artifacts, byMessage)
  }
  return byMessage.get(messageId) ?? NO_ARTIFACTS
}

// Older messages, a page at a time as the scroll gets there, or back to `through` (a message to show).
const loadingOlder = new Map<string, Promise<void>>()
export function loadOlder(conversationId: string, through?: string): Promise<void> {
  const busy = loadingOlder.get(conversationId)
  if (busy) return through ? busy.then(() => loadOlder(conversationId, through)) : busy
  const before = state.history[conversationId]
  if (!before) return Promise.resolve()
  const p = call('olderMessages', { conversationId, before, ...(through ? { through } : {}) })
    .then(({ messages, since }) =>
      set((s) => {
        const { [conversationId]: _was, ...history } = s.history
        return { ...s, messages: { ...s.messages, [conversationId]: mergeMessages(messagesIn(s, conversationId), messages) }, history: since ? { ...history, [conversationId]: since } : history }
      })
    )
    .catch(() => {}) // the next scroll asks again
    .finally(() => loadingOlder.delete(conversationId))
  loadingOlder.set(conversationId, p)
  return p
}

// A thread from before what's here (a notification about it, say): the message that started it, and its replies.
// My to-dos, read again: when the board opens, and whenever they change (here or on another device).
export async function loadTasks(): Promise<void> {
  const tasks = await call('tasks').catch(() => null)
  if (tasks) set((s) => ({ ...s, tasks }))
}

export async function loadThread(rootId: string): Promise<void> {
  const list = await call('threadMessages', { rootId }).catch((): Message[] => [])
  const id = list[0]?.conversationId
  if (id) set((s) => ({ ...s, messages: { ...s.messages, [id]: mergeMessages(messagesIn(s, id), list) } }))
}

// A finished reply arrives with its steps in brief (labels only). The whole steps, when a list of them opens.
// One already on its way is waited for, not asked again: two places open on the same reply learn the same answer.
const stepsInFlight = new Map<string, Promise<void>>()

export async function loadSteps(ids: string[]): Promise<void> {
  const waiting = ids.map((id) => stepsInFlight.get(id)).filter((p): p is Promise<void> => !!p)
  const want = ids.filter((id) => !stepsInFlight.has(id) && messageById(state, id)?.run?.brief)
  const chunks: string[][] = []
  for (let i = 0; i < want.length; i += 200) chunks.push(want.slice(i, i + 200)) // runSteps takes 200 at a time
  const asked = chunks.map((chunk) => {
    const p = fetchSteps(chunk)
    chunk.forEach((id) => stepsInFlight.set(id, p))
    return p.finally(() => chunk.forEach((id) => stepsInFlight.delete(id)))
  })
  await Promise.all([...waiting, ...asked])
}

async function fetchSteps(want: string[]): Promise<void> {
  const whole = await call('runSteps', { ids: want })
  set((s) => {
    let messages = s.messages
    for (const [id, steps] of Object.entries(whole)) {
      const m = messageById(s, id)
      // A live update may have replaced it with the whole message already: then leave it.
      if (!m?.run?.brief) continue
      const { brief: _brief, ...run } = m.run
      messages = { ...messages, [m.conversationId]: upsertMessage(messagesIn({ ...s, messages }, m.conversationId), { ...m, run: { ...run, steps } }) }
    }
    return messages === s.messages ? s : { ...s, messages }
  })
  // One the core didn't bring (gone, or out of reach now) would say "loading" forever: say it failed.
  if (want.some((id) => !whole[id])) throw new Error('steps missing')
}

// Opens the whole steps of these replies while `on`; `failed` says the last try did not work, `retry` tries again.
export function useWholeSteps(ids: string[], on: boolean): { failed: boolean; retry: () => void } {
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const key = ids.join(',')
  useEffect(() => {
    if (!on || !key) return
    setFailed(false)
    loadSteps(key.split(',')).catch(() => setFailed(true))
  }, [on, key, tries])
  return { failed, retry: () => setTries((n) => n + 1) }
}

// ---------- streaming ----------
// A reply's words as they stream, kept out of the state: a delta wakes only the row that shows it.

const live = new Map<string, string>()
const liveListeners = new Map<string, Set<() => void>>()
const thoughtListeners = new Map<string, Set<() => void>>()

function listen(map: Map<string, Set<() => void>>, key: string, l: () => void): () => void {
  let ls = map.get(key)
  if (!ls) map.set(key, (ls = new Set()))
  ls.add(l)
  return () => {
    ls.delete(l)
    if (!ls.size) map.delete(key)
  }
}
const wake = (map: Map<string, Set<() => void>>, key: string): void => map.get(key)?.forEach((l) => l())

function stream(id: string, text: string): void {
  live.set(id, (live.get(id) ?? messageById(state, id)?.text ?? '') + text)
  wake(liveListeners, id)
}

export const liveText = (id: string): string | undefined => live.get(id)

// What the model is thinking, streamed apart from the reply: kept here, in memory, because it is
// something to watch as it goes and not part of what the agent said.
const thoughts = new ThoughtCache((id) => wake(thoughtListeners, id))

function streamThought(id: string, text: string): void {
  thoughts.append(id, text)
}

export const liveThought = (id: string): string | undefined => thoughts.get(id)

// The thinking as it is now, woken as it arrives. `every`: wake at most that often (ms).
export function useLiveThought(id: string, every = 0): string | undefined {
  return useLiveThoughtState(id, every)?.text
}

export function useLiveThoughtState(id: string, every = 0): RetainedThought | undefined {
  const subscribe = useCallback(
    (l: () => void) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const off = listen(thoughtListeners, id, () => {
        if (!every) return l()
        if (timer) return
        timer = setTimeout(() => {
          timer = undefined
          l()
        }, every)
      })
      return () => {
        if (timer) clearTimeout(timer)
        off()
      }
    },
    [id, every]
  )
  // No thoughts before the window exists: a reply drawn to markup (a test, a server-side first
  // frame) has none, and asking for them there would throw instead of drawing the steps.
  return useSyncExternalStore(subscribe, () => thoughts.snapshot(id), () => undefined)
}

// The message's text as it is now. `every`: wake at most that often (ms), for what is costly to draw.
export function useLiveText(m: Message, every = 0): string {
  const subscribe = useCallback(
    (l: () => void) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      let last = 0
      let cadence = every
      let frame: number | undefined
      const resume = (): void => { if (!document.hidden) l() }
      if (every && typeof document !== 'undefined') document.addEventListener('visibilitychange', resume)
      const off = listen(liveListeners, m.id, () => {
        if (!every) return l()
        if (typeof document !== 'undefined' && document.hidden) return
        if (timer) return
        timer = setTimeout(
          () => {
            timer = undefined
            last = Date.now()
            l()
            // Leave breathing room for input when the last batch took several frames.
            // Recover gradually, and only sample while words are arriving.
            if (frame === undefined && typeof requestAnimationFrame === 'function') {
              const sent = last
              frame = requestAnimationFrame(() => {
                frame = undefined
                cadence = Date.now() - sent > 32 ? Math.min(160, cadence + 40) : Math.max(every, cadence - 8)
              })
            }
          },
          Math.max(0, last + cadence - Date.now())
        )
      })
      return () => {
        clearTimeout(timer)
        if (frame !== undefined) cancelAnimationFrame(frame)
        if (every && typeof document !== 'undefined') document.removeEventListener('visibilitychange', resume)
        off()
      }
    },
    [m.id, every]
  )
  return useSyncExternalStore(subscribe, () => live.get(m.id) ?? m.text)
}

// ---------- browser frames ----------
// An agent's browser sends its screen up to ten times a second: kept apart, like the streamed words.
// By lane (BrowserView.lane): with several people an agent has a profile per person and one for the team.

const frames = new Map<string, string>()
const frameListeners = new Map<string, Set<() => void>>()

function showFrame(lane: string, frame: string | undefined): void {
  if (frames.get(lane) === frame) return
  if (frame) frames.set(lane, frame)
  else frames.delete(lane)
  wake(frameListeners, lane)
}

export function useFrame(lane: string): string | undefined {
  const subscribe = useCallback((l: () => void) => listen(frameListeners, lane, l), [lane])
  return useSyncExternalStore(subscribe, () => frames.get(lane))
}

// ---------- core sync ----------

// My name: the owner's is the settings' (what the agents have always called them); anyone else's, theirs.
function withMe(s: State): State {
  const person = s.people.find((p) => p.id === s.you)
  const name = (person && person.role !== 'owner' ? person.name : s.settings.workspaceName) || L('ui.store.me')
  return s.me.name === name ? s : { ...s, me: { name, initials: initials(name) } }
}

function withSettings(s: State, settings: Settings): State {
  if (settings.showThinking !== true) thoughts.clear()
  setLang(settings.language)
  return withMe({ ...s, settings })
}

// Prune on the event itself. A page can be unmounted, or React can batch an
// archive and a reactivation into one render that only sees the active row.
function deselectSkill(s: State, id: string): ReadonlySet<string> {
  if (!s.selectedSkills.has(id)) return s.selectedSkills
  const selected = new Set(s.selectedSkills)
  selected.delete(id)
  return selected
}

function apply(e: CoreEvent): void {
  // Streamed words and the browser's screen come many times a second: they wake only what shows them.
  if (e.type === 'delta') return stream(e.id, e.text)
  // The model's reasoning is kept only when this person asked for it (Settings › General): off, the
  // text never lands in memory, so nothing of it can be drawn or read back later.
  if (e.type === 'thinking') return state.settings.showThinking === true ? streamThought(e.id, e.text) : undefined
  if (e.type === 'browser_frame') return showFrame(e.lane, e.frame)
  if (e.type === 'tasks') return void (state.tasks && loadTasks())
  // A change to an app's own data goes to its open pages, not into the state.
  if (e.type === 'mini_app_data') return void miniAppDataListeners.forEach((fn) => fn(e.appId, e.change))
  set((s) => {
    switch (e.type) {
      case 'node':
        return { ...s, node: e.info }
      case 'message': {
        if (e.attemptStart) thoughts.clear([e.message.id])
        const id = e.message.conversationId
        const messages = { ...s.messages, [id]: upsertMessage(messagesIn(s, id), e.message) }
        // What I just wrote in a conversation that answers in threads opens its thread, where the
        // answers go: it's what clicking the thread's link would do, without having to find it.
        const m = e.message
        const opens =
          openNext?.conversationId === id &&
          Date.now() < openNext.until &&
          !m.threadId &&
          isMine(s, m.author) &&
          !messagesIn(s, id).some((x) => x.id === m.id)
        if (!opens) return { ...s, messages }
        openNext = null
        const here = s.view?.kind === 'conversation' && s.view.id === id
        return { ...s, messages, ...(here ? { panel: { kind: 'thread' as const, id: m.id } } : {}) }
      }
      case 'agent':
        return { ...s, agents: upsert(s.agents, e.agent) }
      case 'agent_removed': {
        // Its page leaves the history with it, like a removed conversation's.
        const notGone = (v: View): boolean => !(v.kind === 'agent' && v.id === e.id)
        return { ...s, agents: s.agents.filter((a) => a.id !== e.id), navBack: s.navBack.filter(notGone), navForward: s.navForward.filter(notGone) }
      }
      case 'conversation': {
        return { ...s, conversations: upsert(s.conversations, e.conversation) }
      }
      case 'store_catalog':
        setStore(e.items.map(fromData))
        return { ...s }
      case 'settings':
        return withSettings(s, e.settings)
      case 'connector':
        return { ...s, connectors: upsert(s.connectors, e.connector) }
      case 'connector_removed':
        return { ...s, connectors: s.connectors.filter((c) => c.id !== e.id) }
      case 'approval':
        return { ...s, approvals: upsert(s.approvals, e.approval) }
      case 'memory':
        return { ...s, memories: upsert(s.memories, e.memory) }
      case 'memory_removed':
        return { ...s, memories: s.memories.filter((m) => m.id !== e.id) }
      case 'artifact':
        return { ...s, artifacts: upsert(s.artifacts, e.artifact) }
      case 'mini_app': {
        // A change that says nothing of my pin (the app made again) keeps the one I have.
        const was = s.miniApps.find((a) => a.id === e.app.id)
        return { ...s, miniApps: upsert(s.miniApps, { ...e.app, pinned: e.app.pinned ?? was?.pinned }) }
      }
      case 'computer': {
        const others = s.computers.filter((c) => c.agentId !== e.computer.agentId)
        return { ...s, computers: [...others, e.computer] }
      }
      case 'browser': {
        const others = s.browsers.filter((b) => b.lane !== e.view.lane)
        return { ...s, browsers: [...others, e.view] }
      }
      case 'browser_sessions':
        return { ...s, browserSessionsRev: s.browserSessionsRev + 1 }
      case 'routine':
        return { ...s, routines: upsert(s.routines, e.routine) }
      case 'messages_removed': {
        const gone = new Set(e.ids)
        return { ...s, messages: { ...s.messages, [e.conversationId]: messagesIn(s, e.conversationId).filter((m) => !gone.has(m.id)) } }
      }
      case 'conversation_removed': {
        keepDraft(e.id, '')
        thoughts.clear(messagesIn(s, e.id).map((message) => message.id))
        const left = s.conversations.filter((c) => c.id !== e.id)
        const here = s.view?.kind === 'conversation' && s.view.id === e.id
        const first = left.find((c) => c.kind === 'channel') ?? left[0]
        const { [e.id]: _gone, ...messages } = s.messages
        const { [e.id]: _from, ...history } = s.history
        const { [e.id]: _thread, ...openThreads } = s.openThreads
        // Never walk back (or forward) into a conversation that no longer exists.
        const notGone = (v: View): boolean => !(v.kind === 'conversation' && v.id === e.id)
        return {
          ...s,
          conversations: left,
          miniApps: s.miniApps.filter((a) => a.conversationId !== e.id),
          messages,
          history,
          openThreads,
          navBack: s.navBack.filter(notGone),
          navForward: s.navForward.filter(notGone),
          view: here ? (first ? { kind: 'conversation', id: first.id } : { kind: 'new-agent' }) : s.view,
          panel: here ? null : s.panel,
          panelUnder: here ? null : s.panelUnder,
          panelWide: here ? false : s.panelWide
        }
      }
      case 'messages_removed': {
        for (const id of e.ids) keepDraft(id, '') // a deleted message's thread takes its draft along
        thoughts.clear(e.ids)
        const gone = new Set(e.ids)
        // Its thread closes with it, and the files that went leave the lists.
        const open = s.panel?.kind === 'thread' && gone.has(s.panel.id)
        const underGone = s.panelUnder?.kind === 'thread' && gone.has(s.panelUnder.id)
        const threadsGone = Object.values(s.openThreads).some((root) => gone.has(root))
        return {
          ...s,
          messages: { ...s.messages, [e.conversationId]: messagesIn(s, e.conversationId).filter((m) => !gone.has(m.id)) },
          artifacts: s.artifacts.filter((a) => !e.artifacts.includes(a.id)),
          ...(threadsGone ? { openThreads: Object.fromEntries(Object.entries(s.openThreads).filter(([, root]) => !gone.has(root))) } : {}),
          ...(underGone ? { panelUnder: null } : {}),
          ...(open ? { panel: null, panelWide: false } : {})
        }
      }
      case 'routine_removed':
        return { ...s, routines: s.routines.filter((r) => r.id !== e.id) }
      case 'skill':
        return {
          ...s, skills: upsert(s.skills, e.skill).sort((a, b) => a.name.localeCompare(b.name)),
          selectedSkills: e.skill.state === 'active' ? s.selectedSkills : deselectSkill(s, e.skill.id)
        }
      case 'skill_removed':
        return { ...s, skills: s.skills.filter((k) => k.id !== e.id), selectedSkills: deselectSkill(s, e.id) }
      case 'wiki':
        return { ...s, wikiRev: s.wikiRev + 1 }
      case 'whatsapp':
        return { ...s, whatsappRev: s.whatsappRev + 1 }
      case 'docs':
        return { ...s, docsRev: s.docsRev + 1 }
      case 'invites':
        return { ...s, invitesRev: s.invitesRev + 1 }
      case 'voice':
        return { ...s, voiceRev: s.voiceRev + 1 }
      case 'people': {
        const next = withMe({ ...s, people: e.people, ...(e.former ? { former: e.former } : {}) })
        return amAdmin(next) ? next : { ...next, selectedSkills: new Set<string>() }
      }
      case 'inbox':
        return { ...s, inbox: e.inbox ?? s.inbox }
      case 'delegations':
        return { ...s, delegations: e.delegations ?? s.delegations }
      case 'leaves':
        return { ...s, leaves: e.leaves ?? s.leaves }
    }
  })
  // A full message carries all its text so far: what streamed before it is in there.
  if (e.type === 'message' && live.delete(e.message.id)) wake(liveListeners, e.message.id)
  if (e.type === 'browser') showFrame(e.view.lane, e.view.frame)
}

// A screen from the address, only if it's still there (a conversation that was removed, an agent gone).
const stillThere = (view: View | undefined, s: Pick<State, 'conversations' | 'agents'>): View | undefined =>
  !view || (view.kind === 'conversation' && !s.conversations.some((c) => c.id === view.id)) || (view.kind === 'agent' && !s.agents.some((a) => a.id === view.id)) ? undefined : view

export async function start(): Promise<void> {
  window.tucano.onNavigate((id, thread, message) => {
    const at = thread ?? message
    navigate({ kind: 'conversation', id, ...(message && at ? { message: at } : {}) })
    if (thread) openThread(thread, message)
  })
  window.tucano.onNavigatePage?.((page) => {
    if (page === 'skills') return navigate({ kind: page })
    if (page === 'servers') setTab('settings', 'servidores')
    // The app's "Pick the agents", on the server it lends this computer to: that computer, and who uses it.
    else {
      setTab('settings', 'computador')
      setTab(SETTINGS_SUB, lentPage(state))
    }
    navigate({ kind: 'settings' })
  })
  window.tucano.onCoreDown?.(() => {
    disconnect()
    set((s) => ({ ...s, coreDown: true }))
  })
  let viewing: string | null = null
  subscribe(() => {
    const id = state.view?.kind === 'conversation' ? state.view.id : null
    if (id !== viewing) {
      window.tucano.viewing((viewing = id))
      if (id && state.ready) markRead(id)
    }
  })
  // In a browser the screen rides in the address, so a reload (a phone bringing the tab back)
  // opens where it was. Desktop sessions are scoped below.
  const web = windowless()
  if (web) {
    const write = (): void => {
      const hash = state.view && viewToHash(state.view)
      if (hash && location.hash !== hash) history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`)
    }
    let last: View | null = null
    subscribe(() => state.view !== last && ((last = state.view), write()))
    // An address typed or pasted while the page is open: there, or back to where it is.
    window.addEventListener('hashchange', () => {
      if (!state.ready) return
      const view = stillThere(hashToView(location.hash), state)
      if (view && viewToHash(view) !== (state.view && viewToHash(state.view))) navigate(view)
      else write()
    })
  }
  const workspace = !web && window.tucano.workspaces?.list().then((w) => w.selected, () => undefined)
  await connect(apply)
  const snap = await call('snapshot')
  setStore((snap.storeCatalog ?? []).map(fromData))
  const selected = workspace ? await workspace : undefined
  scopeSession(selected, snap.you)
  scopeDrafts(selected, snap.you)
  const resume = !web && !state.view && stillThere(hashToView(readSession('route')), snap)
  let route = ''
  let thread = readSession('thread')
  if (!web) subscribe(() => {
    const next = state.view && viewToHash(state.view)
    if (!next) return
    const root = state.panel?.kind === 'thread' ? state.panel.id : ''
    if (next !== route) writeSession('route', route = next)
    if (root !== thread) writeSession('thread', thread = root)
  })
  thoughts.clear() // A replacement snapshot may no longer grant access to previously shown replies.
  for (const b of snap.browsers) showFrame(b.lane, b.frame)
  // Someone who just came in with an invite opens once on their welcome (see arrivalView).
  const arrival = state.view ? undefined : arrivalView(snap)
  set((s) => {
    const first = snap.conversations.find((c) => c.kind === 'channel') ?? snap.conversations[0]
    const there = web ? stillThere(hashToView(location.hash), snap) : resume || undefined
    const view: View = s.view ?? arrival ?? there ?? (snap.settings.viewMode === 'leve' ? { kind: 'home' } : first ? { kind: 'conversation', id: first.id } : { kind: 'new-agent' })
    return {
      ...withSettings({ ...s, you: snap.you, people: snap.people }, snap.settings),
      ready: true,
      recents: restoredIds('recent', snap.conversations),
      needsName: !!snap.needsName,
      webhookPort: snap.webhookPort ?? 47717,
      defaultWorkspace: snap.defaultWorkspace ?? true,
      view,
      ...(view === resume && view.kind === 'conversation' && thread ? { panel: { kind: 'thread' as const, id: thread } } : {}),
      agents: snap.agents,
      conversations: snap.conversations,
      messages: byConversation(snap.messages),
      history: snap.since ?? {},
      connectors: snap.connectors,
      approvals: snap.approvals,
      memories: snap.memories,
      artifacts: snap.artifacts,
      miniApps: snap.miniApps ?? [],
      computers: snap.computers,
      browsers: snap.browsers,
      routines: snap.routines,
      skills: snap.skills,
      selectedSkills: new Set(),
      skillArchive: null,
      platform: snap.platform,
      packaged: snap.packaged,
      isolatedComputers: snap.isolatedComputers,
      demoServer: snap.demoServer,
      you: snap.you,
      inbox: snap.inbox ?? { approvals: [], questions: [] },
      delegations: snap.delegations ?? [],
      leaves: snap.leaves ?? [],
      people: snap.people,
      former: snap.former ?? []
    }
  })
  // On a server, whose clock is its own: where this person is, for whatever goes by their day.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (snap.zone !== undefined && zone && snap.zone !== zone) updateSettings({ timeZone: zone })
  // Once: the next time the app opens, it opens where it always does.
  const guest = snap.settings.onboarding?.guest
  if (arrival && guest) updateSettings({ onboarding: { ...snap.settings.onboarding!, guest: { ...guest, landed: true } } })
}

// Where someone who just came in with an invite opens, the first time: in Completo, their DM with the Tuca,
// where his welcome waits (who invited them and for what, where to begin); in the Leve, Início. Nothing once
// they landed, and never for the owner.
export function arrivalView(snap: Pick<Snapshot, 'settings' | 'conversations' | 'agents' | 'people' | 'you'>): View | undefined {
  const guest = snap.settings.onboarding?.guest
  if (!guest || guest.landed || snap.people.find((p) => p.id === snap.you)?.role === 'owner') return undefined
  if (snap.settings.viewMode === 'leve') return { kind: 'home' }
  const tuca = snap.agents.find((a) => a.kind === 'tuca')
  const dm = tuca && snap.conversations.find((c) => c.kind === 'dm' && c.name === tuca.id && c.owner === snap.you)
  return dm ? { kind: 'conversation', id: dm.id } : undefined
}

// ---------- selectors ----------

export const agentById = (s: State, id: string): Agent | undefined => s.agents.find((a) => a.id === id)
// Listed models, and the names a company gateway gives ("claude:lumen-claude-opus").
export const modelById = (s: State, id: string): Model | undefined => s.models.find((m) => m.id === id) ?? modelInfo(id)
export const pendingApprovals = (s: State): Approval[] => s.approvals.filter((a) => a.state === 'pending')
export const computerOf = (s: State, agentId: string): ComputerInfo | undefined => s.computers.find((c) => c.agentId === agentId)
// Whether the agents' browsers have a profile per person here, as the core has it (db.teamMode): several people,
// or a profile that already says whose it is (after the first invite, before anyone joined). Alone, on a desktop
// or on a server, an agent has the one browser it always had and nothing on screen speaks of profiles.
export const browserProfiles = (s: Pick<State, 'people' | 'browsers'>): boolean => s.people.length > 1 || s.browsers.some((b) => !!b.person || laneSuffix(b.lane) === TEAM_LANE)
// Whose DM with an agent a conversation is: mine, or someone else's. A channel is neither.
const dmOf = (s: Pick<State, 'conversations' | 'people' | 'you'>, conversationId: string | undefined): 'mine' | 'theirs' | undefined => {
  const conv = conversationId ? s.conversations.find((c) => c.id === conversationId) : undefined
  if (conv?.kind !== 'dm') return undefined
  const owner = s.people.find((p) => p.role === 'owner')?.id
  return (conv.owner ?? owner) === (s.you || owner) ? 'mine' : 'theirs'
}
// An agent's browser as a conversation has it. Alone it has one. With several people it has a profile per
// person and one for the team: the one working for that conversation; else, in my own DM, mine; in a channel
// (or with no conversation: the agent's page), the team's. A DM uses its person's profile, so with none of
// mine open yet it shows none: the team's page never stands in for it. Someone else's never gets here: the
// core keeps it from everyone but them.
export const browserOf = (s: Pick<State, 'browsers' | 'conversations' | 'people' | 'you'>, agentId: string, conversationId?: string): BrowserView | undefined => {
  const all = s.browsers.filter((b) => b.agentId === agentId)
  const working = conversationId ? all.find((b) => b.conversationId === conversationId) : undefined
  if (working) return working
  const teams = all.find((b) => !b.person)
  const dm = dmOf(s, conversationId)
  if (!dm) return teams
  const mine = dm === 'mine' ? all.find((b) => !!b.person && b.person === s.you) : undefined
  return mine ?? (browserProfiles(s) ? undefined : teams)
}
// Which profile of an agent's browser a conversation shows, for what the screen says of it: mine, the team's,
// or nothing to say (alone). The open view's own; with none open yet, the one that conversation uses.
export const browserProfile = (s: Pick<State, 'browsers' | 'conversations' | 'people' | 'you'>, agentId: string, conversationId?: string): 'mine' | 'team' | undefined => {
  if (!browserProfiles(s)) return undefined
  const view = browserOf(s, agentId, conversationId)
  if (view) return browserWhose(s, view)
  const dm = dmOf(s, conversationId)
  return dm === 'mine' ? 'mine' : dm ? undefined : 'team'
}
// The conversation on screen, for the browser a panel or a card shows there.
export const conversationOnScreen = (s: Pick<State, 'view'>): string | undefined => (s.view?.kind === 'conversation' ? s.view.id : undefined)
// Whose profile an action on a browser is for, as the core asks it: mine, or the team's (alone, the only one).
export const browserWhose = (s: Pick<State, 'you'>, view: Pick<BrowserView, 'person'> | undefined): 'mine' | 'team' => (view?.person && view.person === s.you ? 'mine' : 'team')
// The browser shows big and live on an agent's latest message that used it, while there is something to
// watch there: that reply still at work (or held on an approval), or a person in control of it. Otherwise,
// and while it's open on the side, the small card: an idle browser doesn't take half the screen.
export const liveBrowserOn = (s: State, message: Message): boolean => {
  const agentId = message.author.kind === 'agent' ? message.author.id : undefined
  if (!agentId || !message.run?.browser || lastBrowserIn(s, message.conversationId, agentId) !== message.id) return false
  if (s.panel?.kind === 'browser' && s.panel.agentId === agentId) return false
  const status = message.run.status
  return status === 'working' || status === 'waiting_approval' || !!browserOf(s, agentId, message.conversationId)?.shown
}
export const pendingMemories = (s: State): Memory[] => s.memories.filter((m) => m.state === 'pending')
// A message of this window's person (one from before people has no id to compare, and was the owner's: theirs too).
export const isMine = (s: Pick<State, 'you'>, a: Message['author']): boolean => a.kind === 'person' && (!s.you || a.id === s.you)
// Another person's name, as the conversation shows it.
// Someone who left keeps their name on what they wrote, marked as gone.
export const personName = (s: Pick<State, 'you' | 'people' | 'me'> & { former?: State['former'] }, id: string): string => {
  if (id === s.you) return s.me.name
  const here = s.people.find((p) => p.id === id)?.name
  if (here) return here
  const gone = s.former?.find((p) => p.id === id)?.name
  return gone ? L('ui.store.goneLeft', { gone }) : L('ui.store.someone')
}
export const personById = (s: Pick<State, 'people'>, id: string | undefined): Person | undefined => (id ? s.people.find((p) => p.id === id) : undefined)
// Who this window is. Before the snapshot (or on an old core) there's no one: the owner, as always.
export const youPerson = (s: Pick<State, 'people' | 'you'>): Person | undefined => s.people.find((p) => p.id === s.you)
// The same rule the core enforces (policy-people.ts): owners and admins manage the team's things.
export const amAdmin = (s: Pick<State, 'people' | 'you'>): boolean => {
  const me = youPerson(s)
  return !me || me.role === 'owner' || me.role === 'admin'
}
export const amOwner = (s: Pick<State, 'people' | 'you'>): boolean => (youPerson(s)?.role ?? 'owner') === 'owner'
// A channel's name, topic and agents: whoever made it (the owner, for one from before) and the admins.
// A closed one (only its people read it) is its keeper's alone; a conversation between two people has nothing to change.
export const keepsChannel = (s: Pick<State, 'people' | 'you'>, c: Pick<Conversation, 'kind' | 'createdBy'>): boolean =>
  c.kind === 'channel' && (c.createdBy ?? s.people.find((p) => p.role === 'owner')?.id) === (s.you || s.people.find((p) => p.role === 'owner')?.id)
export const canEditChannel = (s: Pick<State, 'people' | 'you'>, c: Pick<Conversation, 'kind' | 'createdBy' | 'people' | 'pair'>): boolean =>
  c.kind === 'channel' && !c.pair && (keepsChannel(s, c) || (!c.people && amAdmin(s)))
// A conversation between two people: the other one.
export const pairOther = (s: Pick<State, 'people' | 'you'> & { former?: State['former'] }, c: Pick<Conversation, 'people'>): string | undefined => c.people?.find((p) => p.id !== s.you)?.id
// What a channel is called where people read it: its name as it was typed, or its #name.
export const channelTitle = (c: Pick<Conversation, 'name' | 'label'>): string => c.label || c.name
// A Tucano with a team: more than one person, or a server (where people come in). A desktop alone
// shows nothing of people, as always.
export const teamMode = (s: Pick<State, 'people'>): boolean => s.people.length > 1 || windowless()
// With more than one person here, a group's agents act only when someone calls them with @, and answer in
// the thread of that message (src/core/runs.ts, send). Alone, on a computer or a server, as always.
export const mentionsOnly = (s: Pick<State, 'people'>): boolean => s.people.length > 1
export const roleLabel = (r: Person['role']): string => (r === 'owner' ? L('ui.store.owner') : r === 'admin' ? 'Admin' : L('ui.store.member'))
// Who decides an agent's approvals: admins, the agent's person, and whoever covers for them now.
// A kind of action the agent leaves to whoever asked is theirs to allow too (src/shared/actions.ts).
// A call on someone's own account (a connector each person connects) is theirs alone, even over an admin.
export const canDecide = (s: Pick<State, 'people' | 'you' | 'agents'>, a: Pick<Approval, 'agentId'> & Partial<Pick<Approval, 'connectorId' | 'tool' | 'args' | 'requestedBy' | 'account'>>): boolean => {
  if (a.account) return a.account === s.you
  if (amAdmin(s)) return true
  // A WhatsApp message goes out as the number's owner: admins alone decide it.
  if (a.connectorId === 'whatsapp') return false
  const agent = s.agents.find((x) => x.id === a.agentId)
  if (a.requestedBy === s.you && a.connectorId && a.tool && requesterDecides(agent, { connectorId: a.connectorId, tool: a.tool, args: a.args ?? {} })) return true
  const owner = personById(s, agent?.owner)
  return !!owner && (owner.id === s.you || covers(owner, personById(s, s.you)))
}
// How many things wait on me (approvals I decide, questions, cards members sent).
// Documents waiting for my yes and dates found in them: they count on my own too, where there is no "Pra você".
export const docsWaitingCount = (s: Pick<State, 'inbox'>): number => (s.inbox.documents?.length ?? 0) + (s.inbox.docDates?.length ?? 0)
export const inboxCount = (s: Pick<State, 'inbox'>): number => s.inbox.approvals.length + s.inbox.questions.length + (s.inbox.proposals?.length ?? 0) + (s.inbox.documents?.length ?? 0) + (s.inbox.docDates?.length ?? 0)

export function conversationTitle(s: State, c: Conversation): string {
  // Between two people, it is called by the other one's name.
  if (c.pair) return personName(s, pairOther(s, c) ?? '')
  if (c.kind === 'channel') return c.name
  return agentById(s, c.name)?.name ?? L('ui.store.agent')
}

// ---------- toasts ----------

const TOAST_MS = 5_000
const TOAST_EXIT_MS = 250 // the way out, in styles.css (--duration-fast)

let toastSeq = 0
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>()
let toastsHeld = false
const toastLater = (id: number): void => void toastTimers.set(id, setTimeout(() => dismissToast(id), TOAST_MS))
export function toast(text: string, action?: Toast['action']): void {
  const id = ++toastSeq
  set((s) => ({ ...s, toasts: [...s.toasts.slice(-2), { id, text, ...(action ? { action } : {}) }] })) // three at most
  if (!toastsHeld) toastLater(id)
}

// While the pointer or the focus is on them, the toasts wait: someone is reading, or about to close one.
export function holdToasts(hold: boolean): void {
  if (hold === toastsHeld) return
  toastsHeld = hold
  for (const t of toastTimers.values()) clearTimeout(t)
  toastTimers.clear()
  if (!hold) for (const t of state.toasts) if (!t.leaving) toastLater(t.id)
}

export function dismissToast(id: number): void {
  clearTimeout(toastTimers.get(id))
  toastTimers.delete(id)
  if (!state.toasts.some((t) => t.id === id && !t.leaving)) return
  set((s) => ({ ...s, toasts: s.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }))
  setTimeout(() => set((s) => ({ ...s, toasts: s.toasts.filter((t) => t.id !== id) })), TOAST_EXIT_MS)
}

// An action nobody waits on: if the core says no, a toast says what didn't happen, and why.
// With the core down the banner already says it.
function fire<M extends Method>(failed: string, method: M, ...params: Params<M> extends undefined ? [] : [Params<M>]): Promise<void> {
  return call(method, ...params).then(
    () => {},
    (e: unknown) => {
      if (!state.coreDown) toast(`${failed} ${e instanceof Error && e.message ? e.message : L('ui.store.tryAgain')}`)
    }
  )
}

// ---------- actions ----------

export const setNav = (navOpen: boolean): void => set((s) => ({ ...s, navOpen }))

// The same screen again (a conversation's message scroll aside) doesn't start a new step.
const sameView = (a: View | null, b: View): boolean => {
  if (!a || a.kind !== b.kind) return false
  if (a.kind === 'conversation' && b.kind === 'conversation') return a.id === b.id
  return JSON.stringify(a) === JSON.stringify(b)
}

const NAV_STEPS = 50 // how far back the history goes

// A view as it goes into the history: without the "scroll to this message" cue, so going
// back lands on the conversation itself, not on some old message.
const cleanView = (v: View): View => (v.kind === 'conversation' ? { kind: 'conversation', id: v.id } : v)

// The thread a panel shows, directly or under the file or service covering it.
const threadShown = (panel: Panel | null, under: Panel | null): string | undefined =>
  panel?.kind === 'thread' ? panel.id : under?.kind === 'thread' ? under.id : undefined

// The map with one conversation's thread remembered, or the same map when nothing changes.
const withOpenThread = (openThreads: Record<string, string>, id: string, thread: string | undefined): Record<string, string> => {
  if (!id || openThreads[id] === thread) return openThreads
  const next = { ...openThreads }
  if (thread) next[id] = thread
  else delete next[id]
  return next
}

// Remember the thread open in the conversation being left, and reopen the thread of the one entered.
const panelsFor = (s: State, view: View | undefined): Pick<State, 'openThreads' | 'panel' | 'panelWide' | 'panelUnder'> => {
  const left = s.view?.kind === 'conversation' ? s.view.id : ''
  const thread = left ? threadShown(s.panel, s.panelUnder) : undefined
  const openThreads = withOpenThread(s.openThreads, left, thread)
  const reopen = view?.kind === 'conversation' ? openThreads[view.id] : undefined
  return { openThreads, panel: reopen ? { kind: 'thread', id: reopen } : null, panelWide: false, panelUnder: null }
}

// Every navigation goes here: the current screen steps into the back stack, and the forward
// stack (a branch we went back from) clears — the same screen again keeps both, like Slack.
// The Tuca builder is an overlay, not a step: opening it leaves the history alone, closing it
// (back to `from`) isn't a step either, and leaving it for somewhere else steps from `from`.
export const navigate = (view: View): void =>
  set((s) => {
    const same = sameView(s.view, view)
    const opening = view.kind === 'tuca'
    const tuca = s.view?.kind === 'tuca' ? s.view : null
    const back = tuca ? (tuca.from ?? null) : s.view
    const returning = tuca !== null && back !== null && sameView(back, view)
    const push = opening || returning || same ? null : back
    return {
      ...s,
      view,
      navOpen: false,
      navBack: push ? [...s.navBack, cleanView(push)].slice(-NAV_STEPS) : s.navBack,
      navForward: opening || returning || same ? s.navForward : [],
      ...(same ? {} : panelsFor(s, view)),
      conversations:
        view.kind === 'conversation' ? s.conversations.map((c) => (c.id === view.id ? { ...c, unread: 0 } : c)) : s.conversations
    }
  })

// The ← button: back to the last screen, this one going onto the forward stack. Not a
// navigation, so nothing is registered (no loop, and no history lost).
export const goBack = (): void =>
  set((s) => {
    // On the Tuca's screen, back closes it: to where it was opened from, which was never a step.
    if (s.view?.kind === 'tuca' && s.view.from) return { ...s, view: s.view.from, navOpen: false, ...panelsFor(s, s.view.from) }
    const prev = s.navBack.at(-1)
    if (!prev || !s.view) return s
    return {
      ...s,
      view: prev,
      navBack: s.navBack.slice(0, -1),
      navForward: [...s.navForward, cleanView(s.view)].slice(-NAV_STEPS),
      navOpen: false,
      ...panelsFor(s, prev),
      conversations:
        prev.kind === 'conversation' ? s.conversations.map((c) => (c.id === prev.id ? { ...c, unread: 0 } : c)) : s.conversations
    }
  })

// Out of a window that is a screen of its own (Conectores), to the one under it: a step back when that is where it
// was opened from, so closing it leaves no extra step in the history.
export const leaveFor = (view: View): void => (sameView(state.navBack.at(-1) ?? null, cleanView(view)) ? goBack() : navigate(view))

// The → button: forward again, this one going onto the back stack.
export const goForward = (): void =>
  set((s) => {
    const next = s.navForward.at(-1)
    if (!next || !s.view) return s
    return {
      ...s,
      view: next,
      navForward: s.navForward.slice(0, -1),
      navBack: [...s.navBack, cleanView(s.view)].slice(-NAV_STEPS),
      navOpen: false,
      ...panelsFor(s, next),
      conversations:
        next.kind === 'conversation' ? s.conversations.map((c) => (c.id === next.id ? { ...c, unread: 0 } : c)) : s.conversations
    }
  })

export function updateSettings(patch: Partial<Omit<Settings, 'engines'>>): void {
  // optimistic, so typing stays instant; the owner's name given here (the introduction) is the name asked once
  set((s) => ({ ...withSettings(s, { ...s.settings, ...patch }), needsName: patch.workspaceName?.trim() ? false : s.needsName }))
  void fire(L('ui.store.iCouldntSaveTheSetting'), 'updateSettings', { patch })
}

// Leve or Completo, for this person (settings.viewMode). The screens of one don't exist in the
// other: switching lands on Leve's Início, or on Completo's first channel.
export const LEVE_KINDS: readonly View['kind'][] = ['home', 'pedidos', 'feito', 'arquivos', 'decide', 'conversas', 'time', 'pessoas', 'espera', 'pergunta', 'rotina']
export const isLeve = (s: Pick<State, 'settings'>): boolean => s.settings.viewMode === 'leve'
export function completoStart(s: Pick<State, 'conversations'>): View {
  const first = s.conversations.find((c) => c.kind === 'channel' && !c.pair && !c.archived) ?? s.conversations[0]
  return first ? { kind: 'conversation', id: first.id } : { kind: 'new-agent' }
}
export function setViewMode(mode: 'leve' | 'completo'): void {
  updateSettings({ viewMode: mode })
  navigate(mode === 'leve' ? { kind: 'home' } : completoStart(state))
}

export const refreshEngines = (): void => void fire(L('ui.store.iCouldntCheckTheModels'), 'refreshEngines')
export const refreshModels = (): Promise<ModelRefreshResult> => call('refreshModels')
export const voiceStatus = (): Promise<VoiceStatus> => call('voiceStatus')
export const voiceDownload = (model: VoiceModelId): Promise<void> => call('voiceDownload', { model })
export const voiceCancelDownload = (): Promise<void> => call('voiceCancelDownload')
export const voiceRemoveModel = (model: VoiceModelId): Promise<void> => call('voiceRemoveModel', { model })
export const transcribe = async (id: string, audio: string): Promise<string> => (await call('transcribe', { id, audio })).text
export const cancelTranscribe = (id: string): Promise<void> => call('cancelTranscribe', { id })
// On a server, the sign-in runs in its own terminal and shows here (LoginTerminal.tsx): screen comes
// back, and the window opens. Elsewhere, a terminal of the computer's opens, as before.
export const loginEngine = async (engine: keyof Settings['engines']): Promise<{ opened: boolean; command: string }> => {
  const r = await call('loginEngine', { engine, screen: true })
  if (r.screen) showLogin(r.screen)
  return r
}
// More logins of Claude Code and Codex, each signed into in a terminal.
export const addAccount = (engine: AccountEngine, name: string): Promise<Account> => call('addAccount', { engine, name })
export const loginAccount = async (id: string): Promise<{ opened: boolean; command: string }> => {
  const r = await call('loginAccount', { id, screen: true })
  if (r.screen) showLogin(r.screen)
  return r
}
// The sign-in on the server's terminal being shown, if any; the window asks the core how it goes.
let loginShown: LoginScreen | null = null
const loginListeners = new Set<() => void>()
export function showLogin(s: LoginScreen | null): void {
  loginShown = s
  loginListeners.forEach((l) => l())
}
export const useLoginShown = (): LoginScreen | null =>
  useSyncExternalStore(
    (l) => (loginListeners.add(l), () => void loginListeners.delete(l)),
    () => loginShown
  )
export const loginScreen = (): Promise<LoginScreen | null> => call('loginScreen')
export const loginInput = (id: string, input: { text?: string; key?: LoginKey; enter?: boolean }): Promise<LoginScreen | null> => call('loginInput', { id, ...input })
export const stopLogin = (id: string): void => void call('stopLogin', { id }).catch(() => {})
export const renameAccount = (id: string, name: string): Promise<void> => call('renameAccount', { id, name })
export const removeAccount = (id: string): Promise<void> => call('removeAccount', { id })
export const installEngine = (engine: keyof Settings['engines']): Promise<{ opened: boolean; command: string; needsNode?: boolean }> => call('installEngine', { engine })
// Codex or Claude Code with no terminal (the introduction): the CLI downloaded, then its own sign-in in the browser.
export const setupEngine = (engine: SetupEngine): Promise<SetupState> => call('setupEngine', { engine })
export const engineSetupState = (): Promise<SetupState | null> => call('engineSetupState')
export const cancelEngineSetup = (): void => void call('cancelEngineSetup').catch(() => {})
// The person's own apps, through agent-desktop.
export const desktopStatus = (): Promise<{ installed: boolean; version?: string; accessibility?: string; suggestion?: string; server?: boolean }> => call('desktopStatus')
export type InstalledApp = { name: string; bundleId?: string; path?: string; running?: boolean; icon?: string }
export const installedApps = (): Promise<InstalledApp[]> => call('installedApps')
export const openApps = (): Promise<{ name: string; bundleId?: string }[]> => call('openApps')
export const installDesktop = (): Promise<{ opened: boolean; command: string; needsNode?: boolean }> => call('installDesktop')
export const desktopPermissions = (): void => void fire(L('ui.store.iCouldntOpenThePermissions'), 'desktopPermissions')

export const setAgentModels = (agentIds: string[], modelId: string): Promise<number> => call('setAgentModels', { agentIds, modelId })

export function saveAgent(agent: Agent, channelIds: string[]): Promise<void> {
  return call('saveAgent', { agent, channelIds })
}

export function newAgentDraft(): Agent {
  const id = crypto.randomUUID()
  return {
    id,
    ...FELT_LOOK,
    name: '',
    handle: '',
    role: '',
    color: 'teal',
    instructions: '',
    modelId: 'sonnet',
    effort: 'medium',
    limit: state.settings.defaultLimit,
    maxRoutines: MAX_AGENT_ROUTINES,
    used: 0,
    grants: {},
    memory: 'auto',
    computer: false,
    archived: false
  }
}

// Creates a channel and stays where it is (the caller decides where to go).
export const newChannel = (name: string): Promise<string> => call('createChannel', { name })

// A new channel opens with the window to pick who's in it.
export async function createChannel(name: string, threads?: boolean): Promise<void> {
  const id = await call('createChannel', { name, ...(threads ? { threads } : {}) })
  navigate({ kind: 'conversation', id })
  set((s) => ({ ...s, dialog: { kind: 'members', id } }))
}

// The Tuca and his DM, made if missing.
export const ensureTuca = (modelId?: string, fresh = false): Promise<{ agentId: string; conversationId: string }> => call('ensureTuca', { modelId, fresh })
// Takes back something I let the Tuca do himself: he asks again the next time.
export const removeTucaLeave = (id: string): Promise<void> => call('removeTucaLeave', { id })
// The agent a Tuca card proposed, created with a DM of its own.
export const createFromDraft = (messageId: string): Promise<{ agentId: string; conversationId: string }> => call('createFromDraft', { messageId })
// The builder screen, in place of the app; closing it comes back here.
export const openTuca = (): void => navigate({ kind: 'tuca', from: state.view?.kind === 'tuca' ? state.view.from : (state.view ?? undefined) })
// The same screen, opened to make an agent (the + by Agentes): the proposal sits beside the chat from the start.
export const makeWithTuca = (): void => navigate({ kind: 'tuca', making: true, from: state.view?.kind === 'tuca' ? state.view.from : (state.view ?? undefined) })
// The same screen, opened straight on the templates form (the + by Agentes): the Tuca is one link away from it.
export const makeAgent = (): void => navigate({ kind: 'tuca', making: true, byHand: true, from: state.view?.kind === 'tuca' ? state.view.from : (state.view ?? undefined) })
// One card of a reply (index: which), or every one still open (draft: its new-agent card too).
export const applyProposal = (messageId: string, index = 0, instructions?: string): Promise<{ id: string }> => call('applyProposal', { messageId, index, ...(instructions !== undefined ? { instructions } : {}) })
export const dismissProposal = (messageId: string, index = 0): void => void call('dismissProposal', { messageId, index }).catch(() => {})
export const applyProposals = (messageId: string, draft: boolean): Promise<ProposalsResult> => call('applyProposals', { messageId, draft })
export const dismissProposals = (messageId: string, draft: boolean): void => void call('dismissProposals', { messageId, draft }).catch(() => {})
export const undoProposal = (messageId: string, index?: number, draft?: boolean): Promise<void> => call('undoProposal', { messageId, ...(index !== undefined ? { index } : {}), ...(draft ? { draft } : {}) })
export const undoProposals = (messageId: string): Promise<ProposalsResult> => call('undoProposals', { messageId })
export const settleDraft = (messageId: string, agentId?: string): void => void fire(L('ui.store.iCouldntSaveTheCard'), 'settleDraft', { messageId, agentId })

export async function openDm(agentId: string): Promise<void> {
  const id = await call('openDm', { agentId })
  navigate({ kind: 'conversation', id })
}

// A click on a colleague in the Leve: their conversation, not their page. Says so when it can't open.
export const chatWith = (agentId: string): void =>
  void openDm(agentId).catch((e: unknown) => toast(`${L('ui.store.iCouldntOpenTheConversation')} ${e instanceof Error ? e.message : ''}`.trim()))

// Asks an agent something from somewhere else (the organogram): it goes to its DM, and I stay where I am.
export async function askAgent(agentId: string, text: string, images: ImageUpload[] = [], files: FileUpload[] = []): Promise<string> {
  const id = await call('openDm', { agentId })
  if (!(await sendMessage(id, text, images, undefined, files))) throw new Error(L('ui.store.iCouldntSendTheMessage'))
  return id
}

export function setGrant(agentId: string, connectorId: string, level: GrantLevel): void {
  const agent = agentById(state, agentId)
  if (agent) patchAgent(agentId, { grants: { ...agent.grants, [connectorId]: level } })
}

export const updateTool = (connectorId: string, name: string, patch: Partial<Pick<ConnectorTool, 'cls' | 'enabled' | 'highRisk'>>): void =>
  void fire(L('ui.store.iCouldntSaveTheTool'), 'updateTool', { connectorId, name, patch })

export const updateTools = (connectorId: string, names: string[], patch: Partial<Pick<ConnectorTool, 'enabled' | 'highRisk'>>): void =>
  void fire(L('ui.store.iCouldntSaveTheTool'), 'updateTools', { connectorId, names, patch })

export const addConnector = (input: ConnectorInput): Promise<string> => call('addConnector', { input })
// On Composio: each app's sign-in link (Gmail, the calendar…), or that it's linked already.
export const linkApps = (id: string, apps: string[]): Promise<{ app: string; url?: string; linked?: boolean }[]> => call('linkApps', { id, apps })
// A computer lent to this server: exactly these agents use it (its person decides, even without being an admin).
export const shareComputer = (connectorId: string, agentIds: string[]): void =>
  void fire(L('ui.store.iCouldntChangeWhoUsesThe'), 'shareComputer', { connectorId, agentIds })
export const removeConnector = (id: string): void => void fire(L('ui.store.iCouldntRemoveTheConnector'), 'removeConnector', { id })
export const reconnectConnector = (id: string): void => void fire(L('ui.store.iCouldntReconnect'), 'reconnectConnector', { id })
export const setConnectorToken = (id: string, token: string): Promise<void> => call('setConnectorToken', { id, token })
export const setConnectorIcon = (id: string, icon: string): Promise<void> => call('setConnectorIcon', { id, icon })
export const updateConnector = (id: string, patch: ConnectorPatch): Promise<void> => call('updateConnector', { id, patch })
export const setConnectorTimeout = (id: string, timeoutSeconds: number | null): Promise<void> => call('setConnectorTimeout', { id, timeoutSeconds })
export const ownApp = (provider: AppProvider): Promise<{ clientId?: string; redirectUrl: string }> => call('ownApp', { provider })
export const setOwnApp = (provider: AppProvider, clientId: string, clientSecret: string): Promise<void> => call('setOwnApp', { provider, clientId, clientSecret })
// On a server the authorization page comes back to be opened here, then pasted back.
export const authorizeConnector = (id: string): void =>
  void call('authorizeConnector', { id }).then(
    (r) => r.url && openDialog({ kind: 'oauth', id, url: r.url }),
    (e: unknown) => state.coreDown || toast(`${L('ui.store.iCouldntOpenTheAuthorization')} ${e instanceof Error ? e.message : ''}`.trim())
  )
export const finishConnectorAuth = (url: string): Promise<boolean> => call('finishConnectorAuth', { url })
// Whose a connector's account is: the team's, or each person's (an admin's choice; the core says why it can't be).
export const setConnectorScope = (id: string, scope: ConnectorScope): Promise<void> => call('setConnectorScope', { id, scope })
// My own account on a connector that is each person's. On a server its sign-in page comes back to be opened
// here and pasted back, as the team's does. `approval`: the card the agent asked for it with.
export const connectMyAccount = (id: string, approval?: string): Promise<void> =>
  call('connectMyAccount', { id, ...(approval ? { approval } : {}) }).then((r) => {
    if (r.url) openDialog({ kind: 'oauth', id, url: r.url })
  })
export const setMyConnectorToken = (id: string, token: string, approval?: string): Promise<void> => call('setMyConnectorToken', { id, token, ...(approval ? { approval } : {}) })
// Signing in to GitHub by code (GitHubSignIn): start, check until allowed, then fill a connector with it.
export const githubSignInStart = (): Promise<{ attempt: string; userCode: string; verificationUri: string; expiresIn: number; interval: number }> => call('githubSignInStart')
export const githubSignInCheck = (attempt: string): Promise<{ done: true } | { wait: number }> => call('githubSignInCheck', { attempt })
export const addGitHubConnector = (attempt: string): Promise<{ id: string; installed: boolean }> => call('addGitHubConnector', { attempt })
export const setConnectorGitHub = (id: string, attempt: string): Promise<{ installed: boolean }> => call('setConnectorGitHub', { id, attempt })
export const setMyConnectorGitHub = (id: string, attempt: string, approval?: string): Promise<{ installed: boolean }> => call('setMyConnectorGitHub', { id, attempt, ...(approval ? { approval } : {}) })
export const disconnectMyAccount = (id: string): Promise<void> => call('disconnectMyAccount', { id })
// A connector each person connects for themselves, and whether the reader's own account on it is connected.
// A server that runs here (stdio) only starts when the account is used: at rest it is connected all the same.
export const isPersonal = (c: Pick<Connector, 'scope'>): boolean => c.scope === 'person'
// Whose each connector's account is only shows with several people here (or once one is each person's already):
// alone, on a desktop or on a server, every connector is the team's and nothing on screen says so.
export const sharesConnectors = (s: Pick<State, 'people' | 'connectors'>): boolean => s.people.length > 1 || s.connectors.some(isPersonal)
export const myAccountOn = (c: Pick<Connector, 'mine' | 'kind'>): boolean => !!c.mine && (c.mine.status === 'connected' || (c.kind === 'stdio' && c.mine.status === 'disconnected'))
export const harnessMcps = (): Promise<HarnessMcp[]> => call('harnessMcps')
export const importHarnessMcp = (key: string): Promise<string> => call('importHarnessMcp', { key })

export const renameChannel = (id: string, name: string, label?: string): Promise<void> => call('renameChannel', { id, name, ...(label !== undefined ? { label } : {}) })
// A group, as Leve makes one: its name as typed, what it is about, who reads it (none: everyone) and its agents.
export const createGroup = (p: { label: string; topic?: string; people?: string[]; agentIds?: string[] }): Promise<string> => call('createChannel', { name: '', ...p })
export const setChannelPeople = (id: string, people: string[] | null): Promise<void> => call('setChannelPeople', { id, people })
export const leaveChannel = (id: string, to?: string): Promise<void> => call('leaveChannel', { id, ...(to ? { to } : {}) })
export const passChannel = (id: string, to: string): Promise<void> => call('passChannel', { id, to })
export const restoreChannel = (id: string): Promise<void> => call('restoreChannel', { id })
// My conversation with a person, opened.
export async function openPair(personId: string): Promise<void> {
  const id = await call('openPair', { personId })
  navigate({ kind: 'conversation', id })
}
export const archiveAgent = (id: string, archived: boolean): Promise<void> => call('archiveAgent', { id, archived })
export const deleteAgent = (id: string): Promise<void> => call('deleteAgent', { id })
export const setTopic = (id: string, topic: string): Promise<void> => call('setTopic', { id, topic })
// Where a conversation's answers go: each in the thread of what it answers, or in the conversation.
export const setThreads = (conversationId: string, on: boolean): Promise<void> => call('setThreads', { conversationId, on })
export const setChannelMembers = (id: string, agentIds: string[]): Promise<void> => call('setChannelMembers', { id, agentIds })
export const deleteConversation = (id: string): Promise<void> => call('deleteConversation', { id })
// A conversation just left (or set aside) may still be on screen for a moment: nothing to mark then.
export const markRead = (id: string): void => { void call('markRead', { conversationId: id }).catch(() => undefined) }

// A message sent outside threads, in a conversation that answers in them: its thread opens when it
// comes back from the core (a while at most, so one that never does doesn't open a later one).
let openNext: { conversationId: string; until: number } | null = null
// `threadId`: a reply in the thread that message started. `mode` 'steer': from a running reply's own pill, for it (`steerTo`).
export const sendMessage = async (conversationId: string, text: string, images: ImageUpload[] = [], threadId?: string, files: FileUpload[] = [], mode?: 'steer', steerTo?: string): Promise<boolean> => {
  if (!(text.trim() || images.length || files.length)) return false
  const threads = !threadId && state.conversations.find((c) => c.id === conversationId)?.threads
  openNext = threads ? { conversationId, until: Date.now() + 15_000 } : null
  const opening = openNext
  try {
    await call('sendMessage', { conversationId, text, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...(threadId ? { threadId } : {}), ...(mode ? { mode } : {}), ...(steerTo ? { steerTo } : {}) })
    return true
  } catch (e) {
    if (openNext === opening) openNext = null
    if (!state.coreDown) toast(`${L('ui.store.iCouldntSendTheMessage')} ${e instanceof Error ? e.message : L('ui.store.tryAgain')}`)
    return false
  }
}

export const answerDecision = (messageId: string, index: number, answer: Answer | null): void =>
  void fire(L('ui.store.iCouldntSaveTheAnswer'), 'answerDecision', { messageId, index, answer })
export const cancelQuestion = (messageId: string): Promise<void> => fire(L('ui.store.iCouldntCancelTheQuestion'), 'cancelQuestion', { messageId })
export const muteReach = (messageId: string, on: boolean): void => void fire(L('ui.reach.iCouldntSaveThat'), 'muteReach', { messageId, on })
export const submitDecisions = (messageId: string): Promise<void> => fire(L('ui.store.iCouldntSendTheAnswers'), 'submitDecisions', { messageId })

// The person is writing: the core gets what will answer ready. Once in a while per place, and
// nobody needs to hear if it didn't work. `opened`: they only opened it (nothing starts for that,
// unless a click on its last card would call the agent).
const typed = new Map<string, number>()
export const typing = (conversationId: string, threadId?: string, opened = false): void => {
  const where = `${conversationId}:${threadId ?? ''}:${opened ? 'o' : 't'}`
  if (Date.now() - (typed.get(where) ?? 0) < 20_000) return
  typed.set(where, Date.now())
  void call('typing', { conversationId, ...(threadId ? { threadId } : {}), ...(opened ? { opened } : {}) }).catch(() => {})
}

export const stopRun = (messageId: string): void => void fire(L('ui.store.iCouldntStopTheReply'), 'stopRun', { messageId })
export const stopBackground = (messageId: string, id: string): void => void fire(L('ui.store.iCouldntStopTheReply'), 'stopBackground', { messageId, id })
// A message of mine sent again with other words, or shown in another of its versions; one gone for good, with its
// thread (src/shared/message-rights.ts says who may).
export const editMessage = (messageId: string, text: string): Promise<void> => call('editMessage', { messageId, text })
export const showVersion = (messageId: string, n: number): Promise<void> => fire(L('ui.store.iCouldntSwitchVersions'), 'showVersion', { messageId, n })
export const deleteMessage = (messageId: string): Promise<void> => fire(L('ui.store.iCouldntDeleteTheMessage'), 'deleteMessage', { messageId })
// A thread set aside: one line in the conversation, until something new is said in it. Its panel closes, and a
// click on the notice brings it back.
export const archiveThread = async (rootId: string, archived: boolean): Promise<void> => {
  try {
    await call('archiveThread', { rootId, archived })
  } catch (e) {
    return toast(`${L('ui.store.iCouldntArchiveTheThread')} ${e instanceof Error && e.message ? e.message : L('ui.store.tryAgain')}`)
  }
  if (!archived) return
  if (state.panel?.kind === 'thread' && state.panel.id === rootId) openPanel(null)
  toast(L('ui.store.threadArchived'), { label: L('ui.store.undo'), run: () => void archiveThread(rootId, false) })
}
export const cancelRequest = (id: string): Promise<void> => fire(L('ui.delegationActions.couldNotCancel'), 'cancelRequest', { id })
export const retryRun = (messageId: string, note?: string): void =>
  void fire(L('ui.store.iCouldntTryAgain'), 'retryRun', { messageId, ...(note ? { note } : {}) })
export const continueRun = (messageId: string): void => void fire(L('ui.store.iCouldntContinueTheReply'), 'continueRun', { messageId })
// The note where a piece of work stopped on its brakes (message.stop): the work goes on from there.
export const continueJob = (messageId: string): void => void fire(L('ui.store.iCouldntContinueTheWork'), 'continueJob', { messageId })

// A mini-app's call (components/MiniApp.tsx): what the tool returned, or why not, in words.
export const miniAppCall = async (appId: string, name: string, args: Record<string, unknown>, confirmed = false): Promise<MiniAppCallResult> => {
  try {
    return await call('miniAppCall', { appId, name, args, confirmed })
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message ? e.message : L('ui.store.tryAgain') }
  }
}

// In my sidebar, or out of it.
// What a mini-app keeps of its own (core/mini-apps.ts dataMiniApp), and the pages that hear its changes.
export const miniAppData = async (appId: string, op: MiniAppDataOp): Promise<MiniAppCallResult> => {
  try {
    return await call('miniAppData', { appId, op })
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
const miniAppDataListeners = new Set<(appId: string, change: MiniAppDataChange) => void>()
export const onMiniAppData = (fn: (appId: string, change: MiniAppDataChange) => void): (() => void) => {
  miniAppDataListeners.add(fn)
  return () => void miniAppDataListeners.delete(fn)
}

export const pinMiniApp = (id: string, pinned: boolean): void => {
  const mark = (on: boolean): void => set((s) => ({ ...s, miniApps: s.miniApps.map((a) => (a.id === id ? { ...a, pinned: on } : a)) }))
  mark(pinned)
  call('pinMiniApp', { id, pinned }).catch((e: unknown) => {
    mark(!pinned)
    if (!state.coreDown) toast(`${L('ui.miniApp.couldntPin')} ${e instanceof Error && e.message ? e.message : L('ui.store.tryAgain')}`)
  })
}

// Returns whether the core acknowledged the decision: the card keeps its controls disabled until it
// hears one, and when it doesn't hear one it says so instead of pretending the call went through.
export const decideApproval = async (id: string, decision: 'approved' | 'refused', reason?: string, always?: boolean, askEach?: boolean): Promise<boolean> => {
  try {
    await call('decideApproval', { id, decision, reason, always, ...(askEach ? { askEach } : {}) })
    return true
  } catch (e) {
    if (!state.coreDown) toast(`${decision === 'approved' ? L('ui.store.iCouldntApproveIt') : L('ui.store.iCouldntRefuseIt')} ${e instanceof Error && e.message ? e.message : L('ui.store.tryAgain')}`)
    return false
  }
}

const memoryFailed = (): string => L('ui.store.iCouldntSaveTheMemory')
export const addMemory = (scope: MemoryScope, text: string): void => void fire(memoryFailed(), 'addMemory', { scope, text })
export const editMemory = (id: string, text: string): void => void fire(memoryFailed(), 'editMemory', { id, text })
export const confirmMemory = (id: string): void => void fire(memoryFailed(), 'confirmMemory', { id })
export const decideMemory = (id: string, accept: boolean): void => void fire(memoryFailed(), 'decideMemory', { id, accept })
export const forgetMemory = (id: string, reason?: string): void => void fire(L('ui.store.iCouldntForgetTheMemory'), 'forgetMemory', { id, reason })
export const purgeMemory = (id: string): void => void fire(L('ui.store.iCouldntDeleteTheMemory'), 'purgeMemory', { id })
export const editSummary = (conversationId: string, text: string): void => void fire(L('ui.store.iCouldntSaveTheSummary'), 'editSummary', { conversationId, text })
export const summarizeNow = (conversationId: string): void => void fire(L('ui.store.iCouldntSummarizeTheConversation'), 'summarizeNow', { conversationId })
export const editThreadSummary = (rootId: string, text: string): void => void fire(L('ui.store.iCouldntSaveTheSummary'), 'editThreadSummary', { rootId, text })
export const summarizeThreadNow = (rootId: string): void => void fire(L('ui.store.iCouldntSummarizeTheThread'), 'summarizeThreadNow', { rootId })

// Saves one field of a stored agent without touching the rest of its page.
export function patchAgent(agentId: string, patch: Partial<Agent>): void {
  const agent = agentById(state, agentId)
  if (!agent) return
  const channelIds = state.conversations.filter((c) => c.kind === 'channel' && c.members.includes(agentId)).map((c) => c.id)
  void fire(L('ui.store.iCouldntSaveTheAgent'), 'saveAgent', { agent: { ...agent, ...patch }, channelIds })
}

export const localPath = (messageId: string, path: string): Promise<LocalInfo | null> => call('localPath', { messageId, path })
export const revealArtifact = (id: string): void => void fire(L('ui.store.iCouldntShowTheFile'), 'revealArtifact', { id })
// A copy of what an agent sent, on this computer. In a browser (Tucano as a server) the file is on
// the server: it comes down under its own name (src/server/artifact-http.ts). On the desktop the
// app asks where to put it; that's the owner's, at the computer's own window, like revealArtifact.
export const canSaveArtifact = (s: Pick<State, 'people' | 'you'>): boolean => windowless() || amOwner(s)
export const saveLabel = (): string => (windowless() ? L('ui.store.download') : L('ui.store.save'))
export const saveArtifact = (a: Pick<Artifact, 'id' | 'name'>): void => {
  if (!windowless()) return void fire(L('ui.store.iCouldntSaveTheFile'), 'saveArtifact', { id: a.id })
  const link = document.createElement('a')
  link.href = `${artifactUrl(a)}?download=1`
  link.download = a.name
  link.click()
}
export const openLocal = (messageId: string, path: string, how: 'open' | 'reveal'): void => void call('openLocal', { messageId, path, how })
// A file, a service or a browser opened from a thread takes the thread's place beside the conversation;
// what it covered is kept, so closing it goes back there instead of closing everything.
export const openPanel = (panel: Panel | null): void =>
  set((s) => {
    const panelUnder = panel && panel.kind !== 'thread' ? (s.panel?.kind === 'thread' ? s.panel : s.panel && s.panelUnder) : null
    const here = s.view?.kind === 'conversation' ? s.view.id : ''
    return {
      ...s,
      panel,
      panelWide: panel ? s.panelWide : false,
      panelUnder,
      openThreads: withOpenThread(s.openThreads, here, threadShown(panel, panelUnder))
    }
  })
// The panel's close: back to the thread under it, if there is one.
export const closePanel = (): void => {
  const under = getState().panelUnder
  if (under) set((s) => ({ ...s, panel: under, panelUnder: null }))
  else openPanel(null)
}
// The panel over the whole page, or back beside the conversation. Closing it always brings the conversation back.
export const widenPanel = (wide: boolean): void => set((s) => ({ ...s, panelWide: wide && !!s.panel }))
export const openThread = (messageId: string, focus?: string): void => openPanel({ kind: 'thread', id: messageId, ...(focus && { focus, token: Date.now() }) })
export const openWork = (job: string, at?: WorkPlace): void => openPanel({ kind: 'work', job, ...(at ? { at } : {}), token: Date.now() })
// I've seen this thread up to now (it's open, or was just closed).
export const seeThread = (rootId: string): void =>
  set((s) => {
    const threadSeen = { ...s.threadSeen, [rootId]: Date.now() }
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(threadSeen))
    } catch {}
    return { ...s, threadSeen }
  })
// `artifact`: an image an agent sent, which can be saved from there.
export type LightboxItem = { url: string; title: string; video?: boolean; artifact?: Pick<Artifact, 'id' | 'name'> }
export const openLightbox = (items: LightboxItem[], index: number): void => set((s) => ({ ...s, lightbox: { items, index } }))
export const closeLightbox = (): void => set((s) => ({ ...s, lightbox: null }))
export const moveLightbox = (by: number): void =>
  set((s) => (s.lightbox ? { ...s, lightbox: { ...s.lightbox, index: (s.lightbox.index + by + s.lightbox.items.length) % s.lightbox.items.length } } : s))
export const openDialog = (dialog: Dialog | null): void => set((s) => ({ ...s, dialog, navOpen: dialog ? false : s.navOpen }))
// The page behind a line of Settings, under `tabs`.
export const SETTINGS_SUB = 'settings-sub'
export const setTab = (page: string, tab: string): void => set((s) => ({ ...s, tabs: { ...s.tabs, [page]: tab } }))
export const computerAction = (agentId: string, action: 'start' | 'restart' | 'erase' | 'open_folder' | 'refresh'): void =>
  void fire(L('ui.store.iCouldntActOnTheAgentsComputer'), 'computerAction', { agentId, action })
export const stopService = (agentId: string, name: string): void => void fire(L('ui.store.iCouldntStopTheService'), 'stopService', { agentId, name })
// `whose`: my own profile of the agent's browser, or the team's (browserWhose says which a view is). Left out: the team's.
export const browserAction = (agentId: string, action: 'show' | 'hide' | 'clear', whose: 'mine' | 'team' = 'team'): void =>
  void fire(L('ui.store.iCouldntActOnTheAgentsBrowser'), 'browserAction', { agentId, action, whose })
// Where the agents' browsers are signed in, as I may read it; and signing out: one site, one agent's profile, or all of mine.
export const browserSessions = (): Promise<BrowserSessions> => call('browserSessions')
export const browserSignOut = (p: { agentId?: string; site?: string; team?: boolean } = {}): Promise<void> => call('browserSignOut', p)
// The Cofre (src/core/vault.ts): keys by name, never their values.
export const vaultKeys = (): Promise<VaultKey[]> => call('vaultKeys')
export const vaultUses = (): Promise<VaultUse[]> => call('vaultUses')
export const saveVaultKey = (key: VaultKeyInput): Promise<VaultKey> => call('saveVaultKey', { key })
export const removeVaultKey = (id: string): Promise<void> => call('removeVaultKey', { id })
export const setVaultKeyAgent = (id: string, agentId: string, on: boolean): Promise<VaultKey> => call('setVaultKeyAgent', { id, agentId, on })
export const importVaultKeys = (lines: EnvPair[], replace: string[], mine?: boolean): Promise<{ saved: number }> => call('importVaultKeys', { lines, replace, ...(mine ? { mine } : {}) })
// Its site logins: sites and usernames, never a password.
export const vaultLogins = (): Promise<VaultLogin[]> => call('vaultLogins')
export const saveVaultLogin = (login: VaultLoginInput): Promise<VaultLogin> => call('saveVaultLogin', { login })
export const removeVaultLogin = (id: string): Promise<void> => call('removeVaultLogin', { id })
export const setVaultLoginAgent = (id: string, agentId: string, on: boolean): Promise<VaultLogin> => call('setVaultLoginAgent', { id, agentId, on })
// request_key's card in the chat: the key or the login pasted, or one in the Cofre given to the agent.
export const answerKeyRequest = (answer: KeyRequestAnswer): Promise<void> => call('answerKeyRequest', { answer })
// Tucano as a server: the page is in a browser and the agent's has no window, so I
// drive it from its picture in the panel.
export const accountEnabled = (): boolean => windowless() && (window as { __TUCANO_ACCOUNT__?: boolean }).__TUCANO_ACCOUNT__ !== false
export const windowless = (): boolean => typeof window !== 'undefined' && !!(window as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__ // no window: a page rendered to text (tests)
// A page an agent serves, as this browser reaches it: on a server, at the server's
// address (it passes running services through on a private network).
// A page an agent serves on the server's loopback, from here. Behind https it has an address of its
// own, reached through this server (src/server/preview.ts); on a private address, the same port there.
export const reachable = (url: string): string => {
  if (!windowless()) return url
  const m = /^http:\/\/127\.0\.0\.1:(\d+)(.*)$/.exec(url)
  if (!m) return url
  return location.protocol === 'https:' ? `${location.origin}/preview/${m[1]}${m[2] || '/'}` : `http://${location.hostname}:${m[1]}${m[2]}`
}
export const browserInput = (agentId: string, input: BrowserInput, whose: 'mine' | 'team' = 'team'): void => void call('browserInput', { agentId, input, whose }).catch(() => {})
// In a browser (Tucano as a server) the page opens it itself: the server has no screen.
export const openExternal = (url: string): void =>
  (window as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__ ? void window.open(url, '_blank', 'noopener') : void fire(L('ui.store.iCouldntOpenTheLink'), 'openExternal', { url })

export const saveRoutine = (routine: RoutineInput): Promise<Routine> => call('saveRoutine', { routine })
export const setBrowserProxy = (p: { address?: string | null; when?: 'blocked' | 'always' }): Promise<{ ip?: string; country?: string }> => call('setBrowserProxy', p)
export const setJevKey = (key: string | null): Promise<void> => call('setJevKey', { key })
// An address in OpenAI's format the agents run on with no harness: tried (what it lists), then saved.
export const probeEndpoint = (baseUrl: string, key?: string): Promise<{ models: string[]; error?: string }> => call('probeEndpoint', { baseUrl, ...(key ? { key } : {}) })
export const setEndpoint = (baseUrl: string, models: string[], key?: string | null): Promise<void> => call('setEndpoint', { baseUrl, models, ...(key !== undefined ? { key } : {}) })
export const setClassifierKey = (id: string, key: string | null): Promise<void> => call('setClassifierKey', { id, key })
export const engineModels = (engine: EngineId): Promise<{ models: string[]; labels?: Record<string, { label: string; hint?: string }>; error?: string }> => call('engineModels', { engine })
export const testEngine = (model: string): Promise<{ ok: boolean; message: string; seconds?: number }> => call('testEngine', { model })
export const saveSkill = (skill: SkillInput): Promise<Skill> => call('saveSkill', { skill })
export const localSkills = (): Promise<LocalSkill[]> => call('localSkills')
export const importSkill = (name: string, data: string): Promise<Skill> => call('importSkill', { name, data })
// Several at once, for the same agents: what couldn't come says why.
export const linkSkills = (sources: string[], agents: string[]): Promise<{ linked: number; failed: { source: string; error: string }[] }> => call('linkSkills', { sources, agents })
export const linkSkill = (source: string, agents: string[] = []): Promise<Skill> => call('linkSkill', { source, agents })
export const decideSkill = (id: string, approve: boolean): void =>
  void fire(approve ? L('ui.store.iCouldntApproveTheSkill') : L('ui.store.iCouldntRefuseTheSkill'), 'decideSkill', { id, approve })
export const restoreSkill = (skillId: string, versionId: number): void => void fire(L('ui.store.iCouldntRestoreTheVersion'), 'restoreSkill', { skillId, versionId })
export const archiveSkill = (id: string, archived: boolean): void =>
  void fire(archived ? L('ui.store.iCouldntArchiveTheSkill') : L('ui.store.iCouldntBringTheSkillBack'), 'archiveSkill', { id, archived })
export function selectSkills(ids: ReadonlySet<string>): void {
  if (!amAdmin(state) || state.skillArchive) return
  const selectedSkills = new Set(state.skills.filter((k) => k.state === 'active' && ids.has(k.id)).map((k) => k.id))
  set((s) => ({ ...s, selectedSkills }))
}

// The dialog and the batch outlive SkillsPage. A replacement snapshot, on
// the other hand, must never inherit a previous viewer's work or results.
export async function archiveSkills(confirm: (count: number) => Promise<boolean>): Promise<void> {
  const ids = state.selectedSkills
  if (!amAdmin(state) || !ids.size || state.skillArchive) return
  const current = (): boolean => state.skillArchive?.ids === ids
  set((s) => ({ ...s, skillArchive: { ids, phase: 'confirming' } }))
  try {
    if (!await confirm(ids.size) || !current() || !amAdmin(state)) return
    set((s) => ({ ...s, skillArchive: { ids, phase: 'archiving' } }))
    const result = await archiveSelectedSkills(
      ids,
      () => current() && amAdmin(state) ? state : { skills: [], selectedSkills: new Set<string>() },
      (id) => callWithTimeout(15_000, 'archiveSkill', { id, archived: true })
    )
    if (!current() || !amAdmin(state)) return
    set((s) => ({ ...s, selectedSkills: result.failed }))
    toast(L('ui.skills.archiveResult', {
      archived: result.archived, failed: result.failed.size, skipped: result.skipped, unconfirmed: result.unconfirmed
    }).trim())
  } finally {
    if (current()) set((s) => ({ ...s, skillArchive: null }))
  }
}
export const removeSkill = (id: string): void => void fire(L('ui.store.iCouldntRemoveTheSkill'), 'removeSkill', { id })
export const skillVersions = (skillId: string): Promise<SkillVersion[]> => call('skillVersions', { skillId })
export const checkTrigger = (trigger: Trigger): Promise<string> => call('checkTrigger', { trigger })
export const setTelegramToken = (token: string | null): Promise<void> => call('setTelegramToken', { token })
export const unpairTelegram = (): void => void fire(L('ui.store.iCouldntDisconnectTelegram'), 'unpairTelegram')
export const exportTeam = (): Promise<string> => call('exportTeam')
export const importTeam = (text: string): Promise<string> => call('importTeam', { text })
// What a store item would become here, as the core works it out: its review shows that, and nothing is made.
export const reviewFromStore = (item: string): Promise<StoreReview> => call('reviewFromStore', { item, version: storeItem(item)?.version ?? 0 })
// A store item, made here after its review (handles: a team's, the agents to bring; routinesOn: its switch).
export const addFromStore = (item: string, handles?: string[], routinesOn = false): Promise<StoreAdded> => call('addFromStore', { item, version: storeItem(item)?.version ?? 0, ...(handles ? { handles } : {}), ...(routinesOn ? { routinesOn } : {}) })
export const exportBackup = (): Promise<{ path: string } & BackupSummary> => call('exportBackup')
export const restoreCheck = (path: string): Promise<RestorePreview> => call('restoreCheck', { path })
export const restoreApply = (restoreId: string): Promise<void> => call('restoreApply', { restoreId })
export const restoreCancel = (restoreId: string): Promise<void> => call('restoreCancel', { restoreId })
export const restoreInfo = (): Promise<{ at: number; routines: number } | null> => call('restoreInfo')
export const importAgents = (p: { path?: string; data?: string }): Promise<string> => call('importAgents', p)
export const hermesPreview = (path?: string): Promise<HermesPreview> => call('hermesPreview', { path })
export const importHermes = (path: string, profiles: string[]): Promise<string> => call('importHermes', { path, profiles })
export const backupNow = (): Promise<string> => call('backupNow')
export const openBackups = (): void => void fire(L('ui.store.iCouldntOpenTheBackupsFolder'), 'openBackups')
export const loadReport = (week?: number): Promise<Report> => call('report', { week })
export const loadUsage = (): Promise<UsageReport> => call('usage')
export const loadExecutions = (q: ExecutionQuery): Promise<ExecutionPage> => call('executions', q)
export const loadExecutionSteps = (messageId: string): Promise<ExecutionStep[]> => call('executionSteps', { messageId })
// Settings › Connections › Traces (admins).
export const loadTraces = (): Promise<TracesView> => call('traces')
export const saveTraces = (p: { on: boolean; endpoint: string; text?: boolean; headers?: string | null }): Promise<TracesView> => call('setTraces', p)
export const testTraces = (p: { endpoint: string; headers?: string }): Promise<TracesTest> => call('testTraces', p)
export const removeRoutine = (id: string): void => void fire(L('ui.store.iCouldntRemoveTheRoutine'), 'removeRoutine', { id })
// People: who I am, who comes in (admins), who covers for me.
export const setMyName = (name: string, about?: string): Promise<void> => call('setMyName', { name, ...(about !== undefined ? { about } : {}) })
// My own picture, beside my name wherever I show; none takes it off (the initials come back).
export const setMyPicture = (picture?: string): Promise<void> => call('setMyPicture', picture ? { picture } : {})
export const doneNaming = (): void => set((s) => ({ ...s, needsName: false }))
export const setDelegation = (to: string | null, until?: number): Promise<void> => call('setDelegation', { to, ...(until ? { until } : {}) })
// An invite: its role, what the person does, their name (the invite's page fills it in), whom it brings back,
// and what they will see. The link carries the code; the engine keeps only what proves it.
export const createInvite = (p: { role: 'admin' | 'member'; about?: string; name?: string; email?: string; restore?: string; access?: PersonAccess }): Promise<{ code: string; expiresAt: number }> =>
  call('createInvite', { role: p.role, ...(p.email ? { email: p.email } : {}), about: p.about ?? '', ...(p.name?.trim() ? { name: p.name.trim() } : {}), ...(p.restore ? { restore: p.restore } : {}), ...(p.access ? { access: p.access } : {}) })
export const setPersonAccess = (id: string, access: PersonAccess): Promise<void> => call('setPersonAccess', { id, access })
export const stepOutput = (messageId: string, stepId: string): Promise<{ text: string }> => call('stepOutput', { messageId, stepId })
export const setPersonEmail = (id: string, email: string): Promise<void> => call('setPersonEmail', { id, email })
export const answerMyEmail = (mine: boolean): Promise<void> => call('answerMyEmail', { mine })
export const revokeInvite = (id: string): Promise<void> => call('revokeInvite', { id })
// Another link for an invite not used yet: the old one stops working. Its id changes (the new code's).
export const renewInvite = (id: string): Promise<{ id: string; code: string; expiresAt: number }> => call('renewInvite', { id })
export const listInvites = (): Promise<Invite[]> => call('listInvites')
// "<Nome> entrou no time" dismissed (inbox.joined).
export const joinedNoticeSeen = (personId: string): Promise<void> => call('joinedNoticeSeen', { personId })
// Who may invite here: an admin, on a server (a desktop alone has no one to invite in).
export const canInvite = (s: Pick<State, 'people' | 'you'>): boolean => windowless() && amAdmin(s)
// The invites, for an admin, read again whenever one is made, taken back, renewed or used ('invites'
// events). Null until read; always empty for anyone else, and while `on` is false (nothing asked).
export function useInvites(on = true): Invite[] | null {
  const admin = useStore(amAdmin) && on
  const rev = useStore((s) => s.invitesRev)
  const [invites, setInvites] = useState<Invite[] | null>(null)
  useEffect(() => {
    if (!admin) return void setInvites([])
    let live = true
    void listInvites().then(
      (list) => live && setInvites(list),
      () => live && setInvites([])
    )
    return () => {
      live = false
    }
  }, [admin, rev])
  return invites
}
// The invites still waiting for someone: not used, not past their week; the oldest first.
export const pendingInvites = (list: Invite[] | null, now = Date.now()): Invite[] => (list ?? []).filter((i) => !i.usedAt && i.expiresAt > now).sort((a, b) => a.createdAt - b.createdAt)
// Whom an invite is for, in a word: the name written on it, else what they do.
export const inviteFor = (i: Pick<Invite, 'name' | 'about'>): string => i.name?.trim() || i.about.trim()
export const removedPeople = (): Promise<(Person & { removedAt: number })[]> => call('removedPeople')
export const removePerson = (id: string): Promise<void> => call('removePerson', { id })
export const myDevices = (): Promise<Device[]> => call('myDevices')
export const removeDevice = (id: string): Promise<void> => call('removeDevice', { id })
// Harnesses over MCP (Configurações › Harnesses).
export const harnessKeys = (): Promise<HarnessKey[]> => call('harnessKeys')
export const createHarnessKey = (name: string, level: HarnessLevel): Promise<{ key: string; harness: HarnessKey }> => call('createHarnessKey', { name, level })
export const removeHarnessKey = (id: string): Promise<void> => call('removeHarnessKey', { id })
export const mcpInfo = (): Promise<McpInfo> => call('mcpInfo')
export const connectHarness = (harness: Connectable, replace?: boolean): Promise<HarnessConnect> => call('connectHarness', { harness, ...(replace ? { replace } : {}) })
export const harnessNoticeSeen = (): Promise<void> => call('harnessNoticeSeen')
export const setRole = (id: string, role: 'admin' | 'member'): Promise<void> => call('setRole', { id, role })
export const purgePerson = (id: string): Promise<void> => call('purgePerson', { id })
export const loadActivity = (f: { personId?: string; kind?: string; before?: number }): Promise<ActivityEntry[]> => call('activity', f)
export const answerQuestion = (id: string, text: string): Promise<void> => call('answerQuestion', { id, text })
export const confirmQuestion = (id: string, ok: boolean): void => void fire(L('ui.store.iCouldntAnswer'), 'confirmQuestion', { id, ok })
export const watchRoutine = (id: string, on: boolean): void => void fire(L('ui.store.iCouldntChangeTheNotice'), 'watchRoutine', { id, on })
// The link an invite's code makes: this page's address (a server's) with ?invite=.
export const inviteLink = (code: string): string => `${window.location.origin}/?invite=${encodeURIComponent(code)}`
export const runRoutine = (id: string): void => void fire(L('ui.store.iCouldntRunTheRoutine'), 'runRoutine', { id })
// "Receber de fora" on a routine started by a call: its address on the internet (src/core/hooks-outside.ts).
export const routineOutside = (id: string, on: boolean, service?: HookService): Promise<RoutineRow> => call('routineOutside', { id, on, ...(service ? { service } : {}) })
export const routineNewAddress = (id: string): Promise<RoutineRow> => call('routineNewAddress', { id })
export const routineHookSecret = (id: string, check: HookCheck | null, secret?: string): Promise<{ secret?: string; routine: RoutineRow }> => call('routineHookSecret', { id, check, ...(secret ? { secret } : {}) })
export const routineCalls = (id: string): Promise<RoutineCalls> => call('routineCalls', { id })
// A @handle from a name: "Lúcia M." → "luciam".
export const slug = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32)

// The id of the DM with an agent, created if it doesn't exist yet, without opening it.
export const dmWith = (agentId: string): Promise<string> => call('openDm', { agentId })

// Opens the Mac's folder picker; resolves with why it couldn't be lent, if so.
export async function lendFolder(agentId: string): Promise<string | null> {
  const path = await window.tucano.pickFolder()
  if (!path) return null
  try {
    await call('lendFolder', { agentId, path })
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

export const folderAction = (agentId: string, name: string, action: 'read_only' | 'read_write' | 'return'): void =>
  void fire(L('ui.store.iCouldntChangeTheFolders'), 'folderAction', { agentId, name, action })
