// Configurações as a window: the menu's pages, a line that opens a page of its own and comes back, the search,
// the links written for an old tab, and the team's rules with whoever is out of them, which lead to that agent.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, location: { host: 'tucano.example.com' }, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let state: State
const listeners = new Set<() => void>()
const put = (p: Partial<State>): void => {
  state = { ...state, ...p }
  listeners.forEach((l) => l())
}
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  const { useSyncExternalStore } = await import('react')
  const watch = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
  return {
    ...real,
    getState: () => state,
    useStore: <T,>(select: (s: State) => T): T => select(useSyncExternalStore(watch, () => state)),
    setTab: (page: string, tab: string) => put({ tabs: { ...state.tabs, [page]: tab } }),
    updateSettings: vi.fn((p: object) => put({ settings: { ...state.settings, ...p } })),
    navigate: vi.fn()
  }
})
const store = await import('../src/renderer/src/store')
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { SettingsView } = await import('../src/renderer/src/components/Settings')
const { lentPage } = await import('../src/renderer/src/lent')
const { outOf } = await import('../src/renderer/src/components/TeamRules')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
const agent = (id: string, name: string, p: Partial<Agent> = {}): Agent => ({ id, name, handle: id, role: 'Atendimento', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, followsModel: true, followsLimit: true, ...p })

let root: Root
const show = async (p: Partial<State> = {}, settings: Partial<State['settings']> = {}): Promise<void> => {
  const base = real.getState()
  state = { ...base, ready: true, people: [ana], you: 'ana', agents: [agent('a1', 'Nina'), agent('a2', 'Theo')], connectors: [], tabs: {}, view: { kind: 'settings' }, ...p, settings: { ...base.settings, language: 'pt', defaultModel: 'sonnet', defaultLimit: 0, ...settings } } as State
  await act(async () => root.render(<SettingsView />))
}
const all = (s: string): Element[] => [...document.querySelectorAll(s)]
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
const pages = (): string[] => all('.set-menu__pages button').map((b) => b.textContent!)
const page = (name: string): Promise<void> => click(all('.set-menu__pages button').find((b) => b.textContent === name)!)
const line = (name: string): Element | undefined => all('.set-body .set-line').find((l) => l.querySelector('strong')?.textContent === name)
const title = (): string => document.querySelector('.set-head h2')!.textContent!
const search = async (value: string): Promise<void> => {
  const el = document.querySelector('.set-seek input')!
  const props = Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as { onChange: (e: unknown) => void }
  await act(async () => props.onChange({ target: { value } }))
}

beforeEach(() => (root = createRoot(document.getElementById('root')!)))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the window', () => {
  it('has one page for each thing, and a member only what is theirs', async () => {
    await show({ people: [ana, bia] })
    expect(pages()).toEqual(['Geral', 'Você', 'Regras do time', 'Modelos de IA', 'Computador', 'Celular', 'Pessoas', 'Seus dados', 'Avançado'])
    await show({ people: [ana, bia], you: 'bia' })
    expect(pages()).toEqual(['Geral', 'Pessoas', 'Avançado'])
  })

  it('a line with more behind it opens a page of its own, and comes back', async () => {
    await show()
    await page('Regras do time')
    await click(line('Regras por ação')!)
    expect(title()).toBe('Regras por ação')
    await click(document.querySelector('.set-head .icon-btn')!)
    expect(title()).toBe('Regras do time')
  })

  it('finds a setting by what a person calls it, and an agent by its name', async () => {
    await show()
    await search('HORARIO de silencio')
    await click(line('Horário de silêncio')!)
    expect(title()).toBe('Regras do time')
    await search('barra')
    await click(line('Na barra lateral')!)
    expect(title()).toBe('Na barra lateral')
    await search('nina')
    await click(line('Nina')!)
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'a1', back: 'settings' })
    await search('zzz')
    expect(document.querySelector('.set-none')!.textContent).toContain('zzz')
  })

  it('a link written for one subject lands on the page it is on now', async () => {
    await show({ tabs: { settings: 'aparencia' } })
    expect(title()).toBe('Cor e paisagem')
    await show({ tabs: { settings: 'whatsapp' } })
    expect(title()).toBe('WhatsApp')
  })
})

// The app's "Pick the agents" (Settings › Computer, under the server): it used to land on the connectors' shop.
describe('the computer to pick agents for', () => {
  const pc = (id: string, status: 'connected' | 'off', owner = 'ana') => ({ id, name: 'MacBook', url: `tucano-node://${id}?owner=${owner}`, status }) as unknown as State['connectors'][number]
  const at = (connectors: State['connectors']): string => lentPage({ connectors, people: [ana, bia], you: 'ana' })

  it('is mine that is connected, whatever old ones have its name', async () => {
    const connectors = [pc('old', 'off'), pc('now', 'connected'), pc('hers', 'connected', 'bia')]
    expect(at(connectors)).toBe('pc:now')
    await show({ connectors, tabs: { settings: 'computador', [real.SETTINGS_SUB]: at(connectors) } })
    expect(title()).toBe('MacBook')
    expect(all('.set-body .set-line strong').map((e) => e.textContent)).toEqual(expect.arrayContaining(['Nina', 'Theo']))
  })

  it('is the list when none, or more than one, is', () => {
    expect(at([pc('old', 'off')])).toBe('')
    expect(at([pc('a', 'connected'), pc('b', 'connected')])).toBe('')
  })
})

describe("the team's rules", () => {
  it('say who is out of them right under, and lead to that agent', async () => {
    await show({ agents: [agent('a1', 'Nina', { autonomy: 'careful' }), agent('a2', 'Theo')] })
    await page('Regras do time')
    const nina = line('Menos Nina')!
    expect(nina.textContent).toContain('Cuidadoso')
    await click(nina)
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'a1', back: 'settings' })
  })

  it('more than one is a line that opens the list', async () => {
    await show({ agents: [agent('a1', 'Nina', { modelId: 'opus', followsModel: undefined }), agent('a2', 'Theo', { modelId: 'haiku', followsModel: undefined }), agent('a3', 'Lia')] })
    await page('Modelos de IA')
    await click(line('Menos 2 agentes')!)
    expect(title()).toBe('Com modelo próprio')
    expect(all('.set-body .set-line strong').map((e) => e.textContent)).toEqual(['Nina', 'Theo'])
    expect(document.querySelector('.set-foot')!.textContent).toBe('Os outros seguem o time: Sonnet.')
  })

  it('a limit for the team is picked from a few, for each agent', async () => {
    await show()
    await page('Regras do time')
    await click([...line('Limite mensal')!.querySelectorAll('[role="radio"]')].find((o) => o.textContent!.includes('5 mi'))!)
    expect(store.updateSettings).toHaveBeenCalledWith({ defaultLimit: 5_000_000 })
  })

  it('the Tuca is never out of the limit, and an archived agent is out of nothing', () => {
    const list = [agent('t', 'Tuca', { kind: 'tuca', followsLimit: undefined }), agent('x', 'Velho', { archived: true, followsModel: undefined, autonomy: 'free' })]
    expect(outOf(list, { defaultModel: 'sonnet' }, 'limit')).toEqual([])
    expect(outOf(list, { defaultModel: 'sonnet' }, 'model')).toEqual([])
    expect(outOf(list, { defaultModel: 'sonnet' }, 'level')).toEqual([])
  })
})
