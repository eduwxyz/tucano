// What the screen says has to be true (docs/work-flow-redesign.md, the first changes):
// - A message written in a thread where its agent is working goes into that work, read at the reply's next
//   tool call, instead of a second reply of the same agent beside it. "Stop everything" answered by a new
//   reply while the one working went on and pushed is what this prevents. See `send` in src/core/runs.ts.
// - A reply that worked and ended without writing a word isn't "done": it goes on once by itself to write
//   the answer, and a second time it is a failure. See the `emptyRetry` branch in `executeReply`.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import { type Agent, type EngineId, type Message, type Settings } from '../src/shared/types'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'

vi.setConfig({ testTimeout: 30_000 })

const DEMO = join(import.meta.dirname, '..', 'scripts', 'demo-mcp-server.mjs')
const ready = { installed: true, loggedIn: true }

let dir: string
let db: Db
let gateway: Gateway
let connectors: ConnectorManager
let events: CoreEvent[]
let settings: Settings
let connectorId: string

const agent = (): Agent => ({
  id: 'a1',
  name: 'Lia',
  handle: 'lia',
  role: '',
  color: 'sky',
  instructions: '',
  modelId: 'sonnet',
  effort: 'low',
  limit: 1_000_000,
  used: 0,
  grants: { [connectorId]: 'read_write' },
  memory: 'auto',
  computer: false,
  archived: false
})

const agentMessages = (): Message[] => db.messages().filter((m) => m.author.kind === 'agent')
const mine = (): Message[] => db.messages().filter((m) => m.author.kind === 'person')
// Waits for something the reply does, however loaded the machine is.
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((res) => setTimeout(res, 10))
  expect(ok()).toBe(true)
}
const allText = (r: unknown): string => (r as { content: { text: string }[] }).content.map((c) => c.text ?? '').join('\n')

function runnerWith(engine: Engine): Runner {
  const engines = { claude: engine, codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline') } as Record<EngineId, Engine>
  return new Runner({ db, engines, settings: async () => settings, emit: (e) => events.push(e), workDir: join(dir, 'work'), gateway, connectors })
}

// Calls the tasks tool `calls` times, `gap` ms apart, records each result, then says `say` (maybe nothing).
async function* withCalls(turn: Turn, calls: number, gap: number, results: unknown[], say: string) {
  if (turn.mcpUrl) {
    const client = new Client({ name: 'scripted', version: '0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
    const list = (await client.listTools()).tools.map((t) => t.name).find((n) => n.endsWith('__list_tasks'))!
    for (let i = 0; i < calls; i++) {
      if (i) await new Promise((res) => setTimeout(res, gap))
      results.push(await client.callTool({ name: list, arguments: {} }))
    }
    await client.close()
  }
  if (say) yield { type: 'text' as const, delta: say }
  yield { type: 'done' as const, text: say, usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ad-trust-'))
  db = new Db(join(dir, 'test.db'))
  events = []
  settings = {
    workspaceName: 'Edu',
    context: '',
    engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready },
    routerModel: 'haiku',
    memoryModel: 'haiku',
    memoryLearning: 'approve',
    defaultLimit: 100_000,
    approvalTtlHours: 24,
    theme: 'system',
    language: 'pt'
  } as Settings
  gateway = new Gateway()
  await gateway.start()
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: (e) => events.push(e), openUrl: () => {}, oauthCallbackUrl: () => gateway.url('/oauth/callback') })
  connectorId = await connectors.add({ kind: 'stdio', name: 'Tarefas', command: process.execPath, args: [DEMO], env: { DEMO_TASKS_FILE: join(dir, 'tasks.json') } })
  await connectors.connect(connectorId)
})

afterEach(async () => {
  await connectors.closeAll()
  await gateway.stop()
})

