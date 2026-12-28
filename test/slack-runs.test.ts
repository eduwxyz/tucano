// Slack bots through the real Runner + MCP Gateway: tools only appear to agents with access,
// outsideGuard holds sends when outside content from another source/channel was read, approvals run
// the exact stored call, "always" switches that channel to auto, and only admins decide Slack bot sends.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, BrowserReply, Settings } from '../src/shared/types'
import { type SlackAccess } from '../src/shared/slack'
import { Browser, type BrowserHost } from '../src/core/browser'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { People } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { Slack, SLACK_BOT, slackChatKey, type SlackApi, type SocketLike } from '../src/core/slack'

const CH_TICKETS = 'C0TICKETS01'
const CH_OTHER = 'C0OTHERCH02'
const ready = { installed: true, loggedIn: true }
const base: Settings = { workspaceName: 'Joao', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'off', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'en' } as unknown as Settings
const mokka = (extra: Partial<Agent> = {}): Agent => ({ id: 'mokka', name: 'Mokka', handle: 'mokka', role: '', color: 'violet', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false, ...extra })
const idleAgent = (): Agent => ({ id: 'other', name: 'Other', handle: 'other', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false })
const others = { codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }

type Call = [string, Record<string, unknown>]
let dir: string
let db: Db
let gateway: Gateway
let slack: Slack
let botId: string
let posted: { channel: string; text: string; threadTs?: string }[]
let seenTools: string[][]

