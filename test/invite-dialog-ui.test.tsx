// Inviting someone in Completo, on screen: the one window (the team's name first while it has none; whom
// for, what they do, the role as two cards, what they see folded into one line), the invite ready to send
// (its message, which may change, on WhatsApp, by e-mail, copied, or just the link), the pending invites in
// Settings › Pessoas, the "<Nome> entrou no time" card, and the ways to start for someone just in.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Invite, Message, Person, Settings } from '../src/shared/types'
import type { Dialog, State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(document, { oninput: null })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
const writeText = vi.fn(async (_: string) => {})
Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText }, configurable: true })

let fake: State
let invites: Invite[] | null = []
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    useInvites: () => invites,
    removedPeople: vi.fn(async () => []),
    createInvite: vi.fn(async () => ({ code: 'CODE', expiresAt: Date.now() + 7 * 86_400_000 })),
    renewInvite: vi.fn(async () => ({ id: 'new', code: 'NEWCODE', expiresAt: Date.now() + 7 * 86_400_000 })),
    inviteLink: (code: string) => `https://time.example/?invite=${code}`,
    openDialog: vi.fn(),
    openExternal: vi.fn(),
    openPair: vi.fn(async () => {}),
    joinedNoticeSeen: vi.fn(async () => {}),
    sendMessage: vi.fn(),
    updateSettings: vi.fn(),
    toast: vi.fn(),
    myDevices: vi.fn(async () => [])
  }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { InviteDialogs, JoinedNotice } = await import('../src/renderer/src/components/InviteFlow')
const { PeoplePane } = await import('../src/renderer/src/components/People')
const { GuestStart } = await import('../src/renderer/src/components/Conversation')
const { inviteText, mailtoUrl, inviteSubject, whatsappUrl } = await import('../src/renderer/src/invite-share')

const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const caio: Person = { id: 'caio', name: 'Caio', role: 'admin', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: 'cuida do comercial' }
const state = (p: Omit<Partial<State>, 'settings'> & { settings?: Partial<Settings> } = {}): State =>
  ({ ...base, ready: true, people: [ana, caio, bia], you: 'ana', agents: [], conversations: [], ...p, settings: { ...base.settings, language: 'pt', workspaceLabel: 'Costa & Lima', ...p.settings } }) as State

