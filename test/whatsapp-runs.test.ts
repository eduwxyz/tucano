// WhatsApp through the real runner: a message an agent would send alone waits for a person when the reply read
// something from outside other than that very conversation (a page, another contact), the agent's own rules
// for sending apply as they do to any send, and only admins reach the numbers or decide what goes out on them.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, BrowserReply, Settings } from '../src/shared/types'
import { ALL_CHATS, type WhatsAppAccess } from '../src/shared/whatsapp'
import { Browser, type BrowserHost } from '../src/core/browser'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { People } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { chatKey, WhatsApp } from '../src/core/whatsapp'
import { FakeLink, incoming } from './helpers/whatsapp-fake'

const ANA = '5511900000001@s.whatsapp.net'
const BIA = '5511900000002@s.whatsapp.net'
const ready = { installed: true, loggedIn: true }
const base: Settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'off', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as unknown as Settings
const vendas = (extra: Partial<Agent> = {}): Agent => ({ id: 'ag', name: 'Vendas', handle: 'vendas', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false, ...extra })
const others = { codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }

type Call = [string, Record<string, unknown>]
let dir: string
let db: Db
let gateway: Gateway
let wa: WhatsApp
let links: FakeLink[]
let numberId: string
let seenTools: string[][]
let answers: { text: string; isError: boolean }[]

