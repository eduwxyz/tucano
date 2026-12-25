// The app opens on a first part, and someone goes somewhere before the rest is here: the screen says it's loading, asks
// for its own part first, and never says there is nothing. Once it's here, it is as it always was.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import type { OpeningPart, Params, Snapshot } from '../src/shared/rpc'
import type { Agent, Approval, Conversation, Message, Person, Settings } from '../src/shared/types'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), requestAnimationFrame: () => 0, cancelAnimationFrame() {} })
let coreEnds: () => void
vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} }) // when a thread was last seen
Object.assign(window, { tucano: { onNavigate() {}, onCoreDown: (down: () => void) => void (coreEnds = down), viewing() {} } })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const lia = { id: 'lia', name: 'Lia', handle: 'lia', role: 'Researcher', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false } as Agent
const channel = (id: string): Conversation => ({ id, kind: 'channel', name: id, members: ['lia'] })
const said = (id: string, conversationId: string, at: number, extra: Partial<Message> = {}): Message => ({ id, conversationId, author: { kind: 'person', id: 'ana' }, text: `these are the words of ${id}`, at, ...extra })
const done = (id: string, conversationId: string, at: number): Message => said(id, conversationId, at, { author: { kind: 'agent', id: 'lia' }, run: { status: 'done', depth: 1, startedAt: at, endedAt: at, steps: [] } as unknown as Message['run'] })
const decided = { id: 'ap', hash: 'h', agentId: 'lia', conversationId: 'sales', messageId: 's2', connectorId: 'k', connectorName: 'Gmail', tool: 'send_email', args: {}, why: 'To answer them', highRisk: false, state: 'approved', createdAt: 5, decidedAt: 6, expiresAt: 9 } as Approval

const first = { settings: { language: 'en', workspaceName: 'Ana', engines: {}, onboarding: { done: true } } as unknown as Settings, agents: [lia], conversations: [channel('general'), channel('news'), channel('sales'), channel('empty')], messages: [said('g1', 'general', 1)], since: {}, rest: { asOf: 9, opened: 'general' }, connectors: [], approvals: [], memories: [], artifacts: [], miniApps: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac', packaged: false, isolatedComputers: true, people: [ana], you: 'ana', inbox: { approvals: [], questions: [] } } as unknown as Snapshot
let opening = first // what the core answers
let inOnePiece: Snapshot
let opensWith: Params<'snapshot'>[] = [] // how it was asked for
let others: string[] & { answer: Record<string, () => Promise<unknown>> } // anything else the window asked it, and what it hears back
const rest: Record<string, Message[]> = { news: [said('n1', 'news', 2)], sales: [said('s1', 'sales', 3), done('s2', 'sales', 4)], empty: [] }

type Ask = NonNullable<Params<'openingPart'>>
let asked: { ask: Ask; answer: (p: OpeningPart) => void; fail: () => void; lose: () => void }[]
vi.mock('../src/renderer/src/rpc', () => ({
  connect: async () => {},
  disconnect: () => {},
  call: (method: string, params: unknown) =>
    method === 'snapshot' ? (opensWith.push(params as Params<'snapshot'>), Promise.resolve((params as Params<'snapshot'>).first ? opening : inOnePiece)) : method === 'openingPart' ? new Promise((answer, fail) => asked.push({ ask: params as Ask, answer: answer as (p: OpeningPart) => void, fail: () => fail(new Error('it broke')), lose: () => fail(Object.assign(new Error('no network'), { lost: true })) })) : (others.push(method), others.answer[method]?.() ?? new Promise(() => {}))
}))
// As the core answers: everything asked for.
const answer = ({ conversationIds = [], list }: Ask): OpeningPart => ({ messages: conversationIds.flatMap((id) => rest[id] ?? []), since: {}, approvals: list === 'approvals' ? [decided] : [], done: conversationIds })

const store = await import('../src/renderer/src/store')
const { engines } = store.getState().settings
const { createRoot } = await import('react-dom/client')
const { ConversationView } = await import('../src/renderer/src/components/Conversation')
const { ApprovalsPage } = await import('../src/renderer/src/components/Pages')
const { NoticesButton } = await import('../src/renderer/src/components/Notices')
const { AgentCardLayer, openAgentCard } = await import('../src/renderer/src/components/AgentCard')
const { Onboarding } = await import('../src/renderer/src/components/Onboarding')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
const { WhenAllHere } = await import('../src/renderer/src/components/OnTheWay')

let root: Root | undefined
const settled = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 5))))
const text = (): string => document.body.textContent!.replace(/\s+/g, ' ')
async function show(node: ReactNode): Promise<string> {
  root = createRoot(document.getElementById('root')!)
  await act(async () => root!.render(node))
  return text()
}
const everything = async (): Promise<void> => {
  while (asked.length) {
    const { ask, answer: say } = asked.shift()!
    say(answer(ask))
    await settled()
  }
}
beforeEach(async () => {
  setLang('en')
  if (root) await act(async () => root!.unmount())
  root = undefined
  document.body.innerHTML = '<div id="root"></div>'
  asked = []
  others = Object.assign([], { answer: {} })
  opensWith = []
  opening = first
  await store.start()
})

