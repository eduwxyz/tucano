// xAI's device grant for a Grok account in Settings › Accounts. The endpoints, public client id,
// scope and URL rewrite follow Quotable's OAuthService.cs: the code is shown in Tucano's own sign-in
// modal, and the token is saved as a secret under the account's id. The app never opens a real Grok
// login in the proof harness; TUCANO_GROK_DEVICE_ENDPOINT and TUCANO_GROK_TOKEN_ENDPOINT pin both
// requests to a local stub.
import { L } from '../shared/lang'
import type { LoginScreen } from '../shared/types'

const CLIENT = 'b1a00492-073a-47ea-816f-4c329264a828'
const SCOPE = 'openid profile email offline_access grok-cli:access api:access'
const DEVICE = 'https://auth.x.ai/oauth2/device/code'
const TOKEN = 'https://auth.x.ai/oauth2/token'
const GAP = 'auth.x.ai/oauth2/device'
const ACCOUNTS = 'accounts.x.ai/oauth2/device'

export interface GrokDeviceDeps {
  save: (accountId: string, token: string) => Promise<void>
  done: (accountId: string) => void
}

export class GrokDeviceLogin {
  private currentScreen: LoginScreen | null = null
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly deps: GrokDeviceDeps) {}

  current(): LoginScreen | null {
    return this.currentScreen
  }

  start(accountId: string, name: string): LoginScreen {
    this.stop()
    const screen: LoginScreen = {
      id: `grok-device:${accountId}`,
      engine: 'grok',
      account: accountId,
      kind: 'device',
      lines: [L('core.grokOauth.waitingForAuthorizationAt')],
      state: 'running'
    }
    this.currentScreen = screen
    void this.begin(accountId, name, screen)
    return screen
  }

  input(id: string, input: { text?: string; key?: string; enter?: boolean }): LoginScreen | null {
    if (id !== this.currentScreen?.id) return this.currentScreen
    if (input.key === 'esc') this.stop(id)
    return this.currentScreen
  }

  stop(id?: string): void {
    if (id && id !== this.currentScreen?.id) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    if (this.currentScreen?.state === 'running' && (!id || id === this.currentScreen.id)) {
      this.currentScreen = { ...this.currentScreen, state: 'cancelled', error: L('core.grokOauth.signInWasStopped') }
    }
  }

  private async begin(accountId: string, name: string, screen: LoginScreen): Promise<void> {
    const deviceUrl = process.env['TUCANO_GROK_DEVICE_ENDPOINT'] || DEVICE
    const tokenUrl = process.env['TUCANO_GROK_TOKEN_ENDPOINT'] || TOKEN
    try {
      const device = await post(deviceUrl, { client_id: CLIENT, scope: SCOPE })
      const code = text(device, 'user_code') || text(device, 'usercode')
      const deviceCode = text(device, 'device_code') || text(device, 'device_auth_id')
      const verification = text(device, 'verification_uri')
      if (!code || !deviceCode || !verification) throw new Error(L('core.grokOauth.deviceAuthorizationCould'))
      const url = verification.replace(GAP, ACCOUNTS)
      const interval = Math.max(1, Math.min(30, number(device, 'interval') ?? 5)) * 1000
      const deadline = Date.now() + Math.max(60, Math.min(900, number(device, 'expires_in') ?? 900)) * 1000
      screen.code = code
      screen.url = url
      screen.hint = L('core.grokOauth.openThePageSignInToYourXai')
      screen.lines = [`${L('core.grokOauth.page')} ${url}`, `${L('core.grokOauth.code')} ${code}`]

      const poll = async (): Promise<void> => {
        if (this.currentScreen !== screen || screen.state !== 'running') return
        if (Date.now() >= deadline) return this.fail(screen, L('core.grokOauth.signInTimedOutTryAgain'))
        try {
          const token = await post(tokenUrl, { client_id: CLIENT, device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' })
          if (text(token, 'access_token')) {
            await this.deps.save(accountId, JSON.stringify({
              access_token: text(token, 'access_token'),
              refresh_token: text(token, 'refresh_token'),
              expires_in: number(token, 'expires_in'),
              account: name
            }))
            this.deps.done(accountId)
            this.currentScreen = { ...screen, state: 'done', lines: [...screen.lines, L('core.grokOauth.accountConnected')] }
            return
          }
          const error = text(token, 'error')
          if (error === 'slow_down') {
            this.timer = setTimeout(() => void poll(), interval + 5000)
            this.timer.unref?.()
            return
          }
          if (error && error !== 'authorization_pending') {
            return this.fail(screen, error === 'access_denied' || error === 'expired_token'
              ? L('core.grokOauth.signInWasDeclinedOrExpired')
              : L('core.grokOauth.xaiCouldNotCompleteSignIn'))
          }
        } catch (e) {
          return this.fail(screen, e instanceof Error ? e.message : String(e))
        }
        this.timer = setTimeout(() => void poll(), interval)
        this.timer.unref?.()
      }
      this.timer = setTimeout(() => void poll(), interval)
      this.timer.unref?.()
    } catch (e) {
      this.fail(screen, e instanceof Error ? e.message : String(e))
    }
  }

  private fail(screen: LoginScreen, error: string): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    if (this.currentScreen === screen) this.currentScreen = { ...screen, state: 'failed', error }
  }
}

const text = (value: unknown, key: string): string => {
  const found = (value as Record<string, unknown> | null)?.[key]
  return typeof found === 'string' ? found : ''
}

const number = (value: unknown, key: string): number | undefined => {
  const found = (value as Record<string, unknown> | null)?.[key]
  return typeof found === 'number' && Number.isFinite(found) ? found : undefined
}

// Pending grants answer with 400/403/404 and an error field, so the body still matters.
async function post(url: string, fields: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Tucano/1.0.0' },
    body: new URLSearchParams(fields).toString()
  })
  const body = await response.text()
  if (!response.ok && ![400, 403, 404].includes(response.status)) throw new Error(L('core.grokOauth.signInFailedHttpStatus', { status: response.status }))
  try {
    return JSON.parse(body) as unknown
  } catch {
    throw new Error(L('core.grokOauth.signInServiceReturnedAnUnreadable'))
  }
}
