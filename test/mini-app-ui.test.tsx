// A mini-app in the window (components/MiniApp.tsx): the page in its sandbox under the reply, the
// door it talks through (only its own frame is heard), and Tucano's own yes before anything that writes.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Connector, MiniApp, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

let fake: State | undefined
const dataListeners: ((appId: string, change: unknown) => void)[] = []
vi.mock('../src/renderer/src/components/Conversation', () => ({ composerDraft: vi.fn(() => ''), setComposerDraft: vi.fn() }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, getState: () => fake ?? real.getState(), useStore: <T,>(select: (s: State) => T): T => select(fake!), miniAppData: vi.fn(async () => ({ ok: true, result: [{ id: 't1', value: { title: 'Pagar a energia' } }] })), onMiniAppData: vi.fn((fn: (appId: string, change: unknown) => void) => (dataListeners.push(fn), () => {})), miniAppCall: vi.fn(async (_app: string, name: string, _args: unknown, confirmed?: boolean) => (name === 'asaas__send_reminder' && !confirmed ? { ok: false, error: 'confirme', confirm: true } : { ok: true, result: [{ name: 'Juliana' }] })), pinMiniApp: vi.fn(), navigate: vi.fn(), openExternal: vi.fn() }
})
const { getState, miniAppCall, miniAppData, navigate, openExternal, pinMiniApp } = await import('../src/renderer/src/store')
const { setComposerDraft } = await import('../src/renderer/src/components/Conversation')
const { createRoot } = await import('react-dom/client')
const { CONFIRM_SETTLE, MiniAppCard, MiniAppPage, MiniAppsPage, MiniAppShortcuts } = await import('../src/renderer/src/components/MiniApp')
CONFIRM_SETTLE.ms = 0 // the wait has its own test

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const fin: Agent = { id: 'fin', name: 'Financeiro', handle: 'fin', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
const asaas: Connector = { id: 'asaas', name: 'Asaas', kind: 'remote', url: 'https://asaas.example', args: [], envKeys: [], auth: 'none', tools: [], status: 'connected' }
const app: MiniApp = {
  id: 'ap1',
  agentId: 'fin',
  conversationId: 'dm',
  messageId: 'm1',
  title: 'Cobranças de dezembro',
  tools: [
    { name: 'asaas__list_payments', connectorId: 'asaas', tool: 'list_payments', write: false },
    { name: 'asaas__send_reminder', connectorId: 'asaas', tool: 'send_reminder', write: true }
  ],
  version: 1,
  versionId: '11111111-1111-1111-1111-111111111111',
  createdAt: 1,
  updatedAt: 1
}

let root: Root
let posted: unknown[]
const show = async (node: React.ReactNode, extra: Partial<State> = {}): Promise<void> => {
  const base = getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', agents: [fin], connectors: [asaas], miniApps: [app], ...extra }
  await act(async () => root.render(node))
}
// The page's window, as the frame would have it: what the window posts to it is kept.
const page = { postMessage: (m: unknown) => posted.push(m) }
const frameIsPage = (): void => {
  Object.defineProperty(document.querySelector('iframe')!, 'contentWindow', { value: page, configurable: true })
}
const fromPage = async (data: unknown, source: unknown = page): Promise<void> => {
  const e = new window.Event('message')
  Object.defineProperty(e, 'data', { value: data })
  Object.defineProperty(e, 'source', { value: source })
  await act(async () => {
    window.dispatchEvent(e)
    await new Promise((r) => setTimeout(r, 5))
  })
}
const click = async (text: string, within: ParentNode = document): Promise<void> => {
  const b = [...within.querySelectorAll('button')].find((x) => x.textContent?.trim() === text)
  if (!b) throw new Error(`no button "${text}"`)
  await act(async () => {
    b.dispatchEvent(new window.Event('click', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 5))
  })
}

beforeEach(() => {
  setLang('pt')
  posted = []
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('under the reply', () => {
  it('the page runs sandboxed with no origin, with the buttons to keep it and open it', async () => {
    await show(<MiniAppCard appId="ap1" />)
    const frame = document.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(frame.getAttribute('src')).toBe('tucano://app/11111111-1111-1111-1111-111111111111/index.html?theme=light')
    expect(document.querySelector('.mapp-card__title')?.textContent).toBe('Cobranças de dezembro')
    expect(document.querySelector('.mapp-tools')?.textContent).toBe('Lê Asaas · Envia por Asaas só depois que você confirma')
    await click('Fixar na barra')
    expect(pinMiniApp).toHaveBeenCalledWith('ap1', true)
    await click('Abrir')
    expect(navigate).toHaveBeenCalledWith({ kind: 'app', id: 'ap1' })
  })

  it('in Leve the app runs under the reply too', async () => {
    await show(<MiniAppCard appId="ap1" />, { settings: { ...getState().settings, viewMode: 'leve' } })
    expect(document.querySelector('.mapp-card--leve iframe')?.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
  })
})

describe('the door', () => {
  it('a read goes to the core and its answer back to the page; a message from anywhere else is not heard', async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'call', id: 1, name: 'asaas__list_payments', args: {} }, { postMessage: () => {} })
    expect(miniAppCall).not.toHaveBeenCalled()
    await fromPage({ tucano: 1, kind: 'call', id: 2, name: 'asaas__list_payments', args: { status: 'late' } })
    expect(miniAppCall).toHaveBeenCalledWith('ap1', 'asaas__list_payments', { status: 'late' })
    expect(posted).toEqual([{ tucano: 1, id: 2, ok: true, result: [{ name: 'Juliana' }] }])
  })

  it('a refusal from the core reaches the page with no dialog', async () => {
    vi.mocked(miniAppCall).mockResolvedValueOnce({ ok: false, error: 'Só quem cuida deste agente' })
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'call', id: 7, name: 'asaas__send_reminder', args: {} })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(posted).toEqual([{ tucano: 1, id: 7, ok: false, error: 'Só quem cuida deste agente' }])
  })

  it('a write waits for Confirmar in Tucano’s own dialog, showing what goes out', async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'call', id: 3, name: 'asaas__send_reminder', args: { to: 'Juliana', text: 'Oi!' } })
    // Asked first without the yes: the core answers that it needs one.
    expect(miniAppCall).toHaveBeenCalledTimes(1)
    expect(miniAppCall).not.toHaveBeenCalledWith('ap1', 'asaas__send_reminder', expect.anything(), true)
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('“Cobranças de dezembro” quer enviar isto')
    expect(dialog.textContent).toContain('send_reminder')
    expect(dialog.textContent).toContain('Juliana')
    await click('Confirmar')
    expect(miniAppCall).toHaveBeenCalledWith('ap1', 'asaas__send_reminder', { to: 'Juliana', text: 'Oi!' }, true)
    expect(posted).toEqual([{ tucano: 1, id: 3, ok: true, result: [{ name: 'Juliana' }] }])
  })

  it('Cancelar sends nothing, and the page hears the no', async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'call', id: 4, name: 'asaas__send_reminder', args: { to: 'Juliana' } })
    await click('Cancelar')
    expect(miniAppCall).not.toHaveBeenCalledWith('ap1', 'asaas__send_reminder', expect.anything(), true)
    expect(posted).toEqual([{ tucano: 1, id: 4, ok: false, error: 'Você disse não.' }])
  })

  it('several writes at once: one dialog, and they go together on Confirmar os N', async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'call', id: 5, name: 'asaas__send_reminder', args: { to: 'A' } })
    await fromPage({ tucano: 1, kind: 'call', id: 6, name: 'asaas__send_reminder', args: { to: 'B' } })
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    // Each one waiting is shown whole: "Confirmar os 2" says yes only to what the person saw.
    expect([...document.querySelectorAll('[role="dialog"] .mapp-confirm dd')].map((d) => d.textContent)).toEqual(['A', 'B'])
    await click('Confirmar os 2')
    expect(vi.mocked(miniAppCall).mock.calls.filter((c) => c[3] === true)).toHaveLength(2)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('a call slipped in while the dialog is open holds the yes until it has been on screen; every argument shows', async () => {
    CONFIRM_SETTLE.ms = 60
    try {
      await show(<MiniAppCard appId="ap1" />)
      frameIsPage()
      await fromPage({ tucano: 1, kind: 'call', id: 30, name: 'asaas__send_reminder', args: { to: 'A' } })
      await fromPage({ tucano: 1, kind: 'call', id: 31, name: 'asaas__send_reminder', args: { to: 'B' } })
      await act(async () => new Promise((r) => setTimeout(r, 90)))
      await fromPage({ tucano: 1, kind: 'call', id: 32, name: 'asaas__send_reminder', args: { to: 'C', _hidden: 'também aparece' } })
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Confirmar os 3')!
      expect(button.hasAttribute('disabled')).toBe(true) // C just arrived: no yes yet
      expect([...document.querySelectorAll('[role="dialog"] .mapp-confirm dd')].map((d) => d.textContent)).toEqual(['A', 'B', 'C', 'também aparece'])
      await act(async () => new Promise((r) => setTimeout(r, 90)))
      await click('Confirmar os 3')
      expect(vi.mocked(miniAppCall).mock.calls.filter((c) => c[3] === true).map((c) => (c[2] as { to: string }).to)).toEqual(['A', 'B', 'C'])
    } finally {
      CONFIRM_SETTLE.ms = 0
    }
  })

  it("a page reloaded while its call was on the way gets no dialog for it", async () => {
    let finish: (v: { ok: false; error: string; confirm: true }) => void = () => {}
    vi.mocked(miniAppCall).mockImplementationOnce(() => new Promise((r) => (finish = r)))
    await show(<MiniAppPage id="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'call', id: 40, name: 'asaas__send_reminder', args: { to: 'Juliana' } })
    await click('Atualizar')
    await act(async () => finish({ ok: false, error: 'confirme', confirm: true }))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(miniAppCall).not.toHaveBeenCalledWith('ap1', 'asaas__send_reminder', expect.anything(), true)
  })
})

