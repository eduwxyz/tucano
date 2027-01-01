// What the person follows of a piece of work, as the runs keep it: the stages the agent tells, the files it changed,
// their words reaching a colleague halfway, a result checked again after a change, and a choice between pictures.
// End to end with scripted agents, real commands and a real repository.
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Computers } from '../src/core/computer'
import { changesKey, EDITS } from '../src/core/changes'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway, textResult } from '../src/core/gateway'
import { shellCommand } from '../src/core/platform'
import { Runner } from '../src/core/runs'
import { stillWaits } from '../src/shared/run-progress'
import type { Agent, Message, Settings } from '../src/shared/types'
import { until as soon } from './helpers/node-link'

const until = (f: () => unknown): Promise<unknown> => soon(f as () => boolean, 15_000)
type Call = (tool: string, args: Record<string, unknown>) => Promise<string>
type Play = (call: Call, prompt: string, tools: unknown) => Promise<string>
const NAMES = ['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as const

const system: Record<string, string> = {}
let dir: string, db: Db, gateway: Gateway, runner: Runner, plays: Record<string, Play[]>
const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b.c' }
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
// Seconds a test makes go by at once, for the server and for the agent's computer alike, and how far apart it puts their
// clocks: the server's ahead by so many.
let gone = 0
let apart = 0
const realNow = Date.now.bind(Date)
const laterThere = (command: string): string => `date() { if [ "$1" = +%s ]; then echo $(($(command date +%s) + ${gone})); else command date "$@"; fi; }\n${command}`
const bash = (command: string): Promise<ReturnType<typeof textResult>> =>
  new Promise((r) => {
    const sh = shellCommand(gone > 0 ? laterThere(command) : command, env)
    execFile(sh.file, sh.args, { cwd: dir, env: sh.env, windowsVerbatimArguments: sh.verbatim }, (e, out, err) => r(textResult(`exit code ${e ? 1 : 0}\n--- stdout ---\n${out}${err}`, !!e)))
  })
const agent = (id: string, o: Partial<Agent> = {}): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: true, computerKind: 'mac', archived: false, ...o })
const engine: Engine = {
  id: 'claude',
  async *run(turn) {
    const client = new Client({ name: 'scripted', version: '0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl!)))
    const who = /Rui\b/.test(turn.system.slice(0, 60)) ? 'rui' : 'lia'
    system[who] = turn.system
    const play = plays[who]!.shift() ?? (async () => 'ok')
    const text = await play(async (tool, args) => ((await client.callTool({ name: tool, arguments: args })).content as { text?: string }[]).map((c) => c.text ?? '').join('\n'), turn.prompt, (await client.listTools()).tools)
    await client.close()
    yield { type: 'done', text, usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 }, context: 1_000 }
  }
}
const replies = (id = 'lia'): Message[] => db.messages().filter((m) => m.author.kind === 'agent' && m.author.id === id && !!m.run && !m.run.delegation).sort((a, b) => a.at - b.at)
const last = (id = 'lia'): Message => replies(id).at(-1)!
const patches = (m: Message, set: string): Record<string, string> => JSON.parse(db.stepOutput(m.id, changesKey(set)) ?? '{}') as Record<string, string>
const gate = (): { open: () => void; wait: Promise<void> } => {
  let open = (): void => {}
  const wait = new Promise<void>((r) => (open = r))
  return { open, wait }
}
// What a test holds back, or moves, inside the runner.
interface Insides {
  jobs: Map<string, { createdAt: number }>
  placeShell: (at: unknown, script: string) => Promise<string>
  readChanges: (m: Message, edits: unknown) => Promise<void>
}
const insides = (): Insides => runner as unknown as Insides
// How the scripts begin that say which repositories a reply went into, and what changed in one.
const PLACES = '# Tucano: the projects this work went into'
const LOOK = '# Tucano: what this work changed'
// Each look at what changed waits to be let go, and is noted once it is over.
interface Looks {
  asked: { open: () => void }[]
  over: Set<string>
}
const holdLooks = (): Looks => {
  const looks: Looks = { asked: [], over: new Set() }
  const inside = insides()
  const shell = inside.placeShell.bind(runner)
  const read = inside.readChanges.bind(runner)
  inside.placeShell = async (at, script) => {
    if (script.startsWith(LOOK)) {
      const look = gate()
      looks.asked.push(look)
      await look.wait
    }
    return await shell(at, script)
  }
  inside.readChanges = async (m, edits) => {
    await read(m, edits)
    looks.over.add(m.id)
  }
  return looks
}
// A minute goes by, or so many seconds, before the agent's computer does what these scripts ask, or before it says so.
const slowly = (scripts: string, when: 'to start' | 'to answer', secs = 60): void => {
  const inside = insides()
  const shell = inside.placeShell.bind(runner)
  inside.placeShell = async (at, script) => {
    const late = script.startsWith(scripts)
    if (late && when === 'to start') {
      gone += secs
    }
    const said = await shell(at, script)
    if (late && when === 'to answer') {
      gone += secs
    }
    return said
  }
}
// Over once the next look at what changed is, by its own word: until() goes by the clock, which such a test moves.
const nextLook = async (): Promise<void> => {
  const over = gate()
  const inside = insides()
  const read = inside.readChanges.bind(runner)
  inside.readChanges = async (m, edits) => {
    await read(m, edits)
    over.open()
  }
  await over.wait
}
const letGo = async (looks: Looks, n: number, id: string): Promise<void> => {
  await until(() => looks.asked.length > n)
  looks.asked[n]!.open()
  await until(() => looks.over.has(id))
}
const mineOf = (id: string): string[] => (db.message(id)!.run!.changes ?? []).flatMap((c) => c.mine ?? c.files.map((f) => f.path))
const runsIn = (at: string, command: string): Play => async (call) => {
  await call('bash', { _stage: 'Mudar', command: `cd '${at}' && ${command}` })
  return 'Pronto.'
}
// A reply and the next one in `at`, with the look at the first one's over at the moment given: whose each file is.
const BEFORE_IT_ENDS = 'before the next one ends'
const DURING_ITS_LOOK = 'while the next one is looked at'
const AFTER_ITS_LOOK = 'after the next one was looked at'
const oneAfterTheOther = async (at: string, looks: Looks, when: string, first: string, next: string, there = at): Promise<string[][]> => {
  const n = looks.asked.length
  plays.lia!.push(runsIn(at, first))
  await runner.send('dm', 'primeiro')
  await runner.idle()
  await until(() => looks.asked.length === n + 1)
  const one = last().id
  plays.lia!.push(async (...a) => {
    const said = await runsIn(there, next)(...a)
    if (gone > 0) {
      // The disk goes by the real clock: what was just written there is dated by the one the test moved.
      utimesSync(join(there, 'b.txt'), Date.now() / 1000, Date.now() / 1000)
    }
    if (when === BEFORE_IT_ENDS) {
      await letGo(looks, n, one)
    }
    return said
  })
  await runner.send('dm', 'depois')
  await runner.idle()
  await until(() => looks.asked.length === n + 2)
  const two = last().id
  if (when === DURING_ITS_LOOK) {
    await letGo(looks, n, one)
  }
  await letGo(looks, n + 1, two)
  if (when === AFTER_ITS_LOOK) {
    await letGo(looks, n, one)
  }
  return [mineOf(one), mineOf(two)]
}
const seeded = (name = 'seed'): string => {
  const at = join(dir, name)
  mkdirSync(at)
  git(at, 'init', '-qb', 'main')
  writeFileSync(join(at, 'a.txt'), 'one\n')
  writeFileSync(join(at, 'b.txt'), 'one\n')
  git(at, 'add', '.')
  execFileSync('git', ['commit', '-qm', 'start'], { cwd: at, env: { ...env, GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' } })
  return at.replaceAll('\\', '/')
}

beforeEach(async () => {
  gone = 0
  apart = 0
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + (gone + apart) * 1000)
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'follow-')))
  plays = { lia: [], rui: [] }
  db = new Db(join(dir, 'server.db'))
  gateway = new Gateway()
  await gateway.start()
  runner = new Runner({
    db,
    gateway,
    engines: Object.fromEntries(NAMES.map((n) => [n, n === 'claude' ? engine : fakeEngine(n)])) as Record<(typeof NAMES)[number], Engine>,
    settings: async () => ({ workspaceName: 'Ana', context: '', engines: Object.fromEntries(NAMES.map((n) => [n, { installed: true, loggedIn: true }])), routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', approvalTtlHours: 24, autonomy: 'free' }) as unknown as Settings,
    emit: () => {},
    workDir: join(dir, 'work'),
    dataDir: dir,
    computers: { call: async (_a: Agent, name: string, args: Record<string, unknown>) => ({ result: name === 'bash' ? await bash(String(args['command'])) : textResult('ok') }) } as unknown as Computers
  })
  db.saveAgent(agent('lia'))
  db.saveAgent(agent('rui', { reportsTo: 'lia' }))
  db.createConversation({ id: 'dm', kind: 'dm', name: 'lia', members: ['lia'], owner: db.ownerId() })
})
afterEach(async () => {
  runner.stopAll()
  await gateway.stop()
  db.close()
  vi.restoreAllMocks()
})

describe('the stages', () => {
  it('what the person approves is under way in the stage it was asked in, until it is done', async () => {
    const go = join(dir, 'go')
    mkdirSync(join(dir, 'gone')) // named from the folder it is in: a full path under Linux's /tmp is thrown away without asking
    plays.lia!.push(async (call) => {
      await call('bash', { _stage: 'Limpar a pasta', description: 'Apagar o teste', command: `for i in $(seq 200); do [ -e '${go}' ] && break; sleep 0.05; done; rm -rf gone` })
      return 'preciso do seu ok'
    })
    db.saveAgent(agent('lia', { autonomy: 'careful' }))
    await runner.send('dm', 'limpa')
    await until(() => db.approvals()[0]?.state === 'pending' && last().run!.status === 'waiting_approval')
    const deciding = runner.decide(db.approvals()[0]!.id, 'approved')
    const yes = () => last().run!.steps.find((s) => s.label === 'Aprovado' || s.label === 'Approved')
    await until(() => yes())
    expect(yes()).toMatchObject({ status: 'running', stage: 'Limpar a pasta', tool: 'bash' })
    expect(stillWaits(last().run)).toBe(true)
    const asked = last().id
    writeFileSync(go, '')
    await deciding
    const over = db.message(asked)!.run!
    expect(over.steps.filter((s) => s.approvalId).map((s) => [s.status, s.stage])).toEqual([['done', 'Limpar a pasta'], ['done', 'Limpar a pasta']])
    expect(over.steps.at(-1)!.ms).toBeGreaterThan(0)
    expect(stillWaits(over)).toBe(false)
  })

  it('go with each step, in the words the agent gave, and never reach the tool', async () => {
    let shown: { name: string; inputSchema: { required?: string[] } }[] = []
    plays.lia!.push(async (call, _p, tools) => {
      shown = tools as typeof shown
      await call('bash', { _stage: 'Escrever  o código. ', command: 'echo a' })
      await Promise.all([call('bash', { _stage: 'Testar', command: 'echo b' }), call('bash', { _stage: 'Escrever o código', command: 'echo c' })])
      return 'Pronto.'
    })
    await runner.send('dm', 'faz')
    await runner.idle()
    expect(shown.find((t) => t.name === 'bash')!.inputSchema.required).toContain('_stage')
    expect(shown.find((t) => t.name === 'ask_user')!.inputSchema.required ?? []).not.toContain('_stage')
    expect(system.lia).toContain('_stage')
    const by = Object.fromEntries(last().run!.steps.filter((s) => s.tool === 'bash').map((s) => [s.input, s.stage]))
    expect(by).toEqual({ 'echo a': 'Escrever o código', 'echo b': 'Testar', 'echo c': 'Escrever o código' })
    expect(JSON.stringify(last().run)).not.toContain('_stage')
  })
  it('a step without one is refused before it runs, though not on a short reply, nor for ever', async () => {
    const said: string[] = []
    plays.lia!.push(async (call) => {
      for (let i = 0; i < 8; i++) said.push(await call('bash', { command: `echo n${i}` }))
      return 'Pronto.'
    })
    await runner.send('dm', 'faz')
    await runner.idle()
    expect(said.map((t, i) => t.includes(`n${i}`))).toEqual([true, true, true, false, false, true, true, true])
    expect(said[3]).toContain('_stage')
    expect(last().run!.steps.filter((s) => s.tool === 'bash')).toHaveLength(6)
    expect(last().run!.status).toBe('done')
  })
})

describe('the files', () => {
  it('of a separate copy come from Git, once each time they changed; reading it again shows nothing', async () => {
    const seed = join(dir, 'seed')
    mkdirSync(seed)
    git(seed, 'init', '-qb', 'main')
    writeFileSync(join(seed, 'a.txt'), 'one\ntwo\n')
    git(seed, 'add', '.')
    git(seed, 'commit', '-qm', 'start')
    git(dir, 'clone', '-q', '--bare', seed, 'loja.git')
    git(dir, 'clone', '-q', 'loja.git', 'loja')
    let copy = ''
    plays.lia!.push(
      async (call) => {
        const said = await call('work_copy', { project: join(dir, 'loja'), topic: 'azul' })
        copy = db.workCopies()[0]?.path ?? said
        await call('bash', { _stage: 'Mudar', command: `cd '${copy}' && printf 'one\\n2\\n' > a.txt && echo novo > b.txt` })
        await call('write_file', { _stage: 'Mudar', path: `${copy}/b.txt`, content: 'novo\n' })
        await call('write_file', { _stage: 'Mudar', path: 'notas.md', content: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789\n' })
        return 'Mudei.'
      },
      async (call) => (await call('bash', { _stage: 'Mudar', command: `cd '${copy}' && cat a.txt` }), 'Só olhei.'),
      async (call) => (await call('bash', { _stage: 'Mudar', command: `cd '${copy}' && echo mais >> b.txt` }), 'Mudei de novo.')
    )
    await runner.send('dm', 'muda')
    await runner.idle()
    await until(() => last().run!.changes?.some((c) => c.whole))
    const first = last()
    const id = db.workCopies()[0]!.id
    expect(first.run!.changes).toEqual([
      { id, name: 'loja', branch: 'azul', whole: true, files: [{ path: 'a.txt', adds: 1, dels: 1, state: 'changed', at: expect.any(Number) }, { path: 'b.txt', adds: 1, dels: 0, state: 'new', at: expect.any(Number) }] },
      { id: EDITS, name: '', files: [{ path: 'notas.md', adds: 1, dels: 0, state: 'new', at: expect.any(Number) }] }
    ])
    expect(patches(first, id)['a.txt']).toContain('-two\n+2')
    expect(patches(first, EDITS)['notas.md']).not.toContain('abcdefghijklmnop') // a key never gets to a screen
    await runner.send('dm', 'olha')
    await runner.idle()
    await new Promise((r) => setTimeout(r, 400))
    expect(last().run!.changes).toBeUndefined()
    await runner.send('dm', 'mais')
    await runner.idle()
    await until(() => last().run!.changes)
    expect(last().run!.changes![0]!.files).toMatchObject([{ path: 'a.txt' }, { path: 'b.txt', adds: 2 }])
    expect(last().run!.changes![0]!.mine).toEqual(['b.txt'])
  })

  it('two agents in one copy at once: each reply has its own, also when the other one’s was read first', async () => {
    const seed = join(dir, 'seed')
    mkdirSync(seed)
    git(seed, 'init', '-qb', 'main')
    writeFileSync(join(seed, 'a.txt'), 'one\n')
    git(seed, 'add', '.')
    git(seed, 'commit', '-qm', 'start')
    git(dir, 'clone', '-q', '--bare', seed, 'loja.git')
    git(dir, 'clone', '-q', 'loja.git', 'loja')
    const [wrote, read] = [gate(), gate()]
    let copy = ''
    plays.lia!.push(
      async (call) => {
        await call('work_copy', { _stage: 'Abrir', project: join(dir, 'loja'), topic: 'dois' })
        copy = db.workCopies()[0]!.path
        return call('delegate', { to: 'rui', request: `escreva rui.txt em ${copy}` })
      },
      async (call) => (await wrote.wait, await call('bash', { _stage: 'Escrever', command: `cd '${copy}' && echo lia > lia.txt` }), 'Fiz a minha.'),
      async () => 'Pronto.'
    )
    plays.rui!.push(async (call) => (await call('bash', { _stage: 'Escrever', command: `cd '${copy}' && echo rui > rui.txt` }), wrote.open(), await read.wait, 'Fiz a minha.'))
    await runner.send('dm', 'dividam')
    await until(() => replies('rui').length)
    await runner.send('dm', 'e você faz a sua')
    await until(() => replies()[1]?.run?.changes) // read with both files there
    read.open()
    await runner.idle()
    await until(() => replies('rui')[0]?.run?.changes)
    expect(replies()[1]!.run!.changes![0]).toMatchObject({ mine: ['lia.txt'], files: [{ path: 'lia.txt' }, { path: 'rui.txt' }] })
    expect(replies('rui')[0]!.run!.changes![0]).toMatchObject({ mine: ['rui.txt'] })
  })

  it.each([
    { opens: true, where: 'the copy' },
    { opens: false, where: 'a repository the app did not open' }
  ])('one agent in $where, another on a file of the same path elsewhere: the one there has its own', async ({ opens }) => {
    git(dir, 'clone', '-q', '--bare', seeded(), 'loja.git')
    git(dir, 'clone', '-q', 'loja.git', 'loja')
    // It writes without saying what, once the other one did.
    const near = dir.replaceAll('\\', '/')
    const [fix, go, other] = [`${near}/fix.sh`, `${near}/go`, `${near}/outra`]
    writeFileSync(fix, `while [ ! -f '${go}' ]; do sleep 0.05; done\nmkdir -p src && echo lia > src/c.txt\n`)
    const [started, looked] = [gate(), gate()]
    plays.lia!.push(
      async (call) => {
        if (opens) {
          await call('work_copy', { _stage: 'Abrir', project: join(dir, 'loja'), topic: 'dois' })
        }
        return await call('delegate', { request: 'escreva a sua', to: 'rui' })
      },
      async (call) => {
        const at = opens ? db.workCopies()[0]!.path : `${near}/loja`
        await call('bash', { _stage: 'Olhar', command: `cd '${at}' && ls src/c.txt` })
        started.open()
        return await call('bash', { _stage: 'Escrever', command: `cd '${at}' && sh '${fix}'` })
      },
      async () => 'Pronto.'
    )
    plays.rui!.push(async (call) => {
      await started.wait
      await call('bash', { _stage: 'Escrever', command: `mkdir -p '${other}/src' && echo rui > '${other}/src/c.txt' && touch '${go}'` })
      // Still at work while the place of the other one is looked at.
      await looked.wait
      return 'Fiz a minha.'
    })
    await runner.send('dm', 'dividam')
    await until(() => replies('rui').length)
    await runner.send('dm', 'e você faz a sua')
    try {
      await until(() => replies()[1]?.run?.changes)
    } finally {
      looked.open()
      await runner.idle()
    }
    expect(replies()[1]!.run!.changes![0]!.files).toMatchObject([{ path: 'src/c.txt' }])
  })
})

describe.each([BEFORE_IT_ENDS, DURING_ITS_LOOK, AFTER_ITS_LOOK])('the files of a reply looked at late, %s', (when) => {
  it('are what it changed in a separate copy, and none when it only read', async () => {
    git(dir, 'clone', '-q', '--bare', seeded(), 'loja.git')
    git(dir, 'clone', '-q', 'loja.git', 'loja')
    plays.lia!.push(async (call) => await call('work_copy', { _stage: 'Abrir', project: join(dir, 'loja'), topic: 'azul' }))
    const looks = holdLooks()
    await runner.send('dm', 'abre')
    await runner.idle()
    await letGo(looks, 0, last().id)
    const at = db.workCopies()[0]!.path
    await expect(oneAfterTheOther(at, looks, when, 'cat a.txt b.txt', 'echo mais >> b.txt')).resolves.toStrictEqual([[], ['b.txt']])
    // Something that may write, and doesn't say what.
    await expect(oneAfterTheOther(at, looks, when, 'sh -c :', 'echo mais >> b.txt')).resolves.toStrictEqual([[], ['b.txt']])
    await expect(oneAfterTheOther(at, looks, when, 'echo dois >> b.txt && echo novo > c.txt', 'echo mais >> b.txt')).resolves.toStrictEqual([['b.txt', 'c.txt'], ['b.txt']])
  })

  it('and in a repository the app did not open', async () => {
    const at = seeded()
    const looks = holdLooks()
    await expect(oneAfterTheOther(at, looks, when, 'cat a.txt b.txt', 'echo mais >> b.txt')).resolves.toStrictEqual([[], ['b.txt']])
    // Something that may write, and doesn't say what.
    await expect(oneAfterTheOther(at, looks, when, 'sh -c :', 'echo mais >> b.txt')).resolves.toStrictEqual([[], ['b.txt']])
    await expect(oneAfterTheOther(at, looks, when, 'echo dois >> b.txt && echo novo > c.txt', 'echo mais >> b.txt')).resolves.toStrictEqual([['b.txt', 'c.txt'], ['b.txt']])
  })
})

describe('the files of a repository the app did not open', () => {
  it('a file is not lost to one of the same name, changed meanwhile in another repository', async () => {
    const at = seeded('loja')
    const other = seeded('outra-loja')
    writeFileSync(join(at, 'muda.sh'), 'echo dois >> b.txt\n')
    utimesSync(join(at, 'muda.sh'), 1_600_000_000, 1_600_000_000)
    await expect(oneAfterTheOther(at, holdLooks(), DURING_ITS_LOOK, 'sh muda.sh', 'echo mais >> b.txt', other)).resolves.toStrictEqual([['b.txt'], ['b.txt']])
  })

  it('one the next reply wrote over too is still of the first, however long it took to find the place', async () => {
    const looks = holdLooks()
    slowly(PLACES, 'to start', 5)
    await expect(oneAfterTheOther(seeded(), looks, BEFORE_IT_ENDS, 'echo dois >> b.txt && echo novo > c.txt', 'echo mais >> b.txt')).resolves.toStrictEqual([['b.txt', 'c.txt'], ['b.txt']])
  })

  const open = (): string => {
    const at = join(dir, 'loja')
    mkdirSync(at)
    git(at, 'init', '-qb', 'main')
    writeFileSync(join(at, 'a.txt'), 'one\ntwo\n')
    writeFileSync(join(at, 'dele.txt'), 'um\n')
    git(at, 'add', '.')
    execFileSync('git', ['commit', '-qm', 'start'], { cwd: at, env: { ...env, GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' } })
    return at.replaceAll('\\', '/')
  }
  it('a separate folder the agent made with git, edited by commands and committed, shows as any copy', async () => {
    const loja = open()
    const work = `${loja}-azul`
    plays.lia!.push(
      async (call) => {
        await call('bash', { _stage: 'Abrir', command: `git -C '${loja}' worktree add -q -b azul '${work}'` })
        await call('bash', { _stage: 'Mudar', command: `cd '${work}' && printf 'one\\n2\\n' > a.txt && echo novo > b.txt` })
        await call('write_file', { _stage: 'Mudar', path: `${work}/b.txt`, content: 'novo\n' })
        await call('bash', { _stage: 'Salvar', command: `cd '${work}' && git add . && git commit -qm azul` })
        return call('delegate', { to: 'rui', request: `reveja ${work}` })
      },
      async () => 'Pronto.'
    )
    plays.rui!.push(async (call) => (await call('bash', { _stage: 'Rever', command: `git -C '${loja}' worktree add -q --detach '${loja}-rever' azul && cd '${loja}-rever' && cat a.txt b.txt` }), 'Aprovado.'))
    await runner.send('dm', 'muda')
    await runner.idle()
    await until(() => replies()[0]!.run!.changes?.some((c) => c.whole))
    const [set, ...more] = replies()[0]!.run!.changes!
    expect(more).toEqual([])
    expect(set).toMatchObject({ name: 'loja', branch: 'azul', whole: true, files: [{ path: 'a.txt', adds: 1, dels: 1 }, { path: 'b.txt', adds: 1, state: 'new' }] })
    expect(set!.mine).toBeUndefined()
    expect(patches(replies()[0]!, set!.id)['a.txt']).toContain('-two\n+2')
    await new Promise((r) => setTimeout(r, 500))
    expect(replies('rui')[0]!.run!.changes).toBeUndefined()
  })
  it('goes on in another reply of the same work: the list keeps what the first one changed', async () => {
    const loja = open()
    plays.lia!.push(
      async (call) => {
        await call('bash', { _stage: 'Mudar', command: `cd '${loja}' && echo tres >> a.txt && echo novo > b.txt && git add . && git commit -qm um` })
        return call('delegate', { to: 'rui', request: `reveja ${loja}` })
      },
      async (call) => {
        // The first reply written down a moment before the work it is part of, as it may be.
        const job = insides().jobs.get(replies()[0]!.run!.job!)!
        job.createdAt = replies()[0]!.at + 1
        await call('bash', { _stage: 'Corrigir', command: `cd '${loja}' && echo mais > c.txt && git add . && git commit -qm dois` })
        return 'Pronto.'
      }
    )
    plays.rui!.push(async () => 'Falta o c.txt.')
    await runner.send('dm', 'muda')
    await runner.idle()
    await until(() => last().run!.changes?.some((c) => c.whole))
    const set = last().run!.changes!.find((c) => c.whole)!
    expect(set.files.map((f) => f.path)).toEqual(['a.txt', 'b.txt', 'c.txt'])
    expect(set.mine).toEqual(['c.txt'])
  })
  it("in the person's own folder, their unsaved work is not shown as the agent's", async () => {
    const loja = open()
    writeFileSync(join(loja, 'dele.txt'), 'dois\n')
    utimesSync(join(loja, 'dele.txt'), 1_600_000_000, 1_600_000_000)
    plays.lia!.push(async (call) => (await call('bash', { _stage: 'Mudar', command: `cd '${loja}' && echo tres >> a.txt` }), 'Mudei.'))
    await runner.send('dm', 'muda')
    await runner.idle()
    await until(() => last().run!.changes)
    expect(last().run!.changes![0]!.files.map((f) => f.path)).toEqual(['a.txt'])
    expect(Object.keys(patches(last(), last().run!.changes![0]!.id))).toEqual(['a.txt'])
  })

  it.each([
    { when: 'the look at it waits to start', slow: [LOOK, 'to start'] },
    { when: 'the look at it is slow to answer', slow: [LOOK, 'to answer'] },
    { when: 'the computer has to wake up first', slow: [PLACES, 'to start'] },
    { when: 'the computer’s clock is an hour behind', behind: 3600 },
    { when: 'the computer’s clock is an hour ahead', behind: -3600 }
  ] as { when: string; slow?: Parameters<typeof slowly>; behind?: number }[])('what the work changed shows, and nothing from before it, when $when', async ({ slow, behind }) => {
    const loja = open()
    // Theirs, half a minute before: one saved in Git, the other not.
    const before = new Date(realNow() - 30_000)
    writeFileSync(join(loja, 'a.txt'), 'one\ntwo\ntheirs\n')
    writeFileSync(join(loja, 'dele.txt'), 'dois\n')
    utimesSync(join(loja, 'a.txt'), before, before)
    utimesSync(join(loja, 'dele.txt'), before, before)
    execFileSync('git', ['commit', '-qm', 'theirs', 'a.txt'], { cwd: loja, env: { ...env, GIT_COMMITTER_DATE: before.toISOString() } })
    plays.lia!.push(runsIn(loja, 'echo tres >> a.txt'))
    apart = behind ?? 0
    if (slow !== undefined) {
      slowly(...slow)
    }
    const over = nextLook()
    await runner.send('dm', 'muda')
    await runner.idle()
    await over
    expect(last().run!.changes?.map((c) => c.files.map((f) => [f.path, f.adds, f.dels]))).toStrictEqual([[['a.txt', 1, 0]]])
  })
  it('what an approved command changed shows too, though the reply was over', async () => {
    const loja = open()
    plays.lia!.push(async (call) => (await call('bash', { _stage: 'Mudar', command: `cd '${loja}' && echo tres >> a.txt && git commit -qam tres` }), 'preciso do seu ok'))
    db.saveAgent(agent('lia', { autonomy: 'careful' }))
    await runner.send('dm', 'muda')
    await until(() => db.approvals()[0]?.state === 'pending' && last().run!.status === 'waiting_approval')
    const asked = last().id
    await runner.decide(db.approvals()[0]!.id, 'approved')
    await until(() => db.message(asked)!.run!.changes)
    expect(db.message(asked)!.run!.changes![0]).toMatchObject({ name: 'loja', files: [{ path: 'a.txt', adds: 1 }] })
    await runner.idle()
  })
})

describe('what waits for the person', () => {
  it.skipIf(process.platform !== 'darwin')('not a folder the work itself made; one that was there before, yes', async () => {
    const theirs = join(dir, 'dela')
    mkdirSync(theirs)
    await new Promise((r) => setTimeout(r, 3_100))
    let first = ''
    plays.lia!.push(async (call) => {
      await call('bash', { _stage: 'Testar', command: `mkdir -p '${dir}/minha/x'` })
      first = await call('bash', { _stage: 'Testar', command: `rm -rf '${dir}/minha' && echo apagada` })
      await call('bash', { _stage: 'Testar', command: `rm -rf '${theirs}'` })
      return 'preciso do seu ok'
    })
    db.saveAgent(agent('lia', { autonomy: 'normal' }))
    await runner.send('dm', 'testa')
    await until(() => last()?.run!.status === 'waiting_approval')
    expect(first).toContain('apagada')
    expect(db.approvals().map((a) => a.args['command'])).toEqual([`rm -rf '${theirs}'`])
  })

  it('and a request that keeps going round to the same colleague', async () => {
    const said: string[] = []
    const again: Play = async (call) => {
      const code = last().run!.delegations?.[0]?.id.slice(0, 8) ?? db.messages().flatMap((m) => m.run?.delegations ?? [])[0]!.id.slice(0, 8)
      said.push(await call('delegate', { to: 'rui', request: `reveja de novo ${said.length}`, continues: code }))
      return said.at(-1)!.includes('ask_user') ? (await call('ask_user', { questions: [{ question: 'Mais uma rodada?', kind: 'single', options: [{ label: 'Sim' }, { label: 'Não' }] }] }), '') : ''
    }
    plays.lia!.push(async (call) => (await call('delegate', { to: 'rui', request: 'reveja' }), ''), again, again, again, again, again)
    plays.rui!.push(...Array.from({ length: 6 }, (_, i): Play => async () => `Achei mais um problema, o número ${i}, bem diferente dos outros: ${'abcdef'[i]!.repeat(30)}.`))
    await runner.send('dm', 'faz e pede revisão')
    await until(() => last()?.run!.status === 'waiting_input')
    expect(replies('rui')).toHaveLength(4)
    expect(said).toHaveLength(4)
    expect(said[3]).toContain('4 vezes')
    await runner.send('dm', 'Sim', [], last().threadId)
    await until(() => replies('rui').length === 5)
    await runner.idle()
  })
})

// (Whoever they wrote to says which work it is about: another thing asked meanwhile isn't told to who is on the first.)
describe('the person changes something halfway', () => {
  it('and the colleague doing a part hears it at the next step', async () => {
    const [ready, said] = [gate(), gate()]
    const pass = async (call: (tool: string, args: Record<string, unknown>) => Promise<string>): Promise<string> => (await call('tell_running_reply', { text: 'troca pra azul' }), said.open(), 'Certo, mudo.')
    let heard = ''
    plays.lia!.push(async (call) => (await call('delegate', { to: 'rui', request: 'escreva os testes' }), ''), pass, async () => 'Pronto.')
    plays.rui!.push(async (call) => {
      ready.open()
      await said.wait
      heard = await call('bash', { _stage: 'Mudar', command: 'echo oi' })
      return 'Fiz em azul.'
    })
    await runner.send('dm', 'faz a página')
    await ready.wait
    await runner.send('dm', 'troca pra azul')
    await runner.idle()
    // With the mark that says it is the person's: without it an agent takes it for text from outside.
    const mark = /começando com \[([^\]]+)\]/.exec(system.rui!)![1]!
    expect(heard).toMatch(new RegExp(`\\[${mark}\\][^\\n]*troca pra azul`))
    expect(db.delegationsFrom('lia', 'dm', undefined).concat(db.delegationsFrom('lia', 'dm', db.messages()[0]!.id)).every((d) => !d.missed)).toBe(true)
  })

  it('and whoever asked is told when the colleague ended without reading it', async () => {
    const [ready, said] = [gate(), gate()]
    const pass = async (call: (tool: string, args: Record<string, unknown>) => Promise<string>): Promise<string> => (await call('tell_running_reply', { text: 'troca pra azul' }), said.open(), 'Certo, mudo.')
    let back = ''
    plays.lia!.push(async (call) => (await call('delegate', { to: 'rui', request: 'escreva os testes' }), ''), pass, async (_c, prompt) => ((back = prompt), 'Pronto.'))
    plays.rui!.push(async () => (ready.open(), await said.wait, 'Fiz.'))
    await runner.send('dm', 'faz a página')
    await ready.wait
    await runner.send('dm', 'troca pra azul')
    await runner.idle()
    expect(back).toMatch(/terminou antes de ler[^\n]*troca pra azul/)
  })
})

describe('the result', () => {
  it('is checked again when a file changed after the check, asked once', async () => {
    const card = { title: 'Página pronta', state: 'done', proof: { ran: 'npm test', now: '3 de 3' } }
    let first = ''
    let second = ''
    plays.lia!.push(async (call) => {
      await call('bash', { _stage: 'Mudar', command: 'echo npm test' })
      await call('edit_file', { path: 'a.ts', old_text: 'a', new_text: 'b' })
      first = await call('deliver_result', card)
      expect(last().run!.result).toBeUndefined()
      await call('bash', { _stage: 'Mudar', command: 'echo npm test' })
      second = await call('deliver_result', card)
      return 'Pronto.'
    })
    await runner.send('dm', 'faz')
    await runner.idle()
    expect(first).toContain('Confira de novo')
    expect(second).not.toContain('Confira de novo')
    expect(last().run!.result).toMatchObject({ title: 'Página pronta' })
  })
})

describe('a choice between pictures', () => {
  it('names the ones this work showed, and refuses one nobody saw', async () => {
    const ask = (image: string) => ({ questions: [{ question: 'Qual você prefere?', kind: 'single', options: [{ label: 'Da mata', image: 'mata.png' }, { label: 'Clássico', image }] }] })
    let refused = ''
    plays.lia!.push(async (call) => {
      for (const n of ['mata', 'classico']) db.saveArtifact({ id: n, agentId: 'lia', conversationId: 'dm', messageId: last().id, kind: 'image', name: `${n}.png`, title: n, source: `/w/${n}.png`, size: 1, createdAt: Date.now() })
      refused = await call('ask_user', ask('festa.png'))
      await call('ask_user', ask('classico.png'))
      return 'Fiz dois.'
    })
    await runner.send('dm', 'faz o cardápio')
    await runner.idle()
    expect(refused).toContain('festa.png')
    expect(last().run!.questions![0]!.options).toEqual([{ label: 'Da mata', image: 'mata' }, { label: 'Clássico', image: 'classico' }])
  })
})
