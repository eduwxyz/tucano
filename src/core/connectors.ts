// Connections to the MCP servers the user added. The app is the only MCP
// client of these servers: agents reach them through the gateway, never
// directly, so every call passes the grant and approval checks first.
import { randomBytes, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { auth, UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { STDIO_DEFAULT_MAX_BUFFER_SIZE } from '@modelcontextprotocol/sdk/shared/stdio.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { ErrorCode, McpError, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { L } from '../shared/lang'
import { causeText, friendly, netProblem, netText, type Friendly } from '../shared/errors'
import type { CoreEvent } from '../shared/rpc'
import { CATALOG, entryOf, googleReturnsTo, isBuiltin, ownAppOf, signsInFirst, type AppProvider, type CatalogEntry } from '../shared/connector-catalog'
import { checkDeviceCode, deviceCode, GitHubSignInEnded, installedSomewhere, needsRenewal, renewGitHub, type GitHubTokens } from './github-sign-in'
import { builtinLaunch, forgetBuiltin, handBuiltinTo, newCacheKey } from './builtin-servers'
import { ConnectorStarts, type Start } from './connector-start'
import {
  CONNECTOR_TIMEOUT_DEFAULT_S,
  CONNECTOR_TIMEOUT_MAX_S,
  CONNECTOR_TIMEOUT_MIN_S,
  type Connector,
  type ConnectorInput,
  type ConnectorPatch,
  type ConnectorScope,
  type ConnectorStatus,
  type ConnectorTool
} from '../shared/types'
import type { Db } from './db'
import { classify, legacyClassify } from './policy'
import { floorOf, saysHighRisk } from '../shared/classify'
import { NODE_FILE_MAX_BYTES, NODE_FILES, NODE_SHOWS, nodeOf } from '../shared/node-link'
import { unreadable, type Secrets } from './secrets'
import { OpError, resolveOp, resolveOpRefs } from './onepassword'
import { VAULT_REF } from '../shared/vault'

const CALL_TIMEOUT_MS = CONNECTOR_TIMEOUT_DEFAULT_S * 1000
// A server that doesn't answer the handshake shows an error instead of "conectando…" for a minute.
const CONNECT_TIMEOUT_MS = 20_000
const MAX_STDIO_FAILURES = 3
// A connection that dropped on its own (the server's process ended, the network went), or an attempt that
// failed for a passing reason, is tried again after these waits; then it waits for a call or the button.
const RECONNECT_DELAYS_MS = [2_000, 5_000, 15_000, 60_000, 300_000]
// A local server open for this long worked: if it ends, those waits start over. One that keeps ending sooner,
// with no call answered, goes on with them and stops, like one that never opens, instead of being started for ever.
const LASTED_MS = 5 * 60_000
// How long a renewal's answer is kept for another request that renews with the same refresh token.
const RENEWAL_KEEP_MS = 60_000
// One person's own process (a built-in server started for their account) is closed after this long unused:
// it starts again on their next call, instead of one process per person staying open for good.
const PERSONAL_IDLE_MS = 10 * 60_000

// A connector's own picture: an image inline, as a data URL, and no bigger than this (the renderer
// shrinks what the person picks to 96 px, which lands far below the cap; the cap is the guard for the
// pictures that go straight to the core, from a phone or a script). Small because the connector list
// goes out on every change and travels to the phone: a picture here is a mark, not a photograph.
const ICON_DATA_URL = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/
const ICON_MAX_CHARS = 32_000

// Only custom connectors (not from the store catalog, and not a lent computer node) have a custom call timeout.
const isCustomConnector = (c: Pick<Connector, 'kind' | 'url' | 'command' | 'args'>): boolean => !entryOf(c) && !nodeOf(c.url)

function validateTimeoutSeconds(value: number | null | undefined): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < CONNECTOR_TIMEOUT_MIN_S || value > CONNECTOR_TIMEOUT_MAX_S)
    throw new Error(
      L('core.connectors.timeoutMustBeAWholeNumber', { connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })
    )
  return value
}

// The authorization page sent the browser back without a code: why, and what to do.
export function notAuthorized(url: URL): string {
  const error = url.searchParams.get('error')
  if (error === 'access_denied') return L('core.connectors.youDeclinedAccessOnTheServices')
  const why = url.searchParams.get('error_description') ?? error ?? L('core.connectors.addressHasNoCode')
  return L('core.connectors.authorizationNotCompleted', { why })
}

// Why a server didn't open, in words that say what to do; the SDK's own text otherwise. The network's
// reason is under Node's "fetch failed", in the error's causes: a certificate, a proxy, the DNS. What the
// error said, causes and all, is the detail ("Ver detalhes").
export function connectProblem(e: unknown, url?: string): Friendly {
  const raw = (e instanceof Error ? e.message : String(e)).trim()
  let host: string | undefined
  try {
    host = url ? new URL(url).host : undefined
  } catch {
    host = undefined
  }
  const net = netProblem(e)
  if (net) return { text: netText(net, host), detail: net.detail }
  const detail = causeText(e) || raw
  const f = friendly(raw, { host })
  if (f.detail === raw) return { text: f.text, detail } // a case it knows: no Node.js, a refused login…
  if (/ENOENT/.test(raw)) return { text: L('core.connectors.connectorsCommandWasntFound'), detail }
  if (/connection closed/i.test(raw)) return { text: L('core.connectors.serverClosedRightAfterOpening'), detail }
  return detail === raw ? { text: raw } : { text: raw, detail }
}

export const connectError = (e: unknown, url?: string): string => connectProblem(e, url).text

// The text of a tool's result: its text blocks, the text of embedded resources, and the structured content
// when that's all there is (a server may put an error's reason only there).
export function contentText(r: Pick<CallToolResult, 'content' | 'structuredContent'>): string {
  const text = (r.content ?? [])
    .map((c) => (c.type === 'text' ? c.text : c.type === 'resource' && 'text' in c.resource ? c.resource.text : `[${c.type}]`))
    .join('\n')
  if (text.trim() || !r.structuredContent) return text
  return JSON.stringify(r.structuredContent)
}

// Why a tool returned an error: what it said, or that it said nothing (an empty failure would show a bare ✗).
export function errorReason(r: Pick<CallToolResult, 'content' | 'structuredContent'>): string {
  return contentText(r).trim() || L('core.connectors.serverReturnedAnErrorWith')
}

// Google's MCP servers are in Developer Preview: until the person's Cloud project is enrolled, every tool
// answers "Access to this tool requires that your Google Cloud project (…) is enrolled in the Google
// Workspace Developer Preview Program". Said plainly, so the agent sends the person to that step instead
// of trying again or sending them to the Tuca, who can't do it either.
export const GOOGLE_PREVIEW_URL = 'https://developers.google.com/workspace/preview'
export function googlePreviewHint(url: string | undefined, text: string): string | undefined {
  let host = ''
  try {
    host = new URL(url ?? '').hostname
  } catch {
    return undefined
  }
  if (!/(^|\.)googleapis\.com$/i.test(host) || !/Developer Preview Program/i.test(text)) return undefined
  return L('core.connectors.thisIsAGoogleSetupStepOnly', { googlePreviewUrl: GOOGLE_PREVIEW_URL })
}

