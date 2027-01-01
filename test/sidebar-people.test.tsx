// The people of a team, without a list of them in the sidebar: a colleague is among the channels only while
// something is new or our conversation is open, the search finds everyone, and a channel's column says who is in it.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, Message, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div><div id="dialogs"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {}, innerWidth: 1360, innerHeight: 860 })
// The menu keeps itself on screen with its size: linkedom draws nothing.
Object.assign(window.HTMLElement.prototype, { getBoundingClientRect: () => ({ width: 230, height: 120, left: 0, top: 0, right: 230, bottom: 120 }) })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    navigate: vi.fn(),
    openPair: vi.fn(async () => {}),
    openDialog: vi.fn(),
    updateSettings: vi.fn()
  }
})
const store = await import('../src/renderer/src/store')
const dialogs = await import('../src/renderer/src/components/Dialogs')
const { createRoot } = await import('react-dom/client')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
const { WhoColumn, useWho } = await import('../src/renderer/src/components/Who')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: 'cuida do comercial' }
const caio: Person = { id: 'caio', name: 'Caio', role: 'admin', about: '' }
const pair = (other: string, p: Partial<Conversation> = {}): Conversation => ({ id: `p-${other}`, kind: 'channel', name: '', members: [], pair: true, people: [{ id: 'ana' }, { id: other }], ...p }) as Conversation
const channel = { id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] } as unknown as Conversation

let root: Root
let over: Root
const render = async (s: Partial<State>, web = true): Promise<void> => {
  ;(window as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__ = web
  const base = store.getState()
  fake = { ...base, ready: true, people: [ana, bia, caio], you: 'ana', conversations: [], agents: [], ...s, settings: { ...base.settings, sidebarParts: undefined, ...s.settings } } as State
  await act(async () => root.render(<Sidebar />))
  await act(async () => over.render(<dialogs.Dialogs />))
}
const section = (): Element | undefined => [...document.querySelectorAll('.section')].find((x) => x.querySelector('.section__head')?.textContent?.includes('Canais'))
const rows = (): string[] => [...section()!.querySelectorAll('.nav-item')].map((r) => r.querySelector('.nav-item__label')?.textContent ?? '')
const rowOf = (text: string): Element => [...section()!.querySelectorAll('.nav-item')].find((r) => r.textContent?.includes(text))!
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))

beforeEach(() => {
  root = createRoot(document.getElementById('root')!)
  over = createRoot(document.getElementById('dialogs')!)
})
afterEach(async () => {
  await act(async () => (root.unmount(), over.unmount()))
  vi.clearAllMocks()
})

describe('the people, with the sidebar listing none', () => {
  it('has no list of them: a colleague is among the channels while there is something new, or while our conversation is open', async () => {
    await render({ conversations: [channel, pair('bia'), pair('caio', { unread: 2 })] })
    expect(document.querySelector('.sidebar')!.textContent).not.toContain('Pessoas')
    expect(rows()).toEqual(['geral', 'Caio'])
    expect(rowOf('Caio').querySelector('.badge')!.textContent).toBe('2')
    await click(rowOf('Caio'))
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'p-caio' })
    await render({ conversations: [channel, pair('bia'), pair('caio')], view: { kind: 'conversation', id: 'p-bia' } })
    expect(rows()).toEqual(['geral', 'Bia'])
    expect(rowOf('Bia').className).toContain('is-active')
  })

  it('folded, the channels still count what a colleague wrote', async () => {
    await render({ conversations: [channel, pair('caio', { unread: 2 })], settings: { folded: ['section:channels'] } as never })
    expect(section()!.querySelector('.section__head .badge')?.textContent).toBe('2')
  })

  it('"Convidar pessoas" is always in sight at the foot, for whoever may invite: not a member, not off a server', async () => {
    const invite = (): Element | null => document.querySelector('.sidebar__foot .sidebar__tool--invite')
    await render({ people: [ana] })
    expect(invite()!.textContent).toBe('Convidar pessoas')
    await click(invite()!)
    expect(store.openDialog).toHaveBeenCalledWith({ kind: 'invite' })
    await render({ you: 'bia' })
    expect(invite()).toBeNull()
    await render({}, false)
    expect(invite()).toBeNull()
  })
})

