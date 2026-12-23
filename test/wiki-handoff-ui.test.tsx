// The finding card keeps its text and its handoff together. Linkedom has no layout engine, so this
// checks the controls, labels and RPC calls; computed boxes and overflow come from the real window
// in scripts/screens-wiki-finding-handoff.mjs.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { WikiFinding, WikiWriter } from '../src/shared/types'

const finding = (kind: WikiFinding['kind'], extra: Partial<WikiFinding> = {}): WikiFinding => ({
  id: 'f1', at: Date.now(), kind, pages: ['Release discipline'], text: 'A dated promise is out of date.', ...extra
})
const writers: WikiWriter[] = [
  { agentId: 'lia', name: 'Lia', handle: 'lia', ok: true, manager: true },
  { agentId: 'theo', name: 'Theo', handle: 'theo', ok: true, last: true },
  { agentId: 'nina', name: 'Nina', handle: 'nina', ok: false, reason: 'That agent cannot write the wiki.' }
]
const call = vi.fn(async (method: string): Promise<unknown> => {
  if (method === 'wikiHandoffCandidates') return writers
  return {}
})
vi.mock('../src/renderer/src/rpc', () => ({ connect: vi.fn(async () => {}), disconnect: vi.fn(async () => {}), call }))

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { innerWidth: 1440, innerHeight: 900, tucano: {} })
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (f: () => void) => setTimeout(f, 0) as unknown as number,
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} }
})

const { FindingCard } = await import('../src/renderer/src/components/Wiki')
const { createRoot } = await import('react-dom/client')
let root: Root
const md = (t: string): ReactNode => <span>{t}</span>
const show = async (f: WikiFinding): Promise<void> => {
  await act(async () => root.render(<FindingCard f={f} md={md} />))
  await act(async () => new Promise((r) => setTimeout(r, 10)))
}
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('button')]
const byText = (text: string): HTMLButtonElement | undefined => buttons().find((b) => (b.textContent ?? '').includes(text))
const order = (): string[] => [...document.querySelectorAll<HTMLButtonElement>('.wk-handoff__actions button')].map((b) => (b.textContent ?? '').trim())

beforeEach(() => {
  setLang('en')
  document.getElementById('root')!.innerHTML = ''
  call.mockClear()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
})

