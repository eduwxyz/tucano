// What the message field tells the core so that whoever answers is ready when the message goes: that the
// conversation was opened, and that there is something to send in it, however it got there.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false }) })
Object.assign(window, { tucano: {} })
Object.assign(document, { oninput: null }) // so React takes the input event for typing, as a browser's document has it
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })

let fake: State
const { told } = vi.hoisted(() => ({ told: [] as string[] }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    voiceStatus: vi.fn(() => new Promise(() => {})),
    typing: (conversationId: string, threadId?: string, opened = false): void => void told.push([conversationId, threadId, opened ? 'opened' : 'writing'].filter(Boolean).join(' '))
  }
})
const { createRoot } = await import('react-dom/client')
const { Composer, setComposerDraft } = await import('../src/renderer/src/components/Conversation')
const { attachToComposer } = await import('../src/renderer/src/composer-attach')
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const dm = (id: string): Conversation => ({ id, kind: 'dm', name: id, members: [] }) as unknown as Conversation

let root: Root
const open = (id: string, threadId?: string): Promise<void> => act(async () => root.render(<Composer conversationId={id} {...(threadId ? { threadId } : {})} members={[]} placeholder="Mensagem" />))

beforeEach(() => {
  fake = { ...base, ready: true, people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], you: 'ana', agents: [], conversations: ['d1', 'd2', 'd3', 'd4'].map(dm), messages: {}, settings: {} } as unknown as State
  told.length = 0
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  for (const id of ['d1', 'd2', 'd3']) setComposerDraft(id, '')
})

describe('what the message field tells the core', () => {
  it('only read, that each conversation was opened', async () => {
    await open('d1')
    await open('d2')
    await open('d2', 'm1')
    expect(told).toEqual(['d1 opened', 'd2 opened', 'd2 m1 opened'])
  })

  it('that something is being written, from the first of it, and not for spaces alone', async () => {
    await open('d1')
    await act(async () => setComposerDraft('d1', '  '))
    expect(told).toEqual(['d1 opened'])
    await act(async () => setComposerDraft('d1', 'o')) // what dictation, a file's text and a picked mention do too
    expect(told).toEqual(['d1 opened', 'd1 writing'])
  })

  it('the same for a picture with no words', async () => {
    await open('d4')
    await act(async () => void attachToComposer('d4', [{ name: 'a.png', mime: 'image/png', data: 'AA==', url: 'data:image/png;base64,AA==' }]))
    expect(told).toEqual(['d4 opened', 'd4 writing'])
  })

  it('the same for a draft left there, and not in the next conversation opened', async () => {
    setComposerDraft('d2', 'pela metade')
    await open('d2')
    expect(told).toEqual(['d2 opened', 'd2 writing'])
    await open('d3')
    expect(told).toEqual(['d2 opened', 'd2 writing', 'd3 opened'])
  })
})
