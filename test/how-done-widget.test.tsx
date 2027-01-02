// The "How it was done" row: full width under replies, and one personal switch that hides every
// placement of it while the live work card and the work panel stay.
import { parseHTML } from 'linkedom'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Message, ResultCard as Card } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { settingsPatchError } from '../src/core/settings-patch'
import { PERSONAL_SETTINGS } from '../src/core/policy-people'
import { searchSettings, settingsStructure } from '../src/renderer/src/settings-structure'
import type { WorkView } from '../src/shared/work-view'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const kept = new Map<string, string>()
Object.assign(window, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }, tucano: { workspaces: { list: vi.fn(async () => ({ selected: 'a', workspaces: [] })), subscribe: vi.fn(() => () => {}) } } })
Object.assign(globalThis, {
  window,
  document,
  localStorage: window.localStorage,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
})

vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
vi.mock('../src/renderer/src/components/AgentCard', async (original) => ({ ...(await original<object>()), AgentCardButton: ({ children }: { children?: ReactNode }) => createElement('span', null, children) }))
vi.mock('../src/renderer/src/skin', () => ({ useSkin: () => 'mata', useDark: () => false }))
vi.mock('../src/renderer/src/visible-clock', () => ({ useVisibleClock: () => now }))
const updateSettings = vi.fn()
let fake: State
let realGetState: () => State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  realGetState = real.getState
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    useLiveText: (m: Message) => m.text,
    useLiveThoughtState: () => ({ text: '', done: true }),
    updateSettings,
    setTab: vi.fn(),
    voiceStatus: vi.fn(() => new Promise(() => {}))
  }
})
vi.mock('../src/renderer/src/components/Servers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/renderer/src/components/Servers')>()
  return { ...actual, hasServers: () => false }
})

const { createRoot } = await import('react-dom/client')
const { SettingsView } = await import('../src/renderer/src/components/Settings')
const { HowItWasDone, WorkCard } = await import('../src/renderer/src/components/WorkCard')
const { MessageRow } = await import('../src/renderer/src/components/Conversation')
const { ResultCard } = await import('../src/renderer/src/components/ResultCard')
const { WorkPanel } = await import('../src/renderer/src/components/WorkPanel')

const now = new Date(2026, 11, 26, 12, 0).getTime()
const start = now - 300_000
const endedAt = now - 60_000
const agent = (id: string): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'read', computer: false, archived: false })
const asked: Message = { id: 'p', conversationId: 'c', author: { kind: 'person', id: 'edu' }, text: 'Fix the flaky test', title: 'Fix the flaky test', at: start }
const done: Message = {
  id: 'r1',
  conversationId: 'c',
  author: { kind: 'agent', id: 'lia' },
  text: 'All 20 tests pass now.',
  at: start,
  run: { status: 'done', steps: [{ id: 's1', label: 'Ran the suite', status: 'done', at: start, ms: 240_000 }], job: 'p', replyTo: 'p', startedAt: start, endedAt }
}
const card: Card = { title: 'The suite is green', state: 'done', rows: [{ label: 'Tests', value: '20 of 20' }] }
const asked2: Message = { ...asked, id: 'p2', conversationId: 'c2' }
const result: Message = { ...done, id: 'r2', conversationId: 'c2', run: { ...done.run!, job: 'p2', replyTo: 'p2', result: card } }
const liveWork: WorkView = {
  job: 'p',
  crew: ['lia'],
  state: 'working',
  startedAt: start,
  stages: [{ id: 's1', agentId: 'lia', title: 'Testing', state: 'now', spans: [{ from: start, to: undefined }], at: start, said: [], rows: [], images: [], changes: [] }],
  waits: []
}
const finishedWork: WorkView = { ...liveWork, state: 'done', endedAt, stages: [{ ...liveWork.stages[0]!, state: 'done', spans: [{ from: start, to: endedAt }], endedAt }] }
const html = (node: ReactNode): string => renderToStaticMarkup(node).replace(/<svg[\s\S]*?<\/svg>/g, '')

const put = (showHowItWasDone?: boolean): void => {
  const base = realGetState()
  fake = {
    ...base,
    ready: true,
    you: 'edu',
    people: [{ id: 'edu', name: 'Eduardo', role: 'owner', about: '' }],
    agents: [agent('lia')],
    conversations: [{ id: 'c', kind: 'channel', name: 'eng', members: ['lia'] }, { id: 'c2', kind: 'channel', name: 'ops', members: ['lia'] }],
    messages: { c: [asked, done], c2: [asked2, result] },
    delegations: [],
    approvals: [],
    artifacts: [],
    settings: { ...base.settings, ...(showHowItWasDone === undefined ? {} : { showHowItWasDone }) },
    tabs: { ...base.tabs, settings: 'geral' }
  } as State
}

