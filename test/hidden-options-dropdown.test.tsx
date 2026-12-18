// Appearance › hidden options: one switch above "In the sidebar", on unless turned off. Off keeps
// the sidebar's tucked line away; the key is personal and takes a yes or a no in a settings patch.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { State } from '../src/renderer/src/store'
import { settingsPatchError } from '../src/core/settings-patch'
import { PERSONAL_SETTINGS } from '../src/core/policy-people'
import { settingsStructure } from '../src/renderer/src/settings-structure'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: { workspaces: { list: vi.fn(async () => ({ selected: 'a', workspaces: [] })), subscribe: vi.fn(() => () => {}) } } })

let fake: State
let realGetState: () => State
const updateSettings = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  realGetState = real.getState
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, updateSettings, setTab: vi.fn(), voiceStatus: vi.fn(() => new Promise(() => {})) }
})
vi.mock('../src/renderer/src/components/Servers', () => ({ hasServers: () => false }))

const { createRoot } = await import('react-dom/client')
const { SettingsPage } = await import('../src/renderer/src/components/Pages')

let root: Root
const show = async (settings: Partial<State['settings']> = {}): Promise<void> => {
  const base = realGetState()
  fake = { ...base, ready: true, people: [], you: 'ana', tabs: { ...base.tabs, settings: 'geral' }, settings: { ...base.settings, ...settings } } as State
  await act(async () => root.render(<SettingsPage />))
}
const rowOf = (label: string): Element | undefined => [...document.querySelectorAll('.key-row')].find((el) => (el.textContent ?? '').includes(label))
const toggleOf = (label: string): Element | undefined => rowOf(label)?.querySelector('[role="switch"]') ?? undefined
const click = async (el: Element): Promise<void> => act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })

beforeEach(() => {
  setLang('en')
  root = createRoot(document.getElementById('root')!)
  updateSettings.mockClear()
})
afterEach(async () => {
  await act(async () => root.unmount())
  setLang('pt')
})

describe('Appearance › hidden options', () => {
  it('draws the switch above "In the sidebar", on by default', async () => {
    await show()
    const newRow = rowOf('Hidden options available in a dropdown')
    const parts = document.querySelector('.sidebar-parts-row')
    expect(newRow, 'no hidden options row in Appearance').toBeDefined()
    expect(parts, 'no "In the sidebar" row').not.toBeNull()
    expect([...document.querySelectorAll('.key-row')].indexOf(newRow!)).toBeLessThan([...document.querySelectorAll('.key-row')].indexOf(parts!))
    expect(toggleOf('Hidden options available in a dropdown')!.getAttribute('aria-checked')).toBe('true')
    expect(newRow!.textContent).toContain('When off, hidden items stay out of the sidebar')
  })

  it('draws it off when the setting is false and writes the personal key when flipped', async () => {
    await show({ hiddenOptionsInDropdown: false })
    const toggle = toggleOf('Hidden options available in a dropdown')!
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await click(toggle)
    expect(updateSettings).toHaveBeenCalledWith({ hiddenOptionsInDropdown: true })
  })

  it('owns the key in the Appearance section and keeps it personal', () => {
    const section = settingsStructure({ admin: true, owner: true, team: true, servers: true }).find((s) => s.id === 'app-appearance')!
    expect(section.keys).toContain('hiddenOptionsInDropdown')
    expect(PERSONAL_SETTINGS).toContain('hiddenOptionsInDropdown')
  })

  it('takes a yes or a no in a settings patch, with null meaning on', () => {
    expect(settingsPatchError({ hiddenOptionsInDropdown: false })).toBeUndefined()
    expect(settingsPatchError({ hiddenOptionsInDropdown: true })).toBeUndefined()
    expect(settingsPatchError({ hiddenOptionsInDropdown: null })).toBeUndefined()
    expect(settingsPatchError({ hiddenOptionsInDropdown: 'off' })).toBeDefined()
  })
})
