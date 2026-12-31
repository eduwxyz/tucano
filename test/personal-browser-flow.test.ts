// A reply with the browser, with several people: in someone's own DM it works in their profile, a click that
// waits is theirs alone to see and to allow (whatever the agent does on its own elsewhere), and what was asked
// in a channel and needs a site they sign in to goes on in the agent's DM with them (continue_in_dm). Through the
// real runner, gateway, browser and people, as test/personal-connections-flow.test.ts: only the model and the
// page are fake.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, BrowserElement, BrowserReply, Message, Routine, Settings } from '../src/shared/types'
import { Browser, type BrowserHost } from '../src/core/browser'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { People } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { Vault } from '../src/core/vault'

const ready = { installed: true, loggedIn: true }
type Act = { calls?: { tool: string; args: Record<string, unknown> }[]; say?: string }
type Note = { title: string; kind?: string; conversationId?: string; to?: string[] }
type Call = { lane: string; op: string; args?: Record<string, unknown> }

let dir: string
let db: Db
let gateway: Gateway
let events: CoreEvent[]
let notes: Note[]
let settings: Settings
let seen: { turns: Turn[]; tools: string[][]; described: Record<string, string>[]; results: unknown[] }
let calls: Call[]
let pages: Map<string, string>
let browser: Browser
let vault: Vault

const textOf = (r: unknown): string => (r as { content: { text?: string }[] }).content.map((c) => c.text ?? '').join('\n')
const promptOf = (turn: Turn): string => `${turn.system}\n${turn.prompt}`
const replies = (conv: string): Message[] => db.messages().filter((m) => m.conversationId === conv && m.author.kind === 'agent')
const clicks = (): Call[] => calls.filter((c) => c.op === 'click')
// Each browser step of a conversation's replies, with whose profile it says it ran in (undefined: the team's, or the only one).
const browserSteps = (conv: string, of: Db = db): [string | undefined, string | undefined][] =>
  of.messages().filter((m) => m.conversationId === conv && m.author.kind === 'agent').flatMap((m) => m.run?.steps ?? []).filter((s) => s.tool?.startsWith('browser_')).map((s) => [s.tool, s.account])
const el = (ref: number, role: string, label: string): BrowserElement => ({ ref, role, label, inView: true })
const ELEMENTS = [el(1, 'campo', 'Email'), el(2, 'campo', 'Senha'), el(3, 'botão', 'Entrar'), el(4, 'botão', 'Publicar')]

// One page per profile, as the hosts keep them.
const host: BrowserHost = async (lane, op, args) => {
  calls.push({ lane, op, ...(args ? { args } : {}) })
  if (op === 'open') pages.set(lane, String(args?.['url']))
  const here: BrowserReply = { url: pages.get(lane) ?? '', title: 'Página', frame: Buffer.from('jpeg').toString('base64'), w: 1280, h: 800, shown: false }
  return op === 'snapshot' ? { ...here, frame: undefined, elements: ELEMENTS } : here
}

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
      const listed = (await client.listTools()).tools
      const tools = listed.map((t) => t.name)
      seen.tools.push(tools)
      seen.described.push(Object.fromEntries(listed.map((t) => [t.name, t.description ?? ''])))
      const act = plan(turn, tools, seen.turns.length)
      for (const c of act.calls ?? []) seen.results.push(await client.callTool({ name: c.tool, arguments: c.args }))
      await client.close()
      const reply = act.say ?? 'ok'
      yield { type: 'text', delta: reply }
      yield { type: 'done', text: reply, usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  }
}

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low',
  limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, browser: true, archived: false, owner: 'carla', ...over
})
const runner = (plan: (turn: Turn, tools: string[], n: number) => Act): Runner =>
  new Runner({
    db,
    engines: { claude: scripted(plan), codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
    settings: async () => settings,
    emit: (e) => events.push(e),
    workDir: join(dir, 'work'),
    gateway,
    browser,
    vault,
    notify: (title, _body, conversationId, kind, _thread, to) => void notes.push({ title, ...(conversationId ? { conversationId } : {}), ...(kind ? { kind } : {}), ...(to ? { to } : {}) })
  })
// Opens a page and clicks what publishes: the click is the one that may wait.
const publishes = (turn: Turn): Act => (turn.prompt.includes('aprovou') || turn.prompt.includes('recusou') ? { say: 'Feito.' } : { calls: [{ tool: 'browser_open', args: { url: 'https://studio.example/video' } }, { tool: 'browser_click', args: { target: 'Publicar' } }], say: 'Pedi pra publicar.' })

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tucano-lanes-flow-'))
  db = new Db(join(dir, 'test.db'))
  events = []
  notes = []
  calls = []
  pages = new Map()
  seen = { turns: [], tools: [], described: [], results: [] }
  db.addPerson({ id: 'ana', name: 'Ana', role: 'member', about: '' })
  db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
  db.addPerson({ id: 'carla', name: 'Carla', role: 'admin', about: '' })
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'off', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
  gateway = new Gateway()
  await gateway.start()
  vault = new Vault({ db, secrets: new Secrets(db, plainCipher) })
  browser = new Browser({ host, db, dataDir: dir, emit: (e) => events.push(e), me: () => 'Edu', logins: vault, downloadWaitMs: 20 })
  db.saveAgent(agent())
  db.createConversation({ id: 'dm-ana', kind: 'dm', name: 'a1', members: ['a1'], owner: 'ana' })
  db.createConversation({ id: 'dm-bia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'bia' })
  db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] })
})

