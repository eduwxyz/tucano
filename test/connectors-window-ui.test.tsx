// Conectores: the store it opens on (popular first, kinds, a search, a connector of one's own), what is connected (and
// what one agent uses), a service's page, and what comes after connecting: the sign-in, who uses it, something to ask.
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
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    patchAgent: (...a: unknown[]) => patchAgent(...a),
    dmWith: vi.fn(async () => 'dm-lia'),
    navigate: (v: unknown) => navigate(v),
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
const { ConnectorsPage } = await import('../src/renderer/src/components/Connectors')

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
  fake = { ...getState(), ready: true, people: [renata], you: 'renata', agents: [lia, ted, old], connectors: [github, linear], conversations: [], recents: [], tabs: {}, computers: [], isolatedComputers: true, view: { kind: 'connectors' }, ...s }
  await again()
}
const again = async (): Promise<void> => {
  await act(async () => root.render(<ConnectorsPage />))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const added = async (s: Partial<State> = {}): Promise<void> => {
  await show(s)
  await click(document.querySelector('.cx-added')!)
}
const label = (name: string, within: Element | Document = document): HTMLElement => within.querySelector(`[aria-label="${name}"]`) as HTMLElement
const open = (name: string): Promise<void> => click(label(`Ver ${name}`))
const section = (title: string): Element => [...document.querySelectorAll('.cx-sec, .cx-block')].find((s) => s.querySelector('h2, h3')?.textContent?.startsWith(title))!
const names = (within: Element): string[] => [...within.querySelectorAll('.cx-row > .cx-row__text > strong')].map((s) => s.textContent!)
const dialog = (): Element => document.querySelector('[role="dialog"]')!
const text = (el: Element | Document = document): string => (el instanceof window.Element ? el.textContent : document.body.textContent) ?? ''
const row = (name: string): Element => [...document.querySelectorAll('.cx-row')].find((c) => c.querySelector('strong')?.textContent === name)!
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

describe('the store', () => {
  it('opens on the popular ones and a few of each kind; one that is here shows how it is, with no agent’s face', async () => {
    await show()
    expect(names(section('Populares'))).toEqual(['Gmail', 'Google Calendar', 'Google Sheets', 'Google Drive', 'Slack', 'GitHub'])
    expect(button('Conectar', row('Gmail'))).toBeTruthy()
    expect(text(row('GitHub'))).toContain('Lia e Ted usam') // the archived one doesn't count
    expect(button('Conectar', row('GitHub'))).toBeUndefined()
    expect(row('GitHub').querySelector('.conn-faces')).toBeNull()
    expect(text(row('Linear'))).toContain('Falta você entrar')
    answers['authorizeConnector'] = () => ({}) // on a desktop the core opens the browser itself
    await click(button('Entrar', row('Linear')))
    expect(call.mock.calls.filter((c) => c[0] === 'authorizeConnector').map((c) => c[1])).toEqual([{ id: 'ln' }])
    expect(document.querySelector('.cx-one')).toBeNull() // signing in doesn't open its page
  })

  it('a kind or a search leaves only what matches, and always a way to make one of your own', async () => {
    await show()
    await click(button('Finanças'))
    expect(row('Robinhood')).toBeTruthy()
    expect(row('Gmail')).toBeUndefined()
    expect(row('Conector personalizado')).toBeTruthy()
    await click(button('Todos'))
    await type(document.querySelector('.cx-find input')!, 'planilha')
    expect(row('Google Sheets')).toBeTruthy()
    expect(row('Gmail')).toBeUndefined()
    await type(document.querySelector('.cx-find input')!, 'sistema da padaria')
    expect(text()).toContain('Nada com “sistema da padaria” na lista')
    expect(row('Conector personalizado')).toBeTruthy()
  })

  it('one added by hand is found by its name', async () => {
    await show({ connectors: [{ ...github, id: 'erp', name: 'ERP da padaria', url: 'https://erp.example/mcp' }] })
    await type(document.querySelector('.cx-find input')!, 'padaria')
    expect(row('ERP da padaria')).toBeTruthy()
  })

  it('with nothing connected there is nothing to open on top', async () => {
    await show({ connectors: [] })
    expect(document.querySelector('.cx-added')).toBeNull()
  })
})

describe('connecting one', () => {
  const notion = (status: Connector['status']): Connector => ({ id: 'new1', name: 'Notion', kind: 'remote', url: 'https://mcp.notion.com/mcp', auth: 'oauth', status, tools: [] })

  it('waits for the sign-in, asks who will use it, gives it to them alone, and offers something to ask', async () => {
    answers['addConnector'] = () => 'new1'
    await show()
    await click(button('Conectar', row('Notion')))
    expect(call.mock.calls.filter((c) => c[0] === 'addConnector')).toHaveLength(1)
    fake = { ...fake, connectors: [...fake.connectors, notion('needs_auth')] }
    await again()
    expect(text(dialog())).toContain('Termine no navegador')
    fake = { ...fake, connectors: [github, linear, notion('connected')] }
    await again()
    expect(dialog().getAttribute('aria-label')).toBe('Quem vai usar Notion?')
    const boxes = [...dialog().querySelectorAll('[role="checkbox"]')]
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false']) // no one is ticked by itself
    await click(boxes.find((b) => text(b).includes('Lia'))!)
    await click(button('Liberar para Lia', dialog()))
    expect(patchAgent.mock.calls).toEqual([['lia', { grants: { gh: 'read', new1: 'read_write' } }]])
    expect(text(dialog())).toContain('Lia já pode usar Notion')
    await click([...dialog().querySelectorAll('button')].find((b) => text(b).includes('Cria a ata'))!)
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'dm-lia' })
  })

  it('a sign-in that fails says why, and can be tried again', async () => {
    answers['addConnector'] = () => 'new1'
    answers['authorizeConnector'] = () => ({})
    await show()
    await click(button('Conectar', row('Notion')))
    fake = { ...fake, connectors: [github, { ...notion('error'), error: 'O servidor recusou.' }] }
    await again()
    expect(text(dialog())).toContain('O servidor recusou.')
    await click(button('Tentar de novo', dialog()))
    expect(call.mock.calls.filter((c) => c[0] === 'authorizeConnector').map((c) => c[1])).toEqual([{ id: 'new1' }])
  })
})

