// The second click of a double click. It lands on whatever took the place of what the first one pressed: the button that
// answers "are you sure?", or the next item of a list whose first one was just answered and left. It answers nothing there;
// a click of its own does, and so do Enter and Space, which give no count. The real store and screens, with the core
// replaced where the window calls it.
import { setImmediate as settled } from 'node:timers/promises'
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Doc, InboxDoc, InboxDocDate } from '../src/shared/docs'
import { L, setLang } from '../src/shared/lang'
import type { Decision } from '../src/shared/questions'
import type { CoreEvent, Snapshot } from '../src/shared/rpc'
import {
  ACCESS_REQUEST,
  CONNECT_ACCOUNT,
  personScope,
  type Agent,
  type Approval,
  type Inbox,
  type InboxProposal,
  type Invite,
  type Memory,
  type Message,
  type Person,
  type Routine,
  type Skill,
  type Task,
  type WikiChange,
  type WikiSource
} from '../src/shared/types'
import type { StorePublication } from '../src/shared/store-data'
import { COFRE, type VaultLogin } from '../src/shared/vault'

const noop = (): void => {}
const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(window, { tucano: { onNavigate: noop, viewing: noop } })
Object.assign(window.HTMLElement.prototype, { animate: noop, getBoundingClientRect: () => ({ height: 0, left: 0, top: 0, width: 0 }) })
Object.assign(globalThis, {
  window,
  document,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class {
    observe = noop
    unobserve = noop
    disconnect = noop
  },
  addEventListener: noop,
  removeEventListener: noop,
  getComputedStyle: () => ({ transform: 'none' }),
  localStorage: { getItem: () => null, removeItem: noop, setItem: noop },
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  requestAnimationFrame: (paint: (at: number) => void) => setTimeout(paint, 0, 0),
  cancelAnimationFrame: clearTimeout
})
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => noop }) }))

const FAR = Number.MAX_SAFE_INTEGER
const LIA: Agent = {
  archived: false,
  color: 'sky',
  computer: false,
  effort: 'low',
  grants: {},
  handle: 'lia',
  id: 'lia',
  instructions: '',
  limit: 0,
  memory: 'auto',
  modelId: 'sonnet',
  name: 'Lia',
  role: '',
  used: 0
}
// The first of each list is the newest, as Início orders them.
const IDS = ['one', 'two'] as const
const age = (id: string): number => (id === 'one' ? 2 : 1)

const approval = (id: string, more: Partial<Approval> = {}): Approval => ({
  agentId: 'lia',
  args: {},
  connectorId: 'tracker',
  connectorName: 'Tracker',
  conversationId: 'dm',
  createdAt: age(id),
  expiresAt: FAR,
  hash: id,
  highRisk: false,
  id,
  messageId: `m-${id}`,
  state: 'pending',
  tool: 'zzz',
  why: `Because of ${id}.`,
  ...more
})
const memory = (id: string, more: Partial<Memory> = {}): Memory => ({
  agentId: 'lia',
  confirmedAt: age(id),
  createdAt: age(id),
  id,
  messageIds: [],
  origin: 'agent',
  scope: personScope('ana'),
  state: 'pending',
  text: `About ${id}`,
  ...more
})
const skill = (id: string): Skill => ({
  agents: [],
  body: 'Do it.',
  createdAt: age(id),
  description: `When ${id}.`,
  id,
  name: id,
  proposedBy: 'lia',
  state: 'pending',
  updatedAt: age(id)
})
const doc = (id: string): Doc => ({
  catalogedAt: null,
  createdAt: age(id),
  createdBy: 'agent:lia',
  filing: null,
  folderId: 'f',
  hash: id,
  id,
  kind: 'pdf',
  name: `${id}.pdf`,
  officialVersion: null,
  origin: {},
  routineId: null,
  size: 1,
  status: 'review',
  statusAt: null,
  statusBy: null,
  statusNote: '',
  summary: '',
  trashedAt: null,
  updatedAt: age(id),
  updatedBy: 'agent:lia',
  version: 1
})
const file = (id: string): InboxDoc => ({ doc: doc(id), folderPath: ['F'] })
const date = (id: string): InboxDocDate => ({
  date: { date: '2030-01-01', docId: `d-${id}`, id, routineId: null, state: 'open', what: 'Renewal' },
  daysLeft: 9,
  doc: doc(`d-${id}`),
  folderPath: []
})
const question = (id: string, more: Partial<Inbox['questions'][number]> = {}): Inbox['questions'][number] => ({
  agentId: 'lia',
  askedTo: 'bia',
  confirm: 'pending',
  conversationId: 'dm',
  createdAt: age(id),
  deadlineAt: FAR,
  id,
  requestedBy: 'ana',
  state: 'open',
  text: 'Which day?',
  ...more
})
const DECISIONS = [{ kind: 'single' as const, options: [{ label: 'Monday' }, { label: 'Friday' }], question: 'Which day?' }]
const RECOMMENDED = { kind: 'single' as const, options: [{ label: 'Monday', recommended: true as const }, { label: 'Friday' }], question: 'Which day?' }
const proposal = (id: string): InboxProposal => ({ agentId: 'lia', at: age(id), by: 'bia', id, proposal: { kind: 'channel', members: [], name: `room-${id}` } })
const change = (id: string, state: WikiChange['state'] = 'pending'): WikiChange => ({
  at: age(id),
  by: 'auto',
  id,
  ops: [{ op: 'create', page: id, text: 'Text' }],
  state
})
const task = (id: string, position: number): Task => ({ agentId: 'lia', createdAt: 1, id, owner: 'ana', position, title: `Do ${id}` })
// A request on the board, and its reply that waits for the person.
const asked = (id: string, at: number, run: Partial<Message['run']>): Message[] => [
  { at, author: { id: 'ana', kind: 'person' }, conversationId: 'dm', id: `q-${id}`, text: `Do ${id}` },
  { at: at + 1, author: { id: 'lia', kind: 'agent' }, conversationId: 'dm', id, run: { replyTo: `q-${id}`, status: 'done', steps: [], ...run }, text: '' }
]

