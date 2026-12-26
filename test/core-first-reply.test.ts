// The core's own wiring of what a reply waits for as the app opens (test/first-reply-check.test.ts has the rules):
// the login shell, its harness, the replies cut when the app closed, a routine that is due.
import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/core/db'
import { OLD_TUCA_ROLES } from '../src/core/tuca'
import { ENGINE_IDS, type Agent, type EngineId, type EngineStatus, type Message } from '../src/shared/types'
import type { CoreEvent, Wire } from '../src/shared/rpc'

const hold = vi.hoisted(() => {
  const gate = (): { wait: Promise<void>; open: () => void } => {
    let open!: () => void
    const wait = new Promise<void>((r) => (open = r))
    return { wait, open }
  }
  return {
    gate,
    shell: gate(),
    claude: gate(),
    rest: gate(),
    found: ['claude'] as EngineId[], // signed in, by this start's check
    moved: false, // the harness is no longer where the check found it
    checks: [] as (string | undefined)[], // the PATH each check began with
    runs: [] as { bin: string | undefined; path: string | undefined; prompt: string }[]
  }
})
const signedIn: EngineStatus = { installed: true, loggedIn: true, path: '/shell/bin/claude', version: '2.1.0', route: 'plan' }
const no: EngineStatus = { installed: false, loggedIn: false }
vi.mock('../src/core/engines/detect', async (original) => ({
  ...(await original<typeof import('../src/core/engines/detect')>()),
  adoptLoginShellPath: async () => {
    await hold.shell.wait
    process.env['PATH'] = '/shell/bin'
  },
  detectEngines: async (_home: string, _cline: string, _env: unknown, heard: (e: EngineId, s: EngineStatus) => void) => {
    hold.checks.push(process.env['PATH'])
    await hold.claude.wait
    for (const e of hold.found) heard(e, signedIn)
    await hold.rest.wait
    return { engines: Object.fromEntries(ENGINE_IDS.map((e) => [e, hold.found.includes(e) ? signedIn : no])), listed: {}, codexCatalog: [] }
  }
}))
vi.mock('../src/core/mac', async (original) => ({ ...(await original<typeof import('../src/core/mac')>()), loginEnv: async () => ({}) }))
vi.mock('../src/core/engines/claude', async (original) => {
  const { fakeEngine } = await import('../src/core/engines/fake')
  return {
    ...(await original<typeof import('../src/core/engines/claude')>()),
    claudeEngine: (bin: () => string | undefined) => {
      const base = fakeEngine('claude', { delayMs: 1 })
      return { ...base, run: (t: Parameters<typeof base.run>[0]) => (hold.runs.push({ bin: bin(), path: process.env['PATH'], prompt: t.prompt }), base.run(t)) }
    }
  }
})
vi.mock('../src/core/engines/codex', async (original) => {
  const { fakeEngine } = await import('../src/core/engines/fake')
  return { ...(await original<typeof import('../src/core/engines/codex')>()), codexEngine: () => fakeEngine('codex', { delayMs: 1 }) }
})
// The path in these statuses is no file: only the test about one that moved looks at it.
vi.mock('../src/core/engines/relocate', async (original) => {
  const { relocating } = await original<typeof import('../src/core/engines/relocate')>()
  return { relocating: (...a: Parameters<typeof relocating>) => (hold.moved ? relocating(...a) : a[0]) }
})

const saved = { ...process.env }
afterAll(() => {
  process.env = saved
})
const BOOT = 20_000
const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const still = (): Promise<void> => new Promise((r) => setTimeout(r, 80))

let port = 47_990
// Opens the core on a data folder where an earlier run found Claude Code signed in, somewhere else.
async function open(prepare: (db: Db) => void): Promise<{ call: (method: string, params?: unknown) => Promise<unknown>; events: CoreEvent[]; replies: (conversationId: string) => Message[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'tucano-first-reply-'))
  const db = new Db(join(dir, 'tucano.db'))
  db.setSettings({ onboarding: { done: true } })
  for (const id of ['a1', 'a2']) {
    db.saveAgent(agent(id))
    db.createConversation({ id: `d-${id}`, kind: 'dm', name: id, members: [id] })
  }
  prepare(db)
  db.close()
  writeFileSync(join(dir, 'engines.json'), JSON.stringify({ engines: Object.fromEntries(ENGINE_IDS.map((e) => [e, e === 'claude' ? { ...signedIn, path: '/old/bin/claude' } : no])), listed: {}, codexCatalog: [{ slug: 'gpt-9', label: 'GPT-9 Kept' }] }))
  Object.assign(process.env, { TUCANO_DATA: dir, TUCANO_DEFAULT_WORKSPACE: '0', TUCANO_SEED: '0', TUCANO_WEBHOOK_PORT: String(port++), TUCANO_GIT_PORT: String(port++), TUCANO_WIKI: join(dir, 'wiki'), PATH: '/finder/bin' })
  delete process.env['TUCANO_FAKE_ENGINES']
  const parent = Object.assign(new EventEmitter(), { postMessage: vi.fn() })
  ;(process as unknown as { parentPort: typeof parent }).parentPort = parent
  vi.resetModules()
  await import('../src/core/index')
  await vi.waitFor(() => expect(parent.postMessage).toHaveBeenCalledWith({ type: 'ready' }), { timeout: BOOT })
  const events: CoreEvent[] = []
  const handlers: ((m: { data: unknown }) => void)[] = []
  const waits = new Map<number, (r: unknown) => void>()
  parent.emit('message', {
    data: undefined,
    ports: [{ on: (ev: string, fn: (m: { data: unknown }) => void) => void (ev === 'message' && handlers.push(fn)), start: () => {}, postMessage: (w: Wire) => ('event' in w ? void events.push(w.event) : waits.get(w.id)?.('result' in w ? w.result : w)) }]
  })
  let id = 0
  return {
    events,
    call: (method, params = {}) => new Promise((resolve) => (waits.set(++id, resolve), handlers.forEach((h) => h({ data: { id, method, params } })))),
    replies: (conversationId) => {
      const last = new Map<string, Message>()
      for (const e of events) if (e.type === 'message' && e.message.author.kind === 'agent' && e.message.conversationId === conversationId) last.set(e.message.id, e.message)
      return [...last.values()]
    }
  }
}

