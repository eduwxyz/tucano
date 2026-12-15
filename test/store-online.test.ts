import { afterEach, describe, expect, it, vi } from 'vitest'
import { plainCipher } from '../src/core/secrets'
import { OnlineStore } from '../src/core/store-online'
import { setStore, STORE, storeItem } from '../src/shared/store'
import type { StoreEntry, StoreSubmission } from '../src/shared/store-data'

const entry: StoreEntry = {
  slug: 'seguranca-das-dependencias', kind: 'agent', version: 2, lang: 'pt', category: 'geral', author: 'Ana',
  official: false, featured: true, verified: true, installs: 5,
  data: {
    kind: 'agent', tint: 'sky', title: 'Agenda', headline: 'Hoje', pitch: 'Tudo em ordem.', about: 'Os compromissos de hoje.', steps: [],
    agents: [{ name: 'Bia', handle: 'bia', color: 'sky', instructions: 'Confira.', role: 'Agenda', does: 'Organiza.', keeps: '', tasks: [], needs: [], routines: [] }]
  }
}
const account = { name: 'Ana', email: 'ana@example.org', admin: false }
const reply = (value: unknown, status = 200): Response => Response.json(value, { status })
function setup() {
  const notes = new Map<string, string>()
  const db = { meta: (k: string) => notes.get(k), setMeta: (k: string, v: string) => void notes.set(k, v) }
  const fetch = vi.fn<typeof globalThis.fetch>()
  const changed = vi.fn()
  const open = () => new OnlineStore({ db, cipher: plainCipher, changed, fetch, install: () => 'install-1' })
  const store = open()
  const enter = async () => {
    fetch.mockResolvedValueOnce(reply({ token: 'session-token', account }))
    return store.enter('ana', account.email, '001234', 'pt', 'Ana')
  }
  return { store, open, changed, fetch, enter }
}
afterEach(() => setStore([]))

describe('the online Loja', () => {
  it('prefers a remote slug, keeps the last complete catalog offline and restores the bundle on removal', async () => {
    const { store, open, changed, fetch } = setup()
    fetch.mockResolvedValueOnce(reply({ items: [entry] })).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(reply({ items: [{ ...entry, data: {} }] }))
    await store.refresh()
    expect(STORE.map((i) => i.title())).toEqual(['Agenda'])
    expect(changed).toHaveBeenCalledWith([entry])
    await store.refresh()
    await store.refresh()
    expect(changed).toHaveBeenCalledTimes(1)
    setStore([])
    expect(storeItem(entry.slug)?.official).toBe(true)
    const restarted = open()
    expect(storeItem(entry.slug)?.official).toBe(false)
    fetch.mockResolvedValueOnce(reply({ ok: true }))
    restarted.installed(entry.slug)
    expect(fetch).toHaveBeenLastCalledWith('https://tucano.sh/api/loja/instalou', expect.objectContaining({ body: JSON.stringify({ slug: entry.slug }) }))
    fetch.mockResolvedValueOnce(reply({ items: [] }))
    await restarted.refresh()
    restarted.installed(entry.slug)
    expect(fetch).toHaveBeenCalledTimes(5)
    expect(storeItem(entry.slug)?.official).toBe(true)
  })

  it('keeps the token across starts, scoped to one person, clears it on expiry and never sends it with reports', async () => {
    const { store, open, fetch, enter } = setup()
    expect(await enter()).toEqual(account)
    expect(await open().account('bia')).toBeNull()
    fetch.mockResolvedValueOnce(reply({ account })).mockResolvedValueOnce(reply({ ok: true })).mockResolvedValueOnce(reply({ error: 'sign in' }, 401))
    expect(await open().account('ana')).toEqual(account)
    expect(fetch.mock.calls[1]![1]?.headers).toMatchObject({ authorization: 'Bearer session-token' })
    await store.report(entry.slug, '  Confira. ')
    expect(fetch.mock.calls[2]![1]?.headers).not.toHaveProperty('authorization')
    expect(JSON.parse(String(fetch.mock.calls[2]![1]?.body))).toEqual({ slug: entry.slug, reason: 'Confira.', install: 'install-1' })
    expect(await store.account('ana')).toBeNull()
    expect(await open().account('ana')).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('takes a withdrawn item out of every page and the offline copy immediately', async () => {
    const { store, changed, open, enter, fetch } = setup()
    await enter()
    fetch.mockResolvedValueOnce(reply({ items: [entry] })).mockResolvedValueOnce(reply({ ok: true }))
    await store.refresh()
    await store.withdraw('ana', entry.slug)
    expect(fetch.mock.calls[2]![1]?.headers).toMatchObject({ authorization: 'Bearer session-token' })
    expect(changed).toHaveBeenLastCalledWith([])
    expect(open().items).toEqual([])
    expect(storeItem(entry.slug)?.official).toBe(true)
  })

  it('sends only the previewed fields, preserves the latest submission for edits, and signs out offline', async () => {
    const { store, fetch, enter } = setup()
    await enter()
    const submission: StoreSubmission = { kind: entry.kind, category: entry.category, lang: entry.lang, data: { ...entry.data } }
    await expect(store.publish('ana', { ...submission, data: { ...entry.data, about: 'password=123456789' } })).rejects.toThrow(/senhas/)
    expect(fetch).toHaveBeenCalledTimes(1)
    Object.assign(submission.data, { memories: ['private'] })
    fetch.mockResolvedValueOnce(reply({ slug: 'agenda', status: 'pending', version: 1 }))
    await store.publish('ana', submission)
    expect(fetch.mock.calls[1]![1]?.body).not.toContain('private')
    fetch.mockResolvedValueOnce(reply({ items: [{ slug: 'agenda', versions: [{ version: 1, status: 'rejected', note: 'Confira' }] }] }))
    expect((await store.mine('ana'))[0]?.previous).toMatchObject({ slug: 'agenda', data: entry.data })
    fetch.mockRejectedValueOnce(new Error('offline'))
    await store.leave('ana')
    expect(await store.account('ana')).toBeNull()
  })
})
