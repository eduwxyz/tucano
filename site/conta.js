// The Tucano account (supabase/migrations/0005_loja.sql, 0006_conta.sql): optional, made the first time an
// email confirms a code, no password. Nobody needs one to use Tucano or to add from the Loja; it is how
// someone publishes in the Loja (loja.js) and how a Tucano becomes theirs: when a Tucano's owner signs
// in, that Tucano is linked to the account and shows in its list. Linking copies nothing of the
// Tucano: only its name, its platform and its version come here. The app keeps the session's token;
// only its hash is stored.
//
//   POST /api/conta/codigo       { email, lang }                        sends a code
//   POST /api/conta/entrar       { email, code, name?, lang, tucano? }  → { token, account }
//        tucano = { install, name, platform, version }: the Tucano signing in, when it's its owner
//   POST /api/conta/sair         (signed in)                            signs out; a linked Tucano leaves the account
//   GET  /api/conta/eu           (signed in)                            → { account, tucanos, here }
//   POST /api/conta/desvincular  (signed in) { id }                     takes a Tucano out of the account (signs it out)
//   POST /api/conta/perfil       (signed in) { name?, links? }          the name and the handles shown on what they publish
//   POST /api/conta/bilhete      (signed in) { aud, estado? }           → { ticket }: proof of the email for one Tucano server
//   GET  /api/conta/tucanos      (signed in)                            → the hosted Tucanos this email is in (tucanos.js)
//
// Signing in to a Tucano server: the server sends the browser to tucano.sh/entrar/ (entrar.html), which
// signs in here with `web: true` (the session goes in a cookie of tucano.sh, never in the page), asks
// for a ticket for that server (its origin is `aud`) and goes back to it. The ticket is the email,
// signed with Ed25519 and good for two minutes; the server checks it with the public key built into
// the app (src/server/account.ts). A session in that cookie works on every route as a Bearer
// token does, but a POST with it must come from tucano.sh's own pages.
//
// What keeps a code from being guessed: five tries per code, each one spent before the code is looked
// at (two requests can't spend the same try); a code sent again while tries were already spent keeps
// their count and its end, so asking for another doesn't buy five more; and both asking for a code and
// trying one are limited per caller and per email. What sends mail or signs someone in takes JSON
// only, and from a browser only from tucano.sh's own pages: another site's page can't do either.
//
// Secrets: SUPABASE_SECRET_KEY, RESEND_API_KEY (sends as contato@tucano.sh), LOJA_ADMINS (the emails
// that review the Loja, comma-separated), CONTA_TICKET_KEY (the tickets' Ed25519 private key, PKCS8 PEM).

import { addPlace, myTucanos } from './tucanos.js'

const CODE_MINUTES = 10
const CODE_ATTEMPTS = 5
const SESSION_DAYS = 180
const SEEN_MINUTES = 60
const TICKET_SECONDS = 120
// __Host-: only tucano.sh itself can set it (a page on a subdomain, like a hosted Tucano's, can't plant one).
const COOKIE = '__Host-conta'
const OLD_COOKIE = 'conta' // before the prefix: cleared on the way out

export const json = (status, value, extra = {}) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } })
export const clip = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '')
export const words = (lang, pt, en) => (lang === 'en' ? en : pt)
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const INSTALL = /^[A-Za-z0-9_-]{16,64}$/
const PLATFORMS = ['mac', 'windows', 'linux', 'server']
// Handles on known networks only (src/shared/social.ts checks the same): the address is made from them.
const HANDLES = {
  x: /^[A-Za-z0-9_]{1,15}$/,
  linkedin: /^[A-Za-z0-9-]{3,100}$/,
  instagram: /^[A-Za-z0-9._]{1,30}$/,
  youtube: /^[A-Za-z0-9._-]{3,30}$/,
  github: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/,
  tiktok: /^[A-Za-z0-9._]{2,24}$/,
}
export function cleanLinks(v) {
  const out = {}
  if (!v || typeof v !== 'object') return out
  for (const [n, re] of Object.entries(HANDLES)) if (typeof v[n] === 'string' && re.test(v[n])) out[n] = v[n]
  return out
}

