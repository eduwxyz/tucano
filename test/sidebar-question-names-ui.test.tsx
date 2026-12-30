// What the sidebar asks before archiving an agent or deleting a channel or a conversation says the name of now. An open
// menu keeps what it had when it opened, and someone else can change the name, or take the channel or the agent away,
// before the person picks. What goes is still what the menu was opened on. The sidebar, its menu, its question and the
// store are the real ones; only the server is simulated.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, Conversation, Person } from '../src/shared/types'

const dom = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const { document, window } = dom
Object.assign(globalThis, {
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: window.Node,
  document,
  localStorage: {
    getItem: () => null,
    removeItem: vi.fn<() => void>(),
    setItem: vi.fn<() => void>()
  },
  matchMedia: () => ({
    addEventListener: vi.fn<() => void>(),
    matches: false,
    removeEventListener: vi.fn<() => void>()
  }),
  window
})
Object.assign(window, {
  innerHeight: 800,
  innerWidth: 1200,
  tucano: { onNavigate: vi.fn<() => void>(), viewing: vi.fn<() => void>() }
})
// Where the menu opens.
Object.assign(window.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ bottom: 0, height: 0, left: 0, width: 0 })
})
vi.mock(import('open-bot-avatar/dom'), () => ({
  mountAvatar: () => ({
    destroy: vi.fn<() => void>(),
    update: vi.fn<() => void>()
  })
}))

// What the server says on its own, and what was asked of it. `opening` is what the page opens with.
let say: (event: CoreEvent) => void = vi.fn<(event: CoreEvent) => void>()
let opening: unknown
const asked = vi.fn<(what: string, how?: unknown) => void>()
const DOES = new Set(['archiveAgent', 'deleteConversation'])
vi.mock(import('../src/renderer/src/rpc'), async (original) => ({
  ...(await original()),
  call: vi.fn<(method: string, params?: unknown) => Promise<never>>(async (method, params) => {
    if (DOES.has(method)) {
      asked(method, params)
    }
    const lists = { approvals: [], questions: [] }
    const answers = new Map([
      ['inbox', lists],
      ['snapshot', opening]
    ])
    // Each other list the page reads is empty.
    return (answers.get(method) ?? []) as never
  }),
  connect: vi.fn<(apply: typeof say) => Promise<void>>(async (apply) => {
    say = apply
  }),
  disconnect: vi.fn<() => void>()
}))

const { createRoot } = await import('react-dom/client')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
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
const THEO: Agent = { ...LIA, handle: 'theo', id: 'a2', name: 'Theo' }
const SALES: Conversation = {
  createdBy: 'ana',
  id: 'c1',
  kind: 'channel',
  members: [],
  name: 'sales'
}
const WITH_LIA: Conversation = {
  id: 'd1',
  kind: 'dm',
  members: ['a1'],
  name: 'a1',
  owner: 'ana'
}

let root: Root
// The page as it opens.
const show = async (): Promise<void> => {
  opening = {
    agents: [LIA, THEO],
    approvals: [],
    artifacts: [],
    browsers: [],
    computers: [],
    connectors: [],
    conversations: [SALES, WITH_LIA],
    inbox: { approvals: [], questions: [] },
    memories: [],
    messages: [],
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
        <Sidebar />
        <Dialogs />
      </>
    )
  })
}
const openMenu = async (name: string): Promise<void> => {
  const row = [...document.querySelectorAll('.channel-row, .agent-row')].find((el) => el.querySelector('.nav-item__label')?.textContent === name)
  await act(async () => {
    row!.dispatchEvent(new window.Event('contextmenu', { bubbles: true }))
  })
}
const button = (label: string): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
const click = async (label: string): Promise<void> => {
  await act(async () => {
    button(label)!.click()
  })
}
const hear = async (event: CoreEvent): Promise<void> => {
  await act(async () => {
    say(event)
  })
}
const question = (): Element | null => document.querySelector('.modal')

beforeEach(() => {
  asked.mockClear()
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

describe('when the name changes with the menu open', () => {
  it('asks to archive the agent by its new name', async () => {
    await show()
    await openMenu('Lia')
    await hear({ agent: { ...LIA, name: 'Nina' }, type: 'agent' })
    // The old name can be someone else's by now: what goes is still the one the menu was opened on.
    await hear({ agent: { ...THEO, name: 'Lia' }, type: 'agent' })
    await click('Archive…')
    expect(question()?.textContent).toContain('Archive Nina?')
    expect(question()?.textContent).not.toContain('Lia')
    await click('Archive Nina')
    expect(asked.mock.calls).toStrictEqual([['archiveAgent', { archived: true, id: 'a1' }]])
  })

  it('asks to delete the channel by its new name', async () => {
    await show()
    await openMenu('sales')
    await hear({
      conversation: { ...SALES, name: 'deals' },
      type: 'conversation'
    })
    await click('Delete channel…')
    expect(question()?.textContent).toContain('Delete #deals?')
    expect(question()?.textContent).not.toContain('sales')
    await click('Delete #deals')
    expect(asked.mock.calls).toStrictEqual([['deleteConversation', { id: 'c1' }]])
  })

  it("asks to delete the conversation by the agent's new name", async () => {
    await show()
    await openMenu('Lia')
    await hear({ agent: { ...LIA, name: 'Nina' }, type: 'agent' })
    await click('Delete the conversation…')
    expect(question()?.textContent).toContain('Delete the conversation with Nina?')
    expect(question()?.textContent).not.toContain('Lia')
    await click('Delete the conversation')
    expect(asked.mock.calls).toStrictEqual([['deleteConversation', { id: 'd1' }]])
  })
})

describe('when it leaves with the menu open', () => {
  it.each<{ event: CoreEvent; how: string }>([
    { event: { id: 'a1', type: 'agent_removed' }, how: 'is gone' },
    {
      event: { agent: { ...LIA, archived: true }, type: 'agent' },
      how: 'was archived by someone else'
    }
  ])('asks nothing about archiving an agent that $how', async ({ event }) => {
    await show()
    await openMenu('Lia')
    await hear(event)
    await click('Archive…')
    expect(question()).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })

  it('asks nothing about a channel that is gone', async () => {
    await show()
    await openMenu('sales')
    await hear({ id: 'c1', type: 'conversation_removed' })
    await click('Delete channel…')
    expect(question()).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })

  it('asks nothing about a conversation that is gone while its agent stays', async () => {
    await show()
    await openMenu('Lia')
    await hear({ id: 'd1', type: 'conversation_removed' })
    await click('Delete the conversation…')
    expect(question()).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })

  it('asks nothing about the conversation with an agent that is gone', async () => {
    await show()
    await openMenu('Lia')
    await hear({ id: 'a1', type: 'agent_removed' })
    await click('Delete the conversation…')
    expect(question()).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })

  it('still deletes the conversation with an agent deleted for good, by the name it keeps', async () => {
    await show()
    await openMenu('Lia')
    await hear({
      agent: { ...LIA, archived: true, deleted: true, name: 'Nina' },
      type: 'agent'
    })
    await click('Delete the conversation…')
    expect(question()?.textContent).toContain('Delete the conversation with Nina?')
    await click('Delete the conversation')
    expect(asked.mock.calls).toStrictEqual([['deleteConversation', { id: 'd1' }]])
  })
})