it('a conversation says it is loading, comes before the others, and then shows what was said', async () => {
  expect(asked[0]!.ask.conversationIds).toEqual(['news', 'sales', 'empty'])
  store.navigate({ kind: 'conversation', id: 'sales' })
  expect(await show(<ConversationView id="sales" />)).toContain('Loading…')
  expect(text()).not.toContain('Nothing here yet')
  expect(asked.at(-1)!.ask.conversationIds).toEqual(['sales'])
  await act(async () => asked.pop()!.answer(answer({ asOf: 9, conversationIds: ['sales'] })))
  expect(text()).toContain('the words of s1')
  expect(text()).not.toContain('Loading…')
  await everything()
  expect(store.getState().coming).toBeNull()
})

it('one where nothing was said says so only once that is known', async () => {
  store.navigate({ kind: 'conversation', id: 'empty' })
  expect(await show(<ConversationView id="empty" />)).not.toContain('Nothing here yet')
  await everything()
  expect(text()).toContain('Nothing here yet')
})

it('the approvals ask for what was decided at once, and say it is loading instead of leaving it out', async () => {
  const before = asked.length
  expect(await show(<ApprovalsPage />)).toContain('Loading…')
  expect(asked.slice(before).map((a) => a.ask.list)).toEqual(['approvals'])
  await everything()
  expect(text()).not.toContain('Loading…')
  expect(text()).toContain('Gmail')
})

it('the bell lists what the agents did once all of it is here, and until then does not say there is nothing', async () => {
  await show(<NoticesButton />)
  await act(async () => void window.dispatchEvent(new window.Event('tucano:open-notices')))
  expect(text()).toContain('Loading…')
  expect(text()).not.toContain('Nothing here yet')
  await everything()
  expect(text()).toContain('the words of s2')
})

it('a screen that draws from everything waits for all of it, and has it all asked for at once', async () => {
  expect(asked.map((a) => a.ask.list)).toEqual([undefined])
  expect(await show(<WhenAllHere>the board</WhenAllHere>)).toContain('Loading…')
  expect(text()).not.toContain('the board')
  expect(asked.map((a) => a.ask.list)).toEqual([undefined, 'approvals', 'runs'])
  await everything()
  expect(text()).toContain('the board')
})

