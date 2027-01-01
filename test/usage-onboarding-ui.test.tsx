// "Ajudar a melhorar o Tucano" on screen: the introduction's last screen asks it, ticked unless the person said
// no before or the computer asks not to be tracked; what the introduction kept goes only with a yes; and the
// switch in Settings. The core is a stand-in: what's sent to it is what's checked.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false }) })
Object.assign(window, { tucano: {} })
Object.assign(document, { oninput: null })

const calls: { method: string; params: unknown }[] = []
vi.mock('../src/renderer/src/rpc', () => ({
  call: async (method: string, params?: unknown) => void calls.push({ method, params })
}))
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, updateSettings: vi.fn(), openExternal: vi.fn(), toast: vi.fn() }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { PickView } = await import('../src/renderer/src/components/Intro')
const { UsageRow } = await import('../src/renderer/src/components/UsageSetting')
const { finishOnboarding, keptSteps, onboardingStep } = await import('../src/renderer/src/usage-onboarding')

const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const owner: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const state = (settings: Partial<Settings> = {}): State => ({ ...base, ready: true, people: [owner], you: 'ana', settings: { ...base.settings, language: 'pt', ...settings } }) as State

let root: Root
beforeEach(() => {
  setLang('pt')
  fake = state()
  calls.length = 0
  finishOnboarding(false, 'completo', undefined)
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

const render = async (node: React.ReactNode): Promise<void> => act(async () => root.render(node))
const box = (): HTMLInputElement => document.querySelector('.intro-share input') as unknown as HTMLInputElement
const click = async (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
const enter = (): Element => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Entrar')!

describe("the introduction's last screen", () => {
  it('asks with the box ticked, in the words agreed, with where to see what goes', async () => {
    const onEnter = vi.fn()
    await render(<PickView recommend="leve" onEnter={onEnter} />)
    const t = document.body.textContent ?? ''
    expect(t).toContain('Ajudar a melhorar o Tucano')
    expect(t).toContain('Manda como o app é usado: as telas e os botões que você usa, em ordem, o tema, os modelos de IA, o tipo do seu computador, quantas tarefas os agentes fazem e quais erros aparecem. Nunca o que você escreve, os nomes que você dá, arquivos ou quem você é.')
    expect(t).toContain('Ver tudo o que é enviado')
    expect(t).toContain('Dá pra mudar quando quiser em Ajustes.')
    expect(box().checked).toBe(true)
    await click([...document.querySelectorAll('.intro-share button')].find((b) => b.textContent === 'Ver tudo o que é enviado')!)
    expect(store.openExternal).toHaveBeenCalledWith('https://tucano.sh/privacidade#telemetria')
    await click(enter())
    expect(onEnter).toHaveBeenCalledWith('leve', expect.anything(), true)
  })

  it('unticked, says no', async () => {
    const onEnter = vi.fn()
    await render(<PickView recommend="completo" onEnter={onEnter} />)
    // Unticked as linkedom lets a test do it: the new state set, then the click React listens for.
    await act(async () => {
      Object.defineProperty(box(), 'checked', { configurable: true, value: false })
      box().dispatchEvent(new window.Event('click', { bubbles: true }))
    })
    await click(enter())
    expect(onEnter).toHaveBeenCalledWith('completo', expect.anything(), false)
  })

  it('seen again after a no, it starts unticked', async () => {
    fake = state({ telemetry: false })
    await render(<PickView recommend="completo" onEnter={vi.fn()} />)
    expect(box().checked).toBe(false)
  })

  it('with DO_NOT_TRACK, the box is off and says why', async () => {
    fake = state({ telemetryLock: 'do_not_track' })
    const onEnter = vi.fn()
    await render(<PickView recommend="completo" onEnter={onEnter} />)
    expect(box().checked).toBe(false)
    expect(box().disabled).toBe(true)
    expect(document.body.textContent).toContain('DO_NOT_TRACK')
    await click(enter())
    expect(onEnter).toHaveBeenCalledWith('completo', expect.anything(), false)
  })
})

describe('what the introduction kept', () => {
  it('goes nowhere on a no, and is gone', () => {
    onboardingStep('welcome', 'viewed')
    onboardingStep('welcome', 'next')
    finishOnboarding(false, 'leve', 'codex')
    expect(calls).toEqual([])
    expect(keptSteps()).toEqual([])
  })

  it('goes on a yes, with the way the person chose to see the app and the first agent’s harness', () => {
    onboardingStep('welcome', 'viewed')
    onboardingStep('welcome', 'next')
    onboardingStep('ai', 'viewed')
    finishOnboarding(true, 'leve', 'codex')
    expect(calls).toEqual([
      {
        method: 'trackUsage',
        params: {
          events: [
            { name: 'onboarding_step', props: { step: 'welcome', action: 'viewed', flow: 'leve' }, ago: expect.any(Number) },
            { name: 'onboarding_step', props: { step: 'welcome', action: 'next', flow: 'leve' }, ago: expect.any(Number) },
            { name: 'onboarding_step', props: { step: 'ai', action: 'viewed', flow: 'leve' }, ago: expect.any(Number) },
            { name: 'onboarding_completed', props: { flow: 'leve', engine: 'codex' }, ago: 0 }
          ]
        }
      }
    ])
    expect(keptSteps()).toEqual([])
  })
})

describe('the switch in Settings', () => {
  it('shows it on and turns it off', async () => {
    fake = state({ telemetry: true, telemetryOn: true })
    await render(<UsageRow />)
    const sw = document.querySelector('[role="switch"]')!
    expect(sw.getAttribute('aria-checked')).toBe('true')
    await click(sw)
    expect(store.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ telemetry: false }))
  })

  it('is off and locked where the environment keeps it off', async () => {
    fake = state({ telemetry: true, telemetryOn: false, telemetryLock: 'env' })
    await render(<UsageRow />)
    const sw = document.querySelector('[role="switch"]') as unknown as HTMLButtonElement
    expect(sw.getAttribute('aria-checked')).toBe('false')
    expect(sw.disabled).toBe(true)
    expect(document.body.textContent).toContain('TUCANO_TELEMETRY=off')
  })
})
