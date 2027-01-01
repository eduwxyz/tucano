// The gateway is a local MCP server and the only source of tools a CLI gets.
// Each turn opens a session with its own secret URL (a kept session's lasts
// as long as it does) and its own tool list;
// the gateway answers tools/list with exactly that list and refuses any call
// outside it. The CLI never talks to connectors directly.
import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { L } from '../shared/lang'
import { ownValue } from '../shared/own-value'
import { upgradeCall } from '../shared/tool-aliases'
import { wholeCharacters } from '../shared/whole-characters'

export interface ToolDef {
  name: string
  description: string
  inputSchema: { type: 'object'; properties?: Record<string, unknown>; required?: string[] }
  _meta?: Record<string, unknown> // goes out as is in tools/list
}

// Claude Code keeps an MCP server's tools behind tool search (by name only, loaded when the model
// looks one up). A tool listed with this stays in the prompt: the app's own, few and used often.
export const ALWAYS_LOAD = { 'anthropic/alwaysLoad': true } as const

export interface Session {
  tools: ToolDef[]
  call(name: string, args: Record<string, unknown>, id?: string): Promise<CallToolResult> // `id`: the harness's own for this call, when it sends one
}

export const textResult = (text: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text }], isError })

// A call without what its tool requires, said with the tool's parameters. A harness that keeps
// the tools behind a search (Grok's use_tool) lets the model call one by a name it read without its
// schema: it guesses the parameter names, and a tool's own "missing what to search for" doesn't say
// which, so it guessed again until the run stopped. Nothing runs; the next call has what it needs.
export function missingArgs(tool: ToolDef, args: Record<string, unknown>): CallToolResult | undefined {
  const required = tool.inputSchema.required ?? []
  const missing = required.filter((k) => ownValue(args, k) === undefined || args[k] === null)
  if (!missing.length) return undefined
  const props = tool.inputSchema.properties ?? {}
  const params = Object.entries(props).map(([k, v]) => {
    const p = (v && typeof v === 'object' ? v : {}) as { type?: unknown; description?: unknown }
    const type = typeof p.type === 'string' ? p.type : 'any'
    const desc = typeof p.description === 'string' ? `: ${p.description.slice(0, 160)}` : ''
    return `- ${k} (${type}${required.includes(k) ? L('core.gateway.required') : ''})${desc}`
  })
  const sent = Object.keys(args).filter((k) => !k.startsWith('_'))
  return textResult(
    [
      L('core.gateway.missingMissingInNameNothing', { missing: missing.map((k) => `"${k}"`).join(', '), name: tool.name }),
      sent.length ? L('core.gateway.youSentSent', { sent: sent.join(', ') }) : L('core.gateway.youSentNoParameters'),
      L('core.gateway.itsParameters'),
      ...params,
      L('core.gateway.callItAgainWithTheseNames')
    ].join('\n'),
    true
  )
}

// Between two turns of a kept session: the process may list its tools again, but nothing runs.
const parked = (tools: ToolDef[]): Session => ({
  tools,
  call: async () => textResult(L('core.gateway.noReplyIsRunningRightNow'), true)
})

export class Gateway {
  private http: HttpServer | null = null
  private port = 0
  private sessions = new Map<string, Session>()
  // The URL token of an agent whose engine keeps the connection between turns (Hermes): the
  // CLI's own daemon caches the MCP transport, so a per-turn token would be revoked under it.
  private agents = new Map<string, string>()
  // The last tool list of each kept token, so a restart can park its URL with the tools the
  // agent had instead of an empty list a daemon would register as "no tools".
  private lastTools = new Map<string, ToolDef[]>()
  private routes = new Map<string, (url: URL) => Promise<string>>()
  // Where the port and the kept agents' tokens survive a restart (the app's data dir). A CLI
  // whose daemon cached the URL keeps working after the app comes back only if the URL is the
  // same, so both the port and the tokens are written back here and read again on start.
  private stateFile?: string

  constructor(stateFile?: string) {
    this.stateFile = stateFile
  }

