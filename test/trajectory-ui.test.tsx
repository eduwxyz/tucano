// Trajetória, in the window: the way in (next to Resumo), the tree with its payloads, the checkboxes
// and the comments, and the list of every comment with its filters.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import type { TrajectoryNode, TrajectoryNote, TrajectoryNotesPage, TrajectoryTree } from '../src/shared/trajectory'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { tucano: {} })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
// The page moves focus to a step after the frame, once its node is in the page.
Object.assign(globalThis, { requestAnimationFrame: (f: () => void) => setTimeout(f, 0) as unknown as number, cancelAnimationFrame: (id: number) => clearTimeout(id) })
// linkedom has no attachEvent, and React's input-event polyfill calls it on the active element.
for (const proto of [window.HTMLElement.prototype, window.HTMLInputElement.prototype, window.HTMLTextAreaElement.prototype] as unknown as { attachEvent?: () => void; detachEvent?: () => void }[]) {
  proto.attachEvent ??= () => {}
  proto.detachEvent ??= () => {}
}
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const loadTrajectory = vi.fn<(q: unknown) => Promise<TrajectoryTree>>()
const loadTrajectoryNode = vi.fn<(id: string) => Promise<{ node: TrajectoryNode; blob: string | null }>>()
const checkTrajectoryNode = vi.fn<(id: string, checked: boolean) => Promise<{ node: TrajectoryNode }>>()
const addTrajectoryNote = vi.fn<(nodeId: string, text: string) => Promise<{ note: TrajectoryNote }>>()
const editTrajectoryNote = vi.fn<(noteId: string, text: string) => Promise<{ note: TrajectoryNote }>>()
const removeTrajectoryNote = vi.fn<(noteId: string) => Promise<{ ok: true }>>()
const loadTrajectoryNotes = vi.fn<(q: unknown) => Promise<TrajectoryNotesPage>>()
const navigate = vi.fn()
const updateSettings = vi.fn()

vi.mock('../src/renderer/src/trajectory', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/trajectory')>()),
  loadTrajectory: (q: unknown) => loadTrajectory(q),
  loadTrajectoryNode: (id: string) => loadTrajectoryNode(id),
  checkTrajectoryNode: (id: string, checked: boolean) => checkTrajectoryNode(id, checked),
  addTrajectoryNote: (nodeId: string, text: string) => addTrajectoryNote(nodeId, text),
  editTrajectoryNote: (noteId: string, text: string) => editTrajectoryNote(noteId, text),
  removeTrajectoryNote: (noteId: string) => removeTrajectoryNote(noteId),
  loadTrajectoryNotes: (q: unknown) => loadTrajectoryNotes(q)
}))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    navigate: (v: unknown) => navigate(v),
    updateSettings: (patch: unknown) => updateSettings(patch)
  }
})

const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { TrajectoryPage } = await import('../src/renderer/src/components/Trajectory')
const { TrajectoryButton } = await import('../src/renderer/src/components/TrajectoryButton')
const { Hub } = await import('../src/renderer/src/components/Hubs')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const lia = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, grants: {} } as unknown as Agent
const channel: Conversation = { id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] }
const T = 1_797_000_000_000

const node = (id: string, extra: Partial<TrajectoryNode> = {}): TrajectoryNode => ({
  id,
  key: `step:${id}`,
  parentId: null,
  kind: 'step',
  conversationId: 'c1',
  messageId: 'm1',
  agentId: null,
  title: `passo ${id}`,
  detail: null,
  tool: null,
  status: 'done',
  at: T,
  endedAt: null,
  ms: null,
  seq: 1,
  checkedBy: null,
  checkedAt: null,
  noteCount: 0,
  hasBlob: false,
  blobBytes: null,
  blobCut: false,
  ...extra
})

// A reply with one tool call and a request that was kept: what the tree is meant to show.
const tree = (): TrajectoryNode[] => [
  node('job', { key: 'job:g1', kind: 'job', seq: 1, title: 'Conserte o login', messageId: null }),
  node('reply', { key: 'reply:m1', kind: 'reply', parentId: 'job', seq: 2, title: '', agentId: 'a1', ms: 9400 }),
  node('call', { key: 'call:u1', kind: 'call', parentId: 'reply', seq: 3, title: '', tool: 'bash', detail: 'npm test', ms: 48_000 }),
  node('req', { key: 'request:x', kind: 'request', parentId: 'reply', seq: 4, title: '', hasBlob: true, blobBytes: 2048 })
]

const note = (id: string, extra: Partial<TrajectoryNote> = {}): TrajectoryNote => ({ id, nodeId: 'call', personId: 'ana', text: 'foi aqui que quebrou', at: T, editedAt: null, ...extra })

