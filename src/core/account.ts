// The Tucano account's network boundary (site/conta.js). Optional: nothing in Tucano needs it but
// publishing in the Loja. Each person in this workspace signs in on their own, and the session stays
// encrypted in the core: no window ever sees the token. When the person signing in is this Tucano's
// owner, the Tucano is linked to the account: only a random id made for this, a name, the platform
// and the version go to tucano.sh. Agents, conversations, memories and keys never do.
import { randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import type { AccountState, LinkedTucano, TucanoPlatform } from '../shared/account'
import { L } from '../shared/lang'
import { cleanLinks, type SocialLinks } from '../shared/social'
import type { StoreAccount, StoreLang } from '../shared/store-data'
import type { Db } from './db'
import type { Cipher } from './secrets'

// TUCANO_STORE_URL (…/api/loja/) points the account and the Loja at another server (a local one, for
// screenshots and manual tests): the account is its sibling, …/api/conta/.
export const API = (() => {
  const store = process.env['TUCANO_STORE_URL']
  return store ? new URL('../', store.endsWith('/') ? store : store + '/').href : 'https://tucano.sh/api/'
})()
export const sessionKey = (person: string): string => `accountSession:${person}`
export const INSTALL_KEY = 'accountInstall'
const NAME_MAX = 60 // what tucano.sh keeps of a Tucano's name
const PLATFORMS: TucanoPlatform[] = ['mac', 'windows', 'linux', 'server']

const unavailable = (): Error => new Error(L('core.account.couldntReachTucanoShCheck'))
export const signInAgain = (): Error => new Error(L('core.account.signInToYourTucanoAccount'))

export function accountOf(a: StoreAccount): StoreAccount {
  if (typeof a?.email !== 'string' || (a.name !== null && typeof a.name !== 'string')) throw unavailable()
  const links = cleanLinks(a.links)
  return { email: a.email, name: a.name, admin: a.admin === true, ...(Object.keys(links).length ? { links } : {}) }
}

function tucanoOf(t: Record<string, unknown>, here: unknown): LinkedTucano {
  const { id, name, platform, version, linked_at: linkedAt, last_seen_at: lastSeenAt } = t ?? {}
  if (typeof id !== 'string' || typeof name !== 'string' || !PLATFORMS.includes(platform as TucanoPlatform) || (version !== null && typeof version !== 'string')
    || typeof linkedAt !== 'string' || typeof lastSeenAt !== 'string') throw unavailable()
  return { id, name, platform: platform as TucanoPlatform, version: version as string | null, linkedAt, lastSeenAt, here: id === here }
}

// What a raw answer was: the routes say what each status means for them.
export interface Answer { status: number; result: Record<string, unknown> | null }

export class Account {
  constructor(private deps: {
    db: Pick<Db, 'meta' | 'setMeta' | 'ownerId'>
    cipher: Cipher
    fetch?: typeof fetch // absent with fake engines
    server: boolean // a Tucano server: its name is the workspace's, not the computer's
    version: string
    workspace: () => string // the workspace's name, for the list
  }) {}

  // This Tucano as the account's list shows it. The id is random and made for this only: it isn't the
  // usage telemetry's install id, so an account never ties to the usage counts.
  private tucano(): { install: string; name: string; platform: TucanoPlatform; version: string } {
    let install = this.deps.db.meta(INSTALL_KEY)
    if (!install) {
      install = randomBytes(18).toString('base64url')
      this.deps.db.setMeta(INSTALL_KEY, install)
    }
    const platform: TucanoPlatform = this.deps.server ? 'server' : process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux'
    // A Mac's host name is its computer name with hyphens (MacBook-Pro-de-Ana.local): spaces read as the name.
    const host = hostname().replace(/\.(local|lan|home)$/i, '').trim()
    const computer = platform === 'mac' ? host.replace(/-/g, ' ') : host
    const workspace = this.deps.workspace().trim()
    // Up to 60 characters, cut from the computer's name: a long one (a cloud Mac's) would otherwise
    // take the workspace's out of it, and that's the part that tells two Tucanos of one person apart.
    const room = NAME_MAX - workspace.length - 3
    const both = room > 0 ? `${computer.slice(0, room).trim()} · ${workspace}` : workspace
    const name = (this.deps.server ? workspace || computer : workspace && computer ? both : computer || workspace) || 'Tucano'
    return { install, name: name.slice(0, NAME_MAX), platform, version: this.deps.version.slice(0, 30) }
  }

  // A call to tucano.sh (path: 'conta/eu', 'loja/minhas'…), signed in as the person when given. A 401
  // forgets the session: it expired, it was signed out elsewhere, or this Tucano left the account.
  async request(path: string, body?: unknown, person?: string, failed: () => Error = unavailable): Promise<Answer> {
    const { db, cipher, fetch } = this.deps
    if (!fetch) throw failed()
    const key = person && sessionKey(person)
    const sealed = key && db.meta(key)
    if (person && !sealed) throw signInAgain()
    // A session this computer can no longer open (the keychain changed, or a copy made elsewhere) is a
    // sign-out, not a network problem.
    let token: string | undefined
    try {
      token = sealed ? await cipher.decrypt(sealed) : undefined
    } catch {
      if (key && db.meta(key) === sealed) db.setMeta(key, '')
      throw signInAgain()
    }
    let response: Response
    let result
    try {
      response = await fetch(API + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20_000),
        redirect: 'error'
      })
      result = await response.json()
    } catch {
      throw failed()
    }
    if (response.status === 401 && key) {
      if (db.meta(key) === sealed) db.setMeta(key, '')
      throw signInAgain()
    }
    if (response.status === 429) throw new Error(L('core.account.tooManyRequestsWaitAMinute'))
    return { status: response.status, result: result && typeof result === 'object' ? result : null }
  }

  private async ask(path: string, body?: unknown, person?: string): Promise<Record<string, unknown>> {
    const { status, result } = await this.request(path, body, person)
    // The sign-in's own words (a wrong code, an email that doesn't look right) are already the person's.
    if (status === 400 && typeof result?.['error'] === 'string') throw new Error(result['error'])
    if (status < 200 || status > 299 || !result) throw unavailable()
    return result
  }

  signedIn(person: string): boolean {
    return !!this.deps.db.meta(sessionKey(person))
  }

  async code(email: string, lang: StoreLang): Promise<void> {
    await this.ask('conta/codigo', { email, lang })
  }

  // Signing in. Only the Tucano's owner brings the Tucano into the account; someone else on a team's
  // server signs in for themselves.
  async enter(person: string, email: string, code: string, lang: StoreLang, name?: string): Promise<StoreAccount> {
    const owner = person === this.deps.db.ownerId()
    const r = await this.ask('conta/entrar', { email, code, lang, name, ...(owner ? { tucano: this.tucano() } : {}) })
    const account = accountOf(r['account'] as StoreAccount)
    if (typeof r['token'] !== 'string' || !r['token']) throw unavailable()
    this.deps.db.setMeta(sessionKey(person), await this.deps.cipher.encrypt(r['token']))
    return account
  }

  async state(person: string): Promise<AccountState | null> {
    if (!this.signedIn(person)) return null
    try {
      const r = await this.ask('conta/eu', undefined, person)
      const here = r['here']
      const tucanos = Array.isArray(r['tucanos']) ? r['tucanos'].map((t) => tucanoOf(t, here)).sort((a, b) => Number(b.here) - Number(a.here)) : []
      return { account: accountOf(r['account'] as StoreAccount), tucanos, linked: tucanos.some((t) => t.here) }
    } catch (e) {
      if (!this.signedIn(person)) return null
      throw e
    }
  }

  // Signs out here even if tucano.sh is out of reach. A linked Tucano leaves the account with it.
  async leave(person: string): Promise<void> {
    const remote = this.ask('conta/sair', {}, person)
    this.deps.db.setMeta(sessionKey(person), '')
    await remote.catch(() => {})
  }

  // The name and the handles shown on what they publish: only known networks' handles are kept.
  async profile(person: string, name: string | undefined, links: SocialLinks): Promise<StoreAccount> {
    const r = await this.ask('conta/perfil', { ...(name?.trim() ? { name: name.trim() } : {}), links: cleanLinks(links) }, person)
    return accountOf(r['account'] as StoreAccount)
  }

  // Takes a Tucano out of the account: it is signed out there. This one, too, when it's the one taken out.
  async unlink(person: string, id: string): Promise<AccountState | null> {
    await this.ask('conta/desvincular', { id }, person)
    return this.state(person)
  }
}
