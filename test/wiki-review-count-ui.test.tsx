// The review count moved into the Wiki tab: the full label is its own button beside the tab, the
// old chip under the tabs is gone, and the count only shows for an admin on the active Wiki tab.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { HubTab } from '../src/renderer/src/components/Hubs'
import type { State, View } from '../src/renderer/src/store'

const wikiData = {
  dir: 'C:/tmp/wiki',
  pages: [{ kind: 'Topic' }],
  kinds: ['Topic'],
  log: [],
  graph: { nodes: [], edges: [] },
  findings: 7,
  sources: 0,
  pending: 0,
  server: false,
  recent: [],
  held: []
}

let fake: State
let rerender = (): void => {}
const go = vi.fn((view: View) => {
  fake = { ...fake, view }
  rerender()
})

vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: (view: View) => go(view) }
})
vi.mock('../src/renderer/src/rpc', () => ({
  connect: vi.fn(async () => {}),
  disconnect: vi.fn(async () => {}),
  call: vi.fn(async (method: string) => {
    if (method === 'wiki') return wikiData
    if (method === 'wikiReview') return { at: 0, running: false, findings: [] }
    return []
  })
}))

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { innerWidth: 1440, innerHeight: 900, tucano: {} })
Object.assign(globalThis, {
  matchMedia: () => ({ matches: true }),
  requestAnimationFrame: (f: () => void) => setTimeout(f, 0) as unknown as number,
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
})
window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 100, bottom: 136, left: 100, right: 300, width: 200, height: 36, x: 100, y: 100, toJSON: () => ({}) })

const { getState } = await import('../src/renderer/src/store')
const { WikiView } = await import('../src/renderer/src/components/Wiki')
const { Hub } = await import('../src/renderer/src/components/Hubs')
const { createRoot } = await import('react-dom/client')

let root: Root
let current: HubTab = 'wiki'
const page = (tab: HubTab): ReactNode => (tab === 'wiki' ? <WikiView /> : <span>other page</span>)
const renderTab = async (tab: HubTab): Promise<void> => {
  current = tab
  fake = { ...fake, view: { kind: tab } as View }
  await act(async () => root.render(<Hub tab={tab}>{page(tab)}</Hub>))
  await act(async () => new Promise((r) => setTimeout(r, 10)))
}
const tab = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.hub__tab[data-tab="wiki"]')!
const count = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('.hub__tab-count')

beforeEach(() => {
  setLang('en')
  document.getElementById('root')!.innerHTML = ''
  const base = getState()
  fake = {
    ...base,
    ready: true,
    view: { kind: 'wiki' },
    wikiRev: 0,
    people: [{ id: 'you', name: 'You', role: 'owner', about: '' }],
    you: 'you',
    settings: { ...base.settings, onboarding: { ...(base.settings.onboarding ?? {}), fresh: false, showAll: true } }
  } as State
  go.mockClear()
  root = createRoot(document.getElementById('root')!)
  rerender = () => {
    void act(async () => root.render(<Hub tab={current}>{page(current)}</Hub>))
  }
})

afterEach(async () => {
  await act(async () => root.unmount())
})

describe('the Wiki review count in the tab', () => {
  it('shows the full label on a separate button and no chip under the tabs', async () => {
    await renderTab('wiki')
    expect(tab()).toBeTruthy()
    expect(tab().textContent).toContain('Wiki')
    expect(count()?.textContent).toContain('7 things to look after')
    expect(count()?.getAttribute('aria-label')).toContain('Open the wiki review: 7 things to look after')
    expect(tab().contains(count())).toBe(false)
    expect(count()?.parentElement).toBe(tab().parentElement)
    expect(count()?.tagName).toBe('BUTTON')
    expect(document.querySelector('.wk-watch')).toBeNull()
  })

  it('hides the count on the other knowledge tabs', async () => {
    for (const other of ['memory', 'skills', 'documents'] as const) {
      await renderTab(other)
      expect(document.querySelector('.hub__tab-count')).toBeNull()
    }
  })

  it('hides the count from someone who cannot decide reviews', async () => {
    fake = { ...fake, people: [{ id: 'you', name: 'You', role: 'member', about: '' }] } as State
    await renderTab('wiki')
    expect(count()).toBeNull()
  })

  it('opens the review side panel when the count is clicked', async () => {
    await renderTab('wiki')
    await act(async () => count()!.click())
    expect(go).toHaveBeenCalledWith({ kind: 'wiki', tab: 'review' })
    await act(async () => new Promise((r) => setTimeout(r, 10)))
    expect(document.querySelector('.wk-panel')).toBeTruthy()
    expect(document.querySelector('.wk-panel')?.textContent).toContain('Care')
  })
})
