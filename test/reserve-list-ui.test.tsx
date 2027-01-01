// More than one reserve model on an agent's page: added in order, each with its own account, and taken out.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, Agent, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const saved: Agent[] = []
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    saveAgent: vi.fn((a: Agent) => {
      saved.push(a)
      fake = { ...fake, agents: [a] }
      return Promise.resolve(a)
    }),
    ensureTuca: vi.fn(() => new Promise(() => {})),
    navigate: vi.fn()
  }
})
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AgentPage } = await import('../src/renderer/src/components/Pages')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const work: Account = { id: 'w1', engine: 'codex', name: 'Trabalho', loggedIn: true }
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'ana' }
const ready = { installed: true, loggedIn: true }

let root: Root
beforeEach(() => {
  saved.length = 0
  const base = getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', agents: [lia], connectors: [], tabs: { agent: 'modelo' }, settings: { ...base.settings, accounts: [work], engines: { ...base.settings.engines, claude: ready, codex: ready } } }
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

const text = (): string => document.body.textContent ?? ''
const press = async (el: Element | undefined | null): Promise<void> => {
  if (!el) throw new Error(`not found in: ${text()}`)
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 20)))
}
const button = (label: string): Element | undefined => [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === label || b.getAttribute('aria-label') === label)
const show = async (agent: Agent): Promise<void> => {
  fake = { ...fake, agents: [agent] }
  await act(async () => root.render(<AgentPage id="a1" />))
}

describe('the reserve models of an agent', () => {
  it('adds another one after the first: the same model on a login of its harness not used yet', async () => {
    await show({ ...lia, fallbackModelId: 'gpt-5.6-luna', fallbackAccountId: 'w1' })
    expect(text()).not.toContain('Reserva 2')
    await press(button('+ Outra reserva'))
    const last = saved.at(-1)!
    expect(last).toMatchObject({ fallbackModelId: 'gpt-5.6-luna', fallbackAccountId: 'w1', moreReserves: [{ modelId: 'gpt-5.6-luna' }] })
    await show(last)
    for (const shown of ['Reserva 1', 'Reserva 2', 'Conta da reserva 1']) expect(text()).toContain(shown)
  })

  it('takes one out, and the next moves up', async () => {
    await show({ ...lia, fallbackModelId: 'gpt-5.6-luna', fallbackAccountId: 'w1', moreReserves: [{ modelId: 'opus' }] })
    await press(button('Tirar a reserva 1'))
    expect(saved.at(-1)).toMatchObject({ fallbackModelId: 'opus', fallbackAccountId: undefined, moreReserves: undefined })
  })

  it('stops offering another at four', async () => {
    await show({ ...lia, fallbackModelId: 'gpt-5.6-luna', moreReserves: [{ modelId: 'opus' }, { modelId: 'haiku' }, { modelId: 'gpt-5.6-luna', accountId: 'w1' }] })
    expect(text()).toContain('Reserva 4')
    expect(button('+ Outra reserva')).toBeUndefined()
  })

  it('turned off, clears them all', async () => {
    await show({ ...lia, fallbackModelId: 'gpt-5.6-luna', moreReserves: [{ modelId: 'opus' }] })
    await press(document.querySelector('[role="switch"][aria-label="Modelo reserva"]'))
    expect(saved.at(-1)).toMatchObject({ fallbackModelId: undefined, moreReserves: undefined })
  })
})