let root: Root
beforeEach(() => {
  setLang('pt')
  invites = []
  fake = state()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

const tick = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 5)))
const render = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await tick()
}
const open = (dialog: Dialog, p: Omit<Partial<State>, 'settings'> & { settings?: Partial<Settings> } = {}): Promise<void> => ((fake = { ...state(p), dialog }), render(<><Dialogs /><InviteDialogs /></>))
const text = (): string => document.body.textContent ?? ''
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll('button')] as HTMLButtonElement[]
const button = (label: string | RegExp): HTMLButtonElement => {
  const b = buttons().find((x) => (typeof label === 'string' ? x.textContent?.trim() === label : label.test(x.textContent ?? '')))
  if (!b) throw new Error(`no button ${label}: ${buttons().map((x) => x.textContent).join(' | ')}`)
  return b
}
const click = async (b: Element): Promise<void> => {
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await tick()
}
// linkedom gives an input with no type attribute no type, and React reads typing only in a text field's.
const type = async (input: Element, value: string): Promise<void> => {
  if (input.tagName === 'INPUT' && !input.getAttribute('type')) input.setAttribute('type', 'text')
  let proto: object | null = Object.getPrototypeOf(input)
  let set: ((v: string) => void) | undefined
  while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => {
    set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const field = (label: string): HTMLInputElement => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('.field__label')?.textContent === label)!.querySelector('input, textarea') as HTMLInputElement
const title = (): string => document.querySelector('[role="dialog"]')!.getAttribute('aria-label') ?? ''

describe('the invite window', () => {
  it("asks the team's name first while it has none, and saves it on Continuar", async () => {
    await open({ kind: 'invite' }, { settings: { workspaceLabel: '' } })
    expect(title()).toBe('Como se chama o time?')
    expect(text()).toContain('Antes do primeiro convite')
    expect(text()).toContain('Escolher uma imagem')
    expect(button('Continuar').disabled).toBe(true)
    await type(field('Nome da empresa ou do time'), 'Costa & Lima')
    await click(button('Continuar'))
    expect(store.updateSettings).toHaveBeenCalledWith({ workspaceLabel: 'Costa & Lima' })
    expect(document.querySelector('.invite-roles')).not.toBeNull()
  })

  it('"Agora não" goes on to the invite without a name, and the name is not asked again', async () => {
    await open({ kind: 'invite' }, { settings: { workspaceLabel: '' } })
    await click(button('Agora não'))
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: expect.objectContaining({ teamNameSkipped: true }) })
    expect(store.updateSettings).not.toHaveBeenCalledWith(expect.objectContaining({ workspaceLabel: expect.anything() }))
    expect(title()).toBe('Convidar alguém')
  })

  it('once skipped, the window opens on the invite', async () => {
    await open({ kind: 'invite' }, { settings: { workspaceLabel: '', onboarding: { done: true, teamNameSkipped: true } } })
    expect(title()).toBe('Convidar alguém')
  })

  it('names the team, asks whom for and what they do; the role is two cards for the owner', async () => {
    await open({ kind: 'invite' })
    expect(title()).toBe('Convidar pra Costa & Lima')
    expect(field('Nome')).toBeTruthy()
    expect(field('O que faz')).toBeTruthy()
    expect(text()).toContain('A pessoa confirma ao entrar.')
    expect([...document.querySelectorAll('[role="radio"] b')].map((b) => b.textContent)).toEqual(['Membro', 'Admin'])
  })

  it('an admin invites members only: one card', async () => {
    await open({ kind: 'invite' }, { you: 'caio' })
    expect([...document.querySelectorAll('[role="radio"] b')].map((b) => b.textContent)).toEqual(['Membro'])
  })

  it('folds what they see into one line, "Tudo", until Escolher opens the choice', async () => {
    await open({ kind: 'invite' })
    expect(document.querySelector('.invite-sees__what')!.textContent).toBe('Tudo: todos os agentes e canais')
    expect(document.querySelector('.access-modes')).toBeNull()
    await click(button('Escolher'))
    expect(document.querySelector('.access-modes')).not.toBeNull()
  })

  it('an admin sees everything: no choice to make', async () => {
    await open({ kind: 'invite' })
    await click(button(/^Admin/))
    expect(document.querySelector('.invite-sees__what')!.textContent).toBe('Admins sempre veem tudo.')
    expect(buttons().some((b) => b.textContent === 'Escolher')).toBe(false)
  })

  it('makes the invite for the name and shows it ready to send', async () => {
    await open({ kind: 'invite' })
    await type(field('Nome'), ' Júlia ')
    await type(field('O que faz'), 'cuida do comercial')
    await click(button('Criar convite'))
    expect(store.createInvite).toHaveBeenCalledWith({ role: 'member', about: 'cuida do comercial', name: 'Júlia' })
    expect(store.openDialog).toHaveBeenCalledWith({ kind: 'invite-ready', link: 'https://time.example/?invite=CODE', name: 'Júlia', summary: 'Membro · cuida do comercial · vê tudo' })
  })

  it('says why when the engine refuses (a name already here)', async () => {
    vi.mocked(store.createInvite).mockRejectedValueOnce(new Error('Já tem alguém chamado Bia aqui.'))
    await open({ kind: 'invite' })
    await type(field('Nome'), 'Bia')
    await click(button('Criar convite'))
    expect(text()).toContain('Já tem alguém chamado Bia aqui.')
    expect(store.openDialog).not.toHaveBeenCalled()
  })
})

