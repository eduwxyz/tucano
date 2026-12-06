// A model list is asked once per harness. Refresh Models has to invalidate that cache and make an
// already mounted picker read the new list, without a restart.
import { parseHTML } from 'linkedom'
import { act, useSyncExternalStore } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { EngineStatus, Settings } from '../src/shared/types'

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener(): void {}, removeEventListener(): void {} }) })

const listeners = new Set<() => void>()
const state = { settings: { engines: { codex: { installed: true, loggedIn: true, route: 'apikey', account: 'cache-test' } } } } as unknown as { settings: Settings }
let listed = ['openai/gpt-5.5']
let asked = 0
vi.mock('../src/renderer/src/store', () => ({
  useStore: (select: (s: unknown) => unknown) => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => select(state)),
  engineModels: async () => { asked++; return { models: listed } },
  MODELS: [],
  codexValue: (slug: string) => slug,
  rememberModels: vi.fn()
}))
vi.mock('../src/renderer/src/components/ui', () => ({ Icon: () => null }))
vi.mock('../src/renderer/src/components/EngineProblem', () => ({ EngineProblem: () => null }))
vi.mock('../src/renderer/src/components/Select', () => ({ Select: () => <select /> }))

const { createRoot } = await import('react-dom/client')
const { forgetEngineModels, useEngineModels } = await import('../src/renderer/src/components/Harness')
const { createElement } = await import('react')

let root: ReturnType<typeof createRoot>
const render = async () => {
  await act(async () => root.render(createElement(() => {
    const { options, loading } = useEngineModels('codex')
    return createElement('div', { className: 'probe' }, loading ? 'loading' : options.map((o) => o.value).join(','))
  })))
}

beforeEach(async () => {
  setLang('en')
  listed = ['openai/gpt-5.5']
  asked = 0
  forgetEngineModels()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  setLang('pt')
})

it('asks for a harness list once while the cache stands', async () => {
  await render()
  await render()
  expect(asked).toBe(1)
  expect(document.querySelector('.probe')!.textContent).toContain('openai/gpt-5.5')
})

it('reads a new list in a mounted picker after the cache is invalidated', async () => {
  await render()
  listed = ['openai/GPT-6-Sol', 'openai/GPT-6-Sol Fash']
  await act(async () => forgetEngineModels())
  expect(asked).toBe(2)
  expect(document.querySelector('.probe')!.textContent).toBe('openai/GPT-6-Sol,openai/GPT-6-Sol Fash')
  expect(document.querySelector('.probe')!.textContent).not.toContain('gpt-5.5')
})
