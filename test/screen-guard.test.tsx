// A screen that doesn't open (the network lost its file) says so in its place, and the app around it stays.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import { createRoot as rootOf, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Conversation } from '../src/shared/types'
import type { State, View } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const storage = { getItem: () => null, setItem() {}, removeItem() {} }
const reload = vi.fn()
Object.assign(window, { tucano: {}, innerWidth: 1200, innerHeight: 800 })
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, localStorage: storage, sessionStorage: storage, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, location: { hash: '', reload } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
vi.mock('../src/renderer/src/components/Board', () => { throw new Error('Failed to fetch dynamically imported module') })
vi.mock('../src/renderer/src/components/OrgChart', () => ({ OrgPage: () => <p>org chart</p> }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/store')>()),
  useStore: <T,>(select: (s: State) => T): T => select(fake),
  getState: () => fake
}))
const { getState: base } = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { App } = await import('../src/renderer/src/App')

let root: Root
const open = async (view: View): Promise<void> => {
  fake = { ...base(), ready: true, conversations: [{ id: 'c1', kind: 'channel', name: 'sales', members: [] }] as unknown as Conversation[], view } as State
  await act(async () => root.render(<App />))
  await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
}
const main = (): string => document.querySelector('.main')?.textContent ?? 'the app is gone'

describe('a screen that does not open', () => {
  beforeEach(() => {
    setLang('en')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    root = rootOf(document.getElementById('root')!)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
  })

  it('says so in its place, with the sidebar still there, and reloads when asked', async () => {
    await open({ kind: 'board' })
    expect(main()).toContain("This screen didn't open.")
    expect(document.querySelector('.sidebar')?.textContent).toContain('sales')
    const button = document.querySelector('.screen-failed button')!
    await act(async () => void button.dispatchEvent(new window.Event('click', { bubbles: true })))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('gives way to another screen, and says so again on the way back', async () => {
    await open({ kind: 'board' })
    await open({ kind: 'org' })
    expect(main()).toContain('org chart')
    expect(main()).not.toContain("This screen didn't open.")
    await open({ kind: 'board' })
    expect(main()).toContain("This screen didn't open.")
  })
})
