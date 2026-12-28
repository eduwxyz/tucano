// Slack bots for agents: Socket Mode lifecycle (ACK, reconnect, permanent errors), token validation,
// deduplication of message + app_mention, bot anti-loop, mention gating, thread hydration, user
// allowlists, per-channel access rules, approvals and daily send limits — all offline with fakes.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_DMS, cleanUserIds, slackBotManifest, type SlackAccess, type SlackChannel } from '../src/shared/slack'
import { normalizeSlackEmoji, SlackRefusal, splitSlackText, type SlackApi, type SlackRawMessage } from '../src/core/slack/api'
import { Slack, type SlackInbound, type SocketLike } from '../src/core/slack'

class FakeSocket implements SocketLike {
  readyState = 1
  sent: Record<string, unknown>[] = []
  closed = false
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onerror: ((ev: unknown) => void) | null = null
  onclose: ((ev: unknown) => void) | null = null

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>)
  }

  close(): void {
    this.closed = true
    this.readyState = 3
  }

  open(): void {
    this.readyState = 1
    this.onopen?.({})
  }

  receive(frame: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }

  drop(): void {
    this.readyState = 3
    this.onclose?.({})
  }
}

function fakeSecrets() {
  const map = new Map<string, string>()
  return {
    map,
    async get(k: string) {
      return map.get(k)
    },
    async set(k: string, v: string | undefined) {
      if (v === undefined) map.delete(k)
      else map.set(k, v)
    },
    async getJson<T>(k: string) {
      const v = map.get(k)
      return v ? (JSON.parse(v) as T) : undefined
    },
    async setJson(k: string, v: unknown) {
      map.set(k, JSON.stringify(v))
    }
  }
}

interface FakeApiState {
  channels: SlackChannel[]
  users: Record<string, { id: string; name: string; isBot: boolean }>
  replies: Record<string, SlackRawMessage[]>
  history: Record<string, SlackRawMessage[]>
  posted: { channel: string; text: string; threadTs?: string; ts: string }[]
  reactions: { channel: string; ts: string; emoji: string }[]
  failReactions?: boolean
  openSocketError?: Error
  authError?: Error
}

function makeFakeApi(state: FakeApiState): SlackApi {
  let seq = 1
  return {
    async authTest(botToken) {
      if (state.authError) throw state.authError
      if (botToken.includes('user-token')) throw new SlackRefusal('must be bot token', 'not_bot_token', 200)
      return { teamId: 'T123', teamName: 'Acme', botUserId: 'U01BOT00000', botName: 'mokka', botId: 'B_MOKKA' }
    },
    async openSocket() {
      if (state.openSocketError) throw state.openSocketError
      return { url: `wss://slack.test/socket/${seq++}` }
    },
    async listChannels() {
      return state.channels
    },
    async channelInfo(_t, id) {
      return state.channels.find((c) => c.id === id)
    },
    async userInfo(_t, id) {
      return state.users[id]
    },
    async history(_t, channel, limit) {
      return (state.history[channel] ?? []).slice(-limit)
    },
    async replies(_t, channel, threadTs, limit) {
      return (state.replies[`${channel}:${threadTs}`] ?? []).slice(-limit)
    },
    async postMessage(_t, channel, text, threadTs) {
      const ts = `${Math.floor(Date.now() / 1000)}.000${seq++}`
      state.posted.push({ channel, text, ...(threadTs ? { threadTs } : {}), ts })
      return { ts }
    },
    async addReaction(_t, channel, ts, emoji) {
      if (state.failReactions) throw new SlackRefusal('missing_scope', 'missing_scope', 200)
      state.reactions.push({ channel, ts, emoji })
    },
    async removeReaction() {}
  }
}

const CH_TICKETS = 'C0C2XK6RX33'
const CH_GENERAL = 'C01GENERAL1'
const DM_JOAO = 'D0BCV53S362'

const nowTs = (offsetSec = 0): string => `${(Date.now() / 1000 + offsetSec).toFixed(6)}`

let dir: string
let sockets: FakeSocket[]
let apiState: FakeApiState
let secrets: ReturnType<typeof fakeSecrets>
let wakes: { agentId: string; inbound: SlackInbound }[]
let slack: Slack

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'slack-test-'))
  sockets = []
  wakes = []
  secrets = fakeSecrets()
  apiState = {
    channels: [
      { id: CH_TICKETS, name: 'ifp-authentication-exp-tickets-agent', kind: 'private' },
      { id: CH_GENERAL, name: 'general', kind: 'channel' },
      { id: DM_JOAO, name: 'joao.cervo', kind: 'dm' }
    ],
    users: {
      U01JOAO0001: { id: 'U01JOAO0001', name: 'Joao', isBot: false },
      U01ANA00002: { id: 'U01ANA00002', name: 'Ana', isBot: false },
      U01PEER0003: { id: 'U01PEER0003', name: 'OtherBot', isBot: true }
    },
    replies: {},
    history: {},
    posted: [],
    reactions: []
  }
  slack = new Slack({
    dir,
    secrets,
    api: makeFakeApi(apiState),
    socketFactory: (url) => {
      const s = new FakeSocket(url)
      sockets.push(s)
      return s
    },
    agents: () => [
      { id: 'mokka', name: 'Mokka' },
      { id: 'amora', name: 'Amora' }
    ],
    changed: () => {},
    wake: (agentId, inbound) => wakes.push({ agentId, inbound }),
    debounceMs: 10,
    maxWaitMs: 30
  })
})

