// The app itself, from its entry (src/renderer/src/main.tsx), over a core that answers from a list, for a test to use it
// in a real browser (test/helpers/app-page.ts). What a test wants in it comes in `window.appPage`, set before this runs.
// Made-up people and agents.
import { getState } from '../../src/renderer/src/store'
import type { Method, Request, Snapshot } from '../../src/shared/rpc'
import type { Agent } from '../../src/shared/types'

export interface AppPage {
  answers?: Partial<Record<Method, unknown>>
  asked: { method: Method; params: unknown }[] // what the page asked the core for, in order
  held?: Method // its answers wait for `release`
  release?: () => void
  snapshot?: Partial<Snapshot>
}
declare global {
  interface Window {
    appPage?: AppPage
  }
}

const agentOf = (id: string, name: string, role: string): Agent => ({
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
const test = (window.appPage ??= { asked: [] })
const snapshot = (): Snapshot => ({
  agents: [agentOf('lia', 'Lia', 'Sales'), agentOf('caio', 'Caio', 'Legal')],
  approvals: [],
  artifacts: [],
  browsers: [],
  computers: [],
  connectors: [],
  conversations: [
    { id: 'sales', kind: 'channel', members: ['lia'], name: 'sales', topic: 'What we sell' },
    { id: 'harvest', kind: 'channel', members: ['caio'], name: 'harvest', topic: 'What is ripe' }
  ],
  delegations: [],
  inbox: { approvals: [], questions: [] },
  isolatedComputers: false,
  memories: [],
  messages: [],
  packaged: false,
  people: [{ about: '', id: 'bia', name: 'Bia', role: 'owner' }],
  platform: 'linux',
  routines: [],
  skills: [],
  you: 'bia',
  ...test.snapshot,
  settings: {
    ...getState().settings,
    language: 'en',
    // No window comes up on its own.
    looksSeen: true,
    telemetryInvited: true,
    viewMode: 'completo',
    ...test.snapshot?.settings
  }
})

// A list asked for by state comes with only what is in it.
const answerTo = ({ method, params }: Request): unknown => {
  const found = test.answers?.[method]
  const state = (params as { state?: string } | undefined)?.state
  return Array.isArray(found) && state ? found.filter((one: { state?: string }) => one.state === state) : found
}
const { port1, port2 } = new MessageChannel()
port2.addEventListener('message', ({ data }: MessageEvent<Request>) => {
  test.asked.push({ method: data.method, params: data.params })
  const answer = (): void => port2.postMessage({ id: data.id, result: data.method === 'snapshot' ? snapshot() : answerTo(data) })
  if (data.method === test.held) test.release = answer
  else answer()
})
port2.start()
const ignore = (): void => {
  // Nothing of this happens here.
}
Object.assign(window, {
  // The page of a server: the address says what opens.
  __TUCANO_WEB__: true,
  tucano: {
    connect: () => window.postMessage('core:port', '*', [port1]),
    onNavigate: ignore,
    onUpdate: ignore,
    updateState: async () => ({ state: 'idle' }),
    viewing: ignore
  }
})

await import('../../src/renderer/src/main')
