import { parseHTML } from 'linkedom'
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { L } from '../src/shared/lang'

const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
const noop = (): void => {}
Object.assign(window, { tucano: {} })
Object.assign(globalThis, {
  document, window, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  ResizeObserver: class { observe = noop; unobserve = noop; disconnect = noop },
  requestAnimationFrame: () => 0, cancelAnimationFrame: noop
})
const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('../src/renderer/src/rpc', () => ({ call }))
const { createRoot } = await import('react-dom/client')
const { WikiView } = await import('../src/renderer/src/components/Wiki')
const { getState, navigate, goBack } = await import('../src/renderer/src/store')
let root: ReturnType<typeof createRoot>
let finish: () => void
let refuse: (error: Error) => void
beforeEach(() => {
  root = createRoot(document.getElementById('root')!)
  const save = new Promise<void>((resolve, reject) => { finish = resolve; refuse = reject })
  call.mockReset().mockImplementation(async (method: string) => {
    if (method === 'wikiSaveSchema') return void await save
    if (method === 'wikiSave') return save.then(() => ({ title: 'Hours' }))
    if (method === 'wikiSchema') return 'Rules'
    if (method === 'wikiPage') return null
    if (method === 'wiki') return { kinds: [], pages: [], graph: { edges: [], nodes: [] } }
    return []
  })
})
afterEach(() => act(async () => root.unmount()))

async function begin(what: string): Promise<void> {
  await act(async () => {
    navigate({ kind: 'wiki', edit: true, ...(what === 'page' ? { title: 'Hours' } : {}) })
    root.render(<WikiView />)
  })
  const button = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === L('ui.wiki.save2'))
  await act(async () => button!.click())
  expect(call.mock.calls.at(-1)?.[0]).toBe(what === 'page' ? 'wikiSave' : 'wikiSaveSchema')
}

it.each(['page', 'schema'])('does not leave a conversation when the %s save finishes', async (what) => {
  await begin(what)
  await act(async () => navigate({ kind: 'conversation', id: 'general' }))
  const { view, navBack, navForward } = getState()
  await act(async () => finish())
  expect(getState()).toMatchObject({ view, navBack, navForward })
})

it('leaves a reopened editor alone even when Back restores the same view', async () => {
  await begin('page')
  await act(async () => {
    navigate({ kind: 'conversation', id: 'general' })
    goBack()
    finish()
  })
  expect(getState().view).toMatchObject({ kind: 'wiki', edit: true, title: 'Hours' })
})

it.each(['page', 'schema'])('still opens the destination after saving the %s in place', async (what) => {
  await begin(what)
  await act(async () => finish())
  expect(getState().view).toEqual(what === 'page' ? { kind: 'wiki', title: 'Hours' } : { kind: 'wiki' })
})

it('ignores a save as soon as the server starts reopening', async () => {
  await begin('schema')
  await act(async () => {
    window.dispatchEvent(new window.Event('tucano:reloading'))
    finish()
  })
  expect(getState().view).toEqual({ kind: 'wiki', edit: true })
})

it('does not show an old error after returning with Back', async () => {
  await begin('page')
  await act(async () => {
    navigate({ kind: 'conversation', id: 'general' })
    goBack()
    refuse(new Error('Earlier edit'))
  })
  expect(document.querySelector('.field__error')).toBeNull()
})
