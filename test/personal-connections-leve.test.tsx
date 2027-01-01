// Each person's accounts in Leve: Ajustes › Suas contas for whoever works here, Serviços ligados in two groups for
// whoever looks after the Tucano (and a service's page: whose its account is), the colleague's request to link an
// account (its card, its page, its place in "Precisa de você"), the ok on one's own account, and in a group the
// line of work that went on in someone's private conversation. With one person nothing of it shows.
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
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: (v: unknown) => navigate(v), voiceStatus: vi.fn(() => new Promise(() => {})), ensureTuca: vi.fn(() => new Promise(() => {})) }
})
// The core, as the pages reach it: every method asked, and what each one answers.
let answers: Record<string, (p: unknown) => unknown> = {}
const call = vi.fn(async (method: string, p?: unknown): Promise<unknown> => (answers[method] ? answers[method](p) : ['vaultLogins', 'myDevices', 'harnessMcps', 'installedApps', 'openApps'].includes(method) ? [] : method === 'ownApp' ? { redirectUrl: '' } : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({ ...(await original<object>()), confirmDialog: vi.fn(async () => true) }))
vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { LeveSettings } = await import('../src/renderer/src/components/leve/LeveSettings')
const { ServicesPage } = await import('../src/renderer/src/components/leve/Accounts')
const { LeveApproval } = await import('../src/renderer/src/components/leve/Message')
const { Decide } = await import('../src/renderer/src/components/leve/Decide')
const { Home } = await import('../src/renderer/src/components/leve/Home')
const { MessageRow } = await import('../src/renderer/src/components/Conversation')
const { ConnectorsPage } = await import('../src/renderer/src/components/Connectors')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia Souza', role: 'member', about: '' }
const marcos: Person = { id: 'marcos', name: 'Marcos Lima', role: 'member', about: '' }
const ana: Agent = { id: 'a1', name: 'Ana', handle: 'ana', role: 'Atendimento', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: { t1: 'read_write' }, memory: 'auto', computer: false, archived: false, owner: 'renata' }
const channel: Conversation = { id: 'ch', kind: 'channel', name: 'atendimento', members: ['a1'] }
const dm: Conversation = { id: 'dm-julia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'julia' }

// As whoever looks after the Tucano reads them: who linked each one that is each person's, and their own account.
const google: Connector = { id: 'g1', name: 'Composio', kind: 'remote', url: 'https://connect.composio.dev/mcp', auth: 'oauth', scope: 'person', status: 'disconnected', tools: [], people: ['renata', 'julia'], mine: { status: 'connected' } }
const agenda: Connector = { id: 'c1', name: 'Agenda', kind: 'remote', url: 'https://agenda.example/mcp', auth: 'oauth', scope: 'person', status: 'disconnected', tools: [], people: [] }
const notes: Connector = { id: 'n1', name: 'Notas', kind: 'remote', url: 'https://notas.example/mcp', auth: 'token', scope: 'person', status: 'disconnected', tools: [], people: [] }
const tasks: Connector = { id: 't1', name: 'Tarefas', kind: 'stdio', command: 'node', args: ['tasks.js'], auth: 'none', status: 'connected', tools: [] }
// As someone who works here reads them: no address, no one else's account, only their own.
const forMember = (c: Connector, mine?: Connector['mine']): Connector => ({ id: c.id, name: c.name, kind: c.kind, auth: c.auth, status: c.status, tools: c.tools, ...(c.url?.includes('composio') ? { url: c.url } : {}), ...(c.scope ? { scope: c.scope } : {}), ...(mine ? { mine } : {}) })
const hers = [forMember(google, { status: 'connected' }), forMember(agenda), forMember(notes), forMember(tasks)]

const approval = (extra: Partial<Approval> = {}): Approval => ({
  id: 'ap1', hash: 'h', agentId: 'a1', conversationId: 'dm-julia', messageId: 'm1', connectorId: 't1', connectorName: 'Tarefas', tool: 'update_task',
  args: { title: 'Ligar pro Sr. Otávio' }, why: 'Você pediu pra mudar.', highRisk: false, state: 'pending', createdAt: 1_000, expiresAt: Date.now() + 3_600_000, requestedBy: 'julia', ...extra
})
const request = (extra: Partial<Approval> = {}): Approval =>
  approval({ connectorId: 'g1', connectorName: 'Composio', tool: CONNECT_ACCOUNT, args: {}, why: 'Pra responder o Sr. Otávio pelo seu e-mail, eu uso a sua conta.', account: 'julia', ...extra })

let root: Root
const as = (you: Person, s: Partial<State> = {}): void => {
  fake = {
    ...real.getState(), ready: true, people: [renata, julia, marcos], you: you.id, me: { name: you.name, initials: real.initials(you.name) }, agents: [ana], conversations: [channel, dm],
    connectors: you.role === 'member' ? hers : [google, agenda, notes, tasks], messages: {}, approvals: [], delegations: [], routines: [], memories: [], skills: [], inbox: { approvals: [], questions: [] },
    settings: { ...real.getState().settings, viewMode: 'leve' } as Settings, ...s
  } as State
}
const render = async (node: ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (el: Element | null | undefined = document.body): string => el?.textContent ?? ''
const button = (label: string, within: Element | Document = document): HTMLElement => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLElement
const buttons = (within: Element | Document = document): string[] => [...within.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '')
const service = (id: string): Element => document.querySelector(`[data-service="${id}"]`)!
const section = (label: string): Element => document.querySelector(`section[aria-label="${label}"]`)!
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const submit = async (form: Element): Promise<void> => {
  await act(async () => void form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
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
  as(julia)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('Ajustes › Suas contas, for someone who works here', () => {
  it('Ajustes has the row, under "Você", and it opens her accounts', async () => {
    await render(<LeveSettings />)
    const row = [...document.querySelectorAll('button.lv-set__row')].find((b) => b.textContent?.includes('Suas contas'))!
    expect(text(row)).toContain('1 de 3')
    expect(text()).not.toContain('Serviços ligados') // that one is whoever looks after the Tucano's
    await click(row)
    expect(navigate).toHaveBeenCalledWith({ kind: 'connectors', mine: true })
  })

  it('whoever looks after the Tucano has it too, beside Serviços ligados', async () => {
    as(renata)
    await render(<LeveSettings />)
    expect(text()).toContain('Suas contas')
    expect(text()).toContain('Serviços ligados')
  })

  it('with one person, Ajustes has no such row', async () => {
    as(renata, { people: [renata], connectors: [tasks] })
    await render(<LeveSettings />)
    expect(text()).not.toContain('Suas contas')
  })

  it('her own accounts with how each one is, when a colleague uses them, and the company’s to read', async () => {
    await render(<ServicesPage />)
    expect(document.querySelector('h1')!.textContent).toBe('Suas contas')
    expect(text()).toContain('O que você ligou. Os colegas usam por você, e ninguém mais do time usa nem vê.')
    // The service by the name she knows it by, and her own state: never the service's own, which says nothing.
    expect(text(service('g1'))).toContain('Google')
    expect(text(service('g1'))).toContain('Ligado por você.')
    expect(buttons(service('g1'))).toEqual(['Desligar'])
    expect(text(service('c1'))).toContain('Você ainda não ligou.')
    expect(buttons(service('c1'))).toEqual(['Ligar'])
    expect(text(section('Suas contas'))).not.toMatch(/desligado|não respondeu|ligando/i)
    const when = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === 'Quando os colegas usam a sua conta')!
    expect([...when.querySelectorAll('.lv-set__row')].map((r) => `${r.querySelector('.lv-set__text span')!.textContent}: ${r.querySelector('.lv-acc__word')!.textContent}`)).toEqual([
      'Na sua conversa privada com um colega: Usam',
      'Nas suas rotinas marcadas Só pra mim: Usam',
      'Num grupo: Nunca',
      'No pedido de outra pessoa: Nunca'
    ])
    expect(text(when)).toContain('O colega continua na conversa privada com você.')
    expect(text(when)).toContain('Enviar, apagar ou pagar pela sua conta sempre pede o seu ok. Ninguém aprova por você.')
    const company = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === 'Da empresa')!
    expect(text(company)).toContain('Quem cuida do Tucano liga')
    expect(text(company)).toContain('Tarefas')
    expect(company.querySelector('button')).toBeNull()
    // Nothing of who else linked theirs, and nothing was asked of the core.
    expect(text()).not.toMatch(/ligaram|De quem é a conta/)
    expect(call).not.toHaveBeenCalled()
  })

  it('"Ligar" says first that it is only hers, then links her own account: the sign-in page opens here', async () => {
    answers['connectMyAccount'] = () => ({ url: 'https://login.example/authorize?state=j' })
    await render(<ServicesPage />)
    await click(button('Ligar', service('c1')))
    const sheet = document.querySelector('[role="dialog"][aria-labelledby="lv-mine"]')!
    expect(text(sheet)).toContain('só nos seus pedidos, nas suas conversas')
    expect(text(sheet)).toContain('É só sua: ninguém mais do time usa nem vê.')
    expect(text(sheet)).not.toContain('O time passa a ler')
    expect(asked('connectMyAccount')).toEqual([])
    expect(button('Ligar o meu Agenda', sheet).getAttribute('type')).toBe('submit')
    await submit(sheet) // the button is the form's own: a click on it submits
    expect(asked('connectMyAccount')).toEqual([{ id: 'c1' }])
    expect(asked('authorizeConnector')).toEqual([]) // never the company's sign-in
    expect(asked('linkApps')).toEqual([]) // nor what only whoever looks after the Tucano may ask
    expect(real.getState().dialog).toEqual({ kind: 'oauth', id: 'c1', url: 'https://login.example/authorize?state=j' })
    expect(document.querySelector('[role="dialog"][aria-labelledby="lv-mine"]')).toBeNull()
  })

  it('a service that takes a token asks for hers, and the core’s refusal shows', async () => {
    answers['setMyConnectorToken'] = () => Promise.reject(new Error("Error invoking remote method 'rpc': Error: O servidor recusou o token."))
    await render(<ServicesPage />)
    await click(button('Ligar', service('n1')))
    const sheet = document.querySelector('[role="dialog"][aria-labelledby="lv-mine"]')!
    expect(button('Ligar o meu Notas', sheet).hasAttribute('disabled')).toBe(true)
    await type(sheet.querySelector('input[aria-label="Seu token de Notas"]')!, 'tok-julia')
    await submit(sheet)
    expect(asked('setMyConnectorToken')).toEqual([{ id: 'n1', token: 'tok-julia' }])
    expect(asked('connectMyAccount')).toEqual([])
    expect(sheet.querySelector('.lv-draft__error')!.textContent).toBe('O servidor recusou o token.')
  })

  it('"Desligar" takes her own account off', async () => {
    await render(<ServicesPage />)
    await click(button('Desligar', service('g1')))
    expect(asked('disconnectMyAccount')).toEqual([{ id: 'g1' }])
    expect(call.mock.calls.map((c) => c[0])).toEqual(['disconnectMyAccount'])
  })

  it('her account’s own trouble is hers to read, with the way to sign in again', async () => {
    as(julia, { connectors: [forMember(agenda, { status: 'needs_auth', error: 'O acesso venceu.' })] })
    await render(<ServicesPage />)
    expect(text(service('c1'))).toContain('Precisa entrar de novo.')
    expect(text(service('c1'))).toContain('O acesso venceu.')
    await click(button('Entrar de novo', service('c1')))
    expect(asked('connectMyAccount')).toEqual([{ id: 'c1' }])
  })
})

describe('Serviços ligados, for whoever looks after the Tucano', () => {
  beforeEach(() => as(renata))

  it('reads in two groups, each saying what its accounts mean', async () => {
    await render(<ServicesPage />)
    expect(document.querySelector('h1')!.textContent).toBe('Serviços ligados')
    expect(text()).toContain('Cada conta tem um dono: a empresa ou uma pessoa.')
    const each = section('De cada pessoa')
    expect(text(each)).toContain('Cada um liga a sua conta. O colega usa a de quem pediu, e só na conversa privada com essa pessoa.')
    expect([...each.querySelectorAll('[data-service]')].map((r) => r.getAttribute('data-service'))).toEqual(['g1', 'c1', 'n1'])
    const company = section('Da empresa')
    expect(text(company)).toContain('Uma conta só, ligada por quem cuida do Tucano. Os colegas usam pra qualquer pessoa que pedir, e nos grupos.')
    expect([...company.querySelectorAll('[data-service]')].map((r) => r.getAttribute('data-service'))).toEqual(['t1'])
    expect(text(service('t1'))).toContain('Ana') // who uses it
    expect(text(service('t1'))).toContain('ligado')
    expect(text()).toContain('Um serviço novo já vem marcado pelo tipo')
  })

  it('one that is each person’s says how many linked theirs and how my own is, and never reads as broken', async () => {
    await render(<ServicesPage />)
    expect(text(service('g1'))).toContain('Google')
    expect(text(service('g1'))).toContain('2 de 3 ligaram')
    expect(text(service('g1'))).toContain('a sua está ligada')
    expect(text(service('c1'))).toContain('0 de 3 ligaram')
    expect(text(service('c1'))).toContain('você ainda não ligou a sua')
    expect(text(section('De cada pessoa'))).not.toMatch(/desligado|não respondeu|ligando|Entrar de novo/)
  })

  it('a service opens on whose its account is: who linked theirs by name, mine, and no company account in it', async () => {
    await render(<ServicesPage />)
    await click(service('g1'))
    expect(document.querySelector('h1')!.textContent).toBe('Google')
    const picked = [...document.querySelectorAll('[role="radio"]')].filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.querySelector('strong')!.textContent)
    expect(picked).toEqual(['De cada pessoa'])
    expect(text()).toContain('Nos grupos os colegas usam só os serviços da empresa. Uma conta da empresa neste serviço entra como outro serviço, da empresa.')
    expect(text()).not.toContain('A conta da empresa, pros grupos')
    const who = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent?.startsWith('Quem já ligou a sua'))!
    expect(text(who)).toContain('2 de 3 pessoas')
    expect(text(who)).toContain('Renata e Júlia')
    expect(text(who)).not.toContain('Marcos') // who did not is never listed
    expect(text(who)).toContain('Você vê quem ligou, nunca o que está na conta. Uma ação na conta de alguém só essa pessoa aprova.')
    const own = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === 'A minha')!
    expect(text(own)).toContain('Ligado por você.')
    await click(button('Desligar', own))
    expect(asked('disconnectMyAccount')).toEqual([{ id: 'g1' }])
  })

  it('when no one linked theirs, one sentence says so instead of a list of everyone', async () => {
    await render(<ServicesPage />)
    await click(service('c1'))
    const who = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent?.startsWith('Quem já ligou a sua'))!
    expect(text(who)).toContain('0 de 3 pessoas')
    expect(text(who)).toContain('Ninguém ligou ainda. O colega pede quando precisar.')
    expect(text(who)).not.toMatch(/Renata|Júlia|Marcos/)
    const own = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === 'A minha')!
    expect(buttons(own)).toEqual(['Ligar'])
  })

  it('whose it is: the choice asks the core, and shows its sentence when it refuses', async () => {
    const why = 'Um conector que roda um comando usa as mesmas variáveis pra todo mundo, então por enquanto ele só pode ser do time.'
    answers['setConnectorScope'] = () => Promise.reject(new Error(`Error invoking remote method 'rpc': Error: ${why}`))
    await render(<ServicesPage />)
    await click(service('t1'))
    expect(text()).toContain('A conta que todo o time usa')
    expect(text()).not.toContain('Quem já ligou a sua')
    const each = [...document.querySelectorAll('[role="radio"]')].find((r) => r.querySelector('strong')!.textContent === 'De cada pessoa')!
    await click(each)
    expect(asked('setConnectorScope')).toEqual([{ id: 't1', scope: 'person' }])
    expect(document.querySelector('.lv-draft__error')!.textContent).toBe(why)
    // The one it already is: nothing to ask.
    await click([...document.querySelectorAll('[role="radio"]')].find((r) => r.querySelector('strong')!.textContent === 'Da empresa')!)
    expect(asked('setConnectorScope')).toHaveLength(1)
  })

  it('from each person’s to the company’s', async () => {
    await render(<ServicesPage />)
    await click(service('g1'))
    await click([...document.querySelectorAll('[role="radio"]')].find((r) => r.querySelector('strong')!.textContent === 'Da empresa')!)
    expect(asked('setConnectorScope')).toEqual([{ id: 'g1', scope: 'team' }])
  })

  it('linking Google no longer says the whole team reads the person’s mail', async () => {
    answers['addConnector'] = () => 'new1'
    as(renata, { connectors: [tasks] })
    await render(<ServicesPage />)
    // Not added yet, it shows by name among the ones each person links.
    const row = [...section('De cada pessoa').querySelectorAll('.lv-set__row')].find((r) => r.textContent?.includes('Google'))!
    await click(button('Ligar', row))
    const sheet = document.querySelector('[role="dialog"][aria-labelledby="lv-svc"]')!
    expect(text(sheet)).toContain('Os colegas passam a ler o seu e-mail, a sua agenda e os seus documentos do Google, só nos seus pedidos, nas suas conversas.')
    expect(text(sheet)).toContain('Aqui cada pessoa liga a sua conta.')
    expect(text(sheet)).not.toContain('O time passa a ler')
    await click(button('Ligar o Google', sheet))
    // Added, then my own account on it: adding one links no one's.
    expect(asked('addConnector')).toHaveLength(1)
    expect(asked('connectMyAccount')).toEqual([{ id: 'new1' }])
  })

  it('"Suas contas" is her own corner of it', async () => {
    await render(<ServicesPage mine />)
    expect(document.querySelector('h1')!.textContent).toBe('Suas contas')
    expect(buttons(service('g1'))).toContain('Desligar')
  })

  it('with one person, the page as it always was', async () => {
    as(renata, { people: [renata], connectors: [tasks] })
    await render(<ServicesPage />)
    expect(document.querySelector('h1')!.textContent).toBe('Serviços ligados')
    expect(text()).toContain('O que o time pode ler e usar por você.')
    expect(text()).not.toMatch(/De cada pessoa|Da empresa|ligaram/)
    await click(button('Ligar', [...document.querySelectorAll('.lv-set__row')].find((r) => r.textContent?.includes('Google'))!))
    expect(text(document.querySelector('[role="dialog"]'))).toContain('O time passa a ler o seu e-mail')
  })
})