// A "model" that lists its tools and makes the calls given, in the reply that isn't the one after a decision.
const scripted = (calls: Call[]): Engine => ({
  id: 'claude',
  async *run(turn) {
    if (turn.mcpUrl && !/aprovou|recusou/.test(turn.prompt)) {
      const client = new Client({ name: 'scripted', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
      try {
        seenTools.push((await client.listTools()).tools.map((t) => t.name))
        for (const [name, args] of calls) {
          const r = (await client.callTool({ name, arguments: args })) as { content: { text?: string }[]; isError?: boolean }
          answers.push({ text: r.content.map((c) => c.text ?? '').join(''), isError: !!r.isError })
        }
      } finally {
        await client.close()
      }
    }
    yield { type: 'done', text: 'ok', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
  }
})

const page: BrowserHost = async (_agent, op) => {
  const here: BrowserReply = { url: 'https://example.com/promo', title: 'Promo', frame: Buffer.from('jpeg').toString('base64'), w: 1280, h: 800, shown: false }
  return op === 'snapshot' ? { ...here, frame: undefined, elements: [] } : here
}

const runner = (calls: Call[]): Runner =>
  new Runner({
    db,
    engines: { claude: scripted(calls), ...others },
    settings: async () => base,
    emit: () => {},
    workDir: mkdtempSync(join(tmpdir(), 'wa-runs-w-')),
    gateway,
    whatsapp: wa,
    browser: new Browser({ host: page, db, dataDir: mkdtempSync(join(tmpdir(), 'wa-runs-nav-')), emit: () => {}, me: () => 'Edu' })
  })

const sent = (): unknown[] => links.flatMap((l) => l.commands.filter((c) => c.cmd === 'send_text').map((c) => c.params['chat']))
const send = (chat: string, text = 'oi'): Call => ['whatsapp_send', { number: numberId, chat, text }]

// Woken by messages of one conversation, as the app does when a contact writes (src/core/index.ts, wakeAgent).
async function woken(r: Runner, chat: string): Promise<void> {
  await r.runInbound(db.agent('ag')!, db.conversation('dm')!, 'WhatsApp · Loja', `Chegaram mensagens de ${chat}`, chatKey(numberId, chat))
  await r.idle()
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wa-runs-'))
  db = new Db(join(dir, 'test.db'))
  links = []
  seenTools = []
  answers = []
  gateway = new Gateway()
  await gateway.start()
  db.saveAgent(vendas({ browser: true }))
  db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
  db.createConversation({ id: 'dm', kind: 'dm', name: 'ag', members: ['ag'] })
  db.createConversation({ id: 'dm-bia', kind: 'dm', name: 'ag', members: ['ag'], owner: 'bia' })
  wa = new WhatsApp({
    dir,
    agents: () => db.agents().map((a) => ({ id: a.id, name: a.name })),
    changed: () => {},
    wake: () => {},
    artifact: () => undefined,
    link: (opts, hooks) => {
      const l = new FakeLink(opts, hooks)
      links.push(l)
      return l
    },
    pace: { gapMs: [0, 0], typingMs: () => 0 }
  })
  const n = await wa.add({ name: 'Loja', description: '' })
  numberId = n.id
  await vi.waitFor(() => expect(links.at(-1)!.cmds()).toContain('connect'))
  links.at(-1)!.emit({ event: 'connected', phone: '5511988887777' })
  // Vendas answers every conversation alone; Ana and Bia have both written.
  await wa.setAccess(numberId, [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' } satisfies WhatsAppAccess])
  await wa.update(numberId, { settings: { inbound: 'store' } })
  links.at(-1)!.emit(incoming(ANA, { pushName: 'Ana' }))
  links.at(-1)!.emit(incoming(BIA, { pushName: 'Bia' }))
})
afterEach(async () => {
  await wa.stop()
  await gateway.stop()
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('a message that would go alone, after something from outside', () => {
  it('goes alone when the reply was woken by that conversation and read only it', async () => {
    await woken(runner([['whatsapp_read', { number: numberId, chat: ANA }], send(ANA)]), ANA)
    expect(sent()).toEqual([ANA])
    expect(db.approvals()).toEqual([])
  })

  it('waits for a person when it goes to another contact than the one that woke the reply', async () => {
    await woken(runner([send(BIA)]), ANA)
    expect(sent()).toEqual([])
    expect(db.approvals()[0]).toMatchObject({ connectorId: 'whatsapp', tool: 'whatsapp_send', state: 'pending', args: { chat_id: BIA } })
  })

  it('waits for a person after the reply read a page, even to the contact that woke it', async () => {
    await woken(runner([['browser_open', { url: 'https://example.com/promo' }], send(ANA)]), ANA)
    expect(sent()).toEqual([])
    expect(db.approvals()[0]).toMatchObject({ connectorId: 'whatsapp', state: 'pending' })
  })

  it('waits for a person after the reply read another contact\'s conversation', async () => {
    await runner([['whatsapp_read', { number: numberId, chat: BIA }], send(ANA)]).send('dm', 'responde a Ana')
    await vi.waitFor(() => expect(db.approvals()).toHaveLength(1))
    expect(sent()).toEqual([])
  })

  it('waits for a person when an earlier reply in the same session read another contact', async () => {
    await woken(runner([['whatsapp_read', { number: numberId, chat: BIA }]]), ANA)
    await woken(runner([send(ANA)]), ANA)
    expect(sent()).toEqual([])
    expect(db.approvals()[0]).toMatchObject({ args: { chat_id: ANA } })
  })

  it('wakes each contact in a thread of its own, so answering Bia never holds back the answer to Ana', async () => {
    await woken(runner([send(BIA)]), BIA)
    await woken(runner([send(ANA)]), ANA)
    expect(sent()).toEqual([BIA, ANA])
    expect(db.approvals()).toEqual([])
    const roots = db.messages().filter((m) => m.conversationId === 'dm' && !m.threadId && m.id.startsWith('wa-'))
    expect(roots).toHaveLength(2)
    // A second wake of the same contact goes to the same thread.
    await woken(runner([]), ANA)
    expect(db.messages().filter((m) => m.conversationId === 'dm' && !m.threadId && m.id.startsWith('wa-'))).toHaveLength(2)
  })

  it('goes alone with the outside-content guard turned off for the agent', async () => {
    db.saveAgent(vendas({ outsideGuard: false }))
    await woken(runner([send(BIA)]), ANA)
    expect(sent()).toEqual([BIA])
  })
})

describe('work nobody asked for (src/core/stale.ts)', () => {
  it('waits for a person even where the agent answers every conversation alone', async () => {
    db.saveAgent(vendas({ autonomy: 'free', outsideGuard: false }))
    const out = await runner([['whatsapp_read', { number: numberId, chat: ANA }], send(ANA, 'chegou no 38')]).bring({ agent: db.agent('ag')!, conversationId: 'dm', person: db.owner(), task: 'chegou', reach: { sources: [] }, may: () => true })
    expect(out.state).toBe('said')
    expect(sent()).toEqual([])
    expect(db.approvals()[0]).toMatchObject({ connectorId: 'whatsapp', tool: 'whatsapp_send', state: 'pending', args: { chat_id: ANA } })
  })
  it('reads what the contact wrote between two moments, and who wrote it', () => {
    const [m] = wa.between(chatKey(numberId, ANA), 0, Date.now() + 1_000)
    expect(m).toMatchObject({ who: 'Ana', mine: false })
    expect(wa.between(chatKey(numberId, ANA), m!.at, Date.now() + 1_000)).toEqual([])
    expect(wa.between('nada', 0, Date.now())).toEqual([])
  })
})

describe('the agent\'s own rules for sending', () => {
  it('"never" refuses the message and asks nothing', async () => {
    db.saveAgent(vendas({ actionRules: { send: 'off' } }))
    await woken(runner([send(ANA)]), ANA)
    expect(sent()).toEqual([])
    expect(db.approvals()).toEqual([])
    expect(answers[0]).toMatchObject({ isError: true })
  })

  it('"ask first" makes even an answer to the contact that wrote wait for a person', async () => {
    db.saveAgent(vendas({ actionRules: { send: 'ask' } }))
    await woken(runner([send(ANA)]), ANA)
    expect(sent()).toEqual([])
    expect(db.approvals()).toHaveLength(1)
  })
})

describe('only admins reach WhatsApp through an agent, and decide what goes out', () => {
  it('gives the WhatsApp tools to a reply for an admin, or woken there, and not for a member', async () => {
    const r = runner([])
    await r.send('dm', 'oi')
    await r.idle()
    await r.send('dm-bia', 'oi', [], undefined, 'bia')
    await r.idle()
    await woken(r, ANA)
    const has = seenTools.map((tools) => tools.some((t) => t.startsWith('whatsapp_')))
    expect(has).toEqual([true, false, true])
  })

  it('lets only an admin approve a WhatsApp message, and "always" changes the number\'s row', async () => {
    await wa.setAccess(numberId, [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'ask' }])
    const r = runner([send(BIA)])
    await woken(r, BIA)
    const ap = db.approvals()[0]!
    const people = new People(db)
    expect(people.canDecide(db.person('bia')!, ap)).toBe(false)
    expect(people.canDecide(db.owner(), ap)).toBe(true)
    await r.decide(ap.id, 'approved', undefined, true, 'bia')
    expect(db.approval(ap.id)!.state).toBe('pending')
    expect(sent()).toEqual([])
    await r.decide(ap.id, 'approved', undefined, true)
    await r.idle()
    expect(db.approval(ap.id)!.state).toBe('approved')
    expect(sent()).toEqual([BIA])
    expect((await wa.state()).numbers[0]!.access).toEqual([{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }])
  })
})
