// The decisions card (ask_user) under an agent's reply: who gets to answer it, what it shows
// while waiting, and what it keeps once answered.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import type { Decision } from '../src/shared/questions'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { AskCard, asShown, cardAnswers } = await import('../src/renderer/src/components/Decisions')
const { QuestionCard } = await import('../src/renderer/src/components/Conversation')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
const carl: Person = { id: 'carl', name: 'Carl', role: 'member', about: '' }
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'ana' }
const decisions: Decision[] = [
  { question: 'Paginação no menu?', kind: 'single', options: [{ label: 'Busca remota' }, { label: 'Scroll infinito' }, { label: 'Paginar' }] },
  { question: 'Pra quando?', kind: 'text' }
]
const open = { id: 'q1', conversationId: 'ch', agentId: 'a1', text: '1. …', askedTo: 'bia', requestedBy: 'ana', state: 'open' as const, deadlineAt: Date.now() + 3_600_000, createdAt: 1 }
const card = (extra: Record<string, unknown> = {}): string => renderToStaticMarkup(<QuestionCard id="q1" agentName="Lia" askedTo="bia" question="1. …" decisions={decisions} answered={false} {...extra} />)

beforeEach(() => {
  fake = { ...getState(), ready: true, people: [ana, bia, carl], agents: [lia], you: 'bia', inbox: { approvals: [], questions: [] } }
})

describe('the decisions card', () => {
  it("shows the agent's options (3 at most) and always Something else after them, one decision at a time", () => {
    const html = renderToStaticMarkup(<AskCard id="m1" questions={decisions} mode="answer" badge="Esperando você" />)
    expect(html.match(/class="ask-option[ "]/g)).toHaveLength(4)
    expect(html).toContain('Outra resposta…')
    expect(html).toContain('1 de 2')
    expect(html).not.toContain('Pra quando?') // the next decision comes after this one
  })

  it('shows why a decision is asked, above its options, and offers to have it explained again', () => {
    const why: Decision[] = [{ question: 'Qual número mostrar?', context: 'Hoje o cache conta 1/10: 100 mil tokens aparecem como 28 mil.', kind: 'single', options: [{ label: 'Total real', recommended: true }, { label: 'Ponderado' }] }]
    const html = renderToStaticMarkup(<AskCard id="m1" questions={why} mode="answer" badge="Esperando você" />)
    expect(html).toContain('class="ask__context')
    expect(html.indexOf('ask__context')).toBeLessThan(html.indexOf('ask-option'))
    expect(html).toContain('100 mil tokens aparecem como 28 mil')
    expect(html).toContain('Não entendi')
    // Without a context, nothing extra shows.
    expect(renderToStaticMarkup(<AskCard id="m1" questions={decisions} mode="answer" badge="Esperando você" />)).not.toContain('ask__context')
  })
  it('marks the recommended option, and goes with the recommendations only when every decision has one', () => {
    const picks: Decision[] = [
      { question: 'Paginação no menu?', kind: 'single', options: [{ label: 'Busca remota', recommended: true }, { label: 'Paginar' }] },
      { question: 'Onde?', kind: 'single', options: [{ label: 'Menu' }, { label: 'Topo', recommended: true }] }
    ]
    const html = renderToStaticMarkup(<AskCard id="m1" questions={picks} mode="answer" badge="Esperando você" />)
    expect(html.match(/>recomendada</g)).toHaveLength(1) // one decision at a time (the tag, not the button that uses it)
    expect(html).toContain('Usar a recomendada')
    // One decision: clicking its recommended option is the same thing, so no button.
    expect(renderToStaticMarkup(<AskCard id="m1" questions={[picks[0]!]} mode="answer" badge="Esperando você" />)).not.toContain('Usar a recomendada')
    // A free-text decision has no recommendation: the card asks as usual.
    expect(renderToStaticMarkup(<AskCard id="m1" questions={[picks[0]!, decisions[1]!]} mode="answer" badge="Esperando você" />)).not.toContain('Usar a recomendada')
    // Someone else's to answer: they see what's recommended, not the button.
    const view = renderToStaticMarkup(<AskCard id="m1" questions={picks} mode="view" badge="Esperando Bia" />)
    expect(view.match(/recomendada/g)).toHaveLength(2)
    expect(view).not.toContain('Usar a recomendada')
  })

  it('answered, keeps each decision with what was chosen', () => {
    const html = renderToStaticMarkup(<AskCard id="m1" questions={decisions} saved={[{ chosen: [1] }, { text: 'sexta' }]} mode="done" badge="Respondida por Bia" />)
    expect(html).toContain('Respondida por Bia')
    expect(html).toMatch(/Paginação no menu\?<\/dt><dd[^>]*>Scroll infinito</)
    expect(html).toMatch(/Pra quando\?<\/dt><dd[^>]*>sexta</)
  })

  it('with a team: Bia answers it there; Carl only reads it; an admin answers for her when choosing to', () => {
    fake = { ...fake, inbox: { approvals: [], questions: [open] } }
    expect(card()).toContain('ask--answer')
    fake = { ...fake, you: 'carl', inbox: { approvals: [], questions: [] } }
    expect(card()).toContain('ask--view')
    expect(card()).toContain('Esperando Bia')
    expect(card()).not.toContain('Responder no lugar de Bia')
    fake = { ...fake, you: 'ana' }
    expect(card()).toContain('ask--view')
    expect(card()).toContain('Responder no lugar de Bia')
  })

  it('with a team, answered, says by whom', () => {
    fake = { ...fake, you: 'ana' }
    const html = card({ answered: true, answeredBy: 'bia', answers: [{ chosen: [0] }, { skipped: true }] })
    expect(html).toContain('Respondida por Bia')
    expect(html).toContain('Busca remota')
  })

  it("in a DM, waiting on its person's yes: no one answers it yet", () => {
    fake = { ...fake, you: 'ana', inbox: { approvals: [], questions: [{ ...open, confirm: 'pending' }] } }
    const html = card()
    expect(html).toContain('Lia quer perguntar a Bia')
    expect(html).not.toContain('ask--answer')
  })
})