describe('a colleague asking to link the person’s own account', () => {
  it('in the conversation: who needs what and why, that it is only hers, and it is linked there, never allowed', async () => {
    await render(<LeveApproval approval={request()} agent={ana} />)
    expect(text()).toContain('Ana precisa do seu Google.')
    expect(text()).toContain('Pra responder o Sr. Otávio pelo seu e-mail, eu uso a sua conta.')
    expect(text()).toContain('É só sua: os colegas usam nos seus pedidos, nas suas conversas privadas.')
    expect(buttons()).toEqual(['Ligar o meu Google', 'Ver', 'Agora não'])
    answers['connectMyAccount'] = () => ({ url: 'https://login.example/authorize?state=j' })
    await click(button('Ligar o meu Google'))
    expect(asked('connectMyAccount')).toEqual([{ id: 'g1', approval: 'ap1' }])
    expect(asked('decideApproval')).toEqual([]) // the core settles it when the account links
    expect(real.getState().dialog).toEqual({ kind: 'oauth', id: 'g1', url: 'https://login.example/authorize?state=j' })
    expect(text()).toContain('aqui fecha sozinho quando a conta ligar')
    await click(button('Ver'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'decide', id: 'ap1' })
  })

  it('"Agora não" puts it off, as a refusal the colleague hears', async () => {
    await render(<LeveApproval approval={request()} agent={ana} />)
    await click(button('Agora não'))
    expect(asked('decideApproval')).toEqual([{ id: 'ap1', decision: 'refused', reason: undefined, always: undefined }])
    expect(asked('connectMyAccount')).toEqual([])
  })

  it('settled, one line says how: linked, left for later, or out of time', async () => {
    await render(<LeveApproval approval={request({ state: 'approved', decidedBy: 'julia' })} agent={ana} />)
    expect(document.querySelector('.lvm__decided')!.textContent).toContain('Você ligou o seu Google')
    expect(buttons()).toEqual([])
    await render(<LeveApproval approval={request({ state: 'refused', decidedBy: 'julia' })} agent={ana} />)
    expect(document.querySelector('.lvm__decided')!.textContent).toContain('Você deixou pra depois: ligar o seu Google')
    await render(<LeveApproval approval={request({ state: 'expired' })} agent={ana} />)
    expect(document.querySelector('.lvm__decided')!.textContent).toContain('O pedido pra ligar o seu Google venceu')
    expect(text()).not.toMatch(/Você deixou: |Você não deixou/)
  })

  it('on its own page: the reason, what the colleagues get to do, that it is only hers, and the two buttons', async () => {
    as(julia, { approvals: [request()] })
    await render(<Decide id="ap1" />)
    expect(document.querySelector('h1')!.textContent).toBe('Ana precisa do seu Google.')
    expect(text()).toContain('Pra responder o Sr. Otávio pelo seu e-mail, eu uso a sua conta. Aqui, cada pessoa liga a sua.')
    expect(text()).toContain('O que os colegas vão poder fazer por você')
    expect([...document.querySelectorAll('.lv-set__card .lv-set__text')].map((r) => r.querySelector('span')!.textContent)).toEqual(['E-mail', 'Agenda', 'Documentos e planilhas'])
    expect(text()).toContain('É só sua. Os colegas usam nos seus pedidos, nas suas conversas privadas. Ninguém mais do time usa nem vê')
    expect(text()).toContain('Este serviço passa por um parceiro')
    expect(text()).toContain('Dá pra desligar quando quiser, em Ajustes › Suas contas.')
    expect(buttons()).toEqual(['Início', 'Ligar o meu Google', 'Agora não'])
    expect(text()).not.toMatch(/Pode |quer ligar|Por que espera você/)
    answers['connectMyAccount'] = () => ({}) // on a desktop the core opens the browser itself
    expect(button('Ligar o meu Google').getAttribute('type')).toBe('submit')
    await submit(document.querySelector('form')!)
    expect(asked('connectMyAccount')).toEqual([{ id: 'g1', approval: 'ap1' }])
    expect(asked('decideApproval')).toEqual([])
    expect(text()).toContain('esta página fecha sozinha quando a conta ligar')
    await click(button('Agora não'))
    expect(asked('decideApproval')).toEqual([{ id: 'ap1', decision: 'refused', reason: undefined, always: undefined }])
    expect(navigate).toHaveBeenCalledWith({ kind: 'home' })
  })

  it('one that takes a token is pasted on the page', async () => {
    as(julia, { approvals: [request({ connectorId: 'n1', connectorName: 'Notas' })] })
    await render(<Decide id="ap1" />)
    expect(document.querySelector('h1')!.textContent).toBe('Ana precisa do seu Notas.')
    await type(document.querySelector('input[aria-label="Seu token de Notas"]')!, 'tok-julia')
    await submit(document.querySelector('form')!)
    expect(asked('setMyConnectorToken')).toEqual([{ id: 'n1', token: 'tok-julia', approval: 'ap1' }])
  })

  it('the page of one already settled says how it ended', async () => {
    as(julia, { approvals: [request({ state: 'approved', decidedBy: 'julia' })] })
    await render(<Decide id="ap1" />)
    expect(document.querySelector('h1')!.textContent).toBe('Você ligou o seu Google.')
    expect(buttons()).not.toContain('Ligar o meu Google')
    as(julia, { approvals: [request({ state: 'refused', decidedBy: 'julia' })] })
    await render(<Decide id="ap1" />)
    expect(document.querySelector('h1')!.textContent).toBe('Você deixou pra depois: ligar o seu Google.')
    expect(text()).toContain('Dá pra ligar quando quiser, em Ajustes › Suas contas.')
  })

  it('in "Precisa de você" it is its own card: a way to its page and "Agora não", never a generic ok', async () => {
    const waiting = request({ createdAt: Date.now() - 60_000 })
    as(julia, { approvals: [waiting], inbox: { approvals: [waiting], questions: [] } })
    await render(<Home />)
    const card = document.querySelector('.lv-need')!
    expect(card.querySelector('.lv-need__title')!.textContent).toBe('Ligar o seu Google')
    expect(text(card)).toContain('Pra responder o Sr. Otávio pelo seu e-mail, eu uso a sua conta.')
    expect(text(card)).toContain('A conta é só sua')
    expect(buttons(card)).toEqual(['Ver e ligar', 'Agora não'])
    await click(button('Ver e ligar', card))
    expect(navigate).toHaveBeenCalledWith({ kind: 'decide', id: 'ap1' })
    await click(button('Agora não', card))
    expect(asked('decideApproval')).toEqual([{ id: 'ap1', decision: 'refused', reason: undefined, always: undefined }])
    expect(asked('connectMyAccount')).toEqual([])
  })
})