afterEach(async () => {
  await gateway?.stop()
  db.close()
})

describe('a click that waits, in someone’s own profile', () => {
  it('is theirs alone to see and to allow, and runs in that profile', async () => {
    const r = runner(publishes)
    await r.send('dm-ana', 'publica o vídeo', [], undefined, 'ana')
    await r.idle()
    // The reply worked in Ana's profile, and nowhere else.
    expect(new Set(calls.map((c) => c.lane))).toEqual(new Set(['a1~ana']))
    const [ap] = db.approvals()
    expect(db.approvals()).toHaveLength(1)
    expect(ap).toMatchObject({ state: 'pending', connectorId: 'navegador', tool: 'browser_click', account: 'ana', requestedBy: 'ana', conversationId: 'dm-ana', args: { url: 'https://studio.example/video', target: 'Publicar' } })
    expect(replies('dm-ana')[0]!.run).toMatchObject({ status: 'waiting_approval', approvalId: ap!.id, browser: true })
    expect(clicks()).toEqual([])
    // A step that ran says whose profile it ran in, for the chat's "seu perfil"; the click only asked, and says none.
    expect(browserSteps('dm-ana')).toEqual([['browser_open', 'ana']])
    const asking = replies('dm-ana')[0]!.run!.steps.find((s) => s.label === 'Pediu aprovação')
    expect(asking).toBeDefined()
    expect(asking!.account).toBeUndefined()
    // Not the agent's person (Carla, an admin), not the owner, not another member: only Ana, and only she is told.
    const people = new People(db)
    for (const other of [db.owner(), db.person('bia')!, db.person('carla')!]) {
      expect(people.canSeeApproval(other, ap!), other.name).toBe(false)
      expect(people.canDecide(other, ap!), other.name).toBe(false)
      expect(people.inbox(other).approvals, other.name).toEqual([])
      expect(people.eventFor({ type: 'approval', approval: ap! }, other), other.name).toBeUndefined()
    }
    expect(people.inbox(db.person('ana')!).approvals.map((a) => a.id)).toEqual([ap!.id])
    expect(notes.filter((n) => n.kind === 'approval')).toMatchObject([{ conversationId: 'dm-ana', to: ['ana'] }])
    // Someone else's yes does nothing.
    await r.decide(ap!.id, 'approved', undefined, false, 'carla')
    await r.decide(ap!.id, 'approved', undefined, false, db.ownerId())
    await r.idle()
    expect(db.approval(ap!.id)!.state).toBe('pending')
    expect(clicks()).toEqual([])
    // Hers clicks, in her profile, and "always" never sticks.
    await r.decide(ap!.id, 'approved', undefined, true, 'ana')
    await r.idle()
    expect(db.approval(ap!.id)).toMatchObject({ state: 'approved', decidedBy: 'ana', outcome: 'Executou.' })
    expect(clicks()).toEqual([{ lane: 'a1~ana', op: 'click', args: { ref: 4 } }])
    // The click the app made once she approved is a step of its own, in her profile too.
    expect(replies('dm-ana')[0]!.run!.steps.find((s) => s.label === 'Aprovado')).toMatchObject({ status: 'done', tool: 'browser_click', account: 'ana' })
    expect(db.agent('a1')!.autoApprove ?? []).toEqual([])
    expect(db.agent('a1')!.actionRules ?? {}).toEqual({})
    expect(seen.turns[1]!.prompt).toContain('Ana aprovou')
  })

  it('asks them whatever the agent does on its own; in the team’s profile the agent’s rule decides, as before', async () => {
    // Does risky clicks alone, even after reading a page (the guard for what comes from outside is off).
    db.saveAgent(agent({ actionRules: { browser: 'auto' }, outsideGuard: false }))
    const r = runner(publishes)
    // In a channel: the team's profile, and the rule lets the click through.
    await r.send('geral', '@lia publica o vídeo', [], undefined, 'ana')
    await r.idle()
    expect(db.approvals()).toEqual([])
    expect(clicks()).toEqual([{ lane: 'a1', op: 'click', args: { ref: 4 } }])
    expect(new Set(calls.map((c) => c.lane))).toEqual(new Set(['a1']))
    // In her DM: her profile, and it waits for her.
    calls.length = 0
    await r.send('dm-ana', 'publica o vídeo', [], undefined, 'ana')
    await r.idle()
    expect(db.approvals()).toMatchObject([{ state: 'pending', account: 'ana', connectorId: 'navegador' }])
    expect(clicks()).toEqual([])
    expect(new Set(calls.map((c) => c.lane))).toEqual(new Set(['a1~ana']))
  })

  it('“never” still means never, there too', async () => {
    db.saveAgent(agent({ actionRules: { browser: 'off' } }))
    const r = runner(publishes)
    await r.send('dm-ana', 'publica o vídeo', [], undefined, 'ana')
    await r.idle()
    expect(db.approvals()).toEqual([])
    expect(clicks()).toEqual([])
    expect(textOf(seen.results[1])).toMatch(/desligados pra você/)
  })

  it('a click that waits in the team’s profile goes to who looks after the agent, as before', async () => {
    const r = runner(publishes)
    await r.send('geral', '@lia publica o vídeo', [], undefined, 'ana')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ state: 'pending', connectorId: 'navegador', requestedBy: 'ana' })
    expect(ap!.account).toBeUndefined()
    const people = new People(db)
    expect(people.canDecide(db.person('carla')!, ap!)).toBe(true)
    await r.decide(ap!.id, 'approved', undefined, false, 'carla')
    await r.idle()
    expect(clicks()).toEqual([{ lane: 'a1', op: 'click', args: { ref: 4 } }])
    // In the team's profile no step carries anyone's name: not the calls, not the click that ran once approved.
    expect(browserSteps('geral')).toEqual([['browser_open', undefined], ['browser_click', undefined]])
  })
})

