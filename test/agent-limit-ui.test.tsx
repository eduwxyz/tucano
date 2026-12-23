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

describe("an agent's monthly limit", () => {
  it('with none, says so and shows no figure', async () => {
    await show(<AgentPage id="a1" />, [lia], 'perfil')
    expect(limitField()).toBeNull()
    expect(document.querySelector('[role="switch"][aria-label="Pôr limite no mês"]')!.getAttribute('aria-checked')).toBe('false')
    expect(document.body.textContent).toContain('Sem limite: Lia usa o quanto precisar.')
  })

  it('the switch puts a limit on, starting at 2 million, and the figure shows', async () => {
    await show(<AgentPage id="a1" />, [lia], 'perfil')
    await flip('Pôr limite no mês')
    await wait(10)
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', limit: 2_000_000 }), [])
    expect(limitField()!.value).toBe('2')
  })

  it('turning it off takes the limit away', async () => {
    await show(<AgentPage id="a1" />, [{ ...lia, limit: 5_000_000 }], 'perfil')
    expect(limitField()!.value).toBe('5')
    await flip('Pôr limite no mês')
    await wait(10)
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', limit: 0 }), [])
    expect(limitField()).toBeNull()
  })
})

describe("an agent's delegation limits", () => {
  const fields = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.delegation-limits input')]
  const set = async (index: number, value: string): Promise<void> => {
    const input = fields()[index]!
    input.value = value
    await act(async () => void input.dispatchEvent(new window.Event('focusout', { bubbles: true })))
    await wait(10)
  }

  it('shows the defaults and warns about spending without a monthly ceiling', async () => {
    await show(<AgentPage id="a1" />, [lia], 'perfil')
    expect(fields().map((el) => el.value)).toEqual(['5', '12', '5'])
    expect(fields().map((el) => el.getAttribute('max'))).toEqual(['20', '50', '8'])
    expect(document.querySelector('.delegation-limits')?.textContent).toContain('Sem limite mensal de tokens')
    await flip('Pôr limite no mês')
    expect(document.querySelector('.delegation-limits')?.textContent).not.toContain('Sem limite mensal de tokens')
  })

  it('rejects out-of-range input, saves valid changes and can explicitly restore defaults', async () => {
    await show(<AgentPage id="a1" />, [{ ...lia, delegationLimits: { depth: 3 } }], 'perfil')
    await set(0, '2.5')
    await set(1, '51')
    await set(2, '0')
    expect(document.querySelector('.delegation-limits [role="alert"]')?.textContent).toContain('inteiros')
    expect(saveAgent).not.toHaveBeenCalled()
    expect(fields().map((el) => el.value)).toEqual(['5', '12', '3'])
    await set(0, '8')
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ delegationLimits: { perReply: 8, depth: 3 } }), [])
    await act(async () => void document.querySelector('.delegation-limits button')!.dispatchEvent(new window.Event('click', { bubbles: true })))
    await wait(10)
    expect(saveAgent).toHaveBeenLastCalledWith(expect.objectContaining({ delegationLimits: {} }), [])
    expect(fields().map((el) => el.value)).toEqual(['5', '12', '5'])
  })
})