describe('a message in a thread where its agent is working', () => {
  it('goes into that work at its next tool call, and no second reply starts beside it', async () => {
    const results: unknown[] = []
    let replies = 0
    const engine: Engine = {
      id: 'claude',
      async *run(turn: Turn) {
        replies++
        yield* withCalls(turn, 2, 1500, results, 'parei antes de mexer em mais nada')
      }
    }
    db.saveAgent(agent())
    db.createConversation({ id: 'c1', kind: 'channel', name: 'dev', members: ['a1'], threads: true })
    const r = runnerWith(engine)
    await r.send('c1', '@lia arrume as tarefas')
    const thread = mine()[0]!.id
    await until(() => results.length === 1) // the first call came back: it's in the pause before the second
    await r.send('c1', '@lia para tudo, não mexa em mais nada', [], thread)
    expect(mine()).toHaveLength(2) // the message is posted, where the person wrote it
    await r.idle()
    expect(replies).toBe(1) // one reply: the one working read it
    expect(allText(results[1])).toContain('para tudo, não mexa em mais nada') // handed over at the next call
    const row = agentMessages()[0]?.run?.steps.find((s) => s.kind === 'steer')
    expect(row?.status).toBe('done')
  })

  it('still gets a reply of its own when the work ends before reading it', async () => {
    const starts: string[] = []
    const base = fakeEngine('claude', { delayMs: 1 })
    const engine: Engine = {
      id: 'claude',
      async *run(turn: Turn) {
        starts.push(turn.prompt)
        yield* base.run(turn)
      }
    }
    db.saveAgent(agent())
    db.createConversation({ id: 'c1', kind: 'channel', name: 'dev', members: ['a1'], threads: true })
    const r = runnerWith(engine)
    await r.send('c1', '@lia conte uma história, demore 1 s')
    const thread = mine()[0]!.id
    await new Promise((res) => setTimeout(res, 150)) // running, with no tool call ahead of it
    await r.send('c1', '@lia e no fim, um resumo', [], thread)
    await r.idle()
    const replies = agentMessages()
    expect(replies).toHaveLength(2) // the second one came after the first, not beside it
    expect(replies[1]?.run?.replyTo).toBe(mine()[1]!.id)
    expect(replies[1]!.at).toBeGreaterThanOrEqual(replies[0]!.run!.endedAt!)
    const row = replies[0]?.run?.steps.find((s) => s.kind === 'steer')
    expect(row?.status).toBe('done') // not "not read": it was answered, just in the next reply
  })

  it('in a DM, outside a thread, a new message still starts its own reply beside the one running', async () => {
    db.saveAgent(agent())
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
    const r = runnerWith(fakeEngine('claude', { delayMs: 1 }))
    await r.send('d1', 'comece, demore 1 s')
    await r.send('d1', 'e isto também')
    await r.idle()
    expect(agentMessages()).toHaveLength(2)
    expect(agentMessages().every((m) => !m.run?.steps.some((s) => s.kind === 'steer'))).toBe(true)
  })
})