describe('the handoff on the finding card', () => {
  it('keeps the finding text, offers a labelled picker and picks the manager first', async () => {
    await show(finding('stale'))
    const card = document.querySelector<HTMLElement>('.wk-finding')!
    expect(card.textContent).toContain('A dated promise is out of date.')
    const picker = document.querySelector<HTMLSelectElement>('.wk-handoff select')!
    expect(picker.getAttribute('aria-label')).toBe('Agent to ask')
    expect(picker.value).toBe('lia')
    expect([...picker.options].map((o) => o.textContent)).toContain('Lia · default')
    expect([...picker.options].map((o) => o.textContent)).not.toContain('Nina')
    expect(document.querySelector('.wk-handoff__reason')).toBeNull()
    expect(byText('Ask agent')).toBeDefined()
    expect(order()).toEqual(['Ask agent', 'Dismiss'])
    await act(async () => byText('Ask agent')!.click())
    expect(call).toHaveBeenCalledWith('wikiAskFinding', { id: 'f1', agentId: 'lia', reassign: false })
  })

  it('shows the asked handle with Reassign and Cancel, and needs Reassign for another ask', async () => {
    await show(finding('missing', { name: 'Construtora Alpha', asked: { agentId: 'lia', handle: 'lia', at: Date.now(), conversationId: 'dm-1' } }))
    expect(document.querySelector('.wk-handoff__asked')?.textContent).toContain('@lia')
    expect(document.querySelector('.wk-handoff__asked')?.getAttribute('data-agent')).toBe('lia')
    expect(byText('Reassign')).toBeDefined()
    expect(byText('Cancel')).toBeDefined()
    expect(order()).toEqual(['Reassign', 'Cancel', 'Dismiss'])
    expect(document.querySelector('.wk-handoff select')).toBeNull()
    await act(async () => byText('Reassign')!.click())
    expect(document.querySelector<HTMLSelectElement>('.wk-handoff select')!.value).toBe('lia')
    expect(order()).toEqual(['Reassign', 'Cancel', 'Dismiss'])
    await act(async () => byText('Reassign')!.click())
    expect(call).toHaveBeenCalledWith('wikiAskFinding', { id: 'f1', agentId: 'lia', reassign: true })
  })

  it('renders no handoff block at all when nobody can write', async () => {
    call.mockImplementationOnce(async () => [])
    await show(finding('orphan'))
    expect(document.querySelector('.wk-handoff')).toBeNull()
    expect(document.querySelector('.wk-handoff__reason')).toBeNull()
    expect(document.querySelector('.wk-handoff select')).toBeNull()
    expect(byText('Ask agent')).toBeUndefined()
    expect(order()).toEqual([])
    expect(document.querySelector('.wk-handoff__solo button')?.textContent?.trim()).toBe('Dismiss')
  })

  it('keeps Cancel and drops Reassign when the asked agent loses rights', async () => {
    call.mockImplementationOnce(async () => [])
    await show(finding('stale', { asked: { agentId: 'lia', handle: 'lia', at: Date.now(), conversationId: 'dm-1' } }))
    expect(document.querySelector('.wk-handoff__asked')?.textContent).toContain('@lia')
    expect(byText('Cancel')).toBeDefined()
    expect(byText('Reassign')).toBeUndefined()
    expect(document.querySelector('.wk-handoff select')).toBeNull()
    expect(document.querySelector('.wk-handoff__reason')).toBeNull()
    expect(order()).toEqual(['Cancel', 'Dismiss'])
  })

  it('closes an open reassign row when eligibility disappears', async () => {
    await show(finding('stale', { asked: { agentId: 'lia', handle: 'lia', at: Date.now(), conversationId: 'dm-1' } }))
    await act(async () => byText('Reassign')!.click())
    expect(document.querySelector('.wk-handoff select')).toBeTruthy()
    call.mockImplementationOnce(async () => [])
    await show(finding('stale', { id: 'f2', asked: { agentId: 'lia', handle: 'lia', at: Date.now(), conversationId: 'dm-1' } }))
    expect(document.querySelector('.wk-handoff select')).toBeNull()
    expect(byText('Cancel')).toBeDefined()
    expect(order()).toEqual(['Cancel', 'Dismiss'])
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('keeps the same rule at a 420 px viewport', async () => {
    window.innerWidth = 420
    await show(finding('stale'))
    expect(document.querySelector('.wk-handoff__reason')).toBeNull()
    expect(document.querySelector('.wk-handoff select')).toBeTruthy()
    expect(byText('Ask agent')).toBeDefined()
    expect(order()).toEqual(['Ask agent', 'Dismiss'])
    call.mockImplementationOnce(async () => [])
    await show(finding('stale', { id: 'f2' }))
    expect(document.querySelector('.wk-handoff select')).toBeNull()
    expect(byText('Ask agent')).toBeUndefined()
    window.innerWidth = 1440
  })

  it('keeps a proposed change on the card beside the handoff and leaves git to the person', async () => {
    await show(finding('contradiction', { change: { id: 'c1', at: 1, by: 'review', state: 'pending', ops: [{ op: 'replace', page: 'Release discipline', old: 'a', new: 'b' }] } }))
    expect(document.querySelector('.wk-handoff__note')?.textContent).toContain('proposed change')
    expect(document.querySelector('.wk-handoff')).toBeTruthy()
    expect(byText('Dismiss')).toBeUndefined()
    await show(finding('git'))
    expect(document.querySelector('.wk-handoff__left')?.textContent).toContain('credentials')
    expect(document.querySelector('.wk-handoff select')).toBeNull()
    expect(order()).toEqual(['Dismiss'])
  })

  it('reports a refused ask on the card', async () => {
    call.mockImplementation(async (method: string) => method === 'wikiAskFinding' ? Promise.reject(new Error('page is held')) : writers)
    await show(finding('stale'))
    await act(async () => byText('Ask agent')!.click())
    await act(async () => new Promise((r) => setTimeout(r, 10)))
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('page is held')
  })
})
