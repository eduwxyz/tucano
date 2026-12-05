// A person's own profile of an agent's browser in the conversation, in Completo: the step that says whose profile
// it ran in ("seu perfil", where a connector's says "sua conta"), and the click that waits for them alone, which
// says so about the profile and not about an account. The same card shows in "Pra você".
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Approval, Conversation, Message, Person, Settings, Step } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { BROWSER_TOOL_NAMES } from '../src/core/browser'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(document, { oninput: null })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: vi.fn(), openThread: vi.fn(), voiceStatus: vi.fn(() => new Promise(() => {})) }
})
const call = vi.fn(async (method: string, _p?: unknown): Promise<unknown> => (method === 'harnessMcps' ? [] : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { ApprovalCard, RunSteps } = await import('../src/renderer/src/components/Conversation')
const { InboxPage } = await import('../src/renderer/src/components/Pages')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia Souza', role: 'member', about: '' }
const ana: Agent = { id: 'a1', name: 'Ana', handle: 'ana', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, browser: true, archived: false, owner: 'renata' }
const channel: Conversation = { id: 'ch', kind: 'channel', name: 'atendimento', members: ['a1'], createdAt: 0 }
const dm: Conversation = { id: 'dm-julia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'julia', createdAt: 0 }

// A click that waits in Júlia's own profile, as the runner makes it (account: whose profile).
const click_ = (extra: Partial<Approval> = {}): Approval => ({
  id: 'ap1', hash: 'h', agentId: 'a1', conversationId: 'dm-julia', messageId: 'm1', connectorId: 'navegador', connectorName: 'Navegador', tool: 'navegador_clicar',
  args: { alvo: 'Publicar', url: 'https://studio.example/video' }, why: 'Você pediu pra publicar o vídeo.', highRisk: true, state: 'pending', createdAt: 1_000, expiresAt: Date.now() + 3_600_000, requestedBy: 'julia', account: 'julia', ...extra
})

let root: Root
const as = (you: string, s: Partial<State> = {}): void => {
  const me = [renata, julia].find((p) => p.id === you)!.name
  fake = { ...real.getState(), ready: true, people: [renata, julia], you, me: { name: me, initials: real.initials(me) }, agents: [ana], conversations: [channel, dm], connectors: [], messages: {}, approvals: [], delegations: [], inbox: { approvals: [], questions: [] }, settings: { ...real.getState().settings, sidebarParts: undefined, stepsOpen: true } as Settings, ...s } as State // every step open while it works, the account each ran on in its row
}
const render = async (node: ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (): string => document.body.textContent ?? ''
const buttons = (): string[] => [...document.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '')
const button = (label: string): HTMLElement => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLElement
const route = (): (string | null)[] => [...document.querySelectorAll('.approval__route .tag')].map((t) => t.textContent)

beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
  real.openDialog(null)
  as('julia')
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('a step of the browser that ran in a person’s own profile', () => {
  const step = (id: string, extra: Partial<Step>): Step => ({ id, label: 'Abriu', detail: 'rotasul.example', status: 'done', ...extra })
  const working = (steps: Step[]): Message => ({ id: 'm1', conversationId: 'dm-julia', author: { kind: 'agent', id: 'a1' }, text: '', at: Date.now(), run: { status: 'working', browser: true, steps } })
  const chips = (): { text: string; title: string | null }[] => [...document.querySelectorAll('.step__account')].map((c) => ({ text: c.textContent ?? '', title: c.getAttribute('title') }))
  const mixed = working([
    step('s1', { tool: 'navegador_abrir', account: 'julia' }),
    step('s2', { label: 'gmail · search_messages', detail: undefined, tool: 'search_messages', account: 'julia' }),
    step('s3', { label: 'Clicou', detail: '"Minhas remessas"', tool: 'navegador_clicar' }),
    step('s4', { label: 'Aprovado', detail: 'Executou.', tool: 'navegador_clicar', account: 'julia' })
  ])

  it('says "seu perfil" to them, where a connector’s step says "sua conta"', async () => {
    await render(<RunSteps message={mixed} />)
    expect(chips()).toEqual([
      { text: 'seu perfil', title: 'Rodou no seu perfil do navegador, não no do time' },
      { text: 'sua conta', title: 'Esta chamada rodou na conta da própria pessoa, não na do time' },
      { text: 'seu perfil', title: 'Rodou no seu perfil do navegador, não no do time' }
    ])
    // The step that ran in the team's profile says nothing.
    expect(document.querySelectorAll('.step')[2]!.querySelector('.step__account')).toBeNull()
  })

  it('names whose it is to anyone else', async () => {
    as('renata')
    await render(<RunSteps message={mixed} />)
    expect(chips().map((c) => c.text)).toEqual(['perfil de Júlia', 'conta de Júlia', 'perfil de Júlia'])
    expect(chips()[0]!.title).toBe('Rodou no perfil da própria pessoa no navegador, não no do time')
  })

  it('every tool of the browser is told by its name', () => {
    // The chip tells a browser step by the prefix every one of its tools has.
    for (const name of BROWSER_TOOL_NAMES) expect(name.startsWith('navegador_'), name).toBe(true)
  })
})

describe('a click that waits in a person’s own profile', () => {
  it('is theirs alone, and says so about the profile', async () => {
    as('julia', { approvals: [click_()] })
    await render(<ApprovalCard approval={click_()} />)
    expect(route()).toEqual(['Pedido seu', 'É no seu perfil do navegador: só você decide'])
    expect(text()).not.toContain('A conta é')
    expect(text()).toContain('Nenhum admin nem o dono de Ana aprova no seu lugar.')
    expect(buttons().some((b) => b.includes('sempre permitir'))).toBe(false)
    expect(button('Recusar')).toBeTruthy()
  })

  it('anyone else has nothing to decide, and reads whose profile it is', async () => {
    as('renata')
    await render(<ApprovalCard approval={click_()} />)
    expect(route()).toEqual(['Pedido de Júlia Souza', 'É no perfil de Júlia Souza: só Júlia Souza decide'])
    expect(text()).toContain('É no perfil de Júlia Souza: só Júlia Souza decide.')
    expect(text()).not.toContain('A conta é')
    expect(text()).not.toContain('aprova no seu lugar')
    expect(buttons()).not.toContain('Recusar')
  })

  it('in the team’s profile it goes to whoever looks after the agent, as before', async () => {
    as('renata')
    await render(<ApprovalCard approval={click_({ account: undefined, conversationId: 'ch' })} />)
    expect(route()).toEqual(['Pedido de Júlia Souza', 'Vai pra você, dono de Ana'])
    expect(text()).not.toMatch(/perfil|A conta é/)
    expect(button('Recusar')).toBeTruthy()
  })

  it('a call on their own connector account still speaks of the account', async () => {
    await render(<ApprovalCard approval={click_({ connectorId: 'g1', connectorName: 'Gmail', tool: 'send_message', args: { to: 'otavio@mercado.example' } })} />)
    expect(route()).toEqual(['Pedido seu', 'A conta é sua: só você decide'])
    expect(text()).not.toContain('perfil')
  })

  it('"Pra você" shows the same card', async () => {
    as('julia', { approvals: [click_()], inbox: { approvals: [click_()], questions: [] } })
    await render(<InboxPage />)
    expect(route()).toContain('É no seu perfil do navegador: só você decide')
  })
})
