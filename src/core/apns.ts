// Notifications to the Apple Watch app straight from Apple (APNs), with no relay: HTTP/2, and a
// JWT signed with the team's .p8 key (ES256). Each watch gave this Tucano its token and the
// environment it was built for, kept on its device key (person_keys.apns). Off, without a word,
// unless the environment says where the key is: TUCANO_APNS_KEY_FILE, TUCANO_APNS_KEY_ID,
// TUCANO_APNS_TEAM_ID, and TUCANO_APNS_TOPIC (the app's bundle id; default below).
// What the iPhone relay carries (src/core/push.ts) is untouched.
import { createPrivateKey, sign, type KeyObject } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { connect, type ClientHttp2Session } from 'node:http2'
import type { NotifyMeta } from '../shared/watch'

export type { NotifyMeta }
export type ApnsEnv = 'production' | 'sandbox'
// APPROVE: Refuse and Approve on the notification (a normal approval only). OPEN: risk, a key or an account:
// it opens the app. ASK: Reply. DONE: a finished piece of work.
export type ApnsCategory = 'APPROVE' | 'OPEN' | 'ASK' | 'DONE' | 'SKILL'

export interface ApnsTarget {
  hash: string // the device key's
  token: string
  env: ApnsEnv
}

export interface ApnsNote {
  title: string
  body: string
  conversationId?: string
  meta: NotifyMeta
}

const HOSTS: Record<ApnsEnv, string> = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' }
export const DEFAULT_TOPIC = 'io.mentorfy.tucano.watch'
const TOKEN_MS = 50 * 60_000 // Apple wants a new one between 20 and 60 minutes
const REQUEST_MS = 10_000
const IDLE_MS = 60_000
const BODY_MAX = 600

// The category a note's meta asks for, or none (a note the watch has nothing to do with).
export function categoryOf(meta: NotifyMeta): ApnsCategory | undefined {
  if (meta.skillId) return 'SKILL'
  if (meta.approvalId) return meta.kind && meta.kind !== 'normal' ? 'OPEN' : 'APPROVE'
  if (meta.messageId) return 'ASK'
  if (meta.agentId) return 'DONE'
  return undefined
}

// The notification as Apple gets it: the words, the category, the thread, and the ids the app reads.
export function payloadOf(note: ApnsNote, category: ApnsCategory): string {
  const body = note.body.length > BODY_MAX ? `${note.body.slice(0, BODY_MAX - 1)}…` : note.body
  return JSON.stringify({
    aps: { alert: { title: note.title, body }, category, sound: 'default', ...(note.conversationId ? { 'thread-id': note.conversationId } : {}) },
    ...note.meta
  })
}

interface Config {
  key: KeyObject
  keyId: string
  teamId: string
  topic: string
}

const b64 = (v: string | Buffer): string => Buffer.from(v).toString('base64url')

export class Apns {
  private config: Config | null | undefined // undefined: not read yet; null: off
  private jwt: { token: string; at: number } | undefined
  private sessions = new Map<ApnsEnv, ClientHttp2Session>()

  constructor(
    private deps: {
      targets: (to: string[] | undefined) => ApnsTarget[] // the watches of these people (unset: everyone's)
      gone: (hash: string) => void // Apple no longer knows that watch: forget its token
      env?: NodeJS.ProcessEnv
    }
  ) {}

  private read(): Config | null {
    if (this.config !== undefined) return this.config
    const env = this.deps.env ?? process.env
    const file = env['TUCANO_APNS_KEY_FILE']?.trim()
    const keyId = env['TUCANO_APNS_KEY_ID']?.trim()
    const teamId = env['TUCANO_APNS_TEAM_ID']?.trim()
    this.config = null
    if (!file || !keyId || !teamId) return this.config
    try {
      this.config = { key: createPrivateKey(readFileSync(file)), keyId, teamId, topic: env['TUCANO_APNS_TOPIC']?.trim() || DEFAULT_TOPIC }
    } catch (e) {
      console.error('[apns] key not usable:', e instanceof Error ? e.message : e) // never the key itself
    }
    return this.config
  }

  get on(): boolean {
    return !!this.read()
  }

  private token(c: Config, now = Date.now()): string {
    if (this.jwt && now - this.jwt.at < TOKEN_MS) return this.jwt.token
    const head = b64(JSON.stringify({ alg: 'ES256', kid: c.keyId }))
    const claims = b64(JSON.stringify({ iss: c.teamId, iat: Math.floor(now / 1000) }))
    const signature = sign('sha256', Buffer.from(`${head}.${claims}`), { key: c.key, dsaEncoding: 'ieee-p1363' })
    this.jwt = { token: `${head}.${claims}.${b64(signature)}`, at: now }
    return this.jwt.token
  }

  private session(env: ApnsEnv): ClientHttp2Session {
    const open = this.sessions.get(env)
    if (open && !open.closed && !open.destroyed) return open
    const s = connect(HOSTS[env])
    const drop = (): void => void (this.sessions.get(env) === s && this.sessions.delete(env))
    s.on('error', drop)
    s.on('close', drop)
    s.setTimeout(IDLE_MS, () => s.close())
    this.sessions.set(env, s)
    return s
  }

  // One notification to one watch: the HTTP status and Apple's reason, or undefined when it couldn't be asked.
  private post(c: Config, t: ApnsTarget, payload: string): Promise<{ status: number; reason?: string } | undefined> {
    return new Promise((resolve) => {
      let done = false
      const finish = (v: { status: number; reason?: string } | undefined): void => {
        if (done) return
        done = true
        resolve(v)
      }
      try {
        const req = this.session(t.env).request({
          ':method': 'POST',
          ':path': `/3/device/${t.token}`,
          authorization: `bearer ${this.token(c)}`,
          'apns-topic': c.topic,
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-expiration': String(Math.floor(Date.now() / 1000) + 3600),
          'content-type': 'application/json'
        })
        let status = 0
        let text = ''
        req.setEncoding('utf8')
        req.on('response', (h) => (status = Number(h[':status'] ?? 0)))
        req.on('data', (d: string) => (text += d))
        req.on('end', () => {
          let reason: string | undefined
          try {
            reason = (JSON.parse(text) as { reason?: string }).reason
          } catch {}
          finish({ status, ...(reason ? { reason } : {}) })
        })
        req.on('error', () => finish(undefined))
        req.setTimeout(REQUEST_MS, () => (req.close(), finish(undefined)))
        req.end(payload)
      } catch {
        finish(undefined)
      }
    })
  }

  // Fire and forget: Apple being down only means no notification this time.
  async send(note: ApnsNote, to: string[] | undefined): Promise<void> {
    const category = categoryOf(note.meta)
    const c = category ? this.read() : null
    if (!category || !c) return
    const all = this.deps.targets(to)
    if (!all.length) return
    const payload = payloadOf(note, category)
    await Promise.all(
      all.map(async (t) => {
        const r = await this.post(c, t, payload)
        if (!r) return console.error('[apns] no answer')
        if (r.status === 200) return
        // The token is no longer a watch's (uninstalled) or was made for the other environment.
        if (r.status === 410 || r.reason === 'BadDeviceToken' || r.reason === 'Unregistered') return this.deps.gone(t.hash)
        if (r.reason === 'ExpiredProviderToken') this.jwt = undefined
        console.error('[apns]', r.status, r.reason ?? '')
      })
    )
  }

  close(): void {
    for (const s of this.sessions.values()) s.destroy()
    this.sessions.clear()
  }
}