describe('an ok on the person’s own account', () => {
  it('in the conversation it says it is hers alone, with nothing to allow for good', async () => {
    await render(<LeveApproval approval={approval({ account: 'julia' })} agent={ana} />)
    expect(text()).toContain('É uma ação na sua conta: só você decide.')
    expect(buttons()).toEqual(['Pode mudar', 'Ver'])
    expect(text()).not.toMatch(/sempre/i)
    await click(button('Pode mudar'))
    expect(asked('decideApproval')).toEqual([{ id: 'ap1', decision: 'approved', reason: undefined, always: undefined }])
  })

  it('on its page too: no one gives it for her, and there is no "always"', async () => {
    as(julia, { approvals: [approval({ account: 'julia' })] })
    await render(<Decide id="ap1" />)
    expect(text()).toContain('Na sua conta. Precisa do seu ok pra seguir.')
    expect(text()).toContain('Só você decide: é uma ação na sua conta. Nem quem cuida de Ana nem quem cuida do Tucano dão esse ok por você, e ninguém mais vê este pedido.')
    expect(text()).not.toContain('Por que espera você')
    expect(buttons()).toEqual(['Início', 'Pode mudar', 'Não mudar'])
    expect(text()).not.toMatch(/sempre/i)
  })

  it('anyone else has nothing to decide: it waits for whose account it is', async () => {
    as(renata)
    await render(<LeveApproval approval={approval({ account: 'julia' })} agent={ana} />)
    expect(text()).toContain('Esperando o ok de Júlia: é uma ação na conta de Júlia, e só Júlia decide.')
    expect(buttons()).toEqual([])
  })

  it('the same ok on the company’s account says nothing of it', async () => {
    await render(<LeveApproval approval={approval()} agent={ana} />)
    expect(text()).not.toContain('na sua conta')
  })
})

