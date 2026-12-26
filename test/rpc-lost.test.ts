// What the window hears when an answer doesn't come: lost on the way (asked for again) or refused by the core.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let hear: (data: unknown) => void
let sent: { id: number; method: string }[]
let rpc: typeof import('../src/renderer/src/rpc')
beforeEach(async () => {
  vi.resetModules()
  sent = []
  const port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (r: { id: number; method: string }) => void sent.push(r) }
  hear = (data) => port.onmessage!({ data })
  const window = { addEventListener: (_: string, f: (e: unknown) => void) => queueMicrotask(() => f({ source: window, data: 'core:port', ports: [port] })), removeEventListener() {}, tucano: { connect() {} } }
  vi.stubGlobal('window', window)
  rpc = await import('../src/renderer/src/rpc')
  await rpc.connect(() => {})
})
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()))
const why = (p: Promise<unknown>): Promise<{ lost?: boolean; message: string }> => p.then(() => { throw new Error('it was answered') }, (e: { lost?: boolean; message: string }) => e)

it('tells what was lost on the way from what the core refused', async () => {
  const lost = why(rpc.call('openingPart', { asOf: 1 }))
  const refused = why(rpc.call('openingPart', { asOf: 1 }))
  hear({ id: sent[0]!.id, transport: 502 })
  hear({ id: sent[1]!.id, error: 'no' })
  expect(await lost).toMatchObject({ lost: true })
  expect((await refused).lost).toBeUndefined()
})

it('gives up on a part whose answer never comes, so that it is asked for again', async () => {
  vi.useFakeTimers()
  const never = why(rpc.call('openingPart', { asOf: 1 }))
  const slow = rpc.call('openingPart', { asOf: 1 })
  await vi.advanceTimersByTimeAsync(110_000)
  hear({ id: sent[1]!.id, result: 'here' })
  expect(await slow).toBe('here')
  await vi.advanceTimersByTimeAsync(11_000)
  expect(await never).toMatchObject({ lost: true })
})
