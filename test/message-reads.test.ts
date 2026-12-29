// What the core reads to answer one message (0.9.0 added up every agent's month at every read of the team, counted each
// person's unread, and parsed every connector's schemas eight times a reply). It asks for less now, and each answer is
// still exactly what the whole read says, as things are at that moment: nothing is kept from one read to the next.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { countedTokens, ENGINE_IDS, type Agent, type Artifact, type Connector, type ConnectorTool, type EngineId, type Message, type Run, type Settings, type ToolClass } from '../src/shared/types'
import { Db, monthStart } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway, textResult } from '../src/core/gateway'
import { Runner } from '../src/core/runs'

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const ready = { installed: true, loggedIn: true }
const settings = { workspaceName: 'Ana', context: '', engines: Object.fromEntries(ENGINE_IDS.map((id) => [id, ready])), routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'en' } as unknown as Settings
const dir = (): string => mkdtempSync(join(tmpdir(), 'message-reads-'))
const raw = (db: Db): DatabaseSync => (db as unknown as { db: DatabaseSync }).db
const spend = (db: Db, agentId: string, inputTokens: number, at = Date.now(), cacheReadTokens = 0): void => db.addReceipt({ messageId: 'm', agentId, engine: 'claude', model: 'sonnet', inputTokens, cacheReadTokens, outputTokens: 0, ms: 1, at })

// Every statement asked of the database while `fn` runs.
async function asked(db: Db, fn: () => unknown): Promise<string[]> {
  const real = raw(db)
  const prepare = real.prepare
  const seen: string[] = []
  real.prepare = (sql, options) => (seen.push(sql), prepare.call(real, sql, options))
  try {
    await fn()
  } finally {
    real.prepare = prepare
  }
  return seen
}

function runner(db: Db, claude: Engine, more: Partial<ConstructorParameters<typeof Runner>[0]> = {}): Runner {
  const engines = Object.fromEntries(ENGINE_IDS.map((id) => [id, id === 'claude' ? claude : fakeEngine(id, { delayMs: 0 })])) as Record<EngineId, Engine>
  return new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: dir(), ...more })
}
const replies = (db: Db): Message[] => db.messages().filter((m) => m.author.kind === 'agent')