describe('in a group, work that went on in someone’s private conversation', () => {
  const ref: DelegationRef = { id: 'dl1', to: 'a1', conversationId: 'dm-julia', rootId: 'r1', private: true, person: 'julia' }
  // What the core sends of it: whole to Júlia, whose conversation it is; the bare line to whoever reads only the group.
  const whole = (state: Delegation['state'] = 'open'): Delegation => ({ id: 'dl1', from: 'a1', to: 'a1', conversationId: 'dm-julia', rootId: 'r1', originConversationId: 'ch', originMessageId: 'h1', requestedBy: 'julia', text: 'remarcar a reunião com o Sr. Otávio', state, private: true, createdAt: 1 })
  const bare = (state: Delegation['state'] = 'open'): Delegation => ({ ...whole(state), text: '' })
  const handed: Message = { id: 'h1', conversationId: 'ch', author: { kind: 'agent', id: 'a1' }, text: 'Isso mexe na sua agenda, que é só sua. Continuei na nossa conversa.', at: 2, run: { status: 'done', steps: [], delegations: [ref] } }
  const ended: Message = { id: 'e1', conversationId: 'ch', author: { kind: 'agent', id: 'a1' }, text: 'Pronto. O resultado está na minha conversa com Júlia Souza.', at: 3, run: { status: 'done', steps: [], delegation: ref } }
  const line = (): Element | null => document.querySelector('.lvh--private')

  it('someone else in the group reads who works for whom and where, and gets no way in', async () => {
    as(marcos, { conversations: [channel], delegations: [bare()], messages: { ch: [handed] } })
    await render(<MessageRow message={handed} grouped={false} />)
    expect(text(line())).toContain('Ana → Júlia · trabalhando')
    expect(text(line())).toContain('Na conversa privada de Júlia com Ana.')
    expect(line()!.querySelector('button')).toBeNull()
    // Nothing of what was asked there, no steps, no card of the work.
    expect(text()).not.toContain('remarcar a reunião')
    expect(document.querySelector('.lvw')).toBeNull()
    // What the colleague said in the group reads as it wrote it.
    expect(text()).toContain('Continuei na nossa conversa.')
  })

  it('whoever asked gets "Abrir", to her private conversation', async () => {
    as(julia, { delegations: [whole()], messages: { ch: [handed] } })
    await render(<MessageRow message={handed} grouped={false} />)
    expect(text(line())).toContain('Ana → Júlia · trabalhando')
    expect(text(line())).toContain('Na sua conversa privada com Ana. O resto do grupo vê só esta linha.')
    await click(button('Abrir', line()!))
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'dm-julia', message: 'r1' })
  })

  it('ended: the line says so, and the colleague’s fixed word shows to everyone', async () => {
    as(marcos, { conversations: [channel], delegations: [bare('done')], messages: { ch: [handed, ended] } })
    await render(<MessageRow message={handed} grouped={false} />)
    expect(text(line())).toContain('Ana → Júlia · pronto')
    expect(line()!.querySelector('button')).toBeNull()
    await render(<MessageRow message={ended} grouped={false} />)
    expect(text()).toContain('Pronto. O resultado está na minha conversa com Júlia Souza.')
    as(julia, { delegations: [whole('done')], messages: { ch: [handed, ended] } })
    await render(<MessageRow message={ended} grouped={false} />)
    expect(text()).toContain('Pronto. O resultado está na minha conversa com Júlia Souza.')
  })

  it('what came back from work handed to a colleague below still stays out: the card above says it', async () => {
    const open: DelegationRef = { id: 'dl2', to: 'a1', conversationId: 'dm-julia', rootId: 'r2' }
    const back: Message = { ...ended, id: 'e2', run: { status: 'done', steps: [], delegation: open } }
    as(julia, { messages: { ch: [back] } })
    await render(<MessageRow message={back} grouped={false} />)
    expect(text()).not.toContain('Pronto. O resultado')
  })
})

