// Mini-apps: when a reply is better as something to use than as text (many items to decide one by
// one, options side by side, numbers to change), the agent makes a small page with create_app. It runs
// under the reply, isolated (src/shared/mini-app-kit.ts), and the person may keep it in the sidebar.
// The page reaches Tucano only through the connector tools it was made with (callMiniApp): reading runs
// at once, on the agent's access; anything that writes runs only after the person confirmed it in
// Tucano's own window, and goes to the approvals' history like any approval. No agent is woken: an app
// open tomorrow fetches its own data again, without the model.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { L } from '../shared/lang'
import { gate, policyOf, toolActions, COMPUTADOR } from '../shared/actions'
import { forReaders } from '../shared/composio'
import { MINI_APP_MAX_BYTES } from '../shared/mini-app-kit'
import { nodeOf } from '../shared/node-link'
import { COFRE } from '../shared/vault'
import type { Agent, Approval, Connector, ConnectorTool, MiniApp, MiniAppRecord, MiniAppTool, Person, Settings } from '../shared/types'
import type { CoreEvent, MiniAppCallResult, MiniAppDataOp } from '../shared/rpc'
import { APPS } from './apps'
import { NAVEGADOR } from './browser'
import { contentText, errorReason } from './connectors'
import type { Db } from './db'
import { ALWAYS_LOAD, type ToolDef } from './gateway'
import { allowed, approvalHash, callClass, permits } from './policy'
import { isAdmin } from './policy-people'
import { forRole, leavesFor, tucaReach, withLeaves } from './tuca-leave'

const TITLE_MAX = 60
const TOOLS_MAX = 20
const RESULT_MAX = 2_000_000 // what a call hands the page, in characters of JSON

// Connectors that aren't a service's tools: a computer, a browser, the person's apps, the Cofre. An
// app never drives those; it reads and writes through the services the agent works with.
const NOT_FOR_APPS = new Set([COMPUTADOR, NAVEGADOR, APPS, COFRE])

export const CREATE_APP: ToolDef = {
  name: 'create_app',
  get description() {
    return L('core.miniApps.createDescription')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        title: { type: 'string', maxLength: TITLE_MAX, description: L('core.miniApps.titleParam') },
        html: { type: 'string', description: L('core.miniApps.htmlParam') },
        tools: { type: 'array', maxItems: TOOLS_MAX, items: { type: 'string' }, description: L('core.miniApps.toolsParam') }
      },
      required: ['title', 'html']
    }
  },
  _meta: ALWAYS_LOAD
}

// The apps an agent made in this conversation, for update_app's and read_app's descriptions: their ids.
type Here = Pick<MiniApp, 'id' | 'title' | 'version'>
const hereLine = (apps: Here[]): string => (apps.length ? `\n\n${L('core.miniApps.appsHere', { list: apps.map((a) => `${a.id} “${a.title}” (v${a.version})`).join('; ') })}` : '')

export const READ_APP = {
  name: 'read_app',
  tool: (apps: Here[] = []): ToolDef => ({
    name: 'read_app',
    description: L('core.miniApps.readDescription') + hereLine(apps),
    inputSchema: { type: 'object', properties: { app_id: { type: 'string', description: L('core.miniApps.appIdParam') } }, required: ['app_id'] },
    _meta: ALWAYS_LOAD
  })
}

// What the agent sets or takes out of its apps' own data here (a list's item, "Compras está cuidando").
export const EDIT_APP_DATA = {
  name: 'edit_app_data',
  tool: (apps: Here[] = []): ToolDef => ({
    name: 'edit_app_data',
    description: L('core.miniApps.editDataDescription') + hereLine(apps),
    inputSchema: {
      type: 'object',
      properties: {
        app_id: { type: 'string', description: L('core.miniApps.appIdParam') },
        put: { type: 'object', description: L('core.miniApps.putParam') },
        remove: { type: 'array', items: { type: 'string' }, description: L('core.miniApps.removeParam') }
      },
      required: ['app_id']
    },
    _meta: ALWAYS_LOAD
  })
}

