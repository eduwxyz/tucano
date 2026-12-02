// The line under a group's field says how its agents answer: with more than one person, only when
// someone @s them, in a thread; alone, whoever is in the group answers.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: Partial<State> = {}
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select({ ...real.getState(), ...fake } as State) }
})
const { Composer } = await import('../src/renderer/src/components/Conversation')

const leo = { id: 'a1', name: 'Leo', handle: 'leo', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false } as Agent
const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bruno: Person = { id: 'bruno', name: 'Bruno', role: 'member', about: '' }
const geral: Conversation = { id: 'ch', kind: 'channel', name: 'geral', members: ['a1'] } as Conversation
const pair: Conversation = { ...geral, id: 'pair', pair: true }
const hint = (id: string, people: Person[]): string => {
  fake = { ready: true, agents: [leo], people, you: 'ana', conversations: [geral, pair] }
  const html = renderToStaticMarkup(<Composer conversationId={id} members={[leo]} placeholder="" />)
  return html.slice(html.indexOf('composer__hint'), html.indexOf('</span>', html.indexOf('composer__hint')))
}

describe("a group's field", () => {
  it('with more than one person, says an agent is called with @ and then keeps the conversation going', () => {
    expect(hint('ch', [ana, bruno])).toContain('Marque com @ pra chamar um agente · depois ele segue a conversa')
    expect(hint('ch', [ana, bruno])).not.toContain('Quem estiver no canal responde')
  })
  it('between two people, says only the @ part: the answer stays in the conversation', () => {
    expect(hint('pair', [ana, bruno])).toContain('Um agente só responde se você marcar com @')
    expect(hint('pair', [ana, bruno])).not.toContain('thread')
  })
  it('alone, says whoever is in the group answers', () => {
    expect(hint('ch', [ana])).toContain('Quem estiver no canal responde')
  })
})
