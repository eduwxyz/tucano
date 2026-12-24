// PESSOAS in the sidebar, with a team: everyone but me (a row opens our conversation), "acabou de entrar"
// for whoever just came in with my invite, the invites still waiting ("<name> · convite enviado", a menu
// with when it was sent, another link or cancel), and a row to invite someone for whoever may.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, Invite, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div><div id="dialogs"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {}, innerWidth: 1360, innerHeight: 860 })
// The menu keeps itself on screen with its size: linkedom draws nothing.
Object.assign(window.HTMLElement.prototype, { getBoundingClientRect: () => ({ width: 230, height: 120, left: 0, top: 0, right: 230, bottom: 120 }) })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
let invites: Invite[] | null = []
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    useInvites: (on = true) => (on ? invites : []),
    navigate: vi.fn(),
    openPair: vi.fn(async () => {}),
    openDialog: vi.fn(),
    renewInvite: vi.fn(async () => ({ id: 'new', code: 'NEWCODE', expiresAt: Date.now() + 7 * 86_400_000 })),
    revokeInvite: vi.fn(async () => {}),
    inviteLink: (code: string) => `https://time.example/?invite=${code}`,
    updateSettings: vi.fn()
  }
})
const store = await import('../src/renderer/src/store')
const dialogs = await import('../src/renderer/src/components/Dialogs')
const { createRoot } = await import('react-dom/client')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: 'cuida do comercial' }
const caio: Person = { id: 'caio', name: 'Caio', role: 'admin', about: '' }
const pair = (other: string, p: Partial<Conversation> = {}): Conversation => ({ id: `p-${other}`, kind: 'channel', name: '', members: [], pair: true, people: [{ id: 'ana' }, { id: other }], ...p }) as Conversation
const now = Date.now()
const invite = (p: Partial<Invite>): Invite => ({ id: 'i1', role: 'member', about: '', createdBy: 'ana', createdAt: now, expiresAt: now + 7 * 86_400_000, ...p })

