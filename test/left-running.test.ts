// An agent leaves a command running, ends its reply, and gets the turn back when the command ends; and a second
// message, written while a reply works, starts one that knows of it (src/core/background.ts, under-way.ts). End to
// end with a scripted agent, real commands, and a real computer lent over HTTP.
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, Message, Settings } from '../src/shared/types'
import type { Computers } from '../src/core/computer'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway, textResult } from '../src/core/gateway'
import { NODE_BASH, NodeServer } from '../src/core/node-server'
import { shellCommand } from '../src/core/platform'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { lend, until as soon, type Lent } from './helpers/node-link'

const until = (f: () => unknown): Promise<unknown> => soon(f as () => boolean, 15_000)

type Call = (tool: string, args: Record<string, unknown>) => Promise<string>
type Play = (call: Call, turn: Turn) => Promise<string>
const NAMES = ['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as const

let dir: string, db: Db, connectors: ConnectorManager, gateway: Gateway, lent: Lent, runner: Runner, id: string
let grace = 0
let may = true
let turns: Turn[], told: { title: string; body: string }[], got: string[], plays: Record<string, Play[]>

const bash = async (args: Record<string, unknown>): Promise<ReturnType<typeof textResult>> =>
  new Promise((r) => {
    const sh = shellCommand(String(args['command']), { ...process.env, TMPDIR: dir })
    execFile(sh.file, sh.args, { cwd: dir, env: sh.env, windowsVerbatimArguments: sh.verbatim }, (e, out, err) => r(textResult(`exit code ${e ? 1 : 0}\n--- stdout ---\n${out}${err}`, !!e)))
  })
const agent = (o: Partial<Agent> = {}): Agent => ({ id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: { [id]: 'read_write' }, memory: 'auto', computer: true, computerKind: 'linux', archived: false, ...o })
const engine: Engine = {
  id: 'claude',
  async *run(turn) {
    turns.push(turn)
    const client = new Client({ name: 'scripted', version: '0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl!)))
    const tools = (await client.listTools()).tools
    const who = /^.{0,40}Rui\b/s.test(turn.system) ? 'rui' : 'lia'
    const play = plays[who]!.shift() ?? (async () => 'ok')
    const text = await play(async (tool, args) => {
      const t = tools.find((n) => n.name === tool || n.name.endsWith(`__${tool}`))!
      const r = await client.callTool({ name: t.name, arguments: args })
      const said = (r.content as { text?: string }[]).map((c) => c.text ?? '').join('\n')
      got.push(said)
      return said
    }, turn)
    await client.close()
    yield { type: 'done', text, usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 }, context: 1_000 }
  }
}
const start = (): Runner =>
  new Runner({
    db,
    gateway,
    connectors,
    engines: Object.fromEntries(NAMES.map((n) => [n, n === 'claude' ? engine : fakeEngine(n)])) as Record<(typeof NAMES)[number], Engine>,
    settings: async () => ({ workspaceName: 'Ana', context: '', engines: Object.fromEntries(NAMES.map((n) => [n, { installed: true, loggedIn: true }])), routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', approvalTtlHours: 24, autonomy: 'free' }) as unknown as Settings,
    emit: () => {},
    notify: (title, body) => void told.push({ title, body }),
    workDir: join(dir, 'work'),
    dataDir: dir,
    mayAsk: () => may,
    get backgroundGraceMs() {
      return grace
    },
    computers: { call: async (_a: Agent, name: string, args: Record<string, unknown>) => ({ result: name === 'bash' ? await bash(args) : textResult('ok') }) } as unknown as Computers
  })
const replies = (conversation = 'dm'): Message[] => db.recentMessages(conversation, 50, null).filter((m) => m.author.kind === 'agent')
const long = (command: string, what = 'os testes'): Play => async (call) => (await call('bash', { command, description: what, background: true }), `Rodando ${what}.`)

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'left-'))
  turns = []
  told = []
  got = []
  grace = 0
  may = true
  delete engine.sessions
  plays = { lia: [], rui: [] }
  db = new Db(join(dir, 'server.db'))
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/cb' })
  lent = await lend({ node: new NodeServer({ cwd: () => dir, call: async (_a: unknown, _n: string, args: Record<string, unknown>) => ({ result: await bash(args) }) } as never, {}), db, connectors })
  await until(() => !!lent.id() && connectors.get(lent.id()!)?.status === 'connected')
  id = lent.id()!
  gateway = new Gateway()
  await gateway.start()
  runner = start()
  db.saveAgent(agent())
  db.createConversation({ id: 'dm', kind: 'dm', name: 'a1', members: ['a1'], owner: db.ownerId() })
})
afterEach(async () => {
  runner.stopAll()
  await lent.stop()
  await gateway.stop()
  await connectors.closeAll()
  db.close()
})

