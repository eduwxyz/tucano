// Which conversation a window asks the core for first: the one it is about to show. The desktop app opens where it was
// left, which it knows before the core says who is looking; a browser, on its address; a notification clicked while the
// app opens, on what it was about.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Params, Snapshot } from '../src/shared/rpc'
import type { Conversation, Settings } from '../src/shared/types'

const channel = (id: string): Conversation => ({ id, kind: 'channel', name: id, members: [] })
const snap = { settings: { language: 'en', engines: {}, onboarding: { done: true } } as unknown as Settings, agents: [], conversations: [channel('general'), channel('news')], messages: [], since: {}, connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac', packaged: false, isolatedComputers: true, people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], you: 'ana' } as unknown as Snapshot
let asked: Params<'snapshot'>[]
let open: (id: string) => void
let stored: Map<string, string>

// A window that starts: a new page, on the storage the one before it left.
async function start(workspace: string | undefined, { hash, clicked }: { hash?: string; clicked?: string } = {}): Promise<typeof import('../src/renderer/src/store')> {
  vi.resetModules()
  const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) }
  vi.stubGlobal('localStorage', new Proxy(storage, { ownKeys: () => [...stored.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }))
  vi.stubGlobal('location', { hash: hash ?? '', pathname: '/', search: '' })
  vi.stubGlobal('history', { state: null, replaceState() {} })
  vi.stubGlobal('window', { addEventListener() {}, ...(hash !== undefined ? { __TUCANO_WEB__: true } : {}), tucano: { onNavigate: (go: (id: string) => void) => void (open = go), viewing() {}, ...(workspace ? { workspaces: { list: async () => ({ selected: workspace }) } } : {}) } })
  vi.doMock('../src/renderer/src/rpc', () => ({ connect: async () => void (clicked && open(clicked)), disconnect() {}, call: async (method: string, params: Params<'snapshot'>) => (method === 'snapshot' ? (asked.push(params), snap) : undefined) }))
  const store = await import('../src/renderer/src/store')
  await store.start()
  return store
}
beforeEach(() => ((asked = []), (stored = new Map())))
afterEach(() => (vi.unstubAllGlobals(), vi.doUnmock('../src/renderer/src/rpc')))

it('the desktop app asks for the conversation it was left on', async () => {
  const store = await start('one')
  store.navigate({ kind: 'conversation', id: 'news' })
  expect((await start('one')).getState().view).toEqual({ kind: 'conversation', id: 'news' })
  // Another workspace has its own; and one left on a page has no conversation to ask for.
  const other = await start('two')
  other.navigate({ kind: 'board' })
  await start('two')
  expect(asked).toEqual([{ first: true }, { first: true, open: 'news' }, { first: true }, { first: true }])
})

it('a notification clicked while it opens comes before where it was left', async () => {
  ;(await start('one')).navigate({ kind: 'conversation', id: 'news' })
  expect((await start('one', { clicked: 'general' })).getState().view).toMatchObject({ kind: 'conversation', id: 'general' })
  expect(asked.at(-1)).toEqual({ first: true, open: 'general' })
})

it('a browser asks for the one in its address', async () => {
  await start(undefined, { hash: '#/c/news' })
  await start(undefined, { hash: '#/board' })
  expect(asked).toEqual([{ first: true, open: 'news' }, { first: true }])
})