describe('a reply that worked and ended without a word', () => {
  it('goes on once by itself to write the answer, told not to do it again', async () => {
    const prompts: string[] = []
    const results: unknown[] = []
    const engine: Engine = {
      id: 'claude',
      async *run(turn: Turn) {
        prompts.push(turn.prompt)
        if (prompts.length === 1) yield* withCalls(turn, 1, 0, results, '')
        else yield* withCalls(turn, 0, 0, results, 'Revisei: aprovado, sem bloqueios.')
      }
    }
    db.saveAgent(agent())
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
    const r = runnerWith(engine)
    await r.send('d1', 'revise as tarefas')
    await r.idle()
    const [first, second] = agentMessages()
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('terminou sem nenhuma palavra')
    expect(results).toHaveLength(1) // the tool ran once: the second reply didn't do the work again
    expect(first?.run?.status).toBe('done') // it went on: nothing left hanging on it
    expect(first?.run?.steps.some((s) => s.label === 'Continuou sozinho')).toBe(true)
    expect(second?.text).toBe('Revisei: aprovado, sem bloqueios.')
    expect(second?.run?.status).toBe('done')
  })

  it('a second time is a failure that says so, and nothing goes on again', async () => {
    let n = 0
    const results: unknown[] = []
    const engine: Engine = {
      id: 'claude',
      async *run(turn: Turn) {
        n++
        yield* withCalls(turn, 1, 0, results, '')
      }
    }
    db.saveAgent(agent())
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
    const r = runnerWith(engine)
    await r.send('d1', 'revise as tarefas')
    await r.idle()
    expect(n).toBe(2)
    const last = agentMessages().at(-1)!
    expect(last.run?.status).toBe('failed')
    expect(last.run?.error).toBe('Terminei sem escrever a resposta.')
  })

  it('a reply that said nothing and did nothing is left as the engine gave it', async () => {
    let n = 0
    const engine: Engine = {
      id: 'claude',
      async *run() {
        n++
        yield { type: 'done' as const, text: '', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 0 } }
      }
    }
    db.saveAgent(agent())
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
    const r = runnerWith(engine)
    await r.send('d1', 'oi')
    await r.idle()
    expect(n).toBe(1) // no work to go on from: it doesn't go on
  })
})

describe('post_in_channel', () => {
  // Posts with the tool, then answers with what the tool said back.
  const posting = (channel: string, text: string, back: string[]): Engine => ({
    id: 'claude',
    async *run(turn: Turn) {
      let reply = 'sem ferramenta'
      if (turn.mcpUrl) {
        const client = new Client({ name: 'scripted', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
        const tool = (await client.listTools()).tools.map((t) => t.name).find((n) => n.endsWith('post_in_channel'))
        if (tool) {
          const r = await client.callTool({ name: tool, arguments: { channel, text } })
          back.push(allText(r))
          reply = 'postei'
        }
        await client.close()
      }
      yield { type: 'text' as const, delta: reply }
      yield { type: 'done' as const, text: reply, usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  })

  it('posts a message of the agent\'s own at the root of another channel it is in', async () => {
    db.saveAgent(agent())
    db.createConversation({ id: 'dev', kind: 'channel', name: 'dev', members: ['a1'], threads: true })
    db.createConversation({ id: 'pm', kind: 'channel', name: 'pra-merge', members: ['a1'] })
    const back: string[] = []
    const r = runnerWith(posting('#pra-merge', '[#982](https://github.com/x/y/pull/982) — roda os testes do guia', back))
    await r.send('dev', '@lia poste o #982 no pra-merge')
    await r.idle()
    const posted = db.messages().filter((m) => m.conversationId === 'pm')
    expect(posted).toHaveLength(1)
    expect(posted[0]!.author).toEqual({ kind: 'agent', id: 'a1' })
    expect(posted[0]!.threadId).toBeUndefined() // a message of its own, not a reply in a thread
    expect(posted[0]!.text).toContain('#982')
    expect(back[0]).toContain('Postado em #pra-merge')
    const reply = agentMessages().find((m) => m.conversationId === 'dev')!
    expect(reply.run?.steps.some((s) => s.label === 'Postou em #pra-merge')).toBe(true)
  })

  it('only in a channel the agent is in', async () => {
    db.saveAgent(agent())
    db.createConversation({ id: 'dev', kind: 'channel', name: 'dev', members: ['a1'], threads: true })
    db.createConversation({ id: 'pm', kind: 'channel', name: 'pra-merge', members: ['a1'] })
    db.createConversation({ id: 'x', kind: 'channel', name: 'vendas', members: [] })
    const back: string[] = []
    const r = runnerWith(posting('vendas', 'oi', back))
    await r.send('dev', '@lia poste em vendas')
    await r.idle()
    expect(db.messages().filter((m) => m.conversationId === 'x')).toHaveLength(0)
    expect(back[0]).toContain('#pra-merge') // says where it can post instead
  })
})
