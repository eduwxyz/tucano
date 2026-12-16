// What an item asks for and the Loja takes care of itself: a connector that needs no sign-in (added the
// way the person adds one, then an ordinary connector), and an agent's own computer (turned on as by hand,
// or off with why when this machine can't run one). The core on a database thrown away, then the real
// core over its API.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { CATALOG } from '../src/shared/connector-catalog'
import { STORE_SERVICES, type StoreService } from '../src/shared/store'
import { freeEntry, type StoreAdded, type StoreReview } from '../src/shared/store-plan'
import type { ActivityEntry, Agent, Connector, Routine } from '../src/shared/types'
import { Db } from '../src/core/db'
import { addFromStore, reviewFromStore, toBring, type StoreAdd } from '../src/core/store'
import { bootCore, type Client, type TestCore } from './helpers/core'

// A catalog of two: the dependency agent, and a team where one member comes with its computer.
vi.mock('../src/shared/store', async (original) => {
  const real = await original<typeof import('../src/shared/store')>()
  const { otto } = await import('../src/shared/store-items/otto')
  const { contabilidade } = await import('./fixtures/store-items/contabilidade')
  const [bia, caio, ...rest] = contabilidade.agents
  const builders = { ...contabilidade, id: 'time-com-computador', agents: [{ ...bia!, computer: true }, caio!, ...rest], featured: false }
  const items = [otto, builders]
  return { ...real, STORE: items, storeItem: (id: string) => items.find((i) => i.id === id), storeItems: (kind: 'agent' | 'team') => items.filter((i) => i.kind === kind) }
})

const OTTO = 'seguranca-das-dependencias'
const TEAM = 'time-com-computador'
const fresh = (): Db => new Db(join(mkdtempSync(join(tmpdir(), 'tucano-brings-')), 'test.db'))
const start = { modelId: 'haiku', limit: 1_000_000 } satisfies Partial<StoreAdd>
const connect = (db: Db, id: string, entry: string): void => {
  const e = CATALOG.find((x) => x.id === entry)!
  db.saveConnector({ id, name: e.name, kind: e.local ? 'stdio' : 'remote', ...(e.local ? { command: e.local.command, args: e.local.args } : { url: e.url }), auth: e.auth })
}
const NO_DOCKER = "O Docker não está instalado neste computador. Instale o Docker (docs.docker.com/get-docker)."

describe('a connector with no sign-in', () => {
  it('is one that asks nothing: on the internet, no sign-in, nothing to fill in, the team’s', () => {
    expect(freeEntry('vulnerabilities')?.id).toBe('cve-now')
    // The others ask for something: an account (Google, GitHub's token) or a sign-in through the agent (Microsoft's, run here).
    for (const service of Object.keys(STORE_SERVICES) as StoreService[]) if (service !== 'vulnerabilities') expect(freeEntry(service), service).toBeUndefined()
  })

  it('is what the add brings when nothing here serves the service, and nothing when something does', () => {
    const db = fresh()
    expect(toBring(db, { item: OTTO }).map((e) => e.id)).toEqual(['cve-now'])
    // One that is there, whatever its state (off, broken), serves it as any connector does: none is added.
    connect(db, 'cv', 'cve-now')
    expect(toBring(db, { item: OTTO })).toEqual([])
    // An item that needs none brings none.
    expect(toBring(fresh(), { item: TEAM })).toEqual([])
  })

  it('is told to the review apart from what is left to connect', () => {
    const db = fresh()
    const review = reviewFromStore(db, { item: OTTO })
    expect(review.brings).toEqual([{ service: 'vulnerabilities', name: 'cve.now' }])
    expect(review.missing).toEqual(['code'])
    connect(db, 'gh', 'github')
    connect(db, 'cv', 'cve-now')
    expect(reviewFromStore(db, { item: OTTO })).toMatchObject({ brings: [], missing: [] })
  })

  it('takes the code from GitHub or GitLab, and from both when both are here', () => {
    const db = fresh()
    connect(db, 'gl', 'gitlab')
    connect(db, 'cv', 'cve-now')
    expect(reviewFromStore(db, { item: OTTO })).toMatchObject({ brings: [], missing: [] })
    const one = addFromStore(db, { item: OTTO, ...start })
    expect(db.agent(one.agents[0]!)!.grants).toEqual({ gl: 'read_write', cv: 'read' })
    connect(db, 'gh', 'github')
    const both = addFromStore(db, { item: OTTO, ...start })
    expect(db.agent(both.agents[0]!)!.grants).toEqual({ gh: 'read_write', gl: 'read_write', cv: 'read' })
  })

  it('once it is here, is granted at the level asked, and the agent waits only for what needs a sign-in', () => {
    const db = fresh()
    connect(db, 'cv', 'cve-now') // as the handler adds it, before the add
    const r = addFromStore(db, { item: OTTO, ...start })
    const otto = db.agent(r.agents[0]!)!
    expect(otto.grants).toEqual({ cv: 'read' })
    expect(otto.awaits).toEqual([{ service: 'code', level: 'read_write' }])
    expect(r.missing).toEqual(['code'])
  })
})

