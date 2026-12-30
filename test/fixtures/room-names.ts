// The app itself, from its entry (src/renderer/src/main.tsx), over a core that answers from a list, in a channel with
// long and short names in it: for a browser to lay out the column of who is there (test/room-names-browser.test.ts).
// `?you=` says which person is looking, and `?lang=` in which language. Made-up people and agents.
import { getState } from '../../src/renderer/src/store'
import type { Method, Request, Snapshot } from '../../src/shared/rpc'
import type { Agent, Message, Person } from '../../src/shared/types'

const query = new URLSearchParams(location.search)
const agentOf = (id: string, name: string, role = ''): Agent => ({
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
  role,
  used: 0
})
const LONG_ROLE = 'Atendimento e relacionamento com clientes'
const agents = [
  agentOf('short', 'Caio', 'Vendas'),
  agentOf('long', 'Assistente de Contratos, Licitações e Convênios', 'Jurídico'),
  agentOf('both', 'Assistente de Suporte e Relações Internacionais', LONG_ROLE),
  agentOf('role', 'Lia', LONG_ROLE),
  agentOf('alone', 'Assistente de Pesquisas e Relatórios')
]
const personOf = (id: string, name: string, role: Person['role'] = 'member'): Person => ({ about: '', id, name, role })
const people = [
  personOf('bia', 'Bia Exemplo de Sobrenome Muito Mais Comprido', 'owner'),
  personOf('davi', 'Davi', 'admin'),
  personOf('maria', 'Maria Fictícia de Albuquerque Cavalcanti'),
  personOf('joaquim', 'Joaquimfictíciodealbuquerquecavalcanti')
]
const said: Message = {
  at: 1,
  author: { id: 'davi', kind: 'person' },
  conversationId: 'vendas',
  id: 'said',
  text: 'A proposta ficou pronta.'
}
const snapshot = (): Snapshot => ({
  agents,
  approvals: [],
  artifacts: [],
  browsers: [],
  computers: [],
  connectors: [],
  conversations: [
    {
      id: 'vendas',
      kind: 'channel',
      members: agents.map(({ id }) => id),
      name: 'vendas'
    }
  ],
  delegations: [],
  inbox: { approvals: [], questions: [] },
  isolatedComputers: false,
  memories: [],
  messages: [said],
  packaged: false,
  people,
  platform: 'linux',
  routines: [],
  settings: {
    ...getState().settings,
    language: query.get('lang') ?? 'en',
    // No window comes up on its own over the channel.
    looksSeen: true,
    telemetryInvited: true,
    viewMode: 'completo'
  },
  skills: [],
  you: query.get('you') ?? 'bia'
})
const answers: Partial<Record<Method, () => unknown>> = {
  listInvites: () => [],
  snapshot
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
  // The page of a server: the address says which conversation opens.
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
