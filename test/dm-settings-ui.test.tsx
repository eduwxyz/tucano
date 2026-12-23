// A DM's settings window: where its agent answers is up to whoever is in it, so the choice shows
// for a member too (it showed nothing since teams came in). A channel's stays its maker's and the admins'.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

Object.assign(window, { innerWidth: 1280, innerHeight: 800 })
Object.assign(globalThis, {
  Element: window.Element,
  requestAnimationFrame: (f: () => void) => setTimeout(f, 0),
  cancelAnimationFrame: clearTimeout,
  ResizeObserver: class { observe(): void {} disconnect(): void {} }
})
let state: Record<string, unknown>
const saveDefault = vi.fn(async () => {})
const lia = { id: 'lia', name: 'Lia', handle: 'lia' }
vi.mock('../src/renderer/src/store', () => ({
  useStore: (select: (s: unknown) => unknown) => select(state),
  agentById: (_s: unknown, id: string) => (id === 'lia' ? lia : undefined),
  canEditChannel: () => state.editable === true,
  setChannelDefaultAgent: saveDefault,
  // More than one person: a group's agents act only when @'d (src/renderer/src/store.ts).
  mentionsOnly: (s: { people?: unknown[] }) => (s.people?.length ?? 0) > 1,
  openDialog: vi.fn(),
  getState: () => state
}))
vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ title, children }: { title: string; children: ReactNode }) => <div data-title={title}>{children}</div> }))
vi.mock('../src/renderer/src/components/ui', () => ({ AgentAvatar: () => null, Icon: () => null }))
vi.mock('../src/renderer/src/components/WorkspaceManager', () => ({ WorkspaceManager: () => null }))
vi.mock('../src/renderer/src/components/LoginTerminal', () => ({ LoginHost: () => null }))
vi.mock('../src/renderer/src/components/Feedback', () => ({ FeedbackDialog: () => null }))
const { createRoot } = await import('react-dom/client')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
let root: ReturnType<typeof createRoot>

const dm = { id: 'dm-lia', kind: 'dm', name: 'lia', members: ['lia'], threads: false }
const channel = { id: 'ch', kind: 'channel', name: 'geral', members: ['lia'], createdBy: 'ana' }
beforeEach(() => {
  state = { conversations: [dm, channel], agents: [lia], dialog: null }
  saveDefault.mockClear()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => act(async () => root.unmount()))
const open = async (id: string): Promise<string> => {
  state.dialog = { kind: 'settings', id }
  await act(async () => root.render(<Dialogs />))
  return document.getElementById('root')!.innerHTML
}

it("shows a DM's choice of where its agent answers, to someone who isn't an admin", async () => {
  const html = await open('dm-lia')
  expect(html).toContain('Conversa com Lia')
  expect(html).not.toContain('Agente padrão')
  expect(html).toContain('Onde os agentes respondem')
  expect(html.match(/role="radio"/g)?.length).toBe(2)
})

it("still keeps a channel's choice to its maker and the admins", async () => {
  const html = await open('ch')
  expect(html).toContain('Configurações de #geral')
  expect(html).not.toContain('Onde os agentes respondem')
  expect(html).not.toContain('Agente padrão')
})

it('keeps a DM\'s choice with more than one person: only a group answers in threads by itself', async () => {
  state.people = [{ id: 'ana' }, { id: 'bia' }]
  const html = await open('dm-lia')
  expect(html.match(/role="radio"/g)?.length).toBe(2)
  expect(html).not.toContain('marca ele com @')
})

it('hides the default in a mentions-only team, even from the channel editor', async () => {
  state.editable = true
  state.people = [{ id: 'ana' }, { id: 'bia' }]
  expect(await open('ch')).not.toContain('Agente padrão')
})

it.each([false, true])('lets the editor choose an eligible member or clear the default (already set: %s)', async (alreadySet) => {
  state.editable = true
  state.agents = [lia, { ...lia, id: 'archived', archived: true }, { ...lia, id: 'off', proactive: false }, { ...lia, id: 'outside' }]
  state.conversations = [{ ...channel, members: ['lia', 'off', 'archived'], defaultAgentId: alreadySet ? 'lia' : undefined }]
  const html = await open('ch')
  expect(html).toContain('Agente padrão')
  const select = document.getElementById('channel-default-agent')!
  expect(select.textContent).toContain(alreadySet ? 'Lia (@lia)' : 'Nenhum')
  await act(async () => select.click())
  const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
  expect(options.map((o) => o.querySelector('.select__label')?.textContent)).toEqual(['Nenhum', 'Lia (@lia)'])
  await act(async () => options[alreadySet ? 0 : 1]!.click())
  await act(async () => document.querySelector<HTMLElement>('.modal__foot .btn--primary')!.click())
  expect(saveDefault).toHaveBeenCalledWith('ch', alreadySet ? null : 'lia')
})