// ---------- Supabase ----------

function headers(env, extra = {}) {
  const key = env.SUPABASE_SECRET_KEY
  if (!key || !env.SUPABASE_URL) throw new Error('no SUPABASE_SECRET_KEY or SUPABASE_URL')
  return { apikey: key, ...(key.startsWith('eyJ') ? { authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json', ...extra }
}

export async function db(env, path, init = {}) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: headers(env, init.headers) })
  if (!r.ok) throw new Error(`supabase ${r.status}: ${(await r.text()).slice(0, 200)}`)
  const text = await r.text()
  return text ? JSON.parse(text) : null
}
export const rows = (env, path) => db(env, path)
export const insert = (env, table, row) => db(env, table, { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify(row) }).then((r) => r[0])
export const update = (env, path, patch) => db(env, path, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify(patch) })
export const remove = (env, path) => db(env, path, { method: 'DELETE' })
export const q = encodeURIComponent

// ---------- small helpers ----------

export async function allowed(limiter, request, key = '') {
  if (!limiter) return true
  const ip = request.headers.get('cf-connecting-ip') || 'none'
  return (await limiter.limit({ key: ip + key })).success
}

export async function body(request, max) {
  const length = Number(request.headers.get('content-length') || 0)
  if (length > max) return { status: 413 }
  const text = await request.text()
  if (text.length > max) return { status: 413 }
  try {
    return { value: JSON.parse(text) }
  } catch {
    return { status: 400 }
  }
}

export async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}
const randomCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
const randomToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function send(env, { to, subject, text }) {
  if (!env.RESEND_API_KEY || !to) return false
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'Tucano <contato@tucano.sh>', to: [to], subject, text }),
    })
    if (!r.ok) console.error('conta email:', r.status, (await r.text()).slice(0, 200))
    return r.ok
  } catch (e) {
    console.error('conta email:', e instanceof Error ? e.message : e)
    return false
  }
}

const admins = (env) => (env.LOJA_ADMINS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)

// The session a request carries: the app's "authorization: Bearer <token>", or the cookie tucano.sh's
// own pages sign in with.
function sessionOf(request) {
  const auth = request.headers.get('authorization') || ''
  if (auth.startsWith('Bearer ')) return { token: auth.slice(7).trim(), cookie: false }
  const m = /(?:^|;\s*)__Host-conta=([A-Za-z0-9_-]{20,100})(?:;|$)/.exec(request.headers.get('cookie') || '')
  return { token: m ? m[1] : '', cookie: true }
}

// A browser sends the cookie on any request to tucano.sh, so a change made with it must come from a
// page of tucano.sh itself (SameSite=Lax already keeps it off other sites' POSTs; this is the second lock).
const ownOrigin = (request) => request.headers.get('origin') === new URL(request.url).origin
const ownPage = (request) => request.method === 'GET' || ownOrigin(request)

// Asking for a code and trying one need no session, so the cookie's lock doesn't cover them. A page of
// another site can make a browser POST here without asking first (a form, or a fetch with a plain
// content type), which would send mail in someone's name or sign the browser in to an account of the
// attacker's. So: JSON only (a page can't send that across sites unasked), and a browser's request
// (it says its Origin) only from tucano.sh. The app has no Origin.
function foreign(request) {
  const origin = request.headers.get('origin')
  if (origin !== null && !ownOrigin(request)) return true
  return !/^application\/json\b/i.test(request.headers.get('content-type') || '')
}

