// An agent's browser with a profile per person and one for the team, in Completo: the side panel and the card in
// the chat say whose profile they show and never show the other one's page; the team's is an admin's to take
// over; Cofre › Sessões lists where each profile is signed in, to sign out of; and the agent's page opens each
// profile. With one person nothing of it shows.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, BrowserSession, BrowserView, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(document, { oninput: null })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
// The side panel reads its width from localStorage, which only some versions of Node have by themselves.
const kept = new Map<string, string>()
const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
Object.assign(globalThis, { localStorage })
Object.assign(window, { localStorage })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: (v: unknown) => navigate(v), patchAgent: vi.fn(), saveAgent: vi.fn(async () => {}), ensureTuca: vi.fn(() => new Promise(() => {})) }
})
// The core, as the page reaches it: every method asked, and what each one answers.
let answers: Record<string, (p: unknown) => unknown> = {}
const call = vi.fn(async (method: string, p?: unknown): Promise<unknown> => (answers[method] ? answers[method](p) : ['harnessMcps', 'installedApps', 'openApps', 'vaultKeys', 'vaultLogins'].includes(method) ? [] : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
const confirmDialog = vi.fn(async (_o: { title: string; body?: string; confirm: string; danger?: boolean }) => true)
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({ ...(await original<object>()), confirmDialog: (o: Parameters<typeof confirmDialog>[0]) => confirmDialog(o) }))
vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { BrowserCard, SidePanel } = await import('../src/renderer/src/components/Panel')
const { VaultPage } = await import('../src/renderer/src/components/Vault')
const { AgentPage } = await import('../src/renderer/src/components/Pages')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia Souza', role: 'member', about: '' }
const marcos: Person = { id: 'marcos', name: 'Marcos Lima', role: 'member', about: '' }
const ana: Agent = { id: 'a1', name: 'Ana', handle: 'ana', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, browser: true, archived: false, owner: 'renata' }
const clara: Agent = { ...ana, id: 'a2', name: 'Clara', handle: 'clara', color: 'violet' }
const channel: Conversation = { id: 'ch', kind: 'channel', name: 'atendimento', members: ['a1'], createdAt: 0 }
const dm: Conversation = { id: 'dm-julia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'julia', createdAt: 0 }
const ownersDm: Conversation = { id: 'dm-renata', kind: 'dm', name: 'a1', members: ['a1'], createdAt: 0 }

// Júlia's own profile, on the carrier's site; the team's, on the orders panel.
const mine: BrowserView = { agentId: 'a1', lane: 'a1~julia', person: 'julia', url: 'https://rotasul.example/minhas-remessas', title: 'Minhas remessas', shown: false, log: [], at: 1 }
const teams: BrowserView = { agentId: 'a1', lane: 'a1~team', url: 'https://painel.example/pedidos', title: 'Pedidos do time', shown: false, log: [], at: 1 }
const only: BrowserView = { agentId: 'a1', lane: 'a1', url: 'https://painel.example/pedidos', title: 'Pedidos', shown: false, log: [], at: 1 }

let root: Root
// This window's person, the conversation on screen, and what is open.
const as = (you: string, at: string | undefined, s: Partial<State> = {}): void => {
  const everyone = s.people ?? [renata, julia, marcos]
  const me = everyone.find((p) => p.id === you)!.name
  fake = {
    ...real.getState(), ready: true, people: everyone, you, me: { name: me, initials: real.initials(me) }, agents: [ana, clara], conversations: [channel, dm, ownersDm], connectors: [], browsers: [mine, teams],
    view: at ? { kind: 'conversation', id: at } : null, panel: null, tabs: { agent: 'ferramentas' }, computers: [], isolatedComputers: true, ...s
  } as State
}
const render = async (node: ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (el: Element | Document = document): string => (el instanceof window.Element ? el.textContent : document.body.textContent) ?? ''
const button = (label: string, within: Element | Document = document): HTMLButtonElement => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement
const buttons = (within: Element | Document = document): string[] => [...within.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '')
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const asked = (method: string): unknown[] => call.mock.calls.filter((c) => c[0] === method).map((c) => c[1])
const tags = (within: Element | Document = document): { text: string; mine: boolean }[] => [...within.querySelectorAll('.browser-profile')].map((t) => ({ text: t.textContent ?? '', mine: t.classList.contains('tag--agent') }))
const address = (): string => document.querySelector('.url-bar')?.textContent ?? ''

beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
  answers = {}
  confirmDialog.mockImplementation(async () => true)
  real.openDialog(null)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the browser’s side panel, with several people', () => {
  const panel = { kind: 'browser', agentId: 'a1' } as const

  it('in my own DM: my profile, mine to take over, and where the other one is used', async () => {
    as('julia', 'dm-julia', { panel })
    await render(<SidePanel />)
    expect(tags(document.querySelector('.side-panel__head')!)).toEqual([{ text: 'seu perfil', mine: true }])
    expect(address()).toContain('rotasul.example')
    expect(text()).not.toContain('painel.example')
    await click(button('Assumir'))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'mine' }])
    const foot = document.querySelector('.browser-view__foot')!
    expect(text(foot)).toBe('Cada pessoa tem o seu perfil neste navegador, usado só nas conversas dela. Num canal Ana abre o perfil do time, que entra só com logins do time. As sessões abertas ficam em Cofre › Sessões.')
    await click(button('Cofre › Sessões', foot))
    expect(navigate).toHaveBeenCalledWith({ kind: 'vault', tab: 'sessions' })
  })

  it('in a channel, for an admin: the team’s profile, theirs to take over', async () => {
    as('renata', 'ch', { panel })
    await render(<SidePanel />)
    expect(tags(document.querySelector('.side-panel__head')!)).toEqual([{ text: 'perfil do time', mine: false }])
    expect(address()).toContain('painel.example')
    await click(button('Assumir'))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'team' }])
    expect(text(document.querySelector('.browser-view__foot')!)).toBe('Este é o perfil do time, o dos canais: entra só com logins do time, e quem está na conversa pode ver. O que cada pessoa entra na conversa direta com Ana fica no perfil dela.')
    expect(text()).not.toContain('Só um admin')
  })

  it('in a channel, for anyone else: they watch the team’s, with no way to take it over and a line saying why', async () => {
    as('julia', 'ch', { panel })
    await render(<SidePanel />)
    expect(tags()).toEqual([{ text: 'perfil do time', mine: false }])
    expect(address()).toContain('painel.example')
    expect(text()).not.toContain('rotasul.example')
    expect(buttons()).not.toContain('Assumir')
    expect(text()).toContain('Só um admin assume o navegador do time.')
    // …nor to hand it back while an admin drives it.
    as('julia', 'ch', { panel, browsers: [mine, { ...teams, shown: true }] })
    await render(<SidePanel />)
    expect(buttons()).not.toContain('Devolver')
  })

  it('with no profile of mine open yet, my DM shows none: never the team’s page in its place', async () => {
    as('julia', 'dm-julia', { panel, browsers: [teams] })
    await render(<SidePanel />)
    expect(tags()).toEqual([{ text: 'seu perfil', mine: true }])
    expect(address()).toBe('Nenhuma página')
    expect(text()).not.toContain('painel.example')
    expect(text()).toContain('Nenhuma página aberta ainda')
    expect(buttons()).not.toContain('Assumir')
    // …and a channel shows none while only mine is open.
    as('julia', 'ch', { panel, browsers: [mine] })
    await render(<SidePanel />)
    expect(tags()).toEqual([{ text: 'perfil do time', mine: false }])
    expect(text()).not.toContain('rotasul.example')
  })

  it('alone it is as it always was: no tag, no note, and Assumir', async () => {
    as('renata', 'dm-renata', { panel, people: [renata], browsers: [only] })
    await render(<SidePanel />)
    expect(tags()).toEqual([])
    expect(document.querySelector('.browser-view__foot')).toBeNull()
    expect(text()).not.toMatch(/perfil|Só um admin/)
    expect(address()).toContain('painel.example')
    await click(button('Assumir'))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'team' }])
  })
})

