// What a message's menu asks before deleting it counts the replies of now. Deleting takes the whole thread, and a reply
// can come with the menu open, or with the question itself open. The conversation, the menu, the question and the store
// are the real ones; only the server is simulated.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, Conversation, Message, Person } from '../src/shared/types'

const nothing = (): void => {}
const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(document, { oninput: null })
Object.assign(globalThis, {
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: window.Node,
  ResizeObserver: class {
    disconnect = nothing
    observe = nothing
    unobserve = nothing
  },
  cancelAnimationFrame: clearTimeout,
  document,
  localStorage: { getItem: () => null, removeItem: nothing, setItem: nothing },
  matchMedia: () => ({
    addEventListener: nothing,
    matches: false,
    removeEventListener: nothing
  }),
  requestAnimationFrame: (paint: (at: number) => void) => setTimeout(paint, 0, 0),
  window
})
Object.assign(window, {
  innerHeight: 800,
  innerWidth: 1200,
  tucano: { onNavigate: nothing, viewing: nothing }
})
// Where the menu opens.
Object.assign(window.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ bottom: 0, height: 0, left: 0, width: 0 })
})
vi.mock(import('open-bot-avatar/dom'), () => ({
  mountAvatar: () => ({ destroy: nothing, update: nothing })
}))

// What the server says on its own, what it was asked to delete, and why it refuses to. `opening` is what the page opens
// with.
let say: (event: CoreEvent) => void = nothing
let opening: unknown
const deleted = vi.fn<(asked: unknown) => void>()
let refusal: string | undefined
vi.mock(import('../src/renderer/src/rpc'), async (original) => ({
  ...(await original()),
  call: vi.fn<(method: string, params?: unknown) => Promise<never>>(async (method, params) => {
    if (method === 'deleteMessage') {
      deleted(params)
      if (refusal !== undefined) {
        throw new Error(refusal)
      }
    }
    const answers = new Map([
      ['inbox', { approvals: [], questions: [] }],
      ['snapshot', opening]
    ])
    // Each other list the page reads is empty.
    return (answers.get(method) ?? []) as never
  }),
  connect: vi.fn<(apply: typeof say) => Promise<void>>(async (apply) => {
    say = apply
  }),
  disconnect: nothing
}))

const { createRoot } = await import('react-dom/client')
const { ConversationView } = await import('../src/renderer/src/components/Conversation')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { MessageMenu } = await import('../src/renderer/src/components/MessageMenu')
const store = await import('../src/renderer/src/store')

const ANA: Person = { about: '', id: 'ana', name: 'Ana', role: 'owner' }
const LIA: Agent = {
  archived: false,
  color: 'sky',
  computer: false,
  effort: 'low',
  grants: {},
  handle: 'lia',
  id: 'a1',
  instructions: '',
  limit: 0,
  memory: 'auto',
  modelId: 'sonnet',
  name: 'Lia',
  role: '',
  used: 0
}
const SALES: Conversation = {
  createdBy: 'ana',
  id: 'c1',
  kind: 'channel',
  members: ['a1'],
  name: 'sales'
}
const MINE: Message = {
  at: 10,
  author: { id: 'ana', kind: 'person' },
  conversationId: 'c1',
  id: 'm',
  text: 'The order comes on Thursday'
}
const reply = (id: string, more: Partial<Message> = {}): Message => ({
  ...MINE,
  at: 20,
  author: { id: 'a1', kind: 'agent' },
  id,
  text: 'Noted.',
  threadId: 'm',
  ...more
})
const LINE = reply('line', { author: { kind: 'system' }, text: 'Lia is in' })

const NO_REPLIES = 'Delete this message?'
const WITH_REPLIES = 'Delete the message and its thread?'

let root: Root
const show = async (messages: Message[], page: ReactNode = <ConversationView id="c1" />): Promise<void> => {
  opening = {
    agents: [LIA],
    approvals: [],
    artifacts: [],
    browsers: [],
    computers: [],
    connectors: [],
    conversations: [SALES],
    inbox: { approvals: [], questions: [] },
    memories: [],
    messages,
    people: [ANA],
    routines: [],
    settings: { language: 'en', theme: 'system', workspaceName: 'Ana' },
    skills: [],
    you: 'ana'
  }
  await store.start()
  await act(async () => {
    root.render(
      <>
        {page}
        <Dialogs />
      </>
    )
  })
}
const hear = async (event: CoreEvent): Promise<void> => {
  await act(async () => {
    say(event)
  })
}
const comes = async (message: Message): Promise<void> => {
  await hear({ message, type: 'message' })
}
const goes = async (...ids: string[]): Promise<void> => {
  await hear({
    artifacts: [],
    conversationId: 'c1',
    ids,
    type: 'messages_removed'
  })
}
const button = (label: string): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find((b) => [b.getAttribute('aria-label'), b.textContent.trim()].includes(label))
// `count`: which click of a burst it is, as the browser says it.
const click = async (label: string, count = 1): Promise<void> => {
  await act(async () => {
    button(label)!.dispatchEvent(
      Object.assign(new window.Event('click', { bubbles: true }), {
        detail: count
      })
    )
  })
}
const question = (): string | undefined => document.querySelector('.modal')?.textContent
const openQuestion = async (replies: Message[]): Promise<void> => {
  await show([MINE, ...replies])
  await click('Message options')
  await click('Delete…')
}

