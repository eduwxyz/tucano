// The proceed widget: approve the one action, or ask for a different solution. Two fixed labels
// side by side until one is clicked, then one done state. No prompt box appears in the conversation.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Message } from '../src/shared/types'

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(document, { oninput: null })

const { answer, submit } = vi.hoisted(() => ({
  answer: vi.fn((_id: string, _index: number, _value: unknown) => {}),
  submit: vi.fn(async (_id: string, _alternative?: boolean) => {})
}))
const state = { you: 'p1', people: [{ id: 'p1', name: 'You' }], settings: {} as { proceedButton?: boolean } }
vi.mock('../src/renderer/src/store', () => ({
  useStore: (select: (s: unknown) => unknown) => select(state),
  teamMode: () => false,
  amAdmin: () => false,
  personById: (s: { people: { id: string }[] }, id?: string) => s.people.find((p) => p.id === id),
  answerDecision: (...args: unknown[]) => answer(args[0] as string, args[1] as number, args[2]),
  submitDecisions: (...args: unknown[]) => submit(args[0] as string, args[1] as boolean | undefined),
  cancelQuestion: async () => {}
}))

const { createRoot } = await import('react-dom/client')
const { NextStepsCard, ProceedCard } = await import('../src/renderer/src/components/Decisions')
let root: ReturnType<typeof createRoot>

const PROPOSAL = 'They’re still sitting there unstaged; say the word and I’ll restore all six, one branch each.'
const message = (id: string, open: boolean, alternative = false): Message => ({
  id,
  conversationId: 'c1',
  author: { kind: 'agent', id: 'a1' },
  text: PROPOSAL,
  at: 1,
  run: {
    status: 'done',
    steps: [],
    depth: 1,
    questions: [{ question: PROPOSAL, kind: 'text', proceed: true }],
    ...(open
      ? { proceedOpen: true as const }
      : alternative
        ? { proceedAlternative: true as const, answers: [{ text: 'Alternativa proposta' }] }
        : { answers: [{ text: 'Aprovado' }] })
  }
})

const count = (html: string, needle: string): number => html.split(needle).length - 1
const click = async (el: Element): Promise<void> => act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })

beforeEach(() => {
  answer.mockReset()
  submit.mockReset().mockResolvedValue(undefined)
  state.settings = { proceedButton: true }
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  setLang('pt')
})