describe('what is connected', () => {
  it('what needs someone comes first; the rest say who uses them', async () => {
    await added()
    expect(names(section('Precisa de você'))).toEqual(['Linear'])
    expect(names(section('Funcionando'))).toEqual(['GitHub'])
    expect(row('GitHub').querySelectorAll('.conn-faces > span')).toHaveLength(2)
  })

  it('one agent: what it uses and what it doesn’t yet, changed right there', async () => {
    await added()
    await click([...document.querySelectorAll('.cx-who button')].find((b) => text(b).includes('Lia'))!)
    expect(names(section('O que Lia usa'))).toEqual(['GitHub'])
    expect(names(section('O que Lia ainda não usa'))).toEqual(['Linear'])
    await click(document.querySelector('[role="radiogroup"][aria-label="Lia · Linear"] [role="radio"]:nth-child(2)')!)
    expect(patchAgent).toHaveBeenCalledWith('lia', { grants: { gh: 'read', ln: 'read' } })
  })

  it('a big team: a few agents and a way to the rest, by name or by channel', async () => {
    const many = Array.from({ length: 20 }, (_, i) => agent(`a${i}`, `Agente ${i}`, i < 8 ? { gh: 'read' } : {}))
    const vendas = { id: 'ch', kind: 'channel' as const, name: 'vendas', members: ['a3', 'a4'] }
    await added({ agents: many, conversations: [vendas] })
    expect(document.querySelectorAll('.cx-who button')).toHaveLength(6) // everyone, four of them, and the way to all
    expect(text(row('GitHub'))).toContain('8 agentes usam')
    await click(button('Ver os 20'))
    expect(dialog().querySelectorAll('.cx-crew button')).toHaveLength(20)
    await click(button('#vendas', dialog()))
    expect(dialog().querySelectorAll('.cx-crew button')).toHaveLength(2)
    await click(dialog().querySelector('.cx-crew button')!)
    expect(section('O que Agente 3 usa')).toBeTruthy()
    // On the service's page, only those who use it, and a channel ticked at once.
    await open('GitHub')
    expect(section('Quem usa').querySelectorAll('[role="radiogroup"]')).toHaveLength(5)
    expect(text(section('Quem usa'))).toContain('8 de 20')
    await click([...document.querySelectorAll('button')].find((b) => text(b).includes('Mudar quem usa'))!)
    await click(button('#vendas', dialog())) // both had it: taken off
    await click(button('Salvar', dialog()))
    expect(patchAgent.mock.calls.map((c) => c[0]).sort()).toEqual(['a3', 'a4'])
  })
})

