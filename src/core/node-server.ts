// This computer as a "node" of a Tucano on a server (docs/local-node.md): the server's agents
// reach this machine's terminal and files the way they reach any connector, so a Tucano on a VPS
// keeps every agent synced and still works on the computers where the person's apps and files are.
//
// It's an MCP server the app serves over the line it opens to each server it's lent to (core/node-link.ts):
// this computer calls out, so nothing listens here and no port is open. The tools run as the person, with
// what's installed here, through the same MacComputer an agent "on your computer" uses; on the server, a
// command is judged like one on this computer (shellActions), so the autonomy and approvals are the same.
//
// What the server can't loosen, the node says in each tool's _meta (META_FLOOR, META_HIGH_RISK): a
// command or a file write is at least a write, a tool the owner marked high risk here stays so there.
// The file tools reach only the folders the owner lends (and the node's own working folder), never a
// credentials folder or Tucano's data, and never write what runs later (.git, a shell profile). Every
// call is kept in a log here (NodeLog), for the owner to read what the server ran.
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { cut } from '../shared/cut'
import { L } from '../shared/lang'
import { upgradeCall } from '../shared/tool-aliases'
import type { Agent, AgentApp, ConnectorStatus, ConnectorTool, NodeLogEntry, ToolClass } from '../shared/types'
import { META_FLOOR, META_HIGH_RISK } from '../shared/classify'
import { NODE_FILE_MAX_BYTES, NODE_FILES, NODE_SCREENSHOT, NODE_SHOW_FILE } from '../shared/node-link'
import { NEVER } from './local-paths'
import { DESCRIPTION_HINT, maskSecrets } from './step-text'
import type { AppOutcome } from './apps'
import type { BrowserOutcome } from './browser'
import { linuxTools, noShots, type Shooter } from './computer'
import { textResult, type ToolDef } from './gateway'
import { carry, fitting, showable, type Shrinker } from './lent-files'
import { macPath, type MacComputer } from './mac'
import { systemName } from './platform'

// The node's tools, by name. `node_bash` is how the server recognizes a command on a node
// (runs.ts judges it with shellActions, like a command on this computer).
export const NODE_BASH = 'node_bash'
export const NODE_TOOLS = new Set([NODE_BASH, 'node_read_file', 'node_write_file', 'node_edit_file', 'node_list'])
// A risky click or key in a node's browser or apps waits for the person: the agent calls this, which the
// server classes as sensitive (so it asks, with the person's autonomy), and only an approved call runs it.
export const NODE_APPROVED = 'node_approved'

const MAX_LIST = 500
const MAX_SUMMARY = 300

const meta = (floor: ToolClass, highRisk = false): Record<string, unknown> => ({ [META_FLOOR]: floor, ...(highRisk ? { [META_HIGH_RISK]: true } : {}) })

// `shows`: the server takes files to show in the conversation; `screens`: this computer can picture a page.
export function nodeTools(machine = systemName(), shows = false, screens = false): Tool[] {
  const path = { type: 'string', description: L('core.nodeServer.absolutePathWithOrRelative') }
  return [
    {
      name: NODE_BASH,
      description: L('core.nodeServer.runsACommandOnThePersons', { machine }) + (shows ? ` ${L('core.nodeServer.toShowWhatYouMakeHere')}` : ''),
      inputSchema: { type: 'object', properties: { command: { type: 'string' }, description: { type: 'string', description: DESCRIPTION_HINT() }, timeout_seconds: { type: 'number', description: L('core.nodeServer.upTo600120ByDefault') } }, required: ['command'] },
      annotations: { readOnlyHint: false },
      _meta: meta('write')
    },
    { name: 'node_read_file', description: L('core.nodeServer.readsATextFileFromAFolder'), inputSchema: { type: 'object', properties: { path }, required: ['path'] }, annotations: { readOnlyHint: true } },
    { name: 'node_list', description: L('core.nodeServer.listsALentFolderOfThisComputer'), inputSchema: { type: 'object', properties: { path }, required: ['path'] }, annotations: { readOnlyHint: true } },
    { name: 'node_write_file', description: L('core.nodeServer.createsOrOverwritesAFile'), inputSchema: { type: 'object', properties: { path, content: { type: 'string' } }, required: ['path', 'content'] }, annotations: { readOnlyHint: false }, _meta: meta('write') },
    {
      name: 'node_edit_file',
      description: L('core.nodeServer.replacesAnExactStretchOf'),
      inputSchema: { type: 'object', properties: { path, old_text: { type: 'string' }, new_text: { type: 'string' }, replace_all: { type: 'boolean' } }, required: ['path', 'old_text', 'new_text'] },
      annotations: { readOnlyHint: false },
      _meta: meta('write')
    },
    ...(shows ? showTools(path, screens) : [])
  ]
}

