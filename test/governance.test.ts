// End to end through the real pieces: the demo MCP server (stdio), the
// connector manager, the gateway and the runner. Only the model is fake: a
// scripted engine that calls tools through the gateway like a CLI would.
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, Connector, GrantLevel, Message, Settings } from '../src/shared/types'
import { CATALOG } from '../src/shared/connector-catalog'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Routines } from '../src/core/routines'
import { Runner } from '../src/core/runs'
import { callMiniApp } from '../src/core/mini-apps'
import { People } from '../src/core/people'

import { plainCipher, Secrets } from '../src/core/secrets'

const DEMO = join(import.meta.dirname, '..', 'scripts', 'demo-mcp-server.mjs')
const ready = { installed: true, loggedIn: true }

type Call = { tool: string; args: Record<string, unknown> }
type Plan = Call | Call[] | null

// A "model" that, on each turn, lists its tools and makes the calls planned (usually one), in order.
function scripted(plan: (turn: Turn, tools: string[]) => Plan, seen: { turns: Turn[]; tools: string[][]; results: unknown[]; alwaysLoad: string[][] }): Engine {
  return {
    id: 'claude',
    async *run(turn) {
      seen.turns.push(turn)
      let reply = 'ok'
      if (turn.mcpUrl) {
        const client = new Client({ name: 'scripted', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
        const listed = (await client.listTools()).tools
        const tools = listed.map((t) => t.name)
        seen.tools.push(tools)
        seen.alwaysLoad.push(listed.filter((t) => t._meta?.['anthropic/alwaysLoad'] === true).map((t) => t.name))
        const p = plan(turn, tools)
        for (const c of p ? [p].flat() : []) {
          const r = await client.callTool({ name: c.tool, arguments: c.args })
          seen.results.push(r)
          reply = `chamei ${c.tool}`
        }
        await client.close()
      }
      yield { type: 'text', delta: reply }
      yield { type: 'done', text: reply, usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  }
}

let dir: string
let tasksFile: string
let db: Db
let gateway: Gateway
let connectors: ConnectorManager
let events: CoreEvent[]
let settings: Settings
let connectorId: string
let seen: { turns: Turn[]; tools: string[][]; results: unknown[]; alwaysLoad: string[][] }
let runnerRef = { current: undefined as Runner | undefined }

const agent = (grant: GrantLevel): Agent => ({
  id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low',
  limit: 1_000_000, used: 0, grants: { [connectorId]: grant }, memory: 'auto', computer: false, archived: false
})

function runner(plan: (turn: Turn, tools: string[]) => Plan, onDb: Db = db, extra: { dataDir?: string } = {}): Runner {
  const r = new Runner({
    ...extra,
    db: onDb,
    engines: { claude: scripted(plan, seen), codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
    settings: async () => settings,
    emit: (e) => events.push(e),
    workDir: join(dir, 'work'),
    gateway,
    connectors,
    routines
  })
  runnerRef.current = r
  return r
}

const tasks = (): { id: number; title: string; done: boolean }[] => {
  try {
    return JSON.parse(readFileSync(tasksFile, 'utf8')) as { id: number; title: string; done: boolean }[]
  } catch {
    return [] // not written yet: the server starts from its built-in list
  }
}
const agentMessages = (d: Db = db): Message[] => d.messages().filter((m) => m.author.kind === 'agent')
const textOf = (r: unknown): string => ((r as { content: { text: string }[] }).content[0]?.text ?? '')
const at = (y: number, mo: number, d: number, h = 0, mi = 0): number => new Date(y, mo - 1, d, h, mi).getTime()
let clock = at(2026, 10, 19, 8, 0)
const posted = (conv = 'c1') => db.messages().filter((m) => m.conversationId === conv)
let routines: Routines

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ad-gov-'))
  tasksFile = join(dir, 'tasks.json')
  db = new Db(join(dir, 'test.db'))
  events = []
  seen = { turns: [], tools: [], results: [], alwaysLoad: [] }
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
  gateway = new Gateway()
  await gateway.start()
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: (e) => events.push(e), openUrl: () => {}, oauthCallbackUrl: () => gateway.url('/oauth/callback') })
  connectorId = await connectors.add({ kind: 'stdio', name: 'Tarefas', command: process.execPath, args: [DEMO], env: { DEMO_TASKS_FILE: tasksFile } })
  await connectors.connect(connectorId)
  routines = new Routines({ db, runner: { runRoutine: (r, when) => runnerRef.current!.runRoutine(r, when), retryRoutine: (r, when, id) => runnerRef.current!.retryRoutine(r, when, id) }, emit: () => {}, now: () => clock, wait: async () => {}, notify: () => {} })
  db.saveAgent(agent('none'))
  db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
})

afterEach(async () => {
  await connectors.closeAll()
  await gateway.stop()
})

describe('connectors', () => {
  it('classifies the server tools on first sync and keeps the env value encrypted', async () => {
    const c = connectors.get(connectorId)!
    expect(c.status).toBe('connected')
    expect(c.envKeys).toEqual(['DEMO_TASKS_FILE'])
    expect(Object.fromEntries(c.tools.map((t) => [t.name, [t.cls, t.enabled]]))).toEqual({
      list_tasks: ['read', true],
      create_task: ['write', true],
      complete_task: ['write', true],
      delete_task: ['sensitive', true]
    })
    expect(db.getSecret(`connector:${connectorId}:env`)).toMatch(/^plain:/) // went through the cipher
  })

  it('a tool published later comes in disabled and flagged until reviewed', async () => {
    await connectors.call(connectorId, 'list_tasks', {})
    await expect.poll(() => connectors.get(connectorId)!.tools.find((t) => t.name === 'export_tasks')).toMatchObject({ enabled: false, isNew: true })
    connectors.updateTool(connectorId, 'export_tasks', { enabled: true })
    expect(connectors.get(connectorId)!.tools.find((t) => t.name === 'export_tasks')).toMatchObject({ enabled: true, isNew: false })
  })
})

describe('grants', () => {
  it('lists the connector tools the agent called lately as loaded, the others behind tool search', async () => {
    db.saveAgent(agent('read'))
    let first = true
    const r = runner((_, tools) => (first ? ((first = false), { tool: tools.find((t) => t.endsWith('__list_tasks'))!, args: {} }) : null))
    await r.send('d1', 'quais tarefas?')
    await r.idle()
    expect(seen.alwaysLoad[0]).not.toContain('tarefas__list_tasks') // never called yet
    await r.send('d1', 'e agora?')
    await r.idle()
    expect(seen.alwaysLoad[1]).toContain('tarefas__list_tasks')
  })

  it('read: the agent sees only read tools, and a forced call to another is refused without running', async () => {
    db.saveAgent(agent('read'))
    const r = runner((_, tools) => ({ tool: tools.find((t) => t.endsWith('__create_task')) ?? 'tarefas__create_task', args: { title: 'invasora' } }))
    await r.send('d1', 'oi')
    await r.idle()
    expect(seen.tools[0]).toEqual(['ask_user', 'next_steps', 'deliver_result', 'tell_running_reply', 'request_access', 'propose_agent', 'propose_team', 'propose_agent_change', 'propose_routine', 'propose_channel', 'schedule_routine', 'cancel_routine', 'tarefas__list_tasks']) // it can ask for more, not take it
    // Claude Code keeps the app's own tools in the prompt; the connector's wait behind tool search.
    expect(seen.alwaysLoad[0]).toEqual(seen.tools[0]!.filter((t) => !t.startsWith('tarefas__')))
    expect(seen.results[0]).toMatchObject({ isError: true })
    expect(textOf(seen.results[0])).toContain('não permitida')
    expect(tasks().some((t) => t.title === 'invasora')).toBe(false)
  })

  it('read_write: write tools run right away and show up as steps', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner((turn) => (turn.prompt.includes('cria') ? { tool: 'tarefas__create_task', args: { title: 'Nova' } } : null))
    await r.send('d1', 'cria uma tarefa')
    await r.idle()
    expect(textOf(seen.results[0])).toContain('Criada')
    expect(tasks().some((t) => t.title === 'Nova')).toBe(true)
    expect(agentMessages()[0]?.run?.steps.map((s) => [s.label, s.detail ?? ''])).toContainEqual(['Executou', 'Tarefas · create_task'])
  })

  it('removing the grant before a call takes effect immediately', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner((turn, tools) => {
      if (!turn.prompt.includes('cria')) return null
      db.saveAgent(agent('none')) // revoked while the turn runs
      return { tool: tools.find((t) => t.endsWith('__create_task'))!, args: { title: 'tarde demais' } }
    })
    await r.send('d1', 'cria')
    await r.idle()
    expect(textOf(seen.results[0])).toContain('não permitida')
    expect(tasks().some((t) => t.title === 'tarde demais')).toBe(false)
  })
})