  // The last port and kept tokens, or nothing when there is no state file (or it is unreadable).
  // Only values the file could have written are accepted: a hand-edited or half-written file
  // (a port that isn't a number, a token that isn't a string) is ignored, never passed to listen.
  private loadState(): { port?: number; agents?: Record<string, string>; tools?: Record<string, ToolDef[]> } {
    if (!this.stateFile) return {}
    try {
      const v: unknown = JSON.parse(readFileSync(this.stateFile, 'utf8'))
      if (!v || typeof v !== 'object') return {}
      const o = v as { port?: unknown; agents?: unknown; tools?: unknown }
      const port = typeof o.port === 'number' && Number.isInteger(o.port) && o.port > 0 && o.port <= 65535 ? o.port : undefined
      const agents =
        o.agents && typeof o.agents === 'object'
          ? Object.fromEntries(
              Object.entries(o.agents as Record<string, unknown>).filter(
                // a token has to be what `handle` would route: 48 hex chars. A hand-edited or
                // half-written token would park a session nothing can reach, so it is dropped.
                (entry): entry is [string, string] => typeof entry[1] === 'string' && /^[a-f0-9]{48}$/.test(entry[1])
              )
            )
          : undefined
      const tools =
        o.tools && typeof o.tools === 'object'
          ? Object.fromEntries(
              Object.entries(o.tools as Record<string, unknown>).filter(
                // a tool list has to be a list: a hand-edited or half-written entry would park a
                // session the daemon lists as a non-array, so it is dropped (the token stays).
                (entry): entry is [string, ToolDef[]] => Array.isArray(entry[1])
              )
            )
          : undefined
      return { port, agents, tools }
    } catch {
      return {} // not there, or not readable: behave as on a fresh start
    }
  }

  private saveState(): void {
    if (!this.stateFile) return
    try {
      // Written atomically (a half-written file would lose the port) and without the world
      // reading the tokens: a temp file that is renamed in keeps the reader on one or the other.
      const tmp = `${this.stateFile}.tmp`
      writeFileSync(
        tmp,
        JSON.stringify({ port: this.port, agents: Object.fromEntries(this.agents), tools: Object.fromEntries(this.lastTools) }),
        { mode: 0o600 }
      )
      renameSync(tmp, this.stateFile)
    } catch {
      // a write that fails leaves the in-memory state in effect for this run
    }
  }

  async start(): Promise<void> {
    this.http = createServer((req, res) => {
      void this.handle(req, res).catch((e: unknown) => {
        console.error('[gateway]', e)
        if (!res.headersSent) res.writeHead(500).end()
      })
    })
    this.http.on('error', () => {}) // once bound, an error (a late socket) must not crash the app
    const saved = this.loadState()
    // Reuse the last port when it is still free, so the URL a kept session cached stays the same
    // after the app restarts; fall back to an ephemeral one (and remember it) when it was taken.
    const reused = saved.port !== undefined && (await this.listen(saved.port))
    if (!reused && !(await this.listen(0))) throw new Error('gateway: could not bind a local port')
    this.port = (this.http.address() as AddressInfo).port
    if (saved.agents) this.agents = new Map(Object.entries(saved.agents))
    if (saved.tools) this.lastTools = new Map(Object.entries(saved.tools))
    // A kept URL answers again the moment the app starts, parked with the tools the agent last had
    // and every call refused. A daemon that reconnects the cached URL before the first turn then finds
    // the session it cached instead of a 404 (which would drop its transport) or an empty list (which
    // it would register as "no tools" and keep until the next reconnect) — the very failure this
    // persistence exists to stop.
    for (const t of this.agents.values()) this.sessions.set(t, parked(this.lastTools.get(t) ?? []))
    this.saveState()
  }

