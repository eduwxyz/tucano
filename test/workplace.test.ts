// Where an agent on a server works (src/shared/workplace.ts): its person's lent computer or the server's. End to
// end: a real computer calling in over HTTP, coming and going, and a scripted agent whose turns are read back.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import { nodeUrl } from '../src/shared/node-link'
import type { Agent, Settings } from '../src/shared/types'
import { workplaceOnGrant, type Workplace } from '../src/shared/workplace'
import type { Computers } from '../src/core/computer'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway, textResult } from '../src/core/gateway'
import { NODE_BASH, NodeServer } from '../src/core/node-server'
import { shareComputer } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { exportTeam, importTeam } from '../src/core/team'
import { whenItDrops, workplaceSection, type LentPlace, type Where } from '../src/core/workplace'
import { lend, until, type Lent } from './helpers/node-link'

afterEach(() => setLang('pt'))

describe('what the agent is told', () => {
  const mac: LentPlace = { id: 'mac', name: 'MacBook', on: true, os: 'macOS', bash: 'macbook__node_bash' }
  const at = (workplace: Workplace | undefined, places: LentPlace[], o: Partial<Where> = {}): Where => ({ agent: { ...(workplace ? { workplace } : {}) }, places, server: true, serverIsMac: false, me: 'Ana', ...o })
  const off = { ...mac, on: false }

  it('connected: which one to work on, and with what', () => {
    expect(workplaceSection(at('computer_first', [mac]))).toBe('## Onde você trabalha\nAna quer que você trabalhe no computador de Ana, que está conectado: "MacBook" (macOS). Rode os comandos nele com `macbook__node_bash`. O computador do servidor é a reserva, se ele cair.')
    expect(workplaceSection(at('computer_only', [mac]))).not.toContain('reserva')
    expect(workplaceSection(at('server', [mac]))).toContain('só quando Ana pedir.')
    // No choice made: only the fact, no order on where to work.
    expect(workplaceSection(at(undefined, [mac]))).toBe('## Onde você trabalha\nO computador de Ana está conectado: "MacBook" (macOS). Os comandos nele vão por `macbook__node_bash`.')
  })

  it('not connected: on to the server without waiting, saying what is left out; or stop, when it is that one only', () => {
    for (const w of ['computer_first', 'agent', undefined] as const) {
      const text = workplaceSection(at(w, [off]))
      expect(text).toContain('não está conectado agora. Trabalhe no computador do servidor, sem esperar por ele nem agendar outra tentativa')
      expect(text).toContain('diga na primeira frase')
      expect(text).toContain('nem simulador de iPhone (só existe em Mac)')
    }
    const only = workplaceSection(at('computer_only', [off]))
    expect(only).toContain('diga isso em uma frase e pare')
    expect(only).not.toContain('Trabalhe no computador do servidor')
    expect(workplaceSection(at('computer_first', [off], { server: false }))).toContain('você não tem outro')
  })

  it('the iPhone simulator is missed only when a Mac is what is off, and the server is no Mac', () => {
    for (const os of ['Windows', 'Linux', undefined]) expect(workplaceSection(at('computer_first', [{ ...off, os }]))).not.toContain('iPhone')
    expect(workplaceSection(at('computer_first', [off], { serverIsMac: true }))).not.toContain('iPhone')
  })

  it('two computers of theirs: the one that is on, and the other named as off', () => {
    const text = workplaceSection(at('computer_first', [mac, { ...off, id: 'pc', name: 'PC', os: 'Windows' }]))
    expect(text).toContain('está conectado: "MacBook" (macOS).')
    expect(text).toContain('Não conectado agora: "PC" (Windows).')
    // One of them going leaves the other: the server isn't where to go on.
    expect(whenItDrops(at('computer_first', [{ ...mac, id: 'x' }, off]), 'mac')).toBe('')
  })

  it('is short in both languages: it goes with every reply', () => {
    for (const lang of ['pt', 'en'] as const) {
      setLang(lang)
      for (const w of ['computer_first', 'computer_only', 'server', undefined] as const) for (const p of [mac, off]) expect(workplaceSection(at(w, [p])).length).toBeLessThan(560)
    }
  })

  it('nothing lent, nothing said', () => {
    expect(workplaceSection(at('computer_first', []))).toBe('')
    expect(whenItDrops(at('computer_first', []), 'linear')).toBe('')
  })
})