describe('cancelling a decisions card', () => {
  it('closes from a ✕ in the corner, only where the person answers; the footer is left to answering', () => {
    const answering = renderToStaticMarkup(<AskCard id="m1" questions={decisions} mode="answer" badge="Esperando você" />)
    expect(answering).toContain('ask__close')
    expect(answering).toContain('Fechar sem responder')
    expect(answering).not.toContain('>Cancelar<')
    expect(answering.indexOf('ask__close')).toBeLessThan(answering.indexOf('ask__body')) // in the head, not the footer
    expect(renderToStaticMarkup(<AskCard id="m1" questions={[decisions[0]!]} mode="answer" badge="Esperando você" />)).toContain('ask__close')
    expect(renderToStaticMarkup(<AskCard id="m1" questions={decisions} mode="view" badge="Esperando Bia" />)).not.toContain('ask__close')
    expect(renderToStaticMarkup(<AskCard id="m1" questions={decisions} mode="done" badge="Respondida" />)).not.toContain('ask__close')
  })

  it('waiting on me shows a live dot and no keyboard hint until I write', () => {
    const single = renderToStaticMarkup(<AskCard id="m1" questions={[decisions[0]!]} mode="answer" badge="Esperando você" />)
    expect(single).toContain('ask__pulse')
    expect(single).not.toContain('escolhe')
    expect(single).not.toContain('Enter confirma')
    // A written answer: Enter and Shift+Enter are worth saying.
    expect(renderToStaticMarkup(<AskCard id="m1" questions={[decisions[1]!]} mode="answer" badge="Esperando você" />)).toContain('Enter confirma')
    // Answered: no dot.
    expect(renderToStaticMarkup(<AskCard id="m1" questions={decisions} mode="done" badge="Respondida" />)).not.toContain('ask__pulse')
  })

  it('cancelled, says so on every decision and does not claim it was answered', () => {
    const html = renderToStaticMarkup(<AskCard id="m1" questions={decisions} mode="done" badge="Cancelada" cancelled />)
    expect(html).toContain('Cancelada')
    expect(html.match(/\(cancelada\)/g)).toHaveLength(2)
    expect(html).not.toContain('respondida na mensagem abaixo')
    expect(html).not.toContain('Respondida')
  })

  it('through the question card (team): a cancelled one reads as Cancelada, even for who it was asked', () => {
    expect(card({ answered: true, cancelled: true })).toContain('(cancelada)')
    expect(card({ answered: true, cancelled: true })).not.toContain('Respondida')
  })
})

describe('the message that sent the answers', () => {
  const asked = (run: Record<string, unknown>) => ({ id: 'q', conversationId: 'ch', author: { kind: 'agent' as const, id: 'a1' }, text: 'Te mandei duas decisões.', at: 1, run: { status: 'done' as const, steps: [], questions: decisions, ...run } })
  const answer = { id: 'ans', conversationId: 'ch', author: { kind: 'person' as const, id: 'bia' }, text: '- Paginação no menu? → Busca remota\n\nE mais uma coisa', at: 2 }
  const other = { id: 'x', conversationId: 'ch', author: { kind: 'person' as const, id: 'bia' }, text: '- Paginação no menu? → Busca remota', at: 3 }

  it("isn't shown again under the card that shows it; one typed by hand (the same text, unlinked) is", () => {
    const list = [asked({ answerMessage: 'ans' }), answer, other]
    expect(asShown(list, cardAnswers(list)).map((m) => m.id)).toEqual(['q', 'x'])
  })
  it('shows only what was written beyond the answers', () => {
    const list = [asked({ answerMessage: 'ans', answerTyped: 'E mais uma coisa' }), answer]
    const shown = asShown(list, cardAnswers(list))
    expect(shown.map((m) => m.text)).toEqual(['Te mandei duas decisões.', 'E mais uma coisa'])
    expect(list[1]!.text).toContain('Busca remota') // the message itself is untouched
  })
})