describe('the invite ready to send', () => {
  const link = 'https://time.example/?invite=CODE'
  const ready: Dialog = { kind: 'invite-ready', link, name: 'Júlia', summary: 'Membro · cuida do comercial · vê tudo' }

  it('says whom for and what, with the message written to them', async () => {
    await open(ready)
    expect(title()).toBe('Convite pra Júlia pronto')
    expect(text()).toContain('Membro · cuida do comercial · vê tudo')
    expect(text()).toContain('O link vale 7 dias e entra uma pessoa só.')
    // What the field holds, as it goes out (linkedom keeps a textarea's first value out of its text).
    await click(button('Copiar'))
    expect(writeText).toHaveBeenLastCalledWith(inviteText({ name: 'Júlia', team: 'Costa & Lima', link }))
    expect(writeText.mock.lastCall![0]).toContain('Oi, Júlia!')
  })

  it('sends the message as changed, on WhatsApp or by e-mail', async () => {
    await open(ready)
    const changed = `Oi, Júlia! Bem-vinda.\n${link}`
    await type(document.querySelector('textarea')!, changed)
    await click(button('WhatsApp'))
    expect(store.openExternal).toHaveBeenCalledWith(whatsappUrl(changed))
    await click(button('E-mail'))
    expect(store.openExternal).toHaveBeenCalledWith(mailtoUrl(inviteSubject('Costa & Lima'), changed))
  })

  it('copies the message, or just the link', async () => {
    await open(ready)
    await click(button('Copiar'))
    expect(writeText).toHaveBeenLastCalledWith(inviteText({ name: 'Júlia', team: 'Costa & Lima', link }))
    expect(text()).toContain('Copiado')
    await click(button('copiar só o link'))
    expect(writeText).toHaveBeenLastCalledWith(link)
    expect(store.toast).toHaveBeenCalledWith('Link copiado')
  })

  it('without a name, it is just "Convite pronto"', async () => {
    await open({ kind: 'invite-ready', link, summary: 'Membro · vê tudo' })
    expect(title()).toBe('Convite pronto')
    await click(button('Copiar'))
    expect(writeText.mock.lastCall![0].startsWith('Oi! Te chamei pro Tucano da Costa & Lima')).toBe(true)
  })
})

describe('Settings › Pessoas', () => {
  const now = Date.now()
  const invite = (p: Partial<Invite>): Invite => ({ id: 'i1', role: 'member', about: '', createdBy: 'ana', createdAt: now, expiresAt: now + 7 * 86_400_000, ...p })

  it('Convidar opens the invite window', async () => {
    fake = state()
    await render(<PeoplePane />)
    await click(button(/^\s*Convidar$/))
    expect(store.openDialog).toHaveBeenCalledWith({ kind: 'invite' })
  })

  it('a pending invite shows whom for, and makes another link ready to send', async () => {
    invites = [invite({ name: 'Júlia', about: 'cuida do comercial' })]
    fake = state()
    await render(<PeoplePane />)
    const row = [...document.querySelectorAll('.table__row')].find((r) => r.textContent?.includes('Júlia'))!
    expect(row.textContent).toContain('cuida do comercial')
    expect(row.textContent).toMatch(/Enviado hoje · vale até/)
    await click([...row.querySelectorAll('button')].find((b) => b.textContent === 'Gerar outro link')!)
    expect(store.renewInvite).toHaveBeenCalledWith('i1')
    expect(store.openDialog).toHaveBeenCalledWith(expect.objectContaining({ kind: 'invite-ready', link: 'https://time.example/?invite=NEWCODE', name: 'Júlia' }))
  })
})

describe('"<Nome> entrou no time"', () => {
  const joined = (personId: string, restored?: boolean): Partial<State> => ({ inbox: { approvals: [], questions: [], joined: [{ personId, at: Date.now(), ...(restored ? { restored } : {}) }] } })

  it('says who came in and as what; Dar oi opens our conversation and puts it away', async () => {
    fake = state(joined('bia'))
    await render(<JoinedNotice />)
    expect(document.querySelector('.joined-card strong')!.textContent).toBe('Bia entrou no time')
    expect(text()).toContain('Membro · cuida do comercial · vê tudo')
    await click(button('Dar oi'))
    expect(store.openPair).toHaveBeenCalledWith('bia')
    expect(store.joinedNoticeSeen).toHaveBeenCalledWith('bia')
    expect(document.querySelector('.joined-card')).toBeNull()
  })

  it('Ver o acesso opens what they see', async () => {
    fake = state(joined('bia'))
    await render(<JoinedNotice />)
    await click(button('Ver o acesso'))
    expect(store.openDialog).toHaveBeenCalledWith({ kind: 'person-access', personId: 'bia' })
    expect(store.joinedNoticeSeen).toHaveBeenCalledWith('bia')
  })

  it('an admin sees everything: no access to look at; someone back says so', async () => {
    fake = state(joined('caio', true))
    await render(<JoinedNotice />)
    expect(document.querySelector('.joined-card strong')!.textContent).toBe('Caio voltou pro time')
    expect(buttons().some((b) => b.textContent === 'Ver o acesso')).toBe(false)
  })

  it('nothing for someone no longer here', async () => {
    fake = state(joined('zeca'))
    await render(<JoinedNotice />)
    expect(document.querySelector('.joined-card')).toBeNull()
  })
})