export const sessionCookie = (token, days = SESSION_DAYS) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${token ? days * 86_400 : 0}`

// The account behind the request's session (see sessionOf), or null. A linked Tucano's last visit is
// noted at most once an hour, so the account's list says when each Tucano was last seen.
export async function signedIn(request, env) {
  const { token, cookie } = sessionOf(request)
  if (!token || token.length > 100) return null
  if (cookie && !ownPage(request)) return null
  const hash = await sha256(token)
  const found = await rows(env, `account_sessions?token_hash=eq.${hash}&select=account,tucano,expires_at,accounts(id,email,name,banned,links)`)
  const s = found?.[0]
  if (!s || new Date(s.expires_at) < new Date() || s.accounts?.banned) return null
  if (s.tucano) {
    const before = new Date(Date.now() - SEEN_MINUTES * 60_000).toISOString()
    await update(env, `account_tucanos?id=eq.${s.tucano}&last_seen_at=lt.${q(before)}`, { last_seen_at: new Date().toISOString() }).catch(() => {})
  }
  return { ...s.accounts, admin: admins(env).includes(s.accounts.email), hash, tucano: s.tucano || null }
}
export const pub = (a) => ({ name: a.name || null, email: a.email, admin: !!a.admin, links: cleanLinks(a.links) })

// The Tucano signing in, as the app describes it; null when it's absent or doesn't look right.
export function tucanoOf(t) {
  if (!t || typeof t !== 'object' || !INSTALL.test(t.install || '') || !PLATFORMS.includes(t.platform)) return null
  const name = clip(t.name, 60)
  if (!name) return null
  return { install: t.install, name, platform: t.platform, version: clip(t.version, 30) || null }
}

// ---------- the routes ----------

async function code(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  if (foreign(request)) return json(403, { error: 'origin' })
  const b = (await body(request, 2048)).value
  const lang = b?.lang === 'en' ? 'en' : 'pt'
  const email = clip(b?.email, 254).toLowerCase()
  if (!EMAIL.test(email)) return json(400, { error: words(lang, 'Esse e-mail não parece certo.', "That email doesn't look right.") })
  // Per caller and, tighter, per address: one code a minute to the same inbox, so nobody fills someone
  // else's inbox with codes. The site's own limits are all there is in front of this route (no
  // browser challenge: servers and apps call it).
  if (!(await allowed(env.LOJA_LIMIT, request, ':code')) || (env.CODE_LIMIT && !(await env.CODE_LIMIT.limit({ key: email })).success))
    return json(429, { error: words(lang, 'Muitos pedidos de código. Espere um minuto.', 'Too many code requests. Wait a minute.') })
  const banned = await rows(env, `accounts?email=eq.${q(email)}&select=banned`)
  if (banned?.[0]?.banned) return json(200, { ok: true }) // says nothing about who is banned
  // Another code while the last one still stands and tries were spent on it: the count and the end
  // stay, so a new code is not five more tries. With no try spent, it is a fresh ten minutes.
  const last = (await rows(env, `account_codes?email=eq.${q(email)}&select=attempts,expires_at`))?.[0]
  const left = last ? new Date(last.expires_at) - Date.now() : 0
  const spent = left > 0 && last.attempts > 0
  const waitMinutes = Math.max(1, Math.ceil(left / 60_000))
  if (spent && last.attempts >= CODE_ATTEMPTS)
    return json(429, { error: words(lang, `Muitas tentativas com o código errado. Espere ${waitMinutes} min e peça outro.`, `Too many tries with the wrong code. Wait ${waitMinutes} min and ask for another.`) })
  const c = randomCode()
  const code_hash = await sha256(email + ':' + c)
  if (spent) await update(env, `account_codes?email=eq.${q(email)}`, { code_hash })
  else await db(env, 'account_codes?on_conflict=email', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ email, code_hash, attempts: 0, expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString() }) })
  const minutes = spent ? waitMinutes : CODE_MINUTES
  const sent = await send(env, {
    to: email,
    subject: words(lang, `Seu código do Tucano: ${c}`, `Your Tucano code: ${c}`),
    text: words(lang, `Seu código pra entrar na sua conta do Tucano é ${c}.\n\nEle vale por ${minutes} min. Se não foi você que pediu, é só ignorar este e-mail.`, `Your code to sign in to your Tucano account is ${c}.\n\nIt works for ${minutes} min. If you didn't ask for it, just ignore this email.`),
  })
  if (!sent) return json(502, { error: words(lang, 'Não deu pra mandar o e-mail agora. Tente de novo.', "Couldn't send the email just now. Try again.") })
  return json(200, { ok: true })
}