// Showing in the conversation, as show_file and screenshot do on an agent's own computer. Reading a file to show
// it is a read, like node_read_file; opening an address isn't (browser_open's class).
function showTools(path: Record<string, unknown>, screens: boolean): Tool[] {
  const title = { type: 'string', description: L('core.nodeServer.shortTitleInPlainWords') }
  const own = linuxTools().find((t) => t.name === 'screenshot')!.inputSchema as { properties: Record<string, object> }
  return [
    { name: NODE_SHOW_FILE, description: L('core.nodeServer.showsAFileOfThisComputer'), inputSchema: { type: 'object', properties: { path, title }, required: ['path'] }, annotations: { readOnlyHint: true } },
    ...(screens
      ? [{ name: NODE_SCREENSHOT, description: L('core.nodeServer.takesAPictureOfAPage'), inputSchema: { type: 'object' as const, properties: { ...own.properties, title }, required: ['url'] }, annotations: { readOnlyHint: false }, _meta: meta('write') }]
      : [])
  ]
}

// The agent the node's calls run as: one working folder, browser and apps of its own, this computer's tools.
const nodeAgent = (apps: AgentApp[] = []): Agent => ({ id: 'node', name: 'node', computer: true, computerKind: 'mac', browser: true, apps }) as Agent

// What else of this computer the node reaches, beside the terminal and files: the app's own connectors
// (Premiere, Figma desktop…), its browser and the apps the person lends it. Each optional (tests, a plain node).
export interface NodeReach {
  connectors?: {
    list(): { id: string; name: string; status: ConnectorStatus; kind?: 'remote' | 'stdio'; url?: string; command?: string }[]
    tools(id: string): (ConnectorTool & { inputSchema: Record<string, unknown> })[]
    call(id: string, name: string, args: Record<string, unknown>): Promise<CallToolResult>
  }
  browser?: {
    tools(): ToolDef[]
    call(agent: Agent, name: string, args: Record<string, unknown>, ctx: { conversationId: string; messageId: string }): Promise<BrowserOutcome>
    approved(agent: Agent, args: Record<string, unknown>): Promise<{ ok: boolean; text: string }>
  }
  apps?: {
    tools(agent: Agent): ToolDef[]
    call(agent: Agent, name: string, args: Record<string, unknown>): Promise<AppOutcome>
    approved(agent: Agent, args: Record<string, unknown>): { ok: boolean; text: string }
    lent(): AgentApp[] // the apps the person lends the node, each to read or to read and change
  }
  // The folders the person lends: the file tools reach only these and the node's own working folder.
  // `dataDir`: Tucano's data, never reached (but for that working folder). Unset: only the working folder.
  folders?: () => string[]
  dataDir?: string
  log?: NodeLog // where each call is kept, for the owner
  shoot?: Shooter // a page's picture, in a window with no one's sign-ins
  shrink?: Shrinker // makes an image fit the line
}

// Whether a connector exists only on this computer, so only the node can lend it: one that runs a command
// here, or a server on this machine (Figma desktop's 127.0.0.1:3845). A remote one (Linear, Vercel…) the
// server reaches by itself, and lending it too would show the agent each tool twice. Nor the bridge that
// ships with Tucano: the server runs its own.
export function onlyHere(c: { kind?: 'remote' | 'stdio'; url?: string; command?: string }): boolean {
  if (c.kind === 'stdio') return c.command !== 'tucano'
  try {
    const host = new URL(c.url ?? '').hostname.replace(/^\[|\]$/g, '')
    return host === 'localhost' || host === '::1' || host.startsWith('127.') || host.endsWith('.local')
  } catch {
    return false
  }
}

// A connector's tool as one of the node's: its name after the connector's (`premiere_pro__export`), its
// class carried as the annotation the server classes it by.
const slug = (name: string): string => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'conector'
// The class set on this computer is the floor the server can't go below; the owner's high-risk mark goes along.
const annotate = (cls: ConnectorTool['cls']): Tool['annotations'] => (cls === 'read' ? { readOnlyHint: true } : cls === 'sensitive' ? { readOnlyHint: false, destructiveHint: true } : { readOnlyHint: false })
// The browser's and apps' reading tools only read; their actions change something.
const READS = /^(browser_(read|screenshot|wait)|app_(list|read))$/