it('what comes of the conversation on screen waits for the scroll, and a scroll that is over asks for nothing more', async () => {
  await everything()
  opening = { ...first, messages: [said('g9', 'general', 9)], since: { general: 9 }, rest: { asOf: 9, opened: 'general', stopped: { id: 'general', from: 'g9' } } }
  const shown = (): string[] => store.timelineOf(store.getState(), 'general').map((m) => m.id)
  const more = (from: string, stopped?: string): OpeningPart => ({ messages: [said(`g${Number(from.slice(1)) - 1}`, 'general', Number(from.slice(1)) - 1)], since: { general: Number(from.slice(1)) - 1 }, approvals: [], done: stopped ? [] : ['general'], ...(stopped ? { stopped: { id: 'general', from: stopped } } : {}) })
  asked = []
  store.navigate({ kind: 'conversation', id: 'general' })
  await store.start()
  const next = async (stopped?: string): Promise<void> => {
    const at = asked.findIndex((a) => a.ask.conversationIds?.[0] === 'general')
    const [{ ask, answer: say }] = asked.splice(at, 1) as [(typeof asked)[number]]
    say(more(ask.from!, stopped))
    await settled()
  }
  await next('g8')
  expect(shown()).toEqual(['g9'])
  await store.loadOlder('general')
  expect(shown()).toEqual(['g8', 'g9'])
  // Asked for by a scroll, and gone to another conversation before it comes.
  const scrolled = store.loadOlder('general')
  store.navigate({ kind: 'conversation', id: 'news' })
  await next('g7')
  await scrolled
  expect(shown()).toEqual(['g7', 'g8', 'g9'])
  expect(others.filter((m) => m === 'olderMessages')).toEqual([])
  await next()
  await everything()
  // All of its page is here: the one before it is the core's to bring, as always.
  void store.loadOlder('general')
  expect(others).toContain('olderMessages')
})

it('a part that does not come is asked for again', async () => {
  vi.useFakeTimers()
  try {
    const n = asked.length
    const { ask, fail } = asked.shift()!
    fail()
    await vi.advanceTimersByTimeAsync(900)
    expect(asked.length).toBe(n - 1)
    await vi.advanceTimersByTimeAsync(200)
    expect(asked.map((a) => a.ask)).toContainEqual(ask)
  } finally {
    vi.useRealTimers()
  }
  await everything()
  expect(store.getState().coming).toBeNull()
})

// ---------- what goes wrong ----------

it('when the core cannot give the parts, all of it comes in one piece, as before there were any', async () => {
  const { rest: _none, ...whole } = first
  inOnePiece = { ...whole, messages: [...first.messages, ...Object.values(rest).flat()], approvals: [decided], since: { sales: 3 } }
  vi.useFakeTimers()
  try {
    for (let i = 0; i < 3; i++) {
      for (const { fail } of asked.splice(0)) fail()
      await vi.advanceTimersByTimeAsync(5000)
    }
  } finally {
    vi.useRealTimers()
  }
  expect(opensWith.map((p) => !!p.first)).toEqual([true, false])
  expect(asked).toEqual([])
  const s = store.getState()
  expect(s.coming).toBeNull()
  expect(s.history).toEqual({ sales: 3 })
  expect(s.approvals).toEqual([decided])
  expect(store.messagesIn(s, 'sales').map((m) => m.id)).toEqual(['s1', 's2'])
})

it('parts that are only lost on the way are asked for again, however many times, and never all at once', async () => {
  vi.useFakeTimers()
  try {
    for (let i = 0; i < 8; i++) {
      for (const { lose } of asked.splice(0)) lose()
      await vi.advanceTimersByTimeAsync(16_000)
      expect(asked.length).toBeGreaterThan(0)
    }
  } finally {
    vi.useRealTimers()
  }
  expect(opensWith.map((p) => !!p.first)).toEqual([true])
  await everything()
  expect(store.getState().coming).toBeNull()
})

it('one pressed in the sidebar is asked for before the click', async () => {
  await show(<Sidebar />)
  const row = [...document.querySelectorAll<HTMLElement>('.nav-item')].find((e) => e.textContent === 'sales')!
  await act(async () => void row.dispatchEvent(new window.Event('pointerdown', { bubbles: true })))
  expect(asked.at(-1)!.ask.conversationIds).toEqual(['sales'])
  await everything()
})

