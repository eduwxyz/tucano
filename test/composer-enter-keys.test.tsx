// The keys the message field answers to: Enter sends a prompt, which starts its own reply (or waits its
// turn past the conversation's limit, in the core), and Shift+Enter is the line break it has always been.
// The field writes to the conversation, never into a running reply: no key there steers or interrupts one
// (a reply is steered from its own pill, and stopped with Parar).
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: (q: string) => ({ matches: q.includes('pointer: coarse') }) })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })

let fake: State
const { sent, clear } = vi.hoisted(() => ({ sent: [] as unknown[][], clear: vi.fn(async (_id: string) => false) }))
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({ ...(await original<object>()), confirmClearHistory: clear }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    voiceStatus: vi.fn(() => new Promise(() => {})),
    sendMessage: vi.fn(async (...args: unknown[]) => { sent.push(args); return true })
  }
})
const { createRoot } = await import('react-dom/client')
const { Composer, setComposerDraft } = await import('../src/renderer/src/components/Conversation')
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const channel = { id: 'c1', kind: 'channel', name: 'geral', members: [] } as unknown as Conversation

let root: Root
beforeEach(() => {
  fake = { ...base, ready: true, people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], you: 'ana', agents: [], conversations: [channel], messages: {}, settings: {} } as unknown as State
  sent.length = 0
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
})

// The field has to be the one React is watching (a focusin first: without it the value tracker has no
// active element, and a keydown there throws inside React's own polyfill for linkedom's missing events).
const focusField = async (): Promise<void> => {
  const field = document.querySelector('textarea')!
  const proto = window.HTMLTextAreaElement.prototype as unknown as { attachEvent?: () => void; detachEvent?: () => void }
  proto.attachEvent ??= () => {}
  proto.detachEvent ??= () => {}
  await act(async () => {
    field.dispatchEvent(new window.Event('focusin', { bubbles: true }))
  })
}

