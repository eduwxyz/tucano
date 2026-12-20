// The Tuca's Conversations menu removes an older conversation only on the second press, and never
// offers that control on the open one or on a person-to-person channel.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const mocks = vi.hoisted(() => ({ remove: vi.fn(async (_id: string): Promise<void> => {}) }))
const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { tucano: {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} disconnect(): void {} } })

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, deleteConversation: mocks.remove }
})
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { TucaConversations } = await import('../src/renderer/src/components/Onboarding')

let root: Root
beforeEach(() => {
  setLang('en')
  mocks.remove.mockReset().mockResolvedValue(undefined)
  root = createRoot(document.getElementById('root')!)
  fake = {
    ...real.getState(),
    you: '',
    people: [],
    agents: [{ ...(real.getState().agents[0] ?? { id: 'tuca', name: 'Tuca' }), id: 'tuca', kind: 'tuca' }],
    conversations: [
      { id: 'now', kind: 'dm', name: 'tuca', members: ['tuca'] },
      { id: 'old', kind: 'dm', name: 'tuca', members: ['tuca'], title: 'Older request' },
      { id: 'paired', kind: 'dm', name: 'tuca', pair: true, members: ['tuca'], title: 'People pair' }
    ],
    messages: {}
  } as State
})
afterEach(() => act(() => root.unmount()))

const render = async (): Promise<void> => await act(async () => root.render(<TucaConversations current="now" onPick={() => {}} />))
const press = async (el: Element): Promise<void> => act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })
const openMenu = async (): Promise<void> => press(document.querySelector('.onb-tc__convs > button')!)
const removeFor = (title: string): Element => [...document.querySelectorAll('.onb-tc__conv-remove')].find((b) => b.getAttribute('aria-label')?.includes(title))!

it('arms on the first press and removes on the second', async () => {
  await render()
  await openMenu()
  const removals = [...document.querySelectorAll('.onb-tc__conv-remove')]
  expect(removals).toHaveLength(1) // not on the current one, not on a pair
  const old = removeFor('Older request')
  expect(old.classList.contains('is-armed')).toBe(false)
  expect(old.getAttribute('title')).toBe('Remove conversation')
  await press(old)
  expect(mocks.remove).not.toHaveBeenCalled()
  expect(old.classList.contains('is-armed')).toBe(true)
  expect(old.getAttribute('title')).toBe('Click again to remove')
  await press(old)
  expect(mocks.remove).toHaveBeenCalledWith('old')
})

it('has no remove control on the current conversation', async () => {
  await render()
  await openMenu()
  const rows = [...document.querySelectorAll('.onb-tc__conv')]
  const current = rows.find((r) => r.querySelector('[aria-checked="true"]'))!
  expect(current.querySelector('.onb-tc__conv-remove')).toBeNull()
  expect(rows.every((r) => !!r.querySelector('.onb-tc__conv-open'))).toBe(true)
})

it('disarms on blur and on mouseleave', async () => {
  await render()
  await openMenu()
  const old = removeFor('Older request')
  await press(old)
  expect(old.classList.contains('is-armed')).toBe(true)
  await act(async () => old.dispatchEvent(new window.Event('focusout', { bubbles: true })))
  expect(old.classList.contains('is-armed')).toBe(false)
  await press(old)
  await act(async () => old.dispatchEvent(new window.Event('mouseout', { bubbles: true })))
  expect(old.classList.contains('is-armed')).toBe(false)
})
