// A refused Undo on Leve's receipt says why under its line, as Complete's button does (#1040): the core
// keeps the channels as they are, so a silent click would look like nothing happened.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Message, Proposal } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const undoProposal = vi.fn<(messageId: string, index?: number) => Promise<void>>()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, undoProposal }
})
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { LeveArranged } = await import('../src/renderer/src/components/leve/Message')

const agent = (id: string, name: string): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: 'x', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }) as Agent
const conversations: Conversation[] = [{ id: 'c1', kind: 'channel', name: 'general', members: ['max', 'nora'] }]
const card = (id: string, channelId: string, name: string): Proposal => ({ id, kind: 'members', channels: [{ channelId, name, add: [{ id: 'nora', name: 'Nora' }], remove: [] }], state: 'applied', auto: true, appliedId: channelId, undo: { until: Date.now() + 3_600_000 } })
const reply = (): Message => ({ id: 'm1', conversationId: 'd1', author: { kind: 'agent', id: 'tuca' }, text: '', at: 10, run: { status: 'done', steps: [], proposals: [card('p1', 'c1', 'general'), card('p2', 'c2', 'random')] } }) as Message

const reason = 'Not undone: Nora in #general was changed after this card.'
let root: Root | undefined
beforeEach(async () => {
  setLang('en')
  undoProposal.mockReset()
  if (root) await act(async () => root!.unmount())
  const mount = document.getElementById('root')!
  mount.innerHTML = ''
  fake = { ...real.getState(), ready: true, agents: [agent('nora', 'Nora')], conversations, routines: [], memories: [] } as State
  root = createRoot(mount)
  await act(async () => root!.render(<LeveArranged message={reply()} />))
})

const undoButtons = (): HTMLButtonElement[] => [...document.querySelectorAll('.lva__row button')] as unknown as HTMLButtonElement[]
const click = async (button: HTMLButtonElement): Promise<void> => {
  await act(async () => void button.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event))
}
const errors = (): string[] => [...document.querySelectorAll('.note--error')].map((e) => e.textContent ?? '')

describe("Leve's receipt", () => {
  it('shows why an Undo was refused, under its own line, and lets it be tried again', async () => {
    undoProposal.mockRejectedValueOnce(new Error(`Error invoking remote method 'core': Error: ${reason}`))
    await click(undoButtons()[0]!)
    expect(errors()).toEqual([reason])
    expect(document.querySelector('.note--error')!.previousElementSibling!.textContent).toContain('general')
    expect(undoButtons().map((b) => b.disabled)).toEqual([false, false])
    // Tried again and accepted: the old reason goes.
    undoProposal.mockResolvedValueOnce(undefined)
    await click(undoButtons()[0]!)
    expect(errors()).toEqual([])
    expect(undoProposal.mock.calls).toEqual([['m1', 0], ['m1', 0]])
  })

  it('asks once while the Undo is on its way', async () => {
    let finish!: () => void
    undoProposal.mockReturnValue(new Promise<void>((done) => (finish = done)))
    await click(undoButtons()[1]!)
    expect(undoButtons().map((b) => b.disabled)).toEqual([false, true])
    await act(async () => finish())
    expect(undoButtons().map((b) => b.disabled)).toEqual([false, false])
  })
})