describe('a command left running', () => {
  it('clears only this conversation’s commands and their pending callbacks', async () => {
    const go = join(dir, 'release')
    const wait = `while [ ! -f '${go}' ]; do sleep 0.1; done`
    db.createConversation({ id: 'other', kind: 'channel', name: 'other', members: ['a1'] })
    plays.lia = [long(wait, 'hidden-command'), long(wait, 'other-command'), async () => 'ok']
    try {
      await runner.send('dm', 'start')
      await runner.idle()
      await runner.send('other', '@lia start')
      await runner.idle()
      const old = db.openBackground().find((b) => b.conversationId === 'dm')!
      db.saveBackground({ ...old, id: 'ended', state: 'done', output: 'hidden-output' })
      expect(db.openBackground()).toHaveLength(3)
      runner.clearConversation('dm', db.owner())
      expect.soft(db.background(old.id)?.state).toBe('stopped')
      expect.soft(db.job(old.job!)?.state).toBe('done')
      await until(() => !existsSync(old.dir))
      expect.soft(db.openBackground().map((b) => b.conversationId)).toEqual(['other'])
      await runner.send('dm', 'fresh')
      await runner.idle()
      const t = turns.at(-1)!
      expect([t.system, t.prompt, ...(t.blocks ?? [])].join(' ')).not.toContain('hidden-command')
    } finally {
      for (const b of db.openBackground()) await runner.stopBackground(b.id)
      writeFileSync(go, '')
    }
  })

  it('stays under a reply that tries again by itself, and still calls the agent back', async () => {
    const go = join(dir, 'go')
    plays['lia'] = [long(`while [ ! -f '${go}' ]; do sleep 0.1; done; echo 12 passaram`), async () => 'Continuo esperando os testes.', async () => 'Passaram.']
    await runner.send('dm', 'rode os testes')
    await runner.idle()
    const m = replies()[0]!
    db.saveMessage({ ...m, run: { ...m.run!, status: 'failed', retryAt: Date.now() - 1 } }) // the network dropped at its end
    runner.sweepRetries()
    await until(() => turns.length === 2)
    await runner.idle()
    expect(db.message(m.id)!.run).toMatchObject({ status: 'done', background: [{ what: 'os testes', state: 'running' }] })
    writeFileSync(go, '')
    await until(() => replies().length === 2 && replies()[1]!.run?.status === 'done')
    expect(replies()[1]!.text).toBe('Passaram.')
    expect(db.message(m.id)!.run?.background).toMatchObject([{ state: 'done' }])
  })

  it('ends the reply without saying it is done, and calls the agent back with what came out', async () => {
    const proof = { title: 'Testes', state: 'done', rows: [{ label: 'O que', value: 'os testes' }], proof: { ran: 'passaram', now: 'ok' } }
    let card = ''
    plays['lia'] = [
      async (call) => (await call('bash', { command: 'sleep 1; echo 12 passaram; exit 2', description: 'os testes', background: true }), (card = await call('deliver_result', proof)), 'Rodando os testes.'),
      async (call) => (await call('deliver_result', proof), 'Dois falharam.')
    ]
    await runner.send('dm', 'rode os testes')
    await runner.idle()
    expect(got[0]).toContain('Você não precisa esperar')
    expect(replies()).toHaveLength(1)
    expect(replies()[0]!.run).toMatchObject({ status: 'done', background: [{ what: 'os testes', state: 'running' }] })
    expect(told).toEqual([]) // nothing is done yet
    await until(() => replies().length === 2 && replies()[1]!.run?.status === 'done')
    await runner.idle()
    expect(turns[1]!.prompt).toContain('O que você deixou rodando terminou com erro (código 2): "os testes"')
    expect(turns[1]!.prompt).toContain('12 passaram')
    expect(replies()[1]!.run?.continues).toBe(replies()[0]!.id)
    expect(replies()[0]!.run?.background?.[0]).toMatchObject({ state: 'failed' })
    expect(told).toHaveLength(1) // said once, at the end
    expect(db.openBackground()).toEqual([])
    // The step that started it says how it ended: a card that names it as proof is not green.
    expect(replies()[0]!.run?.steps.find((x) => x.tool === 'bash')).toMatchObject({ status: 'error', error: expect.stringContaining('exit code 2: 12 passaram') })
    expect(card).toContain('Nada como "passaram" rodou') // while it still runs, it proves nothing
    expect(replies()[1]!.run?.result?.proof?.step).toMatchObject({ failed: true })
  })

  it('one that ends right away is answered like any other, and calls no one back', async () => {
    grace = 10_000
    plays['lia'] = [async (call) => ((await call('bash', { command: 'echo pronto; exit 3', description: 'o build', background: true })).includes('pronto') ? 'Montei.' : 'nada')]
    await runner.send('dm', 'monte')
    await runner.idle()
    expect(got[0]).toContain('exit code 3')
    expect(replies().map((m) => m.text)).toEqual(['Montei.'])
    expect(db.openBackground()).toEqual([])
    expect(told).toHaveLength(1)
  })

  it('one that ends while its reply still works goes with the next call, and calls no one back', async () => {
    plays['lia'] = [
      async (call) => {
        await call('bash', { command: 'echo instalado', description: 'as dependências', background: true })
        await until(() => db.openBackground()[0]?.state === 'done')
        return (await call('bash', { command: 'echo li' })).includes('terminou bem: "as dependências"') ? 'Li e instalei.' : 'nada'
      }
    ]
    await runner.send('dm', 'prepare')
    await runner.idle()
    expect(got[1]).toContain('instalado')
    expect(replies().map((m) => m.text)).toEqual(['Li e instalei.'])
    expect(db.openBackground()).toEqual([])
  })

  it('two that end together call the agent back once', async () => {
    plays['lia'] = [
      async (call) => (await call('bash', { command: 'sleep 1; echo um', description: 'um', background: true }), await call('bash', { command: 'sleep 1; echo dois', description: 'dois', background: true }), await until(() => db.openBackground().every((b) => b.state === 'done')), 'Rodando.'),
      async () => 'Prontos.'
    ]
    await runner.send('dm', 'rode os dois')
    await until(() => replies().some((m) => m.text === 'Prontos.'))
    await runner.idle()
    expect(turns).toHaveLength(2)
    expect(turns[1]!.prompt).toMatch(/"um"[\s\S]*"dois"/)
  })

  it("isn't held by another work of the same agent in the same conversation", async () => {
    engine.sessions = true
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    plays['lia'] = [async (call) => (await call('bash', { command: 'echo a' }), await held, 'Primeiro pronto.'), long('sleep 1; echo b', 'o segundo'), async () => 'Segundo pronto.']
    await runner.send('dm', 'faz o primeiro')
    await until(() => got.length === 1)
    await runner.send('dm', 'faz o segundo')
    await until(() => replies().some((m) => m.text === 'Segundo pronto.')) // with the first still at work
    expect(replies().find((m) => m.run?.status === 'working')).toBeDefined()
    const [second, back] = ['Rodando o segundo.', 'Segundo pronto.'].map((x) => replies().find((m) => m.text === x)!.run!)
    expect(back!.lane).toBe(second!.lane)
    expect(second!.lane).toBeDefined()
    expect(turns[2]!.session).toMatchObject({ id: turns[1]!.session!.id, resume: true }) // it knows what it had read
    expect(turns[0]!.session!.id).not.toBe(turns[1]!.session!.id)
    release()
    await runner.idle()
    expect(replies().find((m) => m.text === 'Primeiro pronto.')!.run!.lane).toBeUndefined()
  })

  it('runs on a lent computer, which is never sent a word it does not know', async () => {
    plays['lia'] = [async (call) => (await call(NODE_BASH, { command: 'sleep 1; echo no mac', description: 'o build', background: true }), 'Montando.'), async () => 'Pronto.']
    await runner.send('dm', 'monte')
    await until(() => turns.length === 2)
    await runner.idle()
    expect(turns[1]!.prompt).toContain('terminou bem: "o build"')
    expect(turns[1]!.prompt).toContain('no mac')
  })

  it('goes on after the app closes: what ended meanwhile is told when it opens', async () => {
    plays['lia'] = [long('sleep 1; echo fim')]
    await runner.send('dm', 'rode')
    await runner.idle()
    const gone = runner
    ;(gone as unknown as { backgrounds: { close(): void } }).backgrounds.close()
    await new Promise((r) => setTimeout(r, 1500))
    expect(replies()).toHaveLength(1)
    plays['lia'] = [async () => 'Deu certo.']
    runner = start()
    runner.resumeBackground()
    await until(() => replies().length === 2 && replies()[1]!.text === 'Deu certo.')
  })

  it('paused, it waits to be told; it is once everything goes on', async () => {
    plays['lia'] = [long('echo fim'), async () => 'Segui.']
    await runner.send('dm', 'rode')
    await runner.idle()
    runner.setPaused(true)
    await until(() => db.openBackground()[0]?.state === 'done')
    runner.sweepBackground()
    expect(turns).toHaveLength(1)
    runner.setPaused(false)
    runner.sweepBackground()
    runner.sweepBackground() // the next minute's look doesn't call it twice
    await until(() => replies().length === 2 && replies()[1]!.text === 'Segui.')
    await runner.idle()
    expect(turns).toHaveLength(2)
  })

  it('stopped from its line, nobody is called back', async () => {
    plays['lia'] = [long('sleep 30; echo tarde > tarde')]
    await runner.send('dm', 'rode')
    await runner.idle()
    const b = db.openBackground()[0]!
    await runner.stopBackground(b.id)
    expect(replies()[0]!.run?.background?.[0]).toMatchObject({ state: 'stopped' })
    await new Promise((r) => setTimeout(r, 300))
    expect(turns).toHaveLength(1)
    expect(db.job(b.job!)?.state).toBe('done')
    expect(existsSync(join(dir, 'tarde'))).toBe(false)
  })

  it('one that waits for a yes starts once approved, and still calls back', async () => {
    db.saveAgent(agent({ autonomy: 'careful' }))
    plays['lia'] = [long('rm -rf nada; echo enviado', 'o envio'), async () => 'Está indo.', async () => 'Foi.']
    await runner.send('dm', 'envie')
    await runner.idle()
    const ap = db.approvals().find((a) => a.state === 'pending')!
    expect(ap).toBeDefined()
    expect(db.openBackground()).toEqual([])
    await runner.decide(ap.id, 'approved', undefined, false, db.ownerId())
    await until(() => turns.some((t) => t.prompt.includes('terminou bem: "o envio"')))
    await runner.idle()
  })

  it('stops with the request it was for, when that is cancelled', async () => {
    const late = join(dir, 'late')
    db.saveAgent(agent({ id: 'a2', name: 'Rui', handle: 'rui' }))
    plays['lia'] = [async (call) => (await call('delegate', { to: 'rui', request: 'rode os testes', done_when: 'passarem' }), 'Pedi ao Rui.')]
    plays['rui'] = [long(`sleep 60; touch '${late}'`)]
    await runner.send('dm', 'peça os testes ao Rui')
    await until(() => db.openBackground()[0]?.state === 'running')
    await runner.idle()
    const [left] = db.openBackground()
    runner.cancelRequest(db.openDelegations()[0]!.id, db.owner())
    await until(() => db.background(left!.id)?.state === 'stopped')
    await runner.idle()
    expect(db.message(left!.messageId)!.run?.background).toMatchObject([{ state: 'stopped' }])
    expect(plays['rui']).toEqual([])
    expect(turns).toHaveLength(2)
  })

  it("work handed to a colleague isn't delivered while something of it still runs", async () => {
    db.saveAgent(agent({ id: 'a2', name: 'Rui', handle: 'rui', reportsTo: 'a1', grants: {} }))
    db.createConversation({ id: 'dm2', kind: 'dm', name: 'a2', members: ['a2'], owner: db.ownerId() })
    plays['lia'] = [async (call) => (await call('delegate', { to: 'rui', request: 'rode os testes', done_when: 'passarem' }), 'Pedi ao Rui.'), async () => 'O Rui terminou.']
    plays['rui'] = [long('sleep 1; echo ok'), async () => 'Passaram todos.']
    await runner.send('dm', 'peça pro rui')
    await until(() => db.openBackground().length > 0)
    await until(() => db.openBackground().length > 0)
    await runner.idle()
    expect(db.openDelegations()).toHaveLength(1)
    await until(() => turns.length === 4)
    await runner.idle()
    expect(turns[2]!.prompt).toContain('terminou bem: "os testes"') // back to whoever left it running
    expect(turns[3]!.prompt).toContain('Passaram todos.') // and only then to whoever asked
    expect(db.openDelegations()).toHaveLength(0)
  })
})

