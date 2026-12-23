// The members card on screen, in Complete and in Leve: channel by channel, only who changes; waiting
// with Apply and Discard, or done with Undo; its line in a group, and Leve's receipt.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Message, Proposal } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { Proposals } = await import('../src/renderer/src/components/Tuca')
const { LeveArranged } = await import('../src/renderer/src/components/leve/Message')

beforeAll(() => setLang('en'))

const agent = (id: string, name: string, extra: Partial<Agent> = {}): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: 'x', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent
const agents = [agent('tuca', 'Tuca', { kind: 'tuca' }), agent('nora', 'Nora'), agent('max', 'Max')]
const conversations: Conversation[] = [
  { id: 'c1', kind: 'channel', name: 'general', members: ['max'] },
  { id: 'c2', kind: 'channel', name: 'random', label: 'Random talk', members: ['max'] }
]
const reply = (ps: Proposal[]): Message => ({ id: 'm1', conversationId: 'd1', author: { kind: 'agent', id: 'tuca' }, text: '', at: 10, run: { status: 'done', steps: [], proposals: ps } }) as Message
const render = (ps: Proposal[], leve = false, receipt = false): string => {
  const real = getState()
  fake = { ...real, ready: true, people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], you: 'ana', settings: { ...real.settings, viewMode: leve ? 'leve' : 'full' }, agents, connectors: [], conversations, routines: [], skills: [], memories: [], messages: { d1: [reply(ps)] } } as unknown as State
  return renderToStaticMarkup(receipt ? <LeveArranged message={reply(ps)} /> : <Proposals message={reply(ps)} />)
}
const card: Proposal = {
  id: 'p1',
  kind: 'members',
  channels: [
    { channelId: 'c1', name: 'general', add: [{ id: 'nora', name: 'Nora' }], remove: [{ id: 'max', name: 'Max' }] },
    { channelId: 'c2', name: 'random', add: [], remove: [{ id: 'max', name: 'Max' }] }
  ]
}
const done = { state: 'applied' as const, auto: true as const, appliedId: 'c1', undo: { until: Date.now() + 3_600_000 } }

describe('the members card', () => {
  for (const [mode, leve] of [['Complete', false], ['Leve', true]] as const) {
    it(`${mode}: waiting, it says who joins and leaves each channel, with Apply and Discard`, () => {
      const out = render([card], leve)
      expect(out).toContain('Change who is in channels')
      expect(out).toContain('2 channels')
      expect(out).toContain('<b>#general</b> Add: Nora · Remove: Max')
      expect(out).toContain('<b>#random</b> Remove: Max')
      expect(out).toContain('>Apply<')
      expect(out).toContain('>Discard<')
    })
  }

  it('applied by itself, it is a receipt with Undo', () => {
    const out = render([{ ...card, ...done }])
    expect(out).toContain('I changed who is in #general, #random.')
    expect(out).toContain('Undo')
    expect(out).not.toContain('>Apply<')
  })

  it('undone, it says so and offers nothing', () => {
    const out = render([{ ...card, state: 'undone' }])
    expect(out).toContain('>undone<')
    expect(out).not.toContain('>Apply<')
  })

  it('in a group, its line says the change channel by channel', () => {
    const other: Proposal = { id: 'p2', kind: 'channel', name: 'news', members: ['nora'] }
    const out = render([card, other])
    expect(out).toContain('title="#general: Add: Nora · Remove: Max; #random: Remove: Max"')
  })

  it("Leve's receipt names the conversations as they were typed, with Undo", () => {
    const out = render([{ ...card, ...done }], true, true)
    expect(out).toContain('I changed who is in the conversations. general: Add: Nora · Remove: Max; Random talk: Remove: Max.')
    expect(out).toContain('Undo')
  })
})
