// Tucano as a server: the core on plain Node (a VPS, a home server), and the
// app's own screens in a browser. Where the desktop app's main process hosts the
// core and the window, this does: it stands in for Electron's parentPort, keeps
// the secrets with a key of its own, and serves the page plus a bridge to the
// core (events down an event stream, requests up by POST). Every request needs
// the server's token (the owner) or a person's key (someone invited, src/server/people.ts).
//
//   node out/main/server.js        (TUCANO_DATA, TUCANO_HOST, TUCANO_PORT, TUCANO_TOKEN, TUCANO_URL, TUCANO_TRUST_PROXY)
//   node out/main/server.js email <address>   sets the owner’s email at the next start
//   node out/main/server.js link   prints the link that signs a browser in
//   node out/main/server.js pair [minutes]   a one-time link for the owner's phone (or a browser)
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { chmodSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, normalize, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { serveArtifact, serveMiniApp } from './artifact-http'
import { Forwarder, isPrivate } from './forward'
import { saveUpload, UploadTooLarge } from './upload'
import { ARTIFACT_CSP, attachment, BASE_HEADERS, body, clientIp, decodedPath, Doors, doorOf, PAGE_HEADERS, PERSON_KEY, sameOrigin, signIn } from './guard'
import { Accounts, accountNavigation, accountSite, ownerEmail } from './account'
import { codeMinutes, PairCodes } from './pair-codes'
import { htmlPage, pairLinkPage, pairPost, type PairDoor } from './pair-http'
import { NodeLinkHttp } from './node-link-http'
import { NetLinkHttp } from './net-link-http'
import { HOOK_PATH, hookRequest } from './hook-http'
import { WHATSAPP_PATH, whatsappRequest } from './whatsapp-http'
import { Preview } from './preview'
import { vault } from './vault'
import type { ServerView } from '../core/people'
import { applyRestore } from '../core/restore'
import { openSigned, signedFor, verifyLocal } from '../core/local-paths'
import { pairingLink } from '../shared/servers'
import { ACCESS_SHIM, INSECURE_CONTEXT_SHIM, RELOAD_SHIM } from './web-shim'
import { appFile, bridgeFile } from './app-files'
import { DEFAULT_SSE_GRACE_MS, EventReplayBuffer, formatSseEvent, isReplayableEvent, messageJson, openEventStream, parseResumeCursor } from './event-stream'
import { BOOT_SLOW_MS, bootScreen } from '../shared/boot-screen'
import { Grants, invitePage, joinFields, NO_ACCESS_PAGE, notifyNote, personNotice, Signins, Streams, UNAUTHORIZED_TEXT, Viewers, type Stream, type Who } from './people'
import type { InviteInfo, Person } from '../shared/types'
import { inLang, isLang, L, lang, langOf, type Lang } from '../shared/lang'

const dataDir = process.env['TUCANO_DATA'] || join(homedir(), '.tucano-server')
const host = process.env['TUCANO_HOST'] || '127.0.0.1'
const port = Number(process.env['TUCANO_PORT'] || 7337)
const page = join(import.meta.dirname, '..', 'renderer')
// This build's version: what a browser's Settings shows, and what the core takes as its own
// (the desktop says its over the environment; a server reads the package.json next to the build).
const version = (() => {
  try {
    return String((JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')) as { version?: string }).version ?? '')
  } catch {
    return ''
  }
})()
mkdirSync(dataDir, { recursive: true, mode: 0o700 })

// A file only this user reads, made once: the server's key or token.
function kept(name: string, make: () => string): string {
  const file = join(dataDir, name)
  if (!existsSync(file)) writeFileSync(file, make(), { mode: 0o600 })
  chmodSync(file, 0o600)
  return readFileSync(file, 'utf8').trim()
}
const token = process.env['TUCANO_TOKEN'] || kept('server-token', () => randomBytes(24).toString('base64url'))
// The address people open: TUCANO_URL behind a proxy (https://ana.example.com), else where it listens.
const publicUrl = (process.env['TUCANO_URL'] || `http://${host === '0.0.0.0' || host === '::' ? 'localhost' : host}:${port}`).replace(/\/+$/, '')

// Signing in with the Tucano account is for the servers Tucano runs (Pro, Empresas: tucano-ctl sets
// TUCANO_ACCOUNT=on). A server someone runs on their own stays as it was.
const accountsEnabled = process.env['TUCANO_ACCOUNT'] === 'on'
// The invite's form goes on to the account's sign-in when the invite is for an email.
const inviteFormTo = accountsEnabled ? new URL(accountSite()).origin : undefined
if (process.argv[2] === 'email') {
  ownerEmail(dataDir, process.argv[3] ?? '')
  process.exit(0)
}

// `server.js link`: the one place the token is printed. The log never has it, since logs
// get kept, shipped and pasted into issues.
// The second line pairs the desktop app or the phone (Settings › Servers, or a QR code of it).
if (process.argv[2] === 'link') {
  console.log(`${publicUrl}/?token=${token}`)
  console.log(pairingLink({ origin: publicUrl, token }))
  process.exit(0)
}

// One-time codes that sign a device in as a person (pair-codes.ts).
const pairCodes = new PairCodes(join(dataDir, 'pair-codes.json'))

// `server.js pair [minutes]`: a one-time code for the owner, as the link the phone opens (or a QR
// code of it) and as the browser's. Good once, for 10 minutes unless asked otherwise (up to a week).
if (process.argv[2] === 'pair') {
  const { code } = pairCodes.make(null, codeMinutes(process.argv[3]))
  console.log(pairingLink({ origin: publicUrl, code }))
  console.log(`${publicUrl}/?code=${code}`)
  process.exit(0)
}
// The secrets (Telegram, GitHub, connector keys) are sealed with this key; on a
// desktop it's the system's keychain, which a server doesn't have.
const key = Buffer.from(kept('server.key', () => randomBytes(32).toString('base64')), 'base64')

const { seal, open } = vault(key)
// The core signs the files it has checked a message may show (local-paths.ts); /local/ serves only those.
// A new key each start: an old address stops working with the process that made it.
const localKey = randomBytes(32).toString('base64url')

// Electron's MessagePortMain and parentPort, as far as the core uses them.
class Port extends EventEmitter {
  private sink: (msg: unknown) => void
  closed = false
  constructor(sink: (msg: unknown) => void) {
    super()
    this.sink = sink
  }
  postMessage = (msg: unknown): void => {
    if (!this.closed) this.sink(msg)
  }
  setSink(sink: (msg: unknown) => void): void {
    this.sink = sink
  }
  start(): void {}
  close(): void {
    if (this.closed) return
    this.closed = true
    this.emit('close')
  }
}

type CoreRequest = { type: string; id?: string; op?: string; data?: string; title?: string; body?: string; conversationId?: string; page?: string; to?: string[]; person?: Person; removed?: boolean }
const parent = new Port((msg) => fromCore(msg as CoreRequest))
const toCore = (data: unknown, ports: Port[] = []): boolean => parent.emit('message', { data, ports })

// What the main process does for the core on a desktop. A server has no screen: nothing to
// open, no login item. Its notifications go to the pages open on it (a browser, the desktop app's
// server window), which show them while the person is looking elsewhere; Telegram carries them too.
const oauthWaits = new Map<string, (r: { ok: boolean; why?: string }) => void>()
// Questions to the core that wait for its answer (a key's person, a join): by id, a few seconds at most.
const waits = new Map<string, (data: unknown) => void>()
function ask<T>(msg: Record<string, unknown>, timeoutMs = 10_000): Promise<T | undefined> {
  const id = randomUUID()
  return new Promise((resolve) => {
    const timer = setTimeout(() => waits.delete(id) && resolve(undefined), timeoutMs)
    waits.set(id, (data) => (clearTimeout(timer), waits.delete(id), resolve(data as T)))
    toCore({ ...msg, id })
  })
}
// Computers lent to this server (shared/node-link.ts): each link's port goes to the core, as a page's does.
const nodeLinks = new NodeLinkHttp((data, port) => toCore(data, [port as unknown as Port]))
// And a person's internet, lent to this server's browsers (NODE_NET_PATH).
const netLinks = new NetLinkHttp((data, port) => toCore(data, [port as unknown as Port]))
const signins = new Signins((key) => ask<Person | { removed: true } | undefined>({ type: 'auth', key }))
const grants = new Grants((person, what) => ask<boolean>({ type: 'access', person, ...what }))

function fromCore(msg: CoreRequest): void {
  const id = msg.id
  if (msg.type === 'oauth-result') {
    oauthWaits.get(id ?? '')?.((msg as unknown as { data: { ok: boolean; why?: string } }).data)
    oauthWaits.delete(id ?? '')
    return
  }
  // A backup to restore: a start of its own puts it in (applyRestore, above the core's import).
  // A non-zero code, so systemd's Restart=on-failure brings it back as Docker's restart policy does.
  if (msg.type === 'restart') {
    console.log('Restarting to restore a backup. If nothing starts this server again, start it by hand.')
    server.close()
    setTimeout(() => process.exit(75), 300)
    return
  }
  if (msg.type === 'server-view-result') return sawWorkspace((msg as unknown as { data: ServerView }).data)
  if (msg.type === 'auth-result') return waits.get(id ?? '')?.(msg.person ?? (msg.removed ? { removed: true } : undefined))
  if (msg.type === 'account-result' || msg.type === 'join-result' || msg.type === 'invite-info-result' || msg.type === 'device-key-result' || msg.type === 'mcp-result' || msg.type === 'hook-result' || msg.type === 'whatsapp-webhook-result') return waits.get(id ?? '')?.((msg as unknown as { data: unknown }).data)
  if (msg.type === 'doc-file-result') return waits.get(id ?? '')?.((msg as unknown as { data: unknown }).data)
  if (msg.type === 'access-result') return waits.get(id ?? '')?.((msg as unknown as { ok: boolean }).ok)
  // Removed, or their role changed: what the server remembered of them goes (see personNotice).
  // A person removed, or one of their keys (or their role) changed: their computers' lines end at once. Each
  // computer calls again in a moment, with its key checked anew: a removed one is turned away.
  if ((msg.type === 'person-removed' || msg.type === 'person-changed') && msg.id) {
    const pKey = `person:${msg.id}`
    dropRetained(pKey, 'revoke')
    replay.invalidate(pKey)
    nodeLinks.closeAll(msg.id)
    netLinks.closeAll(msg.id)
  }
  if (personNotice(msg, { signins, grants, viewers, streams })) return
  // Only to the pages of the people it's for.
  if (msg.type === 'notify') {
    streams.deliver(notifyNote(msg as unknown as Record<string, unknown>), Array.isArray(msg.to) ? msg.to : undefined, ownerId)
    return
  }
  if (msg.type === 'secret') {
    try {
      toCore({ type: 'secret-result', id, data: msg.op === 'encrypt' ? seal(msg.data ?? '') : open(msg.data ?? '') })
    } catch (e) {
      toCore({ type: 'secret-result', id, error: e instanceof Error ? e.message : String(e) })
    }
  } else if (msg.type === 'screenshot') {
    toCore({ type: 'screenshot-result', id, error: 'screenshots need the desktop app' })
  } else if (msg.type === 'browser') {
    // Only when there's no Chrome: the core drives Chrome or Chromium itself when one is installed.
    toCore({ type: 'browser-result', id, error: 'install Google Chrome or Chromium on the server for the agents’ browser' })
  }
}

// The app a page's connection comes from, by its user agent: only the kind, nothing else of it is kept.
function clientKind(ua: string | undefined): 'desktop' | 'web' | 'ios' | 'android' | 'unknown' {
  if (!ua) return 'unknown'
  if (/\bElectron\//.test(ua)) return 'desktop'
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  return /Mozilla\//.test(ua) ? 'web' : 'unknown'
}

// The page's connections: each one a port of the core, events down its stream, and someone's.
type Client = Stream & { port: Port }
const streams = new Streams<Client>()
// Per-principal SSE replay buffers for `?since=<cursor>` / `Last-Event-ID` delta resume.
const replay = new EventReplayBuffer()
const sseGraceMs = (() => {
  const raw = process.env['TUCANO_SSE_GRACE_MS']
  if (raw === undefined || raw.trim() === '') return DEFAULT_SSE_GRACE_MS
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_SSE_GRACE_MS
})()
const activeByPrincipal = new Map<string, number>()
type RetainedPort = {
  port: Port
  device: string | undefined
  timer: ReturnType<typeof setTimeout>
  graceExpired: boolean
  detachOnClose: () => void
}
const retainedPorts = new Map<string, RetainedPort>()

function dropRetained(principal: string, mode: 'reuse' | 'revoke' | 'expire'): RetainedPort | undefined {
  const held = retainedPorts.get(principal)
  if (!held) return undefined
  retainedPorts.delete(principal)
  clearTimeout(held.timer)
  held.detachOnClose()
  if (mode === 'revoke') {
    held.port.close()
    replay.invalidate(principal)
  } else if (mode === 'expire') {
    held.graceExpired = true
    held.port.close()
    replay.expire(principal)
  }
  return held
}
// What each page has open: the core marks it read for that page's person, as on a desktop.
const viewers = new Viewers()
// '' is the owner's token, which the core takes for the owner (as a desktop's window).
const tellViewing = (person: string, conversationId: string | null): boolean => toCore({ type: 'viewing', ...(person ? { person } : {}), conversationId })
// The owner's id and name, from the server's own connection (an owner-token page is the owner's).
let ownerId: string | undefined
let ownerName = ''
let teamName = ''
// The team's name for the sign-in pages; none yet, and they show the address instead (never the owner's name).
const accounts = new Accounts(new URL(publicUrl).origin, () => teamName, ask, (req) => clientIp(req, trustProxy))

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8'
}

function file(res: ServerResponse, path: string, headers: Record<string, string> = {}): void {
  if (!existsSync(path)) return void res.writeHead(404, BASE_HEADERS).end('not found')
  res.writeHead(200, { 'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', ...BASE_HEADERS, ...headers }).end(readFileSync(path))
}

const sameToken = (t: string | undefined): boolean => !!t && t.length === token.length && timingSafeEqual(Buffer.from(t), Buffer.from(token))
const cookieToken = (req: IncomingMessage): string | undefined => /(?:^|;\s*)tucano=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
// A person's key in the cookie, as its hash (how the core keeps it); undefined with the owner's token.
const keyHash = (req: IncomingMessage): string | undefined => {
  const cookie = cookieToken(req)
  return cookie && PERSON_KEY.test(cookie) ? createHash('sha256').update(cookie).digest('base64url') : undefined
}

// The pages agents serve (a dashboard, an API) listen on the server's own
// loopback. On a private address (Tailscale, a home network) each running one
// is passed through on the same port at the server's address, so the preview
// panel can show it. Never on a public address: those pages have no token.
const privateHost = isPrivate(host)
const forwarder = new Forwarder(host)
const forwardServices = (ports: Set<number>): void => {
  if (privateHost) forwarder.set(new Set([...ports].filter((p) => p !== port)))
}
const servicePorts = new Map<string, number[]>() // by agent
const loopbackPort = (url?: string): number | undefined => (url ? Number(/^http:\/\/127\.0\.0\.1:(\d+)/.exec(url)?.[1]) || undefined : undefined)
type Computer = { agentId: string; services: { url?: string; running: boolean }[] }
function sawComputers(list: Computer[]): void {
  for (const c of list) servicePorts.set(c.agentId, c.services.filter((s) => s.running).flatMap((s) => loopbackPort(s.url) ?? []))
  forwardServices(new Set([...servicePorts.values()].flat()))
}
// Behind https (TUCANO_URL), each page an agent serves gets an address of its own, <port>-<this
// address> (preview.ts): only the ports the agents' computers say they serve, never this server's.
const publicHost = publicUrl.startsWith('https://') ? new URL(publicUrl).host : ''
const preview = publicHost
  ? new Preview(
      Buffer.from(kept('preview.key', () => randomBytes(32).toString('base64')), 'base64'),
      publicHost,
      (p) => p !== port && [...servicePorts.values()].some((l) => l.includes(p)),
      // Asked again on every request: the cache is short, and forgets a person removed or changed (personNotice).
      (person, p) => grants.may(person, { port: p })
    )
  : undefined

// The server's own connection to the core, to follow the services: what they are at its start (server-view),
// then each change.
const watcher = new Port((msg) => {
  const { event } = msg as { event?: { type: string; settings?: { workspaceLabel?: string }; computer?: Computer; people?: Person[] } }
  if (event?.type === 'computer' && event.computer) sawComputers([event.computer])
  else if (event?.type === 'settings') teamName = event.settings?.workspaceLabel?.trim() ?? ''
  else if (event?.type === 'people') sawPeople(event.people ?? [])
})
function sawWorkspace(v: ServerView): void {
  sawComputers(v.computers)
  teamName = v.team
  ownerId = v.you
  sawPeople(v.people)
}
// Everyone's name by id: whom a pairing link's page says the browser signs in as.
const names = new Map<string, string>()
function sawPeople(list: Person[]): void {
  names.clear()
  for (const p of list) names.set(p.id, p.name)
  const owner = list.find((p) => p.role === 'owner')
  if (owner) [ownerId, ownerName] = [owner.id, owner.name]
}

// The desktop page, told it's in a browser: the bridge script first, and its
// policy letting it frame the agents' pages from this server.
function index(): string {
  return readFileSync(join(page, 'index.html'), 'utf8')
    .replace('frame-src tucano:', `frame-src 'self' tucano:${privateHost ? ` http://${host}:*` : ''}${publicHost ? ` https://*.${publicHost.split('.').slice(1).join('.')}` : ''}`)
    .replace('<title>', `<meta name="viewport" content="width=device-width, initial-scale=1" />\n    <script src="${BRIDGE.src}"></script>\n    <title>`)
    // Shown while the app's script and the workspace come down (seconds, more on a slow connection):
    // the app draws the same screen over it as soon as it starts (src/shared/boot-screen.ts).
    .replace('<div id="root"></div>', `<div id="root">${bootScreen({ title: L('server.index.loadingYourTucano'), slow: L('server.index.takingLongerThanUsual') })}</div>`)
}


// One MCP request, answered by the core's door (the desktop's is the same door, on 127.0.0.1). A wait for an
// agent's answer is at most 45 s (mcp.ts), well inside this timeout and a proxy's.
const MCP_MAX_BODY = 256 * 1024
function mcpRequest(req: IncomingMessage, res: ServerResponse): void {
  body(req, MCP_MAX_BODY)
    .then((text) => ask<{ status: number; headers: Record<string, string>; body: string }>({ type: 'mcp', method: req.method ?? 'GET', auth: req.headers.authorization ?? '', body: text }, 70_000))
    .then(
      (out) => {
        if (res.headersSent) return
        if (!out) return void res.writeHead(503, { ...BASE_HEADERS, 'retry-after': '5' }).end()
        res.writeHead(out.status, { ...BASE_HEADERS, ...out.headers }).end(out.body)
      },
      () => !res.headersSent && res.writeHead(413, BASE_HEADERS).end()
    )
}

function oauthCallback(url: URL, res: ServerResponse): void {
  const id = randomUUID()
  const answer = (r: { ok: boolean; why?: string }): void => {
    const esc = (t: string): string => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    const [title, line] = r.ok ? ['Pronto · Done', 'O conector está autorizado. Pode fechar esta aba e voltar ao Tucano. · The connector is authorized. You can close this tab and go back to Tucano.'] : ['Não deu · It didn’t work', r.why ?? '']
    res
      .writeHead(r.ok ? 200 : 400, { ...BASE_HEADERS, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
      .end(`<!doctype html><meta charset="utf-8"><title>Tucano</title><style>body{font:15px system-ui;display:grid;place-items:center;height:100vh;margin:0;background:#f6f3ee;color:#1d1a16}@media(prefers-color-scheme:dark){body{background:#1a1917;color:#f1ece4}}main{max-width:460px;padding:24px}p{opacity:.8;line-height:1.5}</style><main><h2>${esc(title)}</h2><p>${esc(line)}</p></main>`)
  }
  const timer = setTimeout(() => oauthWaits.get(id) && (oauthWaits.delete(id), answer({ ok: false, why: 'O Tucano não respondeu. Tente de novo pelo app. · Tucano didn’t answer. Try again from the app.' })), 30_000)
  oauthWaits.set(id, (r) => (clearTimeout(timer), answer(r)))
  toCore({ type: 'oauth-callback', id, data: { state: url.searchParams.get('state') ?? '', code: url.searchParams.get('code') ?? '', error: url.searchParams.get('error') ?? '' } })
}

const trustProxy = process.env['TUCANO_TRUST_PROXY'] === '1'
const MAX_UPLOAD = 1024 * 1024 * 1024 // a vault with its pictures, zipped
const doors = new Doors()
// A one-time code's door (pair-http.ts): a spent code's person gets a key of this device's own, from the core.
const pairDoor: PairDoor = {
  codes: pairCodes,
  doors,
  mint: async (person, label) => (await ask<{ key?: string }>({ type: 'device-key', person, label }))?.key,
  owner: () => ownerName,
  nameOf: (person) => names.get(person ?? ownerId ?? '')
}

// A request it can't read (a scanner's, a broken client's) gets an answer, never the whole server.
const server = createServer((req, res) => {
  try {
    handle(req, res)
  } catch (e) {
    console.error('[server]', req.method, e instanceof Error ? e.message : e)
    if (!res.headersSent) res.writeHead(400, BASE_HEADERS).end()
  }
})

function handle(req: IncomingMessage, res: ServerResponse): void {
  // A preview address answers only its agent's page: nothing below (the app, /rpc, files) is reachable there.
  const previewPort = preview?.portOf(req.headers.host)
  if (previewPort) return preview!.handle(req, res, previewPort)
  const url = new URL(req.url ?? '/', 'http://x')
  const ip = clientIp(req, trustProxy)
  // Back from a connector's authorization page. No token here: it may open in a browser that never
  // signed in (the desktop app sends it to the system's). What makes it count is the state, made
  // by the core for that one request and good once.
  if (url.pathname === '/oauth/callback') return oauthCallback(url, res)
  // A harness's MCP (src/core/mcp.ts): its own key in the Authorization header, checked by the core.
  // No cookie and no page: whoever calls is a program, never a browser signed in here.
  if (url.pathname === '/mcp' || url.pathname === '/mcp/') return mcpRequest(req, res)
  // A routine's address from outside: no sign-in, the address is the key (hookRequest).
  const hook = publicUrl.startsWith('https://') ? HOOK_PATH.exec(url.pathname) : null
  if (hook) return hookRequest(req, res, hook[1]!, ip, (msg, ms) => ask(msg, ms), trustProxy)
  // Meta's official WhatsApp API (whatsapp-http.ts): no sign-in, the verify token and the app secret's signature are the key.
  if (url.pathname === WHATSAPP_PATH && publicUrl.startsWith('https://')) return whatsappRequest(req, res, url, (msg, ms) => ask(msg, ms), trustProxy)
  // A one-time code (pair-codes.ts), traded for a key of the device's own: the phone posts it here,
  // and so does the page a browser's /?code= opens (opening it spends nothing: see pair-http.ts).
  // No sign-in: the code is what counts, and a wrong one counts as a guess.
  if (url.pathname === '/pair' && req.method === 'POST') return void pairPost(pairDoor, req, res, ip)
  const offeredCode = url.searchParams.get('code')
  if (offeredCode !== null && req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) return pairLinkPage(pairDoor, req, res, ip, offeredCode)
  // tucano.sh asking whether an email is in this Tucano: no sign-in, its signed ticket is what counts.
  if (accountsEnabled && url.pathname === '/conta/participo') return void accounts.member(req, res).catch(() => res.destroy())
  const callback = accountsEnabled && req.method === 'GET' && url.pathname === '/conta/volta'
  const linking = accountsEnabled && req.method === 'GET' && url.pathname === '/conta/vincular'
  // Account linking requires the existing cookie, never a token in the URL.
  const offered = callback || linking ? undefined : url.searchParams.get('token') ?? undefined
  // An invite's page and its form come before signing in: they're how someone new gets a key. A
  // guesser of codes waits at that door; the other door stays open (see Doors).
  if (doorOf(url.pathname, req.method, url.searchParams.has('invite')) === 'join' && !sameToken(offered)) {
    if (doors.blocked('join', ip)) return void res.writeHead(429, { ...BASE_HEADERS, 'retry-after': '600' }).end()
    if (req.method === 'GET') return void invitePageFor(req, res, url, ip)
    return void joinPage(req, res, ip)
  }
  // The link with ?token= signs this browser in, then drops it from the address bar. Lax, not
  // Strict: the link is often clicked from elsewhere (a chat), and a Strict cookie wouldn't ride
  // the redirect that follows. Lax still keeps it off other sites' POSTs to /rpc. A cookie is the
  // owner's token or a person's key (the core says whose; the answer is kept a few seconds).
  // A revoked device must not finish linking with a cached answer.
  void signIn({ cookie: cookieToken(req), offered, ip, doors, isOwnerToken: sameToken, strongOwnerToken: !process.env['TUCANO_TOKEN'], lookup: (key) => signins.lookup(key, callback || linking) })
    .then((r) => {
      const person = r.status === 'owner' ? ownerId : r.status === 'person' ? r.person.id : undefined
      if (callback) return accounts.finish(req, res, url, person, r.status === 'person' ? keyHash(req) : undefined)
      if (linking && person) {
        // From this Tucano's own page, or typed in the address bar; never started by another site.
        if (!sameOrigin(req) || !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'] as string | undefined)) return void res.writeHead(403, BASE_HEADERS).end()
        return accounts.start(req, res, pageLang(req, null), { type: 'vincular', person })
      }
      if (r.status === 'link') {
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''
        return void res.writeHead(302, { ...BASE_HEADERS, 'set-cookie': `tucano=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure}`, location: '/' }).end()
      }
      if (r.status === 'owner') return authed(req, res, url, { owner: true, role: 'owner' })
      if (r.status === 'person') return authed(req, res, url, { person: r.person.id, role: r.person.role })
      if (r.status === 'blocked') return void res.writeHead(429, { ...BASE_HEADERS, 'retry-after': '600' }).end()
      // Before "no access": a removed key is a device its person signed out too, and their email signs them in again.
      // For someone taken out of the team, the way back says the email isn't in it.
      if (accountNavigation(req, url)) return accounts.start(req, res, pageLang(req, url.searchParams.get('lang')), { type: 'entrar' })
      // Someone removed: their page says so (the bridge reads the 401), and nothing more.
      if (r.status === 'removed') return htmlPage(res, NO_ACCESS_PAGE, 401)
      res.writeHead(401, { ...BASE_HEADERS, 'content-type': 'text/plain; charset=utf-8' }).end(UNAUTHORIZED_TEXT)
    })
    .catch((e: unknown) => {
      console.error('[server]', req.method, e instanceof Error ? e.message : e)
      if (!res.headersSent) res.writeHead(503, BASE_HEADERS).end()
    })
}

// The invite's page, in the language asked (?lang=, the page's own switch) or the browser's, and nothing about
// the team for a code that lets no one in now (counted as a guess: opening the page never spends a code).
// An app asks for JSON (accept: application/json): whose Tucano it is, whom the invite is for, and what the page shows.
async function invitePageFor(req: IncomingMessage, res: ServerResponse, url: URL, ip: string): Promise<void> {
  const code = (url.searchParams.get('invite') ?? '').slice(0, 200)
  const info = await inviteInfo(code)
  if (!info.role) doors.fail('join', ip)
  if (wantsJson(req)) return json(res, 200, { owner: ownerName, ...info })
  const pick = pageLang(req, url.searchParams.get('lang'))
  htmlPage(res, inLang(pick, () => invitePage({ code, lang: pick, info, owner: ownerName })), info.role ? 200 : 410, inviteFormTo)
}

const inviteInfo = async (code: string): Promise<InviteInfo> => (code ? ((await ask<InviteInfo>({ type: 'invite-info', code }, 5_000)) ?? {}) : {})

// The language of a page no one is signed in on: the one picked on it, else the browser's first, else the Tucano's.
function pageLang(req: IncomingMessage, picked: unknown): Lang {
  if (isLang(picked)) return picked
  const first = String(req.headers['accept-language'] ?? '').split(',')[0]?.split(';')[0]?.trim()
  return first ? langOf(first) : lang()
}

const wantsJson = (req: IncomingMessage): boolean => /application\/json/.test(String(req.headers['accept'] ?? ''))
const json = (res: ServerResponse, status: number, value: unknown): void =>
  void res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(value))

// The invite's form: a code, a name and what they do become a person with a key, kept in this browser's cookie.
// A code that's wrong, used or expired counts as a guess. What goes wrong is said in the page's language.
async function joinPage(req: IncomingMessage, res: ServerResponse, ip: string): Promise<void> {
  if (!sameOrigin(req)) return void res.writeHead(403, BASE_HEADERS).end()
  // An app (the phone) sends JSON and reads JSON: the key itself, never a cookie.
  const app = /application\/json/.test(String(req.headers['content-type'] ?? ''))
  let fields: ReturnType<typeof joinFields>
  try {
    fields = joinFields(await body(req, 16 * 1024), req.headers['content-type'])
  } catch {
    return void res.writeHead(413, BASE_HEADERS).end()
  }
  const pick = pageLang(req, fields.lang)
  const again = async (error: string): Promise<void> => {
    const info = await inviteInfo(fields.code)
    htmlPage(res, inLang(pick, () => invitePage({ code: fields.code, lang: pick, info, owner: ownerName, error, name: fields.name, ...(fields.about !== undefined ? { about: fields.about } : {}) })), 400, inviteFormTo)
  }
  if (!fields.name.trim()) {
    const error = inLang(pick, () => L('core.people.tellUsYourName'))
    return app ? json(res, 400, { error }) : again(error)
  }
  if (!app && accountsEnabled) {
    const info = await inviteInfo(fields.code)
    if (info.email) return accounts.start(req, res, pick, { type: 'convite', code: fields.code, name: fields.name, about: fields.about, email: info.email })
  }
  const out = await ask<{ key?: string; error?: string }>({ type: 'join', code: fields.code, name: fields.name, ...(fields.about !== undefined ? { about: fields.about } : {}), lang: pick })
  if (!out?.key) {
    doors.fail('join', ip)
    const error = out?.error ?? inLang(pick, () => L('server.index.tucanoDidntAnswerTryAgain'))
    return app ? json(res, 400, { error }) : again(error)
  }
  if (app) return json(res, 200, { key: out.key })
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''
  res.writeHead(302, { ...BASE_HEADERS, 'set-cookie': `tucano=${out.key}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure}`, location: './', 'cache-control': 'no-store' }).end()
}

// Signed in: the owner, or a person. A failure here answers this request, never the whole server.
function authed(req: IncomingMessage, res: ServerResponse, url: URL, who: Who): void {
  try {
    signedIn(req, res, url, who)
  } catch (e) {
    console.error('[server]', req.method, e instanceof Error ? e.message : e)
    if (!res.headersSent) res.writeHead(400, BASE_HEADERS).end()
  }
}

function signedIn(req: IncomingMessage, res: ServerResponse, url: URL, who: Who): void {
  // Signed in, but asked from another site's page: a sibling subdomain shares the cookie's site.
  if ((url.pathname === '/events' || url.pathname === '/rpc' || url.pathname === '/upload' || url.pathname === '/viewing' || url.pathname === '/pair/new') && !sameOrigin(req)) return void res.writeHead(403, BASE_HEADERS).end()

  // Conectar um celular: a one-time code for whoever asks (their own person), as the link the phone
  // opens and as the browser's.
  if (url.pathname === '/pair/new' && req.method === 'POST') {
    const { code, expiresAt } = pairCodes.make(who.owner ? null : who.person)
    return json(res, 200, { code, link: pairingLink({ origin: publicUrl, code }), browser: `${publicUrl}/?code=${code}`, expiresAt })
  }

  // A file sent from the person's computer (a vault's .zip): straight to disk, in parts, into a
  // folder of the server's own; the core takes it from there and deletes it when done.
  if (url.pathname === '/upload' && req.method === 'POST') {
    const name = (url.searchParams.get('name') ?? 'file').replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '_').slice(0, 120) || 'file'
    // For a message: ~/Enviados, under its own name (a number added when taken), where the agents
    // on this computer find it. Anything else (a vault): the server's own folder, for the core.
    const forMessage = url.searchParams.get('for') === 'message'
    // Anything but a message's file (a vault for the wiki) is the admins'. Someone invited gets a
    // folder of their own under Enviados: no name of theirs lands beside the owner's files.
    if (!forMessage && who.role === 'member') return void res.writeHead(403, BASE_HEADERS).end()
    const dir = forMessage ? (who.person && who.role !== 'owner' ? join(homedir(), 'Enviados', who.person) : join(homedir(), 'Enviados')) : join(dataDir, 'uploads')
    // The client can disconnect while mkdir/open is pending, before the iterator takes over.
    req.on('error', () => {})
    void saveUpload(req, dir, forMessage ? name : `${randomUUID()}-${name}`, MAX_UPLOAD).then(
      (path) => json(res, 200, { path }),
      (err) => {
        // Past the limit, the rest isn't read: the 413 goes out and the connection closes.
        const tooLarge = err instanceof UploadTooLarge
        if (tooLarge) res.once('finish', () => req.destroy())
        else req.resume()
        if (!res.destroyed) res.writeHead(tooLarge ? 413 : req.aborted ? 400 : 500, { ...BASE_HEADERS, ...(tooLarge ? { connection: 'close' } : {}) }).end()
        else if (tooLarge) req.destroy()
      }
    )
    return
  }

  // A computer lent to this server, calling in with its own key (shared/node-link.ts).
  if (nodeLinks.handles(url)) return nodeLinks.handle(req, res, url, who.owner ? who : { person: who.person, key: keyHash(req) }, BASE_HEADERS)

  // A person's internet comes as a WebSocket (below): asked for plainly, by a computer finding out why it was refused.
  if (netLinks.handles(req)) return void res.writeHead(426, { ...BASE_HEADERS, upgrade: 'websocket' }).end()

  if (url.pathname === '/events') {
    // Gone while signing in was being checked: its close has passed, so nothing below would ever be undone.
    if (req.destroyed || res.destroyed || res.closed) return
    const resumeCursor = parseResumeCursor(url.searchParams.get('since'), req.headers['last-event-id'])
    const principal = who.owner ? 'owner' : `person:${who.person}`
    const device = keyHash(req)
    // What kind of app opened it (the desktop app's server window, the phone, a browser), for the usage data's count of who opened Tucano.
    const client = clientKind(req.headers['user-agent'])
    let clientClosed = false
    let detached = false
    // Once the line is closed (the person removed, a device disconnected), a late answer goes nowhere.
    // Compressed for a page or a phone that takes it (src/server/event-stream.ts): the first answer is the whole workspace.
    const line = openEventStream(res, { acceptEncoding: req.headers['accept-encoding'], userAgent: req.headers['user-agent'] }, { ...BASE_HEADERS, 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' })
    const liveSink = (msg: unknown): void => {
      const text = messageJson(msg)
      if (isReplayableEvent(msg)) {
        const cursor = replay.record(principal, msg)
        line.write(formatSseEvent(text, cursor))
      } else {
        line.write(formatSseEvent(text))
      }
    }
    const held = dropRetained(principal, 'reuse')
    const reuseHeld = held && !held.port.closed && held.device === device ? held.port : undefined
    const port = reuseHeld ?? new Port(liveSink)
    const id = randomUUID()
    const decrementActive = (): void => {
      const next = (activeByPrincipal.get(principal) ?? 1) - 1
      if (next <= 0) activeByPrincipal.delete(principal)
      else activeByPrincipal.set(principal, next)
    }
    // Ended by the server (the person was removed) or by the core (it closed the port): the page loses the line.
    const end = (): void => {
      if (detached) return
      detached = true
      clearInterval(beat)
      if (!clientClosed) replay.invalidate(principal)
      streams.delete(id)
      decrementActive()
      line.end()
    }
    activeByPrincipal.set(principal, (activeByPrincipal.get(principal) ?? 0) + 1)
    streams.add(id, { who, port, send: (msg) => port.postMessage(msg), end })
    port.once('close', end)
    line.write(`event: hello\ndata: ${id}\n\n`)
    if (resumeCursor !== undefined) {
      const r = replay.resume(principal, resumeCursor)
      if (r.ok) {
        line.write(`event: resumed\ndata: ${JSON.stringify({ since: resumeCursor, cursor: r.cursor, count: r.events.length })}\n\n`)
        for (const e of r.events) line.write(formatSseEvent(e.json, e.cursor))
      } else {
        line.write(`event: reset\ndata: ${JSON.stringify({ reason: r.reason, cursor: r.cursor })}\n\n`)
      }
    }
    // A beat the page can hear (a comment line it couldn't): it tells a dead line from a quiet one.
    const beat = setInterval(() => line.write('event: ping\ndata: \n\n'), 25_000)
    if (reuseHeld) {
      // Atomic handoff: events recorded while buffering-only were emitted above, live events go straight to this stream.
      port.setSink(liveSink)
    } else {
      if (held && !held.port.closed) held.port.close()
      // The core learns whose port this is: nothing named is the owner, as on a desktop. A person's
      // page also says which of their keys (by its hash): the one Settings › Pessoas marks as this device.
      toCore(who.owner ? { client } : { person: who.person, client, ...(device ? { device } : {}) }, [port])
    }
    req.on('close', () => {
      clientClosed = true
      clearInterval(beat)
      if (!detached) {
        detached = true
        port.removeListener('close', end)
        streams.delete(id)
        decrementActive()
      }
      // A closed page isn't looking at anything: its person's other page, if any, still is.
      const left = viewers.drop(id)
      if (left) tellViewing(left.person, left.conversation)
      if (port.closed) return
      // Keep the last client's port alive in buffering-only mode for `sseGraceMs` so events emitted while offline
      // land in the replay buffer (and core-side revocation still invalidates the cursor).
      if ((activeByPrincipal.get(principal) ?? 0) === 0) {
        if (sseGraceMs > 0) {
          port.setSink((msg) => void replay.record(principal, msg))
          const onRetainedClose = (): void => {
            const cur = retainedPorts.get(principal)
            if (!cur || cur.port !== port) return
            retainedPorts.delete(principal)
            clearTimeout(cur.timer)
            if (!cur.graceExpired) replay.invalidate(principal)
          }
          port.once('close', onRetainedClose)
          const timer = setTimeout(() => void dropRetained(principal, 'expire'), sseGraceMs)
          timer.unref?.()
          retainedPorts.set(principal, {
            port,
            device,
            timer,
            graceExpired: false,
            detachOnClose: () => port.removeListener('close', onRetainedClose)
          })
        } else {
          port.close()
          replay.expire(principal)
        }
      } else {
        port.close()
      }
    })
    return
  }

  // The conversation a page has open (window.tucano.viewing): only for its own stream.
  if (url.pathname === '/viewing' && req.method === 'POST') {
    const stream = url.searchParams.get('c') ?? ''
    const found = streams.get(stream)
    if (!found || found.who.person !== who.person || !!found.who.owner !== !!who.owner) return void res.writeHead(410, BASE_HEADERS).end()
    body(req, 4 * 1024).then(
      (text) => {
        let id: unknown
        try {
          id = (JSON.parse(text) as { conversationId?: unknown }).conversationId
        } catch {
          return void res.writeHead(400, BASE_HEADERS).end()
        }
        tellViewing(who.person ?? '', viewers.set(stream, who.person ?? '', typeof id === 'string' ? id : null))
        res.writeHead(204, BASE_HEADERS).end()
      },
      () => res.writeHead(413, BASE_HEADERS).end()
    )
    return
  }

  if (url.pathname === '/rpc' && req.method === 'POST') {
    // Only its own stream: another person's stream id opens nothing.
    const found = streams.get(url.searchParams.get('c') ?? '')
    const c = found && found.who.person === who.person && !!found.who.owner === !!who.owner ? found.port : undefined
    if (!c) return void res.writeHead(410, BASE_HEADERS).end()
    body(req).then(
      (text) => {
        let data: unknown
        try {
          data = JSON.parse(text)
        } catch {
          return void res.writeHead(400, BASE_HEADERS).end()
        }
        try {
          c.emit('message', { data })
        } catch (e) {
          console.error('[server] rpc', e instanceof Error ? e.message : e)
          return void res.writeHead(400, BASE_HEADERS).end()
        }
        res.writeHead(204, BASE_HEADERS).end()
      },
      () => res.writeHead(413, BASE_HEADERS).end()
    )
    return
  }

  // An agent's page, from the app's panel: signed in here, the browser goes on to its own address.
  const pv = /^\/preview\/(\d{2,5})(\/.*)?$/.exec(url.pathname)
  if (pv && preview) {
    const p = Number(pv[1])
    if (p === port || ![...servicePorts.values()].some((l) => l.includes(p))) return void res.writeHead(404, BASE_HEADERS).end()
    // A page started by a reply in someone's DM is theirs alone.
    const person = who.person ?? ownerId
    void grants.may(person, { port: p }).then((ok) =>
      ok && person ? res.writeHead(302, { ...BASE_HEADERS, location: preview.grantUrl(p, person, `${pv[2] ?? '/'}${url.search}`), 'cache-control': 'no-store' }).end() : res.writeHead(404, BASE_HEADERS).end()
    )
    return
  }

  // Choosing a folder on the server (the wiki's, one lent to an agent): its subfolders, for the
  // bridge's picker. Names only; it starts at the home folder. The server's disk is for admins.
  if (url.pathname === '/folders') {
    if (who.role === 'member') return void res.writeHead(403, BASE_HEADERS).end()
    const asked = url.searchParams.get('path') || homedir()
    const at = isAbsolute(asked) ? resolve(asked) : resolve(homedir(), asked)
    let folders: string[]
    try {
      folders = readdirSync(at, { withFileTypes: true })
        .filter((d) => d.isDirectory() || (d.isSymbolicLink() && statSync(join(at, d.name), { throwIfNoEntry: false })?.isDirectory()))
        .map((d) => d.name)
        .sort((a, b) => Number(a.startsWith('.')) - Number(b.startsWith('.')) || a.localeCompare(b))
        .slice(0, 1000)
    } catch {
      return void res.writeHead(404, { ...BASE_HEADERS, 'content-type': 'application/json' }).end('{}')
    }
    return void res.writeHead(200, { ...BASE_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ path: at, parent: dirname(at) === at ? null : dirname(at), home: homedir(), folders }))
  }

  // A file an agent cited, checked and signed by the core: shown (an image, a video) or saved.
  if (url.pathname.startsWith('/local/')) {
    // Signed for one person: anyone else (a link passed on) gets nothing.
    const signed = verifyLocal(localKey, new URL(url.pathname.replace(/^\/local/, ''), 'tucano://local'))
    // Opened once and served from that descriptor: only the file the core checked, never a link put in its place.
    const opened = signed && signedFor(signed, who.person ?? ownerId, !!who.owner) ? openSigned(signed) : null
    if (!signed || !opened) return void res.writeHead(404, BASE_HEADERS).end()
    const saving = url.searchParams.has('download')
    res.writeHead(200, {
      ...BASE_HEADERS,
      'content-type': saving ? 'application/octet-stream' : (TYPES[extname(signed.path).toLowerCase()] ?? 'application/octet-stream'),
      'content-length': String(opened.size),
      'content-security-policy': 'sandbox',
      ...(saving ? { 'content-disposition': attachment(basename(signed.path)) } : {})
    })
    const stream = createReadStream('', { fd: opened.fd }).on('error', () => res.destroy())
    res.on('close', () => stream.destroy()) // a request dropped halfway doesn't keep the descriptor open
    return void stream.pipe(res)
  }

  // What the agents showed in the chat, sandboxed as on the desktop, or saved (?download).
  // Only who sees the conversation it was shown in (someone else's DM: not found).
  if (serveArtifact(res, url, { dataDir, may: (id) => grants.may(who.person ?? ownerId, { artifact: id }), type: (path) => TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream' })) return
  // A mini-app's page, for who sees the conversation it was made in (src/core/mini-apps.ts).
  if (serveMiniApp(res, url, { dataDir, may: (id) => grants.may(who.person ?? ownerId, { app: id }) })) return

  // A document (Documentos): the core says where its file is when this person may see it (`v`: an older version).
  // A refusal and a missing file answer the same, so nothing says a document is there.
  const docMatch = /^\/doc\/([0-9a-f-]{36})\/([^/]+)$/.exec(url.pathname)
  if (docMatch) {
    const v = Number(url.searchParams.get('v')) || undefined
    void ask<{ path: string; kind: string } | null>({ type: 'doc-file', person: who.person ?? ownerId ?? '', doc: docMatch[1]!, ...(v ? { v } : {}) }).then((found) => {
      if (!found || !normalize(found.path).startsWith(resolve(join(dataDir, 'documents')) + sep)) return void res.writeHead(404, BASE_HEADERS).end()
      // A document is its readers' alone: nothing between the server and the browser keeps a copy of it.
      file(res, found.path, { 'content-security-policy': ARTIFACT_CSP, 'cache-control': 'private, no-store', ...(found.kind === 'html' ? { 'content-type': 'text/html; charset=utf-8' } : {}) })
    })
    return
  }

  if (url.pathname === '/tucano-web.js') return void res.writeHead(200, { ...BASE_HEADERS, ...BRIDGE.headers, 'content-type': TYPES['.js']! }).end(WEB)
  if (url.pathname === '/' || url.pathname === '/index.html') return void res.writeHead(200, { ...PAGE_HEADERS, 'content-type': TYPES['.html']!, 'cache-control': 'no-cache' }).end(index())
  const name = decodedPath(url.pathname)
  const path = name === undefined ? '' : normalize(join(page, name))
  if (!path.startsWith(page + sep)) return void res.writeHead(404, BASE_HEADERS).end()
  // The app's own files: kept by the browser (for good, the hashed ones) and sent compressed (src/server/app-files.ts).
  const out = appFile(path, page, TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', { acceptEncoding: req.headers['accept-encoding'], ifNoneMatch: req.headers['if-none-match'] })
  if (out.status === 404) return void res.writeHead(404, BASE_HEADERS).end('not found')
  res.writeHead(out.status, { ...BASE_HEADERS, ...out.headers }).end(req.method === 'HEAD' ? undefined : out.body)
}

// window.tucano for a browser: the core's port comes from the event stream and
// the requests go up by POST; what only the desktop does is left out quietly.
const WEB = `${INSECURE_CONTEXT_SHIM}(() => {
  window.__TUCANO_WEB__ = true
  window.__TUCANO_ACCOUNT__ = ${accountsEnabled}
  // The opening screen, still the server's own before the app's script runs: past a while, it says so.
  setTimeout(() => {
    const wait = document.querySelector('.boot-wait')
    if (wait) wait.classList.add('is-slow')
  }, ${BOOT_SLOW_MS})
  ${ACCESS_SHIM}
  ${RELOAD_SHIM}
  let client = null
  // The conversation open on this page, told to the server once the line is up (and on each change),
  // so what arrives there is read already, as on the desktop.
  let looking = null
  const tellViewing = () => {
    if (!client) return
    fetch('./viewing?c=' + encodeURIComponent(client), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conversationId: looking }) }).catch(() => {})
  }
  // Starting fresh is how this page reconnects, once the server answers (reloader). What's typed in
  // the message field is already kept (the renderer's drafts.ts), so a reload on its own never costs a draft.
  // Once: the old line is closed first, so a slow reload doesn't keep two streams pulling at once.
  let stream = null
  let restarting = false
  const restart = () => {
    if (access.gone || restarting) return
    restarting = true
    if (stream) stream.close()
    reloader.start()
  }
  // A line that went quiet without closing (the computer slept, the Wi-Fi changed) never says so:
  // the server beats every 25 s, and a minute without anything means it's gone. Until the first state
  // has arrived, its beats wait behind it on the same line, and a slow network can take minutes to
  // bring it: reloading then would only start it over, so the page waits five.
  let heard = Date.now()
  let firstAsk = null
  let loaded = false
  // The first state's request was taken, and the beats heard since. The beats leave after it on the same
  // line, so the third one (50 s later on the server's clock) arriving first means it was lost: start over.
  let firstTaken = false
  // Starting over because the first state didn't come: a little later each time in a row (1 s, 2 s, 4 s…
  // up to 30 s), counted across the reloads, so a proxy that keeps refusing the request (a 429, a 502
  // only there) doesn't reload the page in a tight loop. Forgotten once a state arrives.
  // Once per page, and not at all if the state arrives during the wait: the page is fine then.
  const TRIES = 'tucano:first-state-tries'
  let startingOver = false
  const startOver = () => {
    if (startingOver) return
    startingOver = true
    let n = 0
    try {
      n = Number(sessionStorage.getItem(TRIES)) || 0
      sessionStorage.setItem(TRIES, String(n + 1))
    } catch {}
    setTimeout(() => !loaded && restart(), Math.min(1000 * 2 ** n, 30000))
  }
  let beatsSince = 0
  const stale = () => client && Date.now() - heard > (loaded ? 60_000 : 300_000)
  setInterval(() => stale() && restart(), 10_000)
  window.addEventListener('online', () => (reloader.nudge(), stale() && restart()))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && (reloader.nudge(), stale() && restart()))
  const connect = () => {
    const ch = new MessageChannel()
    const es = new EventSource('./events')
    stream = es
    let opened = false
    es.addEventListener('ping', () => {
      heard = Date.now()
      if (firstTaken && !loaded && ++beatsSince >= 3) startOver()
    })
    es.addEventListener('hello', (e) => {
      heard = Date.now()
      if (opened) return restart() // a new connection after a drop: start fresh
      opened = true
      client = e.data
      window.postMessage('core:port', '*', [ch.port1])
      if (looking) tellViewing()
    })
    // Closed for good (a reconnect the server refused): out of access, or only a network that's down.
    es.onerror = () => es.readyState === 2 && access.check().then((gone) => gone && es.close())
    es.onmessage = (e) => {
      heard = Date.now()
      const m = JSON.parse(e.data)
      if (m && m.notify) return notify(m.notify)
      if (!loaded && m && firstAsk !== null && m.id === firstAsk) {
        loaded = true
        try {
          sessionStorage.removeItem(TRIES)
        } catch {}
      }
      ch.port2.postMessage(m)
    }
    ch.port2.onmessage = (m) => {
      if (firstAsk === null && m.data && m.data.method === 'snapshot') firstAsk = m.data.id
      const { id } = m.data
      // The first state: the app has nothing to show until it comes. Its request is small and taken at
      // once, so one that hangs (a dead connection after a sleep) or fails for a moment (the server
      // restarting: 5xx, 408, 429) starts the page over, rather than leaving it blank until someone
      // reloads it by hand. A refusal that reloading can't change (400, 403: a proxy that blocks the
      // request) doesn't: starting over would only loop.
      // The server may have taken a request that failed for the page (only its answer was lost, or a proxy
      // answered in its place), and the state still comes on the line. So the app isn't told: it would give up
      // on the state, and one that comes during the wait to start over would open nothing.
      const first = !loaded && id === firstAsk
      const passing = (status) => status === 0 || status === 408 || status === 429 || status >= 500
      const fail = (status) => (first && !loaded && passing(status) ? startOver() : ch.port2.postMessage({ id, transport: status }))
      const body = JSON.stringify(m.data)
      if (body.length > 64 * 1024 * 1024 || new Blob([body]).size > 64 * 1024 * 1024) return fail(413)
      fetch('./rpc?c=' + encodeURIComponent(client), { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(first ? 20000 : 120000) }).then((r) => {
        if (!r.ok) fail(r.status)
        if (access.answer(r.status)) return es.close()
        if (r.status === 410) restart()
        else if (first && r.ok) (firstTaken = true), (beatsSince = 0)
      }, () => fail(0))
    }
  }
  // A notification of the system, as the desktop app shows, unless the person is reading that
  // conversation here. Inside the Tucano app (Settings › Servers) the app shows it as its own
  // (src/preload/server.ts), and a click brings that server and conversation back on screen.
  // A browser asks for permission once, on the first click (it won't ask without one), and shows
  // none over plain HTTP outside this machine (Tailscale, a home network): it only does on HTTPS.
  let toConversation = () => {}
  let toPage = () => {}
  const desktop = window.tucanoDesktop
  if (desktop) desktop.onOpen((n) => (n.conversationId ? toConversation(n.conversationId, n.threadId, n.messageId) : (n.page === 'skills' || n.page === 'connectors') && toPage(n.page)))
  const notifyState = () =>
    desktop ? 'on' : !('Notification' in window) ? 'unsupported' : !window.isSecureContext ? 'insecure' : Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'blocked' : 'ask'
  const notify = (n) => {
    if (document.hasFocus() && n.conversationId && n.conversationId === looking) return
    if (desktop) return desktop.notify(n)
    if (notifyState() !== 'on') return
    const shown = new Notification(n.title, { body: n.body, tag: n.conversationId || undefined })
    shown.onclick = () => {
      window.focus()
      if (n.conversationId) toConversation(n.conversationId, n.threadId, n.messageId)
      else if (n.page === 'skills') toPage('skills')
      shown.close()
    }
  }
  // Settings › General › Notifications: one sent now, or why none can come here.
  const testNotify = async () => {
    if (!desktop && notifyState() === 'ask') await Notification.requestPermission().catch(() => {})
    const state = notifyState()
    if (state !== 'on') return state
    const title = 'Tucano'
    const body = document.documentElement.lang.startsWith('pt') ? 'As notificações estão chegando.' : 'Notifications are coming through.'
    if (desktop) desktop.notify({ title, body })
    else new Notification(title, { body })
    return 'shown'
  }
  // The server's folders, in the app's own dialog look: a browser can't show the server's disk.
  const pickFolder = (o) =>
    new Promise((done) => {
      const pt = document.documentElement.lang.startsWith('pt')
      const t = (a, b) => (pt ? a : b)
      const el = (tag, cls, text) => {
        const e = document.createElement(tag)
        if (cls) e.className = cls
        if (text !== undefined) e.textContent = text
        return e
      }
      const shade = el('div', 'modal')
      const card = el('div', 'modal__card')
      card.setAttribute('role', 'dialog')
      card.setAttribute('aria-modal', 'true')
      const head = el('header', 'modal__head')
      head.append(el('strong', '', t('Escolher pasta no servidor', 'Choose a folder on the server')))
      const where = el('p', 'small muted mono modal__lead')
      // The person's own folders aren't here: they're lent from the app on their computer.
      const mine = el('p', 'small muted', t('Estas são as pastas do servidor. Pra uma pasta do seu computador, abra este Tucano no app dele e libere o computador em Configurações › Computador.', "These are the server's folders. For a folder on your computer, open this Tucano in the app there and lend the computer in Settings › Computer."))
      const list = el('div', 'folder-pick')
      list.style.cssText = 'max-height:320px;overflow:auto;display:grid;gap:2px;margin:8px 0'
      const foot = el('footer', 'modal__foot')
      const cancel = el('button', 'btn btn--ghost btn--sm', t('Cancelar', 'Cancel'))
      const choose = el('button', 'btn btn--primary btn--sm', t('Escolher esta pasta', 'Choose this folder'))
      foot.append(el('span', 'grow'), cancel, choose)
      // In the desktop app, one click there: this computer's Tucano, on Settings › Servers.
      if (desktop && desktop.openLending) {
        const lend = el('button', 'btn btn--ghost btn--sm', t('Abrir no Tucano deste computador', "Open in this computer's Tucano"))
        lend.onclick = () => (close(null), desktop.openLending())
        foot.prepend(lend)
      }
      card.append(head, where, list, mine, foot)
      shade.append(card)
      document.body.append(shade)
      let current = ''
      const close = (v) => {
        shade.remove()
        document.removeEventListener('keydown', onKey, true)
        done(v)
      }
      const onKey = (e) => {
        if (e.key === 'Escape') (e.stopImmediatePropagation(), close(null))
      }
      document.addEventListener('keydown', onKey, true)
      shade.addEventListener('mousedown', (e) => e.target === shade && close(null))
      cancel.onclick = () => close(null)
      choose.onclick = () => close(current || null)
      const row = (label, path) => {
        const b = el('button', 'btn btn--ghost btn--sm', label)
        b.style.cssText = 'justify-content:flex-start;text-align:left'
        b.onclick = () => go(path)
        list.append(b)
      }
      const go = (path) =>
        fetch('./folders' + (path ? '?path=' + encodeURIComponent(path) : ''))
          .then((r) => (r.ok ? r.json() : Promise.reject()))
          .then((r) => {
            current = r.path
            where.textContent = r.path
            list.replaceChildren()
            if (r.parent) row('↑ ' + t('Pasta acima', 'Up a folder'), r.parent)
            for (const f of r.folders) row(f + '/', r.path.replace(/\\/+$/, '') + '/' + f)
            if (!r.folders.length) list.append(el('p', 'small muted', t('Nenhuma pasta aqui dentro.', 'No folders in here.')))
          })
          .catch(() => (where.textContent = t('Não consegui abrir essa pasta.', "Couldn't open that folder.")))
      // o.start (from the home folder, like ".hermes"), or the home folder when it is not there
      if (o && typeof o.start === 'string') fetch('./folders?path=' + encodeURIComponent(o.start)).then((r) => go(r.ok ? o.start : ''), () => go(''))
      else go('')
      choose.focus()
    })
  if (!desktop && notifyState() === 'ask')
    document.addEventListener('pointerdown', () => void Notification.requestPermission().catch(() => {}), { once: true })
  window.tucano = {
    connect,
    pickFolder: (o) => pickFolder(o),
    // A file from this computer up to the server; where it landed there.
    upload: (file, purpose) =>
      fetch('./upload?name=' + encodeURIComponent(file.name) + (purpose === 'message' ? '&for=message' : ''), { method: 'POST', body: file }).then((r) =>
        r.ok ? r.json().then((j) => j.path) : Promise.reject(new Error(r.status === 413 ? 'O arquivo passa de 1 GB. / The file is over 1 GB.' : 'Não consegui enviar o arquivo. / Could not send the file.'))
      ),
    onNavigate: (cb) => (toConversation = cb),
    onNavigatePage: (cb) => (toPage = cb),
    viewing: (id) => {
      looking = typeof id === 'string' ? id : null
      tellViewing()
    },
    notifyState,
    testNotify,
    // In the desktop app, the app's own updates (its page is what's on screen, so it is the one to
    // say a version is ready); in a browser, the server's version, which updates on the server.
    updateState: async () => (desktop && desktop.updateState && (await desktop.updateState())) || { version: ${JSON.stringify(version)}, status: 'off' },
    onUpdate: (cb) => { if (desktop && desktop.onUpdate) desktop.onUpdate(cb) },
    checkUpdates: () => { if (desktop && desktop.checkUpdates) desktop.checkUpdates() },
    installUpdate: () => { if (desktop && desktop.installUpdate) desktop.installUpdate() },
    // In the desktop app: this computer's Tucano, on Settings › Servers, to lend it here.
    openLending: desktop && desktop.openLending ? () => desktop.openLending() : undefined,
    // In the desktop app: its workspaces and servers, in this page's own workspace menu (the app's bar
    // over the page goes away while the menu draws them). An older app has none of it: the bar stays.
    places: desktop && desktop.places
      ? { list: () => desktop.places(), onChanged: (cb) => desktop.onPlaces(cb), go: (p) => desktop.go(p), own: (on, name) => desktop.own(on, name), os: desktop.os }
      : undefined,
    // In the desktop app: this computer, lent to this server without leaving the page (an older app: openLending).
    lending: desktop && desktop.lending
      ? { get: () => desktop.lending(), onChanged: (cb) => desktop.onLending(cb), ask: (a) => desktop.askLending(a) }
      : undefined
  }
})()
`
const BRIDGE = bridgeFile(WEB)

// A backup the owner confirmed: its files take the place of these before the core opens them.
if (applyRestore(dataDir)) console.log('Restored a backup; what was here is in restore/before-…')

process.env['TUCANO_DATA'] = dataDir
process.env['TUCANO_LOCAL_KEY'] = localKey
process.env['TUCANO_PACKAGED'] = '1'
process.env['TUCANO_SERVER'] = '1'
process.env['TUCANO_VERSION'] ??= version
;(process as unknown as { parentPort: Port }).parentPort = parent
await import(pathToFileURL(join(import.meta.dirname, 'core.js')).href)
const configuredOwner = accountsEnabled && ownerEmail(dataDir)
if (configuredOwner) await ask({ type: 'owner-email', ...configuredOwner })
// Every change comes here from now on, and what there is already right after, before anything else runs.
toCore(null, [watcher])
toCore({ type: 'server-view' })

// WebSockets: an agent's page at its preview address (a dev server reloading itself), and a person's internet lent
// to this server, signed in with the key its app keeps, as every other request of that app is.
server.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
  const p = preview?.portOf(req.headers.host)
  if (p) preview!.upgrade(req, socket, head, p)
  else if (netLinks.handles(req)) {
    const ip = clientIp(req, trustProxy)
    void netLinks.upgrade(req, socket, head, ip, async () => {
      const r = await signIn({ cookie: cookieToken(req), offered: undefined, ip, doors, isOwnerToken: sameToken, strongOwnerToken: !process.env['TUCANO_TOKEN'], lookup: (key) => signins.lookup(key, false) })
      return r.status === 'owner' ? { owner: true } : r.status === 'person' ? { person: r.person.id } : undefined
    })
  } else socket.destroy()
})

server.listen(port, host, () => {
  console.log(`Tucano server: ${publicUrl}`)
  console.log('To sign a browser in, open the link that `node out/main/server.js link` prints.')
  console.log(`Data: ${dataDir}`)
  if (host === '127.0.0.1') console.log('Listening on this machine only: reach it through an SSH tunnel, Tailscale or a reverse proxy with HTTPS (docs/server.md).')
})