describe('the proceed widget', () => {
  it('has two buttons: filled Proceed first, outlined Propose alternative second', () => {
    const html = renderToStaticMarkup(<ProceedCard message={message('m-proceed', true)} />)
    expect(count(html, '<button')).toBe(2)
    expect(count(html, '<input')).toBe(0)
    expect(count(html, '<textarea')).toBe(0)
    expect(count(html, '<select')).toBe(0)
    expect(html).toContain('class="btn btn--primary proceed__button"')
    expect(html).toContain('class="btn proceed__button proceed__button--alt"')
    expect(html).toContain('aria-label="Aprovar a próxima etapa proposta"')
    expect(html).toContain('aria-label="Propor uma solução alternativa"')
    expect(html).toContain('title="Aprovar a próxima etapa proposta"')
    expect(html).toContain('title="Propor uma solução alternativa"')
    expect(html).toContain('>Prosseguir<')
    expect(html).toContain('>Propor alternativa<')
    expect(html).not.toContain('disabled')
  })

  it('uses the fixed labels in both languages, independent of the message id', () => {
    const pt = renderToStaticMarkup(<ProceedCard message={message('m-proceed', true)} />)
    const other = renderToStaticMarkup(<ProceedCard message={message('m-other', true)} />)
    expect(pt).toBe(other)
    setLang('en')
    const en = renderToStaticMarkup(<ProceedCard message={message('m-proceed', true)} />)
    setLang('pt')
    expect(en).toContain('>Proceed<')
    expect(en).toContain('>Propose alternative<')
    expect(en).toContain('aria-label="Approve the proposed next step"')
    expect(en).toContain('aria-label="Propose an alternative solution"')
    expect(en).toContain('title="Approve the proposed next step"')
    expect(en).toContain('title="Propose an alternative solution"')
    expect(en).not.toContain('Prosseguir')
  })

  it('translates both done states through L()', () => {
    setLang('en')
    const approved = renderToStaticMarkup(<ProceedCard message={message('m-proceed', false)} />)
    const alternative = renderToStaticMarkup(<ProceedCard message={message('m-alt', false, true)} />)
    setLang('pt')
    expect(approved).toContain('aria-label="Approved"')
    expect(approved).toContain('>Approved<')
    expect(alternative).toContain('aria-label="Alternative proposed"')
    expect(alternative).toContain('>Alternative proposed<')
  })

  it('is absent with the setting off, the default', () => {
    state.settings = {}
    const off = renderToStaticMarkup(<ProceedCard message={message('m-proceed', true)} />)
    expect(off).toBe('')
    expect(count(off, '<button')).toBe(0)
    expect(off).not.toContain('proceed__button')
  })

  it('leaves the next steps card alone when the setting is off', () => {
    state.settings = {}
    const steps: Message = {
      ...message('m-steps', true),
      run: { status: 'done', steps: [], depth: 1, stepsOpen: true, questions: [{ question: 'What comes next?', kind: 'multiple', options: [{ label: 'One' }, { label: 'Two' }], nextSteps: true }] }
    }
    const html = renderToStaticMarkup(<NextStepsCard message={steps} />)
    expect(html).toContain('ask--steps')
    expect(count(html, '<button')).toBeGreaterThan(0)
    expect(html).not.toContain('proceed__button')
  })

  it('closes into one done state after the reply was approved, also after a reload', () => {
    const html = renderToStaticMarkup(<ProceedCard message={message('m-proceed', false)} />)
    expect(count(html, '<button')).toBe(1)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>/)
    expect(html).toContain('aria-label="Aprovado"')
    expect(html).toContain('>Aprovado<')
    expect(html).not.toContain('Propor alternativa')
  })

  it('keeps the alternative done state after a reload', () => {
    const html = renderToStaticMarkup(<ProceedCard message={message('m-alt', false, true)} />)
    expect(count(html, '<button')).toBe(1)
    expect(html).toContain('aria-label="Alternativa proposta"')
    expect(html).toContain('>Alternativa proposta<')
  })

  it('approves through the answer RPC and closes both buttons without writing a prompt', async () => {
    await act(async () => root.render(<ProceedCard message={message('m-click', true)} />))
    const buttons = document.querySelectorAll('button')
    expect(buttons).toHaveLength(2)
    expect(buttons[0]!.hasAttribute('disabled')).toBe(false)
    await click(buttons[0]!)
    expect(answer).toHaveBeenCalledWith('m-click', 0, { text: 'Aprovado' })
    expect(submit).toHaveBeenCalledWith('m-click', false)
    expect(document.querySelectorAll('button')).toHaveLength(1)
    expect(document.querySelector('button')!.hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('button')!.getAttribute('aria-label')).toBe('Aprovado')
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('asks for an alternative through the same RPC with the alternative flag, then closes', async () => {
    await act(async () => root.render(<ProceedCard message={message('m-alternative', true)} />))
    const buttons = document.querySelectorAll('button')
    await click(buttons[1]!)
    expect(answer).toHaveBeenCalledWith('m-alternative', 0, { text: 'Alternativa proposta' })
    expect(submit).toHaveBeenCalledWith('m-alternative', true)
    expect(document.querySelectorAll('button')).toHaveLength(1)
    expect(document.querySelector('button')!.hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('button')!.getAttribute('aria-label')).toBe('Alternativa proposta')
    expect(document.querySelector('textarea')).toBeNull()
  })
})