const scripted = (calls: Call[]): Engine => ({
  id: 'claude',
  async *run(turn) {
    if (turn.mcpUrl && !/approved|refused/i.test(turn.prompt)) {
      const client = new Client({ name: 'scripted', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
      try {
        seenTools.push((await client.listTools()).tools.map((t) => t.name))
        for (const [name, args] of calls) {
          await client.callTool({ name, arguments: args })
        }
      } finally {
        await client.close()
      }
    }
    yield { type: 'done', text: 'ok', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
  }
})

const page: BrowserHost = async (_agent, op) => {
  const here: BrowserReply = { url: 'https://example.com/status', title: 'Status', frame: Buffer.from('jpeg').toString('base64'), w: 1280, h: 800, shown: false }
  return op === 'snapshot' ? { ...here, frame: undefined, elements: [] } : here
}

const makeRunner = (calls: Call[]): Runner =>
  new Runner({
    db,
    engines: { claude: scripted(calls), ...others },
    settings: async () => base,
    emit: () => {},
    workDir: mkdtempSync(join(tmpdir(), 'sl-runs-w-')),
    gateway,
    slack,
    browser: new Browser({ host: page, db, dataDir: mkdtempSync(join(tmpdir(), 'sl-runs-nav-')), emit: () => {}, me: () => 'Joao' })
  })

async function wakeIn(r: Runner, channel: string, threadTs?: string): Promise<void> {
  const chat = slackChatKey(botId, channel)
  await r.runInbound(db.agent('mokka')!, db.conversation('dm')!, `Slack · Mokka · #${channel}`, `Messages arrived in ${channel}`, chat, `Slack · Mokka · #${channel}`, {
    kind: 'slack',
    threadKey: threadTs ? `${chat}:${threadTs}` : chat
  })
  await r.idle()
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sl-runs-'))
  db = new Db(join(dir, 'test.db'))
  posted = []
  seenTools = []
  gateway = new Gateway()
  await gateway.start()
  db.saveAgent(mokka({ browser: true }))
  db.saveAgent(idleAgent())
  db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
  db.createConversation({ id: 'dm', kind: 'dm', name: 'mokka', members: ['mokka'] })
  db.createConversation({ id: 'dm-other', kind: 'dm', name: 'other', members: ['other'] })

  const secretMap = new Map<string, string>()
  const sockets: SocketLike[] = []
  const api: SlackApi = {
    async authTest() {
      return { teamId: 'T1', teamName: 'Acme', botUserId: 'U_BOT', botName: 'mokka', botId: 'B1' }
    },
    async openSocket() {
      return { url: 'wss://slack.test/live' }
    },
    async listChannels() {
      return [
        { id: CH_TICKETS, name: 'tickets', kind: 'private' },
        { id: CH_OTHER, name: 'other', kind: 'channel' }
      ]
    },
    async channelInfo(_t, id) {
      return { id, name: id === CH_TICKETS ? 'tickets' : 'other', kind: id === CH_TICKETS ? 'private' : 'channel' }
    },
    async userInfo(_t, id) {
      return { id, name: 'Joao', isBot: false }
    },
    async history(_t, channel) {
      return [{ ts: '1700000001.000100', userId: 'U1', text: `history in ${channel}`, at: Date.now() - 1000 }]
    },
    async replies() {
      return []
    },
    async postMessage(_t, channel, text, threadTs) {
      posted.push({ channel, text, ...(threadTs ? { threadTs } : {}) })
      return { ts: '1700000002.000200' }
    },
    async addReaction() {},
    async removeReaction() {}
  }

  slack = new Slack({
    dir,
    secrets: {
      get: async (k) => secretMap.get(k),
      set: async (k, v) => (v === undefined ? void secretMap.delete(k) : void secretMap.set(k, v)),
      getJson: async <T>(k: string) => {
        const v = secretMap.get(k)
        return v ? (JSON.parse(v) as T) : undefined
      },
      setJson: async (k, v) => void secretMap.set(k, JSON.stringify(v))
    },
    api,
    socketFactory: () => {
      const s: SocketLike = { readyState: 1, send: () => {}, close: () => {}, onopen: null, onmessage: null, onerror: null, onclose: null }
      sockets.push(s)
      return s
    },
    agents: () => db.agents().map((a) => ({ id: a.id, name: a.name })),
    changed: () => {},
    wake: () => {}
  })

  const added = await slack.add({ name: 'Mokka', description: '', botToken: 'xoxb-1', appToken: 'xapp-1' })
  botId = added.id
  await vi.waitFor(() => expect(sockets).toHaveLength(1))
  sockets[0]!.onmessage?.({ data: JSON.stringify({ type: 'hello' }) })
  slack.setAccess(botId, [
    { agentId: 'mokka', channel: CH_TICKETS, level: 'reply', send: 'auto', wake: 'called' } satisfies SlackAccess,
    { agentId: 'mokka', channel: CH_OTHER, level: 'reply', send: 'auto', wake: 'called' } satisfies SlackAccess
  ])
})

afterEach(async () => {
  slack.stop()
  await gateway.stop()
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('Slack bots through Runner and outsideGuard', () => {
  it('exposes slack_* tools only to agents granted access', async () => {
    const r = makeRunner([])
    await r.send('dm-other', 'hi')
    await r.idle()
    expect(seenTools[0]!.some((t) => t.startsWith('slack_'))).toBe(false)

    await r.send('dm', 'hi')
    await r.idle()
    expect(seenTools[1]).toContain('slack_send')
    expect(seenTools[1]).toContain('slack_read')
  })

  it('sends automatically in the waking channel, but holds under outsideGuard if another channel or web page was read', async () => {
    await wakeIn(makeRunner([['slack_read', { bot: botId, channel: CH_TICKETS }], ['slack_send', { bot: botId, channel: CH_TICKETS, text: 'same channel ok', thread_ts: '1700000001.000100' }]]), CH_TICKETS, '1700000001.000100')
    expect(posted).toEqual([{ channel: CH_TICKETS, text: 'same channel ok', threadTs: '1700000001.000100' }])
    expect(db.approvals()).toHaveLength(0)

    // Reading another Slack channel holds a send to CH_TICKETS behind approval.
    await wakeIn(makeRunner([['slack_read', { bot: botId, channel: CH_OTHER }], ['slack_send', { bot: botId, channel: CH_TICKETS, text: 'cross channel' }]]), CH_TICKETS, '1700000009.000100')
    expect(posted).toHaveLength(1)
    expect(db.approvals()[0]).toMatchObject({ connectorId: SLACK_BOT, tool: 'slack_send', state: 'pending', args: { channel_id: CH_TICKETS } })

    // Opening a web page also holds the send behind approval.
    await wakeIn(makeRunner([['browser_open', { url: 'https://example.com/status' }], ['slack_send', { bot: botId, channel: CH_TICKETS, text: 'after web' }]]), CH_TICKETS, '1700000010.000100')
    expect(db.approvals()).toHaveLength(2)
  })

  it('executes approved Slack sends and restricts approval decisions to admins', async () => {
    slack.setAccess(botId, [{ agentId: 'mokka', channel: CH_TICKETS, level: 'reply', send: 'ask', wake: 'called' }])
    const r = makeRunner([['slack_send', { bot: botId, channel: CH_TICKETS, text: 'approved report', thread_ts: '1700000001.000100' }]])
    await r.send('dm', 'send the report')
    await r.idle()

    const ap = db.approvals()[0]!
    expect(ap.connectorId).toBe(SLACK_BOT)
    expect(posted).toHaveLength(0)

    const people = new People(db)
    expect(people.canDecide(db.person('bia')!, ap)).toBe(false)
    expect(people.canDecide(db.owner(), ap)).toBe(true)

    await r.decide(ap.id, 'approved', undefined, true)
    await r.idle()
    expect(posted).toEqual([{ channel: CH_TICKETS, text: 'approved report', threadTs: '1700000001.000100' }])
    // "Always" flipped the channel row to auto.
    expect(slack.state().bots[0]!.access[0]!.send).toBe('auto')
  })
})
