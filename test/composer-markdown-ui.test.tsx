import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Conversation, Message } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false }) })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
Object.assign(globalThis, { requestAnimationFrame: (cb: () => void): number => setTimeout(cb, 0) as unknown as number, cancelAnimationFrame: () => {} })
const actions = vi.hoisted(() => ({ navigate: vi.fn(), openThread: vi.fn(), loadThread: vi.fn(), toast: vi.fn(), setReplyTo: vi.fn(), sendMessage: vi.fn() }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, ...actions, getState: () => fake, useStore: <T,>(select: (s: State) => T): T => select(fake), voiceStatus: vi.fn(() => new Promise(() => {})) }
})
const { createRoot } = await import('react-dom/client')
const { Composer, setComposerDraft } = await import('../src/renderer/src/components/Conversation')
const { WorkDrawer } = await import('../src/renderer/src/components/WorkDrawer')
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
  window.HTMLTextAreaElement.prototype.focus = () => {}
  Object.assign(window.HTMLTextAreaElement.prototype, { setSelectionRange(): void {} })
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => { await act(async () => root.unmount()) })

const fill = async (value: string): Promise<void> => {
  const area = document.querySelector('.composer textarea') as HTMLTextAreaElement
  const props = Object.keys(area).find((k) => k.startsWith('__reactProps$'))!
  const onChange = (area as unknown as Record<string, { onChange: (e: unknown) => void }>)[props]!.onChange
  await act(async () => onChange({ target: { value, selectionStart: value.length, selectionEnd: value.length } }))
}

it('draws pasted Markdown in the editable composer while the field keeps its source', async () => {
  await act(async () => root.render(<Composer conversationId="c1" members={[]} placeholder="Message" />))
  expect(document.querySelector('.composer__format-btn')).toBeNull()
  await fill('**bold** and *italic*\n\n# Heading one\n\n## Heading two\n\n### Heading three')
  const area = document.querySelector('.composer textarea') as HTMLTextAreaElement
  expect(area.value).toBe('**bold** and *italic*\n\n# Heading one\n\n## Heading two\n\n### Heading three')
  const mirror = document.querySelector('.composer__mirror')!
  expect(mirror.querySelector('strong')?.textContent).toBe('bold')
  expect(mirror.querySelector('em')?.textContent).toBe('italic')
  expect([...mirror.querySelectorAll('.md-preview--h1, .md-preview--h2, .md-preview--h3')].map((h) => h.textContent?.trim())).toEqual(['Heading one', 'Heading two', 'Heading three'])
  expect(mirror.textContent).toBe(`${area.value}\n`)

  await fill('| A | B |\n| --- | --- |\n| **x** | y |\n\n```\nfirst code line\nsecond code line\n```')
  expect(mirror.querySelector('table')).toBeNull()
  expect(mirror.querySelector('pre')).toBeNull()
  expect(mirror.querySelectorAll('.md-preview--row').length).toBeGreaterThan(1)
  expect(mirror.querySelector('.md-preview--code')?.textContent).toContain('first code line')
  expect(mirror.textContent).toBe(`${area.value}\n`)
})

it('renders Markdown from the drawer row’s normalized first line', async () => {
  const asked: Message = { id: 'asked', conversationId: 'c1', author: { kind: 'person', id: 'ana' }, text: '**Queued bold** ordinary rest\nsecond line', at: 1 }
  const working: Message = {
    id: 'working', conversationId: 'c1', author: { kind: 'agent', id: 'lia' }, text: 'Draft answer', at: 2,
    run: { status: 'working', replyTo: asked.id, steps: [] } as Message['run']
  }
  fake.messages = { c1: [asked, working] }
  await act(async () => root.render(<WorkDrawer conversationId="c1" />))
  const head = document.querySelector('.work-drawer__head') as HTMLButtonElement
  if (head.getAttribute('aria-expanded') === 'false') await act(async () => head.click())
  const row = document.querySelector('.work-row__text')!
  expect(row.querySelector('strong')?.textContent).toBe('Queued bold')
  expect(row.textContent).not.toContain('second line')
  expect(row.textContent).toContain('ordinary rest')
  expect(row.querySelector('h1, h2, h3, table, pre')).toBeNull()
})


it('keeps block Markdown out of the drawer’s one-line row', async () => {
  const asked: Message = { id: 'block-asked', conversationId: 'c1', author: { kind: 'person', id: 'ana' }, text: '# Drawer heading\nsecond line', at: 1 }
  const working: Message = {
    id: 'block-working', conversationId: 'c1', author: { kind: 'agent', id: 'lia' }, text: 'Answer', at: 2,
    run: { status: 'working', replyTo: asked.id, steps: [] } as Message['run']
  }
  fake.messages = { c1: [asked, working] }
  await act(async () => root.render(<WorkDrawer conversationId="c1" />))
  const head = document.querySelector('.work-drawer__head') as HTMLButtonElement
  if (head.getAttribute('aria-expanded') === 'false') await act(async () => head.click())
  const row = document.querySelector('.work-row__text')!
  expect(row.textContent).toBe('# Drawer heading')
  expect(row.querySelector('h1, table, pre')).toBeNull()
})
