// A person's own account in the middle of the work: the agent asks them to connect it in a card of their DM
// (request_account) and goes on by itself once it is; and what was asked in a channel and needs that account goes
// on in the agent's DM with whoever asked (continue_in_dm), with only a fixed line coming back. Through the real
// pieces, as test/personal-connections.test.ts: only the model is fake.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import { CONNECT_ACCOUNT, type Agent, type Message, type Routine, type Settings } from '../src/shared/types'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { People } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { accountServer, type AccountServer } from './helpers/account-mcp'

const ready = { installed: true, loggedIn: true }
// What the "model" does on a turn: calls (one after the other), then what it says; or it fails.
type Act = { calls?: { tool: string; args: Record<string, unknown> }[]; say?: string; error?: string; before?: () => void }
type Seen = { turns: Turn[]; tools: string[][]; results: unknown[] }
type Note = { title: string; body: string; conversationId?: string; kind?: string; to?: string[] }

let dir: string
let db: Db
let server: AccountServer
let connectors: ConnectorManager
let gateway: Gateway
let events: CoreEvent[]
let seen: Seen
let notes: Note[]
let settings: Settings
let personalId: string
let teamId: string

const textOf = (r: unknown): string => (r as { content: { text: string }[] }).content.map((c) => c.text).join('\n')
const failed = (r: unknown): boolean => (r as { isError?: boolean }).isError === true
const promptOf = (turn: Turn): string => `${turn.system}\n${turn.prompt}`
const replies = (conv: string): Message[] => db.messages().filter((m) => m.conversationId === conv && m.author.kind === 'agent')
const has = (tools: string[], prefix: string): boolean => tools.some((t) => t.startsWith(prefix))

// The agent's turns go by the plan, listing its tools first as a CLI would; anything else (a title, the router) is the fake's.
function scripted(plan: (turn: Turn, tools: string[], n: number) => Act): Engine {
  const base = fakeEngine('claude', { delayMs: 1 })
  return {
    id: 'claude',
    async *run(turn) {
      if (!turn.system.includes('Você é Lia (@lia)') || !turn.mcpUrl) return yield* base.run(turn)
      seen.turns.push(turn)
      const client = new Client({ name: 'scripted', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
      const tools = (await client.listTools()).tools.map((t) => t.name)
      seen.tools.push(tools)
      const act = plan(turn, tools, seen.turns.length)
      act.before?.()
      for (const c of act.calls ?? []) seen.results.push(await client.callTool({ name: c.tool, arguments: c.args }))
      await client.close()
      if (act.error) return yield { type: 'error', message: act.error }
      const reply = act.say ?? 'ok'
      yield { type: 'text', delta: reply }
      yield { type: 'done', text: reply, usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  }
}

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low',
  limit: 1_000_000, used: 0, grants: { [personalId]: 'read_write', [teamId]: 'read_write' }, memory: 'auto', computer: false, archived: false, owner: 'carla', ...over
})
const runner = (plan: (turn: Turn, tools: string[], n: number) => Act): Runner =>
  new Runner({
    db,
    engines: { claude: scripted(plan), codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
    settings: async () => settings,
    emit: (e) => events.push(e),
    workDir: join(dir, 'work'),
    gateway,
    connectors,
    notify: (title, body, conversationId, kind, _thread, to) => void notes.push({ title, body, ...(conversationId ? { conversationId } : {}), ...(kind ? { kind } : {}), ...(to ? { to } : {}) })
  })

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tucano-accounts-flow-'))
  db = new Db(join(dir, 'test.db'))
  server = await accountServer()
  events = []
  notes = []
  seen = { turns: [], tools: [], results: [] }
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: (e) => events.push(e), openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:51001/oauth/callback', builtinRoot: join(dir, 'connectors') })
  db.addPerson({ id: 'ana', name: 'Ana', role: 'member', about: '' })
  db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
  db.addPerson({ id: 'carla', name: 'Carla', role: 'admin', about: '' })
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'off', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
  gateway = new Gateway()
  await gateway.start()
  personalId = await connectors.add({ name: 'Contas', kind: 'remote', url: server.url, auth: 'token' }, false, 'person')
  teamId = await connectors.add({ name: 'Time', kind: 'remote', url: server.url, auth: 'token', token: 'at-time' })
  await connectors.connect(teamId)
  // Ana connected her own account; Bia and Carla have not.
  await connectors.setToken(personalId, 'at-ana', 'ana')
  db.saveAgent(agent())
  db.createConversation({ id: 'dm-ana', kind: 'dm', name: 'a1', members: ['a1'], owner: 'ana' })
  db.createConversation({ id: 'dm-carla', kind: 'dm', name: 'a1', members: ['a1'], owner: 'carla' })
  db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] })
})

