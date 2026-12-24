// The top of an agent's page: the name, the role and the @handle are typed there, the face opens how it looks,
// and whoever may only look finds nothing to change. Also the channels, turned on and off by a press, without
// the conversations between two people.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), saveAgent: vi.fn(async () => {}), openDm: vi.fn(async () => {}) }
})
const { getState, saveAgent, openDm } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AgentPage } = await import('../src/renderer/src/components/Pages')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: 'Engenharia', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'ana' }
const room = (id: string, p: Partial<Conversation> = {}): Conversation => ({ id, kind: 'channel', name: id, members: [], ...p }) as Conversation

let root: Root
const show = async (node: React.ReactNode, s: Partial<State> = {}, tab = 'perfil'): Promise<void> => {
  const base = getState()
  fake = { ...base, ready: true, people: [ana, bia], you: 'ana', agents: [lia], connectors: [], conversations: [], tabs: { agent: tab }, ...s } as State
  await act(async () => root.render(node))
}
const field = (label: string): HTMLInputElement => document.querySelector(`.agent-hero input[aria-label="${label}"]`)!
const type = async (el: Element, value: string): Promise<void> => {
  const props = Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as { onChange: (e: unknown) => void }
  await act(async () => props.onChange({ target: { value } }))
}
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))

beforeEach(() => (root = createRoot(document.getElementById('root')!)))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

it('says who it is, with a way to talk to it', async () => {
  await show(<AgentPage id="a1" />)
  expect([field('Nome').value, field('Papel').value, field('@handle').value]).toEqual(['Lia', 'Engenharia', 'lia'])
  expect(document.querySelector('.agent-hero h1')!.textContent).toBe('Lia')
  await click([...document.querySelectorAll('.agent-hero .btn')].find((b) => b.textContent!.includes('Conversar'))!)
  expect(openDm).toHaveBeenCalledWith('a1')
})

it("a new agent's @handle follows its name until one is typed; an @ or a space typed in it is dropped", async () => {
  await show(<AgentPage draft={{ ...lia, id: 'new1', name: '', handle: '' }} />)
  await type(field('Nome'), 'Rui Alves')
  expect(field('@handle').value).toBe('ruialves')
  await type(field('@handle'), '@Rui x')
  expect(field('@handle').value).toBe('ruix')
  await type(field('Nome'), 'Rui Costa')
  expect(field('@handle').value).toBe('ruix')
})

it('a taken @handle says so right under it', async () => {
  await show(<AgentPage id="a1" />, { agents: [lia, { ...lia, id: 'a2', name: 'Theo', handle: 'theo' }] })
  await type(field('@handle'), 'theo')
  expect(document.querySelector('.agent-hero .field__error')!.textContent).toContain('theo')
  expect(field('@handle').getAttribute('aria-invalid')).toBe('true')
})

it('the face opens how it looks, and a color picked there is saved', async () => {
  await show(<AgentPage id="a1" />)
  expect(document.querySelector('.agent-hero__look')).toBeNull()
  await click(document.querySelector('.agent-hero__face')!)
  await click(document.querySelector('.agent-hero__look .swatch.c-rose')!)
  await act(async () => new Promise((r) => setTimeout(r, 10)))
  expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ color: 'rose' }), [])
  expect(document.querySelector('.agent-hero')!.className).toContain('c-rose')
})

it('someone who only looks has nothing to change there', async () => {
  await show(<AgentPage id="a1" />, { you: 'bia' })
  expect([...document.querySelectorAll('.agent-hero input')].every((i) => (i as HTMLInputElement).disabled)).toBe(true)
  expect(document.querySelector('.agent-hero button.agent-hero__face')).toBeNull()
})

it('puts it in a channel, and takes it out, by a press; a conversation between two people is no channel', async () => {
  await show(<AgentPage id="a1" />, { conversations: [room('geral', { members: ['a1'] }), room('dados'), room('par', { pair: true, members: ['a1'], people: [{ id: 'ana' }, { id: 'bia' }] } as Partial<Conversation>)] }, 'canais')
  const picks = [...document.querySelectorAll('.room-pick')]
  expect(picks.map((p) => [p.textContent, p.getAttribute('aria-checked')])).toEqual([['geral', 'true'], ['dados', 'false']])
  await click(picks[1]!)
  await act(async () => new Promise((r) => setTimeout(r, 10)))
  expect(saveAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), ['geral', 'dados'])
})
