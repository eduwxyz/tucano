// What an agent kept or scheduled in a reply (MemoryNotes, RoutineNotes in Conversation.tsx): one quiet
// pill per reply that opens to the texts and their undo. A memory waiting for a yes stays its own card.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Memory, Routine } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

let memories: Memory[] = []
let routines: Routine[] = []
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: unknown) => T): T => select({ ...real.getState(), memories, routines }),
    undoMemory: vi.fn(),
    decideMemory: vi.fn(),
    removeRoutine: vi.fn(),
    navigate: vi.fn()
  }
})
const { decideMemory, navigate, removeRoutine, undoMemory } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { MemoryNotes, RoutineNotes, escTakenAbove } = await import('../src/renderer/src/components/Conversation')

const memory = (id: string, text: string, state: Memory['state'] = 'active'): Memory => ({ id, scope: 'global', text, state, origin: 'agent', messageIds: [], createdAt: 1, confirmedAt: 1 })
const routine = (id: string, name: string): Routine => ({ id, name, agentId: 'a1', conversationId: 'dm', prompt: '', schedule: { days: [1], time: '09:00' }, enabled: false, createdAt: 1 }) as Routine

let root: Root
beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

const show = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(node))
}
const text = (): string => document.getElementById('root')!.textContent ?? ''
const pill = (): HTMLElement => document.querySelector('.note-pill') as HTMLElement
const click = async (el: Element): Promise<void> => {
  await act(async () => el.dispatchEvent(new window.Event('click', { bubbles: true })))
}
const button = (label: string): Element => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === label)
  if (!b) throw new Error(`no button "${label}"`)
  return b
}

describe('memories kept in a reply', () => {
  it('one memory is a pill that says so, without its text', async () => {
    memories = [memory('m1', 'O total do painel é ponderado')]
    await show(<MemoryNotes ids={['m1']} />)
    expect(pill().textContent).toBe('Guardou na memória')
    expect(text()).not.toContain('O total do painel é ponderado')
    expect(document.querySelector('.note-pop')).toBeNull()
  })

  it('several memories share one pill with their count', async () => {
    memories = [memory('m1', 'Primeira'), memory('m2', 'Segunda')]
    await show(<MemoryNotes ids={['m1', 'm2']} />)
    expect(document.querySelectorAll('.note-pill')).toHaveLength(1)
    expect(pill().textContent).toBe('Guardou 2 memórias')
  })

  it('a click opens the texts, each with its undo', async () => {
    memories = [memory('m1', 'Primeira'), memory('m2', 'Segunda')]
    await show(<MemoryNotes ids={['m1', 'm2']} />)
    await click(pill())
    const pop = document.querySelector('.note-pop')!
    expect(pop.textContent).toContain('Primeira')
    expect(pop.textContent).toContain('Segunda')
    const undos = [...pop.querySelectorAll('button')].filter((b) => b.textContent === 'Desfazer')
    expect(undos).toHaveLength(2)
    await click(undos[1]!)
    expect(undoMemory).toHaveBeenCalledWith('m2')
  })

  it('a forgotten or updated one shows struck, with no undo', async () => {
    memories = [memory('m1', 'Velha', 'archived'), memory('m2', 'Esquecida', 'forgotten')]
    await show(<MemoryNotes ids={['m1', 'm2']} />)
    expect(pill().textContent).toBe('Guardou 2 memórias')
    await click(pill())
    expect(document.querySelector('.note-pop__item--archived')?.textContent).toContain('Depois atualizada')
    expect(document.querySelector('.note-pop__item--forgotten')).not.toBeNull()
    expect(text()).not.toContain('Desfazer')
  })

  it('a forgotten one that had replaced another says the older one did not come back', async () => {
    memories = [{ ...memory('m1', 'Entrega às 11h', 'forgotten'), replaces: 'm0' }]
    await show(<MemoryNotes ids={['m1']} />)
    await click(pill())
    expect(document.querySelector('.note-pop__item--forgotten')?.textContent).toContain('A que ela substituiu não voltou')
  })

  it('when every one was forgotten, the pill says that', async () => {
    memories = [memory('m1', 'Esquecida', 'forgotten')]
    await show(<MemoryNotes ids={['m1']} />)
    expect(pill().textContent).toBe('Memória esquecida')
  })

  it('one waiting for a yes stays its own card, with Guardar and Descartar', async () => {
    memories = [memory('m1', 'Guardada'), memory('m2', 'Quer esta', 'pending')]
    await show(<MemoryNotes ids={['m1', 'm2']} />)
    expect(pill().textContent).toBe('Guardou na memória')
    expect(document.querySelector('.memory-chip--pending')?.textContent).toContain('Quer esta')
    await click(button('Guardar'))
    expect(decideMemory).toHaveBeenCalledWith('m2', true)
    await click(button('Descartar'))
    expect(decideMemory).toHaveBeenCalledWith('m2', false)
  })

  it('only pending ones: no pill at all', async () => {
    memories = [memory('m1', 'Quer esta', 'pending')]
    await show(<MemoryNotes ids={['m1']} />)
    expect(pill()).toBeNull()
    expect(text()).toContain('Quer guardar')
  })

  it('open, Esc closes the pill first, not the thread around it', async () => {
    memories = [memory('m1', 'Primeira')]
    await show(<MemoryNotes ids={['m1']} />)
    expect(escTakenAbove()).toBe(false)
    await click(pill())
    expect(escTakenAbove()).toBe(true)
    await act(async () => window.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' })))
    expect(document.querySelector('.note-pop')).toBeNull()
    expect(escTakenAbove()).toBe(false)
  })

  it('a memory that is gone leaves nothing', async () => {
    memories = []
    await show(<MemoryNotes ids={['m1']} />)
    expect(text()).toBe('')
  })
})

describe('routines scheduled in a reply', () => {
  it('a pill with the count; the click shows each one with Ver and Desfazer', async () => {
    routines = [routine('r1', 'Resumo do dia'), routine('r2', 'Issues')]
    await show(<RoutineNotes ids={['r1', 'r2']} />)
    expect(pill().textContent).toBe('Agendou 2 rotinas')
    expect(text()).not.toContain('Resumo do dia')
    await click(pill())
    expect(document.querySelector('.note-pop')?.textContent).toContain('Resumo do dia')
    await click(document.querySelectorAll('.note-pop button')[0]!)
    expect(navigate).toHaveBeenCalledWith({ kind: 'routines' })
    await click(document.querySelectorAll('.note-pop button')[1]!)
    expect(removeRoutine).toHaveBeenCalledWith('r1')
  })

  it('one routine', async () => {
    routines = [routine('r1', 'Resumo do dia')]
    await show(<RoutineNotes ids={['r1']} />)
    expect(pill().textContent).toBe('Agendou uma rotina')
  })

  it('a one-off that ran says so, and one given a new date after it ran is off', async () => {
    const ran = (id: string, date: string): Routine => ({ ...routine(id, id), schedule: { days: [], time: '09:00', once: true, date }, lastAt: 1 })
    routines = [ran('r1', '2020-01-01'), ran('r2', '2999-01-01')]
    await show(<RoutineNotes ids={['r1', 'r2']} />)
    await click(pill())
    expect([...document.querySelectorAll('.note-pop__item .muted')].map((x) => x.textContent?.split(' · ').at(-1))).toEqual(['já rodou', 'desligada'])
  })
})
