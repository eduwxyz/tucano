import { afterEach, describe, expect, it, vi } from 'vitest'
import { Account, INSTALL_KEY } from '../src/core/account'
import { plainCipher } from '../src/core/secrets'

const account = { name: 'Ana', email: 'ana@example.org', admin: false }
const reply = (value: unknown, status = 200): Response => Response.json(value, { status })
const mac = { id: 't-mac', name: 'Estudio · Pessoal', platform: 'mac', version: '0.5.1', linked_at: '2026-12-15T10:00:00Z', last_seen_at: '2026-12-15T10:00:00Z' }
const server = { id: 't-pro', name: 'Escritório', platform: 'server', version: '0.5.0', linked_at: '2026-12-01T10:00:00Z', last_seen_at: '2026-12-10T10:00:00Z' }

function setup(workspace = '') {
  const notes = new Map<string, string>()
  const db = { meta: (k: string) => notes.get(k), setMeta: (k: string, v: string) => void notes.set(k, v), ownerId: () => 'ana' }
  const fetch = vi.fn<typeof globalThis.fetch>()
  const open = () => new Account({ db, cipher: plainCipher, fetch, server: false, version: '0.5.1', workspace: () => workspace })
  const sent = (n: number) => JSON.parse(String(fetch.mock.calls[n]![1]?.body))
  return { notes, fetch, open, sent }
}
afterEach(() => vi.restoreAllMocks())

describe('the Tucano account', () => {
  it('links this Tucano when its owner signs in, with a random id of its own and nothing else of it', async () => {
    const { notes, fetch, open, sent } = setup('Pessoal')
    fetch.mockResolvedValueOnce(reply({ token: 'session-token', account }))
    expect(await open().enter('ana', account.email, '001234', 'pt', 'Ana')).toEqual(account)
    expect(fetch.mock.calls[0]![0]).toBe('https://tucano.sh/api/conta/entrar')
    const { tucano } = sent(0)
    expect(Object.keys(tucano).sort()).toEqual(['install', 'name', 'platform', 'version'])
    expect(tucano.install).toBe(notes.get(INSTALL_KEY))
    expect(tucano.install).toMatch(/^[A-Za-z0-9_-]{24}$/)
    expect(tucano.name).toMatch(/ · Pessoal$/)
    expect(tucano.version).toBe('0.5.1')
    // The same Tucano keeps the same id.
    fetch.mockResolvedValueOnce(reply({ token: 'other', account }))
    await open().enter('ana', account.email, '001234', 'pt')
    expect(sent(1).tucano.install).toBe(tucano.install)
  })

  it('signs someone who isn’t the owner in for themselves: the Tucano stays out of their account', async () => {
    const { fetch, open, sent } = setup()
    fetch.mockResolvedValueOnce(reply({ token: 'bia-token', account: { ...account, email: 'bia@example.org' } }))
    await open().enter('bia', 'bia@example.org', '001234', 'pt')
    expect(sent(0)).not.toHaveProperty('tucano')
  })

  it('lists the account’s Tucanos, marks this one, and forgets the session when tucano.sh says it ended', async () => {
    const { fetch, open } = setup()
    fetch.mockResolvedValueOnce(reply({ token: 'session-token', account }))
    await open().enter('ana', account.email, '001234', 'pt')
    expect(await open().state('bia')).toBeNull()
    fetch.mockResolvedValueOnce(reply({ account, tucanos: [server, mac], here: 't-mac' }))
    const state = await open().state('ana')
    expect(fetch.mock.calls[1]![1]?.headers).toMatchObject({ authorization: 'Bearer session-token' })
    expect(state).toMatchObject({ account, linked: true })
    expect(state!.tucanos.map((t) => [t.name, t.here])).toEqual([['Estudio · Pessoal', true], ['Escritório', false]])
    fetch.mockResolvedValueOnce(reply({ error: 'sign in' }, 401))
    expect(await open().state('ana')).toBeNull()
    expect(await open().state('ana')).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('takes another Tucano out of the account, and signs out here even offline', async () => {
    const { fetch, open, sent } = setup()
    fetch.mockResolvedValueOnce(reply({ token: 'session-token', account }))
    const me = open()
    await me.enter('ana', account.email, '001234', 'pt')
    fetch.mockResolvedValueOnce(reply({ ok: true })).mockResolvedValueOnce(reply({ account, tucanos: [mac], here: 't-mac' }))
    expect((await me.unlink('ana', 't-pro'))!.tucanos.map((t) => t.id)).toEqual(['t-mac'])
    expect(sent(1)).toEqual({ id: 't-pro' })
    fetch.mockRejectedValueOnce(new Error('offline'))
    await me.leave('ana')
    expect(me.signedIn('ana')).toBe(false)
  })

  it('says the sign-in’s own words for a wrong code, and asks to wait when there are too many requests', async () => {
    const { fetch, open } = setup()
    fetch.mockResolvedValueOnce(reply({ error: 'Código errado ou vencido. Peça outro.' }, 400)).mockResolvedValueOnce(reply({ error: 'x' }, 429))
    await expect(open().enter('ana', account.email, '000000', 'pt')).rejects.toThrow('Código errado ou vencido. Peça outro.')
    await expect(open().code(account.email, 'pt')).rejects.toThrow(/Espere um minuto/)
  })

  it('treats a session this computer can no longer open as signed out', async () => {
    const { fetch, open, notes } = setup()
    notes.set('accountSession:ana', 'sealed-elsewhere')
    const broken = { ...plainCipher, decrypt: async () => { throw new Error('not encrypted') } }
    const me = new Account({ db: { meta: (k: string) => notes.get(k), setMeta: (k: string, v: string) => void notes.set(k, v), ownerId: () => 'ana' }, cipher: broken, fetch, server: false, version: '0.5.1', workspace: () => '' })
    expect(await me.state('ana')).toBeNull()
    expect(me.signedIn('ana')).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    expect(open().signedIn('ana')).toBe(false)
  })
})
