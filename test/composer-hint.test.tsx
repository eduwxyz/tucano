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
const { Composer, MessageList } = await import('../src/renderer/src/components/Conversation')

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
  it('with more than one person, says an agent answers only when called with @, in a thread', () => {
    expect(hint('ch', [ana, bruno])).toContain('Um agente só responde se você marcar com @ · a resposta vem numa thread')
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

describe("an empty group (the same rule as the field's)", () => {
  const empty = (id: string, people: Person[], leve = false): string => {
    fake = { ready: true, agents: [leo], people, you: 'ana', conversations: [geral, pair, { ...geral, id: 'closed', name: 'diretoria', label: 'Diretoria', people: [{ id: 'ana' }, { id: 'bruno' }] } as Conversation], settings: { ...fake.settings, viewMode: leve ? 'leve' : 'completo' } as State['settings'] }
    return renderToStaticMarkup(<MessageList messages={[]} conversationId={id} />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  }
  const carla: Person = { id: 'carla', name: 'Carla', role: 'member', about: '' }

  it('with more than one person, says who is in it and that an agent acts only when called with @, in a thread', () => {
    const text = empty('ch', [ana, bruno, carla])
    expect(text).toContain('Começo do #geral')
    expect(text).toContain('Aqui estão Bruno, Carla, você e o agente Leo.')
    expect(text).toContain('Pra um agente agir, marque com @. A resposta vem numa thread')
    expect(text).not.toContain('quem estiver no canal responde')
  })

  it("in the Leve, in its words: colleagues, and the answer right below", () => {
    const text = empty('ch', [ana, bruno], true)
    expect(text).toContain('Aqui o time todo conversa')
    expect(text).toContain('Aqui estão Bruno, você e o colega Leo.')
    expect(text).toContain('Pra um colega fazer algo, marque com @. A resposta vem logo abaixo da sua mensagem')
    expect(text).not.toMatch(/agente|canal/)
    expect(empty('closed', [ana, bruno, carla], true)).toContain('Aqui só quem está no grupo conversa')
  })

  it('a closed group lists only its people; between two people the answer stays in the conversation', () => {
    expect(empty('closed', [ana, bruno, carla])).toContain('Aqui estão Bruno, você e o agente Leo.')
    const two = empty('pair', [ana, bruno])
    expect(two).toContain('A resposta fica aqui na conversa.')
    expect(two).not.toContain('thread')
  })

  it('alone, says whoever is in the group answers, as always', () => {
    expect(empty('ch', [ana])).toContain('Escreva e quem estiver no canal responde')
  })
})
