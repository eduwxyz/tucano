// While the catalog is empty, nothing leads into the Loja: no row in the sidebar, nothing in Settings ›
// Appearance's list, no ⌘K entry, no link on Leve's "Alguém novo", and its address goes back home. The
// catalog here is an empty one put in place of the real one; store-ui.test.tsx shows every one of these
// again with items, and the last test here with the catalog the app ships.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { STORE } from '../src/shared/store'
import type { Agent, Conversation, Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const kept = new Map<string, string>()
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} },
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
})
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
// Empty unless a test fills it (the last one puts the app's own catalog back).
const catalog = vi.hoisted(() => ({ items: [] as readonly import('../src/shared/store').StoreItem[], real: [] as readonly import('../src/shared/store').StoreItem[] }))
vi.mock('../src/shared/store', async (original) => {
  const real = await original<typeof import('../src/shared/store')>()
  catalog.real = real.STORE
  return {
    ...real,
    get STORE() {
      return catalog.items
    },
    storeItem: (id: string) => catalog.items.find((i) => i.id === id),
    storeItems: (kind: 'agent' | 'team') => catalog.items.filter((i) => i.kind === kind)
  }
})

let fake: State
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    navigate: (v: unknown) => navigate(v),
    updateSettings: vi.fn(),
    ensureTuca: vi.fn(async () => ({ agentId: 'tuca', conversationId: 'tuca-dm' }))
  }
})
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { hashToView } = await import('../src/renderer/src/address')
const { createRoot } = await import('react-dom/client')
const { StorePage } = await import('../src/renderer/src/components/store/Store')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
const { SidebarParts } = await import('../src/renderer/src/components/Workspaces')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { LeveApp } = await import('../src/renderer/src/components/leve/Leve')
const { NewColleague } = await import('../src/renderer/src/components/leve/Chat')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
const geral: Conversation = { id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] }

let root: Root
const draw = async (node: React.ReactNode, s: Partial<State> = {}): Promise<void> => {
  const base = real.getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', agents: [lia], conversations: [geral], connectors: [], routines: [], messages: {}, approvals: [], memories: [], skills: [], toasts: [], ...s, settings: { ...base.settings, ...s.settings } as Settings }
  await act(async () => root.render(node))
}
const texts = (sel: string): string[] => [...document.querySelectorAll(sel)].map((x) => x.textContent ?? '')

beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
  catalog.items = []
})

describe('an empty Loja', () => {
  it('is empty here', () => {
    expect(STORE).toEqual([])
  })

  it('has no row in the sidebar, not even among the ones taken out', async () => {
    await draw(<Sidebar />)
    expect(texts('.sidebar .top-row .nav-item__label')).not.toContain('Loja')
    expect(document.querySelector('.sidebar .icon')).toBeTruthy() // the sidebar did draw
    await draw(<Sidebar />, { settings: { sidebarHidden: ['store', 'board'] } as Settings })
    expect(document.body.textContent).toContain('1 escondido') // the Quadro, and only it
  })

  it('is not on the sidebar list in Settings › Appearance', async () => {
    await draw(<SidebarParts />)
    expect(texts('.sidebar-parts__item')).not.toContain('Loja')
    expect(texts('.sidebar-parts__item').length).toBeGreaterThan(0)
  })

  it('is not among the places ⌘K goes to', async () => {
    // With no channel and no agent, the list before any typing is the screens alone, the Loja's place among them.
    await draw(<Dialogs />, { dialog: { kind: 'search' }, agents: [], conversations: [] })
    const hits = texts('.search__hit .grow')
    expect(hits).toContain('Uso e limites') // the admins' screens are there…
    expect(hits).toContain('Conectores') // …and what comes after the Loja's place
    expect(hits).not.toContain('Loja')
  })

  it('is not offered on Leve’s "Alguém novo"', async () => {
    await draw(<NewColleague />, { settings: { viewMode: 'leve' } as Settings, conversations: [{ id: 'tuca-dm', kind: 'dm', name: 'tuca', members: ['tuca'] }] })
    expect(document.body.textContent).toContain('Quem você quer no time?')
    expect(document.body.textContent).not.toContain('veja a Loja')
  })

  it('sends its address back home: the first channel in Completo, Início in Leve', async () => {
    expect(hashToView('#/store')).toEqual({ kind: 'store' }) // a reload may still bring it
    await draw(<StorePage />, { view: { kind: 'store' } })
    expect(document.querySelector('.lj')).toBeNull()
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'c1' })
    navigate.mockClear()
    await draw(<StorePage item="notas-pro-contador" />, { view: { kind: 'store', item: 'notas-pro-contador' } })
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'c1' })
    navigate.mockClear()
    await draw(<LeveApp />, { settings: { viewMode: 'leve' } as Settings, view: { kind: 'store' } })
    expect(document.querySelector('.lj')).toBeNull()
    expect(navigate).toHaveBeenCalledWith({ kind: 'home' })
  })

  it('is not marked as opened by being sent away', async () => {
    await draw(<StorePage />, { view: { kind: 'store' } })
    expect(kept.get('tucano.store-seen')).toBeUndefined()
  })
})

// The catalog the app ships has an item now: every way in is back.
describe('the Loja with what the app ships', () => {
  it('has its row, its place in the settings list, its ⌘K entry and Leve’s link', async () => {
    catalog.items = catalog.real
    expect(STORE.length).toBeGreaterThan(0)
    await draw(<Sidebar />)
    expect(texts('.sidebar .top-row .nav-item__label')).toContain('Loja')
    await draw(<SidebarParts />)
    expect(texts('.sidebar-parts__item').some((t) => t.includes('Loja'))).toBe(true)
    await draw(<Dialogs />, { dialog: { kind: 'search' }, agents: [], conversations: [] })
    expect(texts('.search__hit .grow')).toContain('Loja')
    await draw(<NewColleague />, { settings: { viewMode: 'leve' } as Settings, conversations: [{ id: 'tuca-dm', kind: 'dm', name: 'tuca', members: ['tuca'] }] })
    expect(document.body.textContent).toContain('veja a Loja')
    await draw(<StorePage />, { view: { kind: 'store' } })
    expect(document.querySelector('.lj-home')).toBeTruthy()
    expect(navigate).not.toHaveBeenCalled()
  })
})