afterEach(() => {
  slack.stop()
  rmSync(dir, { recursive: true, force: true })
})

async function addMokka(access: SlackAccess[] = [{ agentId: 'mokka', channel: CH_TICKETS, level: 'reply', send: 'auto', wake: 'called' }]): Promise<string> {
  const b = await slack.add({
    name: 'Mokka',
    description: 'Auth tickets bot',
    botToken: 'xoxb-test-bot-token',
    appToken: 'xapp-1-test-app-token'
  })
  await vi.waitFor(() => expect(sockets.length).toBeGreaterThanOrEqual(1))
  sockets.at(-1)!.open()
  sockets.at(-1)!.receive({ type: 'hello', num_connections: 1 })
  slack.setAccess(b.id, access)
  return b.id
}

describe('Slack tokens, manifest and helpers', () => {
  it('generates a Socket Mode manifest with bot scopes and events', () => {
    const m = slackBotManifest('Mokka') as { settings: { socket_mode_enabled: boolean }; features: { app_home: { messages_tab_enabled: boolean; messages_tab_read_only_enabled: boolean } } }
    expect(m.settings.socket_mode_enabled).toBe(true)
    expect(m.features.app_home.messages_tab_enabled).toBe(true)
    expect(m.features.app_home.messages_tab_read_only_enabled).toBe(false)
  })

  it('rejects wrong token prefixes, user tokens and duplicate xapp tokens', async () => {
    await expect(slack.add({ name: 'Bad', description: '', botToken: 'xoxp-user', appToken: 'xapp-1-abc' })).rejects.toThrow(/xoxb-/)
    await expect(slack.add({ name: 'Bad', description: '', botToken: 'xoxb-ok', appToken: 'xoxb-wrong' })).rejects.toThrow(/xapp-/)
    await expect(slack.add({ name: 'Bad', description: '', botToken: 'xoxb-user-token', appToken: 'xapp-1-abc' })).rejects.toThrow(/bot token/i)

    const id = await addMokka()
    expect(secrets.map.has(`slack:${id}:tokens`)).toBe(true)
    // State returned to UI never leaks tokens.
    expect(JSON.stringify(slack.state())).not.toContain('xoxb-')
    expect(JSON.stringify(slack.state())).not.toContain('xapp-')

    await expect(slack.add({ name: 'Dup', description: '', botToken: 'xoxb-other', appToken: 'xapp-1-test-app-token' })).rejects.toThrow(/App-Level Token/i)
  })

  it('splits long messages at line breaks and normalizes emoji', () => {
    const long = `${'a'.repeat(3000)}\n${'b'.repeat(2000)}`
    const chunks = splitSlackText(long, 3900)
    expect(chunks).toEqual(['a'.repeat(3000), 'b'.repeat(2000)])
    expect(normalizeSlackEmoji(':eyes:')).toBe('eyes')
    expect(normalizeSlackEmoji('👍')).toBe('thumbsup')
    expect(normalizeSlackEmoji('white_check_mark')).toBe('white_check_mark')
    expect(cleanUserIds('u01joao0001, U01ANA00002, invalid, U01JOAO0001')).toEqual(['U01JOAO0001', 'U01ANA00002'])
  })
})

describe('Socket Mode lifecycle', () => {
  it('ACKs every envelope immediately (including unknown types) and reconnects on disconnect frame', async () => {
    const id = await addMokka()
    const ws1 = sockets.at(-1)!
    expect(slack.state().bots[0]!.status).toBe('connected')

    // Unknown envelope type is still ACKed immediately so Slack never auto-disables subscriptions.
    ws1.receive({ type: 'interactive', envelope_id: 'env-unknown-1', payload: {} })
    expect(ws1.sent).toContainEqual({ envelope_id: 'env-unknown-1' })

    // Disconnect refresh_requested triggers a clean reconnect to a fresh socket.
    ws1.receive({ type: 'disconnect', reason: 'refresh_requested' })
    expect(ws1.closed).toBe(true)
    await vi.waitFor(() => expect(sockets.length).toBe(2))
    sockets[1]!.open()
    sockets[1]!.receive({ type: 'hello' })
    expect(slack.state().bots.find((b) => b.id === id)!.status).toBe('connected')
  })

  it('stops retrying when Slack reports link_disabled', async () => {
    const id = await addMokka()
    sockets.at(-1)!.receive({ type: 'disconnect', reason: 'link_disabled' })
    const b = slack.state().bots.find((x) => x.id === id)!
    expect(b.status).toBe('disconnected')
    expect(b.error).toMatch(/Socket Mode/i)
  })
})

