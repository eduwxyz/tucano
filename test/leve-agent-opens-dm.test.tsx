// In Leve a click on a colleague opens the conversation with them, not their page: whoever clicks a
// colleague wants to talk to them. The page is a click away, on their face and name at the top of the
// conversation, and its way back is that conversation.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Settings } from '../src/shared/types'
import type { Panel, State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const navigate = vi.fn()
const openPanel = vi.fn((p: Panel | null) => {
  if (p === null) fake = { ...fake, panel: null }
})
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: (v: unknown) => navigate(v), openPanel: (p: Panel | null) => openPanel(p) }
})
let refuse = false
const call = vi.fn(async (method: string, p?: { agentId?: string }): Promise<unknown> => {
  if (method !== 'openDm') return undefined
  if (refuse) throw new Error('Sem acesso.')
  return `dm-${p?.agentId}`
})
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: { agentId?: string }) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { TeamPage } = await import('../src/renderer/src/components/leve/team/Team')
const { LeveConversation } = await import('../src/renderer/src/components/leve/Chat')
const { Colleague } = await import('../src/renderer/src/components/leve/Colleague')
const { GroupTalk } = await import('../src/renderer/src/components/leve/team/Group')

const agent = (id: string, name: string): Agent => ({ id, name, handle: id, role: 'Atendimento', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }) as Agent
const ana = agent('a1', 'Ana')
const dm: Conversation = { id: 'dm-a1', kind: 'dm', name: 'a1', members: ['a1'] }
const channel: Conversation = { id: 'ch', kind: 'channel', name: 'geral', members: ['a1'] }

let root: Root
beforeEach(() => {
  setLang('pt')
  refuse = false
  navigate.mockClear()
  openPanel.mockClear()
  call.mockClear()
  fake = { ...real.getState(), ready: true, agents: [ana], conversations: [dm, channel], messages: {}, approvals: [], routines: [], memories: [], skills: [], toasts: [], settings: { ...real.getState().settings, viewMode: 'leve' } as Settings }
  root = createRoot(document.getElementById('root')!)
})
afterEach(() => act(() => root.unmount()))

const draw = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(node))
}
const button = (has: string): HTMLButtonElement => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes(has))
  if (!b) throw new Error(`no button with "${has}"`)
  return b as HTMLButtonElement
}
const click = async (b: HTMLButtonElement): Promise<void> => {
  await act(async () => {
    b.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
}

describe('a click on a colleague in Leve', () => {
  it('opens the conversation with them, not their page', async () => {
    await draw(<TeamPage />)
    await click(button('Ana'))
    expect(call).toHaveBeenCalledWith('openDm', { agentId: 'a1' })
    expect(real.getState().view).toEqual({ kind: 'conversation', id: 'dm-a1' })
    expect(navigate).not.toHaveBeenCalledWith({ kind: 'agent', id: 'a1' })
  })

  it("says so when the conversation can't open", async () => {
    refuse = true
    await draw(<TeamPage />)
    await click(button('Ana'))
    expect(real.getState().toasts.at(-1)?.text).toBe('Não consegui abrir a conversa. Sem acesso.')
  })
})

describe('the conversation with a colleague', () => {
  it('opens their page from their face and name, remembering the way back', async () => {
    await draw(<LeveConversation id="dm-a1" />)
    await click(button('Ana'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'a1', from: 'dm-a1' })
  })

  it("a channel's title is no link", async () => {
    await draw(<LeveConversation id="ch" />)
    expect(document.querySelector('.lv-chat__who')).toBeNull()
  })
})

describe("a colleague's page opened from the conversation", () => {
  it('goes back to that conversation', async () => {
    await draw(<Colleague id="a1" from="dm-a1" />)
    await click(button('Conversa'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'dm-a1' })
  })

  it('opened from anywhere else, goes back home as before', async () => {
    await draw(<Colleague id="a1" />)
    expect(() => button('Conversa')).toThrow()
    await click(button('Início'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'home' })
  })
})

describe('a group in Leve', () => {
  it('keeps the thread navigation reopened when switching to another group', async () => {
    const group = (id: string, name: string): Conversation => ({ id, kind: 'channel', name, members: ['a1'], threads: true })
    fake = { ...fake, conversations: [group('g1', 'Time'), group('g2', 'Outro')], view: { kind: 'conversation', id: 'g2' }, panel: null, messages: {} }
    await draw(<GroupTalk key="g2" id="g2" />)
    expect(document.querySelector('.lvt-group-page')).not.toBeNull()
    fake = { ...fake, view: { kind: 'conversation', id: 'g1' }, panel: { kind: 'thread', id: 'x1' }, openThreads: { g1: 'x1' } }
    await draw(<GroupTalk key="g1" id="g1" />)
    expect(openPanel).not.toHaveBeenCalledWith(null)
    expect(fake.panel).toEqual({ kind: 'thread', id: 'x1' })
  })
})
