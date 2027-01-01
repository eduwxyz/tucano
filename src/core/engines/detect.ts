import { spawn } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { L } from '../../shared/lang'
import { providerName } from '../../shared/engine-errors'
import { ENGINES, type AccountEngine, type EngineId, type EngineStatus } from '../../shared/types'
import { executableNames, isWin, killTree, pathDirs, spawnable, withInstallDirs } from '../platform'
import { userProvider } from './claude'
import { codexEnv, userCodexProvider } from './codex'
import { opencodeMajor } from './opencode-v2'
import { parseAntigravityModels } from './antigravity'
import { cursorSignedIn, parseCursorModels } from './cursor'
import { grokLogin, parseGrokModels } from './grok'
import { isGrokBuild, versionSaysGrokBuild } from './grok-build'
import { readClineLogins } from './cline'
import { userHermesProviders } from './hermes'
import { parseCopilotModels } from './copilot'
import { DSH_GO, DSH_MODELS, dshGoCatalog, dshKeys, userDshHome } from './dsh'

// The app waits for these answers before anything can run, so the limit has to hold whatever the
// command does. execFile's own timeout only sends SIGTERM, which an interactive zsh ignores, and it
// answers only when the output pipes close, which what the command started can keep open for good.
export function run(bin: string, args: string[], timeout = 15_000, env: NodeJS.ProcessEnv = process.env): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const s = spawnable(bin, args)
    // Its own process group, so the limit takes its children with it. (On Windows, detached would open a console.)
    const child = spawn(s.file, s.args, { env, detached: !isWin, windowsHide: true, windowsVerbatimArguments: s.verbatim })
    let stdout = ''
    let stderr = ''
    let giveUp: NodeJS.Timeout | undefined
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d))
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d))
    const finish = (code: number): void => {
      clearTimeout(limit)
      clearTimeout(giveUp)
      resolve({ code, stdout, stderr })
    }
    const limit = setTimeout(() => {
      if (child.pid) killTree(child.pid, 'SIGKILL')
      // Something that left the group can still hold the pipes: answer without waiting for them.
      giveUp = setTimeout(() => finish(1), 1_000)
    }, timeout)
    child.on('error', () => finish(1))
    child.on('close', (code) => finish(code ?? 1))
  })
}

// Apps opened from Finder get a minimal PATH. Borrow the one from the user's
// login shell so `claude` and `codex` are found where the terminal finds them.
// Windows hands every app the user's full PATH already. Either way, the folders
// the CLIs install themselves into are added when the installer left them out.
export async function adoptLoginShellPath(): Promise<void> {
  if (!isWin) {
    const shell = process.env['SHELL'] || '/bin/zsh'
    const { code, stdout } = await run(shell, ['-ilc', 'printf "__PATH__%s" "$PATH"'], 10_000)
    const path = stdout.split('__PATH__').pop()?.trim()
    if (code === 0 && path) process.env['PATH'] = path
  }
  // (process.env is case-insensitive on Windows, so PATH is also Path there.)
  process.env['PATH'] = withInstallDirs(process.env['PATH'] ?? '')
}

async function which(cmd: string): Promise<string | undefined> {
  for (const dir of pathDirs()) {
    for (const name of executableNames(cmd)) {
      const p = join(dir, name)
      try {
        await access(p, constants.X_OK)
        return p
      } catch {
        // not here
      }
    }
  }
  return undefined
}

const version = (out: string): string | undefined => out.match(/\d+\.\d+\.\d+/)?.[0]

// Whether what is installed is older than what the app needs: 0.21.6 is older than 0.22.0.
export const olderThan = (found: string, min: string): boolean => {
  const a = found.split('.').map(Number)
  const b = min.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x < y
  }
  return false
}