// Google's other answers that a sign-in won't fix, or that only a new sign-in will, in words the agent can
// pass on. Its MCP servers answer a missing or bad token on each tool call (the handshake and the tool list
// need none), so these show up on a call, not when connecting.
export function googleHint(url: string | undefined, text: string): string | undefined {
  const preview = googlePreviewHint(url, text)
  if (preview) return preview
  let host = ''
  try {
    host = new URL(url ?? '').hostname
  } catch {
    return undefined
  }
  if (!/(^|\.)googleapis\.com$/i.test(host)) return undefined
  if (/SERVICE_DISABLED|accessNotConfigured|has not been used in project|API has not been used|is disabled\b/i.test(text)) {
    const api = /\b([a-z][a-z0-9-]*\.googleapis\.com)\b/i.exec(text.replace(/https?:\/\/\S+/g, ''))?.[1]
    const project = /project[ =:]+(\d{4,})/i.exec(text)?.[1]
    const link =
      /https:\/\/console\.(?:developers|cloud)\.google\.com\/[^\s"'\\)]+/.exec(text)?.[0] ??
      `https://console.cloud.google.com/apis/library/${api ?? ''}${project ? `?project=${project}` : ''}`
    const which = api ? ` (${api})` : ''
    return L('core.connectors.thisIsAGoogleSetupStepOnly2', { which, hasProject: !!project, project, link })
  }
  if (/insufficient.{0,30}scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(text)) return GOOGLE_SCOPE_HINT()
  if (/invalid authentication credentials|missing required authentication credential|invalid_token/i.test(text)) return GOOGLE_SIGN_IN_HINT()
  return undefined
}

const GOOGLE_SCOPE_HINT = (): string =>
  L('core.connectors.thisConnectorsGoogleSign')
const GOOGLE_SIGN_IN_HINT = (): string =>
  L('core.connectors.googleRefusedThisConnectors')

// A call the server turned away for the sign-in: none or one it refused to renew ('missing'), a token refused
// even right after renewing ('refused'), or one without the permissions the tool needs ('scope').
export type SignInRefusal = 'missing' | 'refused' | 'scope'
export function signInRefusal(e: unknown): SignInRefusal | undefined {
  if (e instanceof UnauthorizedError) return 'missing'
  if (e instanceof StreamableHTTPError && e.code === 403 && /upscoping|insufficient.{0,30}scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(e.message)) return 'scope'
  if (e instanceof StreamableHTTPError && e.code === 401) return 'refused'
  return undefined
}

// What the person reads on the connector (and in the step) when a call was turned away for the sign-in.
export function signInMessage(name: string, why: SignInRefusal, google: boolean): string {
  if (why === 'scope')
    return L('core.connectors.nameSignInIsMissingAPermission', { name })
  if (why === 'missing')
    return L('core.connectors.nameNeedsAuthorizationIn', { name })
  const base = L('core.connectors.serverRefusedTheNameSign', { name })
  return google
    ? `${base} ${L('core.connectors.ifGoogleBlocksTheSignInCheck')}`
    : base
}

// Why a tool call threw, in words: a timeout says how long it waited, an MCP error keeps the code and the
// data the server sent with it (the SDK's message leaves the data out).
export function callError(e: unknown, timeoutMs = CALL_TIMEOUT_MS): string {
  if (e instanceof McpError) {
    if (e.code === ErrorCode.RequestTimeout) {
      const s = Math.round(timeoutMs / 1000)
      return L('core.connectors.serverDidntAnswerInSSSoThe', { s })
    }
    const message = e.message.replace(/^(MCP error -?\d+:\s*)+/, '') // a server's own McpError arrives wrapped twice
    const data = e.data === undefined || e.data === null ? '' : typeof e.data === 'string' ? e.data : JSON.stringify(e.data)
    return `${message} (${L('core.connectors.code')} ${e.code})${data ? `: ${data}` : ''}`
  }
  // The network's reason, said plainly, with what Node said after it for whoever reads further.
  const net = netProblem(e)
  if (net && e instanceof Error && e.cause !== undefined) return `${netText(net)} (${net.detail})`
  const message = (e instanceof Error ? e.message : String(e)).trim()
  return message || L('core.connectors.callFailedWithNoMessage')
}

// The connection closed with this call under way: the server got it, and may have run it or not.
const cutShort = (e: unknown): boolean => e instanceof McpError && e.code === ErrorCode.ConnectionClosed && /connection closed/i.test(e.message)

export interface ConnectorDeps {
  db: Db
  secrets: Secrets
  emit: (e: CoreEvent) => void
  openUrl: (url: string) => void
  oauthCallbackUrl: () => string
  // Where the browser goes back to for a provider that takes only a loopback address (Canva's) when
  // oauthCallbackUrl isn't one (a server on its https address): there, the person pastes where the page ended.
  localCallbackUrl?: () => string
  readOp?: (ref: string) => Promise<string> // a 1Password reference's value (the op CLI; tests fake it)
  vaultValue?: (name: string) => Promise<string | undefined> // a team key of the Cofre, for a variable that says cofre:NAME
  callTimeoutMs?: number // how long a tool call may take; tests shorten it
  // Servers that come inside Tucano (core/builtin-servers.ts): where each keeps its state, and what runs
  // them (the app's own executable as Node on the desktop; node on a server).
  builtinRoot?: string
  runtime?: string
  // Where a sign-in with the person's own app comes back: Slack takes only the address registered in the
  // app, port and all, which the gateway's (new on each launch) can't be.
  fixedCallbackUrl?: () => string
  ownAppOf?: (url: string | undefined) => CatalogEntry['app'] // which servers sign in with the person's app; tests point it at their own
  signsInFirst?: (url: string | undefined) => boolean // which servers sign in before connecting (CatalogEntry.signsInFirst); tests too
  personalIdleMs?: number // how long a person's own process stays open unused; tests shorten it
  firstLookMs?: number // how long after a connector opens npx is asked about it (core/connector-start.ts); tests shorten it
  githubFetch?: typeof fetch // what reaches github.com for the sign-in by code and its renewals; tests fake it
}

interface Live {
  client?: Client
  transport?: Transport
  status: ConnectorStatus
  error?: string
  setupRequired?: boolean
  errorDetail?: string // what the error said, causes and all, under "Ver detalhes"
  failures: number
  connecting?: Promise<void>
  retry?: NodeJS.Timeout // the next try after a drop
  retries?: number // tries since it last worked
  since?: number // when the connection opened
  quiet?: boolean // trying again by itself after an error, which still shows
  passing?: boolean // the last attempt failed for a reason that may go away by itself (network, timeout)
  calls?: number // calls under way
  idle?: NodeJS.Timeout // a person's own process: when it closes if nothing uses it
}

// What happened to the renewals of one connection attempt.
interface Renewal {
  failed?: boolean // the token endpoint didn't answer, or answered with a server error: the sign-in may still be good
  offline?: boolean // the authorization server offers `offline_access`: a sign-in that renews itself has to ask for it
}

type Answer = { status: number; statusText: string; headers: [string, string][]; body: string }

// The OAuth error a token endpoint answered with (RFC 6749 §5.2), if it answered with one.
const oauthError = (a: Answer): string | undefined => {
  if (a.status < 400 || a.status >= 500 || a.status === 429) return undefined
  try {
    const error = (JSON.parse(a.body) as { error?: unknown }).error
    return typeof error === 'string' ? error : undefined
  } catch {
    return undefined
  }
}

// The saved sign-in couldn't be opened (the system's key): nothing was deleted, and it isn't the server's doing.
const unreadableMessage = (auth: Connector['auth']): string =>
  auth === 'oauth'
    ? L('core.connectors.iCouldntOpenThisConnectors')
    : L('core.connectors.iCouldntOpenThisConnectors2')

// The call never ran, so it can go again on a new connection: the server forgot this session (it expired
// while idle), or the client had no connection to send it on. Not "Connection closed": the SDK gives that to
// every call already sent when the connection drops, which the server may have run (a write would go twice).
export const staleSession = (e: unknown): boolean =>
  (e instanceof StreamableHTTPError && e.code === 404) || (e instanceof Error && /session not found|no valid session|invalid session id|^not connected$/i.test(e.message))

// An account's slot: the team's is the connector's id; a person's own, the connector's id and theirs. A
// connection, its sign-in page and its saved credentials (connector:<slot>:…) all go by it, so one person's
// never meets the team's or another's.
const PERSON = ':person:'
const slotOf = (id: string, personId?: string): string => (personId ? `${id}${PERSON}${personId}` : id)
const connectorOf = (slot: string): string => (slot.includes(PERSON) ? slot.slice(0, slot.indexOf(PERSON)) : slot)
const personOf = (slot: string): string | undefined => (slot.includes(PERSON) ? slot.slice(slot.indexOf(PERSON) + PERSON.length) : undefined)
// What is saved per account: a token (and, signed in to GitHub with Tucano's app, how it renews), a sign-in and
// the app it registered, a built-in server's key. The
// variables of a command (`env`) are the connector's, the same for every account.
const ACCOUNT_SECRETS = ['token', 'github', 'oauth_tokens', 'oauth_client', 'oauth_verifier', 'cache-key']

// A sign-in to GitHub by code under way: whose, GitHub's code for it, how often to ask, until when, and the access once allowed.
interface GitHubAttempt {
  person: string | undefined
  code: string
  interval: number
  until: number
  tokens?: GitHubTokens
}

const key = (slot: string, what: string): string => `connector:${slot}:${what}`
const appKey = (provider: AppProvider): string => `${provider}:app`
const PROVIDER = { google: 'Google', slack: 'Slack' } satisfies Record<AppProvider, string>

// The OAuth client the person made (in Google Cloud, in their Slack workspace): neither takes an app it hasn't met.
export interface OwnApp {
  clientId: string
  clientSecret: string
}

// The authorization page, asking only for the scopes the connector's tools need (Google's servers list
// the full ones too, which the SDK would ask for). Google's also asks for a refresh token: it gives one
// only offline, and only on consent, so a connector doesn't stop working an hour after signing in.
export function ownAuthorization(url: URL, app: NonNullable<CatalogEntry['app']>): URL {
  const u = new URL(url)
  u.searchParams.set('scope', app.scopes.join(' '))
  if (app.provider === 'google') {
    u.searchParams.set('access_type', 'offline')
    u.searchParams.set('prompt', 'consent')
  }
  return u
}

// What a client ID of each looks like: Google's end in .apps.googleusercontent.com, Slack's are two numbers.
const CLIENT_ID: Record<AppProvider, { re: RegExp; pt: string; en: string }> = {
  google: { re: /^[\w.-]+\.apps\.googleusercontent\.com$/, pt: 'ele termina em .apps.googleusercontent.com', en: 'it ends in .apps.googleusercontent.com' },
  slack: { re: /^\d+\.\d+$/, pt: 'são dois números com um ponto, como 1234567890.1234567890', en: 'it is two numbers with a dot, like 1234567890.1234567890' }
}

// The gateway's callback port changes on every launch, and RFC 8252 §7.3 has an
// authorization server treat a loopback redirect as port-agnostic. Comparing the
// redirect without the port keeps the registration — and the refresh token, which
// belongs to the client that got it — across restarts, instead of signing in again.
// Only an http loopback address loses its port; anything else must match whole.
// Whether an authorization page turns its redirect address away: an error page that names it ("Invalid redirect
// URI.") instead of the sign-in. Google sends the browser on to its error page instead, with the reason in base64
// (redirect_uri_mismatch, and others for a private IP or name). No answer, or any other, isn't a no.
export async function refusesRedirect(page: string): Promise<boolean> {
  try {
    const r = await fetch(page, { redirect: 'manual', signal: AbortSignal.timeout(8_000) })
    const why = r.status >= 300 && r.status < 400 ? new URL(r.headers.get('location') ?? '', page).searchParams.get('authError') : undefined
    if (why) return /redirect_uri|private IP/i.test(Buffer.from(why, 'base64').toString())
    if (r.status < 400 || r.status >= 500) return false
    return /redirect/i.test((await r.text()).slice(0, 4_000))
  } catch {
    return false
  }
}

export const sameLoopbackRedirect = (a: string, b: string): boolean => {
  const shape = (u: string): string => {
    try {
      const { protocol, hostname, pathname, search } = new URL(u)
      const loopback = protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]')
      return loopback ? `${protocol}//${hostname}${pathname}${search}` : u
    } catch {
      return u
    }
  }
  return shape(a) === shape(b)
}

// The Microsoft server's sign-in, said to the agent in so many words. Before anyone signs in, every call
// fails with "No accounts found. Please login first.", and an agent took that to mean the person had to
// sign in somewhere else; the login tool's answer reads like an error too ("device_code_required"). The
// sign-in is the agent's to start: login hands over a link and a code, which only the person can use.
export function microsoftHint(name: string, tool: string, r: CallToolResult): string | undefined {
  const text = (r.content ?? []).map((x) => (x.type === 'text' ? x.text : '')).join(' ')
  if (tool === 'login' && /device_code_required/.test(text))
    return L('core.connectors.thisIsNotAnErrorItIsName', { name })
  if (r.isError && /login first|no accounts found|no valid token|not (logged|signed) in/i.test(text))
    return L('core.connectors.noOneHasSignedInToAMicrosoft', { name })
  return undefined
}

// A server's address as it was typed; throws on an invalid one.
function remoteUrl(typed: string | undefined): URL {
  const url = new URL(typed?.trim() ?? '')
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new Error(L('core.connectors.useAnHttpsUrl'))
  return url
}