let root: Root | undefined
const text = (): string => document.getElementById('root')!.textContent ?? ''
const button = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === name || b.getAttribute('aria-label') === name)
  if (!found) throw new Error(`no button "${name}" in: ${text()}`)
  return found as unknown as HTMLElement
}
const click = async (el: Element | null | undefined): Promise<void> => {
  if (!el) throw new Error('nothing to click')
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
}
// What the person typed, as React sees it. linkedom doesn't deliver the change React's text fields
// listen for, so the field's own handler is called with the value — what a keystroke ends up doing.
const setField = async (el: Element, value: string): Promise<void> => {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'))
  const props = key ? (el as unknown as Record<string, { onChange?: (e: unknown) => void } | undefined>)[key] : undefined
  if (!props?.onChange) throw new Error('no onChange on this field')
  await act(async () => props.onChange?.({ target: { value } }))
}
const toggle = async (el: Element): Promise<void> => {
  const box = el as unknown as { checked: boolean; dispatchEvent: (e: unknown) => boolean }
  await act(async () => {
    box.checked = !box.checked
    box.dispatchEvent(new window.Event('click', { bubbles: true }))
    box.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
}
const render = async (el: React.ReactNode): Promise<void> => {
  const host = document.createElement('div')
  document.getElementById('root')!.append(host)
  root = createRoot(host as unknown as Element)
  await act(async () => root?.render(el))
}

beforeEach(() => {
  setLang('en')
  document.getElementById('root')!.innerHTML = ''
  vi.clearAllMocks()
  loadTrajectory.mockResolvedValue({ nodes: tree(), nextBefore: null })
  loadTrajectoryNotes.mockResolvedValue({ notes: [], nextBefore: null })
  loadTrajectoryNode.mockResolvedValue({ node: node('req', { key: 'request:x', kind: 'request', parentId: 'reply', hasBlob: true, blobBytes: 2048 }), blob: '{"system":"you are Lia"}' })
  checkTrajectoryNode.mockImplementation((id, checked) => Promise.resolve({ node: node(id, { kind: 'call', checkedBy: checked ? 'ana' : null, checkedAt: checked ? T : null }) }))
  addTrajectoryNote.mockResolvedValue({ note: note('n1') })
  fake = {
    ...real.getState(),
    settings: { ...real.getState().settings, trajectoryEnabled: true },
    ready: true,
    people: [ana],
    you: 'ana',
    agents: [lia],
    conversations: [channel],
    messages: {},
    view: { kind: 'trajectory', conversationId: 'c1' }
  } as State
})
afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  root = undefined
})

describe('the way in', () => {
  it('sits in a conversation and opens the page on that conversation', async () => {
    await render(<TrajectoryButton conversationId="c1" />)

    expect(button('Trajectory')).toBeTruthy()
    await click(button('Trajectory'))

    expect(navigate).toHaveBeenCalledWith({ kind: 'trajectory', conversationId: 'c1' })
  })

  it('in a thread, is the icon alone and keeps the thread', async () => {
    await render(<TrajectoryButton conversationId="c1" threadId="t1" compact />)

    await click(button('Open the trajectory'))

    expect(navigate).toHaveBeenCalledWith({ kind: 'trajectory', conversationId: 'c1', threadId: 't1' })
  })
})

