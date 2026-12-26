// A harness saved as picked and later found not installed must lose its pick: its checkbox is
// disabled, so leaving the pick would strand a selected row nobody can turn off.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Root } from 'react-dom/client'
import { setLang } from '../src/shared/lang'
import { ENGINE_IDS, type EngineId, type EngineStatus, type Settings } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener(): void {}, removeEventListener(): void {} }) })

type FakeState = { settings: Pick<Settings, 'engines' | 'harnesses' | 'endpoint'>; platform: string }
let state: FakeState
let saved: { harnesses?: EngineId[] }[] = []
const listeners = new Set<() => void>()
const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
const notify = (): void => { for (const fn of listeners) fn() }

vi.mock('../src/renderer/src/store', async () => {
  const { useSyncExternalStore } = await import('react')
  const { ENGINES, MODELS, startsPicked } = await import('../src/shared/types')
  return {
    useStore: (select: (s: FakeState) => unknown) => select(useSyncExternalStore(subscribe, () => state)),
    updateSettings: (patch: { harnesses?: EngineId[] }) => {
      saved.push(patch)
      state = { ...state, settings: { ...state.settings, ...patch } }
      notify()
    },
    ACCOUNT_ENGINES: [],
    accountsOn: () => [],
    EFFORTS: [],
    addAccount: vi.fn(),
    ENGINES,
    ENGINE_IDS,
    loginAccount: vi.fn(),
    renameAccount: vi.fn(),
    removeAccount: vi.fn(),
    MODELS,
    startsPicked,
    codexValue: (value: string) => value,
    customModel: (engine: EngineId, value: string) => `${engine}:${value}`,
    engineModels: async () => ({ models: [] }),
    harnessMcps: async () => [],
    importHarnessMcp: vi.fn(),
    installEngine: vi.fn(),
    loginEngine: vi.fn(),
    modelInfo: () => undefined,
    navigate: vi.fn(),
    openExternal: vi.fn(),
    probeEndpoint: async () => ({ models: [] }),
    rememberModels: vi.fn(),
    setEndpoint: vi.fn(),
    setTab: vi.fn(),
    testEngine: async () => ({ ok: true, message: '' })
  }
})
vi.mock('../src/renderer/src/components/ui', () => ({ Icon: () => null }))
vi.mock('../src/renderer/src/components/EngineProblem', () => ({ EngineProblem: () => null }))
vi.mock('../src/renderer/src/components/Select', () => ({ Select: () => <select /> }))

const { createRoot } = await import('react-dom/client')
const { HarnessList } = await import('../src/renderer/src/components/Harness')
let root: Root
const ready: EngineStatus = { installed: true, loggedIn: true, route: 'plan' }
const statuses = (overrides: Partial<Record<EngineId, EngineStatus>> = {}): Record<EngineId, EngineStatus> =>
  ({ ...Object.fromEntries(ENGINE_IDS.map((e) => [e, ready])), ...overrides }) as Record<EngineId, EngineStatus>
const render = async (): Promise<void> => { await act(async () => root.render(<HarnessList />)) }
const check = (label: string): HTMLButtonElement => {
  const button = document.querySelector<HTMLButtonElement>(`.harness__check[aria-label="Use ${label}"]`)
  if (!button) throw new Error(`no check for ${label}`)
  return button
}

beforeEach(() => {
  setLang('en')
  document.getElementById('root')!.innerHTML = ''
  saved = []
  listeners.clear()
  state = { settings: { engines: statuses(), harnesses: ['claude'], endpoint: undefined }, platform: 'windows' }
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => { await act(async () => root.unmount()) })

describe('picked harnesses that cannot run', () => {
  it('drops the pick of a harness found not installed, including the endpoint row', async () => {
    state.settings.engines = statuses({
      pi: { installed: false, loggedIn: false },
      endpoint: { installed: false, loggedIn: false }
    })
    state.settings.harnesses = ['claude', 'pi', 'endpoint']
    await render()
    expect(saved).toEqual([{ harnesses: ['claude'] }])
    expect(state.settings.harnesses).toEqual(['claude'])
    expect(check('Pi').disabled).toBe(true)
    expect(check('Pi').classList.contains('is-on')).toBe(false)
    expect(check('the endpoint').disabled).toBe(true)
    expect(check('the endpoint').classList.contains('is-on')).toBe(false)
    expect(check('Claude Code').disabled).toBe(false)
    expect(check('Claude Code').classList.contains('is-on')).toBe(true)
  })

  it('keeps an installed harness picked and writes nothing', async () => {
    await render()
    expect(saved).toEqual([])
    expect(check('Claude Code').classList.contains('is-on')).toBe(true)
  })

  it('waits for a status that has finished checking before it drops a pick', async () => {
    state.settings.engines = statuses({ pi: { installed: false, loggedIn: false, checking: true } })
    state.settings.harnesses = ['pi']
    await render()
    expect(saved).toEqual([])
    expect(check('Pi').classList.contains('is-on')).toBe(true)
    await act(async () => {
      state = { ...state, settings: { ...state.settings, engines: statuses({ pi: { installed: false, loggedIn: false } }) } }
      notify()
    })
    expect(saved).toEqual([{ harnesses: [] }])
    expect(check('Pi').classList.contains('is-on')).toBe(false)
  })
})

describe('the endpoint shortcuts', () => {
  const click = async (el: Element): Promise<void> => {
    await act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })
  }
  const button = (text: string): HTMLButtonElement => {
    const b = [...document.querySelectorAll<HTMLButtonElement>('.harness button')].find((x) => x.textContent === text)
    if (!b) throw new Error(`no button ${text}`)
    return b
  }
  const address = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.endpoint .field input:not([type=password])')!

  it('fills in Maritaca’s address and says where its key comes from and which model to pick', async () => {
    const { openExternal } = await import('../src/renderer/src/store')
    state.settings.engines = statuses({ endpoint: { installed: false, loggedIn: false } })
    state.settings.harnesses = []
    await render()
    expect(document.body.textContent).toContain('OpenRouter, Maritaca, Ollama… nothing to install')
    await click(button('Set up'))
    expect(document.body.textContent).not.toContain('Brazilian models by Maritaca')
    await click(button('Maritaca'))
    expect(address().value).toBe('https://chat.maritaca.ai/api')
    expect(button('Maritaca').classList.contains('is-on')).toBe(true)
    const note = document.querySelector('.endpoint .hint span')
    expect(note?.textContent).toBe('Brazilian models by Maritaca. Get a key at plataforma.maritaca.ai › API keys. For agents, use S5; S5-br-sp runs entirely in Brazil.')
    await click(button('plataforma.maritaca.ai'))
    expect(openExternal).toHaveBeenCalledWith('https://plataforma.maritaca.ai/')
    await click(button('OpenRouter'))
    expect(address().value).toBe('https://openrouter.ai/api/v1')
    expect(document.body.textContent).not.toContain('Brazilian models by Maritaca')
  })
})

