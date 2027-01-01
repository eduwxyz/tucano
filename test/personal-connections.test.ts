// Connected accounts with an owner: the team's (as always) or one person's. Through the real pieces: the
// database, the connector manager, the gateway and the runner, against a server that answers by whose token
// came with the call (test/helpers/account-mcp.ts). Only the model is fake.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CATALOG } from '../src/shared/connector-catalog'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, Message, Routine, Settings } from '../src/shared/types'
import { handBuiltinTo, stateDir } from '../src/core/builtin-servers'
import { ConnectorManager } from '../src/core/connectors'
import { Db, MIGRATIONS } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { People } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { accountServer, type AccountServer } from './helpers/account-mcp'

const ready = { installed: true, loggedIn: true }
type Call = { tool: string; args: Record<string, unknown> }
type Seen = { turns: Turn[]; tools: string[][]; results: unknown[] }

// A "model" that, on each turn, lists its tools and makes the call planned, like a CLI would.
function scripted(plan: (turn: Turn, tools: string[]) => Call | null, seen: Seen): Engine {
  return {
    id: 'claude',
    async *run(turn) {
      seen.turns.push(turn)
      let reply = 'ok'
      if (turn.mcpUrl) {
        const client = new Client({ name: 'scripted', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
        const tools = (await client.listTools()).tools.map((t) => t.name)
        seen.tools.push(tools)
        const c = plan(turn, tools)
        if (c) {
          seen.results.push(await client.callTool({ name: c.tool, arguments: c.args }))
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
let db: Db
let secrets: Secrets
let server: AccountServer
let connectors: ConnectorManager
let gateway: Gateway
let events: CoreEvent[]
let opened: string[]
let seen: Seen
let settings: Settings

const textOf = (r: unknown): string => (r as { content: { text: string }[] }).content[0]?.text ?? ''
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const secretKeys = (id: string): string[] => db.secretKeys(`connector:${id}:`)
const manager = (): ConnectorManager =>
  new ConnectorManager({ db, secrets, emit: (e) => events.push(e), openUrl: (u) => opened.push(u), oauthCallbackUrl: () => 'http://127.0.0.1:51001/oauth/callback', builtinRoot: join(dir, 'connectors') })

// A connector each person signs in to (OAuth), and one person's sign-in, finished with a code that names them.
const personal = (name = 'Contas'): Promise<string> => connectors.add({ name, kind: 'remote', url: server.url, auth: 'oauth' }, false, 'person')
async function signIn(id: string, person: string, account = person): Promise<void> {
  const page = await connectors.connectAccount(id, person)
  expect(await connectors.finishOAuth(new URL(page!).searchParams.get('state')!, account)).toBe(true)
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tucano-accounts-'))
  db = new Db(join(dir, 'test.db'))
  secrets = new Secrets(db, plainCipher)
  server = await accountServer()
  events = []
  opened = []
  seen = { turns: [], tools: [], results: [] }
  connectors = manager()
  db.addPerson({ id: 'ana', name: 'Ana', role: 'member', about: '' })
  db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
  db.addPerson({ id: 'carla', name: 'Carla', role: 'admin', about: '' })
})

afterEach(async () => {
  await connectors.settled()
  await connectors.closeAll()
  await gateway?.stop()
  await server.close()
  db.close()
})

describe('the catalog', () => {
  it('says which services are each person’s: mail, calendar and documents', () => {
    expect(CATALOG.filter((c) => c.scope === 'person').map((c) => c.id).sort()).toEqual(['composio', 'gmail', 'google-calendar', 'google-docs', 'google-drive', 'google-sheets', 'microsoft-365', 'outlook'])
  })
})

describe('the database', () => {
  it('a connector is the team’s unless said otherwise, and its accounts go with it', async () => {
    const team = await connectors.add({ name: 'Time', kind: 'remote', url: server.url, auth: 'token', token: 'at-time' })
    expect(db.connector(team)!.scope).toBe('team')
    const id = await personal()
    expect(db.connector(id)!.scope).toBe('person')
    db.addConnectorAccount(id, 'ana')
    db.addConnectorAccount(id, 'ana') // twice is once
    db.addConnectorAccount(id, 'bia')
    expect(db.connectorAccounts(id)).toEqual(['ana', 'bia'])
    await connectors.remove(id)
    expect(db.connectorAccounts(id)).toEqual([])
  })

  it('a copy of the workspace takes only the owner’s own accounts: no one else comes along', async () => {
    const owner = db.ownerId()
    const id = await personal()
    for (const person of [owner, 'bia']) {
      db.addConnectorAccount(id, person)
      await secrets.set(`connector:${id}:person:${person}:oauth_tokens`, '{}')
    }
    await connectors.settled()
    const file = join(dir, 'copy.db')
    db.duplicateTo(file, 'Cópia')
    const copy = new Db(file)
    expect(copy.connectorAccounts(id)).toEqual([owner])
    expect(copy.secretKeys(`connector:${id}:`)).toEqual([`connector:${id}:person:${owner}:oauth_tokens`])
    copy.close()
  })

  it('a workspace that already had several people keeps every connector the team’s after the update', () => {
    const file = join(dir, 'before.db')
    const raw = new DatabaseSync(file)
    // As a database from before accounts had owners: neither the table nor the column (nor the one migration after it).
    for (const m of MIGRATIONS.slice(0, -2)) raw.exec(m)
    raw.exec(`PRAGMA user_version = ${MIGRATIONS.length - 2}`)
    raw.exec("INSERT INTO people (id, name, role, about, created_at) VALUES ('p2', 'Bia', 'member', '', 1)")
    raw.exec("INSERT INTO connectors (id, name, kind, url, auth, created_at) VALUES ('g1', 'Gmail', 'remote', 'https://gmailmcp.googleapis.com/mcp/v1', 'oauth', 1)")
    raw.exec("INSERT INTO secrets (key, value) VALUES ('connector:g1:oauth_tokens', 'plain:{}')")
    raw.close()
    const after = new Db(file)
    expect(after.people().length).toBeGreaterThan(1)
    expect(after.connector('g1')!.scope).toBe('team')
    expect(after.connectorAccounts('g1')).toEqual([])
    expect(after.secretKeys('connector:g1:')).toEqual(['connector:g1:oauth_tokens'])
    after.close()
  })
})

describe('accounts in the connector manager', () => {
  it('two people sign in to the same connector and each call runs on the caller’s own account', async () => {
    const id = await personal()
    await connectors.connect(id)
    expect(connectors.get(id)!.status).toBe('disconnected') // there is no team account on it
    await signIn(id, 'ana')
    await signIn(id, 'bia')
    expect(db.connectorAccounts(id)).toEqual(['ana', 'bia'])
    expect(connectors.accountStatus(id, 'ana')).toEqual({ status: 'connected' })
    expect(connectors.accountStatus(id, 'carla')).toBeUndefined()
    expect(textOf(await connectors.call(id, 'whoami', {}, { person: 'ana' }))).toBe('conta de ana')
    expect(textOf(await connectors.call(id, 'whoami', {}, { person: 'bia' }))).toBe('conta de bia')
    // No team account, and no account of someone who never connected.
    expect(await err(connectors.call(id, 'whoami', {}))).not.toBe('ok')
    expect(await err(connectors.call(id, 'whoami', {}, { person: 'carla' }))).not.toBe('ok')
    expect(server.calls.map((c) => c.user)).toEqual(['ana', 'bia'])
    // Each sign-in is kept under its person, never under the connector alone.
    expect(secretKeys(id).filter((k) => k.endsWith(':oauth_tokens')).sort()).toEqual([`connector:${id}:person:ana:oauth_tokens`, `connector:${id}:person:bia:oauth_tokens`])
  })

  it('a sign-in is finished only by the person it was started for', async () => {
    const id = await personal()
    const page = await connectors.connectAccount(id, 'ana')
    const state = new URL(page!).searchParams.get('state')!
    // Bia pastes Ana's address, and so does an admin: neither gets Ana's account connected under any name.
    expect(await err(connectors.finishOAuthFromUrl(`http://127.0.0.1:51001/oauth/callback?code=bia&state=${state}`, { person: 'bia', admin: false }))).not.toBe('ok')
    expect(await err(connectors.finishOAuth(state, 'carla', { person: 'carla', admin: true }))).not.toBe('ok')
    expect(db.connectorAccounts(id)).toEqual([])
    expect(await connectors.finishOAuthFromUrl(`http://127.0.0.1:51001/oauth/callback?code=ana&state=${state}`, { person: 'ana', admin: false })).toBe(true)
    expect(db.connectorAccounts(id)).toEqual(['ana'])
    // A team connector's sign-in is the admins' to finish.
    const team = await connectors.add({ name: 'Time', kind: 'remote', url: server.url, auth: 'oauth' })
    await connectors.connect(team)
    const teamState = new URL((await connectors.authorize(team))!).searchParams.get('state')!
    expect(await err(connectors.finishOAuth(teamState, 'time', { person: 'ana', admin: false }))).not.toBe('ok')
    expect(await connectors.finishOAuth(teamState, 'time', { person: 'carla', admin: true })).toBe(true)
    expect(textOf(await connectors.call(team, 'whoami', {}))).toBe('conta de time')
  })

  it('what one account lists is added to the connector’s tools, and another’s list never takes it away', async () => {
    const id = await personal()
    server.extra.set('ana', ['ana_only'])
    await signIn(id, 'ana')
    expect(db.tools(id).map((t) => t.name)).toEqual(['whoami', 'add_note', 'delete_note', 'ana_only'])
    await signIn(id, 'bia')
    expect(db.tools(id).map((t) => t.name)).toEqual(['whoami', 'add_note', 'delete_note', 'ana_only'])
  })

  it('person → team stops the personal accounts and keeps them; back to person, they work without signing in again', async () => {
    const id = await personal()
    await signIn(id, 'ana')
    const before = secretKeys(id)
    await connectors.setScope(id, 'team')
    expect(db.connector(id)!.scope).toBe('team')
    expect(await err(connectors.call(id, 'whoami', {}, { person: 'ana' }))).not.toBe('ok')
    expect(server.calls).toEqual([])
    expect(db.connectorAccounts(id)).toEqual(['ana'])
    expect(secretKeys(id)).toEqual(before)
    await connectors.setScope(id, 'person')
    expect(textOf(await connectors.call(id, 'whoami', {}, { person: 'ana' }))).toBe('conta de ana')
    expect(opened).toHaveLength(1) // the one sign-in
  })

  it('team → person stops the team’s credentials and keeps them', async () => {
    const id = await connectors.add({ name: 'Time', kind: 'remote', url: server.url, auth: 'token', token: 'at-time' })
    await connectors.connect(id)
    expect(textOf(await connectors.call(id, 'whoami', {}))).toBe('conta de time')
    await connectors.setScope(id, 'person')
    expect(connectors.get(id)!.status).toBe('disconnected')
    expect(await err(connectors.call(id, 'whoami', {}))).not.toBe('ok')
    expect(secretKeys(id)).toEqual([`connector:${id}:token`])
    expect(server.calls).toHaveLength(1)
    // Each person pastes a token of their own.
    await connectors.setToken(id, 'at-bia', 'bia')
    expect(textOf(await connectors.call(id, 'whoami', {}, { person: 'bia' }))).toBe('conta de bia')
    await connectors.setScope(id, 'team')
    expect(textOf(await connectors.call(id, 'whoami', {}))).toBe('conta de time')
  })

  it('a command with its own variables and a lent computer can only be the team’s', async () => {
    const stdio = await connectors.add({ name: 'Local', kind: 'stdio', command: process.execPath, args: ['-e', ''], env: { KEY: 'x' } })
    expect(await err(connectors.setScope(stdio, 'person'))).toMatch(/time|team/i)
    db.saveConnector({ id: 'node-1', name: 'Mac da Ana', kind: 'remote', url: 'tucano-node://abc?owner=ana', auth: 'none' })
    expect(await err(connectors.setScope('node-1', 'person'))).not.toBe('ok')
    expect(db.connector(stdio)!.scope).toBe('team')
    expect(db.connector('node-1')!.scope).toBe('team')
  })

  it('removing a person deletes their accounts and credentials at once, and no one else’s', async () => {
    const id = await personal()
    await signIn(id, 'ana')
    await signIn(id, 'bia')
    await connectors.forgetPerson('ana')
    expect(db.connectorAccounts(id)).toEqual(['bia'])
    expect(secretKeys(id).some((k) => k.includes(':person:ana:'))).toBe(false)
    expect(secretKeys(id).some((k) => k.includes(':person:bia:'))).toBe(true)
    expect(await err(connectors.call(id, 'whoami', {}, { person: 'ana' }))).not.toBe('ok')
    expect(textOf(await connectors.call(id, 'whoami', {}, { person: 'bia' }))).toBe('conta de bia')
    // People.remove takes them too, whoever calls it.
    new People(db).remove(db.owner(), 'bia')
    expect(db.connectorAccounts(id)).toEqual([])
    expect(secretKeys(id).some((k) => k.includes(':person:'))).toBe(false)
  })

  it('a person disconnects their own account and nothing else', async () => {
    const id = await personal()
    await signIn(id, 'ana')
    await signIn(id, 'bia')
    await connectors.disconnectAccount(id, 'ana')
    expect(connectors.accountStatus(id, 'ana')).toBeUndefined()
    expect(db.connectorAccounts(id)).toEqual(['bia'])
    expect(secretKeys(id).some((k) => k.includes(':person:ana:'))).toBe(false)
  })

  it('the first invite hands a signed-in connector to the owner: the same sign-in, now theirs alone', async () => {
    const owner = db.ownerId()
    const id = await connectors.add({ name: 'Contas', kind: 'remote', url: server.url, auth: 'oauth' })
    await connectors.connect(id)
    const state = new URL((await connectors.authorize(id))!).searchParams.get('state')!
    await connectors.finishOAuth(state, 'dona')
    expect(textOf(await connectors.call(id, 'whoami', {}))).toBe('conta de dona')
    const had = secretKeys(id)
    await connectors.handToOwner(id, owner)
    expect(db.connector(id)!.scope).toBe('person')
    expect(db.connectorAccounts(id)).toEqual([owner])
    expect(secretKeys(id)).toEqual(had.map((k) => k.replace(`connector:${id}:`, `connector:${id}:person:${owner}:`)).sort())
    expect(textOf(await connectors.call(id, 'whoami', {}, { person: owner }))).toBe('conta de dona')
    expect(await err(connectors.call(id, 'whoami', {}))).not.toBe('ok')
    expect(opened).toHaveLength(1) // no second sign-in
  })

  it('a process started for one person’s account closes after a while unused and starts again on their next call', async () => {
    await connectors.closeAll()
    connectors = new ConnectorManager({ db, secrets, emit: (e) => events.push(e), openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:51001/oauth/callback', personalIdleMs: 150 })
    // As the server that comes inside Tucano runs: a process per person. The demo server stands in for it.
    const demo = join(import.meta.dirname, '..', 'scripts', 'demo-mcp-server.mjs')
    const id = await connectors.add({ name: 'Tarefas', kind: 'stdio', command: process.execPath, args: [demo], env: { DEMO_TASKS_FILE: join(dir, 'tasks.json') } })
    await connectors.connect(id)
    db.setConnectorScope(id, 'person')
    db.addConnectorAccount(id, 'ana')
    await connectors.connect(id) // the team's process stops: the connector is each person's now
    expect(connectors.get(id)!.status).toBe('disconnected')
    expect(textOf(await connectors.call(id, 'list_tasks', {}, { person: 'ana' }))).toContain('Revisar')
    expect(connectors.accountStatus(id, 'ana')).toEqual({ status: 'connected' })
    await expect.poll(() => connectors.accountStatus(id, 'ana')?.status, { timeout: 5_000 }).toBe('disconnected')
    expect(textOf(await connectors.call(id, 'list_tasks', {}, { person: 'ana' }))).toContain('Revisar')
  })

  it('the built-in server keeps each person’s sign-in in a folder of their own, and the owner’s moves there', () => {
    const root = join(dir, 'connectors')
    expect(stateDir(root, 'c1')).toBe(join(root, 'c1'))
    expect(stateDir(root, 'c1', 'ana')).toBe(join(root, 'c1', 'people', 'ana'))
    expect(() => stateDir(root, 'c1', '../x')).toThrow()
    mkdirSync(join(root, 'c1', 'logs'), { recursive: true })
    writeFileSync(join(root, 'c1', 'token-cache.json'), 'sealed')
    handBuiltinTo(root, 'c1', 'ana')
    expect(readFileSync(join(root, 'c1', 'people', 'ana', 'token-cache.json'), 'utf8')).toBe('sealed')
    expect(existsSync(join(root, 'c1', 'token-cache.json'))).toBe(false)
    expect(existsSync(join(root, 'c1', 'people', 'ana', 'logs'))).toBe(true)
  })
})

describe('accounts in a reply', () => {
  let personalId: string
  let teamId: string
  const agent = (over: Partial<Agent> = {}): Agent => ({
    id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low',
    limit: 1_000_000, used: 0, grants: { [personalId]: 'read_write', [teamId]: 'read_write' }, memory: 'auto', computer: false, archived: false, owner: 'carla', ...over
  })
  const runner = (plan: (turn: Turn, tools: string[]) => Call | null): Runner =>
    new Runner({
      db,
      engines: { claude: scripted(plan, seen), codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
      settings: async () => settings,
      emit: (e) => events.push(e),
      workDir: join(dir, 'work'),
      gateway,
      connectors
    })
  const replies = (conv: string): Message[] => db.messages().filter((m) => m.conversationId === conv && m.author.kind === 'agent')
  const whoami = (_: Turn, tools: string[]): Call | null => (tools.includes('contas__whoami') ? { tool: 'contas__whoami', args: {} } : null)
  const promptOf = (turn: Turn): string => `${turn.system}\n${turn.prompt}`

  beforeEach(async () => {
    settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
    gateway = new Gateway()
    await gateway.start()
    personalId = await connectors.add({ name: 'Contas', kind: 'remote', url: server.url, auth: 'token' }, false, 'person')
    teamId = await connectors.add({ name: 'Time', kind: 'remote', url: server.url, auth: 'token', token: 'at-time' })
    await connectors.connect(teamId)
    await connectors.setToken(personalId, 'at-ana', 'ana')
    await connectors.setToken(personalId, 'at-bia', 'bia')
    db.saveAgent(agent())
    db.createConversation({ id: 'dm-ana', kind: 'dm', name: 'a1', members: ['a1'], owner: 'ana' })
    db.createConversation({ id: 'dm-bia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'bia' })
    db.createConversation({ id: 'dm-carla', kind: 'dm', name: 'a1', members: ['a1'], owner: 'carla' })
    db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] })
  })

  it('in each person’s DM the agent uses that person’s account; in a channel, no one’s', async () => {
    const r = runner(whoami)
    await r.send('dm-ana', 'quem sou eu?', [], undefined, 'ana')
    await r.idle()
    await r.send('dm-bia', 'quem sou eu?', [], undefined, 'bia')
    await r.idle()
    expect(seen.results.map(textOf)).toEqual(['conta de ana', 'conta de bia'])
    await r.send('geral', '@lia quem sou eu?', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[2]!.filter((t) => t.startsWith('contas__'))).toEqual([])
    expect(server.calls.map((c) => c.user)).toEqual(['ana', 'bia'])
    // And the agent is told why it has none there.
    expect(promptOf(seen.turns[2]!)).toMatch(/Contas/)
    expect(promptOf(seen.turns[2]!)).toMatch(/de cada pessoa/)
    // Between two people it is the same: Bia would read what came from Ana's account.
    db.createConversation({ id: 'par', kind: 'channel', name: 'pair-ana-bia', members: ['a1'], createdBy: 'ana', pair: true, people: [{ id: 'ana', since: 1 }, { id: 'bia', since: 1 }] })
    await r.send('par', '@lia quem sou eu?', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[3]!.filter((t) => t.startsWith('contas__'))).toEqual([])
    expect(seen.tools[3]).toContain('time__whoami')
    expect(server.calls.map((c) => c.user)).toEqual(['ana', 'bia'])
  })

  it('a team connector is unchanged: the same account everywhere', async () => {
    const r = runner((_, tools) => (tools.includes('time__whoami') ? { tool: 'time__whoami', args: {} } : null))
    await r.send('dm-ana', 'quem?', [], undefined, 'ana')
    await r.idle()
    await r.send('geral', '@lia quem?', [], undefined, 'bia')
    await r.idle()
    expect(seen.results.map(textOf)).toEqual(['conta de time', 'conta de time'])
    expect(seen.tools[1]).toEqual(expect.arrayContaining(['time__whoami', 'time__add_note', 'time__delete_note']))
  })

  it('a step says whose account it used; a call on the team’s says nothing', async () => {
    const r = runner(() => ({ tool: seen.turns.length > 1 ? 'time__whoami' : 'contas__whoami', args: {} })) // the first reply, then the second
    await r.send('dm-ana', 'na minha conta', [], undefined, 'ana')
    await r.idle()
    await r.send('dm-ana', 'na do time', [], undefined, 'ana')
    await r.idle()
    const [mine, team] = replies('dm-ana').map((m) => m.run!.steps.find((s) => s.tool === 'whoami')!)
    expect(mine).toMatchObject({ detail: 'Contas · whoami', account: 'ana', status: 'done' })
    expect(team).toMatchObject({ detail: 'Time · whoami', status: 'done' })
    expect(team).not.toHaveProperty('account')
  })

  it('someone who has not connected their account gets none of its tools, and the agent is told to ask them to connect', async () => {
    const r = runner(whoami)
    await r.send('dm-carla', 'quem sou eu?', [], undefined, 'carla')
    await r.idle()
    expect(seen.tools[0]!.filter((t) => t.startsWith('contas__'))).toEqual([])
    expect(seen.tools[0]).toContain('time__whoami')
    const prompt = promptOf(seen.turns[0]!)
    expect(prompt).toMatch(/Contas/)
    expect(prompt).toMatch(/request_account/) // a card in the conversation, not a trip to another screen
    expect(prompt).toMatch(/senha/) // never ask for a password
    expect(server.calls).toEqual([])
  })

  it('a personal routine in its owner’s DM uses the owner’s account; a channel’s routine uses no one’s', async () => {
    const r = runner(whoami)
    const mine: Routine = { id: 'rt1', name: 'Resumo', agentId: 'a1', conversationId: 'dm-ana', prompt: 'resuma meus e-mails', schedule: { days: [1], time: '09:00' }, enabled: true, createdAt: 1, owner: 'ana' }
    db.saveRoutine(mine)
    await r.runRoutine(mine, { scheduledAt: 1, late: false })
    await r.idle()
    expect(seen.results.map(textOf)).toEqual(['conta de ana'])
    const teams: Routine = { ...mine, id: 'rt2', conversationId: 'geral', scope: 'channel' }
    db.saveRoutine(teams)
    await r.runRoutine(teams, { scheduledAt: 1, late: false })
    await r.idle()
    expect(seen.tools[1]!.filter((t) => t.startsWith('contas__'))).toEqual([])
    expect(server.calls.map((c) => c.user)).toEqual(['ana'])
  })

  describe('an approval on a personal account', () => {
    const askDelete = (turn: Turn): Call | null => (turn.prompt.includes('apaga') && !turn.prompt.includes('aprovou') && !turn.prompt.includes('recusou') ? { tool: 'contas__delete_note', args: { id: 2, _reason: 'duplicada' } } : null)

    it('is that person’s alone: no admin, no owner of the agent sees or decides it, and it runs on their account', async () => {
      const r = runner(askDelete)
      await r.send('dm-ana', 'apaga a nota 2', [], undefined, 'ana')
      await r.idle()
      const [ap] = db.approvals()
      expect(ap).toMatchObject({ state: 'pending', tool: 'delete_note', account: 'ana', requestedBy: 'ana' })
      expect(server.calls).toEqual([])
      const people = new People(db)
      const ana = db.person('ana')!
      for (const other of [db.owner(), db.person('carla')!, db.person('bia')!]) {
        expect(people.canSeeApproval(other, ap!)).toBe(false)
        expect(people.canDecide(other, ap!)).toBe(false)
        expect(people.inbox(other).approvals).toEqual([])
        expect(people.eventFor({ type: 'approval', approval: ap! }, other)).toBeUndefined()
      }
      expect(people.canSeeApproval(ana, ap!)).toBe(true)
      expect(people.canDecide(ana, ap!)).toBe(true)
      expect(people.inbox(ana).approvals.map((a) => a.id)).toEqual([ap!.id])
      // The core refuses anyone else, whatever reached it: the owner (the phone, with no name), an admin.
      await r.decide(ap!.id, 'approved')
      await r.decide(ap!.id, 'approved', undefined, false, 'carla')
      await r.decide(ap!.id, 'refused', 'não', false, 'bia')
      expect(db.approval(ap!.id)!.state).toBe('pending')
      expect(server.calls).toEqual([])
      await r.decide(ap!.id, 'approved', undefined, false, 'ana')
      await r.idle()
      expect(db.approval(ap!.id)).toMatchObject({ state: 'approved', decidedBy: 'ana', result: 'done' })
      expect(server.calls).toEqual([{ user: 'ana', tool: 'delete_note', args: { id: 2 } }])
      expect(replies('dm-ana')[0]!.run!.steps.at(-1)).toMatchObject({ label: 'Aprovado', account: 'ana' })
      // The team's log says she decided something on her own account, not what.
      const logged = db.activity({ kind: 'approval.decided' })[0]!
      expect(logged).toMatchObject({ personId: 'ana', detail: { decision: 'approved', connector: 'Contas', personal: true } })
      expect(JSON.stringify(logged)).not.toContain('delete_note')
    })

    it('"always allow" never applies: a rule saved before is not consulted, and approving for good saves none', async () => {
      db.saveAgent(agent({ autoApprove: [`${personalId}:delete_note`, `${teamId}:delete_note`] }))
      const r = runner(askDelete)
      await r.send('dm-ana', 'apaga a nota 2', [], undefined, 'ana')
      await r.idle()
      const [ap] = db.approvals()
      expect(ap).toMatchObject({ state: 'pending', account: 'ana' })
      expect(server.calls).toEqual([])
      db.saveAgent(agent())
      await r.decide(ap!.id, 'approved', undefined, true, 'ana')
      await r.idle()
      expect(server.calls.map((c) => [c.user, c.tool])).toEqual([['ana', 'delete_note']])
      expect(db.agent('a1')!.autoApprove ?? []).toEqual([])
    })

    it('a sensitive call asks at every level of autonomy, while the same call on the team’s account runs', async () => {
      db.saveAgent(agent({ autonomy: 'free', owner: 'ana' })) // hers: no guardrails holds for what she asks
      const r = runner(() => ({ tool: seen.turns.length > 1 ? 'contas__delete_note' : 'time__delete_note', args: { id: 1 } })) // the first reply, then the second
      await r.send('dm-ana', 'apaga do time', [], undefined, 'ana')
      await r.idle()
      expect(db.approvals()).toEqual([])
      expect(server.calls.map((c) => [c.user, c.tool])).toEqual([['time', 'delete_note']])
      await r.send('dm-ana', 'apaga da minha', [], undefined, 'ana')
      await r.idle()
      expect(db.approvals()).toMatchObject([{ state: 'pending', account: 'ana' }])
      expect(server.calls).toHaveLength(1)
    })

    it('a write on a personal account runs like any write, on that account', async () => {
      const r = runner((turn) => (turn.prompt.includes('anota') ? { tool: 'contas__add_note', args: { text: 'oi' } } : null))
      await r.send('dm-bia', 'anota isso', [], undefined, 'bia')
      await r.idle()
      expect(db.approvals()).toEqual([])
      expect(server.calls).toEqual([{ user: 'bia', tool: 'add_note', args: { text: 'oi' } }])
    })

    it('does not run if the connector became the team’s while it waited', async () => {
      const r = runner(askDelete)
      await r.send('dm-ana', 'apaga a nota 2', [], undefined, 'ana')
      await r.idle()
      const [ap] = db.approvals()
      await connectors.setScope(personalId, 'team')
      await r.decide(ap!.id, 'approved', undefined, false, 'ana')
      await r.idle()
      expect(db.approval(ap!.id)).toMatchObject({ state: 'approved', result: 'not_run' })
      expect(server.calls).toEqual([])
    })
  })
})