// What the questions are about.
const INVITE: Invite = { id: 'invite', name: 'Caio', about: '', role: 'member', createdBy: 'ana', createdAt: 1, expiresAt: FAR }
const LOGIN: VaultLogin = { id: 'login', origin: 'https://one.example', username: 'ana', agents: [], createdAt: 1, updatedAt: 1 }
const ROUTINE: Routine = {
  id: 'news',
  name: 'News',
  agentId: 'lia',
  conversationId: 'dm',
  prompt: 'Tell me the news.',
  schedule: { days: [1], time: '10:00' },
  enabled: true,
  createdAt: 1
}
const CALLED: Routine = {
  ...ROUTINE,
  id: 'called',
  trigger: { kind: 'webhook', token: 'test', outside: { id: 'address', url: 'https://one.example/hook/address', via: 'server', check: 'github' } }
}

const PUBLISHED: StorePublication = {
  slug: 'pack',
  kind: 'agent',
  installs: 0,
  removed_at: null,
  approved_version: null,
  versions: [{ id: 'v1', title: 'Pack', version: 1, status: 'approved', note: null }]
}
const PROPOSED: Message = {
  id: 'made',
  conversationId: 'dm',
  author: { kind: 'agent', id: 'lia' },
  at: 1,
  text: '',
  run: { status: 'done', steps: [], proposals: ['one', 'two'].map((name) => ({ kind: 'channel', name, members: [] })) }
}

// What waits, on the server.
interface Waiting {
  approvals: Approval[]
  changes: WikiChange[]
  docDates: InboxDocDate[]
  documents: InboxDoc[]
  // The wiki's pages that wait to be given to the team, by title.
  held: string[]
  memories: Memory[]
  messages: Message[]
  proposals: InboxProposal[]
  questions: Inbox['questions']
  skills: Skill[]
  tasks: Task[]
}
const NOTHING: Waiting = {
  approvals: [],
  changes: [],
  docDates: [],
  documents: [],
  held: [],
  memories: [],
  messages: [],
  proposals: [],
  questions: [],
  skills: [],
  tasks: []
}
let waiting = NOTHING
let people: Person[]
let lia: Agent
const inboxNow = (): Inbox => ({
  approvals: waiting.approvals,
  docDates: waiting.docDates,
  documents: waiting.documents,
  proposals: waiting.proposals,
  questions: waiting.questions
})
let emit: (e: CoreEvent) => void = noop
// What the server was told, in order.
const told = vi.fn<(method: string, id: string, answer?: unknown) => void>()
// Which of a card's questions got an answer, sent or not.
const chosen = vi.fn<(index: number) => void>()

