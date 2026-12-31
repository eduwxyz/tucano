// The routine's form: its name is its title, the agent is picked by the face (a list past eight of them), and
// who sees it and where it posts is folded in one line that says it, open by itself while a room is missing.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, Element: window.Element, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { RoutinesPage } = await import('../src/renderer/src/components/Routines')
const { bodyOf } = await import('../src/renderer/src/components/skills/SkillPage')

const agent = (id: string, name: string): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const people: Person[] = [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }, { id: 'bia', name: 'Bia', role: 'member', about: '' }]
const room = (id: string, p: Partial<Conversation> = {}): Conversation => ({ id, kind: 'channel', name: id, members: ['a1', 'a2'], ...p }) as Conversation

let root: Root
const open = async (s: Partial<State> = {}): Promise<void> => {
  fake = { ...getState(), ready: true, people, you: 'ana', agents: [agent('a1', 'Lia'), agent('a2', 'Theo')], conversations: [room('geral'), room('par', { pair: true, people: [{ id: 'ana' }, { id: 'bia' }] } as Partial<Conversation>)], routines: [], messages: {}, connectors: [], ...s } as State
  await act(async () => root.render(<RoutinesPage />))
  await click([...document.querySelectorAll('button')].find((b) => /^Nova rotina$/.test(b.textContent!.trim()))!)
}
const click = async (b: Element): Promise<void> => {
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 10)))
}
const line = (): string => document.querySelector('.more-box__sub')!.textContent!

beforeEach(() => (root = createRoot(document.getElementById('root')!)))
afterEach(async () => act(async () => root.unmount()))

it('is named in its title, and its agent is picked by the face', async () => {
  await open()
  expect(document.querySelector('.routine-form .form-title')!.getAttribute('placeholder')).toBe('Nome da rotina')
  const faces = [...document.querySelectorAll('.agent-face')]
  expect(faces.map((f) => f.getAttribute('aria-checked'))).toEqual(['true', 'false'])
  expect(line()).toBe('Só pra mim · na DM com Lia')
  await click(faces[1]!)
  expect([...document.querySelectorAll('.agent-face')].map((f) => f.getAttribute('aria-checked'))).toEqual(['false', 'true'])
  expect(line()).toBe('Só pra mim · na DM com Theo')
})

it('says it posts in the channel once it is the channel’s, and never offers a conversation between two people', async () => {
  await open()
  await click([...document.querySelectorAll('.more-box [role="radio"]')].find((b) => b.textContent === 'Do canal')!)
  expect(line()).toBe('Do canal · em #geral')
  expect(document.querySelector('.routine-form')!.textContent).not.toContain('#par')
})

it('shows a list instead of the faces when there are many', async () => {
  await open({ agents: Array.from({ length: 9 }, (_, i) => agent(`a${i}`, `Agente ${i}`)) })
  expect(document.querySelector('.agent-faces')).toBeNull()
  expect(document.querySelector('.routine-form [role="combobox"]')).not.toBeNull()
})

it("a skill's recipe loses only a first heading that repeats its name", () => {
  expect(bodyOf({ name: 'Ler o banco', body: '# Ler o banco\n\nTabelas e nomes.' }).trim()).toBe('Tabelas e nomes.')
  expect(bodyOf({ name: 'Ler o banco', body: '# Cuidados\n\nTabelas.' })).toBe('# Cuidados\n\nTabelas.')
  expect(bodyOf({ name: 'Ler o banco', body: '' })).toBe('')
})