describe('the browser’s card in the chat', () => {
  it('shows the profile of the conversation it is in, whatever is on screen', async () => {
    as('julia', undefined)
    await render(<BrowserCard agentId="a1" conversationId="dm-julia" />)
    expect(text()).toContain('Minhas remessas')
    expect(text()).not.toContain('Pedidos do time')
    expect(tags()).toEqual([{ text: 'seu perfil', mine: true }])
    await render(<BrowserCard agentId="a1" conversationId="ch" />)
    expect(text()).toContain('Pedidos do time')
    expect(text()).not.toContain('Minhas remessas')
    expect(tags()).toEqual([{ text: 'perfil do time', mine: false }])
    // Left out, it is the conversation on screen.
    as('julia', 'dm-julia')
    await render(<BrowserCard agentId="a1" />)
    expect(text()).toContain('Minhas remessas')
  })

  it('live: mine is mine to take over; the team’s only an admin’s', async () => {
    as('julia', 'dm-julia')
    await render(<BrowserCard agentId="a1" conversationId="dm-julia" big />)
    expect(tags()).toEqual([{ text: 'seu perfil', mine: true }])
    expect(address()).toContain('rotasul.example')
    await click(button('Assumir'))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'mine' }])

    as('julia', 'ch')
    await render(<BrowserCard agentId="a1" conversationId="ch" big />)
    expect(tags()).toEqual([{ text: 'perfil do time', mine: false }])
    expect(address()).toContain('painel.example')
    expect(buttons()).not.toContain('Assumir')
    expect(text()).toContain('Só um admin assume o navegador do time.')

    as('renata', 'ch')
    await render(<BrowserCard agentId="a1" conversationId="ch" big />)
    expect(text()).not.toContain('Só um admin')
    await click(button('Assumir'))
    expect(asked('browserAction').at(-1)).toEqual({ agentId: 'a1', action: 'show', whose: 'team' })
  })

  it('while an admin drives the team’s, anyone else reads that an admin is in control, not them', async () => {
    as('julia', 'ch', { browsers: [mine, { ...teams, shown: true }] })
    await render(<BrowserCard agentId="a1" conversationId="ch" />)
    expect(text()).toContain('Um admin está no controle')
    expect(text()).not.toContain('Você está no controle')
    as('renata', 'ch', { browsers: [{ ...teams, shown: true }] })
    await render(<BrowserCard agentId="a1" conversationId="ch" />)
    expect(text()).toContain('Você está no controle')
  })

  it('alone: the one browser, with no word of profiles', async () => {
    as('renata', 'dm-renata', { people: [renata], browsers: [only] })
    await render(<BrowserCard agentId="a1" conversationId="dm-renata" big />)
    expect(tags()).toEqual([])
    expect(address()).toContain('painel.example')
    expect(buttons()).toContain('Assumir')
    expect(text()).not.toMatch(/perfil|Só um admin/)
  })
})

