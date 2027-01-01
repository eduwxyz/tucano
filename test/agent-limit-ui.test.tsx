// An agent comes with no monthly limit: a switch puts one on, and only then the figure shows. No more
// "0 means no limit" in a number field.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), saveAgent: vi.fn(async () => {}), navigate: vi.fn(), ensureTuca: vi.fn(() => new Promise(() => {})) }
})
const { getState, saveAgent } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AgentPage } = await import('../src/renderer/src/components/Pages')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'ana' }

let root: Root
const show = async (node: React.ReactNode, agents = [lia], tab = 'ferramentas'): Promise<void> => {
  const base = getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', agents, connectors: [], tabs: { agent: tab }, settings: { ...base.settings, engines: { ...base.settings.engines, claude: { installed: true, loggedIn: true } } } }
  await act(async () => root.render(node))
}
const wait = (ms: number): Promise<void> => act(async () => new Promise((r) => setTimeout(r, ms)))
const flip = async (label: string): Promise<void> => {
  const sw = document.querySelector(`[role="switch"][aria-label="${label}"]`)!
  await act(async () => void sw.dispatchEvent(new window.Event('click', { bubbles: true })))
}

beforeEach(() => (root = createRoot(document.getElementById('root')!)))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

const limitField = (): HTMLInputElement | null => document.querySelector('input[aria-label="Limite mensal (milhões de tokens)"]')
const line = (): Element => [...document.querySelectorAll('.set-line')].find((l) => l.querySelector('strong')?.textContent === 'Limite mensal')!
const pick = async (name: string): Promise<void> => {
  const option = [...line().querySelectorAll('[role="radio"]')].find((o) => o.querySelector('strong')!.textContent === name)!
  await act(async () => void option.dispatchEvent(new window.Event('click', { bubbles: true })))
  await wait(10)
}

describe("an agent's monthly limit", () => {
  it('following the team with none, says so and shows no figure', async () => {
    await show(<AgentPage id="a1" />, [{ ...lia, followsLimit: true }], '')
    expect(limitField()).toBeNull()
    expect(line().textContent).toContain('Segue o time')
    expect(line().querySelector('.pill-pick__btn')!.textContent).toBe('Sem limite')
  })

  it('a figure picked is its own', async () => {
    await show(<AgentPage id="a1" />, [{ ...lia, followsLimit: true }], '')
    await pick('5 mi de tokens')
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', limit: 5_000_000, followsLimit: false }), [])
    expect(line().textContent).toContain('Só de Lia')
  })

  it('another amount starts at 2 million, typed on the line', async () => {
    await show(<AgentPage id="a1" />, [{ ...lia, followsLimit: true }], '')
    await pick('Outro valor…')
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', limit: 2_000_000 }), [])
    expect(limitField()!.value).toBe('2')
  })

  it('going back to the team takes the team’s', async () => {
    await show(<AgentPage id="a1" />, [{ ...lia, limit: 5_000_000 }], '')
    expect(line().textContent).toContain('Só de Lia')
    await pick('Seguir o time')
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', limit: 0, followsLimit: true }), [])
  })

  it('on a new agent, the switch puts one on, starting at 2 million', async () => {
    await show(<AgentPage draft={{ ...lia, id: 'new1', name: 'Bia', handle: 'bia' }} />, [lia], '')
    expect(limitField()).toBeNull()
    expect(document.body.textContent).toContain('Sem limite: Bia usa o quanto precisar.')
    await flip('Pôr limite no mês')
    expect(limitField()!.value).toBe('2')
  })
})
