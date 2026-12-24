// The one-time ask over the app for the usage data: who sees it (the owner of a Tucano that updated, and
// no one else), when (a few seconds in, never over another window), and what each answer saves. The core
// is a stand-in: what's sent to it is what's checked.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false }) })
Object.assign(window, { tucano: {} })

vi.mock('../src/renderer/src/rpc', () => ({ call: async () => undefined }))
let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, updateSettings: vi.fn() }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { ASK_AFTER_MS, UsageAsk } = await import('../src/renderer/src/components/UsageSetting')

const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
// An install that updated: no setting, the introduction behind it, off because nobody ever said.
const updated: Partial<Settings> = { onboarding: { done: true }, telemetryOn: false }
const state = (settings: Partial<Settings> = {}, you = 'ana'): State => ({ ...base, ready: true, people: [ana, bia], you, settings: { ...base.settings, language: 'pt', ...updated, ...settings } }) as State

let root: Root
beforeEach(() => {
  vi.useFakeTimers()
  setLang('pt')
  fake = state()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.clearAllMocks()
})

const render = async (): Promise<void> => act(async () => root.render(<UsageAsk />))
const wait = async (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const card = (): Element | null => document.querySelector('.usage-ask')
const button = (name: string): Element => [...document.querySelectorAll('.usage-ask button')].find((b) => b.textContent === name)!
const click = async (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))

describe('who is asked', () => {
  it("the owner of a Tucano that updated, a few seconds after the app is up, in the agreed words", async () => {
    await render()
    expect(card()).toBeNull()
    await wait(ASK_AFTER_MS)
    const t = card()?.textContent ?? ''
    expect(t).toContain('Ajuda a gente a melhorar o Tucano?')
    expect(t).toContain('Hoje a gente quase não sabe como o Tucano é usado: onde as pessoas travam, quais engines importam, o que mais quebra. Com os números de uso, cada versão nova corrige primeiro o que mais atrapalha você.')
    expect([...document.querySelectorAll('.usage-ask__col--yes li')].map((li) => li.textContent)).toEqual(['✓Quantos agentes, canais e rotinas você tem', '✓Quantas tarefas os agentes fazem, o tempo e os tokens', '✓Qual engine, modelo e tema', '✓Quais telas e botões você usa, e por quanto tempo', '✓Que tipo de erro apareceu', '✓País e cidade (o IP não é guardado)'])
    expect([...document.querySelectorAll('.usage-ask__col--no li')].map((li) => li.textContent)).toEqual(['✕O que você ou os agentes escrevem', '✕Nomes de agentes, canais e arquivos', '✕E-mail, telefone ou quem você é', '✕Senhas, chaves e logins'])
    expect([...document.querySelectorAll('.usage-ask__actions button')].map((b) => b.textContent)).toEqual(['Agora não', 'Ligar'])
    // No footnote: the owner asked for it out.
    expect(t).not.toContain('Ver tudo o que é enviado')
    expect(t).not.toContain('servidor nosso')
  })

  const never: [string, State][] = [
    ['someone who is not the owner', state({}, 'bia')],
    ['on Tucano Pro, where it is on by default', state({ telemetryOn: true })],
    ['where DO_NOT_TRACK keeps it off', state({ telemetryLock: 'do_not_track' })],
    ['where TUCANO_TELEMETRY=off keeps it off', state({ telemetryLock: 'env' })],
    ['once already asked', state({ telemetryAsked: true })],
    ['after a no on the introduction or in Settings', state({ telemetry: false })],
    ['after a yes', state({ telemetry: true, telemetryOn: true })],
    ['during the introduction', state({ onboarding: { done: false } })]
  ]
  for (const [who, s] of never)
    it(`not ${who}`, async () => {
      fake = s
      await render()
      await wait(ASK_AFTER_MS * 5)
      expect(card()).toBeNull()
    })

  it('never over another window: it waits for it to close', async () => {
    const other = document.createElement('div')
    other.className = 'modal'
    document.body.appendChild(other)
    await render()
    await wait(ASK_AFTER_MS * 3)
    expect(card()).toBeNull()
    other.remove()
    await wait(ASK_AFTER_MS)
    expect(card()).not.toBeNull()
  })
})

describe('what each answer saves', () => {
  it('"Ligar" turns it on', async () => {
    await render()
    await wait(ASK_AFTER_MS)
    await click(button('Ligar'))
    expect(store.updateSettings).toHaveBeenCalledTimes(1)
    expect(store.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ telemetry: true, telemetryAsked: true }))
    expect(card()).toBeNull()
  })

  it('"Agora não" saves only that it was asked, and it never asks again', async () => {
    await render()
    await wait(ASK_AFTER_MS)
    await click(button('Agora não'))
    expect(store.updateSettings).toHaveBeenCalledWith({ telemetryAsked: true })
    expect(card()).toBeNull()
    fake = state({ telemetryAsked: true })
    await render()
    await wait(ASK_AFTER_MS * 5)
    expect(card()).toBeNull()
  })

  it('Esc is "Agora não"', async () => {
    await render()
    await wait(ASK_AFTER_MS)
    const esc = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.defineProperty(esc, 'key', { value: 'Escape' })
    await act(async () => void window.dispatchEvent(esc))
    expect(store.updateSettings).toHaveBeenCalledWith({ telemetryAsked: true })
    expect(card()).toBeNull()
  })

  it('a click outside is "Agora não"', async () => {
    await render()
    await wait(ASK_AFTER_MS)
    const scrim = document.querySelector('.modal')!
    await act(async () => void scrim.dispatchEvent(new window.Event('mousedown', { bubbles: true })))
    expect(store.updateSettings).toHaveBeenCalledWith({ telemetryAsked: true })
  })
})