describe('its own data', () => {
  it("goes to the core and back, and what changes (by anyone) reaches the page", async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'data', id: 11, op: { op: 'list' } })
    expect(miniAppData).toHaveBeenCalledWith('ap1', { op: 'list' })
    expect(posted).toEqual([{ tucano: 1, id: 11, ok: true, result: [{ id: 't1', value: { title: 'Pagar a energia' } }] }])
    await act(async () => dataListeners.forEach((fn) => fn('ap1', { op: 'remove', id: 't1', at: 2 })))
    await act(async () => dataListeners.forEach((fn) => fn('outro-app', { op: 'remove', id: 'x', at: 2 })))
    expect(posted.slice(1)).toEqual([{ tucano: 1, kind: 'changed', change: { op: 'remove', id: 't1', at: 2 } }])
  })
})

describe('asking the agent', () => {
  it('writes the request in the conversation for the person to send, and sends nothing', async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'ask', id: 12, text: 'Cobra a Juliana de novo' })
    expect(setComposerDraft).toHaveBeenCalledWith('dm', 'Cobra a Juliana de novo\n\n(pelo app “Cobranças de dezembro”)')
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'dm' })
    expect(miniAppCall).not.toHaveBeenCalled()
    expect(posted).toEqual([{ tucano: 1, id: 12, ok: true, result: true }])
  })

  it('in a channel it is addressed to the agent that made the app', async () => {
    const channelApp = { ...app, id: 'ap2', conversationId: 'loja' }
    await show(<MiniAppCard appId="ap2" />, { miniApps: [channelApp], conversations: [{ id: 'loja', kind: 'channel', name: 'loja', members: ['fin'] } as State['conversations'][number]] })
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'ask', id: 13, text: 'Confere o estoque' })
    expect(setComposerDraft).toHaveBeenCalledWith('loja', '@fin Confere o estoque\n\n(pelo app “Cobranças de dezembro”)')
  })
})