describe('approvals', () => {
  const askDelete = (turn: Turn): Plan => (turn.prompt.includes('apaga') && !turn.prompt.includes('aprovou') && !turn.prompt.includes('recusou') ? { tool: 'tarefas__delete_task', args: { id: 2, _reason: 'está duplicada' } } : null)

  it('keeps the approval handed work stopped on with the request, so the person approves it where they asked', async () => {
    db.saveAgent({ ...agent('read_write'), reportsTo: 'o1' })
    db.saveAgent({ ...agent('none'), id: 'o1', name: 'Orion', handle: 'orion', modelId: 'gpt-5.6-luna', grants: {} })
    db.createConversation({ id: 'do', kind: 'dm', name: 'o1', members: ['o1'] })
    const r = runner(askDelete)
    await r.send('do', 'delegue a lia: apaga a tarefa 2')
    await r.idle()
    const [d] = db.liveDelegations(0)
    expect(d).toMatchObject({ from: 'o1', to: 'a1', state: 'open' })
    expect(db.approval(d!.approval!)).toMatchObject({ state: 'pending', tool: 'delete_task', agentId: 'a1' })
    // Nothing woke Orion to tell me: the approval shows under its message in the DM.
    expect(db.messages().filter((m) => m.conversationId === 'do' && m.author.kind === 'agent')).toHaveLength(1)
  })

  it('a sensitive call becomes a pending approval and nothing runs', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner(askDelete)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()

    const [ap] = db.approvals()
    expect(ap).toMatchObject({ state: 'pending', tool: 'delete_task', args: { id: 2 }, why: 'está duplicada', connectorName: 'Tarefas' })
    expect(agentMessages()[0]?.run).toMatchObject({ status: 'waiting_approval', approvalId: ap!.id })
    expect(textOf(seen.results[0])).toContain('NÃO foi executada')
    expect(tasks().some((t) => t.id === 2) || tasks().length === 0).toBe(true) // untouched
  })

  it('refusing hands the reason to the agent in a new turn and runs nothing', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner(askDelete)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    const ap = db.approvals()[0]!
    await r.decide(ap.id, 'refused', 'ainda vou usar')
    await r.idle()

    expect(db.approval(ap.id)).toMatchObject({ state: 'refused', reason: 'ainda vou usar', outcome: 'Nada foi executado.' })
    expect(seen.turns.at(-1)?.prompt).toContain('Edu recusou o seu pedido "delete_task"')
    expect(seen.turns.at(-1)?.prompt).toContain('Motivo: "ainda vou usar"')
    expect(agentMessages()).toHaveLength(2)
    expect(tasks().length === 0 || tasks().some((t) => t.id === 2)).toBe(true)
  })

  it('approving runs exactly the stored call, once, and the agent gets the result', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner(askDelete)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    const ap = db.approvals()[0]!
    await Promise.all([r.decide(ap.id, 'approved'), r.decide(ap.id, 'refused', 'tarde')]) // the first decision wins
    await r.idle()

    expect(db.approval(ap.id)).toMatchObject({ state: 'approved', outcome: 'Executou.' })
    expect(tasks().map((t) => t.id)).toEqual([1, 3])
    expect(seen.turns.at(-1)?.prompt).toContain('Resultado:\nApagada: #2')
    expect(agentMessages()[0]?.run?.steps.at(-1)).toMatchObject({ label: 'Aprovado', status: 'done' })
  })

  it('a pending approval survives a restart and still runs when approved', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner(askDelete)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    const ap = db.approvals()[0]!

    // "Restart": a new database handle on the same file, a new connector manager and runner.
    await connectors.closeAll()
    db.close()
    db = new Db(join(dir, 'test.db'))
    connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => '' })
    const r2 = runner(askDelete, db)
    expect(db.approval(ap.id)?.state).toBe('pending')
    await r2.decide(ap.id, 'approved')
    await r2.idle()
    expect(db.approval(ap.id)?.outcome).toBe('Executou.')
    expect(tasks().map((t) => t.id)).toEqual([1, 3])
  })

  it('does not run an approved call if the grant was removed meanwhile', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner(askDelete)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    db.saveAgent(agent('read'))
    await r.decide(db.approvals()[0]!.id, 'approved')
    await r.idle()
    expect(db.approvals()[0]?.outcome).toContain('Não executou')
    expect(tasks().length === 0 || tasks().some((t) => t.id === 2)).toBe(true)
  })

  it('expired approvals are closed and the agent is told', async () => {
    db.saveAgent(agent('read_write'))
    settings.approvalTtlHours = -1 // already expired
    const r = runner(askDelete)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    await r.expireApprovals()
    await r.idle()
    expect(db.approvals()[0]).toMatchObject({ state: 'expired', outcome: 'Expirou sem decisão.' })
    expect(seen.turns.at(-1)?.prompt).toContain('expirou sem decisão')
  })

  it("approved while the reply is still being written: the reply's last save keeps the decision (#121)", async () => {
    db.saveAgent(agent('read_write'))
    // A "model" that asks, then goes on writing; I approve before it ends.
    let r!: Runner
    let asked = false
    const engine: Engine = {
      id: 'claude',
      async *run(turn) {
        seen.turns.push(turn)
        if (turn.mcpUrl && !asked) {
          asked = true
          const client = new Client({ name: 'scripted', version: '0' })
          await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
          await client.callTool({ name: 'tarefas__delete_task', arguments: { id: 2, _reason: 'duplicada' } })
          await client.close()
          await r.decide(db.approvals()[0]!.id, 'approved')
        }
        yield { type: 'text', delta: 'pedi pra apagar e sigo escrevendo' }
        yield { type: 'done', text: 'pedi pra apagar e sigo escrevendo', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
      }
    }
    r = new Runner({
      db,
      engines: { claude: engine, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
      settings: async () => settings,
      emit: (e) => events.push(e),
      workDir: join(dir, 'work'),
      gateway,
      connectors
    })
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()

    expect(db.approvals()[0]).toMatchObject({ state: 'approved', outcome: 'Executou.' })
    const reply = agentMessages()[0]!
    expect(reply.run?.status).toBe('done') // not waiting for an approval that was given
    expect(reply.run?.steps.map((s) => s.label)).toEqual(expect.arrayContaining(['Pediu aprovação', 'Aprovado']))
  })
})

