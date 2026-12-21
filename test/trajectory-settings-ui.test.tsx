// The Trajectory switch in Settings › Workspace: off by default, and when on the retention days,
// the database size, delete and export; and what the switch hides (the conversation button and the
// hub tab) until it is on.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { settingsStructure, settingsTabStructure } from '../src/renderer/src/settings-structure'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
Object.assign(globalThis, { requestAnimationFrame: (f: () => void) => setTimeout(f, 0) as unknown as number, cancelAnimationFrame: (id: number) => clearTimeout(id) })
for (const proto of [window.HTMLElement.prototype, window.HTMLInputElement.prototype, window.HTMLTextAreaElement.prototype] as unknown as { attachEvent?: () => void; detachEvent?: () => void }[]) {
  proto.attachEvent ??= () => {}
  proto.detachEvent ??= () => {}
}
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const trajectoryStats = vi.fn<() => Promise<{ sizeBytes: number }>>()
const deleteTrajectory = vi.fn<() => Promise<{ sizeBytes: number }>>()
const exportTrajectory = vi.fn<() => Promise<{ filename: string; content: string; sizeBytes: number }>>()
const confirmDialog = vi.fn<(o: unknown) => Promise<boolean>>()
const navigate = vi.fn()
const updateSettings = vi.fn()

vi.mock('../src/renderer/src/trajectory', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/trajectory')>()),
  trajectoryStats: () => trajectoryStats(),
  deleteTrajectory: () => deleteTrajectory(),
  exportTrajectory: () => exportTrajectory()
}))
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/components/Dialogs')>()),
  confirmDialog: (o: unknown) => confirmDialog(o)
}))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    navigate: (v: unknown) => navigate(v),
    updateSettings: (patch: Partial<State['settings']>) => {
      updateSettings(patch)
      fake = { ...fake, settings: { ...fake.settings, ...patch } }
    }
  }
})

const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { TrajectorySettings } = await import('../src/renderer/src/components/TrajectorySettings')
const { TrajectoryButton } = await import('../src/renderer/src/components/TrajectoryButton')
const { Hub } = await import('../src/renderer/src/components/Hubs')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
const lia = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, grants: {} } as unknown as Agent
const channel: Conversation = { id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] }

let root: Root | undefined
const text = (): string => document.getElementById('root')!.textContent ?? ''
const button = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === name || b.getAttribute('aria-label') === name)
  if (!found) throw new Error(`no button "${name}" in: ${text()}`)
  return found as unknown as HTMLElement
}
const click = async (el: Element | null | undefined): Promise<void> => {
  if (!el) throw new Error('nothing to click')
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
}
const flush = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}
// What the person typed, as React sees it (linkedom has no input events React listens for).
const reactProps = (el: Element): Record<string, ((e: unknown) => void) | undefined> => {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'))
  return key ? (el as unknown as Record<string, Record<string, ((e: unknown) => void) | undefined>>)[key]! : {}
}
const setField = async (el: Element, value: string): Promise<void> => {
  const props = reactProps(el)
  if (!props.onChange) throw new Error('no onChange on this field')
  await act(async () => props.onChange?.({ target: { value } }))
}
const blurField = async (el: Element, value: string): Promise<void> => {
  const props = reactProps(el)
  if (!props.onBlur) throw new Error('no onBlur on this field')
  await act(async () => props.onBlur?.({ target: { value } }))
}
const render = async (el: React.ReactNode): Promise<void> => {
  const existing = document.getElementById('root')!.firstElementChild
  if (!root || !existing) {
    const host = document.createElement('div')
    document.getElementById('root')!.append(host)
    root = createRoot(host as unknown as Element)
  }
  await act(async () => root?.render(el))
}
const daysInput = (): HTMLInputElement => {
  const input = document.querySelector('input[type="number"]')
  if (!input) throw new Error(`no retention field in: ${text()}`)
  return input as unknown as HTMLInputElement
}

beforeEach(() => {
  setLang('en')
  document.getElementById('root')!.innerHTML = ''
  root = undefined
  vi.clearAllMocks()
  trajectoryStats.mockResolvedValue({ sizeBytes: 2_621_440 }) // 2.5 MB
  deleteTrajectory.mockResolvedValue({ sizeBytes: 0 })
  exportTrajectory.mockResolvedValue({ filename: 'trajectory-export-2026-12-21.json', content: '{"nodes":[]}', sizeBytes: 12 })
  confirmDialog.mockResolvedValue(false)
  fake = {
    ...real.getState(),
    settings: { ...real.getState().settings, trajectoryEnabled: true },
    ready: true,
    people: [ana],
    you: 'ana',
    agents: [lia],
    conversations: [channel],
    messages: {},
    view: { kind: 'settings' }
  } as State
})
afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  root = undefined
})

