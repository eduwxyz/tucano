// Taking a top item out of the sidebar leaves a quiet "N hidden" line where it was and a tick list
// in Configurações › Aparência. The Undo toast and the automatic return of approvals or asks that
// need the person stay as they were.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: { workspaces: { list: vi.fn(async () => ({ selected: 'a', workspaces: [] })), subscribe: vi.fn(() => () => {}) } } })

let fake: State
let toasted: { text: string; options?: { label?: string; run?: () => void } }[] = []
const updateSettings = vi.fn()
const toast = vi.fn((text: string, options?: { label?: string; run?: () => void }) => { toasted.push({ text, options }) })
let realGetState: () => State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  realGetState = real.getState
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, updateSettings, toast }
})
vi.mock('../src/renderer/src/components/Servers', () => ({ useServers: () => [] }))

const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
const { SidebarParts } = await import('../src/renderer/src/components/Workspaces')

let root: Root
const render = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(node))
}
const sidebar = async (hidden: string[] = [], extra: Partial<State['settings']> = {}): Promise<void> => {
  const base = realGetState()
  fake = { ...base, ready: true, people: [], you: 'ana', settings: { ...base.settings, sidebarHidden: hidden, ...extra } } as State
  await render(<Sidebar />)
}
const click = async (el: Element): Promise<void> => act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })
const buttons = (): Element[] => [...document.querySelectorAll('button')]
const button = (text: string): Element | undefined => buttons().find((b) => (b.textContent ?? '').includes(text))
const text = (): string => document.body.textContent ?? ''

beforeEach(() => {
  setLang('en')
  root = createRoot(document.getElementById('root')!)
  updateSettings.mockClear()
  toast.mockClear()
  toasted = []
})
afterEach(async () => { await act(async () => root.unmount()) })

describe('a section taken out of the sidebar', () => {
  it('lists the hidden count where the item was and puts it back from there', async () => {
    await sidebar(['approvals'])
    expect(document.querySelector('.tucked')).not.toBeNull()
    expect(document.querySelector('.tucked__toggle')?.textContent).toContain('1 hidden')
    expect(document.querySelector('.tucked__item')).toBeNull()
    expect([...document.querySelectorAll('.top-row')].some((row) => (row.textContent ?? '').includes('Approvals'))).toBe(false)
    await click(document.querySelector('.tucked__toggle')!)
    const item = [...document.querySelectorAll('.tucked__item')].find((el) => (el.textContent ?? '').includes('Approvals'))
    expect(item, 'the hidden section is not in the quiet line').toBeDefined()
    await click(item!)
    expect(updateSettings).toHaveBeenCalledWith({ sidebarHidden: [] })
  })

  it('still offers the section in Appearance settings and can put it back', async () => {
    await sidebar(['approvals'])
    await render(<><Sidebar /><SidebarParts /></>)
    const item = [...document.querySelectorAll('.sidebar-parts [role="checkbox"]')].find((el) => (el.textContent ?? '').includes('Approvals'))
    expect(item, 'the hidden section is not in Appearance').toBeDefined()
    expect(item!.getAttribute('aria-checked')).toBe('false')
    await click(item!)
    expect(updateSettings).toHaveBeenCalledWith({ sidebarHidden: [] })
  })

  it('still toasts an Undo when the section is taken out from the row menu', async () => {
    await sidebar()
    const row = [...document.querySelectorAll('.top-row')].find((el) => (el.textContent ?? '').includes('Approvals'))!
    await click(row.querySelector('.top-row__more')!)
    const takeOut = [...document.querySelectorAll('.menu__item')].find((el) => (el.textContent ?? '').includes('Take out of the sidebar'))
    expect(takeOut, 'no take-out entry in the row menu').toBeDefined()
    await click(takeOut!)
    expect(toasted.length).toBe(1)
    expect(toasted[0]!.text).toMatch(/left the sidebar/i)
    expect(toasted[0]!.options?.label).toBe('Undo')
    await act(async () => toasted[0]!.options?.run?.())
    expect(updateSettings).toHaveBeenCalledWith({ sidebarHidden: ['approvals'] })
  })

  it('brings approvals back on their own while something waits', async () => {
    const base = realGetState()
    fake = {
      ...base,
      ready: true,
      people: [],
      you: 'ana',
      settings: { ...base.settings, sidebarHidden: ['approvals'] },
      approvals: [{ id: 'p1', state: 'pending' }]
    } as unknown as State
    await render(<Sidebar />)
    expect([...document.querySelectorAll('.top-row')].some((row) => row.className.includes('is-back'))).toBe(true)
    expect(document.querySelector('.tucked')).toBeNull()
  })
})

describe('the hidden options dropdown setting', () => {
  it('shows the hidden-items line by default, with the setting untouched', async () => {
    await sidebar(['approvals'])
    expect(fake.settings.hiddenOptionsInDropdown).toBeUndefined()
    expect(document.querySelector('.tucked')).not.toBeNull()
    expect(document.querySelector('.tucked__toggle')?.textContent).toContain('1 hidden')
  })

  it('hides the line and the hidden options when off, and brings the line back when on again', async () => {
    await sidebar(['approvals'], { hiddenOptionsInDropdown: false })
    expect(document.querySelector('.tucked')).toBeNull()
    expect(text()).not.toContain('1 hidden')
    expect([...document.querySelectorAll('.top-row')].some((row) => (row.textContent ?? '').includes('Approvals'))).toBe(false)
    await sidebar(['approvals'], { hiddenOptionsInDropdown: true })
    expect(document.querySelector('.tucked__toggle')?.textContent).toContain('1 hidden')
  })

  it('closes an open dropdown at once when the setting turns off', async () => {
    await sidebar(['approvals'])
    await click(document.querySelector('.tucked__toggle')!)
    expect(document.querySelectorAll('.tucked__item')).toHaveLength(1)
    await sidebar(['approvals'], { hiddenOptionsInDropdown: false })
    expect(document.querySelector('.tucked')).toBeNull()
    expect(document.querySelector('.tucked__item')).toBeNull()
  })

  it('still brings an item back by itself while something waits, even when the setting is off', async () => {
    const base = realGetState()
    fake = {
      ...base,
      ready: true,
      people: [],
      you: 'ana',
      settings: { ...base.settings, sidebarHidden: ['approvals'], hiddenOptionsInDropdown: false },
      approvals: [{ id: 'p1', state: 'pending' }]
    } as unknown as State
    await render(<Sidebar />)
    expect([...document.querySelectorAll('.top-row')].some((row) => row.className.includes('is-back'))).toBe(true)
    expect(document.querySelector('.tucked')).toBeNull()
  })

  it('still restores a hidden item from Appearance when the setting is off', async () => {
    await sidebar(['approvals'], { hiddenOptionsInDropdown: false })
    await render(<><Sidebar /><SidebarParts /></>)
    const item = [...document.querySelectorAll('.sidebar-parts [role="checkbox"]')].find((el) => (el.textContent ?? '').includes('Approvals'))
    expect(item, 'the hidden section is not in Appearance').toBeDefined()
    expect(item!.getAttribute('aria-checked')).toBe('false')
    await click(item!)
    expect(updateSettings).toHaveBeenCalledWith({ sidebarHidden: [] })
  })
})
