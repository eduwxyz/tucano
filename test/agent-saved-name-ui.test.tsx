// What is asked before an agent is archived, deleted for good or signed out of its sites, on its page, says the name it
// has. The field can hold another one: a name still not saved, or the one from before someone else changed it. What
// goes is the agent of the page, whatever is in the field, and deleting it for good asks for the name to be typed.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'
import type { Agent, Person } from '../src/shared/types'

const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: window.Node,
  document,
  matchMedia: () => ({
    addEventListener: vi.fn(),
    matches: false,
    removeEventListener: vi.fn()
  }),
  window
})
Object.assign(document, { oninput: null })
Object.assign(window, { innerHeight: 800, innerWidth: 1200, tucano: {} })
// Where the menu opens.
Object.assign(window.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ bottom: 0, height: 0, right: 0, width: 0 })
})
vi.mock('open-bot-avatar/dom', () => ({
  mountAvatar: () => ({
    destroy: vi.fn(),
    update: vi.fn()
  })
}))

// What the page asked of the server. The rest of what it reads is empty.
const asked = vi.fn<(what: string, how?: unknown) => void>()
const DOES = new Set(['archiveAgent', 'browserAction', 'deleteAgent', 'saveAgent'])
vi.mock('../src/renderer/src/rpc', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/rpc')>()),
  call: vi.fn<(method: string, params?: unknown) => Promise<never>>(async (method, params) => {
    if (DOES.has(method)) {
      asked(method, params)
    }
    return [] as never
  })
}))
let state: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  state = real.getState()
  return {
    ...real,
    ensureTuca: async () => await new Promise<never>(() => {}),
    getState: () => state,
    useStore: <T,>(select: (s: State) => T): T => select(state)
  }
})

const { createRoot } = await import('react-dom/client')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { AgentPage } = await import('../src/renderer/src/components/Pages')