export class ConnectorManager {
  // A variable that says cofre:NAME takes the team key of that name from the Cofre (src/core/vault.ts), read
  // on each connection, so changing the key there changes it here too.
  private async fromVault(env: Record<string, string>): Promise<Record<string, string>> {
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(env)) {
      const name = v.trim().startsWith(VAULT_REF) ? v.trim().slice(VAULT_REF.length).trim() : undefined
      if (name === undefined) {
        out[k] = v
        continue
      }
      const value = await this.deps.vaultValue?.(name)
      if (value === undefined) throw new Error(L('core.connectors.kVariablePointsToVaultref', { k, vaultRef: VAULT_REF, name }))
      out[k] = value
    }
    return out
  }

  // By slot (slotOf): the team's account of a connector, or one person's own.
  private live = new Map<string, Live>()
  private githubAttempts = new Map<string, GitHubAttempt>()
  private githubRenewals = new Map<string, Promise<GitHubTokens>>()
  private accountListeners: ((connectorId: string, personId: string) => void)[] = []
  private addedListeners: ((connectorId: string) => void)[] = []
  private oauthStates = new Map<string, { slot: string; transport: StreamableHTTPClientTransport }>()
  private authUrls = new Map<string, string>() // a connector's last authorization page
  private loopbackOnly = new Set<string>() // connectors whose authorization page turned the server's own address away
  private doneStates = new Set<string>() // finished already (the callback got there first): not an expired one
  private closing = false // the app is quitting: nothing reconnects
  private answeredTooMuch = new WeakSet<Client>() // closed because an answer was over what the SDK takes from a local server
  // Renewals under way or just done, by token endpoint and refresh token. A server that rotates refresh tokens
  // takes each one once: two requests renewing together would get one new sign-in and
  // one refusal, and the refusal made the SDK delete the sign-in the other had just saved.
  private renewals = new Map<string, Promise<Answer>>()
  private refused = new Set<string>() // refresh tokens a server refused
  // Connectors whose saved sign-in a server turned away even renewed, or that lacks a permission a tool needs:
  // renewing it again gets the same answer, so the next Authorize goes to the browser. The value says why.
  private freshSignIn = new Map<string, string>()
  private starts: ConnectorStarts // how a local connector starts without npx

  constructor(private deps: ConnectorDeps) {
    this.starts = new ConnectorStarts(deps.secrets, deps.firstLookMs)
  }

  private builtinRoot(): string {
    return this.deps.builtinRoot ?? join(tmpdir(), 'tucano-connectors')
  }

  // The key a built-in server's sign-in is encrypted with: made once, kept in the vault with the connector's
  // other secrets (and removed with them).
  private async cacheKey(slot: string): Promise<string> {
    const saved = await this.deps.secrets.get(key(slot, 'cache-key'))
    if (saved) return saved
    const made = newCacheKey()
    await this.deps.secrets.set(key(slot, 'cache-key'), made)
    return made
  }

  list(): Connector[] {
    return this.deps.db.connectors().map((c) => this.withStatus(c))
  }

  get(id: string): Connector | undefined {
    const c = this.deps.db.connector(id)
    return c && this.withStatus(c)
  }

  private withStatus(c: Omit<Connector, 'status' | 'error' | 'errorDetail'>): Connector {
    const l = this.live.get(c.id)
    return {
      ...c, status: l?.status ?? 'disconnected', error: l?.error,
      ...(l?.error && l.errorDetail ? { errorDetail: l.errorDetail } : {}),
      ...(l?.setupRequired ? { setupRequired: true } : {})
    }
  }

  private setStatus(slot: string, status: ConnectorStatus, error?: string | (Friendly & { setupRequired?: boolean })): void {
    const l: Live = this.live.get(slot) ?? { status, failures: 0 }
    l.status = status
    l.quiet = false
    l.error = typeof error === 'string' ? error : error?.text
    l.errorDetail = typeof error === 'string' ? undefined : error?.detail
    l.setupRequired = typeof error === 'object' && error.setupRequired
    if (l.setupRequired) {
      // A manual reconnect may have overtaken a pending retry, or a retry may itself have found the denial.
      clearTimeout(l.retry)
      l.retry = undefined
      l.passing = false
    }
    this.live.set(slot, l)
    this.emitConnector(slot)
    const person = personOf(slot)
    if (status === 'connected' && person) for (const tell of this.accountListeners) tell(connectorOf(slot), person)
  }

  // Told each time a connector comes to exist here: what was waiting for one like it is given then
  // (the store's agents, src/core/store.ts giveAwaited).
  onAdded(listener: (connectorId: string) => void): void {
    this.addedListeners.push(listener)
  }

  // Told each time a person's own account on a connector connects (a first sign-in, a token pasted, one that
  // came back by itself): what waited on that account goes on then (Runner.accountConnected).
  onAccount(listener: (connectorId: string, personId: string) => void): void {
    this.accountListeners.push(listener)
  }

  // The connector as the team reads it. A change to one person's account goes out the same way: each
  // person's view of it (theirs alone) is filled in on the way to them (People.connectorFor).
  private emitConnector(slot: string): void {
    const c = this.get(connectorOf(slot))
    if (c) this.deps.emit({ type: 'connector', connector: c })
  }

  // Why a connector can't be each person's, or nothing when it can: a lent computer is its lender's, and a
  // command run here gets the same variables whoever asks. The server that comes inside Tucano keeps each
  // person's sign-in apart (core/builtin-servers.ts), so it can.
  private notPersonal(c: { kind: Connector['kind']; url?: string; command?: string }): string | undefined {
    if (nodeOf(c.url)) return L('core.connectors.lentComputerBelongsToWhoever')
    if (c.kind === 'stdio' && !isBuiltin(c.command))
      return L('core.connectors.connectorThatRunsACommand')
    return undefined
  }

  // `interactive`: someone just added it, so an OAuth sign-in opens the browser now instead of waiting for Authorize.
  // `scope` 'person': each person connects an account of their own to it, and there is no team account.
  // `github`: signed in to GitHub by code (addGitHub): kept with the token before connecting, so it renews from the start.
  async add(input: ConnectorInput, interactive = false, scope: ConnectorScope = 'team', github?: GitHubTokens): Promise<string> {
    const name = input.name.trim()
    if (!name) throw new Error(L('core.connectors.giveTheConnectorAName'))
    const refused = scope === 'person' ? this.notPersonal({ kind: input.kind, url: input.url, command: input.command?.trim() }) : undefined
    if (refused) throw new Error(refused)
    const timeoutSeconds = validateTimeoutSeconds(input.timeoutSeconds)
    const id = randomUUID()
    if (input.kind === 'remote') {
      const urlStr = remoteUrl(input.url).toString()
      if (timeoutSeconds !== undefined && !isCustomConnector({ kind: 'remote', url: urlStr }))
        throw new Error(L('core.connectors.onlyCustomConnectorsHave'))
      this.deps.db.saveConnector({ id, name, kind: 'remote', url: urlStr, auth: input.auth ?? 'none', scope, timeoutSeconds })
      if (input.auth === 'token' && input.token) await this.deps.secrets.set(key(id, 'token'), input.token.trim())
      if (input.auth === 'token' && github) await this.deps.secrets.setJson(key(id, 'github'), github)
    } else {
      const command = input.command?.trim()
      if (!command) throw new Error(L('core.connectors.enterTheCommand'))
      const args = input.args ?? []
      if (timeoutSeconds !== undefined && !isCustomConnector({ kind: 'stdio', command, args }))
        throw new Error(L('core.connectors.onlyCustomConnectorsHave'))
      const env = input.env ?? {}
      this.deps.db.saveConnector({ id, name, kind: 'stdio', command, args, envKeys: Object.keys(env), auth: 'none', scope, timeoutSeconds })
      if (Object.keys(env).length) await this.deps.secrets.setJson(key(id, 'env'), env)
    }
    this.emitConnector(id)
    for (const tell of this.addedListeners) tell(id)
    void this.connect(id, interactive)
    return id
  }

  // Signing in to GitHub by code, with Tucano's app (github-sign-in.ts): the code is shown, the person types it at
  // github.com/login/device, the window checks until it's allowed, then the access goes into a new GitHub
  // connector (addGitHub) or into one that exists (setGitHub). An attempt is the person's who started it: on a
  // server no one else can finish it and take the access.
  async githubSignInStart(person: string | undefined): Promise<{ attempt: string; userCode: string; verificationUri: string; expiresIn: number; interval: number }> {
    const now = Date.now()
    for (const [id, a] of this.githubAttempts) if (a.until < now) this.githubAttempts.delete(id)
    const code = await deviceCode(this.deps.githubFetch)
    const attempt = randomUUID()
    this.githubAttempts.set(attempt, { person, code: code.deviceCode, interval: code.interval, until: now + code.expiresIn * 1000 })
    return { attempt, userCode: code.userCode, verificationUri: code.verificationUri, expiresIn: code.expiresIn, interval: code.interval }
  }

  // Whether the code was allowed yet: done, or the seconds to wait before asking again.
  async githubSignInCheck(attempt: string, person: string | undefined): Promise<{ done: true } | { wait: number }> {
    const a = this.attemptOf(attempt, person)
    if (a.tokens) return { done: true }
    const r = await checkDeviceCode(a.code, a.interval, this.deps.githubFetch)
    if ('tokens' in r) {
      a.tokens = r.tokens
      return { done: true }
    }
    if ('wait' in r) {
      a.interval = r.wait
      return { wait: r.wait }
    }
    this.githubAttempts.delete(attempt)
    throw new Error(r.error === 'expired' ? L('core.connectors.codeExpiredStartAgain') : r.error === 'denied' ? L('core.connectors.accessWasRefusedOnGithub') : L('core.connectors.githubDidntAcceptItDetail', { detail: r.detail }))
  }

  // A new GitHub connector with the access of a finished attempt. `installed`: whether the app is on any
  // repository yet; without it the agents see none, and the window says where to install it.
  async addGitHub(attempt: string, person: string | undefined, scope: ConnectorScope): Promise<{ id: string; installed: boolean }> {
    const tokens = this.takeAttempt(attempt, person)
    const entry = CATALOG.find((e) => e.id === 'github')!
    const id = await this.add({ name: entry.name, kind: 'remote', url: entry.url, auth: 'token', token: tokens.access }, false, scope, tokens)
    return { id, installed: await installedSomewhere(tokens.access, this.deps.githubFetch).catch(() => true) }
  }

  // The access of a finished attempt for a GitHub connector that exists: the team's, or `personId`'s own.
  async setGitHub(id: string, attempt: string, caller: string | undefined, personId?: string): Promise<{ installed: boolean }> {
    const c = this.deps.db.connector(id)
    if (!c || c.kind !== 'remote' || c.auth !== 'token') throw new Error(L('core.connectors.thisConnectorDoesntUseAToken'))
    this.rightAccount(c, personId)
    const tokens = this.takeAttempt(attempt, caller)
    const slot = slotOf(id, personId)
    await this.deps.secrets.set(key(slot, 'token'), tokens.access)
    await this.deps.secrets.setJson(key(slot, 'github'), tokens)
    if (personId) this.deps.db.addConnectorAccount(id, personId)
    await this.live.get(slot)?.connecting
    await this.connect(id, false, personId)
    return { installed: await installedSomewhere(tokens.access, this.deps.githubFetch).catch(() => true) }
  }

  private attemptOf(attempt: string, person: string | undefined): GitHubAttempt {
    const a = this.githubAttempts.get(attempt)
    if (!a || a.person !== person || a.until < Date.now()) throw new Error(L('core.connectors.thatCodeIsntValidAnyMore'))
    return a
  }

  private takeAttempt(attempt: string, person: string | undefined): GitHubTokens {
    const a = this.attemptOf(attempt, person)
    if (!a.tokens) throw new Error(L('core.connectors.codeHasntBeenAcceptedOnGithub'))
    this.githubAttempts.delete(attempt)
    return a.tokens
  }

  // The fetch of a GitHub connector signed in by code: the access as it is now on every request, renewed first
  // when it is about to stop.
  private githubFetch(slot: string): typeof fetch {
    return async (input, init) => {
      const headers = new Headers(init?.headers)
      headers.set('Authorization', `Bearer ${await this.githubAccess(slot)}`)
      return fetch(input, { ...init, headers })
    }
  }

  // The access, renewed once for everyone asking at the same time: a refresh token works only once.
  private async githubAccess(slot: string): Promise<string> {
    const saved = await this.deps.secrets.getJson<GitHubTokens>(key(slot, 'github'))
    if (!saved) throw new Error(L('core.connectors.pasteTheToken'))
    if (!needsRenewal(saved)) return saved.access
    let renewing = this.githubRenewals.get(slot)
    if (!renewing) {
      renewing = renewGitHub(saved.refresh!, this.deps.githubFetch)
        .then(async (t) => {
          await this.deps.secrets.set(key(slot, 'token'), t.access)
          await this.deps.secrets.setJson(key(slot, 'github'), t)
          return t
        })
        .catch((e: unknown) => {
          throw e instanceof GitHubSignInEnded ? new Error(L('core.connectors.githubWontRenewThisSignIn')) : e
        })
        .finally(() => this.githubRenewals.delete(slot))
      this.githubRenewals.set(slot, renewing)
    }
    return (await renewing).access
  }

  // The person's app for a provider, and the address its sign-in comes back to (Slack's app registers it).
  async ownApp(provider: AppProvider): Promise<{ clientId?: string; redirectUrl: string }> {
    const app = await this.deps.secrets.getJson<OwnApp>(appKey(provider))
    return { ...(app ? { clientId: app.clientId } : {}), redirectUrl: this.redirectFor(provider) }
  }

  // Saves the person's app. Another one leaves its connectors signed in to the old one without a way
  // to renew: they sign in again, with this one.
  async setOwnApp(provider: AppProvider, input: OwnApp): Promise<void> {
    const clientId = input.clientId.trim()
    const clientSecret = input.clientSecret.trim()
    const shape = CLIENT_ID[provider]
    if (!shape.re.test(clientId)) throw new Error(L('core.connectors.thatDoesntLookLikeAProvider', { provider: PROVIDER[provider], pt: shape.pt, en: shape.en }))
    if (!clientSecret) throw new Error(L('core.connectors.pasteTheClientSecret'))
    const before = await this.deps.secrets.getJson<OwnApp>(appKey(provider))
    await this.deps.secrets.setJson(appKey(provider), { clientId, clientSecret })
    if (before && before.clientId === clientId) return
    for (const c of this.deps.db.connectors()) {
      if (c.kind !== 'remote' || this.appOf(c.url)?.provider !== provider) continue
      await this.deps.secrets.set(key(c.id, 'oauth_tokens'), undefined)
      void this.connect(c.id)
      // Each person's own sign-in was with the old app too.
      for (const person of this.deps.db.connectorAccounts(c.id)) {
        await this.deps.secrets.set(key(slotOf(c.id, person), 'oauth_tokens'), undefined)
        void this.connect(c.id, false, person)
      }
    }
  }

  private appOf(url: string | undefined): CatalogEntry['app'] {
    return (this.deps.ownAppOf ?? ownAppOf)(url)
  }

  private redirectFor(provider: AppProvider): string {
    return provider === 'slack' && this.deps.fixedCallbackUrl ? this.deps.fixedCallbackUrl() : this.deps.oauthCallbackUrl()
  }

  // The picture a connector wears instead of the store's mark (or the icon of its kind). Empty: back
  // to those. It is a data URL because it lives in the database: a backup, an export and a restore of
  // the computer carry it, and there is no folder of loose pictures to keep in step.
  async setIcon(id: string, icon: string): Promise<void> {
    const c = this.deps.db.connector(id)
    if (!c) throw new Error(L('core.connectors.thatConnectorNoLongerExists'))
    const value = icon.trim()
    if (value && !ICON_DATA_URL.test(value))
      throw new Error(L('core.connectors.thatIsNotAnImagePngJpegWebp'))
    if (value.length > ICON_MAX_CHARS)
      throw new Error(L('core.connectors.thatImageIsTooBigForAnIcon'))
    this.deps.db.setConnectorIcon(id, value || null)
    this.emitConnector(id)
  }

  // Custom per-call timeout in seconds (custom connectors only); null returns to CALL_TIMEOUT_MS (120 s).
  async setTimeout(id: string, timeoutSeconds: number | null): Promise<void> {
    const c = this.deps.db.connector(id)
    if (!c) throw new Error(L('core.connectors.thatConnectorNoLongerExists'))
    if (!isCustomConnector(c)) throw new Error(L('core.connectors.onlyCustomConnectorsHave'))
    const value = validateTimeoutSeconds(timeoutSeconds)
    this.deps.db.setConnectorTimeout(id, value ?? null)
    this.emitConnector(id)
  }

  // A connector added by hand, changed in place: what the agents may do with it and its tools' classes stay (they
  // hang on its id), and it connects again with what changed. One from the store, or a lent computer, has
  // nothing of its own to change here but its name.
  async update(id: string, patch: ConnectorPatch): Promise<void> {
    const c = this.deps.db.connector(id)
    if (!c) throw new Error(L('core.connectors.thatConnectorNoLongerExists'))
    const name = patch.name === undefined ? c.name : patch.name.trim()
    if (!name) throw new Error(L('core.connectors.giveTheConnectorAName'))
    const { name: _, ...setup } = patch
    if (Object.keys(setup).length && (nodeOf(c.url) || !isCustomConnector(c))) throw new Error(L('core.connectors.onlyCustomConnectorsCanChange'))
    const kept = { id, name, kind: c.kind, timeoutSeconds: c.timeoutSeconds }
    if (!Object.keys(setup).length) {
      this.deps.db.saveConnector({ ...c, ...kept })
      return this.emitConnector(id)
    }
    const { secrets } = this.deps
    // Checked before anything closes, so a mistake in the form leaves the connector as it was.
    let save: () => Promise<void>
    if (c.kind === 'remote') {
      const url = remoteUrl(patch.url ?? c.url)
      const auth = patch.auth ?? c.auth
      const token = patch.token?.trim()
      // Another address is someone else's server: what was saved to sign in to the old one is never sent there.
      const moved = url.origin !== new URL(c.url!).origin
      if (auth === 'token' && !token && (moved || c.auth !== 'token')) throw new Error(L('core.connectors.pasteTheToken'))
      save = async () => {
        if (moved || auth !== c.auth) {
          for (const person of this.deps.db.connectorAccounts(id)) await this.forget(id, person)
          for (const what of ACCOUNT_SECRETS) await secrets.set(key(id, what), undefined)
        }
        if (auth === 'token' && token) await secrets.set(key(id, 'token'), token)
        this.deps.db.saveConnector({ ...kept, url: url.toString(), auth })
      }
    } else {
      const command = (patch.command ?? c.command ?? '').trim()
      if (!command) throw new Error(L('core.connectors.enterTheCommand'))
      const saved = (await secrets.getJson<Record<string, string>>(key(id, 'env'))) ?? {}
      const env = patch.env ? Object.fromEntries(Object.entries(patch.env).flatMap(([k, v]) => (v !== null ? [[k, v]] : k in saved ? [[k, saved[k]!]] : []))) : saved
      save = async () => {
        await secrets.setJson(key(id, 'env'), Object.keys(env).length ? env : undefined)
        this.deps.db.saveConnector({ ...kept, command, args: patch.args ?? c.args ?? [], envKeys: Object.keys(env), auth: 'none' })
      }
    }
    for (const slot of this.slotsOf(id)) await this.drop(slot) // what runs on the old setup ends first
    await save()
    this.setStatus(id, 'disconnected')
    if (c.scope === 'person') for (const person of this.deps.db.connectorAccounts(id)) void this.connect(id, false, person)
    else void this.connect(id)
  }

  // Sets or replaces the token of a connector that signs in with one, and connects with it.
  // `personId`: that person's own token, on a connector that is each person's.
  async setToken(id: string, token: string, personId?: string): Promise<void> {
    const c = this.deps.db.connector(id)
    if (!c || c.kind !== 'remote' || c.auth !== 'token') throw new Error(L('core.connectors.thisConnectorDoesntUseAToken'))
    this.rightAccount(c, personId)
    const value = token.trim()
    if (!value) throw new Error(L('core.connectors.pasteTheToken'))
    const slot = slotOf(id, personId)
    await this.deps.secrets.set(key(slot, 'token'), value)
    await this.deps.secrets.set(key(slot, 'github'), undefined) // a pasted token replaces a sign-in by code
    if (personId) this.deps.db.addConnectorAccount(id, personId)
    await this.live.get(slot)?.connecting // an attempt under way read the old token: this one comes after it
    await this.connect(id, false, personId)
  }

  async remove(id: string): Promise<void> {
    for (const slot of this.slotsOf(id)) if (personOf(slot)) await this.drop(slot) // each person's own connection to it
    clearTimeout(this.live.get(id)?.retry)
    this.starts.drop(id)
    await this.disconnect(id)
    this.live.delete(id)
    if (isBuiltin(this.deps.db.connector(id)?.command)) forgetBuiltin(this.builtinRoot(), id) // its sign-in goes with it
    this.deps.db.removeConnector(id)
    this.deps.emit({ type: 'connector_removed', id })
  }

  // ---------- whose account ----------

  // Every slot of a connector there is a connection (or the trace of one) for: the team's and each person's.
  private slotsOf(id: string): string[] {
    return [...new Set([id, ...this.live.keys()])].filter((slot) => connectorOf(slot) === id)
  }

  // A slot's connection ends for good: nothing brings it back, and nothing is remembered of it.
  private async drop(slot: string): Promise<void> {
    await this.live.get(slot)?.connecting?.catch(() => {}) // an attempt under way ends first: it would come back to a slot that is gone
    const l = this.live.get(slot)
    clearTimeout(l?.retry)
    clearTimeout(l?.idle)
    this.starts.drop(slot)
    await this.disconnect(slot)
    this.live.delete(slot)
    this.authUrls.delete(slot)
    this.freshSignIn.delete(slot)
    for (const [state, pending] of this.oauthStates) if (pending.slot === slot) this.oauthStates.delete(state)
  }

  // The account asked for has to be the kind the connector has: the team's one, or a person's own.
  private rightAccount(c: Pick<Connector, 'name' | 'scope'>, personId: string | undefined): void {
    if (c.scope === 'person' && !personId)
      throw new Error(L('core.connectors.nameIsEachPersonsEveryone', { name: c.name }))
    if (c.scope !== 'person' && personId)
      throw new Error(L('core.connectors.nameIsOneAccountTheTeams', { name: c.name }))
  }

  // Whose its account is. Nothing saved is deleted either way: made the team's, the accounts people connected
  // stop being used and stay (their rows, their credentials); made each person's, the team's credentials do.
  async setScope(id: string, scope: ConnectorScope): Promise<void> {
    const c = this.deps.db.connector(id)
    if (!c) throw new Error(L('core.connectors.thatConnectorNoLongerExists'))
    if (scope !== 'team' && scope !== 'person') throw new Error(L('core.connectors.pickTheTeamsOrEachPersons'))
    const refused = scope === 'person' ? this.notPersonal(c) : undefined
    if (refused) throw new Error(refused)
    if (c.scope === scope) return
    this.deps.db.setConnectorScope(id, scope)
    // What was in use closes; what is in use now connects (a person's own process, when they next use it).
    for (const slot of this.slotsOf(id)) {
      await this.drop(slot)
      if (!personOf(slot)) this.setStatus(slot, 'disconnected')
    }
    if (scope === 'team') void this.connect(id)
    else if (c.kind === 'remote') for (const person of this.deps.db.connectorAccounts(id)) void this.connect(id, false, person)
    this.emitConnector(id)
  }

  // One person's own account on a connector that is each person's: how its connection is, or nothing when
  // they connected none.
  accountStatus(id: string, personId: string): { status: ConnectorStatus; error?: string } | undefined {
    if (!this.deps.db.hasConnectorAccount(id, personId)) return undefined
    const l = this.live.get(slotOf(id, personId))
    return { status: l?.status ?? 'disconnected', ...(l?.error ? { error: l.error } : {}) }
  }

  // A person connects their own account: the sign-in's page for one that signs in through the browser (on a
  // server, for their page to open), a new try for one that takes a token, and for one with no sign-in of its
  // own (the built-in server signs in through the agent, in their DM) just that it is theirs from now on.
  async connectAccount(id: string, personId: string): Promise<string | undefined> {
    const c = this.deps.db.connector(id)
    if (!c) throw new Error(L('core.connectors.thatConnectorNoLongerExists'))
    this.rightAccount(c, personId)
    if (c.auth === 'oauth') return this.authorize(id, personId)
    if (c.auth === 'token' && !(await this.deps.secrets.get(key(slotOf(id, personId), 'token')).catch(() => 'saved'))) throw new Error(L('core.connectors.pasteYourToken'))
    this.deps.db.addConnectorAccount(id, personId)
    await this.connect(id, false, personId)
    this.emitConnector(id)
    return undefined
  }

  // A person takes their own account off: its connection, its credentials and what its server kept go now.
  async disconnectAccount(id: string, personId: string): Promise<void> {
    await this.forget(id, personId)
    this.emitConnector(id)
  }

  private async forget(id: string, personId: string): Promise<void> {
    await this.drop(slotOf(id, personId))
    if (isBuiltin(this.deps.db.connector(id)?.command)) forgetBuiltin(this.builtinRoot(), id, personId)
    this.deps.db.removeConnectorAccount(id, personId)
  }

  // A person left or was removed: every account they connected goes with them, at once. Every connector is
  // swept, the team's too: one that was each person's before still holds what they saved then.
  async forgetPerson(personId: string): Promise<void> {
    for (const c of this.deps.db.connectors()) {
      await this.forget(c.id, personId)
      if (c.scope === 'person') this.emitConnector(c.id) // who connected changed, for the admins
    }
  }

  // The Tucano gets its second person, and this connector is one the catalog says is each person's: it becomes
  // that, and what it was signed in with becomes the owner's own account (the credentials renamed, a built-in
  // server's folder moved), so the mailbox of whoever was alone here doesn't silently turn into the team's.
  async handToOwner(id: string, ownerId: string): Promise<void> {
    const c = this.deps.db.connector(id)
    if (!c || c.scope === 'person' || this.notPersonal(c)) return
    const { db } = this.deps
    const mine = slotOf(id, ownerId)
    // As they are saved (encrypted): moved, never opened.
    const move = (): void =>
      db.tx(() => {
        for (const what of ACCOUNT_SECRETS) {
          const sealed = db.getSecret(key(id, what))
          if (sealed === undefined) continue
          db.setSecret(key(mine, what), sealed)
          db.setSecret(key(id, what), undefined)
        }
        db.addConnectorAccount(id, ownerId)
      })
    // At once, before anything is awaited: whoever asks next already finds it the owner's own, and nothing
    // new starts on the team's account.
    db.setConnectorScope(id, 'person')
    move()
    await this.drop(id)
    move() // what the connection saved while it closed (a sign-in it had just renewed) goes too
    if (isBuiltin(c.command)) handBuiltinTo(this.builtinRoot(), id, ownerId)
    this.setStatus(id, 'disconnected')
    if (c.kind === 'remote') await this.connect(id, false, ownerId)
    this.emitConnector(id)
  }

  updateTool(connectorId: string, name: string, patch: Partial<Pick<ConnectorTool, 'cls' | 'enabled' | 'highRisk'>>): void {
    this.deps.db.updateTool(connectorId, name, patch)
    this.emitConnector(connectorId)
  }

  // A person's own account on a remote server connects too, so they see how it is; their own process
  // (a built-in server) only starts when they use it.
  connectAll(): void {
    for (const c of this.deps.db.connectors()) {
      void this.connect(c.id)
      if (c.scope === 'person' && c.kind === 'remote') for (const person of this.deps.db.connectorAccounts(c.id)) void this.connect(c.id, false, person)
    }
  }

  // Settles when every connection attempt under way has finished, whether it worked or not;
  // undefined when none is, so whoever waits on it can go on at once.
  settled(): Promise<void> | undefined {
    const pending = [...this.live.values()].flatMap((l) => (l.connecting ? [l.connecting] : []))
    return pending.length ? Promise.allSettled(pending).then(() => {}) : undefined
  }

  async closeAll(): Promise<void> {
    this.closing = true
    this.starts.close()
    for (const l of this.live.values()) (clearTimeout(l.retry), clearTimeout(l.idle))
    await Promise.all([...this.live.keys()].map((slot) => this.disconnect(slot)))
  }

  private async disconnect(slot: string): Promise<void> {
    const l = this.live.get(slot)
    if (!l?.client) return
    const client = l.client
    l.client = undefined
    l.transport = undefined
    this.ended(l)
    await client.close().catch(() => {})
  }

  // A connection is over, by itself or by us.
  private ended(l: Live): void {
    if (l.since !== undefined && Date.now() - l.since >= LASTED_MS) l.retries = 0
    l.since = undefined
  }

  // Connects (or reconnects) and refreshes the tool list. `interactive` lets an
  // OAuth connector open the browser; background connects never do.
  // `personId`: that person's own account, on a connector that is each person's.
  connect(id: string, interactive = false, personId?: string): Promise<void> {
    return this.connectSlot(slotOf(id, personId), interactive)
  }

  // The button: a local connector starts with its own command, which looks for a newer version there and then.
  reconnect(id: string): Promise<void> {
    return this.connectSlot(id, false, 'fresh')
  }

  // `how`: 'fresh', the button, for the newest version of a local connector; 'byItself', a try after a drop or an
  // error, which no one asked for.
  private connectSlot(slot: string, interactive = false, how?: 'fresh' | 'byItself'): Promise<void> {
    const existing = this.live.get(slot)
    if (existing?.connecting) {
      if (existing.quiet && how !== 'byItself') this.setStatus(slot, 'connecting') // someone asks now: from here on it shows
      return existing.connecting
    }
    const p = this.doConnect(slot, interactive, how).finally(() => {
      const l = this.live.get(slot)
      if (l) l.connecting = undefined
    })
    const l = this.live.get(slot) ?? { status: 'connecting' as const, failures: 0 }
    l.connecting = p
    this.live.set(slot, l)
    return p
  }

  // `second`: another way to start a local connector, when the first didn't open.
  private async doConnect(slot: string, interactive: boolean, how?: 'fresh' | 'byItself', second?: Start): Promise<void> {
    const id = connectorOf(slot)
    const person = personOf(slot)
    const c = this.deps.db.connector(id)
    if (!c) return
    // A computer lent to this server calls in by itself (attachNode): there's nowhere to call it at.
    if (nodeOf(c.url)) {
      if (!this.live.get(slot)?.client) this.setStatus(slot, 'disconnected')
      return
    }
    // Only the kind of account the connector has connects: on one that is each person's there is no team
    // account, and on the team's no one's own (what was saved for either stays, unused).
    if ((c.scope === 'person') !== !!person) {
      await this.disconnect(slot)
      this.setStatus(slot, 'disconnected')
      return
    }
    await this.disconnect(slot)
    // After an error, a try by itself shows only how it ends: "connecting" would give the agents its tools back
    // for as long as the try takes, and each time their tools change their kept sessions start over.
    const was = this.live.get(slot)
    if (how === 'byItself' && was?.status === 'error') was.quiet = true
    else this.setStatus(slot, 'connecting')

    const client = new Client(
      { name: 'tucano', version: '0.1.0' },
      { listChanged: { tools: { autoRefresh: false, onChanged: () => void this.refreshTools(slot).catch(() => {}) } } } // the SDK would ask for the list too, and only drop it
    )
    let transport: Transport
    let local: { asked: Start; used: Start } | undefined
    const renewal: Renewal = {}
    const own = c.kind === 'remote' && c.auth === 'oauth' ? this.appOf(c.url) : undefined
    if (own && !(await this.deps.secrets.getJson<OwnApp>(appKey(own.provider)))) {
      const name = PROVIDER[own.provider]
      this.setStatus(slot, 'error', L('core.connectors.yourNameAppIsMissingInConnectors', { name, provider: own.provider }))
      return
    }
    try {
      if (c.kind === 'remote') {
        const headers: Record<string, string> = {}
        // Signed in to GitHub by code: each request takes the access as it is then, renewed before it stops.
        const github = c.auth === 'token' && (await this.deps.secrets.getJson<GitHubTokens>(key(slot, 'github')))
        if (c.auth === 'token' && !github) {
          const token = await this.deps.secrets.get(key(slot, 'token'))
          if (token) headers['Authorization'] = `Bearer ${await resolveOp(token, this.deps.readOp)}`
        }
        const provider = c.auth === 'oauth' ? this.oauthProvider(slot, () => http, interactive, own, renewal) : undefined
        const fetchFn = c.auth === 'oauth' ? this.renewingFetch(renewal) : github ? this.githubFetch(slot) : undefined
        const http: StreamableHTTPClientTransport = new StreamableHTTPClientTransport(new URL(c.url!), {
          requestInit: { headers },
          authProvider: provider,
          ...(fetchFn ? { fetch: fetchFn } : {})
        })
        transport = http
        // Google's servers open and list their tools for anyone, and ask for the sign-in only on a call: without
        // a saved one the connector would look connected while every call fails with "Unauthorized". So a
        // server that signs in with the person's app asks for the sign-in here, before connecting, and so does
        // one the store knows answers the same way (LogBrew's).
        const first = own || (this.deps.signsInFirst ?? signsInFirst)(c.url)
        if (first && provider && fetchFn && (await this.needsSignIn(slot, interactive))) {
          if (!interactive) {
            this.setStatus(slot, 'needs_auth', this.freshSignIn.get(slot) ?? L('core.connectors.needsAuthorization'))
            return
          }
          if ((await auth(provider, { serverUrl: new URL(c.url!), fetchFn })) === 'AUTHORIZED') {
            this.freshSignIn.delete(slot)
          } else {
            this.setStatus(slot, 'needs_auth', L('core.connectors.finishTheAuthorizationIn'))
            return
          }
        }
      } else {
        const env = await this.fromVault(await resolveOpRefs((await this.deps.secrets.getJson<Record<string, string>>(key(id, 'env'))) ?? {}, this.deps.readOp))
        if (isBuiltin(c.command)) {
          const run = builtinLaunch({ id, command: c.command!, args: c.args ?? [], ...(person ? { person } : {}) }, { root: this.builtinRoot(), runtime: this.deps.runtime ?? process.execPath, cacheKey: await this.cacheKey(slot), env: { ...getDefaultEnvironment(), ...env } })
          transport = new StdioClientTransport({ command: run.command, args: run.args, env: run.env, cwd: run.cwd, stderr: 'ignore' })
        } else {
          const asked = { command: c.command!, args: c.args ?? [], env: { ...getDefaultEnvironment(), ...env } }
          const used = second ?? (await this.starts.first(slot, asked, how === 'fresh'))
          if (this.closing) return // it may have been installing a newer version
          local = { asked, used }
          transport = new StdioClientTransport({ command: used.command, args: used.args, env: used.env, stderr: 'ignore' })
        }
      }
    } catch (e) {
      // A 1Password secret that wasn't read, or a saved one the system's key won't open: it needs you, so no retries.
      this.setStatus(slot, 'error', unreadable(e) ? unreadableMessage(c.auth) : e instanceof OpError ? e.message : connectProblem(e, c.url))
      return
    }

    try {
      await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS })
    } catch (e) {
      const other = local && !second && !this.closing ? await this.starts.other(slot, local.asked, local.used) : undefined
      if (other) {
        await client.close().catch(() => {})
        return this.doConnect(slot, interactive, how, other)
      }
      // A 401 without a sign-in flow comes back as the server's own body ("invalid_token" on
      // Linear's), so its status says it, not its text.
      const refused =
        e instanceof UnauthorizedError || (e instanceof StreamableHTTPError && e.code === 401) || (e instanceof Error && /unauthorized|401/i.test(e.message))
      if (unreadable(e)) {
        // Not the server: the saved sign-in is there, encrypted, and stays. No retries, no browser.
        await client.close().catch(() => {})
        this.setStatus(slot, c.auth === 'oauth' ? 'needs_auth' : 'error', unreadableMessage(c.auth))
      } else if (e instanceof StreamableHTTPError && e.code === 403 && /MCP server not enabled for any of your groups/i.test(e.message) && entryOf(c)?.id === 'gitlab') {
        await client.close().catch(() => {})
        this.setStatus(slot, 'error', { text: L('core.connectors.gitlabGroupAccess'), detail: causeText(e), setupRequired: true })
      } else if (refused && renewal.failed && !interactive) {
        // The sign-in is still good: the server that renews it didn't answer. It tries again by itself.
        await client.close().catch(() => {})
        this.setStatus(slot, 'error', L('core.connectors.iCouldntRenewTheSignInJust'))
        this.live.get(slot)!.passing = true
        this.reconnectLater(slot)
      } else if (refused && c.auth === 'token') {
        // With a token there is no browser to go to: the server refused it, or there is none yet.
        await client.close().catch(() => {})
        this.setStatus(slot, 'error', L('core.connectors.serverRefusedTheTokenSave'))
      } else if (refused && c.auth !== 'oauth') {
        // Added with no sign-in at all, and the server asks for one.
        await client.close().catch(() => {})
        this.setStatus(slot, 'error', L('core.connectors.serverAsksForAuthorization'))
      } else if (c.auth === 'oauth' && !interactive && (signInRefusal(e) === 'refused' || signInRefusal(e) === 'scope')) {
        // Turned away right after renewing, or short of a permission: renewing again gets the same answer, so
        // Authorize goes to the browser for a new sign-in.
        await client.close().catch(() => {})
        const message = signInMessage(c.name, signInRefusal(e)!, this.appOf(c.url)?.provider === 'google')
        this.freshSignIn.set(slot, message)
        this.setStatus(slot, 'needs_auth', message)
      } else if (refused) {
        this.setStatus(slot, 'needs_auth', interactive ? L('core.connectors.finishTheAuthorizationIn') : L('core.connectors.needsAuthorization'))
      } else if (e instanceof Error && /dynamic client registration/i.test(e.message)) {
        // GitHub's MCP server, for one: its OAuth only serves apps registered ahead of time, so a token is the way in.
        await client.close().catch(() => {})
        this.setStatus(
          slot,
          'error',
          L('core.connectors.thisServerDoesntLetAppsRegister')
        )
      } else if (e instanceof Error && /timed out/i.test(e.message)) {
        await client.close().catch(() => {})
        this.setStatus(slot, 'error', L('core.connectors.serverDidntAnswerInConnecttimeoutms', { connectTimeoutMs: CONNECT_TIMEOUT_MS / 1000 }))
        this.live.get(slot)!.passing = true
        this.reconnectLater(slot)
      } else {
        this.setStatus(slot, 'error', connectProblem(e, c.url))
        this.live.get(slot)!.passing = true
        this.reconnectLater(slot)
      }
      return
    }
    const l = this.live.get(slot)!
    l.client = client
    l.transport = transport
    l.failures = 0
    l.since = Date.now()
    if (c.kind === 'remote') l.retries = 0 // only a local server's connection ends by itself (LASTED_MS)
    l.passing = false
    client.onerror = (e) => {
      if (/exceeded maximum size/i.test(e.message)) this.answeredTooMuch.add(client)
    }
    // After the SDK's own, which fails the calls under way at once, instead of at their timeout. Closed by us
    // (disconnect clears the client first) it stays closed; closed on its own, it comes back.
    const sdk = transport.onclose
    transport.onclose = () => {
      sdk?.()
      if (this.live.get(slot)?.client === client) {
        l.client = undefined
        this.ended(l)
        if (!l.connecting) this.setStatus(slot, 'disconnected') // still listing its tools: that fails, and says so below
        this.reconnectLater(slot)
      }
    }
    try {
      await this.refreshTools(slot)
      this.setStatus(slot, 'connected')
      this.idleLater(slot)
      if (local) void this.starts.opened(slot, local.asked, local.used).catch(() => {})
    } catch (e) {
      this.setStatus(slot, 'error', cutShort(e) ? connectProblem(e, c.url) : e instanceof Error ? e.message : String(e))
    }
  }

  // One person's own process is closed after a while unused (PERSONAL_IDLE_MS), and starts again when they next
  // call it: a process per person per connector would otherwise stay open for good.
  private idleLater(slot: string): void {
    const l = this.live.get(slot)
    if (!l || !this.ownProcess(slot)) return
    clearTimeout(l.idle)
    l.idle = setTimeout(() => {
      l.idle = undefined
      if (this.live.get(slot) !== l || !l.client) return
      if (l.calls) return this.idleLater(slot)
      void this.disconnect(slot).then(() => this.live.get(slot) === l && !l.client && !l.connecting && this.setStatus(slot, 'disconnected'))
    }, this.deps.personalIdleMs ?? PERSONAL_IDLE_MS)
    l.idle.unref?.()
  }

  // A process started for one person's account alone (not a connection to a remote server, which costs nothing open).
  private ownProcess(slot: string): boolean {
    return !!personOf(slot) && this.deps.db.connector(connectorOf(slot))?.kind === 'stdio'
  }

  // A computer lent to this server called in (core/node-link.ts): its connector connects over that line, in
  // place of one it had, and goes back to disconnected when the computer hangs up (it calls again by itself).
  // One at a time per computer: two calls-in at once would each think the other's client was theirs.
  private attaching = new Map<string, Promise<void>>()
  attachNode(id: string, transport: Transport): Promise<void> {
    const p = (this.attaching.get(id) ?? Promise.resolve()).then(() => this.attachNow(id, transport))
    const kept = p.catch(() => {})
    this.attaching.set(id, kept)
    void kept.then(() => this.attaching.get(id) === kept && this.attaching.delete(id))
    return p
  }

  // Whether a lent computer is really on its line: one that lost power or changed network leaves a line that looks
  // open for minutes. A computer still connecting is waited for.
  async nodeAnswers(id: string, ms = 4_000): Promise<boolean> {
    await this.attaching.get(id)
    const client = this.live.get(id)?.client
    if (!client) return false
    return client.ping({ timeout: ms }).then(
      () => true,
      () => false
    )
  }

  private async attachNow(id: string, transport: Transport): Promise<void> {
    if (!nodeOf(this.deps.db.connector(id)?.url)) throw new Error('not a computer')
    await this.disconnect(id)
    this.setStatus(id, 'connecting')
    const client = new Client({ name: 'tucano', version: '0.1.0' }, { capabilities: { experimental: { [NODE_FILES]: { maxBytes: NODE_FILE_MAX_BYTES } } }, listChanged: { tools: { autoRefresh: false, onChanged: () => void this.refreshTools(id).catch(() => {}) } } })
    try {
      await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS })
    } catch (e) {
      await client.close().catch(() => {})
      this.setStatus(id, 'disconnected', e instanceof Error ? e.message : String(e))
      return
    }
    const l = this.live.get(id)!
    l.client = client
    l.transport = transport
    l.failures = 0
    // After the SDK's own (which fails the calls under way at once, instead of at their timeout).
    const sdk = transport.onclose
    transport.onclose = () => {
      sdk?.()
      if (this.live.get(id)?.client === client) {
        l.client = undefined
        l.transport = undefined
        this.setStatus(id, 'disconnected')
      }
    }
    try {
      await this.refreshTools(id)
      this.setStatus(id, 'connected')
    } catch (e) {
      this.setStatus(id, 'error', e instanceof Error ? e.message : String(e))
    }
  }

  // Connects again after a wait that grows with each try, while the connector exists and nothing else has
  // brought it back. A failure that won't pass by itself (a refused token, a sign-in to finish) stops it.
  private reconnectLater(slot: string): void {
    const l = this.live.get(slot)
    if (!l || l.retry || this.closing) return
    // One person's own process comes back when they next use it, never by itself.
    if (this.ownProcess(slot)) return
    const attempt = l.retries ?? 0
    if (attempt >= RECONNECT_DELAYS_MS.length) return
    l.retry = setTimeout(() => {
      l.retry = undefined
      if (this.closing || !this.deps.db.connector(connectorOf(slot)) || this.live.get(slot)?.client) return
      l.retries = attempt + 1
      void this.connectSlot(slot, false, 'byItself').then(() => {
        const now = this.live.get(slot)
        if (now && !now.client && (now.status === 'disconnected' || now.passing)) this.reconnectLater(slot)
      })
    }, RECONNECT_DELAYS_MS[attempt])
    l.retry.unref?.()
  }

  private async refreshTools(slot: string): Promise<void> {
    const client = this.live.get(slot)?.client
    if (!client) return
    const id = connectorOf(slot)
    const listed: Parameters<Db['syncTools']>[1] = []
    // A tool the catalog knows only reads (Microsoft's sign-in, which hands the person a code): a reader may call it too.
    const c = this.deps.db.connector(id)
    const entry = c && entryOf(c)
    const reads = new Set(entry?.readTools ?? [])
    const off = new Set(entry?.offTools ?? [])
    const had = nodeOf(c?.url) ? new Map(this.deps.db.tools(id).map((t) => [t.name, t.enabled])) : undefined
    let cursor: string | undefined
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined)
      for (const t of page.tools) {
        const known = reads.has(t.name) ? ('read' as const) : undefined
        listed.push({ name: t.name, description: t.description ?? '', inputSchema: t.inputSchema as Record<string, unknown>, cls: known ?? classify(t), legacyCls: known ?? legacyClassify(t), floor: floorOf(t), highRisk: saysHighRisk(t), ...(had?.get(NODE_SHOWS[t.name] ?? '') ? { on: true } : {}), ...(off.has(t.name) ? { off: true } : {}) })
      }
      cursor = page.nextCursor
    } while (cursor)
    // One person's account adds what it lists and takes nothing away: another's may list more.
    this.deps.db.syncTools(id, listed, !personOf(slot))
    this.emitConnector(id)
  }

  // Runs a tool on the real server, reconnecting on demand. Stdio servers that
  // keep failing are marked as having a problem. What it throws says why, in words.
  // A call that may take longer by design (a command on a node, up to 600 s) passes its own timeoutMs; never less than the usual.
  // `person`: the call runs on that person's own account (a connector that is each person's), never on another.
  async call(id: string, name: string, args: Record<string, unknown>, opts: { timeoutMs?: number; person?: string } = {}): Promise<CallToolResult> {
    const known = this.deps.db.connector(id)
    const baseTimeout = known?.timeoutSeconds !== undefined ? known.timeoutSeconds * 1000 : (this.deps.callTimeoutMs ?? CALL_TIMEOUT_MS)
    const timeout = Math.max(baseTimeout, opts.timeoutMs ?? 0)
    if (known) this.rightAccount(known, opts.person)
    if (known && opts.person && !this.deps.db.hasConnectorAccount(id, opts.person))
      throw new Error(L('core.connectors.thatPersonHasntConnected', { name: known.name }))
    const slot = slotOf(id, opts.person)
    let l = this.live.get(slot)
    if (!l?.client) {
      await this.connectSlot(slot)
      l = this.live.get(slot)
    }
    if (!l?.client) throw new Error(L('core.connectors.connectorNameIsntConnected', { name: this.deps.db.connector(id)?.name ?? id }) + (l?.error ? `: ${l.error}.` : '.'))
    l.calls = (l.calls ?? 0) + 1
    let client = l.client
    try {
      const r = (await client.callTool({ name, arguments: args }, undefined, { timeout })) as CallToolResult
      l.failures = 0
      l.retries = 0
      return this.explained(id, r, name)
    } catch (e) {
      let failure = e
      if (staleSession(e)) {
        await this.connectSlot(slot)
        const again = this.live.get(slot)?.client
        if (again) {
          client = again
          try {
            return this.explained(id, (await again.callTool({ name, arguments: args }, undefined, { timeout })) as CallToolResult, name)
          } catch (e2) {
            failure = e2
          }
        } else {
          const why = this.live.get(slot)?.error
          throw new Error(L('core.connectors.sessionWithTheServerExpired') + (why ? `: ${why}` : '.'), { cause: e })
        }
      }
      const c = this.deps.db.connector(id)
      // A connection that closed says so itself, once, however many calls it had under way.
      const cut = cutShort(failure)
      if (c?.kind === 'stdio' && !cut && ++l.failures >= MAX_STDIO_FAILURES) this.setStatus(slot, 'error', L('core.connectors.failedFailuresTimesInARow', { failures: l.failures }))
      const refusal = c?.auth === 'oauth' ? signInRefusal(failure) : undefined
      if (c && refusal) throw new Error(await this.turnedAway(slot, c, refusal), { cause: failure })
      const why = cut && c && !nodeOf(c.url) ? this.whyCut(c, name, client) : callError(failure, timeout)
      const hint = googleHint(c?.url, why)
      throw new Error(hint ? `${hint} ${why}` : why, { cause: failure })
    } finally {
      l.calls = Math.max(0, (l.calls ?? 1) - 1)
      this.idleLater(slot)
    }
  }

  // A call whose connection closed before the answer: that it did, and, for a tool that changes something, that the
  // change may be done already. The agent decides what to do with that; the app never sends it again (staleSession).
  private whyCut(c: Pick<Connector, 'id' | 'name'>, tool: string, client: Client): string {
    const changes = this.deps.db.tools(c.id).find((t) => t.name === tool)?.cls !== 'read'
    return this.answeredTooMuch.has(client)
      ? L('core.connectors.answerWasTooLarge', { name: c.name, mb: STDIO_DEFAULT_MAX_BUFFER_SIZE / 1024 / 1024, changes })
      : L('core.connectors.stoppedBeforeAnswering', { name: c.name, changes })
  }

  // A call turned away for the sign-in: the connector asks for it (Authorize shows up), and the step says what
  // to do. A renewal that failed for a passing reason (no network) keeps the sign-in: the next call renews it.
  private async turnedAway(slot: string, c: Omit<Connector, 'status' | 'error'>, why: SignInRefusal): Promise<string> {
    const google = this.appOf(c.url)?.provider === 'google'
    if (why === 'missing' && !this.freshSignIn.has(slot) && (await this.renewable(slot)))
      return L('core.connectors.iCouldntRenewTheNameSign', { name: c.name })
    const message = signInMessage(c.name, why, google)
    if (why !== 'missing') this.freshSignIn.set(slot, message)
    clearTimeout(this.live.get(slot)?.retry)
    await this.disconnect(slot)
    this.setStatus(slot, 'needs_auth', message)
    const hint = google ? (why === 'scope' ? GOOGLE_SCOPE_HINT() : why === 'refused' ? GOOGLE_SIGN_IN_HINT() : undefined) : undefined
    return hint ? `${hint} ${message}` : message
  }

  // Whether a connector that signs in with the person's app has to sign in (in the browser) before connecting:
  // no sign-in saved, or one the server turned away. A saved one the system's key won't open is left to the
  // connection, which says so (and, from Authorize, signs in again in its place).
  private async needsSignIn(slot: string, interactive: boolean): Promise<boolean> {
    if (this.freshSignIn.has(slot)) return true
    try {
      return !(await this.deps.secrets.getJson<OAuthTokens>(key(slot, 'oauth_tokens')))
    } catch (e) {
      return interactive && !!unreadable(e)
    }
  }

  // A failed result with a known cause gets that cause first, in words the agent can pass on.
  private explained(id: string, r: CallToolResult, tool: string): CallToolResult {
    const c = this.deps.db.connector(id)
    const hint = isBuiltin(c?.command) ? microsoftHint(c!.name, tool, r) : r.isError ? googleHint(c?.url, errorReason(r)) : undefined
    return hint ? { ...r, content: [{ type: 'text', text: hint }, ...(r.content ?? [])] } : r
  }

  // ---------- OAuth ----------

  // The authorization page's address comes back too: on a server there's no
  // browser to open it in, so the page the person is using opens it.
  // A sign-in that can still be renewed (the server was away, the attempt hit a passing error) comes back
  // without the browser: signing in again would register another app and throw the saved one away.
  // `personId`: the sign-in of that person's own account, on a connector that is each person's.
  async authorize(id: string, personId?: string): Promise<string | undefined> {
    const known = this.deps.db.connector(id)
    if (known) this.rightAccount(known, personId)
    const slot = slotOf(id, personId)
    // Theirs from the moment it is connected: one that came back by itself (a sign-in still good) counts.
    const mine = (): undefined => {
      if (personId && !this.deps.db.hasConnectorAccount(id, personId)) (this.deps.db.addConnectorAccount(id, personId), this.emitConnector(id))
      return undefined
    }
    this.authUrls.delete(slot)
    if (this.live.get(slot)?.client) return mine()
    if (await this.renewable(slot)) {
      await this.connectSlot(slot).catch(() => {})
      if (this.live.get(slot)?.client) return mine()
    }
    // The person's own client may have changed since (another type, the address added): the server's own is asked again.
    const google = !!known && this.appOf(known.url)?.provider === 'google'
    if (google) this.loopbackOnly.delete(slot)
    await this.connectSlot(slot, true).catch(() => {})
    // A provider that takes only a loopback address back (Canva's, a Google client of the type Desktop app) answers
    // the server's own with an error page: the sign-in starts again with the loopback one, and the person pastes
    // where the page ended.
    const page = this.authUrls.get(slot)
    const local = this.deps.localCallbackUrl?.()
    if (page && local && !this.loopbackOnly.has(slot) && new URL(page).searchParams.get('redirect_uri') !== local && (await refusesRedirect(page))) {
      this.dropSignIn(slot, page)
      this.loopbackOnly.add(slot)
      await this.connectSlot(slot, true).catch(() => {})
      // A client that takes neither: a Web application without this Tucano's address. Its page would only be
      // Google's error, so the person hears what to add instead.
      const again = google ? this.authUrls.get(slot) : undefined
      if (again && (await refusesRedirect(again))) {
        this.dropSignIn(slot, again)
        const url = this.deps.oauthCallbackUrl()
        const message = L('core.connectors.googleDoesntKnowThisAddress', { web: googleReturnsTo(url), url })
        this.setStatus(slot, 'needs_auth', message)
        throw new Error(message)
      }
    }
    if (!this.authUrls.has(slot) && this.live.get(slot)?.client) return mine() // a server that asked for no sign-in after all
    return this.authUrls.get(slot)
  }

  // An authorization page nobody will open: what was started with it ends there.
  private dropSignIn(slot: string, page: string): void {
    this.oauthStates.delete(new URL(page).searchParams.get('state') ?? '')
    this.authUrls.delete(slot)
  }

  private async renewable(slot: string): Promise<boolean> {
    if (this.freshSignIn.has(slot)) return false
    const tokens = await this.deps.secrets.getJson<OAuthTokens>(key(slot, 'oauth_tokens')).catch(() => undefined)
    return !!tokens?.refresh_token && !this.refused.has(tokens.refresh_token)
  }

  // The fetch an OAuth connection uses. A renewal (grant_type=refresh_token) goes to the server once per refresh
  // token: a request that renews with the same one meanwhile gets the same answer. It also notes a renewal the
  // server refused, and one that failed without saying the sign-in is bad (no answer, a server error).
  private renewingFetch(renewal: Renewal): typeof fetch {
    return async (input, init) => {
      const address = input instanceof Request ? input.url : String(input)
      // What the authorization server offers: read on its way to the SDK, which picks the scopes from the
      // MCP server's own list and never looks here.
      if (/\/\.well-known\/(oauth-authorization-server|openid-configuration)/.test(address)) {
        const r = await fetch(input, init)
        const meta = (await r.clone().json().catch(() => undefined)) as { scopes_supported?: unknown } | undefined
        if (Array.isArray(meta?.scopes_supported) && meta.scopes_supported.includes('offline_access')) renewal.offline = true
        return r
      }
      // Registering the app: the same scopes the sign-in will ask for.
      if (renewal.offline && init?.method === 'POST' && typeof init.body === 'string') {
        try {
          const b = JSON.parse(init.body) as { redirect_uris?: unknown; scope?: unknown }
          const scopes = typeof b.scope === 'string' ? b.scope.split(' ').filter(Boolean) : []
          if (Array.isArray(b.redirect_uris) && !scopes.includes('offline_access')) init = { ...init, body: JSON.stringify({ ...b, scope: [...scopes, 'offline_access'].join(' ') }) }
        } catch {
          // not a registration: it goes as it is
        }
      }
      const form = init?.body instanceof URLSearchParams ? init.body : undefined
      const refreshToken = form?.get('grant_type') === 'refresh_token' ? form.get('refresh_token') : null
      if (!refreshToken) return fetch(input, init)
      const k = `${input instanceof Request ? input.url : String(input)} ${refreshToken}`
      let answer = this.renewals.get(k)
      if (!answer) {
        answer = fetch(input, init).then(async (r) => ({ status: r.status, statusText: r.statusText, headers: [...r.headers], body: await r.text() }))
        this.renewals.set(k, answer)
        // A new sign-in or a refusal holds for whoever asks next; a failure is tried again.
        answer.then(
          (a) => (a.status < 300 || oauthError(a) !== undefined ? setTimeout(() => this.renewals.delete(k), RENEWAL_KEEP_MS).unref?.() : this.renewals.delete(k)),
          () => this.renewals.delete(k)
        )
      }
      let a: Answer
      try {
        a = await answer
      } catch (e) {
        renewal.failed = true
        throw e
      }
      if (a.status >= 300) {
        const error = oauthError(a)
        if (error === 'invalid_grant') this.refused.add(refreshToken)
        // No word on the sign-in itself: a proxy's page, a server error, too many requests.
        else if (error === undefined || error === 'server_error' || error === 'temporarily_unavailable') renewal.failed = true
      }
      return new Response(a.body, { status: a.status, statusText: a.statusText, headers: a.headers })
    }
  }

  // On a server the authorization page sends the person's browser to the
  // callback on the server's own loopback, which it can't reach; the address
  // it was sent to carries the code, and the person pastes it here.
  async finishOAuthFromUrl(pasted: string, by?: { person: string; admin: boolean }): Promise<boolean> {
    let url: URL
    try {
      url = new URL(pasted.trim())
    } catch {
      throw new Error(L('core.connectors.thatDoesntLookLikeAnAddress'))
    }
    const code = url.searchParams.get('code')
    if (!code) throw new Error(notAuthorized(url))
    return this.finishOAuth(url.searchParams.get('state') ?? '', code, by)
  }

  // Called by the local HTTP server when the browser comes back from the authorization page.
  // `by`: who is finishing it, when a person hands the address over themselves (a server's page). A person's own
  // sign-in is finished by that person alone, whoever else got hold of its address, an admin too; the team's, by
  // an admin. The browser coming back by itself names no one: the state it carries is what was started.
  async finishOAuth(state: string, code: string, by?: { person: string; admin: boolean }): Promise<boolean> {
    const pending = this.oauthStates.get(state)
    if (!pending) return this.doneStates.has(state)
    const person = personOf(pending.slot)
    if (by && (person ? person !== by.person : !by.admin))
      throw new Error(L('core.connectors.thatAuthorizationWasStarted'))
    this.oauthStates.delete(state)
    this.doneStates.add(state)
    await pending.transport.finishAuth(code)
    this.freshSignIn.delete(pending.slot)
    if (person) this.deps.db.addConnectorAccount(connectorOf(pending.slot), person)
    await this.connectSlot(pending.slot)
    return true
  }

  // `own`: a server that signs in with the person's own app (Google's, Slack's) instead of registering one.
  private oauthProvider(slot: string, transport: () => StreamableHTTPClientTransport, interactive: boolean, own?: CatalogEntry['app'], renewal?: Renewal): OAuthClientProvider {
    const { secrets } = this.deps
    const local = this.deps.localCallbackUrl?.()
    const redirectUrl = local && this.loopbackOnly.has(slot) && own?.provider !== 'slack' ? local : own ? this.redirectFor(own.provider) : this.deps.oauthCallbackUrl()
    // Signing in again (someone clicked Authorize) goes on past a saved value the system's key won't open:
    // the new sign-in takes its place. In the background it stops the attempt, and the value stays.
    const read = async <T>(k: string): Promise<T | undefined> => {
      try {
        return await secrets.getJson<T>(k)
      } catch (e) {
        if (interactive && unreadable(e)) return undefined
        throw e
      }
    }
    let state = ''
    return {
      get redirectUrl() {
        return redirectUrl
      },
      get clientMetadata(): OAuthClientMetadata {
        return {
          client_name: 'Tucano',
          redirect_uris: [redirectUrl],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none'
        }
      },
      state: () => {
        state = randomBytes(16).toString('hex')
        return state
      },
      // The callback port changes between launches; the registration is still good,
      // so the refresh token that goes with it survives the restart (a refresh sends no
      // redirect). Signing in again, it must be the exact address: a server that
      // doesn't take any port on loopback would turn the new one away, so it registers again.
      clientInformation: async () => {
        if (own) {
          const app = await secrets.getJson<OwnApp>(appKey(own.provider))
          return app && { client_id: app.clientId, client_secret: app.clientSecret }
        }
        const info = await read<OAuthClientInformationMixed & { redirect_uris?: string[] }>(key(slot, 'oauth_client'))
        // A renewal sends no address: the app registered with the loopback one (above) renews after a restart too.
        const fits = (u: string): boolean => (interactive ? u === redirectUrl : sameLoopbackRedirect(u, redirectUrl) || (!!local && sameLoopbackRedirect(u, local)))
        return info && (!info.redirect_uris || info.redirect_uris.some(fits)) ? info : undefined
      },
      saveClientInformation: (info) => (own ? undefined : secrets.setJson(key(slot, 'oauth_client'), { ...info, redirect_uris: [redirectUrl] })),
      // A sign-in the server turned away even renewed isn't offered when signing in again: the SDK would renew it
      // once more instead of going to the browser.
      tokens: () => (interactive && this.freshSignIn.has(slot) ? Promise.resolve(undefined) : read<OAuthTokens>(key(slot, 'oauth_tokens'))),
      saveTokens: (t) => secrets.setJson(key(slot, 'oauth_tokens'), t),
      saveCodeVerifier: (v) => secrets.set(key(slot, 'oauth_verifier'), v),
      codeVerifier: async () => (await secrets.get(key(slot, 'oauth_verifier'))) ?? '',
      redirectToAuthorization: (page) => {
        if (!interactive) return // never pop a browser on a background reconnect
        // A server that lists only its own scopes (Vercel's: "openid") gets a sign-in with no refresh token,
        // which lasts as long as the access token: a day. Where the authorization server offers to stay
        // signed in, the request asks for it.
        if (!own && renewal?.offline) {
          const scopes = (page.searchParams.get('scope') ?? '').split(' ').filter(Boolean)
          if (!scopes.includes('offline_access')) page.searchParams.set('scope', [...scopes, 'offline_access'].join(' '))
          if (!page.searchParams.has('prompt')) page.searchParams.set('prompt', 'consent')
        }
        const url = own ? ownAuthorization(page, own) : page
        this.oauthStates.set(state || url.searchParams.get('state') || '', { slot, transport: transport() })
        this.authUrls.set(slot, url.toString())
        this.deps.openUrl(url.toString())
      },
      invalidateCredentials: async (scope) => {
        if ((scope === 'all' || scope === 'client') && !own) await secrets.set(key(slot, 'oauth_client'), undefined) // the app is the person's
        // Only a sign-in the server refused: one saved meanwhile (by a renewal that got there first) stays.
        if (scope === 'all' || scope === 'tokens') {
          const saved = await read<OAuthTokens>(key(slot, 'oauth_tokens')).catch((e: unknown) => (unreadable(e) ? 'unreadable' : undefined))
          if (saved !== 'unreadable' && (scope === 'all' || !saved?.refresh_token || this.refused.has(saved.refresh_token))) await secrets.set(key(slot, 'oauth_tokens'), undefined)
        }
        if (scope === 'all' || scope === 'verifier') await secrets.set(key(slot, 'oauth_verifier'), undefined)
      }
    }
  }
}
