// Slack Web API over plain HTTPS (Node 24 built-in fetch). Nothing here holds state: the service
// (index.ts) owns the tokens and calls these with them. Every refusal from Slack becomes a UserError
// saying what to do next, never containing the token.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { SLACK_CHUNK_MAX, type SlackChannel, type SlackChannelKind } from '../../shared/slack'

export const SLACK_API_BASE = 'https://slack.com/api'
const TIMEOUT_MS = 15_000
const LIST_MAX_PAGES = 5

export interface SlackAuthInfo {
  teamId: string
  teamName: string
  botUserId: string
  botName: string
  botId: string
}

export interface SlackUserInfo {
  id: string
  name: string
  isBot: boolean
}

export interface SlackRawMessage {
  ts: string
  threadTs?: string
  userId?: string
  botId?: string
  subtype?: string
  text: string
  at: number
}

export interface SlackApi {
  authTest(botToken: string): Promise<SlackAuthInfo>
  openSocket(appToken: string): Promise<{ url: string }>
  listChannels(botToken: string): Promise<SlackChannel[]>
  channelInfo(botToken: string, channel: string): Promise<SlackChannel | undefined>
  userInfo(botToken: string, user: string): Promise<SlackUserInfo | undefined>
  history(botToken: string, channel: string, limit: number): Promise<SlackRawMessage[]>
  replies(botToken: string, channel: string, threadTs: string, limit: number): Promise<SlackRawMessage[]>
  postMessage(botToken: string, channel: string, text: string, threadTs?: string): Promise<{ ts: string }>
  addReaction(botToken: string, channel: string, ts: string, emoji: string): Promise<void>
  removeReaction(botToken: string, channel: string, ts: string, emoji: string): Promise<void>
}

// Errors that mean the saved token can never connect again until replaced.
const PERMANENT_ERRORS = new Set(['invalid_auth', 'token_revoked', 'token_expired', 'not_authed', 'account_inactive', 'not_allowed_token_type'])

export class SlackRefusal extends UserError {
  constructor(
    text: string,
    readonly code: string,
    readonly status: number
  ) {
    super(text)
  }
  get permanent(): boolean {
    return PERMANENT_ERRORS.has(this.code) || this.status === 401
  }
}

export function slackErrorText(code: string, status: number, needed?: string): string {
  if (code === 'invalid_auth' || code === 'token_revoked' || code === 'token_expired' || code === 'not_authed' || code === 'account_inactive' || status === 401)
    return L('core.slack.api.tokenExpiredOrRevoked')
  if (code === 'not_allowed_token_type') return L('core.slack.api.wrongTokenType')
  if (code === 'missing_scope') return needed ? L('core.slack.api.missingScopeNeeded', { needed }) : L('core.slack.api.missingScope')
  if (code === 'not_in_channel') return L('core.slack.api.botNotInChannel')
  if (code === 'channel_not_found') return L('core.slack.api.channelNotFound')
  if (code === 'is_archived') return L('core.slack.api.channelArchived')
  if (code === 'ratelimited' || status === 429) return L('core.slack.api.rateLimited')
  if (code === 'invalid_name') return L('core.slack.api.invalidEmoji')
  return code ? L('core.slack.api.slackRefusedCode', { code }) : L('core.slack.api.slackRefused')
}

const unreachable = (): UserError => new UserError(L('core.slack.api.couldNotReachSlack'))

// Splits long text cleanly at line breaks so each Slack chat.postMessage stays within Slack's safe limit.
export function splitSlackText(text: string, maxLength = SLACK_CHUNK_MAX): string[] {
  const chunks: string[] = []
  let remaining = text
  while (remaining.length > maxLength) {
    const nl = remaining.lastIndexOf('\n', maxLength)
    const cut = nl > maxLength * 0.4 ? nl : maxLength
    chunks.push(remaining.slice(0, cut))
    remaining = remaining.slice(nl > maxLength * 0.4 ? cut + 1 : cut)
  }
  chunks.push(remaining)
  return chunks
}

const UNICODE_EMOJI_MAP: Record<string, string> = {
  '👀': 'eyes',
  '👍': 'thumbsup',
  '👎': 'thumbsdown',
  '✅': 'white_check_mark',
  '❌': 'x',
  '⚠️': 'warning',
  '⚠': 'warning',
  '🔥': 'fire',
  '🚀': 'rocket',
  '🎉': 'tada',
  '❤️': 'heart',
  '❤': 'heart',
  '🙏': 'pray',
  '👏': 'clap',
  '💡': 'bulb',
  '⏳': 'hourglass_flowing_sand',
  '👋': 'wave'
}

