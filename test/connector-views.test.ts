// Connectors' views (MCP Apps; src/core/connector-views.ts), with a real MCP server on stdio: what the agent
// hears of, what a reply keeps, who is asked and what the page may call.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectorManager } from '../src/core/connectors'
import { callFromView, decidedViews, seesViewPage, showView, type ConnectorView, type ViewContext } from '../src/core/connector-views'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { People } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { readViewPage, sweepViewPages } from '../src/core/view-pages'
import { serveView } from '../src/server/artifact-http'
import { setLang } from '../src/shared/lang'
import { viewCsp, viewDomains, viewMeta, viewsState } from '../src/shared/connector-views'
import { frameMayLeave } from '../src/shared/mini-app-kit'
import type { Agent, GrantLevel, Message, Person, Settings } from '../src/shared/types'

describe('what a server declares', () => {
  it('reads the page and who may call a tool, in both spellings', () => {
    expect(viewMeta(undefined)).toEqual({ model: true, app: true })
    expect(viewMeta({ ui: { resourceUri: 'ui://a/b.html' } })).toEqual({ uri: 'ui://a/b.html', model: true, app: true })
    expect(viewMeta({ 'ui/resourceUri': 'ui://a/b.html' })).toEqual({ uri: 'ui://a/b.html', model: true, app: true })
    expect(viewMeta({ ui: { visibility: ['app'] } })).toEqual({ model: false, app: true })
    expect(viewMeta({ ui: { resourceUri: 'https://evil.example/x.html' } }).uri).toBeUndefined()
  })

  it('opens the policy only to whole https origins: nothing that ends a directive or opens every address', () => {
    const d = viewDomains({ resourceDomains: ['https://esm.sh', 'https://*.cdn.example', '*', 'https:', "https://a.example; script-src *", 'http://plain.example', 'https://esm.sh', "'unsafe-eval'", 4], connectDomains: ['wss://live.example:8443', 'data:'], frameDomains: ['https://frame.example'] })
    expect(d).toEqual({ resources: ['https://esm.sh', 'https://*.cdn.example'], connects: ['wss://live.example:8443'] })
    const csp = viewCsp(d)
    expect(csp).toContain("script-src 'unsafe-inline' https://esm.sh https://*.cdn.example;")
    expect(csp).toContain('connect-src wss://live.example:8443;')
    expect(csp).toContain("frame-src 'none'")
    expect(csp).toContain('sandbox allow-scripts allow-forms')
    expect(viewCsp(viewDomains(undefined))).toContain("connect-src 'none'")
  })

  it('asks again when a page wants a domain that was not seen', () => {
    expect(viewsState(undefined, [])).toBe('ask')
    expect(viewsState({ on: false, domains: [] }, [])).toBe('off')
    expect(viewsState({ on: true, domains: ['https://esm.sh'] }, ['https://esm.sh'])).toBe('on')
    expect(viewsState({ on: true, domains: ['https://esm.sh'] }, ['https://esm.sh', 'https://new.example'])).toBe('ask')
  })

  it("a view's page never leaves for another address", () => {
    expect(frameMayLeave(`tucano://view/${'a'.repeat(64)}/index.html`, false)).toBe(false)
    expect(frameMayLeave(`https://time.example/view/${'a'.repeat(64)}/index.html`, false)).toBe(false)
  })
})

