import { afterEach, describe, expect, it, vi } from 'vitest'
import { Account } from '../src/core/account'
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
  const db = { meta: (k: string) => notes.get(k), setMeta: (k: string, v: string) => void notes.set(k, v), ownerId: () => 'ana' }
  const fetch = vi.fn<typeof globalThis.fetch>()
  const changed = vi.fn()
  const signIn = () => new Account({ db, cipher: plainCipher, fetch, server: false, version: '0.5.1', workspace: () => '' })
  const open = () => new OnlineStore({ db, account: signIn(), changed, online: true, install: () => 'install-1' })
  const store = open()
  const people = signIn()
  const enter = async () => {
    fetch.mockResolvedValueOnce(reply({ token: 'session-token', account }))
    return people.enter('ana', account.email, '001234', 'pt', 'Ana')
  }
  return { store, open, changed, fetch, enter, people, signIn }
}
afterEach(() => setStore([]))

describe('the online Loja', () => {
  it('asks again on the way into the Loja only when the last ask is over 10 minutes old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { store, fetch } = setup()
      fetch.mockResolvedValue(reply({ items: [entry] }))
      await store.refresh()
      await store.freshen()
      expect(fetch).toHaveBeenCalledTimes(1)
      vi.setSystemTime(Date.now() + 11 * 60_000)
      await store.freshen()
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves out only what this version doesn’t understand: a newer item never empties the Loja', async () => {
    const { store, fetch } = setup()
    const newer = { ...entry, slug: 'mais-novo', data: { ...entry.data, agents: [{ ...entry.data.agents[0]!, needs: [{ service: 'servico-novo', level: 'read', why: 'x' }] }] } }
    const other = { ...entry, slug: 'categoria-nova', category: 'astronomia' }
    fetch.mockResolvedValueOnce(reply({ items: [newer, entry, other, { ...entry }] }))
    await store.refresh()
    expect(store.items.map((i) => i.slug)).toEqual([entry.slug]) // the repeated slug is left out too
    expect(STORE.map((i) => i.title())).toEqual(['Agenda'])
  })

  it('prefers a remote slug, keeps the last complete catalog offline and restores the bundle on removal', async () => {
    const { store, open, changed, fetch } = setup()
    fetch.mockResolvedValueOnce(reply({ items: [entry] })).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(reply({ items: 'not a catalog' }))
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

  it('signs publishing in with the account, and never sends the session with reports', async () => {
    const { store, fetch, enter } = setup()
    await enter()
    fetch.mockResolvedValueOnce(reply({ items: [] })).mockResolvedValueOnce(reply({ ok: true }))
    await store.mine('ana')
    expect(fetch.mock.calls[1]![0]).toBe('https://tucano.sh/api/loja/minhas')
    expect(fetch.mock.calls[1]![1]?.headers).toMatchObject({ authorization: 'Bearer session-token' })
    await store.report(entry.slug, '  Confira. ')
    expect(fetch.mock.calls[2]![1]?.headers).not.toHaveProperty('authorization')
    expect(JSON.parse(String(fetch.mock.calls[2]![1]?.body))).toEqual({ slug: entry.slug, reason: 'Confira.', install: 'install-1' })
    await expect(store.mine('bia')).rejects.toThrow(/Entre de novo/)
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
    const { store, fetch, enter, people } = setup()
    await enter()
    const submission: StoreSubmission = { kind: entry.kind, category: entry.category, lang: entry.lang, data: { ...entry.data } }
    await expect(store.publish('ana', { ...submission, data: { ...entry.data, about: 'password=123456789' } })).rejects.toThrow(/senhas/)
    expect(fetch).toHaveBeenCalledTimes(1)
    Object.assign(submission.data, { memories: ['private'] })
    fetch.mockResolvedValueOnce(reply({ slug: 'agenda', status: 'pending', version: 1 }))
    await store.publish('ana', { ...submission, official: true })
    expect(JSON.parse(String(fetch.mock.calls[1]![1]?.body)).official).toBe(true) // asked; tucano.sh decides who may
    expect(fetch.mock.calls[1]![1]?.body).not.toContain('private')
    fetch.mockResolvedValueOnce(reply({ items: [{ slug: 'agenda', versions: [{ version: 1, status: 'rejected', note: 'Confira' }] }] }))
    expect((await store.mine('ana'))[0]?.previous).toMatchObject({ slug: 'agenda', data: entry.data })
    fetch.mockRejectedValueOnce(new Error('offline'))
    await people.leave('ana')
    await expect(store.mine('ana')).rejects.toThrow(/Entre de novo/)
  })
})
