import { parseHTML } from 'linkedom'
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Root } from 'react-dom/client'
import type { Message } from '../src/shared/types'

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class { observe(): void {} disconnect(): void {} },
  CSS: { supports: () => false, escape: (value: string) => value }
})
Object.assign(window.HTMLElement.prototype, { scrollIntoView: vi.fn() })
Object.defineProperties(window.HTMLElement.prototype, {
  scrollHeight: { get() { return this.querySelectorAll('[data-id]').length * 100 } },
  clientHeight: { get() { return 600 } }
})
const { createRoot } = await import('react-dom/client')
const { MessageList } = await import('../src/renderer/src/components/Conversation')

const messages: Message[] = Array.from({ length: 60 }, (_, i) => ({
  id: 'm' + i, conversationId: 'channel', author: { kind: 'system' }, text: 'row ' + i, at: i
}))
let root: Root
beforeEach(() => { root = createRoot(document.getElementById('root')!) })
afterEach(() => act(() => root.unmount()))

const render = async (rows: Message[], focus?: string): Promise<void> => {
  await act(async () => root.render(<MessageList conversationId="channel" messages={rows} focus={focus} />))
}
const ids = (): string[] => [...document.querySelectorAll('.messages > [data-id]')].map(el => el.getAttribute('data-id')!)

it('opens at the latest rows, prepends in order, and keeps the place being read on arrival', async () => {
  await render(messages.slice(0, -1))
  const initial = ids()
  expect(initial.length).toBeLessThan(59)
  expect(initial.at(-1)).toBe('m58')
  const list = document.querySelector<HTMLElement>('.messages')!
  const scrollUp = async (): Promise<void> => {
    list.scrollTop = 200
    await act(async () => { list.dispatchEvent(new window.Event('scroll')) })
  }
  await scrollUp()
  const reading = ids()
  expect(reading.length).toBeGreaterThan(initial.length)
  expect(list.scrollTop).toBe(200 + (reading.length - initial.length) * 100)
  const top = list.scrollTop
  await render(messages)
  expect(ids()).toEqual([...reading, 'm59'])
  expect(list.scrollTop).toBe(top)
  for (let i = 0; i < 10 && ids().length < messages.length; i++) await scrollUp()
  expect(ids()).toEqual(messages.map(m => m.id))
})

it('reveals and flashes a search hit outside the mounted batch, and keeps it when focus clears', async () => {
  await render(messages)
  expect(ids()).not.toContain('m1')
  await render(messages, 'm1')
  expect(document.querySelector('.is-flash')?.getAttribute('data-id')).toBe('m1')
  await render(messages)
  expect(ids()).toContain('m1')
})

const line = (id: string, when: number): Message => ({ id, conversationId: 'channel', author: { kind: 'person', id: 'edu' }, text: id, at: when })
// Each row and each day's line, in the order they read.
const read = (): string[] => [...document.querySelectorAll('.messages > [data-id], .messages > .day-divider')].map((el) => el.getAttribute('data-id') ?? `-- ${el.textContent}`)

it('marks where the day turns, live, and turns Today into Yesterday past midnight', async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 26, 23, 59) })
  try {
    const week = [line('old', new Date(2026, 11, 17, 10).getTime()), line('late', new Date(2026, 11, 26, 23, 58).getTime())]
    await render(week)
    expect(read()).toEqual(['-- 17 de dezembro', 'old', '-- Hoje', 'late'])
    const row = document.querySelector('[data-id="late"]')
    // Nobody writes: the name changes by itself.
    await act(async () => { vi.advanceTimersByTime(3 * 60_000) })
    expect(read()).toEqual(['-- 17 de dezembro', 'old', '-- Ontem', 'late'])
    // Seconds after midnight, from the same person: a day of its own, and their name again.
    await render([...week, line('early', new Date(2026, 11, 27, 0, 1).getTime())])
    expect(read()).toEqual(['-- 17 de dezembro', 'old', '-- Ontem', 'late', '-- Hoje', 'early'])
    expect(document.querySelector('[data-id="early"]')!.className).not.toContain('msg--grouped')
    expect(document.querySelector('[data-id="late"]')).toBe(row)
  } finally {
    vi.useRealTimers()
  }
})

it('moves the line up when more of that day comes from further back, without drawing the row again', async () => {
  const day = (h: number): number => new Date(2025, 5, 3, h).getTime()
  await render([line('b', day(11)), line('c', day(12))])
  const row = document.querySelector('[data-id="b"]')
  expect(read()).toEqual(['-- 3 de junho de 2025', 'b', 'c'])
  await render([line('a', day(10)), line('b', day(11)), line('c', day(12))])
  expect(read()).toEqual(['-- 3 de junho de 2025', 'a', 'b', 'c'])
  expect(document.querySelector('[data-id="b"]')).toBe(row)
})
