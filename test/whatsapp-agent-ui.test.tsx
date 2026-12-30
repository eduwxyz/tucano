// An agent's page says where it answers on WhatsApp ("Canais e skills"): with no number, one line that points to
// Configurações › Celular; with one, the contacts it has and how it answers each. A contact is added in one of three
// ways, chosen right there, and one that another agent already answers can only be added to read.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'
import { defaultSettings, type WhatsAppAccess, type WhatsAppChat, type WhatsAppNumber } from '../src/shared/whatsapp'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: (v: unknown) => navigate(v), saveAgent: vi.fn(async () => {}), ensureTuca: vi.fn(() => new Promise(() => {})) }
})
// The core, as the page reaches it: every method asked, and what each one answers.
let answers: Record<string, (p: unknown) => unknown> = {}
const call = vi.fn(async (method: string, p?: unknown): Promise<unknown> => (answers[method] ? answers[method](p) : ['harnessMcps', 'installedApps', 'openApps', 'vaultKeys', 'vaultLogins'].includes(method) ? [] : undefined))
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: unknown) => call(m, p), connect: vi.fn(), disconnect: vi.fn() }))
vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AgentPage } = await import('../src/renderer/src/components/Pages')

const owner: Person = { id: 'eu', name: 'Eduardo', role: 'owner', about: '' }
const agent = (id: string, name: string): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'eu' })
const iris = agent('a1', 'Iris')
const bob = agent('a2', 'Bob')
const ANA: WhatsAppChat = { id: '5511900000001@s.whatsapp.net', name: 'Ana', phone: '5511900000001' }
const BIA: WhatsAppChat = { id: '5511900000002@s.whatsapp.net', name: 'Bia', phone: '5511900000002' }
const FAMILIA: WhatsAppChat = { id: '120363000000000001@g.us', name: 'Família' }
const number = (access: WhatsAppAccess[] = [], chats: WhatsAppChat[] = []): WhatsAppNumber => ({
  id: 'n1', name: 'Loja', description: '', kind: 'qr', phone: '5511999990000', status: 'connected', settings: defaultSettings(), access, chats, sentToday: 0, newToday: 0, createdAt: 1
})