export async function detectClaude(): Promise<EngineStatus> {
  const path = await which('claude')
  if (!path) return { installed: false, loggedIn: false }
  const [v, auth] = await Promise.all([run(path, ['--version']), run(path, ['auth', 'status'])])
  let status: Record<string, unknown> = {}
  try {
    status = JSON.parse(auth.stdout) as Record<string, unknown>
  } catch {
    // older CLI or not logged in
  }
  const loggedIn = status['loggedIn'] === true
  const subscription = typeof status['subscriptionType'] === 'string' ? status['subscriptionType'] : undefined
  const viaSubscription = status['authMethod'] === 'claude.ai'
  const gateway = gatewayHost(userProvider().env['ANTHROPIC_BASE_URL'])
  if (gateway) return { installed: true, path, version: version(v.stdout), loggedIn: true, route: 'gateway', gateway, account: L('core.engines.detect.gatewayGatewayFromYourSettings', { gateway }) }
  return {
    installed: true,
    path,
    version: version(v.stdout),
    loggedIn,
    ...(loggedIn ? { route: viaSubscription ? 'plan' : 'apikey' } : {}),
    account: loggedIn ? (viaSubscription ? `${L('core.engines.detect.claudePlan')}${subscription ? ` ${subscription[0]!.toUpperCase()}${subscription.slice(1)}` : ''}` : L('core.engines.detect.apiKey')) : undefined,
    warning: loggedIn && !viaSubscription ? apiKeyWarning() : undefined
  }
}

const apiKeyWarning = (): string => L('core.engines.detect.signedInWithAnApiKeyUsage')

const gatewayHost = (url: string | undefined): string | undefined => {
  try {
    return url ? new URL(url).host : undefined
  } catch {
    return url
  }
}

// Checks the app's own Codex login (see codexEnv), not the user's.
// Whether another login of a harness (Settings › Accounts) is signed in, and on which plan, from
// the CLI's own status for that folder. The parsing is pure, to test it on their output.
export function accountLogin(engine: AccountEngine, out: { code: number; stdout: string; stderr: string }): { loggedIn: boolean; detail?: string } {
  if (engine === 'antigravity') {
    // `agy models` in that home: the models its login can run, or "Please sign in".
    const models = parseAntigravityModels(out.stdout).length
    return models ? { loggedIn: true, detail: `Google · ${models} ${L('core.engines.detect.models')}` } : { loggedIn: false }
  }
  if (engine === 'claude') {
    let status: Record<string, unknown> = {}
    try {
      status = JSON.parse(out.stdout) as Record<string, unknown>
    } catch {
      // not signed in, or an older CLI
    }
    if (status['loggedIn'] !== true) return { loggedIn: false }
    const plan = typeof status['subscriptionType'] === 'string' ? status['subscriptionType'] : undefined
    const email = typeof status['email'] === 'string' ? status['email'] : undefined
    const what = status['authMethod'] === 'claude.ai' ? `${L('core.engines.detect.claudePlan')}${plan ? ` ${plan[0]!.toUpperCase()}${plan.slice(1)}` : ''}` : L('core.engines.detect.apiKey')
    return { loggedIn: true, detail: email ? `${what} · ${email}` : what }
  }
  const text = `${out.stdout}\n${out.stderr}`
  const loggedIn = out.code === 0 && /logged in/i.test(text) && !/not logged in/i.test(text)
  return loggedIn ? { loggedIn, detail: /chatgpt/i.test(text) ? L('core.engines.detect.chatgptPlan') : L('core.engines.detect.apiKey') } : { loggedIn }
}

export const accountDir = (dataDir: string, id: string): string => join(dataDir, 'accounts', id)

export async function accountStatus(engine: AccountEngine, bin: string, dir: string): Promise<{ loggedIn: boolean; detail?: string }> {
  const out =
    engine === 'claude'
      ? await run(bin, ['auth', 'status'], 15_000, { ...process.env, CLAUDE_CONFIG_DIR: dir })
      : engine === 'antigravity'
        ? await run(bin, ['models'], 30_000, { ...process.env, HOME: dir })
        : await run(bin, ['login', 'status'], 15_000, codexEnv(dir, bin))
  return accountLogin(engine, out)
}

export async function detectCodex(home: string): Promise<EngineStatus> {
  const path = await which('codex')
  if (!path) return { installed: false, loggedIn: false }
  const gateway = gatewayHost(userCodexProvider().baseUrl)
  if (gateway) return { installed: true, path, version: version((await run(path, ['--version'])).stdout), loggedIn: true, route: 'gateway', gateway, account: L('core.engines.detect.gatewayGatewayFromYourConfig', { gateway }) }
  const [v, auth] = await Promise.all([run(path, ['--version']), run(path, ['login', 'status'], 15_000, codexEnv(home, path))])
  const text = `${auth.stdout}\n${auth.stderr}`
  const loggedIn = auth.code === 0 && /logged in/i.test(text) && !/not logged in/i.test(text)
  const viaChatGpt = /chatgpt/i.test(text)
  return {
    installed: true,
    path,
    version: version(v.stdout),
    loggedIn,
    ...(loggedIn ? { route: viaChatGpt ? ('plan' as const) : ('apikey' as const) } : {}),
    account: loggedIn ? (viaChatGpt ? L('core.engines.detect.chatgptPlanTucanosOwnLogin') : L('core.engines.detect.apiKey')) : L('core.engines.detect.needsTucanosOwnLogin'),
    warning: loggedIn && !viaChatGpt ? apiKeyWarning() : undefined
  }
}