describe('a service’s page', () => {
  const tools = [tool('list'), { ...tool('create'), cls: 'write' as const }, { ...tool('send'), cls: 'sensitive' as const }, { ...tool('remove'), cls: 'sensitive' as const }]
  const pill = (name: string): HTMLElement => document.querySelector(`[role="radiogroup"][aria-label="${name}"]`) as HTMLElement
  const pick = (name: string, n: number): Promise<void> => click(pill(name).querySelectorAll('[role="radio"]')[n]!)
  const sent = (): unknown[] => call.mock.calls.filter((c) => c[0] === 'updateTools').map((c) => c[1])

  it('each agent’s access is changed in place, and an archived one isn’t there', async () => {
    await show()
    await open('GitHub')
    expect(text()).not.toContain('Velho')
    await click(document.querySelector('[role="radiogroup"][aria-label="Lia · GitHub"] [role="radio"]:last-child')!)
    expect(patchAgent).toHaveBeenCalledWith('lia', { grants: { gh: 'read_write' } })
  })

  it('what it may do is three lines, each changed for all its tools in one call', async () => {
    await show({ connectors: [{ ...github, tools }] })
    await open('GitHub')
    await pick('Ler', 1)
    await pick('Enviar, apagar e afins', 1)
    await pick('Enviar, apagar e afins', 2)
    expect(sent()).toEqual([
      { connectorId: 'gh', names: ['list'], patch: { enabled: false } },
      { connectorId: 'gh', names: ['send', 'remove'], patch: { enabled: true, highRisk: true } },
      { connectorId: 'gh', names: ['send', 'remove'], patch: { enabled: false } }
    ])
  })

  it('a line whose tools differ says so, and opens into each one', async () => {
    await show({ connectors: [{ ...github, tools: [tools[0]!, { ...tool('search'), enabled: false }] }] })
    await open('GitHub')
    expect(text(section('O que pode fazer'))).toContain('Em parte')
    expect(document.querySelector('.tools__row')).toBeNull()
    await click(document.querySelector('.cx-fold')!)
    expect([...document.querySelectorAll('.tools__row code')].map((c) => c.textContent)).toEqual(['list', 'search'])
  })

  it('keeps Reconnect but skips sign-in advice when the service needs setup', async () => {
    await show({ connectors: [{ ...linear, status: 'error', setupRequired: true, error: 'Check group access', errorDetail: 'HTTP 403' }] })
    await open('Linear')
    const page = document.querySelector('.cx-one')!
    expect(text(page)).toContain('Check group access')
    expect(text(page)).not.toContain('Autorizar no navegador')
    expect(page.querySelector('details pre')?.textContent).toBe('HTTP 403')
    expect(button('Conectar de novo', page)).toBeTruthy()
  })

  it('opens there from elsewhere', async () => {
    await show({ view: { kind: 'connectors', open: 'gh' } })
    expect(document.querySelector('.cx-hero h2')!.textContent).toBe('GitHub')
  })
})

describe('bringing them from the computer', () => {
  const bring = (): Promise<void> => click(label('Trazer do computador'))

  it('says so while the harnesses are still being read', async () => {
    answers['harnessMcps'] = () => new Promise(() => {})
    await show()
    await bring()
    expect(text(dialog())).toContain('Procurando servidores MCP')
  })

  it('says so when the harnesses cannot be read, instead of looking forever or finding none', async () => {
    answers['harnessMcps'] = () => Promise.reject(new Error('disconnected'))
    await show()
    await bring()
    expect(text(dialog())).toContain('Não consegui procurar os servidores MCP')
    expect(text(dialog())).not.toContain('Procurando servidores MCP')
    expect(text(dialog())).not.toContain('Nenhum servidor MCP encontrado')
  })

  it('with none set up in any harness, says what it imports and how to add one', async () => {
    await show()
    await bring()
    expect(text(dialog())).toContain('Nenhum servidor MCP encontrado')
    expect(text(dialog())).toContain('Claude Code, Codex')
    expect(text(dialog())).toContain('Conector personalizado')
  })
})