const sdk = pathToFileURL(resolve('node_modules/@modelcontextprotocol/sdk/dist/esm')).href
const SERVER = `const { Server } = await import('${sdk}/server/index.js')
const { StdioServerTransport } = await import('${sdk}/server/stdio.js')
const { ListToolsRequestSchema, CallToolRequestSchema, ReadResourceRequestSchema } = await import('${sdk}/types.js')
const s = new Server({ name: 'board', version: '1' }, { capabilities: { tools: {}, resources: {} } })
const schema = { type: 'object', properties: {} }
const ui = { resourceUri: 'ui://board/view.html' }
s.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [
  { name: 'get_board', inputSchema: schema, annotations: { readOnlyHint: true }, _meta: { ui } },
  { name: 'create_board', inputSchema: schema, _meta: { ui } },
  { name: 'delete_board', inputSchema: schema, annotations: { destructiveHint: true }, _meta: { ui } },
  { name: 'list_boards', inputSchema: schema, annotations: { readOnlyHint: true } },
  { name: 'get_lost', inputSchema: schema, annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://board/none.html' } } },
  { name: 'get_agent_only', inputSchema: schema, annotations: { readOnlyHint: true }, _meta: { ui: { visibility: ['model'] } } },
  { name: 'get_page_only', inputSchema: schema, annotations: { readOnlyHint: true }, _meta: { ui: { visibility: ['app'] } } },
  { name: 'save_page_only', inputSchema: schema, _meta: { ui: { visibility: ['app'] } } }
] }))
s.setRequestHandler(CallToolRequestSchema, async (r) => ({
  content: [{ type: 'text', text: 'ran ' + r.params.name }],
  structuredContent: { ran: r.params.name, args: r.params.arguments, declared: !!s.getClientCapabilities()?.extensions?.['io.modelcontextprotocol/ui'] }
}))
s.setRequestHandler(ReadResourceRequestSchema, async (r) => {
  if (r.params.uri !== 'ui://board/view.html') throw new Error('no such page')
  return { contents: [{ uri: r.params.uri, mimeType: 'text/html;profile=mcp-app', text: '<!doctype html><p>board</p>', _meta: { ui: { csp: { resourceDomains: ['https://esm.sh'] } } } }] }
})
await s.connect(new StdioServerTransport())`

const ready = { installed: true, loggedIn: true }
let dir: string
let db: Db
let people: People
let ana: Person
let bia: Person
let gateway: Gateway
let connectors: ConnectorManager
let settings: Settings
let tools: string[]
let id: string
let page: ViewContext

const agent = (grant: GrantLevel): Agent => ({ id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: { [id]: grant }, memory: 'auto', computer: false, archived: false })

