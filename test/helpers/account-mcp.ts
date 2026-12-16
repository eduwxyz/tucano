// A remote MCP server that answers by whose token came with the call, for the connectors each person
// connects on their own: it signs in through OAuth (registering apps on the fly) or takes a pasted token,
// and every tool says whose account ran it. The code the sign-in ends with names the account: finishing
// with "ana" hands out Ana's token.
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface AccountServer {
  base: string
  url: string // the MCP endpoint
  calls: { user: string; tool: string; args: Record<string, unknown> }[] // every tool call, with whose account it ran on
  extra: Map<string, string[]> // tools only one account lists
  revoked: Set<string> // accounts whose token and renewal stopped working
  registrations: number
  close(): Promise<void>
}

const body = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString()
}

const TOOLS = [
  { name: 'whoami', description: 'Whose account this is.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'add_note', description: 'Adds a note to the account.', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } },
  { name: 'delete_note', description: 'Deletes a note for good.', inputSchema: { type: 'object', properties: { id: { type: 'number' } } }, annotations: { destructiveHint: true } }
]

export async function accountServer(): Promise<AccountServer> {
  let server: Server
  const state: AccountServer = { base: '', url: '', calls: [], extra: new Map(), revoked: new Set(), registrations: 0, close: () => new Promise((resolve) => server.close(() => resolve())) }
  const userOf = (req: IncomingMessage): string | undefined => {
    const user = /^Bearer at-([\w-]+)$/.exec(req.headers.authorization ?? '')?.[1]
    return user && !state.revoked.has(user) ? user : undefined
  }
  server = createServer((req, res) => {
    void (async () => {
      const json = (status: number, payload: unknown): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(payload))
      const url = new URL(req.url ?? '/', state.base)
      if (req.method === 'GET' && url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json(200, { resource: state.url, authorization_servers: [state.base] })
      if (req.method === 'GET' && url.pathname.startsWith('/.well-known/oauth-authorization-server'))
        return json(200, {
          issuer: state.base,
          authorization_endpoint: `${state.base}/authorize`,
          token_endpoint: `${state.base}/token`,
          registration_endpoint: `${state.base}/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none']
        })
      if (req.method === 'POST' && url.pathname === '/register') {
        state.registrations += 1
        return json(201, { ...(JSON.parse(await body(req)) as object), client_id: `client-${state.registrations}` })
      }
      if (req.method === 'GET' && url.pathname === '/authorize') return void res.writeHead(302, { location: `${state.base}/login` }).end()
      if (req.method === 'POST' && url.pathname === '/token') {
        const form = new URLSearchParams(await body(req))
        const user = form.get('code') ?? (form.get('refresh_token') ?? '').replace(/^rt-/, '')
        if (!user || state.revoked.has(user)) return json(400, { error: 'invalid_grant' })
        return json(200, { access_token: `at-${user}`, token_type: 'Bearer', expires_in: 3600, refresh_token: `rt-${user}` })
      }
      const user = userOf(req)
      if (!user) return void res.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${state.base}/.well-known/oauth-protected-resource"` }).end()
      if (req.method !== 'POST') return void res.writeHead(405).end() // no server-sent stream: the client carries on without it
      const call = JSON.parse(await body(req)) as { id?: number; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: Record<string, unknown> } }
      if (call.method === 'initialize') return json(200, { jsonrpc: '2.0', id: call.id, result: { protocolVersion: call.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'accounts', version: '1' } } })
      if (call.method === 'tools/list')
        return json(200, { jsonrpc: '2.0', id: call.id, result: { tools: [...TOOLS, ...(state.extra.get(user) ?? []).map((name) => ({ name, description: `Only ${user} has this.`, inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }))] } })
      if (call.method === 'tools/call') {
        const tool = call.params?.name ?? ''
        state.calls.push({ user, tool, args: call.params?.arguments ?? {} })
        const said = tool === 'whoami' ? `conta de ${user}` : tool === 'add_note' ? `anotado na conta de ${user}` : tool === 'delete_note' ? `apagado na conta de ${user}` : `${tool} na conta de ${user}`
        return json(200, { jsonrpc: '2.0', id: call.id, result: { content: [{ type: 'text', text: said }] } })
      }
      res.writeHead(202).end()
    })()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  state.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  state.url = `${state.base}/mcp`
  return state
}