describe('harness test bar and unchecking', () => {
  const click = async (el: Element): Promise<void> => {
    await act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })
  }
  const rowOf = (label: string): HTMLElement => {
    const row = check(label).closest<HTMLElement>('.harness')
    if (!row) throw new Error(`no row for ${label}`)
    return row
  }
  const rowButton = (row: HTMLElement, text: string): HTMLButtonElement | undefined =>
    [...row.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)

  it('closes the test bar, avoids a stale Claude/Codex warning, and hides Sign in when an already signed-in harness is unchecked', async () => {
    const signedInCursor: EngineStatus = { installed: true, loggedIn: true, route: 'providers', account: 'Cursor · 334 models' }
    state.settings.engines = statuses({ cursor: signedInCursor, grok: { installed: true, loggedIn: false } })
    state.settings.harnesses = ['cursor']
    await render()

    const cursorRow = rowOf('Cursor CLI')
    await click(rowButton(cursorRow, 'Test')!)
    expect(cursorRow.querySelector('.harness__test')).not.toBeNull()

    // Unchecking mirrors core's withChoice: loggedIn becomes false and off becomes true while route stays set.
    await act(async () => {
      state = {
        ...state,
        settings: {
          ...state.settings,
          harnesses: [],
          engines: { ...state.settings.engines, cursor: { ...signedInCursor, loggedIn: false, off: true } }
        }
      }
      notify()
    })

    expect(cursorRow.querySelector('.harness__test')).toBeNull()
    expect(cursorRow.textContent).not.toContain('No Claude Code or Codex ready yet')
    expect(rowButton(cursorRow, 'Sign in')).toBeUndefined()
    // An installed harness that actually has no login still shows Sign in.
    expect(rowButton(rowOf('Grok'), 'Sign in')).toBeDefined()

    // Re-checking starts clean without reopening the closed test bar.
    await act(async () => {
      state = {
        ...state,
        settings: {
          ...state.settings,
          harnesses: ['cursor'],
          engines: { ...state.settings.engines, cursor: signedInCursor }
        }
      }
      notify()
    })
    expect(cursorRow.querySelector('.harness__test')).toBeNull()
    expect(rowButton(cursorRow, 'Test')).toBeDefined()
  })

  it('closes the endpoint test bar when the endpoint is unchecked', async () => {
    const readyEndpoint: EngineStatus = { installed: true, loggedIn: true, route: 'endpoint', account: 'openrouter.ai' }
    state.settings.engines = statuses({ endpoint: readyEndpoint })
    state.settings.harnesses = ['endpoint']
    await render()

    const endpointRow = rowOf('the endpoint')
    await click(rowButton(endpointRow, 'Test')!)
    expect(endpointRow.querySelector('.harness__test')).not.toBeNull()

    await act(async () => {
      state = {
        ...state,
        settings: {
          ...state.settings,
          harnesses: [],
          engines: { ...state.settings.engines, endpoint: { ...readyEndpoint, loggedIn: false, off: true } }
        }
      }
      notify()
    })

    expect(endpointRow.querySelector('.harness__test')).toBeNull()
    expect(endpointRow.textContent).not.toContain('No Claude Code or Codex ready yet')

    await act(async () => {
      state = {
        ...state,
        settings: {
          ...state.settings,
          harnesses: ['endpoint'],
          engines: { ...state.settings.engines, endpoint: readyEndpoint }
        }
      }
      notify()
    })
    expect(endpointRow.querySelector('.harness__test')).toBeNull()
  })
})