describe('the choice', () => {
  const mac = { id: 'mac', url: nodeUrl('m') }
  const pc = { id: 'pc', url: nodeUrl('p', 'bia') }

  it("an agent's first lent computer comes first; one that already had one, or a choice, stays as it was", () => {
    expect(workplaceOnGrant({ grants: {} }, [mac, pc])).toBe('computer_first')
    expect(workplaceOnGrant({ grants: { pc: 'read_write' } }, [mac, pc])).toBeUndefined()
    expect(workplaceOnGrant({ grants: {}, workplace: 'server' }, [mac])).toBe('server')
  })
})

describe('on a server, with a computer that comes and goes', () => {
  let dir: string
  let db: Db
  let gateway: Gateway
  let connectors: ConnectorManager
  let node: NodeServer
  let lent: Lent
  let id: string
  let turns: { turn: Turn; tools: string[] }[]
  let duringTurn: ((call: (tool: string, args: Record<string, unknown>) => Promise<string>) => Promise<void>) | undefined
  let runner: Runner
  let ranOnServer: string[]
  const ready = { installed: true, loggedIn: true }

  const lia = (o: Partial<Agent> = {}): Agent => ({ id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: { [id]: 'read_write' }, memory: 'auto', computer: true, computerKind: 'linux', archived: false, ...o })
  const engine: Engine = {
    id: 'claude',
    sessions: true,
    async *run(turn) {
      const client = new Client({ name: 'scripted', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl!)))
      const tools = (await client.listTools()).tools.map((t) => t.name)
      turns.push({ turn, tools })
      await duringTurn?.(async (tool, args) => {
        const r = await client.callTool({ name: tools.find((n) => n === tool || n.endsWith(`__${tool}`))!, arguments: args })
        return (r.content as { text?: string }[]).map((c) => c.text ?? '').join('\n')
      })
      await client.close()
      yield { type: 'done', text: 'ok', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 }, context: 1_000 }
    }
  }
  const say = async (text: string, conversation = 'dm', by = db.ownerId()): Promise<{ turn: Turn; tools: string[] }> => {
    await runner.send(conversation, text, [], undefined, by)
    await runner.idle()
    return turns.at(-1)!
  }
  const on = (): boolean => !!lent.id() && connectors.get(lent.id()!)?.status === 'connected'
  const goAway = async (): Promise<void> => {
    await lent.stop()
    await until(() => connectors.get(id)?.status === 'disconnected')
  }

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'workplace-'))
    turns = []
    ranOnServer = []
    duringTurn = undefined
    db = new Db(join(dir, 'server.db'))
    connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/cb' })
    node = new NodeServer({ cwd: () => dir, call: async (_a: unknown, name: string) => ({ result: textResult(`ok: ${name}`) }) } as never, {})
    lent = await lend({ node, db, connectors })
    await until(on)
    id = lent.id()!
    gateway = new Gateway()
    await gateway.start()
    const names = ['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as const
    const settings = { workspaceName: 'Ana', context: '', engines: Object.fromEntries(names.map((n) => [n, ready])), routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3, autonomy: 'free' } as unknown as Settings
    runner = new Runner({
      db,
      gateway,
      connectors,
      engines: Object.fromEntries(names.map((n) => [n, n === 'claude' ? engine : fakeEngine(n)])) as Record<(typeof names)[number], Engine>,
      settings: async () => settings,
      emit: () => {},
      workDir: join(dir, 'work'),
      dataDir: dir,
      computers: { call: async (_a: Agent, name: string) => (ranOnServer.push(name), { result: textResult('on the server') }) } as unknown as Computers
    })
    db.saveAgent(lia({ workplace: 'computer_first' }))
    db.createConversation({ id: 'dm', kind: 'dm', name: 'a1', members: ['a1'], owner: db.ownerId() })
  })
  afterEach(async () => {
    await lent.stop()
    await gateway.stop()
    await connectors.closeAll()
    db.close()
  })

  it('it goes and comes back: each reply knows, and the kept session goes on, with the same tools', async () => {
    const first = await say('oi')
    expect(first.turn.blocks![0]).toContain('que está conectado: "MacBook do Edu"')
    await goAway()
    const away = await say('rode os testes')
    expect(away.turn.session).toMatchObject({ id: first.turn.session!.id, resume: true })
    expect(away.turn.blocks![0]).toContain('não está conectado agora. Trabalhe no computador do servidor')
    expect(away.tools).toEqual(first.tools)
    expect(away.turn.system).toBe(first.turn.system)
    // Said once: the session has it, and nothing changed since.
    expect((await say('e o lint')).turn.prompt).not.toContain('Onde você trabalha')
    lent = await lend({ node, db, connectors })
    await until(on)
    const back = await say('e agora?')
    expect(back.turn.session).toMatchObject({ id: first.turn.session!.id, resume: true })
    expect(back.turn.blocks![0]).toContain('que está conectado')
  })

  it('gone in the middle of a reply: the call that fails says to go on at the server, over nothing done there', async () => {
    let got = ''
    duringTurn = async (call) => {
      await goAway()
      got = await call(NODE_BASH, { command: 'npm test' })
      await call('bash', { command: 'npm test' })
    }
    await say('rode os testes')
    expect(got).toContain('Siga daqui no computador do servidor e avise Ana')
    expect(got).toContain('não refaça por cima')
    expect(ranOnServer).toEqual(['bash'])
  })

  it('only on their computer: the server is not there to use, and gone in the middle it stops', async () => {
    db.saveAgent(lia({ workplace: 'computer_only' }))
    let got = ''
    duringTurn = async (call) => {
      await goAway()
      got = await call(NODE_BASH, { command: 'npm test' })
    }
    const t = await say('rode os testes')
    expect(t.tools).not.toContain('bash')
    expect(t.turn.system).not.toContain('Não tem shell')
    expect(got).toContain('não siga em outro lugar')
    duringTurn = undefined
    expect((await say('e agora?')).turn.blocks![0]).toContain('diga isso em uma frase e pare')
  })

  it("on a team it is the computer of whoever asks: someone else's request hears nothing of it, and has the server", async () => {
    db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
    db.createConversation({ id: 'dm-bia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'bia' })
    db.saveAgent(lia({ workplace: 'computer_only' }))
    const t = await say('rode os testes', 'dm-bia', 'bia')
    expect(t.turn.prompt).not.toContain('Onde você trabalha')
    expect(t.tools).toContain('bash')
    expect(t.tools.some((n) => n.endsWith(NODE_BASH))).toBe(false)
  })

  it('giving an agent its first computer puts it first; an agent that had one is not moved', () => {
    db.saveAgent(lia({ grants: {} }))
    db.saveAgent(lia({ id: 'a2', name: 'Rui', handle: 'rui' }))
    shareComputer(db, db.owner(), id, ['a1', 'a2'])
    expect(db.agent('a1')?.workplace).toBe('computer_first')
    expect(db.agent('a2')?.workplace).toBeUndefined()
  })

  it('a team file takes the choice along', () => {
    const file = exportTeam(db)
    const other = new Db(join(dir, 'other.db'))
    importTeam(other, file, 1_000)
    expect(other.agents().find((a) => a.handle === 'lia')?.workplace).toBe('computer_first')
    other.close()
  })
})