describe('a step in Leve says whose account it ran on', () => {
  const working: Message = {
    id: 'm1', conversationId: 'dm-julia', author: { kind: 'agent', id: 'a1' }, text: '', at: Date.now(),
    run: { status: 'working', steps: [{ id: 's1', label: 'Consultou', detail: 'Composio · search_messages', tool: 'search_messages', status: 'done', account: 'julia' }, { id: 's2', label: 'Consultou', detail: 'Tarefas · list_tasks', tool: 'list_tasks', status: 'done' }, { id: 's3', label: 'Pensando', status: 'done' }] }
  }
  const tags = (): string[] => [...document.querySelectorAll('.lvw__account')].map((t) => t.textContent ?? '')

  it('"Seu Google" on her own, "da empresa" on the company’s, nothing on what is no service', async () => {
    as(julia, { messages: { 'dm-julia': [working] } })
    await render(<MessageRow message={working} grouped={false} />)
    expect(tags()).toEqual(['Seu Google', 'Tarefas, da empresa'])
  })

  it('with one person, no tag at all', async () => {
    as(renata, { people: [renata], connectors: [tasks], messages: { 'dm-julia': [working] } })
    await render(<MessageRow message={working} grouped={false} />)
    expect(document.querySelectorAll('.lvw__step').length).toBeGreaterThan(0)
    expect(tags()).toEqual([])
  })
})