describe('in Settings', () => {
  it('puts the Trajectory section in Workspace right before danger, for admins only', () => {
    const admin = settingsStructure({ admin: true, owner: true, team: true, servers: true })
    const section = admin.find((s) => s.id === 'trajectory-settings')
    expect(section?.visible).toBe(true)
    expect(section?.keys).toEqual(['trajectoryEnabled', 'trajectoryRetentionDays'])
    const order = settingsTabStructure('workspace', admin).map((s) => s.id)
    expect(order.indexOf('trajectory-settings')).toBe(order.indexOf('workspace-danger') - 1)

    const member = settingsStructure({ admin: false, owner: false, team: true, servers: true })
    expect(member.some((s) => s.id === 'trajectory-settings' && s.visible)).toBe(false)
  })
})

describe('the switch', () => {
  it('starts off and hides the retention, size, export and delete controls', async () => {
    fake = { ...fake, settings: { ...fake.settings, trajectoryEnabled: undefined } } as State
    await render(<TrajectorySettings />)

    expect(text()).toContain('Record the Trajectory')
    expect(document.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false')
    expect(document.querySelector('input[type="number"]')).toBeNull()
    expect(document.querySelectorAll('.btn')).toHaveLength(0)
    expect(trajectoryStats).not.toHaveBeenCalled()
  })

  it('saves the switch with one patch and then shows the controls and the size', async () => {
    fake = { ...fake, settings: { ...fake.settings, trajectoryEnabled: false } } as State
    await render(<TrajectorySettings />)

    await click(document.querySelector('[role="switch"]'))
    expect(updateSettings).toHaveBeenCalledWith({ trajectoryEnabled: true })

    await render(<TrajectorySettings />)
    await flush()
    expect(document.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true')
    expect(daysInput()).toBeTruthy()
    expect(button('Export as JSON')).toBeTruthy()
    expect(button('Delete trajectory data')).toBeTruthy()
    expect(trajectoryStats).toHaveBeenCalledTimes(1)
    expect(text()).toContain('2.5 MB')
  })
})

describe('retention days', () => {
  it('shows the configured days and saves a valid change', async () => {
    fake = { ...fake, settings: { ...fake.settings, trajectoryRetentionDays: 14 } } as State
    await render(<TrajectorySettings />)
    expect(daysInput().value).toBe('14')

    await setField(daysInput(), '7')
    await blurField(daysInput(), '7')
    expect(updateSettings).toHaveBeenLastCalledWith({ trajectoryRetentionDays: 7 })
    expect(daysInput().value).toBe('7')
  })

  it('keeps both ends of the range', async () => {
    for (const typed of [1, 365]) {
      fake = { ...fake, settings: { ...fake.settings, trajectoryRetentionDays: 30 } } as State
      updateSettings.mockClear()
      await render(<TrajectorySettings />)
      await setField(daysInput(), String(typed))
      await blurField(daysInput(), String(typed))
      expect(updateSettings).toHaveBeenCalledWith({ trajectoryRetentionDays: typed })
      expect(daysInput().value).toBe(String(typed))
    }
  })

  it('falls back to 30 for blank, non-integer and out of range, never saving the bad value', async () => {
    for (const typed of ['', '0', '366', '-3', '2.5', 'abc']) {
      fake = { ...fake, settings: { ...fake.settings, trajectoryRetentionDays: 7 } } as State
      updateSettings.mockClear()
      await render(<TrajectorySettings />)
      await setField(daysInput(), typed)
      await blurField(daysInput(), typed)
      expect(updateSettings).toHaveBeenCalledWith({ trajectoryRetentionDays: 30 })
      expect(daysInput().value).toBe('30')
    }
  })

  it('starts at 30 when nothing was configured', async () => {
    fake = { ...fake, settings: { ...fake.settings, trajectoryRetentionDays: undefined } } as State
    await render(<TrajectorySettings />)
    expect(daysInput().value).toBe('30')
  })
})

describe('the database and its actions', () => {
  it('says it is checking while the size loads, then shows it human-readable', async () => {
    let resolve!: (v: { sizeBytes: number }) => void
    trajectoryStats.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await render(<TrajectorySettings />)
    expect(text()).toContain('Checking…')

    await act(async () => resolve({ sizeBytes: 2_621_440 }))
    await flush()
    expect(text()).toContain('2.5 MB')
  })

  it('shows 0 B on a fresh install with no database', async () => {
    trajectoryStats.mockResolvedValueOnce({ sizeBytes: 0 })
    await render(<TrajectorySettings />)
    await flush()
    expect(text()).toContain('0 B')
  })

  it('says when it could not read the size and tries again', async () => {
    trajectoryStats.mockRejectedValueOnce(new Error('offline'))
    await render(<TrajectorySettings />)
    await flush()
    expect(text()).toContain("Couldn't read the size of the trajectory database.")

    await click(button('Try again'))
    await flush()
    expect(trajectoryStats).toHaveBeenCalledTimes(2)
    expect(text()).toContain('2.5 MB')
  })

  it('asks before deleting, then removes the database and shows 0 B', async () => {
    await render(<TrajectorySettings />)
    await flush()

    confirmDialog.mockResolvedValueOnce(false)
    await click(button('Delete trajectory data'))
    await flush()
    expect(deleteTrajectory).not.toHaveBeenCalled()

    confirmDialog.mockResolvedValueOnce(true)
    await click(button('Delete trajectory data'))
    await flush()
    expect(confirmDialog).toHaveBeenLastCalledWith(expect.objectContaining({ danger: true, title: 'Delete trajectory data?', body: expect.stringContaining('nodes') }))
    expect(deleteTrajectory).toHaveBeenCalledTimes(1)
    expect(text()).toContain('0 B')
    expect(text()).toContain('Trajectory data deleted.')
  })

  it('says when deleting failed', async () => {
    deleteTrajectory.mockRejectedValueOnce(new Error('busy'))
    confirmDialog.mockResolvedValueOnce(true)
    await render(<TrajectorySettings />)
    await flush()
    await click(button('Delete trajectory data'))
    await flush()
    expect(text()).toContain("Couldn't delete the trajectory data.")
    expect(text()).not.toContain('0 B')
  })

  it('exports the JSON under the filename the core gave', async () => {
    await render(<TrajectorySettings />)
    await flush()
    const proto = window.HTMLAnchorElement.prototype as unknown as { click: () => void }
    const had = proto.click
    const downloads: string[] = []
    proto.click = function (this: { download?: string }): void {
      downloads.push(this.download ?? '')
    }
    try {
      await click(button('Export as JSON'))
      await flush()
    } finally {
      proto.click = had
    }
    expect(exportTrajectory).toHaveBeenCalledTimes(1)
    expect(downloads).toEqual(['trajectory-export-2026-12-21.json'])
    expect(text()).toContain('Exported trajectory-export-2026-12-21.json.')
  })

  it('says when exporting failed', async () => {
    exportTrajectory.mockRejectedValueOnce(new Error('offline'))
    await render(<TrajectorySettings />)
    await flush()
    await click(button('Export as JSON'))
    await flush()
    expect(text()).toContain("Couldn't export the trajectory.")
  })
})

describe('what the switch hides', () => {
  it('hides the conversation and thread buttons while off and shows them when on', async () => {
    fake = { ...fake, settings: { ...fake.settings, trajectoryEnabled: false } } as State
    await render(<TrajectoryButton conversationId="c1" />)
    expect(document.querySelector('button')).toBeNull()
    await render(<TrajectoryButton conversationId="c1" threadId="t1" compact />)
    expect(document.querySelector('button')).toBeNull()

    fake = { ...fake, settings: { ...fake.settings, trajectoryEnabled: true } } as State
    await render(<TrajectoryButton conversationId="c1" />)
    expect(button('Trajectory')).toBeTruthy()
    await render(<TrajectoryButton conversationId="c1" threadId="t1" compact />)
    expect(button('Open the trajectory')).toBeTruthy()
  })

  it('hides the hub tab while off and shows it to any member when on', async () => {
    fake = { ...fake, you: 'bia', people: [ana, bia], settings: { ...fake.settings, onboarding: { done: true }, trajectoryEnabled: false } } as State
    await render(<Hub tab="routines">{null}</Hub>)
    expect(document.querySelector('.hub__tab[data-tab="trajectory"]')).toBeNull()
    expect(document.querySelector('.hub__tab[data-tab="routines"]')).not.toBeNull()

    fake = { ...fake, settings: { ...fake.settings, trajectoryEnabled: true } } as State
    await render(<Hub tab="routines">{null}</Hub>)
    const tab = document.querySelector('.hub__tab[data-tab="trajectory"]')
    expect(tab).not.toBeNull()
    await click(tab)
    expect(navigate).toHaveBeenCalledWith({ kind: 'trajectory' })
  })
})
