// The news after an update (components/Update.tsx): the history of versions is asked for only when there may be
// some, and one that doesn't come leaves them for the next opening. The core is a stand-in.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Settings, UpdateState } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const HISTORY = `# Changelog

## [1.2.0] - 2026-12-20

### Added

- **Threads.** Every answer opens one.

## [1.1.0] - 2026-12-01

### Fixed

- **Old news.** Seen already.
`
const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

// Whether the history was asked for, and whether the network loses it.
const history = { asked: 0, lost: false }

let fake: State
const updateSettings = vi.fn()
let root: Root

// The app opens on this version, having last seen that one.
const open = async (version: string, seenVersion: string | undefined): Promise<void> => {
  vi.resetModules()
  const update = { status: 'current', version } as unknown as UpdateState
  Object.assign(window, { tucano: { updateState: async () => update, onUpdate() {} } })
  vi.doMock('../CHANGELOG.md?raw', () => {
    history.asked++
    if (history.lost) throw new Error('Failed to fetch dynamically imported module')
    return { default: HISTORY }
  })
  vi.doMock('../src/renderer/src/store', async (original) => ({
    ...(await original<typeof import('../src/renderer/src/store')>()),
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    updateSettings
  }))
  const store = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
  const settings = { ...store.getState().settings, looksSeen: true, onboarding: { done: true }, seenVersion } as Settings
  fake = { ...store.getState(), ready: true, settings } as State
  ;(await import('../src/shared/lang')).setLang('en')
  const { WhatsNew } = await import('../src/renderer/src/components/Update')
  await act(async () => root.render(<WhatsNew />))
  await wait()
}
const wait = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 50))))
// The history comes when it comes on a busy machine.
const until = async (ready: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !ready(); i++) await wait()
}
const shown = (): string => document.querySelector('.whats-new')?.textContent ?? ''

describe("what's new after an update", () => {
  beforeEach(async () => {
    history.asked = 0
    history.lost = false
    updateSettings.mockReset()
    root = (await import('react-dom/client')).createRoot(document.getElementById('root')!)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
  })

  it('shows what came since the version last seen', async () => {
    await open('1.2.0', '1.1.0')
    await until(() => shown() !== '')
    expect(shown()).toContain('Threads.')
    expect(shown()).not.toContain('Old news.')
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it.each([['the same version', '1.2.0'], ['an app older than the one last seen', '1.3.0']])("doesn't ask for the history on %s", async (_, seen) => {
    await open('1.2.0', seen)
    expect(history.asked).toBe(0)
    expect(shown()).toBe('')
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('marks a version with nothing written as seen, quietly', async () => {
    await open('1.2.1', '1.2.0')
    await until(() => updateSettings.mock.calls.length > 0)
    expect(shown()).toBe('')
    expect(updateSettings).toHaveBeenCalledExactlyOnceWith({ seenVersion: '1.2.1' })
  })

  it('leaves the news for the next opening when the history does not come', async () => {
    history.lost = true
    await open('1.2.0', '1.1.0')
    await until(() => history.asked > 0)
    await wait()
    expect(history.asked).toBe(1)
    expect(shown()).toBe('')
    expect(updateSettings).not.toHaveBeenCalled()
  })
})
