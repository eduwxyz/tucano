// End to end through the real pieces: the demo MCP server (stdio), the
// connector manager, the gateway and the runner. Only the model is fake: a
// scripted engine that calls tools through the gateway like a CLI would.
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, GrantLevel, Message, Settings } from '../src/shared/types'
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
    return []
  }
}

let routines: Routines
let clock = new Date(2026, 11, 22, 8, 0).getTime()

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ad-qa-pass-'))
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
  db.createConversation({ id: 'c2', kind: 'channel', name: 'outra', members: ['a1'] })
})

afterEach(async () => {
  await connectors.closeAll()
  await gateway.stop()
})

// The one-use pass that "asking before each use" gives an approved access request (Runner.passOnce) counts
// only where the access was approved: that conversation, and that thread when there is one. A change asked
// anywhere else waits for its own card. (The use in the same place going on its own is in governance.test.ts.)
describe('an access approved in one conversation does not let a change from another go without a card', () => {
  it('the pass of an access approved in d1 does not release a write asked for in c2', async () => {
    const r = runner((turn, tools) => {
      if (turn.prompt.includes('quero acesso') && tools.includes('request_access') && !turn.prompt.includes('liberou')) return { tool: 'request_access', args: { connector: 'Tarefas', level: 'read_write', reason: 'pra mexer nas tarefas' } }
      if (turn.prompt.includes('cria')) return { tool: 'tarefas__create_task', args: { title: 'de outra conversa' } }
      return null
    })
    // d1: the person approves "read and write, asking before each use". The agent does not use it right then.
    await r.send('d1', 'quero acesso de escrita')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ tool: 'request_access', conversationId: 'd1' })
    await r.decide(ap!.id, 'approved', undefined, false, undefined, true)
    await r.idle()
    expect(db.agent('a1')).toMatchObject({ askFirst: [connectorId] })

    // c2: another conversation asks for a change. It has not been approved by anyone: it must wait for a card.
    await r.send('c2', '@lia cria uma tarefa')
    await r.idle()
    expect(tasks().some((t) => t.title === 'de outra conversa')).toBe(false)
    expect(db.approvals().filter((a) => a.state === 'pending' && a.tool === 'create_task' && a.conversationId === 'c2')).toHaveLength(1)
  })

  it('the pass of an access approved in one thread does not release a write asked for in another thread of the same channel', async () => {
    db.createConversation({ id: 'c3', kind: 'channel', name: 'fios', members: ['a1'], threads: true })
    const r = runner((turn, tools) => {
      // The tool stays on offer with nothing left to ask for (a service not here yet may be asked for by name).
      if (turn.prompt.includes('quero acesso') && !tools.includes('tarefas__create_task') && !turn.prompt.includes('liberou')) return { tool: 'request_access', args: { connector: 'Tarefas', level: 'read_write', reason: 'pra mexer nas tarefas' } }
      if (turn.prompt.includes('cria')) return { tool: 'tarefas__create_task', args: { title: 'de outra thread' } }
      return null
    })
    await r.send('c3', 'quero acesso de escrita')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ tool: 'request_access', conversationId: 'c3' })
    const first = db.message(ap!.messageId)!.threadId
    expect(first).toBeTruthy()
    await r.decide(ap!.id, 'approved', undefined, false, undefined, true)
    await r.idle()

    await r.send('c3', 'cria uma tarefa')
    await r.idle()
    const asked = db.approvals().filter((a) => a.state === 'pending' && a.tool === 'create_task')
    expect(tasks().some((t) => t.title === 'de outra thread')).toBe(false)
    expect(asked).toHaveLength(1)
    expect(db.message(asked[0]!.messageId)!.threadId).not.toBe(first)
  })
})
