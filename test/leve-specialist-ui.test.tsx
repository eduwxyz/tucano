// A colleague who studies before working, in Leve (components/leve/Specialist.tsx): someone new made from what
// they'll do, with the study on (and off); the study's own page; the conversation while they study; an existing
// colleague made a specialist from their page, and what that page says once they are; the instructions they
// wrote, changed before applying them. The core is a stand-in: what's sent to it is what's checked.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Message, Settings, Skill, Specialty } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
// React reads typing from the input event only where the document says it has one (linkedom doesn't).
Object.assign(document, { oninput: null })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, navigate: (v: unknown) => navigate(v) }
})
const DRAFT = { name: 'Bia', role: 'Divulgação', area: 'divulgação no Instagram', topics: ['Ganchos', 'Frequência'] }
const call = vi.fn(async (method: string, p?: Record<string, unknown>): Promise<unknown> => {
  if (method === 'draftAgentFromJob') return DRAFT
  if (method === 'suggestSpecialtyTopics') return ['Atendimento por chat', 'Tom de voz']
  if (method === 'specializeAgent') return { area: p?.['area'], topics: [], sources: [], state: 'studying', startedAt: 1 }
  if (method === 'openDm') return `dm-${String(p?.['agentId'])}`
  return undefined
})
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: Record<string, unknown>) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { LeveNewColleague, LeveStudy } = await import('../src/renderer/src/components/leve/Specialist')
const { LeveConversation } = await import('../src/renderer/src/components/leve/Chat')
const { Colleague } = await import('../src/renderer/src/components/leve/Colleague')
const { LeveChange } = await import('../src/renderer/src/components/leve/Change')

const agent = (id: string, name: string, specialty?: Specialty): Agent => ({ id, name, handle: id, role: 'Atendimento', color: 'sky', instructions: 'Responde os clientes.', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...(specialty ? { specialty } : {}) }) as Agent
const STUDYING: Specialty = {
  area: 'divulgação no Instagram',
  topics: [
    { title: 'Ganchos', state: 'done', skillId: 'k1', sources: 3 },
    { title: 'Frequência', state: 'studying' },
    { title: 'O seu caso: Doces da Ana', state: 'pending', own: true }
  ],
  sources: [],
  state: 'studying',
  by: 'ana',
  threadId: 'root',
  startedAt: 1
}
const skill = (id: string, name: string, body: string): Skill => ({ id, name, description: '', body, agents: ['bia'], state: 'active' }) as unknown as Skill
const learned = skill('k1', 'bia-ganchos', '# Ganchos\n\n- Os três primeiros segundos decidem se a pessoa fica (https://a.example/x).\n- Pergunta no começo prende mais que afirmação (https://b.example/y).')
const dm: Conversation = { id: 'dm-bia', kind: 'dm', name: 'bia', members: ['bia'] }
// The study's thread in the DM: its root, the note, and the reply studying now (reading a page).
const thread: Message[] = [
  { id: 'root', conversationId: 'dm-bia', author: { kind: 'system' }, text: 'Especialização: divulgação no Instagram', at: 1 },
  { id: 'r1', conversationId: 'dm-bia', threadId: 'root', author: { kind: 'agent', id: 'bia' }, text: 'Lendo segredo do estudo', at: 2, run: { status: 'working', steps: [{ id: 's0', label: 'Pensou', detail: 'Claude Code · Sonnet', status: 'done' }, { id: 's1', label: 'Leu uma página', detail: 'https://www.sebrae.com.br/instagram', status: 'done' }] } } as Message
]

function state(p: Partial<State> = {}): State {
  const base = real.getState()
  return { ...base, ready: true, people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], you: 'ana', agents: [], conversations: [], messages: {}, approvals: [], routines: [], memories: [], skills: [], toasts: [], connectors: [], ...p, settings: { ...base.settings, viewMode: 'leve' } as Settings } as State
}

let root: Root
beforeEach(() => {
  setLang('pt')
  navigate.mockClear()
  call.mockClear()
  fake = state()
  root = createRoot(document.getElementById('root')!)
})
afterEach(() => act(() => root.unmount()))

