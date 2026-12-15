// The Loja's only network boundary. Only the public catalog goes to every window. A publisher's
// session belongs to one person in this workspace and stays encrypted in the core.
import { L } from '../shared/lang'
import { setStore } from '../shared/store'
import { checkItem } from '../shared/store-check'
import { fromData, publicData, STORE_CATEGORIES, type StoreAccount, type StoreEntry, type StoreLang, type StorePublication, type StoreSubmission } from '../shared/store-data'
import type { Db } from './db'
import type { Cipher } from './secrets'

// TUCANO_STORE_URL points the Loja at another server (a local one, for screenshots and manual tests).
const ENDPOINT = process.env['TUCANO_STORE_URL'] || 'https://tucano.sh/api/loja/'
const CATALOG = 'storeCatalog'
const sessionKey = (person: string): string => `storeSession:${person}`
const copyKey = (person: string, slug: string): string => `storeSubmission:${person}:${slug}`
const unavailable = (): Error => new Error(L('core.store.unavailable'))
const signIn = (): Error => new Error(L('core.store.signIn'))
const slugOk = (s: string): boolean => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,59}$/.test(s)

function catalog(items: StoreEntry[]): StoreEntry[] {
  const slugs = new Set<string>()
  return items.map(({ slug, kind, official, verified, featured, installs, author, version, lang, category, data }) => {
    if (!slugOk(slug) || slugs.has(slug) || data.kind !== kind || !Number.isInteger(version) || version < 1 || !Number.isFinite(installs)
      || (author !== null && typeof author !== 'string') || typeof official !== 'boolean' || typeof featured !== 'boolean' || typeof verified !== 'boolean'
      || !STORE_CATEGORIES.includes(category) || (lang !== 'pt' && lang !== 'en')) throw unavailable()
    slugs.add(slug)
    return { slug, kind, official, verified, featured, installs, author, version, lang, category, data: publicData(data) }
  })
}

function accountOf(a: StoreAccount): StoreAccount {
  if (typeof a?.email !== 'string' || (a.name !== null && typeof a.name !== 'string')) throw unavailable()
  return { email: a.email, name: a.name, admin: a.admin === true }
}

export class OnlineStore {
  items: StoreEntry[] = []

  constructor(private deps: {
    db: Pick<Db, 'meta' | 'setMeta'>
    cipher: Cipher
    changed: (items: StoreEntry[]) => void
    install: () => string | undefined
    fetch?: typeof fetch // absent with fake engines
  }) {
    try {
      this.items = catalog(JSON.parse(deps.db.meta(CATALOG) ?? '[]'))
    } catch {
      // An unreadable cache leaves the bundled items until the next successful refresh.
    }
    setStore(this.items.map(fromData))
  }

  start(): void {
    if (!this.deps.fetch) return
    void this.refresh()
    setInterval(() => void this.refresh(), 4 * 60 * 60_000).unref()
  }

  private replace(next: StoreEntry[]): void {
    const copy = JSON.stringify(next)
    if (copy === this.deps.db.meta(CATALOG)) return
    this.deps.db.setMeta(CATALOG, copy)
    this.items = next
    setStore(next.map(fromData))
    this.deps.changed(next)
  }

  async refresh(): Promise<void> {
    try {
      const { items } = await this.request<{ items: StoreEntry[] }>('catalogo')
      this.replace(catalog(items))
    } catch {
      // Offline, a timeout or an invalid response: keep the last complete catalog.
    }
  }

