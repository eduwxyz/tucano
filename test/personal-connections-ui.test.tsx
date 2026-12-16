// Connector accounts that are the team's or each person's, in Completo: the Connectors page in two groups, what
// an admin sees of one that is each person's (who connected, never the account) and picks (whose it is), what
// someone who isn't an admin gets (their own accounts, the team's to read), and the agent's Ferramentas rows.
// With one person nothing of it shows.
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
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), patchAgent: vi.fn(), saveAgent: vi.fn(async () => {}), ensureTuca: vi.fn(() => new Promise(() => {})) }
})
// The core, as the page reaches it: every method asked, and what each one answers.
let answers: Record<string, (p: unknown) => unknown> = {}
const call = vi.fn(async (method: string, p?: unknown): Promise<unknown> => (answers[method] ? answers[method](p) : method === 'ownApp' ? { redirectUrl: '' } : ['harnessMcps', 'installedApps', 'openApps'].includes(method) ? [] : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({ ...(await original<object>()), confirmDialog: vi.fn(async () => true) }))
vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
const { getState, openDialog } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { ConnectorsPage, AgentPage } = await import('../src/renderer/src/components/Pages')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia Souza', role: 'member', about: '' }
const marcos: Person = { id: 'marcos', name: 'Marcos Lima', role: 'member', about: '' }
const ana: Agent = { id: 'a1', name: 'Ana', handle: 'ana', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: { t1: 'read_write', g1: 'read_write' }, memory: 'auto', computer: false, archived: false }
const tool = { name: 'list_tasks', description: '', cls: 'read' as const, enabled: true, highRisk: false, isNew: false }

// As an admin reads them (People.connectorFor): who connected each one that is each person's, and their own account.
const tasks: Connector = { id: 't1', name: 'Tarefas', kind: 'stdio', command: 'node', args: ['tasks.js'], auth: 'none', status: 'connected', tools: [tool] }
const gmail: Connector = { id: 'g1', name: 'Gmail', kind: 'remote', url: 'https://mail.example/mcp', auth: 'oauth', scope: 'person', status: 'disconnected', tools: [tool], people: ['renata', 'julia'], mine: { status: 'connected' } }
const agenda: Connector = { id: 'c1', name: 'Agenda', kind: 'remote', url: 'https://agenda.example/mcp', auth: 'oauth', scope: 'person', status: 'disconnected', tools: [], people: [] }
const notes: Connector = { id: 'n1', name: 'Notas', kind: 'remote', url: 'https://notas.example/mcp', auth: 'token', scope: 'person', status: 'disconnected', tools: [], people: [] }
// As a member reads them: no address, no one else's account, only their own.
const forMember = (c: Connector, mine?: Connector['mine']): Connector => ({ id: c.id, name: c.name, kind: c.kind, auth: c.auth, status: c.status, tools: c.tools, ...(c.scope ? { scope: c.scope } : {}), ...(mine ? { mine } : {}) })

let root: Root
const show = async (node: ReactNode, s: Partial<State>): Promise<void> => {
  fake = { ...getState(), ready: true, people: [renata, julia, marcos], you: 'renata', agents: [ana], connectors: [tasks, gmail, agenda, notes], tabs: { agent: 'ferramentas' }, computers: [], isolatedComputers: true, ...s }
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const rerender = async (node: ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (el: Element | Document = document): string => (el instanceof window.Element ? el.textContent : document.body.textContent) ?? ''
const group = (title: string): Element => [...document.querySelectorAll('.catalog__group')].find((g) => g.querySelector('h3')?.textContent?.startsWith(title))!
const card = (name: string): Element => [...document.querySelectorAll('.catalog__card, .table__row')].find((c) => c.querySelector('strong')?.textContent === name)!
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
const asked = (method: string): unknown[] => call.mock.calls.filter((c) => c[0] === method).map((c) => c[1])

beforeEach(() => {
  root = createRoot(document.getElementById('root')!)
  answers = {}
  openDialog(null)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the Connectors page, for an admin', () => {
  it('what is added reads in two groups: the team’s, and each person’s', async () => {
    await show(<ConnectorsPage />, {})
    expect(group('Conectados')).toBeUndefined()
    expect(group('Do time').querySelector('h3')!.textContent).toBe('Do time 1')
    expect(text(group('Do time'))).toContain('Um admin conecta; os agentes usam em qualquer trabalho, e nos canais.')
    expect(text(group('Do time'))).toContain('Tarefas')
    expect(group('De cada pessoa').querySelector('h3')!.textContent).toBe('De cada pessoa 3')
    expect(text(group('De cada pessoa'))).toContain('Cada pessoa conecta a sua.')
    expect(text(group('De cada pessoa'))).toContain('nunca o que está na conta de cada uma')
    expect(text(group('De cada pessoa'))).not.toContain('Tarefas')
    // Adding is in the Marketplace, a click away: the whole store, a custom server and the harnesses' ones.
    await click(button('Conectar'))
    expect(getState().tabs['connectors']).toBe('market')
    await show(<ConnectorsPage />, { tabs: { connectors: 'market' } })
    expect(button('Adicionar personalizado')).toBeTruthy()
    expect(button('Importar MCP')).toBeTruthy()
  })

  it('one that is each person’s says how many connected and how my own is, and never reads as broken', async () => {
    await show(<ConnectorsPage />, {})
    expect(text(card('Gmail'))).toContain('2 de 3 pessoas conectaram')
    expect(text(card('Gmail'))).toContain('A minha: conectada')
    expect(button('Conectar a minha', card('Gmail'))).toBeUndefined()
    expect(text(card('Agenda'))).toContain('0 de 3 pessoas conectaram')
    expect(button('Conectar a minha', card('Agenda'))).toBeTruthy()
    // Its own status is always "disconnected" (it has no team account): never shown, never asked to authorize.
    expect(text(group('De cada pessoa'))).not.toMatch(/desconectado|precisa autorizar|não conectou/)
    expect(button('Autorizar', group('De cada pessoa'))).toBeUndefined()
  })

  it('"Conectar a minha" connects my own account, and on a server opens the sign-in page it is handed', async () => {
    answers['connectMyAccount'] = () => ({ url: 'https://login.example/authorize?state=x' })
    await show(<ConnectorsPage />, {})
    await click(button('Conectar a minha', card('Agenda')))
    expect(asked('connectMyAccount')).toEqual([{ id: 'c1' }])
    expect(asked('authorizeConnector')).toEqual([]) // never the team's sign-in
    expect(getState().dialog).toEqual({ kind: 'oauth', id: 'c1', url: 'https://login.example/authorize?state=x' })
  })

  it('on a desktop the core opens the browser itself: nothing to open here, and a refusal shows on the card', async () => {
    answers['connectMyAccount'] = () => ({})
    await show(<ConnectorsPage />, {})
    await click(button('Conectar a minha', card('Agenda')))
    expect(getState().dialog).toBeNull()
    answers['connectMyAccount'] = () => Promise.reject(new Error('Esse conector não existe mais.'))
    await click(button('Conectar a minha', card('Agenda')))
    expect(text(card('Agenda'))).toContain('Esse conector não existe mais.')
  })

  it('one that takes a token opens its page, where mine is pasted', async () => {
    await show(<ConnectorsPage />, {})
    await click(button('Conectar a minha', card('Notas')))
    expect(asked('connectMyAccount')).toEqual([])
    const page = document.querySelector('[role="dialog"][aria-label="Notas"]')!
    await type(page.querySelector('input[aria-label="Seu token de Notas"]')!, ' tok-renata ')
    await act(async () => void page.querySelector('form.my-account__token')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
    expect(asked('setMyConnectorToken')).toEqual([{ id: 'n1', token: ' tok-renata ' }])
    expect(asked('setConnectorToken')).toEqual([]) // never the team's token
  })

  it('with one person nothing changes: one list, no groups', async () => {
    await show(<ConnectorsPage />, { people: [renata], connectors: [tasks] })
    expect(document.querySelectorAll('.catalog__group h3')).toHaveLength(0)
    expect(card('Tarefas')).toBeTruthy()
    expect(group('Do time')).toBeUndefined()
    expect(group('De cada pessoa')).toBeUndefined()
    expect(text()).not.toMatch(/Conectar a minha|A minha:/)
    await click(card('Tarefas'))
    expect(text(document.querySelector('[role="dialog"]')!)).not.toContain('De quem é a conta')
  })

  it('a service that will be each person’s is added, not signed in to: it says so, and only adds', async () => {
    answers['addConnector'] = () => 'new1'
    await show(<ConnectorsPage />, { connectors: [tasks], tabs: { connectors: 'market' } })
    const composio = [...document.querySelectorAll('.catalog__card')].find((c) => c.querySelector('strong')?.textContent === 'Composio')!
    expect(button('Adicionar', composio)).toBeTruthy()
    await click(button('Adicionar', composio))
    const setup = document.querySelector('[role="dialog"][aria-label="Composio"]')!
    expect(text(setup)).toContain('Aqui ele é de cada pessoa: adicionar não conecta a conta de ninguém.')
    expect(button('Entendi, adicionar', setup)).toBeTruthy()
    await act(async () => void setup.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
    await act(async () => new Promise((r) => setTimeout(r, 5)))
    expect(asked('addConnector')).toHaveLength(1)
    expect(call.mock.calls.map((c) => c[0]).filter((m) => /authorize|connectMy/i.test(m))).toEqual([])
    // Alone, the same service connects as always.
    await show(<ConnectorsPage />, { people: [renata], connectors: [tasks], tabs: { connectors: 'market' } })
    expect(button('Conectar', [...document.querySelectorAll('.catalog__card')].find((c) => c.querySelector('strong')?.textContent === 'Composio')!)).toBeTruthy()
  })
})

describe('a connector’s page, for an admin', () => {
  const open = async (name: string): Promise<Element> => {
    await click(card(name))
    return document.querySelector(`[role="dialog"][aria-label="${name}"]`)!
  }
  const picked = (page: Element): string => [...page.querySelectorAll('.connector-whose [role="radio"]')].filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.textContent).join()

  it('one that is each person’s: who connected theirs, my own account, and nothing of a team account', async () => {
    await show(<ConnectorsPage />, {})
    const page = await open('Gmail')
    expect(picked(page)).toBe('De cada pessoa')
    expect(text(page)).toContain('Cada pessoa conecta a sua. O agente usa a conta de quem pediu, numa conversa só dessa pessoa.')
    expect(text(page)).toContain('Nos canais os agentes usam só os conectores do time. Uma conta da empresa neste serviço entra como outro conector, do time.')
    expect(text(page)).toContain('Quem conectou a sua2 de 3')
    expect([...page.querySelectorAll('.connector-whose__people .tag')].map((t) => t.textContent)).toEqual(['Renata Costa', 'Júlia Souza'])
    expect(text(page)).toContain('Falta Marcos Lima. O agente pede a conexão a cada um quando precisar. Você vê quem conectou, nunca a conta.')
    expect(text(page)).toContain('A minha conta')
    expect(text(page)).toContain('A minha: conectada')
    expect(button('Desconectar', page)).toBeTruthy()
    // No team account on it: no state of one, no sign-in, no reconnect, no "Conta do time".
    expect(text(page)).not.toMatch(/desconectado|Conta do time/)
    expect(button('Autorizar no navegador', page)).toBeUndefined()
    expect(button('Conectar de novo', page)).toBeUndefined()
    expect(button('Atualizar ferramentas', page)).toBeUndefined()
    // Its tools stay the admin's to class.
    expect(text(page)).toContain('list_tasks')
    await click(button('Desconectar', page))
    expect(asked('disconnectMyAccount')).toEqual([{ id: 'g1' }])
  })

  it('whose it is: the control asks the core, and shows why when it refuses', async () => {
    const why = 'Um conector que roda um comando usa as mesmas variáveis pra todo mundo, então por enquanto ele só pode ser do time.'
    answers['setConnectorScope'] = () => Promise.reject(new Error(`Error invoking remote method 'rpc': Error: ${why}`))
    await show(<ConnectorsPage />, {})
    const page = await open('Tarefas')
    expect(picked(page)).toBe('Do time')
    expect(text(page)).toContain('Uma conta só. Os agentes usam a mesma pra qualquer pessoa que pedir, e nos canais.')
    expect(text(page)).not.toContain('Quem conectou a sua')
    // The team's stays as it was: its state and its buttons.
    expect(text(page)).toContain('conectado')
    expect(button('Atualizar ferramentas', page)).toBeTruthy()
    await click(button('De cada pessoa', page))
    expect(asked('setConnectorScope')).toEqual([{ id: 't1', scope: 'person' }])
    expect(page.querySelector('.connector-whose .note--error')!.textContent).toBe(why)
    // Back to the one it already is: nothing to ask.
    await click(button('Do time', page))
    expect(asked('setConnectorScope')).toHaveLength(1)
  })

  it('from each person’s to the team’s', async () => {
    await show(<ConnectorsPage />, {})
    const page = await open('Agenda')
    await click(button('Do time', page))
    expect(asked('setConnectorScope')).toEqual([{ id: 'c1', scope: 'team' }])
    expect(page.querySelector('.connector-whose .note--error')).toBeNull()
  })
})

describe('the Connectors page, for someone who isn’t an admin', () => {
  const mine = [forMember(tasks), forMember(gmail, { status: 'connected' }), forMember(agenda), forMember(notes, { status: 'error', error: 'O servidor recusou o token.' })]

  it('"Minhas", to connect and take off, then the team’s to read: nothing that is the admins’', async () => {
    await show(<ConnectorsPage />, { you: 'julia', connectors: mine })
    expect(group('Minhas').querySelector('h3')!.textContent).toBe('Minhas 1 de 3')
    expect(text(group('Minhas'))).toContain('Só você vê. Um agente só usa num trabalho que você pediu, numa conversa só sua.')
    expect(text(group('Minhas'))).toContain('Num canal os agentes não usam as suas contas')
    expect(text(card('Gmail'))).toContain('A minha: conectada')
    expect(button('Desconectar', card('Gmail'))).toBeTruthy()
    expect(text(card('Agenda'))).toContain('A minha: não conectada')
    expect(button('Conectar a minha', card('Agenda'))).toBeTruthy()
    // Her own account's error is hers to read.
    expect(text(card('Notas'))).toContain('A minha: não conectou')
    expect(text(card('Notas'))).toContain('O servidor recusou o token.')
    expect(group('Do time').querySelector('h3')!.textContent).toBe('Do time 1')
    expect(text(group('Do time'))).toContain('Só um admin conecta e muda.')
    expect(text(card('Tarefas'))).toContain('conectado')
    expect(card('Tarefas').querySelector('button')).toBeNull()
    // No one else's accounts, no adding, no store, no page of a connector.
    expect(text()).not.toMatch(/pessoas conectaram|Quem conectou/)
    expect(button('Adicionar personalizado')).toBeUndefined()
    expect(document.querySelector('.catalog__search')).toBeNull()
    await click(card('Gmail'))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    // And nothing was asked of the core that only an admin may ask.
    expect(call).not.toHaveBeenCalled()
  })

  it('connects her own account (the sign-in page opens here), disconnects it, and pastes her own token', async () => {
    answers['connectMyAccount'] = () => ({ url: 'https://login.example/authorize?state=j' })
    await show(<ConnectorsPage />, { you: 'julia', connectors: mine })
    await click(button('Conectar a minha', card('Agenda')))
    expect(asked('connectMyAccount')).toEqual([{ id: 'c1' }])
    expect(getState().dialog).toEqual({ kind: 'oauth', id: 'c1', url: 'https://login.example/authorize?state=j' })
    await click(button('Desconectar', card('Gmail')))
    expect(asked('disconnectMyAccount')).toEqual([{ id: 'g1' }])
    await type(card('Notas').querySelector('input[type="password"]')!, 'tok-julia')
    await act(async () => void card('Notas').querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
    expect(asked('setMyConnectorToken')).toEqual([{ id: 'n1', token: 'tok-julia' }])
    expect(call.mock.calls.map((c) => c[0]).sort()).toEqual(['connectMyAccount', 'disconnectMyAccount', 'setMyConnectorToken'])
  })

  it('a server that runs here is connected while at rest: it only starts when her account is used', async () => {
    const builtin = forMember({ ...agenda, kind: 'stdio', auth: 'none' }, { status: 'disconnected' })
    await show(<ConnectorsPage />, { you: 'julia', connectors: [builtin] })
    expect(text(card('Agenda'))).toContain('A minha: conectada')
    expect(button('Conectar a minha', card('Agenda'))).toBeUndefined()
  })

  it('with no connector that is each person’s, the page she had', async () => {
    await show(<ConnectorsPage />, { you: 'julia', connectors: [forMember(tasks)] })
    expect(group('Minhas')).toBeUndefined()
    expect(text()).toContain('Tarefas')
    expect(text()).toContain('Só um admin adiciona, autoriza ou muda conectores.')
  })
})

describe('an agent’s Ferramentas', () => {
  const row = (name: string): Element => [...document.querySelectorAll('.lrow')].find((r) => r.querySelector('.lrow__channel')?.textContent?.includes(name))!

  it('each connector says whose its account is, and one that is each person’s whose account the agent uses', async () => {
    await show(<AgentPage id="a1" />, {})
    expect(row('Tarefas').querySelector('.tag')!.textContent).toBe('do time')
    expect(row('Tarefas').querySelector('.lrow__sub')!.textContent).toBe('1 ferramentas')
    expect(row('Gmail').querySelector('.tag')!.textContent).toBe('de cada pessoa')
    expect(row('Gmail').querySelector('.lrow__sub')!.textContent).toBe('A conta de quem pediu · 2 de 3 pessoas conectaram')
    // The level is still picked per connector, whoever's account it is.
    expect([...row('Gmail').querySelectorAll('[role="radio"] strong')].map((b) => b.textContent)).toEqual(['Sem acesso', 'Ler', 'Ler e escrever'])
    expect(text()).toContain('Num conector de cada pessoa, Ana usa a conta de quem pediu, e só numa conversa só dessa pessoa. Num canal, usa o que é do time.')
  })

  it('with one person: no tag, no paragraph', async () => {
    await show(<AgentPage id="a1" />, { people: [renata], connectors: [tasks] })
    expect(row('Tarefas').querySelector('.tag')).toBeNull()
    expect(text()).not.toContain('Num conector de cada pessoa')
    await rerender(<div />)
  })
})
