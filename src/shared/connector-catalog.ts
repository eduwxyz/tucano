// The connectors the app offers ready to add: official remote MCP servers that an app it has never
// met (Tucano) can sign in to by itself, through the browser (OAuth with dynamic registration and
// PKCE), or that need no sign-in at all. Each was probed on 2026-11-05 (Supabase on 2026-11-13); a server that only takes an
// app registered ahead of time (HubSpot, Box, Asana's current one; Outlook and Teams) isn't here:
// it's added by hand, but for Microsoft's (below), which come through a community server run here. Some
// ask a few things first (the address of your own instance, a token) or run the service's official
// server on this computer. Google's and Slack's sign-in take no app they haven't
// met either, so the person makes one, once (in Google Cloud, in their Slack workspace), and signs in
// with it.
import { L } from './lang'
import type { ConnectorInput, ConnectorScope } from './types'

export type CatalogCategory = 'google' | 'microsoft' | 'dev' | 'work' | 'business' | 'design' | 'research' | 'finance'

// Something asked before connecting. Its value fills {id} in the address, the arguments or the
// variables; the field "token" is the token itself.
export interface CatalogField {
  id: string
  label: () => string
  placeholder: string
  hint?: () => string
  secret?: boolean
  clean?: (v: string) => string // what was pasted, as it goes in (an account out of its full address)
}

export interface CatalogEntry {
  id: string // also the logo's key
  name: string
  url: string // with {field}s, filled in before connecting; empty for a local one
  auth: 'oauth' | 'none' | 'token'
  category: CatalogCategory
  about: () => string // a few words: what the agents get
  local?: { command: string; args: string[]; env?: Record<string, string> } // runs on this computer
  fields?: CatalogField[]
  app?: { provider: AppProvider; scopes: string[] } // signs in with the person's own app, asking for these scopes
  warning?: () => string // said before connecting and on its page: the data goes through someone else's servers
  note?: () => string // said before connecting: how the first use goes, when it isn't the usual
  by?: string // who makes the server that runs here, when it isn't the service itself
  readTools?: string[] // tools that only read whatever their name says (a sign-in that waits for the person)
  offTools?: string[] // tools that start off: writes and local mounts that need a separate decision
  // Opens and lists its tools for anyone, and asks for the sign-in only on a call (LogBrew's): it signs in
  // before connecting, as Google's do, or it would look connected while every call is turned away.
  signsInFirst?: true
  // Whose account it is in a Tucano with people: each person's own (mail, calendar, documents: one person's
  // mailbox is not the team's). Unset: the team's. Alone, every connector is the team's (see defaultScope).
  scope?: ConnectorScope
}

// Whose sign-in needs an app the person makes: Google's (one for its five servers) and Slack's.
export type AppProvider = 'google' | 'slack'

export const CATEGORIES = (): { id: CatalogCategory; name: string }[] => [
  { id: 'google', name: 'Google' },
  { id: 'microsoft', name: 'Microsoft' },
  { id: 'dev', name: L('shared.connectorCatalog.development') },
  { id: 'work', name: L('shared.connectorCatalog.projectsAndTasks') },
  { id: 'business', name: L('shared.connectorCatalog.businessAndData') },
  { id: 'design', name: L('shared.connectorCatalog.designAndWebsites') },
  { id: 'research', name: L('shared.connectorCatalog.research') },
  { id: 'finance', name: L('shared.connectorCatalog.finance') }
]

const e = (id: string, name: string, url: string, category: CatalogCategory, about: string, auth: CatalogEntry['auth'] = 'oauth', more: Partial<CatalogEntry> = {}): CatalogEntry => ({
  id,
  name,
  url,
  auth,
  category,
  about: () => L(about),
  ...more
})

