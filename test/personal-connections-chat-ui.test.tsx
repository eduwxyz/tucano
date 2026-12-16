// A person's own account in the conversation, in Completo: the step that says whose account a call ran on, the
// approval that is theirs alone (and is never allowed for good), the card that asks them to connect an account
// (connected there, never approved), the same card in "Pra você", and the line a channel keeps when the agent
// goes on in its DM with whoever asked: everyone reads it, only that person opens it.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECT_ACCOUNT, type Agent, type Approval, type Connector, type Conversation, type Delegation, type DelegationRef, type Message, type Person, type Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(document, { oninput: null })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const navigate = vi.fn()
const openThread = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: (v: unknown) => navigate(v), openThread: (id: unknown) => openThread(id), voiceStatus: vi.fn(() => new Promise(() => {})) }
})
let answers: Record<string, (p: unknown) => unknown> = {}
const call = vi.fn(async (method: string, p?: unknown): Promise<unknown> => (answers[method] ? answers[method](p) : method === 'harnessMcps' ? [] : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { ApprovalCard, MessageRow, RunSteps } = await import('../src/renderer/src/components/Conversation')
const { InboxPage } = await import('../src/renderer/src/components/Pages')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia Souza', role: 'member', about: '' }
const marcos: Person = { id: 'marcos', name: 'Marcos Lima', role: 'member', about: '' }
const ana: Agent = { id: 'a1', name: 'Ana', handle: 'ana', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'renata' }
const channel: Conversation = { id: 'ch', kind: 'channel', name: 'atendimento', members: ['a1'] }
const dm: Conversation = { id: 'dm-julia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'julia' }
const agenda: Connector = { id: 'c1', name: 'Agenda', kind: 'remote', auth: 'oauth', scope: 'person', status: 'disconnected', tools: [] }
const notes: Connector = { id: 'n1', name: 'Notas', kind: 'remote', auth: 'token', scope: 'person', status: 'disconnected', tools: [] }

const approval = (extra: Partial<Approval> = {}): Approval => ({
  id: 'ap1', hash: 'h', agentId: 'a1', conversationId: 'dm-julia', messageId: 'm1', connectorId: 'g1', connectorName: 'Gmail', tool: 'send_message',
  args: { to: 'otavio@mercado.example' }, why: 'Você pediu pra enviar.', highRisk: false, state: 'pending', createdAt: 1_000, expiresAt: Date.now() + 3_600_000, requestedBy: 'julia', ...extra
})
const request = (extra: Partial<Approval> = {}): Approval =>
  approval({ connectorId: 'c1', connectorName: 'Agenda', tool: CONNECT_ACCOUNT, args: {}, why: 'Pra remarcar a sua reunião eu preciso da sua agenda.', account: 'julia', ...extra })

let root: Root
const as = (you: string, s: Partial<State> = {}): void => {
  const me = [renata, julia, marcos].find((p) => p.id === you)!.name // as the store keeps it: this window's own name
  fake = { ...real.getState(), ready: true, people: [renata, julia, marcos], you, me: { name: me, initials: real.initials(me) }, agents: [ana], conversations: [channel, dm], connectors: [agenda, notes], messages: {}, approvals: [], delegations: [], inbox: { approvals: [], questions: [] }, settings: { ...real.getState().settings, sidebarParts: undefined, stepsOpen: true } as Settings, ...s } as State // every step open while it works, the account each ran on in its row
}
const render = async (node: ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (): string => document.body.textContent ?? ''
const button = (label: string): HTMLElement => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLElement
const buttons = (): string[] => [...document.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '')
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
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
  answers = {}
  real.openDialog(null)
  as('julia')
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('a step that ran on a person’s own account', () => {
  const working = (account?: string): Message => ({
    id: 'm1', conversationId: 'dm-julia', author: { kind: 'agent', id: 'a1' }, text: '', at: Date.now(),
    run: { status: 'working', steps: [{ id: 's1', label: 'gmail · search_messages', status: 'done', ...(account ? { account } : {}) }, { id: 's2', label: 'tarefas · list_tasks', status: 'done' }] }
  })
  const chips = (): string[] => [...document.querySelectorAll('.step__account')].map((c) => c.textContent ?? '')

  it('says "sua conta" to that person, on that step alone', async () => {
    await render(<RunSteps message={working('julia')} />)
    expect(chips()).toEqual(['sua conta'])
    expect(document.querySelectorAll('.step')[0]!.textContent).toContain('sua conta')
    expect(document.querySelectorAll('.step')[1]!.textContent).not.toContain('conta')
  })

  it('names whose it is to anyone else, and says nothing on the team’s account', async () => {
    as('renata')
    await render(<RunSteps message={working('julia')} />)
    expect(chips()).toEqual(['conta de Júlia'])
    await render(<RunSteps message={working()} />)
    expect(chips()).toEqual([])
  })
})

describe('an approval on a person’s own account', () => {
  it('is theirs alone: it says so, and is never offered for good', async () => {
    as('julia', { approvals: [approval({ account: 'julia' })] })
    await render(<ApprovalCard approval={approval({ account: 'julia' })} />)
    expect([...document.querySelectorAll('.approval__route .tag')].map((t) => t.textContent)).toEqual(['Pedido seu', 'A conta é sua: só você decide'])
    expect(text()).toContain('Nenhum admin nem o dono de Ana aprova no seu lugar.')
    expect(buttons()).toContain('Aprovar')
    expect(buttons()).toContain('Recusar')
    expect(buttons().some((b) => b.includes('sempre permitir'))).toBe(false)
    await click(button('Aprovar'))
    expect(asked('decideApproval')).toEqual([{ id: 'ap1', decision: 'approved', reason: undefined, always: undefined }])
  })

  it('the same call on the team’s account still offers it', async () => {
    as('renata')
    await render(<ApprovalCard approval={approval()} />)
    expect(buttons()).toContain('Aprovar e sempre permitir')
    expect(text()).not.toContain('A conta é')
  })

  it('a runner’s batch on a personal account has no "always" either', async () => {
    const batch = { connectorId: 'cmp', connectorName: 'Composio', tool: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: {} }] } }
    await render(<ApprovalCard approval={approval({ ...batch, account: 'julia' })} />)
    expect(buttons()).toContain('Aprovar')
    expect(buttons().some((b) => b.includes('sempre permitir'))).toBe(false)
    as('renata')
    await render(<ApprovalCard approval={approval(batch)} />)
    expect(buttons()).toContain('Aprovar e sempre permitir GMAIL_SEND_EMAIL')
  })

  it('anyone else has nothing to decide: it is that person’s, even over an admin', async () => {
    as('renata')
    await render(<ApprovalCard approval={approval({ account: 'julia' })} />)
    expect(buttons()).not.toContain('Aprovar')
    expect(buttons()).not.toContain('Recusar')
    expect(text()).toContain('A conta é de Júlia Souza: só Júlia Souza decide')
  })
})

describe('the card that asks a person to connect their account', () => {
  it('names the connector and the agent’s reason, and is connected there: nothing to approve', async () => {
    await render(<ApprovalCard approval={request()} />)
    expect(document.querySelector('.connect-account')).not.toBeNull()
    expect(document.querySelector('.connect-account__title')!.textContent).toBe('Agenda · a sua conta')
    expect(document.querySelector('.connect-account .catalog__logo')).not.toBeNull()
    expect(text()).toContain('Pra remarcar a sua reunião eu preciso da sua agenda.')
    expect(text()).toContain('Esperando você')
    expect(buttons()).toEqual(['Conectar a minha conta', 'Agora não'])
  })

  it('"Conectar a minha conta" connects in the card’s name, and opens the sign-in page it is handed', async () => {
    answers['connectMyAccount'] = () => ({ url: 'https://login.example/authorize?state=j' })
    await render(<ApprovalCard approval={request()} />)
    await click(button('Conectar a minha conta'))
    expect(asked('connectMyAccount')).toEqual([{ id: 'c1', approval: 'ap1' }])
    expect(asked('decideApproval')).toEqual([]) // never approved by hand: the core settles it when the account connects
    expect(real.getState().dialog).toEqual({ kind: 'oauth', id: 'c1', url: 'https://login.example/authorize?state=j' })
    expect(text()).toContain('este card fecha sozinho quando a conta conectar')
  })

  it('says why when the core refuses (a request that is gone)', async () => {
    answers['connectMyAccount'] = () => Promise.reject(new Error('Esse pedido não existe mais.'))
    await render(<ApprovalCard approval={request()} />)
    await click(button('Conectar a minha conta'))
    expect(document.querySelector('.connect-account .note--error')!.textContent).toBe('Esse pedido não existe mais.')
    expect(real.getState().dialog).toBeNull()
  })

  it('one that takes a token asks for mine right there', async () => {
    await render(<ApprovalCard approval={request({ connectorId: 'n1', connectorName: 'Notas' })} />)
    expect(button('Conectar a minha conta').hasAttribute('disabled')).toBe(true)
    await type(document.querySelector('input[aria-label="Seu token de Notas"]')!, 'tok-julia')
    await act(async () => void document.querySelector('.connect-account form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
    expect(asked('setMyConnectorToken')).toEqual([{ id: 'n1', token: 'tok-julia', approval: 'ap1' }])
    expect(asked('connectMyAccount')).toEqual([])
  })

  it('"Agora não" puts it off, as a refusal the agent hears', async () => {
    await render(<ApprovalCard approval={request()} />)
    await click(button('Agora não'))
    expect(asked('decideApproval')).toEqual([{ id: 'ap1', decision: 'refused', reason: undefined, always: undefined }])
    expect(asked('connectMyAccount')).toEqual([])
  })

  it('settled, it says how: connected, left for later, or expired, with nothing left to press', async () => {
    await render(<ApprovalCard approval={request({ state: 'approved', decidedBy: 'julia', decidedAt: 2_000, outcome: 'Conta ligada.' })} />)
    expect(text()).toContain('Conta conectada')
    expect(text()).toContain('Você conectou a sua conta. Ana segue com ela.')
    expect(buttons()).toEqual([])
    await render(<ApprovalCard approval={request({ state: 'refused', decidedBy: 'julia' })} />)
    expect(text()).toContain('Agora não')
    expect(text()).toContain('Você deixou pra depois. Ana segue sem a sua conta.')
    expect(buttons()).toEqual([])
    await render(<ApprovalCard approval={request({ state: 'expired' })} />)
    expect(text()).toContain('Expirado')
    expect(text()).toContain('Expirou sem a conta conectada')
    expect(buttons()).toEqual([])
  })

  it('under the reply that asked, a settled one folds into a line that says the same', async () => {
    const done = request({ state: 'approved', decidedBy: 'julia', decidedAt: 2_000, outcome: 'Conta ligada.' })
    const reply: Message = { id: 'm1', conversationId: 'dm-julia', author: { kind: 'agent', id: 'a1' }, text: 'Preciso da sua agenda.', at: 1, run: { status: 'done', steps: [], approvalId: 'ap1' } }
    as('julia', { approvals: [done], messages: { 'dm-julia': [reply] } })
    await render(<MessageRow message={reply} grouped={false} />)
    expect(document.querySelector('.approval-line__state')!.textContent).toBe('Conta conectada')
    expect(document.querySelector('.approval-line__what')!.textContent).toContain('a conta do Agenda')
    expect(text()).not.toContain('Aprovado')
  })

  it('"Pra você" shows the same card, never a generic Approve', async () => {
    const waiting = request()
    as('julia', { approvals: [waiting], inbox: { approvals: [waiting], questions: [] } })
    await render(<InboxPage />)
    expect(text()).toContain('Aprovações · 1')
    expect(document.querySelector('.approval-slot .connect-account')).not.toBeNull()
    expect([...document.querySelectorAll('.approval-slot .approval button')].map((b) => b.textContent?.trim())).toEqual(['Conectar a minha conta', 'Agora não'])
    expect(buttons()).not.toContain('Aprovar')
    await click(button('Conectar a minha conta'))
    expect(asked('connectMyAccount')).toEqual([{ id: 'c1', approval: 'ap1' }])
  })
})

describe('the agent going on in its DM with whoever asked', () => {
  const ref: DelegationRef = { id: 'dl1', to: 'a1', conversationId: 'dm-julia', rootId: 'r1', private: true, person: 'julia' }
  // What the core sends of it: whole to Júlia, whose DM it is; the bare line to whoever reads only the channel.
  const whole = (state: Delegation['state'] = 'open'): Delegation => ({ id: 'dl1', from: 'a1', to: 'a1', conversationId: 'dm-julia', rootId: 'r1', originConversationId: 'ch', originThreadId: 'p1', originMessageId: 'h1', requestedBy: 'julia', text: 'remarcar a reunião com o Sr. Otávio', state, private: true, createdAt: 1 })
  const bare = (state: Delegation['state'] = 'open'): Delegation => ({ ...whole(state), text: '' })
  const handed: Message = { id: 'h1', conversationId: 'ch', threadId: 'p1', author: { kind: 'agent', id: 'a1' }, text: 'Isso mexe na sua agenda, que é de cada pessoa. Segui na nossa DM.', at: 2, run: { status: 'done', steps: [], delegations: [ref] } }
  const ended: Message = { id: 'e1', conversationId: 'ch', threadId: 'p1', author: { kind: 'agent', id: 'a1' }, text: 'Pronto. O resultado está na minha conversa com Júlia Souza.', at: 3, run: { status: 'done', steps: [], delegation: ref } }
  const line = (): Element | null => document.querySelector('.delegation-chip--private')

  it('someone else in the channel reads the line, and gets no way in', async () => {
    as('marcos', { conversations: [channel], delegations: [bare()], messages: { ch: [handed] } })
    await render(<MessageRow message={handed} grouped={false} />)
    expect(line()!.textContent).toContain('Ana → Júlia')
    expect(line()!.querySelector('.request-note__state')!.textContent).toBe('trabalhando na DM')
    expect(line()!.querySelector('button')).toBeNull()
    expect(line()!.textContent).toContain('só Júlia abre')
    // What the agent said in the channel reads as it wrote it: no answer of its comes back to say it instead.
    expect(text()).toContain('Segui na nossa DM.')
    expect(buttons()).not.toContain('Ver o que escreveu')
    expect(navigate).not.toHaveBeenCalled()
  })

  it('whoever asked gets the way to it, in their DM', async () => {
    as('julia', { delegations: [whole()], messages: { ch: [handed] } })
    await render(<MessageRow message={handed} grouped={false} />)
    expect(line()!.textContent).toContain('Ana → Júlia')
    expect(line()!.textContent).toContain('trabalhando na DM')
    await click(line()!.querySelector('button')!)
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'dm-julia', message: 'r1' })
    expect(openThread).toHaveBeenCalledWith('r1')
  })

  it('ended: the agent’s own fixed line, with how it ended under it, and still no way in for the others', async () => {
    as('marcos', { conversations: [channel], delegations: [bare('done')], messages: { ch: [handed, ended] } })
    await render(<MessageRow message={ended} grouped={false} />)
    // A message in the agent's voice, not the folded line a team request comes back as.
    expect(document.querySelector('.returned-line')).toBeNull()
    expect(text()).toContain('Pronto. O resultado está na minha conversa com Júlia Souza.')
    expect(line()!.querySelector('.request-note__state')!.textContent).toBe('concluído na DM')
    expect(line()!.querySelector('button')).toBeNull()
    as('marcos', { conversations: [channel], delegations: [bare('failed')], messages: { ch: [handed, ended] } })
    await render(<MessageRow message={handed} grouped={false} />)
    expect(line()!.querySelector('.request-note__state')!.textContent).toBe('não terminou')
    // Whoever asked still opens it once it ended.
    as('julia', { delegations: [whole('done')], messages: { ch: [handed, ended] } })
    await render(<MessageRow message={ended} grouped={false} />)
    expect(line()!.querySelector('button')!.textContent).toBe('Abrir')
  })
})