describe('a second message while a reply works', () => {
  it('starts a reply that knows of the first, and can pass on what was said', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    let after = ''
    plays['lia'] = [
      async (call) => {
        await call('bash', { command: 'echo um', description: 'Montar a página' })
        await held
        after = await call('bash', { command: 'echo dois' })
        return 'Página pronta, com cenoura.'
      },
      async (call, turn) => {
        expect(turn.prompt).toContain('Você tem trabalho seu em andamento')
        expect(turn.prompt).toContain('"faz a página" · agora: Montar a página')
        await call('tell_running_reply', { text: 'também quer bolo de cenoura' })
        return 'Coloquei junto.'
      }
    ]
    await runner.send('dm', 'faz a página')
    await until(() => got.length === 1)
    await runner.send('dm', 'dá pra ter cenoura?')
    await until(() => replies().some((m) => m.text === 'Coloquei junto.'))
    release()
    await runner.idle()
    expect(after).toMatch(/\[[0-9a-f]{12}\] .+ escreveu isto enquanto você trabalhava:\n\ndá pra ter cenoura\?/) // the person's own words
    expect(turns[0]!.system).toContain(/\[[0-9a-f]{12}\]/.exec(after)![0]) // marked as the agent was told
    expect(turns).toHaveLength(2) // read by the reply at work: no third one repeats it
  })

  it('is told what was left running there, and passes nothing on when no reply works', async () => {
    plays['lia'] = [long('sleep 2'), async (call, turn) => (expect(turn.prompt).toContain('- os testes · há 0 min'), await call('tell_running_reply', { text: 'x' }))]
    await runner.send('dm', 'rode')
    await runner.idle()
    await runner.send('dm', 'já terminou?')
    await until(() => got.length === 2)
    expect(got[1]).toContain('Não há outra resposta sua')
  })
})

