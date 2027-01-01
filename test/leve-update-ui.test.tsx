// A newer Tucano in Leve: the card at the foot of the sidebar once it's downloaded (Restart, or "Restart anyway"
// while a colleague works), and the version in Ajustes, alone and with a team.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Message, Person, Settings, UpdateState } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(document, { oninput: null })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })

let pushUpdate: (s: UpdateState) => void = () => {}
const installUpdate = vi.fn()
const checkUpdates = vi.fn()
Object.assign(window, { tucano: { updateState: async () => ({ version: '0.3.2', status: 'idle' }), onUpdate: (cb: (s: UpdateState) => void) => (pushUpdate = cb), installUpdate, checkUpdates } })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: vi.fn(), voiceStatus: vi.fn(() => new Promise(() => {})), ensureTuca: vi.fn(() => new Promise(() => {})) }
})
vi.mock('../src/renderer/src/rpc', () => ({ call: vi.fn(async (m: string) => (['vaultLogins', 'myDevices', 'harnessMcps', 'installedApps', 'openApps'].includes(m) ? [] : undefined)), connect: vi.fn(), disconnect: vi.fn() }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { LeveApp } = await import('../src/renderer/src/components/leve/Leve')
const { LeveSettings } = await import('../src/renderer/src/components/leve/LeveSettings')

const renata: Person = { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' }
const julia: Person = { id: 'julia', name: 'Júlia Souza', role: 'member', about: '' }
const ana: Agent = { id: 'a1', name: 'Ana', handle: 'ana', role: 'Atendimento', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, browser: true, archived: false, owner: 'renata' }
const dm: Conversation = { id: 'dm-renata', kind: 'dm', name: 'a1', members: ['a1'], owner: 'renata' }

let root: Root
const as = (people: Person[], s: Partial<State> = {}): void => {
  fake = {
    ...real.getState(), ready: true, people, you: 'renata', me: { name: renata.name, initials: real.initials(renata.name) }, agents: [ana], conversations: [dm],
    connectors: [], browsers: [], messages: {}, approvals: [], delegations: [], routines: [], memories: [], skills: [], inbox: { approvals: [], questions: [] }, view: { kind: 'home' }, panel: null,
    settings: { ...real.getState().settings, viewMode: 'leve', seenVersion: '0.3.2' } as Settings, ...s
  } as State
}
const render = async (node: ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await act(async () => new Promise((r) => setTimeout(r, 5)))
}
const update = async (s: UpdateState): Promise<void> => act(async () => pushUpdate(s))
const card = (): Element | null => document.querySelector('.lv-side .lv-update')
const button = (label: string, within: Element | Document = document): HTMLButtonElement | undefined => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
const versionRow = (): Element | undefined => [...document.querySelectorAll('.lv-set__row')].find((r) => r.textContent?.includes('Tucano 0.3.2'))

beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
  as([renata])
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('a new version in Leve', () => {
  it('shows nothing in the sidebar until a version is downloaded, then a card that restarts into it', async () => {
    await render(<LeveApp />)
    await update({ version: '0.3.2', status: 'downloading', next: '0.3.3', percent: 40 })
    expect(card()).toBeNull()

    await update({ version: '0.3.2', status: 'ready', next: '0.3.3' })
    expect(card()!.textContent).toContain('Tucano 0.3.3 pronto')
    expect(card()!.querySelector('a')!.getAttribute('href')).toBe('https://github.com/eduwxyz/tucano/releases/tag/v0.3.3')
    await act(async () => void button('Reiniciar', card()!)!.dispatchEvent(new window.Event('click', { bubbles: true })))
    expect(installUpdate).toHaveBeenCalledOnce()
  })

  it('while a colleague is working, says so and asks to restart anyway', async () => {
    const replying = { id: 'm1', conversationId: 'dm-renata', author: { kind: 'agent', id: 'a1' }, text: '', at: 1, run: { status: 'working' } } as unknown as Message
    as([renata], { messages: { 'dm-renata': [replying] } })
    await render(<LeveApp />)
    await update({ version: '0.3.2', status: 'ready', next: '0.3.3' })
    expect(card()!.textContent).toContain('1 agente trabalhando')
    expect(button('Reiniciar mesmo assim', card()!)).toBeDefined()
  })

  it('Ajustes shows the version and checks for a new one, alone and with a team', async () => {
    await render(<LeveSettings />)
    await update({ version: '0.3.2', status: 'idle', checkedAt: Date.now() })
    expect(versionRow()!.textContent).toContain('É a versão mais recente')
    await act(async () => void button('Procurar', versionRow()!)!.dispatchEvent(new window.Event('click', { bubbles: true })))
    expect(checkUpdates).toHaveBeenCalledOnce()

    as([renata, julia])
    await render(<LeveSettings />)
    await update({ version: '0.3.2', status: 'ready', next: '0.3.3' })
    expect(versionRow()!.textContent).toContain('O Tucano 0.3.3 está pronto')
    expect(button('Reiniciar', versionRow()!)).toBeDefined()
  })

  it('when it cannot update by itself, Ajustes links to the download', async () => {
    await render(<LeveSettings />)
    await update({ version: '0.3.2', status: 'error', errorKind: 'other' })
    expect(versionRow()!.textContent).toContain('Baixe a versão nova em Releases')
    const link = [...versionRow()!.querySelectorAll('a')].find((a) => a.textContent === 'Baixar')
    expect(link!.getAttribute('href')).toBe('https://github.com/eduwxyz/tucano/releases/latest')
    expect(button('Procurar', versionRow()!)).toBeUndefined()
  })

  it('after an update, opens what is new, as in Completo', async () => {
    as([renata], { settings: { ...real.getState().settings, viewMode: 'leve', seenVersion: '0.3.1' } as Settings })
    await render(<LeveApp />)
    await update({ version: '0.3.2', status: 'idle' })
    // The history of versions comes in a file of its own.
    for (let i = 0; i < 250 && !document.querySelector('.whats-new'); i++) await act(async () => void (await new Promise((r) => setTimeout(r, 20))))
    expect(document.querySelector('.whats-new')!.textContent).toContain('Novidades do Tucano 0.3.2')
  })
})