describe('Cofre › Sessões', () => {
  // A fixed "now", so "há 6 dias" and "ontem" are what the page says whenever the test runs.
  const now = new Date(2026, 10, 29, 15, 0).getTime()
  const days = (n: number, hour = 11): number => new Date(2026, 10, 29 - n, hour, 40).getTime()
  const rota: BrowserSession = { agentId: 'a1', site: 'rotasul.example', since: days(6), used: days(0) }
  const salas: BrowserSession = { agentId: 'a2', site: 'salas.example', since: days(1), used: days(1, 16) }
  const painel: BrowserSession = { agentId: 'a1', site: 'painel.example', since: days(3), used: days(1) }
  const banco: BrowserSession = { agentId: 'a2', site: 'banco.example', since: days(2), used: days(2) }
  const section = (title: string): Element => [...document.querySelectorAll('.vault-drawer')].find((d) => d.querySelector('h3')?.textContent?.startsWith(title))!
  // Each row as it reads: the agent by the name beside its avatar (the avatar says it again, to a screen reader only).
  const rows = (within: Element | Document = document): string[][] => [...within.querySelectorAll('.vault-sessions .table__row:not(.vault-sessions__head)')].map((r) => [...r.children].map((c) => (c.querySelector('.truncate') ?? c).textContent ?? ''))
  const row = (site: string): Element => [...document.querySelectorAll('.vault-sessions .table__row')].find((r) => r.querySelector('.vault-sessions__site')?.textContent === site)!
  const open = async (): Promise<void> => render(<VaultPage tab="sessions" />)

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
  })
  afterEach(() => void vi.useRealTimers())

  it('is the Cofre’s third tab, between Logins and Registro', async () => {
    as('renata', undefined, { people: [renata] })
    answers['browserSessions'] = () => ({ mine: [] })
    await open()
    const tabs = [...document.querySelectorAll('[role="tablist"] [role="tab"]')]
    expect(tabs.map((t) => t.textContent)).toEqual(['Chaves', 'Logins', 'Sessões', 'Registro'])
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true', 'false'])
    await click(tabs[2]!)
    expect(navigate).toHaveBeenCalledWith({ kind: 'vault', tab: 'sessions' })
    expect(text()).toContain('e os sites em que o navegador de cada agente está com uma conta aberta')
  })

  it('alone: one list, each site with its agent, when it was signed in to and last used', async () => {
    as('renata', undefined, { people: [renata] })
    answers['browserSessions'] = () => ({ mine: [rota, salas] })
    await open()
    expect([...document.querySelectorAll('.vault-drawer h3')].map((h) => h.textContent)).toEqual(['Sessões 2'])
    expect(text()).toContain('Sites em que o navegador de um agente está com uma conta aberta.')
    expect(text()).not.toMatch(/Minhas|Do time/)
    expect([...document.querySelectorAll('.vault-sessions__head > span')].map((c) => c.textContent)).toEqual(['Site', 'Agente', 'Você entrou', 'Último uso', ''])
    expect(rows()).toEqual([
      ['rotasul.example', 'Ana', 'Você entrou: há 6 dias', 'Último uso: há 3 h', 'Sair'],
      ['salas.example', 'Clara', 'Você entrou: ontem', 'Último uso: há 22 h', 'Sair']
    ])
    expect(button('Sair', row('rotasul.example')).getAttribute('aria-label')).toBe('Sair de rotasul.example no navegador de Ana')
    expect(text()).toContain('Sair fecha a conta naquele site. A senha, se foi guardada, continua em Logins. A lista começou nesta versão: o que foi aberto antes não aparece, e “Sair de todas” fecha também isso.')
    // One site goes with no question asked, and the list is read again.
    await click(button('Sair', row('salas.example')))
    expect(confirmDialog).not.toHaveBeenCalled()
    expect(asked('browserSignOut')).toEqual([{ agentId: 'a2', site: 'salas.example' }])
    expect(asked('browserSessions')).toHaveLength(2)
  })

  it('an admin, with several people: mine and the team’s, each to sign out of', async () => {
    as('renata', undefined)
    answers['browserSessions'] = () => ({ mine: [rota], team: [painel, banco] })
    await open()
    expect([...document.querySelectorAll('.vault-drawer h3')].map((h) => h.textContent)).toEqual(['Minhas 1', 'Do time 2'])
    expect(text(section('Minhas'))).toContain('Sites em que você entrou pelo navegador de um agente. Só os seus pedidos usam.')
    expect(text(section('Do time'))).toContain('O perfil do time de cada agente, usado nos canais. Só um admin entra, vê a lista e fecha.')
    expect(rows(section('Minhas')).map((r) => r[0])).toEqual(['rotasul.example'])
    expect(rows(section('Do time')).map((r) => [r[0], r[1], r[2]])).toEqual([['painel.example', 'Ana', 'Aberta: há 3 dias'], ['banco.example', 'Clara', 'Aberta: há 2 dias']])
    expect(buttons(section('Minhas'))).toEqual(['Sair de todas', 'Sair'])
    expect(buttons(section('Do time'))).toEqual(['Sair de todas', 'Sair', 'Sair'])
    await click(button('Sair', row('rotasul.example')))
    await click(button('Sair', row('banco.example')))
    expect(asked('browserSignOut')).toEqual([{ agentId: 'a1', site: 'rotasul.example' }, { agentId: 'a2', site: 'banco.example', team: true }])
  })

  it('anyone else: their own list, and only how many the team has', async () => {
    as('julia', undefined)
    answers['browserSessions'] = () => ({ mine: [rota], teamCount: { sites: 4, agents: 3 } })
    await open()
    expect([...document.querySelectorAll('.vault-drawer h3')].map((h) => h.textContent)).toEqual(['Minhas 1', 'Do time 4'])
    expect(rows(section('Minhas'))).toHaveLength(1)
    expect(rows(section('Do time'))).toEqual([])
    expect(text(section('Do time'))).toContain('4 sessões com a conta do time, em 3 agentes.')
    expect(buttons(section('Do time'))).toEqual([])
    expect(buttons().filter((b) => b === 'Sair de todas')).toHaveLength(1)

    answers['browserSessions'] = () => ({ mine: [], teamCount: { sites: 1, agents: 1 } })
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await open()
    expect(text(section('Do time'))).toContain('1 sessão com a conta do time, em 1 agente.')

    answers['browserSessions'] = () => ({ mine: [], teamCount: { sites: 0, agents: 0 } })
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await open()
    expect(text(section('Do time'))).toContain('Nenhuma sessão com a conta do time por enquanto.')
    expect(text(section('Do time'))).not.toContain('0 sess')
  })

  it('empty: each list says when a site shows up there', async () => {
    as('renata', undefined)
    answers['browserSessions'] = () => ({ mine: [], team: [] })
    await open()
    const empty = 'Nenhum site aberto por enquanto. Aparece aqui quando você entra num site pelo navegador de um agente, com Assumir ou com um login guardado.'
    expect(text(section('Minhas'))).toContain(empty)
    expect(text(section('Do time'))).toContain(empty)
    expect(document.querySelector('.vault-sessions')).toBeNull()
    // "Sair de todas" stays: it also closes what was opened before the list existed.
    expect(buttons().filter((b) => b === 'Sair de todas')).toHaveLength(2)
  })

  it('"Sair de todas" asks first, says what goes, and clears my profiles or the team’s', async () => {
    as('renata', undefined)
    answers['browserSessions'] = () => ({ mine: [rota], team: [painel] })
    await open()
    confirmDialog.mockImplementationOnce(async () => false)
    await click(button('Sair de todas', section('Minhas')))
    expect(confirmDialog).toHaveBeenCalledTimes(1)
    expect(confirmDialog.mock.calls[0]![0]).toMatchObject({ title: 'Sair de todas as suas sessões?', confirm: 'Sair de todas', danger: true })
    expect(confirmDialog.mock.calls[0]![0].body).toContain('Apaga o seu perfil no navegador de cada agente: os logins, os cookies, o histórico e os arquivos baixados de cada um.')
    expect(asked('browserSignOut')).toEqual([]) // cancelled: nothing went
    await click(button('Sair de todas', section('Minhas')))
    expect(asked('browserSignOut')).toEqual([{}])
    await click(button('Sair de todas', section('Do time')))
    expect(confirmDialog.mock.calls[2]![0]).toMatchObject({ title: 'Sair de todas as sessões do time?', danger: true })
    expect(confirmDialog.mock.calls[2]![0].body).toContain('O perfil de cada pessoa não muda')
    expect(asked('browserSignOut')).toEqual([{}, { team: true }])
  })

  it('one sign-out at a time: every button waits, and a refusal shows on the page', async () => {
    as('renata', undefined)
    answers['browserSessions'] = () => ({ mine: [rota, salas], team: [painel] })
    let settle: (e?: Error) => void = () => {}
    answers['browserSignOut'] = () => new Promise<void>((ok, no) => (settle = (e) => (e ? no(e) : ok())))
    await open()
    await click(button('Sair', row('rotasul.example')))
    const waiting = (): boolean[] => [...document.querySelectorAll('.vault-drawer button')].map((b) => (b as HTMLButtonElement).disabled)
    expect(waiting()).toEqual([true, true, true, true, true])
    await click(button('Sair', row('salas.example'))) // ignored while the first runs
    expect(asked('browserSignOut')).toHaveLength(1)
    await act(async () => settle(new Error('Esse agente não existe mais.')))
    expect(waiting()).toEqual([false, false, false, false, false])
    expect(document.querySelector('.note--error')!.textContent).toBe('Esse agente não existe mais.')
    // The next one clears the line.
    answers['browserSignOut'] = () => undefined
    await click(button('Sair', row('salas.example')))
    expect(document.querySelector('.note--error')).toBeNull()
  })

  it('reads the list again when the core says it changed', async () => {
    as('julia', undefined)
    let list: BrowserSession[] = [rota]
    answers['browserSessions'] = () => ({ mine: list, teamCount: { sites: 0, agents: 0 } })
    await open()
    expect(rows().map((r) => r[0])).toEqual(['rotasul.example'])
    list = [rota, salas]
    fake = { ...fake, browserSessionsRev: fake.browserSessionsRev + 1 }
    await open()
    expect(rows().map((r) => r[0])).toEqual(['rotasul.example', 'salas.example'])
    expect(asked('browserSessions')).toHaveLength(2)
  })
})