describe("an agent's use of the month", () => {
  let file: string
  let db: Db
  // As any other program with the file open: what it writes, this Db never hears of.
  const elsewhere = (sql: string, ...args: (string | number)[]): void => {
    const other = new DatabaseSync(file)
    other.prepare(sql).run(...args)
    other.close()
  }
  const RECEIPT = "INSERT INTO receipts (message_id, agent_id, engine, model, input_tokens, cache_read_tokens, output_tokens, ms, at) VALUES ('x', ?, 'claude', 'sonnet', ?, 0, 0, 1, ?)"
  // From the receipts themselves, one by one, with nothing of the sum the Db asks for.
  const said = (id: string): number => Math.round(db.receiptsSince(monthStart()).filter((r) => r.agentId === id).reduce((n, r) => n + countedTokens(r), 0))

  beforeEach(() => {
    file = join(dir(), 'test.db')
    db = new Db(file)
    for (const id of ['a1', 'a2', 'a3']) db.saveAgent(agent(id))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
  })
  afterEach(() => void vi.useRealTimers())

  it('is what the receipts say at each read, whoever wrote them and whatever was undone', () => {
    const right = (): void => {
      for (const a of db.agents()) expect([a.id, a.used, db.agent(a.id)!.used, db.usedThisMonth(a.id)]).toEqual([a.id, said(a.id), said(a.id), said(a.id)])
    }
    right()
    spend(db, 'a1', 1000)
    spend(db, 'a1', 88_353, Date.now(), 734_883)
    spend(db, 'a2', 70)
    right()
    expect(db.agent('a2')!.used).toBe(70)
    // Read inside something that is then undone.
    expect(() =>
      db.tx(() => {
        spend(db, 'a2', 500)
        expect(db.agent('a2')!.used).toBe(570)
        throw new Error('undone')
      })
    ).toThrow('undone')
    expect(db.agent('a2')!.used).toBe(70)
    right()
    elsewhere(RECEIPT, 'a2', 30, Date.now())
    expect(db.agent('a2')!.used).toBe(100)
    elsewhere('UPDATE receipts SET agent_id = ? WHERE agent_id = ?', 'a3', 'a1') // one agent's put in another
    expect([db.agent('a1')!.used, db.agent('a3')!.used]).toEqual([0, said('a3')])
    right()
    db.saveAgent({ ...db.agent('a2')!, limit: 5 })
    db.saveAgent({ ...db.agent('a3')!, archived: true })
    right()
    db.deleteAgent('a3')
    right()
    db.saveAgent(agent('a4')) // brought in by a team file
    spend(db, 'a4', 12)
    right()
    elsewhere('DELETE FROM receipts')
    expect(db.agents().every((a) => a.used === 0)).toBe(true)
    right()
  })

  it('starts again when the month turns', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2027, 0, 31, 23, 59, 59))
    spend(db, 'a1', 900)
    expect(db.agent('a1')!.used).toBe(900)
    vi.setSystemTime(new Date(2027, 1, 1, 0, 0, 0))
    expect([db.agent('a1')!.used, db.agents()[0]!.used]).toEqual([0, 0])
    spend(db, 'a1', 5)
    expect(db.agent('a1')!.used).toBe(5)
  })

  it('goes with the agent wherever it goes: copied, sent to the window, written as JSON', () => {
    spend(db, 'a1', 1234)
    const plain = { ...db.agent('a1')! }
    expect(Object.getOwnPropertyDescriptor(plain, 'used')).toMatchObject({ value: 1234 })
    expect(structuredClone(db.agent('a1')!)).toEqual(plain) // as a port to the window does
    expect(JSON.stringify(db.agent('a1')!)).toBe(JSON.stringify(plain))
    expect(JSON.stringify(db.agents()[0])).toBe(JSON.stringify(plain))
    expect(db.agent('a1')).toEqual(plain)
    // One copy says one number, however many pages it is sent to.
    const one = db.agent('a1')!
    expect(one.used).toBe(1234)
    spend(db, 'a1', 1)
    expect([one.used, db.agent('a1')!.used]).toEqual([1234, 1235])
  })

  it('stops an agent as its receipts are at that moment, and lets it go on the same way', async () => {
    let turns = 0
    const claude = fakeEngine('claude', { delayMs: 0 })
    const r = runner(db, { id: 'claude', run: (t) => (turns++, claude.run(t)) })
    const ask = async (): Promise<Run['status'] | undefined> => {
      const before = new Set(replies(db).map((m) => m.id))
      await r.send('d1', 'hi')
      await r.idle()
      return replies(db).find((m) => !before.has(m.id))?.run?.status
    }
    db.saveAgent(agent('a1', { limit: 100_000 }))
    expect(await ask()).toBe('done')
    db.agents() // read under the limit
    elsewhere(RECEIPT, 'a1', 100_000, Date.now())
    expect(await ask()).toBe('limit_reached')
    expect(turns).toBe(1) // refused before the engine started
    elsewhere('DELETE FROM receipts')
    expect(await ask()).toBe('done')
    // Last month's don't count.
    elsewhere(RECEIPT, 'a1', 100_000, monthStart() - 1)
    expect(await ask()).toBe('done')
    db.saveAgent(agent('a1', { limit: 10 })) // lowered under what it spent
    expect(await ask()).toBe('limit_reached')
    expect(turns).toBe(3)
  })
})

describe('one reply', () => {
  // The same message, on a team this big: each time the receipts of a month are added up for one agent.
  async function sums(agents: number): Promise<string[]> {
    const db = new Db(join(dir(), 'test.db'))
    for (let i = 1; i <= agents; i++) db.saveAgent(agent(`a${i}`))
    db.createConversation({ id: 'c', kind: 'channel', name: 'c', members: db.agents().map((a) => a.id) })
    const r = runner(db, fakeEngine('claude', { delayMs: 0 }))
    const all = await asked(db, async () => {
      await r.send('c', '@a1 hi')
      await r.idle()
    })
    expect(replies(db).map((m) => m.run?.status)).toEqual(['done'])
    return all.filter((q) => q.includes('SUM(') && q.includes('FROM receipts WHERE agent_id'))
  }

  it("adds up its own agent's month, not the whole team's at each read of the team", async () => {
    const few = await sums(2)
    expect(few.length).toBeGreaterThan(0) // its limit is checked
    expect(few.length).toBeLessThanOrEqual(3)
    expect(await sums(30)).toHaveLength(few.length)
  })
})

