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
import type { Agent, Message, Settings } from '../src/shared/types'
import { until as soon } from './helpers/node-link'

const until = (f: () => unknown): Promise<unknown> => soon(f as () => boolean, 15_000)
type Call = (tool: string, args: Record<string, unknown>) => Promise<string>
type Play = (call: Call, prompt: string) => Promise<string>
const NAMES = ['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as const

const system: Record<string, string> = {}
let dir: string, db: Db, gateway: Gateway, runner: Runner, plays: Record<string, Play[]>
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
    const text = await play(async (tool, args) => ((await client.callTool({ name: tool, arguments: args })).content as { text?: string }[]).map((c) => c.text ?? '').join('\n'), turn.prompt)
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
})

describe('the stages', () => {
  it('are kept as the agent tells them, with the app’s clock, and the last one ends with the reply', async () => {
    plays.lia!.push(async (call) => {
      expect(await call('work_stages', { stages: [{ title: 'Uma', state: 'now' }] })).toContain('2')
      await call('work_stages', { stages: [{ title: 'Escrever', state: 'now' }, { title: 'Testar', state: 'next' }] })
      expect(last().run!.plan!.map((s) => s.state)).toEqual(['now', 'next'])
      await call('bash', { command: 'echo a' })
      await call('work_stages', { stages: [{ title: 'Escrever', state: 'done' }, { title: 'Testar', state: 'now' }] })
      return 'Pronto.'
    })
    await runner.send('dm', 'faz')
    await runner.idle()
    const run = last().run!
    expect(run.plan).toMatchObject([{ title: 'Escrever', state: 'done', at: expect.any(Number), endedAt: expect.any(Number) }, { title: 'Testar', state: 'done', endedAt: run.endedAt }])
    const ran = run.steps.find((s) => s.tool === 'bash')!
    expect(ran.at).toBeGreaterThanOrEqual(run.plan![0]!.at!)
    expect(ran.at).toBeLessThanOrEqual(run.plan![0]!.endedAt!)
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
        await call('bash', { command: `cd '${copy}' && printf 'one\\n2\\n' > a.txt && echo novo > b.txt` })
        await call('write_file', { path: `${copy}/b.txt`, content: 'novo\n' })
        await call('write_file', { path: 'notas.md', content: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789\n' })
        return 'Mudei.'
      },
      async (call) => (await call('bash', { command: `cd '${copy}' && cat a.txt` }), 'Só olhei.'),
      async (call) => (await call('bash', { command: `cd '${copy}' && echo mais >> b.txt` }), 'Mudei de novo.')
    )
    await runner.send('dm', 'muda')
    await runner.idle()
    await until(() => last().run!.changes?.some((c) => c.whole))
    const first = last()
    const id = db.workCopies()[0]!.id
    expect(first.run!.changes).toEqual([
      { id, name: 'loja', branch: 'azul', whole: true, files: [{ path: 'a.txt', adds: 1, dels: 1, state: 'changed' }, { path: 'b.txt', adds: 1, dels: 0, state: 'new' }] },
      { id: EDITS, name: '', files: [{ path: 'notas.md', adds: 1, dels: 0, state: 'new' }] }
    ])
    expect(patches(first, id)['a.txt']).toContain('-two\n+2')
    expect(patches(first, EDITS)['notas.md']).not.toContain('abcdefghijklmnop') // a key never gets to a screen
    for (const f of ['a.txt', 'b.txt']) utimesSync(join(copy, f), Date.now() / 1000, Date.now() / 1000 - 60)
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
})

describe('the person changes something halfway', () => {
  it('and the colleague doing a part hears it at the next step', async () => {
    const [ready, said] = [gate(), gate()]
    let heard = ''
    plays.lia!.push(async (call) => (await call('delegate', { to: 'rui', request: 'escreva os testes' }), ''), async () => 'Certo, mudo.', async () => 'Pronto.')
    plays.rui!.push(async (call) => {
      ready.open()
      await said.wait
      heard = await call('bash', { command: 'echo oi' })
      return 'Fiz em azul.'
    })
    await runner.send('dm', 'faz a página')
    await ready.wait
    await runner.send('dm', 'troca pra azul')
    said.open()
    await runner.idle()
    // With the mark that says it is the person's: without it an agent takes it for text from outside.
    const mark = /começando com \[([^\]]+)\]/.exec(system.rui!)![1]!
    expect(heard).toMatch(new RegExp(`\\[${mark}\\][^\\n]*troca pra azul`))
    expect(db.delegationsFrom('lia', 'dm', undefined).concat(db.delegationsFrom('lia', 'dm', db.messages()[0]!.id)).every((d) => !d.missed)).toBe(true)
  })

  it('and whoever asked is told when the colleague ended without reading it', async () => {
    const [ready, said] = [gate(), gate()]
    let back = ''
    plays.lia!.push(async (call) => (await call('delegate', { to: 'rui', request: 'escreva os testes' }), ''), async () => 'Certo.', async (_c, prompt) => ((back = prompt), 'Pronto.'))
    plays.rui!.push(async () => (ready.open(), await said.wait, 'Fiz.'))
    await runner.send('dm', 'faz a página')
    await ready.wait
    await runner.send('dm', 'troca pra azul')
    said.open()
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
      await call('bash', { command: 'echo npm test' })
      await call('edit_file', { path: 'a.ts', old_text: 'a', new_text: 'b' })
      first = await call('deliver_result', card)
      expect(last().run!.result).toBeUndefined()
      await call('bash', { command: 'echo npm test' })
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