// The models Codex offers this login, newest first, from its own catalog: `codex debug models`
// (its cache when that command isn't there). Hidden ones (internal, retired) are left out.
export interface CodexModel {
  slug: string
  label: string
  description?: string
}

// 0 is the top of the list, not a missing priority.
const priorityOf = (p: unknown): number => (typeof p === 'number' ? p : 999)

export function parseCodexCatalog(json: string): CodexModel[] {
  try {
    const d = JSON.parse(json) as { models?: unknown } | unknown[]
    const list = (Array.isArray(d) ? d : Array.isArray(d.models) ? d.models : []) as { slug?: unknown; display_name?: unknown; description?: unknown; visibility?: unknown; priority?: unknown }[]
    return list
      .filter((m) => typeof m.slug === 'string' && m.slug && (m.visibility === undefined || m.visibility === 'list'))
      .sort((a, b) => priorityOf(a.priority) - priorityOf(b.priority))
      .map((m) => ({
        slug: m.slug as string,
        label: typeof m.display_name === 'string' && m.display_name ? m.display_name : (m.slug as string),
        ...(typeof m.description === 'string' && m.description ? { description: m.description } : {})
      }))
  } catch {
    return []
  }
}

export async function codexModels(path: string, home: string): Promise<CodexModel[]> {
  const r = await run(path, ['debug', 'models'], 15_000, codexEnv(home, path))
  const list = r.code === 0 ? parseCodexCatalog(r.stdout) : []
  if (list.length) return list
  try {
    return parseCodexCatalog(readFileSync(join(home, '.codex', 'models_cache.json'), 'utf8'))
  } catch {
    return []
  }
}

// OpenCode and Pi keep their own logins and providers; what they list is what
// the person can use, so the list is the status. Their models go to `listed`.

function listedStatus(path: string, v: string, models: string[], login: string): EngineStatus {
  const providers = [...new Set(models.map((m) => m.split('/')[0]!))]
  return {
    installed: true,
    path,
    version: version(v),
    loggedIn: models.length > 0,
    ...(models.length ? { route: 'providers' as const } : {}),
    account: models.length
      ? `${providers.slice(0, 3).map(providerName).join(', ')}${providers.length > 3 ? L('core.engines.detect.andProviderscountMore', { providersCount: providers.length - 3 }) : ''} · ${models.length} ${L('core.engines.detect.models')}`
      : L('core.engines.detect.noModelsSignInWithLogin', { login })
  }
}

export async function detectOpenCode(): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('opencode')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const v = await run(path, ['--version'])
  // V2's commands talk to a background service and start it when it isn't running;
  // --standalone (V2 only) answers from a private server that ends with the command.
  const list = await run(path, opencodeMajor(version(v.stdout)) >= 2 ? ['models', '--standalone'] : ['models'], 30_000)
  const models = list.stdout.split('\n').map((l) => l.trim()).filter((l) => /^[\w.-]+\/\S+$/.test(l))
  return { status: listedStatus(path, v.stdout, models, 'opencode auth login'), models }
}

// `pi --list-models` prints a table: provider, model, then the limits.
export function parsePiModels(out: string): string[] {
  return out
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((c) => c.length >= 2 && c[0] && c[1])
    .map((c) => `${c[0]}/${c[1]}`)
}

export async function detectPi(): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('pi')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const [v, list] = await Promise.all([run(path, ['--version']), run(path, ['--list-models', '--offline', '--no-extensions'], 30_000)])
  const models = parsePiModels(list.stdout)
  return { status: listedStatus(path, v.stdout, models, 'pi (e /login)'), models }
}

