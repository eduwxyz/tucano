// The account's menu in Completo: the person first, the workspaces with what is new said in words, a pencil
// on each, the servers, and pausing them all once there is more than one.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Person } from '../src/shared/types'
import type { WorkspaceSummary } from '../src/shared/workspaces'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), openDialog: vi.fn(), navigate: vi.fn(), setTab: vi.fn() }
})
const { getState, openDialog, navigate, setTab } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { WorkspaceMenu } = await import('../src/renderer/src/components/Workspaces')

const ana: Person = { id: 'ana', name: 'Ana Souza', role: 'owner', about: '' }
const ws = (id: string, name: string, p: Partial<WorkspaceSummary> = {}): WorkspaceSummary => ({ id, name, isDefault: id === 'w1', paused: false, unread: 0, approvals: 0, status: 'ready', ...p })
const api = { switch: vi.fn(async () => {}), setPaused: vi.fn(async () => {}) }

let root: Root
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 5)))
const click = async (el: Element | null | undefined): Promise<void> => {
  await act(async () => void el!.dispatchEvent(new window.Event('click', { bubbles: true })))
  await settle()
}
const open = async (workspaces: WorkspaceSummary[], more: object = {}, me: Person | undefined = ana): Promise<void> => {
  Object.assign(window, { tucano: { workspaces: { ...api, list: async () => ({ selected: 'w1', workspaces }), subscribe: () => () => {} }, ...more } })
  await act(async () => root.render(<WorkspaceMenu account me={me} />))
  await settle()
  await click(document.querySelector('.workspace-picker__button'))
}
const places = (): string[] => [...document.querySelectorAll('.acct__place .acct__who')].map((e) => [...e.children].map((x) => x.textContent).join(' | '))
const place = (name: string): Element => [...document.querySelectorAll('.acct__place')].find((e) => e.querySelector('strong')?.textContent === name)!
const item = (text: string): Element | undefined => [...document.querySelectorAll('[role="menu"] button')].find((b) => b.textContent?.includes(text))

beforeEach(() => {
  setLang('pt')
  const base = getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', settings: { ...base.settings, workspaceName: 'Loja da Ana' } } as State
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe("the account's menu", () => {
  it('starts with the person, and opens their profile', async () => {
    await open([ws('w1', 'Loja da Ana')])
    expect(document.querySelector('.acct__me')!.textContent).toBe('ASAna SouzaDonoMeu perfil')
    await click(document.querySelector('.acct__me'))
    expect(setTab).toHaveBeenCalledWith('settings', 'pessoas')
    expect(navigate).toHaveBeenCalledWith({ kind: 'settings' })
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('says what is new in the other workspaces in words, in the same order wherever you are', async () => {
    await open([
      ws('w2', 'Estúdio', { approvals: 2, unread: 5 }),
      ws('w1', 'Loja da Ana', { approvals: 3, unread: 1 }),
      ws('w3', 'Pessoal', { paused: true }),
      ws('w4', 'Testes', { unread: 1 }),
      ws('w5', 'Vazio'),
      ws('w6', 'Zebra', { status: 'failed' })
    ])
    expect(places()).toEqual([
      'Estúdio | Neste Mac · 2 aprovações · 5 novas',
      'Loja da Ana | Neste Mac',
      'Pessoal | Neste Mac · Pausado',
      'Testes | Neste Mac · 1 mensagem nova',
      'Vazio | Neste Mac',
      'Zebra | Não abriu. Clique para tentar de novo'
    ])
    expect(place('Loja da Ana').querySelector('.acct__here')).not.toBeNull()
    expect(document.querySelectorAll('.acct__here')).toHaveLength(1)
    await click(place('Estúdio').querySelector('button'))
    expect(api.switch).toHaveBeenCalledWith('w2')
  })

  it("opens a workspace's own window from its pencil", async () => {
    await open([ws('w1', 'Loja da Ana'), ws('w2', 'Estúdio')])
    const pencil = place('Estúdio').querySelector('.acct__pencil')!
    expect(pencil.getAttribute('aria-label')).toBe('Editar Estúdio')
    await click(pencil)
    expect(openDialog).toHaveBeenCalledWith({ kind: 'workspaces', edit: 'w2' })
  })

  it('pauses every workspace only when there is more than one, and resumes them once all are paused', async () => {
    await open([ws('w1', 'Loja da Ana')])
    expect(item('Pausar o time')).toBeTruthy()
    expect(item('Pausar todos os workspaces')).toBeUndefined()
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await open([ws('w1', 'Loja da Ana'), ws('w2', 'Estúdio', { paused: true })])
    await click(item('Pausar todos os workspaces'))
    expect(api.setPaused).toHaveBeenLastCalledWith(true)
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await open([ws('w1', 'Loja da Ana', { paused: true }), ws('w2', 'Estúdio', { paused: true })])
    await click(item('Retomar todos os workspaces'))
    expect(api.setPaused).toHaveBeenLastCalledWith(false)
  })

  it('lists the servers after the workspaces, without a pencil', async () => {
    const go = vi.fn()
    await open([ws('w1', 'Loja da Ana')], { servers: { list: async () => [{ id: 's1', name: 'casa.example.com', open: false }], onChanged: () => () => {}, open: go } })
    expect(places()).toEqual(['Loja da Ana | Neste Mac', 'casa.example.com | No servidor'])
    expect(place('casa.example.com').querySelector('.acct__pencil')).toBeNull()
    await click(place('casa.example.com').querySelector('button'))
    expect(go).toHaveBeenCalledWith('s1')
  })

  it("on a server's page in the desktop app, goes back to this computer's workspaces", async () => {
    const desk = { list: async () => ({ workspaces: [{ id: 'w1', name: 'Eduardo' }], servers: [{ id: 's2', name: 'Casa', host: 'casa.example.com', open: false }, { id: 's1', name: 'loja.example.com', open: true }] }), onChanged: () => () => {}, go: vi.fn(), own: vi.fn(), os: 'darwin' }
    Object.assign(window, { tucano: { places: desk } })
    await act(async () => root.render(<WorkspaceMenu account me={ana} />))
    await settle()
    await click(document.querySelector('.workspace-picker__button'))
    expect(places()).toEqual(['Eduardo | Neste Mac', 'Casa | No servidor', 'Loja da Ana | No servidor'])
    expect(document.querySelector('.workspace-picker__button')!.textContent).toBe('LLoja da AnaNo servidor')
    expect(desk.own).toHaveBeenLastCalledWith(true, 'Loja da Ana')
    await click(place('Eduardo').querySelector('button'))
    expect(desk.go).toHaveBeenCalledWith({ kind: 'workspace', id: 'w1' })
  })

  it('alone, starts at the workspace, without a card of the person', async () => {
    Object.assign(window, { tucano: { workspaces: { ...api, list: async () => ({ selected: 'w1', workspaces: [ws('w1', 'Loja da Ana')] }), subscribe: () => () => {} } } })
    await act(async () => root.render(<WorkspaceMenu account />))
    await settle()
    await click(document.querySelector('.workspace-picker__button'))
    expect(document.querySelector('.acct__me')).toBeNull()
    expect(places()).toEqual(['Loja da Ana | Neste Mac'])
  })
})