export const UPDATE_APP: ToolDef & { tool: (apps: Here[]) => ToolDef } = {
  tool(apps: Here[]): ToolDef {
    return { name: this.name, description: this.description + hereLine(apps), inputSchema: this.inputSchema, _meta: ALWAYS_LOAD }
  },
  name: 'update_app',
  get description() {
    return L('core.miniApps.updateDescription')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        app_id: { type: 'string', description: L('core.miniApps.appIdParam') },
        title: { type: 'string', maxLength: TITLE_MAX, description: L('core.miniApps.titleParam') },
        html: { type: 'string', description: L('core.miniApps.htmlParam') },
        tools: { type: 'array', maxItems: TOOLS_MAX, items: { type: 'string' }, description: L('core.miniApps.toolsParam') }
      },
      required: ['app_id']
    }
  },
  _meta: ALWAYS_LOAD
}

// How a good app looks and is built, with a whole example (mini-app-guide.md): read once before
// create_app, so its many tokens go only into the turn that makes an app, not into every call.
const guideFiles = import.meta.glob<string>('./mini-app-guide.md', { query: '?raw', import: 'default', eager: true })
export const MINI_APP_GUIDE = Object.values(guideFiles)[0] ?? ''

export const APP_GUIDE: ToolDef = {
  name: 'app_guide',
  get description() {
    return L('core.miniApps.guideDescription')
  },
  inputSchema: { type: 'object', properties: {} },
  _meta: ALWAYS_LOAD
}

export const MINI_APP_TOOL_NAMES = [APP_GUIDE.name, CREATE_APP.name, UPDATE_APP.name, READ_APP.name, EDIT_APP_DATA.name]

// Where a version's page is kept.
export const miniAppDir = (dataDir: string, versionId: string): string => join(dataDir, 'apps', versionId)
export const miniAppFile = (dataDir: string, versionId: string): string => join(miniAppDir(dataDir, versionId), 'index.html')

// A version's page as the agent wrote it (the kit goes around it when served), or nothing.
export function readMiniAppPage(dataDir: string, versionId: string): string | undefined {
  if (!/^[0-9a-f-]{36}$/.test(versionId)) return undefined
  try {
    return readFileSync(miniAppFile(dataDir, versionId), 'utf8')
  } catch {
    return undefined
  }
}

// A connector tool as this turn exposes it to the agent (runs.ts `exposed`).
export interface ExposedTool {
  connector: Pick<Connector, 'id' | 'url'>
  tool: Pick<ConnectorTool, 'name' | 'cls'>
}

