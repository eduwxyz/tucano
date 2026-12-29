// The card in the corner that invites whoever has the usage data off: who sees it (the owner, once, whether they
// said no before or were never asked), when (a few seconds in, never over another window or right after one), and
// what each answer saves. The core is a stand-in: what's sent to it is what's checked.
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
const { INVITE_AFTER_MS, INVITE_LATER_MS, UsageInvite } = await import('../src/renderer/src/components/UsageSetting')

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

const render = async (): Promise<void> => act(async () => root.render(<UsageInvite />))
const wait = async (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const card = (): Element | null => document.querySelector('.usage-invite')
const button = (name: string): Element => [...document.querySelectorAll('.usage-invite button')].find((b) => b.textContent === name)!
const click = async (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
const shown = async (s: State): Promise<boolean> => {
  fake = s
  await render()
  await wait(INVITE_AFTER_MS)
  return !!card()
}

describe('who is invited', () => {
  it('the owner of a Tucano that has it off, a few seconds after the app is up, told what goes and what never does', async () => {
    await render()
    expect(card()).toBeNull()
    await wait(INVITE_AFTER_MS)
    const t = card()?.textContent ?? ''
    expect(t).toContain('Ajuda a gente a melhorar o Tucano?')
    expect(t).toContain('as telas e os botões que você usa, em ordem')
    expect(t).toContain('Nunca o que você escreve, os nomes que você dá, arquivos ou quem você é.')
    expect([...document.querySelectorAll('.usage-invite > div button')].map((b) => b.textContent)).toEqual(['Agora não', 'Ligar'])
    expect(document.querySelector('.modal')).toBeNull()
  })

  it('also whoever said no in an earlier version', async () => {
    expect(await shown(state({ telemetry: false }))).toBe(true)
    expect(await shown(state({ telemetryAsked: true } as unknown as Partial<Settings>))).toBe(true)
  })

  const never: [string, State][] = [
    ['someone who is not the owner', state({}, 'bia')],
    ['whoever has it on, by the terms of today', state({ telemetry: true, telemetryTerms: 2, telemetryOn: true, telemetryFull: true })],
    ['where DO_NOT_TRACK keeps it off', state({ telemetryLock: 'do_not_track' })],
    ['where TUCANO_TELEMETRY=off keeps it off', state({ telemetryLock: 'env' })],
    ['whoever already answered it, the introduction or the switch', state({ telemetry: false, telemetryInvited: true })],
    ['during the introduction', state({ onboarding: { done: false } })]
  ]
  for (const [who, s] of never) it(`not ${who}`, async () => expect(await shown(s)).toBe(false))

  it('never over another window, nor right after it closes', async () => {
    const other = document.createElement('div')
    other.className = 'modal'
    document.body.appendChild(other)
    await render()
    await wait(INVITE_AFTER_MS)
    other.remove()
    await wait(INVITE_LATER_MS - 1_000)
    expect(card()).toBeNull()
    await wait(1_000)
    expect(card()).not.toBeNull()
  })
})

describe('what each answer saves', () => {
  it('"Ligar" turns it on', async () => {
    await shown(state())
    await click(button('Ligar'))
    expect(store.updateSettings).toHaveBeenCalledTimes(1)
    expect(store.updateSettings).toHaveBeenCalledWith({ telemetry: true, telemetryInvited: true, telemetryTerms: 2, telemetryTermsAsked: 2, telemetryOn: true, telemetryFull: true })
  })

  it('"Agora não" saves only that it was answered, and it is the last time', async () => {
    await shown(state())
    await click(button('Agora não'))
    expect(store.updateSettings).toHaveBeenCalledWith({ telemetryInvited: true })
    expect(await shown(state({ telemetryInvited: true }))).toBe(false)
  })
})

describe('whoever said yes to less', () => {
  const numbers = { telemetry: true, telemetryInvited: true, telemetryOn: true }
  it('is asked once about what goes now, and keeps sending only the numbers until they answer', async () => {
    expect(await shown(state(numbers))).toBe(true)
    const t = card()!.textContent!
    expect(t).toContain('Podemos ver também o caminho que você faz no app?')
    for (const said of ['os botões que você usa, em ordem', 'o nome dos modelos de IA', 'chip, memória e tela', 'continuam sem ir']) expect(t).toContain(said)
    expect(store.updateSettings).not.toHaveBeenCalled()
  })

  it('also on Tucano Pro, where it is on by the terms of the plan', async () => {
    expect(await shown(state({ telemetryOn: true }))).toBe(true)
  })

  it('"Só os números" leaves it as it was, for good', async () => {
    await shown(state(numbers))
    await click(button('Só os números'))
    expect(store.updateSettings).toHaveBeenCalledTimes(1)
    expect(store.updateSettings).toHaveBeenCalledWith({ telemetryTermsAsked: 2 })
    expect(await shown(state({ ...numbers, telemetryTermsAsked: 2 }))).toBe(false)
  })

  it('"Pode ver" is a yes to it all', async () => {
    await shown(state(numbers))
    await click(button('Pode ver'))
    expect(store.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ telemetry: true, telemetryTerms: 2, telemetryTermsAsked: 2 }))
  })

  it('is not someone who is not the owner', async () => expect(await shown(state(numbers, 'bia'))).toBe(false))
})