it('one opened on a message stops asking once that message is here', async () => {
  const looked = store.loadOlder('sales', 's1')
  const [{ answer: say }] = asked.splice(asked.findIndex((a) => a.ask.conversationIds?.[0] === 'sales'), 1) as [(typeof asked)[number]]
  say({ messages: rest['sales']!, since: { sales: 3 }, approvals: [], done: [], stopped: { id: 'sales', from: 's1' } })
  await looked
  expect(others).not.toContain('olderMessages')
  await everything()
})

it('a thread that could not be had is not said to be gone while its conversation is still on its way', async () => {
  others.answer['threadMessages'] = () => Promise.reject(new Error('no network'))
  store.navigate({ kind: 'conversation', id: 'sales' })
  store.openThread('s1')
  await show(<ConversationView id="sales" />)
  await settled()
  expect(others).toContain('threadMessages')
  expect(text()).not.toContain('That message is no longer here')
  await everything()
  expect(document.querySelector('.side-panel--thread')!.textContent).toContain('the words of s1')
})

it("an agent's card says when it last spoke once that is known, and until then that it is free", async () => {
  await everything()
  opening = { ...first, messages: [said('g1', 'general', 1), done('g2', 'general', 2)] } // it said something here, and maybe something newer elsewhere
  await store.start()
  await show(<AgentCardLayer />)
  await act(async () => openAgentCard('lia', document.body as unknown as HTMLElement))
  expect(text()).toContain('Available')
  expect(text()).not.toContain('last spoke')
  await everything()
  expect(text()).toContain('Available · last spoke')
})

it('the Tuca has the team beside him while his conversation is on its way, not a proposal nobody asked for', async () => {
  await everything()
  opening = { ...first, settings: { ...first.settings, engines }, agents: [lia, { ...lia, id: 'tuca', name: 'Tuca', handle: 'tuca', kind: 'tuca' }] }
  await store.start()
  others.answer['ensureTuca'] = () => Promise.resolve({ agentId: 'tuca', conversationId: 'sales' })
  const beside = (): string => document.querySelector('.onb-tc__aside')!.textContent!
  await show(<Onboarding build />)
  expect(beside()).toContain('Your team')
  await settled()
  expect(text()).toContain('Calling Tuca…')
  expect(beside()).toContain('Your team')
  await everything()
  expect(text()).toContain('the words of s1')
  expect(beside()).toContain('Your team')
})

it('a thread that came by itself has what was decided in it asked for, ahead of the rest', async () => {
  others.answer['threadMessages'] = () => Promise.resolve(rest['sales'])
  store.navigate({ kind: 'conversation', id: 'sales' })
  await store.loadThread('s1')
  expect(asked.map((a) => a.ask.list)).toContain('approvals')
  await everything()
})

it("a conversation's summary counts all that came since, and says nothing before it is here", async () => {
  const many = (from: number, to: number): Message[] => Array.from({ length: to - from }, (_, i) => said(`n${from + i}`, 'news', from + i))
  opening = { ...first, messages: many(60, 100), since: { news: 60 }, rest: { asOf: 99, opened: 'news', stopped: { id: 'news', from: 'n60' } } }
  await everything()
  await store.start()
  store.navigate({ kind: 'conversation', id: 'news' })
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', { configurable: true, get: () => 1000, set() {} }) // a full page, read at its end
  await show(<ConversationView id="news" />)
  await act(async () => document.querySelector<HTMLButtonElement>('[data-use="conversation_summary"]')!.click())
  expect(text()).not.toContain('they get the')
  await act(async () => asked.find((a) => a.ask.conversationIds?.[0] === 'news')!.answer({ messages: many(5, 60), since: { news: 5 }, approvals: [], done: ['news'] }))
  await settled()
  expect(text()).toContain('they get the 95 messages of the conversation')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTop')
})

// The last one: a window whose core ended stays that way.
it('with the core gone, nothing says it is loading', async () => {
  store.navigate({ kind: 'conversation', id: 'sales' })
  expect(await show(<ConversationView id="sales" />)).toContain('Loading…')
  await act(async () => coreEnds())
  expect(text()).not.toContain('Loading…')
  expect(text()).not.toContain('Nothing here yet')
})
