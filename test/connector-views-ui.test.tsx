// A connector's view in the window (components/ConnectorViews.tsx, ConnectorViewFrame.tsx): the question before
// anything runs, the page in its sandbox, and what it asks for going through Tucano's own dialogs.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { viewAlone } from '../src/shared/connector-views'
import type { ConnectorViewShown } from '../src/shared/rpc'
import type { Connector } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

// linkedom's iframe has no window of its own.
Object.defineProperty(Object.getPrototypeOf(document.createElement('iframe')), 'contentWindow', { get: () => ({}), configurable: true })

let fake: State | undefined
let shown: Record<string, ConnectorViewShown | null> = {}
vi.mock('../src/renderer/src/components/Conversation', () => ({ composerDraft: vi.fn(() => ''), setComposerDraft: vi.fn() }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, getState: () => fake ?? real.getState(), useStore: <T,>(select: (s: State) => T): T => select(fake!), connectorView: vi.fn(async (id: string) => shown[id] ?? null), setConnectorViews: vi.fn(), connectorViewCall: vi.fn(async (_id: string, name: string, _args: unknown, confirmed?: boolean) => (name === 'save' && !confirmed ? { ok: false, error: 'confirme', confirm: true } : { ok: true, result: { content: [{ type: 'text', text: 'feito' }] } })), navigate: vi.fn(), openExternal: vi.fn() }
})
// The bridge's own protocol is the library's; here, the handlers it was given.
type Handlers = Record<'oncalltool' | 'onopenlink' | 'onmessage', (p: unknown) => Promise<unknown>> & { oninitialized(): void; sent: unknown[]; closed: boolean }
const bridges: Handlers[] = []
vi.mock('@modelcontextprotocol/ext-apps/app-bridge', () => ({
  PostMessageTransport: class {},
  AppBridge: class {
    sent: unknown[] = []
    closed = false
    constructor() {
      bridges.push(this as unknown as Handlers)
    }
    connect = async (): Promise<void> => {}
    close = async (): Promise<void> => void (this.closed = true)
    setHostContext = (): void => {}
    sendToolInput = async (p: unknown): Promise<void> => void this.sent.push(p)
    sendToolResult = async (p: unknown): Promise<void> => void this.sent.push(p)
  }
}))
const { getState, connectorViewCall, openExternal, setConnectorViews } = await import('../src/renderer/src/store')
const { setComposerDraft } = await import('../src/renderer/src/components/Conversation')
const { createRoot } = await import('react-dom/client')
const { CONFIRM_SETTLE } = await import('../src/renderer/src/components/MiniApp')
const { ConnectorViews } = await import('../src/renderer/src/components/ConnectorViews')
const { ConnectorViewAlone } = await import('../src/renderer/src/components/ConnectorViewAlone')
await import('../src/renderer/src/components/ConnectorViewFrame')
CONFIRM_SETTLE.ms = 0

const board: Connector = { id: 'board', name: 'Board', kind: 'remote', url: 'https://board.example', args: [], envKeys: [], auth: 'none', tools: [], status: 'connected' }
const at = { connectorId: 'board', name: 'Board', tool: 'get_board', agentId: 'a1', conversationId: 'd1', domains: ['https://esm.sh'] }
const PAGE = 'a'.repeat(64)
const on = (id: string): ConnectorViewShown => ({ ...at, id, state: 'on', page: PAGE, input: { n: 1 }, result: { content: [] } })

let root: Root
const tick = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 20))))
const show = async (...ids: string[]): Promise<void> => {
  fake = { ...getState(), ready: true, connectors: [board], agents: [], conversations: [] }
  await act(async () => root.render(<ConnectorViews ids={ids} />))
  await tick()
}
const click = async (text: string): Promise<void> => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === text)
  if (!b) throw new Error(`no button "${text}"`)
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await tick()
}
const ask = async (p: Promise<unknown>): Promise<Promise<unknown>[]> => {
  await tick()
  return [p] // in a list, so awaiting the dialog doesn't await the answer
}

