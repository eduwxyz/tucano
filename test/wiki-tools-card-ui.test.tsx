// The wiki's section lives on the Tools tab, with the level an agent may have of it: no access, read
// only, or read and write. Picking one saves right away, as the other controls on that tab do.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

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
const lia = (p: Partial<Agent> = {}): Agent => ({
  id: 'a1',
  name: 'Lia',
  handle: 'lia',
  role: '',
  color: 'sky',
  instructions: '',
  modelId: 'sonnet',
  effort: 'low',
  limit: 1_000_000,
  used: 0,
  grants: {},
  memory: 'auto',
  computer: false,
  archived: false,
  owner: 'ana',
  ...p
})

let root: Root
const render = async (agent: Agent, tab: string): Promise<void> => {
  fake = { ...getState(), ready: true, people: [ana], you: 'ana', agents: [agent], connectors: [], tabs: { agent: tab } }
  await act(async () => root.render(<AgentPage id="a1" />))
}
const wait = (ms: number): Promise<void> => act(async () => new Promise((r) => setTimeout(r, ms)))
const wikiCard = (): Element | undefined => [...document.querySelectorAll('section.lgroup')].find((s) => s.querySelector('h2')?.textContent === 'Wiki')
const levels = (): Element[] => [...(wikiCard()?.querySelectorAll('[role="radio"]') ?? [])]
const labels = (): string => levels().map((b) => b.textContent).join(' · ')
const picked = (): string => levels().filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.textContent).join()
const hint = (): string => wikiCard()?.querySelector('.lrow__sub')?.textContent ?? ''
const click = async (name: string): Promise<void> => {
  const b = levels().find((x) => x.textContent === name)!
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
}

beforeEach(() => {
  setLang('en')
  document.getElementById('root')!.innerHTML = ''
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the wiki section, on the Tools tab', () => {
  it('is there, with the three levels and the current one picked', async () => {
    await render(lia({ wiki: 'read' }), 'ferramentas')
    expect(wikiCard()).toBeTruthy()
    expect(labels()).toBe('No access · Read only · Read and write')
    expect(picked()).toBe('Read only')
    expect(hint()).toContain('the wiki curator is still the one who writes')
  })

  it('is not on the Memory tab any more', async () => {
    await render(lia({ wiki: 'read' }), 'memoria')
    expect(wikiCard()).toBeUndefined()
  })

  it('picks read and write, and saves it right away', async () => {
    await render(lia({ wiki: 'read' }), 'ferramentas')
    await click('Read and write')
    expect(picked()).toBe('Read and write')
    expect(hint()).toContain('wiki_write')
    await wait(10)
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', wiki: 'read_write' }), [])
  })

  it('turns it off again, and an unset agent reads', async () => {
    await render(lia({ wiki: 'none' }), 'ferramentas')
    expect(picked()).toBe('No access')
    await click('Read only')
    await wait(10)
    expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1', wiki: 'read' }), [])
    await render(lia({}), 'ferramentas')
    expect(picked()).toBe('Read only')
  })
})
