// Remote connectors whose answer is cut, with a real (small) MCP server over HTTP: a call must end at once when the
// answer can't come any more, and go on waiting whenever it still can.
import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { InMemoryEventStore } from '@modelcontextprotocol/sdk/examples/shared/inMemoryEventStore.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { CallToolResult, JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectorManager } from '../src/core/connectors'
import { COMING_BACK, failingCutCalls } from '../src/core/cut-answers'
import { Db } from '../src/core/db'
import { plainCipher, Secrets } from '../src/core/secrets'
import { setLang } from '../src/shared/lang'

const STOPPED = 'The connector Mail stopped before it answered.'
const MAYBE_DONE = `${STOPPED} It may already have done what was asked: check that before asking again.`
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (ok: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 1000 && !ok(); i++) await pause(10)
  if (!ok()) throw new Error(`never happened: ${what}`)
}

let server: Server
let base: string
let db: Db
let secrets: Secrets
let connectors: ConnectorManager
let id: string
let ran: string[] // the calls that reached the server, by what they asked for
let asked: { from: string | undefined }[] // the client's GETs: the event it comes back from, if any
let resume: ((from: string, r: ServerResponse) => void) | undefined // how the server takes someone who comes back
let cutOn: string | undefined // a method whose answer is cut always
let session: string
let token: string | undefined // the access it takes, when it asks for a sign-in
let renewals: number
let listener: ServerResponse | undefined // the stream a client keeps open to hear from the server, if it offers one
let listens: boolean

const event = (m: unknown, eventId?: string): string => `${eventId ? `id: ${eventId}\n` : ''}event: message\ndata: ${JSON.stringify(m)}\n\n`
const first = (eventId: string, retry = 50): string => `id: ${eventId}\nretry: ${retry}\ndata: \n\n` // what a server that lets the client come back says first
const note = { jsonrpc: '2.0', method: 'notifications/message', params: { level: 'info', data: 'working' } }

