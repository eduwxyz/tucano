// The bell: what waits on the person over what the agents did, by day; a dot that says there is something to
// look at, and rows that go to the message they are about.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Approval, Artifact, Conversation, Message, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const kept = new Map<string, string>()
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
})
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: vi.fn(), openPanel: vi.fn(), openThread: vi.fn(), saveArtifact: vi.fn() }
})
const { getState, navigate, openPanel, openThread, saveArtifact } = await import('../src/renderer/src/store')
const { scopeSession, readSession } = await import('../src/renderer/src/session')
const { createRoot } = await import('react-dom/client')
const { hasNews, newsRows, NoticesButton, waitingRows } = await import('../src/renderer/src/components/Notices')

const NOW = new Date(2026, 11, 24, 15, 0).getTime()
const H = 3_600_000
const person = (id: string, role: Person['role']): Person => ({ id, name: id, role, about: '' })
const agent = (id: string, name: string): Agent => ({ id, name, handle: id, role: '', color: 'sky' }) as Agent
const room = (id: string, p: Partial<Conversation> = {}): Conversation => ({ id, kind: 'channel', name: id, members: [], ...p }) as Conversation
const reply = (id: string, conversationId: string, by: string, at: number, p: Partial<Message> = {}, status = 'done'): Message => ({ id, conversationId, author: { kind: 'agent', id: by }, text: `**${id}** pronto`, at, run: { status, steps: [], endedAt: status === 'working' ? undefined : at }, ...p }) as Message
const approval = (id: string, at: number): Approval => ({ id, agentId: 'nina', conversationId: 'checkout', messageId: 'pede', connectorName: 'Gmail', tool: 'send_email', why: `Motivo ${id}.`, state: 'pending', createdAt: at }) as Approval

const state = (p: Partial<State> = {}): State => ({
  ...getState(),
  ready: true,
  people: [person('ana', 'owner')],
  you: 'ana',
  agents: [agent('nina', 'Nina'), agent('caio', 'Caio')],
  conversations: [room('checkout', { unread: 1 }), room('nina-dm', { kind: 'dm', name: 'nina' }), room('velho', { archived: true })],
  messages: {
    checkout: [
      { id: 'eu', conversationId: 'checkout', author: { kind: 'person', id: 'ana' }, text: 'oi', at: NOW - 5 * H } as Message,
      reply('ontem', 'checkout', 'caio', NOW - 26 * H),
      reply('pede', 'checkout', 'nina', NOW - 2 * H, {}, 'waiting_approval'),
      reply('aviso', 'checkout', 'caio', NOW - H, { threadId: 'raiz' })
    ],
    'nina-dm': [reply('erro', 'nina-dm', 'nina', NOW - 3 * H, {}, 'failed'), reply('agora', 'nina-dm', 'nina', NOW - 4 * H, {}, 'working')],
    velho: [reply('sumiu', 'velho', 'nina', NOW - H)]
  },
  artifacts: [{ id: 'f1', agentId: 'caio', conversationId: 'checkout', messageId: 'aviso', name: 'aviso.md', title: '', createdAt: NOW - H } as Artifact],
  inbox: { approvals: [], questions: [] },
  ...p
})

let root: Root
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 5)))
const click = async (el: Element | null | undefined): Promise<void> => {
  await act(async () => void el!.dispatchEvent(new window.Event('click', { bubbles: true })))
  await settle()
}
const bell = (): Element => document.querySelector('.desk-bell')!
const draw = async (s: State): Promise<void> => {
  fake = s
  await act(async () => root.render(<NoticesButton key={Math.random()} />))
}

