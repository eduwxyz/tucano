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
