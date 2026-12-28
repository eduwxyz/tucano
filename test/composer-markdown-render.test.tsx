import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Message } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false }) })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
const actions = vi.hoisted(() => ({ navigate: vi.fn(), openThread: vi.fn(), loadThread: vi.fn(), toast: vi.fn(), setReplyTo: vi.fn(), sendMessage: vi.fn() }))
let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, ...actions, getState: () => fake, useStore: <T,>(select: (s: State) => T): T => select(fake), voiceStatus: vi.fn(() => new Promise(() => {})) }
})
const { createRoot } = await import('react-dom/client')
const { MessageList } = await import('../src/renderer/src/components/Conversation')
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()

const text = [
  '**bold** and *italic*',
  '',
  '# first',
  '',
  '## second',
  '',
  '### third',
  '',
  '```',
  'backtick code',
  '```',
  '',
  '~~~',
  'tilde code',
  '~~~',
  '',
  '    indented code'
].join('\n')
const message: Message = { id: 'md', conversationId: 'c1', author: { kind: 'person', id: 'ana' }, text, at: 1 }

let root: Root
beforeEach(() => {
  fake = { ...base, ready: true, you: 'ana', me: { ...base.me, name: 'Ana' }, people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], agents: [], conversations: [{ id: 'c1', kind: 'channel', name: 'general', members: [] }], messages: { c1: [message] }, replyTo: {} } as unknown as State
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => { await act(async () => root.unmount()) })

it('renders every form the composer can insert through the existing Markdown stack', async () => {
  await act(async () => root.render(<MessageList messages={[message]} conversationId="c1" />))
  const body = document.querySelector('.msg__text') ?? document.querySelector('.msg__body .md')!
  expect(body.querySelector('strong')?.textContent).toBe('bold')
  expect(body.querySelector('em')?.textContent).toBe('italic')
  expect([...body.querySelectorAll('h1, h2, h3')].map((h) => `${h.tagName.toLowerCase()} ${h.textContent}`)).toEqual(['h1 first', 'h2 second', 'h3 third'])
  expect([...body.querySelectorAll('pre code')].map((c) => c.textContent?.trim())).toEqual(['backtick code', 'tilde code', 'indented code'])
})
