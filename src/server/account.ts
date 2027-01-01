import { createPublicKey, randomBytes, verify } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { accountEmail } from '../shared/account-email'
import { inLang, L, langOf, type Lang } from '../shared/lang'
import type { Person } from '../shared/types'
import { BASE_HEADERS } from './guard'
import { browserName, deviceLabel } from './pair-codes'
import { cookieFor, htmlPage, shell } from './pair-http'
import { esc } from './people'

// Signing in to this server with the Tucano account (site/conta.js, site/entrar.html): a browser that
// isn't signed in goes to tucano.sh's sign-in, which comes back to /conta/volta with a ticket (the
// person's email, signed by tucano.sh, good for two minutes and for this server only). The ticket
// becomes a key of that device's own, as a pair code does. The way back also brings someone in with
// an invite made for their email, and confirms the email of someone already signed in.

// The owner's email: `server.js email <address>` writes it to a file (it wins), else TUCANO_OWNER_EMAIL
// (the hosted Tucano's, from the purchase). `replace`: the file was written on purpose, so it may change
// an email the owner already has.
export function ownerEmail(dir: string, write?: string): { email: string; replace: boolean } | undefined {
  const file = join(dir, 'owner-email')
  if (write !== undefined) {
    const email = accountEmail(write)
    if (!email) throw new Error(L('core.people.invalidEmail'))
    writeFileSync(file, email + '\n', { mode: 0o600 })
  }
  const replace = existsSync(file)
  const email = accountEmail(replace ? readFileSync(file, 'utf8') : process.env['TUCANO_OWNER_EMAIL'])
  return email ? { email, replace } : undefined
}

// Tickets, checked: the signature (tucano.sh's public key, or TUCANO_ACCOUNT_KEY), this server as its
// audience, the sign-in it was asked for (`st`, the state this server made for one browser: a ticket
// read from an address bar or a log opens nothing anywhere else), the two minutes, and each one used once.
export class Tickets {
  private used = new Map<string, number>()

  take(ticket: string, origin: string, state: string, now = Math.floor(Date.now() / 1000)): string | undefined {
    const [data, sig, extra] = ticket.split('.')
    if (!data || !sig || extra !== undefined || !/^[\w-]+$/.test(data) || !/^[\w-]{86}$/.test(sig)) return
    try {
      const x = process.env['TUCANO_ACCOUNT_KEY'] ?? 'sQDNxfOBIf_YGjvDWQ6GDsCV_z87NyC1zPBzl5MVUS0'
      const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' })
      const signature = Buffer.from(sig, 'base64url')
      if (signature.toString('base64url') !== sig || !verify(null, Buffer.from(data), key, signature)) return
      const { v, aud, st, exp, iat, email, jti } = JSON.parse(Buffer.from(data, 'base64url').toString())
      if (v !== 1 || aud !== origin || !state || st !== state || !Number.isSafeInteger(iat) || exp !== iat + 120 || exp <= now || iat > now + 60) return
      if (!email || accountEmail(email) !== email || typeof jti !== 'string' || !/^[\w-]{22,}$/.test(jti)) return
      for (const [id, until] of this.used) if (until <= now) this.used.delete(id)
      if (this.used.has(jti)) return
      this.used.set(jti, exp)
      return email
    } catch {
      return
    }
  }
}

// The browser's language, for a page shown before we know which sign-in it was.
const pageLangOf = (req: IncomingMessage): Lang => langOf(String(req.headers['accept-language'] ?? '').split(',')[0]?.split(';')[0]?.trim() || 'pt')

type Purpose = { type: 'entrar' } | { type: 'vincular'; person: string } | { type: 'convite'; code: string; name: string; about?: string; email: string }
type Pending = { purpose: Purpose; lang: Lang; until: number; ip: string }
const headers = { ...BASE_HEADERS, 'cache-control': 'no-store' }
const MAX_PENDING = 5000
// The state in a ticket that only asks whether an email is in this Tucano (site/tucanos.js). A sign-in's is random and
// longer, so neither ticket passes for the other.
const ASKS = 'participo'
// Per address, so one caller can't fill every slot and keep the whole team out for 15 minutes.
const MAX_PENDING_PER_IP = 20

