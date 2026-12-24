// Unticking a skill on an agent's page either takes effect or says why it can't (#791): a box that
// springs back with nothing on the screen reads as a broken page.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Person, Skill } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), saveSkill: vi.fn(async () => ({})), saveAgent: vi.fn(async () => {}), navigate: vi.fn(), ensureTuca: vi.fn(() => new Promise(() => {})) }
})
const { getState, saveSkill } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AgentPage } = await import('../src/renderer/src/components/Pages')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const agent = (id: string, name: string): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'ana' })
const iris = agent('a1', 'Iris')
const bob = agent('a2', 'Bob')
const forAll: Skill = { id: 'k1', name: 'testes', description: 'Quando testar', body: 'Rode os testes.', agents: [], state: 'active', createdAt: 0, updatedAt: 0 }

let root: Root
const show = async (agents: Agent[]): Promise<void> => {
  const base = getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', agents, skills: [forAll], connectors: [], tabs: { agent: 'canais' }, settings: { ...base.settings, engines: { ...base.settings.engines, claude: { installed: true, loggedIn: true } } } }
  await act(async () => root.render(<AgentPage id="a1" />))
}
const box = (): HTMLInputElement => {
  const label = [...document.querySelectorAll('label.check--skill')].find((l) => l.textContent?.includes('testes'))!
  return label.querySelector('input[type="checkbox"]') as unknown as HTMLInputElement
}
const untick = async (): Promise<void> => {
  const props = Object.entries(box()).find(([k]) => k.startsWith('__reactProps'))![1] as { onChange: (e: unknown) => void }
  await act(async () => props.onChange({ target: { checked: false } }))
}

beforeEach(() => (root = createRoot(document.getElementById('root')!)))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe("unticking a skill on an agent's page", () => {
  it('takes it off this agent when the team has others', async () => {
    await show([iris, bob])
    await untick()
    expect(saveSkill).toHaveBeenCalledWith(expect.objectContaining({ id: 'k1', agents: ['a2'] }))
  })

  // With no one else on the team, "everyone but this agent" is no one, and an empty list means
  // everyone again: the box can't be unticked here, the same as when this agent is the last to follow it.
  it("can't be done when this agent is the whole team, and the box says why", async () => {
    await show([iris])
    expect(box().hasAttribute('disabled')).toBe(true)
    expect(box().closest('label')?.getAttribute('title')).toContain('Só Iris usa')
  })

  it('shows what went wrong when the save is refused', async () => {
    vi.mocked(saveSkill).mockRejectedValueOnce(new Error("Error invoking remote method 'call': Error: Só quem administra pode mudar skills."))
    await show([iris, bob])
    await untick()
    expect(document.querySelector('.note--error')?.textContent).toBe('Só quem administra pode mudar skills.')
  })
})

// The Tuca follows skills too (kind 'tuca'): a skill for all reaches it, so the list "everyone but this
// agent" must count it, or unticking one agent takes the Tuca off in silence (#791).
describe("unticking a skill for all, with the Tuca on the team", () => {
  const tuca: Agent = { ...agent('t0', 'Tuca'), kind: 'tuca' }

  it('takes only this agent off, and keeps the others and the Tuca', async () => {
    await show([iris, bob, tuca])
    await untick()
    expect(saveSkill).toHaveBeenCalledWith(expect.objectContaining({ id: 'k1', agents: ['a2', 't0'] }))
  })

  it('leaves the box enabled when the Tuca is the only other one to follow it', async () => {
    await show([iris, tuca])
    expect(box().hasAttribute('disabled')).toBe(false)
    await untick()
    expect(saveSkill).toHaveBeenCalledWith(expect.objectContaining({ id: 'k1', agents: ['t0'] }))
  })
})
