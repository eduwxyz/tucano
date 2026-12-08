// What a routine asks, readable whole wherever the routine opens: the calendar's panel (from the week
// and from the list), and Leve's week and routine page. A short request shows whole with no control; a
// long one shows its first lines and "Ver tudo", which opens it whole, and "Ver menos" closes it. The
// whole text is always there to read (cut only by the box, never in the words). The core is a stand-in.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Routine } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { promptIsLong, promptLines } from '../src/renderer/src/components/routines-view'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: true }) })
Object.assign(document, { oninput: null })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), saveRoutine: vi.fn(async (r: Routine) => r), runRoutine: vi.fn(), navigate: vi.fn(), loadOlder: vi.fn(async () => {}) }
})
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { RoutinesPage } = await import('../src/renderer/src/components/Routines')
const { RoutinePage } = await import('../src/renderer/src/components/leve/Routine')
const { Done } = await import('../src/renderer/src/components/leve/Done')

const LONG = ['Leia os tickets novos do dia no Linear e separe por prioridade.', ...Array.from({ length: 12 }, (_, i) => `${i + 1}. Para cada ticket urgente, escreva um resumo de duas linhas com o cliente, o problema e o próximo passo.`), 'FIM DO PEDIDO'].join('\n')
const SHORT = 'Me dá um resumo do que está aberto no Linear.'
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
const routine = (id: string, name: string, prompt: string, time: string): Routine => ({ id, name, agentId: 'a1', conversationId: 'd1', prompt, schedule: { days: [0, 1, 2, 3, 4, 5, 6], time }, enabled: true, createdAt: 0 })
const longo = routine('r1', 'Triagem', LONG, '10:00')
const curto = routine('r2', 'Resumo', SHORT, '11:00')

let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 18, 8, 0))
  fake = { ...getState(), ready: true, agents: [lia], conversations: [{ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] }], routines: [longo, curto], messages: { d1: [] }, connectors: [] } as State
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.clearAllMocks()
})

const click = async (b: Element): Promise<void> => {
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 10)))
}
const button = (name: RegExp, within: ParentNode = document): HTMLButtonElement => {
  const b = [...within.querySelectorAll('button')].find((x) => name.test((x.textContent ?? '').trim()) || name.test(x.getAttribute('aria-label') ?? ''))
  if (!b) throw new Error(`no button ${name}`)
  return b as HTMLButtonElement
}
// The request where it is shown: its text, whether it's cut, and its control (if any).
const shown = (where: string): { text: string; cut: boolean; more?: HTMLButtonElement } => {
  const p = document.querySelector(`${where} .rt-prompt`)
  if (!p) throw new Error(`no request in ${where}`)
  return { text: (p.textContent ?? '').replace(/^“|”$/g, ''), cut: p.className.includes('is-clamped'), more: (document.querySelector(`${where} .rt-prompt__more`) as HTMLButtonElement | null) ?? undefined }
}
// A long request: cut with "Ver tudo", the whole text there; opened, whole with "Ver menos"; closed again.
async function longOne(where: string): Promise<void> {
  let s = shown(where)
  expect(s.text).toBe(LONG)
  expect(s.cut).toBe(true)
  expect(s.more?.textContent).toBe('Ver tudo')
  expect(s.more?.getAttribute('aria-expanded')).toBe('false')
  await click(s.more!)
  s = shown(where)
  expect(s.cut).toBe(false)
  expect(document.querySelector(`${where} .rt-prompt`)!.className).toContain('is-open')
  expect(s.text).toBe(LONG)
  expect(s.more?.textContent).toBe('Ver menos')
  expect(s.more?.getAttribute('aria-expanded')).toBe('true')
  await click(s.more!)
  expect(shown(where).cut).toBe(true)
}
const shortOne = (where: string): void => {
  const s = shown(where)
  expect(s.text).toBe(SHORT)
  expect(s.cut).toBe(false)
  expect(s.more).toBeUndefined()
}

describe('how long a request is', () => {
  it('counts each paragraph, and calls long only what surely takes more lines than shown', () => {
    expect(promptLines('a\nb\n\nc', 50)).toBe(4)
    expect(promptLines('x'.repeat(120), 50)).toBe(3)
    expect(promptIsLong(SHORT, 5, 52)).toBe(false)
    expect(promptIsLong(LONG, 5, 52)).toBe(true)
    expect(promptIsLong('linha\n'.repeat(5), 5, 52)).toBe(false)
    expect(promptIsLong('linha\n'.repeat(6), 5, 52)).toBe(true)
  })
})

describe('the full mode', () => {
  it("the week's panel: a long request opens whole and closes, a short one has no control", async () => {
    await act(async () => root.render(<RoutinesPage />))
    const block = (name: string): Element => [...document.querySelectorAll('.cal__ev')].find((x) => x.textContent?.includes(name) && !x.className.includes('is-past'))!
    await click(block('Triagem'))
    await longOne('.cal-pop')
    await click(block('Resumo'))
    expect(document.querySelector('.cal-pop h3')?.textContent).toBe('Resumo')
    shortOne('.cal-pop')
    // Another routine's panel opens cut again.
    await click(block('Triagem'))
    expect(shown('.cal-pop').cut).toBe(true)
  })

  it('the list: the same panel from a row, the list rows as they were', async () => {
    await act(async () => root.render(<RoutinesPage />))
    await click(button(/^Lista$/))
    expect([...document.querySelectorAll('.rt-row .rt-row__name')].map((x) => x.textContent)).toEqual(['Triagem', 'Resumo'])
    expect(document.querySelector('.rt-row .rt-prompt')).toBeNull()
    await click(document.querySelector('.rt-row .rt-row__open')!)
    await longOne('.cal-pop')
    await click(button(/^Semana$/))
  })
})

describe('Leve', () => {
  it("the week's panel: a long request opens whole, a short one has no control", async () => {
    await act(async () => root.render(<Done tab="rotinas" />))
    const block = (name: string): Element => [...document.querySelectorAll('.lv-block')].find((x) => (x.getAttribute('aria-label') ?? '').startsWith(name) && !x.className.includes('is-past'))!
    await click(block('Triagem'))
    await longOne('.lv-pop')
    await click(button(/^Fechar$/, document.querySelector('.lv-pop')!))
    await click(block('Resumo'))
    shortOne('.lv-pop')
  })

  it('the routine page: what was asked, whole on "Ver tudo"; a short one as it is', async () => {
    await act(async () => root.render(<RoutinePage id="r1" />))
    await longOne('.lv-routine')
    await act(async () => root.render(<RoutinePage id="r2" />))
    shortOne('.lv-routine')
  })
})