// Normalizes ":eyes:", "eyes" or common unicode emoji ("👀") into the bare Slack shortcode.
export function normalizeSlackEmoji(raw: string): string {
  const t = raw.trim()
  if (!t) return ''
  const mapped = UNICODE_EMOJI_MAP[t]
  if (mapped) return mapped
  return t.replace(/^:+|:+$/g, '').trim()
}

export const slackTsToMs = (ts: string | undefined): number => {
  const n = Number(ts)
  return Number.isFinite(n) && n > 0 ? Math.floor(n * 1000) : Date.now()
}

function channelKindOf(c: Record<string, unknown>, id: string): SlackChannelKind {
  if (c['is_im'] === true || id.startsWith('D')) return 'dm'
  if (c['is_mpim'] === true) return 'mpim'
  if (c['is_private'] === true || id.startsWith('G')) return 'private'
  return 'channel'
}

function parseRawMessages(list: unknown): SlackRawMessage[] {
  if (!Array.isArray(list)) return []
  const out: SlackRawMessage[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const m = item as Record<string, unknown>
    const ts = typeof m['ts'] === 'string' ? m['ts'] : ''
    if (!ts) continue
    const threadTs = typeof m['thread_ts'] === 'string' ? m['thread_ts'] : undefined
    const userId = typeof m['user'] === 'string' ? m['user'] : undefined
    const botId = typeof m['bot_id'] === 'string' ? m['bot_id'] : undefined
    const subtype = typeof m['subtype'] === 'string' ? m['subtype'] : undefined
    const text = typeof m['text'] === 'string' ? m['text'] : ''
    out.push({ ts, ...(threadTs ? { threadTs } : {}), ...(userId ? { userId } : {}), ...(botId ? { botId } : {}), ...(subtype ? { subtype } : {}), text, at: slackTsToMs(ts) })
  }
  return out
}