beforeEach(() => {
  setLang('pt')
  kept.clear()
  scopeSession('loja', 'ana')
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('what the agents did', () => {
  it('has what is under way first, then the newest, without what waits or is set aside', () => {
    const { rows, more } = newsRows(state(), 0, 30)
    expect(rows.map((r) => [r.key, r.what])).toEqual([
      ['agora', 'está trabalhando'],
      ['aviso', 'entregou um arquivo em #checkout'],
      ['erro', 'não conseguiu terminar'],
      ['ontem', 'respondeu em #checkout']
    ])
    expect(rows[1]!.text).toBe('aviso pronto')
    expect(more).toBe(false)
    expect(newsRows(state(), 0, 2)).toMatchObject({ rows: [{ key: 'agora' }, { key: 'aviso' }], more: true })
  })

  it('says an agent wrote first, to whom it wrote', () => {
    const wrote = (by: string): string => {
      const m = reply('prazo', 'nina-dm', 'nina', NOW)
      return newsRows(state({ messages: { 'nina-dm': [{ ...m, run: { ...m.run!, by, reach: { sources: [] } } }] } }), 0, 30).rows[0]!.what
    }
    expect(wrote('ana')).toBe('escreveu para você')
    expect(wrote('bia')).toBe('respondeu')
  })

  it('is new only after the last look, and only where something is unread', () => {
    expect(newsRows(state(), NOW - 2 * H, 30).rows.filter((r) => r.fresh).map((r) => r.key)).toEqual(['aviso'])
    expect(hasNews(state(), NOW - 2 * H)).toBe(true)
    expect(hasNews(state(), NOW)).toBe(false)
    expect(hasNews(state({ conversations: [room('checkout'), room('nina-dm', { kind: 'dm', name: 'nina' })] }), 0)).toBe(false)
  })
})

describe('the bell', () => {
  it('shows a dot for what waits or is new, and none otherwise', async () => {
    await draw(state())
    expect(bell().querySelector('i')).toBeNull() // never opened: what came before now is no news
    kept.set(JSON.stringify(['loja', 'ana']) + 'notices', String(NOW - 2 * H))
    await draw(state())
    expect(bell().querySelector('i')).not.toBeNull()
    await draw(state({ conversations: [room('checkout')], inbox: { approvals: [approval('a1', NOW)], questions: [] } }))
    expect(bell().querySelector('i')).not.toBeNull()
    expect(bell().getAttribute('aria-label')).toBe('Notificações, 1 esperando você')
  })

  it('lists three of what waits, the rest at a press, and goes to the message', async () => {
    const approvals = [1, 2, 3, 4].map((n) => approval(`a${n}`, NOW - n * H))
    await draw(state({ inbox: { approvals, questions: [] } }))
    await click(bell())
    const waits = document.querySelector('.notices__waits')!
    expect([...waits.querySelectorAll('.notice__say')].map((e) => e.textContent)).toEqual(['Motivo a1 (Gmail)', 'Motivo a2 (Gmail)', 'Motivo a3 (Gmail)'])
    expect(waits.querySelector('.notice__title')!.textContent).toBe('Nina espera a sua aprovação')
    await click(waits.querySelector('.notice button'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'conversation', id: 'checkout', message: 'pede' })
    expect(document.querySelector('.notices')).toBeNull()
    await click(bell())
    expect(document.querySelector('.notices__all')!.textContent).toBe('Ver mais 1')
    await click(document.querySelector('.notices__all'))
    expect(document.querySelectorAll('.notices__waits .notice')).toHaveLength(4)
    expect(document.querySelector('.notices__all')).toBeNull()
  })

  it("sends what waits in a conversation that isn't the person's to the page that decides it", () => {
    waitingRows(state({ inbox: { approvals: [{ ...approval('a1', NOW), conversationId: 'de-outro' }], questions: [] } }))[0]!.open()
    expect(navigate).toHaveBeenCalledWith({ kind: 'approvals' })
  })

  it('goes by day, opens the message in its thread, and has the file to open and save', async () => {
    await draw(state())
    await click(bell())
    expect([...document.querySelectorAll('.notices__list h3')].map((e) => e.textContent)).toEqual(['Hoje', 'Ontem'])
    const row = document.querySelector('.notice__file')!.parentElement!
    await click(row.querySelector('.notice__save'))
    expect(saveArtifact).toHaveBeenCalled()
    await click(row.querySelector('button'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'conversation', id: 'checkout', message: 'raiz' })
    expect(openThread).toHaveBeenCalledWith('raiz', 'aviso')
    await click(bell())
    await click(document.querySelector('.notice__file button'))
    expect(openPanel).toHaveBeenCalledWith({ kind: 'artifact', id: 'f1' })
  })

  it('remembers when it was closed, and keeps the report to who can read it', async () => {
    await draw(state())
    await click(bell())
    expect(document.querySelector('.notices footer')!.textContent).toContain('Boletim')
    await click(document.querySelector('.notices header button'))
    expect(readSession('notices')).toBe(String(NOW))
    await draw(state({ people: [person('ana', 'member'), person('bia', 'owner')] }))
    await click(bell())
    expect(document.querySelector('.notices footer')).toBeNull()
  })
})
