// Moving between conversations keeps the place being read, and the button back to the end says
// how many messages arrived below while the reader is above it.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { beforeEach, expect, it } from 'vitest'
import type { Message } from '../src/shared/types'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
const stored = new Map<string, string>()
const localStorage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) }
const scrolls = new WeakMap<object, number>()
Object.defineProperty(window.HTMLElement.prototype, 'scrollTop', {
  configurable: true,
  get(this: HTMLElement) { return scrolls.get(this) ?? 0 },
  set(this: HTMLElement, value: number) { scrolls.set(this, Number.isFinite(value) ? value : 0) }
})
const frame = (cb: FrameRequestCallback): number => setTimeout(() => cb(0), 0) as unknown as number
Object.assign(globalThis, {
  window, document, localStorage,
  HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} },
  CSS: { supports: () => false, escape: (value: string) => value },
  requestAnimationFrame: frame,
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
})
Object.assign(window, { localStorage, requestAnimationFrame: frame, cancelAnimationFrame: (id: number) => clearTimeout(id) })
Object.assign(window.HTMLElement.prototype, {
  scrollIntoView: () => {},
  scrollTo(this: HTMLElement, options: { top?: number }) { this.scrollTop = options.top ?? 0 }
})
Object.defineProperty(window.HTMLElement.prototype, 'scrollHeight', {
  get(this: HTMLElement) {
    const rows = Array.from(this.querySelectorAll(':scope > [data-id]')).length
    let spacers = 0
    for (const spacer of Array.from(this.querySelectorAll(':scope > .row-space'))) spacers += Number((spacer as HTMLElement).style.height || 0)
    return rows * 100 + spacers
  }
})
Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { get(this: HTMLElement) { return this.classList?.contains('messages') ? 600 : 100 } })
window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
  if (this.classList?.contains('messages')) return { top: 0, bottom: 700, height: 700, left: 0, right: 800, width: 800, x: 0, y: 0, toJSON() {} } as DOMRect
  const parent = this.parentElement
  if (!parent) return { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON() {} } as DOMRect
  let y = 0
  for (const child of Array.from(parent.children)) {
    if (child === this) break
    y += child.classList?.contains('row-space') ? Number((child as HTMLElement).style.height || 0) : 100
  }
  const top = y - (parent.scrollTop ?? 0)
  return { top, bottom: top + 100, height: 100, left: 0, right: 800, width: 800, x: 0, y: top, toJSON() {} } as DOMRect
}

const { createRoot } = await import('react-dom/client')
const { MessageList } = await import('../src/renderer/src/components/Conversation')
const { scopeSession } = await import('../src/renderer/src/session')

const messages: Message[] = Array.from({ length: 30 }, (_, i) => ({ id: 'm' + i, conversationId: 'channel', author: { kind: 'system' }, text: 'row ' + i, at: i }))
let root: Root | undefined
const mount = async (rows: Message[]): Promise<void> => {
  if (!root) {
    const host = document.createElement('div')
    document.getElementById('root')!.append(host)
    root = createRoot(host)
  }
  const active = root
  await act(async () => active.render(<MessageList conversationId="channel" messages={rows} />))
}
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 20)))
const list = (): HTMLElement => document.querySelector<HTMLElement>('.messages')!
const scrollTo = async (top: number): Promise<void> => {
  const el = list()
  el.scrollTop = top
  await act(async () => { el.dispatchEvent(new window.Event('scroll')) })
  await settle()
}

beforeEach(() => {
  setLang('en')
  stored.clear()
  scopeSession(undefined, 'ana') // the browser window: no workspace id
  root = undefined
  document.getElementById('root')!.innerHTML = ''
})

it('keeps the row being read when the conversation is opened again', async () => {
  await mount(messages)
  await scrollTo(200) // loads the rows before the latest batch
  await scrollTo(500)
  const reading = list().scrollTop
  expect(reading).toBe(500)
  await act(async () => root!.unmount())
  root = undefined
  await mount(messages)
  expect(list().scrollTop).toBe(reading)
  await act(async () => root!.unmount())
  root = undefined
})

it('counts new messages below, clears on click and at the end, and still follows the end there', async () => {
  await mount(messages)
  await scrollTo(200)
  await scrollTo(500)
  await mount([...messages, { ...messages[29]!, id: 'new1', at: 1001 }, { ...messages[29]!, id: 'new2', at: 1002 }])
  const badge = (): string | null => document.querySelector('.messages__jump-count')?.textContent ?? null
  expect(badge()).toBe('2')
  expect(list().scrollTop).toBe(500)
  const button = document.querySelector<HTMLElement>('.messages__jump-btn')!
  expect(button.title).toBe('2 new · Go to the end')
  expect(button.getAttribute('aria-label')).toBe('2 new · Go to the end of the conversation')
  await act(async () => { button.dispatchEvent(new window.Event('click', { bubbles: true })) })
  await settle()
  expect(badge()).toBe(null)
  // Reaching the end clears what was counted too.
  const withThree = [...messages, { ...messages[29]!, id: 'new1', at: 1001 }, { ...messages[29]!, id: 'new2', at: 1002 }]
  await scrollTo(500)
  await mount([...withThree, { ...messages[29]!, id: 'new3', at: 1003 }])
  expect(badge()).toBe('1')
  await scrollTo(list().scrollHeight)
  expect(badge()).toBe(null)
  // At the end, a new message follows the end and is not counted as below.
  await mount([...withThree, { ...messages[29]!, id: 'new3', at: 1003 }, { ...messages[29]!, id: 'new4', at: 1004 }])
  expect(badge()).toBe(null)
  expect(list().scrollTop).toBe(list().scrollHeight)
  await act(async () => root!.unmount())
  root = undefined
})
