// The panels on screen (Panels.tsx, PanelCard.tsx): to whom and at which moment one shows, a form walked by its options,
// and what is told to the core. The core is a stand-in.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEMPLATES } from '../src/panels-page/templates'
import { setLang } from '../src/shared/lang'
import { panelIn, type PanelView } from '../src/shared/panels'
import type { Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false }) })
Object.assign(window, { tucano: {} })
Object.assign(document, { hasFocus: () => true, oninput: null })

const calls: [string, Record<string, unknown>][] = []
let due: PanelView | null
let fails = ''
vi.mock('../src/renderer/src/rpc', () => ({
  call: async (method: string, params: Record<string, unknown>) => {
    calls.push([method, params])
    if (method === 'answerPanel' && fails) throw new Error(fails)
    return method === 'panel' ? due : undefined
  }
}))
let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, openExternal: vi.fn(), navigate: vi.fn(), setTab: vi.fn(), toast: vi.fn() }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { PANEL_ASK_MS, PANEL_FIRST_MS, Panels } = await import('../src/renderer/src/components/Panels')
const { GOODBYE_MS } = await import('../src/renderer/src/components/PanelCard')

const named = (name: string): PanelView => panelIn(TEMPLATES.find((t) => t.name === name)!.panel, 'pt')
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
const state = (settings: Partial<Settings> = {}, you = 'ana'): State => ({ ...base, ready: true, people: [ana, bia], you, settings: { ...base.settings, language: 'pt', onboarding: { done: true }, ...settings } }) as State

let root: Root
beforeEach(() => {
  vi.useFakeTimers()
  setLang('pt')
  fake = state()
  due = named('App no celular')
  fails = ''
  calls.length = 0
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  for (const el of document.querySelectorAll('.other')) el.remove()
  vi.useRealTimers()
  vi.clearAllMocks()
})
const wait = async (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const show = async (): Promise<void> => {
  await act(async () => root.render(<Panels />))
  await wait(PANEL_FIRST_MS)
}
const card = (): Element | null => document.querySelector('.panel-card')
const press = async (name: string): Promise<void> => {
  const b = [...document.querySelectorAll('.panel-card button')].find((x) => x.textContent === name || x.getAttribute('aria-label') === name)!
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
}
const told = (method: string): unknown[] => calls.filter(([m]) => m === method).map(([, p]) => p)
const over = (html: string): Element => {
  const el = document.createElement('div')
  el.className = 'other'
  el.innerHTML = html
  document.body.appendChild(el)
  return el
}

describe('whether it shows', () => {
  it('to the owner, a while after the app opens, and the core is told', async () => {
    await act(async () => root.render(<Panels />))
    await wait(PANEL_FIRST_MS - 1)
    expect(calls).toEqual([])
    await wait(1)
    expect(card()?.textContent).toContain('Já tem o Tucano no celular?')
    expect(told('panelWent')).toEqual([{ id: 'app-celular', what: 'shown' }])
  })
  const never: [string, () => State][] = [
    ['someone who is not the owner', () => state({}, 'bia')],
    ['whoever turned them off', () => state({ surveys: false })],
    ['during the introduction', () => state({ onboarding: { done: false } })]
  ]
  for (const [who, s] of never)
    it(`not ${who}: nothing is even asked`, async () => {
      fake = s()
      await show()
      expect(calls).toEqual([])
    })
  for (const [what, html] of [['a window is open', '<div class="modal"></div>'], ['an approval waits', '<div class="approval--pending"></div>']] as const)
    it(`waits while ${what}`, async () => {
      const other = over(html)
      await show()
      expect(card()).toBeNull()
      other.remove()
      await wait(2_000)
      expect(card()).not.toBeNull()
    })
  it('none now, it asks again later', async () => {
    due = null
    await show()
    due = named('Beta do Android')
    await wait(PANEL_ASK_MS)
    expect(card()?.textContent).toContain('antes de todo mundo')
  })
})

describe('a form', () => {
  it('goes where the option leads, tells each answer, and leaves by itself at the end', async () => {
    due = named('Problema no computador')
    await show()
    expect(document.querySelector('.panel-shade [role="dialog"]')).not.toBeNull()
    await press('Já resolvi')
    expect(told('answerPanel')).toEqual([{ id: 'rodar-na-nuvem', step: 'como', value: ['ok'], lang: 'pt' }])
    expect(card()?.textContent).toContain('A gente lê tudo que chega.')
    await wait(GOODBYE_MS)
    expect(card()).toBeNull()
    expect(told('panelWent').at(-1)).toEqual({ id: 'rodar-na-nuvem', what: 'finished' })
  })
  it('a button opens the site in the browser, and another a screen of the app', async () => {
    due = named('Problema no computador')
    await show()
    await press('Quero tentar na nuvem')
    await press('Ver os planos')
    expect(store.openExternal).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/tucano\.sh\//))
    expect(told('answerPanel').at(-1)).toMatchObject({ step: 'nuvem', value: ['go:link'] })
  })
  it('the way to connect a phone', async () => {
    await show()
    await press('Quero no iPhone')
    expect(document.querySelector('.panel-card__qr svg')).not.toBeNull()
    await press('Já instalei, conectar')
    expect(store.setTab).toHaveBeenCalledWith('settings', 'conexoes')
    expect(card()).toBeNull()
  })
  it('an answer that did not go says so, and the form goes on', async () => {
    fails = 'Não consegui enviar a sua resposta.'
    await show()
    await press('Já uso')
    expect(store.toast).toHaveBeenCalledWith(fails)
    expect(card()?.textContent).toContain('Combinado!')
  })
  it('the X closes it with no answer', async () => {
    await show()
    await press('Fechar')
    expect(card()).toBeNull()
    expect(told('answerPanel')).toEqual([])
    expect(told('panelWent').at(-1)).toEqual({ id: 'app-celular', what: 'closed' })
  })
})