beforeEach(() => {
  deleted.mockClear()
  refusal = undefined
  root = createRoot(document.querySelector('#root')!)
})
afterEach(async () => {
  await act(async () => {
    // A question outlives the page it was asked on: one left open would show in the next test.
    button('Cancel')?.click()
  })
  await act(async () => {
    root.unmount()
  })
})

describe('with the menu of the message open', () => {
  it('counts the first reply, which came meanwhile', async () => {
    await show([MINE])
    await click('Message options')
    await comes(reply('r1'))
    await click('Delete…')
    expect(question()).toContain(WITH_REPLIES)
    expect(question()).toContain('The thread goes with it: its reply,')
    expect(button('Delete')).toBeUndefined()
    await click('Delete all')
    expect(question()).toBeUndefined()
    expect(deleted.mock.calls).toStrictEqual([[{ messageId: 'm' }]])
  })

  it('counts one more', async () => {
    await show([MINE, reply('r1'), reply('r2')])
    await click('Message options')
    await comes(reply('r3'))
    await click('Delete…')
    expect(question()).toContain('its 3 replies')
  })

  it('no longer counts one that was deleted', async () => {
    await show([MINE, reply('r1')])
    await click('Message options')
    await goes('r1')
    await click('Delete…')
    expect(question()).toContain(NO_REPLIES)
    expect(question()).toContain('It goes for everyone')
    await click('Delete')
    expect(deleted.mock.calls).toStrictEqual([[{ messageId: 'm' }]])
  })

  it("doesn't count a line of the app", async () => {
    await show([MINE])
    await click('Message options')
    await comes(LINE)
    await click('Delete…')
    expect(question()).toContain(NO_REPLIES)
  })

  it('leaves with the message', async () => {
    await show([MINE])
    await click('Message options')
    expect(button('Delete…')).toBeDefined()
    await goes('m')
    expect(button('Delete…')).toBeUndefined()
  })

  // The row and its menu leave as soon as the page hears of it. This is the menu by itself, still there.
  it('asks nothing about a message that is gone', async () => {
    await show([MINE], <MessageMenu alone message={MINE} onEdit={nothing} />)
    await click('Message options')
    await goes('m')
    await click('Delete…')
    expect(question()).toBeUndefined()
    expect(deleted).not.toHaveBeenCalled()
  })
})

describe('with the question open', () => {
  it.each([
    { before: [], confirm: 'Delete', now: 'its reply,' },
    { before: [reply('r1')], confirm: 'Delete all', now: 'its 2 replies' }
  ])('asks again when a reply comes, now with $now', async ({ before, confirm, now }) => {
    await openQuestion(before)
    expect(question()).not.toContain(now)
    await comes(reply('new'))
    await click(confirm)
    expect(deleted).not.toHaveBeenCalled()
    expect(question()).toContain(WITH_REPLIES)
    expect(question()).toContain(now)
    await click('Delete all')
    expect(question()).toBeUndefined()
    expect(deleted.mock.calls).toStrictEqual([[{ messageId: 'm' }]])
  })

  it('deletes nothing when the answer is then no', async () => {
    await openQuestion([])
    await comes(reply('new'))
    await click('Delete')
    await click('Cancel')
    expect(question()).toBeUndefined()
    expect(deleted).not.toHaveBeenCalled()
  })

  it('asks again when one goes and another comes, as many as before', async () => {
    await openQuestion([reply('r1')])
    await goes('r1')
    await comes(reply('new'))
    await click('Delete all')
    expect(deleted).not.toHaveBeenCalled()
    expect(question()).toContain('its reply,')
  })

  it("doesn't take the second click of a double click for the new answer", async () => {
    await openQuestion([reply('r1')])
    await comes(reply('new'))
    await click('Delete all')
    await click('Delete all', 2)
    expect(question()).toContain('its 2 replies')
    expect(deleted).not.toHaveBeenCalled()
    await click('Delete all')
    expect(deleted).toHaveBeenCalledOnce()
  })

  it.each<{ meanwhile: () => Promise<void>; what: string }>([
    { meanwhile: async () => {}, what: 'nothing changes' },
    {
      meanwhile: async () => {
        await goes('r2')
      },
      what: 'a reply goes'
    },
    {
      meanwhile: async () => {
        await comes(reply('r1', { text: 'Noted, for Thursday.' }))
      },
      what: 'a reply it counted changes'
    },
    {
      meanwhile: async () => {
        await comes(LINE)
      },
      what: 'a line of the app comes'
    },
    {
      meanwhile: async () => {
        await comes(reply('beside', { threadId: 'other' }))
      },
      what: 'a reply comes in another thread'
    }
  ])('asks only once when $what', async ({ meanwhile }) => {
    await openQuestion([reply('r1'), reply('r2')])
    await meanwhile()
    await click('Delete all')
    expect(question()).toBeUndefined()
    expect(deleted.mock.calls).toStrictEqual([[{ messageId: 'm' }]])
  })

  it('says why when the message itself is gone by the time it is confirmed', async () => {
    await openQuestion([reply('r1')])
    await goes('m', 'r1')
    refusal = 'That message no longer exists.'
    await click('Delete all')
    expect(question()).toBeUndefined()
    expect(deleted.mock.calls).toStrictEqual([[{ messageId: 'm' }]])
    expect(store.getState().toasts.at(-1)?.text).toContain(refusal)
  })
})