let root: Root
beforeEach(() => {
  setLang('en')
  updateSettings.mockClear()
  put()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  setLang('pt')
})

const show = async (value?: boolean): Promise<void> => {
  put(value)
  await act(async () => root.render(<SettingsView />))
}
const rowOf = (label: string): Element | undefined => [...document.querySelectorAll('.set-line')].find((el) => (el.textContent ?? '').includes(label))
const toggleOf = (label: string): Element | undefined => rowOf(label)?.querySelector('[role="switch"]') ?? undefined

describe('the "How it was done" visibility setting', () => {
  it('is on until someone turns it off, and only takes a yes or a no', () => {
    expect(settingsPatchError({ showHowItWasDone: true })).toBeUndefined()
    expect(settingsPatchError({ showHowItWasDone: false })).toBeUndefined()
    expect(settingsPatchError({ showHowItWasDone: null })).toBeUndefined()
    expect(settingsPatchError({ showHowItWasDone: 'off' })).toBeDefined()
    expect(settingsPatchError({ showHowItWasDone: 1 })).toBeDefined()
    expect(PERSONAL_SETTINGS).toContain('showHowItWasDone')
    const section = settingsStructure({ admin: true, owner: true, team: true, servers: true, web: false }).find((s) => s.id === 'app-conversation')!
    expect(section.keys).toContain('showHowItWasDone')
    expect(searchSettings(settingsStructure({ admin: true, owner: true, team: true, servers: true, web: false }), 'Show how it was done').map((h) => h.section.id)).toEqual(['app-conversation'])
  })

  it('shows a switch in Settings › You › Conversations, on by default, writing the personal key', async () => {
    await show()
    const row = rowOf('Show how it was done')
    expect(row).toBeDefined()
    expect(row!.textContent).toContain('under finished replies and on result cards')
    expect(row!.textContent).toContain('live work card stays')
    const toggle = toggleOf('Show how it was done')!
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await act(async () => toggle.dispatchEvent(new window.Event('click', { bubbles: true })))
    expect(updateSettings).toHaveBeenCalledWith({ showHowItWasDone: false })
    await show(false)
    expect(toggleOf('Show how it was done')!.getAttribute('aria-checked')).toBe('false')
  })
})

describe('every placement of the row', () => {
  it('shows it by default and when explicitly on, hides it only when explicitly off', () => {
    put(undefined)
    expect(html(createElement(HowItWasDone, { work: finishedWork, now }))).toContain('class="how-done"')
    put(true)
    expect(html(createElement(HowItWasDone, { work: finishedWork, now }))).toContain('class="how-done"')
    put(false)
    expect(html(createElement(HowItWasDone, { work: finishedWork, now }))).toBe('')
  })

  it('under a finished reply without a result card', () => {
    put(undefined)
    expect(html(createElement(MessageRow, { message: done, grouped: false }))).toContain('class="how-done"')
    put(false)
    const off = html(createElement(MessageRow, { message: done, grouped: false }))
    expect(off).not.toContain('class="how-done"')
    expect(off).toContain('All 20 tests pass now.')
  })

  it('in a thread response card', () => {
    const threaded: Message = { ...done, threadId: 'p' }
    fake = { ...fake, messages: { c: [asked, threaded] } }
    put(undefined)
    const on = html(createElement(MessageRow, { message: asked, grouped: false, replies: [threaded] }))
    expect(on).toContain('class="thread-reply ')
    expect(on).toContain('class="how-done"')
    put(false)
    fake = { ...fake, messages: { c: [asked, threaded] } }
    const off = html(createElement(MessageRow, { message: asked, grouped: false, replies: [threaded] }))
    expect(off).toContain('class="thread-reply ')
    expect(off).not.toContain('class="how-done"')
  })

  it('on a result card', () => {
    put(undefined)
    expect(html(createElement(ResultCard, { message: result }))).toContain('class="how-done"')
    put(false)
    const off = html(createElement(ResultCard, { message: result }))
    expect(off).toContain('class="rcard ')
    expect(off).not.toContain('class="how-done"')
  })

  it('keeps the live work card and the work panel when the rows are hidden', () => {
    put(false)
    expect(html(createElement(WorkCard, { work: liveWork, now }))).toContain('class="work-card ')
    expect(html(createElement(WorkPanel, { job: 'p' }))).toContain('work-panel')
  })
})