beforeEach(() => {
  for (const k of ['shell', 'claude', 'rest'] as const) hold[k] = hold.gate()
  hold.checks = []
  hold.runs = []
  hold.moved = false
  hold.found = ['claude']
})

describe('a message sent as the app opens', () => {
  it('is answered after the login shell and its own harness; routines wait for every one', async () => {
    const due = Date.now() - 1_000
    const app = await open((db) => db.saveRoutine({ id: 'r1', name: 'Due', agentId: 'a2', conversationId: 'd-a2', prompt: 'the routine', schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: new Date(due).toTimeString().slice(0, 5) }, enabled: true, createdAt: 1, nextAt: due }))
    void app.call('sendMessage', { conversationId: 'd-a1', text: 'hello there' })
    void app.call('refreshEngines') // a screen asks for a check before the shell answered
    hold.claude.open()
    await still()
    expect(hold.checks).toEqual([]) // nothing is looked for on the PATH from before
    expect(hold.runs).toEqual([])

    hold.claude = hold.gate()
    hold.shell.open()
    await vi.waitFor(() => expect(hold.checks).toEqual([expect.stringContaining('/shell/bin')]))
    await still()
    expect(hold.runs).toEqual([]) // the last run's check isn't enough
    expect(app.replies('d-a1')).toEqual([])

    hold.claude.open()
    await vi.waitFor(() => expect(app.replies('d-a1')[0]?.run?.status).toBe('done'), { timeout: 5_000 })
    // Where this check found it, not where the last one did; and with the shell's PATH.
    expect(hold.runs[0]).toMatchObject({ bin: '/shell/bin/claude', path: expect.stringContaining('/shell/bin') as string })
    expect(hold.runs.filter((r) => r.prompt.includes('the routine'))).toEqual([])
    expect(app.replies('d-a2')).toEqual([])

    hold.rest.open()
    await vi.waitFor(() => expect(app.replies('d-a2')[0]?.run?.status).toBe('done'), { timeout: 5_000 })
    expect(hold.checks).toHaveLength(1)
  }, BOOT)

  it('names a model of Codex’s own list as the last check did, before Codex lists them again', async () => {
    hold.found = ['codex']
    const app = await open((db) => db.saveAgent({ ...agent('a1'), modelId: 'codex:gpt-9' }))
    void app.call('sendMessage', { conversationId: 'd-a1', text: 'hello there' })
    hold.shell.open()
    hold.claude.open()
    await vi.waitFor(() => expect(app.replies('d-a1')[0]?.run?.status).toBe('done'), { timeout: 5_000 })
    const said = app.events.flatMap((e) => (e.type === 'message' ? (e.message.run?.steps ?? []).map((s) => s.detail) : []))
    expect(said).toContain('Codex · GPT-9 Kept')
  }, BOOT)

  it('looks again, with a new check, for a harness that moved right after it was found', async () => {
    hold.moved = true
    const app = await open(() => {})
    void app.call('sendMessage', { conversationId: 'd-a1', text: 'hello there' })
    hold.shell.open()
    hold.claude.open()
    await still()
    expect(app.replies('d-a1')[0]?.run?.status).toBe('working') // the check still running found it there: that one won't do
    hold.rest.open()
    await vi.waitFor(() => expect(app.replies('d-a1')[0]?.run?.status).toBe('failed'), { timeout: 5_000 }) // nowhere here either
    expect(hold.checks).toHaveLength(2)
  }, BOOT)

  const cut = (db: Db): void => {
    const at = Date.now() - 60_000
    db.saveMessage({ id: 'm1', conversationId: 'd-a2', author: { kind: 'person', id: db.ownerId() }, text: 'the cut one', at })
    db.saveMessage({ id: 'm2', conversationId: 'd-a2', author: { kind: 'agent', id: 'a2' }, text: '', at: at + 1, run: { status: 'working', depth: 1, steps: [], replyTo: 'm1' } })
  }
  it.each([
    ['the app closed on a reply, which goes on first', cut],
    ['a team has no heritage date yet, which says who reads what', (db: Db): void => void db.addPerson({ id: 'p-ana', name: 'Ana', about: '', role: 'member' })],
    ['an update changed what the Tuca is told', (db: Db): void => db.saveAgent({ ...agent('t1'), kind: 'tuca', role: OLD_TUCA_ROLES[0]! })]
  ])('waits for the whole check when %s', async (_what, prepare) => {
    const app = await open(prepare)
    void app.call('sendMessage', { conversationId: 'd-a1', text: 'hello there' })
    hold.shell.open()
    hold.claude.open()
    await still()
    expect(hold.runs).toEqual([])
    hold.rest.open()
    await vi.waitFor(() => expect(app.replies('d-a1')[0]?.run?.status).toBe('done'), { timeout: 5_000 })
    if (prepare === cut) await vi.waitFor(() => expect(app.replies('d-a2').at(-1)?.run?.status).toBe('done'), { timeout: 5_000 })
  }, BOOT)
})