const approvedTool = (): Tool => ({
  name: NODE_APPROVED,
  description: L('core.nodeServer.doesAfterThePersonApproves'),
  inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['browser', 'apps'] }, args: { type: 'object' } }, required: ['kind', 'args'] },
  annotations: { readOnlyHint: false, destructiveHint: true },
  _meta: meta('sensitive')
})

export class NodeServer {

  constructor(
    private mac: Pick<MacComputer, 'call' | 'cwd'>,
    private reach: NodeReach = {}
  ) {}

  // Everything the node offers now: its own tools, then the browser's and the lent apps', then each
  // connected connector's enabled tools. A connector that comes or goes shows on the server's next refresh.
  // `files`: the largest file the server asking takes to show in its conversation (undefined: it takes none).
  tools(files?: number): Tool[] {
    const own = nodeTools(undefined, !!files, !!this.reach.shoot)
    const agent = nodeAgent(this.reach.apps?.lent())
    const fromDefs = (defs: ToolDef[]): Tool[] =>
      defs.map((t) => (READS.test(t.name) ? { name: t.name, description: t.description, inputSchema: t.inputSchema as Tool['inputSchema'], annotations: { readOnlyHint: true } } : { name: t.name, description: t.description, inputSchema: t.inputSchema as Tool['inputSchema'], annotations: { readOnlyHint: false }, _meta: meta('write') }))
    const browser = this.reach.browser ? fromDefs(this.reach.browser.tools()) : []
    const apps = this.reach.apps && agent.apps?.length ? fromDefs(this.reach.apps.tools(agent)) : []
    const risky = browser.length || apps.length ? [approvedTool()] : []
    return [...own, ...browser, ...apps, ...risky, ...this.connectorTools().map((t) => t.tool)]
  }

  private connectorTools(): { tool: Tool; connectorId: string; name: string }[] {
    const c = this.reach.connectors
    if (!c) return []
    const taken = new Set<string>()
    return c
      .list()
      .filter((x) => x.status === 'connected' && onlyHere(x))
      .flatMap((x) => {
        let prefix = slug(x.name)
        for (let i = 2; taken.has(prefix); i++) prefix = `${slug(x.name)}_${i}`
        taken.add(prefix)
        return c
          .tools(x.id)
          .filter((t) => t.enabled)
          .map((t) => ({
            connectorId: x.id,
            name: t.name,
            tool: { name: `${prefix}__${t.name}`.slice(0, 64), description: `[${x.name}] ${t.description}`, inputSchema: { type: 'object', ...t.inputSchema } as Tool['inputSchema'], annotations: annotate(t.cls), _meta: meta(t.cls, t.highRisk) }
          }))
      })
  }