describe('an agent that comes with its computer', () => {
  it('an official item’s uses the person’s own computer, Docker or not', () => {
    for (const computerProblem of [undefined, NO_DOCKER]) {
      const db = fresh()
      connect(db, 'gh', 'github')
      connect(db, 'cv', 'cve-now')
      expect(reviewFromStore(db, { item: OTTO, ...(computerProblem ? { computerProblem } : {}) }).computer).toEqual({ runs: true, own: true })
      const r = addFromStore(db, { item: OTTO, ...start, routinesOn: true, ...(computerProblem ? { computerProblem } : {}) })
      const otto = db.agent(r.agents[0]!)!
      expect(otto).toMatchObject({ computer: true, computerKind: 'mac' })
      expect(r.computers).toEqual([otto.id])
      expect(r.noComputer).toBeUndefined()
      expect(r.ready).toHaveLength(2) // everything it works with is here: its routines may be on
    }
  })

  it('anyone else’s gets an isolated Linux one, or arrives with it off when this machine can’t run one, says why, and its routines stay off', () => {
    const db = fresh()
    for (const [id, e] of [['gm', 'gmail'], ['dr', 'google-drive'], ['sh', 'google-sheets']] as const) connect(db, id, e)
    expect(reviewFromStore(db, { item: TEAM }).computer).toEqual({ runs: true })
    addFromStore(db, { item: TEAM, ...start })
    expect(db.agents().find((a) => a.handle === 'bia')).toMatchObject({ computer: true, computerKind: 'linux' })
    const other = fresh()
    const r = addFromStore(other, { item: TEAM, handles: ['bia'], ...start, routinesOn: true, computerProblem: NO_DOCKER })
    expect(other.agent(r.agents[0]!)!.computer).toBe(false)
    expect(r.computers).toEqual([])
    expect(r.noComputer).toBe(NO_DOCKER)
    expect(r.ready).toEqual([]) // as an agent waiting for a service
    expect(other.agent(r.agents[0]!)!.awaits?.some((x) => (x as { service?: string }).service === 'computer')).toBeFalsy() // the computer isn't a service: nothing turns it on later by itself
  })

  it('goes by the agent in a team: only the one that comes with it, and only its routines wait', () => {
    const db = fresh()
    for (const [id, e] of [['gm', 'gmail'], ['dr', 'google-drive'], ['sh', 'google-sheets']] as const) connect(db, id, e)
    const on = addFromStore(db, { item: TEAM, ...start, routinesOn: true })
    const by = (h: string): Agent => db.agents().find((a) => a.handle === h)!
    expect(by('bia').computer).toBe(true)
    expect(by('caio').computer).toBe(false)
    expect(on.computers).toEqual([by('bia').id])
    expect(on.ready).toHaveLength(4)
    const other = fresh()
    for (const [id, e] of [['gm', 'gmail'], ['dr', 'google-drive'], ['sh', 'google-sheets']] as const) connect(other, id, e)
    const off = addFromStore(other, { item: TEAM, ...start, routinesOn: true, computerProblem: NO_DOCKER })
    expect(off.ready.map((r) => other.agent(other.routine(r)!.agentId)!.handle).sort()).toEqual(['caio', 'lia', 'rui'])
    // Bia left out of the team: no computer comes, so nothing is said about one.
    const without = addFromStore(fresh(), { item: TEAM, handles: ['caio', 'lia'], ...start, computerProblem: NO_DOCKER })
    expect(without.noComputer).toBeUndefined()
  })

  it('is told to the review only for an item that has one', () => {
    expect(reviewFromStore(fresh(), { item: TEAM, computerProblem: NO_DOCKER }).computer).toEqual({ runs: false, why: NO_DOCKER })
  })
})