let root: Root
const show = async (numbers: WhatsAppNumber[]): Promise<void> => {
  let current = numbers
  answers = {
    whatsappState: () => ({ numbers: current }),
    whatsappChats: () => [ANA, BIA, FAMILIA],
    // The core keeps what it is given, and names the conversations the rows point to.
    whatsappSetAccess: (p) => {
      const { id, access } = p as { id: string; access: WhatsAppAccess[] }
      const chats = [ANA, BIA, FAMILIA].filter((c) => access.some((a) => a.chat === c.id))
      current = current.map((n) => (n.id === id ? { ...n, access, chats } : n))
      return current.find((n) => n.id === id)
    }
  }
  fake = { ...real.getState(), ready: true, people: [owner], you: 'eu', agents: [iris, bob], skills: [], connectors: [], tabs: { agent: 'canais' } } as State
  await act(async () => root.render(<AgentPage id="a1" />))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const section = (): Element | undefined => [...document.querySelectorAll('section.lgroup')].find((s) => s.querySelector('h2')?.textContent === 'Onde responde no WhatsApp')
const button = (label: string, within: Element | Document = document): HTMLButtonElement => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement
const contact = (name: string): HTMLButtonElement => [...document.querySelectorAll('[role="dialog"] button.member')].find((b) => b.querySelector('strong')?.textContent === name) as HTMLButtonElement
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const saved = (): WhatsAppAccess[][] => call.mock.calls.filter((c) => c[0] === 'whatsappSetAccess').map((c) => (c[1] as { access: WhatsAppAccess[] }).access)

beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe("where an agent answers on WhatsApp, on its page", () => {
  it('says in one line that no number is linked, and leads to Configurações › Celular', async () => {
    await show([])
    const box = section()!
    expect(box.textContent).toContain('Nenhum número de WhatsApp ligado ainda.')
    await click(button('Ligar em Configurações › Celular', box))
    expect(navigate).toHaveBeenCalledWith({ kind: 'settings' })
  })

  it.each([
    ['Manda sozinho', { level: 'reply', send: 'auto' }],
    ['Me pergunta antes', { level: 'reply', send: 'ask' }],
    ['Só ler', { level: 'read', send: 'ask' }]
  ] as const)('adds a contact that the agent then handles as "%s"', async (mode, expected) => {
    await show([number()])
    expect(section()!.textContent).toContain('Nenhum contato ou grupo neste número ainda.')
    await click(button('Adicionar contato ou grupo', section()!))
    const dialog = document.querySelector('[role="dialog"]')!
    // All three ways are in view when adding, and one of them is already picked.
    expect([...dialog.querySelectorAll('[role="radio"]')].map((b) => b.textContent)).toEqual(['Manda sozinho', 'Me pergunta antes', 'Só ler'])
    await click(button(mode, dialog))
    await click(contact('Ana'))
    await click(button('Liberar 1 conversa', dialog))
    expect(saved()).toEqual([[{ agentId: 'a1', chat: ANA.id, ...expected }]])
    // The contact shows on the page with the way it was added, and the pause is said in one line.
    const row = section()!.querySelector(`[data-chat="${ANA.id}"]`)!
    expect(row.textContent).toContain('Ana')
    expect(row.querySelector('[aria-checked="true"]')?.textContent).toBe(mode)
    expect(section()!.textContent).toContain('Se você responder pelo celular, Iris fica quieto 30 min')
  })

  it('changes how a contact is answered, and takes it off', async () => {
    await show([number([{ agentId: 'a1', chat: ANA.id, level: 'reply', send: 'ask' }], [ANA])])
    const row = (): Element => section()!.querySelector(`[data-chat="${ANA.id}"]`)!
    await click(button('Manda sozinho', row()))
    expect(saved().at(-1)).toEqual([{ agentId: 'a1', chat: ANA.id, level: 'reply', send: 'auto' }])
    await click(row().querySelector('button[aria-label="Tirar esta conversa"]')!)
    expect(saved().at(-1)).toEqual([])
  })

  it('adds a group, where the agent answers when called until it is told to answer every message', async () => {
    await show([number()])
    await click(button('Adicionar contato ou grupo', section()!))
    const dialog = document.querySelector('[role="dialog"]')!
    expect(contact('Família').textContent).toContain('Grupo')
    expect(dialog.textContent).not.toContain('só responde quando chamarem')
    await click(contact('Família'))
    expect(dialog.textContent).toContain('Em grupo, Iris só responde quando chamarem')
    await click(button('Liberar 1 conversa', dialog))
    expect(saved().at(-1)).toEqual([{ agentId: 'a1', chat: FAMILIA.id, level: 'reply', send: 'ask' }])
    const row = (): Element => section()!.querySelector(`[data-chat="${FAMILIA.id}"]`)!
    expect(row().textContent).toContain('Só quando chamarem')
    // The owner chats there too: that quiets nobody, so the line about it isn't shown.
    expect(section()!.textContent).not.toContain('Se você responder pelo celular')
  })

  it('warns about a group answered at every message with nobody looking', async () => {
    await show([number([{ agentId: 'a1', chat: FAMILIA.id, level: 'reply', send: 'auto', wake: 'every' }], [FAMILIA])])
    expect(section()!.textContent).toContain('responde sem te perguntar')
    expect(section()!.textContent).toContain('Se você responder pelo celular')
  })

  it('has no such warning where the agent waits to be called', async () => {
    await show([number([{ agentId: 'a1', chat: FAMILIA.id, level: 'reply', send: 'auto', wake: 'called' }], [FAMILIA])])
    expect(section()!.textContent).not.toContain('responde sem te perguntar')
  })

  it('offers a contact another agent answers only to read, and says who answers it', async () => {
    await show([number([{ agentId: 'a2', chat: ANA.id, level: 'reply', send: 'auto' }], [ANA])])
    await click(button('Adicionar contato ou grupo', section()!))
    const dialog = document.querySelector('[role="dialog"]')!
    // Picked to answer: Ana is taken by Bob, Bia is free.
    expect(dialog.querySelector('[role="radio"][aria-checked="true"] strong')!.textContent).toBe('Me pergunta antes')
    expect(contact('Ana').hasAttribute('disabled')).toBe(true)
    expect(contact('Ana').textContent).toContain('Responde: Bob')
    expect(contact('Bia').hasAttribute('disabled')).toBe(false)
    await click(contact('Ana'))
    expect(contact('Ana').getAttribute('aria-pressed')).toBe('false')
    // To read, Ana can be added.
    await click(button('Só ler', dialog))
    expect(contact('Ana').hasAttribute('disabled')).toBe(false)
    await click(contact('Ana'))
    await click(button('Liberar 1 conversa', dialog))
    expect(saved().at(-1)).toEqual([
      { agentId: 'a2', chat: ANA.id, level: 'reply', send: 'auto' },
      { agentId: 'a1', chat: ANA.id, level: 'read', send: 'ask' }
    ])
    // On the page, the row says who answers, and answering stays closed while Bob does.
    const row = section()!.querySelector(`[data-chat="${ANA.id}"]`)!
    expect(row.textContent).toContain('Quem responde: Bob')
    expect(button('Manda sozinho', row).hasAttribute('disabled')).toBe(true)
    expect(button('Me pergunta antes', row).hasAttribute('disabled')).toBe(true)
    expect(row.querySelector('[role="radio"][aria-checked="true"] strong')!.textContent).toBe('Só ler')
  })

  it('adds a contact by phone number on a number on Meta\'s official API, which has no contacts list', async () => {
    const cloud: WhatsAppNumber = { ...number(), kind: 'cloud', cloud: { phoneId: '1234567890', wabaId: '9876543210', webhook: { via: 'relay', state: 'ok' } } }
    await show([cloud])
    answers['whatsappChats'] = () => []
    await click(button('Adicionar contato', section()!))
    const dialog = document.querySelector('[role="dialog"]')!
    const input = [...dialog.querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === 'Adicionar pelo telefone') as HTMLInputElement
    let proto: object | null = Object.getPrototypeOf(input)
    let set: ((v: string) => void) | undefined
    while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
    // linkedom has no "input" event support React trusts: React's polyfill watches the focused field's keyup.
    const p = window.HTMLInputElement.prototype as unknown as { attachEvent?: () => void; detachEvent?: () => void }
    p.attachEvent ??= () => {}
    p.detachEvent ??= () => {}
    await act(async () => void input.dispatchEvent(new window.Event('focusin', { bubbles: true })))
    await act(async () => {
      set!.call(input, '+55 (21) 99999-0001')
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
      input.dispatchEvent(new window.Event('keyup', { bubbles: true }))
    })
    await click(button('Adicionar pelo telefone', dialog))
    expect(contact('+5521999990001').getAttribute('aria-pressed')).toBe('true')
    await click(button('Liberar 1 conversa', dialog))
    expect(saved().at(-1)).toEqual([{ agentId: 'a1', chat: '5521999990001@s.whatsapp.net', level: 'reply', send: 'ask' }])
  })

  it('is not shown to someone who is not an admin', async () => {
    await show([number()])
    fake = { ...fake, people: [{ ...owner, role: 'member' }] }
    await act(async () => root.render(<AgentPage id="a1" />))
    expect(section()).toBeUndefined()
  })
})