// Antigravity's CLI. `agy models` lists the models the signed-in account can run, and
// says to sign in when there's no login (it lives in the keychain, not in a file).
export async function detectAntigravity(): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('agy')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const [v, list] = await Promise.all([run(path, ['--version']), run(path, ['models'], 30_000)])
  const models = parseAntigravityModels(list.stdout)
  const signedIn = models.length > 0
  return {
    status: {
      installed: true,
      path,
      version: version(v.stdout),
      loggedIn: signedIn,
      ...(signedIn ? { route: 'providers' as const, account: `Google · ${models.length} ${L('core.engines.detect.models')}` } : { account: L('core.engines.detect.notSignedInSignInWithAgy') })
    },
    models
  }
}

// Grok's CLI. `grok models` says whether the grok.com login is in place and
// lists the models that login can run. An API key, with no subscription login,
// still counts as signed in, and the screen warns that it bills per token.
export async function detectGrok(): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('grok')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const [v, list] = await Promise.all([run(path, ['--version']), run(path, ['models'], 30_000, { ...process.env, NO_COLOR: '1' })])
  const text = `${list.stdout}\n${list.stderr}`
  const login = grokLogin(text)
  const models = login.loggedIn ? parseGrokModels(list.stdout) : []
  const viaKey = login.loggedIn && !login.plan
  return {
    status: {
      installed: true,
      path,
      version: version(v.stdout),
      loggedIn: login.loggedIn && models.length > 0,
      ...(login.loggedIn && models.length ? { route: login.plan ? ('plan' as const) : ('apikey' as const) } : {}),
      account: models.length
        ? login.plan
          ? `Grok · ${models.length} ${L('core.engines.detect.models')}`
          : L('core.engines.detect.apiKey')
        : L('core.engines.detect.notSignedInSignInWithGrok'),
      ...(viaKey ? { warning: apiKeyWarning() } : {})
    },
    models
  }
}

// Cline's CLI, on Tucano's own login (see cline.ts): what it's signed into is in that
// login's providers.json, read here (there's no status command), with the model each
// provider last ran. Cline lists no models of its own; the rest go by name.
export async function detectCline(loginDir: string): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('cline')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const v = await run(path, ['--version'])
  const { providers, models } = readClineLogins(loginDir)
  const signedIn = providers.length > 0
  const names = `${providers.slice(0, 3).map(providerName).join(', ')}${providers.length > 3 ? L('core.engines.detect.andProviderscountMore', { providersCount: providers.length - 3 }) : ''}`
  return {
    status: {
      installed: true,
      path,
      version: version(v.stdout),
      loggedIn: signedIn,
      ...(signedIn ? { route: 'providers' as const, account: `${names} · ${L('core.engines.detect.tucanosOwnLogin')}` } : { account: L('core.engines.detect.needsTucanosOwnLoginCline') })
    },
    models
  }
}

// Cursor's agent CLI, by its unique name (it also installs a plain `agent`).
// `status` says whether it's signed in; `models` lists what the account can run.
// Checked with the login shell's variables, as a turn runs: a key, a proxy or where the login is kept
// may be set only there, and an app opened from Finder doesn't get them.
export async function detectCursor(shellEnv: () => Promise<NodeJS.ProcessEnv> = async () => ({})): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('cursor-agent')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const env: NodeJS.ProcessEnv = { ...process.env, ...(await shellEnv()), PATH: process.env['PATH'], NO_OPEN_BROWSER: '1', NO_COLOR: '1' }
  delete env['FORCE_COLOR'] // it wins over NO_COLOR
  const v = await run(path, ['--version'], 15_000, env)
  if (versionSaysGrokBuild(path, v.stdout) || isGrokBuild(path)) return detectGrokBuild(path, v.stdout, env)
  const st = await run(path, ['status'], 20_000, env)
  const signedIn = cursorSignedIn(st.stdout + st.stderr, env)
  const list = signedIn ? await run(path, ['models'], 30_000, env) : undefined
  const models = list ? parseCursorModels(list.stdout) : []
  return {
    status: {
      installed: true,
      path,
      version: v.stdout.trim().match(/^[\w.-]+/)?.[0] ?? version(v.stdout),
      loggedIn: signedIn && models.length > 0,
      ...(signedIn && models.length
        ? { route: 'providers' as const, account: `Cursor · ${models.length} ${L('core.engines.detect.models')}` }
        : signedIn
          ? { noModels: true, account: noModelsBecause(list!) }
          : { account: L('core.engines.detect.notSignedInSignInWithCursor') })
    },
    models
  }
}

