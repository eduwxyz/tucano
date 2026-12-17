// xAI's device grant, with both endpoints pinned to a local stub: the flow follows Quotable's
// client id, scope and verification URL rewrite, and never reaches a real Grok account in tests.
import { createServer, type Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GrokDeviceLogin } from '../src/core/grok-oauth'

let server: Server | undefined
const old = { device: process.env['TUCANO_GROK_DEVICE_ENDPOINT'], token: process.env['TUCANO_GROK_TOKEN_ENDPOINT'] }

afterEach(async () => {
  process.env['TUCANO_GROK_DEVICE_ENDPOINT'] = old.device
  process.env['TUCANO_GROK_TOKEN_ENDPOINT'] = old.token
  await new Promise<void>((resolve) => server?.close(() => resolve()))
  server = undefined
})

async function stub(attempts: number): Promise<{ deviceUrl: string; tokenUrl: string; seen: () => { device: string; token: string[] } }> {
  const requests = { device: '', token: [] as string[] }
  let polled = 0
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += String(c)))
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/device') {
        requests.device = body
        res.end(JSON.stringify({ user_code: 'ABCD-1234', device_code: 'dev-1', verification_uri: 'https://auth.x.ai/oauth2/device/activate', interval: 1, expires_in: 60 }))
        return
      }
      requests.token.push(body)
      polled++
      if (polled < attempts) {
        res.statusCode = 400
        res.end(JSON.stringify({ error: 'authorization_pending' }))
        return
      }
      res.end(JSON.stringify({ access_token: 'stub-access', refresh_token: 'stub-refresh', expires_in: 3600 }))
    })
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('The stub has no port')
  const base = `http://127.0.0.1:${address.port}`
  process.env['TUCANO_GROK_DEVICE_ENDPOINT'] = `${base}/device`
  process.env['TUCANO_GROK_TOKEN_ENDPOINT'] = `${base}/token`
  return { deviceUrl: `${base}/device`, tokenUrl: `${base}/token`, seen: () => requests }
}

const params = (body: string): Record<string, string> => Object.fromEntries(new URLSearchParams(body).entries())

describe('Grok device sign-in', () => {
  it('shows the rewritten verification page and saves the stub token after polling', async () => {
    const { seen } = await stub(2)
    const save = vi.fn(async (_id: string, _token: string): Promise<void> => {})
    const done = vi.fn()
    const login = new GrokDeviceLogin({ save, done })
    const screen = login.start('grok01', 'Work')
    expect(screen.kind).toBe('device')
    expect(screen.code).toBeUndefined() // the start request has not answered yet
    await vi.waitFor(() => expect(screen.code).toBe('ABCD-1234'), { timeout: 2_000 })
    expect(screen.url).toBe('https://accounts.x.ai/oauth2/device/activate')
    expect(screen.state).toBe('running')
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith('grok01'), { timeout: 5_000 })
    expect(save).toHaveBeenCalledWith('grok01', expect.stringContaining('"access_token":"stub-access"'))
    const fields = params(seen().device)
    expect(fields.client_id).toBe('b1a00492-073a-47ea-816f-4c329264a828')
    expect(fields.scope).toBe('openid profile email offline_access grok-cli:access api:access')
    const token = params(seen().token[0]!)
    expect(token.grant_type).toBe('urn:ietf:params:oauth:grant-type:device_code')
    expect(token.device_code).toBe('dev-1')
    expect(login.current()?.state).toBe('done')
  })

  it('stops polling on Escape and keeps no live request open', async () => {
    const { seen } = await stub(5)
    const login = new GrokDeviceLogin({ save: async () => {}, done: () => {} })
    const screen = login.start('grok02', 'Work')
    await vi.waitFor(() => expect(screen.code).toBe('ABCD-1234'), { timeout: 2_000 })
    login.input(screen.id, { key: 'esc' })
    expect(login.current()?.state).toBe('cancelled')
    const before = seen().token.length
    await new Promise((resolve) => setTimeout(resolve, 1_300))
    expect(seen().token.length).toBe(before)
  })
})
