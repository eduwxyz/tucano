// Searching in one conversation, then everywhere, then in that conversation again: "Find in conversation" is in the
// list of the general search, which is the same window with the limit taken off. The window, its search and the store
// are the real ones; only the server is simulated.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { L, setLang } from '../src/shared/lang'
import type { Method } from '../src/shared/rpc'
import type { Conversation, MessageHit, Person } from '../src/shared/types'
import { keyboardOf } from './helpers/keyboard'

const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: window.Node,
  document,
  matchMedia: () => ({
    addEventListener: vi.fn<() => void>(),
    matches: false,
    removeEventListener: vi.fn<() => void>()
  }),
  window
})
Object.assign(window, {
  tucano: { onNavigate: vi.fn<() => void>(), viewing: vi.fn<() => void>() }
})
Object.assign(window.HTMLElement.prototype, {
  scrollIntoView: vi.fn<() => void>()
})
Object.assign(document, { oninput: null })
const { active, focus, press } = keyboardOf({ document, window })

const ANA: Person = { about: '', id: 'ana', name: 'Ana', role: 'owner' }
const SALES: Conversation = {
  createdBy: 'ana',
  id: 'c1',
  kind: 'channel',
  members: [],
  name: 'sales'
}
const HIT: MessageHit = {
  at: 1,
  author: 'Ana',
  conversationId: 'c1',
  messageId: 'm1',
  snippet: 'the proposal is ready',
  where: '#sales'
}
const METHODS: Method[] = ['createChannel', 'inbox', 'searchMessages']
const OPENING = {
  agents: [],
  approvals: [],
  artifacts: [],
  browsers: [],
  computers: [],
  connectors: [],
  conversations: [SALES],
  inbox: { approvals: [], questions: [] },
  memories: [],
  messages: [],
  people: [ANA],
  postgres: {
    agents: { manage: true, service: 'available' },
    methods: METHODS
  },
  routines: [],
  settings: { language: 'en', theme: 'system', workspaceName: 'Ana' },
  skills: [],
  you: 'ana'
}

// What the server was asked to look for.
const searched = vi.fn<(params: unknown) => void>()
vi.mock(import('../src/renderer/src/rpc'), async (original) => ({
  ...(await original()),
  call: vi.fn<(method: string, params?: unknown) => Promise<never>>(async (method, params) => {
    if (method === 'searchMessages') {
      searched(params)
    }
    const answers = new Map<string, unknown>([
      ['inbox', OPENING.inbox],
      ['searchMessages', [HIT]],
      ['snapshot', OPENING]
    ])
    return (answers.get(method) ?? []) as never
  }),
  connect: vi.fn<() => Promise<void>>(),
  disconnect: vi.fn<() => void>()
}))

const { createRoot } = await import('react-dom/client')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { getState, navigate, openDialog, start } = await import('../src/renderer/src/store')

const field = (): HTMLInputElement => document.querySelector('input')!
const limit = (): string | null | undefined => document.querySelector('.desk-scope > span')?.textContent
const buttonOf = (label: string): HTMLButtonElement => [...document.querySelectorAll('button')].find((one) => one.textContent.includes(label))!
const write = async (text: string): Promise<void> => {
  await act(async () => {
    // linkedom gives a field without a type none, and React hears only a text one.
    field().setAttribute('type', 'text')
    // Past what React keeps of the field, or it hears no change.
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(field(), text)
    field().dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
// As a browser does: the button that is pressed has the focus before it acts.
const click = async (button: Element): Promise<void> => {
  await focus(button)
  await act(async () => {
    button.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
}
// Past the moment the search waits for after the last key.
const wait = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000)
  })
}

setLang('en')
const FIND = L('ui.desktop.find')

const OFF = [
  {
    how: 'Backspace',
    off: async (): Promise<void> => {
      await press('Backspace')
    }
  },
  {
    how: 'the x',
    off: async (): Promise<void> => {
      await click(document.querySelector('.desk-scope button')!)
    }
  }
]
const PICK = [
  {
    pick: async (): Promise<void> => {
      await write(FIND)
      await press('Enter')
    },
    which: 'Enter'
  },
  {
    pick: async (): Promise<void> => {
      await click(buttonOf(FIND))
    },
    which: 'the mouse'
  },
  {
    // Nothing keeps Tab in the search: the button that opened it is still there.
    pick: async (): Promise<void> => {
      await focus(buttonOf('open'))
      await press('Enter')
    },
    which: 'the button that opened it'
  }
]
const WAYS = OFF.flatMap((one) => PICK.map((other) => ({ ...one, ...other })))

let root: Root
beforeEach(async () => {
  vi.useFakeTimers()
  searched.mockClear()
  root = createRoot(document.querySelector('#root')!)
  await start()
  navigate({ id: 'c1', kind: 'conversation' })
  await act(async () => {
    root.render(
      <>
        <button
          type="button"
          onClick={() => {
            openDialog({ conversationId: 'c1', kind: 'search' })
          }}
        >
          open
        </button>
        <Dialogs />
      </>
    )
  })
  await click(buttonOf('open'))
})
afterEach(async () => {
  await act(async () => {
    openDialog(null)
    root.unmount()
  })
  vi.useRealTimers()
})

describe.each(WAYS)('the limit taken off with $how and asked for with $which', ({ off, pick }) => {
  const offAndBack = async (): Promise<void> => {
    expect(limit()).toBe('#sales')
    await off()
    expect(limit()).toBeUndefined()
    expect(active()).toBe(field())
    await pick()
    expect(limit()).toBe('#sales')
    expect(field().value).toBe('')
    expect(active()).toBe(field())
  }

  it('is back each time, with an empty field that has the focus', async () => {
    await offAndBack()
    await offAndBack()
    await offAndBack()
    await write('proposal')
    await wait()
    expect(searched).toHaveBeenCalledExactlyOnceWith({
      conversationId: 'c1',
      q: 'proposal'
    })
    await press('Escape')
    expect(getState().dialog).toBeNull()
    expect(active()).toBe(buttonOf('open'))
  })
})

describe('the search in a conversation', () => {
  it('goes on everywhere with the same words when its limit is taken off', async () => {
    await write('proposal')
    await click(document.querySelector('.desk-scope button')!)
    expect(limit()).toBeUndefined()
    expect(field().value).toBe('proposal')
    await wait()
    expect(searched).toHaveBeenLastCalledWith({ q: 'proposal' })
  })
})