  // An MCP server with this node's tools, for one line to a server (core/node-link.ts makes one per link).
  mcp(): Server {
    const server = new Server({ name: 'tucano-node', version: '1.0.0' }, { capabilities: { tools: {} } })
    const files = (): number | undefined => {
      const says = server.getClientCapabilities()?.experimental?.[NODE_FILES] as { maxBytes?: unknown } | undefined
      return typeof says?.maxBytes === 'number' && says.maxBytes > 0 ? Math.min(says.maxBytes, NODE_FILE_MAX_BYTES) : undefined
    }
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: this.tools(files()) }))
    // A server from before the tools moved to English still calls them by their old names.
    server.setRequestHandler(CallToolRequestSchema, async (r) => {
      const { name, args } = upgradeCall(r.params.name, (r.params.arguments ?? {}) as Record<string, unknown>)
      return this.call(name, args, files())
    })
    return server
  }

  // Each call the server makes, kept in the log here with what it asked and how it ended.
  async call(name: string, args: Record<string, unknown>, files?: number): Promise<CallToolResult> {
    const at = Date.now()
    let r: CallToolResult
    try {
      r = await this.run(name, args, files)
    } catch (e) {
      this.reach.log?.add({ at, tool: name, summary: summary(name, args), ok: false, ms: Date.now() - at, error: clipText((e as Error).message) })
      throw e
    }
    this.reach.log?.add({ at, tool: name, summary: summary(name, args), ok: !r.isError, ms: Date.now() - at, ...(r.isError ? { error: clipText(firstText(r)) } : {}) })
    return r
  }

  // Where a file tool may go: a lent folder or the node's own working folder, as the real path.
  private reachable(raw: unknown, write: boolean): { path: string } | { error: string } {
    const cwd = this.mac.cwd(nodeAgent())
    return nodePath(String(raw ?? ''), { cwd, folders: this.reach.folders?.() ?? [], dataDir: this.reach.dataDir }, write)
  }

  // A file of this computer for the server's conversation: what the file tools may read, no more. An agent often
  // leaves a picture in the system's temporary folder, which isn't lent: it's told to make it in the working folder.
  private async show(args: Record<string, unknown>, max: number): Promise<CallToolResult> {
    const cwd = this.mac.cwd(nodeAgent())
    const at = this.reachable(args['path'], false)
    if ('error' in at) return textResult(inTemp(String(args['path'] ?? ''), cwd) ? L('core.nodeServer.temporaryFolderIsntLent', { cwd }) : at.error, true)
    const file = await showable(at.path, max, this.reach.shrink)
    return 'error' in file ? textResult(file.error, true) : carry({ name: basename(at.path), title: titleOf(args), data: file.data })
  }

  private async screen(args: Record<string, unknown>, max: number): Promise<CallToolResult> {
    if (!this.reach.shoot) return textResult(noShots(), true)
    const url = String(args['url'] ?? '').trim()
    if (!URL.canParse(url)) return textResult(L('core.mac.invalidUrlUrl', { url }), true)
    if (!/^https?:$/.test(new URL(url).protocol)) return textResult(L('core.mac.onlyHttpAndHttpsUrls'), true)
    let png: Buffer
    try {
      png = await this.reach.shoot({ url: new URL(url).toString(), width: Math.min(2560, Math.max(320, Number(args['width']) || 1280)), height: 800, fullPage: args['full_page'] === true })
    } catch (e) {
      return textResult(L('core.mac.iCouldntOpenUrlMessage', { url, message: e instanceof Error ? e.message : String(e) }), true)
    }
    const fit = await fitting('screen.png', png, max, this.reach.shrink)
    return 'error' in fit ? textResult(fit.error, true) : carry({ name: 'screen.png', title: titleOf(args), screen: true, data: fit.data })
  }

  // browser_screenshot, whose `show` would put the picture in this computer's own Tucano: it goes to the server's
  // conversation, when it takes one.
  private async browserScreen(agent: Agent, args: Record<string, unknown>, ctx: { conversationId: string; messageId: string }, files?: number): Promise<CallToolResult> {
    const { show, ...rest } = args
    const out = await this.reach.browser!.call(agent, 'browser_screenshot', rest, ctx)
    const image = out.result.content.find((c) => c.type === 'image')
    if (show !== true || !files || out.result.isError || !image) return asked('browser', out)
    return carry({ name: 'screen.jpg', title: out.title, screen: true, data: Buffer.from(image.data, 'base64') }, firstText(out.result))
  }

  private async run(name: string, args: Record<string, unknown>, files?: number): Promise<CallToolResult> {
    const ctx = { conversationId: 'node', messageId: 'node' }
    const agent = nodeAgent(this.reach.apps?.lent())
    const file = async (tool: 'read_file' | 'write_file' | 'edit_file', write: boolean): Promise<CallToolResult> => {
      const at = this.reachable(args['path'], write)
      if ('error' in at) return textResult(at.error, true)
      return (await this.mac.call(agent, tool, { ...args, path: at.path }, ctx)).result
    }
    switch (name) {
      case NODE_BASH:
        return (await this.mac.call(agent, 'bash', args, ctx)).result
      case 'node_read_file':
        return file('read_file', false)
      case 'node_write_file':
        return file('write_file', true)
      case 'node_edit_file':
        return file('edit_file', true)
      case 'node_list': {
        const raw = String(args['path'] ?? '').trim()
        if (!raw || raw === '~') return textResult(lentList(this.reach.folders?.() ?? [], this.mac.cwd(nodeAgent())))
        const at = this.reachable(raw, false)
        return 'error' in at ? textResult(at.error, true) : list(at.path)
      }
      case NODE_APPROVED:
        return this.approved(agent, args)
      case NODE_SHOW_FILE:
        if (files) return this.show(args, files)
        break
      case NODE_SCREENSHOT:
        if (files) return this.screen(args, files)
        break
    }
    if (this.reach.browser && name === 'browser_screenshot') return this.browserScreen(agent, args, ctx, files)
    if (this.reach.browser && name.startsWith('browser_')) return asked('browser', await this.reach.browser.call(agent, name, args, ctx))
    if (this.reach.apps && /^app_/.test(name)) return asked('apps', await this.reach.apps.call(agent, name, args))
    const hit = this.connectorTools().find((t) => t.tool.name === name)
    if (hit && this.reach.connectors) return this.reach.connectors.call(hit.connectorId, hit.name, args)
    return textResult(L('core.nodeServer.unknownToolName', { name }), true)
  }

  // An approved risky action: the browser does it now; an app gets a one-time permit and the agent does it again.
  private async approved(agent: Agent, args: Record<string, unknown>): Promise<CallToolResult> {
    const kind = args['kind']
    const inner = (args['args'] ?? {}) as Record<string, unknown>
    if (kind === 'browser' && this.reach.browser) {
      const r = await this.reach.browser.approved(agent, inner)
      return textResult(r.ok ? r.text || L('core.nodeServer.done') : r.text, !r.ok)
    }
    if (kind === 'apps' && this.reach.apps) {
      const r = this.reach.apps.approved(agent, inner)
      return r.ok ? textResult(L('core.nodeServer.approvedDoTheSameActionAgain')) : textResult(r.text, true)
    }
    return textResult(L('core.nodeServer.nothingToApproveHere'), true)
  }
}

