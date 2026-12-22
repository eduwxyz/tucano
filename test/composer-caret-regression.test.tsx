// Reproduction of the owner's report: after a heading, typed text lands on a line the mirror does
// not draw, and the caret runs ahead of the visible source. The field is the real Composer.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Conversation } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false })
})
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
Object.assign(globalThis, { requestAnimationFrame: (cb: () => void): number => setTimeout(cb, 0) as unknown as number, cancelAnimationFrame: () => {} })

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    voiceStatus: vi.fn(() => new Promise(() => {})),
    sendMessage: vi.fn()
  }
})
const { createRoot } = await import('react-dom/client')
const { Composer, setComposerDraft } = await import('../src/renderer/src/components/Conversation')
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const channel = { id: 'c1', kind: 'channel', name: 'general', members: [] } as unknown as Conversation

let root: Root
beforeEach(() => {
  vi.clearAllMocks()
  setComposerDraft('c1', '')
  fake = {
    ...base, ready: true, you: 'ana', me: { ...base.me, name: 'Ana' },
    people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], agents: [],
    conversations: [channel], messages: { c1: [] }, replyTo: {}
  } as unknown as State
  Object.assign(window.HTMLTextAreaElement.prototype, { setSelectionRange(): void {} })
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => { await act(async () => root.unmount()) })

const field = (): HTMLTextAreaElement => document.querySelector('.composer textarea') as HTMLTextAreaElement
const mirror = (): HTMLElement => document.querySelector('.composer__mirror') as HTMLElement

const caret = (el: HTMLTextAreaElement): number => el.selectionStart ?? el.value.length

const focusField = async (): Promise<void> => {
  const el = field()
  const proto = window.HTMLTextAreaElement.prototype as unknown as { attachEvent?: () => void; detachEvent?: () => void }
  proto.attachEvent ??= () => {}
  proto.detachEvent ??= () => {}
  await act(async () => { el.dispatchEvent(new window.Event('focusin', { bubbles: true })) })
}

// Drive the field's own React onChange with the value and caret a keystroke would leave behind.
const setValue = async (value: string, pos: number): Promise<void> => {
  const el = field()
  const props = Object.keys(el).find((k) => k.startsWith('__reactProps$'))!
  const onChange = (el as unknown as Record<string, { onChange: (e: unknown) => void }>)[props]!.onChange
  await act(async () => onChange({ target: { value, selectionStart: pos, selectionEnd: pos } }))
  Object.defineProperty(el, 'selectionStart', { value: pos, writable: true, configurable: true })
  Object.defineProperty(el, 'selectionEnd', { value: pos, writable: true, configurable: true })
}

const type = async (text: string): Promise<void> => {
  const el = field()
  for (const char of text) await setValue(`${el.value}${char}`, caret(el) + 1)
}

// Conversation.tsx: Shift+Enter is the field's newline. Ctrl+Enter sends and must not be used here.
const newline = async (): Promise<void> => {
  const el = field()
  const e = new window.Event('keydown', { bubbles: true, cancelable: true })
  Object.assign(e, { key: 'Enter', code: 'Enter', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, isComposing: false })
  let prevented = false
  Object.defineProperty(e, 'preventDefault', { value: () => { prevented = true }, configurable: true })
  await act(async () => { el.dispatchEvent(e) })
  expect(prevented).toBe(false)
  await setValue(`${el.value}\n`, caret(el) + 1)
}

const mirrorSource = (): string => mirror().textContent ?? ''

it('keeps the typed source and the caret together across a heading and the field newline shortcut', async () => {
  await act(async () => root.render(<Composer conversationId="c1" members={[]} placeholder="Message" />))
  const el = field()
  await focusField()

  await type('# Titulo')
  await newline()
  await type('texto normal')

  expect(el.value).toBe('# Titulo\ntexto normal')
  expect(mirrorSource()).toBe(el.value + '\n') // the field's pre-existing trailing newline only

  const lineOf = (source: string, pos: number): number => source.slice(0, pos).split('\n').length - 1
  const visualLine = (source: string, line: number): string => source.split('\n')[line] ?? ''
  const afterFirst = caret(el)
  expect(lineOf(el.value, afterFirst)).toBe(1)
  expect(visualLine(mirrorSource(), 1)).toContain('texto normal')

  await newline()
  await type('outra palavra')

  expect(el.value).toBe('# Titulo\ntexto normal\noutra palavra')
  expect(mirrorSource()).toBe(el.value + '\n')
  const afterSecond = caret(el)
  expect(lineOf(el.value, afterSecond)).toBe(2)
  expect(visualLine(mirrorSource(), 2)).toContain('outra palavra')
  expect([...mirrorSource().split('\n')].filter((line) => line === '')).toHaveLength(1)
})