// Where the Tucano account signs people in: TUCANO_ACCOUNT_SITE (a local one, for tests), else tucano.sh.
export const accountSite = (): string => process.env['TUCANO_ACCOUNT_SITE'] || 'https://tucano.sh'

// A browser opening the page without being signed in: it goes to the sign-in. A program (the phone,
// /rpc, JSON) keeps its 401, and the links that sign in by themselves (token, pair code, invite) stay.
export function accountNavigation(req: IncomingMessage, url: URL): boolean {
  return process.env['TUCANO_ACCOUNT'] === 'on' && req.method === 'GET' && ['/', '/index.html'].includes(url.pathname) &&
    /text\/html/i.test(req.headers.accept ?? '') && !/application\/json/i.test(req.headers.accept ?? '') &&
    !['token', 'code', 'invite'].some((key) => url.searchParams.has(key))
}

// Each sign-in started here waits under a random state, in memory and in a cookie of this browser, for
// 15 minutes: the way back must bring the same state to the same browser.
export class Accounts {
  private pending = new Map<string, Pending>()
  private tickets = new Tickets()

  constructor(
    private origin: string,
    private team: () => string,
    private ask: <T>(msg: Record<string, unknown>) => Promise<T | undefined>,
    private ipOf: (req: IncomingMessage) => string = () => ''
  ) {}

  private cookie(req: IncomingMessage, nonce = ''): string {
    const secure = this.origin.startsWith('https:') || req.headers['x-forwarded-proto'] === 'https'
    return `tucano_estado=${nonce}; HttpOnly; SameSite=Lax; Path=/conta; Max-Age=${nonce ? 900 : 0}${secure ? '; Secure' : ''}`
  }

  // undefined: too many sign-ins waiting. A new one is turned away rather than pushing out one that is
  // half way (opening the page costs nothing, so a flood of them would end everyone else's sign-in).
  private prepare(req: IncomingMessage, res: ServerResponse, lang: Lang, purpose: Purpose): URL | undefined {
    const now = Date.now()
    for (const [key, entry] of this.pending) if (entry.until <= now) this.pending.delete(key)
    if (this.pending.size >= MAX_PENDING) return undefined
    const ip = this.ipOf(req)
    let mine = 0
    if (ip) for (const entry of this.pending.values()) if (entry.ip === ip && ++mine >= MAX_PENDING_PER_IP) return undefined
    const estado = randomBytes(32).toString('base64url')
    this.pending.set(estado, { purpose, lang, until: now + 900_000, ip })
    res.setHeader('set-cookie', this.cookie(req, estado))
    const url = new URL(lang === 'en' ? '/en/sign-in/' : '/entrar/', accountSite())
    url.search = new URLSearchParams({ para: this.origin, volta: this.origin + '/conta/volta', estado, ...(this.team() ? { nome: this.team() } : {}) }).toString()
    if (purpose.type === 'convite') {
      url.searchParams.set('email', purpose.email)
      url.searchParams.set('fixo', '1')
    }
    // What comes back is tied to someone already in: the sign-in page shows the account and waits for a yes.
    if (purpose.type === 'vincular') url.searchParams.set('confirmar', '1')
    return url
  }

  start(req: IncomingMessage, res: ServerResponse, lang: Lang, purpose: Purpose): void {
    const url = this.prepare(req, res, lang, purpose)
    if (!url) return void res.writeHead(503, { ...headers, 'retry-after': '60', 'content-type': 'text/plain; charset=utf-8' }).end(inLang(lang, () => L('server.account.busy')))
    res.writeHead(302, { ...headers, location: url.href }).end()
  }