const titleOf = (args: Record<string, unknown>): string | undefined => (typeof args['title'] === 'string' && args['title'].trim()) || undefined
// The system's temporary folders, as an agent writes them.
const inTemp = (raw: string, cwd: string): boolean => {
  const path = realish(macPath(raw, cwd))
  return [tmpdir(), '/tmp', '/var/tmp', '/var/folders'].some((d) => inside(path, realish(d)))
}

// A browser's or app's answer through the node: a risky action it turned down says how to ask for it.
function asked(kind: 'browser' | 'apps', out: BrowserOutcome | AppOutcome): CallToolResult {
  if (!out.approval) return out.result
  const approve = JSON.stringify({ kind, args: out.approval.args })
  return textResult(
    L('core.nodeServer.thisNeedsThePersonsApproval', { why: out.approval.why, detail: out.approval.detail, nodeApproved: NODE_APPROVED, approve }),
    true
  )
}

function list(dir: string): CallToolResult {
  try {
    const entries = readdirSync(dir, { withFileTypes: true })
    const lines = entries.slice(0, MAX_LIST).map((e) => {
      if (e.isDirectory()) return `${e.name}/`
      try {
        return `${e.name}  ${statSync(join(dir, e.name)).size} B`
      } catch {
        return e.name
      }
    })
    const more = entries.length > MAX_LIST ? `\n${L('core.nodeServer.andEntriescountMore', { entriesCount: entries.length - MAX_LIST })}` : ''
    return textResult(`${dir}\n${lines.join('\n')}${more}`)
  } catch (e) {
    return textResult(L('core.nodeServer.couldntListDirMessage', { dir, message: (e as Error).message }), true)
  }
}


// ---------- the folders a node lends ----------

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep)
// The real path of what may not exist yet (a file about to be written): the nearest folder that does, resolved, and the rest.
// A link that points nowhere yet is followed by hand: writing through it would create its target.
function realish(p: string, depth = 0): string {
  let head = p
  const rest: string[] = []
  for (;;) {
    try {
      return join(realpathSync.native(head), ...rest.reverse())
    } catch {
      try {
        if (depth < 20 && lstatSync(head).isSymbolicLink()) return realish(join(resolve(dirname(head), readlinkSync(head)), ...rest.reverse()), depth + 1)
      } catch {
        // not there at all: go up
      }
      const up = dirname(head)
      if (up === head) return p
      rest.push(basename(head))
      head = up
    }
  }
}
// What runs later if written: git's own folder (hooks, config), a shell profile, direnv. A command could,
// but a command is judged as one; a file write is only a write.
const RUNS_LATER = new Set(['.git', '.husky', '.envrc', '.zshrc', '.zprofile', '.zshenv', '.bashrc', '.bash_profile', '.profile', 'LaunchAgents', 'LaunchDaemons'])