describe('the tree', () => {
  it('shows the prompt, the reply, the tool call and what was sent, with the counts', async () => {
    await render(<TrajectoryPage />)

    expect(loadTrajectory).toHaveBeenCalledWith({ conversationId: 'c1', limit: 200 })
    // A step comes open (what kept a payload starts folded: it is read on the click).
    for (const shown of ['Conserte o login', 'Lia', 'bash', 'npm test', '48s', 'What was sent', '1 step · marked: 0 · 0 comments', 'in #geral']) expect(text()).toContain(shown)
    expect(document.querySelector('[data-trajectory-node="call"]')?.getAttribute('tabindex')).toBe('-1')
  })

  it('opens a node that kept a payload, asking for it only then, and shows it with its size', async () => {
    await render(<TrajectoryPage />)
    expect(loadTrajectoryNode).not.toHaveBeenCalled()

    await click(document.querySelector('[data-trajectory-node="req"] button[aria-expanded]'))

    expect(loadTrajectoryNode).toHaveBeenCalledWith('req')
    expect(text()).toContain('"system":"you are Lia"')
    expect(text()).toContain('2 KB kept')
  })

  it('marks a node with the core, by its own id, and keeps what the core answered', async () => {
    await render(<TrajectoryPage />)

    await toggle(document.querySelector('[data-trajectory-node="call"] input[type="checkbox"]')!)

    expect(checkTrajectoryNode).toHaveBeenCalledWith('call', true)
    expect((document.querySelector('[data-trajectory-node="call"] input[type="checkbox"]') as unknown as { checked: boolean }).checked).toBe(true)
    expect(text()).toContain('marked: 1')
  })

  it('filters by what was typed, and says when nothing matches', async () => {
    await render(<TrajectoryPage />)

    const search = document.querySelector('input[type="search"]')!
    await setField(search, 'npm')

    expect(text()).toContain('npm test')
    expect(text()).not.toContain('Conserte o login')

    await setField(search, 'zzz')
    expect(text()).toContain('Nothing matches “zzz”.')
  })

  it('says it is opening instead of zero counts while the tree loads', async () => {
    let resolve!: (page: TrajectoryTree) => void
    loadTrajectory.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await render(<TrajectoryPage />)

    expect(text()).toContain('Opening…')
    expect(text()).not.toContain('0 steps')

    await act(async () => resolve({ nodes: tree(), nextBefore: null }))
    expect(text()).toContain('1 step · marked: 0 · 0 comments')
  })

  it('walks the tabs with the keyboard and labels the panel', async () => {
    await render(<TrajectoryPage />)
    const tabs = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.traj__tab')]
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1'])
    expect(tabs()[0]!.getAttribute('aria-controls')).toBe('traj-panel-tree')
    expect(document.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('traj-tab-tree')

    const press = async (key: string): Promise<void> => {
      await act(async () => {
        const e = new window.Event('keydown', { bubbles: true, cancelable: true })
        Object.assign(e, { key })
        tabs().find((t) => t.getAttribute('aria-selected') === 'true')!.dispatchEvent(e)
      })
    }
    await press('ArrowRight')
    expect(tabs()[1]!.getAttribute('aria-selected')).toBe('true')
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '0'])
    expect(document.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('traj-tab-notes')
    await press('Home')
    expect(tabs()[0]!.getAttribute('aria-selected')).toBe('true')
    await press('End')
    expect(tabs()[1]!.getAttribute('aria-selected')).toBe('true')
    await press('ArrowLeft')
    expect(tabs()[0]!.getAttribute('aria-selected')).toBe('true')
  })

  it('tries again when a payload fails to open', async () => {
    loadTrajectoryNode.mockRejectedValueOnce(new Error('offline'))
    await render(<TrajectoryPage />)

    await click(document.querySelector('[data-trajectory-node="req"] button[aria-expanded]'))
    expect(text()).toContain("Couldn't open what was kept here.")

    await click(button('Try again'))
    expect(loadTrajectoryNode).toHaveBeenCalledTimes(2)
    expect(text()).toContain('"system":"you are Lia"')
  })

  it('keeps folds for this visit only, without writing settings', async () => {
    await render(<TrajectoryPage />)

    await click(document.querySelector('[data-trajectory-node="req"] button[aria-expanded]'))
    expect(updateSettings).not.toHaveBeenCalled()

    await click(button('Fold everything'))
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('offers nothing to open when a node has no payload for this person', async () => {
    loadTrajectory.mockResolvedValue({ nodes: [node('req2', { key: 'request:y', kind: 'request', title: '', hasBlob: false })], nextBefore: null })
    await render(<TrajectoryPage />)

    expect(document.querySelector('[data-trajectory-node="req2"] .traj-node__fold')?.hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('[data-trajectory-node="req2"] .traj-payload')).toBeNull()
    expect(loadTrajectoryNode).not.toHaveBeenCalled()
  })

  it('says so when there is nothing yet', async () => {
    loadTrajectory.mockResolvedValue({ nodes: [], nextBefore: null })
    await render(<TrajectoryPage />)

    expect(text()).toContain('Nothing here yet.')
  })

  it('says so when the page could not load', async () => {
    loadTrajectory.mockRejectedValue(new Error('offline'))
    await render(<TrajectoryPage />)

    expect(text()).toContain("Couldn't load the trajectory.")
  })

  it('loads the older ones from where the page said', async () => {
    loadTrajectory.mockResolvedValueOnce({ nodes: tree(), nextBefore: 900 })
    loadTrajectory.mockResolvedValue({ nodes: [node('old', { title: 'passo antigo' })], nextBefore: null })
    await render(<TrajectoryPage />)

    await click(button('Load older'))

    expect(loadTrajectory).toHaveBeenLastCalledWith({ conversationId: 'c1', limit: 200, before: 900 })
  })
})

describe('in the hub', () => {
  it('shows the Trajectory tab to a member who is not an admin, without the admin-only tabs', async () => {
    const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
    fake = { ...fake, you: 'bia', people: [ana, bia], settings: { ...fake.settings, onboarding: { done: true } } } as State
    await render(<Hub tab="trajectory">{null}</Hub>)
    const labels = (): string[] => [...document.querySelectorAll('.hub__tab')].map((x) => x.textContent ?? '')
    expect(labels()).toContain('Trajectory')
    expect(labels()).not.toContain('Report')
    expect(labels()).not.toContain('Usage and limits')
    await click([...document.querySelectorAll('.hub__tab')].find((x) => x.textContent === 'Trajectory'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'trajectory' })
  })
})

describe('comments', () => {
  it('writes one on a node, shows it there, and counts it', async () => {
    await render(<TrajectoryPage />)

    await click(document.querySelector('[data-trajectory-node="call"] .traj-node__note-btn'))
    await setField(document.querySelector('textarea')!, 'foi aqui que quebrou')
    await click(button('Save'))

    expect(addTrajectoryNote).toHaveBeenCalledWith('call', 'foi aqui que quebrou')
    expect(text()).toContain('foi aqui que quebrou')
    expect(button('1 comment')).toBeTruthy()
  })

  it('lists every comment, with its author and the way back to the step', async () => {
    loadTrajectoryNotes.mockResolvedValue({ notes: [note('n1', { conversationId: 'c1', messageId: 'm1', nodeTitle: 'npm test', agentId: 'a1' })], nextBefore: null })
    await render(<TrajectoryPage />)

    await click(button('Comments'))

    for (const shown of ['foi aqui que quebrou', 'Ana', 'npm test', '#geral', 'Lia', 'See the step →']) expect(text()).toContain(shown)
    await click(button('See the step →'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'trajectory', conversationId: 'c1', messageId: 'm1', node: 'call', tab: 'tree' })
  })

  it('moves focus to the step a comment points to and brings it into view', async () => {
    const seen: Element[] = []
    const scrolled: Element[] = []
    const proto = window.HTMLElement.prototype as unknown as { focus: (opts?: unknown) => void; scrollIntoView?: (opts?: unknown) => void }
    const hadFocus = proto.focus
    const hadScroll = proto.scrollIntoView
    proto.focus = function (this: Element): void {
      seen.push(this)
    }
    proto.scrollIntoView = function (this: Element): void {
      scrolled.push(this)
    }
    try {
      fake = { ...fake, view: { kind: 'trajectory', conversationId: 'c1', node: 'call', tab: 'tree' } } as State
      await render(<TrajectoryPage />)
      await act(async () => new Promise((r) => setTimeout(r, 10)))
      const target = document.querySelector('[data-trajectory-node="call"]')
      expect(target).toBeTruthy()
      expect(seen).toContain(target)
      expect(scrolled).toContain(target)
    } finally {
      proto.focus = hadFocus
      proto.scrollIntoView = hadScroll
    }
  })

  it('filters the list, asking the core again', async () => {
    await render(<TrajectoryPage />)
    await click(button('Comments'))
    loadTrajectoryNotes.mockClear()

    await toggle(document.querySelector('.traj-notes__check input')!)

    expect(loadTrajectoryNotes).toHaveBeenLastCalledWith(expect.objectContaining({ checkedOnly: true, limit: 200 }))
  })

  it('says so when there are none', async () => {
    await render(<TrajectoryPage />)

    await click(button('Comments'))

    expect(text()).toContain('No comments yet.')
  })

  it('waits for the answer before saying there are no comments', async () => {
    let resolve!: (page: TrajectoryNotesPage) => void
    loadTrajectoryNotes.mockReturnValue(new Promise((r) => (resolve = r)))
    await render(<TrajectoryPage />)

    await click(button('Comments'))
    expect(text()).toContain('Opening…')
    expect(text()).not.toContain('No comments yet.')

    await act(async () => resolve({ notes: [], nextBefore: null }))
    expect(text()).toContain('No comments yet.')
  })

  it('shows the comments a node already has, from the conversation they came with', async () => {
    loadTrajectoryNotes.mockResolvedValue({ notes: [note('n1')], nextBefore: null })
    await render(<TrajectoryPage />)

    expect(loadTrajectoryNotes).toHaveBeenCalledWith({ conversationId: 'c1', limit: 200 })
    expect(text()).toContain('foi aqui que quebrou')
  })

  it('is in Portuguese too', async () => {
    setLang('pt')
    await render(<TrajectoryPage />)

    for (const shown of ['Trajetória', 'Passos', 'Comentários', 'em #geral', '1 passo · marcados: 0 · 0 comentário']) expect(text()).toContain(shown)
  })
})
