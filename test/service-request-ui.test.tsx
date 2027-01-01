// The card an agent leaves for a service that isn't connected here yet (CONNECT_SERVICE): connected right in the
// conversation, and the yes goes by itself once it is, for the agent that asked and no one else.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECT_SERVICE, type Agent, type Approval, type Connector, type Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const decideApproval = vi.fn(async (..._: unknown[]) => true)
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/store')>()),
  useStore: <T,>(select: (s: State) => T): T => select(fake),
  decideApproval: (...a: unknown[]) => decideApproval(...a),
  navigate: (v: unknown) => navigate(v)
}))
const call = vi.fn(async (method: string, _?: unknown): Promise<unknown> => (method === 'ownApp' ? { redirectUrl: '' } : method === 'addConnector' ? 'new1' : method === 'authorizeConnector' ? {} : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { ServiceRequestCard } = await import('../src/renderer/src/components/ConnectorStore')

const renata: Person = { id: 'renata', name: 'Renata', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia', role: 'member', about: '' }
const nina: Agent = { id: 'nina', name: 'Nina', handle: 'nina', role: '', color: 'rose', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'julia' }
const ask = (more: Partial<Approval> = {}): Approval => ({ id: 'ap1', hash: '', agentId: 'nina', conversationId: 'd1', messageId: 'm1', connectorId: 'service:notion', connectorName: 'Notion', tool: CONNECT_SERVICE, args: { service: 'notion', level: 'read' }, why: 'Pra ler a ata de ontem.', highRisk: false, state: 'pending', createdAt: 1, expiresAt: 9e15, ...more })
const notion = (status: Connector['status'], more: Partial<Connector> = {}): Connector => ({ id: 'new1', name: 'Notion', kind: 'remote', url: 'https://mcp.notion.com/mcp', auth: 'oauth', status, tools: [], ...more })

let root: Root
const show = async (approval: Approval, s: Partial<State> = {}): Promise<void> => {
  fake = { ...getState(), ready: true, people: [renata], you: 'renata', agents: [nina], connectors: [], ...s }
  await act(async () => root.render(<ServiceRequestCard approval={approval} />))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (): string => document.body.textContent ?? ''
const button = (label: string): HTMLElement => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLElement
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const asked = (m: string): unknown[] => call.mock.calls.filter((c) => c[0] === m).map((c) => c[1])

beforeEach(() => void (root = createRoot(document.getElementById('root')!)))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('a service asked for in the conversation', () => {
  it('connects from the card, waits for the sign-in, and says yes by itself once it is in', async () => {
    await show(ask())
    expect(text()).toContain('Conectar Notion')
    expect(text()).toContain('Pra ler a ata de ontem.')
    await click(button('Conectar'))
    expect(asked('addConnector')).toHaveLength(1)
    await show(ask(), { connectors: [notion('needs_auth')] })
    expect(text()).toContain('Termine no navegador')
    expect(decideApproval).not.toHaveBeenCalled()
    await show(ask(), { connectors: [notion('connected')] })
    expect(decideApproval.mock.calls).toEqual([['ap1', 'approved']])
    await show(ask({ state: 'approved' }), { connectors: [notion('connected')] })
    expect(text()).toContain('Notion conectado')
    expect(text()).toContain('Liberado só para Nina')
    await click(button('Mudar quem usa'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'connectors', open: 'new1' })
  })

  it('connected from somewhere else, nothing is given until the person says so', async () => {
    await show(ask(), { connectors: [notion('connected')] })
    expect(decideApproval).not.toHaveBeenCalled()
    await click(button('Liberar para Nina'))
    expect(decideApproval.mock.calls).toEqual([['ap1', 'approved']])
  })

  it('a sign-in that failed says why and can be tried again', async () => {
    await show(ask(), { connectors: [notion('error', { error: 'O servidor recusou.' })] })
    expect(text()).toContain('O servidor recusou.')
    await click(button('Tentar de novo'))
    expect(asked('authorizeConnector')).toEqual([{ id: 'new1' }])
  })

  it('whoever isn’t an admin can leave it for later, and nothing an admin reads is asked for', async () => {
    await show(ask(), { people: [renata, julia], you: 'julia' })
    expect(text()).toContain('Só um admin conecta serviços.')
    expect(button('Conectar')).toBeUndefined()
    expect(call).not.toHaveBeenCalled()
    await click(button('Agora não'))
    expect(decideApproval.mock.calls).toEqual([['ap1', 'refused']])
  })
})