export function realSlackApi(fetchImpl: typeof fetch = fetch, base = SLACK_API_BASE): SlackApi {
  async function rpc(method: string, token: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
    let res: Response
    try {
      res = await fetchImpl(`${base}/${method}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=utf-8'
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
    } catch {
      throw unreachable()
    }
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!res.ok || json?.['ok'] !== true) {
      const code = typeof json?.['error'] === 'string' ? json['error'] : ''
      const needed = typeof json?.['needed'] === 'string' ? json['needed'] : undefined
      throw new SlackRefusal(slackErrorText(code, res.status, needed), code || String(res.status), res.status)
    }
    return json
  }

  async function get(method: string, token: string, params: Record<string, string>): Promise<Record<string, unknown>> {
    const qs = new URLSearchParams(params).toString()
    let res: Response
    try {
      res = await fetchImpl(`${base}/${method}${qs ? `?${qs}` : ''}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
    } catch {
      throw unreachable()
    }
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!res.ok || json?.['ok'] !== true) {
      const code = typeof json?.['error'] === 'string' ? json['error'] : ''
      const needed = typeof json?.['needed'] === 'string' ? json['needed'] : undefined
      throw new SlackRefusal(slackErrorText(code, res.status, needed), code || String(res.status), res.status)
    }
    return json
  }

  const userInfo = async (botToken: string, user: string): Promise<SlackUserInfo | undefined> => {
    try {
      const json = await get('users.info', botToken, { user })
      const u = json['user'] as Record<string, unknown> | undefined
      if (!u) return undefined
      const profile = (u['profile'] && typeof u['profile'] === 'object' ? (u['profile'] as Record<string, unknown>) : {})
      const name =
        (typeof profile['display_name'] === 'string' && profile['display_name'].trim()) ||
        (typeof profile['real_name'] === 'string' && profile['real_name'].trim()) ||
        (typeof u['real_name'] === 'string' && u['real_name'].trim()) ||
        (typeof u['name'] === 'string' && u['name'].trim()) ||
        user
      const isBot = u['is_bot'] === true || u['is_workflow_bot'] === true || typeof profile['bot_id'] === 'string'
      return { id: user, name, isBot }
    } catch (e) {
      if (e instanceof SlackRefusal && e.permanent) throw e
      return undefined
    }
  }

  return {
    async authTest(botToken) {
      const json = await rpc('auth.test', botToken)
      const botId = typeof json['bot_id'] === 'string' ? json['bot_id'] : ''
      if (!botId) throw new SlackRefusal(L('core.slack.api.mustBeBotToken'), 'not_bot_token', 200)
      return {
        teamId: typeof json['team_id'] === 'string' ? json['team_id'] : '',
        teamName: typeof json['team'] === 'string' ? json['team'] : '',
        botUserId: typeof json['user_id'] === 'string' ? json['user_id'] : '',
        botName: typeof json['user'] === 'string' ? json['user'] : 'bot',
        botId
      }
    },

    async openSocket(appToken) {
      const json = await rpc('apps.connections.open', appToken)
      const url = typeof json['url'] === 'string' ? json['url'] : ''
      if (!url.startsWith('wss://') && !url.startsWith('ws://')) throw new SlackRefusal(L('core.slack.api.socketUrlMissing'), 'missing_url', 200)
      return { url }
    },

    async listChannels(botToken) {
      const out: SlackChannel[] = []
      const seen = new Set<string>()
      let cursor = ''
      for (let page = 0; page < LIST_MAX_PAGES; page++) {
        const params: Record<string, string> = {
          types: 'public_channel,private_channel,im,mpim',
          exclude_archived: 'true',
          limit: '200',
          ...(cursor ? { cursor } : {})
        }
        let json: Record<string, unknown>
        try {
          json = await get('conversations.list', botToken, params)
        } catch (e) {
          // If private/im scopes are missing, fall back gracefully to channels the bot is a member of.
          if (e instanceof SlackRefusal && e.code === 'missing_scope' && page === 0) {
            json = await get('users.conversations', botToken, { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200' })
          } else throw e
        }
        const list = Array.isArray(json['channels']) ? (json['channels'] as Record<string, unknown>[]) : []
        for (const c of list) {
          const id = typeof c['id'] === 'string' ? c['id'] : ''
          if (!id || seen.has(id)) continue
          seen.add(id)
          const kind = channelKindOf(c, id)
          let name = typeof c['name'] === 'string' && c['name'].trim() ? c['name'].trim() : ''
          if (!name && kind === 'dm' && typeof c['user'] === 'string') {
            const u = await userInfo(botToken, c['user']).catch(() => undefined)
            name = u ? u.name : c['user']
          }
          out.push({ id, name: name || id, kind })
        }
        const meta = json['response_metadata'] as Record<string, unknown> | undefined
        cursor = typeof meta?.['next_cursor'] === 'string' ? meta['next_cursor'].trim() : ''
        if (!cursor) break
      }
      return out
    },

    async channelInfo(botToken, channel) {
      try {
        const json = await get('conversations.info', botToken, { channel })
        const c = json['channel'] as Record<string, unknown> | undefined
        if (!c) return undefined
        const kind = channelKindOf(c, channel)
        let name = typeof c['name'] === 'string' && c['name'].trim() ? c['name'].trim() : ''
        if (!name && kind === 'dm' && typeof c['user'] === 'string') {
          const u = await userInfo(botToken, c['user']).catch(() => undefined)
          name = u ? u.name : c['user']
        }
        return { id: channel, name: name || channel, kind }
      } catch (e) {
        if (e instanceof SlackRefusal && e.permanent) throw e
        return undefined
      }
    },

    userInfo,

    async history(botToken, channel, limit) {
      const json = await get('conversations.history', botToken, { channel, limit: String(Math.max(1, Math.min(100, limit))) })
      return parseRawMessages(json['messages']).reverse()
    },

    async replies(botToken, channel, threadTs, limit) {
      const json = await get('conversations.replies', botToken, { channel, ts: threadTs, limit: String(Math.max(1, Math.min(100, limit))) })
      return parseRawMessages(json['messages'])
    },

    async postMessage(botToken, channel, text, threadTs) {
      const chunks = splitSlackText(text)
      let firstTs = ''
      let activeThread = threadTs
      for (const chunk of chunks) {
        const json = await rpc('chat.postMessage', botToken, {
          channel,
          text: chunk,
          mrkdwn: true,
          ...(activeThread ? { thread_ts: activeThread } : {})
        })
        const ts = typeof json['ts'] === 'string' ? json['ts'] : ''
        if (!firstTs) firstTs = ts
        if (!activeThread && chunks.length > 1 && ts && !channel.startsWith('D')) activeThread = ts
      }
      return { ts: firstTs }
    },

    async addReaction(botToken, channel, ts, emoji) {
      const name = normalizeSlackEmoji(emoji)
      if (!name) return
      try {
        await rpc('reactions.add', botToken, { channel, timestamp: ts, name })
      } catch (e) {
        if (e instanceof SlackRefusal && e.code === 'already_reacted') return
        throw e
      }
    },

    async removeReaction(botToken, channel, ts, emoji) {
      const name = normalizeSlackEmoji(emoji)
      if (!name) return
      try {
        await rpc('reactions.remove', botToken, { channel, timestamp: ts, name })
      } catch (e) {
        if (e instanceof SlackRefusal && e.code === 'no_reaction') return
        throw e
      }
    }
  }
}
