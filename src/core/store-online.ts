// The Loja's only network boundary. Only the public catalog goes to every window. Publishing signs in
// with the person's Tucano account (account.ts), whose session stays encrypted in the core.
import { L } from '../shared/lang'
import { setStore } from '../shared/store'
import { cleanLinks } from '../shared/social'
import { checkItem } from '../shared/store-check'
import { fromData, publicData, STORE_CATEGORIES, type StoreEntry, type StoreLang, type StorePublication, type StoreSubmission } from '../shared/store-data'
import type { Account } from './account'
import type { Db } from './db'

const CATALOG = 'storeCatalog'
const copyKey = (person: string, slug: string): string => `storeSubmission:${person}:${slug}`
const unavailable = (): Error => new Error(L('core.store.unavailable'))
const slugOk = (s: string): boolean => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,59}$/.test(s)

// The catalog as this version of the app can show it. An item it doesn't understand (a service, a category
// or a field from a newer version) is left out on its own: the others still show, so publishing something new
// never empties the Loja of someone who hasn't updated. Only a reply that isn't a catalog at all is refused.
function catalog(items: StoreEntry[]): StoreEntry[] {
  if (!Array.isArray(items)) throw unavailable()
  const slugs = new Set<string>()
  return items.flatMap((entry) => {
    try {
      const { slug, kind, official, verified, featured, installs, author, authorLinks, version, lang, category, data } = entry
      if (!slugOk(slug) || slugs.has(slug) || data.kind !== kind || !Number.isInteger(version) || version < 1 || !Number.isFinite(installs)
        || (author !== null && typeof author !== 'string') || typeof official !== 'boolean' || typeof featured !== 'boolean' || typeof verified !== 'boolean'
        || !STORE_CATEGORIES.includes(category) || (lang !== 'pt' && lang !== 'en')) return []
      const clean = publicData(data)
      slugs.add(slug)
      const links = official ? {} : cleanLinks(authorLinks)
      return [{ slug, kind, official, verified, featured, installs, author, ...(Object.keys(links).length ? { authorLinks: links } : {}), version, lang, category, data: clean }]
    } catch {
      return []
    }
  })
}

export class OnlineStore {
  items: StoreEntry[] = []

  constructor(private deps: {
    db: Pick<Db, 'meta' | 'setMeta'>
    account: Account
    changed: (items: StoreEntry[]) => void
    install: () => string | undefined
    online: boolean // false with fake engines: no catalog to fetch
  }) {
    try {
      this.items = catalog(JSON.parse(deps.db.meta(CATALOG) ?? '[]'))
    } catch {
      // An unreadable cache leaves the bundled items until the next successful refresh.
    }
    setStore(this.items.map(fromData))
  }

  start(): void {
    if (!this.deps.online) return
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

  private refreshedAt = 0

  // Opening the Loja asks again when the last ask is over 10 minutes old: someone who just published or
  // approved sees it without restarting, and opening the page many times costs nothing.
  async freshen(): Promise<void> {
    if (!this.deps.online || Date.now() - this.refreshedAt < 10 * 60_000) return
    await this.refresh()
  }

  async refresh(): Promise<void> {
    this.refreshedAt = Date.now()
    try {
      const { items } = await this.request<{ items: StoreEntry[] }>('catalogo')
      this.replace(catalog(items))
    } catch {
      // Offline, a timeout or an invalid response: keep the last complete catalog.
    }
  }

  private async request<T>(route: string, body?: unknown, person?: string): Promise<T> {
    const { status, result } = await this.deps.account.request('loja/' + route, body, person, unavailable)
    if (status === 413) throw new Error(L('core.store.tooLarge'))
    if (status === 400 && route === 'publicar') throw new Error(L('core.store.invalid'))
    if (status === 404) throw new Error(L('core.store.thatItemIsntInTheStoreAny'))
    if (status < 200 || status > 299 || !result) throw unavailable()
    return result as T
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
      submission = { slug, kind, lang, category, data: publicData(input.data), ...(typeof input.official === 'boolean' ? { official: input.official } : {}) }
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
