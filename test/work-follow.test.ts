// What the person follows of a piece of work, as the runs keep it: the stages the agent tells, the files it changed,
// their words reaching a colleague halfway, a result checked again after a change, and a choice between pictures.
// End to end with scripted agents, real commands and a real repository.
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
// A look at what changed in the copy at `at`, held until the test opens it, as Git slow to answer holds it (Windows).
const hold = (at: string) => {
  const [entered, opened, came] = [gate(), gate(), gate()]
  return { at, entered: entered.wait, enter: entered.open, open: opened.open, wait: opened.wait, came: came.wait, done: came.open }
}
let holds: ReturnType<typeof hold>[] = []
// What a look does once its computer's answer came is done by then: from there it goes on in promises alone.
const settled = (): Promise<void> => new Promise((r) => setImmediate(r))
const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b.c' }
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
const bash = (command: string): Promise<ReturnType<typeof textResult>> =>
  new Promise((r) => {
    const sh = shellCommand(command, env)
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

beforeEach(async () => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'follow-')))
  plays = { lia: [], rui: [] }
  holds = []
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
    computers: {
      call: async (_a: Agent, name: string, args: Record<string, unknown>) => {
        const command = String(args['command'])
        const i = name === 'bash' && command.includes('# Tucano: what this work changed') ? holds.findIndex((h) => command.includes(h.at)) : -1
        const held = i < 0 ? undefined : holds.splice(i, 1)[0]
        held?.enter()
        await held?.wait
        const result = name === 'bash' ? await bash(command) : textResult('ok')
        held?.done()
        return { result }
      }
    } as unknown as Computers
  })
  db.saveAgent(agent('lia'))
  db.saveAgent(agent('rui', { reportsTo: 'lia' }))
  db.createConversation({ id: 'dm', kind: 'dm', name: 'lia', members: ['lia'], owner: db.ownerId() })
})
afterEach(async () => {
  runner.stopAll()
  await gateway.stop()
  db.close()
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

  it('a reply that only read, looked at slowly, doesn’t take what the next one wrote and ended meanwhile', async () => {
    const seed = join(dir, 'seed')
    mkdirSync(seed)
    git(seed, 'init', '-qb', 'main')
    writeFileSync(join(seed, 'a.txt'), 'one\n')
    git(seed, 'add', '.')
    git(seed, 'commit', '-qm', 'start')
    git(dir, 'clone', '-q', '--bare', seed, 'loja.git')
    git(dir, 'clone', '-q', 'loja.git', 'loja')
    let copy = ''
    plays.lia!.push(
      async (call) => {
        await call('work_copy', { _stage: 'Abrir', project: join(dir, 'loja'), topic: 'lento' })
        copy = db.workCopies()[0]!.path
        await call('bash', { _stage: 'Mudar', command: `cd '${copy}' && echo novo > b.txt` })
        return 'Mudei.'
      },
      async (call) => (await call('bash', { _stage: 'Ler', command: `cd '${copy}' && cat a.txt` }), 'Só olhei.'),
      async (call) => (await call('bash', { _stage: 'Mudar', command: `cd '${copy}' && echo mais >> b.txt` }), 'Mudei de novo.')
    )
    await runner.send('dm', 'muda')
    await runner.idle()
    await until(() => last().run!.changes)
    const [reader, writer] = [hold(copy), hold(copy)]
    holds.push(reader, writer)
    await runner.send('dm', 'olha')
    await runner.idle()
    await reader.entered // the one that only read is asking Git
    await runner.send('dm', 'mais')
    await runner.idle()
    await writer.entered // the next one wrote, ended, and is asking too
    reader.open()
    await reader.came
    await settled()
    expect(replies()[1]!.run!.changes).toBeUndefined()
    writer.open()
    await until(() => replies()[2]?.run?.changes)
    expect(replies()[2]!.run!.changes![0]).toMatchObject({ files: [{ path: 'b.txt', adds: 2 }] })
  })

  it('a reply in another copy, ended while this one’s was read, doesn’t hide a file of the same name, though the names start alike', async () => {
    const seed = join(dir, 'seed')
    mkdirSync(seed)
    git(seed, 'init', '-qb', 'main')
    writeFileSync(join(seed, 'a.txt'), 'one\n')
    git(seed, 'add', '.')
    git(seed, 'commit', '-qm', 'start')
    git(dir, 'clone', '-q', '--bare', seed, 'loja.git')
    git(dir, 'clone', '-q', 'loja.git', 'loja')
    const copies: string[] = []
    let slow: ReturnType<typeof hold> | undefined
    plays.lia!.push(
      async (call) => {
        for (let i = 0; i < 2; i++) await call('work_copy', { _stage: 'Abrir', project: join(dir, 'loja'), topic: 'x' })
        copies.push(...['x', 'x-2'].map((b) => db.workCopies().find((c) => c.branch === b)!.path))
        expect(copies.map((c) => c.replaceAll('\\', '/').split('/').pop())).toEqual(['loja-x', 'loja-x-2'])
        holds.push((slow = hold(copies[0]!)))
        // Written without naming it, as a generator does.
        await call('bash', { _stage: 'Gerar', command: `cd '${copies[0]}' && for f in index; do echo um > $f.ts; done` })
        return 'Gerei.'
      },
      async (call) => (await call('bash', { _stage: 'Ler', command: `cd '${copies[1]}' && cat index.ts; true` }), 'Só olhei.')
    )
    await runner.send('dm', 'gera')
    await runner.idle()
    await slow!.entered
    await runner.send('dm', 'olha a outra')
    await runner.idle()
    slow!.open()
    await until(() => replies()[0]!.run!.changes) // it goes on to ask about the project the copy came from
    expect(replies()[0]!.run!.changes).toMatchObject([{ branch: 'x', files: [{ path: 'index.ts', state: 'new' }] }])
    expect(replies()[1]!.run!.changes).toBeUndefined()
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
})

describe('the files of a repository the app did not open', () => {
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
  it('a colleague still at work there, gone in from the home folder, keeps what it wrote from one who only read', async () => {
    const loja = open()
    const home = dir.replaceAll('\\', '/')
    const wrote = gate()
    const going = gate()
    db.createConversation({ id: 'dm-rui', kind: 'dm', name: 'rui', members: ['rui'], owner: db.ownerId() })
    plays.rui!.push(async (call) => {
      await call('bash', { _stage: 'Mudar', command: `HOME='${home}'; cd ~/loja && echo mais > b.txt` })
      wrote.open()
      await going.wait
      await call('bash', { _stage: 'Conferir', command: `git -C '${loja}' status --short` }) // the app finds the repository by this one
      return 'Mudei.'
    })
    plays.lia!.push(async (call) => (await call('bash', { _stage: 'Ler', command: `cd '${loja}' && cat a.txt` }), 'Só olhei.'))
    await runner.send('dm-rui', 'escreve')
    await wrote.wait
    const look = hold(loja)
    holds.push(look)
    await runner.send('dm', 'olha')
    await until(() => replies()[0]?.run?.status === 'done')
    await look.entered
    look.open()
    await look.came
    await settled()
    expect(replies()[0]!.run!.changes).toBeUndefined()
    going.open()
    await runner.idle()
    await until(() => replies('rui')[0]?.run?.changes)
    expect(replies('rui')[0]!.run!.changes![0]).toMatchObject({ files: [{ path: 'b.txt', state: 'new' }] })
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
        const job = (runner as unknown as { jobs: Map<string, { createdAt: number }> }).jobs.get(replies()[0]!.run!.job!)!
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
