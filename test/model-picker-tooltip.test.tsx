// A model name cut by an ellipsis still has to be readable: the full name goes on a custom tooltip
// that opens on hover and on focus, and is tied to the trigger for a reader. When the model is not
// in the harness's list, the picker also has to render the exact-name field.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'

const mocks = vi.hoisted(() => ({ engineModels: vi.fn(async () => ({ models: ['listed/model'] })) }))
const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { innerWidth: 420, innerHeight: 900, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
window.HTMLElement.prototype.getBoundingClientRect = function () {
  const left = this.classList?.contains('select__tooltip') ? 8 : 300
  return { left, right: left + 90, top: 100, bottom: 136, width: 90, height: 36, x: left, y: 100, toJSON: () => ({}) }
}
Object.assign(globalThis, {
  requestAnimationFrame: (f: () => void) => setTimeout(f, 0) as unknown as number,
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe(): void {} disconnect(): void {} }
})

let fake: ReturnType<typeof import('../src/renderer/src/store')['getState']>
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: typeof fake) => T): T => select(fake), engineModels: mocks.engineModels }
})
vi.mock('../src/renderer/src/components/ui', () => ({ Icon: () => null }))
vi.mock('../src/renderer/src/components/EngineProblem', () => ({ EngineProblem: () => null }))

const { createRoot } = await import('react-dom/client')
const { Select } = await import('../src/renderer/src/components/Select')
const { ModelPicker } = await import('../src/renderer/src/components/Harness')
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')

let root: Root
beforeEach(() => {
  setLang('en')
  const base = real.getState()
  fake = { ...base, settings: { ...base.settings, engines: { ...base.settings.engines, codex: { ...base.settings.engines.codex, installed: true, loggedIn: true, route: 'apikey' } } } } as typeof fake
  mocks.engineModels.mockReset().mockResolvedValue({ models: ['listed/model'] })
  root = createRoot(document.getElementById('root')!)
})
afterEach(() => act(() => root.unmount()))

const LONG = 'openrouter/deepseek/deepseek-r1-0528:extended-thinking'
const event = (el: Element, type: string): Promise<void> => act(async () => { el.dispatchEvent(new window.Event(type, { bubbles: true })) })
const cut = (el: Element): void => {
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 40 })
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 300 })
}

it('shows the full name only while the pointer or keyboard is on a truncated trigger', async () => {
  await act(async () => root.render(<Select options={[{ value: LONG, label: LONG }]} value={LONG} tooltip={LONG} aria-label="Model" />))
  const trigger = document.querySelector('.select__trigger')!
  cut(trigger.querySelector('.select__trigger__value')!)
  // The first render had no measured overflow; a resize makes the truncation visible before focus.
  await event(window as unknown as Element, 'resize')
  await event(trigger, 'focusin')
  const tip = document.querySelector('[role="tooltip"]')!
  expect(tip.textContent).toBe(LONG)
  expect(trigger.getAttribute('aria-describedby')).toBe(tip.id)
  expect(tip.getAttribute('data-visible')).toBe('true')
  expect(Number.parseInt((tip as HTMLElement).style.left, 10)).toBeLessThanOrEqual(412)
  await event(trigger, 'focusout')
  expect(document.querySelector('[role="tooltip"]')?.getAttribute('data-visible')).toBe('false')
  await event(trigger, 'mouseover')
  expect(document.querySelector('[role="tooltip"]')?.getAttribute('data-visible')).toBe('true')
  await event(trigger, 'mouseout')
  expect(document.querySelector('[role="tooltip"]')?.getAttribute('data-visible')).toBe('false')
})

it('adds no tooltip for a value that fits', async () => {
  await act(async () => root.render(<Select options={['Short']} value="Short" tooltip="Short" aria-label="Model" />))
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
  expect(document.querySelector('.select__trigger')?.getAttribute('aria-describedby')).toBeNull()
})

it('keeps one tooltip per select even with several pickers on screen', async () => {
  await act(async () => root.render(<><Select options={[LONG]} value={LONG} tooltip={LONG} aria-label="A" /><Select options={['Short']} value="Short" tooltip="Short" aria-label="B" /></>))
  const values = [...document.querySelectorAll('.select__trigger__value')]
  cut(values[0]!)
  await event(window as unknown as Element, 'resize')
  await event(document.querySelectorAll('.select__trigger')[0]!, 'focusin')
  expect(document.querySelectorAll('[role="tooltip"]')).toHaveLength(1)
  expect(new Set([...document.querySelectorAll('.select__trigger')].map((t) => t.getAttribute('aria-describedby'))).size).toBe(2)
})

it('renders the exact-name field when the selected model is not in the list', async () => {
  await act(async () => root.render(<ModelPicker value="codex:my-exact-model" onChange={() => {}} engines={['codex']} />))
  const input = document.querySelector('input.model-name') as HTMLInputElement | null
  expect(input).not.toBeNull()
  expect(input!.value).toBe('my-exact-model')
  expect(input!.placeholder).toBeTruthy()
})
