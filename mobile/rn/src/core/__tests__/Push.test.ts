import { afterEach, expect, test, vi } from 'vitest'
import { pushHandle } from '../Push'

afterEach(() => { vi.unstubAllGlobals() })

test('Android registration sends a case-sensitive token to the relay only', async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ handle: 'sealed' }))
  vi.stubGlobal('fetch', send)
  const signal = new AbortController().signal
  await expect(pushHandle('Mixed-Case:123', signal)).resolves.toBe('sealed')
  expect(send).toHaveBeenCalledWith('https://tucano.sh/api/push/register', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ platform: 'android', token: 'Mixed-Case:123' }), signal,
  }))
})

test('a relay outage or incomplete answer can be retried', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(Response.json({})))
  const signal = new AbortController().signal
  await expect(pushHandle('abc', signal)).rejects.toThrow('registration failed')
  await expect(pushHandle('abc', signal)).rejects.toThrow('Missing push handle')
})

test('a channel mute requires acknowledgement from a compatible relay', async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ handle: 'old' })).mockResolvedValueOnce(Response.json({ handle: 'new', filtered: true }))
  vi.stubGlobal('fetch', send)
  const signal = new AbortController().signal
  await expect(pushHandle('token', signal, ['chat'])).rejects.toThrow('Filters unavailable')
  await expect(pushHandle('token', signal, ['chat'])).resolves.toBe('new')
  expect(JSON.parse(send.mock.calls[1][1].body).muted).toEqual(['chat'])
})