describe('the Cofre’s logins, by profile', () => {
  const asksLogin = (turn: Turn, tools: string[]): Act => (turn.prompt.includes('Cofre') ? { say: 'Certo.' } : tools.includes('request_key') ? { calls: [{ tool: 'request_key', args: { site: 'conta.luz.com.br', reason: 'pra baixar a fatura' } }], say: 'Pedi o login.' } : { say: 'Sem como pedir.' })
  const saveAnas = (): Promise<unknown> => vault.saveLogin({ id: 'ana', admin: false, team: true }, { site: 'https://conta.luz.com.br', username: 'ana@exemplo.com', password: 'senha-da-ana', mine: true, agents: ['a1'] })

  it('a person’s own login is listed for the agent in their DM, and not where the profile is the team’s', async () => {
    await saveAnas()
    const r = runner(() => ({ say: 'ok' }))
    await r.send('dm-ana', 'baixa a fatura', [], undefined, 'ana')
    await r.idle()
    expect(seen.turns[0]!.system).toContain('https://conta.luz.com.br')
    await r.send('geral', '@lia baixa a fatura', [], undefined, 'ana')
    await r.idle()
    expect(seen.turns[1]!.system).not.toContain('https://conta.luz.com.br')
  })

  it('in her DM the agent already has it; in a channel it may still ask, and her own login only counts in her DM', async () => {
    await saveAnas()
    const r = runner(asksLogin)
    await r.send('dm-ana', 'baixa a fatura', [], undefined, 'ana')
    await r.idle()
    expect(textOf(seen.results[0])).toMatch(/Você já tem o login de https:\/\/conta\.luz\.com\.br/)
    expect(db.approvals()).toEqual([])
    // In the channel the team's profile has no login for that site: the request is made.
    await r.send('geral', '@lia baixa a fatura', [], undefined, 'ana')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ state: 'pending', tool: 'request_key', args: { site: 'https://conta.luz.com.br' }, conversationId: 'geral' })
    // Answered with her own (it is already there): the agent hears it works in their direct conversation, not here.
    await r.decide(ap!.id, 'approved', undefined, false, 'ana')
    await r.idle()
    expect(db.approval(ap!.id)!.outcome).toBe('Salvo, mas só vale na conversa direta.')
    expect(seen.turns.at(-1)!.prompt).toMatch(/só vale na sua conversa direta com Ana/)
  })
})

