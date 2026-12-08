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
      lines: [L('Aguardando a autorização no xAI…', 'Waiting for authorization at xAI…')],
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
      this.currentScreen = { ...this.currentScreen, state: 'cancelled', error: L('A entrada foi interrompida.', 'Sign-in was stopped.') }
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
      if (!code || !deviceCode || !verification) throw new Error(L('A autorização por dispositivo não começou.', 'Device authorization could not start.'))
      const url = verification.replace(GAP, ACCOUNTS)
      const interval = Math.max(1, Math.min(30, number(device, 'interval') ?? 5)) * 1000
      const deadline = Date.now() + Math.max(60, Math.min(900, number(device, 'expires_in') ?? 900)) * 1000
      screen.code = code
      screen.url = url
      screen.hint = L('Abra a página, entre na sua conta xAI e confirme o código abaixo. A janela termina sozinha quando ele for aceito.', 'Open the page, sign in to your xAI account and confirm the code below. This window finishes when it is accepted.')
      screen.lines = [`${L('Página:', 'Page:')} ${url}`, `${L('Código:', 'Code:')} ${code}`]

      const poll = async (): Promise<void> => {
        if (this.currentScreen !== screen || screen.state !== 'running') return
        if (Date.now() >= deadline) return this.fail(screen, L('A entrada expirou. Tente de novo.', 'Sign-in timed out. Try again.'))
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
            this.currentScreen = { ...screen, state: 'done', lines: [...screen.lines, L('Conta conectada.', 'Account connected.')] }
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
              ? L('A entrada foi recusada ou expirou. Tente de novo.', 'Sign-in was declined or expired. Try again.')
              : L('A xAI não conseguiu concluir a entrada. Tente de novo.', 'xAI could not complete sign-in. Try again.'))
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
  if (!response.ok && ![400, 403, 404].includes(response.status)) throw new Error(L(`A entrada falhou (HTTP ${response.status}).`, `Sign-in failed (HTTP ${response.status}).`))
  try {
    return JSON.parse(body) as unknown
  } catch {
    throw new Error(L('O serviço de entrada respondeu de um jeito que não dá pra ler.', 'The sign-in service returned an unreadable response.'))
  }
}
