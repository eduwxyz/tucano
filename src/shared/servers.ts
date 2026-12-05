// A Tucano on a server, opened from this app: the link that pairs it, and what belongs to it.
//
//   tucano://connect?url=https://ana.example.com&token=…   (`server.js link` prints it)
//   tucano://connect?url=https://ana.example.com&code=…    (a one-time code: `server.js pair`, for a phone, a browser or this app)

// origin: https://ana.example.com, nothing after it. A token (the server's own, `server.js link`)
// signs in as it; a code (`server.js pair`, Settings › Pessoas › Conectar um celular) is traded,
// once, for a key of this device's own (redeemCode, src/main/redeem.ts).
import { L } from './lang'

export type Pairing = { origin: string } & ({ token: string } | { code: string })

const CODE = /^[A-Za-z0-9_-]{16,64}$/ // src/server/pair-codes.ts CODE_SHAPE

// A link from anywhere (a chat, a web page) can ask the system to open this one, so it's read
// strictly: only https, or http on this machine's loopback (a server under test), and a token
// or a code of the shape the server makes. Anything else is not a pairing.
export function parsePairing(link: string): Pairing | null {
  let u: URL
  try {
    u = new URL(link.trim())
  } catch {
    return null
  }
  // The browser's line of `server.js pair` (https://ana.example.com/?code=…) pairs too: the same
  // code, so the welcome email's one link opens in a browser or here.
  if (u.protocol === 'https:' && u.pathname === '/' && u.searchParams.has('code') && !u.username && !u.password) {
    const code = u.searchParams.get('code') ?? ''
    return CODE.test(code) ? { origin: u.origin, code } : null
  }
  if (u.protocol !== 'tucano:' || u.hostname !== 'connect') return null
  const token = u.searchParams.get('token')
  const code = u.searchParams.get('code')
  if (token !== null ? !/^[A-Za-z0-9_-]{16,256}$/.test(token) : code === null || !CODE.test(code)) return null
  let server: URL
  try {
    server = new URL(u.searchParams.get('url') ?? '')
  } catch {
    return null
  }
  const loopback = server.hostname === '127.0.0.1' || server.hostname === 'localhost'
  if (server.protocol !== 'https:' && !(server.protocol === 'http:' && loopback)) return null
  if (server.username || server.password) return null
  return token !== null ? { origin: server.origin, token } : { origin: server.origin, code: code! }
}

// The link that pairs it: with the server's token (`server.js link`), or with a one-time code
// (`server.js pair`, Settings › Pessoas › Conectar um celular) that the phone trades for a key of its own.
// A computer at home (src/main/home-link.ts) adds its certificate's fingerprint (`fp`): the phone
// talks to that certificate and no other.
export const pairingLink = (p: { origin: string; fp?: string } & ({ token: string } | { code: string })): string =>
  `tucano://connect?url=${encodeURIComponent(p.origin)}&${'code' in p ? `code=${encodeURIComponent(p.code)}` : `token=${encodeURIComponent(p.token)}`}${p.fp ? `&fp=${encodeURIComponent(p.fp)}` : ''}`

// Where a server's window may go: its own pages, and nothing else.
export function onServer(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin
  } catch {
    return false
  }
}

// What a server's page already has, asked by the page (Notification.permission). Electron gives
// the origin with a slash at the end (https://ana.example.com/): compared as an origin, or the page
// is told no to all of these, notifications included.
export const serverMayHave = (permission: string, requestingOrigin: string, origin: string): boolean =>
  onServer(requestingOrigin, origin) && ['notifications', 'clipboard-sanitized-write', 'media', 'fullscreen'].includes(permission)

// One of a server's preview addresses (src/server/preview.ts): https://5173-ana.example.com for https://ana.example.com.
export function isPreviewOf(url: string, origin: string): boolean {
  try {
    const u = new URL(url)
    const host = new URL(origin).host
    return u.protocol === 'https:' && new RegExp(`^\\d{2,5}-${host.replace(/[.]/g, '\\.')}$`, 'i').test(u.host)
  } catch {
    return false
  }
}