beforeEach(() => {
  setLang('pt')
  shown = {}
  bridges.length = 0
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('before the yes', () => {
  it('asks once per connector, says where the page loads from, and runs nothing', async () => {
    shown = { v1: { ...at, id: 'v1', state: 'ask' }, v2: { ...at, id: 'v2', state: 'ask' } }
    await show('v1', 'v2')
    expect(document.querySelectorAll('.view-ask')).toHaveLength(1)
    expect(document.body.textContent).toContain('https://esm.sh')
    expect(document.querySelector('iframe')).toBeNull()
    await click('Mostrar telas')
    expect(setConnectorViews).toHaveBeenCalledWith('board', true, 'v2')
    await click('Deixar só o texto')
    expect(setConnectorViews).toHaveBeenCalledWith('board', false)
  })

  it('shows nothing at all when there is nothing to show', async () => {
    await show('v1')
    expect(document.getElementById('root')!.innerHTML).toBe('')
  })
})

describe('the page', () => {
  it('runs in a sandbox with no origin and gets the call it came from', async () => {
    shown = { v1: on('v1') }
    await show('v1')
    const frame = document.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(frame.getAttribute('src')).toBe(`tucano://view/${PAGE}/index.html`)
    await act(async () => bridges[0]!.oninitialized())
    await tick()
    expect(bridges[0]!.sent).toEqual([{ arguments: { n: 1 } }, { content: [] }])
  })

  it('a write waits for the yes in Tucano’s dialog; after three noes it can’t ask any more', async () => {
    shown = { v1: on('v1') }
    await show('v1')
    const b = bridges[0]!
    const save = (): Promise<unknown> => b.oncalltool({ name: 'save', arguments: { text: 'Oi' } })
    const [yes] = await ask(save())
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Oi')
    expect(connectorViewCall).not.toHaveBeenCalledWith('v1', 'save', expect.anything(), true)
    await click('Confirmar')
    expect(await yes).toEqual({ content: [{ type: 'text', text: 'feito' }] })
    for (let i = 0; i < 3; i++) {
      const [no] = await ask(save())
      await click('Cancelar')
      expect(await no).toMatchObject({ isError: true })
    }
    expect(await save()).toMatchObject({ isError: true })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('a link opens only after the yes, and only on the web', async () => {
    shown = { v1: on('v1') }
    await show('v1')
    const b = bridges[0]!
    expect(await b.onopenlink({ url: 'file:///etc/passwd' })).toEqual({ isError: true })
    const [open] = await ask(b.onopenlink({ url: 'https://board.example/1' }))
    expect(openExternal).not.toHaveBeenCalled()
    await click('Abrir')
    expect(await open).toEqual({})
    expect(openExternal).toHaveBeenCalledWith('https://board.example/1')
  })

  it('a message goes to the composer, for the person to send', async () => {
    shown = { v1: on('v1') }
    await show('v1')
    expect(await bridges[0]!.onmessage({ role: 'user', content: [{ type: 'text', text: 'Muda a cor' }] })).toEqual({})
    await tick()
    expect(setComposerDraft).toHaveBeenCalledWith('d1', expect.stringContaining('Muda a cor'))
  })

  it('a dialog left open when the page goes is a no', async () => {
    shown = { v1: on('v1') }
    await show('v1')
    const [p] = await ask(bridges[0]!.oncalltool({ name: 'save' }))
    await act(async () => root.render(null))
    expect(await p).toMatchObject({ isError: true })
    expect(bridges[0]!.closed).toBe(true)
    expect(connectorViewCall).not.toHaveBeenCalledWith('v1', 'save', expect.anything(), true)
  })

  it('alone on a page, for the phones: it fills the page, still asks, and can write nothing in a composer', async () => {
    expect(viewAlone('?view=0f8fad5b-d9cb-469f-a165-70867728950e')).toBe('0f8fad5b-d9cb-469f-a165-70867728950e')
    for (const no of ['', '?view=', '?view=../app', '?v=0f8fad5b-d9cb-469f-a165-70867728950e']) expect(viewAlone(no)).toBeUndefined()
    fake = { ...getState(), ready: true, connectors: [board], agents: [], conversations: [] }
    shown = { v1: on('v1'), v2: { ...at, id: 'v2', state: 'ask' } }
    const open = async (id: string): Promise<void> => {
      await act(async () => root.render(<ConnectorViewAlone key={id} id={id} />))
      await tick()
    }
    await open('v2')
    expect(document.querySelector('iframe')).toBeNull()
    await click('Mostrar telas')
    expect(setConnectorViews).toHaveBeenCalledWith('board', true, 'v2')
    await open('gone')
    expect(document.body.textContent).toContain('Esta tela não é mais mostrada.')
    await open('v1')
    expect(document.querySelector('.mapp-frame--fill iframe')!.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(bridges.at(-1)!.onmessage).toBeUndefined()
    const [call] = await ask(bridges.at(-1)!.oncalltool({ name: 'save', arguments: {} }))
    await click('Confirmar')
    expect(await call).toMatchObject({ content: [{ text: 'feito' }] })
  })
})
