// The window that first shows the looks (components/Looks.tsx): who sees it, trying one on without saving it,
// keeping it, and the way back to it in Settings. The core is a stand-in: what is saved is what is checked.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, updateSettings: vi.fn(), navigate: vi.fn(), setTab: vi.fn(), toast: vi.fn() }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { looksDue, LooksWindow, LOOKS_AFTER_MS } = await import('../src/renderer/src/components/Looks')
const { useSkin } = await import('../src/renderer/src/skin')
const { WhatsNew } = await import('../src/renderer/src/components/Update')

const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const state = (settings: Partial<Settings> = {}): State =>
  ({
    ...base,
    ready: true,
    agents: [{ id: 'a1', name: 'Lia', handle: 'lia', color: 'sky' } as Agent, { id: 't', name: 'Tuca', kind: 'tuca' } as Agent],
    conversations: [{ id: 'c1', kind: 'channel', name: 'vendas', members: [] }, { id: 'c2', kind: 'channel', name: 'ana:bia', pair: true, members: [] }] as Conversation[],
    settings: { ...base.settings, onboarding: { done: true }, ...settings }
  }) as State

let root: Root
const Worn = (): React.ReactNode => <span id="worn">{useSkin()}</span>
const show = async (s: State): Promise<void> => {
  fake = s
  await act(async () => root.render(<><Worn /><LooksWindow /></>))
}
const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const card = (): Element | null => document.querySelector('.looks')
const worn = (): string | undefined => document.getElementById('worn')?.textContent ?? undefined
const button = (text: string): Element => [...document.querySelectorAll('.looks button')].find((b) => b.textContent?.trim() === text)!
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))

beforeEach(() => {
  vi.useFakeTimers()
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('who sees it', () => {
  it('whoever had Tucano before the looks, once, in Completo', () => {
    expect(looksDue(state())).toBe(true)
    expect(looksDue(state({ looksSeen: true }))).toBe(false)
    expect(looksDue(state({ viewMode: 'leve' }))).toBe(false)
    expect(looksDue(state({ onboarding: { done: false } }))).toBe(false)
  })

  it('waits for any window that is open, and comes before the news of the version', async () => {
    const other = document.createElement('div')
    other.className = 'modal'
    document.body.appendChild(other)
    await show(state())
    await wait(LOOKS_AFTER_MS * 3)
    expect(card()).toBeNull()
    other.remove()
    await wait(3_000)
    expect(card()).not.toBeNull()
    await act(async () => root.render(<WhatsNew />))
    expect(document.querySelector('.whats-new')).toBeNull()
  })
})

describe('trying the looks on', () => {
  it('opens on the green one, with this Tucano in small, and wears each one clicked without saving it', async () => {
    await show(state())
    expect(worn()).toBe('papel')
    await wait(LOOKS_AFTER_MS)
    expect(worn()).toBe('mata')
    expect(document.querySelector('.looks-stage')!.textContent).toContain('vendas')
    expect(document.querySelector('.looks-stage')!.textContent).toContain('Lia')
    expect(document.querySelector('.looks-stage')!.textContent).not.toContain('ana:bia')
    expect(document.querySelectorAll('.looks .skins__one')).toHaveLength(8)
    await click(document.querySelectorAll('.looks .skins__one')[6]!)
    expect(worn()).toBe('olinda')
    expect(button('Ficar com Olinda')).toBeTruthy()
    expect(store.updateSettings).not.toHaveBeenCalled()
  })

  it('melts one look into the next, and picking another before it ends breaks nothing', async () => {
    const skipped = vi.fn(() => Promise.reject(new Error('Transition was skipped')))
    const melt = vi.fn((update: () => void) => (update(), { ready: skipped(), finished: skipped() }))
    Object.assign(document, { startViewTransition: melt })
    const failed = vi.fn()
    process.on('unhandledRejection', failed)
    await show(state())
    await wait(LOOKS_AFTER_MS)
    await click(document.querySelectorAll('.looks .skins__one')[2]!)
    await click(document.querySelectorAll('.looks .skins__one')[4]!)
    vi.useRealTimers()
    await new Promise((r) => setTimeout(r, 20))
    process.off('unhandledRejection', failed)
    delete (document as { startViewTransition?: unknown }).startViewTransition
    expect(worn()).toBe('serra')
    expect(melt).toHaveBeenCalled()
    expect(failed).not.toHaveBeenCalled()
  })

  it('keeps it, then shows the way back in Settings', async () => {
    await show(state())
    await wait(LOOKS_AFTER_MS)
    await click(button('Ficar com Mata'))
    expect(store.updateSettings).toHaveBeenCalledWith({ skin: 'mata' })
    expect(document.querySelector('.looks h2')!.textContent).toBe('Pronto. Mata é o seu tema.')
    expect([...document.querySelectorAll('.looks__way strong')].map((e) => e.textContent)).toEqual(['Configurações', 'Você', 'Aparência'])
    await click(button('Abrir a Aparência'))
    expect(store.updateSettings).toHaveBeenLastCalledWith({ looksSeen: true })
    expect(store.setTab).toHaveBeenCalledWith('settings', 'aparencia')
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'settings' })
  })

  it('"not now" leaves everything as it was, and says where the looks are', async () => {
    await show(state())
    await wait(LOOKS_AFTER_MS)
    await click(document.querySelectorAll('.looks .skins__one')[1]!)
    await click(button('Agora não'))
    expect(store.updateSettings).toHaveBeenCalledTimes(1)
    expect(store.updateSettings).toHaveBeenCalledWith({ looksSeen: true })
    expect(store.toast).toHaveBeenCalledWith('Os temas ficam em Configurações › Você › Aparência.', expect.objectContaining({ label: 'Abrir' }))
    await show(state({ looksSeen: true }))
    expect(card()).toBeNull()
    expect(worn()).toBe('papel')
  })
})