describe('who is in a channel (its column)', () => {
  const lia = { id: 'a1', name: 'Lia', handle: 'lia', role: 'Engenharia', color: 'sky', archived: false, owner: 'ana' } as State['agents'][number]
  const show = async (conv: Conversation, s: Partial<State> = {}, web = true): Promise<Element> => {
    await render({ conversations: [conv], agents: [lia], ...s }, web)
    await act(async () => root.render(<WhoColumn conv={conv} agents={[lia]} onClose={closed} />))
    return document.querySelector('.in-room')!
  }
  const closed = vi.fn()
  const heads = (el: Element): string[] => [...el.querySelectorAll('h2')].map((h) => h.textContent!)
  const names = (el: Element): string[] => [...el.querySelectorAll('.in-room__row')].map((r) => [...r.querySelectorAll('.in-room__name, .in-room__role')].map((x) => x.textContent).join(' '))

  it('lists the agents, then the people, me first; a person opens our conversation', async () => {
    const el = await show(channel)
    expect(heads(el)).toEqual(['Agentes 1', 'Pessoas 3'])
    expect(names(el)).toEqual(['Lia Engenharia', 'Adicionar ao canal', 'Ana você', 'Bia', 'Caio'])
    await click([...el.querySelectorAll('.in-room__row')].find((r) => r.querySelector('.in-room__name')!.textContent === 'Caio')!)
    expect(store.openPair).toHaveBeenCalledWith('caio')
    await click(el.querySelector('.in-room__add')!)
    expect(store.openDialog).toHaveBeenCalledWith({ kind: 'members', id: 'geral' })
  })

  it('counts only who reads it: the people of a closed channel, and in an open one not who was kept to others', async () => {
    expect(names(await show({ ...channel, people: [{ id: 'ana' }, { id: 'bia' }] } as Conversation)).slice(-2)).toEqual(['Ana você', 'Bia'])
    const kept: Person = { ...bia, access: { mode: 'picked', sectors: [], agents: [], channels: ['other'] } }
    expect(heads(await show(channel, { people: [ana, kept, caio] }))).toEqual(['Agentes 1', 'Pessoas 2'])
  })

  it('starts open in a team, closed alone and where there is no room; the icon opens and closes it, and a thread takes its place', async () => {
    let who!: ReturnType<typeof useWho>
    const Probe = (): null => ((who = useWho(true)), null)
    const at = async (s: Partial<State>, width = 1360): Promise<boolean> => {
      Object.assign(window, { innerWidth: width })
      await render(s, false)
      await act(async () => root.render(<Probe key={Math.random()} />))
      return who.open
    }
    expect(await at({ people: [ana] })).toBe(false)
    expect(await at({}, 900)).toBe(false)
    expect(await at({ panel: { kind: 'thread', id: 't' } as State['panel'] })).toBe(false)
    expect(await at({})).toBe(true)
    await act(async () => who.toggle())
    expect(who.open).toBe(false)
    Object.assign(window, { innerWidth: 1360 })
  })

  it('says nothing of people to who is alone', async () => {
    expect(heads(await show(channel, { people: [ana] }, false))).toEqual(['Agentes 1'])
  })

  it('shows the agent working in the channel with its busy face and three dots; idle, neither', async () => {
    const reply = (conversationId: string): Message => ({ id: 'm1', conversationId, author: { kind: 'agent', id: 'a1' }, text: '', at: 0, run: { status: 'working', steps: [] } })
    const atWork = await show(channel, { messages: { geral: [reply('geral')] } })
    expect(atWork.querySelector('.in-room__row .avatar')!.className).toContain('is-busy')
    expect(atWork.querySelectorAll('.in-room__row .working-dots i')).toHaveLength(3)
    const idle = await show(channel, { messages: {} })
    expect(idle.querySelector('.in-room__row .avatar')!.className).not.toContain('is-busy')
    expect(idle.querySelector('.in-room__row .working-dots')).toBeNull()
    const elsewhere = await show(channel, { messages: { outro: [reply('outro')] } })
    expect(elsewhere.querySelector('.in-room__row .working-dots')).toBeNull()
  })
})

describe('the search (Cmd+K), in a team', () => {
  const type = (q: string): Promise<void> =>
    act(async () => {
      const el = document.querySelector('.search input') as unknown as HTMLInputElement
      const props = (el as unknown as Record<string, { onChange: (e: unknown) => void }>)[Object.keys(el).find((k) => k.startsWith('__reactProps'))!]!
      props.onChange({ target: { value: q } })
    })
  const hits = (): string[] => [...document.querySelectorAll('.search__hit')].map((h) => h.querySelector('.grow')?.textContent ?? '')

  it('finds a person by name, with or without a conversation, and opens it; never me', async () => {
    await render({ dialog: { kind: 'search' }, conversations: [pair('bia')] })
    await type('cai')
    expect(hits()[0]).toBe('Caio')
    await click(document.querySelector('.search__hit')!)
    expect(store.openPair).toHaveBeenCalledWith('caio')
    await type('ana')
    expect(hits()).not.toContain('Ana')
  })

  it('finds a person by what they do', async () => {
    await render({ dialog: { kind: 'search' } })
    await type('comercial')
    expect(hits()).toContain('Bia')
  })

  it('still finds what was said with someone no longer here', async () => {
    await render({ dialog: { kind: 'search' }, people: [ana, caio], former: [{ id: 'bia', name: 'Bia' }] as never, conversations: [pair('bia')] })
    await type('bia')
    await click(document.querySelector('.search__hit')!)
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'p-bia' })
  })

  it('lists no one for who is alone here', async () => {
    await render({ dialog: { kind: 'search' }, people: [ana] }, false)
    await type('bia')
    expect(hits()).not.toContain('Bia')
  })
})
