// Typing @ in the Composer lists everyone who can be called, in one Tab order: members, people in a
// team channel, and agents outside this conversation. A name matches across word spaces, Tab rotates
// the handle in the field, and any other key or a click commits it. Outside agents keep an Open DM
// action on their own row, and the hint says what a mention there does.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (fn: FrameRequestCallback): number => {
    // Run the callback now (the composer uses RAF to place the cursor after a pick), but break a
    // re-entrant loop: gsap's ticker schedules the next RAF from inside the callback.
    if ((globalThis as { __rafIn?: boolean }).__rafIn) return 1
    ;(globalThis as { __rafIn?: boolean }).__rafIn = true
    try { fn(0) } finally { (globalThis as { __rafIn?: boolean }).__rafIn = false }
    return 1
  },
  cancelAnimationFrame: (): void => {}
})
Object.assign(window, { tucano: {} })
Object.assign(document, { oninput: null }) // React listens for typing on the document; linkedom has no oninput.
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
const proto = window.HTMLTextAreaElement.prototype as unknown as { attachEvent?: () => void; detachEvent?: () => void }
proto.attachEvent ??= () => {}
proto.detachEvent ??= () => {}

const { sent, openDm } = vi.hoisted(() => ({ sent: [] as unknown[][], openDm: [] as string[] }))
let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    voiceStatus: vi.fn(() => new Promise(() => {})),
    openDm: (id: string): void => void openDm.push(id),
    sendMessage: (...args: unknown[]): void => void sent.push(args)
  }
})
const { createRoot } = await import('react-dom/client')
const { Composer } = await import('../src/renderer/src/components/Conversation')
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()

const agent = (id: string, name: string, handle = name.toLowerCase()): Agent => ({ id, name, handle, role: '', color: 'sky', instructions: 'x', modelId: 'sonnet', effort: 'low', limit: 2_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }) as Agent
const lia = agent('lia', 'Lia', 'lia')
const maria = agent('maria', 'Maria Silva', 'maria')
const marina = agent('marina', 'Marina Costa', 'marina')
const jose = agent('jose', 'José Álvares', 'jose')
const theo = agent('theo', 'Theo', 'theo')
const me = { id: 'me', name: 'Ana', role: 'owner', about: '' } as Person
const bea = { id: 'bea', name: 'Beatriz Nunes', role: 'member', about: 'People' } as Person

const dm = { id: 'd1', kind: 'dm', name: 'lia', members: ['lia'] } as unknown as Conversation
const channel = { id: 'c1', kind: 'channel', name: 'geral', members: ['lia'] } as unknown as Conversation