describe('unread, person by person', () => {
  const PHASES = ['working', 'working', 'done', 'done', 'failed', 'waiting_input', 'waiting_approval', 'limit_reached', 'stopped', 'message'] as const

  // The rule with every count made: a reply is news to whoever isn't looking there, and its end only to those with
  // nothing unread there.
  it('goes up for exactly the ones the full count says, over random sequences', () => {
    let seed = 11
    const rnd = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n)
    for (let round = 0; round < 6; round++) {
      const db = new Db(':memory:')
      const owner = db.ownerId()
      const people = [owner, 'bia', 'caio', 'dani', 'edu']
      for (const id of people.slice(1)) db.addPerson({ id, name: id, role: id === 'dani' ? 'admin' : 'member', about: '' })
      const convs = ['open', 'threads', 'closed', 'owner-dm', 'bia-dm']
      const readers: Record<string, string[]> = { open: people, threads: people, closed: ['bia', 'caio'], 'owner-dm': [owner], 'bia-dm': ['bia'] }
      db.createConversation({ id: 'open', kind: 'channel', name: 'open', members: [] })
      db.createConversation({ id: 'threads', kind: 'channel', name: 'threads', threads: true, members: [] })
      db.createConversation({ id: 'closed', kind: 'channel', name: 'closed', members: [], createdBy: 'bia', people: [{ id: 'bia', since: 0 }, { id: 'caio', since: 0 }] })
      db.createConversation({ id: 'owner-dm', kind: 'dm', name: 'a1', members: [], owner })
      db.createConversation({ id: 'bia-dm', kind: 'dm', name: 'a1', members: [], owner: 'bia' })
      if (round % 2) db.setMeta('heritageAt', '40') // the members came after what was said by then
      const msgs = new Map<string, Message>()
      const viewing = new Map<string, string | null>()
      const count = (c: string, p: string): number => db.unread(c, p)
      const counts = (): number[] => convs.flatMap((c) => people.map((p) => count(c, p)))
      const done = new Set<string>()
      for (let step = 0; step < 110; step++) {
        const at = `round ${round} step ${step}`
        const op = rnd(12)
        const known = [...msgs.values()]
        if (op < 7) {
          const reuse = known.length > 0 && rnd(3) > 0
          const conversationId = convs[rnd(convs.length)]!
          const roots = known.filter((m) => m.conversationId === conversationId && !m.threadId)
          const writer = rnd(6) === 0 ? readers[conversationId]![rnd(readers[conversationId]!.length)]! : undefined
          const base: Message = reuse
            ? known[rnd(known.length)]!
            : { id: `m${step}`, conversationId, author: writer ? { kind: 'person', id: writer } : { kind: 'agent', id: 'a1' }, text: '@bia look', at: step, ...(roots.length && rnd(2) ? { threadId: roots[rnd(roots.length)]!.id } : {}) }
          const phase = base.author.kind === 'person' ? 'message' : PHASES[rnd(PHASES.length)]!
          const m: Message = { ...base, run: phase === 'message' ? undefined : { status: phase, steps: [] } }
          msgs.set(m.id, m)
          db.saveMessage(m)
          const c = m.conversationId
          const by = m.author.kind === 'person' ? m.author.id : undefined
          const news = phase !== 'stopped' && !done.has(`${m.id} ${phase}`) && (!by || readers[c]!.some((p) => p !== by))
          if (news) done.add(`${m.id} ${phase}`)
          const expected = convs.flatMap((x) =>
            people.map((p) => {
              const n = count(x, p)
              const ends = phase !== 'working' && phase !== 'message'
              return x === c && news && readers[x]!.includes(p) && p !== by && viewing.get(p) !== x && !(ends && n > 0) ? n + 1 : n
            })
          )
          const before = counts()
          expect(db.recordActivity(m, viewing), at).toBe(expected.some((n, i) => n !== before[i]))
          expect(counts(), at).toEqual(expected)
        } else if (op < 9) {
          const p = people[rnd(people.length)]!
          const c = convs[rnd(convs.length)]!
          db.markRead(c, p) // someone reads, maybe while a reply there is still going
          if (rnd(2)) viewing.set(p, c)
        } else if (op < 10) viewing.set(people[rnd(people.length)]!, null)
        else if (op < 11 && known.length) {
          const m = { ...known[rnd(known.length)]!, text: 'edited', editedAt: step }
          msgs.set(m.id, m)
          db.saveMessage(m)
        } else if (known.length) {
          const m = known[rnd(known.length)]!
          if ([...msgs.values()].some((x) => x.threadId === m.id)) continue
          raw(db).prepare('DELETE FROM messages WHERE id = ?').run(m.id) // its unread marks go with it
          msgs.delete(m.id)
        }
        // The short question, for every person and message there is, against the count.
        const short = db as unknown as { hasUnread(m: Message, personId: string): boolean }
        if (step % 20 === 0) for (const m of msgs.values()) for (const p of people) expect(short.hasUnread(m, p), `${at} ${m.id} ${p}`).toBe(count(m.conversationId, p) > 0)
      }
    }
  })
})

