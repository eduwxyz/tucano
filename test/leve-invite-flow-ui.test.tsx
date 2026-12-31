// Inviting someone in the Leve, on screen: Chamar alguém from Início while alone (the company's name, the
// sheet before the first invite, then the invite with a name), the invite ready to send, an invite waiting in
// Pessoas getting another link or taken back, and "<Nome> entrou no time" putting itself away.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Invite, Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(document, { oninput: null })
Object.assign(window, { tucano: {}, __TUCANO_WEB__: true })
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
    useInvites: (on = true) => (on ? invites : []),
    removedPeople: vi.fn(async () => []),
    createInvite: vi.fn(async () => ({ code: 'CODE', expiresAt: Date.now() + 7 * 86_400_000 })),
    renewInvite: vi.fn(async () => ({ id: 'new', code: 'NEWCODE', expiresAt: Date.now() + 7 * 86_400_000 })),
    revokeInvite: vi.fn(async () => {}),
    inviteLink: (code: string) => `https://time.example/?invite=${code}`,
    openExternal: vi.fn(),
    openPair: vi.fn(async () => {}),
    navigate: vi.fn(),
    joinedNoticeSeen: vi.fn(async () => {}),
    updateSettings: vi.fn((patch: Partial<Settings>) => void (fake = { ...fake, settings: { ...fake.settings, ...patch } })),
    toast: vi.fn(),
    loadExecutions: vi.fn(async () => ({ rows: [] }))
  }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { PeoplePage } = await import('../src/renderer/src/components/leve/team/People')
const { JoinedCards, LoneTeam } = await import('../src/renderer/src/components/leve/team/Arrival')

