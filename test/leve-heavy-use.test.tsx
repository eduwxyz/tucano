// Leve for someone who has used Tucano for months, with a big team: Início shows the first few things
// that need them, the week's bars and legends keep to the ones who did the most, and the history shows
// a week at a time.
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Approval, Message, Person, Run } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { Home } = await import('../src/renderer/src/components/leve/Home')
const { Numbers } = await import('../src/renderer/src/components/leve/Numbers')
const { Done } = await import('../src/renderer/src/components/leve/Done')
const { mostActive } = await import('../src/renderer/src/components/leve/leve-data')

const NOW = new Date(2026, 10, 30, 20, 30).getTime() // Monday, 20:30
const DAY = 86_400_000
const HOUR = 3_600_000

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const agent = (i: number): Agent => ({ id: `a${i}`, name: `Colega ${i}`, handle: `a${i}`, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'renata' }) as Agent
const run = (at: number): Run => ({ status: 'done', steps: [], endedAt: at }) as Run

// Forty colleagues; colleague i finished i things a day for the last three weeks, in one group.
const agents = Array.from({ length: 40 }, (_, i) => agent(i + 1))
const work: Message[] = []
for (let d = 0; d < 21; d++)
  for (const a of agents.slice(0, d < 7 ? 40 : 3))
    for (let n = 0; n < Number(a.id.slice(1)) % 4 + 1; n++) {
      const at = NOW - d * DAY - (n + 1) * HOUR
      work.push({ id: `p-${a.id}-${d}-${n}`, conversationId: 'g', author: { kind: 'person', id: 'renata' }, text: 'Faz', at: at - 60_000 })
      work.push({ id: `m-${a.id}-${d}-${n}`, conversationId: 'g', author: { kind: 'agent', id: a.id }, text: `Feito por ${a.name}`, at, run: run(at) })
    }
const approval = (i: number): Approval => ({ id: `ap${i}`, hash: `h${i}`, agentId: 'a1', conversationId: 'g', messageId: `x${i}`, connectorId: 'gmail', connectorName: 'Gmail', tool: 'send_email', args: { to: `cliente${i}@exemplo.com` }, why: `Mandar a proposta ${i}.`, highRisk: false, state: 'pending', createdAt: NOW - i * HOUR, expiresAt: NOW + DAY, requestedBy: 'renata' })

const state = (extra: Partial<State> = {}): State => ({
  ...getState(),
  ready: true,
  agents,
  people: [renata],
  you: 'renata',
  me: { ...getState().me, name: 'Renata Costa' },
  messages: { g: work },
  conversations: [{ id: 'g', kind: 'channel', name: 'g', label: 'Geral', members: [] }],
  approvals: [],
  inbox: { approvals: [], questions: [] },
  ...extra
})

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterAll(() => vi.useRealTimers())
beforeEach(() => {
  fake = state()
})

describe('mostActive', () => {
  const few = agents.slice(0, 4)
  it('keeps everyone, in the team order, when they fit', () => {
    expect(mostActive(few, (a) => Number(a.id.slice(1)), 6)).toEqual({ top: few, rest: [] })
  })
  it('keeps the ones who did the most, the team order on a tie, and the rest apart', () => {
    const rank = (a: Agent): number => [3, 1, 3, 0, 2, 5, 1, 2][Number(a.id.slice(1)) - 1]!
    const { top, rest } = mostActive(agents.slice(0, 8), rank, 3)
    expect(top.map((a) => a.id)).toEqual(['a6', 'a1', 'a3'])
    expect(rest.map((a) => a.id)).toEqual(['a2', 'a4', 'a5', 'a7', 'a8'])
  })
})

describe('Início with a lot waiting', () => {
  it('shows the first five things that need you and a way to see the others', () => {
    fake = state({ approvals: Array.from({ length: 12 }, (_, i) => approval(i + 1)) })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('<span class="lv-count">12</span>')
    expect(html.match(/Ver e decidir/g)).toHaveLength(5)
    expect(html).toContain('Ver as outras 7')
  })
  it('says nothing more when everything fits', () => {
    fake = state({ approvals: Array.from({ length: 5 }, (_, i) => approval(i + 1)) })
    const html = renderToStaticMarkup(<Home />)
    expect(html.match(/Ver e decidir/g)).toHaveLength(5)
    expect(html).not.toContain('Ver as outras')
  })
})

describe('the week with forty colleagues', () => {
  it('stacks the six who did the most and the others together, and says so in the legend', () => {
    const html = renderToStaticMarkup(<Numbers />)
    const stacks = html.split('lv-bar__stack').slice(1).map((s) => s.split('lv-bar__day')[0]!)
    expect(stacks).toHaveLength(7)
    for (const s of stacks) expect((s.match(/<span style="height/g) ?? []).length).toBeLessThanOrEqual(7)
    const legend = html.slice(html.indexOf('class="lv-legend"'), html.indexOf('lv-tally'))
    expect(legend.match(/<b>/g)).toHaveLength(7)
    expect(legend).toContain('Outros 34 colegas')
    // colleague 3, 7, 11… did 4 a day: the most
    expect(legend).toContain('<b>Colega 3</b>')
    expect(legend).not.toContain('<b>Colega 4</b>')
  })
})

describe('the history after months', () => {
  it('shows the last week and a way to see the week before', () => {
    const html = renderToStaticMarkup(<Done tab="feito" />)
    expect(html.match(/class="lv-sec lv-day"/g)).toHaveLength(7)
    expect(html).toContain('Ver a semana anterior')
    // a busy day shows its first rows: colleague i did i % 4 + 1 things a day, 100 a day in all
    const today = html.split('class="lv-sec lv-day"')[1]!
    expect(today.match(/Feito por Colega/g)).toHaveLength(15)
    expect(today).toContain('Ver as outras 85 deste dia')
    // the weeks' bars keep six colleagues and the others
    const weeks = html.slice(html.indexOf('lv-weeks'), html.indexOf('lv-chips'))
    for (const col of weeks.split('lv-weeks__stack').slice(1)) expect((col.split('lv-weeks__label')[0]!.match(/<span style="height/g) ?? []).length).toBeLessThanOrEqual(7)
  })
})