// "https://abc.apps.dynatrace.com/…" -> "abc": the first part of a host, however much of the address was pasted.
const firstLabel = (v: string): string => v.trim().replace(/^https?:\/\//i, '').split(/[./]/)[0]!.toLowerCase()
const site = (v: string): string => {
  const t = v.trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}
const plain = (v: string): string => v.trim()

const opHint = (): string => L('shared.connectorCatalog.orA1passwordReferenceLike')
const tokenField = (placeholder: string, hint: () => string, label = (): string => L('shared.connectorCatalog.token')): CatalogField => ({
  id: 'token',
  label,
  placeholder,
  secret: true,
  clean: plain,
  hint: () => `${hint()} ${opHint()}`
})

// Google's own MCP servers. The scopes are what their tools need, short of the full ones: Gmail
// drafts but never sends nor deletes for good, Drive reads all and writes only what it made or opened.
const DRIVE = ['drive.readonly', 'drive.file']
const g = (id: string, name: string, host: string, about: string, scopes: string[]): CatalogEntry =>
  e(id, name, `https://${host}.googleapis.com/mcp/v1`, 'google', about, 'oauth', { app: { provider: 'google', scopes: scopes.map((s) => `https://www.googleapis.com/auth/${s}`) }, scope: 'person' })

// What Slack's server offers, all of it: the app is the person's, made for this, and each tool still
// goes through the classes and approvals here.
export const SLACK_SCOPES = 'canvases:read canvases:write channels:history channels:read channels:write chat:write emoji:read files:read files:write groups:history groups:read groups:write im:history im:read im:write lists:read lists:write mpim:history mpim:read mpim:write reactions:read reactions:write search:read.files search:read.im search:read.mpim search:read.private search:read.public search:read.users users:read users:read.email'.split(' ')

// The Slack app the person makes from a link, filled in: its user scopes, MCP turned on, and the
// address the sign-in comes back to, which Slack takes only as registered, port and all.
export const slackManifest = (redirectUrl: string): Record<string, unknown> => ({
  display_information: { name: 'Tucano', description: L('shared.connectorCatalog.tucanosAgentsInYourSlack') },
  oauth_config: { redirect_urls: [redirectUrl], scopes: { user: SLACK_SCOPES } },
  settings: { is_mcp_enabled: true, org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false }
})
export const slackAppLink = (redirectUrl: string): string => `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(slackManifest(redirectUrl)))}`

// Microsoft's own MCP servers for Outlook, Teams and OneDrive take only apps registered ahead of time
// (and a Copilot license), so these run Softeria's open-source server (github.com/softeria/ms-365-mcp-server)
// on this computer: it talks to Microsoft Graph directly, and its sign-in is a link and a code the agent
// hands the person (login), with its default app unless the person sets their own. The server comes inside
// Tucano at a fixed version (package.json) and runs on Tucano's own runtime (core/builtin-servers.ts), so
// nothing has to be installed and nothing is downloaded when it starts; its command is this name, not a path. Of its 200-odd tools only these:
// all of them would be about a million characters of schemas in every prompt. Teams channels' messages
// are left out: reading them takes a permission only a tenant admin grants, and one such scope makes the
// whole consent need an admin. Sending goes through a draft (send-draft-message), never in one step.
const MS_PERSONAL = [
  'login', 'verify-login', 'list-accounts', 'get-current-user',
  'list-mail-messages', 'read-mail-text', 'get-mail-message', 'list-mail-folders', 'list-mail-folder-messages', 'list-mail-attachments', 'get-mail-attachment-content',
  'create-draft-email', 'create-reply-draft', 'send-draft-message', 'move-mail-message', 'delete-mail-message',
  'list-calendars', 'list-calendar-events', 'get-calendar-view', 'get-calendar-event', 'create-calendar-event', 'update-calendar-event', 'delete-calendar-event', 'accept-calendar-event', 'decline-calendar-event',
  'list-drives', 'get-drive-root-item', 'list-folder-files', 'get-drive-item', 'search-onedrive-files', 'download-bytes', 'upload-file-content',
  'list-excel-worksheets', 'get-excel-used-range', 'get-excel-range', 'update-excel-range',
  'list-todo-task-lists', 'list-todo-tasks', 'get-todo-task', 'create-todo-task', 'update-todo-task',
  'list-outlook-contacts', 'get-outlook-contact'
]
const MS_WORK = [...MS_PERSONAL, 'list-joined-teams', 'list-team-channels', 'send-channel-message', 'list-chats', 'list-chat-messages', 'send-chat-message', 'search-files', 'search-sharepoint-sites', 'list-sharepoint-site-drives', 'find-meeting-times']
// Tucano's own GitHub App, "Tucano Agents" (core/github-sign-in.ts): GitHub connectors sign in with it by a code
// instead of a token, and it reaches the repositories it is installed on. The client ID is public: no secret goes with it.
export const GITHUB_APP = {
  clientId: 'Iv23li7OMGNvjHzdF30t',
  install: 'https://github.com/apps/tucano-agents/installations/new'
}
export const MS365_COMMAND = 'tucano:ms-365-mcp-server'
export const MS365_VERSION = '0.191.0' // the one in package.json, which a test holds to
export const isBuiltin = (command: string | undefined): boolean => command === MS365_COMMAND
const msNote = (work: boolean): string =>
  L('shared.connectorCatalog.firstTimeTheAgentGivesYou', { hasWork: !!work })
const ms = (id: string, name: string, about: string, work: boolean): CatalogEntry =>
  e(id, name, '', 'microsoft', about, 'none', {
    // Personal accounts sign in on "consumers": on the default "common", Microsoft turns down the first renewal and the session dies in about an hour.
    local: { command: MS365_COMMAND, args: work ? ['--org-mode'] : [], env: { ENABLED_TOOLS: `^(${(work ? MS_WORK : MS_PERSONAL).join('|')})$`, ...(work ? {} : { MS365_MCP_TENANT_ID: 'consumers' }) } },
    by: 'Softeria',
    note: () => msNote(work),
    readTools: ['login'],
    scope: 'person'
  })

export const CATALOG: CatalogEntry[] = [
  g('gmail', 'Gmail', 'gmailmcp', 'shared.connectorCatalog.about.gmail', ['gmail.modify']),
  g('google-calendar', 'Google Calendar', 'calendarmcp', 'shared.connectorCatalog.about.google-calendar', ['calendar.events', 'calendar.calendarlist.readonly', 'calendar.events.freebusy']),
  g('google-drive', 'Google Drive', 'drivemcp', 'shared.connectorCatalog.about.google-drive', DRIVE),
  g('google-docs', 'Google Docs', 'docsmcp', 'shared.connectorCatalog.about.google-docs', [...DRIVE, 'documents']),
  g('google-sheets', 'Google Sheets', 'sheetsmcp', 'shared.connectorCatalog.about.google-sheets', [...DRIVE, 'spreadsheets']),

  ms('outlook', 'Outlook.com', 'shared.connectorCatalog.about.outlook', false),
  ms('microsoft-365', 'Microsoft 365', 'shared.connectorCatalog.about.microsoft-365', true),

  e('linear', 'Linear', 'https://mcp.linear.app/mcp', 'dev', 'shared.connectorCatalog.about.linear'),
  e('sentry', 'Sentry', 'https://mcp.sentry.dev/mcp', 'dev', 'shared.connectorCatalog.about.sentry'),
  e('logbrew', 'LogBrew', 'https://logbrew.co/mcp', 'dev', 'shared.connectorCatalog.about.logbrew', 'oauth', { signsInFirst: true }),
  e('vercel', 'Vercel', 'https://mcp.vercel.com', 'dev', 'shared.connectorCatalog.about.vercel'),
  e('cloudflare', 'Cloudflare', 'https://mcp.cloudflare.com/mcp', 'dev', 'shared.connectorCatalog.about.cloudflare'),
  e('neon', 'Neon', 'https://mcp.neon.tech/mcp', 'dev', 'shared.connectorCatalog.about.neon'),
  e('supabase', 'Supabase', 'https://mcp.supabase.com/mcp', 'dev', 'shared.connectorCatalog.about.supabase'),
  e('prisma', 'Prisma', 'https://mcp.prisma.io/mcp', 'dev', 'shared.connectorCatalog.about.prisma'),
  e('netlify', 'Netlify', 'https://netlify-mcp.netlify.app/mcp', 'dev', 'shared.connectorCatalog.about.netlify'),
  e('railway', 'Railway', 'https://mcp.railway.com', 'dev', 'shared.connectorCatalog.about.railway'),
  e('jam', 'Jam', 'https://mcp.jam.dev/mcp', 'dev', 'shared.connectorCatalog.about.jam'),
  // A public database of known vulnerabilities, by package and by CVE: no account, no key. Its two tools
  // only read: execute runs one of its lookups (a CVE, a package, a lockfile checked), never a change.
  e('cve-now', 'cve.now', 'https://mcp.cve.now/mcp', 'dev', 'shared.connectorCatalog.about.cve-now', 'none', { readTools: ['search', 'execute'] }),
  e('github', 'GitHub', 'https://api.githubcopilot.com/mcp/', 'dev', 'shared.connectorCatalog.about.github', 'token', {
    fields: [
      tokenField(
        'github_pat_…',
        () => L('shared.connectorCatalog.personalAccessTokenFromGithub'),
        () => L('shared.connectorCatalog.personalAccessToken')
      )
    ]
  }),
  // GitLab's own server (free on every tier since 19.2): the sign-in registers Tucano by itself and asks only for
  // the `mcp` scope. On gitlab.com a group owner has to allow MCP access in the top-level group's settings.
  e('gitlab', 'GitLab', 'https://gitlab.com/api/v4/mcp', 'dev', 'shared.connectorCatalog.about.gitlab'),
  // 1Password Environments: the 1Password desktop app's MCP server, on the machine running the connector.
  // It only sees names, never secret values; writes and local .env mounts start off until someone turns them on.
  e('1password', '1Password Environments', '', 'dev', 'shared.connectorCatalog.about.1password', 'none', {
    local: { command: '1password-mcp', args: [] },
    note: () => L('shared.connectorCatalog.1passwordNeedsTheDesktopApp'),
    readTools: ['authenticate'],
    offTools: ['append_secrets', 'create_environment', 'rename_environment', 'create_local_env_file']
  }),
  e('azure-devops', 'Azure DevOps', '', 'dev', 'shared.connectorCatalog.about.azure-devops', 'none', {
    local: { command: 'npx', args: ['-y', '@azure-devops/mcp', '{organization}'] },
    fields: [
      {
        id: 'organization',
        label: () => L('shared.connectorCatalog.organization'),
        placeholder: 'contoso',
        hint: () => L('shared.connectorCatalog.nameInDevAzureComOrganization'),
        clean: (v) => {
          const t = v.trim().replace(/^https?:\/\//i, '')
          return (/^dev\.azure\.com\//i.test(t) ? t.split('/')[1]! : t.split(/[./]/)[0]!).trim()
        }
      }
    ]
  }),
  e('cloudwatch', 'AWS CloudWatch', '', 'dev', 'shared.connectorCatalog.about.cloudwatch', 'none', {
    local: { command: 'uvx', args: ['awslabs.cloudwatch-mcp-server@latest'], env: { AWS_PROFILE: '{profile}', AWS_REGION: '{region}' } },
    fields: [
      {
        id: 'profile',
        label: () => L('shared.connectorCatalog.awsProfile'),
        placeholder: 'default',
        hint: () => L('shared.connectorCatalog.profileInAwsConfigFromAws'),
        clean: plain
      },
      { id: 'region', label: () => L('shared.connectorCatalog.region'), placeholder: 'us-east-1', clean: (v) => v.trim().toLowerCase() }
    ]
  }),
  e('dynatrace', 'Dynatrace', 'https://{environment}.apps.dynatrace.com/platform-reserved/mcp-gateway/v0.1/servers/dynatrace-mcp/mcp', 'dev', 'shared.connectorCatalog.about.dynatrace', 'token', {
    fields: [
      { id: 'environment', label: () => L('shared.connectorCatalog.environment'), placeholder: 'abc12345', hint: () => L('shared.connectorCatalog.startOfItsAddressAbc12345'), clean: firstLabel },
      tokenField('dt0s16.…', () => L('shared.connectorCatalog.platformTokenWithTheScopes'), () => 'Platform token')
    ]
  }),

  e('slack', 'Slack', 'https://mcp.slack.com/mcp', 'work', 'shared.connectorCatalog.about.slack', 'oauth', { app: { provider: 'slack', scopes: SLACK_SCOPES } }),
  e('notion', 'Notion', 'https://mcp.notion.com/mcp', 'work', 'shared.connectorCatalog.about.notion'),
  e('atlassian', 'Jira e Confluence', 'https://mcp.atlassian.com/v2/mcp', 'work', 'shared.connectorCatalog.about.atlassian'),
  e('trello', 'Trello', 'https://mcp.trello.com/v1', 'work', 'shared.connectorCatalog.about.trello'),
  e('monday', 'monday.com', 'https://mcp.monday.com/mcp', 'work', 'shared.connectorCatalog.about.monday'),
  e('clickup', 'ClickUp', 'https://mcp.clickup.com/mcp', 'work', 'shared.connectorCatalog.about.clickup'),
  e('todoist', 'Todoist', 'https://ai.todoist.net/mcp', 'work', 'shared.connectorCatalog.about.todoist'),
  e('ticktick', 'TickTick', 'https://mcp.ticktick.com', 'work', 'shared.connectorCatalog.about.ticktick'),
  e('granola', 'Granola', 'https://mcp.granola.ai/mcp', 'work', 'shared.connectorCatalog.about.granola'),
  e('roam', 'Roam Virtual Office', 'https://api.ro.am/mcp', 'work', 'shared.connectorCatalog.about.roam', 'oauth', {
    note: () => L('shared.connectorCatalog.roamAdminMayNeedToApprove'),
    scope: 'person'
  }),

  e('posthog', 'PostHog', 'https://mcp.posthog.com/mcp', 'business', 'shared.connectorCatalog.about.posthog'),
  e('stripe', 'Stripe', 'https://mcp.stripe.com', 'business', 'shared.connectorCatalog.about.stripe'),
  e('revenuecat', 'RevenueCat', 'https://mcp.revenuecat.ai/mcp', 'business', 'shared.connectorCatalog.about.revenuecat'),
  e('paypal', 'PayPal', 'https://mcp.paypal.com/mcp', 'business', 'shared.connectorCatalog.about.paypal'),
  e('square', 'Square', 'https://mcp.squareup.com/mcp', 'business', 'shared.connectorCatalog.about.square'),
  e('intercom', 'Intercom', 'https://mcp.intercom.com/mcp', 'business', 'shared.connectorCatalog.about.intercom'),
  e('airtable', 'Airtable', 'https://mcp.airtable.com/mcp', 'business', 'shared.connectorCatalog.about.airtable'),
  e('snowflake', 'Snowflake', 'https://{account}.snowflakecomputing.com/api/v2/databases/{database}/schemas/{schema}/mcp-servers/{server}', 'business', 'shared.connectorCatalog.about.snowflake', 'token', {
    fields: [
      { id: 'account', label: () => L('shared.connectorCatalog.account'), placeholder: L('shared.connectorCatalog.myorgMyaccount'), hint: () => L('shared.connectorCatalog.startOfItsAddressMyorgMyaccount'), clean: firstLabel },
      { id: 'database', label: () => L('shared.connectorCatalog.database'), placeholder: 'ANALYTICS', clean: plain },
      { id: 'schema', label: () => 'Schema', placeholder: 'PUBLIC', clean: plain },
      { id: 'server', label: () => L('shared.connectorCatalog.mcpServer'), placeholder: 'AGENTS', hint: () => L('shared.connectorCatalog.nameGivenInCreateMcpServer'), clean: plain },
      tokenField('…', () => L('shared.connectorCatalog.programmaticAccessTokenOf'), () => 'Programmatic access token')
    ]
  }),
  e('metabase', 'Metabase', '{site}/api/metabase-mcp', 'business', 'shared.connectorCatalog.about.metabase', 'oauth', {
    fields: [
      {
        id: 'site',
        label: () => L('shared.connectorCatalog.yourMetabaseAddress'),
        placeholder: L('shared.connectorCatalog.httpsMetabaseYourcompanyCom'),
        hint: () => L('shared.connectorCatalog.withTheAiFeaturesOnInAdmin'),
        clean: site
      }
    ]
  }),
  e('zapier', 'Zapier', 'https://mcp.zapier.com/api/mcp/mcp', 'business', 'shared.connectorCatalog.about.zapier'),
  // Composio Connect: hundreds of apps through Composio's servers, which hold the sign-in to each account
  // and see every call. It offers a handful of tools that find and run the real actions, so each run
  // asks for approval (see policy.ts).
  e('composio', 'Composio', 'https://connect.composio.dev/mcp', 'business', 'shared.connectorCatalog.about.composio', 'oauth', {
    scope: 'person', // it holds each person's Google, their mail and files
    warning: () =>
      L('shared.connectorCatalog.throughComposioYourDataGoes')
  }),

  e('canva', 'Canva', 'https://mcp.canva.com/mcp', 'design', 'shared.connectorCatalog.about.canva'),
  e('webflow', 'Webflow', 'https://mcp.webflow.com/mcp', 'design', 'shared.connectorCatalog.about.webflow'),
  e('wix', 'Wix', 'https://mcp.wix.com/mcp', 'design', 'shared.connectorCatalog.about.wix'),

  e('context7', 'Context7', 'https://mcp.context7.com/mcp', 'research', 'shared.connectorCatalog.about.context7', 'none'),
  e('huggingface', 'Hugging Face', 'https://huggingface.co/mcp', 'research', 'shared.connectorCatalog.about.huggingface', 'none'),
  e('exa', 'Exa', 'https://mcp.exa.ai/mcp', 'research', 'shared.connectorCatalog.about.exa', 'none'),
  // A paid gateway to data endpoints (TikTok, YouTube, Reddit…): OAuth signs in to the person's Monid
  // workspace, whose prepaid wallet pays for the queries. The warning says so before connecting.
  e('monid', 'Monid', 'https://mcp.monid.ai/v1', 'research', 'shared.connectorCatalog.about.monid', 'oauth', {
    warning: () => L('shared.connectorCatalog.monidIsAPaidGatewayQueries')
  }),
  // The keyless address: /mcp serves the same tools but offers a sign-in first.
  e('keenable', 'Keenable', 'https://api.keenable.ai/mcp-public?keenable_title=tucano', 'research', 'shared.connectorCatalog.about.keenable', 'none'),

  e('coinbase', 'Coinbase', 'https://agents.coinbase.com/mcp', 'finance', 'shared.connectorCatalog.about.coinbase'),
  e('robinhood', 'Robinhood', 'https://agent.robinhood.com/mcp/trading', 'finance', 'shared.connectorCatalog.about.robinhood'),
  e('aave', 'Aave', 'https://mcp.aave.com/mcp', 'finance', 'shared.connectorCatalog.about.aave', 'none'),
  e('mofi', 'Mofi', 'https://omofi.com.br/api/mcp', 'finance', 'shared.connectorCatalog.about.mofi')
]

// What a catalog entry adds once its fields are filled in. Throws on one left empty.
export function catalogInput(entry: CatalogEntry, values: Record<string, string> = {}): ConnectorInput {
  const filled: Record<string, string> = {}
  for (const f of entry.fields ?? []) {
    const v = (f.clean ?? plain)(values[f.id] ?? '')
    if (!v || v === 'https://') throw new Error(L('shared.connectorCatalog.fillInLabel', { label: f.label() }))
    filled[f.id] = v
  }
  // In an address a value goes in as one piece: a "/" or "?" in it can't reach another path or server.
  const fill = (t: string, inUrl: boolean): string => t.replace(/\{(\w+)\}/g, (_, k: string) => (inUrl && k !== 'site' ? encodeURIComponent(filled[k] ?? '') : (filled[k] ?? '')))
  if (entry.local) {
    const env = Object.fromEntries(Object.entries(entry.local.env ?? {}).map(([k, v]) => [k, fill(v, false)]))
    return { name: entry.name, kind: 'stdio', command: entry.local.command, args: entry.local.args.map((a) => fill(a, false)), env }
  }
  return { name: entry.name, kind: 'remote', url: fill(entry.url, true), auth: entry.auth, ...(entry.auth === 'token' ? { token: filled['token'] } : {}) }
}

// The catalog entry a connector came from: by its address (with any {field} in it), or by the package
// its command runs.
export function entryOf(c: { kind: 'remote' | 'stdio'; url?: string; command?: string; args?: string[] }, entries: CatalogEntry[] = CATALOG): CatalogEntry | undefined {
  // The one that says the most: Microsoft 365 is Outlook.com's command plus --org-mode.
  if (c.kind === 'stdio')
    return entries
      .filter((e) => e.local && e.local.command === c.command && e.local.args.filter((a) => !a.includes('{')).every((a) => c.args?.includes(a)))
      .sort((a, b) => b.local!.args.length - a.local!.args.length)[0]
  return entries.find((e) => {
    if (e.local || !e.url) return false
    if (!e.url.includes('{')) return sameServer(c.url, e.url)
    const pattern = e.url
      .split(/\{\w+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^?#]+?')
    return new RegExp(`^${pattern}/?$`, 'i').test((c.url ?? '').trim())
  })
}

// Whose account a connector is when it is added: each person's for the services the catalog says so, once the
// Tucano has people (`team`); alone, always the team's, as before people.
export const defaultScope = (c: Parameters<typeof entryOf>[0], team: boolean): ConnectorScope => (team && entryOf(c)?.scope === 'person' ? 'person' : 'team')

// The same server, however its address was typed: case, a trailing slash.
export const sameServer = (a: string | undefined, b: string): boolean => {
  if (!a) return false
  const norm = (u: string): string => {
    try {
      const x = new URL(u.trim())
      return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}${x.search}`
    } catch {
      return u.trim().replace(/\/+$/, '').toLowerCase()
    }
  }
  return norm(a) === norm(b)
}

// "lin" finds Linear by name; "deploy" finds Vercel by what it does.
export function searchCatalog(query: string, entries: CatalogEntry[] = CATALOG): CatalogEntry[] {
  const words = query
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return entries
  const text = (c: CatalogEntry): string => `${c.name} ${c.about()} ${CATEGORIES().find((k) => k.id === c.category)?.name ?? ''}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  return entries.filter((c) => words.every((w) => text(c).includes(w)))
}

// A service by the name someone calls it ("gmail", "Google Agenda"'s English name, its id): an exact one first, else the
// only one whose name has every word of it. Undefined when none does, or when it could be several.
export function serviceNamed(name: string, entries: CatalogEntry[] = CATALOG): CatalogEntry | undefined {
  const plainName = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const asked = plainName(name)
  if (!asked) return undefined
  const exact = entries.find((e) => plainName(e.name) === asked || plainName(e.id) === asked)
  if (exact) return exact
  const close = entries.filter((e) => asked.split(' ').every((w) => plainName(e.name).split(' ').includes(w)))
  return close.length === 1 ? close[0] : undefined
}

// Whose app a connector signs in with, and what it asks for, by its address; undefined for any other server.
export const ownAppOf = (url: string | undefined): CatalogEntry['app'] => CATALOG.find((c) => c.app && sameServer(url, c.url))?.app
export const signsInFirst = (url: string | undefined): boolean => CATALOG.some((c) => c.signsInFirst && sameServer(url, c.url))

// What the person turns on in their Google Cloud project, in one page: each service's API and its MCP API.
export const GOOGLE_APIS = ['gmail', 'calendar-json', 'drive', 'docs', 'sheets'].flatMap((a) => [`${a}.googleapis.com`, `${a === 'calendar-json' ? 'calendar' : a}mcp.googleapis.com`])

// ---------- the catalog as data, for a screen that doesn't have this file (the iPhone app) ----------

export interface CatalogView {
  id: string
  name: string
  category: CatalogCategory
  about: string
  auth: CatalogEntry['auth']
  fields?: { id: string; label: string; placeholder: string; hint?: string; secret?: boolean }[]
  app?: AppProvider // signs in with the person's own app (ownAppGuide)
  warning?: string
  note?: string
  runs?: string // a server of the service's that runs on the Tucano's machine: its command
}

export function catalogView(entries: CatalogEntry[] = CATALOG): CatalogView[] {
  return entries.map((c) => ({
    id: c.id,
    name: c.name,
    category: c.category,
    about: c.about(),
    auth: c.auth,
    ...(c.fields?.length ? { fields: c.fields.map((f) => ({ id: f.id, label: f.label(), placeholder: f.placeholder, ...(f.hint ? { hint: f.hint() } : {}), ...(f.secret ? { secret: true } : {}) })) } : {}),
    ...(c.app ? { app: c.app.provider } : {}),
    ...(c.warning ? { warning: c.warning() } : {}),
    ...(c.note ? { note: c.note() } : {}),
    ...(c.local ? { runs: [c.local.command, ...c.local.args.filter((a) => !a.includes('{'))].join(' ') } : {})
  }))
}

// The person's own app, step by step (Google and Slack sign in only apps registered with them; see
// OwnAppSetup): what the desktop's window and the phone's sheet both say.
export interface OwnAppGuide {
  title: string
  lead: string
  steps: { text: string; link?: string; linkText?: string; copy?: string }[] // linkText opens link, then text follows; copy: what the step says to paste there
  idLabel: string
  idPlaceholder: string
  secretLabel: string
  secretPlaceholder: string
  notes: string[]
}

const cloud = (path: string): string => `https://console.cloud.google.com/${path}`

// Whether Google's sign-in can come back to this address: https on a public name, which only a client of the
// type Web application takes. A Desktop app client takes nothing but the computer's own (127.0.0.1), and no
// client takes an IP or a home network's name: there the person pastes where the page ended.
export function googleReturnsTo(redirectUrl: string): boolean {
  try {
    const { protocol, hostname } = new URL(redirectUrl)
    if (protocol !== 'https:' || hostname.startsWith('[') || /^[\d.]+$/.test(hostname)) return false
    return hostname.includes('.') && !/\.(local|localhost|localdomain|internal|intranet|lan|home|corp|test|arpa)$/i.test(hostname)
  } catch {
    return false
  }
}

export function ownAppGuide(provider: AppProvider, redirectUrl: string): OwnAppGuide {
  if (provider === 'slack')
    return {
      title: L('shared.connectorCatalog.yourSlackApp'),
      lead: L('shared.connectorCatalog.slackLetsOnlyDirectoryApps'),
      steps: [
        { link: slackAppLink(redirectUrl), linkText: L('shared.connectorCatalog.createTheAppInSlack'), text: L('shared.connectorCatalog.chooseYourWorkspaceClick') },
        { text: L('shared.connectorCatalog.underBasicInformationApp') }
      ],
      idLabel: 'Client ID',
      idPlaceholder: '1234567890.1234567890123',
      secretLabel: 'Client Secret',
      secretPlaceholder: '',
      notes: [L('shared.connectorCatalog.inACompanyWorkspaceAnAdmin')]
    }
  return {
    title: L('shared.connectorCatalog.yourGoogleApp'),
    lead: L('shared.connectorCatalog.googleOnlyLetsInAppsRegistered'),
    steps: [
      { link: cloud('projectcreate'), linkText: L('shared.connectorCatalog.createAProjectInGoogleCloud'), text: L('shared.connectorCatalog.namedAsYouLikeTucanoSay') },
      { link: cloud(`flows/enableapi?apiid=${GOOGLE_APIS.join(',')}`), linkText: L('shared.connectorCatalog.turnOnTheApis'), text: L('shared.connectorCatalog.withTheProjectChosenAtThe') },
      {
        link: 'https://developers.google.com/workspace/preview',
        linkText: L('shared.connectorCatalog.enrollTheProjectInTheDeveloper'),
        text: L('shared.connectorCatalog.googlesMcpServersAreStill')
      },
      {
        link: cloud('auth/overview'),
        linkText: L('shared.connectorCatalog.setUpTheSignInScreen'),
        text: L('shared.connectorCatalog.googleAuthPlatformGetStarted')
      },
      {
        link: cloud('auth/clients/create'),
        linkText: L('shared.connectorCatalog.createTheClient'),
        ...(googleReturnsTo(redirectUrl) ? { text: L('shared.connectorCatalog.underApplicationTypeWeb', { redirectUrl }), copy: redirectUrl } : { text: L('shared.connectorCatalog.underApplicationTypeDesktop') })
      },
      { text: L('shared.connectorCatalog.copyTheClientIdAndTheClient') }
    ],
    idLabel: L('shared.connectorCatalog.clientId'),
    idPlaceholder: '1234567890-abc….apps.googleusercontent.com',
    secretLabel: L('shared.connectorCatalog.clientSecret'),
    secretPlaceholder: 'GOCSPX-…',
    notes: [
      L('shared.connectorCatalog.whileTheAppIsInTestingGoogle'),
      L('shared.connectorCatalog.ratherNotSetThisUpComposio')
    ]
  }
}
