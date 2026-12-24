// Bringing skills from Claude Code: a pack is ticked by the start of its name and comes in one go, and who follows
// a skill can be changed for everyone on the list, the Tuca included.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, LocalSkill, Skill } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window.HTMLElement.prototype, { scrollIntoView: () => {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const local = (name: string): LocalSkill => ({ source: `/skills/${name}/SKILL.md`, name, description: `Quando ${name}`, bodyLength: 10, origin: 'Claude Code', files: [], scripts: false })
let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), localSkills: vi.fn(async () => ['bmad-plan', 'bmad-build', 'resumo', 'em-uso'].map(local)), linkSkills: vi.fn(async () => ({ linked: 2, failed: [] })) }
})
const { getState, linkSkills } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AddFromTerminal } = await import('../src/renderer/src/components/skills/SkillImport')
const { AgentPicker } = await import('../src/renderer/src/components/skills/SkillPeople')

const agent = (id: string, name: string, more: Partial<Agent> = {}): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...more })
const used: Skill = { id: 'k1', name: 'em-uso', description: '', body: '', agents: [], state: 'active', source: '/skills/em-uso/SKILL.md', createdAt: 0, updatedAt: 0 }

let root: Root
const props = (el: Element): Record<string, (e: unknown) => void> => Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as Record<string, (e: unknown) => void>
const click = (el: Element | undefined): Promise<void> => act(async () => props(el!)['onClick']!({}))
const button = (text: string): Element | undefined => [...document.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)

beforeEach(() => {
  root = createRoot(document.getElementById('root')!)
  fake = { ...getState(), ready: true, skills: [used], agents: [agent('a1', 'Iris'), agent('a2', 'Bob'), agent('t', 'Tuca', { kind: 'tuca' })] }
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('finding existing skills', () => {
  const closed = vi.fn()
  const open = (): Promise<void> => act(async () => root.render(<AddFromTerminal onClose={closed} />))
  const search = (q: string): Promise<void> => act(async () => props(document.querySelector('.search__input input')!)['onChange']!({ target: { value: q } }))

  it('a pack found by the start of its name comes in one go', async () => {
    await open()
    await search('bmad-')
    await click(button('Marcar as 2'))
    await click(button('Continuar'))
    await click(button('Usar 2 skills'))
    expect(linkSkills).toHaveBeenCalledWith(['/skills/bmad-plan/SKILL.md', '/skills/bmad-build/SKILL.md'], [])
    expect(closed).toHaveBeenCalled()
  })

  it('what was ticked stays while the search changes, and one in use is not offered again', async () => {
    await open()
    await search('resumo')
    await click(document.querySelector('.skill-add__item')!)
    await search('')
    expect(document.querySelectorAll('.skill-add__item[aria-checked="true"]:not([disabled])')).toHaveLength(1)
    expect(document.querySelector('.skill-add__foot')!.textContent).toContain('1 marcada')
    await click(button('Marcar as 3'))
    expect(document.querySelector('.skill-add__foot')!.textContent).toContain('3 marcadas')
  })

  it('says which could not come, and leaves only those ticked', async () => {
    vi.mocked(linkSkills).mockResolvedValueOnce({ linked: 1, failed: [{ source: '/skills/bmad-plan/SKILL.md', error: 'Já existe uma skill chamada bmad-plan.' }] })
    closed.mockClear()
    await open()
    await search('bmad-')
    await click(button('Marcar as 2'))
    await click(button('Continuar'))
    await click(button('Usar 2 skills'))
    expect(document.querySelector('.skill-add__failed')!.textContent).toBe('bmad-plan: Já existe uma skill chamada bmad-plan.')
    expect(button('Usar')).toBeTruthy()
    expect(closed).not.toHaveBeenCalled()
  })
})

describe('who follows a skill', () => {
  const changed = vi.fn()
  const pill = (name: string): Element | undefined => [...document.querySelectorAll('.agent-pill')].find((b) => b.textContent!.includes(name))

  it("the Tuca can be taken off one he proposed", async () => {
    await act(async () => root.render(<AgentPicker value={['t', 'a1', 'a2']} onChange={changed} />))
    await click(pill('Tuca'))
    expect(changed).toHaveBeenCalledWith(['a1', 'a2'])
  })

  it('one who is gone does not hold a place no one can untick', async () => {
    await act(async () => root.render(<AgentPicker value={['gone', 'a1']} onChange={changed} />))
    await click(pill('Bob'))
    expect(changed).toHaveBeenCalledWith(['a1', 'a2'])
  })
})
