import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Delegation, Message, Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
// Node 25 has a global localStorage and Node 24 (CI) doesn't: the panels read their width from it.
const stored = new Map<string, string>()
const localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) }
Object.assign(window, { localStorage })
Object.assign(globalThis, {
  window,
  document,
  localStorage,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
})
Object.assign(window, { tucano: {} })
Object.assign(globalThis, {
  ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} },
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id)
})
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const openThread = vi.fn()
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    openThread,
    navigate,
    setTab: vi.fn(),
    voiceStatus: vi.fn(() => new Promise(() => {}))
  }
})

const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { ConversationView } = await import('../src/renderer/src/components/Conversation')

const edu: Person = { id: 'edu', name: 'Eduardo', role: 'owner', about: '' }
const mkAgent = (id: string, name: string, handle: string): Agent => ({
  id,
  name,
  handle,
  role: 'Eng',
  color: 'sky',
  instructions: '',
  modelId: 'sonnet',
  effort: 'low',
  limit: 0,
  used: 0,
  grants: {},
  memory: 'auto',
  computer: false,
  archived: false
})

let root: Root | undefined
beforeEach(async () => {
  setLang('pt')
  openThread.mockClear()
  navigate.mockClear()
  const base = real.getState()
  const settings: Settings = { ...base.settings }
  fake = {
    ...base,
    settings,
    you: edu.id,
    people: [edu],
    agents: [mkAgent('tl', 'Tech Lead', 'techlead'), mkAgent('fl', 'Flash', 'flash'), mkAgent('op', 'Opus', 'opus')],
    conversations: [
      { id: 'c1', kind: 'channel', name: 'eng', members: ['tl', 'fl', 'op'] },
      { id: 'dm-fl', kind: 'dm', name: 'fl', members: ['fl'] },
      { id: 'dm-op', kind: 'dm', name: 'op', members: ['op'] }
    ]
  }
  const el = document.getElementById('root')!
  await act(async () => root?.unmount()) // before its container is emptied
  el.innerHTML = ''
  root = createRoot(el)
})

const render = async (node: ReactNode): Promise<void> => {
  await act(async () => root!.render(node))
}

