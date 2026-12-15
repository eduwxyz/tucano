// Connected accounts with an owner, as the real core answers each person over its API (fake engines):
// who may change what, what each one reads of a connector, and what the first invite does to a
// workspace of one. One core for the whole file: the describes run in order and build on each other.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ActivityEntry, Connector, Person } from '../src/shared/types'
import { accountServer, type AccountServer } from './helpers/account-mcp'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let server: AccountServer
let ana: Client // the owner
let bia: Client // a member
let carla: Client // an admin
let anaId: string
let biaId: string
let carlaId: string
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)
type Snap = { you: string; connectors: Connector[] }
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const connectorOf = async (who: Client, id: string): Promise<Connector> => (await who.call<Snap>('snapshot')).connectors.find((c) => c.id === id)!
// What the database holds, read from its file: the keys of the saved credentials (never their values) and the accounts.
function stored(): { secrets: string[]; accounts: { connector: string; person: string }[] } {
  const raw = new DatabaseSync(join(core.dataDir, 'tucano.db'), { readOnly: true })
  try {
    return {
      secrets: (raw.prepare("SELECT key FROM secrets WHERE key LIKE 'connector:%' ORDER BY key").all() as { key: string }[]).map((r) => r.key),
      accounts: (raw.prepare('SELECT connector_id AS connector, person_id AS person FROM connector_accounts ORDER BY connected_at').all() as { connector: string; person: string }[]).map((r) => ({ ...r }))
    }
  } finally {
    raw.close()
  }
}
async function join_(role: 'member' | 'admin', name: string): Promise<{ id: string; client: Client }> {
  const { code } = await ana.call<{ code: string }>('createInvite', { role })
  const r = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name }, 'join-result')
  return { id: r.data.person!.id, client: core.connect(r.data.person!.id) }
}

let gmail: string // a catalog connector that is each person's by default
let shared: string // one added by hand, with a token
let signIn: string // one added by hand, signing in through the browser

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  server = await accountServer()
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  anaId = (await ana.call<Snap>('snapshot')).you
}, 30_000)
afterAll(async () => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  await server.close()
  try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
  expect(crashes).toEqual([])
})

describe('A. a workspace of one', () => {
  it('adds every connector as the team’s, whatever the catalog says, and it works as always', async () => {
    gmail = await ana.call<string>('addCatalogConnector', { id: 'gmail' })
    shared = await ana.call<string>('addConnector', { input: { name: 'Contas', kind: 'remote', url: server.url, auth: 'token', token: 'at-dona' } })
    expect((await connectorOf(ana, gmail)).scope).toBe('team')
    expect((await connectorOf(ana, shared)).scope).toBe('team')
    await expect.poll(async () => (await connectorOf(ana, shared)).status).toBe('connected')
    expect(await connectorOf(ana, shared)).not.toHaveProperty('people')
    expect(await connectorOf(ana, shared)).not.toHaveProperty('mine')
    expect(stored().accounts).toEqual([])
  })

  it('the first invite makes the mail connector the owner’s own, with the sign-in it already had', async () => {
    // The owner had signed in to it while alone.
    const raw = new DatabaseSync(join(core.dataDir, 'tucano.db'))
    raw.prepare('INSERT INTO secrets (key, value) VALUES (?, ?)').run(`connector:${gmail}:oauth_tokens`, 'plain:{"access_token":"x","token_type":"Bearer"}')
    raw.close()
    await ana.call('createInvite', { role: 'member' })
    const c = await connectorOf(ana, gmail)
    expect(c.scope).toBe('person')
    expect(c.people).toEqual([anaId])
    expect(c.mine).toBeDefined()
    expect(stored().secrets.filter((k) => k.startsWith(`connector:${gmail}:`))).toEqual([`connector:${gmail}:person:${anaId}:oauth_tokens`])
    expect(stored().accounts).toEqual([{ connector: gmail, person: anaId }])
    // One the catalog leaves to the team stays as it was.
    expect((await connectorOf(ana, shared)).scope).toBe('team')
    expect(stored().secrets).toContain(`connector:${shared}:token`)
  })
})