describe('Inbound routing, deduplication, anti-loop and mention gating', () => {
  it('deduplicates message + app_mention pairs with the same ts and reacts with :eyes:', async () => {
    await addMokka()
    const ws = sockets.at(-1)!
    const ts = nowTs()
    ws.receive({
      type: 'events_api',
      envelope_id: 'e1',
      payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01JOAO0001', text: '<@U01BOT00000> analisa SWIPAEX-100 com <@U01ANA00002>', ts } }
    })
    ws.receive({
      type: 'events_api',
      envelope_id: 'e2',
      payload: { event: { type: 'app_mention', channel: CH_TICKETS, user: 'U01JOAO0001', text: '<@U01BOT00000> analisa SWIPAEX-100 com <@U01ANA00002>', ts } }
    })
    expect(ws.sent).toEqual([{ envelope_id: 'e1' }, { envelope_id: 'e2' }])

    await vi.waitFor(() => expect(wakes).toHaveLength(1))
    expect(wakes[0]!.agentId).toBe('mokka')
    expect(wakes[0]!.inbound.messages).toHaveLength(1)
    expect(wakes[0]!.inbound.messages[0]!.text).toBe('analisa SWIPAEX-100 com @Ana')
    expect(wakes[0]!.inbound.threadTs).toBe(ts)
    expect(apiState.reactions).toEqual([{ channel: CH_TICKETS, ts, emoji: 'eyes' }])
  })

  it('ignores bot self-messages, other bots, and housekeeping subtypes', async () => {
    await addMokka([{ agentId: 'mokka', channel: CH_TICKETS, level: 'reply', send: 'auto', wake: 'every' }])
    const ws = sockets.at(-1)!
    ws.receive({ type: 'events_api', envelope_id: 'b1', payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01BOT00000', text: 'echo', ts: nowTs(0.01) } } })
    ws.receive({ type: 'events_api', envelope_id: 'b2', payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01JOAO0001', bot_id: 'B_EXT', text: 'webhook', ts: nowTs(0.02) } } })
    ws.receive({ type: 'events_api', envelope_id: 'b3', payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01PEER0003', text: 'peer bot', ts: nowTs(0.03) } } })
    ws.receive({ type: 'events_api', envelope_id: 'b4', payload: { event: { type: 'message', subtype: 'channel_join', channel: CH_TICKETS, user: 'U01JOAO0001', text: 'joined', ts: nowTs(0.04) } } })
    await new Promise((r) => setTimeout(r, 60))
    expect(wakes).toHaveLength(0)
  })

  it('enforces mention gating in channels, thread follow-up with hydration, and free 1:1 DMs via ALL_DMS', async () => {
    const botId = await addMokka([
      { agentId: 'mokka', channel: CH_TICKETS, level: 'reply', send: 'auto', wake: 'called' },
      { agentId: 'mokka', channel: ALL_DMS, level: 'reply', send: 'auto' }
    ])
    const ws = sockets.at(-1)!

    // Unmentioned channel chatter does not wake.
    ws.receive({ type: 'events_api', envelope_id: 'c1', payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01JOAO0001', text: 'bom dia time', ts: nowTs(0.01) } } })
    await new Promise((r) => setTimeout(r, 50))
    expect(wakes).toHaveLength(0)

    // Unmentioned channel NEVER inherits ALL_DMS.
    ws.receive({ type: 'events_api', envelope_id: 'c2', payload: { event: { type: 'message', channel: CH_GENERAL, user: 'U01JOAO0001', text: '<@U01BOT00000> oi', ts: nowTs(0.02) } } })
    await new Promise((r) => setTimeout(r, 50))
    expect(wakes).toHaveLength(0)

    // 1:1 DM wakes without mention through ALL_DMS.
    ws.receive({ type: 'events_api', envelope_id: 'd1', payload: { event: { type: 'message', channel: DM_JOAO, channel_type: 'im', user: 'U01JOAO0001', text: 'checa fila', ts: nowTs(0.03) } } })
    await vi.waitFor(() => expect(wakes).toHaveLength(1))
    expect(wakes[0]!.inbound.channel.id).toBe(DM_JOAO)

    // Follow-up in a thread where the bot already posted wakes without needing a new @mention and hydrates history.
    const rootTs = nowTs(-60)
    apiState.replies[`${CH_TICKETS}:${rootTs}`] = [
      { ts: rootTs, threadTs: rootTs, userId: 'U01JOAO0001', text: '<@U01BOT00000> vê o ticket 123', at: Date.now() - 60_000 },
      { ts: nowTs(-30), threadTs: rootTs, userId: 'U01BOT00000', botId: 'B_MOKKA', text: 'Investigando…', at: Date.now() - 30_000 }
    ]
    ws.receive({ type: 'events_api', envelope_id: 't1', payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01JOAO0001', text: 'achou algo?', thread_ts: rootTs, ts: nowTs(0.05) } } })
    await vi.waitFor(() => expect(wakes).toHaveLength(2))
    expect(wakes[1]!.inbound.threadTs).toBe(rootTs)
    expect(wakes[1]!.inbound.recent?.some((m) => m.text.includes('Investigando'))).toBe(true)

    // User allowlist restricts who can wake the bot.
    slack.update(botId, { settings: { allowedUsers: ['U01JOAO0001'] } })
    ws.receive({ type: 'events_api', envelope_id: 'a1', payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01ANA00002', text: '<@U01BOT00000> oi', ts: nowTs(0.06) } } })
    await new Promise((r) => setTimeout(r, 50))
    expect(wakes).toHaveLength(2)

    // Allowed user still wakes.
    ws.receive({ type: 'events_api', envelope_id: 'a2', payload: { event: { type: 'message', channel: CH_TICKETS, user: 'U01JOAO0001', text: '<@U01BOT00000> oi de novo', ts: nowTs(0.07) } } })
    await vi.waitFor(() => expect(wakes).toHaveLength(3))
  })
})

describe('Agent tools, access enforcement, approvals and limits', () => {
  it('enforces per-channel access, one answerer per channel, approval flow and daily limits', async () => {
    const botId = await addMokka([
      { agentId: 'mokka', channel: CH_TICKETS, level: 'reply', send: 'ask', wake: 'called' },
      { agentId: 'amora', channel: CH_TICKETS, level: 'read', send: 'ask' }
    ])

    // Two agents cannot both reply to the same channel.
    expect(() =>
      slack.setAccess(botId, [
        { agentId: 'mokka', channel: CH_TICKETS, level: 'reply', send: 'ask', wake: 'called' },
        { agentId: 'amora', channel: CH_TICKETS, level: 'reply', send: 'ask', wake: 'called' }
      ])
    ).toThrow(/Mokka/)

    // Amora (read-only) cannot send, and neither can send to ungranted CH_GENERAL.
    const readOnlyRes = await slack.call({ id: 'amora', name: 'Amora' }, 'slack_send', { bot: botId, channel: CH_TICKETS, text: 'hello' })
    expect(readOnlyRes.isError).toBe(true)
    const noAccessRes = await slack.call({ id: 'mokka', name: 'Mokka' }, 'slack_send', { bot: botId, channel: CH_GENERAL, text: 'hello' })
    expect(noAccessRes.isError).toBe(true)

    // Mokka (send: 'ask') gets an approval payload; approving sends the exact text in the thread.
    const askRes = await slack.call({ id: 'mokka', name: 'Mokka' }, 'slack_send', {
      bot: botId,
      channel: CH_TICKETS,
      text: 'Veredito pronto',
      thread_ts: '1791568995.474509'
    })
    expect(askRes.approval).toBeDefined()
    expect(apiState.posted).toHaveLength(0)

    const done = await slack.approved('mokka', askRes.approval!.args, 'slack_send')
    expect(done.ok).toBe(true)
    expect(apiState.posted).toEqual([
      expect.objectContaining({ channel: CH_TICKETS, text: 'Veredito pronto', threadTs: '1791568995.474509' })
    ])

    // "Always" switches the row to auto, and daily limit blocks further sends once reached.
    slack.always('mokka', askRes.approval!.args)
    slack.update(botId, { settings: { dailyLimit: 1 } })
    const limited = await slack.call({ id: 'mokka', name: 'Mokka' }, 'slack_send', { bot: botId, channel: CH_TICKETS, text: 'second' })
    expect(limited.isError).toBe(true)
    expect(limited.text).toMatch(/limit/i)

    // Token rotation reconnects and removing the bot erases secrets and closes the socket.
    await slack.replaceTokens(botId, { appToken: 'xapp-1-rotated-token' })
    await vi.waitFor(() => expect(sockets.length).toBe(2))
    slack.agentGone('mokka')
    expect(slack.has('mokka')).toBe(false)
    await slack.remove(botId)
    expect(slack.state().bots).toHaveLength(0)
    expect(secrets.map.has(`slack:${botId}:tokens`)).toBe(false)
  })
})