  // "Your Tucanos" on tucano.sh asks each Tucano whether an email is still in it, every time the list opens. Only
  // tucano.sh can sign the question, and the answer is this Tucano's name, the person's role and how many they are.
  async member(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (status: number, value: unknown): void => void res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(value))
    if (req.method !== 'POST') return reply(405, { error: 'POST' })
    let text = ''
    for await (const chunk of req) if ((text += chunk).length > 4096) return reply(413, { error: 'too large' })
    let ticket: unknown
    try {
      ticket = (JSON.parse(text) as { bilhete?: unknown } | null)?.bilhete
    } catch {}
    const email = typeof ticket === 'string' ? this.tickets.take(ticket, this.origin, ASKS) : undefined
    if (!email) return reply(403, { error: 'ticket' })
    // No answer from the core isn't a no: a no takes this Tucano out of the person's list.
    const found = await this.ask<{ name: string; role: string; people: number } | null>({ type: 'membership', email })
    if (found === undefined) return reply(503, { error: 'busy' })
    reply(200, found ? { member: true, ...found } : { member: false })
  }

  // `person`, `device`: who is signed in on this browser already, and with which key (its hash).
  async finish(req: IncomingMessage, res: ServerResponse, url: URL, person?: string, device?: string): Promise<void> {
    const state = url.searchParams.get('estado') ?? ''
    const cookie = /(?:^|;\s*)tucano_estado=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
    res.setHeader('set-cookie', this.cookie(req))
    const entry = state === cookie && this.pending.get(state)
    // Late (past 15 minutes), from another browser, or a ticket that doesn't hold: a page that offers to
    // start again. Never a redirect by itself: a ticket that keeps failing would loop through tucano.sh.
    const again = (lang: Lang): void =>
      htmlPage(res, inLang(lang, () => shell(`<h2>${esc(L('server.account.failed'))}</h2><p>${esc(L('server.account.failedWhy'))}</p><a class="go" href="/">${esc(L('server.account.retry'))}</a>`)), 403)
    if (!entry || entry.until <= Date.now()) return again(pageLangOf(req))
    this.pending.delete(state)
    const { lang, purpose } = entry
    const email = this.tickets.take(url.searchParams.get('bilhete') ?? '', this.origin, state)
    if (!email) return again(lang)

    const refused = (message: string): void => {
      const retry = this.prepare(req, res, lang, purpose)
      retry?.searchParams.set('trocar', '1')
      htmlPage(res, inLang(lang, () => shell(`<h2>${esc(message)}</h2><p>${esc(email)}</p><a class="go" href="${esc(retry?.href ?? '/')}">${esc(L('server.account.switch'))}</a><p>${esc(L('server.account.ask'))}</p>`)), 403)
    }
    let key: string | undefined
    if (purpose.type === 'vincular') {
      if (person !== purpose.person) return void res.writeHead(403, headers).end()
      const result = await this.ask<{ ok?: boolean; error?: string }>({ type: 'link-email', person, email, lang, ...(device ? { device } : {}) })
      if (!result?.ok) return refused(result?.error ?? inLang(lang, () => L('core.people.emailTaken')))
    } else if (purpose.type === 'convite') {
      if (email !== purpose.email) return refused(inLang(lang, () => L('core.people.wrongEmail')))
      const result = await this.ask<{ key?: string; error?: string }>({ ...purpose, type: 'join', lang })
      if (result?.error) {
        const href = '/?invite=' + encodeURIComponent(purpose.code) + '&lang=' + lang
        return htmlPage(res, shell(`<p>${esc(result.error)}</p><a class="go" href="${esc(href)}">${esc(inLang(lang, () => L('server.account.back')))}</a>`), 400)
      }
      key = result?.key
    } else {
      const found = await this.ask<Person>({ type: 'person-by-email', email })
      if (!found) return refused(inLang(lang, () => L('server.account.unknown', { team: this.team() || new URL(this.origin).host })))
      const label = deviceLabel(browserName(req.headers['user-agent'] ?? ''), 'browser')
      key = (await this.ask<{ key?: string }>({ type: 'device-key', person: found.id, label, email }))?.key
    }
    if (purpose.type !== 'vincular' && !key) return void res.writeHead(503, headers).end()
    if (key) res.setHeader('set-cookie', [this.cookie(req), cookieFor(req, key)])
    res.writeHead(302, { ...headers, location: '/' }).end()
  }
}