describe('the two fixes in Completo', () => {
  const completo = (s: Partial<State> = {}): void => as(renata, { settings: { ...real.getState().settings, viewMode: 'completo' } as Settings, computers: [], isolatedComputers: true, ...s })
  const card = (name: string): Element => [...document.querySelectorAll('.cx-row')].find((c) => c.querySelector('strong')?.textContent === name)!
  const added = async (): Promise<void> => {
    await render(<ConnectorsPage />)
    if (!document.querySelector('.cx-added')) for (const b of [...document.querySelectorAll('[aria-label="Voltar"]')]) await click(b)
    if (document.querySelector('.cx-added')) await click(document.querySelector('.cx-added')!)
  }
  const whose = async (name: string): Promise<Element> => {
    await click(card(name).querySelector('.cx-row__hit')!)
    return document.querySelector('.connector-whose')!
  }

  it('the row of one that is each person’s says how many connected, beside "Conectar a minha"', async () => {
    completo()
    await added()
    expect(text(card('Agenda'))).toContain('0 de 3 pessoas conectaram')
    expect(button('Conectar a minha', card('Agenda'))).toBeTruthy()
    expect(button('Conectar a minha', card('Tarefas'))).toBeUndefined()
  })

  it('"Quem conectou a sua": with no one yet, one sentence instead of everyone who did not', async () => {
    completo()
    await added()
    const page = await whose('Agenda')
    expect(text(page)).toContain('Ninguém conectou ainda. O agente pede a conexão a cada um quando precisar.')
    expect(text(page)).not.toMatch(/Faltam|Renata Costa|Júlia Souza|Marcos Lima/)
  })

  it('with some connected: who did, and how many are missing when they are more than five', async () => {
    const many = Array.from({ length: 7 }, (_, i): Person => ({ id: `p${i}`, name: `Pessoa ${i}`, role: 'member', about: '' }))
    completo({ people: [renata, julia, ...many], connectors: [{ ...agenda, people: ['renata'] }, tasks] })
    await added()
    const page = await whose('Agenda')
    expect([...page.querySelectorAll('.connector-whose__people .tag')].map((t) => t.textContent)).toEqual(['Renata Costa'])
    expect(text(page)).toContain('Faltam 8 pessoas. O agente pede a conexão a cada um quando precisar. Você vê quem conectou, nunca a conta.')
    expect(text(page)).not.toMatch(/Pessoa 3|Júlia Souza/)
    // A few missing are still named.
    completo({ connectors: [{ ...agenda, people: ['renata', 'julia'] }, tasks] })
    await added()
    expect(text(await whose('Agenda'))).toContain('Falta Marcos Lima. O agente pede a conexão a cada um quando precisar.')
  })
})