// Signed in, with no model listed: what the CLI said went wrong, or the plan when it said nothing.
function noModelsBecause(list: { code: number; stdout: string; stderr: string }): string {
  const said = list.code === 0 ? '' : stripVTControlCharacters(list.stderr || list.stdout).trim().split('\n')[0]!.slice(0, 200)
  return said ? L('core.engines.detect.signedInButTheModelsDidntCome', { said }) : L('core.engines.detect.noModelsCheckYourCursorPlan')
}

// `cursor-agent` after Cursor became Grok Build: `models` says who is signed in, too.
async function detectGrokBuild(path: string, v: string, env: NodeJS.ProcessEnv): Promise<{ status: EngineStatus; models: string[] }> {
  const list = await run(path, ['models'], 30_000, env)
  const { loggedIn } = grokLogin(`${list.stdout}\n${list.stderr}`)
  const models = loggedIn ? parseGrokModels(list.stdout) : []
  return {
    status: {
      installed: true,
      path,
      version: version(v),
      grokBuild: true,
      loggedIn: models.length > 0,
      ...(models.length
        ? { route: 'providers' as const, account: `Grok Build · ${models.length} ${L('core.engines.detect.models')}` }
        : { account: L('core.engines.detect.cursorIsNowGrokBuildSignIn') })
    },
    models
  }
}

// Hermes, the CLI the app itself runs on. Its model list comes from its own
// provider cache: one entry per credential (a provider slug, or
// `custom:<url>#<fingerprint>` for an endpoint in the person's config), each
// with the models its catalog lists. A custom endpoint is labelled with the
// config key it belongs to, not the host: that is the name its --provider takes.
export function parseHermesModels(
  file = join(process.env['HERMES_HOME'] || join(homedir(), '.hermes'), 'provider_models_cache.json'),
  providers: Record<string, string> = {}
): string[] {
  let cache: Record<string, unknown>
  try {
    cache = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  } catch {
    return []
  }
  const out: string[] = []
  for (const [key, entry] of Object.entries(cache)) {
    const models = ((entry ?? {}) as Record<string, unknown>)['models']
    if (!Array.isArray(models)) continue
    const provider = key.startsWith('custom:') ? (providers[normalizeUrl(endpointUrl(key))] ?? hostOf(endpointUrl(key)) ?? key) : key
    for (const m of models) if (typeof m === 'string' && m) out.push(`${provider}/${m}`)
  }
  return out
}

const endpointUrl = (key: string): string => key.slice(7).split('#')[0]! // "custom:<url>#<fingerprint>" → url
const normalizeUrl = (url: string): string => url.trim().replace(/\/+$/, '').toLowerCase()

// The endpoints of the person's own providers, by config key: a URL with
// trailing slashes and case differences is still the same endpoint.
export const hermesEndpointProviders = (providers: Record<string, unknown> | undefined): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [key, entry] of Object.entries(providers ?? {})) {
    const e = (entry ?? {}) as Record<string, unknown>
    const url = e['base_url'] ?? e['url'] ?? e['api']
    if (typeof url === 'string' && url) out[normalizeUrl(url)] = key
  }
  return out
}

const hostOf = (url: string): string | undefined => {
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}

export async function detectHermes(): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('hermes')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const v = await run(path, ['--version'])
  const models = parseHermesModels(undefined, hermesEndpointProviders(userHermesProviders()['providers'] as Record<string, unknown> | undefined))
  // What the cache lists is what the person can use; the status is the list.
  const status = listedStatus(path, v.stdout, models, 'hermes setup')
  // The options the app runs it with (--format stream-json, --query-file) are
  // 0.22's; the package on PyPI is older and would fail every single turn, so
  // the row says it instead of the person finding out mid-conversation.
  const found = version(v.stdout)
  const min = ENGINES.hermes.min
  if (found && min && olderThan(found, min)) {
    status.warning = L('core.engines.detect.yourHermesIsFoundTucanoRuns', { found, min })
  }
  return { status, models }
}