  // Listen on the given port; false when it was taken (the server is left ready to try again).
  private listen(port: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const onError = (): void => {
        this.http!.removeListener('listening', onListening)
        resolve(false)
      }
      const onListening = (): void => {
        this.http!.removeListener('error', onError)
        resolve(true)
      }
      this.http!.once('error', onError)
      this.http!.once('listening', onListening)
      this.http!.listen(port, '127.0.0.1')
    })
  }

  async stop(): Promise<void> {
    this.http?.closeAllConnections() // don't wait for idle keep-alive sockets
    await new Promise<void>((resolve) => (this.http ? this.http.close(() => resolve()) : resolve()))
    this.http = null
  }

  // Plain GET pages on the same local server (the OAuth callback); the handler returns the page text.
  route(path: string, handler: (url: URL) => Promise<string>): void {
    this.routes.set(path, handler)
  }

  url(path: string): string {
    return `http://127.0.0.1:${this.port}${path}`
  }

  // Returns the URL to hand to the CLI, and a function that revokes it.
  // With `token` (a kept session's), the URL stays the same from one turn to the next, since a
  // process kept open can't be given another: closing then only parks it, with the same tool list
  // and every call refused, until `release`.
  open(session: Session, token?: string): { url: string; close: () => void } {
    const t = token ?? randomBytes(24).toString('hex')
    this.sessions.set(t, session)
    if (token && [...this.agents.values()].includes(token)) {
      // Remember the tools for a restart: the token alone isn't enough to park the URL with what it had.
      // Only a kept agent's token (from agentToken) is remembered: a harness with its own session
      // (Claude Code, Pi, Codex) hands the gateway its own token too, and that one must not be
      // persisted — it is released every turn and would otherwise accumulate in the file forever.
      this.lastTools.set(t, session.tools)
      this.saveState()
    }
    const close = token
      ? () => {
          if (this.sessions.get(t) === session) this.sessions.set(t, parked(session.tools))
        }
      : () => this.sessions.delete(t)
    return { url: `http://127.0.0.1:${this.port}/mcp/${t}`, close }
  }

  // The token of an agent that keeps its connection from one turn to the next, made once and
  // handed to `open` on every turn: the URL the CLI was given stays the same, and between turns
  // the session is parked (its tools listed, every call refused).
  agentToken(agentKey: string): string {
    let t = this.agents.get(agentKey)
    if (!t) {
      t = randomBytes(24).toString('hex')
      this.agents.set(agentKey, t)
      this.saveState() // a kept URL stays the same after a restart only if its token is written back
    }
    return t
  }

  // The agent is gone (deleted, or its workspace closed): its URL stops answering.
  agentForget(agentKey: string): void {
    const t = this.agents.get(agentKey)
    if (!t) return
    this.agents.delete(agentKey)
    this.sessions.delete(t)
    this.lastTools.delete(t)
    this.saveState()
  }

  release(token: string): void {
    this.sessions.delete(token)
    if (this.lastTools.delete(token)) this.saveState()
  }

  private async handle(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const route = req.method === 'GET' ? this.routes.get(url.pathname) : undefined
    if (route) {
      const text = await route(url).catch((e: unknown) => `${L('core.gateway.error')}: ${e instanceof Error ? e.message : String(e)}`)
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><meta charset="utf-8"><title>Tucano</title><body style="font:16px system-ui;padding:48px;color:#222">${text.replace(/</g, '&lt;')}</body>`)
      return
    }

    const token = /^\/mcp\/([a-f0-9]{48})$/.exec(req.url ?? '')?.[1]
    const session = token ? this.sessions.get(token) : undefined
    if (!session) {
      res.writeHead(404).end()
      return
    }
    // Stateless Streamable HTTP (no standalone GET SSE stream, no session DELETE):
    // rejecting non-POST with 405 keeps clients from holding an idle 200 SSE stream
    // open for the whole turn.
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' }).end()
      return
    }

    // Stateless: a fresh MCP server per request, bound to this session's tools.
    const server = new Server({ name: 'tucano', version: '0.1.0' }, { capabilities: { tools: {} } })
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: session.tools }))
    server.setRequestHandler(CallToolRequestSchema, async (r) => {
      // A tool asked for by its old Portuguese name (a skill or a memory that still says it) runs as today's.
      const { name, args } = upgradeCall(r.params.name, (r.params.arguments ?? {}) as Record<string, unknown>)
      // Defense in depth: a tool that was not listed for this turn never runs.
      if (!session.tools.some((t) => t.name === name)) return textResult(L('core.gateway.toolNotAllowedName', { name }), true)
      const id = r.params._meta?.['claudecode/toolUseId']
      const result = await session.call(name, args, typeof id === 'string' ? id : undefined)
      return { ...result, content: result.content.map((c) => (c.type === 'text' ? { ...c, text: wholeCharacters(c.text) } : c)) }
    })
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await writeAnswer(res, await transport.handleRequest(await webRequest(req)))
  }
}

// The request as the MCP transport reads it (a Web Request), from Node's.
async function webRequest(req: import('node:http').IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
  const body = req.method === 'GET' || req.method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks)
  return new Request(`http://127.0.0.1${req.url ?? '/'}`, { method: req.method, headers, body })
}

// Its answer, written to Node by us. A JSON answer (every one but an event stream) goes whole, with
// its exact length: written through @hono/node-server, a `tools/list` on Windows came out marked
// chunked with a body that had no chunk framing, and the CLI dropped it, so the agent had none of
// Tucano's tools (#330). An event stream (a GET that stays open) is passed on as it comes.
async function writeAnswer(res: import('node:http').ServerResponse, answer: Response): Promise<void> {
  const headers: Record<string, string> = {}
  answer.headers.forEach((v, k) => {
    if (k !== 'transfer-encoding' && k !== 'content-length') headers[k] = v
  })
  if (answer.body && answer.headers.get('content-type')?.includes('text/event-stream')) {
    res.writeHead(answer.status, headers)
    const reader = answer.body.getReader()
    res.on('close', () => void reader.cancel().catch(() => {}))
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      res.write(value)
    }
    res.end()
    return
  }
  const body = Buffer.from(await answer.arrayBuffer())
  res.writeHead(answer.status, { ...headers, 'content-length': String(body.length) })
  res.end(body)
}