// Answered: it waits no more, and whoever has the page open hears so.
const leaves = (id: string, list: 'docDates' | 'documents' | 'proposals' | 'questions'): void => {
  waiting = {
    ...waiting,
    docDates: waiting.docDates.filter((d) => list !== 'docDates' || d.date.id !== id),
    documents: waiting.documents.filter((d) => list !== 'documents' || d.doc.id !== id),
    proposals: waiting.proposals.filter((p) => list !== 'proposals' || p.id !== id),
    questions: waiting.questions.filter((q) => list !== 'questions' || q.id !== id)
  }
  emit({ inbox: inboxNow(), type: 'inbox' })
}
const goesOn = (id: string): void => {
  const reply = waiting.messages.find((m) => m.id === id)
  if (reply?.run) {
    emit({ message: { ...reply, run: { ...reply.run, status: 'working' } }, type: 'message' })
  }
}
const settleApproval = (id: string, state: Approval['state']): void => {
  const was = waiting.approvals.find((a) => a.id === id)!
  waiting = { ...waiting, approvals: waiting.approvals.filter((a) => a.id !== id) }
  emit({ approval: { ...was, state }, type: 'approval' })
  emit({ inbox: inboxNow(), type: 'inbox' })
  goesOn(id)
}
const forget = (id: string): void => {
  waiting = { ...waiting, memories: waiting.memories.filter((m) => m.id !== id) }
  emit({ id, type: 'memory_removed' })
}
const settleChange = (id: string): void => {
  waiting = { ...waiting, changes: waiting.changes.filter((c) => c.id !== id) }
  emit({ type: 'wiki' })
}
const answers: Record<string, (params: any) => unknown> = {
  answerKeyRequest: ({ answer }) => {
    told('answerKeyRequest', answer.id, answer.existing)
    settleApproval(answer.id, 'approved')
  },
  applyProposal: ({ messageId }) => {
    told('applyProposal', messageId)
    leaves(messageId, 'proposals')
    return { id: 'made' }
  },
  answerDecision: ({ index }) => chosen(index),
  submitDecisions: ({ messageId }) => {
    told('submitDecisions', messageId)
    leaves(messageId, 'questions')
  },
  // What a question confirms: told, and nothing else changes on the page.
  applyProposals: ({ messageId }) => (told('applyProposals', messageId), { applied: [], failed: [], forwarded: [] }),
  computerAction: ({ agentId, action }) => void (action === 'refresh' || told('computerAction', agentId, action)),
  removeAccount: ({ id }) => told('removeAccount', id),
  removeRoutine: ({ id }) => told('removeRoutine', id),
  storeWithdraw: ({ slug }) => told('storeWithdraw', slug),
  wikiRemoveSource: ({ id }) => told('wikiRemoveSource', id),
  wikiSource: ({ id }): WikiSource & { text: string } => ({ id, file: 'f', title: 'Notes', kind: 'note', origin: {}, addedBy: 'me', addedAt: 1, text: 'Text' }),
  removePerson: ({ id }) => told('removePerson', id),
  removeVaultLogin: ({ id }) => told('removeVaultLogin', id),
  revokeInvite: ({ id }) => told('revokeInvite', id),
  routineOutside: ({ id }) => (told('routineOutside', id), CALLED),
  runRoutine: ({ id }) => told('runRoutine', id),
  saveRoutine: ({ routine }) => (told('saveRoutine', routine.id), ROUTINE),
  listInvites: () => [INVITE],
  routineCalls: () => ({ calls: [], waited: 0 }),
  vaultLogins: () => [LOGIN],
  voiceStatus: () => ({ ready: false }),
  cancelQuestion: ({ messageId }) => {
    told('cancelQuestion', messageId)
    leaves(messageId, 'questions')
    goesOn(messageId)
  },
  confirmMemory: ({ id }) => {
    told('confirmMemory', id)
    const was = waiting.memories.find((m) => m.id === id)!
    emit({ memory: { ...was, confirmedAt: Date.now() }, type: 'memory' })
  },
  confirmQuestion: ({ id, ok }) => {
    told('confirmQuestion', id, ok)
    leaves(id, 'questions')
  },
  continueRun: ({ messageId }) => {
    told('continueRun', messageId)
    goesOn(messageId)
  },
  decideApproval: ({ always, askEach, decision, id }) => {
    const how = always === true ? 'always' : decision
    told('decideApproval', id, askEach === true ? 'each time' : how)
    settleApproval(id, decision)
  },
  decideMemory: ({ accept, id }) => {
    told('decideMemory', id, accept)
    if (accept) {
      const was = waiting.memories.find((m) => m.id === id)!
      emit({ memory: { ...was, state: 'active' }, type: 'memory' })
    } else {
      forget(id)
    }
  },
  decideSkill: ({ approve, id }) => {
    told('decideSkill', id, approve)
    emit({ id, type: 'skill_removed' })
  },
  dismissProposal: ({ messageId }) => {
    told('dismissProposal', messageId)
    leaves(messageId, 'proposals')
  },
  docDateDismiss: ({ id }) => {
    told('docDateDismiss', id)
    leaves(id, 'docDates')
  },
  docDecide: ({ id, ok }) => {
    told('docDecide', id, ok)
    leaves(id, 'documents')
    return doc(id)
  },
  docRemind: ({ id }) => {
    told('docRemind', id)
    leaves(id, 'docDates')
    return { routineId: 'r' }
  },
  forgetMemory: ({ id }) => {
    told('forgetMemory', id)
    forget(id)
  },
  undoMemory: ({ id }) => {
    told('undoMemory', id)
    forget(id)
  },
  purgeMemory: ({ id }) => {
    told('purgeMemory', id)
    forget(id)
  },
  retryRun: ({ messageId }) => {
    told('retryRun', messageId)
    goesOn(messageId)
  },
  snapshot: (): Snapshot =>
    ({
      settings: { ...settings, accounts: [{ id: 'account', engine: 'claude', name: 'Work', loggedIn: true }] },
      agents: [lia],
      conversations: [{ id: 'dm', kind: 'dm', members: ['lia'], name: 'lia', owner: 'ana', createdAt: 1 }],
      messages: waiting.messages,
      connectors: [],
      approvals: waiting.approvals,
      memories: waiting.memories,
      artifacts: [],
      computers: lia.computer ? [{ agentId: 'lia', kind: 'linux', state: 'running', folder: '/x', services: [] }] : [],
      browsers: [],
      routines: [ROUTINE, CALLED],
      skills: waiting.skills,
      platform: 'mac',
      packaged: true,
      isolatedComputers: true,
      people,
      you: 'ana',
      inbox: inboxNow()
    }) as Snapshot,
  startTask: ({ id }) => {
    told('startTask', id)
    waiting = { ...waiting, tasks: waiting.tasks.filter((t) => t.id !== id) }
    emit({ for: 'ana', type: 'tasks' })
    return { conversationId: 'dm' }
  },
  tasks: () => waiting.tasks,
  vaultKeys: () => [{ agents: [], approve: false, createdAt: 1, hint: '', id: 'k', name: 'KEY', updatedAt: 1 }],
  wiki: () => ({
    dir: '',
    findings: 0,
    graph: { edges: [], nodes: [] },
    held: waiting.held.map((title) => ({ at: 1, title })),
    kinds: [],
    log: [],
    pages: [],
    pending: waiting.changes.length,
    recent: [],
    server: true,
    sources: 0
  }),
  wikiApplyChange: ({ id }) => {
    told('wikiApplyChange', id)
    settleChange(id)
    return { ...change(id), state: 'applied' }
  },
  wikiChanges: ({ state }) => waiting.changes.filter((c) => c.state === state),
  wikiRedoChange: ({ id }) => {
    told('wikiRedoChange', id)
    settleChange(id)
    return 1
  },
  wikiRefuseChange: ({ id }) => {
    told('wikiRefuseChange', id)
    settleChange(id)
  },
  wikiRelease: ({ title }) => {
    told('wikiRelease', title)
    waiting = { ...waiting, held: waiting.held.filter((t) => t !== title) }
    emit({ type: 'wiki' })
  },
  wikiSources: () => []
}
vi.mock('../src/renderer/src/rpc', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/rpc')>()),
  connect: async (tell: typeof emit) => void (emit = tell),
  disconnect: noop,
  call: async (method: string, params: unknown) => {
    if (!answers[method]) throw new Error(`Nothing answers ${method}`)
    return structuredClone(answers[method]!(params))
  }
}))

