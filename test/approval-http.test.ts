// Aprovar or Recusar on a notification: which approvals get the buttons (src/core/push.ts), and the
// server's route the phone posts to (src/server/approval-http.ts), over real HTTP, against a stand-in
// for the core's port that answers as the core does.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buttonsFor } from '../src/core/push'
import { APPROVAL_PATH, approvalRequest, coreCaller, type CoreCall } from '../src/server/approval-http'
import { LIGAR_CONTA } from '../src/shared/types'
import { COFRE } from '../src/shared/vault'

describe('which approvals a notification answers', () => {
  const a = { connectorId: 'computador', tool: 'bash', highRisk: false, state: 'pending' as const }
  it('one the card answers with a tap does; a key, an account, a risky command or a decided one does not', () => {
    expect(buttonsFor(a)).toBe(true)
    expect(buttonsFor({ ...a, connectorId: COFRE })).toBe(false)
    expect(buttonsFor({ ...a, tool: LIGAR_CONTA })).toBe(false)
    expect(buttonsFor({ ...a, highRisk: true })).toBe(false)
    expect(buttonsFor({ ...a, state: 'approved' })).toBe(false)
  })
})

// A line to a stand-in core that answers as src/core/index.ts handle() does: { id, result } or { id, error }.
const line = (answer: (data: { id: number; method: string; params: unknown }, say: (msg: unknown) => void, end: () => void) => void, closes: { n: number } = { n: 0 }) =>
  coreCaller((onMessage, onClose) => ({ post: (data) => answer(data as { id: number; method: string; params: unknown }, onMessage, onClose), close: () => void closes.n++ }), 50)

describe('coreCaller', () => {
  it('sends one call, takes only its answer and closes the line', async () => {
    const seen: unknown[] = []
    const closes = { n: 0 }
    const call = line((data, say) => {
      seen.push(data)
      say({ event: { type: 'agent' } }) // the person's events come down the same line
      say({ id: data.id + 100, result: 'someone else’s' })
      say({ id: data.id, result: null })
    }, closes)
    expect(await call('decideApproval', { id: 'ap1', decision: 'approved' })).toEqual({ ok: true, result: null })
    expect(seen).toEqual([{ id: 1, method: 'decideApproval', params: { id: 'ap1', decision: 'approved' } }])
    expect(closes.n).toBe(1)
  })

  it('says the core’s words when it refuses, closed when it ends the line, and timeout when it never answers', async () => {
    expect(await line((data, say) => say({ id: data.id, error: 'Cole a chave no card.' }))('decideApproval', {})).toEqual({ ok: false, error: 'Cole a chave no card.' })
    expect(await line((_d, _s, end) => end())('decideApproval', {})).toEqual({ ok: false, error: 'closed', closed: true })
    expect(await line(() => {})('decideApproval', {})).toEqual({ ok: false, error: 'timeout' })
  })
})

describe('POST /api/approvals/<id>', () => {
  let http: Server
  let base: string
  let calls: { method: string; params: unknown }[] = []
  let answer: Awaited<ReturnType<CoreCall>> = { ok: true, result: null }
  beforeAll(async () => {
    http = createServer((req, res) => {
      const m = APPROVAL_PATH.exec(new URL(req.url ?? '/', 'http://x').pathname)
      if (!m) return void res.writeHead(404).end()
      void approvalRequest(req, res, m[1]!, async (method, params) => (calls.push({ method, params }), answer))
    })
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
  })
  afterAll(() => http.close())
  const post = (path: string, body: string) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })

  it('decides the approval as the core’s decideApproval, with the same id and decision', async () => {
    calls = []
    answer = { ok: true, result: null }
    const r = await post('/api/approvals/ap-1_x', JSON.stringify({ decision: 'refused' }))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true })
    expect(calls).toEqual([{ method: 'decideApproval', params: { id: 'ap-1_x', decision: 'refused' } }])
  })

  it('refuses anything but a decision, and a path that is not an id', async () => {
    calls = []
    expect((await post('/api/approvals/ap1', '{"decision":"always"}')).status).toBe(400)
    expect((await post('/api/approvals/ap1', 'not json')).status).toBe(400)
    expect((await fetch(`${base}/api/approvals/ap1`)).status).toBe(405)
    expect((await post('/api/approvals/../x', '{"decision":"approved"}')).status).toBe(404)
    expect(calls).toEqual([])
  })

  it('passes on the core’s refusal in its words, a signed-out key as 401 and a slow core as 504', async () => {
    answer = { ok: false, error: 'Isso roda no computador de outra pessoa: só ela decide.' }
    const r = await post('/api/approvals/ap1', '{"decision":"approved"}')
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'Isso roda no computador de outra pessoa: só ela decide.' })
    answer = { ok: false, error: 'closed', closed: true }
    expect((await post('/api/approvals/ap1', '{"decision":"approved"}')).status).toBe(401)
    answer = { ok: false, error: 'timeout' }
    expect((await post('/api/approvals/ap1', '{"decision":"approved"}')).status).toBe(504)
  })
})