describe('B. with people', () => {
  it('(setup) Bia joins as a member and Carla as an admin', async () => {
    ;({ id: biaId, client: bia } = await join_('member', 'Bia'))
    ;({ id: carlaId, client: carla } = await join_('admin', 'Carla'))
  })

  it('a later invite converts nothing: what an admin made the team’s stays so', async () => {
    await ana.call('setConnectorScope', { id: gmail, scope: 'team' })
    await ana.call('createInvite', { role: 'member' })
    expect((await connectorOf(ana, gmail)).scope).toBe('team')
    // Nothing was deleted: the owner's own sign-in is kept for when it is each person's again.
    expect(stored().secrets).toContain(`connector:${gmail}:person:${anaId}:oauth_tokens`)
    expect(stored().accounts).toEqual([{ connector: gmail, person: anaId }])
  })

  it('a mail, calendar or documents connector added now is each person’s; anything else, the team’s', async () => {
    const calendar = await carla.call<string>('addCatalogConnector', { id: 'google-calendar' })
    expect((await connectorOf(carla, calendar)).scope).toBe('person')
    signIn = await carla.call<string>('addConnector', { input: { name: 'Entrar', kind: 'remote', url: server.url, auth: 'oauth' } })
    expect((await connectorOf(carla, signIn)).scope).toBe('team')
  })

  it('only an admin changes whose a connector is, and it goes in the team’s log', async () => {
    expect(await err(bia.call('setConnectorScope', { id: shared, scope: 'person' }))).toMatch(/admin/i)
    expect(await err(carla.call('setConnectorScope', { id: shared, scope: 'everyone' }))).not.toBe('ok')
    await carla.call('setConnectorScope', { id: shared, scope: 'person' })
    await carla.call('setConnectorScope', { id: signIn, scope: 'person' })
    expect((await connectorOf(bia, shared)).scope).toBe('person')
    const [entry] = await ana.call<ActivityEntry[]>('activity', { kind: 'connector.scope' })
    expect(entry).toMatchObject({ personId: carlaId, target: signIn, detail: { scope: 'person' } })
  })

  it('anyone connects, and disconnects, an account of their own, and only on a connector that is each person’s', async () => {
    expect(await err(bia.call('setMyConnectorToken', { id: gmail, token: 'at-bia' }))).not.toBe('ok') // the team's
    expect(await err(bia.call('connectMyAccount', { id: gmail }))).not.toBe('ok')
    await bia.call('setMyConnectorToken', { id: shared, token: 'at-bia' })
    expect((await connectorOf(bia, shared)).mine).toEqual({ status: 'connected' })
    expect(stored().accounts).toContainEqual({ connector: shared, person: biaId })
    await bia.call('disconnectMyAccount', { id: shared })
    expect(await connectorOf(bia, shared)).not.toHaveProperty('mine')
    expect(stored().accounts).not.toContainEqual({ connector: shared, person: biaId })
    expect(stored().secrets.some((k) => k.includes(`:person:${biaId}:`))).toBe(false)
    // The team's own way in is closed on it: there is no team account.
    expect(await err(carla.call('setConnectorToken', { id: shared, token: 'at-time' }))).not.toBe('ok')
    expect(await err(carla.call('authorizeConnector', { id: signIn }))).not.toBe('ok')
  })

  it('a member reads their own account and nothing of who else connected; an admin reads who, and nothing more', async () => {
    await bia.call('setMyConnectorToken', { id: shared, token: 'nope' }) // a token the server refuses
    const mine = await connectorOf(bia, shared)
    expect(mine.mine?.status).toBe('error')
    expect(mine.mine?.error).toBeTruthy()
    expect(mine).not.toHaveProperty('people')
    expect(mine).not.toHaveProperty('url')
    for (const admin of [carla, ana]) {
      const c = await connectorOf(admin, shared)
      expect(c.people).toEqual([biaId])
      expect(c).not.toHaveProperty('mine') // they connected none of their own
      expect(c.status).toBe('disconnected')
      expect(c.error).toBeUndefined()
      expect(JSON.stringify(c)).not.toContain(mine.mine!.error!)
    }
    // The change reached each of them as their own view of it, too.
    const seen = carla.events.filter((e) => e.type === 'connector' && e.connector.id === shared).at(-1)
    expect(seen).toMatchObject({ connector: { people: [biaId], status: 'disconnected' } })
    expect(JSON.stringify(seen)).not.toContain(mine.mine!.error!)
    await bia.call('setMyConnectorToken', { id: shared, token: 'at-bia' })
    expect((await connectorOf(bia, shared)).mine).toEqual({ status: 'connected' })
  })

  it('a sign-in is finished by the person who started it: not by another member, an admin or the owner', async () => {
    const { url } = await bia.call<{ url?: string }>('connectMyAccount', { id: signIn })
    const state = new URL(url!).searchParams.get('state')!
    const back = (code: string): string => `http://127.0.0.1:1/oauth/callback?code=${code}&state=${state}`
    expect(await err(carla.call('finishConnectorAuth', { url: back('carla') }))).not.toBe('ok')
    expect(await err(ana.call('finishConnectorAuth', { url: back('ana') }))).not.toBe('ok')
    expect(stored().accounts).not.toContainEqual({ connector: signIn, person: biaId })
    expect(await bia.call('finishConnectorAuth', { url: back('bia') })).toBe(true)
    expect((await connectorOf(bia, signIn)).mine).toEqual({ status: 'connected' })
    expect((await connectorOf(carla, signIn)).people).toEqual([biaId])
  })

  it('a team connector’s sign-in stays the admins’ to start and to finish', async () => {
    const team = await carla.call<string>('addConnector', { input: { name: 'Do time', kind: 'remote', url: server.url, auth: 'oauth' } })
    await expect.poll(async () => (await connectorOf(carla, team)).status).toBe('needs_auth') // its first try, in the background, is over
    expect(await err(bia.call('authorizeConnector', { id: team }))).toMatch(/admin/i)
    const { url } = await carla.call<{ url?: string }>('authorizeConnector', { id: team })
    const back = `http://127.0.0.1:1/oauth/callback?code=time&state=${new URL(url!).searchParams.get('state')!}`
    expect(await err(bia.call('finishConnectorAuth', { url: back }))).not.toBe('ok')
    expect(await carla.call('finishConnectorAuth', { url: back })).toBe(true)
    expect((await connectorOf(carla, team)).status).toBe('connected')
  })

  it('removing a person deletes their accounts and credentials at once', async () => {
    expect(stored().accounts.filter((a) => a.person === biaId).map((a) => a.connector).sort()).toEqual([shared, signIn].sort())
    await ana.call('removePerson', { id: biaId })
    expect(stored().accounts.some((a) => a.person === biaId)).toBe(false)
    expect(stored().secrets.some((k) => k.includes(`:person:${biaId}:`))).toBe(false)
    expect((await connectorOf(carla, shared)).people).toEqual([])
  })

  it('someone who leaves takes theirs too', async () => {
    const dani = await join_('member', 'Dani')
    await dani.client.call('setMyConnectorToken', { id: shared, token: 'at-dani' })
    expect(stored().accounts).toContainEqual({ connector: shared, person: dani.id })
    await dani.client.call('leave')
    expect(stored().accounts.some((a) => a.person === dani.id)).toBe(false)
    expect(stored().secrets.some((k) => k.includes(`:person:${dani.id}:`))).toBe(false)
  })

  it('a connect request’s card is answered by its own person connecting: no one else names it, and a yes by hand connects nothing', async () => {
    // As request_account leaves them (test/personal-connections-flow.test.ts): Carla's, each waiting on her account.
    const raw = new DatabaseSync(join(core.dataDir, 'tucano.db'))
    const add = raw.prepare("INSERT INTO approvals (id, hash, agent_id, conversation_id, message_id, connector_id, connector_name, tool, args, state, created_at, expires_at, requested_by, account) VALUES (?, 'h', 'gone', 'gone', 'gone', ?, 'Contas', 'connect_account', '{}', 'pending', ?, ?, ?, ?)")
    add.run('req-token', shared, Date.now(), Date.now() + 3_600_000, carlaId, carlaId)
    add.run('req-sign-in', signIn, Date.now(), Date.now() + 3_600_000, carlaId, carlaId)
    raw.close()
    const state = (id: string): string => {
      const db = new DatabaseSync(join(core.dataDir, 'tucano.db'), { readOnly: true })
      try {
        return (db.prepare('SELECT state FROM approvals WHERE id = ?').get(id) as { state: string }).state
      } finally {
        db.close()
      }
    }
    // Someone else's request, or one for another connector: refused before anything is connected.
    expect(await err(ana.call('setMyConnectorToken', { id: shared, token: 'at-ana', approval: 'req-token' }))).not.toBe('ok')
    expect(stored().accounts).not.toContainEqual({ connector: shared, person: anaId })
    expect(await err(carla.call('setMyConnectorToken', { id: shared, token: 'at-carla', approval: 'req-sign-in' }))).not.toBe('ok')
    expect(await err(carla.call('connectMyAccount', { id: signIn, approval: 'req-token' }))).not.toBe('ok')
    expect(stored().accounts.some((a) => a.person === carlaId)).toBe(false)
    expect(await err(carla.call('decideApproval', { id: 'req-token', decision: 'approved' }))).not.toBe('ok')
    expect(state('req-token')).toBe('pending')
    // Her token, pasted in the card.
    await carla.call('setMyConnectorToken', { id: shared, token: 'at-carla', approval: 'req-token' })
    await expect.poll(() => state('req-token')).toBe('approved')
    expect(state('req-sign-in')).toBe('pending')
    // A sign-in: the card starts it, and the request is settled when she finishes it.
    const { url } = await carla.call<{ url?: string }>('connectMyAccount', { id: signIn, approval: 'req-sign-in' })
    expect(state('req-sign-in')).toBe('pending')
    expect(await carla.call('finishConnectorAuth', { url: `http://127.0.0.1:1/oauth/callback?code=carla&state=${new URL(url!).searchParams.get('state')!}` })).toBe(true)
    await expect.poll(() => state('req-sign-in')).toBe('approved')
  })
})
