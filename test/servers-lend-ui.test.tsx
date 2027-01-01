// Settings › Computer on the desktop app: one server's page, where this computer is lent to it. On, the agents are one
// click away on the server; the folders are asked for at once when there are none; its internet is a switch of its own.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NodeInfo } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

let fake: State
let info: NodeInfo
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const call = vi.fn(async (method: string, p?: { path?: string }) => {
  if (method === 'addNodeFolder' && p?.path) info = { ...info, folders: [...info.folders, p.path] }
  return info
})
vi.mock('../src/renderer/src/rpc', () => ({ call: (m: string, p?: { path?: string }) => call(m, p) }))
vi.mock('../src/renderer/src/components/Dialogs', async (original) => ({ ...(await original<object>()), confirmDialog: vi.fn(async () => true) }))
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
await import('../src/renderer/src/components/Servers')
const { EnterServer, ServerPage, ServersList } = await import('../src/renderer/src/components/Computers')

let root: Root
const ORIGIN = 'https://ana.example.com'
const api = { list: vi.fn(), pair: vi.fn(), open: vi.fn(), local: vi.fn(), forget: vi.fn(), setNode: vi.fn(), setNet: vi.fn(), openAgents: vi.fn(), onChanged: () => () => {} }
const open = vi.fn()
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 5)))
const line = (name: string): Element | undefined => [...document.querySelectorAll('.set-line')].find((l) => l.querySelector('strong')?.textContent === name)
const render = async (o: { node?: boolean; net?: boolean; label?: string; state?: 'connected' | 'connecting'; folders?: string[]; nets?: NodeInfo['nets']; pick?: string | null }, what: 'page' | 'list' = 'page'): Promise<void> => {
  info = { apps: [], folders: o.folders ?? [], links: o.state ? [{ serverId: 's1', origin: ORIGIN, state: o.state }] : [], ...(o.nets ? { nets: o.nets } : {}) }
  api.list.mockResolvedValue([{ id: 's1', name: 'ana.example.com', ...(o.label ? { label: o.label } : {}), origin: ORIGIN, open: false, node: !!o.node, net: !!o.net }])
  Object.assign(window, { tucano: { servers: api, pickFolder: vi.fn(async () => o.pick ?? null) } })
  fake = { ...getState(), ready: true, defaultWorkspace: true, node: info }
  await act(async () => root.render(what === 'page' ? <ServerPage key={String(o.net)} id="s1" open={open} onGone={() => {}} /> : <ServersList open={open} />))
  await settle()
}
const press = async (el: Element | null | undefined): Promise<void> => {
  await act(async () => void el!.dispatchEvent(new window.Event('click', { bubbles: true })))
  await settle()
}

beforeEach(() => (root = createRoot(document.getElementById('root')!)))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the servers on the list', () => {
  it("go by what their people call them, with the address under it, and lead to the server's page", async () => {
    await render({ label: 'Costa Lima', node: true }, 'list')
    expect(line('Costa Lima')!.textContent).toContain('ana.example.com · usa este computador')
    await press(line('Costa Lima'))
    expect(open).toHaveBeenCalledWith('srv:s1')
  })

  it('one never opened yet goes by its address', async () => {
    await render({}, 'list')
    expect(line('ana.example.com')).toBeDefined()
  })
})

describe('lending this computer to a server', () => {
  const SWITCH = 'Os agentes de lá usam este computador'

  it('turned on with no folder lent: asks for the first one right away', async () => {
    await render({ pick: '/Users/ana/dev/loja' })
    await press(line(SWITCH)!.querySelector('[role="switch"]'))
    expect(api.setNode).toHaveBeenCalledWith('s1', true)
    expect(call).toHaveBeenCalledWith('addNodeFolder', { path: '/Users/ana/dev/loja' })
  })

  it('on: how the line is, the folders, and the agents one click away on the server', async () => {
    await render({ node: true, state: 'connected', folders: ['/Users/ana/dev/loja'] })
    expect(line(SWITCH)!.textContent).toContain('conectado agora')
    expect(line('Pastas, programas e histórico')!.textContent).toContain('~/dev/loja')
    await press(line('Quem usa')!.querySelector('button'))
    expect(api.openAgents).toHaveBeenCalledWith('s1')
  })

  it('not connected yet: the agents wait for the line', async () => {
    await render({ node: true, state: 'connecting', folders: ['/Users/ana/dev/loja'] })
    expect(line('Quem usa')!.querySelector('button')!.hasAttribute('disabled')).toBe(true)
  })

  it('off: nothing of what it would use shows', async () => {
    await render({})
    expect(line('Quem usa')).toBeUndefined()
    expect(line('Pastas, programas e histórico')).toBeUndefined()
  })

  it('its internet is a switch of its own, and says which sites went through', async () => {
    const at = 1
    await render({})
    const net = 'Abrir sites por esta internet'
    await press(line(net)!.querySelector('[role="switch"]'))
    expect(api.setNet).toHaveBeenCalledWith('s1', true)
    expect(api.setNode).not.toHaveBeenCalled()
    await render({ net: true, nets: [{ status: { serverId: 's1', origin: ORIGIN, state: 'connected' }, bytes: 5_300_000, pages: ['reddit.com', 'olx.com.br'], sites: [{ host: 'www.reddit.com', at, ok: true }] }] })
    expect(line(net)!.textContent).toContain('5.3 MB desde que o app abriu. Últimos sites: reddit.com, olx.com.br')
  })
})

it('a link that no longer works says why, and stays to be changed', async () => {
  Object.assign(window, { tucano: { servers: { ...api, pair: vi.fn(async () => 'used') } } })
  const done = vi.fn()
  await act(async () => root.render(<EnterServer onDone={done} />))
  const input = document.querySelector('.set-link input')!
  const props = Object.entries(input).find(([k]) => k.startsWith('__reactProps'))![1] as { onChange: (e: unknown) => void }
  await act(async () => props.onChange({ target: { value: 'https://ana.example.com/?code=abcdefghijklmnop' } }))
  await act(async () => void document.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
  await settle()
  expect(document.querySelector('.note--error')!.textContent).toBeTruthy()
  expect(done).not.toHaveBeenCalled()
})