const text = (): string => document.body.textContent ?? ''
const tick = (ms = 10): Promise<void> => act(async () => new Promise((r) => setTimeout(r, ms)))
const draw = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await tick()
}
const button = (has: string | RegExp): HTMLButtonElement => {
  const b = [...document.querySelectorAll('button')].find((x) => (typeof has === 'string' ? (x.textContent ?? '').trim() === has || x.getAttribute('aria-label') === has : has.test(x.textContent ?? '')))
  if (!b) throw new Error(`no button "${String(has)}": ${[...document.querySelectorAll('button')].map((x) => x.textContent || x.getAttribute('aria-label')).join(' | ')}`)
  return b as HTMLButtonElement
}
const click = async (b: Element): Promise<void> => {
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await tick()
}
// Typing as React sees it: the value set past React's own tracker, then the input event.
const type = async (input: Element, value: string): Promise<void> => {
  // linkedom gives an input with no type attribute an empty type, which React doesn't read typing from.
  if (input.tagName === 'INPUT' && !input.getAttribute('type')) input.setAttribute('type', 'text')
  let proto: object | null = Object.getPrototypeOf(input)
  let set: ((v: string) => void) | undefined
  while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => {
    set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const enter = async (input: Element): Promise<void> => {
  const e = new window.Event('keydown', { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'key', { value: 'Enter' })
  await act(async () => void input.dispatchEvent(e))
  await tick()
}
const calls = (method: string): Record<string, unknown>[] => call.mock.calls.filter(([m]) => m === method).map(([, p]) => p ?? {})

// What they'll do, sent: the Tucano drafts them.
async function drafted(): Promise<void> {
  await draw(<LeveNewColleague />)
  expect(text()).toContain('O que ele vai fazer?')
  await type(document.querySelector('#lv-job')!, 'Cuidar do Instagram da confeitaria')
  expect(button('Montar').disabled).toBe(false)
  await act(async () => void document.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
  await tick()
  expect(calls('draftAgentFromJob')).toEqual([{ job: 'Cuidar do Instagram da confeitaria' }])
}

describe('someone new in Leve, from what they will do', () => {
  it('is drafted with the study on and its topics as pills; one taken out, it is made and its study opens', async () => {
    await drafted()
    expect((document.querySelector('.lv-job__name') as HTMLInputElement).value).toBe('Bia')
    expect(text()).toContain('Antes de começar, Bia estuda')
    expect([...document.querySelectorAll('.spec-tag')].map((t) => t.textContent?.replace('×', '').trim())).toEqual(['Ganchos', 'Frequência', 'O seu caso'])
    await click(button('Tirar Frequência'))
    await click(button('Começar a estudar'))
    const [saved] = calls('saveAgent')
    const made = saved!['agent'] as Agent
    expect(made).toMatchObject({ name: 'Bia', role: 'Divulgação', handle: 'bia', instructions: 'Cuidar do Instagram da confeitaria', web: true })
    expect(calls('specializeAgent')).toEqual([{ id: made.id, area: 'divulgação no Instagram', topics: ['Ganchos'], sources: [] }])
    expect(navigate).toHaveBeenCalledWith({ kind: 'agent', id: made.id, study: true })
  })

  it('with the study off, is made with what was written and opens its conversation', async () => {
    await drafted()
    await click(document.querySelector('.lv-job__study [role=switch]')!)
    expect(text()).toContain('Bia começa já, com o que você escreveu.')
    expect(document.querySelector('.spec-tag')).toBeNull()
    await click(button('Começar a trabalhar'))
    expect(calls('saveAgent')).toHaveLength(1)
    expect(calls('specializeAgent')).toEqual([])
    expect(calls('openDm')).toEqual([{ agentId: (calls('saveAgent')[0]!['agent'] as Agent).id }])
  })

  it('keeps the conversation with the Tuca a click away', async () => {
    await draw(<LeveNewColleague />)
    await click(button('Prefiro contar pro Tuca'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'tuca', making: true })
  })
})

describe('the study, on its own page', () => {
  beforeEach(() => {
    fake = state({ agents: [agent('bia', 'Bia', STUDYING)], conversations: [dm], messages: { 'dm-bia': thread }, skills: [learned] })
  })

  it('says what it is reading by the site alone, each topic as it goes and what it learned', async () => {
    await draw(<LeveStudy id="bia" />)
    expect(text()).toContain('Bia está estudando')
    expect(document.querySelector('.lv-study__live')?.textContent).toBe('Lendo: sebrae.com.br')
    expect(text()).not.toContain('Claude Code')
    expect([...document.querySelectorAll('.study-item')].map((li) => li.className.replace('study-item ', ''))).toEqual(['is-done', 'is-studying', 'is-pending'])
    expect(text()).toContain('Os três primeiros segundos decidem se a pessoa fica.')
    expect(text()).toContain('1 de 3 temas')
  })

  it('takes one more thing to study, and stops to free them', async () => {
    await draw(<LeveStudy id="bia" />)
    const field = document.querySelector('.study-input input:not([type=file])')!
    await type(field, 'https://exemplo.com/guia')
    await enter(field)
    expect(calls('addToSpecialty')).toEqual([{ id: 'bia', text: 'https://exemplo.com/guia' }])
    await click(button('Parar e liberar'))
    expect(calls('stopSpecialty')).toEqual([{ id: 'bia' }])
  })

  it('once done, opens the conversation and keeps it studying weekly at a switch', async () => {
    fake = state({ agents: [agent('bia', 'Bia', { ...STUDYING, state: 'done', topics: STUDYING.topics.map((t) => ({ ...t, state: 'done' as const })) })], skills: [learned] })
    await draw(<LeveStudy id="bia" />)
    expect(text()).toContain('Bia terminou de estudar')
    expect(document.querySelector('.lv-study__live')).toBeNull()
    await click(document.querySelector('.lv-spec__weekly [role=switch]')!)
    expect(calls('setSpecialtyWeekly')).toEqual([{ id: 'bia', weekly: true }])
    await click(button('Conversar com Bia'))
    expect(calls('openDm')).toEqual([{ agentId: 'bia' }])
  })
})

describe('the conversation with a colleague still studying', () => {
  it('has a bar in place of the field, its study out of the way, and the way to watch it', async () => {
    fake = state({ agents: [agent('bia', 'Bia', STUDYING)], conversations: [dm], messages: { 'dm-bia': thread } })
    await draw(<LeveConversation id="dm-bia" />)
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.querySelector('.lv-studying-bar')?.textContent).toContain('Bia está estudando. A conversa abre quando terminar.')
    expect(text()).not.toContain('segredo do estudo')
    await click(button('Ver'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'bia', study: true })
  })

  it('once done, is a conversation again', async () => {
    fake = state({ agents: [agent('bia', 'Bia', { ...STUDYING, state: 'done' })], conversations: [dm], messages: {} })
    await draw(<LeveConversation id="dm-bia" />)
    expect(document.querySelector('.lv-studying-bar')).toBeNull()
    expect(document.querySelector('textarea')).not.toBeNull()
  })
})

describe('delegation limits in Leve', () => {
  it('shows the same controls to admins and leaves members without an editor', async () => {
    fake = state({ agents: [{ ...agent('lia', 'Lia'), delegationLimits: { open: 15 } }] })
    await draw(<Colleague id="lia" />)
    expect(document.querySelector('.delegation-limits')?.textContent).toContain('15 em aberto')
    fake = { ...fake, people: fake.people.map((p) => ({ ...p, role: 'member' })) }
    await draw(<Colleague id="lia" />)
    expect(document.querySelector('.delegation-limits')).toBeNull()
  })

  it('shows changed limits and the cost warning before approval', async () => {
    fake = state({ agents: [{ ...agent('lia', 'Lia'), limit: 0 }] })
    const proposal = { kind: 'agent' as const, id: 'p1', agentId: 'lia', changes: { delegationLimits: { depth: 4 } }, before: { delegationLimits: {} } }
    await draw(<LeveChange message={{ id: 'm1' } as Message} index={0} proposal={proposal} />)
    expect(document.body.textContent).toContain('Pedidos seguidos')
    expect(document.body.textContent).toContain('5 → 4')
    expect(document.body.textContent).toContain('Sem limite mensal de tokens')
    expect(document.body.textContent).toContain('só vale quando você confirmar')
  })
})

describe("a colleague's page", () => {
  it('specializes one who never studied: in what, the topics suggested, then its study', async () => {
    fake = state({ agents: [agent('lia', 'Lia')] })
    await draw(<Colleague id="lia" />)
    await click(button('Especializar'))
    expect(text()).toContain('Especializar Lia')
    expect((document.querySelector('.lv-sheet input') as HTMLInputElement).value).toBe('Atendimento')
    await tick(1_000) // the topics come a moment after the subject
    expect(calls('suggestSpecialtyTopics')).toEqual([{ area: 'Atendimento', role: 'Atendimento', instructions: 'Responde os clientes.' }])
    expect(text()).toContain('Tom de voz')
    await act(async () => void document.querySelector('.lv-sheet form, form.lv-sheet__box')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
    await tick()
    expect(calls('specializeAgent')).toEqual([{ id: 'lia', area: 'Atendimento', topics: ['Atendimento por chat', 'Tom de voz'], sources: [] }])
    expect(navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'lia', study: true })
  })

  it('while it studies, leads to the study in place of asking it something', async () => {
    fake = state({ agents: [agent('bia', 'Bia', STUDYING)], skills: [learned] })
    await draw(<Colleague id="bia" />)
    expect(() => button(/Pedir algo/)).toThrow()
    expect(() => button('Especializar')).toThrow()
    await click(button('Ver estudando'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'bia', study: true })
    expect(text()).toContain('Estudando divulgação no Instagram')
  })

  it('once a specialist, says in what with the topics it knows, once, and takes one more topic', async () => {
    fake = state({ agents: [agent('bia', 'Bia', { ...STUDYING, state: 'done', topics: STUDYING.topics.map((t) => ({ ...t, state: 'done' as const })) })], skills: [learned] })
    await draw(<Colleague id="bia" />)
    expect(text()).toContain('Especialista em divulgação no Instagram')
    expect([...document.querySelectorAll('.lv-spec__topic')].map((t) => t.textContent)).toEqual(['Ganchos', 'Frequência', 'O seu caso: Doces da Ana'])
    // What it studied isn't listed again under what it knows how to do.
    expect(text()).not.toContain('Bia ganchos')
    const field = document.querySelector('.lv-spec__more input:not([type=file])')!
    await type(field, 'Reels')
    await enter(field)
    expect(calls('addToSpecialty')).toEqual([{ id: 'bia', text: 'Reels' }])
    expect(navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'bia', study: true })
  })
})

describe('a specialist whose subject is too long to read after "em"', () => {
  it('is a specialist, plainly, with its topics below', async () => {
    const area = 'cuidar da divulgação da minha confeitaria no Instagram e do site'
    fake = state({ agents: [agent('bia', 'Bia', { ...STUDYING, area, state: 'done', topics: STUDYING.topics.map((t) => ({ ...t, state: 'done' as const })) })], skills: [learned] })
    await draw(<Colleague id="bia" />)
    expect(document.querySelector('.lv-spec__head b')?.textContent).toBe('Especialista')
    expect(document.querySelectorAll('.lv-spec__topic')).toHaveLength(3)
  })
})

describe('the instructions it wrote, at the end of the study', () => {
  it('reads without Markdown marks and is applied with the words changed in place', async () => {
    const bia = agent('bia', 'Bia')
    const message = {
      id: 'm1',
      conversationId: 'dm-bia',
      author: { kind: 'agent', id: 'bia' },
      text: 'Terminei de estudar.',
      at: 3,
      run: { status: 'done', steps: [], proposals: [{ kind: 'agent', agentId: 'bia', changes: { instructions: '**O que eu faço.** Cuido do Instagram.' }, before: { instructions: bia.instructions }, id: 'p1' }] }
    } as unknown as Message
    fake = state({ agents: [bia], messages: { 'dm-bia': [message] } })
    const p = message.run!.proposals![0]! as Extract<NonNullable<NonNullable<Message['run']>['proposals']>[number], { kind: 'agent' }>
    await draw(<LeveChange message={message} index={0} proposal={p} />)
    expect(document.querySelector('.lv-change__how')?.textContent).toBe('O que eu faço. Cuido do Instagram.')
    await click(button('Editar'))
    const field = document.querySelector('textarea.lv-change__edit') as HTMLTextAreaElement
    expect(field.value).toBe('O que eu faço. Cuido do Instagram.')
    await type(field, 'Cuido do Instagram e pergunto antes de postar.')
    await click(button('Pode mudar'))
    expect(calls('applyProposal')).toEqual([{ messageId: 'm1', index: 0, instructions: 'Cuido do Instagram e pergunto antes de postar.' }])
  })

  it('applied as written, goes without new words', async () => {
    const bia = agent('bia', 'Bia')
    const message = { id: 'm1', conversationId: 'dm-bia', author: { kind: 'agent', id: 'bia' }, text: '', at: 3, run: { status: 'done', steps: [], proposals: [{ kind: 'agent', agentId: 'bia', changes: { instructions: 'Cuido do Instagram.' }, id: 'p1' }] } } as unknown as Message
    fake = state({ agents: [bia] })
    await draw(<LeveChange message={message} index={0} proposal={message.run!.proposals![0] as never} />)
    await click(button('Pode mudar'))
    expect(calls('applyProposal')).toEqual([{ messageId: 'm1', index: 0 }])
  })
})