describe('the agent’s page, Navegador próprio', () => {
  const browserRow = (): Element => [...document.querySelectorAll('.lrow')].find((r) => r.querySelector('.lrow__name')?.textContent?.startsWith('Navegador próprio'))!

  it('alone: the two links it always had', async () => {
    as('renata', undefined, { people: [renata], browsers: [] })
    await render(<AgentPage id="a1" />)
    expect(buttons(browserRow())).toEqual(expect.arrayContaining(['Abrir o navegador dele', 'Apagar logins']))
    expect(text(browserRow())).not.toMatch(/perfil/)
    await click(button('Abrir o navegador dele', browserRow()))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'team' }])
    await click(button('Apagar logins', browserRow()))
    expect(confirmDialog.mock.calls[0]![0]).toMatchObject({ title: 'Apagar os logins do navegador de Ana?', confirm: 'Apagar logins', danger: true })
    expect(asked('browserAction').at(-1)).toEqual({ agentId: 'a1', action: 'clear', whose: 'team' })
  })

  it('with several people, for an admin: what a profile is, and each one to open; clearing is the team’s only', async () => {
    as('renata', undefined, { browsers: [] })
    await render(<AgentPage id="a1" />)
    expect(text(browserRow().querySelector('.lrow__sub')!)).toMatch(/^Um perfil pra cada pessoa, nas conversas só dela, e um do time, nos canais\. O login de uma pessoa nunca abre pra outra\./)
    expect(buttons(browserRow().querySelector('.lrow__sub')!)).toEqual(['Abrir o perfil do time', 'Abrir o meu perfil', 'Apagar logins do time'])
    await click(button('Abrir o perfil do time', browserRow()))
    await click(button('Abrir o meu perfil', browserRow()))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'team' }, { agentId: 'a1', action: 'show', whose: 'mine' }])
    await click(button('Apagar logins do time', browserRow()))
    const asks = confirmDialog.mock.calls[0]![0]
    expect(asks).toMatchObject({ title: 'Apagar os logins do time no navegador de Ana?', confirm: 'Apagar logins do time', danger: true })
    expect(asks.body).toContain('Só o perfil do time é apagado')
    expect(asks.body).toContain('cada uma sai das suas contas em Cofre › Sessões')
    expect(asked('browserAction').at(-1)).toEqual({ agentId: 'a1', action: 'clear', whose: 'team' })
  })

  it('with several people, for anyone else: only their own profile to open', async () => {
    as('julia', undefined, { browsers: [] })
    await render(<AgentPage id="a1" />)
    expect(text(browserRow().querySelector('.lrow__sub')!)).toContain('Um perfil pra cada pessoa')
    expect(buttons(browserRow().querySelector('.lrow__sub')!)).toEqual(['Abrir o meu perfil'])
  })
})