export function nodePath(raw: string, o: { cwd: string; folders: string[]; dataDir?: string; home?: string }, write: boolean): { path: string } | { error: string } {
  const asked = raw.trim()
  if (!asked || asked.includes('\0')) return { error: L('core.nodeServer.missingThePath') }
  const s = asked === '~' || asked.startsWith('~/') ? join(o.home ?? homedir(), asked.slice(1)) : asked
  const path = realish(macPath(s, o.cwd))
  const roots = [o.cwd, ...o.folders].map(realish)
  const root = roots.find((r) => inside(path, r))
  const lent = o.folders.length ? o.folders.join(', ') : L('core.nodeServer.none')
  if (!root) return { error: L('core.nodeServer.outsideTheFoldersLentOnThis', { lent }) }
  if (path.split(sep).some((part) => NEVER.has(part))) return { error: L('core.nodeServer.thatFolderHoldsKeysAndCredentials') }
  if (o.dataDir && root !== realish(o.cwd) && inside(path, realish(o.dataDir))) return { error: L('core.nodeServer.thatsTucanosOwnDataTheNode') }
  if (write && relative(root, path).split(sep).some((part) => RUNS_LATER.has(part))) return { error: L('core.nodeServer.thatRunsLaterOnItsOwnGit') }
  return { path }
}

function lentList(folders: string[], cwd: string): string {
  const lines = folders.length ? folders : [L('core.nodeServer.noneOnlyTheNodesWorkingFolder')]
  return `${L('core.nodeServer.foldersLentOnThisComputer')}\n${lines.join('\n')}\n${L('core.nodeServer.nodesWorkingFolder')} ${cwd}`
}

// ---------- what the server ran here ----------

const firstText = (r: CallToolResult): string => (r.content.find((b) => b.type === 'text') as { text?: string } | undefined)?.text ?? ''
const clipText = (t: string): string => {
  const m = maskSecrets(t.replace(/\s+/g, ' ').trim())
  return m.length > MAX_SUMMARY ? `${cut(m, MAX_SUMMARY).text}…` : m
}
// Text typed into a page, an app or a local connector (a password, a message) never goes into the log as it
// was: only how long it was. The field it went into stays, to tell what happened.
const TYPED = new Set(['texto', 'text', 'value', 'valor', 'content', 'conteudo', 'password', 'senha', 'input', 'message', 'mensagem', 'body', 'query'])
function untyped(v: unknown, key = ''): unknown {
  if (typeof v === 'string') return TYPED.has(key.toLowerCase()) ? L('core.nodeServer.vcountCharacters', { vCount: v.length }) : v
  if (Array.isArray(v)) return v.map((x) => untyped(x, key))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, untyped(x, k)]))
  return v
}

// What a call asked, in a line: the command, the path, or the arguments (typed text only as its length).
export function summary(name: string, args: Record<string, unknown>): string {
  if (name === NODE_BASH) return clipText(String(args['command'] ?? ''))
  if (name === 'node_write_file') return clipText(`${String(args['path'] ?? '')} (${String(args['content'] ?? '').length} B)`)
  if (name === 'node_read_file' || name === 'node_edit_file' || name === 'node_list' || name === NODE_SHOW_FILE) return clipText(String(args['path'] ?? ''))
  if (name === NODE_SCREENSHOT) return clipText(String(args['url'] ?? ''))
  return clipText(JSON.stringify(untyped(args)))
}

const MAX_LOG = 2000
const SLACK = 200 // lines over MAX_LOG before it's cut back, so a call doesn't rewrite the file each time
// The node's log: one JSON line per call, in Tucano's data; kept at the last MAX_LOG (up to MAX_LOG + SLACK).
// The count starts from what the file has when the app opens, so a restart doesn't let it grow past that.
export class NodeLog {
  private lines: number | undefined
  constructor(private file: string) {}

  add(e: NodeLogEntry): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      this.lines ??= this.count()
      appendFileSync(this.file, `${JSON.stringify(e)}\n`)
      if (++this.lines > MAX_LOG + SLACK) this.trim()
    } catch (err) {
      console.error('[node] log', err)
    }
  }

  private count(): number {
    return existsSync(this.file) ? readFileSync(this.file, 'utf8').split('\n').filter(Boolean).length : 0
  }

  private trim(): void {
    const lines = readFileSync(this.file, 'utf8').split('\n').filter(Boolean)
    if (lines.length > MAX_LOG) writeFileSync(this.file, `${lines.slice(-MAX_LOG).join('\n')}\n`)
    this.lines = Math.min(lines.length, MAX_LOG)
  }

  // Newest first.
  read(limit = 100): NodeLogEntry[] {
    if (!existsSync(this.file)) return []
    const lines = readFileSync(this.file, 'utf8').split('\n').filter(Boolean)
    const n = Math.max(1, Math.min(500, Math.round(limit)))
    return lines
      .slice(-n)
      .reverse()
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as NodeLogEntry]
        } catch {
          return []
        }
      })
  }
}
