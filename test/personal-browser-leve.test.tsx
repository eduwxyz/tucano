// A colleague's browser with one per person and one for the company, in Leve: Ajustes › Onde você entrou (the
// sites each browser is signed in to, to sign out of: the reader's own, and the company's for whoever looks after
// the Tucano), its row in Ajustes, a step and an ok in the reader's own browser, who takes the company's over, the
// browser's card in Leve's words, and the colleague's card. With one person nothing speaks of whose browser it is.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Approval, BrowserSession, BrowserSessions, BrowserView, Conversation, Message, Person, Settings } from '../src/shared/types'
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
const call = vi.fn(async (method: string, p?: unknown): Promise<unknown> => (answers[method] ? answers[method](p) : ['vaultLogins', 'myDevices', 'harnessMcps', 'installedApps', 'openApps'].includes(method) ? [] : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
const confirmDialog = vi.fn(async (_o: { title: string; body?: string; confirm: string; danger?: boolean }) => true)
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({ ...(await original<object>()), confirmDialog: (o: Parameters<typeof confirmDialog>[0]) => confirmDialog(o) }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { LeveApp } = await import('../src/renderer/src/components/leve/Leve')
const { LeveSettings } = await import('../src/renderer/src/components/leve/LeveSettings')
const { SignedIn, companySitesWords } = await import('../src/renderer/src/components/leve/SignedIn')
const { LeveApproval } = await import('../src/renderer/src/components/leve/Message')
const { Decide } = await import('../src/renderer/src/components/leve/Decide')
const { Colleague } = await import('../src/renderer/src/components/leve/Colleague')
const { daysAgo } = await import('../src/renderer/src/components/leve/leve-data')
const { MessageRow } = await import('../src/renderer/src/components/Conversation')
const { BrowserCard } = await import('../src/renderer/src/components/Panel')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia Souza', role: 'member', about: '' }
const marcos: Person = { id: 'marcos', name: 'Marcos Lima', role: 'admin', about: '' }
const ana: Agent = { id: 'a1', name: 'Ana', handle: 'ana', role: 'Atendimento', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, browser: true, archived: false, owner: 'renata' }
const clara: Agent = { ...ana, id: 'a2', name: 'Clara', handle: 'clara', role: 'Agenda e reuniões', color: 'violet' }
const channel: Conversation = { id: 'ch', kind: 'channel', name: 'atendimento', members: ['a1'] }
const dm: Conversation = { id: 'dm-julia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'julia' }

// Ana's browser as Júlia has it, on the carrier's site; the company's, on the orders panel; and the one a Tucano of
// one person has.
const hers: BrowserView = { agentId: 'a1', lane: 'a1~julia', person: 'julia', url: 'https://rotasul.example/minhas-remessas', title: 'Minhas remessas', shown: false, log: [], at: 1 }
const companys: BrowserView = { agentId: 'a1', lane: 'a1~team', url: 'https://painel.example/pedidos', title: 'Pedidos', shown: false, log: [], at: 1 }
const only: BrowserView = { agentId: 'a1', lane: 'a1', url: 'https://painel.example/pedidos', title: 'Pedidos', shown: false, log: [], at: 1 }

// A fixed "now", so "há 6 dias" and "ontem" are what the page says whenever the test runs.
const now = new Date(2026, 10, 29, 15, 0).getTime()
const days = (n: number, hour = 11): number => new Date(2026, 10, 29 - n, hour, 40).getTime()
const rota: BrowserSession = { agentId: 'a1', site: 'rotasul.example', since: days(6), used: days(0) }
const portal: BrowserSession = { agentId: 'a1', site: 'portaldofornecedor.example', since: days(21), used: days(9) }
const salas: BrowserSession = { agentId: 'a2', site: 'salas.example', since: days(1), used: days(1, 16) }
const painel: BrowserSession = { agentId: 'a1', site: 'painel.example', since: days(3), used: days(1) }
const banco: BrowserSession = { agentId: 'a2', site: 'banco.example', since: days(2), used: days(2) }

// A click that waits in Ana's browser as Júlia has it, as the runner makes it (account: whose browser).
const click_ = (extra: Partial<Approval> = {}): Approval => ({
  id: 'ap1', hash: 'h', agentId: 'a1', conversationId: 'dm-julia', messageId: 'm1', connectorId: 'navegador', connectorName: 'Navegador', tool: 'navegador_clicar',
  args: { alvo: 'Publicar', url: 'https://rotasul.example/minhas-remessas' }, why: 'Você pediu pra confirmar a coleta.', highRisk: false, state: 'pending', createdAt: 1_000, expiresAt: Date.now() + 3_600_000, requestedBy: 'julia', account: 'julia', ...extra
})

// The words Leve never says.
const NOT_LEVE = /agente|canal|canais|\bDMs?\b|admin|perfil|perfis|sess(ão|ões)|cookie/i

let root: Root
const as = (you: Person, s: Partial<State> = {}): void => {
  fake = {
    ...real.getState(), ready: true, people: [renata, julia, marcos], you: you.id, me: { name: you.name, initials: real.initials(you.name) }, agents: [ana, clara], conversations: [channel, dm],
    connectors: [], browsers: [hers, companys], messages: {}, approvals: [], delegations: [], routines: [], memories: [], skills: [], inbox: { approvals: [], questions: [] }, view: null, panel: null,
    settings: { ...real.getState().settings, viewMode: 'leve' } as Settings, ...s
  } as State
}
// One person, with the one browser each colleague always had.
const alone = (s: Partial<State> = {}): void => as(renata, { people: [renata], browsers: [only], conversations: [{ ...dm, id: 'dm-renata', owner: 'renata' }], ...s })
const render = async (node: ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const text = (el: Element | null | undefined = document.body): string => el?.textContent ?? ''
const button = (label: string, within: Element | Document = document): HTMLButtonElement => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement
const buttons = (within: Element | Document = document): string[] => [...within.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '')
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const asked = (method: string): unknown[] => call.mock.calls.filter((c) => c[0] === method).map((c) => c[1])
const sessions = (d: BrowserSessions): void => void (answers['browserSessions'] = () => d)

// Onde você entrou, as it reads: each colleague with what they do and their sites, and the company's block.
const mineList = (): Element => document.querySelector('section[aria-label="Onde você entrou"]')!
const company = (): Element | null => document.querySelector('section[aria-labelledby="lv-in-company"]')
const groups = (within: Element): string[][] =>
  [...within.querySelectorAll('.lv-in__group')].map((g) => [`${g.querySelector('.lv-h2')!.textContent} · ${g.querySelector('.lv-in__role')?.textContent ?? ''}`, ...[...g.querySelectorAll('.lv-in__row')].map((r) => [...r.querySelectorAll('.lv-set__text > span')].map((x) => x.textContent).join(' | '))])
const site = (name: string, within: Element | Document = document): Element => within.querySelector(`[data-site="${name}"]`)!
const FOOT = 'Sair fecha a sua conta naquele site. A senha, se você guardou, continua em Logins guardados. Esta lista começou agora: o que você abriu antes não aparece, e “Sair de todos” fecha também isso.'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
  answers = {}
  confirmDialog.mockImplementation(async () => true)
  real.openDialog(null)
  as(julia)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('how long ago, by the day', () => {
  it('today, yesterday, days, weeks, and then the date', () => {
    expect(daysAgo(days(0, 9), now)).toBe('hoje')
    expect(daysAgo(days(1, 23), now)).toBe('ontem')
    expect(daysAgo(days(6), now)).toBe('há 6 dias')
    expect(daysAgo(days(13), now)).toBe('há 13 dias')
    expect(daysAgo(days(21), now)).toBe('há 3 semanas')
    expect(daysAgo(new Date(2026, 8, 3, 10).getTime(), now)).toBe('em 03/09')
    setLang('en')
    expect(daysAgo(days(6), now)).toBe('6 days ago')
    expect(daysAgo(days(1), now)).toBe('yesterday')
  })
})

describe('Ajustes has "Onde você entrou", for everyone', () => {
  const row = (): Element => [...document.querySelectorAll('button.lv-set__row')].find((b) => b.textContent?.includes('Onde você entrou'))!

  it('someone who works here: under "Você", with how many sites, and it opens the page', async () => {
    sessions({ mine: [rota, portal, salas], teamCount: { sites: 2, agents: 2 } })
    await render(<LeveSettings />)
    expect(text(row())).toContain('Os sites abertos no navegador de cada colega')
    expect(row().querySelector('.lv-set__value')!.textContent).toBe('3')
    expect(row().closest('section')!.querySelector('h2')!.textContent).toBe('Você')
    await click(row())
    expect(navigate).toHaveBeenCalledWith({ kind: 'vault', tab: 'sessions' })
  })

  it('whoever looks after the Tucano has it too, and with nothing open it shows no count', async () => {
    as(renata)
    sessions({ mine: [], team: [painel] })
    await render(<LeveSettings />)
    expect(row().closest('section')!.querySelector('h2')!.textContent).toBe('Você')
    expect(row().querySelector('.lv-set__value')).toBeNull()
  })

  it('with one person: beside Logins guardados', async () => {
    alone()
    sessions({ mine: [rota] })
    await render(<LeveSettings />)
    expect(row().closest('section')!.querySelector('h2')!.textContent).toBe('Segurança')
    expect(row().querySelector('.lv-set__value')!.textContent).toBe('1')
  })

  it('counts again when the core says a site opened or closed', async () => {
    sessions({ mine: [rota], teamCount: { sites: 0, agents: 0 } })
    await render(<LeveSettings />)
    expect(row().querySelector('.lv-set__value')!.textContent).toBe('1')
    sessions({ mine: [rota, salas], teamCount: { sites: 0, agents: 0 } })
    fake = { ...fake, browserSessionsRev: fake.browserSessionsRev + 1 }
    await render(<LeveSettings />)
    expect(row().querySelector('.lv-set__value')!.textContent).toBe('2')
  })

  it('Leve opens it where Completo opens Cofre › Sessões, and Logins guardados stays where it was', async () => {
    sessions({ mine: [rota], teamCount: { sites: 0, agents: 0 } })
    as(julia, { view: { kind: 'vault', tab: 'sessions' } })
    await render(<LeveApp />)
    expect(document.querySelector('h1')!.textContent).toBe('Onde você entrou')
    as(julia, { view: { kind: 'vault', tab: 'logins' } })
    await render(<LeveApp />)
    expect(document.querySelector('h1')!.textContent).toBe('Logins guardados')
  })
})

describe('Onde você entrou', () => {
  it('with one person: every site, by colleague, and nothing about whose browser it is', async () => {
    alone()
    sessions({ mine: [rota, portal, salas] })
    await render(<SignedIn />)
    expect(document.querySelector('h1')!.textContent).toBe('Onde você entrou')
    expect(text()).toContain('Os sites em que o navegador de cada colega está com uma conta aberta.')
    expect(text()).not.toContain('Ficam abertos só pros seus pedidos')
    expect(groups(mineList())).toEqual([
      ['Ana · Atendimento', 'rotasul.example | Você entrou há 6 dias · usado hoje', 'portaldofornecedor.example | Você entrou há 3 semanas · usado há 9 dias'],
      ['Clara · Agenda e reuniões', 'salas.example | Você entrou ontem · usado ontem']
    ])
    expect(company()).toBeNull()
    expect(text()).not.toMatch(/empresa|quem cuida do Tucano/i)
    expect(text()).toContain(FOOT)
    expect(text()).not.toMatch(NOT_LEVE)
  })

  it('someone who works here: her own sites, and of the company’s only how many', async () => {
    sessions({ mine: [rota, salas], teamCount: { sites: 4, agents: 2 } })
    await render(<SignedIn />)
    expect(text()).toContain('Os sites em que você entrou pelo navegador de cada colega. Ficam abertos só pros seus pedidos.')
    expect(groups(mineList())).toEqual([
      ['Ana · Atendimento', 'rotasul.example | Você entrou há 6 dias · usado hoje'],
      ['Clara · Agenda e reuniões', 'salas.example | Você entrou ontem · usado ontem']
    ])
    expect(company()!.querySelector('h2')!.textContent).toBe('O navegador da empresa')
    expect(text(company())).toContain('Cada colega tem também um navegador da empresa, usado nos grupos.')
    expect(text(company())).toContain('4 sites com a conta da empresa')
    expect(text(company())).toContain('Só quem cuida do Tucano vê a lista e fecha.')
    // Never which sites, and nothing of the company's to close.
    expect(company()!.querySelector('button')).toBeNull()
    expect(company()!.querySelector('[data-site]')).toBeNull()
    expect(text()).toContain(FOOT)
    expect(text()).not.toMatch(NOT_LEVE)
  })

  it('counts the company’s sites as a person would say it: none, one, some', () => {
    expect(companySitesWords(0)).toBe('Nenhum site com a conta da empresa por enquanto.')
    expect(companySitesWords(1)).toBe('1 site com a conta da empresa')
    expect(companySitesWords(4)).toBe('4 sites com a conta da empresa')
  })

  it('whoever looks after the Tucano: their own sites, and the company’s by colleague, each to sign out of', async () => {
    as(marcos)
    sessions({ mine: [rota], team: [painel, banco] })
    await render(<SignedIn />)
    expect(groups(mineList())).toEqual([['Ana · Atendimento', 'rotasul.example | Você entrou há 6 dias · usado hoje']])
    // The company's was opened by whoever of them did: it says when, not who.
    expect(groups(company()!)).toEqual([
      ['Ana · Atendimento', 'painel.example | Aberto há 3 dias · usado ontem'],
      ['Clara · Agenda e reuniões', 'banco.example | Aberto há 2 dias · usado há 2 dias']
    ])
    expect(text(company())).not.toContain('sites com a conta da empresa')
    expect(buttons(company()!)).toEqual(['Sair de todos', 'Sair', 'Sair'])
    await click(button('Sair', site('painel.example', company()!)))
    expect(asked('browserSignOut')).toEqual([{ agentId: 'a1', site: 'painel.example', team: true }])
    expect(text()).not.toMatch(NOT_LEVE)
  })

  it('the company’s list with nothing in it says so', async () => {
    as(renata)
    sessions({ mine: [rota], team: [] })
    await render(<SignedIn />)
    expect(text(company())).toContain('Nenhum site com a conta da empresa por enquanto.')
    expect(buttons(company()!)).toEqual(['Sair de todos'])
  })

  it('empty: when a site shows up here, and "Sair de todos" stays for what was opened before the list', async () => {
    sessions({ mine: [], teamCount: { sites: 0, agents: 0 } })
    await render(<SignedIn />)
    expect(text(mineList())).toBe('Nenhum site aberto por enquanto. Aparece aqui quando você entra num site pelo navegador de um colega.')
    expect(text(company())).toContain('Nenhum site com a conta da empresa por enquanto.')
    expect(button('Sair de todos')).toBeTruthy()
  })

  it('"Sair" closes that one site in that colleague’s browser, and the list is read again', async () => {
    let list = [rota, salas]
    answers['browserSessions'] = () => ({ mine: list, teamCount: { sites: 1, agents: 1 } })
    answers['browserSignOut'] = () => void (list = [salas])
    await render(<SignedIn />)
    const out = button('Sair', site('rotasul.example'))
    expect(out.getAttribute('aria-label')).toBe('Sair de rotasul.example no navegador de Ana')
    await click(out)
    expect(asked('browserSignOut')).toEqual([{ agentId: 'a1', site: 'rotasul.example' }])
    expect(groups(mineList())).toEqual([['Clara · Agenda e reuniões', 'salas.example | Você entrou ontem · usado ontem']])
    expect(confirmDialog).not.toHaveBeenCalled()
  })

  it('"Sair de todos" asks first, says what goes, and closes mine or the company’s', async () => {
    as(marcos)
    sessions({ mine: [rota], team: [painel] })
    await render(<SignedIn />)
    confirmDialog.mockImplementationOnce(async () => false)
    await click(button('Sair de todos'))
    expect(asked('browserSignOut')).toEqual([]) // "Cancelar" leaves everything open
    await click(button('Sair de todos'))
    const mine = confirmDialog.mock.calls.at(-1)![0]
    expect(mine.title).toBe('Sair de todos os sites?')
    expect(mine.body).toContain('Fecha tudo o que você abriu no navegador de cada colega, até o que abriu antes desta lista existir, e apaga o que foi baixado lá.')
    expect(mine.body).toContain('O navegador da empresa e o das outras pessoas não mudam, e as senhas continuam em Logins guardados.')
    expect(mine).toMatchObject({ confirm: 'Sair de todos', danger: true })
    expect(asked('browserSignOut')).toEqual([{}])
    await click(button('Sair de todos', company()!))
    const theirs = confirmDialog.mock.calls.at(-1)![0]
    expect(theirs.title).toBe('Sair de todos os sites da empresa?')
    expect(theirs.body).toContain('Nos grupos, os colegas vão precisar entrar de novo nos sites. O navegador de cada pessoa não muda')
    expect(asked('browserSignOut')).toEqual([{}, { team: true }])
    for (const c of confirmDialog.mock.calls) expect(`${c[0].title} ${c[0].body}`).not.toMatch(NOT_LEVE)
  })

  it('with one person, "Sair de todos" speaks of no one else', async () => {
    alone()
    sessions({ mine: [rota] })
    await render(<SignedIn />)
    await click(button('Sair de todos'))
    const asking = confirmDialog.mock.calls.at(-1)![0]
    expect(asking.body).toBe('Fecha tudo o que está aberto no navegador de cada colega, até o que foi aberto antes desta lista existir, e apaga o que foi baixado lá. Vai ser preciso entrar de novo nos sites. As senhas continuam em Logins guardados.')
    expect(asked('browserSignOut')).toEqual([{}])
  })

  it('one at a time: every button waits while one runs, and a refusal shows on the page', async () => {
    sessions({ mine: [rota, salas], teamCount: { sites: 0, agents: 0 } })
    let refuse: (e: Error) => void = () => {}
    answers['browserSignOut'] = () => new Promise((_, no) => (refuse = no))
    await render(<SignedIn />)
    await click(button('Sair', site('rotasul.example')))
    expect([...document.querySelectorAll('button')].filter((b) => /^Sair/.test(b.textContent ?? '')).every((b) => b.hasAttribute('disabled'))).toBe(true)
    await act(async () => refuse(new Error("Error invoking remote method 'rpc': Error: O navegador de Ana está em uso agora.")))
    await act(async () => new Promise((r) => setTimeout(r, 5)))
    expect(document.querySelector('.lv-draft__error')!.textContent).toBe('O navegador de Ana está em uso agora.')
    expect(button('Sair', site('salas.example')).hasAttribute('disabled')).toBe(false)
  })

  it('reads the list again when the core says it changed', async () => {
    sessions({ mine: [rota], teamCount: { sites: 0, agents: 0 } })
    await render(<SignedIn />)
    expect(asked('browserSessions')).toHaveLength(1)
    sessions({ mine: [rota, salas], teamCount: { sites: 0, agents: 0 } })
    fake = { ...fake, browserSessionsRev: fake.browserSessionsRev + 1 }
    await render(<SignedIn />)
    expect(asked('browserSessions')).toHaveLength(2)
    expect(site('salas.example')).toBeTruthy()
  })

  it('in English, the page is English', async () => {
    setLang('en')
    sessions({ mine: [rota], teamCount: { sites: 1, agents: 1 } })
    await render(<SignedIn />)
    expect(document.querySelector('h1')!.textContent).toBe('Where you signed in')
    expect(groups(document.querySelector('section[aria-label="Where you signed in"]')!)).toEqual([['Ana · Atendimento', 'rotasul.example | You signed in 6 days ago · used today']])
    expect(text(company())).toContain('1 site on the company’s account')
    expect(text(company())).toContain('Only who looks after Tucano sees the list and signs out.')
  })
})

describe('a step of the browser, in Leve', () => {
  const working = (account: string): Message => ({
    id: 'm1', conversationId: 'dm-julia', author: { kind: 'agent', id: 'a1' }, text: '', at: Date.now(),
    run: {
      status: 'working', browser: true,
      steps: [
        { id: 's1', label: 'Abriu', detail: 'rotasul.example', tool: 'navegador_abrir', status: 'done', account },
        { id: 's2', label: 'Clicou', detail: '"Pedidos"', tool: 'navegador_clicar', status: 'done' },
        { id: 's3', label: 'Aprovado', detail: 'Executou.', tool: 'navegador_clicar', status: 'done', account }
      ]
    }
  })
  const tags = (): string[] => [...document.querySelectorAll('.lvw__account')].map((t) => t.textContent ?? '')

  it('in her own browser it says so, and never reads as an account of a service', async () => {
    as(julia, { messages: { 'dm-julia': [working('julia')] } })
    await render(<MessageRow message={working('julia')} grouped={false} />)
    expect(tags()).toEqual(['No seu navegador', 'No seu navegador'])
    expect(text()).not.toMatch(/Sua conta|conta de/)
    // The step that ran in the company's browser says nothing.
    expect(document.querySelectorAll('.lvw__step')[1]!.querySelector('.lvw__account')).toBeNull()
  })

  it('in someone else’s, it names whose', async () => {
    as(renata, { messages: { 'dm-julia': [working('julia')] } })
    await render(<MessageRow message={working('julia')} grouped={false} />)
    expect(tags()).toEqual(['No navegador de Júlia', 'No navegador de Júlia'])
  })

  it('with one person, no tag at all', async () => {
    alone({ messages: { 'dm-julia': [working('renata')] } })
    await render(<MessageRow message={working('renata')} grouped={false} />)
    expect(document.querySelectorAll('.lvw__step').length).toBeGreaterThan(0)
    expect(tags()).toEqual([])
  })
})

describe('an ok on a click in her own browser', () => {
  it('in the conversation it says whose browser it is, and that it is hers alone', async () => {
    await render(<LeveApproval approval={click_()} agent={ana} />)
    expect(text(document.querySelector('.lv-lock'))).toContain('É no navegador de Ana com você: só você decide.')
    expect(text()).not.toMatch(/na sua conta|sempre/i)
    expect(text()).not.toMatch(NOT_LEVE)
  })

  it('on its page too: no one gives it for her, and it does not speak of an account', async () => {
    as(julia, { approvals: [click_()] })
    await render(<Decide id="ap1" />)
    expect(text(document.querySelector('.lv-decide__lead'))).toBe('No navegador de Ana com você. Precisa do seu ok pra seguir.')
    expect(text(document.querySelector('.lv-why'))).toBe('Só você decide: é no navegador de Ana com você. Nem quem cuida de Ana nem quem cuida do Tucano dão esse ok por você, e ninguém mais vê este pedido.')
    expect(text()).not.toMatch(/na sua conta|Por que espera você|sempre/i)
    expect(document.querySelector('.lv-decide__browser')!.getAttribute('aria-label')).toBe('O navegador de Ana, parado nesse passo')
  })

  it('an ok on her own account of a service still speaks of the account', async () => {
    const mail = click_({ connectorId: 'g1', connectorName: 'Gmail', tool: 'send_message', args: { to: 'otavio@mercado.example' } })
    as(julia, { approvals: [mail] })
    await render(<LeveApproval approval={mail} agent={ana} />)
    expect(text()).toContain('É uma ação na sua conta: só você decide.')
    await render(<Decide id="ap1" />)
    expect(text()).toContain('Na sua conta. Precisa do seu ok pra seguir.')
    expect(text()).toContain('Só você decide: é uma ação na sua conta.')
    expect(text()).not.toContain('navegador de Ana com você')
  })

  it('a click in the company’s browser says none of it', async () => {
    const inGroup = click_({ account: undefined, conversationId: 'ch' })
    as(marcos, { approvals: [inGroup] })
    await render(<LeveApproval approval={inGroup} agent={ana} />)
    expect(document.querySelector('.lv-lock')).toBeNull()
    await render(<Decide id="ap1" />)
    expect(text()).not.toMatch(/com você|Só você decide/)
  })
})

describe('taking the browser over, from the ok’s page', () => {
  const ONLY = 'Só quem cuida do Tucano assume o navegador da empresa.'
  const times = (t: string): number => text().split(t).length - 1
  const inGroup = click_({ account: undefined, conversationId: 'ch' })

  it('her own browser is hers to take', async () => {
    as(julia, { approvals: [click_()] })
    await render(<Decide id="ap1" />)
    await click(button('Eu mesmo faço'))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'mine' }])
    expect(text()).not.toContain(ONLY)
  })

  it('the company’s: whoever looks after the Tucano takes it', async () => {
    as(marcos, { approvals: [inGroup] })
    await render(<Decide id="ap1" />)
    await click(button('Eu mesmo faço'))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'team' }])
    expect(text()).not.toContain(ONLY)
  })

  it('the company’s: anyone else gets no button, and one quiet line saying who does', async () => {
    as(julia, { approvals: [inGroup] })
    await render(<Decide id="ap1" />)
    expect(buttons()).not.toContain('Eu mesmo faço')
    expect(buttons()).not.toContain('Assumir')
    expect(times(ONLY)).toBe(1)
    expect(asked('browserAction')).toEqual([])
    expect(text()).not.toMatch(NOT_LEVE)
  })

  it('the same on a step with no way back', async () => {
    as(julia, { approvals: [{ ...inGroup, highRisk: true }] })
    await render(<Decide id="ap1" />)
    expect(buttons()).not.toContain('Eu mesmo clico')
    expect(times(ONLY)).toBe(1)
    as(marcos, { approvals: [{ ...inGroup, highRisk: true }] })
    await render(<Decide id="ap1" />)
    expect(buttons()).toContain('Eu mesmo clico')
  })

  it('with one person the button is there, as it always was', async () => {
    const alonesClick = click_({ account: undefined, conversationId: 'dm-renata', requestedBy: 'renata' })
    alone({ approvals: [alonesClick] })
    await render(<Decide id="ap1" />)
    await click(button('Eu mesmo faço'))
    expect(asked('browserAction')).toEqual([{ agentId: 'a1', action: 'show', whose: 'team' }])
    expect(text()).not.toMatch(/empresa|com você/)
  })
})