// The real core, booted in this process: the connector is added by the same call the person's page makes,
// and a machine with no Docker (no `docker` on the PATH while the call runs) keeps the computer off.
describe('over the API', () => {
  let core: TestCore
  let ana: Client
  type Snap = { agents: Agent[]; connectors: Connector[]; routines: Routine[] }
  const realFetch = globalThis.fetch
  const path = process.env['PATH']
  const noDocker = async <T,>(run: () => Promise<T>): Promise<T> => {
    process.env['PATH'] = '/nonexistent'
    try {
      return await run()
    } finally {
      process.env['PATH'] = path
    }
  }

  beforeAll(async () => {
    // The connector the add brings tries to reach its server: not from a test.
    vi.stubGlobal('fetch', (url: string | URL | Request, init?: RequestInit) => (String(url instanceof Request ? url.url : url).includes('cve.now') ? Promise.reject(new Error('offline in tests')) : realFetch(url, init)))
    core = await bootCore()
    ana = core.connect()
  }, 30_000)
  afterAll(() => {
    vi.unstubAllGlobals()
    try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
  })

  it('tells the review what it brings and that it uses this computer, and the add does exactly that, Docker or not', async () => {
    const review = await noDocker(() => ana.call<StoreReview>('reviewFromStore', { item: OTTO }))
    expect(review).toMatchObject({ brings: [{ service: 'vulnerabilities', name: 'cve.now' }], missing: ['code'], computer: { runs: true, own: true } })
    const before = (await ana.call<Snap>('snapshot')).connectors.length
    const r = await noDocker(() => ana.call<StoreAdded>('addFromStore', { item: OTTO, routinesOn: true }))
    expect(r).toMatchObject({ brought: ['cve.now'], computers: [r.agents[0]], on: [], missing: ['code'] })
    expect(r.noComputer).toBeUndefined()
    const snap = await ana.call<Snap>('snapshot')
    // An ordinary connector, as if added from the catalog by hand: the team's, no sign-in.
    expect(snap.connectors).toHaveLength(before + 1)
    const cve = snap.connectors.find((c) => c.name === 'cve.now')!
    expect(cve).toMatchObject({ kind: 'remote', url: 'https://mcp.cve.now/mcp', auth: 'none' })
    expect(cve.scope ?? 'team').toBe('team')
    const otto = snap.agents.find((a) => a.id === r.agents[0])!
    expect(otto).toMatchObject({ computer: true, computerKind: 'mac', grants: { [cve.id]: 'read' }, awaits: [{ service: 'code', level: 'read_write' }] })
    expect(snap.routines.filter((x) => x.agentId === otto.id).every((x) => !x.enabled)).toBe(true)
    const log = await ana.call<ActivityEntry[]>('activity', {})
    expect(log.some((e) => e.kind === 'connector.created' && e.target === cve.id && e.personId)).toBe(true)
  })

  it('brings nothing the second time: the connector is there', async () => {
    const r = await noDocker(() => ana.call<StoreAdded>('addFromStore', { item: OTTO }))
    expect(r.brought).toEqual([])
    expect((await ana.call<Snap>('snapshot')).connectors.filter((c) => c.name === 'cve.now')).toHaveLength(1)
    expect(r.handles).toEqual({ otto: 'otto-2' })
  })
})