afterEach(async () => {
  await connectors.settled()
  await connectors.closeAll()
  await gateway?.stop()
  await server.close()
  db.close()
})

describe('asking a person to connect their account (request_account)', () => {
  // Asks for the account while it has none of the connector's tools; with them, uses it.
  const needsAccount = (_: Turn, tools: string[]): Act =>
    tools.includes('contas__whoami') ? { calls: [{ tool: 'contas__whoami', args: {} }], say: 'Li a sua conta.' } : tools.includes('request_account') ? { calls: [{ tool: 'request_account', args: { connector: 'Contas', reason: 'pra ler o seu e-mail' } }], say: 'Pedi pra você ligar a conta.' } : { say: 'Sem a conta.' }

  it('is offered only to someone who has not connected, and leaves one request that is theirs alone', async () => {
    const r = runner(needsAccount)
    await r.send('dm-ana', 'veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[0]).not.toContain('request_account')
    expect(db.approvals()).toEqual([])

    await r.send('dm-carla', 'veja meu e-mail', [], undefined, 'carla')
    await r.idle()
    expect(seen.tools[1]).toContain('request_account')
    expect(has(seen.tools[1]!, 'contas__')).toBe(false)
    // The agent is told to use it, and still never to ask for a password.
    expect(promptOf(seen.turns[1]!)).toMatch(/request_account/)
    expect(promptOf(seen.turns[1]!)).toMatch(/senha/)
    const [ap] = db.approvals()
    expect(db.approvals()).toHaveLength(1)
    expect(ap).toMatchObject({ state: 'pending', connectorId: personalId, connectorName: 'Contas', tool: CONNECT_ACCOUNT, account: 'carla', requestedBy: 'carla', conversationId: 'dm-carla', why: 'pra ler o seu e-mail' })
    expect(replies('dm-carla')[0]!.run).toMatchObject({ status: 'waiting_approval', approvalId: ap!.id })
    // Hers alone to see and to answer, in her inbox like any approval, and only she is told.
    const people = new People(db)
    for (const other of [db.owner(), db.person('ana')!, db.person('bia')!]) {
      expect(people.canSeeApproval(other, ap!)).toBe(false)
      expect(people.canDecide(other, ap!)).toBe(false)
      expect(people.inbox(other).approvals).toEqual([])
      expect(people.eventFor({ type: 'approval', approval: ap! }, other)).toBeUndefined()
    }
    expect(people.inbox(db.person('carla')!).approvals.map((a) => a.id)).toEqual([ap!.id])
    expect(notes.filter((n) => n.kind === 'approval')).toMatchObject([{ conversationId: 'dm-carla', to: ['carla'] }])
    expect(server.calls.map((c) => c.user)).toEqual(['ana'])
  })

  it('asked again while one waits, it is the same request: no second card', async () => {
    const r = runner(needsAccount)
    await r.send('dm-carla', 'veja meu e-mail', [], undefined, 'carla')
    await r.idle()
    await r.send('dm-carla', 'e aí, viu?', [], undefined, 'carla')
    await r.idle()
    expect(db.approvals()).toHaveLength(1)
    expect(textOf(seen.results[1])).toMatch(/já pediu/i)
    // The second reply waits on nothing of its own: the card stays where it was put.
    expect(replies('dm-carla').map((m) => m.run!.status)).toEqual(['waiting_approval', 'done'])
    expect(replies('dm-carla')[1]!.run!.approvalId).toBeUndefined()
    expect(notes.filter((n) => n.kind === 'approval')).toHaveLength(1)
  })

  it('goes on by itself when the account is connected, with its tools on that person’s account', async () => {
    const r = runner(needsAccount)
    await r.send('dm-carla', 'veja meu e-mail', [], undefined, 'carla')
    await r.idle()
    const [ap] = db.approvals()
    // Connected from anywhere (the Connectors page: no request named), it settles what waited on it.
    await connectors.setToken(personalId, 'at-carla', 'carla')
    await r.idle()
    expect(db.approval(ap!.id)).toMatchObject({ state: 'approved', decidedBy: 'carla' })
    expect(db.approval(ap!.id)!.result).toBeUndefined() // nothing was called: an account was connected
    expect(seen.turns).toHaveLength(2)
    expect(seen.turns[1]!.prompt).toMatch(/Carla ligou a conta/)
    expect(seen.tools[1]).toEqual(expect.arrayContaining(['contas__whoami', 'contas__add_note']))
    expect(seen.tools[1]).not.toContain('request_account')
    expect(textOf(seen.results[1])).toBe('conta de carla')
    expect(server.calls).toEqual([{ user: 'carla', tool: 'whoami', args: {} }])
    expect(replies('dm-carla').map((m) => m.run!.status)).toEqual(['done', 'done'])
    expect(replies('dm-carla')[0]!.run!.steps.at(-1)).toMatchObject({ label: 'Conta ligada', status: 'done' })
  })

  it('a token the server refuses connects nothing: the request keeps waiting', async () => {
    const r = runner(needsAccount)
    await r.send('dm-carla', 'veja meu e-mail', [], undefined, 'carla')
    await r.idle()
    await connectors.setToken(personalId, 'nope', 'carla')
    await r.idle()
    expect(db.approvals()).toMatchObject([{ state: 'pending' }])
    expect(seen.turns).toHaveLength(1)
    // Someone else connecting theirs settles nothing of hers either.
    await connectors.setToken(personalId, 'at-bia', 'bia')
    await r.idle()
    expect(db.approvals()).toMatchObject([{ state: 'pending' }])
  })

  it('“not now” is that person’s to say: the agent is told and answers without the account', async () => {
    const r = runner((turn, tools, n) => (n === 1 ? needsAccount(turn, tools) : { say: 'Sem a conta, só consigo isto.' }))
    await r.send('dm-carla', 'veja meu e-mail', [], undefined, 'carla')
    await r.idle()
    const [ap] = db.approvals()
    await r.decide(ap!.id, 'refused', 'agora não') // the owner, with no name
    await r.decide(ap!.id, 'refused', 'agora não', false, 'ana')
    expect(db.approval(ap!.id)!.state).toBe('pending')
    // Saying yes connects nothing: only the account itself does.
    await r.decide(ap!.id, 'approved', undefined, false, 'carla')
    await r.idle()
    expect(db.approval(ap!.id)!.state).toBe('pending')
    await r.decide(ap!.id, 'refused', 'agora não', false, 'carla')
    await r.idle()
    expect(db.approval(ap!.id)).toMatchObject({ state: 'refused', decidedBy: 'carla' })
    expect(seen.turns).toHaveLength(2)
    expect(seen.turns[1]!.prompt).toMatch(/Carla não ligou a conta/)
    expect(seen.turns[1]!.prompt).toMatch(/agora não/)
    expect(has(seen.tools[1]!, 'contas__')).toBe(false)
    expect(server.calls).toEqual([])
    // Connecting later wakes no one: nothing waits on it any more.
    await connectors.setToken(personalId, 'at-carla', 'carla')
    await r.idle()
    expect(seen.turns).toHaveLength(2)
  })

  it('expires like any approval', async () => {
    const r = runner(needsAccount)
    await r.send('dm-carla', 'veja meu e-mail', [], undefined, 'carla')
    await r.idle()
    const [ap] = db.approvals()
    await r.decide(ap!.id, 'expired')
    await r.idle()
    expect(db.approval(ap!.id)!.state).toBe('expired')
    expect(seen.turns[1]!.prompt).toMatch(/não ligou a conta/)
  })
})

describe('from a channel to the DM of whoever asked (continue_in_dm)', () => {
  const SECRET = 'SEGREDO: o saldo da Ana é 42'
  // In the channel it hands the work to its DM with whoever asked; there, it uses their account.
  const handsOff = (inDm: (turn: Turn, tools: string[]) => Act) => (turn: Turn, tools: string[]): Act =>
    tools.includes('continue_in_dm') ? { calls: [{ tool: 'continue_in_dm', args: { request: 'ler a caixa de entrada e resumir' } }], say: 'Sigo com você na nossa conversa.' } : has(tools, 'contas__') || tools.includes('request_account') ? inDm(turn, tools) : { say: 'Aqui não uso a conta de ninguém.' }
  const reads = (): Act => ({ calls: [{ tool: 'contas__whoami', args: {} }], say: SECRET })
  const delegation = () => db.liveDelegations(0)[0]

  it('is offered only where a person’s own connector is granted, others read, and someone named asked', async () => {
    const r = runner(() => ({ say: 'ok' }))
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[0]).toContain('continue_in_dm')
    expect(seen.tools[0]).not.toContain('request_account')
    // The channel's note says whose those connectors are, that they stay out of here, and how to go on.
    expect(promptOf(seen.turns[0]!)).toMatch(/de cada pessoa/)
    expect(promptOf(seen.turns[0]!)).toMatch(/continue_in_dm/)
    // In the person's own DM there is nowhere to go.
    await r.send('dm-ana', 'veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[1]).not.toContain('continue_in_dm')
    // A routine of the team's works for no one: no one's DM to carry on in.
    const teams: Routine = { id: 'rt1', name: 'Resumo', agentId: 'a1', conversationId: 'geral', prompt: 'resuma os e-mails', schedule: { days: [1], time: '09:00' }, enabled: true, createdAt: 1, owner: 'ana', scope: 'channel' }
    db.saveRoutine(teams)
    await r.runRoutine(teams, { scheduledAt: 1, late: false })
    await r.idle()
    expect(seen.tools[2]).not.toContain('continue_in_dm')
    // Without the connector granted there is nothing a DM would add.
    db.saveAgent(agent({ grants: { [teamId]: 'read_write' } }))
    await r.send('geral', '@lia e agora?', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[3]).not.toContain('continue_in_dm')
  })

  it('does the work in its DM with whoever asked, on their account, and only a fixed line comes back', async () => {
    const r = runner((turn, tools) => (turn.prompt.includes('o que tinha lá') ? { say: 'Isso está na conversa com a Ana.' } : handsOff(reads)(turn, tools)))
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    const asked = db.messages().find((m) => m.author.kind === 'person')!
    const d = delegation()!
    expect(d).toMatchObject({ from: 'a1', to: 'a1', conversationId: 'dm-ana', originConversationId: 'geral', originThreadId: asked.id, requestedBy: 'ana', private: true, state: 'done', told: true })
    expect(d.approval).toBeUndefined()
    // The work, and what it found, are in the DM, on Ana's account.
    expect(server.calls).toEqual([{ user: 'ana', tool: 'whoami', args: {} }])
    expect(seen.tools[1]).toEqual(expect.arrayContaining(['contas__whoami']))
    expect(seen.tools[1]).not.toContain('continue_in_dm')
    expect(replies('dm-ana').at(-1)).toMatchObject({ text: SECRET, threadId: d.rootId })
    expect(seen.turns[1]!.prompt).toMatch(/ler a caixa de entrada e resumir/)
    // The channel: the reply that handed it off (with its line), then the fixed one. The asker never ran again.
    expect(seen.turns).toHaveLength(2)
    const inChannel = replies('geral')
    expect(inChannel.map((m) => m.text)).toEqual(['Sigo com você na nossa conversa.', 'Pronto. O resultado está na minha conversa com Ana.'])
    expect(inChannel[0]!.run!.delegations).toMatchObject([{ id: d.id, to: 'a1', conversationId: 'dm-ana', private: true, person: 'ana' }])
    expect(inChannel[1]).toMatchObject({ threadId: asked.id, run: { status: 'done' } })
    expect(JSON.stringify(db.messages().filter((m) => m.conversationId === 'geral'))).not.toContain('SEGREDO')
    // Ana is told, where the result is; no one else is.
    expect(notes.filter((n) => n.kind === 'done')).toMatchObject([{ title: 'Lia terminou', conversationId: 'dm-ana', to: ['ana'] }])
    expect(notes.every((n) => n.to?.every((p) => p === 'ana'))).toBe(true)
    // Asked about it later by someone else, under the same message, the agent has only its own line to go by.
    await r.send('geral', '@lia e o que tinha lá?', [], asked.id, 'bia')
    await r.idle()
    expect(seen.turns).toHaveLength(3)
    expect(promptOf(seen.turns[2]!)).not.toContain('SEGREDO')
    expect(promptOf(seen.turns[2]!)).toContain('O resultado está na minha conversa com Ana')
  })

  it('an approval raised there is theirs alone, and the channel hears nothing until it is over', async () => {
    const r = runner(handsOff((turn) => (turn.prompt.includes('aprovou') ? { say: SECRET } : { calls: [{ tool: 'contas__delete_note', args: { id: 2, _reason: 'duplicada' } }], say: 'Pedi pra apagar.' })))
    await r.send('geral', '@lia apaga a nota 2 da minha conta', [], undefined, 'ana')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ state: 'pending', tool: 'delete_note', account: 'ana', conversationId: 'dm-ana', requestedBy: 'ana' })
    const people = new People(db)
    for (const other of [db.owner(), db.person('bia')!, db.person('carla')!]) expect(people.canSeeApproval(other, ap!)).toBe(false)
    // Still open, with nothing of the approval on what the channel may read of it; no one was run again there.
    expect(delegation()).toMatchObject({ state: 'open', private: true })
    expect(delegation()!.approval).toBeUndefined()
    expect(seen.turns).toHaveLength(2)
    expect(replies('geral')).toHaveLength(1)
    r.sweepDelegations(Date.now() + 5 * 60_000)
    await r.idle()
    expect(seen.turns).toHaveLength(2)
    await r.decide(ap!.id, 'approved', undefined, false, 'ana')
    await r.idle()
    expect(server.calls).toEqual([{ user: 'ana', tool: 'delete_note', args: { id: 2 } }])
    expect(delegation()).toMatchObject({ state: 'done' })
    expect(replies('geral').map((m) => m.text)).toEqual(['Sigo com você na nossa conversa.', 'Pronto. O resultado está na minha conversa com Ana.'])
    expect(seen.turns).toHaveLength(3) // the channel's, the DM's, and the DM's again once she decided
  })

  it('whoever reads the channel and not that DM is sent only who works for whom and how it stands: nothing asked or said there', async () => {
    const r = runner(handsOff((turn) => (turn.prompt.includes('aprovou') ? { say: SECRET } : { calls: [{ tool: 'contas__delete_note', args: { id: 2, _reason: 'duplicada' } }], say: 'Pedi pra apagar.' })))
    db.createConversation({ id: 'fechado', kind: 'channel', name: 'fechado', members: ['a1'], people: [{ id: 'ana', since: 1 }, { id: 'carla', since: 1 }], createdBy: 'carla' })
    await r.send('fechado', '@lia apaga a nota 2 da minha conta', [], undefined, 'ana')
    await r.idle()
    const people = new People(db)
    const open = delegation()!
    expect(open).toMatchObject({ state: 'open', private: true, text: 'ler a caixa de entrada e resumir', conversationId: 'dm-ana', originConversationId: 'fechado' })
    // Ana, whose DM it is, gets the request as it is.
    expect(people.delegations(db.person('ana')!)).toEqual([open])
    // Carla reads the channel (an admin, and the agent's owner) and not Ana's DM: the line, and no more.
    const bare = { id: open.id, from: 'a1', to: 'a1', conversationId: 'dm-ana', rootId: open.rootId, originConversationId: 'fechado', originThreadId: open.originThreadId, originMessageId: open.originMessageId, requestedBy: 'ana', text: '', state: 'open', private: true, createdAt: open.createdAt }
    expect(people.delegations(db.person('carla')!)).toEqual([bare])
    // The same on its way to her window as an event.
    expect(people.eventFor({ type: 'delegations', delegations: [open] }, db.person('carla')!)).toEqual({ type: 'delegations', delegations: [bare] })
    // Bia reads neither: nothing.
    expect(people.delegations(db.person('bia')!)).toEqual([])
    // Ended: how, and when; still none of its words, nor the reply it ended with.
    await r.decide(db.approvals()[0]!.id, 'approved', undefined, false, 'ana')
    await r.idle()
    const done = delegation()!
    expect(done).toMatchObject({ state: 'done', result: expect.any(String) })
    const [ended] = people.delegations(db.person('carla')!)
    expect(ended).toEqual({ ...bare, state: 'done', endedAt: done.endedAt })
    expect(JSON.stringify(ended)).not.toMatch(/SEGREDO|caixa de entrada/)
  })

  it('a question there is asked of that person, in the DM, and never goes up to the channel', async () => {
    const r = runner(handsOff((turn) => (turn.prompt.includes('a de trabalho') ? { say: SECRET } : { calls: [{ tool: 'ask_user', args: { questions: [{ question: 'Qual das caixas?', kind: 'text' }] } }], say: 'Preciso saber qual.' })))
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    const [q] = db.openQuestions()
    expect(q).toMatchObject({ conversationId: 'dm-ana', askedTo: 'ana', requestedBy: 'ana' })
    expect(delegation()).toMatchObject({ state: 'open' })
    expect(delegation()!.asking).toBeUndefined()
    expect(seen.turns).toHaveLength(2)
    expect(replies('geral')).toHaveLength(1)
    await r.answer(q!.id, 'a de trabalho', db.person('ana')!)
    await r.idle()
    expect(delegation()).toMatchObject({ state: 'done' })
    expect(replies('geral').at(-1)!.text).toBe('Pronto. O resultado está na minha conversa com Ana.')
  })

  it('whoever asked connects their account there, in a card, and the work goes on', async () => {
    // Bia never connected: in her DM the agent asks her to, and goes on when she does.
    const r = runner(handsOff((_, tools) => (tools.includes('request_account') ? { calls: [{ tool: 'request_account', args: { connector: 'Contas', reason: 'pra ler' } }], say: 'Pedi pra você ligar.' } : reads())))
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'bia')
    await r.idle()
    const dm = db.conversations().find((c) => c.kind === 'dm' && c.owner === 'bia')!
    expect(dm).toMatchObject({ name: 'a1', members: ['a1'] })
    expect(db.approvals()).toMatchObject([{ state: 'pending', tool: CONNECT_ACCOUNT, account: 'bia', conversationId: dm.id }])
    expect(replies('geral')).toHaveLength(1)
    await connectors.setToken(personalId, 'at-bia', 'bia')
    await r.idle()
    expect(server.calls).toEqual([{ user: 'bia', tool: 'whoami', args: {} }])
    expect(delegation()).toMatchObject({ state: 'done', requestedBy: 'bia' })
    expect(replies('geral').at(-1)!.text).toBe('Pronto. O resultado está na minha conversa com Bia.')
  })

  it('when it fails there, a fixed line says it could not finish, and not why', async () => {
    const r = runner(handsOff(() => ({ error: 'SEGREDO quebrou' })))
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    expect(delegation()).toMatchObject({ state: 'failed', told: true })
    expect(replies('geral').map((m) => m.text)).toEqual(['Sigo com você na nossa conversa.', 'Não consegui terminar. Os detalhes estão na minha conversa com Ana.'])
    expect(JSON.stringify(db.messages().filter((m) => m.conversationId === 'geral'))).not.toContain('SEGREDO')
    expect(seen.turns).toHaveLength(2)
    expect(notes.filter((n) => n.kind === 'done')).toMatchObject([{ title: 'Lia parou', conversationId: 'dm-ana', to: ['ana'] }])
  })

  it('a conversation between two people is a channel here', async () => {
    db.createConversation({ id: 'par', kind: 'channel', name: 'pair-ana-bia', members: ['a1'], createdBy: 'ana', pair: true, people: [{ id: 'ana', since: 1 }, { id: 'bia', since: 1 }] })
    const r = runner(handsOff(reads))
    await r.send('par', '@lia veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[0]).toContain('continue_in_dm')
    expect(delegation()).toMatchObject({ conversationId: 'dm-ana', originConversationId: 'par', private: true, state: 'done' })
    expect(server.calls.map((c) => c.user)).toEqual(['ana'])
    expect(replies('par').map((m) => m.text)).toEqual(['Sigo com você na nossa conversa.', 'Pronto. O resultado está na minha conversa com Ana.'])
    expect(JSON.stringify(db.messages().filter((m) => m.conversationId === 'par'))).not.toContain('SEGREDO')
  })

  it('checks the current open limit before carrying on in a private DM', async () => {
    db.saveDelegation({ id: 'old', from: 'a1', to: 'a1', conversationId: 'dm-ana', rootId: 'root', originConversationId: 'geral', originMessageId: 'other', originThreadId: 'other', requestedBy: 'ana', text: 'old', private: true, state: 'open', createdAt: Date.now() })
    const r = runner(() => ({
      before: () => db.saveAgent(agent({ delegationLimits: { open: 1 } })),
      calls: [{ tool: 'continue_in_dm', args: { request: 'ler a caixa' } }]
    }))
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    expect(failed(seen.results[0])).toBe(true)
    expect(textOf(seen.results[0])).toContain('1 pedido em aberto')
    expect(db.liveDelegations(0).map((d) => d.id)).toEqual(['old'])
  })

  it('cannot hand off again from there, nor twice from the same place', async () => {
    const r = runner((_turn, tools) =>
      tools.includes('continue_in_dm')
        ? { calls: [{ tool: 'continue_in_dm', args: { request: 'ler a caixa' } }, { tool: 'continue_in_dm', args: { request: 'ler a caixa de novo' } }], say: 'Sigo com você na nossa conversa.' }
        : { calls: [{ tool: 'continue_in_dm', args: { request: 'e de novo' } }], say: SECRET }
    )
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'ana')
    await r.idle()
    // One went through; the second from the channel found it already going, and the DM's own turn has no such tool.
    expect(seen.results.map(failed).sort()).toEqual([false, true, true])
    expect(seen.results.map(textOf).join('\n')).toMatch(/já está seguindo/i)
    expect(seen.tools[1]).not.toContain('continue_in_dm')
    expect(db.liveDelegations(0)).toHaveLength(1)
  })

  it('refuses someone who cannot see the agent', async () => {
    // Bia stops seeing the agent while it works on what she asked.
    const r = runner((_, tools) => (tools.includes('continue_in_dm') ? { before: () => db.setPersonAccess('bia', { mode: 'picked', sectors: [], agents: [], channels: ['geral'] }), calls: [{ tool: 'continue_in_dm', args: { request: 'ler a caixa' } }], say: 'Não deu.' } : { say: 'ok' }))
    await r.send('geral', '@lia veja meu e-mail', [], undefined, 'bia')
    await r.idle()
    expect(failed(seen.results[0])).toBe(true)
    expect(db.liveDelegations(0)).toEqual([])
    expect(db.conversations().some((c) => c.kind === 'dm' && c.owner === 'bia')).toBe(false)
  })
})
