// Views of a connector's tools (MCP Apps, the extension io.modelcontextprotocol/ui, spec 2026-01-26). A tool
// may name a ui:// page that shows its result. The page is the service's code: it runs in a sandbox like a
// mini-app's (mini-app-kit.ts), reaches only the domains it declared, and only once the person allowed that
// connector to show views (src/core/connector-views.ts).

export const VIEW_EXTENSION = 'io.modelcontextprotocol/ui'
export const VIEW_MIME = 'text/html;profile=mcp-app'

// What a tool says about views: its page, and who may call it. "model" is the agent; "app" is the page.
export interface ViewMeta {
  uri?: string
  model: boolean
  app: boolean
}

export function viewMeta(meta: unknown): ViewMeta {
  const m = (meta ?? {}) as { ui?: { resourceUri?: unknown; visibility?: unknown }; 'ui/resourceUri'?: unknown }
  const uri = m.ui?.resourceUri ?? m['ui/resourceUri'] // the flat key is the older way to say it
  const who = Array.isArray(m.ui?.visibility) ? (m.ui.visibility as unknown[]) : ['model', 'app']
  return { ...(typeof uri === 'string' && uri.startsWith('ui://') ? { uri } : {}), model: who.includes('model'), app: who.includes('app') }
}

// An origin a page may declare: nothing that could close the directive or open every address.
const ORIGIN = /^(?:https|wss):\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d{1,5})?$/i

const origins = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ORIGIN.test(x)).map((x) => x.toLowerCase()))].slice(0, 50) : [])

// Where the page loads code, pictures and fonts from, and where it sends requests, as its resource declares.
export interface ViewDomains {
  resources: string[]
  connects: string[]
}

export function viewDomains(csp: unknown): ViewDomains {
  const d = (csp ?? {}) as { resourceDomains?: unknown; connectDomains?: unknown }
  return { resources: origins(d.resourceDomains), connects: origins(d.connectDomains) }
}

export const allDomains = (d: ViewDomains): string[] => [...new Set([...d.resources, ...d.connects])].sort()

// The page's policy: a mini-app's, plus the domains it declared. It frames nothing, even if it asks to.
export function viewCsp({ resources, connects }: ViewDomains): string {
  const with_ = (base: string): string => [base, ...resources].join(' ')
  return [
    "default-src 'none'",
    with_("script-src 'unsafe-inline'"),
    with_("style-src 'unsafe-inline'"),
    with_('img-src data: blob:'),
    with_('font-src data:'),
    with_('media-src data: blob:'),
    `connect-src ${connects.join(' ') || "'none'"}`,
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    'sandbox allow-scripts allow-forms'
  ].join('; ')
}

// What was decided about a connector's views: shown or not, and the domains the person saw when saying yes.
// Unset: never asked.
export interface ConnectorViews {
  on: boolean
  domains: string[]
}

export type ViewsState = 'on' | 'off' | 'ask'

// A page that wants a domain the person hasn't seen asks again.
export const viewsState = (v: ConnectorViews | undefined, domains: string[]): ViewsState => (!v ? 'ask' : !v.on ? 'off' : domains.every((d) => v.domains.includes(d)) ? 'on' : 'ask')

// Where a page is served, by what is in it (the same page is kept once): the desktop's tucano:// scheme
// (main/index.ts), or a server's own /view path (server/artifact-http.ts).
export const VIEW_PAGE = /^[0-9a-f]{64}$/
export const viewUrl = (page: string): string => `${(globalThis as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__ ? './view/' : 'tucano://view/'}${page}/index.html`

// A view on a page of its own (./?view=<id>), where the phone apps open one: the view asked for, by id.
export const viewAlone = (search: string): string | undefined => /^[0-9a-f-]{36}$/.exec(new URLSearchParams(search).get('view') ?? '')?.[0]
