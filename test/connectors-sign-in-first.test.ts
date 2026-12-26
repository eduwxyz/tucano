// A server that opens and lists its tools for anyone, and asks for the sign-in only on a call, as LogBrew's
// does (https://logbrew.co/mcp, dynamic registration): the store marks it signsInFirst, and it signs in before
// connecting, like Google's (test/connectors-google.test.ts). Unmarked, it looked connected with no sign-in.
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { plainCipher, Secrets } from '../src/core/secrets'
import { signsInFirst } from '../src/shared/connector-catalog'

let server: Server
let base: string
let db: Db
let connectors: ConnectorManager
let opened: string[]
let marked: boolean
const valid = new Set<string>()

const body = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString()
}

beforeEach(async () => {
  opened = []
  marked = true
  valid.clear()
  server = createServer((req, res) => {
    void (async () => {
      const json = (status: number, payload: unknown, headers: Record<string, string> = {}): void =>
        void res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(payload))
      const url = new URL(req.url ?? '/', base)
      if (url.pathname === '/.well-known/oauth-protected-resource/mcp') return json(200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['read', 'write'] })
      if (url.pathname === '/.well-known/oauth-authorization-server')
        return json(200, {
          issuer: base,
          authorization_endpoint: `${base}/oauth/authorize`,
          token_endpoint: `${base}/oauth/token`,
          registration_endpoint: `${base}/oauth/register`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256']
        })
      if (url.pathname === '/oauth/register') return json(201, { ...(JSON.parse(await body(req)) as object), client_id: 'lb-client' })
      if (url.pathname === '/oauth/token') {
        await body(req)
        valid.add('lb-token')
        return json(200, { access_token: 'lb-token', refresh_token: 'lb-refresh', token_type: 'Bearer', expires_in: 3600 })
      }
      if (url.pathname !== '/mcp') return json(404, {})
      if (req.method !== 'POST') return void res.writeHead(405).end()
      const msg = JSON.parse(await body(req)) as { id?: number; method?: string; params?: { protocolVersion?: string } }
      if (msg.method === 'initialize')
        return json(200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'logbrew', version: '1' } } })
      if (msg.method === 'tools/list') return json(200, { jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'issues_list', inputSchema: { type: 'object' } }] } })
      if (msg.method === 'tools/call') {
        if (!valid.has((req.headers.authorization ?? '').replace(/^Bearer /, '')))
          return json(401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp", scope="read"` })
        return json(200, { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'no open issues' }] } })
      }
      res.writeHead(202).end()
    })()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-sign-in-first-')), 'test.db'))
  connectors = new ConnectorManager({
    db,
    secrets: new Secrets(db, plainCipher),
    emit: () => {},
    openUrl: (u) => opened.push(u),
    oauthCallbackUrl: () => 'http://127.0.0.1:1/oauth/callback',
    signsInFirst: (u) => marked && !!u?.startsWith(base)
  })
})

afterEach(async () => {
  await connectors.settled()
  await connectors.closeAll()
  db.close()
  await new Promise((resolve) => server.close(resolve))
})

describe('a server that asks for the sign-in only on a call', () => {
  it("isn't connected without a sign-in: it asks for one, and Authorize opens the server's page", async () => {
    const id = await connectors.add({ name: 'LogBrew', kind: 'remote', url: `${base}/mcp`, auth: 'oauth' })
    await connectors.settled()
    expect(connectors.get(id)!.status).toBe('needs_auth')
    expect(opened).toEqual([])

    const page = new URL((await connectors.authorize(id))!)
    expect(opened).toHaveLength(1)
    expect(page.pathname).toBe('/oauth/authorize')
    expect(page.searchParams.get('client_id')).toBe('lb-client') // registered itself
    await connectors.finishOAuth(page.searchParams.get('state')!, 'code-1')
    expect(connectors.get(id)!.status).toBe('connected')
    const r = await connectors.call(id, 'issues_list', {})
    expect(r.isError).toBeFalsy()
  })

  it('unmarked, it would look connected while its calls are turned away', async () => {
    marked = false
    const id = await connectors.add({ name: 'LogBrew', kind: 'remote', url: `${base}/mcp`, auth: 'oauth' })
    await connectors.settled()
    expect(connectors.get(id)!.status).toBe('connected')
    await expect(connectors.call(id, 'issues_list', {})).rejects.toThrow()
  })

  it('the store marks LogBrew, and not a server that asks before connecting', () => {
    expect(signsInFirst('https://logbrew.co/mcp')).toBe(true)
    expect(signsInFirst('https://mcp.mint.gg/mcp')).toBe(true)
    expect(signsInFirst('https://mcp.sentry.dev/mcp')).toBe(false)
    expect(signsInFirst(undefined)).toBe(false)
  })
})