// Links a Tucano to the account: one account at a time, so a Tucano signed in with another account moves.
async function link(env, account, tucano) {
  const row = { account: account.id, ...tucano, last_seen_at: new Date().toISOString() }
  const saved = await db(env, 'account_tucanos?on_conflict=install', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(row) })
  return saved?.[0]?.id || null
}

async function enter(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  if (foreign(request)) return json(403, { error: 'origin' })
  const b = (await body(request, 2048)).value
  const lang = b?.lang === 'en' ? 'en' : 'pt'
  // The cookie is for tucano.sh's own page, which always says where it is.
  if (b?.web === true && !ownOrigin(request)) return json(403, { error: 'origin' })
  const email = clip(b?.email, 254).toLowerCase()
  const typed = clip(b?.code, 12).replace(/\D/g, '')
  const wrong = json(400, { error: words(lang, 'Código errado ou vencido. Peça outro.', 'Wrong or expired code. Ask for another.') })
  if (!EMAIL.test(email) || typed.length !== 6) return wrong
  if (!(await allowed(env.LOJA_LIMIT, request, ':enter')) || !(await allowed(env.LOJA_LIMIT, new Request('https://x', { headers: { 'cf-connecting-ip': email } }), ':enter')))
    return json(429, { error: words(lang, 'Muitas tentativas. Espere um minuto.', 'Too many tries. Wait a minute.') })
  const found = (await rows(env, `account_codes?email=eq.${q(email)}&select=attempts,expires_at`))?.[0]
  if (!found || new Date(found.expires_at) < new Date() || found.attempts >= CODE_ATTEMPTS) return wrong
  // The try is spent first, and only if nobody spent it meanwhile (the count is still the one read):
  // tries sent at the same time can't all be looked at as the first one. Whoever loses that is refused.
  const tried = (await update(env, `account_codes?email=eq.${q(email)}&attempts=eq.${found.attempts}`, { attempts: found.attempts + 1 }))?.[0]
  if (!tried || (await sha256(email + ':' + typed)) !== tried.code_hash) return wrong
  await remove(env, `account_codes?email=eq.${q(email)}`)
  let account = (await rows(env, `accounts?email=eq.${q(email)}&select=*`))?.[0]
  const name = clip(b?.name, 60)
  if (!account) account = await insert(env, 'accounts', { email, ...(name ? { name } : {}) })
  else if (name && name !== account.name) account = (await update(env, `accounts?id=eq.${account.id}`, { name }))[0]
  if (account.banned) return wrong
  const tucano = tucanoOf(b?.tucano)
  const linked = tucano ? await link(env, account, tucano) : null
  const token = randomToken()
  await insert(env, 'account_sessions', { token_hash: await sha256(token), account: account.id, ...(linked ? { tucano: linked } : {}), expires_at: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString() })
  const shown = pub({ ...account, admin: admins(env).includes(email) })
  // tucano.sh's own sign-in page: the session goes in the cookie, and the page never sees it.
  if (b?.web === true) return json(200, { account: shown }, { 'set-cookie': sessionCookie(token) })
  return json(200, { token, account: shown })
}

// Signing out of a linked Tucano takes it out of the account too: a Tucano nobody is signed in on isn't anybody's.
// POST only: a link or a picture on another site must not sign anyone out.
async function leave(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  const me = await signedIn(request, env)
  if (me?.tucano) await remove(env, `account_tucanos?id=eq.${me.tucano}&account=eq.${me.id}`)
  if (me) await remove(env, `account_sessions?token_hash=eq.${me.hash}`)
  const out = json(200, { ok: true }, { 'set-cookie': sessionCookie('') })
  out.headers.append('set-cookie', `${OLD_COOKIE}=; Path=/api/conta; HttpOnly; Secure; SameSite=Lax; Max-Age=0`)
  return out
}

