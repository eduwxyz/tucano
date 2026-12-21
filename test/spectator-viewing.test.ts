// Opening a conversation tells the core where this window is (`tucano.viewing`, which on a server is a
// POST to /viewing) and marks it read. That goes around rpc.call, so a spectator's window must not say it:
// it would clear the unread of whoever the snapshot belongs to. The store starts against a stand-in core.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../src/shared/rpc'

type Port = { onmessage: ((m: { data: unknown }) => void) | null; postMessage: (req: { id: number; method: string }) => void }

async function boot(spectator: boolean): Promise<{ viewing: ReturnType<typeof vi.fn>; sent: string[]; navigate: (id: string) => void }> {
  vi.resetModules()
  const sent: string[] = []
  const viewing = vi.fn()
  const store = await import('../src/renderer/src/store')
  const base = store.getState()
  const snap = {
    ...base,
    you: 'ana',
    people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }],
    agents: [],
    conversations: [
      { id: 'c1', kind: 'channel', name: 'geral', members: [], unread: 2 },
      { id: 'c2', kind: 'channel', name: 'dev', members: [], unread: 3 }
    ],
    messages: [],
    browsers: [],
    ...(spectator ? { spectator: true } : {})
  } as unknown as Snapshot
  const port: Port = {
    onmessage: null,
    postMessage: (req) => {
      sent.push(req.method)
      queueMicrotask(() => port.onmessage?.({ data: { id: req.id, result: req.method === 'snapshot' ? snap : undefined } }))
    }
  }
  let listener: ((e: unknown) => void) | undefined
  const win = {
    addEventListener: (type: string, fn: (e: unknown) => void) => type === 'message' && (listener = fn),
    removeEventListener: () => {},
    tucano: { connect: () => listener?.({ source: win, data: 'core:port', ports: [port] }), onNavigate: () => {}, viewing }
  }
  vi.stubGlobal('window', win)
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  await store.start()
  return { viewing, sent, navigate: (id) => store.navigate({ kind: 'conversation', id }) }
}

beforeEach(() => vi.unstubAllGlobals())

describe('where a window is looking', () => {
  it('watching, opening and switching conversations tells the core nothing and marks nothing read', async () => {
    const { viewing, sent, navigate } = await boot(true)
    navigate('c2')
    navigate('c1')
    expect(viewing).not.toHaveBeenCalled()
    expect(sent).toEqual(['snapshot'])
  })

  it('without the flag, the core hears each conversation opened and it is marked read, as before', async () => {
    const { viewing, sent, navigate } = await boot(false)
    navigate('c2')
    expect(viewing.mock.calls.map((c) => c[0])).toEqual(['c1', 'c2'])
    expect(sent.filter((m) => m === 'markRead')).toHaveLength(2)
  })
})