  private async request<T>(route: string, body?: unknown, person?: string): Promise<T> {
    const { db, cipher, fetch } = this.deps
    if (!fetch) throw unavailable()
    const key = person && sessionKey(person)
    const sealed = key && db.meta(key)
    if (person && !sealed) throw signIn()
    let response: Response
    let result
    try {
      const token = sealed && await cipher.decrypt(sealed)
      response = await fetch(ENDPOINT + route, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20_000),
        redirect: 'error'
      })
      result = await response.json()
    } catch {
      throw unavailable()
    }
    if (response.status === 401 && key) {
      if (db.meta(key) === sealed) db.setMeta(key, '')
      throw signIn()
    }
    if (response.status === 429) throw new Error(L('core.store.wait'))
    if (response.status === 413) throw new Error(L('core.store.tooLarge'))
    if (response.status === 400 && (route === 'entrar' || route === 'codigo') && typeof result?.error === 'string') throw new Error(result.error)
    if (response.status === 400 && route === 'publicar') throw new Error(L('core.store.invalid'))
    if (response.status === 404) throw new Error(L('core.store.thatItemIsntInTheStoreAny'))
    if (!response.ok || !result || typeof result !== 'object') throw unavailable()
    return result as T
  }

  async code(email: string, lang: StoreLang): Promise<void> {
    await this.request('codigo', { email, lang })
  }

  async enter(person: string, email: string, code: string, lang: StoreLang, name?: string): Promise<StoreAccount> {
    const r = await this.request<{ token: string; account: StoreAccount }>('entrar', { email, code, lang, name })
    const account = accountOf(r.account)
    if (typeof r.token !== 'string' || !r.token) throw unavailable()
    const sealed = await this.deps.cipher.encrypt(r.token)
    this.deps.db.setMeta(sessionKey(person), sealed)
    return account
  }

  async account(person: string): Promise<StoreAccount | null> {
    if (!this.deps.db.meta(sessionKey(person))) return null
    try {
      return accountOf((await this.request<{ account: StoreAccount }>('eu', undefined, person)).account)
    } catch (e) {
      if (!this.deps.db.meta(sessionKey(person))) return null
      throw e
    }
  }

  async leave(person: string): Promise<void> {
    // Sign out locally even if the server is unreachable.
    const remote = this.request('sair', {}, person)
    this.deps.db.setMeta(sessionKey(person), '')
    await remote.catch(() => {})
  }

  async mine(person: string): Promise<StorePublication[]> {
    const { items } = await this.request<{ items: StorePublication[] }>('minhas', undefined, person)
    if (!Array.isArray(items)) throw unavailable()
    return items.map((item) => {
      // /minhas lists version titles only. Prefer the last submission here, then the approved
      // version (including on another device). Only look up slugs this account actually owns.
      const approved = this.items.find((i) => i.slug === item.slug)
      let previous: StoreSubmission | undefined
      if (approved) {
        const { slug, kind, lang, category, data } = approved
        previous = { slug, kind, lang, category, data }
      }
      try {
        const saved = this.deps.db.meta(copyKey(person, item.slug))
        if (saved) {
          const { version, submission } = JSON.parse(saved)
          if (version === item.versions[0]?.version) previous = submission
        }
      } catch { /* The local copy is optional. */ }
      return { ...item, previous }
    })
  }

  async publish(person: string, input: StoreSubmission): Promise<{ slug: string; version: number; status: 'pending' }> {
    const { slug, kind, lang, category } = input
    let submission: StoreSubmission
    try {
      if ((slug !== undefined && !slugOk(slug)) || kind !== input.data.kind || !STORE_CATEGORIES.includes(category) || (lang !== 'pt' && lang !== 'en')) throw new Error()
      submission = { slug, kind, lang, category, data: publicData(input.data) }
    } catch {
      throw new Error(L('core.store.invalid'))
    }
    if (checkItem(submission.data).some((f) => f.kind === 'secret')) throw new Error(L('core.store.secret'))
    if (Buffer.byteLength(JSON.stringify(submission)) > 260_000) throw new Error(L('core.store.tooLarge'))
    const r = await this.request<{ slug: string; version: number; status: 'pending' }>('publicar', submission, person)
    if (!slugOk(r.slug) || !Number.isInteger(r.version) || r.status !== 'pending') throw unavailable()
    this.deps.db.setMeta(copyKey(person, r.slug), JSON.stringify({ version: r.version, submission: { ...submission, slug: r.slug } }))
    return { slug: r.slug, version: r.version, status: r.status }
  }

  async withdraw(person: string, slug: string): Promise<void> {
    await this.request('retirar', { slug }, person)
    // Drop it here immediately, without another trip to the catalog.
    const next = this.items.filter((i) => i.slug !== slug)
    if (next.length !== this.items.length) this.replace(next)
  }

  installed(slug: string): void {
    if (this.items.some((i) => i.slug === slug)) void this.request('instalou', { slug }).catch(() => {})
  }

  async report(slug: string, reason: string): Promise<void> {
    if (!slugOk(slug) || !reason.trim()) throw new Error(L('core.store.reason'))
    await this.request('denunciar', { slug, reason: reason.trim(), install: this.deps.install() })
  }
}