const { createRoot } = await import('react-dom/client')
const store = await import('../src/renderer/src/store')
const { BoardPage } = await import('../src/renderer/src/components/Board')
const { confirmDialog, Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { AccountsCard } = await import('../src/renderer/src/components/Harness')
const { MemoryNotes } = await import('../src/renderer/src/components/Conversation')
const { MemoryPage } = await import('../src/renderer/src/components/Memory')
const { AgentPage, InboxPage } = await import('../src/renderer/src/components/Pages')
const { RoutinesPage } = await import('../src/renderer/src/components/Routines')
const { SkillsPage } = await import('../src/renderer/src/components/Skills')
const { MineShelf } = await import('../src/renderer/src/components/store/Community')
const { Proposals } = await import('../src/renderer/src/components/Tuca')
const { WikiView } = await import('../src/renderer/src/components/Wiki')
const { Decide } = await import('../src/renderer/src/components/leve/Decide')
const { Files } = await import('../src/renderer/src/components/leve/Files')
const { Home } = await import('../src/renderer/src/components/leve/Home')
const { LeveApproval } = await import('../src/renderer/src/components/leve/Message')
const { LeveLogins } = await import('../src/renderer/src/components/leve/Logins')
const { RoutinePage } = await import('../src/renderer/src/components/leve/Routine')
const { PeoplePage } = await import('../src/renderer/src/components/leve/team/People')
const { SharedWaiting } = await import('../src/renderer/src/components/leve/team/SharedWaiting')

const settings = store.getState().settings

let root: Root
// By its words, or by its title when it is only an icon.
const button = (label: string): Element | undefined => {
  const all = [...document.querySelectorAll('button')]
  return all.find((b) => b.textContent.trim() === label) ?? all.find((b) => b.getAttribute('title') === label)
}
// `count`: which click of the same burst it is, as the browser tells it.
const click = async (el: Element | undefined, count: number): Promise<void> => {
  await act(async () => {
    el!.dispatchEvent(Object.assign(new window.Event('click', { bubbles: true }), { detail: count }))
    await settled()
  })
}

interface List {
  // The agent, when something of its own is needed for the card.
  agent?: Partial<Agent>
  // The button that answers, and what it tells the server.
  answer: () => string
  // What opens the list on that page.
  first?: () => string
  page: ReactNode
  // Whoever is there besides Ana.
  others?: Person[]
  says: [method: string, answer?: unknown]
  view?: Parameters<typeof store.navigate>[0]
  waits: Partial<Waiting>
  what: string
}
const show = async (list: List): Promise<void> => {
  const { agent, first, others = [], page, view, waits } = list
  waiting = { ...NOTHING, ...waits }
  people = [{ about: '', id: 'ana', name: 'Ana', role: 'owner' }, ...others]
  lia = { ...LIA, ...agent }
  await act(async () => {
    await store.start()
  })
  await act(async () => {
    if (view) {
      store.navigate(view)
    }
    root.render(page)
    await settled()
  })
  if (first) {
    await click(button(first()), 1)
  }
}
const saidOf = ({ says: [method, ...answer] }: List, ids: readonly string[]) => ids.map((id) => [method, id, ...answer])

// The requests of a reply, as its conversation shows them: the one answered folds into a line.
const Requests = (): ReactNode => store.useStore((s) => s.approvals).map((a) => <LeveApproval key={a.id} approval={a} />)

const leve: List[] = [
  {
    answer: () => L('ui.leve.home.goAhead2'),
    page: <Home />,
    says: ['decideApproval', 'approved'],
    waits: { approvals: IDS.map((id) => approval(id)) },
    what: 'In Leve, allowing a request'
  },
  {
    answer: () => L('ui.leve.home.no'),
    page: <Home />,
    says: ['decideApproval', 'refused'],
    waits: { approvals: IDS.map((id) => approval(id, { highRisk: true })) },
    what: 'In Leve, refusing a request with no way back'
  },
  {
    answer: () => L('ui.leve.home.notNow'),
    page: <Home />,
    says: ['decideApproval', 'refused'],
    waits: { approvals: IDS.map((id) => approval(id, { account: 'ana', tool: CONNECT_ACCOUNT })) },
    what: 'In Leve, not connecting an account'
  },
  {
    answer: () => L('ui.leve.home.keep'),
    page: <Home />,
    says: ['decideMemory', true],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: 'In Leve, keeping what a colleague noticed'
  },
  {
    answer: () => L('ui.leve.home.noNeed'),
    page: <Home />,
    says: ['decideMemory', false],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: 'In Leve, leaving what a colleague noticed'
  },
  {
    answer: () => L('ui.leve.home.keepItForNextTime'),
    page: <Home />,
    says: ['decideSkill', true],
    waits: { skills: IDS.map(skill) },
    what: 'In Leve, keeping a way of doing it'
  },
  { answer: () => L('ui.leve.home.noNeed'), page: <Home />, says: ['decideSkill', false], waits: { skills: IDS.map(skill) }, what: 'In Leve, leaving a way of doing it' },
  {
    answer: () => L('ui.leve.files.keep'),
    page: <Files tab="sabe" />,
    says: ['decideMemory', true],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: "In Leve's Files, keeping what the team noticed"
  },
  {
    answer: () => L('ui.leve.files.no'),
    page: <Files tab="sabe" />,
    says: ['decideMemory', false],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: "In Leve's Files, leaving what the team noticed"
  },
  {
    answer: () => L('ui.leve.files.forget'),
    page: <Files tab="sabe" />,
    says: ['forgetMemory'],
    waits: { memories: IDS.map((id) => memory(id, { state: 'active' })) },
    what: "In Leve's Files, forgetting what the team knows"
  },
  {
    answer: () => L('ui.leve.team.sharedWaiting.approve'),
    page: <SharedWaiting />,
    says: ['docDecide', true],
    waits: { documents: IDS.map(file) },
    what: "In Leve's Files, approving a file"
  },
  {
    answer: () => L('ui.leve.message.goAhead2'),
    page: <Requests />,
    says: ['decideApproval', 'approved'],
    waits: { approvals: IDS.map((id) => approval(id)) },
    what: 'In a conversation in Leve, allowing a request'
  },
  {
    answer: () => L('ui.leve.connect.notNow'),
    page: <Requests />,
    says: ['decideApproval', 'refused'],
    waits: { approvals: IDS.map((id) => approval(id, { account: 'ana', tool: CONNECT_ACCOUNT })) },
    what: 'In a conversation in Leve, not connecting an account'
  }
]

const BIA: Person = { about: '', id: 'bia', name: 'Bia', role: 'member' }
const forYou = (what: string, answer: List['answer'], says: List['says'], waits: Partial<Waiting>, more: Partial<List> = {}): List => ({
  answer,
  page: <InboxPage />,
  says,
  waits,
  what,
  ...more
})
const approvals = (more?: Partial<Approval>): Partial<Waiting> => ({ approvals: IDS.map((id) => approval(id, more)) })
const access = (args: Approval['args']) => approvals({ args, tool: ACCESS_REQUEST })
const asksFirst: Partial<List> = { agent: { askFirst: ['tracker'] } }
const withBia: Partial<List> = { others: [BIA] }
const refused: List['says'] = ['decideApproval', 'refused']
const approved: List['says'] = ['decideApproval', 'approved']
const always: List['says'] = ['decideApproval', 'always']
// The board puts first what has waited longest.
const waitingReply = (status: 'waiting_approval' | 'waiting_input') => IDS.flatMap((id, i) => asked(id, 1 + i * 2, { approvalId: id, status }))
// And, of what stopped, the last to stop.
const stopped = (status: 'failed' | 'paused'): Partial<Waiting> => ({ messages: IDS.flatMap((id, i) => asked(id, 1 + i * 2, { endedAt: Date.now() + age(id), status })) })
const completo: List[] = [
  forYou('Approving a call', () => L('ui.conversation.approve'), approved, approvals()),
  forYou('Approving a call for good', () => L('ui.conversation.approveAndAlwaysAllow'), always, approvals()),
  forYou(
    "Approving a service's action for good",
    () => L('ui.conversation.approveAndAlwaysAllowForgood', { forGood: 'GMAIL_SEND_EMAIL' }),
    always,
    approvals({ args: { tools: [{ arguments: {}, tool_slug: 'GMAIL_SEND_EMAIL' }] }, connectorId: 'composio', tool: 'COMPOSIO_MULTI_EXECUTE_TOOL' })
  ),
  // Beside Approve, on what an agent brings without being asked.
  forYou('Leaving for later what nobody asked for', () => L('ui.conversation.notNow'), refused, {
    ...approvals(),
    messages: IDS.map((id) => ({ ...PROPOSED, id: `m-${id}`, run: { status: 'waiting_approval', steps: [], own: true, approvalId: id } }))
  }),
  forYou('Allowing one use', () => L('ui.conversation.allowThisOnce'), approved, approvals(), asksFirst),
  forYou('Refusing one use', () => L('ui.conversation.notNow'), refused, approvals(), asksFirst),
  forYou('Allowing every use', () => L('ui.conversation.allowAlways'), always, approvals(), asksFirst),
  forYou('Giving a service to read', () => L('ui.conversation.allowReading'), approved, access({ level: 'read' })),
  forYou('Giving a service', () => L('ui.conversation.allowAlways'), approved, access({ level: 'read_write' })),
  forYou('Giving a service, asking each time', () => L('ui.conversation.askEachUse'), ['decideApproval', 'each time'], access({ level: 'read_write' })),
  forYou('Refusing a service', () => L('ui.conversation.notNow'), refused, access({ level: 'read' })),
  forYou('Leaving an account for later', () => L('ui.connectorStore.notNow'), refused, approvals({ account: 'ana', tool: CONNECT_ACCOUNT })),
  forYou('Giving a saved key', () => L('ui.vault.giveItToWho', { who: 'Lia' }), ['answerKeyRequest', 'k'], approvals({ args: { name: 'KEY' }, connectorId: COFRE })),
  forYou('Refusing a key', () => L('ui.vault.refuse'), refused, approvals({ args: { name: 'KEY' }, connectorId: COFRE })),
  forYou(
    'Letting an agent ask someone',
    () => L('ui.conversation.goAheadAndAskName', { name: 'Bia' }),
    ['confirmQuestion', true],
    { questions: IDS.map((id) => question(id)) },
    withBia
  ),
  forYou('Not letting an agent ask someone', () => L('ui.conversation.dontAsk'), ['confirmQuestion', false], { questions: IDS.map((id) => question(id)) }, withBia),
  forYou(
    'Letting an agent ask someone to choose',
    () => L('ui.conversation.goAheadAndAskName', { name: 'Bia' }),
    ['confirmQuestion', true],
    { questions: IDS.map((id) => question(id, { decisions: DECISIONS })) },
    withBia
  ),
  forYou(
    'Not letting an agent ask someone to choose',
    () => L('ui.conversation.dontAsk'),
    ['confirmQuestion', false],
    { questions: IDS.map((id) => question(id, { decisions: DECISIONS })) },
    withBia
  ),
  ...(
    [
      ['Choosing an option of a question', () => '1Monday', 'submitDecisions'],
      ['Skipping a question', () => L('ui.decisions.skip'), 'submitDecisions'],
      ['Asking to have a question explained', () => L('ui.decisions.explainBetter'), 'submitDecisions'],
      ['Closing a question', () => L('ui.decisions.closeWithoutAnswering'), 'cancelQuestion']
    ] as const
  ).map(([what, answer, says]) => forYou(what, answer, [says], { questions: IDS.map((id) => question(id, { askedTo: 'ana', confirm: 'yes', decisions: DECISIONS })) })),
  forYou('Going with what is recommended', () => L('ui.decisions.goWithTheRecommendation'), ['submitDecisions'], {
    questions: IDS.map((id) => question(id, { askedTo: 'ana', confirm: 'yes', decisions: [RECOMMENDED, RECOMMENDED] }))
  }),
  forYou('Applying what someone asked for', () => L('ui.tuca.apply'), ['applyProposal'], { proposals: IDS.map(proposal) }, withBia),
  forYou('Discarding what someone asked for', () => L('ui.tuca.discard'), ['dismissProposal'], { proposals: IDS.map(proposal) }, withBia),
  forYou('Approving a document', () => L('ui.docs.docStatus.approve'), ['docDecide', true], { documents: IDS.map(file) }),
  forYou('Making a reminder of a date', () => L('ui.docs.docInbox.createReminder'), ['docRemind'], { docDates: IDS.map(date) }),
  forYou('Ignoring a date', () => L('ui.docs.docInbox.ignore'), ['docDateDismiss'], { docDates: IDS.map(date) }),
  {
    answer: () => L('ui.memory.keep'),
    first: () => L('ui.memory.review'),
    page: <MemoryPage />,
    says: ['decideMemory', true],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: 'Keeping a memory'
  },
  {
    answer: () => L('ui.memory.discard'),
    first: () => L('ui.memory.review'),
    page: <MemoryPage />,
    says: ['decideMemory', false],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: 'Discarding a memory'
  },
  {
    answer: () => L('ui.memory.stillTrue2'),
    first: () => L('ui.memory.review'),
    page: <MemoryPage />,
    says: ['confirmMemory'],
    waits: { memories: IDS.map((id) => memory(id, { state: 'active' })) },
    what: 'Saying an old memory is still true'
  },
  {
    answer: () => L('ui.memory.forget'),
    first: () => L('ui.memory.review'),
    page: <MemoryPage />,
    says: ['forgetMemory'],
    waits: { memories: IDS.map((id) => memory(id, { state: 'active' })) },
    what: 'Forgetting an old memory'
  },
  {
    answer: () => L('ui.memory.forget'),
    page: <MemoryPage />,
    says: ['forgetMemory'],
    waits: { memories: IDS.map((id) => memory(id, { confirmedAt: Date.now() + age(id), state: 'active' })) },
    what: 'Forgetting a memory'
  },
  {
    answer: () => L('ui.memory.deletePermanently'),
    first: () => L('ui.memory.forgotten'),
    page: <MemoryPage />,
    says: ['purgeMemory'],
    waits: { memories: IDS.map((id) => memory(id, { state: 'forgotten' })) },
    what: 'Deleting a forgotten memory for good'
  },
  {
    answer: () => L('ui.conversation.keep'),
    page: <MemoryNotes ids={[...IDS]} />,
    says: ['decideMemory', true],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: 'Keeping a memory from a reply'
  },
  {
    answer: () => L('ui.conversation.discard'),
    page: <MemoryNotes ids={[...IDS]} />,
    says: ['decideMemory', false],
    waits: { memories: IDS.map((id) => memory(id)) },
    what: 'Discarding a memory from a reply'
  },
  {
    answer: () => L('ui.conversation.undo'),
    first: () => L('ui.conversation.keptNMemories', { n: 2 }),
    page: <MemoryNotes ids={[...IDS]} />,
    says: ['undoMemory'],
    waits: { memories: IDS.map((id) => memory(id, { replaces: `before-${id}`, state: 'active' })) },
    what: 'Undoing a memory from a reply'
  },
  {
    answer: () => L('ui.skills.skillProposal.approve'),
    first: () => L('ui.skills.review'),
    page: <SkillsPage />,
    says: ['decideSkill', true],
    waits: { skills: IDS.map(skill) },
    what: 'Approving a skill'
  },
  {
    answer: () => L('ui.skills.skillProposal.refuse'),
    first: () => L('ui.skills.review'),
    page: <SkillsPage />,
    says: ['decideSkill', false],
    waits: { skills: IDS.map(skill) },
    what: 'Refusing a skill'
  },
  {
    answer: () => L('ui.wiki.approve'),
    page: <WikiView />,
    says: ['wikiApplyChange'],
    view: { kind: 'wiki', tab: 'pending' },
    waits: { changes: IDS.map((id) => change(id)) },
    what: 'Approving a change to the wiki'
  },
  {
    answer: () => L('ui.wiki.reject'),
    page: <WikiView />,
    says: ['wikiRefuseChange'],
    view: { kind: 'wiki', tab: 'pending' },
    waits: { changes: IDS.map((id) => change(id)) },
    what: 'Rejecting a change to the wiki'
  },
  {
    answer: () => L('ui.wiki.regenerateChange'),
    page: <WikiView />,
    says: ['wikiRedoChange'],
    view: { kind: 'wiki', tab: 'pending' },
    waits: { changes: IDS.map((id) => change(id, 'conflict')) },
    what: 'Making a change to the wiki again'
  },
  {
    answer: () => L('ui.wiki.releaseToTheTeam'),
    page: <WikiView />,
    says: ['wikiRelease'],
    view: { kind: 'wiki' },
    waits: { held: [...IDS] },
    what: 'Giving a page of the wiki to the team'
  },
  {
    answer: () => L('ui.board.approve'),
    page: <BoardPage />,
    says: approved,
    waits: { ...approvals(), messages: waitingReply('waiting_approval') },
    what: 'Approving on the board'
  },
  {
    answer: () => L('ui.board.refuse'),
    page: <BoardPage />,
    says: refused,
    waits: { ...approvals(), messages: waitingReply('waiting_approval') },
    what: 'Refusing on the board'
  },
  {
    answer: () => L('ui.board.notNow'),
    page: <BoardPage />,
    says: refused,
    waits: { ...approvals({ account: 'ana', tool: CONNECT_ACCOUNT }), messages: waitingReply('waiting_approval') },
    what: 'Leaving an account for later on the board'
  },
  {
    answer: () => L('ui.board.cancel'),
    page: <BoardPage />,
    says: ['cancelQuestion'],
    waits: { messages: waitingReply('waiting_input'), questions: IDS.map((id) => question(id, { askedTo: 'ana', confirm: 'yes', decisions: DECISIONS })) },
    what: 'Cancelling a question on the board'
  },
  {
    // The button also says its key.
    answer: () => `${L('ui.board.start')} S`,
    page: <BoardPage />,
    says: ['startTask'],
    waits: { tasks: IDS.map(task) },
    what: 'Starting a task on the board'
  },
  { answer: () => L('ui.board.continue'), page: <BoardPage />, says: ['continueRun'], waits: stopped('paused'), what: 'Going on with a reply on the board' },
  { answer: () => L('ui.board.tryAgain'), page: <BoardPage />, says: ['retryRun'], waits: stopped('failed'), what: 'Trying a reply again on the board' }
]

beforeEach(() => {
  setLang('pt')
  told.mockClear()
  chosen.mockClear()
  root = createRoot(document.querySelector('#root')!)
})
afterEach(async () => {
  await act(async () => {
    root.unmount()
    await Promise.resolve()
  })
})

describe.each([...leve, ...completo])('$what', (list) => {
  it('answers one with a double click, and leaves the one that came up', async () => {
    await show(list)
    await click(button(list.answer()), 1)
    expect(told.mock.calls).toStrictEqual(saidOf(list, ['one']))
    await click(button(list.answer()), 2)
    expect(told.mock.calls).toStrictEqual(saidOf(list, ['one']))
    expect(button(list.answer())).toBeDefined()
    // Nor does the click open the one that came up, on the board.
    expect(document.querySelector('.bd-side')).toBeNull()
  })

  it('answers both with a click of its own on each', async () => {
    await show(list)
    await click(button(list.answer()), 1)
    await click(button(list.answer()), 1)
    expect(told.mock.calls).toStrictEqual(saidOf(list, IDS))
  })

  it('answers both with Enter or Space, which give no count', async () => {
    await show(list)
    await click(button(list.answer()), 0)
    await click(button(list.answer()), 0)
    expect(told.mock.calls).toStrictEqual(saidOf(list, IDS))
  })
})

// A request with a page of its own: the button that opens the page and the ones that
// decide can be at the same place.
const Leve = (): ReactNode => {
  const view = store.useStore((s) => s.view)
  return view?.kind === 'decide' ? <Decide id={view.id} /> : <Home />
}
const yes = (): string => L('ui.leve.decide.goAhead2')
const no = (): string => L('ui.leve.decide.no')
const see = (): string => L('ui.leve.home.see')
const seeAndDecide = (): string => L('ui.leve.home.seeAndDecide')
describe.each([
  { answer: yes, more: {}, opens: see, state: 'approved' },
  { answer: no, more: {}, opens: see, state: 'refused' },
  { answer: yes, more: { highRisk: true }, opens: seeAndDecide, state: 'approved' },
  { answer: no, more: { highRisk: true }, opens: seeAndDecide, state: 'refused' },
  { answer: () => L('ui.leve.connect.notNow'), more: { account: 'ana', tool: CONNECT_ACCOUNT }, opens: () => L('ui.leve.home.seeAndConnect'), state: 'refused' }
])('In Leve, the page of a request, $more', (request) => {
  const { answer, more, opens, state } = request

  it(`opens with a double click, and is ${state} only with another`, async () => {
    await show({ answer, page: <Leve />, says: ['decideApproval', state], view: { kind: 'home' }, waits: { approvals: [approval('one', more)] }, what: '' })
    await click(button(opens()), 1)
    expect(button(opens())).toBeUndefined()
    await click(button(answer()), 2)
    expect(told).not.toHaveBeenCalled()
    await click(button(answer()), 1)
    expect(told.mock.calls).toStrictEqual([['decideApproval', 'one', state]])
  })
})

// Anything that asks first in a window of its own.
const Asks = (): ReactNode => (
  <>
    <button onClick={() => void confirmDialog({ title: 'Sure?', confirm: 'Do it' }).then((ok) => ok && told('confirmed', 'it'))}>Ask</button>
    <Dialogs />
  </>
)

// A question that opens where a button was: what answers it comes at that place, or beside it.
interface Question {
  what: string
  page: ReactNode
  // The buttons pressed to get there. The last one is what the double click was meant for.
  asked: () => (string | Element)[]
  answer: () => string
  says: [method: string, id: string, what?: string]
  agent?: Partial<Agent>
  view?: List['view']
  before?: () => void
}
const deleting = (): string[] => [L('ui.leve.routine.delete'), L('ui.leve.routine.no')]
const questions: Question[] = [
  {
    what: 'In Leve, deleting a saved login',
    page: <LeveLogins />,
    asked: () => [document.querySelector('button.lv-set__row')!, L('ui.leve.logins.delete')],
    answer: () => L('ui.leve.logins.deleteIt'),
    says: ['removeVaultLogin', 'login']
  },
  {
    what: 'In Leve, cancelling an invite',
    page: <PeoplePage id="invite:invite" />,
    asked: () => [L('ui.leve.team.people.cancelTheInvite')],
    answer: () => L('ui.leve.team.people.cancelTheInvite'),
    says: ['revokeInvite', 'invite']
  },
  {
    what: 'In Leve, removing someone',
    page: <PeoplePage id="bia" />,
    asked: () => [L('ui.leve.team.people.removeFromTucano')],
    answer: () => L('ui.leve.team.peopleRemove.removeName', { name: 'Bia' }),
    says: ['removePerson', 'bia']
  },
  {
    what: "In Leve, stopping a routine's calls from the internet",
    page: <RoutinePage id="called" />,
    asked: () => [L('ui.routineOutside.stopReceivingFromTheInternet')],
    answer: () => L('ui.routineOutside.stop'),
    says: ['routineOutside', 'called']
  },
  {
    what: 'In Leve, pausing the routine just kept',
    page: <RoutinePage id="news" />,
    asked: deleting,
    answer: () => L('ui.leve.routine.pause'),
    says: ['saveRoutine', 'news']
  },
  {
    what: 'In Leve, running the routine just kept',
    page: <RoutinePage id="news" />,
    asked: deleting,
    answer: () => L('ui.leve.routine.doItNow'),
    says: ['runRoutine', 'news']
  },
  {
    what: 'In Leve, deleting a routine',
    page: <RoutinePage id="news" />,
    asked: () => [L('ui.leve.routine.delete')],
    answer: () => L('ui.leve.routine.delete'),
    says: ['removeRoutine', 'news']
  },
  {
    what: 'Deleting a routine from the list',
    page: <RoutinesPage />,
    asked: () => [document.querySelectorAll('.rt-bar__views button')[1]!, document.querySelector('.rt-open')!, L('ui.routines.delete')],
    answer: () => L('ui.routines.delete'),
    says: ['removeRoutine', 'news']
  },
  {
    what: 'Removing an account of an AI tool',
    page: <AccountsCard />,
    asked: () => [L('ui.harness.remove')],
    answer: () => L('ui.harness.removeIt'),
    says: ['removeAccount', 'account']
  },
  {
    what: "Erasing an agent's computer",
    page: <AgentPage id="lia" />,
    asked: () => [L('ui.pages.eraseComputer')],
    answer: () => L('ui.pages.eraseEverythingIncludingWork'),
    says: ['computerAction', 'lia', 'erase'],
    agent: { computer: true, computerKind: 'linux' },
    before: () => store.setTab('agent', 'computador')
  },
  {
    what: 'Deleting a source of the wiki',
    page: <WikiView />,
    asked: () => [L('ui.wiki.deleteTheSource')],
    answer: () => L('ui.wiki.deletePermanentlyKeepPages'),
    says: ['wikiRemoveSource', 'source'],
    view: { kind: 'wiki', source: 'source' }
  },
  {
    what: 'Withdrawing something from the store',
    page: <MineShelf items={[PUBLISHED]} error="" reload={noop} />,
    asked: () => [L('ui.store.community.withdraw')],
    answer: () => L('ui.store.community.withdraw'),
    says: ['storeWithdraw', 'pack']
  },
  {
    what: 'Applying all that a reply proposes',
    page: <Proposals message={PROPOSED} />,
    asked: () => [L('ui.tuca.applyAllOpencount', { openCount: 2 })],
    answer: () => L('ui.tuca.confirm'),
    says: ['applyProposals', 'made']
  },
  {
    what: 'A question in a window over the page',
    page: <Asks />,
    asked: () => ['Ask'],
    answer: () => 'Do it',
    says: ['confirmed', 'it']
  }
]
describe.each(questions)('$what', ({ page, asked, answer, says, agent, view, before }) => {
  const ask = async (): Promise<void> => {
    await show({ answer, page, says: [says[0]], others: [BIA], waits: {}, what: '', ...(agent && { agent }), ...(view && { view }) })
    if (before) await act(async () => before())
    for (const at of asked().keys()) {
      const el = asked()[at]!
      await click(typeof el === 'string' ? button(el) : el, 1)
    }
  }

  it('takes no second click of a double click', async () => {
    await ask()
    await click(button(answer()), 2)
    expect(told).not.toHaveBeenCalled()
    expect(button(answer())).toBeDefined()
  })

  it.each([1, 0])('takes a click of its own (count %d)', async (count) => {
    await ask()
    await click(button(answer()), count)
    expect(told.mock.calls).toStrictEqual([says])
  })
})

// A card with several questions: the next one comes where the last one was, and Send where Next was.
describe('a card with several questions', () => {
  const several = async (decisions: Decision[]): Promise<void> =>
    show({ answer: () => '', page: <InboxPage />, says: [''], what: '', waits: { questions: [question('one', { askedTo: 'ana', confirm: 'yes', decisions })] } })

  it('takes one answer from a double click on an option', async () => {
    await several([...DECISIONS, ...DECISIONS])
    await click(button('1Monday'), 1)
    await click(button('1Monday'), 2)
    expect(chosen.mock.calls).toEqual([[0]])
    await click(button('1Monday'), 1)
    expect(chosen.mock.calls).toEqual([[0], [1]])
  })

  it('is not sent by a double click on Next', async () => {
    await several([...DECISIONS, { ...DECISIONS[0]!, kind: 'multiple' }])
    await click(button('1Monday'), 1)
    await click(button('1Monday'), 1)
    await click(button(L('ui.decisions.next')), 1)
    await click(button(L('ui.decisions.send')), 2)
    expect(told).not.toHaveBeenCalled()
    await click(button(L('ui.decisions.send')), 1)
    expect(told.mock.calls).toEqual([['submitDecisions', 'one']])
  })

  it('still ticks and unticks fast where several options may be picked', async () => {
    await several([{ ...DECISIONS[0]!, kind: 'multiple' }])
    await click(button('1Monday'), 1)
    expect(button('1Monday')!.getAttribute('aria-checked')).toBe('true')
    await click(button('1Monday'), 2)
    expect(button('1Monday')!.getAttribute('aria-checked')).toBe('false')
  })
})
