// What an agent sees of Slack bots: its tools, argument parsing, matching a bot or channel by name
// or ID, formatting message lines and turning a refusal into what the agent should do next.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { SLACK_MAX_TEXT, type SlackMessage, type SlackSendRefusal } from '../../shared/slack'
import type { ToolDef } from '../gateway'

export const SLACK_BOT = 'slack-bot' // the "connectorId" of Slack bot send/react approvals
export const SLACK_TOOL_NAMES: ReadonlySet<string> = new Set(['slack_channels', 'slack_read', 'slack_send', 'slack_react'])

export const SLACK_READ_DEFAULT = 30
export const SLACK_READ_MAX = 100

const botProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.slack.tools.botParam') })
const channelProp = (): { type: string; description: string } => ({ type: 'string', description: L('core.slack.tools.channelParam') })

export function slackTools(): ToolDef[] {
  return [
    {
      name: 'slack_channels',
      get description() {
        return L('core.slack.tools.channelsDesc')
      },
      get inputSchema() {
        return { type: 'object' as const, properties: {} }
      }
    },
    {
      name: 'slack_read',
      get description() {
        return L('core.slack.tools.readDesc')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            bot: botProp(),
            channel: channelProp(),
            thread_ts: { type: 'string', description: L('core.slack.tools.threadTsReadParam') },
            count: { type: 'number', description: L('core.slack.tools.countParam', { readDefault: SLACK_READ_DEFAULT, readMax: SLACK_READ_MAX }) }
          },
          required: ['channel']
        }
      }
    },
    {
      name: 'slack_send',
      get description() {
        return L('core.slack.tools.sendDesc')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            bot: botProp(),
            channel: channelProp(),
            text: { type: 'string', description: L('core.slack.tools.textParam', { maxText: SLACK_MAX_TEXT }) },
            thread_ts: { type: 'string', description: L('core.slack.tools.threadTsSendParam') }
          },
          required: ['channel', 'text']
        }
      }
    },
    {
      name: 'slack_react',
      get description() {
        return L('core.slack.tools.reactDesc')
      },
      get inputSchema() {
        return {
          type: 'object' as const,
          properties: {
            bot: botProp(),
            channel: channelProp(),
            message_ts: { type: 'string', description: L('core.slack.tools.messageTsParam') },
            emoji: { type: 'string', description: L('core.slack.tools.emojiParam') }
          },
          required: ['channel', 'message_ts']
        }
      }
    }
  ]
}

// ---------- helpers ----------

export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

export const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

export const snippet = (t: string, n: number): string => {
  const one = t.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

// Distinct from WhatsApp's `${numberId}/${chatId}` so outsideGuard sets never collide.
export const slackChatKey = (botId: string, channelId: string): string => `slack:${botId}/${channelId}`

// A refusal that lists channel names (external text): counted as outside content by the runner.
export class SlackOutsideError extends UserError {}

// Whether a channel message calls an agent by its name as a standalone word.
export function callsAgent(text: string, agentName: string): boolean {
  const name = fold(agentName)
  if (name.length < 2) return false
  const body = fold(text)
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_])@?${escaped}(?:$|[^\\p{L}\\p{N}_])`, 'u').test(body)
}

// Matches a bot or channel by exact ID, exact name (with or without leading '#'), or substring (read only).
export function pickSlack<T extends { id: string; name: string }>(items: readonly T[], query: string, what: 'bot' | 'channel', exact = false): T {
  const clean = what === 'channel' ? query.trim().replace(/^#/, '') : query.trim()
  const q = fold(clean)
  const options = (list: readonly T[]): string =>
    list
      .slice(0, 15)
      .map((i) => `"${i.name}" (id ${i.id})`)
      .join(', ')
  const byId = items.filter((i) => fold(i.id) === q)
  const byName = items.filter((i) => fold(i.name.replace(/^#/, '')) === q)
  const loose = items.filter((i) => fold(i.name).includes(q))
  const hits = byId.length ? byId : byName.length ? byName : exact ? [] : loose
  if (hits.length === 1) return hits[0]!
  const Refusal = what === 'channel' ? SlackOutsideError : UserError
  if (!hits.length) {
    if (exact && loose.length) throw new Refusal(L('core.slack.tools.useExactChannelName', { query, options: options(loose) }))
    if (!items.length) throw new UserError(what === 'bot' ? L('core.slack.tools.noBotOpen') : L('core.slack.tools.noChannelOpen'))
    throw new Refusal(
      what === 'bot' ? L('core.slack.tools.botNotFound', { query, options: options(items) }) : L('core.slack.tools.channelNotFound', { query, options: options(items) })
    )
  }
  throw new Refusal(L('core.slack.tools.ambiguousMatch', { query, options: options(hits) }))
}

export const neverSends = (): string => L('core.slack.tools.sendingTurnedOff')

const pad = (n: number): string => String(n).padStart(2, '0')

export function stamp(at: number): string {
  const d = new Date(at)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function slackLineOf(m: SlackMessage, when: string): string {
  const who = m.fromBot ? (m.agentId ? L('core.slack.tools.agent') : L('core.slack.tools.bot')) : (m.userName || m.userId || L('core.slack.tools.user'))
  const body = m.deleted ? L('core.slack.tools.messageDeleted') : m.text
  const edited = m.edited && !m.deleted ? ` ${L('core.slack.tools.edited')}` : ''
  const thread = m.threadTs && m.threadTs !== m.ts ? ` [thread:${m.threadTs}]` : ''
  return `[${when}] (ts:${m.ts})${thread} ${who}: ${body}${edited}`
}

export function slackLinesOf(messages: readonly SlackMessage[]): string {
  return messages.map((m) => slackLineOf(m, stamp(m.at))).join('\n')
}

export interface SlackRefusalContext {
  channel: string
  bot: string
  daily: number
}

export function slackRefusalText(why: SlackSendRefusal, c: SlackRefusalContext): string {
  switch (why) {
    case 'no_access':
      return L('core.slack.tools.noAccessToChannel', { channel: c.channel, bot: c.bot })
    case 'read_only':
      return L('core.slack.tools.readOnlyChannel', { channel: c.channel })
    case 'daily_limit':
      return L('core.slack.tools.dailyLimitReached', { bot: c.bot, daily: c.daily })
    case 'too_long':
      return L('core.slack.tools.messageTooLong', { maxText: SLACK_MAX_TEXT })
    case 'empty':
      return L('core.slack.tools.messageEmpty')
  }
}
