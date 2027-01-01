// The app itself, from its entry (src/renderer/src/main.tsx), over a core that answers from a list, for a browser to
// press the shortcuts of its searches (test/search-shortcuts-browser.test.ts).
import { getState } from '../../src/renderer/src/store'
import type { Method, Request, Result, Snapshot } from '../../src/shared/rpc'
import type { Agent, Conversation, WikiPage } from '../../src/shared/types'

const agentOf = (id: string, name: string, reportsTo?: string): Agent => ({
  archived: false,
  color: 'sky',
  computer: false,
  effort: 'low',
  grants: {},
  handle: id,
  id,
  instructions: '',
  limit: 1_000_000,
  memory: 'auto',
  modelId: 'sonnet',
  name,
  role: '',
  used: 0,
  ...(reportsTo === undefined ? {} : { reportsTo })
})
const prices: WikiPage = {
  backlinks: [],
  body: 'Seeds go up in March.',
  file: 'prices.md',
  hash: '1',
  kind: 'note',
  links: [],
  meta: {},
  missing: [],
  summary: 'Seeds go up in March.',
  title: 'Prices',
  updatedAt: 1,
  updatedBy: 'raven'
}
const sales: Conversation = {
  createdBy: 'raven',
  id: 'sales',
  kind: 'channel',
  members: [],
  name: 'sales'
}
const snapshot = (): Snapshot => ({
  agents: [agentOf('cedar', 'Cedar'), agentOf('fern', 'Fern', 'cedar')],
  approvals: [],
  artifacts: [],
  browsers: [],
  computers: [],
  connectors: [],
  conversations: [sales],
  delegations: [],
  inbox: { approvals: [], questions: [] },
  isolatedComputers: false,
  memories: [],
  messages: [],
  packaged: false,
  people: [{ about: '', id: 'raven', name: 'Raven', role: 'owner' }],
  platform: navigator.platform.startsWith('Mac') ? 'mac' : 'linux',
  routines: [],
  settings: {
    ...getState().settings,
    language: 'en',
    // No window comes up on its own over the page.
    looksSeen: true,
    telemetryInvited: true,
    viewMode: 'completo'
  },
  skills: [],
  you: 'raven'
})
const wiki = (): Result<'wiki'> => ({
  dir: '',
  findings: 0,
  graph: { edges: [], nodes: [{ kind: 'note', links: 0, title: 'Prices' }] },
  kinds: ['note'],
  log: [],
  pages: [prices],
  pending: 0,
  recent: [],
  server: true,
  sources: 0
})
const answers: Partial<Record<Method, () => unknown>> = {
  listInvites: () => [],
  searchMessages: () => [],
  snapshot,
  tasks: () => [],
  wiki,
  wikiChanges: () => [],
  wikiHistory: () => [],
  wikiPage: () => prices,
  wikiSearch: () => [],
  wikiSources: () => []
}

const { port1, port2 } = new MessageChannel()
port2.addEventListener('message', ({ data }: MessageEvent<Request>) => {
  port2.postMessage({ id: data.id, result: answers[data.method]?.() })
})
port2.start()
const ignore = (): void => {
  // Nothing of this happens here.
}
Object.assign(window, {
  // The page of a server: the address says which screen opens.
  __TUCANO_WEB__: true,
  tucano: {
    connect: () => {
      window.postMessage('core:port', '*', [port1])
    },
    onNavigate: ignore,
    onUpdate: ignore,
    updateState: async () => ({ state: 'idle' }),
    viewing: ignore
  }
})

await import('../../src/renderer/src/main')