describe('pause and resume', () => {
  it('a message while paused gets the note and starts nothing', async () => {
    const r = runner(() => null)
    r.setPaused(true)
    await r.send('d1', 'oi')
    await r.idle()
    expect(agentMessages()).toHaveLength(0)
    expect(db.messages().at(-1)!.text).toContain('Os agentes estão pausados')
    expect(seen.turns).toHaveLength(0)
    r.setPaused(false)
    await r.send('d1', 'oi de novo')
    await r.idle()
    expect(agentMessages()).toHaveLength(1)
    expect(seen.turns).toHaveLength(1)
  })

  it('a failed reply keeps its retry note while paused and retries after resume', async () => {
    db.saveAgent(agent('read_write'))
    let shouldFail = true
    const failing: Engine = {
      id: 'claude',
      async *run(turn) {
        seen.turns.push(turn)
        if (shouldFail) yield { type: 'error', message: 'provider down' }
        else yield { type: 'done', text: 'feito', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
      }
    }
    const r = new Runner({ db, engines: { claude: failing, codex: failing, opencode: failing, pi: failing, antigravity: failing, cursor: failing, grok: failing, cline: failing, hermes: failing, endpoint: failing, copilot: failing, dsh: failing }, settings: async () => settings, emit: (e) => events.push(e), workDir: join(dir, 'work'), gateway, connectors, routines })
    runnerRef.current = r
    await r.send('d1', 'oi')
    await r.idle()
    expect(seen.turns).toHaveLength(1)
    const failed = db.messages().filter((m) => m.author.kind === 'agent' && m.run?.status === 'failed').at(-1)
    expect(failed).toBeDefined()
    shouldFail = false
    r.setPaused(true)
    r.retry(failed!.id)
    await r.idle()
    expect(seen.turns).toHaveLength(1) // no retry while paused
    r.setPaused(false)
    r.retry(failed!.id)
    await r.idle()
    expect(seen.turns).toHaveLength(2) // retry ran after resume
  })

  it('a due routine does not run while paused', async () => {
    const r = runner(() => null)
    db.createConversation({ id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] })
    const routine = routines.save({ name: 'Bom dia', agentId: 'a1', conversationId: 'c1', prompt: 'hi', schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }, enabled: true })
    clock = at(2026, 10, 19, 9, 0) + 10_000
    routines.tick()
    expect(posted('c1').filter((m) => m.author.kind === 'routine')).toHaveLength(0)
    r.setPaused(true)
    routines.tick()
    expect(posted('c1').filter((m) => m.author.kind === 'routine')).toHaveLength(0)
    r.setPaused(false)
    routines.tick()
    await r.idle()
    expect(posted('c1').filter((m) => m.author.kind === 'routine')).toHaveLength(1)
    db.deleteConversation(routine.conversationId)
  })
})