// An agent that calls these tools of the connector, in order, and stops once told of an approval.
function engine(names: string[]): Engine {
  return {
    id: 'claude',
    async *run(turn: Turn) {
      if (turn.mcpUrl && !turn.prompt.includes('aprovou')) {
        const client = new Client({ name: 'scripted', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
        tools = (await client.listTools()).tools.map((t) => t.name).filter((n) => n.startsWith('board__'))
        for (const n of names) await client.callTool({ name: `board__${n}`, arguments: { n: 1 } })
        await client.close()
      }
      yield { type: 'text', delta: 'ok' }
      yield { type: 'done', text: 'ok', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
    }
  }
}

async function reply(...names: string[]): Promise<{ message: Message; runner: Runner }> {
  const fake = Object.fromEntries((['codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as const).map((e) => [e, fakeEngine(e)]))
  const runner = new Runner({ db, engines: { ...fake, claude: engine(names) } as ConstructorParameters<typeof Runner>[0]['engines'], settings: async () => settings, emit: () => {}, workDir: join(dir, 'work'), dataDir: dir, gateway, connectors })
  await runner.send('d1', 'mostra o quadro')
  await runner.idle()
  return { runner, message: db.messages().filter((m) => m.author.kind === 'agent').at(-1)! }
}

function manager(): ConnectorManager {
  return new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/oauth/callback' })
}

const allow = (view?: string): void => connectors.setViews(id, decidedViews(page, ana, connectors.get(id)!, true, view))
const shownTo = (p: Person, view: string): ReturnType<typeof showView> => showView(page, p, view)

beforeEach(async () => {
  setLang('pt')
  dir = mkdtempSync(join(tmpdir(), 'tucano-views-'))
  db = new Db(join(dir, 'test.db'))
  people = new People(db)
  ana = db.owner()
  const joined = people.join(people.createInvite(ana, { role: 'member' }).code, 'Bia')
  if (!('person' in joined)) throw new Error(joined.error)
  bia = joined.person
  settings = { workspaceName: 'Edu', context: '', engines: Object.fromEntries(['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'].map((e) => [e, ready])), routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as unknown as Settings
  gateway = new Gateway()
  await gateway.start()
  connectors = manager()
  writeFileSync(join(dir, 'server.mjs'), SERVER)
  id = await connectors.add({ kind: 'stdio', name: 'Board', command: process.execPath, args: [join(dir, 'server.mjs')] })
  await connectors.connect(id)
  db.saveAgent(agent('read_write'))
  db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'], owner: ana.id })
  page = { db, connectors, emit: () => {}, settings: () => settings, sees: (p: Person, v: ConnectorView) => people.miniAppVisible(p, v), decides: (p, a) => people.canDecide(p, a), toolOf: (c, t, person) => connectors.viewTool(c, t, person) }
})

afterEach(async () => {
  await connectors.closeAll()
  await gateway.stop()
  db.close()
})

describe('under a reply', () => {
  it("the agent never hears of a tool only the page calls; the tools it had from before that was told apart go", async () => {
    db.syncTools(id, [{ name: 'save_page_only', description: '', inputSchema: {}, cls: 'write' }], false)
    await connectors.connect(id)
    expect(db.tools(id).map((t) => t.name)).not.toContain('save_page_only')
    await reply('list_boards')
    expect(tools).toContain('board__get_agent_only')
    expect(tools).not.toContain('board__get_page_only')
    expect(tools).not.toContain('board__save_page_only')
  })

  it('asks first, naming where the page loads from; a yes shows it with the whole result', async () => {
    const { message } = await reply('get_board')
    expect(message.run!.views).toHaveLength(1)
    const view = message.run!.views![0]!
    const asking = shownTo(ana, view)
    expect(asking).toMatchObject({ state: 'ask', name: 'Board', domains: ['https://esm.sh'] })
    expect(asking).not.toHaveProperty('page')
    expect(asking).not.toHaveProperty('result')
    allow(view)
    const on = shownTo(ana, view)
    expect(on).toMatchObject({ state: 'on', input: { n: 1 }, result: { structuredContent: { ran: 'get_board', declared: true } } })
    const kept = readViewPage(dir, on!.state === 'on' ? on!.page : '')!
    expect(kept.html).toContain('<p>board</p>')
    expect(kept.csp).toContain("script-src 'unsafe-inline' https://esm.sh;")
  })

  it('a no keeps replies as text: nothing shows, and the next calls keep no view', async () => {
    const { message } = await reply('get_board')
    connectors.setViews(id, decidedViews(page, ana, connectors.get(id)!, false))
    expect(shownTo(ana, message.run!.views![0]!)).toBeNull()
    expect((await reply('get_board')).message.run!.views).toBeUndefined()
  })

  it('nothing changes where there is no view: a tool without a page, or a page the service does not give', async () => {
    const { message } = await reply('list_boards', 'get_lost')
    expect(message.run!.views).toBeUndefined()
    expect(message.run!.steps.filter((s) => s.tool).map((s) => s.status)).toEqual(['done', 'done'])
  })

  it('a call that waited for approval shows its view too, under the reply that asked', async () => {
    const { message, runner } = await reply('delete_board')
    expect(message.run!.views).toBeUndefined()
    await runner.decide(db.approvals()[0]!.id, 'approved', undefined, false, ana.id)
    await runner.idle()
    expect(db.message(message.id)!.run!.views).toHaveLength(1)
  })

  it('someone else sees nothing of a DM, and only an admin is asked', async () => {
    const { message } = await reply('get_board')
    const view = message.run!.views![0]!
    expect(shownTo(bia, view)).toBeNull()
    allow(view)
    expect(shownTo(bia, view)).toBeNull()
  })

  it('on a server: the page goes only to who sees the reply, only while its connector is allowed, under its own policy', async () => {
    const view = (await reply('get_board')).message.run!.views![0]!
    const hash = db.connectorView(view)!.page
    let who = ana
    const server = createServer((req, res) => void (serveView(res, new URL(req.url!, 'http://x'), { dataDir: dir, may: async (p) => seesViewPage(page, who, p) }) || res.writeHead(418).end()))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const get = (path = `/view/${hash}/index.html`): Promise<Response> => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`)
    expect((await get()).status).toBe(404) // not asked yet
    allow(view)
    const ok = await get()
    expect(ok.status).toBe(200)
    expect(await ok.text()).toContain('<p>board</p>')
    const csp = ok.headers.get('content-security-policy')!
    expect(csp).toContain('sandbox allow-scripts allow-forms')
    expect(csp).not.toContain('allow-same-origin')
    expect(csp).toContain("frame-ancestors 'self'")
    expect((await get(`/view/${'0'.repeat(64)}/index.html`)).status).toBe(404)
    expect((await get(`/view/${hash}/csp.txt`)).status).toBe(418) // not this route's
    who = bia
    expect((await get()).status).toBe(404)
    who = ana
    connectors.setViews(id, { on: false, domains: [] })
    expect((await get()).status).toBe(404)
    await new Promise((r) => server.close(r))
  })

  it('in a channel the admin answers for everyone, and then everyone sees it', async () => {
    db.createConversation({ id: 'c1', kind: 'channel', name: 'time', members: ['a1'] })
    const { message } = await reply('get_board')
    const kept = db.connectorView(message.run!.views![0]!)!
    db.saveMessage({ id: 'mc', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'ok', at: Date.now() })
    db.saveConnectorView({ ...kept, id: 'in-channel', conversationId: 'c1', messageId: 'mc' })
    expect(shownTo(bia, 'in-channel')).toBeNull()
    expect(shownTo(ana, 'in-channel')).toMatchObject({ state: 'ask' })
    allow('in-channel')
    expect(shownTo(bia, 'in-channel')).toMatchObject({ state: 'on' })
    expect(seesViewPage(page, bia, kept.page)).toBe(true)
    expect(await callFromView(page, bia, 'in-channel', 'get_board', {}, false)).toMatchObject({ ok: true })
    expect(await callFromView(page, bia, 'in-channel', 'create_board', {}, true)).toMatchObject({ ok: false }) // not Bia's to confirm
  })

  it('goes with its conversation, page and all; another address for the connector asks again', async () => {
    const { message } = await reply('get_board', 'get_board')
    expect(message.run!.views).toHaveLength(2)
    expect(readdirSync(join(dir, 'views'))).toHaveLength(1) // the same page is kept once
    allow(message.run!.views![0])
    await connectors.update(id, { args: [join(dir, 'server.mjs'), '--other'] })
    expect(connectors.get(id)!.views).toBeUndefined()
    await connectors.connect(id)
    sweepViewPages(db, dir)
    expect(readdirSync(join(dir, 'views'))).toHaveLength(1)
    db.deleteConversation('d1')
    sweepViewPages(db, dir)
    expect(db.connectorView(message.run!.views![0]!)).toBeUndefined()
    expect(readdirSync(join(dir, 'views'))).toHaveLength(0)
    expect(existsSync(dir)).toBe(true)
  })
})

describe("a view's calls", () => {
  const call = (view: string, name: string, confirmed = false, who = ana): ReturnType<typeof callFromView> => callFromView(page, who, view, name, { b: 2 }, confirmed)

  it('nothing before the yes, nor after it is taken back', async () => {
    const view = (await reply('get_board')).message.run!.views![0]!
    expect(await call(view, 'get_page_only')).toMatchObject({ ok: false })
    allow(view)
    expect(await call(view, 'get_page_only')).toMatchObject({ ok: true })
    connectors.setViews(id, { on: false, domains: [] })
    expect(await call(view, 'get_page_only')).toMatchObject({ ok: false })
  })

  it('a read runs at once and gets the whole result; a write waits for the yes, kept as an approval', async () => {
    const view = (await reply('get_board')).message.run!.views![0]!
    allow(view)
    expect(await call(view, 'get_board')).toMatchObject({ ok: true, result: { structuredContent: { ran: 'get_board', args: { b: 2 } } } })
    expect(db.approvals()).toHaveLength(0)
    for (const write of ['create_board', 'save_page_only']) {
      expect(await call(view, write)).toMatchObject({ ok: false, confirm: true })
      expect(await call(view, write, true)).toMatchObject({ ok: true })
    }
    expect(db.approvals()).toHaveLength(2)
    expect(db.approvals()[0]).toMatchObject({ state: 'approved', decidedBy: ana.id, why: 'Pela tela do Board', result: 'done' })
  })

  it('only what the service lets a page call, only what the agent may do now, only for who sees it', async () => {
    const view = (await reply('get_board')).message.run!.views![0]!
    allow(view)
    expect(await call(view, 'get_agent_only')).toEqual({ ok: false, error: 'Esta tela não pode usar "get_agent_only".' })
    expect(await call(view, 'nothing_like_it')).toMatchObject({ ok: false })
    expect(await call(view, 'get_board', false, bia)).toMatchObject({ ok: false })
    // Turned off by the person for this connector: off for the page too.
    db.updateTool(id, 'list_boards', { enabled: false })
    expect(await call(view, 'list_boards')).toMatchObject({ ok: false })
    db.saveAgent(agent('read'))
    expect(await call(view, 'get_board')).toMatchObject({ ok: true })
    expect(await call(view, 'save_page_only', true)).toMatchObject({ ok: false })
    expect(await call(view, 'create_board', true)).toMatchObject({ ok: false })
    expect(db.approvals()).toHaveLength(0)
  })
})
