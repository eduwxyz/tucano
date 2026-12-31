import { expect, test, vi } from 'vitest'
import { resolveTarget } from '../Workflows'
import { Agent, Conversation, Snapshot } from '../Models'
import { RoutineClock } from '../RoutineClock'
import { Store } from '../../app/Store'
import type { Server } from '../../app/Servers'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {} } }))
vi.mock('../../ui/L10n', () => ({ t: (x: string) => x }))
vi.mock('../../app/Notifications', () => ({ Notifications: { token: async () => null } }))
vi.mock('../../app/Offline', () => ({
  Offline: class {
    pending = []
    chatPins() {
      return new Set<string>()
    }
    saveChatPins() {}
    favorites() { return [] }
    saveFavorites() {}
    muted() {
      return []
    }
    recent() {
      return null
    }
    cache() {}
  },
}))
vi.mock('../Link', () => ({
  Link: class {
    call = call
    static Failure = { Refused: class {}, SignedOut: class {} }
  },
}))

test('the inbox tracks main draft presence without refreshing on each keystroke', () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  const initial = store.getVersion()
  store.keepDraft('thread', 'c', 'root')
  expect(store.getVersion()).toBe(initial)
  store.keepDraft('one', 'c', null)
  const visible = store.getVersion()
  expect(visible).toBeGreaterThan(initial)
  store.keepDraft('two', 'c', null)
  expect(store.getVersion()).toBe(visible)
  store.keepDraft('   ', 'c', null)
  expect(store.getVersion()).toBeGreaterThan(visible)
  expect(store.draft('c', null)).toBe('')
  expect(store.draft('c', 'root')).toBe('thread')
})

test('chat pins are saved before display and do not change notification settings', () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  const save = vi.spyOn(store.offline, 'saveChatPins')
  store.toggleChatPin('direct')
  store.toggleChatPin('channel')
  expect(save).toHaveBeenLastCalledWith(new Set(['direct', 'channel']))
  store.toggleChatPin('direct')
  expect(store.chatPins).toEqual(new Set(['channel']))
  save.mockImplementationOnce(() => { throw new Error('disk full') })
  store.toggleChatPin('channel')
  expect(store.chatPins).toEqual(new Set(['channel']))
  expect(store.problem).toBeTruthy()
  expect(store.muted).toEqual([])
})

test('favorites keep IDs only, newest first, and failed writes preserve the selection', () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  store.toggleFavorite('one', 'a')
  store.toggleFavorite('two', 'b')
  expect(store.favorites).toEqual([['two', 'b'], ['one', 'a']])
  expect(store.isFavorite('two', 'a')).toBe(false)
  store.toggleFavorite('two', 'b')
  vi.spyOn(store.offline, 'saveFavorites').mockImplementationOnce(() => { throw Error() })
  store.toggleFavorite('one', 'a')
  expect(store.favorites).toEqual([['one', 'a']])
})

test('an unknown, ambiguous or stale recipient cannot fall back to a team channel', () => {
  const agent = new Agent({ id: 'a', name: 'Vera', handle: 'vera' })
  const channel = new Conversation({ id: 'c', kind: 'channel', name: 'geral' })
  for (const text of ['@Vrea teste', ' @ teste', '@estranho: algo']) {
    expect(resolveTarget(text, '#c', [agent], [channel]).kind).toBe('invalid')
  }
  expect(resolveTarget('@vera', null, [agent, agent], [channel]).kind).toBe('invalid')
  expect(resolveTarget('oi', '@removed', [agent], [channel]).kind).toBe('invalid')
  expect(resolveTarget('oi', '@a', [agent], [channel])).toEqual({ kind: 'agent', agent })
  expect(resolveTarget('@VERA, oi', '#c', [agent], [channel])).toEqual({ kind: 'agent', agent })
})

test('reopening an old thread keeps the cursor at 101, with no holes or duplicates after reconnect', async () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: 'm' + (i + 1), conversationId: 'c', at: i + 1 }))
  const snapshot = Snapshot.decode({
    conversations: [{ id: 'c', kind: 'channel' }],
    since: { c: 101 },
    messages: [rows[0], ...rows.slice(100), { id: 'reply', conversationId: 'c', threadId: 'm1', at: 201 }],
    you: 'me',
    inbox: { documents: [{ doc: { id: 'd', version: 2, name: 'proposta' } }] },
  })
  let pages = 0
  call.mockImplementation(async (method, p) => {
    if (method === 'snapshot') return snapshot
    if (method === 'olderMessages') {
      pages++
      expect(p.before).toBe(101)
      return { messages: rows.slice(0, 100), since: 0 }
    }
    return null
  })
  await store.reload()
  expect(store.waitingCount).toBe(1)
  expect(store.timeline('c')).toHaveLength(101)
  expect(await store.loadOlder('c')).toBe(true)
  expect(store.timeline('c').map((m) => m.id)).toEqual(rows.map((m) => m.id))
  await store.reload()
  expect(store.timeline('c').map((m) => m.id)).toEqual(rows.map((m) => m.id))
  expect(store.thread('m1').map((m) => m.id)).toEqual(['reply'])
  expect(pages).toBe(1)
  expect(store.wholeHistory.has('c')).toBe(true)
})

test('a local schedule previews three future runs, or only the next single run', () => {
  const now = new Date(2026, 11, 12, 9, 0)
  const dates = RoutineClock.upcoming(new Set([6]), 540, false, now)
  expect(dates.map((date) => date.getDate())).toEqual([19, 26, 2])
  expect(RoutineClock.upcoming(new Set([6]), 541, true, now)).toEqual([new Date(2026, 11, 12, 9, 1)])
})
