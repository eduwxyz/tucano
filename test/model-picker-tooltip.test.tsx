// A model name cut by an ellipsis still has to be readable: the full name goes on a custom tooltip
// that opens on hover and on focus, and is tied to the trigger for a reader.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { innerWidth: 420, innerHeight: 900 })
window.HTMLElement.prototype.getBoundingClientRect = function () {
  const left = this.classList?.contains('select__tooltip') ? 8 : 300
  return { left, right: left + 90, top: 100, bottom: 136, width: 90, height: 36, x: left, y: 100, toJSON: () => ({}) }
}
Object.assign(globalThis, {
  requestAnimationFrame: (f: () => void) => setTimeout(f, 0) as unknown as number,
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe(): void {} disconnect(): void {} }
})

const { createRoot } = await import('react-dom/client')
const { Select } = await import('../src/renderer/src/components/Select')

let root: Root
beforeEach(() => { root = createRoot(document.getElementById('root')!) })
afterEach(() => act(() => root.unmount()))

const LONG = 'openrouter/deepseek/deepseek-r1-0528:extended-thinking'

const render = async (): Promise<void> => await act(async () => root.render(<Select options={[{ value: LONG, label: LONG }]} value={LONG} tooltip={LONG} aria-label="Model" />))

it('shows the full name only while the pointer or keyboard is on a truncated trigger', async () => {
  await render()
  const trigger = document.querySelector('.select__trigger')!
  const value = trigger.querySelector('.select__trigger__value')!
  Object.defineProperty(value, 'clientWidth', { configurable: true, value: 40 })
  Object.defineProperty(value, 'scrollWidth', { configurable: true, value: 300 })
  // The first render had no measured overflow; a resize makes the truncation visible before focus.
  await act(async () => window.dispatchEvent(new window.Event('resize')))
  await act(async () => trigger.dispatchEvent(new window.Event('focusin', { bubbles: true })))
  let tip = document.querySelector('[role="tooltip"]')!
  expect(tip.textContent).toBe(LONG)
  expect(trigger.getAttribute('aria-describedby')).toBe(tip.id)
  expect(tip.getAttribute('data-visible')).toBe('true')
  expect(trigger.getAttribute('title')).toBeNull()
  const box = (tip as HTMLElement).style
  expect(Number.parseInt(box.left, 10)).toBeLessThanOrEqual(412)
  await act(async () => trigger.dispatchEvent(new window.Event('focusout', { bubbles: true })))
  expect(document.querySelector('[role="tooltip"]')?.getAttribute('data-visible')).toBe('false')
  await act(async () => trigger.dispatchEvent(new window.Event('mouseover', { bubbles: true })))
  expect(document.querySelector('[role="tooltip"]')?.getAttribute('data-visible')).toBe('true')
  await act(async () => trigger.dispatchEvent(new window.Event('mouseout', { bubbles: true })))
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
  Object.defineProperty(values[0]!, 'clientWidth', { configurable: true, value: 40 })
  Object.defineProperty(values[0]!, 'scrollWidth', { configurable: true, value: 300 })
  await act(async () => window.dispatchEvent(new window.Event('resize')))
  await act(async () => document.querySelectorAll('.select__trigger')[0]!.dispatchEvent(new window.Event('focusin', { bubbles: true })))
  const tips = [...document.querySelectorAll('[role="tooltip"]')]
  expect(tips).toHaveLength(1)
  expect(new Set([...document.querySelectorAll('.select__trigger')].map((t) => t.getAttribute('aria-describedby'))).size).toBe(2)
  void vi
})