describe('a separate copy of a project', () => {
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@b.c', ...args], { cwd, encoding: 'utf8' }).trim()
  let shop: string
  beforeEach(() => {
    const seed = join(dir, 'seed')
    mkdirSync(seed)
    git(seed, 'init', '-qb', 'main')
    writeFileSync(join(seed, 'a.txt'), 'a')
    git(seed, 'add', '.')
    git(seed, 'commit', '-qm', 'a')
    git(dir, 'clone', '-q', '--bare', seed, 'shop.git')
    shop = join(dir, 'shop')
    git(dir, 'clone', '-q', 'shop.git', shop)
  })
  const opens: Play = async (call) => (await call('work_copy', { project: shop, topic: 'blue button' }), 'Abri.')
  const at = (): string => db.workCopies()[0]!.path

  it('opens on the lent computer, is named in the next reply, and goes once its work is in the repository', async () => {
    plays['lia'] = [opens, async (_c, turn) => (expect(turn.prompt).toContain(`- shop · blue-button · ${at()} (`), 'ok')]
    await runner.send('dm', 'muda o botão')
    await runner.idle()
    expect(got[0]).toContain(`Cópia aberta: ${at()}`)
    expect(db.workCopies()).toMatchObject([{ agentId: 'a1', connectorId: id, branch: 'blue-button', ours: true, main: realpathSync.native(shop).replaceAll('\\', '/') }])
    expect(replies()[0]!.run?.steps.map((s) => s.what ?? s.label).join(' ')).toContain('Abrindo uma cópia separada de shop')
    await runner.send('dm', 'agora maior')
    await runner.idle()
    writeFileSync(join(at(), 'b.txt'), 'b')
    await runner.putCopiesAway(Date.now() + 9e8)
    expect(existsSync(at())).toBe(true)
    git(at(), 'add', '.')
    git(at(), 'commit', '-qm', 'b')
    git(at(), 'push', '-q', 'origin', 'HEAD:main')
    const gone = at()
    await runner.putCopiesAway()
    expect(existsSync(gone)).toBe(false)
    expect(db.workCopies()).toEqual([])
  })

  // Nobody touched it, nor these files of it, for six days.
  const left = (...files: string[]): void => {
    const own = git(at(), 'rev-parse', '--absolute-git-dir')
    const then = Date.now() / 1000 - 6 * 86_400
    for (const f of [join(own, 'index'), join(own, 'logs', 'HEAD'), ...files.map((x) => join(at(), x))]) utimesSync(f, then, then)
  }

  it('asks in the conversation when the copy’s thread was cleared', async () => {
    plays.lia = [opens]
    db.saveMessage({ id: 'root', conversationId: 'dm', author: { kind: 'system' }, text: 'old', at: 1 })
    await runner.send('dm', 'start', [], 'root')
    await runner.idle()
    expect(db.workCopies()[0]?.threadId).toBe('root')
    runner.clearConversation('dm', db.owner())
    writeFileSync(join(at(), 'b.txt'), 'b')
    left('b.txt')
    await runner.putCopiesAway()
    expect(replies()).toHaveLength(1)
    expect(replies()[0]?.threadId).toBeUndefined()
    expect(replies()[0]?.run?.stepsOpen).toBe(true)
  })

  it('left for days, asks once in the conversation, and goes when it is ticked', async () => {
    const me = db.person(db.ownerId())!
    plays['lia'] = [opens, async (_c, turn) => (expect(turn.prompt).toContain('jogada fora, com o branch'), 'Pronto, joguei fora.')]
    await runner.send('dm', 'muda o botão')
    await runner.idle()
    writeFileSync(join(at(), 'b.txt'), 'b')
    left('b.txt')
    may = false // their night, or they turned it off
    await runner.putCopiesAway()
    expect(replies()).toHaveLength(1)
    may = true
    await runner.putCopiesAway()
    await runner.putCopiesAway()
    expect(replies()).toHaveLength(2)
    const card = replies()[1]!
    expect(card.text).toContain('- shop · blue-button: 1 arquivo não salvo')
    expect(card.run).toMatchObject({ status: 'done', stepsOpen: true, copies: [db.workCopies()[0]!.id] })
    expect(told.at(-1)!.title).toBe('Lia')
    expect(turns).toHaveLength(1) // no model was asked for this

    // Dismissed, it stays, and is asked about again only if someone worked in it since.
    runner.cancelQuestion(card.id, me)
    await runner.putCopiesAway()
    expect(replies()).toHaveLength(2)
    writeFileSync(join(at(), 'b.txt'), 'more')
    await runner.putCopiesAway()
    left('b.txt')
    await runner.putCopiesAway()
    expect(replies()).toHaveLength(3)

    const gone = at()
    db.saveMessage({ ...replies()[2]!, at: Date.now() - 60_000 })
    const again = replies().find((m) => m.run?.stepsOpen)!
    runner.answerDecision(again.id, 0, { chosen: [0] }, me)
    await runner.submitDecisions(again.id, me)
    await runner.idle()
    expect(existsSync(gone)).toBe(false)
    expect(db.workCopies()).toEqual([])
    expect(replies().map((m) => m.text)).toContain('Pronto, joguei fora.')
  })

  it("on the agent's own computer when that is the person's, and not offered to one that has only a Linux of its own", async () => {
    db.saveAgent(agent({ grants: {}, computerKind: 'mac' }))
    plays['lia'] = [opens]
    await runner.send('dm', 'muda o botão')
    await runner.idle()
    expect(db.workCopies()).toHaveLength(1)
    expect(db.workCopies()[0]!.connectorId).toBeUndefined()
    db.saveAgent(agent({ grants: {} }))
    plays['lia'] = [async (call) => await call('work_copy', {}).catch(() => 'sem ferramenta')]
    await runner.send('dm', 'e agora?')
    await runner.idle()
    expect(replies().at(-1)!.text).toBe('sem ferramenta')
  })

  it('waits for a yes on a computer lent to ask before each use, and is known of after it', async () => {
    db.saveAgent(agent({ askFirst: [id] }))
    plays['lia'] = [opens, async () => 'Aberta.']
    await runner.send('dm', 'muda o botão')
    await runner.idle()
    const ap = db.approvals().find((a) => a.state === 'pending')!
    expect(ap.why).toBe('Abrindo uma cópia separada de shop')
    expect(db.workCopies()).toEqual([])
    await runner.decide(ap.id, 'approved', undefined, false, db.ownerId())
    await runner.idle()
    expect(db.workCopies()).toMatchObject([{ branch: 'blue-button', connectorId: id }])
    expect(turns[1]!.prompt).toContain(`path=${at()}`)
  })
})