// The text the person typed, as React sees it: the field's own setter, then the event it listens for.
const type = async (text: string): Promise<void> => {
  const field = document.querySelector('textarea') as unknown as { value: string; dispatchEvent: (e: unknown) => boolean }
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype as object, 'value')?.set
  await focusField()
  await act(async () => {
    if (setter) setter.call(field, text)
    else field.value = text
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

// A keydown on that same field, with the modifiers a person would be holding.
const press = async (init: { key: string; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }): Promise<boolean> => {
  const field = document.querySelector('textarea')!
  const e = new window.Event('keydown', { bubbles: true, cancelable: true })
  Object.assign(e, { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, ...init })
  let prevented = false
  const preventDefault = (): void => {
    prevented = true
  }
  Object.assign(e, { preventDefault })
  await act(async () => {
    field.dispatchEvent(e)
  })
  return prevented
}

// What the field sent: the text, and whether it asked for anything beyond a plain prompt.
const modeOf = (): unknown => sent[0]?.[5]

describe('the keys that send from the message field', () => {
  it('Shift+Enter is a new line, and nothing is sent', async () => {
    await act(async () => root.render(<Composer conversationId="c1" members={[]} placeholder="Mensagem" />))
    await type('primeira')
    const prevented = await press({ key: 'Enter', shiftKey: true })
    expect(prevented).toBe(false) // the field's own line break, left alone
    expect(sent).toHaveLength(0)
  })

  it('Enter sends a plain prompt', async () => {
    await act(async () => root.render(<Composer conversationId="c1" members={[]} placeholder="Mensagem" />))
    await type('mais uma')
    expect(await press({ key: 'Enter' })).toBe(true)
    expect(sent).toHaveLength(1)
    expect(modeOf()).toBeUndefined()
  })

  it('no modifier steers, queues or interrupts: Ctrl, Alt and Shift+Alt with Enter send the same plain prompt', async () => {
    await act(async () => root.render(<Composer conversationId="c1" members={[]} placeholder="Mensagem" />))
    for (const held of [{ ctrlKey: true }, { altKey: true }, { altKey: true, shiftKey: true }]) {
      sent.length = 0
      await type('isto')
      await press({ key: 'Enter', ...held })
      expect(modeOf()).toBeUndefined()
    }
  })

  it('an old setting from before is ignored: Enter is still a plain prompt', async () => {
    fake = { ...fake, settings: { sendMode: 'steer' } } as unknown as State
    await act(async () => root.render(<Composer conversationId="c1" members={[]} placeholder="Mensagem" />))
    await type('então')
    expect(await press({ key: 'Enter' })).toBe(true)
    expect(modeOf()).toBeUndefined()
  })
})

describe('starting over in the composer', () => {
  beforeEach(() => { clear.mockClear() })
  const render = async (threadId?: string, plain = false): Promise<void> => act(async () => {
    root.render(<Composer key={threadId ?? 'main'} conversationId="c1" threadId={threadId} members={[]} placeholder="Message" plain={plain} />)
  })
  const menu = (): Element | null => document.querySelector('.mention-menu [role="option"]')
  const type = async (text: string, key = 'c1'): Promise<void> => {
    await focusField()
    await act(async () => setComposerDraft(key, text))
  }

  it('keeps the thread draft when the server rejects delivery', async () => {
    const { sendMessage } = await import('../src/renderer/src/store')
    vi.mocked(sendMessage).mockResolvedValueOnce(false)
    await render('stale')
    await type('keep draft', 'stale')
    await press({ key: 'Enter' })
    expect(sendMessage).toHaveBeenCalledWith('c1', 'keep draft', [], 'stale', [])
    expect(document.querySelector('textarea')!.value).toBe('keep draft')
  })

  it('completes a highlighted prefix without sending or confirming', async () => {
    await render()
    await type('/n')
    await press({ key: 'Enter' })
    expect(sent).toEqual([])
    expect(clear).not.toHaveBeenCalled()
    expect(document.querySelector('textarea')!.value).toBe('/new')
  })

  it('offers clearing to the closed channel keeper alone', async () => {
    const closed = { ...channel, people: [{ id: 'ana', since: 0 }], createdBy: 'someone' }
    fake = { ...fake, conversations: [closed] }
    await render()
    await type('/n')
    expect(menu()).toBeNull()
    fake = { ...fake, conversations: [{ ...closed, createdBy: 'ana' }], people: fake.people.map((p) => ({ ...p, role: 'member' as const })) }
    await render()
    await type('/ne')
    expect(menu()).not.toBeNull()
  })

  it.each([false, true])('offers one command, confirms only the exact text and keeps a cancelled draft (plain=%s)', async (plain) => {
    await render(undefined, plain)
    await type('/n')
    expect(menu()?.textContent).toContain('/new')
    await press({ key: 'Escape' })
    expect(menu()).toBeNull()
    for (const text of ['/new later', '/new ', ' /new', '/NEW', '/next']) {
      await type(text)
      await press({ key: 'Enter' })
      expect(sent.at(-1)?.[1]).toBe(text)
    }
    expect(clear).not.toHaveBeenCalled()
    await type('/new')
    await press({ key: 'Enter' })
    expect(clear).toHaveBeenCalledWith('c1')
    expect(sent).toHaveLength(5)
    expect(document.querySelector('textarea')!.value).toBe('/new')
  })

  it('does not offer the command to a member in a channel or in a thread, but does in their DM', async () => {
    fake = { ...fake, people: fake.people.map((p) => ({ ...p, role: 'member' as const })) }
    await render()
    await type('/new')
    expect(menu()).toBeNull()
    await press({ key: 'Enter' })
    expect(sent.at(-1)?.[1]).toBe('/new')
    fake = { ...fake, conversations: [{ ...channel, kind: 'dm', owner: 'ana' }] }
    await render('thread')
    await type('/new', 'thread')
    expect(menu()).toBeNull()
    await press({ key: 'Enter' })
    expect(clear).not.toHaveBeenCalled()
    await render()
    await type('/')
    await act(async () => { menu()!.dispatchEvent(new window.Event('click', { bubbles: true })) })
    expect(document.querySelector('textarea')!.value).toBe('/new')
    clear.mockResolvedValueOnce(true)
    await press({ key: 'Enter' })
    expect(clear).toHaveBeenCalledTimes(1)
    expect(document.querySelector('textarea')!.value).toBe('')
  })
})