describe('always allow and asking for access', () => {
  const askDelete = (turn: Turn): Plan => (turn.prompt.includes('apaga') && !turn.prompt.includes('aprovou') ? { tool: 'tarefas__delete_task', args: { id: 2, _reason: 'duplicada' } } : null)

  it('"Sempre permitir" turns one approval into a rule: the same tool runs without asking from then on', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner(askDelete)
    await r.send('d1', 'apaga a 2')
    await r.idle()
    const [ap] = db.approvals()
    await r.decide(ap!.id, 'approved', undefined, true)
    await r.idle()
    expect(db.agent('a1')!.autoApprove).toEqual([`${connectorId}:delete_task`])

    await r.send('d1', 'apaga a 2 de novo')
    await r.idle()
    expect(db.approvals()).toHaveLength(1) // no new request
    const last = agentMessages().find((m) => m.run?.steps.some((s) => s.label === 'Executou' && s.unasked === 'always'))
    expect(last).toBeDefined()
  })

  it('a tool allowed for good runs with other arguments and after reading something from outside, with no guardrails too (#449)', async () => {
    db.saveAgent({ ...agent('read_write'), autonomy: 'free', outsideGuard: true, autoApprove: [`${connectorId}:delete_task`] })
    // In one reply it reads the tasks (someone else's text), then deletes one it was never approved for by value.
    const r = runner((_, tools) => [{ tool: tools.find((t) => t.endsWith('__list_tasks'))!, args: {} }, { tool: 'tarefas__delete_task', args: { id: 3, _reason: 'duplicada' } }])
    await r.send('d1', 'lê as tarefas e apaga a duplicada')
    await r.idle()
    expect(db.approvals()).toHaveLength(0) // no card, not even from the outside-content guard
    const last = agentMessages().at(-1)!
    expect(last.run?.outside).toBe(true)
    expect(last.run?.steps.some((s) => s.label === 'Executou' && s.unasked === 'always')).toBe(true)
  })

  it('without "sempre permitir", the guard, switched on, still asks after reading something from outside', async () => {
    db.saveAgent({ ...agent('read_write'), autonomy: 'free', outsideGuard: true })
    const r = runner((_, tools) => [{ tool: tools.find((t) => t.endsWith('__list_tasks'))!, args: {} }, { tool: 'tarefas__delete_task', args: { id: 3, _reason: 'duplicada' } }])
    await r.send('d1', 'lê as tarefas e apaga a duplicada')
    await r.idle()
    expect(db.approvals()).toHaveLength(1)
  })

  it('a high-risk tool never becomes a rule', async () => {
    db.saveAgent(agent('read_write'))
    db.updateTool(connectorId, 'delete_task', { highRisk: true })
    const r = runner(askDelete)
    await r.send('d1', 'apaga a 2')
    await r.idle()
    await r.decide(db.approvals()[0]!.id, 'approved', undefined, true)
    await r.idle()
    expect(db.agent('a1')!.autoApprove).toEqual([])
  })

  it('an agent without access asks for it; approving grants it and it goes on', async () => {
    const r = runner((turn, tools) =>
      tools.includes('request_access') && !turn.prompt.includes('liberou') ? { tool: 'request_access', args: { connector: 'Tarefas', level: 'read', reason: 'pra ver as tarefas abertas' } } : null
    )
    await r.send('d1', 'quais tarefas estão abertas?')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ tool: 'request_access', connectorName: 'Tarefas', args: { level: 'read' }, why: 'pra ver as tarefas abertas' })
    await r.decide(ap!.id, 'approved')
    await r.idle()
    expect(db.agent('a1')!.grants[connectorId]).toBe('read')
    expect(seen.turns.at(-1)!.prompt).toContain('Edu liberou o seu acesso ao Tarefas (ler)')
    expect(seen.tools.at(-1)).toContain('tarefas__list_tasks')
  })

  describe('a service that is not connected here yet', () => {
    const askGmail = (level = 'read'): ReturnType<typeof runner> =>
      runner((turn) => (turn.prompt.includes('conectou') || seen.results.length ? null : { tool: 'request_access', args: { connector: 'gmail', level, reason: 'pra ver o que chegou' } }))
    // Gmail as it would be once connected from the card: the demo server under Gmail's address and tools.
    const connectGmail = (status: Connector['status']): void => {
      db.saveConnector({ id: 'gm', name: 'Gmail', kind: 'remote', url: CATALOG.find((e) => e.id === 'gmail')!.url, auth: 'oauth' })
      const list = ConnectorManager.prototype.list
      vi.spyOn(connectors, 'list').mockImplementation(() => list.call(connectors).map((c) => (c.id === 'gm' ? { ...c, status } : c)))
    }

    it('is asked for by name, with a card of its own; the yes only counts once it is connected, and gives it to that agent alone', async () => {
      db.saveAgent({ ...agent('none'), id: 'a2', name: 'Nina', handle: 'nina' })
      const r = askGmail()
      await r.send('d1', 'o que chegou no meu e-mail?')
      await r.idle()
      const [ap] = db.approvals()
      expect(ap).toMatchObject({ tool: 'connect_service', connectorId: 'service:gmail', connectorName: 'Gmail', args: { service: 'gmail', level: 'read' }, why: 'pra ver o que chegou', state: 'pending' })
      expect(textOf(seen.results[0])).toContain('conecta o Gmail')

      await r.decide(ap!.id, 'approved')
      expect(db.approval(ap!.id)!.state).toBe('pending') // nothing is connected yet
      connectGmail('needs_auth')
      await r.decide(ap!.id, 'approved')
      expect(db.approval(ap!.id)!.state).toBe('pending') // its sign-in isn't finished

      connectGmail('connected')
      await r.decide(ap!.id, 'approved')
      await r.idle()
      expect(db.approval(ap!.id)).toMatchObject({ state: 'approved' })
      expect(db.agent('a1')!.grants['gm']).toBe('read')
      expect(db.agent('a2')!.grants['gm']).toBeUndefined()
      expect(seen.turns.at(-1)!.prompt).toContain('conectou o Gmail e liberou pra você (ler)')
    })

    it('left for later, the agent goes on without it', async () => {
      const r = askGmail()
      await r.send('d1', 'o que chegou no meu e-mail?')
      await r.idle()
      await r.decide(db.approvals()[0]!.id, 'refused')
      await r.idle()
      expect(seen.turns.at(-1)!.prompt).toContain('não conectou o Gmail por enquanto')
    })

    it('one that is here already is asked for as itself, and a name of nothing is refused', async () => {
      connectGmail('connected')
      let asked = 'gmail'
      const r = runner(() => (seen.results.length ? null : { tool: 'request_access', args: { connector: asked, level: 'read', reason: 'x' } }))
      await r.send('d1', 'lê meu e-mail')
      await r.idle()
      expect(textOf(seen.results[0])).toContain('conectado aqui com o nome Gmail')
      seen.results.length = 0
      asked = 'Sistema da padaria'
      await r.send('d1', 'e agora?')
      await r.idle()
      expect(textOf(seen.results[0])).toContain('Esse conector não existe')
      expect(db.approvals()).toHaveLength(0)
    })
  })

  // PostHog's MCP is one `exec`, classed write: a read access there was approved and gave the agent nothing.
  const writeOnly = (): void => {
    for (const t of ['list_tasks', 'create_task', 'complete_task', 'delete_task']) connectors.updateTool(connectorId, t, { cls: 'write' })
  }

  it('reading a connector whose every tool changes things is refused before anyone is asked: it would give nothing', async () => {
    writeOnly()
    const r = runner((turn, tools) => (tools.includes('request_access') && !seen.results.length ? { tool: 'request_access', args: { connector: 'Tarefas', level: 'read', reason: 'pra ver as tarefas' } } : null))
    await r.send('d1', 'quais tarefas estão abertas?')
    await r.idle()
    expect(db.approvals()).toHaveLength(0)
    expect(seen.results[0]).toMatchObject({ isError: true })
    expect(textOf(seen.results[0])).toContain('Ler não dá nada no Tarefas')
  })

  it('"asking before each use": the use it asked for goes on its own, the next change waits for a yes, and the reply after the yes goes on from the one that asked', async () => {
    writeOnly()
    const r = runner((turn, tools) =>
      tools.includes('tarefas__list_tasks') ? { tool: 'tarefas__list_tasks', args: {} } : tools.includes('request_access') ? { tool: 'request_access', args: { connector: 'Tarefas', level: 'read_write', reason: 'pra ver as tarefas' } } : null
    )
    await r.send('d1', 'quais tarefas estão abertas?')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ tool: 'request_access', args: { level: 'read_write', noReadOnly: true } })
    await r.decide(ap!.id, 'approved', undefined, false, undefined, true)
    await r.idle()
    expect(db.agent('a1')).toMatchObject({ grants: { [connectorId]: 'read_write' }, askFirst: [connectorId] })
    expect(db.approvals()).toHaveLength(1) // the use it was approved for ran without a second card
    expect(textOf(seen.results.at(-1))).not.toContain('não permitida')
    const [asked, after] = agentMessages()
    expect(after!.run?.continues).toBe(asked!.id)

    await r.send('d1', 'e agora?')
    await r.idle()
    expect(db.approvals().filter((a) => a.state === 'pending')).toMatchObject([{ tool: 'list_tasks', connectorId }])
  })
})