describe('from a channel to the DM of whoever asked, for a site they sign in to (continue_in_dm)', () => {
  it('is offered with only a browser, says what for, and the prompt says which profile each place uses', async () => {
    const r = runner(() => ({ say: 'ok' }))
    await r.send('geral', '@lia veja meu extrato no banco', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[0]).toContain('continue_in_dm')
    expect(seen.described[0]!['continue_in_dm']).toContain('de um site onde Ana entra com a própria conta')
    expect(seen.described[0]!['continue_in_dm']).not.toContain('de cada pessoa')
    expect(promptOf(seen.turns[0]!)).toContain('Aqui o seu navegador é o perfil do time')
    expect(promptOf(seen.turns[0]!)).toContain('continue_in_dm')
    // In her own DM there is nowhere to go: the profile is already hers.
    await r.send('dm-ana', 'veja meu extrato no banco', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[1]).not.toContain('continue_in_dm')
    expect(promptOf(seen.turns[1]!)).toContain('Nesta conversa o seu navegador é o perfil de Ana')
    expect(promptOf(seen.turns[1]!)).not.toContain('perfil do time: só os logins do time')
    // A routine of the team's works for no one: no one's DM to carry on in.
    const teams: Routine = { id: 'rt1', name: 'Extrato', agentId: 'a1', conversationId: 'geral', prompt: 'veja o extrato', schedule: { days: [1], time: '09:00' }, enabled: true, createdAt: 1, owner: 'ana', scope: 'channel' }
    db.saveRoutine(teams)
    await r.runRoutine(teams, { scheduledAt: 1, late: false })
    await r.idle()
    expect(seen.tools[2]).not.toContain('continue_in_dm')
    // Without a browser there is nothing a DM would add.
    db.saveAgent(agent({ browser: false }))
    await r.send('geral', '@lia e agora?', [], undefined, 'ana')
    await r.idle()
    expect(seen.tools[3]).not.toContain('continue_in_dm')
  })

  it('carries the work on in their DM, in their profile, and nothing of it comes back', async () => {
    const r = runner((_turn, tools) => (tools.includes('continue_in_dm') ? { calls: [{ tool: 'continue_in_dm', args: { request: 'abrir o banco e ler o saldo' } }], say: 'Sigo com você na nossa conversa.' } : { calls: [{ tool: 'browser_open', args: { url: 'https://banco.example/saldo' } }], say: 'SEGREDO: o saldo é 42' }))
    await r.send('geral', '@lia veja meu saldo', [], undefined, 'ana')
    await r.idle()
    expect(calls.filter((c) => c.op === 'open')).toEqual([{ lane: 'a1~ana', op: 'open', args: { url: 'https://banco.example/saldo' } }])
    expect(new Set(calls.map((c) => c.lane))).toEqual(new Set(['a1~ana']))
    expect(replies('dm-ana').at(-1)!.text).toBe('SEGREDO: o saldo é 42')
    expect(JSON.stringify(db.messages().filter((m) => m.conversationId === 'geral'))).not.toContain('SEGREDO')
  })

  it('alone, the browser changes nothing: no such tool, no word of profiles, one profile', async () => {
    const solo = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-lanes-solo-')), 'test.db'))
    solo.saveAgent(agent({ owner: undefined }))
    solo.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] })
    solo.createConversation({ id: 'dm', kind: 'dm', name: 'a1', members: ['a1'] })
    const before = db
    db = solo
    browser = new Browser({ host, db, dataDir: dir, emit: (e) => events.push(e), me: () => 'Edu', downloadWaitMs: 20 })
    try {
      const r = runner(publishes)
      for (const conv of ['geral', 'dm']) {
        await r.send(conv, '@lia publica o vídeo')
        await r.idle()
      }
      expect(seen.tools.flat()).not.toContain('continue_in_dm')
      for (const turn of seen.turns) expect(promptOf(turn)).not.toMatch(/perfil do time|o seu navegador é o perfil/)
      expect(new Set(calls.map((c) => c.lane))).toEqual(new Set(['a1']))
      // A risky click asks as it always did, with no one's name on it.
      expect(solo.approvals().map((a) => [a.connectorId, a.account])).toEqual([['navegador', undefined], ['navegador', undefined]])
      // …and no step says whose profile: there is one.
      expect([...browserSteps('geral', solo), ...browserSteps('dm', solo)].map(([, account]) => account)).toEqual([undefined, undefined])
    } finally {
      solo.close()
      db = before
    }
  })
})