describe('ping-pong thread response card under a user message', () => {
  it('renders a left-aligned response card with reply preview and compact delegation tags, with no duplicate Ver a resposta', async () => {
    const ask1: Message = { id: 'u1', conversationId: 'c1', author: { kind: 'person', id: 'edu' }, text: 'Vamos fazer nós mesmos', at: 1 }
    const rep1: Message = {
      id: 'r1',
      conversationId: 'c1',
      threadId: 'u1',
      author: { kind: 'agent', id: 'tl' },
      text: '**Beleza**, cancelei o Flash e segui aqui direto com você.',
      at: 2,
      run: { status: 'done', steps: [] }
    }
    const del1: Delegation = {
      id: 'd1',
      from: 'tl',
      to: 'fl',
      conversationId: 'dm-fl',
      rootId: 'fr1',
      originConversationId: 'c1',
      originThreadId: 'u1',
      originMessageId: 'r1',
      requestedBy: 'edu',
      text: 'do it',
      state: 'cancelled',
      createdAt: 1,
      endedAt: 2
    }

    const ask2: Message = { id: 'u2', conversationId: 'c1', author: { kind: 'person', id: 'edu' }, text: 'Manda para o @opus', at: 3 }
    const rep2: Message = {
      id: 'r2',
      conversationId: 'c1',
      threadId: 'u2',
      author: { kind: 'agent', id: 'tl' },
      text: '',
      at: 4,
      run: { status: 'working', steps: [] }
    }
    const del2: Delegation = {
      id: 'd2',
      from: 'tl',
      to: 'op',
      conversationId: 'dm-op',
      rootId: 'or1',
      originConversationId: 'c1',
      originThreadId: 'u2',
      originMessageId: 'r2',
      requestedBy: 'edu',
      text: 'do it',
      state: 'done',
      createdAt: 1000,
      endedAt: 121000
    }

    fake = {
      ...fake,
      panel: { kind: 'thread', id: 'u2' },
      messages: { c1: [ask1, rep1, ask2, rep2] },
      delegations: [del1, del2]
    }

    await render(<ConversationView id="c1" />)

    // Two left-aligned ping-pong cards rendered outside the right-aligned user bubbles
    const cards = [...document.querySelectorAll('.thread-reply')]
    expect(cards).toHaveLength(2)
    expect(document.querySelectorAll('.msg--me .asked-here')).toHaveLength(0)
    expect(document.querySelectorAll('.msg--me .thread-link')).toHaveLength(0)

    // No duplicate "Ver a resposta" links
    expect(document.body.textContent).not.toContain('Ver a resposta')

    // Each card says the work in one line; the requests are one click under it
    const line = (i: number) => cards[i]!.querySelector('.backstage__line') as unknown as { textContent: string; click: () => void }
    expect(cards[0]!.querySelector('.backstage__text')?.textContent).toBe('1 etapa com Flash · parou')
    expect(line(1).textContent).toContain('1 etapa com Opus')
    expect(document.querySelectorAll('.thread-reply__del')).toHaveLength(0)
    await act(async () => (line(0).click(), line(1).click()))

    // Card 1: reply preview (markdown stripped) + muted cancelled Flash tag
    expect(cards[0]!.querySelector('.thread-reply__name')?.textContent).toBe('Tech Lead')
    expect(cards[0]!.querySelector('.thread-reply__preview')?.textContent).toBe('Beleza, cancelei o Flash e segui aqui direto com você.')
    expect(cards[0]!.querySelector('.thread-reply__del.is-muted')?.textContent).toContain('Flash')
    expect(cards[0]!.querySelector('.thread-reply__del.is-muted')?.textContent).toContain('cancelado')

    // Card 2: live status + open thread highlight on card (not full-width pink on .msg--me) + Opus done tag
    expect(cards[1]!.classList.contains('is-open')).toBe(true)
    expect(document.querySelector('.msg--me[data-id="u2"]')?.classList.contains('is-thread-open')).toBe(false)
    expect(cards[1]!.querySelector('.thread-reply__status.is-live')?.textContent).toContain('Respondendo · pensando')
    expect(cards[1]!.querySelector('.thread-reply__del')?.textContent).toContain('Opus')
    expect(cards[1]!.querySelector('.thread-reply__del')?.textContent).toContain('terminou em 2 min')

    // Clicking the main card opens the thread; clicking the delegation tag navigates to what Opus did
    await act(async () => (cards[0]!.querySelector('.thread-reply__main') as unknown as { click: () => void }).click())
    expect(openThread).toHaveBeenCalledWith('u1')

    await act(async () => (cards[1]!.querySelector('.thread-reply__del') as unknown as { click: () => void }).click())
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'dm-op', message: 'or1' })
    expect(openThread).toHaveBeenCalledWith('or1')
  })

  describe('who a stopped step waits on', () => {
    const ask: Message = { id: 'u', conversationId: 'c1', author: { kind: 'person', id: 'edu' }, text: 'Corrige', at: 1 }
    const ref = { id: 'd', to: 'fl', conversationId: 'c1', rootId: 'req', threadId: 'u' }
    const req: Message = { id: 'req', conversationId: 'c1', threadId: 'u', author: { kind: 'agent', id: 'tl' }, text: '@flash, um pedido:\n\nCorrige', at: 2, run: { status: 'done', steps: [], delegation: ref } }
    const stopped: Message = { id: 'q', conversationId: 'c1', threadId: 'u', author: { kind: 'agent', id: 'fl' }, text: 'Posso?', at: 3, run: { status: 'waiting_input', steps: [], handed: 'd', question: 'Posso?', askedTo: 'bia' } }
    const work: Delegation = { ...ref, from: 'tl', originConversationId: 'c1', originThreadId: 'u', originMessageId: 'x', requestedBy: 'bia', text: '', state: 'open', createdAt: 2, asking: 'q' }
    const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
    const line = (): string | null | undefined => document.querySelector('.thread-reply .backstage__text')?.textContent

    it('is me when I am alone here', async () => {
      fake = { ...fake, messages: { c1: [ask, req, stopped] }, delegations: [work] }
      await render(<ConversationView id="c1" />)
      expect(line()).toBe('Flash espera você')
    })
    it('is someone else when the question is for another person of the team', async () => {
      fake = { ...fake, people: [edu, bia], inbox: { approvals: [], questions: [] }, messages: { c1: [ask, req, stopped] }, delegations: [work] }
      await render(<ConversationView id="c1" />)
      expect(line()).toBe('Flash espera outra pessoa')
      // The card still says who was asked.
      expect(document.querySelector('.thread-reply__status')?.textContent).toContain('Bia')
    })
    it('keeps a question of the agent that asked when a step of its did not finish', async () => {
      const failed: Message = { ...stopped, id: 'f', run: { status: 'failed', steps: [], handed: 'd', error: 'x', endedAt: 4 } }
      const asks: Message = { id: 'tq', conversationId: 'c1', threadId: 'u', author: { kind: 'agent', id: 'tl' }, text: 'E agora?', at: 5, run: { status: 'waiting_input', steps: [], question: 'E agora?' } }
      fake = { ...fake, messages: { c1: [ask, req, failed, asks] }, delegations: [{ ...work, state: 'failed', asking: undefined, endedAt: 4 }] }
      await render(<ConversationView id="c1" />)
      expect(line()).toContain('não terminou')
      expect(document.querySelector('.thread-reply__status.is-asking')?.textContent).toContain('Tech Lead')
    })
  })
})