// GitHub Copilot CLI. Its models are the ones `copilot help config` lists
// (offline). The login lives in the system's credential store (or a token in
// the environment), which no command checks without spending a request, so an
// installed CLI is taken as signed in, and the card says the login wasn't checked.
// A missing login then shows on the first turn, as the sign-in error.
export async function detectCopilot(): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('copilot')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const [v, help] = await Promise.all([run(path, ['--version']), run(path, ['help', 'config'])])
  const models = parseCopilotModels(help.stdout)
  return {
    status: {
      installed: true,
      path,
      version: version(v.stdout),
      loggedIn: models.length > 0,
      ...(models.length
        ? { route: 'plan' as const, account: `GitHub Copilot · ${models.length} ${L('core.engines.detect.models')} · ${L('core.engines.detect.loginNotChecked')}` }
        : { account: L('core.engines.detect.noModelsUpdateCopilotCli') })
    },
    models
  }
}

// DeepSeek Harness, on DeepSeek's API, on OpenCode Go, or both. Its models: DeepSeek's are the CLI's
// own catalog, OpenCode Go's the pi-ai catalog the installed CLI carries ("opencode-go/<id>"). It
// has no sign-in command and no command that says whether a key is set, so each route's key is
// looked for where dsh reads it: the credential store `dsh web` writes, its home's .env, and the
// environment (the person's shell's too, which an app opened from Finder doesn't get). Whether the
// provider takes the key shows on the first reply.
export async function detectDsh(shell: NodeJS.ProcessEnv = {}): Promise<{ status: EngineStatus; models: string[] }> {
  const path = await which('dsh')
  if (!path) return { status: { installed: false, loggedIn: false }, models: [] }
  const env = { ...process.env, ...shell }
  const v = await run(path, ['--version'], 15_000, env)
  const keys = dshKeys(env, userDshHome(env))
  const go = keys.go ? Object.keys(dshGoCatalog(path) ?? {}).map((id) => `${DSH_GO}/${id}`) : []
  const models = [...(keys.deepseek ? DSH_MODELS : []), ...go]
  const routes = [...(keys.deepseek ? [`DeepSeek API · ${DSH_MODELS.length} ${L('core.engines.detect.models')}`] : []), ...(keys.go ? [`OpenCode Go · ${go.length} ${L('core.engines.detect.models')}`] : [])]
  return {
    status: {
      installed: true,
      path,
      version: version(v.stdout),
      loggedIn: models.length > 0,
      ...(models.length ? { route: keys.deepseek ? ('apikey' as const) : ('plan' as const), account: routes.join(' + ') } : { account: L('core.engines.detect.noDeepseekKeyOpenDshWeb') })
    },
    models
  }
}

export async function detectEngines(codexHome: string, clineLogin: string, shellEnv: () => Promise<NodeJS.ProcessEnv> = async () => ({})): Promise<{ engines: Record<EngineId, EngineStatus>; listed: Partial<Record<EngineId, string[]>>; codexCatalog: CodexModel[] }> {
  // A CLI installed while the app is open may have created its folder just now.
  process.env['PATH'] = withInstallDirs(process.env['PATH'] ?? '')
  // Codex's catalog is read alongside (it can take a couple of seconds), used once the login is known.
  const catalog = which('codex').then((p) => (p ? codexModels(p, codexHome) : []))
  const [claude, codex, opencode, pi, antigravity, cursor, grok, cline, hermes, copilot, dsh] = await Promise.all([detectClaude(), detectCodex(codexHome), detectOpenCode(), detectPi(), detectAntigravity(), detectCursor(shellEnv), detectGrok(), detectCline(clineLogin), detectHermes(), detectCopilot(), shellEnv().then(detectDsh)])
  // A gateway serves its own list (asked when picking); a plan or an API key gets Codex's catalog.
  const codexCatalog = codex.loggedIn && codex.route !== 'gateway' ? await catalog : []
  return {
    engines: { claude, codex, opencode: opencode.status, pi: pi.status, antigravity: antigravity.status, cursor: cursor.status, grok: grok.status, cline: cline.status, hermes: hermes.status, endpoint: { installed: false, loggedIn: false }, copilot: copilot.status, dsh: dsh.status },
    listed: { opencode: opencode.models, pi: pi.models, antigravity: antigravity.models, cursor: cursor.models, grok: grok.models, cline: cline.models, hermes: hermes.models, copilot: copilot.models, dsh: dsh.models, ...(codexCatalog.length ? { codex: codexCatalog.map((m) => m.slug) } : {}) },
    codexCatalog
  }
}