let root: Root
let over: Root
const render = async (s: Partial<State>, web = true): Promise<void> => {
  ;(window as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__ = web
  const base = store.getState()
  fake = { ...base, ready: true, people: [ana, bia, caio], you: 'ana', conversations: [], agents: [], ...s, settings: { ...base.settings, sidebarParts: undefined, ...s.settings } } as State
  await act(async () => root.render(<Sidebar />))
  await act(async () => over.render(<dialogs.Dialogs />))
}
const section = (): Element | undefined => [...document.querySelectorAll('.section')].find((x) => x.querySelector('.section__head')?.textContent?.includes('Pessoas'))
const rows = (): string[] => [...section()!.querySelectorAll('.nav-item')].map((r) => r.querySelector('.nav-item__label')?.textContent ?? '')
const rowOf = (text: string): Element => [...section()!.querySelectorAll('.nav-item')].find((r) => r.textContent?.includes(text))!
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
const menuItem = (label: string): Element => [...document.querySelectorAll('.menu__item')].find((b) => b.textContent?.includes(label))!

beforeEach(() => {
  invites = []
  root = createRoot(document.getElementById('root')!)
  over = createRoot(document.getElementById('dialogs')!)
})
afterEach(async () => {
  await act(async () => (root.unmount(), over.unmount()))
  vi.clearAllMocks()
})

describe('PESSOAS in the sidebar', () => {
  it('lists everyone but me; a row opens our conversation, or makes it the first time', async () => {
    await render({ conversations: [pair('bia', { unread: 2 })] })
    expect(rows()).toEqual(['Bia', 'Caio', 'Convidar alguém'])
    expect(rowOf('Bia').querySelector('.badge')!.textContent).toBe('2')
    // The owner and the admins say so; a member says nothing.
    expect(rowOf('Caio').querySelector('.person-item__role')!.textContent).toBe('Admin')
    expect(rowOf('Bia').querySelector('.person-item__role')).toBeNull()
    await click(rowOf('Bia'))
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'p-bia' })
    await click(rowOf('Caio'))
    expect(store.openPair).toHaveBeenCalledWith('caio')
  })

  it('is lit on our conversation', async () => {
    await render({ conversations: [pair('bia')], view: { kind: 'conversation', id: 'p-bia' } })
    expect(rowOf('Bia').className).toContain('is-active')
  })

  it('tags whoever just came in with my invite: "acabou de entrar"', async () => {
    await render({ inbox: { approvals: [], questions: [], joined: [{ personId: 'bia', at: now }] } })
    expect(rowOf('Bia').querySelector('.person-item__new')!.textContent).toBe('acabou de entrar')
    expect(rowOf('Caio').querySelector('.person-item__new')).toBeNull()
  })

  it('shows the invites still waiting by name, or by what they do; not one used or past its week', async () => {
    invites = [invite({ id: 'i1', name: 'Júlia', about: 'cuida do comercial' }), invite({ id: 'i2', about: 'cuida do financeiro' }), invite({ id: 'i3', name: 'Usado', usedAt: now }), invite({ id: 'i4', name: 'Vencido', expiresAt: now - 1 })]
    await render({})
    const waiting = [...section()!.querySelectorAll('.invite-item')].map((r) => `${r.querySelector('.nav-item__label')!.textContent} · ${r.querySelector('.invite-item__sent')!.textContent}`)
    expect(waiting).toEqual(['Júlia · convite enviado', 'cuida do financeiro · convite enviado'])
  })

  it("an invite's menu says whom for, what they will be, when it was sent and until when it works", async () => {
    invites = [invite({ name: 'Júlia', about: 'cuida do comercial' })]
    await render({})
    await click(rowOf('Júlia'))
    const head = document.querySelector('.menu__head')!
    expect(head.querySelector('strong')!.textContent).toBe('Convite pra Júlia')
    expect(head.textContent).toContain('Membro · cuida do comercial · vê tudo')
    expect(head.textContent).toMatch(/Enviado hoje · vale até \d\d\/\d\d/)
  })

  it('"Gerar outro link" renews it and shows it ready to send', async () => {
    invites = [invite({ name: 'Júlia', about: 'cuida do comercial', access: { mode: 'picked', sectors: [], agents: [], channels: [] } })]
    await render({})
    await click(rowOf('Júlia'))
    await click(menuItem('Gerar outro link'))
    expect(store.renewInvite).toHaveBeenCalledWith('i1')
    expect(store.openDialog).toHaveBeenCalledWith({ kind: 'invite-ready', link: 'https://time.example/?invite=NEWCODE', name: 'Júlia', summary: 'Membro · cuida do comercial · vê só o que você escolheu' })
  })

  it('"Cancelar convite" asks first, then takes it back', async () => {
    invites = [invite({ name: 'Júlia' })]
    await render({})
    await click(rowOf('Júlia'))
    await click(menuItem('Cancelar convite'))
    const ask = document.querySelector('[role="dialog"]')!
    expect(ask.getAttribute('aria-label')).toBe('Cancelar o convite pra Júlia?')
    expect(store.revokeInvite).not.toHaveBeenCalled()
    await click([...ask.querySelectorAll('.btn--danger')].find((b) => b.textContent === 'Cancelar convite')!)
    expect(store.revokeInvite).toHaveBeenCalledWith('i1')
  })

  it("an admin's invite made by the owner shows to another admin without a way to change it", async () => {
    invites = [invite({ name: 'Dani', role: 'admin' })]
    await render({ you: 'caio' })
    await click(rowOf('Dani'))
    expect(document.querySelector('.menu__head')!.textContent).toContain('Convite pra Dani')
    expect(document.querySelectorAll('.menu__item')).toHaveLength(0)
  })

  it('"Convidar alguém" opens the invite, for whoever may invite: not a member, not off a server', async () => {
    await render({})
    await click(rowOf('Convidar alguém'))
    expect(store.openDialog).toHaveBeenCalledWith({ kind: 'invite' })
    await render({ you: 'bia' })
    expect(rows().some((r) => r.includes('Convidar alguém'))).toBe(false)
    expect(section()!.querySelector('.section__head button[aria-label="Convidar alguém"]')).toBeNull()
    await render({}, false)
    expect(rows().some((r) => r.includes('Convidar alguém'))).toBe(false)
  })

  it('shows on a server even with the owner alone: just the row to invite', async () => {
    await render({ people: [ana] })
    expect(rows()).toEqual(['Convidar alguém'])
  })
})

describe('the search (Cmd+K), in a team', () => {
  const type = (q: string): Promise<void> =>
    act(async () => {
      const el = document.querySelector('.search input') as unknown as HTMLInputElement
      const props = (el as unknown as Record<string, { onChange: (e: unknown) => void }>)[Object.keys(el).find((k) => k.startsWith('__reactProps'))!]!
      props.onChange({ target: { value: q } })
    })
  const hits = (): string[] => [...document.querySelectorAll('.search__hit')].map((h) => h.querySelector('.grow')?.textContent ?? '')

  it('finds a person by name, with or without a conversation, and opens it; never me', async () => {
    await render({ dialog: { kind: 'search' }, conversations: [pair('bia')] })
    await type('cai')
    expect(hits()[0]).toBe('Caio')
    await click(document.querySelector('.search__hit')!)
    expect(store.openPair).toHaveBeenCalledWith('caio')
    await type('ana')
    expect(hits()).not.toContain('Ana')
  })

  it('finds a person by what they do', async () => {
    await render({ dialog: { kind: 'search' } })
    await type('comercial')
    expect(hits()).toContain('Bia')
  })

  it('lists no one for who is alone here', async () => {
    await render({ dialog: { kind: 'search' }, people: [ana] }, false)
    await type('bia')
    expect(hits()).not.toContain('Bia')
  })
})