describe('someone just in, in their DM with the Tuca', () => {
  const tuca = { id: 't', name: 'Tuca', kind: 'tuca' } as Agent
  const channel: Conversation = { id: 'c1', kind: 'channel', name: 'engenharia', members: [] }
  const dm: Conversation = { id: 'd1', kind: 'dm', name: 't', members: ['t'], owner: 'bia' }
  const welcome: Message = { id: 'm1', conversationId: 'd1', author: { kind: 'agent', id: 't' }, text: 'Oi, Bia!', at: 1 }
  const guestState = (messages: Message[], guest = true): State =>
    state({ you: 'bia', agents: [tuca], conversations: [channel, dm], messages: { d1: messages }, settings: { onboarding: { done: true, ...(guest ? { guest: { by: 'Ana', byId: 'ana' } } : {}) } } })

  it('offers three ways to start, the third about the first channel; a click sends it', async () => {
    fake = guestState([welcome])
    await render(<GuestStart conversationId="d1" />)
    expect([...document.querySelectorAll('.guest-start__idea')].map((b) => b.textContent)).toEqual(['Me apresenta os agentes', 'O que o time faz aqui?', 'Resume o #engenharia'])
    await click(button('Resume o #engenharia'))
    expect(store.sendMessage).toHaveBeenCalledWith('d1', 'Resume o que rolou no #engenharia nos últimos dias.')
  })

  it('goes away once they said something, and is not there for anyone not just in', async () => {
    fake = guestState([welcome, { id: 'm2', conversationId: 'd1', author: { kind: 'person', id: 'bia' }, text: 'oi', at: 2 }])
    await render(<GuestStart conversationId="d1" />)
    expect(document.querySelector('.guest-start')).toBeNull()
    fake = guestState([welcome], false)
    await render(<GuestStart conversationId="d1" />)
    expect(document.querySelector('.guest-start')).toBeNull()
  })
})

describe('Tucano accounts', () => {
  afterEach(() => { Object.assign(window, { __TUCANO_WEB__: false }) })

  it('requires an email on the server only', async () => {
    await open({ kind: 'invite' })
    expect(document.querySelector('input[type=email]')).toBeNull()
    Object.assign(window, { __TUCANO_WEB__: true })
    await open({ kind: 'invite' })
    expect(button('Criar convite').disabled).toBe(true)
    expect(field('E-mail').hasAttribute('required')).toBe(true)
    await type(field('E-mail'), 'bia@example.org')
    await click(button('Criar convite'))
    expect(store.createInvite).toHaveBeenCalledWith(expect.objectContaining({ email: 'bia@example.org' }))
  })

  it('shows missing email and lets me defer confirmation for a week', async () => {
    const { EmailBanner } = await import('../src/renderer/src/components/EmailBanner')
    Object.assign(window, { __TUCANO_WEB__: true })
    await render(<><PeoplePane /><EmailBanner /></>)
    expect(text()).toContain('Sem e-mail')
    expect(document.querySelector('a[href="/conta/vincular"]')?.textContent).toBe('Confirmar e-mail')
    const now = Date.now()
    await click(button('Agora não'))
    const at = vi.mocked(store.updateSettings).mock.lastCall![0].emailReminderAt!
    expect(at - now).toBeGreaterThanOrEqual(7 * 86_400_000)
    expect(at - Date.now()).toBeLessThanOrEqual(7 * 86_400_000)
    fake = state({ settings: { emailReminderAt: at } })
    await render(<EmailBanner />)
    expect(text()).toBe('')
  })
})
