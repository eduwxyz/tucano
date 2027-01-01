// The window's store, driven as the core drives it: a snapshot, then events over the port.
import { beforeAll, describe, expect, it } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import type { Conversation, Message } from '../src/shared/types'

type Store = typeof import('../src/renderer/src/store')
let store: Store
let emit: (e: CoreEvent) => void
const asked: { method: string; params: unknown }[] = []

const conv = (id: string): Conversation => ({ id, kind: 'channel', name: id, members: [], threads: true }) as Conversation
const msg = (id: string, conversationId: string, at: number, extra: Partial<Message> = {}): Message => ({ id, conversationId, author: { kind: 'person', id: 'p1' }, text: id, at, ...extra })

// c1 opens with its last three messages (from t=10) and, from before that, a routine's run (t=2).
const opening = [msg('ask', 'c1', 2, { author: { kind: 'routine', id: 'r1' } }), msg('m10', 'c1', 10), msg('m11', 'c1', 11), msg('root', 'c1', 12), msg('r1', 'c1', 13, { threadId: 'root' }), msg('x1', 'c2', 5)]
const older = [msg('m8', 'c1', 8), msg('m9', 'c1', 9)]

beforeAll(async () => {
  let listener: ((e: unknown) => void) | null = null
  const port = {
    onmessage: null as ((m: { data: unknown }) => void) | null,
    postMessage(req: { id: number; method: string; params: unknown }) {
      asked.push({ method: req.method, params: req.params })
      const result =
        req.method === 'snapshot'
          ? { settings: { workspaceName: 'Edu', language: 'pt', engines: {} }, agents: [], conversations: [conv('c1'), conv('c2')], messages: opening, since: { c1: 10 }, connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac', packaged: false, isolatedComputers: true, people: [], you: '' }
          : req.method === 'olderMessages'
            ? { messages: [...older, opening[0]], since: 0 }
            : undefined
      queueMicrotask(() => port.onmessage!({ data: { id: req.id, result } }))
    }
  }
  const win: Record<string, unknown> = {
    addEventListener: (_: string, l: (e: unknown) => void) => (listener = l),
    removeEventListener: () => {},
    tucano: { onNavigate: () => {}, viewing: () => {}, connect: () => queueMicrotask(() => listener!({ source: win, data: 'core:port', ports: [port] })) }
  }
  ;(globalThis as Record<string, unknown>).window = win
  store = await import('../src/renderer/src/store')
  await store.start()
  emit = (event) => port.onmessage!({ data: { event } })
})

describe("the window's messages", () => {
  it('come per conversation; the timeline starts where they are whole, the older run kept aside', () => {
    const s = store.getState()
    expect(store.messagesIn(s, 'c1').map((m) => m.id)).toEqual(['ask', 'm10', 'm11', 'root', 'r1'])
    expect(store.timelineOf(s, 'c1').map((m) => m.id)).toEqual(['m10', 'm11', 'root'])
    expect(store.messageById(s, 'ask')?.author.kind).toBe('routine')
    expect(store.repliesOf(s, 'c1', 'root').map((m) => m.id)).toEqual(['r1'])
    expect(s.history).toEqual({ c1: 10 })
  })

  it('stream without waking the store: only the text of that message grows', () => {
    emit({ type: 'message', message: msg('reply', 'c1', 14, { author: { kind: 'agent', id: 'a1' }, text: '', threadId: 'root', run: { status: 'working', steps: [] } }) })
    const before = store.getState()
    expect(store.isWorking(before, 'c1')).toBe(true)
    expect(store.workingIds(before, 'c1', 'root')).toEqual(['reply'])
    expect(store.workingIds(before, 'c1')).toEqual([])
    emit({ type: 'delta', id: 'reply', text: 'Olá, ' })
    emit({ type: 'delta', id: 'reply', text: 'Edu' })
    expect(store.getState()).toBe(before)
    expect(store.liveText('reply')).toBe('Olá, Edu')
    // The full message carries the text so far: the streamed copy goes.
    emit({ type: 'message', message: msg('reply', 'c1', 14, { author: { kind: 'agent', id: 'a1' }, text: 'Olá, Edu!', threadId: 'root', run: { status: 'done', steps: [] } }) })
    expect(store.liveText('reply')).toBeUndefined()
    expect(store.messageById(store.getState(), 'reply')?.text).toBe('Olá, Edu!')
    expect(store.workingAgents(store.getState()).size).toBe(0)
  })

  it("keeps a thread's replies the same array while only another thread changes", () => {
    emit({ type: 'message', message: msg('other', 'c1', 15) })
    const replies = store.repliesOf(store.getState(), 'c1', 'root')
    emit({ type: 'message', message: msg('r-other', 'c1', 16, { threadId: 'other' }) })
    expect(store.repliesOf(store.getState(), 'c1', 'root')).toBe(replies)
    expect(store.repliesOf(store.getState(), 'c1', 'other').map((m) => m.id)).toEqual(['r-other'])
  })

  it("doesn't wake the store for a browser's frame", () => {
    const before = store.getState()
    emit({ type: 'browser_frame', agentId: 'a1', lane: 'a1', frame: 'data:image/jpeg;base64,AAAA' })
    expect(store.getState()).toBe(before)
  })

  it("keep each profile of an agent's browser apart, and say when where they are signed in changed", () => {
    const view = (lane: string, url: string) => ({ agentId: 'a1', lane, url, title: '', shown: false, log: [], at: 1 })
    emit({ type: 'browser', view: view('a1', 'https://time.example') })
    emit({ type: 'browser', view: { ...view('a1~p1', 'https://meu.example'), person: 'p1' } })
    emit({ type: 'browser', view: view('a1', 'https://time.example/2') })
    expect(store.getState().browsers.map((b) => [b.lane, b.url])).toEqual([['a1~p1', 'https://meu.example'], ['a1', 'https://time.example/2']])
    const rev = store.getState().browserSessionsRev
    emit({ type: 'browser_sessions' })
    expect(store.getState().browserSessionsRev).toBe(rev + 1)
  })

  it('load older ones in time order, once, and then the timeline is whole', async () => {
    await Promise.all([store.loadOlder('c1'), store.loadOlder('c1')])
    expect(asked.filter((a) => a.method === 'olderMessages')).toEqual([{ method: 'olderMessages', params: { conversationId: 'c1', before: 10 } }])
    const s = store.getState()
    expect(store.messagesIn(s, 'c1').map((m) => m.id)).toEqual(['ask', 'm8', 'm9', 'm10', 'm11', 'root', 'r1', 'reply', 'other', 'r-other'])
    expect(store.timelineOf(s, 'c1').map((m) => m.id)).toEqual(['ask', 'm8', 'm9', 'm10', 'm11', 'root', 'other'])
    expect(s.history).toEqual({})
    await store.loadOlder('c1') // nothing more to ask for
    expect(asked.filter((a) => a.method === 'olderMessages')).toHaveLength(1)
  })

  it('drop a conversation whole when it goes', () => {
    emit({ type: 'conversation_removed', id: 'c1' })
    expect(store.messagesIn(store.getState(), 'c1')).toEqual([])
    expect(store.messagesIn(store.getState(), 'c2').map((m) => m.id)).toEqual(['x1'])
  })
})

describe('the navigation history', () => {
  it('walks back and forward through the screens, like Slack', () => {
    // Open on a channel: the first screen has no history.
    let s = store.getState()
    const start = s.view
    expect(start).not.toBeNull()
    expect(s.navBack).toEqual([])
    expect(s.navForward).toEqual([])

    // The same screen again doesn't start a step.
    store.navigate({ ...start! })
    s = store.getState()
    expect(s.navBack).toEqual([])
    expect(s.navForward).toEqual([])

    // A channel, then a DM: each step stacks behind.
    store.navigate({ kind: 'conversation', id: 'geral' })
    store.navigate({ kind: 'conversation', id: 'dm' })
    s = store.getState()
    expect(s.view).toEqual({ kind: 'conversation', id: 'dm' })
    expect(s.navBack).toEqual([{ kind: 'conversation', id: 'c2' }, { kind: 'conversation', id: 'geral' }])
    expect(s.navForward).toEqual([])

    // Back: the DM goes ahead, the channel comes back.
    store.goBack()
    s = store.getState()
    expect(s.view).toEqual({ kind: 'conversation', id: 'geral' })
    expect(s.navBack).toEqual([{ kind: 'conversation', id: 'c2' }])
    expect(s.navForward).toEqual([{ kind: 'conversation', id: 'dm' }])

    // Back again: the first screen, with both ahead.
    store.goBack()
    s = store.getState()
    expect(s.view).toEqual({ kind: 'conversation', id: 'c2' })
    expect(s.navBack).toEqual([])
    expect(s.navForward).toEqual([{ kind: 'conversation', id: 'dm' }, { kind: 'conversation', id: 'geral' }])

    // Forward: the channel, then the DM again.
    store.goForward()
    store.goForward()
    s = store.getState()
    expect(s.view).toEqual({ kind: 'conversation', id: 'dm' })
    expect(s.navBack).toEqual([{ kind: 'conversation', id: 'c2' }, { kind: 'conversation', id: 'geral' }])
    expect(s.navForward).toEqual([])

    // Nothing more ahead: forward is a no-op.
    store.goForward()
    s = store.getState()
    expect(s.view).toEqual({ kind: 'conversation', id: 'dm' })
    expect(s.navForward).toEqual([])

    // A new navigation branches: the forward stack clears.
    store.navigate({ kind: 'conversation', id: 'other' })
    s = store.getState()
    expect(s.navBack).toEqual([
      { kind: 'conversation', id: 'c2' },
      { kind: 'conversation', id: 'geral' },
      { kind: 'conversation', id: 'dm' }
    ])
    expect(s.navForward).toEqual([])
  })

  it('treats the Tuca builder as an overlay, not a step', () => {
    const before = store.getState()
    const where = before.view!
    expect(where).not.toBeNull()

    // Opening the builder leaves the history alone.
    store.navigate({ kind: 'tuca', from: where })
    let s = store.getState()
    expect(s.navBack).toEqual(before.navBack)
    expect(s.navForward).toEqual(before.navForward)

    // Closing it (back to `from`) isn't a step either.
    store.navigate(where)
    s = store.getState()
    expect(s.view).toEqual(where)
    expect(s.navBack).toEqual(before.navBack)
    expect(s.navForward).toEqual(before.navForward)

    // Back, on the Tuca's screen, closes it: to where it was opened from, with the history as it was.
    store.navigate({ kind: 'tuca', from: where })
    store.goBack()
    s = store.getState()
    expect(s.view).toEqual(where)
    expect(s.navBack).toEqual(before.navBack)
    expect(s.navForward).toEqual(before.navForward)

    // Leaving the builder for somewhere else steps from where it was opened.
    store.navigate({ kind: 'tuca', from: where })
    store.navigate({ kind: 'conversation', id: 'built' })
    s = store.getState()
    expect(s.view).toEqual({ kind: 'conversation', id: 'built' })
    expect(s.navBack).toEqual([...before.navBack, where])
    expect(s.navForward).toEqual([])
  })
})

describe('the history, when something in it is removed', () => {
  it('forgets the page of an agent that is gone, and keeps to its last 50 steps', () => {
    store.navigate({ kind: 'agent', id: 'gone' })
    store.navigate({ kind: 'board' })
    expect(store.getState().navBack).toContainEqual({ kind: 'agent', id: 'gone' })
    emit({ type: 'agent_removed', id: 'gone' })
    expect(store.getState().navBack).not.toContainEqual({ kind: 'agent', id: 'gone' })
    for (let i = 0; i < 60; i++) store.navigate(i % 2 ? { kind: 'board' } : { kind: 'approvals' })
    expect(store.getState().navBack).toHaveLength(50)
  })
})


describe('the side panel over the whole page', () => {
  it('widens only while a panel is open, and closing or leaving brings the conversation back', () => {
    store.navigate({ kind: 'conversation', id: 'c2' })
    store.widenPanel(true)
    expect(store.getState().panelWide).toBe(false) // nothing to widen
    store.openThread('x1')
    store.widenPanel(true)
    expect(store.getState().panelWide).toBe(true)
    store.openPanel({ kind: 'artifact', id: 'f1' }) // another panel in its place stays wide
    expect(store.getState().panelWide).toBe(true)
    store.openPanel(null)
    expect(store.getState().panelWide).toBe(false)
    store.openThread('x1')
    store.widenPanel(true)
    store.navigate({ kind: 'routines' })
    expect(store.getState()).toMatchObject({ panel: null, panelWide: false })
  })

  it('a file opened from a thread closes back to that thread, not to nothing', () => {
    store.navigate({ kind: 'conversation', id: 'c2' })
    store.openThread('x1')
    store.openPanel({ kind: 'artifact', id: 'video' }) // a video posted in the thread
    expect(store.getState().panel).toEqual({ kind: 'artifact', id: 'video' })
    store.closePanel()
    expect(store.getState().panel).toEqual({ kind: 'thread', id: 'x1' })
    store.closePanel() // the thread's own close: now nothing
    expect(store.getState().panel).toBe(null)
    // Opened with no thread under it, it just closes.
    store.openPanel({ kind: 'artifact', id: 'video' })
    store.closePanel()
    expect(store.getState().panel).toBe(null)
    // Back in the conversation, the thread that was open is back, under the file, which closes to it.
    store.openThread('x1')
    store.navigate({ kind: 'routines' })
    store.navigate({ kind: 'conversation', id: 'c2' })
    expect(store.getState().panel).toEqual({ kind: 'thread', id: 'x1' })
    store.openPanel({ kind: 'artifact', id: 'video' })
    store.closePanel()
    expect(store.getState().panel).toEqual({ kind: 'thread', id: 'x1' })
  })

  it('remembers the thread open in each conversation when leaving it and coming back', () => {
    store.navigate({ kind: 'conversation', id: 'c2' })
    store.openPanel(null) // start with none remembered
    store.openThread('x1')
    store.navigate({ kind: 'conversation', id: 'c1' })
    expect(store.getState().panel).toBe(null)
    store.navigate({ kind: 'conversation', id: 'c2' })
    expect(store.getState().panel).toEqual({ kind: 'thread', id: 'x1' })
    // Leaving for another screen and coming back reopens it too.
    store.navigate({ kind: 'routines' })
    store.navigate({ kind: 'conversation', id: 'c2' })
    expect(store.getState().panel).toEqual({ kind: 'thread', id: 'x1' })
    // Closed by the person, it stays closed when they come back.
    store.openPanel(null)
    store.navigate({ kind: 'conversation', id: 'c1' })
    store.navigate({ kind: 'conversation', id: 'c2' })
    expect(store.getState().panel).toBe(null)
    // Back and forward carry the thread as well.
    store.openThread('x2')
    store.navigate({ kind: 'conversation', id: 'c1' })
    store.goBack()
    expect(store.getState().panel).toEqual({ kind: 'thread', id: 'x2' })
  })

  it('does not carry a thread hidden under a file into another conversation', () => {
    store.navigate({ kind: 'conversation', id: 'c8' })
    store.openPanel(null)
    store.openThread('x1')
    store.openPanel({ kind: 'artifact', id: 'video' }) // covers x1 in c8
    store.navigate({ kind: 'conversation', id: 'c9' })
    store.navigate({ kind: 'conversation', id: 'c8' })
    expect(store.getState().panel).toEqual({ kind: 'thread', id: 'x1' })
    store.navigate({ kind: 'conversation', id: 'c9' })
    expect(store.getState().panel).toBe(null)
    expect(store.getState().panelUnder).toBe(null)
    expect(store.getState().openThreads.c9).toBeUndefined()
  })

  it('drops a thread deleted under a covering file instead of saving it again', () => {
    store.navigate({ kind: 'conversation', id: 'c10' })
    store.openPanel(null)
    store.openThread('x10')
    store.openPanel({ kind: 'artifact', id: 'video' })
    emit({ type: 'messages_removed', conversationId: 'c10', ids: ['x10'], artifacts: [] })
    expect(store.getState().panelUnder).toBe(null)
    store.navigate({ kind: 'conversation', id: 'c11' })
    store.navigate({ kind: 'conversation', id: 'c10' })
    expect(store.getState().panel).toBe(null)
    expect(store.getState().openThreads.c10).toBeUndefined()
  })

  it('drops the covered thread when its conversation is removed', () => {
    store.navigate({ kind: 'conversation', id: 'c20' })
    store.openPanel(null)
    store.openThread('x20')
    store.openPanel({ kind: 'artifact', id: 'video' })
    emit({ type: 'conversation_removed', id: 'c20' })
    expect(store.getState().panelUnder).toBe(null)
    store.navigate({ kind: 'conversation', id: 'c21' })
    store.navigate({ kind: 'conversation', id: 'c2' })
    expect(store.getState().panel).toBe(null)
    expect(store.getState().openThreads.c2).toBeUndefined()
  })
})

describe('questions asked in threads', () => {
  it("from the channel, finds the questions still open in its threads, oldest first", () => {
    const ask = (id: string, at: number, threadId?: string, status: 'waiting_input' | 'done' = 'waiting_input'): Message =>
      msg(id, 'c2', at, { author: { kind: 'agent', id: 'a1' }, ...(threadId ? { threadId } : {}), run: { status, steps: [] } })
    emit({ type: 'message', message: ask('q-x1', 17, 'x1') })
    emit({ type: 'message', message: ask('q-x2', 18, 'x2') })
    emit({ type: 'message', message: ask('q-here', 19) })
    const s = store.getState()
    expect(store.threadAsksIn(s, 'c2').map((m) => m.id)).toEqual(['q-x1', 'q-x2'])
    expect(store.askerIn(s, 'c2')?.id).toBe('q-here') // the channel's own question stays its own
    expect(store.askerIn(s, 'c2', 'x1')?.id).toBe('q-x1')
    // Answered, it leaves.
    emit({ type: 'message', message: ask('q-x1', 17, 'x1', 'done') })
    emit({ type: 'message', message: ask('q-here', 19, undefined, 'done') })
    expect(store.threadAsksIn(store.getState(), 'c2').map((m) => m.id)).toEqual(['q-x2'])
    emit({ type: 'message', message: ask('q-x2', 18, 'x2', 'done') })
    expect(store.threadAsksIn(store.getState(), 'c2')).toEqual([])
  })
})