let root: Root
const render = async (conversation: Conversation, members: Agent[] = [lia], people: Person[] = [me]): Promise<void> => {
  fake = { ...base, ready: true, people, you: 'me', agents: [lia, maria, marina, jose, theo], conversations: [conversation], messages: {}, settings: {} } as unknown as State
  await act(async () => root.render(<Composer conversationId={conversation.id} members={members} placeholder="" />))
}
const type = async (text: string): Promise<void> => {
  const field = document.querySelector('textarea')!
  Object.assign(field, { setSelectionRange: vi.fn() })
  await act(async () => {
    field.dispatchEvent(new window.Event('focusin', { bubbles: true }))
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
    Object.defineProperty(field, 'selectionStart', { configurable: true, value: text.length })
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const press = async (key: string): Promise<boolean> => {
  const field = document.querySelector('textarea')!
  const e = new window.Event('keydown', { bubbles: true, cancelable: true })
  Object.assign(e, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false })
  let prevented = false
  Object.assign(e, { preventDefault: () => { prevented = true } })
  await act(async () => void field.dispatchEvent(e))
  return prevented
}
const down = async (target: Element): Promise<void> => {
  await act(async () => void target.dispatchEvent(new window.Event('mousedown', { bubbles: true, cancelable: true })))
}
const text = (): string => (document.querySelector('textarea') as { value: string }).value
const menu = (): Element | null => document.querySelector('.mention-menu')
const rows = (): { name: string; handle: string; active: boolean; openDm: boolean }[] =>
  [...document.querySelectorAll('.mention-menu__item')].map((r) => ({
    name: r.querySelector('strong')?.textContent ?? '',
    handle: r.querySelector('.muted')?.textContent ?? '',
    active: r.classList.contains('is-active'),
    openDm: !!r.querySelector('button.link')
  }))
const activeName = (): string => rows().find((r) => r.active)?.name ?? ''
const header = (): string | undefined => document.querySelector('.mention-menu__hint')?.textContent?.trim()

beforeEach(() => {
  sent.length = 0
  openDm.length = 0
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  setLang('pt')
})

describe('the @ menu in a DM', () => {
  it('lists outside agents as pickable rows, each with its own Open DM', async () => {
    await render(dm)
    await type('@mar')
    expect(rows()).toEqual([
      { name: 'Maria Silva', handle: '@maria', active: true, openDm: true },
      { name: 'Marina Costa', handle: '@marina', active: false, openDm: true }
    ])
    expect(document.querySelector('.mention-menu__outsider')).not.toBeNull()
  })

  it('opens the DM of the row whose action was clicked, without picking the row', async () => {
    await render(dm)
    await type('@mar')
    const action = document.querySelectorAll('.mention-menu__item button.link')[1]!
    const pressOnly = new window.Event('mousedown', { bubbles: true, cancelable: true })
    await act(async () => void action.dispatchEvent(pressOnly))
    expect(pressOnly.defaultPrevented).toBe(true)
    expect(text()).toBe('@mar')
    await act(async () => void action.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true })))
    expect(openDm).toEqual(['marina'])
  })

  it('picks the row pressed with the mouse', async () => {
    await render(dm)
    await type('@mar')
    await down(document.querySelectorAll('.mention-menu__item')[0]!)
    expect(text()).toBe('@maria ')
    expect(menu()).toBeNull()
  })

  it('matches the start of a name across its word spaces', async () => {
    await render(dm)
    await type('@mar sil')
    expect(rows().map((r) => r.name)).toEqual(['Maria Silva'])
    expect(await press('Tab')).toBe(true)
    expect(text()).toBe('@maria ')
  })

  it('leaves prose after a completed handle alone', async () => {
    await render(dm)
    await type('@mar hello')
    expect(rows().map((r) => r.name)).toEqual(['Maria Silva', 'Marina Costa'])
    await press('Tab')
    expect(text()).toBe('@maria hello')
  })

  it('folds accents while matching', async () => {
    await render(dm)
    await type('@jose alv')
    expect(rows().map((r) => r.name)).toEqual(['José Álvares'])
  })

  it('inserts the highlighted handle on Tab, then rotates with the highlight', async () => {
    await render(dm)
    await type('@mar')
    const caret = vi.mocked((document.querySelector('textarea') as unknown as { setSelectionRange: ReturnType<typeof vi.fn> }).setSelectionRange)
    expect(await press('Tab')).toBe(true)
    expect(text()).toBe('@maria ')
    expect(caret).toHaveBeenLastCalledWith(7, 7) // after the space, ready for the next word
    expect(menu()).not.toBeNull()
    expect(activeName()).toBe('Maria Silva')
    await press('Tab')
    expect(text()).toBe('@marina ')
    expect(caret).toHaveBeenLastCalledWith(8, 8)
    expect(activeName()).toBe('Marina Costa')
    await press('Tab')
    expect(text()).toBe('@maria ')
    expect(activeName()).toBe('Maria Silva')
  })

  it('moves the highlight with the arrows without changing the field', async () => {
    await render(dm)
    await type('@mar')
    expect(await press('ArrowDown')).toBe(true)
    expect(activeName()).toBe('Marina Costa')
    expect(text()).toBe('@mar')
    await press('Tab')
    expect(text()).toBe('@marina ')
  })

  it('commits on another key without sending, and does not reopen on the following prose', async () => {
    await render(dm)
    await type('@mar')
    await press('Tab')
    await press('Tab')
    expect(await press('x')).toBe(false)
    expect(text()).toBe('@marina ')
    expect(menu()).toBeNull()
    await type('@marina x')
    expect(menu()).toBeNull()
    expect(sent).toHaveLength(0)
  })

  it('commits on Enter without sending', async () => {
    await render(dm)
    await type('@mar')
    await press('Tab')
    await press('Tab')
    expect(await press('Enter')).toBe(true)
    expect(text()).toBe('@marina ')
    expect(menu()).toBeNull()
    expect(sent).toHaveLength(0)
  })

  it('commits on a click outside the menu', async () => {
    await render(dm)
    await type('@mar')
    await press('Tab')
    await down(document.body)
    expect(text()).toBe('@maria ')
    expect(menu()).toBeNull()
  })

  it('keeps the handle and closes the menu on Escape', async () => {
    await render(dm)
    await type('@mar')
    await press('Tab')
    expect(await press('Escape')).toBe(false)
    expect(text()).toBe('@maria ')
    expect(menu()).toBeNull()
    expect(sent).toHaveLength(0)
  })

  it('does not list people in a DM', async () => {
    await render(dm, [lia], [me, bea])
    await type('@bea')
    expect(rows().map((r) => r.name)).toEqual([])
  })

  it('says in English that a mention opens a room with the outside agent', async () => {
    setLang('en')
    await render(dm)
    await type('@mar')
    expect(header()).toBe('Only Lia replies here; mentioning an outside agent opens a room with them.')
  })

  it('says in Portuguese that a mention opens a room with the outside agent', async () => {
    await render(dm)
    await type('@mar')
    expect(header()).toBe('Só Lia responde aqui; mencionar um agente de fora abre uma sala com ele.')
  })
})

describe('the @ menu in a team channel', () => {
  it('lists people too, and keeps the outside agent pickable with its Open DM action', async () => {
    await render(channel, [lia], [me, bea])
    await type('@bea')
    expect(rows().map((r) => r.name)).toEqual(['Beatriz Nunes'])
    await type('@mar')
    expect(rows().map((r) => r.name)).toEqual(['Maria Silva', 'Marina Costa'])
    expect(rows().every((r) => r.openDm)).toBe(true)
  })

  it('says in English that mentioning an outside agent invites them', async () => {
    setLang('en')
    await render(channel)
    await type('@mar')
    expect(header()).toBe('Mentioning an outside agent invites them here')
  })

  it('says in Portuguese that mentioning an outside agent invites them', async () => {
    await render(channel)
    await type('@mar')
    expect(header()).toBe('Mencionar um agente de fora convida ele para o canal')
  })
})