const ANA: Person = { about: '', id: 'ana', name: 'Ana', role: 'owner' }
const BIA: Person = { about: '', id: 'bia', name: 'Bia', role: 'member' }
const LIA: Agent = {
  archived: false,
  browser: true,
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

let root: Root
const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 5)
    })
  })
}
// The page of the agent as the server has it now.
const show = async (lia: Partial<Agent> = {}, people: Person[] = [ANA], place = ''): Promise<void> => {
  state = {
    ...state,
    agents: [{ ...LIA, ...lia }, THEO],
    connectors: [],
    conversations: [],
    dialog: null,
    people,
    ready: true,
    tabs: { agent: place },
    you: 'ana'
  }
  await act(async () => {
    root.render(
      <>
        <AgentPage id="a1" />
        <Dialogs />
      </>
    )
  })
  await settle()
}
// The list of archived agents, with this one in it.
const showList = async (lia: Partial<Agent>): Promise<void> => {
  state = {
    ...state,
    agents: [{ ...LIA, archived: true, ...lia }, THEO],
    conversations: [],
    dialog: { kind: 'archived' },
    people: [ANA],
    ready: true,
    you: 'ana'
  }
  await act(async () => {
    root.render(<Dialogs />)
  })
  await settle()
}
// The DOM of these tests has no typing: the field hears it from React itself.
const type = async (el: Element, value: string): Promise<void> => {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'))
  const { onChange } = Reflect.get(el, key ?? '') as {
    onChange: (event: { target: { value: string } }) => void
  }
  await act(async () => {
    onChange({ target: { value } })
  })
  await settle()
}
const click = async (el: Element | undefined): Promise<void> => {
  await act(async () => {
    el!.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
  await settle()
}
const field = (label: string): Element => document.querySelector(`.agent-hero input[aria-label="${label}"]`)!
const button = (label: string): Element | undefined => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
const line = (name: string): Element | undefined => [...document.querySelectorAll('.set-line')].find((b) => b.querySelector('strong')?.textContent === name)
// The last one: a question can be over the list of archived agents.
const question = (): Element | null => [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? null
const title = (): string | null | undefined => question()?.getAttribute('aria-label')
// Another name in the field, which stays there: another agent has the @handle, so nothing is saved.
const typeUnsaved = async (name: string): Promise<void> => {
  await type(field('@handle'), 'theo')
  await type(field('Name'), name)
}
const saving = (): string | null | undefined => document.querySelector('.save-state')?.textContent

beforeEach(() => {
  setLang('en')
  root = createRoot(document.querySelector('#root')!)
})
afterEach(async () => {
  // A question left open would be there in the next test.
  await click(button('Cancel') ?? document.body)
  await act(async () => {
    root.unmount()
  })
  vi.clearAllMocks()
})

describe('with another name in the field, not saved', () => {
  it('asks to archive the agent by the name it has', async () => {
    await show()
    await typeUnsaved('Rui')
    expect(saving()).toContain('Not saved')
    await click(line('Archive'))
    expect(title()).toBe('Archive Lia?')
    await click(button('Archive Lia'))
    expect(asked.mock.calls).toEqual([['archiveAgent', { archived: true, id: 'a1' }]])
  })

  it('says it is archived by the name it has', async () => {
    await show({ archived: true })
    await typeUnsaved('Rui')
    expect(document.querySelector('.archived-banner strong')?.textContent).toBe('Lia is archived.')
  })

  it('deletes it for good by the name it has, which is the one to type', async () => {
    await show({ archived: true })
    await typeUnsaved('Rui')
    await click(button('Delete for good'))
    expect(title()).toBe('Delete Lia for good?')
    expect(question()?.textContent).not.toContain('Rui')
    const typed = question()!.querySelector('input')!
    await type(typed, 'Rui')
    expect(button('Delete Lia')?.matches(':disabled')).toBe(true)
    await type(typed, 'Lia')
    expect(button('Delete Lia')?.matches(':disabled')).toBe(false)
    await click(button('Delete Lia'))
    expect(asked.mock.calls).toEqual([['deleteAgent', { id: 'a1' }]])
  })

  it('asks for its name before deleting it for good, also with the field empty', async () => {
    await show({ archived: true })
    await type(field('Name'), '')
    expect(saving()).toContain('Not saved')
    await click(button('Delete for good'))
    expect(title()).toBe('Delete Lia for good?')
    expect(question()?.textContent).toContain('Type Lia to confirm')
    expect(button('Delete Lia')?.matches(':disabled')).toBe(true)
  })

  it.each([
    {
      action: 'Delete logins',
      asks: "Delete the logins in Lia's browser?",
      people: [ANA],
      whose: "its browser's logins"
    },
    {
      action: 'Delete the team’s logins',
      asks: "Delete the team’s logins in Lia's browser?",
      people: [ANA, BIA],
      whose: "the team's logins"
    }
  ])('deletes $whose by the name it has', async ({ action, asks, people }) => {
    await show({}, people)
    await typeUnsaved('Rui')
    await show({}, people, 'internet')
    await click(button(action))
    expect(title()).toBe(asks)
    expect(question()?.textContent).toContain('Lia will need to sign in')
    expect(question()?.textContent).not.toContain('Rui')
    await click(question()!.querySelector('.btn--danger')!)
    expect(asked.mock.calls).toEqual([['browserAction', { action: 'clear', agentId: 'a1', whose: 'team' }]])
  })
})

describe("when the agent's name changes with its page open", () => {
  it('asks by the new name, and an open question keeps the one it had', async () => {
    await show({ archived: true })
    await show({ archived: true, name: 'Nina' })
    await click(button('Delete for good'))
    expect(title()).toBe('Delete Nina for good?')
    await show({ archived: true, name: 'Noa' })
    expect(title()).toBe('Delete Nina for good?')
    await click(button('Cancel'))
    await click(button('Delete for good'))
    expect(title()).toBe('Delete Noa for good?')
  })

  it('asks by the new name once it was saved', async () => {
    await show()
    await type(field('Name'), 'Rui')
    await show({ name: 'Rui' })
    await click(line('Archive'))
    expect(title()).toBe('Archive Rui?')
  })

  it('says that it was deleted by the name it has', async () => {
    await show()
    await show({ archived: true, deleted: true, name: 'Nina' })
    expect(document.querySelector('.archived-banner strong')?.textContent).toBe('Nina was deleted.')
  })
})

// An import can bring an agent with no name: its @handle is what is asked for then.
describe.each([
  {
    ask: async (lia: Partial<Agent>): Promise<void> => {
      await show({ archived: true, ...lia })
      await click(button('Delete for good'))
    },
    where: 'on its page'
  },
  {
    ask: async (lia: Partial<Agent>): Promise<void> => {
      await showList(lia)
      await click(document.querySelector('.member__delete')!)
    },
    where: 'in the list of archived agents'
  }
])('deleting an agent for good $where', ({ ask }) => {
  const confirm = (): Element => question()!.querySelector('.btn--danger')!

  it.each([
    { name: '', saved: 'an empty name' },
    { name: '  \t ', saved: 'a name with only spaces' }
  ])('asks for its @handle with $saved', async ({ name }) => {
    await ask({ handle: 'agente', name })
    expect(confirm().matches(':disabled')).toBe(true)
    expect(title()).toBe('Delete @agente for good?')
    expect(question()?.textContent).toContain('Messages written by @agente remain')
    expect(question()?.textContent).toContain('Type @agente to confirm')
    expect(confirm().textContent).toBe('Delete @agente')
    const typed = question()!.querySelector('input')!
    await type(typed, '   ')
    expect(confirm().matches(':disabled')).toBe(true)
    await type(typed, '@agente')
    expect(confirm().matches(':disabled')).toBe(false)
    await click(confirm())
    expect(asked.mock.calls).toEqual([['deleteAgent', { id: 'a1' }]])
  })

  it('asks for its name when it has one', async () => {
    await ask({})
    expect(title()).toBe('Delete Lia for good?')
    expect(question()?.textContent).toContain('Type Lia to confirm')
    expect(confirm().matches(':disabled')).toBe(true)
  })

  it('stays blocked with nothing to type', async () => {
    await ask({ handle: '', name: ' ' })
    expect(confirm().matches(':disabled')).toBe(true)
    expect(title()).toBe('Delete the agent for good?')
    expect(question()!.querySelector('input')).toBeNull()
  })
})

it('asks for the @handle the agent has, not the one in the field', async () => {
  await show({ archived: true, name: '' })
  await type(field('@handle'), 'theo')
  await click(button('Delete for good'))
  expect(title()).toBe('Delete @lia for good?')
  expect(question()?.textContent).toContain('Type @lia to confirm')
})
