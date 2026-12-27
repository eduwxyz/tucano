// While a reply's words arrive, only its text is drawn: the steps above it wait for something of theirs
// to change (a step, an approval, a steer, the clock), and show it then.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, Approval, Message, Run, Settings, Step } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, HTMLIFrameElement: class {}, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
Object.assign(document, { oninput: null })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
const drawn = vi.fn() // each time the steps are drawn while it works
vi.mock('../src/shared/step-view', async (original) => {
  const real = await original<typeof import('../src/shared/step-view')>()
  return { ...real, doingNow: (steps: Step[]) => (drawn(), real.doingNow(steps)) }
})

const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
const settings = { workspaceName: 'Ana', language: 'en', viewMode: 'completo', engines: {}, theme: 'system', routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1_000_000, approvalTtlHours: 24 } as unknown as Settings
const port = {
  onmessage: null as ((m: { data: unknown }) => void) | null,
  postMessage(req: { id: number; method: string }) {
    const result = req.method === 'snapshot' ? { settings, agents: [lia], conversations: [{ id: 'dm', kind: 'dm', name: 'a1', members: ['a1'], createdAt: 0 }], messages: [], since: {}, connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac', packaged: false, isolatedComputers: true, people: [], you: '' } : undefined
    queueMicrotask(() => port.onmessage!({ data: { id: req.id, result } }))
  }
}
let listener: ((e: unknown) => void) | null = null
Object.assign(window, { tucano: { onNavigate() {}, viewing() {}, connect: () => queueMicrotask(() => listener!({ source: window, data: 'core:port', ports: [port] })) } })
const listen = window.addEventListener.bind(window)
window.addEventListener = ((type: string, l: (e: unknown) => void, ...rest: unknown[]) => (type === 'message' ? void (listener = l) : (listen as (...a: unknown[]) => void)(type, l, ...rest))) as typeof window.addEventListener

const store = await import('../src/renderer/src/store')
const { MessageRow } = await import('../src/renderer/src/components/Conversation')
const { createRoot } = await import('react-dom/client')
await store.start()

const at = 1_700_000_000_000
const read: Step = { id: 's1', label: 'Read a page', status: 'running' }
const working = (run: Partial<Run> = {}, text = ''): Message => ({ id: 'm1', conversationId: 'dm', author: { kind: 'agent', id: 'a1' }, text, at, run: { status: 'working', steps: [read], ...run } })
const emit = (event: CoreEvent): Promise<void> => act(async () => port.onmessage!({ data: { event } }))
const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const shown = (selector: string): string => document.querySelector(selector)?.textContent ?? ''
function Reply(): ReactNode {
  const message = store.useStore((s) => store.messageById(s, 'm1'))
  return message ? <MessageRow message={message} grouped={false} /> : null
}

let root: Root
beforeEach(async () => {
  vi.useFakeTimers({ now: at + 3_000 })
  root = createRoot(document.getElementById('root')!)
  await emit({ type: 'message', message: working() })
  await act(async () => root.render(<Reply />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
})

it('draws the words without drawing the steps again', async () => {
  drawn.mockClear()
  for (const word of ['One ', 'two ', 'three. ', 'Four']) {
    await emit({ type: 'delta', id: 'm1', text: word })
    await pass(170)
  }
  expect(shown('.md')).toBe('One two three. Four')
  expect(drawn).not.toHaveBeenCalled()
})

it('shows what changes in the run while words arrive', async () => {
  expect(shown('.steps__now')).toBe('Read a page')
  await emit({ type: 'delta', id: 'm1', text: 'One ' })
  await pass(170)

  await emit({ type: 'message', message: working({ steps: [{ ...read, status: 'done' }, { id: 's2', label: 'Ran the tests', status: 'running' }] }, 'One ') })
  expect(shown('.steps__now')).toBe('Ran the tests')
  expect(shown('.steps__trail')).toContain('Read a page')

  // The time it has been at it, by the second, with no word from the core.
  const before = shown('.steps__elapsed')
  await pass(3_000)
  expect(shown('.steps__elapsed')).not.toBe(before)

  // An approval it waits for, and the yes: the second one changes the approval alone, not the message.
  const asked = { id: 'ap1', hash: 'h', agentId: 'a1', conversationId: 'dm', messageId: 'm1', connectorId: 'gh', connectorName: 'GitHub', tool: 'merge', args: {}, why: '', highRisk: false, state: 'pending', createdAt: at, expiresAt: at + 3_600_000 } as Approval
  await emit({ type: 'approval', approval: asked })
  await emit({ type: 'message', message: working({ approvalId: 'ap1' }, 'One ') })
  expect(document.querySelector('.steps__live')!.className).toContain('is-blocked')
  await emit({ type: 'approval', approval: { ...asked, state: 'approved' } })
  expect(document.querySelector('.steps__live')!.className).not.toContain('is-blocked')

  // The steer's field opens while it writes, and stays open.
  await act(async () => void document.querySelector('.steps__steer-pill')!.dispatchEvent(new window.Event('click', { bubbles: true })))
  await emit({ type: 'delta', id: 'm1', text: 'two' })
  await pass(170)
  expect(document.querySelector('.steps__steer textarea')).toBeTruthy()
  expect(shown('.md')).toBe('One two')

  await emit({ type: 'message', message: working({ status: 'done' }, 'One two') })
  expect(document.querySelector('.steps__live')).toBeNull()
})