describe('every app', () => {
  const team = { ...app, id: 'ap3', title: 'Tarefas da loja', conversationId: 'loja', summary: '5 abertas', pinned: true, updatedAt: 5 }
  const extra = (): Partial<State> => ({ miniApps: [app, team], conversations: [{ id: 'loja', kind: 'channel', name: 'loja', members: ['fin'] }, { id: 'dm', kind: 'dm', name: 'fin', members: ['fin'] }] as State['conversations'] })

  it('lists them newest first with who made them where and their own line, filters, and pins', async () => {
    await show(<MiniAppsPage />, extra())
    const titles = () => [...document.querySelectorAll('.mapp-tile h2')].map((h) => h.textContent)
    expect(titles()).toEqual(['Tarefas da loja', 'Cobranças de dezembro'])
    expect(document.querySelector('.mapp-tile')?.textContent).toContain('Financeiro · #loja')
    expect(document.querySelector('.mapp-tile__summary')?.textContent).toBe('5 abertas')
    await click('Só você 1')
    expect(titles()).toEqual(['Cobranças de dezembro'])
    const pin = document.querySelector('.mapp-tile__pin')!
    await act(async () => pin.dispatchEvent(new window.Event('click', { bubbles: true })))
    expect(pinMiniApp).toHaveBeenCalledWith('ap1', true)
  })

  it("Leve's Home: the pinned first, each opening its app", async () => {
    await show(<MiniAppShortcuts />, extra())
    const rows = [...document.querySelectorAll('.mapp-shortcut')]
    expect(rows.map((r) => r.querySelector('b')?.textContent)).toEqual(['Tarefas da loja', 'Cobranças de dezembro'])
    await act(async () => rows[0]!.dispatchEvent(new window.Event('click', { bubbles: true })))
    expect(navigate).toHaveBeenCalledWith({ kind: 'app', id: 'ap3' })
  })

  it("a conversation between two people isn't the team's", async () => {
    const pair = { ...app, id: 'ap4', title: 'Nosso caixa', conversationId: 'par' }
    await show(<MiniAppsPage />, { miniApps: [pair], conversations: [{ id: 'par', kind: 'channel', pair: true, name: 'par', label: 'Bia', members: [] } as unknown as State['conversations'][number]] })
    expect(document.querySelector('.mapp-tile')?.textContent).toContain('Financeiro · Bia')
    expect(document.querySelector('.mapp-scope')?.textContent).toBe('Compartilhado')
    expect([...document.querySelectorAll('.mapp-seg button')].map((b) => b.textContent)).toEqual(['Todos 1', 'Fixados 0', 'Do time 0', 'Só você 0'])
  })

  it('no app yet: nothing on the Home', async () => {
    await show(<MiniAppShortcuts />, { miniApps: [] })
    expect(document.querySelector('.mapp-shortcuts')).toBeNull()
  })
})

