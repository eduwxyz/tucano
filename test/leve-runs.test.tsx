// What Leve asks the core for to count what was done (useDone, src/renderer/src/components/leve/hooks.ts): the run list,
// in one answer for each period, again at every visit, and the same numbers from a core that answers 50 at a time.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, ExecutionPage, ExecutionQuery, ExecutionRow, Message, Person } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { tucano: { onNavigate: () => {}, viewing: () => {} } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

// The core, by what it answers to the run list.
let snapshot: unknown
let asked: ExecutionQuery[]
let answer: (q: ExecutionQuery) => Promise<ExecutionPage>
vi.mock('../src/renderer/src/rpc', () => ({
  connect: async () => {},
  disconnect: () => {},
  call: (method: string, q: ExecutionQuery) => {
    if (method === 'snapshot') return Promise.resolve(snapshot)
    if (method !== 'executions') return Promise.resolve(undefined)
    asked.push(q)
    return answer(q)
  }
}))
const { createRoot } = await import('react-dom/client')
const { getState, start } = await import('../src/renderer/src/store')
const { useDone } = await import('../src/renderer/src/components/leve/hooks')
const { Home } = await import('../src/renderer/src/components/leve/Home')

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.now()
const lia = { id: 'lia', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false } as unknown as Agent
const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }

// 700 replies the core has, one every hour; the page holds the latest two.
const row = (i: number): ExecutionRow => ({ id: `r${String(i).padStart(3, '0')}`, conversationId: 'c1', agentId: 'lia', preview: `Fiz ${i}`, status: i % 10 === 3 ? 'failed' : i % 10 === 5 ? 'stopped' : 'done', at: NOW - (i + 1) * HOUR, tools: 0, ...(i % 10 === 7 ? { noWork: true as const } : {}) })
let runs: ExecutionRow[]
const page = (q: ExecutionQuery, size: number): ExecutionPage => {
  const left = runs.filter((r) => r.at >= NOW - q.days * DAY && (q.beforeAt === undefined || r.at < q.beforeAt))
  const rows = left.slice(0, size)
  return { rows, ...(left.length > size ? { next: { at: rows.at(-1)!.at, id: rows.at(-1)!.id } } : {}) }
}
const held = (i: number): Message => ({ id: row(i).id, conversationId: 'c1', author: { kind: 'agent', id: 'lia' }, text: `Fiz ${i}`, at: row(i).at, run: { status: 'done', steps: [], endedAt: row(i).at } }) as Message

let root: Root
let got: ReturnType<typeof useDone>
function Probe({ days }: { days: number }): null {
  got = useDone(days)
  return null
}
const open = async (node: React.ReactNode, you = 'ana'): Promise<void> => {
  snapshot = { ...getState(), agents: [lia], people: [ana, bia], you, former: [], messages: [held(1), held(0)], since: {}, conversations: [{ id: 'c1', kind: 'channel', name: 'geral', members: ['lia'] }], settings: { ...getState().settings, language: 'en', viewMode: 'leve' } }
  await act(async () => void (await start()))
  root = createRoot(document.getElementById('root') as unknown as Element)
  await act(async () => root.render(node))
}

beforeEach(() => {
  asked = []
  runs = Array.from({ length: 700 }, (_, i) => row(i))
  answer = async (q) => page(q, q.rows ?? 50)
})
afterEach(async () => {
  await act(async () => root.unmount())
})

describe('what Leve asks the core for', () => {
  it('is one answer for each period on Início: the day it lists and the weeks its numbers count', async () => {
    await open(<Home />)
    expect(asked.sort((a, b) => a.days - b.days)).toEqual([
      { days: 1, rows: 600 },
      { days: 35, rows: 600 }
    ])
  })

  it('counts the newest 600 replies: the finished and the failed ones, each once', async () => {
    await open(<Probe days={35} />)
    const counted = runs.slice(0, 600).filter((r) => (r.status === 'done' && !r.noWork) || r.status === 'failed')
    expect(got.done.map((d) => d.id)).toEqual(counted.map((r) => r.id))
    expect(got.loading).toBe(false)
  })

  it('gets the same from a core that knows only pages of 50', async () => {
    await open(<Probe days={35} />)
    const { done } = got
    await act(async () => root.unmount())
    asked = []
    answer = async (q) => page(q, 50)
    await open(<Probe days={35} />)
    expect(asked).toHaveLength(12)
    expect(got.done).toEqual(done)
  })

  it('says it is still reading until the answer comes, with what the app already holds', async () => {
    let come = (): void => {}
    answer = (q) => new Promise((ok) => (come = () => ok(page(q, q.rows!))))
    await open(<Probe days={35} />)
    expect(got).toMatchObject({ loading: true, done: [{ id: 'r000' }, { id: 'r001' }] })
    await act(async () => come())
    expect(got.loading).toBe(false)
    expect(got.done.length).toBeGreaterThan(400)
  })

  it('asks again at the next visit: what was deleted meanwhile is gone', async () => {
    await open(<Probe days={35} />)
    expect(got.done.some((d) => d.id === 'r010')).toBe(true)
    await act(async () => root.unmount())
    runs = runs.filter((r) => r.id !== 'r010')
    await open(<Probe days={35} />)
    expect(asked).toHaveLength(2)
    expect(got.done.some((d) => d.id === 'r010')).toBe(false)
  })

  it('stays with what the app holds when the core cannot answer, and for a member, who does not ask', async () => {
    answer = () => Promise.reject(new Error('no'))
    await open(<Probe days={35} />)
    expect(got).toMatchObject({ loading: false, done: [{ id: 'r000' }, { id: 'r001' }] })
    await act(async () => root.unmount())
    asked = []
    await open(<Probe days={35} />, 'bia')
    expect(got).toMatchObject({ loading: false, done: [{ id: 'r000' }, { id: 'r001' }] })
    expect(asked).toEqual([])
  })
})