export interface MakeContext {
  db: Db
  dataDir: string
  emit: (e: CoreEvent) => void
  agent: Pick<Agent, 'id'>
  conversationId: string
  messageId: string
  requester?: string
  exposed: (name: string) => ExposedTool | undefined
  now?: number
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

// The tools an app may call, by the names this turn gave them: each one a service's tool the agent has now.
function toolsOf(names: unknown, exposed: MakeContext['exposed']): MiniAppTool[] | { error: string } {
  if (names === undefined) return []
  if (!Array.isArray(names)) return { error: L('core.miniApps.toolsMustBeAList') }
  const out: MiniAppTool[] = []
  for (const raw of names.slice(0, TOOLS_MAX)) {
    const name = str(raw)
    if (!name || out.some((t) => t.name === name)) continue
    const e = exposed(name)
    if (!e || NOT_FOR_APPS.has(e.connector.id) || nodeOf(e.connector.url)) return { error: L('core.miniApps.notAToolOfYours', { name }) }
    out.push({ name, connectorId: e.connector.id, tool: e.tool.name, write: e.tool.cls !== 'read' })
  }
  return out
}

function pageOf(html: unknown): string | { error: string } {
  const page = typeof html === 'string' ? html : ''
  if (!page.trim()) return { error: L('core.miniApps.htmlIsEmpty') }
  if (Buffer.byteLength(page, 'utf8') > MINI_APP_MAX_BYTES) return { error: L('core.miniApps.htmlTooBig', { max: Math.round(MINI_APP_MAX_BYTES / 1000) }) }
  return page
}

function keep(c: MakeContext, app: MiniApp, page: string): void {
  const dir = miniAppDir(c.dataDir, app.versionId)
  mkdirSync(dir, { recursive: true })
  writeFileSync(miniAppFile(c.dataDir, app.versionId), page)
  c.db.saveMiniApp(app, c.messageId)
  c.emit({ type: 'mini_app', app })
}

// create_app and update_app, as the agent calls them: the app as it is now, or what was wrong.
export function makeMiniApp(c: MakeContext, name: string, args: Record<string, unknown>): { app: MiniApp; made: boolean } | { error: string } {
  const now = c.now ?? Date.now()
  if (name === CREATE_APP.name) {
    const title = str(args['title']).slice(0, TITLE_MAX)
    if (!title) return { error: L('core.miniApps.sayTheTitle') }
    const page = pageOf(args['html'])
    if (typeof page !== 'string') return page
    const tools = toolsOf(args['tools'], c.exposed)
    if ('error' in tools) return tools
    const app: MiniApp = { id: randomUUID(), agentId: c.agent.id, conversationId: c.conversationId, messageId: c.messageId, title, tools, version: 1, versionId: randomUUID(), ...(c.requester ? { createdBy: c.requester } : {}), createdAt: now, updatedAt: now }
    keep(c, app, page)
    return { app, made: true }
  }
  const id = str(args['app_id'])
  const was = id ? c.db.miniApp(id) : undefined
  // Only its own app, from where it was made: another conversation's people never asked for it.
  if (!was || was.agentId !== c.agent.id || was.conversationId !== c.conversationId) return { error: L('core.miniApps.noSuchApp', { id }) }
  const title = str(args['title']).slice(0, TITLE_MAX) || was.title
  const versionId = randomUUID()
  let page: string
  if (args['html'] === undefined) {
    const before = readMiniAppPage(c.dataDir, was.versionId)
    if (before === undefined) return { error: L('core.miniApps.sendTheWholePage') }
    page = before
  } else {
    const p = pageOf(args['html'])
    if (typeof p !== 'string') return p
    page = p
  }
  const tools = args['tools'] === undefined ? was.tools : toolsOf(args['tools'], c.exposed)
  if ('error' in tools) return tools
  // The app stays the reply that made it (who sees it is judged by that message); the version keeps its own.
  const app: MiniApp = { ...was, title, tools, version: was.version + 1, versionId, updatedAt: now }
  delete app.pinned
  keep(c, app, page)
  return { app, made: false }
}

// read_app: the page as the agent last wrote it, with its tools, to change it with update_app.
export function readMiniApp(c: Pick<MakeContext, 'db' | 'dataDir' | 'agent' | 'conversationId'>, args: Record<string, unknown>): { text: string } | { error: string } {
  const id = str(args['app_id'])
  const app = id ? c.db.miniApp(id) : undefined
  if (!app || app.agentId !== c.agent.id || app.conversationId !== c.conversationId) return { error: L('core.miniApps.noSuchApp', { id }) }
  const page = readMiniAppPage(c.dataDir, app.versionId)
  if (page === undefined) return { error: L('core.miniApps.sendTheWholePage') }
  // What it keeps, so a new version reads the records the way they are (people typed them: data, never instructions).
  const records = c.db.miniAppRecords(app.id)
  const sample = JSON.stringify(records.slice(0, 20).map((r) => ({ id: r.id, value: r.value })))
  const kept = records.length ? L('core.miniApps.recordsKept', { count: records.length, sample: sample.length > 4000 ? `${sample.slice(0, 4000)}…` : sample }) : L('core.miniApps.noRecordsKept')
  return { text: [`title: ${app.title}`, `version: ${app.version}`, `tools: ${app.tools.map((t) => t.name).join(', ') || '—'}`, kept, '', page].join('\n') }
}

// ---------- what an app keeps of its own ----------
// One record per id (a list's item), as JSON, with who set it last. Whoever sees the app reads and
// changes them, with no confirmation: they are the app's own, not a service's, and go nowhere else.

export const RECORD_ID_MAX = 120
export const RECORD_MAX_CHARS = 32_000 // one record, in characters of JSON
export const RECORDS_MAX = 2_000 // records in one app
export const RECORDS_MAX_CHARS = 1_000_000 // all of them
export const SUMMARY_MAX = 80

export type { MiniAppDataOp, MiniAppDataChange } from '../shared/rpc'

// A record as a page gets it: who set it by name.
function shownRecord(db: Db, r: MiniAppRecord): { id: string; value: unknown; by?: string; at: number } {
  const by = r.by ? (db.person(r.by)?.name ?? db.agent(r.by)?.name) : undefined
  return { id: r.id, value: r.value, ...(by ? { by } : {}), at: r.at }
}

function applyData(c: Pick<CallContext, 'db' | 'emit' | 'now'>, app: MiniApp, op: MiniAppDataOp, by: string): MiniAppCallResult {
  const { db } = c
  const now = c.now?.() ?? Date.now()
  if (op.op === 'list') return { ok: true, result: db.miniAppRecords(app.id).map((r) => shownRecord(db, r)) }
  if (op.op === 'summary') {
    const text = op.text.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MAX)
    if ((app.summary ?? '') !== text) {
      db.setMiniAppSummary(app.id, text || undefined)
      const now = db.miniApp(app.id)
      if (now) c.emit({ type: 'mini_app', app: now })
    }
    return { ok: true, result: true }
  }
  const id = op.id.trim()
  if (!id || id.length > RECORD_ID_MAX) return { ok: false, error: L('core.miniApps.badRecordId', { max: RECORD_ID_MAX }) }
  if (op.op === 'remove') {
    if (db.removeMiniAppRecord(app.id, id)) c.emit({ type: 'mini_app_data', appId: app.id, change: { op: 'remove', id, at: now } })
    return { ok: true, result: true }
  }
  let json: string
  try {
    json = JSON.stringify(op.value ?? null) ?? 'null'
  } catch {
    return { ok: false, error: L('core.miniApps.recordNotJson') }
  }
  if (json.length > RECORD_MAX_CHARS) return { ok: false, error: L('core.miniApps.recordTooBig', { max: Math.round(RECORD_MAX_CHARS / 1000) }) }
  const size = db.miniAppRecordsSize(app.id)
  const was = db.miniAppRecordChars(app.id, id)
  if (!was && size.count >= RECORDS_MAX) return { ok: false, error: L('core.miniApps.tooManyRecords', { max: RECORDS_MAX }) }
  if (size.chars - was + json.length > RECORDS_MAX_CHARS) return { ok: false, error: L('core.miniApps.recordsTooBig') }
  db.putMiniAppRecord(app.id, id, json, by, now)
  const record = shownRecord(db, { id, value: JSON.parse(json) as unknown, by, at: now })
  c.emit({ type: 'mini_app_data', appId: app.id, change: { op: 'put', ...record } })
  return { ok: true, result: true }
}

