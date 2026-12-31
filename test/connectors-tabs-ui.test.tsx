// The Connectors page in three tabs: "Por serviço" (what's added, who uses each), "Por agente" (what each agent
// can use, changed in place) and "Marketplace" (the whole store: popular first, search, categories, more on demand).
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Connector, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(document, { oninput: null })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const patchAgent = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    patchAgent: (...a: unknown[]) => patchAgent(...a),
    setGrant: (agentId: string, connectorId: string, level: string) => patchAgent(agentId, { grants: { ...fake.agents.find((a) => a.id === agentId)!.grants, [connectorId]: level } }),
    saveAgent: vi.fn(async () => {}),
    ensureTuca: vi.fn(() => new Promise(() => {}))
  }
})
let answers: Record<string, (p: unknown) => unknown> = {}
const call = vi.fn(async (method: string, p?: unknown): Promise<unknown> => (answers[method] ? answers[method](p) : method === 'ownApp' ? { redirectUrl: '' } : ['harnessMcps', 'installedApps', 'openApps'].includes(method) ? [] : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { ConnectorsPage } = await import('../src/renderer/src/components/Pages')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const agent = (id: string, name: string, grants: Agent['grants'] = {}, more: Partial<Agent> = {}): Agent => ({ id, name, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants, memory: 'auto', computer: false, archived: false, ...more })
const tool = (name: string): Connector['tools'][number] => ({ name, description: '', cls: 'read', enabled: true, highRisk: false, isNew: false })
const github: Connector = { id: 'gh', name: 'GitHub', kind: 'remote', url: 'https://api.githubcopilot.com/mcp/', auth: 'token', status: 'connected', tools: [tool('a'), tool('b'), tool('c')] }
const linear: Connector = { id: 'ln', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'oauth', status: 'needs_auth', tools: [] }
const lia = agent('lia', 'Lia', { gh: 'read' })
const ted = agent('ted', 'Ted', { gh: 'read_write', ln: 'read' })
const old = agent('old', 'Velho', { gh: 'read' }, { archived: true })

let root: Root
const show = async (s: Partial<State> = {}): Promise<void> => {
  fake = { ...getState(), ready: true, people: [renata], you: 'renata', agents: [lia, ted, old], connectors: [github, linear], tabs: {}, computers: [], isolatedComputers: true, ...s }
  await act(async () => root.render(<ConnectorsPage />))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (el: Element | Document = document): string => (el instanceof window.Element ? el.textContent : document.body.textContent) ?? ''
const tile = (name: string): Element => [...document.querySelectorAll('.catalog__card')].find((c) => c.querySelector('strong')?.textContent === name)!
const button = (label: string, within: Element | Document = document): HTMLElement => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLElement
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const type = async (input: Element, value: string): Promise<void> => {
  let proto: object | null = Object.getPrototypeOf(input)
  let set: ((v: string) => void) | undefined
  while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => {
    set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  root = createRoot(document.getElementById('root')!)
  answers = {}
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('Por serviço', () => {
  it('starts there with something added: each tile says its state, who uses it and what is left to do', async () => {
    await show()
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe('Por serviço')
    expect(text(tile('GitHub'))).toContain('conectado')
    expect(text(tile('GitHub'))).toContain('Lia e Ted') // the archived one doesn't count
    expect(text(tile('GitHub'))).toContain('3 ferramentas')
    expect(text(tile('Linear'))).toContain('Ted')
    answers['authorizeConnector'] = () => ({}) // on a desktop the core opens the browser itself
    await click(button('Autorizar', tile('Linear')))
    expect(call.mock.calls.filter((c) => c[0] === 'authorizeConnector').map((c) => c[1])).toEqual([{ id: 'ln' }])
    expect(document.querySelector('[role="dialog"]')).toBeNull() // authorizing doesn't open the connector
  })

  it('keeps Reconnect but skips sign-in advice when the service needs setup', async () => {
    await show({ connectors: [{ ...linear, status: 'error', setupRequired: true, error: 'Check group access', errorDetail: 'HTTP 403' }] })
    await click(tile('Linear'))
    const page = document.querySelector('[role="dialog"]')!
    expect(text(page)).toContain('Check group access')
    expect(text(page)).not.toContain('Autorizar no navegador')
    expect(text(page)).not.toContain('confira o endereço')
    expect(page.querySelector('details pre')?.textContent).toBe('HTTP 403')
    expect(button('Conectar de novo', page)).toBeTruthy()
  })

  it('the search finds a connector by an agent that uses it', async () => {
    await show()
    await type(document.querySelector('input[aria-label="Buscar"]')!, 'lia')
    expect(tile('GitHub')).toBeTruthy()
    expect(tile('Linear')).toBeUndefined()
  })

  it('a connector opens with each agent’s access, changed in place', async () => {
    await show()
    await click(tile('GitHub'))
    const page = document.querySelector('[role="dialog"][aria-label="GitHub"]')!
    expect(page.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toMatch(/^Agentes/)
    expect(text(page)).not.toContain('Velho')
    await click(page.querySelector('[role="radiogroup"][aria-label="Lia · GitHub"] [role="radio"]:last-child')!)
    expect(patchAgent).toHaveBeenCalledWith('lia', { grants: { gh: 'read_write' } })
  })

  it('with nothing added, the page starts in the Marketplace', async () => {
    await show({ connectors: [] })
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe('Marketplace')
    // …and stays there once something is connected from it.
    expect(getState().tabs['connectors']).toBe('market')
  })
})

describe('Por agente', () => {
  it('one tile per agent, with how many services it uses; a click lists every connector to change', async () => {
    await show({ tabs: { connectors: 'agents' } })
    expect(text(tile('Lia'))).toContain('1 serviço')
    expect(text(tile('Ted'))).toContain('2 serviços')
    expect(tile('Velho')).toBeUndefined()
    await click(tile('Lia'))
    const page = document.querySelector('[role="dialog"][aria-label="Lia"]')!
    expect(text(page)).toContain('GitHub')
    expect(text(page)).toContain('Linear')
    await click(page.querySelector('[role="radiogroup"][aria-label="Lia · Linear"] [role="radio"]:nth-child(2)')!)
    expect(patchAgent).toHaveBeenCalledWith('lia', { grants: { gh: 'read', ln: 'read' } })
  })
})

describe('Marketplace', () => {
  it('popular services first, then the rest a page at a time; what is added says Gerenciar', async () => {
    await show({ tabs: { connectors: 'market' } })
    const groups = [...document.querySelectorAll('.market__group h3')].map((h) => h.textContent)
    expect(groups[0]).toBe('Populares')
    expect(groups[1]).toMatch(/^Mais serviços/)
    expect(button('Gerenciar', tile('GitHub'))).toBeTruthy()
    expect(button('Conectar', tile('Notion'))).toBeTruthy()
    const before = document.querySelectorAll('.market__group:last-of-type .market-tile').length
    await click(button('Mostrar mais'))
    expect(document.querySelectorAll('.market__group:last-of-type .market-tile').length).toBeGreaterThan(before)
  })

  it('a category or a search leaves only what matches, without the popular ones', async () => {
    await show({ tabs: { connectors: 'market' } })
    await click(button('Finanças'))
    expect(document.querySelector('.market__group h3')!.textContent).toMatch(/^Finanças/)
    expect(text()).not.toContain('Populares')
    await click(button('Todos'))
    await type(document.querySelector('.market__search input')!, 'planilha')
    expect(document.querySelector('.market__group h3')!.textContent).toMatch(/^Resultados/)
    expect(tile('Google Sheets')).toBeTruthy()
  })

  it('connecting a service that asks nothing adds it and opens it, to give the agents access', async () => {
    answers['addConnector'] = () => 'new1'
    await show({ tabs: { connectors: 'market' } })
    await click(button('Conectar', tile('Notion')))
    expect(call.mock.calls.filter((c) => c[0] === 'addConnector')).toHaveLength(1)
  })
})

describe('Import MCP', () => {
  const dialog = (): string => text(document.querySelector('[role="dialog"]')!)

  it('says so while the harnesses are still being read', async () => {
    answers['harnessMcps'] = () => new Promise(() => {})
    await show({ tabs: { connectors: 'market' } })
    await click(button('Importar MCP'))
    expect(dialog()).toContain('Procurando servidores MCP')
  })

  it('says so when the harnesses cannot be read, instead of looking forever or finding none', async () => {
    answers['harnessMcps'] = () => Promise.reject(new Error('disconnected'))
    await show({ tabs: { connectors: 'market' } })
    await click(button('Importar MCP'))
    expect(dialog()).toContain('Não consegui procurar os servidores MCP')
    expect(dialog()).not.toContain('Procurando servidores MCP')
    expect(dialog()).not.toContain('Nenhum servidor MCP encontrado')
  })

  it('with none set up in any harness, says what it imports and how to add one', async () => {
    await show({ tabs: { connectors: 'market' } })
    await click(button('Importar MCP'))
    expect(dialog()).toContain('Nenhum servidor MCP encontrado')
    expect(dialog()).toContain('Claude Code, Codex')
    expect(dialog()).toContain('Adicionar personalizado')
  })
})
