// Signing in to GitHub with Tucano's own GitHub App ("Tucano Agents"), by a code the person types at
// github.com/login/device: no token to make and paste, and no secret in the app (the device flow takes none,
// to sign in or to renew). What the agents reach is the repositories the person installed the app on, at the
// app's permissions (contents, pull requests and issues to write; actions and checks to read).
// GitHub's MCP server takes the access it gives as it takes a token (`Bearer ghu_…`). It lasts 8 hours and
// renews with a refresh token that lasts 6 months and changes on each renewal.

import { GITHUB_APP } from '../shared/connector-catalog'

// A GitHub connector signed in this way keeps this beside its token (connector:<slot>:github). `expiresAt` is
// when the access stops (ms); with neither it and `refresh`, the access doesn't expire.
export interface GitHubTokens {
  access: string
  refresh?: string
  expiresAt?: number
}

export interface DeviceCode {
  deviceCode: string
  userCode: string // what the person types, "ABCD-1234"
  verificationUri: string
  expiresIn: number // seconds
  interval: number // seconds between checks
}

// How GitHub answered a check: signed in, not yet (with the seconds to wait before the next), or no.
export type DeviceCheck = { tokens: GitHubTokens } | { wait: number } | { error: 'expired' | 'denied' | 'other'; detail?: string }

type Fetch = typeof fetch

const post = async (f: Fetch, url: string, form: Record<string, string>): Promise<Record<string, unknown>> => {
  const r = await f(url, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(), signal: AbortSignal.timeout(15_000) })
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok && !body.error) throw new Error(`GitHub ${r.status}`)
  return body
}

const tokensOf = (j: Record<string, unknown>, now: number): GitHubTokens => ({
  access: String(j.access_token),
  ...(typeof j.refresh_token === 'string' ? { refresh: j.refresh_token } : {}),
  ...(typeof j.expires_in === 'number' ? { expiresAt: now + j.expires_in * 1000 } : {})
})

export async function deviceCode(f: Fetch = fetch): Promise<DeviceCode> {
  const j = await post(f, 'https://github.com/login/device/code', { client_id: GITHUB_APP.clientId })
  if (typeof j.device_code !== 'string' || typeof j.user_code !== 'string') throw new Error(`GitHub: ${String(j.error_description ?? j.error ?? 'no code')}`)
  return {
    deviceCode: j.device_code,
    userCode: j.user_code,
    verificationUri: typeof j.verification_uri === 'string' ? j.verification_uri : 'https://github.com/login/device',
    expiresIn: typeof j.expires_in === 'number' ? j.expires_in : 900,
    interval: typeof j.interval === 'number' ? j.interval : 5
  }
}

// One check of a code: GitHub says whether the person has typed it and allowed the app.
export async function checkDeviceCode(code: string, interval: number, f: Fetch = fetch, now = Date.now()): Promise<DeviceCheck> {
  const j = await post(f, 'https://github.com/login/oauth/access_token', { client_id: GITHUB_APP.clientId, device_code: code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' })
  if (typeof j.access_token === 'string') return { tokens: tokensOf(j, now) }
  if (j.error === 'authorization_pending') return { wait: interval }
  if (j.error === 'slow_down') return { wait: typeof j.interval === 'number' ? j.interval : interval + 5 }
  if (j.error === 'expired_token') return { error: 'expired' }
  if (j.error === 'access_denied') return { error: 'denied' }
  return { error: 'other', detail: String(j.error_description ?? j.error ?? '') }
}

// A new access for one about to stop. The old refresh token stops working once used: what comes back replaces both.
// Throws GitHubSignInEnded when GitHub won't renew it any more (six months gone, or the access was taken back).
export async function renewGitHub(refresh: string, f: Fetch = fetch, now = Date.now()): Promise<GitHubTokens> {
  const j = await post(f, 'https://github.com/login/oauth/access_token', { client_id: GITHUB_APP.clientId, grant_type: 'refresh_token', refresh_token: refresh })
  if (typeof j.access_token === 'string') return tokensOf(j, now)
  if (j.error === 'bad_refresh_token' || j.error === 'unauthorized_client' || j.error === 'incorrect_client_credentials') throw new GitHubSignInEnded()
  throw new Error(`GitHub: ${String(j.error_description ?? j.error ?? 'no access')}`)
}

export class GitHubSignInEnded extends Error {
  constructor() {
    super('GitHub sign-in ended')
  }
}

// Whether the app is installed anywhere the person can reach: without it the access sees no repository.
export async function installedSomewhere(access: string, f: Fetch = fetch): Promise<boolean> {
  const r = await f('https://api.github.com/user/installations?per_page=1', { headers: { Authorization: `Bearer ${access}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) })
  if (!r.ok) return true // can't tell: say nothing rather than send someone to install what they have
  const j = (await r.json().catch(() => ({}))) as { total_count?: unknown }
  return typeof j.total_count !== 'number' || j.total_count > 0
}

// Renewed this long before it stops, so a call never goes out with an access about to end.
export const RENEW_BEFORE_MS = 5 * 60_000
export const needsRenewal = (t: GitHubTokens, now = Date.now()): boolean => !!t.refresh && t.expiresAt !== undefined && t.expiresAt - RENEW_BEFORE_MS <= now