// What the person sees for a server: its address, without the scheme.
export const serverName = (origin: string): string => origin.replace(/^https?:\/\//, '')

// Why a pairing didn't happen, in the person's words: the app's window and the system's dialog say the same.
export function pairProblem(r: 'invalid' | 'used' | 'unreachable'): { title: string; detail: string } {
  if (r === 'used')
    return {
      title: L('Esse link já foi usado', 'That link was already used'),
      detail: L('Cada link de conexão vale uma vez, por um tempo. Gere outro no navegador, em Configurações › Pessoas › Conectar um celular, ou peça um novo a quem cuida do servidor.', 'Each connection link works once, for a while. Make another in the browser, in Settings › People › Connect a phone, or ask whoever runs the server for a new one.')
    }
  if (r === 'unreachable')
    return {
      title: L('O servidor não respondeu', "The server didn't answer"),
      detail: L('Confira a internet e o endereço, e tente de novo. O link não foi gasto.', 'Check the internet and the address, and try again. The link was not spent.')
    }
  return {
    title: L('Esse não é um link de conexão do Tucano', "That's not a Tucano connection link"),
    detail: L('O link de conexão começa com tucano://connect (ou é o link do navegador com ?code=) e sai do servidor.', 'A connection link starts with tucano://connect (or is the browser link with ?code=) and comes from the server.')
  }
}

// A notification a server's page hands the app (src/preload/server.ts), to show as the app's own.
// The page is the server's, which could be anyone's: only text of a sane size, ids of the shape
// the core makes, and nothing else comes through.
export interface ServerNote {
  title: string
  body: string
  conversationId?: string
  threadId?: string
  page?: 'skills' | 'connectors'
  kind?: 'approval' | 'question' | 'done'
  sound?: boolean
}
const NOTE_ID = /^[A-Za-z0-9_-]{1,80}$/
export function serverNote(raw: unknown): ServerNote | null {
  if (!raw || typeof raw !== 'object') return null
  const n = raw as Record<string, unknown>
  if (typeof n.title !== 'string' || !n.title.trim()) return null
  const id = (v: unknown): string | undefined => (typeof v === 'string' && NOTE_ID.test(v) ? v : undefined)
  const conversationId = id(n.conversationId)
  const threadId = conversationId ? id(n.threadId) : undefined
  const kind = n.kind === 'approval' || n.kind === 'question' || n.kind === 'done' ? n.kind : undefined
  return {
    title: n.title.slice(0, 200),
    body: typeof n.body === 'string' ? n.body.slice(0, 500) : '',
    ...(conversationId ? { conversationId } : {}),
    ...(threadId ? { threadId } : {}),
    ...(n.page === 'skills' || n.page === 'connectors' ? { page: n.page } : {}),
    ...(kind ? { kind } : {}),
    ...(typeof n.sound === 'boolean' ? { sound: n.sound } : {})
  }
}

// Where a server's page in the desktop app can take the person, from its own workspace menu: one
// of this computer's workspaces, or a server (that one, or another). The page gets the names and
// ids only (DesktopPlaces), and what it asks for comes through here, so nothing else does.
export type Place = { kind: 'workspace'; id: string } | { kind: 'server'; id: string }
export interface DesktopPlaces {
  workspaces: { id: string; name: string }[] // this computer's
  servers: { id: string; name: string; open: boolean }[] // open: the one on screen
}
const PLACE_ID = /^[A-Za-z0-9-]{1,64}$/ // workspaces: uuid7; servers: randomUUID
export function placeOf(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Record<string, unknown>
  if ((p.kind !== 'workspace' && p.kind !== 'server') || typeof p.id !== 'string' || !PLACE_ID.test(p.id)) return null
  return { kind: p.kind, id: p.id }
}

// A server's page that didn't load (the computer just woke, the network is still coming back, the
// server is restarting): tried again by itself, sooner first, then every 30 s at most.
export const retryIn = (attempt: number): number => [1, 2, 3, 5, 8, 13, 20][attempt] ?? 30

// After this long still not loading, the page stops saying it's reconnecting and says the server
// didn't answer (the network or the server is really down, not just waking up).
export const CALM_MS = 30_000

// What that window shows meanwhile. The first seconds, that it's reconnecting (what a wake looks
// like, nothing to do); after CALM_MS, that the server didn't answer. Both try again by themselves
// and link to try now, at the same address.
export function unreachablePage(name: string, origin: string, url: string, seconds: number, long: boolean): string {
  const esc = (t: string): string => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  const again = onServer(url, origin) ? url : `${origin}/`
  const title = long ? L(`O Tucano em ${name} não respondeu`, `The Tucano at ${name} didn't answer`) : L(`Reconectando ao Tucano em ${name}…`, `Reconnecting to the Tucano at ${name}…`)
  const text = long
    ? L(`Confira a internet e se o servidor está no ar. Tento de novo sozinho em ${seconds} s.`, `Check the internet and whether the server is up. Trying again by itself in ${seconds} s.`)
    : L('A página volta sozinha assim que a conexão voltar.', 'The page comes back by itself as soon as the connection does.')
  return `<!doctype html><meta charset="utf-8"><title>Tucano</title><style>body{font:15px system-ui;margin:0;display:grid;place-items:center;height:100vh;background:#f6f3ee;color:#1d1a16}@media(prefers-color-scheme:dark){body{background:#1a1917;color:#f1ece4}}main{max-width:440px;padding:24px}p{opacity:.75;line-height:1.5}a{color:inherit;font-weight:600}</style><main><h2>${esc(title)}</h2><p>${esc(text)}</p><p><a href="${esc(again)}">${esc(L('Tentar agora', 'Try now'))}</a></p>${long ? `<p><small>${esc(url)}</small></p>` : ''}</main>`
}