describe('handing a profile back', () => {
  // Asks in both places, so each has a question waiting.
  const asks = (turn: Turn): Act => (turn.prompt.includes('devolveu o controle') ? { say: 'Continuei.' } : { calls: [{ tool: 'ask_user', args: { questions: [{ question: 'Pode entrar no site pra mim?', kind: 'text' }] } }], say: 'Preciso que você entre.' })

  it('goes on with the question asked where that profile is used, and no other', async () => {
    const r = runner(asks)
    await r.send('dm-ana', 'veja meu extrato', [], undefined, 'ana')
    await r.idle()
    await r.send('geral', '@lia veja o painel', [], undefined, 'bia')
    await r.idle()
    expect(replies('dm-ana').map((m) => m.run!.status)).toEqual(['waiting_input'])
    expect(replies('geral').map((m) => m.run!.status)).toEqual(['waiting_input'])
    // Bia's own profile: nothing of hers was waiting.
    await r.handedBack('a1', 'bia')
    await r.idle()
    expect(seen.turns).toHaveLength(2)
    // Ana's: the one in her DM, in her name.
    await r.handedBack('a1', 'ana')
    await r.idle()
    expect(replies('dm-ana').map((m) => m.run!.status)).toEqual(['done', 'done'])
    expect(replies('geral').map((m) => m.run!.status)).toEqual(['waiting_input'])
    expect(seen.turns[2]!.prompt).toContain('Ana devolveu o controle do seu navegador')
    // The team's: the one in the channel.
    await r.handedBack('a1')
    await r.idle()
    expect(replies('geral').map((m) => m.run!.status)).toEqual(['done', 'done'])
    expect(seen.turns).toHaveLength(4)
  })
})