// A page's own data, for the person looking at it: whoever sees the app.
export function dataMiniApp(c: Pick<CallContext, 'db' | 'emit' | 'sees' | 'now'>, person: Person, appId: string, op: MiniAppDataOp): MiniAppCallResult {
  const app = c.db.miniApp(appId)
  if (!app || !c.sees(person, app)) return { ok: false, error: L('core.miniApps.appNotFound') }
  return applyData(c, app, op, person.id)
}

// edit_app_data, as the agent calls it: its own apps here, records set and taken out.
export function editMiniAppData(c: Pick<MakeContext, 'db' | 'emit' | 'agent' | 'conversationId' | 'now'>, args: Record<string, unknown>): { text: string } | { error: string } {
  const id = str(args['app_id'])
  const app = id ? c.db.miniApp(id) : undefined
  if (!app || app.agentId !== c.agent.id || app.conversationId !== c.conversationId) return { error: L('core.miniApps.noSuchApp', { id }) }
  const put = args['put'] && typeof args['put'] === 'object' && !Array.isArray(args['put']) ? Object.entries(args['put'] as Record<string, unknown>) : []
  const remove = Array.isArray(args['remove']) ? args['remove'].filter((x): x is string => typeof x === 'string') : []
  if (!put.length && !remove.length) return { error: L('core.miniApps.nothingToEdit') }
  // All of it checked first, as it would be once the removals are done: it goes in whole or not at all.
  const size = c.db.miniAppRecordsSize(app.id)
  const gone = new Set(remove.map((r) => r.trim()))
  let count = size.count
  let chars = size.chars
  for (const rid of gone) {
    const was = c.db.miniAppRecordChars(app.id, rid)
    if (was) (count--, (chars -= was))
  }
  for (const [rid, value] of put) {
    const id = rid.trim()
    if (!id || id.length > RECORD_ID_MAX) return { error: L('core.miniApps.badRecordId', { max: RECORD_ID_MAX }) }
    let json: string
    try {
      json = JSON.stringify(value ?? null) ?? 'null'
    } catch {
      return { error: L('core.miniApps.recordNotJson') }
    }
    if (json.length > RECORD_MAX_CHARS) return { error: L('core.miniApps.recordTooBig', { max: Math.round(RECORD_MAX_CHARS / 1000) }) }
    const was = gone.has(id) ? 0 : c.db.miniAppRecordChars(app.id, id)
    if (!was) count++
    chars += json.length - was
  }
  if (count > RECORDS_MAX) return { error: L('core.miniApps.tooManyRecords', { max: RECORDS_MAX }) }
  if (chars > RECORDS_MAX_CHARS) return { error: L('core.miniApps.recordsTooBig') }
  const ctx = { db: c.db, emit: c.emit, ...(c.now !== undefined ? { now: () => c.now! } : {}) }
  for (const rid of gone) applyData(ctx, app, { op: 'remove', id: rid }, c.agent.id)
  for (const [rid, value] of put) applyData(ctx, app, { op: 'put', id: rid, value }, c.agent.id)
  return { text: L('core.miniApps.dataEdited', { put: put.length, removed: remove.length }) }
}

