// Lists where one person is picked (who looks after the channel next, who covers for me), with people
// leaving and coming in while they are open: whoever shows as picked is always who is sent.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import { createRoot as rootOf, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { L, setLang } from '../src/shared/lang'
import type { Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const storage = { getItem: () => null, setItem() {}, removeItem() {} }
Object.assign(window, { tucano: {}, innerWidth: 1200, innerHeight: 800 })
Object.assign(document, { oninput: null })
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, localStorage: storage, sessionStorage: storage, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
vi.mock('../src/renderer/src/components/Conversation', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/components/Conversation')>()),
  MessageList: () => null,
  Composer: () => null
}))
vi.mock('../src/renderer/src/rpc', async (original) => ({ ...(await original<typeof import('../src/renderer/src/rpc')>()), call: () => new Promise(() => {}) })) // no core here

let fake: State
const sent = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}))
vi.mock('../src/renderer/src/store', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/store')>()),
  useStore: <T,>(select: (s: State) => T): T => select(fake),
  getState: () => fake,
  navigate: vi.fn(),
  markRead: vi.fn(),
  openPanel: vi.fn(),
  leaveChannel: (id: string, to?: string) => sent('leave', id, to),
  passChannel: (id: string, to: string) => sent('pass', id, to),
  setDelegation: (to: string | null) => sent('cover', to)
}))
const { getState: base } = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { GroupTalk } = await import('../src/renderer/src/components/leve/team/Group')
const { PeoplePane } = await import('../src/renderer/src/components/People')

const names: Record<string, string> = { ana: 'Ana', bruno: 'Bruno', carla: 'Carla', davi: 'Davi' }
const here = (ids: string[]): void => {
  const sales = { id: 'sales', kind: 'channel', name: 'sales', members: [], createdBy: 'ana', keptAt: 1, people: ids.map((id) => ({ id, since: 1 })) } as unknown as Conversation
  fake = { ...base(), ready: true, you: 'ana', people: ids.map((id) => ({ id, name: names[id], about: '', role: id === 'ana' ? 'owner' : 'member' }) as Person), conversations: [sales], dialog: { kind: 'channel-people', id: 'sales' } } as State
}

const settle = (work: () => void): Promise<void> => act(async () => (work(), await new Promise<void>((r) => setTimeout(r, 0))))
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll('button')]
const click = async (text: string): Promise<void> => {
  const button = buttons().filter((b) => b.textContent?.includes(text)).at(-1)
  if (!button) throw new Error(`no button "${text}"`)
  expect(button.hasAttribute('disabled')).toBe(false)
  await settle(() => void button.dispatchEvent(new window.Event('click', { bubbles: true })))
}

interface Place {
  name: string
  page: () => ReactNode
  open?: () => Promise<void>
  sends: () => Promise<void>
  call: (to: string) => unknown[]
  list: 'select' | 'choices'
}
const go = (): Promise<void> => settle(() => void document.querySelector('.lv-sheet__actions .lv-btn--go')!.dispatchEvent(new window.Event('click', { bubbles: true }))) // "Pass it to Bruno (and leave)"
const places: Place[] = [
  { name: "the channel's window", page: () => <Dialogs />, sends: () => click(L('ui.dialogs.leaveTheChannel')), call: (to) => ['leave', 'sales', to], list: 'select' },
  { name: 'Leve, leaving a group', page: () => <GroupTalk id="sales" />, open: async () => (await click(L('ui.leve.team.group.groupSettings')), await click(L('ui.leve.team.group.leaveTheGroup'))), sends: go, call: (to) => ['leave', 'sales', to], list: 'choices' },
  { name: 'Leve, passing a group on', page: () => <GroupTalk id="sales" />, open: () => click(L('ui.leve.team.group.passItToSomeoneElse')), sends: go, call: (to) => ['pass', 'sales', to], list: 'choices' },
  { name: 'who covers for me', page: () => <PeoplePane />, sends: () => click(L('ui.people.set')), call: (to) => ['cover', to], list: 'select' }
]

describe.each(places)('$name', ({ page, open, sends, call, list }) => {
  let root: Root
  const show = (...ids: string[]): Promise<void> => settle(() => (here(ids), root.render(page())))
  const select = (): HTMLSelectElement => document.querySelector<HTMLSelectElement>('.cover-row select, .modal select')!
  // Who a person sees as picked.
  const shown = (): string | undefined =>
    list === 'choices'
      ? document.querySelector('[role="radio"][aria-checked="true"] strong')?.textContent
      : ([...select().querySelectorAll('option')].find((o) => o.hasAttribute('selected')) ?? select().querySelector('option'))?.textContent
  const pick = async (id: string): Promise<void> => {
    if (list === 'choices') return click(names[id]!)
    await settle(() => {
      const props = Object.entries(select()).find(([key]) => key.startsWith('__reactProps'))![1] as unknown as { onChange: (e: unknown) => void }
      props.onChange({ target: { value: id } })
    })
  }

  beforeEach(async () => {
    setLang('en')
    sent.mockClear()
    root = rootOf(document.getElementById('root')!)
    await show('ana', 'bruno', 'carla', 'davi')
    await open?.()
  })
  afterEach(async () => {
    await act(async () => root.unmount())
  })

  it('sends the next person when the one it came with leaves', async () => {
    expect(shown()).toBe('Bruno')
    await show('ana', 'carla', 'davi')
    expect(shown()).toBe('Carla')
    await sends()
    expect(sent.mock.calls).toEqual([call('carla')])
  })

  it('sends the first person when the one picked by hand leaves', async () => {
    await pick('davi')
    expect(shown()).toBe('Davi')
    await show('ana', 'bruno', 'carla')
    expect(shown()).toBe('Bruno')
    await sends()
    expect(sent.mock.calls).toEqual([call('bruno')])
  })

  it('keeps the one picked by hand while others leave and come in', async () => {
    await pick('carla')
    await show('ana', 'carla')
    await show('ana', 'davi', 'carla')
    expect(shown()).toBe('Carla')
    await sends()
    expect(sent.mock.calls).toEqual([call('carla')])
  })
})

it('lets me pick who covers for me when the first person comes in with the page open', async () => {
  setLang('en')
  sent.mockClear()
  const root = rootOf(document.getElementById('root')!)
  const show = (...ids: string[]): Promise<void> => settle(() => (here(ids), root.render(<PeoplePane />)))
  await show('ana')
  await show('ana', 'bruno')
  await click(L('ui.people.set'))
  expect(sent.mock.calls).toEqual([['cover', 'bruno']])
  await act(async () => root.unmount())
})
