// The first reply after the app opens waits for the login shell and for its own harness, not for every one installed.
// What these hold: nothing is decided by a check that isn't over, whatever order the harnesses answer in.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { EngineCheck, settingsOnceChecked, type EngineFindings } from '../src/core/engine-check'
import { detectEngines } from '../src/core/engines/detect'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, EngineEvent, Turn } from '../src/core/engines/types'
import { Runner } from '../src/core/runs'
import { ENGINE_IDS, type Agent, type EngineId, type EngineStatus, type Message, type Settings } from '../src/shared/types'

const signedIn: EngineStatus = { installed: true, loggedIn: true, path: '/bin/new', route: 'plan' }
const signedOut: EngineStatus = { installed: true, loggedIn: false, path: '/bin/new' }
const missing: EngineStatus = { installed: false, loggedIn: false }
type Statuses = Partial<Record<EngineId, EngineStatus>>
const all = (over: Statuses): Record<EngineId, EngineStatus> => Object.fromEntries(ENGINE_IDS.map((e) => [e, over[e] ?? missing])) as Record<EngineId, EngineStatus>
const agent = (extra: Partial<Agent> = {}): Agent => ({ id: 'a1', name: 'lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })

// A start of the app, answered by hand: the login shell, each harness, and the end of the check.
interface Start {
  runner: Runner
  check: EngineCheck
  settings: (only?: EngineId[]) => Promise<Settings>
  shellRead: () => void
  answers: (engine: EngineId, status: EngineStatus) => void
  over: (found: Statuses) => Promise<void>
  breaks: () => Promise<void>
}
let db: Db
let dir: string
let settings: Omit<Settings, 'engines'>
let turns: { engine: EngineId; turn: Turn }[]
let runs: Partial<Record<EngineId, (t: Turn) => AsyncIterable<EngineEvent>>>
let warmed: string[]

// `kept`: what the last run's check found; undefined, there never was one.
function start(kept: Statuses | undefined): Start {
  // Its own: a case may end with a reply still going, which isn't the next one's.
  const [mine, answers] = [turns, runs]
  const file = join(dir, 'engines.json')
  if (kept) writeFileSync(file, JSON.stringify({ engines: all(kept), listed: {}, codexCatalog: [] }))
  let heard!: (engine: EngineId, status: EngineStatus) => void
  let end!: (f: Omit<EngineFindings, 'accounts'>) => void
  let fail!: (e: Error) => void
  let shellRead!: () => void
  const shell = new Promise<void>((r) => (shellRead = r))
  const check = new EngineCheck({
    file,
    all: (tell) => ((heard = tell), new Promise((ok, no) => ((end = ok), (fail = no)))),
    one: async () => ({ status: signedIn })
  })
  const everyOne = shell.then(() => check.detect().catch(() => undefined))
  const now = (): Settings => ({ ...settings, engines: { ...check.current.engines, endpoint: settings.endpoint ? { installed: true, loggedIn: true, route: 'endpoint' } : missing } })
  const once = settingsOnceChecked({ check, all: everyOne, started: shell, settings: now })
  const engines = Object.fromEntries(
    ENGINE_IDS.map((id) => {
      const base = fakeEngine(id, { delayMs: 1, ...(id === 'claude' ? { warmed, sessions: true } : {}) })
      return [id, { ...base, run: (turn: Turn) => (mine.push({ engine: id, turn }), (answers[id] ?? base.run)(turn)) } satisfies Engine]
    })
  ) as Record<EngineId, Engine>
  const runner = new Runner({ db, engines, settings: once, emit: () => {}, workDir: join(dir, 'agents') })
  return {
    runner,
    check,
    settings: once,
    shellRead,
    answers: (engine, status) => heard(engine, status),
    over: async (found) => (end({ engines: all(found), listed: {}, codexCatalog: [] }), void (await everyOne)),
    breaks: async () => (fail(new Error('a CLI broke')), void (await everyOne))
  }
}
const replies = (): Message[] => db.messages().filter((m) => m.author.kind === 'agent')
const ran = (): EngineId[] => turns.map((t) => t.engine)
// Long enough for anything that was going to happen by itself to have happened.
const still = (): Promise<void> => new Promise((r) => setTimeout(r, 60))
const outOfPlan = async function* (): AsyncIterable<EngineEvent> {
  yield { type: 'error', message: "You've hit your limit · resets 5pm" }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tucano-first-'))
  db = new Db(join(dir, 'test.db'))
  settings = { workspaceName: 'Edu', context: '', routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 0, approvalTtlHours: 24, theme: 'system', language: 'en' }
  turns = []
  runs = {}
  warmed = []
  db.saveAgent(agent())
  db.saveAgent(agent({ id: 'a2', name: 'theo', handle: 'theo' }))
  db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
  db.createConversation({ id: 'c1', kind: 'channel', name: 'team', members: ['a1', 'a2'] })
})

describe('the first reply', () => {
  it('goes once its own harness answered, with the others still being asked', async () => {
    const s = start({ claude: signedIn, codex: signedIn })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    s.answers('opencode', signedIn) // the wrong ones first
    s.answers('codex', signedOut)
    await still()
    expect(ran()).toEqual([]) // the last run's check said signed in: that isn't enough
    s.answers('claude', signedIn)
    await expect.poll(() => replies()[0]?.run?.status).toBe('done')
    expect(ran()[0]).toBe('claude') // and the rest of the check never ended
  })

  it('never before the login shell was read', async () => {
    const s = start({ claude: signedIn })
    void s.check.detect() // a screen asked for a check already
    s.answers('claude', signedIn)
    await s.runner.send('d1', 'hi')
    await still()
    expect(ran()).toEqual([])
    s.shellRead()
    await expect.poll(ran).toEqual(['claude'])
  })

  it('runs on what this check found, not on the last one', async () => {
    const s = start({ claude: { ...signedOut, path: '/bin/old' } })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    expect(replies()).toEqual([]) // it was signed out: it doesn't say so before looking
    s.answers('claude', signedIn)
    expect(s.check.current.engines.claude.path).toBe('/bin/new')
    await expect.poll(() => replies()[0]?.run?.status).toBe('done')
  })

  it.each([['signed out', signedOut], ['missing', missing]])('with its harness %s, says so only when every one was checked', async (_what, status) => {
    const s = start({ claude: signedIn })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    s.answers('claude', status)
    await still()
    expect(replies()).toEqual([])
    await s.over({ claude: status, codex: signedIn })
    await expect.poll(() => replies()[0]?.run?.status).toBe('failed')
    expect(ran()).toEqual([]) // nor does it go to another one
  })

  it('waits for every one when there was never a check, or when this one breaks before its own answer', async () => {
    const first = start(undefined)
    await first.runner.send('d1', 'hi')
    first.shellRead()
    await still()
    first.answers('claude', signedIn)
    await still()
    expect(ran()).toEqual([])
    expect(first.check.current.engines.claude.checking).toBe(true) // the screens still say it's being checked
    await first.over({ claude: signedIn })
    await expect.poll(ran).toEqual(['claude'])

    turns = []
    const s = start({ claude: signedIn })
    await s.runner.send('d1', 'again')
    s.shellRead()
    await still()
    expect(ran()).toEqual([])
    await s.breaks()
    await expect.poll(ran).toEqual(['claude']) // the last check stands, as before
  })

  it('on an endpoint needs no harness, and waits for the shell all the same', async () => {
    settings.endpoint = { baseUrl: 'http://127.0.0.1:1/v1', models: ['m'] } as Settings['endpoint']
    db.saveAgent(agent({ modelId: 'endpoint:m' }))
    const s = start({ claude: signedIn })
    await s.runner.send('d1', 'hi')
    await still()
    expect(ran()).toEqual([])
    s.shellRead()
    await still()
    s.answers('endpoint', missing) // as detectEngines says at once: nothing to look for
    await expect.poll(ran).toEqual(['endpoint'])
  })

  it('waits for the logins too, when its harness has more than one', async () => {
    settings.accounts = [{ id: 'w1', engine: 'claude', name: 'Work', loggedIn: true }]
    const s = start({ claude: signedIn })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    s.answers('claude', signedIn)
    await still()
    expect(ran()).toEqual([])
    await s.over({ claude: signedIn })
    await expect.poll(ran).toEqual(['claude'])
  })

  it('of an agent moved to another harness meanwhile waits for that one', async () => {
    const s = start({ claude: signedIn, codex: signedOut })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    db.saveAgent(agent({ modelId: 'gpt-5.6-luna' }))
    s.answers('claude', signedIn)
    await still()
    expect(ran()).toEqual([])
    expect(replies()).toEqual([]) // no "sign in" for the one it hasn't heard from
    s.answers('codex', signedIn)
    await expect.poll(ran).toEqual(['codex'])
  })
})

describe('what runs on another harness', () => {
  it('a reserve is taken only once that harness was checked too', async () => {
    db.saveAgent(agent({ fallbackModelId: 'gpt-5.6-luna' }))
    runs.claude = outOfPlan
    const s = start({ claude: signedIn, codex: signedOut })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    s.answers('claude', signedIn)
    await expect.poll(ran).toEqual(['claude'])
    await still()
    expect(replies()[0]?.run?.status).toBe('working') // not failed for lack of a reserve
    await s.over({ claude: signedIn, codex: signedIn })
    await expect.poll(() => replies()[0]?.run?.status).toBe('done')
    expect(ran()).toEqual(['claude', 'codex'])
  })

  it('a reserve that was signed in at the last check and no longer is isn’t taken', async () => {
    db.saveAgent(agent({ fallbackModelId: 'gpt-5.6-luna' }))
    runs.claude = outOfPlan
    const s = start({ claude: signedIn, codex: signedIn })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    s.answers('claude', signedIn)
    await expect.poll(ran).toEqual(['claude'])
    await s.over({ claude: signedIn, codex: signedOut })
    await expect.poll(() => replies()[0]?.run?.status).toBe('failed')
    expect(ran()).toEqual(['claude'])
  })

  it('a reply stopped while it waits for its reserve stays stopped', async () => {
    db.saveAgent(agent({ fallbackModelId: 'gpt-5.6-luna' }))
    runs.claude = outOfPlan
    const s = start({ claude: signedIn, codex: signedIn })
    await s.runner.send('d1', 'hi')
    s.shellRead()
    await still()
    s.answers('claude', signedIn)
    await expect.poll(ran).toEqual(['claude'])
    await still()
    s.runner.stop(replies()[0]!.id)
    await s.over({ claude: signedIn, codex: signedIn })
    await expect.poll(() => replies()[0]?.run?.status).toBe('stopped')
    expect(ran()).toEqual(['claude'])
  })
})

describe('in a channel', () => {
  it('the router waits for its own harness, and the reply for its agent’s', async () => {
    settings.routerModel = 'gpt-5.6-luna'
    const s = start({ claude: signedIn, codex: signedIn })
    await s.runner.send('c1', 'can someone look at this?')
    s.shellRead()
    await still()
    s.answers('codex', signedIn)
    await expect.poll(ran).toEqual(['codex']) // it picked
    await still()
    expect(ran()).toEqual(['codex'])
    s.answers('claude', signedIn)
    await expect.poll(ran).toEqual(['codex', 'claude'])
  })

  it('a router whose harness is signed out picks with the others once they were all checked', async () => {
    settings.routerModel = 'gpt-5.6-luna'
    const s = start({ claude: signedOut, codex: signedIn })
    await s.runner.send('c1', 'can someone look at this?')
    s.shellRead()
    await still()
    s.answers('codex', signedOut)
    await still()
    expect(ran()).toEqual([])
    await s.over({ claude: signedIn, codex: signedOut })
    await expect.poll(ran).toEqual(['claude', 'claude']) // the pick, then the reply
  })

  it('a router out of its plan picks with a harness only once that one was checked', async () => {
    settings.routerModel = 'gpt-5.6-luna'
    runs.codex = outOfPlan
    const s = start({ claude: signedOut, codex: signedIn })
    await s.runner.send('c1', 'can someone look at this?')
    s.shellRead()
    await still()
    s.answers('codex', signedIn)
    await expect.poll(ran).toEqual(['codex'])
    await still()
    expect(db.messages().some((m) => m.author.kind === 'system' && m.run?.status === 'working')).toBe(true) // still picking
    await s.over({ claude: signedIn, codex: signedIn })
    await expect.poll(() => ran().slice(0, 3)).toEqual(['codex', 'claude', 'claude']) // the reserve's pick, then the reply
  })

  it('a router moved to another harness meanwhile waits for that one', async () => {
    const s = start({ claude: signedIn, codex: signedOut })
    await s.runner.send('c1', 'can someone look at this?')
    s.shellRead()
    await still()
    settings = { ...settings, routerModel: 'gpt-5.6-luna' }
    s.answers('claude', signedIn)
    await still()
    expect(ran()).toEqual([])
    s.answers('codex', signedIn)
    await expect.poll(() => ran()[0]).toBe('codex')
  })

  it('typing starts the router’s process as soon as its harness answered', async () => {
    const s = start({ claude: signedIn })
    const typing = s.runner.typing('c1')
    s.shellRead()
    await still()
    expect(warmed).toEqual([])
    s.answers('claude', signedIn)
    await typing
    expect(warmed).toEqual(['warm haiku'])
  })
})

describe('everything else', () => {
  it('waits for the whole check, as before', async () => {
    const s = start({ claude: signedIn, codex: signedIn })
    let done = false
    void s.settings().then(() => (done = true)) // the memory, the titles, routines, a connection test
    s.shellRead()
    await still()
    for (const e of ENGINE_IDS) s.answers(e, signedIn)
    await still()
    expect(done).toBe(false)
    await s.over({ claude: signedIn })
    await expect.poll(() => done).toBe(true)
  })

  it('a harness not heard from yet shows what the last check found, and changes once', async () => {
    const s = start({ claude: signedIn, codex: signedIn })
    s.shellRead()
    await still()
    s.answers('claude', signedOut)
    expect(s.check.current.engines.claude).toEqual(signedOut)
    expect(s.check.current.engines.codex).toEqual(signedIn)
    await s.over({ claude: signedOut, codex: signedOut })
    expect(s.check.current.engines.codex).toEqual(signedOut)
    // Checked again later: the screens change when that check ends, not harness by harness.
    const again = s.check.detect()
    s.answers('claude', signedIn)
    expect(s.check.current.engines.claude).toEqual(signedOut)
    await s.over({ claude: signedIn })
    expect((await again).engines.claude).toEqual(signedIn)
  })

  it('a prompt that waited its turn while the app opened is answered once', async () => {
    settings.repliesAtOnce = 1
    let end!: () => void
    const held = new Promise<void>((r) => (end = r))
    const base = fakeEngine('claude', { delayMs: 1 })
    runs.claude = async function* (t) {
      if (turns.length === 1) await held
      yield* base.run(t)
    }
    const s = start({ claude: signedIn })
    s.shellRead()
    await still()
    s.answers('claude', signedIn)
    await s.runner.send('d1', 'one')
    await s.runner.send('d1', 'two')
    expect(db.queuedMessages().map((m) => m.text)).toEqual(['two'])
    await s.over({ claude: signedIn })
    await s.runner.resumeQueued() // what the last run left waiting: "two" isn't of those
    end()
    await s.runner.idle()
    expect(replies()).toHaveLength(2)
  })
})

// Programs that answer late, or not until told to, where the check looks for the real ones.
describe.skipIf(process.platform === 'win32')('asking the harnesses', () => {
  let bin: string
  const saved = { ...process.env }
  const install = (name: string, script: string): void => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const waitFor = (name: string): string => `while [ ! -e '${join(dir, name)}' ]; do sleep 0.05; done`
  beforeEach(() => {
    bin = join(dir, 'bin')
    mkdirSync(bin)
    // Nothing of whoever runs the tests: npm tells its own prefix to what it runs, and the check looks there too.
    for (const k of Object.keys(process.env)) if (/^npm_config_prefix$/i.test(k)) delete process.env[k]
    process.env['HOME'] = dir
    process.env['PATH'] = [bin, '/usr/bin', '/bin'].join(delimiter)
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  it('tells of each one when it answers, and ends with the same', async () => {
    install('claude', `[ "$1" = auth ] && echo '{"loggedIn":true,"authMethod":"claude.ai"}' || echo 2.1.0`)
    install('codex', `${waitFor('codex-may')}; [ "$1" = login ] && echo 'Logged in using ChatGPT' || echo 0.177.1`)
    install('pi', `${waitFor('pi-may')}; [ "$1" = --version ] && echo 1.0.0 || printf 'provider model\\nopenai gpt\\n'`)
    const heard: [EngineId, EngineStatus][] = []
    let over = false
    const check = detectEngines(join(dir, 'codex-home'), join(dir, 'cline'), async () => ({}), (e, s) => void heard.push([e, s])).finally(() => (over = true))
    const has = (e: EngineId): boolean => heard.some(([x]) => x === e)
    await expect.poll(() => has('claude'), { timeout: 5_000 }).toBe(true)
    expect(over).toBe(false)
    expect(has('codex') || has('pi')).toBe(false)
    writeFileSync(join(dir, 'pi-may'), '')
    await expect.poll(() => has('pi'), { timeout: 5_000 }).toBe(true)
    expect(has('codex')).toBe(false)
    writeFileSync(join(dir, 'codex-may'), '')
    const found = await check
    expect(heard.map(([e]) => e).sort()).toEqual([...ENGINE_IDS].sort()) // each one, once
    for (const [e, s] of heard) expect(found.engines[e], e).toEqual(s)
    expect(found.engines.claude.loggedIn && found.engines.codex.loggedIn && found.engines.pi.loggedIn).toBe(true)
  })

  it("only DeepSeek Harness waits for the shell's variables", async () => {
    let asked = 0
    const never = (): Promise<NodeJS.ProcessEnv> => (asked++, new Promise(() => {}))
    expect((await detectEngines(join(dir, 'codex-home'), join(dir, 'cline'), never)).engines.dsh).toEqual(missing)
    expect(asked).toBe(0)
    expect(process.env['PATH']).not.toContain('homebrew')
    install('dsh', 'echo 1.2.3')
    const found = await detectEngines(join(dir, 'codex-home'), join(dir, 'cline'), async () => ({ DEEPSEEK_API_KEY: 'sk-made-up' }))
    expect(found.engines.dsh).toMatchObject({ installed: true, loggedIn: true })
    expect(existsSync(join(dir, 'codex-home'))).toBe(false)
  })
})