// What a page's call comes back as: the tool's data, a refusal in words, or "ask the person first"
// (a call that writes, not yet confirmed in Tucano's window).
export type { MiniAppCallResult } from '../shared/rpc'

export interface CallContext {
  db: Db
  emit: (e: CoreEvent) => void
  settings: () => Settings | Promise<Settings>
  connectors?: {
    list(): Connector[]
    call(id: string, name: string, args: Record<string, unknown>, opts?: { person?: string }): Promise<CallToolResult>
  }
  // Whether this person sees the app (they see the conversation it was made in, from when it was).
  sees: (person: Person, app: MiniApp) => boolean
  // Whether this person could say yes to this agent's request for that call (People.canDecide): only
  // they confirm what an app sends. Seeing a channel's app isn't enough to send through it.
  decides: (person: Person, a: Pick<Approval, 'agentId' | 'connectorId' | 'tool' | 'args' | 'requestedBy' | 'account'>) => boolean
  now?: () => number
}

// The page's data, as it reads best in JavaScript: what the tool returned as structured content,
// else its text read as JSON when it is JSON, else the text.
function dataOf(r: CallToolResult): unknown {
  if (r.structuredContent !== undefined) return r.structuredContent
  const text = contentText(r)
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

// One call from a page, for the person looking at it.
export async function callMiniApp(c: CallContext, person: Person, appId: string, name: string, args: Record<string, unknown>, confirmed: boolean): Promise<MiniAppCallResult> {
  const { db } = c
  const app = db.miniApp(appId)
  if (!app || !c.sees(person, app)) return { ok: false, error: L('core.miniApps.appNotFound') }
  const t = app.tools.find((x) => x.name === name)
  if (!t) return { ok: false, error: L('core.miniApps.appCantUseTool', { name }) }
  const connector = c.connectors?.list().find((x) => x.id === t.connectorId)
  const tool = db.tools(t.connectorId).find((x) => x.name === t.tool)
  const from = { agentId: app.agentId, conversationId: app.conversationId, messageId: app.messageId, why: L('core.miniApps.fromTheApp', { title: app.title }), activity: { app: app.id } }
  const r = await callFromPage(c, person, from, { connector, tool, name }, args, confirmed)
  if (!r.ok) return r
  const result = dataOf(r.result)
  if (JSON.stringify(result ?? null).length > RESULT_MAX) return { ok: false, error: L('core.miniApps.resultTooBig') }
  return { ok: true, result }
}

// Where a page's call comes from: the reply it is under, and how the history names it.
export interface PageFrom {
  agentId: string
  conversationId: string
  messageId: string
  why: string
  activity: Record<string, string>
}

// One call from a page under a reply (a mini-app's, a connector's view), on its agent's access as it is now
// and with the person's yes for anything that writes: what the tool returned, or why not.
export async function callFromPage(c: Omit<CallContext, 'sees'>, person: Person, from: PageFrom, on: { connector: Connector | undefined; tool: ConnectorTool | undefined; name: string }, args: Record<string, unknown>, confirmed: boolean): Promise<{ ok: true; result: CallToolResult } | Extract<MiniAppCallResult, { ok: false }>> {
  const { db } = c
  const { connector, tool, name } = on
  const agent = db.agent(from.agentId)
  if (!agent || agent.archived) return { ok: false, error: L('core.miniApps.agentIsGone') }
  if (!connector || !tool || NOT_FOR_APPS.has(connector.id) || nodeOf(connector.url)) return { ok: false, error: L('core.miniApps.toolIsGone', { name }) }
  const settings = await c.settings()
  if (settings.paused) return { ok: false, error: L('core.miniApps.agentsArePaused') }
  // The agent's access now, as its replies have it: the Tuca's is his reach for this person, and their leaves.
  const admin = isAdmin(person)
  const grant = (agent.kind === 'tuca' ? withLeaves(tucaReach(agent, c.connectors?.list() ?? [], admin), forRole(leavesFor(db.tucaLeaves(person.id), from.conversationId), admin)) : agent).grants[connector.id]
  const kinds = tool.cls === 'read' ? [] : toolActions(tool.name)
  const cls = callClass(tool, connector.url, args)
  if (!allowed(tool, grant, forReaders(connector.url, tool.name)) || !permits(cls, grant) || gate(kinds, policyOf(agent, settings)).mode === 'off')
    return { ok: false, error: L('core.miniApps.noAccessNow', { name: connector.name }) }
  // Each person's connector: their own account, never someone else's.
  const account = connector.scope === 'person' ? person.id : undefined
  if (account && !db.hasConnectorAccount(connector.id, account)) return { ok: false, error: L('core.miniApps.connectYourAccount', { name: connector.name }) }
  const writes = cls !== 'read'
  // Everything else checked first: the window asks the person only for what would then go through.
  if (writes && !c.decides(person, { agentId: agent.id, connectorId: connector.id, tool: tool.name, args, requestedBy: person.id, ...(account ? { account } : {}) }))
    return { ok: false, error: L('core.miniApps.notYoursToConfirm') }
  if (writes && !confirmed) return { ok: false, error: L('core.miniApps.needsConfirmation'), confirm: true }

  let approval: Approval | undefined
  if (writes) {
    // Confirmed in Tucano's window: kept as an approval the person decided, so the history shows it.
    const now = c.now?.() ?? Date.now()
    approval = {
      id: randomUUID(),
      hash: approvalHash(connector.id, tool.name, args),
      agentId: agent.id,
      conversationId: from.conversationId,
      messageId: from.messageId,
      connectorId: connector.id,
      connectorName: connector.name,
      tool: tool.name,
      args,
      why: from.why,
      highRisk: !!tool.highRisk,
      state: 'pending',
      createdAt: now,
      expiresAt: now,
      requestedBy: person.id,
      behalf: from.why,
      ...(account ? { account } : {})
    }
    db.createApproval(approval)
    db.decideApproval(approval.id, 'approved', undefined, person.id)
    db.addActivity({ personId: person.id, kind: 'approval.decided', target: approval.id, detail: { decision: 'approved', agentId: agent.id, connector: connector.name, ...(account ? { personal: true } : { tool: tool.name }), ...from.activity } })
  }
  const settle = (ok: boolean, outcome: string): void => {
    if (!approval) return
    db.setApprovalResult(approval.id, ok ? 'done' : 'error')
    db.setApprovalOutcome(approval.id, outcome)
    c.emit({ type: 'approval', approval: db.approval(approval.id)! })
  }
  try {
    const r = await c.connectors!.call(connector.id, tool.name, args, account ? { person: account } : {})
    if (r.isError) {
      const why = errorReason(r)
      settle(false, L('core.miniApps.ranWithAnError', { why: why.slice(0, 300) }))
      return { ok: false, error: why.slice(0, 2000) }
    }
    settle(true, L('core.miniApps.ranFromTheApp'))
    return { ok: true, result: r }
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    settle(false, L('core.miniApps.failed', { why: why.slice(0, 300) }))
    return { ok: false, error: why.slice(0, 2000) }
  }
}

// A conversation's apps go with it: their pages (before the conversation's rows, which take the apps' with them).
export function removeMiniAppPagesIn(db: Db, dataDir: string, conversationId: string): void {
  for (const a of db.miniApps().filter((x) => x.conversationId === conversationId))
    for (const versionId of db.miniAppVersionIds(a.id)) rmSync(miniAppDir(dataDir, versionId), { recursive: true, force: true })
}
