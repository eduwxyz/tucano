// Under a message of mine that was edited, the way between its versions; and the field that sends it again
// (MessageMenu.tsx). Whether each may be done is src/shared/message-versions.ts's to say.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Conversation, Message, Person, Run } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), showVersion: vi.fn(async () => {}), editMessage: vi.fn(async () => {}) }
})
const { getState, showVersion, editMessage } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { Edited, EditMessage, MessageMenu } = await import('../src/renderer/src/components/MessageMenu')

const person = (id: string): Person => ({ id, name: id, role: id === 'ana' ? 'owner' : 'member', about: '', createdAt: 0 }) as unknown as Person
const mine: Message = { id: 'm', conversationId: 'dm', author: { kind: 'person', id: 'ana' }, text: 'o pedido chega na quinta', at: 10, editedAt: 20, version: { n: 2, of: 3 } }
const reply = (run: Partial<Run> = {}): Message => ({ id: 'r', conversationId: 'dm', author: { kind: 'agent', id: 'lia' }, text: 'Certo.', at: 21, run: { status: 'done', steps: [], replyTo: 'm', ...run } })
const after = (id: string): Message => ({ id: 'later', conversationId: 'dm', author: { kind: 'person', id }, text: 'e agora?', at: 30 })

let root: Root
const world = (rest: Message[], more: Partial<State> = {}): void => {
  fake = { ...getState(), ready: true, you: 'ana', people: [person('ana')], conversations: [{ id: 'dm', kind: 'dm', name: 'lia', members: ['lia'] } as Conversation], messages: { dm: [mine, ...rest] }, ...more }
}
const props = (el: Element): Record<string, (e: unknown) => unknown> => Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as Record<string, (e: unknown) => unknown>
const show = (el: React.ReactNode): Promise<void> => act(async () => root.render(el))
const byLabel = (label: string): Element | undefined => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent!.trim() === label)
const off = (label: string): boolean => !!props(byLabel(label)!)['disabled']
const click = (label: string): Promise<void> => act(async () => void props(byLabel(label)!)['onClick']!({}))

beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the versions of a message of mine', () => {
  it('are a click apart, and say which one is shown', async () => {
    world([reply()])
    await show(<Edited message={mine} />)
    expect(document.body.textContent).toContain('2/3')
    await click('Versão anterior')
    await click('Próxima versão')
    expect(vi.mocked(showVersion).mock.calls).toEqual([['m', 1], ['m', 3]])
  })

  it('stay put while an answer is being written, or once someone else wrote after it; not after me', async () => {
    world([reply({ status: 'working' })])
    await show(<Edited message={mine} />)
    expect([off('Versão anterior'), off('Próxima versão')]).toEqual([true, true])
    world([reply(), after('bruno')])
    await show(<Edited message={{ ...mine }} />)
    expect(off('Versão anterior')).toBe(true)
    world([reply(), after('ana')])
    await show(<Edited message={{ ...mine }} />)
    expect(off('Versão anterior')).toBe(false)
  })

  it("are not someone else's to change: it only says it was edited", async () => {
    world([reply()], { you: 'bruno' })
    await show(<Edited message={mine} />)
    expect(document.body.textContent).toBe('editada')
    expect(document.querySelectorAll('button')).toHaveLength(0)
  })
})

describe('editing', () => {
  it('is offered on the last thing I wrote, and on nothing before it', async () => {
    world([reply()])
    await show(<MessageMenu message={mine} alone onEdit={() => {}} />)
    expect(byLabel('Editar mensagem')).toBeDefined()
    world([reply(), after('ana')])
    await show(<MessageMenu message={{ ...mine }} alone onEdit={() => {}} />)
    expect(byLabel('Editar mensagem')).toBeUndefined()
  })

  it('says what was already done, and sends it even as it was', async () => {
    const done = vi.fn()
    world([reply({ steps: [{ id: '1', label: 'Consultou', detail: 'pedido 12', status: 'done', work: 'look' }, { id: '2', label: 'Aprovado', detail: 'Gmail · enviar e-mail', status: 'done' }] })])
    await show(<EditMessage message={mine} onDone={done} />)
    expect(document.body.textContent).toContain('não volta atrás: Aprovado: Gmail · enviar e-mail.')
    expect(document.body.textContent).not.toContain('pedido 12')
    await click('Enviar')
    expect(editMessage).toHaveBeenCalledWith('m', mine.text)
    expect(done).toHaveBeenCalled()
  })
})
