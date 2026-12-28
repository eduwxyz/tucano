// A connector's views under a reply (MCP Apps; src/shared/connector-views.ts). When a tool that names a page
// answers, the page and the call's data are kept here, for the window to show in a sandbox once the person
// allowed that connector to show views. What the page calls goes through the agent's access and Tucano's own
// confirmation, as a mini-app's calls do (mini-apps.ts callFromPage).
import { randomUUID } from 'node:crypto'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { allDomains, viewDomains, viewsState, type ConnectorViews, type ViewMeta } from '../shared/connector-views'
import { L } from '../shared/lang'
import { nodeOf } from '../shared/node-link'
import type { ConnectorViewCall, ConnectorViewShown } from '../shared/rpc'
import type { Connector, ConnectorTool, Person } from '../shared/types'
import type { Db } from './db'
import { callFromPage, type CallContext } from './mini-apps'
import { isAdmin } from './policy-people'
import { keepPage } from './view-pages'

export const VIEWS_PER_REPLY = 6
const PAGE_MAX = 10_000_000 // characters of a page
const DATA_MAX = 5_000_000 // characters of JSON a view gets: the call's arguments and its result

// A view under a reply, as the database keeps it. `page`: the hash its files are under.
export interface ConnectorView {
  id: string
  conversationId: string
  messageId: string
  agentId: string
  connectorId: string
  tool: string
  page: string
  domains: string[]
  input: Record<string, unknown>
  result: CallToolResult
  createdAt: number
}

// A page as its connector serves it (ConnectorManager.viewPage).
export interface ViewPage {
  html: string
  csp?: unknown
}

export interface KeepContext {
  db: Pick<Db, 'saveConnectorView'>
  dataDir: string
  page: (connectorId: string, tool: string, person?: string) => Promise<ViewPage | undefined>
  mask?: (text: string) => string // the Cofre's values, out of what is kept
}

// The view of a call that just answered: its id, or nothing when the service gives no page for it.
export async function keepView(c: KeepContext, of: { conversationId: string; messageId: string; agentId: string; connectorId: string; tool: string; input: Record<string, unknown>; result: CallToolResult; account?: string }): Promise<string | undefined> {
  const { account, input, result, ...where } = of
  const data = JSON.stringify({ input, result })
  if (data.length > DATA_MAX) return undefined
  const found = await c.page(of.connectorId, of.tool, account)
  if (!found?.html.trim() || found.html.length > PAGE_MAX) return undefined
  const domains = viewDomains(found.csp)
  const id = randomUUID()
  const kept = JSON.parse(data, (_k, v: unknown) => (typeof v === 'string' && c.mask ? c.mask(v) : v)) as Pick<ConnectorView, 'input' | 'result'>
  const page = keepPage(c.dataDir, found.html, domains)
  c.db.saveConnectorView({ ...where, ...kept, id, page, domains: allDomains(domains), createdAt: Date.now() })
  return id
}

export interface ViewContext extends Omit<CallContext, 'sees'> {
  sees: (person: Person, v: ConnectorView) => boolean
  // What the connector says about one of its tools (ConnectorManager.viewTool).
  toolOf: (connectorId: string, tool: string, person?: string) => Promise<{ meta: ViewMeta; tool: ConnectorTool } | undefined>
}

function seen(c: Pick<ViewContext, 'db' | 'sees' | 'connectors'>, person: Person, id: string): { view: ConnectorView; connector: Connector } | undefined {
  const view = c.db.connectorView(id)
  const connector = view && c.connectors?.list().find((x) => x.id === view.connectorId)
  return view && connector && c.sees(person, view) ? { view, connector } : undefined
}

// What the window shows for a view: nothing (views are off, or it isn't theirs to see), the question for
// whoever may answer it, or the page with its data.
export function showView(c: Pick<ViewContext, 'db' | 'sees' | 'connectors'>, person: Person, id: string): ConnectorViewShown | null {
  const s = seen(c, person, id)
  if (!s) return null
  const { view, connector } = s
  const at = { id, connectorId: connector.id, name: connector.name, tool: view.tool, agentId: view.agentId, conversationId: view.conversationId, domains: view.domains }
  const state = viewsState(connector.views, view.domains)
  if (state === 'ask') return isAdmin(person) ? { ...at, state } : null
  return state === 'on' ? { ...at, state, page: view.page, input: view.input, result: view.result } : null
}

// Whether a server may hand this page to this person: only while some view of theirs shows it.
export function seesViewPage(c: Pick<ViewContext, 'db' | 'sees' | 'connectors'>, person: Person, page: string): boolean {
  return c.db.viewsOfPage(page).some((id) => showView(c, person, id)?.state === 'on')
}

// What a yes or a no leaves decided. A yes on a view takes the domains it showed; those allowed before stay.
export function decidedViews(c: Pick<ViewContext, 'db' | 'sees' | 'connectors'>, person: Person, connector: Pick<Connector, 'id' | 'views'>, on: boolean, viewId?: string): ConnectorViews {
  const view = viewId ? seen(c, person, viewId)?.view : undefined
  const more = on && view?.connectorId === connector.id ? view.domains : []
  return { on, domains: [...new Set([...(connector.views?.domains ?? []), ...more])].sort() }
}

// One call from a view's page: only a tool of its own connector that the service lets a page call.
export async function callFromView(c: ViewContext, person: Person, id: string, name: string, args: Record<string, unknown>, confirmed: boolean): Promise<ConnectorViewCall> {
  const s = seen(c, person, id)
  if (!s || viewsState(s.connector.views, s.view.domains) !== 'on') return { ok: false, error: L('core.views.notShown') }
  const { view, connector } = s
  const account = connector.scope === 'person' ? person.id : undefined
  const said = nodeOf(connector.url) ? undefined : await c.toolOf(connector.id, name, account).catch(() => undefined)
  if (!said?.meta.app) return { ok: false, error: L('core.views.cantUseTool', { name }) }
  // A tool the agent has too is held to what the person set for it; one only the page has, to what the service says it is.
  const tool = said.meta.model ? c.db.tools(connector.id).find((t) => t.name === name) : said.tool
  const from = { agentId: view.agentId, conversationId: view.conversationId, messageId: view.messageId, why: L('core.views.fromTheView', { name: connector.name }), activity: { view: view.id } }
  const r = await callFromPage(c, person, from, { connector, tool, name }, args, confirmed)
  if (!r.ok) return r
  return JSON.stringify(r.result).length > DATA_MAX ? { ok: false, error: L('core.miniApps.resultTooBig') } : r
}
