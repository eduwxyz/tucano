// The single-letter and arrow keys of the routines, the report and the wiki do nothing while
// something is open over the page: a window, the notifications, an open list of choices or a menu.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Person, Report, Routine } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const navigate = vi.fn()
const loadReport = vi.fn<(week: number) => Promise<Report>>()
const call = vi.fn(async (method: string, _params?: unknown) => (method === 'wikiChanges' || method === 'wikiSources' ? [] : undefined))
vi.mock('../src/renderer/src/rpc', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/rpc')>()),
  call: (method: string, params?: unknown) => call(method, params),
  connect: vi.fn(),
  disconnect: vi.fn()
}))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    navigate: (v: unknown) => navigate(v),
    loadReport: (week: number) => loadReport(week)
  }
})
const { getState } = await import('../src/renderer/src/store')
const { startOfWeek, shiftWeek } = await import('../src/renderer/src/components/ui')
const { createRoot } = await import('react-dom/client')
const { RoutinesPage } = await import('../src/renderer/src/components/Routines')
const { ReportPage } = await import('../src/renderer/src/components/Report')
const { WikiView } = await import('../src/renderer/src/components/Wiki')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
const routine: Routine = { id: 'r1', name: 'Vigia', agentId: 'a1', conversationId: 'd1', prompt: 'x', schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' }, enabled: true, createdAt: 0 }
const report: Report = { since: 0, until: 0, agents: [], skills: [], work: [], tools: [] }

let root: Root
let mounted: HTMLElement
const render = async (node: ReactNode): Promise<void> => {
  mounted = document.createElement('div')
  document.getElementById('root')!.append(mounted)
  root = createRoot(mounted as unknown as Element)
  await act(async () => root.render(node))
}
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 5)))
const fire = async (key: string): Promise<void> => {
  await act(async () => void document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), { key })))
  await settle()
}
const withOverlay = async <T,>(selector: string, body: () => Promise<T>): Promise<T> => {
  const overlay = document.createElement('div')
  if (selector === '[aria-modal="true"]') overlay.setAttribute('aria-modal', 'true')
  else if (selector === '[role="menu"]') overlay.setAttribute('role', 'menu')
  else overlay.className = selector.slice(1)
  document.body.appendChild(overlay)
  try {
    return await body()
  } finally {
    overlay.remove()
  }
}
const text = (): string => document.body.textContent ?? ''

beforeEach(() => {
  setLang('pt')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 18, 12, 0))
  vi.clearAllMocks()
  loadReport.mockResolvedValue(report)
  fake = {
    ...getState(),
    ready: true,
    people: [ana],
    you: 'ana',
    agents: [lia],
    conversations: [{ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] }],
    routines: [routine],
    messages: { d1: [] },
    connectors: []
  } as State
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.getElementById('root')!.innerHTML = ''
  vi.useRealTimers()
})

describe('the keys of a page behind something open', () => {
  it('routines: N, arrows and T do nothing behind the notifications, a window or a menu, and work once it closes', async () => {
    await render(<RoutinesPage />)
    for (const overlay of ['.notices', '.modal', '[aria-modal="true"]', '.select__menu', '[role="menu"]']) {
      await withOverlay(overlay, async () => {
        const before = text()
        await fire('n')
        expect(document.querySelector('.form-modal')).toBeNull()
        await fire('ArrowLeft')
        expect(text()).toBe(before)
        await fire('ArrowRight')
        expect(text()).toBe(before)
        await fire('t')
        expect(text()).toBe(before)
      })
    }
    await fire('n')
    expect(document.querySelector('.form-modal')).not.toBeNull()
  })

  it('report: arrows do nothing behind a window, the notifications or a menu, and work once it closes', async () => {
    await render(<ReportPage />)
    const now = startOfWeek(Date.now())
    loadReport.mockClear()
    const before = text()
    for (const overlay of ['.notices', '.modal', '[aria-modal="true"]', '.select__menu', '[role="menu"]']) {
      await withOverlay(overlay, async () => {
        await fire('ArrowLeft')
        await fire('ArrowRight')
        await fire('t')
        expect(loadReport).not.toHaveBeenCalled()
        expect(text()).toBe(before)
      })
    }
    await fire('ArrowLeft')
    expect(loadReport).toHaveBeenCalledWith(shiftWeek(now, -1))
    expect(text()).not.toBe(before)
  })

  it('wiki: N, E and / do nothing behind the notifications or a window, and work once it closes', async () => {
    fake = { ...fake, view: { kind: 'wiki' } }
    await render(<WikiView />)
    await settle()
    for (const overlay of ['.notices', '.modal', '[aria-modal="true"]', '.select__menu', '[role="menu"]']) {
      await withOverlay(overlay, async () => {
        await fire('n')
        await fire('/')
        expect(navigate).not.toHaveBeenCalled()
        expect(document.querySelector('.wk-palette')).toBeNull()
      })
    }
    navigate.mockClear()
    await fire('n')
    expect(navigate).toHaveBeenCalledWith({ kind: 'wiki', edit: true, title: '' })
    navigate.mockClear()
    await fire('/')
    expect(document.querySelector('.wk-palette')).not.toBeNull()
  })

  it('wiki: E behind a window does nothing, and edits the open page once it closes', async () => {
    fake = { ...fake, view: { kind: 'wiki', title: 'Home' } }
    await render(<WikiView />)
    await settle()
    await withOverlay('.notices', async () => {
      await fire('e')
      expect(navigate).not.toHaveBeenCalled()
    })
    await fire('e')
    expect(navigate).toHaveBeenCalledWith({ kind: 'wiki', title: 'Home', edit: true })
  })

  it('wiki: Esc still closes the open page behind a menu', async () => {
    fake = { ...fake, view: { kind: 'wiki', title: 'Home' } }
    await render(<WikiView />)
    await settle()
    await withOverlay('.select__menu', async () => {
      await fire('Escape')
    })
    expect(navigate).toHaveBeenCalledWith({ kind: 'wiki' })
  })
})