describe('the browser’s card, in Leve’s words', () => {
  const tags = (): { text: string; title: string | null }[] => [...document.querySelectorAll('.browser-profile')].map((t) => ({ text: t.textContent ?? '', title: t.getAttribute('title') }))

  it('her own says "Seu"; the company’s, "Da empresa", and who takes it over', async () => {
    await render(<BrowserCard agentId="a1" conversationId="dm-julia" big />)
    expect(tags()).toEqual([{ text: 'Seu', title: 'É só desta conversa. Onde você entra aqui não abre pra mais ninguém do time.' }])
    expect(buttons()).toContain('Assumir')
    expect(text()).not.toMatch(NOT_LEVE)

    await render(<BrowserCard agentId="a1" conversationId="ch" big />)
    expect(tags()).toEqual([{ text: 'Da empresa', title: 'É o dos grupos. Entra só com logins da empresa, e quem está no grupo pode ver.' }])
    expect(buttons()).not.toContain('Assumir')
    expect(text()).toContain('Só quem cuida do Tucano assume o navegador da empresa.')
    expect(text()).not.toMatch(NOT_LEVE)
  })

  it('the small card too, and while someone else drives the company’s it says who', async () => {
    as(julia, { browsers: [hers, { ...companys, shown: true }] })
    await render(<BrowserCard agentId="a1" conversationId="ch" />)
    expect(tags().map((t) => t.text)).toEqual(['Da empresa'])
    expect(text()).toContain('Quem cuida do Tucano está no controle')
    expect(text()).not.toMatch(NOT_LEVE)
  })

  it('in Completo the same card reads as it did', async () => {
    as(julia, { settings: { ...real.getState().settings, viewMode: 'completo' } as Settings })
    await render(<BrowserCard agentId="a1" conversationId="ch" big />)
    expect(tags().map((t) => t.text)).toEqual(['perfil do time'])
    expect(text()).toContain('Só um admin assume o navegador do time.')
    await render(<BrowserCard agentId="a1" conversationId="dm-julia" big />)
    expect(tags()).toEqual([{ text: 'seu perfil', title: 'Só você vê e usa este perfil, nas suas conversas diretas' }])
  })

  it('with one person: no tag and no line', async () => {
    alone()
    await render(<BrowserCard agentId="a1" conversationId="dm-renata" big />)
    expect(tags()).toEqual([])
    expect(text()).not.toMatch(/Seu|empresa/)
  })
})

describe('the colleague’s card: "Um navegador"', () => {
  const row = (): Element => [...document.querySelectorAll('.lv-grow-row')].find((r) => r.textContent?.includes('Um navegador'))!

  it('with more people: what she signs in to stays hers, groups use the company’s, and it leads to her sites', async () => {
    await render(<Colleague id="a1" />)
    expect(text(row())).toContain('entra nos sites e clica')
    expect(text(row().querySelector('small'))).toBe('Onde você entra fica só pra você. Nos grupos, usa o da empresa.')
    expect(text(row())).not.toMatch(NOT_LEVE)
    await click(row())
    expect(navigate).toHaveBeenCalledWith({ kind: 'vault', tab: 'sessions' })
  })

  it('with one person: the line it always had', async () => {
    alone()
    await render(<Colleague id="a1" />)
    expect(text(row())).toBe('Um navegadorentra nos sites e clica')
    await click(row())
    expect(navigate).toHaveBeenCalledWith({ kind: 'connectors' })
  })
})