const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const ana: Person = { id: 'ana', name: 'Ana Costa', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia Lima', role: 'member', about: 'cuida do comercial' }
const state = (p: Omit<Partial<State>, 'settings'> & { settings?: Partial<Settings> } = {}): State =>
  ({ ...base, ready: true, people: [ana], you: 'ana', agents: [], conversations: [], ...p, settings: { ...base.settings, language: 'pt', workspaceLabel: 'Costa & Lima', ...p.settings } }) as State
const NOW = Date.now()
const waiting = (extra: Partial<Invite> = {}): Invite => ({ id: 'old', role: 'member', email: 'julia@example.org', about: 'cuida do comercial', name: 'Júlia', createdBy: 'ana', createdAt: NOW - 1000, expiresAt: NOW + 6 * 86_400_000, ...extra })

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
const submit = async (form: Element): Promise<void> => {
  await act(async () => void form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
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
const field = (label: string): HTMLInputElement => [...document.querySelectorAll('label.lv-field')].find((l) => l.querySelector('span')?.textContent === label)!.querySelector('input') as HTMLInputElement
// The message as it goes out: Copiar (linkedom keeps a textarea's first value out of its text).
const msg = async (): Promise<string> => (await click(button('Copiar')), writeText.mock.lastCall![0])
const sheet = (): string => document.querySelector('[role="dialog"] .lvt-sheet__title')?.textContent ?? ''

describe('Chamar alguém from Início, alone on a server', () => {
  it('names the company, explains the first invite, then makes one for a name and shows it ready to send', async () => {
    fake = state({ settings: { workspaceLabel: '' } })
    await render(<LoneTeam now={NOW} />)
    await type(field('Nome da empresa'), 'Costa & Lima')
    await submit(document.querySelector('.lvt-h-lone__box')!)
    expect(store.updateSettings).toHaveBeenCalledWith({ workspaceLabel: 'Costa & Lima' })
    expect(sheet()).toBe('Antes de chamar a primeira pessoa')
    await click(button('Continuar'))
    expect(sheet()).toBe('Chamar alguém')
    await type(field('Nome'), 'Júlia')
    await type(field('O que faz'), 'cuida do comercial')
    expect(field('E-mail').hasAttribute('required')).toBe(true)
    await type(field('E-mail'), 'julia@example.org')
    await submit(document.querySelector('form[role="dialog"]')!)
    expect(store.createInvite).toHaveBeenCalledWith({ role: 'member', email: 'julia@example.org', about: 'cuida do comercial', name: 'Júlia' })
    expect(sheet()).toBe('Agora é só mandar pra Júlia')
    expect(text()).toContain('Trabalha aqui · cuida do comercial · vê tudo')
    const message = await msg()
    expect(message).toBe('Oi, Júlia! Te chamei pro Tucano da Costa & Lima, onde a gente trabalha junto com o time de IA. Entra por aqui:\nhttps://time.example/?invite=CODE')
    await click(button('WhatsApp'))
    expect(store.openExternal).toHaveBeenCalledWith(`https://wa.me/?text=${encodeURIComponent(message)}`)
    await click(button('Copiar só o link'))
    expect(writeText).toHaveBeenLastCalledWith('https://time.example/?invite=CODE')
    await click(button('Pronto'))
    expect(sheet()).toBe('')
  })

  it('with an invite made before, goes straight to the invite; Mudar opens what they see', async () => {
    invites = [waiting({ usedAt: NOW - 10 })]
    await render(<LoneTeam now={NOW} />)
    expect(document.querySelector('.lvt-h-lone .lv-field')).toBeNull() // the company has its name
    await submit(document.querySelector('.lvt-h-lone__box')!)
    expect(sheet()).toBe('Chamar alguém')
    expect(text()).not.toContain('Só o que eu escolher')
    await click(button('Mudar'))
    expect(text()).toContain('Só o que eu escolher')
  })

  it('says why an invite could not be made, and stays', async () => {
    vi.mocked(store.createInvite).mockRejectedValueOnce(new Error('Já tem alguém com esse nome.'))
    invites = [waiting({ usedAt: NOW - 10 })]
    await render(<LoneTeam now={NOW} />)
    await submit(document.querySelector('.lvt-h-lone__box')!)
    await type(field('Nome'), 'Ana Costa')
    expect(field('E-mail').hasAttribute('required')).toBe(true)
    await type(field('E-mail'), 'julia@example.org')
    await submit(document.querySelector('form[role="dialog"]')!)
    expect(text()).toContain('Já tem alguém com esse nome.')
    expect(sheet()).toBe('Chamar alguém')
  })
})

describe('an invite waiting, in Pessoas', () => {
  it('another link: the old one goes, the new one is ready to send, and the row stays picked under its new id', async () => {
    invites = [waiting()]
    await render(<PeoplePage />)
    expect(document.querySelector('.lvt-pinvite')).not.toBeNull()
    await click(button('Gerar outro link'))
    expect(store.renewInvite).toHaveBeenCalledWith('old')
    expect(sheet()).toBe('Agora é só mandar pra Júlia')
    expect(await msg()).toContain('https://time.example/?invite=NEWCODE')
    // The 'invites' event reads the list again: the same invite, its new id.
    invites = [waiting({ id: 'new' })]
    await click(button('Pronto'))
    await render(<PeoplePage />)
    expect(document.querySelector('.lvt-pinvite')?.getAttribute('aria-label')).toBe('Júlia')
  })

  it('Cancelar o convite asks once more, there, and Manter keeps it', async () => {
    fake = state({ people: [ana, bia] })
    invites = [waiting()]
    await render(<PeoplePage id="invite:old" />)
    await click(button('Cancelar o convite'))
    expect(text()).toContain('O link deixa de valer. Cancelar mesmo?')
    await click(button('Manter'))
    expect(store.revokeInvite).not.toHaveBeenCalled()
    await click(button('Cancelar o convite'))
    await click(document.querySelector('.lvt-pinvite__ask .lvt-pbad')!)
    expect(store.revokeInvite).toHaveBeenCalledWith('old')
  })
})

describe('"<Nome> entrou no time"', () => {
  it('Dar oi opens our conversation and Ver em Pessoas the person, and either puts it away', async () => {
    fake = state({ people: [ana, bia, { ...bia, id: 'caio', name: 'Caio' }], inbox: { approvals: [], questions: [], joined: [{ personId: 'bia', at: NOW - 10 }, { personId: 'caio', at: NOW - 20 }] } })
    await render(<JoinedCards />)
    expect(document.querySelectorAll('.lvt-h-joined')).toHaveLength(2)
    await click(document.querySelectorAll('.lvt-h-joined')[0]!.querySelector('.lv-btn--go')!)
    expect(store.openPair).toHaveBeenCalledWith('bia')
    expect(store.joinedNoticeSeen).toHaveBeenCalledWith('bia')
    expect(text()).not.toContain('Bia Lima entrou no time')
    await click(button('Ver em Pessoas'))
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'pessoas', id: 'caio' })
    expect(store.joinedNoticeSeen).toHaveBeenCalledWith('caio')
    expect(document.querySelector('.lvt-h-joined')).toBeNull()
  })
})