describe("the connectors' tools", () => {
  const schema = (n: number): Record<string, unknown> => ({ type: 'object', properties: Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { type: 'string', description: 'one' }])) })
  const listed = (names: string[], cls: ToolClass = 'write', extra = {}): Parameters<Db['syncTools']>[1] => names.map((name) => ({ name, description: `does ${name}`, inputSchema: schema(3), cls, ...extra }))

  it('are in each list, and one by one, what the whole read says after every change', () => {
    const db = new Db(':memory:')
    for (const id of ['k1', 'k2']) db.saveConnector({ id, name: id, kind: 'remote', url: 'https://x.invalid', auth: 'none' })
    const right = (): void => {
      for (const id of ['k1', 'k2']) {
        const whole = db.tools(id)
        const short = whole.map(({ inputSchema: _, ...t }): ConnectorTool => t)
        // Byte by byte: a page gets the lists as they are.
        expect(JSON.stringify(db.connectors().find((c) => c.id === id)?.tools ?? [])).toBe(JSON.stringify(short))
        expect(JSON.stringify(db.connector(id)?.tools ?? [])).toBe(JSON.stringify(short))
        for (const name of ['list', 'create', 'delete', 'LIST', 'none']) expect(db.tool(id, name)).toEqual(short.find((t) => t.name === name))
      }
    }
    right()
    db.syncTools('k1', listed(['list', 'create', 'delete']))
    db.syncTools('k2', listed(['create'], 'sensitive', { floor: 'sensitive', highRisk: true }))
    right()
    expect(db.tool('k2', 'create')).toMatchObject({ floor: 'sensitive', highRisk: true, lockedHighRisk: true })
    db.updateTool('k1', 'create', { enabled: false })
    expect(db.tool('k1', 'create')!.enabled).toBe(false)
    right()
    db.updateTool('k1', 'delete', { highRisk: true, cls: 'sensitive' })
    db.updateTool('k2', 'create', { highRisk: false, cls: 'read' }) // what the server holds stays held
    right()
    db.saveConnector({ id: 'k1', name: 'Renamed', kind: 'remote', url: 'https://y.invalid', auth: 'none' })
    db.syncTools('k1', listed(['list', 'archive', 'delete'], 'read')) // connected again, with others
    expect(db.tools('k1').map((t) => t.name)).toEqual(['list', 'delete', 'archive'])
    right()
    expect(() => db.tx(() => (db.updateTool('k1', 'list', { enabled: false }), db.connectors(), db.tool('k1', 'list'), fail()))).toThrow('undone')
    expect(db.tool('k1', 'list')!.enabled).toBe(true)
    right()
    db.removeConnector('k1')
    expect([db.tool('k1', 'list'), db.connector('k1')]).toEqual([undefined, undefined])
    right()
  })
  const fail = (): never => {
    throw new Error('undone')
  }

  it('are listed without reading what each one takes', async () => {
    const db = new Db(':memory:')
    db.saveConnector({ id: 'k1', name: 'k1', kind: 'remote', auth: 'none' })
    db.syncTools('k1', listed(['list']))
    const all = await asked(db, () => [db.connectors(), db.connector('k1'), db.tool('k1', 'list')])
    const tools = all.filter((q) => q.includes('FROM connector_tools'))
    expect(tools).toHaveLength(3)
    for (const q of tools) expect(q).not.toMatch(/input_schema|\*/)
  })

  // One reply calls the same tool again and again; what changes in between holds from the next call on, and from the
  // next reply on.
  it('hold at each call as they are then, for the reply running and for the next one', async () => {
    const db = new Db(join(dir(), 'test.db'))
    db.saveAgent(agent('a1', { grants: { k: 'read_write' } }))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
    db.saveConnector({ id: 'k', name: 'Tasks', kind: 'remote', url: 'https://x.invalid', auth: 'none' })
    db.syncTools('k', listed(['list', 'get', 'find', 'peek'], 'read'))
    const gateway = new Gateway()
    await gateway.start()
    const ran: string[] = []
    const connectors = {
      list: (): Connector[] => db.connectors().map((c) => ({ ...c, status: 'connected' as const })),
      call: async (_: string, name: string): Promise<CallToolResult> => (ran.push(name), textResult('ok'))
    }
    const offered: string[][] = []
    let script: (call: (name: string) => Promise<string>) => Promise<void> = async () => {}
    const engine: Engine = {
      id: 'claude',
      async *run(turn: Turn) {
        const client = new Client({ name: 't', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl!)))
        try {
          offered.push((await client.listTools()).tools.map((t) => t.name).filter((n) => n.startsWith('tasks__')))
          await script(async (name) => {
            const r = (await client.callTool({ name: `tasks__${name}`, arguments: { _stage: 'Work' } })) as CallToolResult
            return r.isError ? 'refused' : r.content.some((c) => c.type === 'text' && c.text === 'ok') ? 'ran' : 'waits'
          })
          yield { type: 'done', text: 'done', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
        } finally {
          await client.close()
        }
      }
    }
    try {
      const r = runner(db, engine, { gateway, connectors })
      const got: string[] = []
      script = async (call) => {
        got.push(await call('list'))
        db.updateTool('k', 'list', { enabled: false })
        got.push(await call('list'))
        db.updateTool('k', 'list', { enabled: true })
        got.push(await call('list'))
        db.syncTools('k', listed(['list', 'find', 'peek'], 'read')) // connected again, without one of them
        got.push(await call('get'))
        db.updateTool('k', 'peek', { highRisk: true, cls: 'sensitive' })
        got.push(await call('peek')) // asks now
        db.removeConnector('k')
        got.push(await call('find'))
      }
      await r.send('d1', 'go')
      await r.idle()
      expect(got).toEqual(['ran', 'refused', 'ran', 'refused', 'waits', 'refused'])
      expect(ran).toEqual(['list', 'list'])
      expect(offered[0]).toEqual(['tasks__list', 'tasks__get', 'tasks__find', 'tasks__peek'])

      db.saveConnector({ id: 'k', name: 'Tasks', kind: 'remote', url: 'https://x.invalid', auth: 'none' })
      db.syncTools('k', listed(['list', 'find'], 'read'))
      db.updateTool('k', 'find', { enabled: false })
      script = async () => {}
      await r.send('d1', 'again')
      await r.idle()
      expect(offered.at(-1)).toEqual(['tasks__list'])
    } finally {
      await gateway.stop()
    }
  })
})

describe('the rest a reply asks', () => {
  it("what people attached in a conversation, as picked from everyone's files", () => {
    const db = new Db(':memory:')
    for (const id of ['c1', 'c2']) db.createConversation({ id, kind: 'channel', name: id, members: [] })
    for (let i = 0; i < 40; i++) {
      const a: Artifact = { id: `f${(i * 7) % 40}`, agentId: ['', 'a1', ''][i % 3]!, conversationId: ['c1', 'c2'][i % 2]!, messageId: `m${i % 5}`, kind: i % 4 ? 'image' : 'file', name: `${i}.png`, title: '', source: '', size: i, createdAt: Math.floor(i / 6) }
      db.saveArtifact(a)
    }
    for (const id of ['c1', 'c2', 'none']) expect(db.attachedIn(id)).toEqual(db.artifacts().filter((a) => a.agentId === '' && a.conversationId === id))
    expect(db.attachedIn('c1').length).toBeGreaterThan(5)
  })
})