describe('links', () => {
  it('Tucano shows the whole address and opens it in the browser only on Abrir', async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'open', id: 8, url: 'https://linear.app/oab/issue/OAB-70?x=1' })
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('“Cobranças de dezembro” quer abrir um link')
    expect(dialog.querySelector('.mapp-confirm__what strong')?.textContent).toBe('linear.app')
    expect(dialog.querySelector('.mapp-link')?.textContent).toBe('https://linear.app/oab/issue/OAB-70?x=1')
    expect(openExternal).not.toHaveBeenCalled()
    await click('Abrir', dialog)
    expect(openExternal).toHaveBeenCalledWith('https://linear.app/oab/issue/OAB-70?x=1')
    expect(posted).toEqual([{ tucano: 1, id: 8, ok: true, result: true }])
  })

  it('Cancelar opens nothing, and a second link while one waits is turned down', async () => {
    await show(<MiniAppCard appId="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'open', id: 9, url: 'https://a.example/' })
    await fromPage({ tucano: 1, kind: 'open', id: 10, url: 'https://b.example/' })
    expect(posted).toEqual([{ tucano: 1, id: 10, ok: true, result: false }])
    await click('Cancelar')
    expect(openExternal).not.toHaveBeenCalled()
    expect(posted).toContainEqual({ tucano: 1, id: 9, ok: true, result: false })
  })
})

describe('on its own screen', () => {
  it('Atualizar loads the page again: what the page before asked is answered no, never sent', async () => {
    await show(<MiniAppPage id="ap1" />)
    frameIsPage()
    await fromPage({ tucano: 1, kind: 'call', id: 21, name: 'asaas__send_reminder', args: { to: 'Juliana' } })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    await click('Atualizar')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(miniAppCall).not.toHaveBeenCalledWith('ap1', 'asaas__send_reminder', expect.anything(), true)
    expect(posted).toEqual([]) // nothing reaches the new page with the old page's id
  })

  it('names who made it, and Pedir mudança goes back to the reply it came from', async () => {
    await show(<MiniAppPage id="ap1" />)
    expect(document.querySelector('.mapp-page__who h1')?.textContent).toBe('Cobranças de dezembro')
    expect(document.querySelector('.mapp-page__who p')?.textContent).toContain('Feito por Financeiro')
    await click('Pedir mudança')
    expect(navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'dm', message: 'm1' })
  })
})