// ---------- tickets: the email, signed, for one Tucano server ----------

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// A server's origin as URL writes one (https://kobi.pro.tucano.sh, http://127.0.0.1:7337: lower case,
// no default port), or null: a path, a query or a login in it is not an origin.
export function audOf(v) {
  if (typeof v !== 'string' || v.length > 300) return null
  try {
    const u = new URL(v)
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null
    return u.origin
  } catch {
    return null
  }
}

let signer = null
async function ticketKey(env) {
  if (!env.CONTA_TICKET_KEY) throw new Error('no CONTA_TICKET_KEY')
  if (signer?.pem !== env.CONTA_TICKET_KEY) {
    const der = Uint8Array.from(atob(env.CONTA_TICKET_KEY.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0))
    signer = { pem: env.CONTA_TICKET_KEY, key: await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']) }
  }
  return signer.key
}

// payload.signature, both base64url: the payload is { v, email, aud, iat, exp, jti, st?, name? }.
// `st`: the sign-in the server started (its `estado`), so the ticket is good for that one only: read
// from an address bar or a log, it opens nothing in another browser.
export async function makeTicket(env, { email, aud, name, st }, now = Date.now()) {
  const iat = Math.floor(now / 1000)
  const payload = { v: 1, email, aud, iat, exp: iat + TICKET_SECONDS, jti: randomToken().slice(0, 32), ...(st ? { st } : {}), ...(name ? { name } : {}) }
  const head = b64u(new TextEncoder().encode(JSON.stringify(payload)))
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, await ticketKey(env), new TextEncoder().encode(head)))
  return `${head}.${b64u(signature)}`
}

async function ticket(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  const b = (await body(request, 1024)).value
  const aud = audOf(b?.aud)
  if (!aud) return json(400, { error: 'aud' })
  const st = typeof b?.estado === 'string' && /^[\w-]{20,200}$/.test(b.estado) ? b.estado : undefined
  if (!(await allowed(env.LOJA_LIMIT, request, ':ticket'))) return json(429, { error: 'wait' })
  const made = await makeTicket(env, { email: me.email, aud, name: me.name, st })
  // Somewhere to ask later ("Your Tucanos"): that Tucano says then whether this email is in it.
  await addPlace(env, me.email, aud)
  return json(200, { ticket: made })
}

async function whoami(request, env) {
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  const tucanos = await rows(env, `account_tucanos?account=eq.${me.id}&select=id,name,platform,version,linked_at,last_seen_at&order=last_seen_at.desc`)
  return json(200, { account: pub(me), tucanos: tucanos || [], here: me.tucano })
}

async function unlink(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  const b = (await body(request, 1024)).value
  if (!UUID.test(b?.id || '')) return json(400, { error: 'id' })
  // Its sessions go with it (on delete cascade): that Tucano is signed out the next time it asks.
  await remove(env, `account_tucanos?id=eq.${b.id}&account=eq.${me.id}`)
  return json(200, { ok: true })
}

async function profile(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  const b = (await body(request, 2048)).value
  const patch = { links: cleanLinks(b?.links) }
  const name = clip(b?.name, 60)
  if (name) patch.name = name
  const saved = (await update(env, `accounts?id=eq.${me.id}`, patch))?.[0] || { ...me, ...patch }
  return json(200, { account: pub({ ...saved, admin: me.admin }) })
}

const ROUTES = { codigo: code, entrar: enter, sair: leave, eu: whoami, desvincular: unlink, perfil: profile, bilhete: ticket, tucanos: myTucanos }

export async function conta(request, env) {
  const name = new URL(request.url).pathname.slice('/api/conta/'.length)
  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null
  if (!route) return json(404, { error: 'not found' })
  try {
    return await route(request, env)
  } catch (e) {
    console.error('conta', name, e instanceof Error ? e.message : e)
    return json(502, { error: 'Tucano: tente de novo em instantes.' })
  }
}
