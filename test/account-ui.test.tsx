// Configurações › Geral › Conta do Tucano: optional, says what goes to the account, lists the account's
// Tucanos and takes one out.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountState } from '../src/shared/account'
import { setLang } from '../src/shared/lang'
import type { Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} }
})
Object.assign(window, { tucano: {}, innerWidth: 1000, innerHeight: 700 })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../src/renderer/src/rpc', async (original) => ({ ...(await original<typeof import('../src/renderer/src/rpc')>()), call: rpc }))
const confirm = vi.hoisted(() => vi.fn(async () => true))
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({ ...(await original<typeof import('../src/renderer/src/components/Dialogs')>()), confirmDialog: confirm }))

let fake: State
const toast = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), toast: (text: string) => toast(text) }
})
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AccountCard } = await import('../src/renderer/src/components/Account')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'admin', about: '' }
const signedIn: AccountState = {
  account: { email: 'ana@example.org', name: 'Ana', admin: false },
  linked: true,
  tucanos: [
    { id: 't-mac', name: 'Estudio', platform: 'mac', version: '0.5.1', linkedAt: '2026-12-15T10:00:00Z', lastSeenAt: new Date().toISOString(), here: true },
    { id: 't-pro', name: 'Escritório', platform: 'server', version: '0.5.0', linkedAt: '2026-12-01T10:00:00Z', lastSeenAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), here: false }
  ]
}

let root: Root
const draw = async (you: Person): Promise<void> => {
  const base = real.getState()
  fake = { ...base, ready: true, people: [ana, bia], you: you.id, settings: { ...base.settings } as Settings }
  await act(async () => root.render(<AccountCard />))
}
const text = (): string => document.body.textContent ?? ''
const button = (has: string): HTMLButtonElement => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes(has))
  if (!b) throw new Error(`no button with "${has}"`)
  return b as HTMLButtonElement
}
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))

beforeEach(() => {
  setLang('pt')
  rpc.mockReset()
  confirm.mockClear()
  toast.mockClear()
  root = createRoot(document.getElementById('root')!)
})
afterEach(() => act(async () => root.unmount()))

describe('the account card', () => {
  it('signed out: optional, says what goes to the account, and opens the sign-in', async () => {
    rpc.mockResolvedValueOnce(null)
    await draw(ana)
    expect(text()).toContain('O Tucano funciona igual sem conta')
    expect(text()).toContain('Nada daqui vai pra conta: nem agentes, nem conversas, nem chaves.')
    await click(button('Entrar ou criar conta'))
    expect(text()).toContain('Entrando, este Tucano fica na sua conta.')
  })

  it('tells someone who isn’t the owner that they sign in for themselves', async () => {
    rpc.mockResolvedValueOnce(null)
    await draw(bia)
    await click(button('Entrar ou criar conta'))
    expect(text()).toContain('Você entra só pra você: este Tucano continua de quem o montou.')
  })

  it('signed in: the account, this Tucano marked, the others with when they were opened, and one taken out', async () => {
    rpc.mockResolvedValueOnce(signedIn)
    await draw(ana)
    expect(text()).toContain('ana@example.org · Este Tucano está na sua conta.')
    const rows = [...document.querySelectorAll('.account-list li')].map((li) => li.textContent)
    expect(rows[0]).toContain('Estudioeste')
    expect(rows[0]).toContain('Mac · versão 0.5.1')
    expect(rows[1]).toContain('Servidor · versão 0.5.0 · aberto há 3 dias')
    rpc.mockResolvedValueOnce({ ...signedIn, tucanos: [signedIn.tucanos[0]!] })
    await click([...document.querySelectorAll('.account-list li')][1]!.querySelector('button')!)
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Tirar Escritório da conta?' }))
    expect(rpc).toHaveBeenLastCalledWith('accountUnlink', { id: 't-pro' })
    expect(document.querySelectorAll('.account-list li')).toHaveLength(1)
  })

  it('signs out after saying this Tucano leaves the account too', async () => {
    rpc.mockResolvedValueOnce(signedIn).mockResolvedValueOnce(undefined)
    await draw(ana)
    await click(button('Sair'))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining('Este Tucano sai da sua conta junto.') }))
    expect(rpc).toHaveBeenLastCalledWith('accountLeave')
    expect(text()).toContain('Entrar ou criar conta')
  })
})