async function answer(q: IncomingMessage, r: ServerResponse): Promise<void> {
  const json = (body: unknown, status = 200): void => void r.writeHead(status, { 'content-type': 'application/json', 'mcp-session-id': session }).end(JSON.stringify(body))
  let body = ''
  for await (const c of q) body += c
  if (q.url!.startsWith('/.well-known/oauth-protected-resource')) return json({ resource: `${base}/mcp`, authorization_servers: [base] })
  if (q.url!.startsWith('/.well-known/')) return json({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] })
  if (q.url === '/token') {
    token = `access-${++renewals}`
    return json({ access_token: token, token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh' })
  }
  if (token && q.headers.authorization !== `Bearer ${token}`) return void r.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` }).end()
  const stream = (): void => void (r.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': session }), r.flushHeaders())
  if (q.method === 'GET') {
    const from = q.headers['last-event-id'] as string | undefined
    asked.push({ from })
    if (from !== undefined) return resume!(from, r)
    if (!listens) return void r.writeHead(405).end()
    stream()
    listener = r
    return
  }
  if (q.method !== 'POST') return void r.writeHead(405).end()
  const m = JSON.parse(body) as { id?: number; method: string; params: { name: string; arguments: { do: string } } }
  if (m.id === undefined) return void r.writeHead(202).end()
  if (m.method !== 'initialize' && q.headers['mcp-session-id'] !== session) return void r.writeHead(404).end('Session not found')
  if (m.method === cutOn) return void (stream(), q.socket.destroy())
  if (m.method === 'initialize') return json({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 't', version: '1' } } })
  const schema = { type: 'object', properties: {} }
  if (m.method === 'tools/list') return json({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'read_mail', inputSchema: schema, annotations: { readOnlyHint: true } }, { name: 'send_email', inputSchema: schema }] } })
  const what = m.params.arguments.do
  ran.push(what)
  const sent = { jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'sent' }] } }
  // Whoever comes back gets the answer, unless the test says otherwise.
  resume ??= (_, g) => void g.writeHead(200, { 'content-type': 'text/event-stream' }).end(event(sent, randomUUID()))
  if (what === 'plain') return json(sent)
  if (what === 'accept it, answer where the client listens') return void (r.writeHead(202).end(), listener!.write(event(sent)))
  stream()
  await pause(50)
  switch (what) {
    case 'stream': return void r.end(event(sent))
    case 'wait, then stream': return void (await pause(600), r.end(event(sent)))
    case 'stream, notes first': return void (r.write(event(note)), await pause(50), r.write(': still here\n\n'), await pause(50), r.end(event(sent)))
    case 'stream left open': return void r.write(event(sent))
    case 'stream, then reset': return void (r.write(event(sent)), await pause(50), q.socket.resetAndDestroy())
    case 'stream with ids': return void (r.write(first('a')), await pause(50), r.end(event(sent, 'b')))
    case 'stream with no blank line at the end': return void r.end(`data: ${JSON.stringify(sent)}\n`)
    case 'an error': return void r.end(event({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'No such mailbox' } }))
    case 'close': return void q.socket.destroy()
    case 'reset': return void q.socket.resetAndDestroy()
    case 'end': return void r.end()
    case 'notes, then close': return void (r.write(event(note)), await pause(50), q.socket.destroy())
    case 'half an answer': return void (r.write(event(sent).slice(0, 60)), await pause(50), q.socket.destroy())
    case 'let it come back': return void (r.write(first(`from ${m.id}`)), await pause(50), r.end())
    case 'let it come back, reset': return void (r.write(first(`from ${m.id}`)), await pause(50), q.socket.resetAndDestroy())
    case 'let it come back in its own time': return void (r.write(`id: from ${m.id}\ndata: \n\n`), await pause(50), r.end())
  }
}

const text = (r: CallToolResult): string => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('')
const call = (what: string, tool = 'send_email'): Promise<string> => connectors.call(id, tool, { do: what }).then(text, (e: Error) => e.message)
const add = async (more: { timeoutSeconds?: number } = {}): Promise<void> => {
  id = await connectors.add({ name: 'Mail', kind: 'remote', url: `${base}/mcp`, auth: 'none', ...more })
  await until(() => connectors.get(id)?.status === 'connected', 'connected')
}

beforeEach(async () => {
  setLang('en')
  ran = []
  asked = []
  resume = cutOn = token = listener = undefined
  session = 'one'
  renewals = 0
  listens = false
  server = createServer((q, r) => void answer(q, r))
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-cut-answers-')), 'test.db'))
  secrets = new Secrets(db, plainCipher)
  connectors = new ConnectorManager({ db, secrets, emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/oauth/callback', callTimeoutMs: 10_000 })
})
afterEach(async () => {
  await connectors.closeAll()
  db.close()
  server.closeAllConnections()
  await new Promise((ok) => server.close(ok))
  setLang('pt')
})

describe('an answer that arrives', () => {
  it.each(['plain', 'stream', 'stream, notes first', 'stream left open', 'stream, then reset', 'stream with ids', 'stream with no blank line at the end'])('%s', async (what) => {
    await add()
    expect(await call(what)).toBe('sent')
    expect(await call('stream')).toBe('sent')
    expect(ran).toEqual([what, 'stream'])
    expect(asked.filter((g) => g.from)).toEqual([])
  })

  it('an error is the one the server gave', async () => {
    await add()
    expect(await call('an error')).toMatch(/^No such mailbox/)
  })

  it('a call only accepted, and answered where the client listens', async () => {
    listens = true
    await add()
    await until(() => !!listener, 'the client listens')
    expect(await call('accept it, answer where the client listens')).toBe('sent')
  })
})

describe('an answer cut with no way back', () => {
  it.each(['close', 'reset', 'end', 'notes, then close', 'half an answer'])('%s: the call says so at once, and is never sent again', async (what) => {
    await add()
    expect(await call(what)).toBe(MAYBE_DONE)
    expect(await call(what, 'read_mail')).toBe(STOPPED) // nothing to check
    expect(ran).toEqual([what, what])
    expect(connectors.get(id)?.status).toBe('connected')
    expect(await call('stream')).toBe('sent')
  })

  it('only the call that was cut: another on the same connection gets its answer', async () => {
    await add()
    const other = call('wait, then stream')
    expect(await call('end')).toBe(MAYBE_DONE)
    expect(await other).toBe('sent')
  })

  it('also after the server forgot the session and it was opened again', async () => {
    await add()
    session = 'two'
    expect(await call('stream')).toBe('sent')
    session = 'three'
    expect(await call('close')).toBe(MAYBE_DONE)
    expect(ran).toEqual(['stream', 'close'])
  })

  it('a server cut while connecting, or while listing its tools, says so without waiting', async () => {
    cutOn = 'initialize'
    id = await connectors.add({ name: 'Mail', kind: 'remote', url: `${base}/mcp`, auth: 'none' })
    await until(() => connectors.get(id)?.status === 'error', 'an error')
    expect(connectors.get(id)?.error).toMatch(/closed right after opening/)
    cutOn = 'tools/list'
    await connectors.connect(id)
    expect(connectors.get(id)?.error).toMatch(/closed right after opening/)
    cutOn = undefined
    await connectors.connect(id)
    expect(await call('stream')).toBe('sent')
  })

  it('a call under way when someone reconnects it is told too', async () => {
    await add()
    const first = call('nothing yet')
    await until(() => ran.length === 1, 'the call arrived')
    await connectors.connect(id)
    expect(await first).toBe(MAYBE_DONE)
    expect(await call('stream')).toBe('sent')
  })
})

describe('an answer the client can come back for', () => {
  it.each(['let it come back', 'let it come back, reset'])('%s: it arrives', async (what) => {
    await add()
    expect(await call(what)).toBe('sent')
    expect(ran).toEqual([what])
    expect(asked.filter((g) => g.from)).toHaveLength(1)
  })

  it('a server that ends the stream again and again', async () => {
    await add()
    const answers = resume
    resume = (from, r) => {
      const n = asked.filter((g) => g.from).length
      if (n === 4) resume = answers
      if (n === 1) r.writeHead(200, { 'content-type': 'text/event-stream' }).end(first('second'))
      else if (n < 4) r.writeHead(200, { 'content-type': 'text/event-stream' }).end(first(`${from} and one more`))
      else r.writeHead(200, { 'content-type': 'text/event-stream' }).end(event({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'at last' }] } }, 'z'))
    }
    expect(await call('let it come back')).toBe('at last')
    expect(asked.filter((g) => g.from).map((g) => g.from)).toEqual(['from 2', 'second', 'second and one more', 'second and one more and one more'])
  })

  it('refused once, it asks again', async () => {
    await add()
    resume = (_, r) => {
      resume = (__, again) => void again.writeHead(200, { 'content-type': 'text/event-stream' }).end(event({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'sent' }] } }, 'z'))
      r.writeHead(503).end()
    }
    expect(await call('let it come back')).toBe('sent')
  })

  it.each<[string, number, (r: ServerResponse) => void]>([
    ['a server that takes no one back', 1, (r) => void r.writeHead(405).end()],
    ['a server that forgot', 2, (r) => void r.writeHead(404).end('Session not found')],
    ['a server that is gone', 2, (r) => void r.socket!.destroy()]
  ])('%s: the call ends when the SDK stops asking', async (_, tries, refuse) => {
    await add()
    resume = (__, r) => refuse(r)
    expect(await call('let it come back')).toBe(MAYBE_DONE)
    expect(ran).toHaveLength(1)
    await pause(300)
    expect(asked.filter((g) => g.from)).toHaveLength(tries)
  })

  it('refused for one call, not for the other', async () => {
    await add()
    resume = (from, r) => {
      if (from === 'from 2') return void r.writeHead(404).end()
      setTimeout(() => r.writeHead(200, { 'content-type': 'text/event-stream' }).end(event({ jsonrpc: '2.0', id: 3, result: { content: [{ type: 'text', text: 'the second' }] } }, 'z')), 400)
    }
    const one = call('let it come back')
    await until(() => ran.length === 1, 'the first arrived')
    const two = call('let it come back')
    expect(await one).toBe(MAYBE_DONE)
    expect(await two).toBe('the second')
  })
})

it('a server still working on it is waited for as always: a stream open and silent, or one the client came back to', async () => {
  await add({ timeoutSeconds: 1 })
  expect(await call('nothing yet')).toMatch(/didn't answer in 1 s/)
  resume = (_, r) => void (r.writeHead(200, { 'content-type': 'text/event-stream' }), r.flushHeaders())
  expect(await call('let it come back')).toMatch(/didn't answer in 1 s/)
  expect(asked.filter((g) => g.from)).toHaveLength(1)
})

describe('a sign-in renewed in the middle', () => {
  beforeEach(async () => {
    token = 'old'
    id = 'mail'
    db.saveConnector({ id, name: 'Mail', kind: 'remote', url: `${base}/mcp`, auth: 'oauth' })
    await secrets.setJson(`connector:${id}:oauth_tokens`, { access_token: 'old', token_type: 'Bearer', refresh_token: 'refresh' })
    await secrets.setJson(`connector:${id}:oauth_client`, { client_id: 'c' })
    await connectors.connect(id)
    expect(connectors.get(id)?.status).toBe('connected')
    token = 'another' // the access grew old: this call is refused, renews it and goes again
  })

  it.each([['stream', 'sent'], ['let it come back', 'sent'], ['close', MAYBE_DONE]])('%s: %s', async (what, said) => {
    expect(await call(what)).toBe(said)
    expect(renewals).toBe(1)
    expect(ran).toEqual([what])
    expect(connectors.get(id)?.status).toBe('connected')
  })
})

describe("the SDK's own server", () => {
  let sessions: Map<string, StreamableHTTPServerTransport>
  beforeEach(() => {
    sessions = new Map()
    server.removeAllListeners('request')
    server.on('request', (q: IncomingMessage, r: ServerResponse) => {
      void (async () => {
        const known = q.headers['mcp-session-id'] as string | undefined
        if (known && !sessions.has(known)) return void r.writeHead(404).end('Session not found')
        let t = known ? sessions.get(known) : undefined
        if (!t) {
          const made = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID(), retryInterval: 50, ...(q.url === '/kept' ? { eventStore: new InMemoryEventStore() } : {}), onsessioninitialized: (s) => void sessions.set(s, made) })
          const mcp = new McpServer({ name: 't', version: '1' })
          mcp.registerTool('send_email', { description: 'Sends.' }, async ({ closeSSEStream }) => {
            ran.push('send_email')
            closeSSEStream?.()
            await pause(400)
            return { content: [{ type: 'text', text: 'sent' }] }
          })
          await mcp.connect(made)
          t = made
        }
        await t.handleRequest(q, r)
      })()
    })
  })

  it('closes the stream on purpose, and the client comes back for the answer', async () => {
    base += '/kept#'
    await add()
    expect(await call('')).toBe('sent')
    expect(ran).toHaveLength(1)
  })

  it('shuts down in the middle of a call', async () => {
    await add()
    const going = call('')
    await until(() => ran.length === 1, 'the call arrived')
    for (const t of sessions.values()) await t.close()
    sessions.clear()
    expect(await going).toBe(MAYBE_DONE)
    expect(await call('')).toBe('sent') // on a new session
  })
})

// The one mistake that would hurt: a call told that it was cut while the SDK is on its way back for the answer. Every
// way of writing a stream, cut after every byte, a few bytes at a time, with the SDK's own reading of it as the judge.
it('never gives up on a stream the SDK comes back to', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const sent = JSON.stringify({ jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: 'é, with "id: 9" in it' }] } })
  const streams = [
    `data: ${sent}\n\n`,
    `id: a\ndata: \n\nid: b\ndata: ${sent}\n\n`,
    `﻿id:a\r\ndata:\r\n\r\ndata: ${sent}\r\n\r\n`,
    `: hi\r\rid: a\rretry: 1000\rdata: \r\rdata: ${sent}\r\r\n`,
    `event: message\ndata: ${JSON.stringify(note)}\nid: é\n\ndata: ${sent}\n\n`,
    `id\ndata: \n\nid:\ndata: \n\ndata: ${sent}\n\n`
  ]
  const seen = { answered: 0, told: 0, back: 0, waits: 0 }
  try {
    for (const [n, whole] of streams.entries()) {
      const bytes = new TextEncoder().encode(whole)
      for (let cut = 0; cut <= bytes.length; cut++) {
        const got: JSONRPCMessage[] = []
        let back = 0
        const http = new StreamableHTTPClientTransport(new URL('http://127.0.0.1/'), {
          reconnectionOptions: COMING_BACK,
          fetch: failingCutCalls(
            async (_, init) => {
              if (init?.method === 'GET') return (back++, new Response(null, { status: 200 }))
              let at = 0
              return new Response(new ReadableStream({ pull: (c) => (at >= cut ? (cut % 2 ? c.close() : c.error(new Error('reset'))) : c.enqueue(bytes.slice(at, (at = Math.min(cut, at + 1 + (cut % 5)))))) }), { headers: { 'content-type': 'text/event-stream' } })
            },
            (m) => got.push(m)
          )
        })
        http.onmessage = (m) => got.push(m)
        await http.start()
        await http.send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: {} })
        await new Promise((r) => setImmediate(r))
        await vi.advanceTimersByTimeAsync(1_000)
        const answered = got.findIndex((m) => 'result' in m)
        const told = got.findIndex((m) => 'error' in m)
        const where = `stream ${n} cut at ${cut}: ${JSON.stringify(whole.slice(0, cut))}`
        if (told >= 0 && answered < 0) expect(back, where).toBe(0)
        if (told >= 0 && answered >= 0) expect(answered, where).toBeLessThan(told) // to a call already answered it says nothing
        if (cut === bytes.length) expect(answered, where).toBeGreaterThanOrEqual(0)
        if (n === 0) expect(answered >= 0 || told >= 0, where).toBe(true)
        seen[answered >= 0 ? 'answered' : told >= 0 ? 'told' : back ? 'back' : 'waits']++
        await http.close()
      }
    }
  } finally {
    vi.useRealTimers()
  }
  expect(seen.told).toBeGreaterThan(300)
  expect(seen.back).toBeGreaterThan(300)
  // In doubt it waits, as always: an event with an id cut in half, or lines ended by \r alone, which the SDK reads late.
  expect(seen.waits).toBeLessThan(130)
})
