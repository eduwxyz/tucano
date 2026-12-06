// The request relay: hand-offs made because of one message, grouped into strands of who passed it on.
import { describe, expect, it } from 'vitest'
import { relayOf, subjectOf } from '../src/renderer/src/relay'
import type { Delegation } from '../src/shared/types'

const make = (n: number, from: string, to: string, state: Delegation['state'], extra: Partial<Delegation> = {}): Delegation => ({
  id: String(n),
  from,
  to,
  conversationId: 'c',
  rootId: `r${n}`,
  originConversationId: 'c',
  originMessageId: 'm',
  requestedBy: 'p',
  text: `${to}, hand-off ${n}`,
  state,
  createdAt: n * 1000,
  ...extra,
})

const SEQUENCE: Delegation[] = [
  make(1, 'rafa', 'nina', 'done'),
  make(2, 'nina', 'bia', 'done'),
  make(3, 'rafa', 'bia', 'done'),
  make(4, 'bia', 'roger', 'done'),
  make(5, 'bia', 'junior', 'done'),
  make(6, 'rafa', 'junior', 'done'),
  make(7, 'rafa', 'bia', 'cancelled'),
  make(8, 'bia', 'duda', 'cancelled'),
  make(9, 'nina', 'bia', 'done'),
  make(10, 'bia', 'rafa', 'done'),
  make(11, 'bia', 'duda', 'open'),
]
const ids = (r: ReturnType<typeof relayOf>): string[][] => r.strands.map((s) => s.items.map((d) => d.id))

describe('the request relay', () => {
  it('groups a fanned-out request into strands, open first and cancelled last', () => {
    const r = relayOf(SEQUENCE)
    expect(ids(r)).toEqual([['1', '2', '9', '10', '11'], ['3', '4', '5'], ['6'], ['7', '8']])
    expect(r.strands.map((s) => s.state)).toEqual(['open', 'done', 'done', 'cancelled'])
  })

  it('does not depend on the order the hand-offs come in', () => {
    expect(ids(relayOf([...SEQUENCE].reverse()))).toEqual(ids(relayOf(SEQUENCE)))
  })

  it('counts every hand-off and lists the agents asked once, in order', () => {
    const r = relayOf(SEQUENCE)
    expect(r.counts).toEqual({ done: 8, open: 1, failed: 0, cancelled: 2, total: 9 })
    expect(r.faces).toEqual(['nina', 'bia', 'roger', 'junior', 'duda', 'rafa'])
  })

  it('puts what waits on the person ahead of other open hand-offs', () => {
    const r = relayOf([make(1, 'rafa', 'nina', 'open'), make(2, 'rafa', 'bia', 'open', { approval: 'a1' }), make(3, 'rafa', 'roger', 'open', { asking: 'q' })])
    expect(r.open.map((d) => d.id)).toEqual(['2', '3', '1'])
    expect(r.strands[0]?.items[0]?.id).toBe('2')
  })

  it('a failed hand-off marks its strand failed, ahead of the done ones', () => {
    const r = relayOf([make(1, 'rafa', 'nina', 'done'), make(2, 'rafa', 'bia', 'done'), make(3, 'bia', 'duda', 'failed')])
    expect(r.strands.map((s) => s.state)).toEqual(['failed', 'done'])
  })

  it('writes the subject from the first line, without the addressee', () => {
    expect(subjectOf('Nina, pedido do Alan: refazer o site. Mais')).toBe('Pedido do Alan: refazer o site')
    expect(subjectOf('Bia, ticket 12\nsecond line')).toBe('Ticket 12')
    expect(subjectOf(`ajustar ${'x'.repeat(100)}`)).toHaveLength(73)
    expect(subjectOf(`ajustar ${'x'.repeat(100)}`).endsWith('…')).toBe(true)
  })
})
