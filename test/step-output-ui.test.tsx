// Expanding a step's output inline in the conversation: a step whose summary leaves text out
// ("4 lines of text", "2 rows") shows an italic Expand button next to the summary that reveals
// the masked output in place, and Hide collapses it again.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Message, Step } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { innerWidth: 1280, innerHeight: 800 })
Object.assign(globalThis, {
  requestAnimationFrame: (f: () => void) => setTimeout(f, 0) as unknown as number,
  cancelAnimationFrame: (id: number) => clearTimeout(id)
})

const { createRoot } = await import('react-dom/client')
const { RunSteps } = await import('../src/renderer/src/components/Conversation')

const messageWith = (step: Step): Message => ({
  id: 'm1',
  conversationId: 'dm',
  author: { kind: 'agent', id: 'a1' },
  text: 'done',
  at: Date.now() - 5000,
  run: { status: 'done', steps: [step] }
})

let root: Root
beforeAll(() => setLang('en'))
afterAll(() => setLang('pt'))
beforeEach(() => {
  root = createRoot(document.getElementById('root')!)
})
afterEach(() => act(() => root.unmount()))

const el = (sel: string): HTMLElement | null => document.querySelector(sel) as HTMLElement | null

const openStep = async (step: Step): Promise<void> => {
  await act(async () => root.render(<RunSteps message={messageWith(step)} />))
  await act(async () => el('.steps__toggle')!.click())
  await act(async () => el('.step__open')!.click())
}

describe('step output expansion in the conversation', () => {
  it('expands and hides full output behind the summary line', async () => {
    const full = 'line 1\nline 2\nline 3\nline 4'
    await openStep({ id: 's1', label: 'Ran', tool: 'bash', status: 'done', input: 'tail -4 app.log', output: '4 lines of text', outputFull: full })

    expect(el('.step__output')!.textContent).toContain('4 lines of text')
    expect(el('.step__output-full')).toBeNull()

    const expand = el('.step__expand')!
    expect(expand.textContent).toBe('Expand')
    expect(expand.getAttribute('aria-expanded')).toBe('false')

    await act(async () => expand.click())
    expect(el('.step__expand')!.textContent).toBe('Hide')
    expect(el('.step__expand')!.getAttribute('aria-expanded')).toBe('true')
    expect(el('.step__output-full')!.textContent).toBe(full)

    await act(async () => el('.step__expand')!.click())
    expect(el('.step__output-full')).toBeNull()
    expect(el('.step__expand')!.textContent).toBe('Expand')
  })

  it('also lets counted outputs expand when full text is stored', async () => {
    const full = 'id,name\n1,a\n2,b'
    await openStep({ id: 's2', label: 'Ran SQL', tool: 'bash', status: 'done', output: '2 rows', outputFull: full })

    expect(el('.step__count')!.textContent).toBe('2 rows')
    await act(async () => el('.step__expand')!.click())
    expect(el('.step__output-full')!.textContent).toBe(full)
  })

  it('shows no Expand button when there is no hidden output', async () => {
    await openStep({ id: 's3', label: 'Ran', tool: 'bash', status: 'done', output: 'Created issue ENG-12' })

    expect(el('.step__output')!.textContent).toContain('Created issue ENG-12')
    expect(el('.step__expand')).toBeNull()
  })
})