describe('pausing and attributing work', () => {
  it('"Pausar tudo": a message gets a note instead of a reply', async () => {
    const r = runner(() => null)
    r.setPaused(true)
    await r.send('d1', 'oi')
    await r.idle()
    expect(agentMessages()).toHaveLength(0)
    expect(db.messages().at(-1)!.text).toContain('Os agentes estão pausados')
    r.setPaused(false)
    await r.send('d1', 'oi de novo')
    await r.idle()
    expect(agentMessages()).toHaveLength(1)
  })

  it('a reply about an issue counts toward it, and so do the replies it hands off to', async () => {
    db.saveAgent(agent('none'))
    db.saveAgent({ ...agent('none'), id: 'a2', name: 'Theo', handle: 'theo' })
    db.createConversation({ id: 'c1', kind: 'channel', name: 'eng', members: ['a1', 'a2'] })
    const r = new Runner({
      db,
      engines: { claude: fakeEngine('claude', { delayMs: 1, reply: (t) => (t.prompt.includes('Theo · agente') ? 'feito' : '@theo dá uma olhada') }), codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
      settings: async () => settings,
      emit: () => {},
      workDir: join(dir, 'work')
    })
    await r.send('c1', '@lia olha a OAB-65, o lembrete duplica')
    await r.idle()
    const work = db.costByWork(0)
    expect(work).toEqual([expect.objectContaining({ work: 'OAB-65', replies: 2, agents: expect.arrayContaining(['a1', 'a2']) as string[] })])
    expect(agentMessages().every((m) => m.run?.work === 'OAB-65')).toBe(true)
  })
})

describe('mini-apps', () => {
  const PAGE = '<p class="t-loading">…</p><script>tucano.call("tarefas__list_tasks", {})</script>'

  it('an agent makes one from the tools it has, it runs under the reply, and its page reads with no agent', async () => {
    db.saveAgent(agent('read_write'))
    const r = runner((_, tools) => (tools.includes('create_app') ? [{ tool: 'tarefas__list_tasks', args: {} }, { tool: 'app_guide', args: {} }, { tool: 'create_app', args: { title: 'Tarefas', html: PAGE, tools: ['tarefas__list_tasks', 'tarefas__create_task'] } }] : null), db, { dataDir: dir })
    await r.send('d1', 'quais tarefas faltam?')
    await r.idle()
    expect(seen.tools[0]).toContain('create_app')
    expect(seen.tools[0]).toContain('app_guide')
    expect(seen.tools[0]).not.toContain('update_app') // nothing made here yet
    expect(seen.tools[0]).not.toContain('read_app')
    expect(seen.tools[0]).not.toContain('edit_app_data')
    const reply = agentMessages().at(-1)!
    const app = db.miniApps()[0]!
    expect(reply.run?.appId).toBe(app.id)
    expect(reply.run?.steps.map((s) => s.label)).toEqual(expect.arrayContaining(['Leu o guia de apps', 'Fez um app']))
    // From the chat, into the app it made here: a step says so.
    const r2 = runner((_, tools) => (tools.includes('edit_app_data') ? { tool: 'edit_app_data', args: { app_id: app.id, put: { t1: { title: 'Ligar pro contador' } } } } : null), db, { dataDir: dir })
    await r2.send('d1', 'põe na lista: ligar pro contador')
    await r2.idle()
    expect(db.miniAppRecords(app.id)).toMatchObject([{ id: 't1', value: { title: 'Ligar pro contador' }, by: 'a1' }])
    expect(agentMessages().at(-1)!.run?.steps).toContainEqual(expect.objectContaining({ label: 'Mexeu nos dados do app', detail: 'Tarefas' }))
    expect(app.tools).toEqual([
      { name: 'tarefas__list_tasks', connectorId, tool: 'list_tasks', write: false },
      { name: 'tarefas__create_task', connectorId, tool: 'create_task', write: true }
    ])
    // The page's call, later, with no turn at all: the connector answers it.
    const turns = seen.turns.length
    const people = new People(db)
    const ctx = { db, emit: () => {}, settings: () => settings, connectors, sees: (p: Parameters<People['miniAppVisible']>[0], a: Parameters<People['miniAppVisible']>[1]) => people.miniAppVisible(p, a), decides: (p: Parameters<People['canDecide']>[0], a: Parameters<People['canDecide']>[1]) => people.canDecide(p, a) }
    const read = await callMiniApp(ctx, db.owner(), app.id, 'tarefas__list_tasks', {}, false)
    expect(read.ok).toBe(true)
    const written = await callMiniApp(ctx, db.owner(), app.id, 'tarefas__create_task', { title: 'pelo app' }, true)
    expect(written.ok).toBe(true)
    expect(tasks().some((t) => t.title === 'pelo app')).toBe(true)
    expect(seen.turns.length).toBe(turns)
  })

  it('a tool the agent has only to read goes in as reading; one it lacks is refused', async () => {
    db.saveAgent(agent('read'))
    const r = runner((_, tools) => (tools.includes('create_app') ? [{ tool: 'app_guide', args: {} }, { tool: 'create_app', args: { title: 'T', html: PAGE, tools: ['tarefas__create_task'] } }] : null), db, { dataDir: dir })
    await r.send('d1', 'faz um app')
    await r.idle()
    expect(db.miniApps()).toHaveLength(0)
    expect(textOf(seen.results[1])).toContain('tarefas__create_task')
  })

  it('a new app is made from the guide: without reading it first, create_app is sent back', async () => {
    db.saveAgent(agent('read'))
    const r = runner((_, tools) => (tools.includes('create_app') ? { tool: 'create_app', args: { title: 'T', html: PAGE } } : null), db, { dataDir: dir })
    await r.send('d1', 'faz um app')
    await r.idle()
    expect(db.miniApps()).toHaveLength(0)
    expect(textOf(seen.results[0])).toContain('app_guide')
  })

  it('without a place to keep pages there is no create_app; in Leve there is, as in the full view', async () => {
    db.saveAgent(agent('read'))
    const r = runner(() => null)
    await r.send('d1', 'oi')
    await r.idle()
    expect(seen.tools[0]).not.toContain('create_app')
    settings = { ...settings, viewMode: 'leve' }
    const leve = runner(() => null, db, { dataDir: dir })
    await leve.send('d1', 'oi de novo')
    await leve.idle()
    expect(seen.tools[1]).toContain('create_app')
    expect(seen.tools[1]).not.toContain('edit_app_data') // only once it has an app here
  })
})
