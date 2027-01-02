// The core runs in an Electron utility process: database, engines and runs
// live here so the window never waits on agent work. The renderer talks to it
// over a MessagePort handed out by the main process.
import { appLinks, isComposio, MANAGE_CONNECTIONS } from '../shared/composio'
import { voiceRefusal } from '../shared/voice'
import { dropModel, ModelDownload, Transcriber, VOICE_MODELS, voiceStatus, warmUp } from './transcribe'
import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { arch, cpus, homedir, release, totalmem, userInfo } from 'node:os'
import { isLimited, localUrl, resolveLocal, type LocalReach } from './local-paths'
import { basename, join, resolve, sep } from 'node:path'
import { randomBytes, randomUUID } from 'node:crypto'
import type { MessagePortMain } from 'electron'
import { L, inLang, isLang, lang, langOf, locale, setLang, type Lang } from '../shared/lang'
import { isPersonPicture } from '../shared/person-picture'
import { validateWorkspacePicture } from '../shared/workspace-picture'
import { errorFor, errorKind, UserError } from '../shared/errors'
import type { Api, CoreEvent, Method, Params, Request, Wire } from '../shared/rpc'
import { limitError, paramsError } from '../shared/rpc-shapes'
import { screenApproval } from '../shared/screen-approval'
import { ACCOUNT_ENGINES, ENGINE_IDS, CONNECT_ACCOUNT, accountsOn, claudeWindows, type CodexQuota, EXECUTION_DAYS, EXECUTION_MAX_DAYS, applyOrder, proposalsOf, type AgentChanges, type AgentDraft, type LentFolder, type Conversation, inChannel, pairName, type Proposal, type ProposalsResult, type UndoInfo, channelName, ENGINES, inQuietHours, modelInfo, personScope, rememberModels, scopePerson, serviceAsked, usable, type Account, type Agent, type BrowserReply, type BrowserSession, type BrowserSessions, type Message, type Step, type EngineId, type EngineStatus, type Person, type NodeInfo, type Routine, routineCap, type ImageUpload, type ScreenContext, type Settings, type Task, type TracesView, isTeam, skillAgentsFor, lastFollower, lastFollowerError, MAX_TASK_TITLE, MAX_TASK_NOTES, type WikiChange, type WikiSource } from '../shared/types'
import { agentOwner, channelEditError, shareComputer as shareComputerFor, cleanName, dmOwner, hashSecret, Hub, MAX_NAME, mayEditChannel, nameLongError, nameTakenError, People, personHandles, routineDetail, stripInvisible, type Purged, type ServerView } from './people'
import { restricted } from '../shared/access'
import { mayDeleteMessage, mayEditMessage } from '../shared/message-rights'
import { answersInThread, editable, onlyMine, tailOf, underWay } from '../shared/message-versions'
import { assertAgentVisible, assertChannelVisible, assertReplyVisible, grantOwnChannel, membersFor, restrictedIds, agentsFor, seesAgent } from './access-policy'
import { adminError, admit, admitComputer, can, isAdmin, must, ownerError } from './policy-people'
import { cleanRules, freesGuard, isAutonomy } from '../shared/actions'
import { possibleBosses } from '../shared/org'
import { cleanEndpoint, listModels, quietClaude, quietCodex, withChoice } from './harness'
import { cleanLook } from './agent-look'
import { Db, MIGRATIONS } from './db'
import { claudeEngine, userProvider } from './engines/claude'
import { codexEngine, userCodexProvider } from './engines/codex'
import { opencodeEngine } from './engines/opencode'
import { piEngine } from './engines/pi'
import { antigravityAppDir, antigravityEngine } from './engines/antigravity'
import { cursorAppDir, cursorEngine } from './engines/cursor'
import { grokEngine } from './engines/grok'
import { clineAppDir, clineEngine, clineLoginDir, clineLoginEnv } from './engines/cline'
import { hermesAppDir, hermesEngine } from './engines/hermes'
import { endpointEngine, type EndpointTarget } from './engines/endpoint'
import { copilotAppDir, copilotEngine } from './engines/copilot'
import { dshAppDir, dshEngine } from './engines/dsh'
import { accountDir, accountStatus, adoptLoginShellPath, detectEngines } from './engines/detect'
import { detectEngine, EngineCheck, type EngineFindings } from './engine-check'
import { refreshModelLists } from './model-refresh'
import { EngineSetup, SETUP_ENGINES, type SetupEngine, type SetupState } from './engine-setup'
import { asdfEnv, codexEnv } from './engines/codex'
import { CATALOG, CATEGORIES, catalogInput, catalogView, defaultScope, entryOf, ownAppGuide } from '../shared/connector-catalog'
import { LoginTerminal, type LoginKey } from './login-terminal'
import { Push, pushUrl } from './push'
import { Feedback, feedbackUrl } from './feedback'
import { Panels } from './panels'
import { fakeEngine } from './engines/fake'
import { relocating } from './engines/relocate'
import { WORK_COPY } from './work-copies'
import { madeIn, timeOf, workView, worthFollowing } from '../shared/work-view'
import { subjectsOf } from '../shared/work-subjects'
import { appTools, DesktopApps, macApps, SELF } from './apps'
import { linuxApps, windowsApps, type SystemApp } from './apps-os'
import type { Engine } from './engines/types'
import { ConnectorManager, notAuthorized } from './connectors'
import { harnessMcps, publicMcp, type FoundMcp } from './harness-mcp'
import { Gateway } from './gateway'
import { createServer } from 'node:http'
import { classifierFor, classifierJobsOf, classifierList, cleanClassifierJobs, cleanClassifiers, JEV_CLASSIFIER, keyOptional, type ClassifierConfig } from '../shared/classifiers'
import { checkClassifierKey, classifierSecret } from './classifiers'
import { checkJevKey, JEV_MODEL, JEV_SECRET } from './jev'
import { isZone, serverZone } from './due'
import { askOnce, Reach } from './reach'
import { Stale } from './stale'
import { report } from './report'
import { usage } from './usage'
import { executions, executionSteps, type CanRead } from './executions'
import { Skills } from './skills'
import { Specializer } from './specialty'
import { cleanTitle, pageKey, Wiki, type WikiView } from './wiki'
import { COPY_SUFFIX, WikiGit } from './wiki-git'
import { settingsPatchError } from './settings-patch'
import { WikiCurator } from './wiki-curator'
import { WikiReviewer } from './wiki-review'
import { extractFile, extractLink } from './wiki-extract'
import { writtenText } from './written-text'
import { Docs } from './docs'
import { DocsBrain } from './docs-brain'
import { mayApprove } from '../shared/doc-access'
import { backup, backupIfDue, exportTeam, importTeam } from './team'
import { addFromStore, giveAwaited, reviewFromStore, toBring, turnRoutinesOn, type StoreGuard } from './store'
import { Account as TucanoAccount } from './account'
import { OnlineStore } from './store-online'
import { storeItem } from '../shared/store'
import { cancelRestore, finishRestore, markRestoreReady, stageRestore, writeBackup } from './restore'
import { applyForeignTeam, readForeignZip } from './agent-import'
import { hermesPreview, hermesRoot, hermesTeam, readHermes } from './hermes-import'
import { extractZip, zipFromBuffer, zipFromFile } from './zip'
import { Telegram } from './telegram'
import { chatKey, lineOf, shortId, WhatsApp, type Inbound } from './whatsapp'
import type { WhatsAppMessage } from '../shared/whatsapp'
import { mainCipher, plainCipher, Secrets } from './secrets'
import { Vault } from './vault'
import { COFRE, pageOrigin } from '../shared/vault'
import { Browser, BROWSER_OWNER, browserTools, CHAT_ONLY_BROWSER_TOOLS, laneOf, type BrowserHost } from './browser'
import { downloadsFolder } from './downloads'
import { findOnPath, isWin, loginShell, onPath, openWindowsConsole, osOf, shellCommand, terminalCommand } from './platform'
import { ChromeBrowsers, hasChrome } from './chrome'
import { checkFolder, Computers, dockerMissing, folderName, lentWhereTheyAre, noDocker, type Shooter } from './computer'
import { Memories } from './memory'
import { Titles } from './titles'
import { shortTitle } from '../shared/titles'
import { loginEnv, MacComputer } from './mac'
import { NodeLog, NodeServer } from './node-server'
import type { Shrinker } from './lent-files'
import { NodeLinks, NodeUplink, type LinkPort } from './node-link'
import { HomeLines, NetUplink } from './net-link'
import { ExitGate, ProxyRefused, tryProxy } from './exits'
import { parseProxy, proxyLabel, type ProxyAddress } from '../shared/exit'
import { nodeDevice } from './node-device'
import { nodeOf } from '../shared/node-link'
import { isWorkplace } from '../shared/workplace'
import { findLocalSkills, unpackSkill } from './local-skills'
import { Routines } from './routines'
import { OutsideHooks } from './hooks-outside'
import { cleanHeaders } from './hook-checks'
import { relayBase } from './hook-relay'
import { Runner } from './runs'
import { agentFromDraft, availableModels, freeHandle, tucaAgent, tucaHello, tucaUpToDate, tucaWelcome } from './tuca'
import { freeChannelName as freeName } from '../shared/free-names'
import { guideIndex, readGuide } from './guide'
import { McpDoor, type McpCaller, type McpHttpOut, type RunLine } from './mcp'
import { startMcpHttp } from './mcp-http'
import { connectHarness as writeHarnessConfig } from './harness-connect'
import { CONNECTABLE_LABEL, HARNESS_KEY, MAX_HARNESS_KEYS, MAX_HARNESS_NAME, mcpEntryName, type HarnessKey, type HarnessLevel, type McpInfo } from '../shared/harness-keys'
import { accessCard, agentStamp, appliesNow, changedSince, renameMention, routineStamp, sameAgentSet, splitChange, UNDO_MS, undoErrors } from './tuca-apply'
import { initializeWorkspace } from './seed'
import { followersOf, seedTeamDefaults, withFollows } from './team-defaults'
import { SearchGate, searchMessages as searchMessagesFor } from './message-search'
import { workspacePorts } from './ports'
import { isTheme, workspaceLabel, workspaceParts } from '../shared/workspaces'
import { isNewQuestion, questionsOf } from '../shared/questions'
import { companyNetwork } from './network'
import { flushTelemetry, operationEngines, otelConfig, reloadTelemetry, stopTelemetry, takeOtelEnv, testTelemetry, tracedEngines, tracesWanted, tracing, type OtelConfig } from './telemetry'
import { endpointError, NO_TRACES, parseHeaders, screenConfig, tracesUrl, type StoredTraces } from './traces-settings'
import { briefSteps } from '../shared/run-brief'
import { callMiniApp, dataMiniApp, miniAppDir, removeMiniAppPagesIn } from './mini-apps'
import { readMiniAppDataOp } from '../shared/mini-app-kit'
import { BUILD_SECRET, consentOf, usageLock, usageTransport, UsageTelemetry } from './usage-telemetry'
import { DEFAULT_SKIN } from '../shared/skins'
import { attachmentKind, CLIENT_EVENTS, CLIENTS, knowControls, modelForUsage, modelNameOf, type Client, type Surface } from '../shared/usage-telemetry'
import { memoryForUsage, systemForUsage } from '../shared/usage-hardware'
import usageControls from 'virtual:usage-controls'
import { COUNTED, USAGE_SETTINGS } from '../shared/usage-actions'

// Before any child process: the OTEL_* settings can hold a backend's key, and agents inherit this environment.
const otelEnv = takeOtelEnv(process.env)

// Before any request: the system's certificates and proxy, for networks that inspect HTTPS (src/core/network.ts).
companyNetwork()

const deletedError = (name: string): string => L('core.index.nameWasDeletedAndCantCome', { name })
const dataDir = process.env['TUCANO_DATA'] ?? join(process.cwd(), '.tucano')
const fake = process.env['TUCANO_FAKE_ENGINES'] === '1'
// Run by the server (src/server): no window, and the screens are in a browser elsewhere.
const serverMode = process.env['TUCANO_SERVER'] === '1'
const publicUrl = process.env['TUCANO_URL']?.replace(/\/+$/, '')
const runtimePorts = workspacePorts()
const defaultWorkspace = process.env['TUCANO_DEFAULT_WORKSPACE'] !== '0'
mkdirSync(dataDir, { recursive: true })

const db = new Db(join(dataDir, 'tucano.db'))
// This app's version: the desktop says it; a server reads its package.json.
const appVersion = process.env['TUCANO_VERSION'] || (() => {
  try {
    return String((JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')) as { version?: string }).version ?? '')
  } catch {
    return ''
  }
})()
// A backup restored at this start (src/server applied it): what only worked on the other computer goes.
const restored = finishRestore(db, dataDir)
if (restored !== undefined) console.log(`[core] a backup was restored; ${restored} routine(s) left off`)
const codexHome = join(dataDir, 'codex-home')
mkdirSync(join(codexHome, '.codex'), { recursive: true })
// Cline's own login for the app (see cline.ts), and where its turns run.
const clineDir = clineAppDir(dataDir)
const clineLogin = clineLoginDir(clineDir)
// Until the settings are read, the language of a new install: the Mac's.
setLang(langOf(process.env['TUCANO_LOCALE']))
initializeWorkspace(db)
// A workspace made from the switcher starts with the name it was given there.
if (db.created && process.env['TUCANO_WORKSPACE_LABEL']) db.setSettings({ workspaceLabel: process.env['TUCANO_WORKSPACE_LABEL'] })
const appTheme = process.env['TUCANO_THEME']
if (!serverMode && isTheme(appTheme)) db.setSettings({ theme: appTheme })
// A new install has nothing new to show: the news start with the next update.
if (db.created && process.env['TUCANO_VERSION']) db.setSettings({ seenVersion: process.env['TUCANO_VERSION'] })
const interrupted = db.interruptStaleRuns()
if (interrupted.length) console.log(`[core] ${interrupted.length} run(s) marked as interrupted`)

const user = userInfo().username
const DEFAULTS: Omit<Settings, 'engines'> = {
  workspaceName: user ? user[0]!.toUpperCase() + user.slice(1) : 'Eu',
  context: '',
  routerModel: 'haiku',
  memoryModel: 'haiku',
  memoryLearning: 'approve',
  defaultLimit: 0, // agents come with no monthly limit; the person sets one if they want
  approvalTtlHours: 24,
  theme: 'system',
  language: langOf(process.env['TUCANO_LOCALE'])
}

seedTeamDefaults(db, db.getSettings(DEFAULTS))

// The owner is a person like any other, named after the settings' name (what the agents call them):
// a new install fills it in, and a name changed in the settings changes theirs.
const people = new People(db)
if (!db.owner().name) db.renamePerson(db.ownerId(), db.getSettings(DEFAULTS).workspaceName, false)

const fakeStatus = (v: string): EngineStatus => ({ installed: true, loggedIn: true, path: 'fake', version: v, account: L('core.index.testEngine'), route: 'plan' })
// A story can change what the fake harnesses list while the app is open: write this file between
// presses to see a real before/after diff, a per-harness list error, and a slow refresh state.
const fakeModelFile = fake ? process.env['TUCANO_FAKE_MODELS_FILE'] : undefined
type FakeModels = {
  listed?: Partial<Record<EngineId, string[]>>
  statuses?: Partial<Record<EngineId, EngineStatus>>
  errors?: Partial<Record<EngineId, string>>
  delayMs?: number
}
const fakeModels = (): FakeModels => {
  if (!fakeModelFile) return {}
  try { return JSON.parse(readFileSync(fakeModelFile, 'utf8')) as FakeModels } catch { return {} }
}
// TUCANO_FAKE_NO_AI: a computer with nothing set up yet, until the introduction's setup "signs in" (no network).
const fakeNoAi = fake && process.env['TUCANO_FAKE_NO_AI'] === '1'
const fakeSignedIn = new Set<EngineId>()
const fakeOne = (e: EngineId, s: EngineStatus): EngineStatus => (fakeNoAi && !fakeSignedIn.has(e) ? { installed: false, loggedIn: false } : s)
// TUCANO_FAKE_BROKEN_PI: Pi found signed in to Anthropic, whose login then fails every reply (an expired refresh token).
// TUCANO_FAKE_BROKEN_OPENCODE: OpenCode, found, fails every reply with an error nobody wrote for people.
const fakeBrokenPi = fake && process.env['TUCANO_FAKE_BROKEN_PI'] === '1'
const fakeBrokenOpencode = fake && process.env['TUCANO_FAKE_BROKEN_OPENCODE'] === '1'
const OPENCODE_CRASH = "TypeError: Cannot read properties of undefined (reading 'providers')\n    at loadConfig (file:///opt/homebrew/lib/node_modules/opencode-ai/dist/config.js:212:30)\n    at async main (file:///opt/homebrew/lib/node_modules/opencode-ai/dist/index.js:18:3)"
const PI_EXPIRED = 'OAuth refresh failed for anthropic: 400 {"type":"error","error":{"type":"invalid_grant","message":"Refresh token expired"}}\n    at postJson (file:///opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/auth/oauth.js:88:11)\n    at async refreshAnthropic (file:///opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/auth/anthropic.js:41:5)\n    at async getAuth (file:///opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/auth/index.js:23:12)'
const fakeFindings = (): Omit<EngineFindings, 'accounts'> => {
  const over = fakeModels()
  return {
    engines: {
      claude: fakeOne('claude', fakeStatus('0.0.0')), codex: fakeOne('codex', fakeStatus('0.0.0')),
      opencode: fakeOne('opencode', { ...fakeStatus('0.0.0'), route: 'providers', account: 'OpenAI, OpenCode · 3 modelos' }),
      pi: fakeBrokenPi ? { ...fakeStatus('0.0.0'), route: 'providers', account: 'Anthropic · 1 modelo' } : { installed: false, loggedIn: false },
      antigravity: { installed: false, loggedIn: false }, cursor: { installed: false, loggedIn: false }, grok: { installed: false, loggedIn: false }, cline: { installed: false, loggedIn: false }, hermes: { installed: false, loggedIn: false }, endpoint: { installed: false, loggedIn: false }, copilot: { installed: false, loggedIn: false }, dsh: { installed: false, loggedIn: false },
      ...over.statuses
    },
    listed: { opencode: ['openai/gpt-5.5', 'opencode/big-pickle', 'opencode-go/qwen3.8-max'], ...(fakeBrokenPi ? { pi: ['anthropic/claude-haiku-4-5'] } : {}), ...over.listed },
    codexCatalog: []
  }
}
// The harnesses' last check, kept in the data folder: the window opens on it while the next runs.
const engineCheck = new EngineCheck({
  file: join(dataDir, 'engines.json'),
  all: async () => (fake ? fakeFindings() : detectEngines(codexHome, clineLogin, loginEnv)),
  one: async (e) => {
    if (!fake) return detectEngine(e, codexHome, clineLogin, loginEnv)
    const over = fakeModels()
    if (over.delayMs) await new Promise((done) => setTimeout(done, over.delayMs))
    if (over.errors?.[e]) throw new Error(over.errors[e])
    return { status: fakeFindings().engines[e], listed: fakeFindings().listed[e] }
  },
  after: async (found, engine) => {
    usageSignedIn(found.engines)
    ;({ engines, listed, codexCatalog } = found)
    await checkAccounts(undefined, engine)
    rememberModels(codexCatalog.map((m) => ({ id: m.slug, engine: 'codex', label: m.label, hint: m.description ?? '' })))
    gatewayLists.clear()
    emit({ type: 'settings', settings: settings() })
    return { accounts: Object.fromEntries(accountLogins) }
  }
})
// The models OpenCode and Pi list (what the person has logins for), and Codex's own catalog for
// this login (names and what each model is for), from the last check.
let { engines, listed, codexCatalog } = engineCheck.current
// A harness that is signed in now and wasn't at the last check: connected, by the way it signs in.
const signedInBefore = new Set(ENGINE_IDS.filter((e) => engines[e]?.loggedIn && !engines[e]?.checking))
function usageSignedIn(now: Record<EngineId, EngineStatus>): void {
  for (const e of ENGINE_IDS) {
    const st = now[e]
    if (!st?.loggedIn) {
      signedInBefore.delete(e)
      continue
    }
    if (signedInBefore.has(e)) continue
    signedInBefore.add(e)
    const method = st.route === 'plan' ? 'subscription' : st.route === 'apikey' || st.route === 'endpoint' || st.route === 'gateway' ? 'api_key' : st.route === 'providers' ? 'oauth' : 'none'
    usageData.track('engine_connected', { engine: e, method, result: 'ok' })
  }
}
// Everything checked again; a call while a check runs gets that one.
const detect = (): Promise<unknown> => engineCheck.detect().catch((e: unknown) => console.error('[engines]', e))
// The harness's own sign-in, in a terminal, with the variables that say which login it is.
function openLogin(engine: EngineId, vars: Record<string, string>): { opened: boolean; command: string } {
  const bin = engines[engine].path ?? ENGINES[engine].cli
  const sub = ENGINES[engine].login.split(' ').slice(1).join(' ')
  if (isWin) {
    // A new console window running a small script, its paths in the environment.
    openWindowsConsole(join(dataDir, 'login.cmd'), [`call "%TUCANO_CLI%" ${sub}`], { TUCANO_CLI: bin, ...vars })
    return { opened: true, command: `"${bin}" ${sub}` }
  }
  const q = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`
  const cmd = [...Object.entries(vars).map(([k, v]) => `${k}=${q(v)}`), q(bin), sub].filter(Boolean).join(' ')
  if (fake) return { opened: true, command: cmd } // test engines: nothing to sign into
  const term = terminalCommand(cmd, osOf(), onPath)
  // Its own process, so the terminal outlives the app if the person quits it mid-login.
  if (term) spawn(term.bin, term.args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
  return { opened: !!term, command: cmd }
}

// After a sign-in or an install in a terminal, the harness is checked again every few
// seconds until it shows up (for 10 minutes at most): it appears with no "Check again".
// Only that harness is checked, not all of them.
let watching: ReturnType<typeof setInterval> | undefined
let watched: EngineId | undefined
function watchEngine(engine: EngineId, done: (s: EngineStatus) => boolean): void {
  if (watching) clearInterval(watching)
  const until = Date.now() + 10 * 60_000
  const stop = (): void => (clearInterval(watching), (watched = undefined))
  watched = engine
  watching = setInterval(() => {
    if (done(engines[engine]) || Date.now() > until) return stop()
    void engineCheck.recheck(engine).catch((e: unknown) => console.error('[engines]', e))
  }, 4_000)
  watching.unref()
}

// Codex and Claude Code set up from the introduction, with no terminal (engine-setup.ts).
const engineSetup = new EngineSetup({
  dir: join(dataDir, 'engines'),
  os: osOf(),
  arch: process.arch,
  musl: () => existsSync('/lib/ld-musl-x86_64.so.1') || existsSync('/lib/ld-musl-aarch64.so.1'),
  fetch: (...a) => fetch(...a),
  untar: (archive, into) => new Promise((done, fail) => execFile('tar', ['-xzf', archive, '-C', into], { windowsHide: true }, (e) => (e ? fail(e) : done()))),
  spawn: (bin, args, env) => {
    // stdin stays open and unused: the sign-in finishes on the CLI's own callback, never on a pasted code.
    const p = spawn(bin, args, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const exit = new Promise<number>((done) => {
      p.on('error', () => done(1))
      p.on('exit', (code) => done(code ?? 1))
    })
    return { output: (on) => (p.stdout.on('data', (b: Buffer) => on(b.toString())), p.stderr.on('data', (b: Buffer) => on(b.toString()))), exit, kill: () => p.kill() }
  },
  status: (e) => engines[e],
  recheck: async (e) => (await engineCheck.recheck(e)).engines[e],
  env: (e) => (e === 'codex' ? codexEnv(codexHome) : { ...process.env, DISABLE_AUTOUPDATER: '1' }),
  // A setup from the introduction that failed or was cancelled (one that worked shows up as signed in).
  changed: () => {
    const now = engineSetup.current
    if (now && (now.state === 'error' || now.state === 'cancelled')) usageData.track('engine_connected', { engine: now.engine, method: 'subscription', result: now.state === 'error' ? 'failed' : 'cancelled' })
  }
})

// A harness's sign-in from the page or the phone, on a server: its login command in a terminal of the
// server's, the screen shown where the person is (login-terminal.ts). Linux only, through `script`;
// elsewhere the command is shown, to run in a terminal as before.
const loginTerminal = new LoginTerminal({
  spawn: (bin, args, env, size) => {
    if (!serverMode || osOf() !== 'linux' || !onPath('script')) return undefined
    const q = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`
    const line = `stty cols ${size.cols} rows ${size.rows} 2>/dev/null; exec ${[bin, ...args].map(q).join(' ')}`
    const p = spawn('script', ['-qfec', line, '/dev/null'], { env: { ...env, TERM: 'xterm-256color', COLUMNS: String(size.cols), LINES: String(size.rows) }, stdio: ['pipe', 'pipe', 'pipe'] })
    const exit = new Promise<number>((done) => {
      p.on('error', () => done(1))
      p.on('exit', (code) => done(code ?? 1))
    })
    p.stdin.on('error', () => {})
    return {
      write: (data) => void p.stdin.write(data),
      output: (on) => (p.stdout.on('data', (b: Buffer) => on(b.toString())), p.stderr.on('data', (b: Buffer) => on(b.toString()))),
      exit,
      kill: () => void p.kill()
    }
  },
  bin: (e) => engines[e].path ?? ENGINES[e].cli,
  env: (e, account) => {
    if (account) {
      const dir = accountDir(dataDir, account)
      return e === 'claude' ? { ...process.env, CLAUDE_CONFIG_DIR: dir, DISABLE_AUTOUPDATER: '1' } : e === 'antigravity' ? { ...process.env, HOME: dir } : codexEnv(dir, engines.codex.path)
    }
    return e === 'codex' ? codexEnv(codexHome, engines.codex.path) : e === 'cline' ? { ...process.env, ...clineLoginEnv(clineLogin) } : { ...process.env, DISABLE_AUTOUPDATER: '1' }
  },
  signedIn: async (e, account) => {
    if (!account) return (await engineCheck.recheck(e)).engines[e].loggedIn
    await checkAccounts(account)
    engineCheck.setAccounts(Object.fromEntries(accountLogins))
    emit({ type: 'settings', settings: settings() })
    return accountLogins.get(account)?.loggedIn === true
  },
  models: (e, account) => (account ? undefined : listed[e])
})

// The same steps with the test engines: no network, no CLI; the harness is "signed in" at the end.
function fakeSetup(engine: SetupEngine): SetupState {
  if (fakeSetupState?.state === 'running') return fakeSetupState
  const at = (s: SetupState, ms: number): void => void setTimeout(() => fakeSetupState?.state === 'running' && (fakeSetupState = s), ms)
  fakeSetupState = { engine, step: 'install', state: 'running', progress: 0 }
  at({ engine, step: 'install', state: 'running', progress: 0.45 }, 700)
  at({ engine, step: 'login', state: 'running', url: 'https://example.invalid/login' }, 1500)
  setTimeout(() => {
    if (fakeSetupState?.state !== 'running') return
    fakeSignedIn.add(engine)
    void engineCheck.recheck(engine).then(() => (fakeSetupState = { engine, step: 'login', state: 'done' }))
  }, 3200)
  return fakeSetupState
}
let fakeSetupState: SetupState | null = null

const gateway = new Gateway(join(dataDir, 'gateway.json'))
// The login shell's PATH comes before any CLI starts: harnesses, connectors and Docker are found on it.
// Then the CLIs the introduction installed, after the person's own.
// Traces start here too, so no reply runs before them. Off, this reads two variables and loads nothing.
// Only this process's environment configures them, never the login shell: an agent that can edit
// ~/.zshrc could otherwise send every conversation to a server of its own at the next launch.
// Where the environment doesn't, Settings › Connections › Traces does (src/core/traces-settings.ts).
const envTraces = tracesWanted(process.env, serverMode) ? otelConfig(otelEnv) : undefined
const tracesAbout = { workspaceId: process.env['TUCANO_WORKSPACE_ID'] ?? 'default', version: appVersion, mode: serverMode ? ('server' as const) : ('desktop' as const) }
// Read once and kept: only setTraces writes it, and a reply asks for it as it ends.
let tracesCache: StoredTraces | undefined
const storedTraces = (): StoredTraces => (tracesCache ??= { ...NO_TRACES, ...(JSON.parse(db.meta(TRACES_META) ?? '{}') as Partial<StoredTraces>) })
const TRACES_META = 'traces'
const TRACES_HEADERS = 'traces.headers'
const savedHeaders = async (): Promise<string> => (await secrets.get(TRACES_HEADERS).catch(() => undefined)) ?? ''
const tracesConfig = async (): Promise<OtelConfig | undefined> => {
  if (envTraces) return envTraces
  const s = storedTraces()
  return s.on && s.endpoint ? screenConfig(s, parseHeaders(await savedHeaders())) : undefined
}
const mayTraceTo = (endpoint: string, on: boolean): void => {
  const bad = endpointError(endpoint, on)
  if (bad) throw new UserError(bad)
}
const tracesView = (): TracesView => {
  const { on, endpoint, text } = storedTraces()
  return { on, endpoint, text, headers: db.getSecret(TRACES_HEADERS) !== undefined, ...(envTraces ? { fromEnv: pageOrigin(envTraces.url) ?? '' } : {}) }
}
// A save that changes only the text switch leaves the exporter as it is: the text is decided per reply.
let appliedTraces: string | undefined = 'none'
const applyTraces = async (): Promise<void> => {
  const config = await tracesConfig()
  const key = config ? JSON.stringify(config) : 'none'
  if (key === appliedTraces) return
  try {
    await reloadTelemetry(config, tracesAbout)
    appliedTraces = key
  } catch (e) {
    console.error('[telemetry]', e)
  }
}
const pathReady = (fake ? Promise.resolve() : adoptLoginShellPath().catch((e: unknown) => console.error('[path]', e)).then(() => void (process.env['PATH'] = engineSetup.withDirs(process.env['PATH'] ?? '')))).then(applyTraces)
// The harnesses are checked behind the window (it opens on the last check). What truly needs
// them (a reply, the memory, routines, a connection test) waits for this.
const enginesReady = pathReady.then(detect)
// The window waits only for the database, open by now, and the gateway.
const ready = gateway.start()

// A classifier's key, as the page sees it: saved or not. An install from before Settings ›
// Classifiers kept Jev's under the old name, and that one still counts.
const classifierKeySaved = (c: ClassifierConfig): boolean =>
  db.getSecret(classifierSecret(c.id)) !== undefined || (c.id === JEV_CLASSIFIER.id && db.getSecret(JEV_SECRET) !== undefined)
// A gateway of the person's own may take no key: with none saved it's called with '' (no header).
const classifierKeyOf = async (c: ClassifierConfig): Promise<string | undefined> =>
  (await secrets.get(classifierSecret(c.id))) ?? (c.id === JEV_CLASSIFIER.id ? await secrets.get(JEV_SECRET) : keyOptional(c) ? '' : undefined)
// The stored settings as the classifier helpers read them: whether Jev has a key lives in the secret
// store, and an install whose only trace of Jev is that key still gets its row.
const classifierSettings = (s: Omit<Settings, 'engines'> = db.getSettings(DEFAULTS)): Omit<Settings, 'engines'> => ({ ...s, jevKey: classifierKeySaved(JEV_CLASSIFIER) })
// A key removed takes the router off that classifier, as removing Jev's always has: the channel goes
// back to the router's model instead of failing on every message. Other jobs stay chosen, and idle.
const stopRoutingOn = (id: string): void => {
  const s = classifierSettings()
  const { routing, ...others } = classifierJobsOf(s)
  if (routing === id) db.setSettings({ classifierJobs: others, ...(s.routerModel === JEV_MODEL ? { routerModel: 'haiku' } : {}) })
}
// Checks a patch's classifiers and returns the rows it removes, whose keys go with them. A router
// left on the old 'jev' value with no classifier serving it goes back to a model it can run.
const settleClassifiers = (patch: Partial<Settings>): ClassifierConfig[] => {
  if (patch.classifiers === undefined && patch.classifierJobs === undefined) return []
  const stored = classifierSettings()
  const before = classifierList(stored)
  const list = patch.classifiers === undefined ? before : cleanClassifiers(patch.classifiers, before)
  if (patch.classifiers !== undefined) patch.classifiers = list
  const gone = before.filter((c) => !list.some((x) => x.id === c.id))
  if (patch.classifierJobs !== undefined) patch.classifierJobs = cleanClassifierJobs(patch.classifierJobs, list)
  else if (gone.length && stored.classifierJobs) patch.classifierJobs = cleanClassifierJobs(stored.classifierJobs, list)
  const next = { ...stored, ...patch }
  if (next.routerModel === JEV_MODEL && !classifierFor(next, 'routing')) patch.routerModel = 'haiku'
  return gone
}

const settings = (): Settings => {
  const s = db.getSettings(DEFAULTS)
  setLang(s.language)
  const stored = classifierSettings(s)
  const classifiers = classifierList(stored)
  return {
    ...s,
    classifiers,
    classifierJobs: classifierJobsOf(stored),
    classifierKeys: Object.fromEntries(classifiers.map((c) => [c.id, classifierKeySaved(c)])),
    engines: withChoice({ ...engines, endpoint: endpointStatus(s.endpoint) }, s.harnesses),
    ...(s.endpoint ? { endpoint: { ...s.endpoint, hasKey: db.getSecret(ENDPOINT_SECRET) !== undefined } } : {}),
    jevKey: classifiers.some((c) => c.provider === 'typesafe' && classifierKeySaved(c)),
    telegram: telegram?.info(),
    accounts: (s.accounts ?? []).map((a) => ({ ...a, ...accountLogins.get(a.id) })),
    ...telemetryView(s)
  }
}
// The usage data's switch as the screens show it: whether it's on now, and what keeps it off if anything.
function telemetryView(s: Omit<Settings, 'engines'>): Pick<Settings, 'telemetryOn' | 'telemetryLock'> {
  const lock = usageLock()
  return { telemetryOn: consentOf(s.telemetry, process.env, s.onboarding?.done) === 'on', ...(lock ? { telemetryLock: lock } : {}) }
}

// More logins of Claude Code, Codex and Antigravity (Settings › Accounts): each in its own folder, checked with
// the CLI's own status when the harnesses are, and every few seconds after a sign-in.
const accountLogins = new Map<string, { loggedIn: boolean; detail?: string }>(Object.entries(engineCheck.current.accounts ?? {}))
const savedAccounts = (): Account[] => (db.getSettings(DEFAULTS).accounts ?? []).map(({ id, engine, name }) => ({ id, engine, name }))
// `only`: that account; `engine`: that harness's accounts.
async function checkAccounts(only?: string, engine?: EngineId): Promise<void> {
  await Promise.all(
    savedAccounts()
      .filter((a) => (!only || a.id === only) && (!engine || a.engine === engine))
      .map(async (a) => {
        const bin = engines[a.engine].path
        if (fake) accountLogins.set(a.id, { loggedIn: true, detail: L('core.index.testEngine') })
        else accountLogins.set(a.id, bin ? await accountStatus(a.engine, bin, accountDir(dataDir, a.id)) : { loggedIn: false })
      })
  )
}
let watchingAccount: NodeJS.Timeout | null = null
function watchAccount(id: string): void {
  if (watchingAccount) clearInterval(watchingAccount)
  const until = Date.now() + 10 * 60_000
  watchingAccount = setInterval(() => {
    if (accountLogins.get(id)?.loggedIn || Date.now() > until || !savedAccounts().some((a) => a.id === id)) return void clearInterval(watchingAccount!)
    void checkAccounts(id).then(() => {
      engineCheck.setAccounts(Object.fromEntries(accountLogins))
      emit({ type: 'settings', settings: settings() })
    })
  }, 4_000)
  watchingAccount.unref()
}


// The subscriptions' windows the CLIs tell when asked, read again when the usage page asks (it does
// when it opens and after each reply), at most once a minute: Codex's usual login, on a ChatGPT plan,
// each added Codex account that's signed in (one on an API key has no windows, and keeps none), and
// OpenCode Go's. Claude Code's come with its replies.
let planQuotasAt = 0
function refreshPlanQuotas(): void {
  if (Date.now() - planQuotasAt < 60_000) return
  planQuotasAt = Date.now()
  if (engines.opencode.installed && engines.opencode.loggedIn) {
    void engineImpls.opencode.planUsage?.().then((opencodeQuota) => {
      if (!opencodeQuota) return
      db.setSettings({ opencodeQuota })
      emit({ type: 'settings', settings: settings() })
    }, () => {})
  }
  const s = engines.codex
  if (s.loggedIn && s.route === 'plan') {
    void engineImpls.codex.planUsage?.().then((codexQuota) => {
      if (!codexQuota) return
      db.setSettings({ codexQuota })
      emit({ type: 'settings', settings: settings() })
    }, () => {})
  }
  for (const a of savedAccounts().filter((x) => x.engine === 'codex' && accountLogins.get(x.id)?.loggedIn)) {
    void engineImpls.codex.planUsage?.(accountDir(dataDir, a.id)).then((q) => {
      if (q) saveAccountQuota(a.id, q)
    }, () => {})
  }
}

// An added login's windows, kept while the account is.
function saveAccountQuota(id: string, q: CodexQuota): void {
  if (!savedAccounts().some((a) => a.id === id)) return
  db.setSettings({ accountQuotas: { ...(db.getSettings(DEFAULTS).accountQuotas ?? {}), [id]: q } })
  emit({ type: 'settings', settings: settings() })
}

// A harness that moved since it was found (an update to another folder) is looked for again.
function moved(id: EngineId): Parameters<typeof relocating>[1] {
  return { path: () => engines[id].path, label: ENGINES[id].label, redetect: () => detect().then(() => undefined) }
}

const engineImpls: Record<EngineId, Engine> = tracedEngines<EngineId>(fake
  ? { claude: fakeEngine('claude'), codex: fakeEngine('codex'), opencode: fakeBrokenOpencode ? { ...fakeEngine('opencode'), async *run() { yield { type: 'error' as const, message: OPENCODE_CRASH } } } : fakeEngine('opencode'), pi: fakeBrokenPi ? { ...fakeEngine('pi'), async *run() { yield { type: 'error' as const, message: PI_EXPIRED } } } : fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
  : {
      claude: relocating(claudeEngine(() => engines.claude.path, async () => quietClaude(userProvider())), moved('claude')),
      codex: relocating(codexEngine(() => engines.codex.path, codexHome, loginEnv, async () => quietCodex(userCodexProvider())), moved('codex')),
      opencode: relocating(opencodeEngine(() => engines.opencode.path, join(dataDir, 'opencode-home'), loginEnv, () => engines.opencode.version), moved('opencode')),
      pi: relocating(piEngine(() => engines.pi.path, join(dataDir, 'pi'), loginEnv, () => engines.pi.version), moved('pi')),
      antigravity: relocating(antigravityEngine(() => engines.antigravity.path, antigravityAppDir(dataDir), loginEnv), moved('antigravity')),
      cursor: relocating(cursorEngine(() => engines.cursor.path, cursorAppDir(dataDir), loginEnv, () => listed.cursor ?? []), moved('cursor')),
      grok: relocating(grokEngine(() => engines.grok.path, loginEnv), moved('grok')),
      cline: relocating(clineEngine(() => engines.cline.path, clineDir, loginEnv), moved('cline')),
      hermes: relocating(hermesEngine(() => engines.hermes.path, hermesAppDir(), loginEnv), moved('hermes')),
      endpoint: endpointEngine(endpointTarget),
      copilot: relocating(copilotEngine(() => engines.copilot.path, copilotAppDir(dataDir), loginEnv), moved('copilot')),
      dsh: relocating(dshEngine(() => engines.dsh.path, dshAppDir(dataDir), loginEnv), moved('dsh'))
    })

// A command in the login shell, where SSO tools live; what it prints, trimmed.
// Windows has no login shell: the same shell agents' commands use (Git Bash, or cmd.exe).
const runHelper = (cmd: string): Promise<string | undefined> => {
  const sh = isWin ? shellCommand(cmd) : { file: loginShell(), args: ['-lc', cmd], verbatim: false, env: process.env }
  return new Promise((resolve) => execFile(sh.file, sh.args, { timeout: 30_000, env: sh.env, windowsHide: true, windowsVerbatimArguments: sh.verbatim }, (err, out) => resolve(err ? undefined : String(out).trim() || undefined)))
}

// The MCP servers in the harnesses' own setup, and which are already connectors (same address).
async function foundMcps(): Promise<FoundMcp[]> {
  const env = { ...process.env, ...(await loginEnv()) }
  const have = new Set(connectors.list().map((c) => (c.kind === 'remote' ? `url:${(c.url ?? '').replace(/\/+$/, '')}` : `cmd:${[c.command, ...(c.args ?? [])].join(' ')}`)))
  // This Tucano's own MCP entry (Configurações › Harnesses) is no connector for itself.
  const own = mcpInfo().url
  return harnessMcps({}, env)
    .filter((m) => !own || m.address.replace(/\/+$/, '') !== own)
    .map((m) => ({ ...m, added: have.has(m.key) }))
}

// Where a harness on a gateway sends its requests, and with which key, as its own config says.
// The address in OpenAI's format the agents run on with no harness, and its key (a secret: it never
// reaches the window). Unset until someone saves one in Settings › Models.
const ENDPOINT_SECRET = 'endpoint:key'
// An endpoint has no program to install and no login: what a phone from before it asks of it.
const NOTHING_TO_INSTALL = (): string => L('core.index.endpointHasNothingToInstall')
async function endpointTarget(): Promise<EndpointTarget | undefined> {
  const e = db.getSettings(DEFAULTS).endpoint
  if (!e?.baseUrl) return undefined
  const key = await secrets.get(ENDPOINT_SECRET)
  return { baseUrl: e.baseUrl, ...(key ? { key } : {}) }
}
// How it shows among the harnesses: there once it has an address, usable once a model is picked.
function endpointStatus(e: Settings['endpoint']): EngineStatus {
  if (!e?.baseUrl) return { installed: false, loggedIn: false }
  let host = e.baseUrl
  try {
    host = new URL(e.baseUrl).host
  } catch {
    // shown as typed
  }
  const n = e.models.length
  return { installed: true, loggedIn: n > 0, route: 'endpoint', gateway: host, account: `${host} · ${n === 1 ? L('core.index.n1Model') : L('core.index.nModels', { n })}` }
}
// What each harness lists, the endpoint's picked models with them.
const allListed = (): Partial<Record<EngineId, string[]>> => {
  const e = db.getSettings(DEFAULTS).endpoint
  return e?.models.length ? { ...listed, endpoint: e.models } : listed
}

async function gatewayTarget(engine: EngineId): Promise<{ baseUrl: string; key?: string } | undefined> {
  if (engine === 'claude') {
    const c = userProvider()
    const baseUrl = c.env['ANTHROPIC_BASE_URL']
    if (!baseUrl) return undefined
    return { baseUrl, key: c.env['ANTHROPIC_AUTH_TOKEN'] || c.env['ANTHROPIC_API_KEY'] || (c.apiKeyHelper ? await runHelper(c.apiKeyHelper) : undefined) }
  }
  if (engine !== 'codex') return undefined
  const x = userCodexProvider()
  if (!x.baseUrl) return undefined
  const shell = await loginEnv()
  return { baseUrl: x.baseUrl, key: x.envNames.filter((n) => n !== 'OPENAI_BASE_URL').map((n) => shell[n]).find(Boolean) }
}
const gatewayLists = new Map<EngineId, Promise<{ models: string[]; error?: string }>>()

// ---------- ports ----------

// Each port is a person's (a desktop's one window is the owner's); events go through what each may see.
const hub = new Hub<MessagePortMain>(people, db)
// The conversation each person has open: what arrives there is read already.
const viewing = new Map<string, string | null>()
let closing = false
type Ctx = { person: Person; device?: string; via?: string } // device: the hash of the key a server's page signed in with; via: a harness key's name (src/core/mcp.ts)
const ownerCtx = (): Ctx => ({ person: db.owner() })
// What the workspace switcher shows of this workspace: its name, whether it's paused, and two
// counts. Coalesced: a reply streaming updates its message many times a second.
let summaryTimer: NodeJS.Timeout | undefined
let lastSummary = ''
function workspaceSummary(): void {
  if (serverMode) return // a server has no switcher to tell, and counting reads every conversation
  summaryTimer ??= setTimeout(() => {
    summaryTimer = undefined
    const current = db.getSettings(DEFAULTS)
    // The owner's counts: the switcher is on the desktop, the owner's app.
    const owner = db.owner()
    const unread = db.conversations(owner.id).filter((c) => people.canSeeConversation(owner, c)).reduce((n, c) => n + (c.unread ?? 0), 0)
    const summary = { type: 'workspace-summary', name: workspaceLabel(current), paused: !!current.paused, unread, approvals: db.pendingApprovals() }
    const wire = JSON.stringify(summary)
    if (wire !== lastSummary) process.parentPort.postMessage(summary)
    lastSummary = wire
  }, 250)
}
// The requests' short titles (the board's cards), made once a reply starts on them.
let titles: Titles | undefined
function emit(event: CoreEvent): void {
  // The last words of a reply whose message was deleted while it ran: no page hears of it again.
  if ((event.type === 'message' && db.messageDeleted(event.message)) || ((event.type === 'delta' || event.type === 'thinking') && db.messageDeleted(event))) return
  if (event.type === 'message' || event.type === 'delta') followScreen(event)
  const more = event.type === 'message' && db.recordActivity(event.message, viewing)
  hub.emit(event)
  if (event.type === 'message') titles?.forReply(event.message)
  if (event.type === 'message') nameTucaConversation(event.message)
  if (event.type === 'message') bringThreadBack(event.message)
  // An approval asked or decided changes what waits on its deciders.
  if (event.type === 'approval') hub.emit({ type: 'inbox' })
  toPhone(event)
  // A new unread one: the sidebar's count goes up (each person's own).
  const conversation = more ? db.conversation(event.message.conversationId) : undefined
  if (conversation) hub.emit({ type: 'conversation', conversation })
  if (['message', 'conversation', 'conversation_removed', 'approval', 'settings'].includes(event.type)) workspaceSummary()
}

// A thread set aside comes back when something new is said in it, or when an agent there needs someone. What was
// already under way when it was set aside (a reply ending well) leaves it where it is.
function bringThreadBack(m: Message): void {
  if (!m.threadId || m.author.kind === 'system') return
  const archivedAt = db.message(m.threadId)?.threadArchivedAt
  if (!archivedAt || (m.at <= archivedAt && m.run?.status !== 'waiting_input' && m.run?.status !== 'waiting_approval')) return
  db.setThreadArchived(m.threadId, null)
  emit({ type: 'message', message: db.message(m.threadId)! })
}

// The phone gets each new approval and question as it happens (spec §19).
let telegram: Telegram | undefined
const sentToPhone = new Set<string>()
function toPhone(e: CoreEvent): void {
  // The phone is the owner's: only what the owner may see reaches it.
  if (!telegram || (e.type !== 'approval' && e.type !== 'message') || !people.eventFor(e, db.owner())) return
  const name = (id: string): string => db.agent(id)?.name ?? L('core.index.agent')
  if (e.type === 'approval' && e.approval.state === 'pending' && !sentToPhone.has(e.approval.id)) {
    sentToPhone.add(e.approval.id)
    void telegram.approvalAsked(e.approval, name(e.approval.agentId))
  } else if (e.type === 'message' && e.message.author.kind === 'agent' && isNewQuestion(e.message) && !sentToPhone.has(e.message.id) && forOwner(e.message.id)) {
    sentToPhone.add(e.message.id)
    const conv = db.conversation(e.message.conversationId)
    void telegram.questionAsked(e.message, name(e.message.author.id), conv?.kind === 'channel' ? `#${conv.name}` : L('core.index.inTheDm'))
  }
}

// A question the owner answers: theirs (or one from before questions were kept).
const forOwner = (messageId: string): boolean => {
  const q = db.question(messageId)
  return !q || (q.confirm === 'pending' ? q.requestedBy : q.askedTo) === db.ownerId()
}

// The phones that gave this Tucano a push handle get the same notification while the app is closed.
// The test engines never reach the relay.
const push = new Push({
  url: fake ? undefined : pushUrl(),
  targets: (to) => db.pushTargets(to),
  gone: (hash) => db.dropKeyPush(hash)
})

// "Enviar feedback" and the sidebar's surveys, through tucano.sh (core/feedback.ts). install.json lives in
// the desktop's data folder, for every workspace (TUCANO_INSTALL_DIR, set by src/main); a server keeps its own.
const installDir = process.env['TUCANO_INSTALL_DIR'] || dataDir
const feedback = new Feedback({ url: feedbackUrl(), dir: installDir, version: appVersion, fresh: db.created && installDir === dataDir, os: osOf() })

// Desktop notification, and the same on the phone.
// `fullText`: the whole reply, for the phone; `page`: a click opens that screen instead of a conversation.
// `to`: the people it's for; unset, everyone (but a DM's news only ever reaches its person).
const notifyAll = (title: string, shortText: string, conversationId?: string, fullText?: string, more: { kind?: 'approval'; page?: 'skills'; threadId?: string; to?: string[] } = {}): void => {
  const to = notifyTo(conversationId, more.to)
  toMain({ type: 'notify', title, body: shortText, conversationId, ...more, ...(to ? { to } : {}), sound: settings().sounds !== false })
  void push.send({ title, body: shortText, ...(conversationId ? { conversationId } : {}), ...(more.threadId ? { threadId: more.threadId } : {}), ...(more.kind ? { kind: more.kind } : {}) }, to)
  if (!to || to.includes(db.ownerId())) void telegram?.notice(title, fullText ?? shortText)
}
function notifyTo(conversationId: string | undefined, to: string[] | undefined): string[] | undefined {
  const c = conversationId ? db.conversationOwner(conversationId) : undefined
  const dm = c && dmOwner(c, db.ownerId())
  if (dm) return to ?? [dm]
  // A closed channel's news is its people's: never past them, whoever it was meant for.
  if (c?.people) return to ? to.filter((id) => inChannel(c, id)) : c.people.map((p) => p.id)
  return to
}

// Asks the main process to do what only it can: open the browser or a folder, show a notification.
type ToMain =
  | { type: 'node'; info: NodeInfo; device?: string } // what this computer lends, for the server's own page (src/main/lending.ts)
  | { type: 'node-folder-result'; id: string; error?: string }
  | { type: 'theme'; theme: Settings['theme']; initial?: boolean }
  | { type: 'ready' }
  | { type: 'open'; url: string }
  | { type: 'open_path'; path: string }
  | { type: 'open_local'; path: string; how: 'open' | 'reveal' }
  | { type: 'save_artifact'; path: string } // a copy of an artifact's file, where the person picks
  | { type: 'wiki_dir'; path: string } // the wiki's folder, which the app may open
  | { type: 'restart' } // a server: start again, to restore a backup (src/server)
  | { type: 'notify'; title: string; body: string; conversationId?: string; threadId?: string; messageId?: string; kind?: 'approval' | 'question' | 'done'; page?: 'skills'; sound?: boolean; to?: string[] } // messageId: a click goes to it; to: the people it's for (a server delivers it only to them); unset: everyone
  | { type: 'auth-result'; id: string; person?: Person; removed?: true } // removed: a key of someone removed since
  | { type: 'join-result'; id: string; data: { key?: string; person?: Person; error?: string } }
  | { type: 'device-key-result'; id: string; data: { key?: string; person?: Person } }
  | { type: 'mcp-result'; id: string; data: McpHttpOut }
  | { type: 'server-view-result'; data: ServerView }
  | { type: 'hook-result'; id: string; data: { status: number; text: string } }
  | { type: 'whatsapp-webhook-result'; id: string; data: { status: number; body: string } }
  | { type: 'person-removed'; id: string }
  | { type: 'person-changed'; id: string } // a role changed: the server forgets what it remembered of them
  | { type: 'login_item'; open: boolean }
  | { type: 'dock'; hide: boolean }
  | { type: 'holiday'; on: boolean } // the Christmas decoration's switch: the Dock's icon wears the hat too
  | { type: 'busy'; busy: boolean }
  | { type: 'lang'; lang: Lang }
  | { type: 'usage-pending'; any: boolean } // usage data waits to leave: the app gives it a second when it quits
  | { type: 'usage-flushed' }
const toMain = (msg: ToMain): void =>
  process.parentPort.postMessage(msg)
// The menu is the main process's: it follows the language picked here.
toMain({ type: 'lang', lang: db.getSettings(DEFAULTS).language })
if (!serverMode && defaultWorkspace) toMain({ type: 'theme', theme: db.getSettings(DEFAULTS).theme, initial: true })
if (!serverMode && defaultWorkspace) toMain({ type: 'dock', hide: !!db.getSettings(DEFAULTS).menuBarOnly })
if (!serverMode && defaultWorkspace) toMain({ type: 'holiday', on: db.getSettings(DEFAULTS).holidayDecor !== false })

// ---------- usage data (src/core/usage-telemetry.ts, docs/telemetry.md) ----------

// Only when the owner said yes, and only numbers and choices from closed lists. A server Tucano Pro runs
// says so with TUCANO_TELEMETRY_DEFAULT=on (on unless turned off, as its terms say).
const usageSurface: Surface = !serverMode ? 'desktop' : process.env['TUCANO_TELEMETRY_DEFAULT']?.trim().toLowerCase() === 'on' ? 'pro' : 'server'
const usageTransportNow = usageTransport(process.env, { packaged: !fake && (serverMode || process.env['TUCANO_PACKAGED'] === '1'), secret: BUILD_SECRET })
knowControls(usageControls)
const usageData = new UsageTelemetry({
  consent: () => {
    const s = db.getSettings(DEFAULTS)
    return consentOf(s.telemetry, process.env, s.onboarding?.done)
  },
  session: usageLook,
  store: { get: (k) => db.meta(k), set: (k, v) => db.setMeta(k, v) },
  personId: (person) => db.telemetryId(person),
  forgetPeople: () => db.resetTelemetryIds(),
  about: { surface: usageSurface, version: appVersion, os: osOf() },
  transport: usageTransportNow,
  // The desktop waits for what's queued (a second at most) before it closes this process.
  pending: (any) => void (!serverMode && toMain({ type: 'usage-pending', any }))
})
usageData.start()
// The panels tucano.sh has for the app, each matched here (core/panels.ts).
const panels = new Panels({
  url: feedbackUrl(),
  dir: installDir,
  version: appVersion,
  fresh: db.created && installDir === dataDir,
  os: osOf(),
  surface: usageSurface,
  facts: () => db.panelFacts(!serverMode),
  track: (what, panel, step) => usageData.track('panel', { what, panel, ...(step ? { step } : {}) }, db.ownerId())
})
// A start after one that didn't end well (the app crashed, the computer lost power): said once, here.
const RUNNING_MARK = join(dataDir, 'usage-running')
if (existsSync(RUNNING_MARK)) usageData.track('unclean_exit')
try {
  writeFileSync(RUNNING_MARK, String(Date.now()))
} catch {}
// The app is closing on purpose: the next start isn't after a crash.
const cleanQuit = (): void => rmSync(RUNNING_MARK, { force: true })
// The first start of a new version.
{
  const before = db.meta('telemetry.version')
  if (before && appVersion && before !== appVersion) usageData.track('app_updated', { from_version: before, to_version: appVersion })
  if (appVersion) db.setMeta('telemetry.version', appVersion)
}
// An error a person was shown, by its kind (never its text).
const usageError = (area: 'turn' | 'action' | 'connector' | 'engine', e: unknown, person?: string, action?: string): void => usageData.track('error_shown', { area, code: errorKind(e), ...(action ? { action } : {}) }, person)
// A person did something, by the name of the call and nothing it carried; the same thing again within a minute (a
// page that saves as it's typed) is one. A change of settings says which ones, never to what.
const DID_EVERY_MS = 60_000
const lastDid = new Map<string, number>()
function usageDid(person: Person, method: Method, params: unknown): void {
  try {
    const settingsChanged = method === 'updateSettings'
    if ((!settingsChanged && !COUNTED[method]) || !usageData.on) return
    const once = (what: string): boolean => {
      const key = `${person.id}:${what}`
      const now = Date.now()
      if (now - (lastDid.get(key) ?? 0) < DID_EVERY_MS) return false
      lastDid.set(key, now)
      return true
    }
    if (!settingsChanged) return void (once(method) && usageData.track('action_done', { action: method }, person.id))
    const patch = (params as { patch?: Record<string, unknown> } | null)?.patch ?? {}
    for (const setting of USAGE_SETTINGS) if (Object.hasOwn(patch, setting) && once(`setting:${setting}`)) usageData.track('setting_changed', { setting }, person.id)
  } catch {} // the call went through: counting it never gets in its way
}
// How the app looks to a person, and the way they last came in (the desktop, a browser, a phone).
const cameBy = new Map<string, Client>()
function usageLook(id: string): Record<string, unknown> {
  const person = db.person(id)
  if (!person) return {}
  const s = people.settingsFor(person, db.getSettings(DEFAULTS) as Settings)
  const mode = s.viewMode ?? 'completo'
  // Leve wears no look.
  return { client: cameBy.get(id), mode, lang: s.language, theme: s.theme, ...(mode === 'completo' ? { skin: s.skin ?? DEFAULT_SKIN } : {}) }
}
// The first time today a person opens a window (or the phone) on this Tucano.
function usageOpened(person: Person, data: unknown): void {
  const said = (data as { client?: unknown } | null | undefined)?.client
  cameBy.set(person.id, CLIENTS.includes(said as Client) ? (said as Client) : serverMode ? 'unknown' : 'desktop')
  if (usageData.firstToday(`open:${person.id}`)) usageData.track('app_opened', usageLook(person.id), person.id)
}
// A person picked another look: apart from the one an install starts in, which app_opened counts too.
function usageSkin(person: Person, skin: unknown): void {
  const now = people.settingsFor(person, db.getSettings(DEFAULTS) as Settings).skin ?? DEFAULT_SKIN
  if (typeof skin === 'string' && skin !== now) usageData.track('skin_chosen', { skin }, person.id)
}
// A person did something here: wrote, decided an approval, answered a question.
function usageAction(person: string | undefined, kind: 'message' | 'approval' | 'answer', where: 'dm' | 'channel' | 'thread' | 'telegram' | 'other', attachments: { name: string; mime?: string }[] = []): void {
  usageData.track('person_action', { kind, where, attachment_kinds: attachments.map((a) => attachmentKind(a.name, a.mime)) }, person)
}
// The agents that haven't answered yet, kept here until they do: whether a new one got to its first reply is the end
// of making one. Only that it did, and how long it took, is told; which agent stays here.
const NEW_AGENTS = 'telemetry.newAgents'
type NewAgent = { at: number; source: string; failed?: boolean }
const newAgents = {
  read(): Record<string, NewAgent> {
    try {
      const kept = JSON.parse(db.meta(NEW_AGENTS) ?? '{}') as unknown
      return kept && typeof kept === 'object' && !Array.isArray(kept) ? (kept as Record<string, NewAgent>) : {}
    } catch {
      return {}
    }
  },
  write: (all: Record<string, NewAgent>): void => db.setMeta(NEW_AGENTS, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200)))),
  add(id: string, source: string): void {
    if (usageData.consent !== 'off') this.write({ ...this.read(), [id]: { at: Date.now(), source } })
  },
  // Its first reply, or the first that failed before any went well: each told once.
  replied(id: string, status: 'done' | 'error' | 'stopped', about: Record<string, unknown>, person?: string): void {
    const all = this.read()
    const made = all[id]
    if (!made || status === 'stopped' || (status === 'error' && made.failed)) return
    if (status === 'done') delete all[id]
    else made.failed = true
    this.write(all)
    usageData.track('agent_first_reply', { ...about, status, source: made.source, since_ms: Date.now() - made.at }, person)
  }
}
// An agent made here: on which harness and model, with which computer, and how it came to be.
function usageAgent(agent: Agent, source: 'tuca' | 'manual' | 'import' | 'template', person?: string): void {
  newAgents.add(agent.id, source)
  usageData.track('agent_created', { engine: modelInfo(agent.modelId)?.engine, model: modelForUsage(agent.modelId), model_name: modelNameOf(agent.modelId), computer: !agent.computer ? 'none' : agent.computerKind === 'mac' ? 'mac' : 'linux', source }, person)
}
// Agents an import brought: whatever wasn't here before it.
function usageImported(before: Set<string>, person: string): void {
  for (const a of db.agents()) if (!before.has(a.id) && a.kind !== 'tuca') usageAgent(a, 'import', person)
}
// A connector added: which one of the catalog's (any other is 'custom', never its name or address), and whether it went.
function usageConnector<T>(type: string | undefined, ctx: { person: Person }, adding: Promise<T>): Promise<T> {
  return adding.then(
    (made) => (usageData.track('connector_added', { type: type ?? 'custom', result: 'ok' }, ctx.person.id), made),
    (e: unknown) => {
      usageData.track('connector_added', { type: type ?? 'custom', result: 'failed' }, ctx.person.id)
      throw e
    }
  )
}
// A longer piece of work at rest: only the kind that gets a card of its own (worthFollowing), so what is opened of it
// can be read against how many there were. In counts: never what it was about, or which files.
function usageWork(job: { id: string; createdAt: number }): void {
  try {
    if (!usageData.on) return
    const replies = db.repliesOfJob(job.id, job.createdAt)
    const delegations = replies.flatMap((m) => m.run?.delegations ?? []).flatMap((d) => db.delegation(d.id) ?? [])
    const view = workView({
      job: job.id,
      replies,
      delegations,
      artifacts: replies.flatMap((m) => db.artifactsOf(m.id)),
      titleOf: () => '',
      waitsOnPerson: () => false
    })
    if (!view || view.state === 'working' || !worthFollowing(view, Date.now())) return
    const made = madeIn(view)
    const time = timeOf(view, view.endedAt ?? Date.now())
    const asked = db.message(job.id)
    usageData.track(
      'work_done',
      {
        status: view.state === 'failed' ? 'error' : view.state === 'stopped' ? 'stopped' : 'done',
        duration_ms: time.worked,
        waited_ms: time.waited,
        agents: view.crew.length,
        subjects: subjectsOf({ replies, delegations, live: false, waitsOnPerson: () => false }).length,
        stages: view.stages.length,
        files: made.files,
        lines: made.adds + made.dels,
        pictures: view.stages.reduce((n, s) => n + s.images.length, 0),
        left_running: replies.reduce((n, m) => n + (m.run?.background?.length ?? 0), 0),
        copies: replies.reduce((n, m) => n + (m.run?.steps ?? []).filter((s) => s.tool === WORK_COPY.name && s.status === 'done').length, 0)
      },
      asked?.author.kind === 'person' ? asked.author.id : undefined
    )
  } catch (e) {
    console.error('[usage] work', e instanceof Error ? e.message : e)
  }
}
// Once a day: the computer it runs on, by what it is sold as (usage-hardware.ts), never by its own name.
function usageComputer(): void {
  if (!usageData.firstToday('computer')) return
  const all = cpus()
  usageData.track('computer_daily', { os_version: systemForUsage(osOf(), release()), arch: arch(), chip: all[0]?.model ?? '', cores: all.length, memory_gb: memoryForUsage(totalmem()) })
}
// Once a day: how big this Tucano is, in counts.
function usageInventory(): void {
  try {
    if (!usageData.firstToday('inventory')) return
    const owner = db.owner()
    usageData.track('inventory_daily', {
      agents: db.agents().filter(isTeam).length,
      channels: db.conversations(owner.id).filter((c) => c.kind === 'channel' && !c.archived).length,
      routines_enabled: db.routines().filter((r) => r.enabled).length,
      connectors: db.connectors().length,
      skills: db.skills().filter((k) => k.state === 'active').length,
      people: db.people().length,
      workspaces: Number(process.env['TUCANO_WORKSPACES']) || 1,
      mode: db.getSettings(DEFAULTS).viewMode ?? 'completo'
    })
  } catch (e) {
    console.error('[usage] inventory', e instanceof Error ? e.message : e)
  }
}
setInterval(() => (usageInventory(), usageComputer()), 60 * 60_000).unref()
const placeOf = (conversationId: string, threadId?: string): 'dm' | 'channel' | 'thread' => (threadId ? 'thread' : db.conversationOwner(conversationId)?.kind === 'channel' ? 'channel' : 'dm')
const usagePlaceOfMessage = (messageId: string): 'dm' | 'channel' | 'thread' | 'other' => {
  const m = db.message(messageId)
  return m ? placeOf(m.conversationId, m.threadId) : 'other'
}

// Screenshots use Electron's Chromium, which lives in the main process.
const shots = new Map<string, { resolve: (b: Buffer) => void; reject: (e: Error) => void }>()
// Agents' browsers too (spec §24).
const pages = new Map<string, { resolve: (r: BrowserReply) => void; reject: (e: Error) => void }>()
process.parentPort.on('message', (e) => {
  const r = e.data as { type?: string; id: string; data?: unknown; error?: string; awake?: boolean; agentId?: string; shown?: boolean; conversationId?: string | null; targetDir?: string; name?: string; about?: unknown; email?: unknown; replace?: boolean; device?: unknown; lang?: unknown; theme?: unknown; paused?: unknown; parts?: unknown; path?: unknown; person?: unknown; key?: unknown; code?: unknown; label?: unknown; artifact?: unknown; app?: unknown; port?: unknown; doc?: unknown; v?: unknown; on?: unknown } | undefined
  if (r?.type === 'flush-traces') return void (cleanQuit(), flushTelemetry())
  // The app is quitting: what usage data is queued gets a second, then the app goes on closing.
  if (r?.type === 'usage-flush') {
    cleanQuit()
    return void usageData.quit().finally(() => toMain({ type: 'usage-flushed' }))
  }
  if (r?.type === 'workspace-pause') {
    try {
      if (closing || typeof r.paused !== 'boolean') throw new Error('Workspace cannot change pause state right now')
      api.updateSettings({ patch: { paused: r.paused } }, ownerCtx())
      process.parentPort.postMessage({ type: 'workspace-paused' })
    } catch (error) {
      process.parentPort.postMessage({ type: 'workspace-paused', error: error instanceof Error ? error.message : String(error) })
    }
    return
  }
  if (r?.type === 'workspace-rename') {
    try {
      if (closing || typeof r.name !== 'string') throw new Error('Workspace cannot be renamed right now')
      api.updateSettings({ patch: { workspaceLabel: r.name } }, ownerCtx())
      process.parentPort.postMessage({ type: 'workspace-renamed' })
    } catch (error) {
      process.parentPort.postMessage({ type: 'workspace-renamed', error: error instanceof Error ? error.message : String(error) })
    }
    return
  }
  // The tray's Show in Dock (a Mac): the same setting as Settings › General › Menu bar only.
  if (r?.type === 'menu-bar-only' && typeof r.on === 'boolean') {
    api.updateSettings({ patch: { menuBarOnly: r.on } }, ownerCtx())
    return
  }
  if (r?.type === 'workspace-theme' && isTheme(r.theme)) {
    db.setSettings({ theme: r.theme })
    emit({ type: 'settings', settings: settings() })
    return
  }
  if (r?.type === 'duplicate-workspace') {
    try {
      if (closing || !r.targetDir || !r.name) throw new Error('Workspace cannot be duplicated right now')
      mkdirSync(r.targetDir, { recursive: true, mode: 0o700 })
      db.duplicateTo(join(r.targetDir, 'tucano.db'), r.name, r.parts === undefined ? undefined : workspaceParts(r.parts), wiki.dir)
      process.parentPort.postMessage({ type: 'workspace-duplicated' })
    } catch (error) {
      process.parentPort.postMessage({ type: 'workspace-duplicated', error: error instanceof Error ? error.message : String(error) })
    }
    return
  }
  // The workspace whose folder held this wiki is being deleted: the folder moved here.
  if (r?.type === 'wiki-relocate') {
    void Promise.resolve()
      .then(() => api.setWikiDir({ dir: typeof r.path === 'string' ? r.path : '' }, ownerCtx()))
      .then(
        () => process.parentPort.postMessage({ type: 'wiki-relocated' }),
        (e: unknown) => process.parentPort.postMessage({ type: 'wiki-relocated', error: e instanceof Error ? e.message : String(e) })
      )
    return
  }
  if (r?.type === 'delete-workspace') {
    if (closing) return
    closing = true
    routines.stop()
    telegram?.stop()
    void whatsapp.stop()
    hooks.close()
    outsideHooks.stop()
    runner.stopAll()
    void (async () => {
      await runner.idle()
      await memory.idle()
      await runner.settled() // a Claude Code process writes its session's last prompt on its way out
      runner.cleanTranscripts()
      const agents = db.agents()
      for (const a of agents) if (a.computer) await computers.erase(a.id)
      chrome?.quit()
      // Every browser profile there is, for the main process to clear: with several people an agent has one each.
      process.parentPort.postMessage({ type: 'workspace-cleaned', agentIds: agents.flatMap((a) => browser.lanes(a.id)) })
    })().catch((e: unknown) => process.parentPort.postMessage({ type: 'workspace-cleaned', error: e instanceof Error ? e.message : String(e) }))
    return
  }
  // The desktop says which conversation its window shows: the owner's (a person may be named).
  if (r?.type === 'viewing') {
    const who = typeof r.person === 'string' ? db.person(r.person) : db.owner()
    if (!who) return
    const open = typeof r.conversationId === 'string' && people.canSeeConversation(who, db.conversation(r.conversationId)) ? r.conversationId : null
    viewing.set(who.id, open)
    if (open) { db.markRead(open, who.id); emitConversations([open]) }
    workspaceSummary()
    return
  }
  // A server's /mcp (src/server): a harness's request, answered by the same door as the desktop's.
  if (r?.type === 'mcp') {
    const q = e.data as { method?: unknown; auth?: unknown; body?: unknown }
    void mcpDoor
      .http({ method: typeof q.method === 'string' ? q.method : 'GET', auth: typeof q.auth === 'string' ? q.auth : undefined, body: typeof q.body === 'string' ? q.body : '' })
      .catch((err: unknown): McpHttpOut => (console.error('[mcp]', err), { status: 500, headers: {}, body: '' }))
      .then((data) => toMain({ type: 'mcp-result', id: r.id, data }))
    return
  }
  // A server's /gatilho/<id> (src/server): a call from outside to a routine's address, with its body's bytes.
  if (r?.type === 'hook') {
    const q = e.data as { address?: unknown; headers?: unknown; body?: unknown; ip?: unknown }
    const headers = q.headers && typeof q.headers === 'object' ? cleanHeaders(q.headers as Record<string, string>) : {}
    void outsideHooks
      .receive(typeof q.address === 'string' ? q.address : '', 'server', { headers, body: Buffer.from(typeof q.body === 'string' ? q.body : '', 'base64'), ...(typeof q.ip === 'string' ? { ip: q.ip } : {}) })
      .catch((err: unknown) => (console.error('[hooks]', err), { status: 500, text: '' }))
      .then((data) => toMain({ type: 'hook-result', id: r.id, data }))
    return
  }
  // A server's /whatsapp/webhook (src/server/whatsapp-http.ts): Meta's handshake or its signed events.
  if (r?.type === 'whatsapp-webhook') {
    const q = e.data as { method?: unknown; query?: unknown; body?: unknown; signature?: unknown }
    const req = { method: typeof q.method === 'string' ? q.method : 'GET', query: typeof q.query === 'string' ? q.query : '', body: Buffer.from(typeof q.body === 'string' ? q.body : '', 'base64'), ...(typeof q.signature === 'string' ? { signature: q.signature } : {}) }
    void whatsapp.webhook(req)
      .catch((err: unknown) => (console.error('[whatsapp]', err), { status: 200, body: 'ok' }))
      .then((data) => toMain({ type: 'whatsapp-webhook-result', id: r.id, data }))
    return
  }
  // A server at its start: what it keeps of the workspace for itself, before the changes it follows. Answered at
  // once, with nothing awaited, so no change falls between this and the first event on the server's own port.
  if (r?.type === 'server-view') return toMain({ type: 'server-view-result', data: people.serverView(db.getSettings(DEFAULTS), db.agents().map((a) => computers.info(a))) })
  // A server's sign-in: the person a key opens (src/server keeps the answer a few seconds).
  if (r?.type === 'person-by-email') {
    const data = typeof r.email === 'string' ? db.personByEmail(r.email) : undefined
    return process.parentPort.postMessage({ type: 'account-result', id: r.id, data })
  }
  // tucano.sh asks whether an email is in this Tucano ("Your Tucanos"): its name as the app shows it, the role and how many people.
  if (r?.type === 'membership') {
    const person = typeof r.email === 'string' ? db.personByEmail(r.email) : undefined
    return process.parentPort.postMessage({ type: 'account-result', id: r.id, data: person ? { name: workspaceLabel(db.getSettings(DEFAULTS)), role: person.role, people: db.people().length } : null })
  }
  if (r?.type === 'link-email' || r?.type === 'owner-email') {
    const owner = r.type === 'owner-email'
    // In the language of the page that shows what it says (the way back from the sign-in).
    const data = inLang(typeof r.lang === 'string' ? langOf(r.lang) : lang(), () => people.linkEmail(owner ? db.ownerId() : r.person, r.email, owner && r.replace, owner || typeof r.device !== 'string' ? undefined : r.device))
    if ('ok' in data) emitPeople()
    return process.parentPort.postMessage({ type: 'account-result', id: r.id, data })
  }
  if (r?.type === 'auth') {
    const person = people.authenticate(r.key)
    return toMain({ type: 'auth-result', id: r.id, ...(person ? { person } : people.removedKey(r.key) ? { removed: true } : {}) })
  }
  // A server's file or page: may this person see it? An artifact is its conversation's; an agent's
  // page, the conversation whose reply started its service (one started by hand: everyone's).
  if (r?.type === 'access') {
    const who = typeof r.person === 'string' ? db.person(r.person) : undefined
    const a = typeof r.artifact === 'string' ? db.artifacts().find((x) => x.id === r.artifact) : undefined
    const svc = typeof r.port === 'number' ? db.agents().flatMap((x) => computers.info(x).services.map((s) => ({ agentId: x.id, ...s }))).find((x) => x.url && Number(new URL(x.url).port) === r.port) : undefined
    const app = typeof r.app === 'string' ? db.miniAppOfVersion(r.app) : undefined
    const ok = !!who && (a ? people.canSeeFrom(who, a.conversationId) && people.artifactVisible(who, a) : svc ? !people.agentHidden(who, svc.agentId) && people.canSeeFrom(who, svc.conversationId) : app ? people.miniAppVisible(who, app) : false)
    return process.parentPort.postMessage({ type: 'access-result', id: r.id, ok })
  }
  // A file of Documentos for a server's page or the desktop's window: where it is, when this person may see it
  // (the desktop sends no person: the owner). Null for anything else, so a refusal and a missing file look the same.
  if (r?.type === 'doc-file') {
    const who = typeof r.person === 'string' ? db.person(r.person) : db.owner()
    const file = who && typeof r.doc === 'string' ? docs.fileOf(who, r.doc, typeof r.v === 'number' ? r.v : undefined) : null
    return process.parentPort.postMessage({ type: 'doc-file-result', id: r.id, data: file })
  }
  // A server's invite page: what it shows before anyone comes in (people.inviteInfo), for a code that still lets
  // someone in; nothing for any other (a made-up one learns nothing).
  if (r?.type === 'invite-info') {
    return process.parentPort.postMessage({ type: 'invite-info-result', id: r.id, data: people.inviteInfo(r.code, settings()) })
  }
  // A server's /join: an invite's code and a name become a person with a key. What goes wrong is said in the
  // language the page was read in; someone new finds the Tuca's welcome, and whoever invited them is told.
  if (r?.type === 'join') {
    const joinLang = isLang(r.lang) ? r.lang : lang()
    const out = inLang(joinLang, () => people.join(r.code, r.name, Date.now(), { email: r.email, about: r.about, lang: r.lang }))
    if ('person' in out) {
      inherit()
      if (!out.invite.restore) welcomeGuest(out.person, joinLang)
      emitPeople()
      if (out.routines) routines.resume(out.routines)
      emit({ type: 'inbox' })
      emit({ type: 'invites' })
      const by = db.person(out.invite.createdBy)
      if (by) notifyAll(L('core.index.nameJoinedTheTeam', { name: out.person.name }), L('core.index.sayHiOrSeeWhatTheySee'), undefined, undefined, { to: [by.id] })
    }
    return toMain({ type: 'join-result', id: r.id, data: 'person' in out ? { person: out.person, key: out.key } : out })
  }
  // A server's POST /pair: a one-time code it checked, spent for this person (none: the owner), becomes a key of a device's own.
  if (r?.type === 'device-key') {
    const matches = r.email === undefined || (typeof r.email === 'string' && db.personByEmail(r.email)?.id === r.person)
    // Before the new key exists: whether a device of theirs from before the email was written can vouch for it.
    if (matches && r.email !== undefined && typeof r.person === 'string') people.cameInByEmail(r.person)
    const out = matches ? people.deviceKey(r.person, r.label) : undefined
    if (out) emitPeople()
    return toMain({ type: 'device-key-result', id: r.id, data: out ?? {} })
  }
  if (r?.type === 'power') {
    // Awake again: a line to a server that dropped while it slept calls back now, not at the end of its wait.
    if (r.awake === true) for (const u of [...uplinks.values(), ...nets.values()]) u.link.nudge()
    return routines.setAwake(r.awake === true)
  }
  // A server's /oauth/callback: the code the provider sent back, checked against the state only this core made.
  if (r?.type === 'oauth-callback') {
    const { state = '', code = '', error = '' } = (r.data ?? {}) as { state?: string; code?: string; error?: string }
    const reply = (ok: boolean, why?: string): void => process.parentPort.postMessage({ type: 'oauth-result', id: r.id, data: { ok, why } })
    if (!code) return reply(false, error === 'access_denied' ? L('core.index.youDeclinedAccessOnTheServices') : L('core.index.authorizationCameBackWithout'))
    void connectors.finishOAuth(state, code).then(
      (ok) => reply(ok, ok ? undefined : L('core.index.thatAuthorizationRequest')),
      (e: unknown) => reply(false, e instanceof Error ? e.message : String(e))
    )
    return
  }
  // The main process: the servers this computer is lent to now, with their keys (Settings › Servers).
  if (r?.type === 'node-uplinks') {
    const m = e.data as { name?: unknown; links?: unknown }
    const links = Array.isArray(m.links) ? (m.links as { serverId?: unknown; origin?: unknown; token?: unknown; node?: unknown; net?: unknown }[]).filter((l): l is { serverId: string; origin: string; token: string; node?: boolean; net?: boolean } => typeof l?.serverId === 'string' && typeof l.origin === 'string' && typeof l.token === 'string') : []
    const name = typeof m.name === 'string' ? m.name : ''
    setUplinks(name, links.filter((l) => l.node === true))
    return setNets(name, links.filter((l) => l.net === true))
  }
  // The main process: a folder the person picked on the page of a server this computer is lent to (src/main/lending.ts).
  if (r?.type === 'node-folder') {
    const m = e.data as { id?: unknown; how?: unknown; path?: unknown }
    if (serverMode || !defaultWorkspace || typeof m.path !== 'string') return
    let error: string | undefined
    try {
      if (m.how === 'add') lendNodeFolder(m.path)
      else if (m.how === 'remove') takeNodeFolder(m.path)
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    return toMain({ type: 'node-folder-result', id: String(m.id), ...(error ? { error } : {}) })
  }
  if (r?.type === 'browser-shown') return browser.setShown(r.agentId ?? '', r.shown === true)
  if (r?.type === 'browser-result') {
    const p = pages.get(r.id)
    pages.delete(r.id)
    if (r.error !== undefined) p?.reject(new Error(r.error))
    else p?.resolve(r.data as BrowserReply)
    return
  }
  if (r?.type === 'icons-result') {
    iconWaits.get(r.id)?.((r.data ?? {}) as Record<string, string>)
    iconWaits.delete(r.id)
    return
  }
  if (r?.type !== 'screenshot-result') return
  const p = shots.get(r.id)
  shots.delete(r.id)
  if (r.error !== undefined) p?.reject(new Error(r.error))
  else p?.resolve(Buffer.from(String(r.data ?? ''), 'base64'))
})
// The apps' icons come from the main process (Electron's), a few seconds at most.
const iconWaits = new Map<string, (icons: Record<string, string>) => void>()
const appIcons = (paths: string[]): Promise<Record<string, string>> =>
  paths.length === 0 || serverMode || fake
    ? Promise.resolve({})
    : new Promise((resolve) => {
        const id = randomUUID()
        iconWaits.set(id, resolve)
        process.parentPort.postMessage({ type: 'icons', id, paths })
        setTimeout(() => iconWaits.has(id) && (iconWaits.delete(id), resolve({})), 8_000).unref()
      })

// The person's installed apps, with their icons, kept in the data folder: the apps picker
// shows them at once, even right after a restart, and a refresh runs behind it when they
// may have changed. Made at start only when the kept one is a day old: a scan starts a hundred
// processes, so it waits for the harnesses' check to end too.
// bundleId: a Mac app's bundle id, a Windows app's AppUserModelID, a Linux desktop id.
type ShelfApp = { name: string; bundleId?: string; path?: string; icon?: string; exe?: string; exec?: string[]; chromium?: boolean }
// Each system's own list: the Mac's Applications folders, Windows' Start menu, Linux's application menu.
const systemApps = async (): Promise<ShelfApp[]> => {
  if (process.platform === 'darwin') return (await macApps().catch(() => [])).filter((a) => !SELF.test(a.bundleId ?? ''))
  const list: SystemApp[] = process.platform === 'win32' ? await windowsApps().catch(() => []) : linuxApps()
  return list.map(({ id, ...a }) => ({ ...a, ...(id ? { bundleId: id } : {}) }))
}
const shelfFile = join(dataDir, 'apps.json')
let shelf: { at: number; list: ShelfApp[] } | undefined = (() => {
  try {
    return JSON.parse(readFileSync(shelfFile, 'utf8')) as { at: number; list: ShelfApp[] }
  } catch {
    return undefined
  }
})()
let restocking: Promise<ShelfApp[]> | undefined
const restock = (): Promise<ShelfApp[]> =>
  (restocking ??= (async () => {
    const found = await systemApps()
    // The icons the system draws from a program (a Mac bundle, a Windows .exe) come from the
    // main process, once; Store apps and Linux's bring theirs.
    const known = new Map((shelf?.list ?? []).filter((a) => a.path && a.icon).map((a) => [a.path!, a.icon!]))
    const icons = await appIcons(found.filter((a) => a.path && !a.icon && !known.has(a.path)).map((a) => a.path!))
    const list = found
      .map((a) => {
        const icon = a.icon ?? (a.path ? (known.get(a.path) ?? icons[a.path]) : undefined)
        return { ...a, ...(icon ? { icon } : {}) }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
    shelf = { at: Date.now(), list }
    try {
      writeFileSync(shelfFile, JSON.stringify(shelf))
    } catch {}
    return list
  })().finally(() => (restocking = undefined)))
const shelfNow = async (): Promise<ShelfApp[]> => {
  if (!shelf) return restock()
  if (Date.now() - shelf.at > 5 * 60_000) void restock()
  return shelf.list
}
if (!serverMode && !fake && (!shelf || Date.now() - shelf.at > 24 * 3600_000)) void enginesReady.then(() => setTimeout(() => void restock(), 5_000).unref())

// On a server there's no Electron: the agents' Chrome takes the picture instead.
const shoot: Shooter = (opts) => (serverMode && chrome ? chrome.shot(opts) : electronShoot(opts))
// An image made to fit, for a server this computer is lent to (main/shrink.ts); undefined: it couldn't be.
const shrink: Shrinker = (data, max) =>
  new Promise((resolve, reject) => {
    const id = randomUUID()
    shots.set(id, { resolve: (d) => resolve(d.length ? d : undefined), reject })
    process.parentPort.postMessage({ type: 'shrink', id, data: data.toString('base64'), ...max })
  })
const electronShoot: Shooter = (opts) =>
  new Promise((resolve, reject) => {
    const id = randomUUID()
    shots.set(id, { resolve, reject })
    process.parentPort.postMessage({ type: 'screenshot', id, ...opts })
  })

// `lane`: which profile of which agent (shared/lane.ts); the main process keeps a session and a window for each.
const electronHost: BrowserHost = (lane, op, args) =>
  new Promise((resolve, reject) => {
    const id = randomUUID()
    pages.set(id, { resolve, reject })
    process.parentPort.postMessage({ type: 'browser', id, agentId: lane, op, args })
    setTimeout(() => pages.get(id) && (pages.delete(id), reject(new Error(L('core.index.browserDidntAnswerIn60S')))), 60_000).unref()
  })
// The other ways out to the internet of the agents' browsers (core/exits.ts): the computers whose person lets this
// server use their internet, and the proxy saved in Settings › Agents, opened from the keychain once here.
const homeLines = new HomeLines({
  owner: () => db.ownerId(),
  known: (person) => !!db.person(person),
  changed: () => {}
})
// Whose computer a lane may go out through: only the person's it works for, never the team's lane.
const homeFor = (lane: string): ReturnType<HomeLines['of']> => (serverMode ? homeLines.of(browser.whose(lane) ?? (db.teamMode() ? undefined : db.ownerId())) : undefined)
const PROXY_SECRET = 'browser-proxy'
let browserProxy: ProxyAddress | undefined
// Google Chrome when the Mac has it (Google refuses logins in embedded browsers); Electron's Chromium otherwise.
const chrome =
  !fake && hasChrome()
    ? new ChromeBrowsers(
        join(dataDir, 'navegador'),
        (lane, shown) => browser.setShown(lane, shown),
        undefined,
        (lane, jpeg) => browser.frame(lane, jpeg),
        serverMode,
        serverMode ? 10 * 60_000 : undefined, // on a server, an idle agent's Chrome gives its memory back
        (lane) => downloadsFolder(dataDir, lane),
        undefined,
        undefined,
        new ExitGate({ home: (lane) => homeFor(lane)?.tunnel, proxy: () => browserProxy })
      )
    : undefined
const host: BrowserHost = chrome ? (lane, op, args) => chrome.run(lane, op, args) : electronHost

const transcriber = new Transcriber()
// Dictation's places: the whisper-cli inside the app, and the folder for the models it downloads. That
// folder is the desktop's, for every workspace, so a new workspace doesn't download hundreds of MB again; a model a
// workspace downloaded into its own folder before is still found there.
const voicePlaces = { ...(process.env['TUCANO_WHISPER'] ? { bundled: process.env['TUCANO_WHISPER'] } : {}), models: join(installDir, 'voice'), own: join(dataDir, 'voice') }
const modelDownload = new ModelDownload(voicePlaces.models, () => emit({ type: 'voice' }), fetch, undefined, (picked) => {
  // An older copy of the other model in this workspace's own folder would still be the one found.
  if (voicePlaces.own !== voicePlaces.models) for (const m of Object.values(VOICE_MODELS)) if (m.file !== VOICE_MODELS[picked].file) dropModel(join(voicePlaces.own, m.file))
  void dictation().then((s) => warmUp(transcriber, s))
})
const dictation = async () => {
  const s = voiceStatus(settings().voice, await loginEnv(), undefined, voicePlaces)
  return { ...s, ...(modelDownload.progress ? { downloading: modelDownload.progress } : {}), ...(modelDownload.error ? { error: modelDownload.error } : {}) }
}
// Out of the environment before anything starts: commands the agents run inherit it.
const localKey = process.env['TUCANO_LOCAL_KEY']
delete process.env['TUCANO_LOCAL_KEY']

// What the author of a message reaches, for the paths it cites. An agent on this Mac reaches what
// its commands do; any other, only its own files. Not on a server, where the page isn't on this
// computer, and not on Windows yet, where paths don't look like this.
function localReach(messageId: string): LocalReach | undefined {
  const message = db.message(messageId)
  // On a server a cited file is saved down instead of shown in Finder (src/server's /local/), so it counts there too.
  if (isWin || message?.author.kind !== 'agent') return undefined
  const agent = db.agent(message.author.id)
  if (!agent) return undefined
  return { agentId: agent.id, own: computers.folder(agent.id), dataRoot: dataDir, limited: isLimited(agent) }
}

const cipher = fake ? plainCipher : mainCipher(process.parentPort)
const secrets = new Secrets(db, cipher)
if (db.getSecret(PROXY_SECRET) !== undefined) bg(secrets.get(PROXY_SECRET).then((s) => (browserProxy = s ? parseProxy(s) : undefined)), 'browserProxy')
const online = !fake || !!process.env['TUCANO_STORE_URL']
// The Tucano account, optional (account.ts): publishing in the Loja, and the owner's sign-in links this Tucano.
const tucanoAccount = new TucanoAccount({
  db, cipher, fetch: online ? fetch : undefined, server: serverMode, version: appVersion,
  workspace: () => (serverMode || !defaultWorkspace ? workspaceLabel(db.getSettings(DEFAULTS)) : '')
})
const onlineStore = new OnlineStore({
  db, account: tucanoAccount, online,
  install: () => feedback.existingInstallId(),
  changed: (items) => emit({ type: 'store_catalog', items })
})
onlineStore.start()

// A refresh during a review must never swap in a different set of instructions or permissions.
function checkStoreVersion(item: string, version?: number): void {
  if (version !== undefined && version !== (storeItem(item)?.version ?? 0)) throw new Error(L('core.store.changed'))
}
// The person's own apps, through agent-desktop (none on a server: no screen there).
// Off a Mac it needs the installed apps to know each one's program.
const desktopApps = new DesktopApps(undefined, {
  installed: async () => (await shelfNow()).map(({ bundleId, ...a }) => ({ ...a, ...(bundleId ? { id: bundleId } : {}) }))
})

const vault = new Vault({ db, secrets })
// The logins saved on an agent's page before the Cofre: moved into it once, as the team's.
bg(vault.moveOldLogins(), 'moveOldLogins')
const browser = new Browser({
  host,
  db,
  dataDir,
  emit,
  logins: vault,
  // Which profile of an agent a piece of work uses: alone, the one it always had; with several people, the
  // person's it is for in their own DM, the team's anywhere else.
  laneFor: laneOf(db),
  me: () => settings().workspaceName,
  jev: {
    key: () => classifierKeyOf(classifierFor(settings(), 'browser') ?? JEV_CLASSIFIER),
    on: () => !!classifierFor(settings(), 'browser'),
    target: () => classifierFor(settings(), 'browser')
  },
  onHandback: (agentId, person) => void runner.handedBack(agentId, person),
  exits: {
    server: serverMode,
    home: (lane) => homeFor(lane)?.name,
    opened: (lane, site) => homeFor(lane)?.page(site),
    // Saved but not opened yet (or no longer openable): still the way, and it fails there, never by the usual one.
    proxy: () => {
      const p = settings().browserProxy
      return p ? { when: p.when, label: p.label ?? '' } : undefined
    }
  },
  onCheck: (e) => usageData.track('bot_check', { ...e }),
  stay: (lane, ms) => chrome?.stay(lane, ms)
})
// Once, for a Tucano that became a team's before browser profiles had owners (an invite sent, never taken) and
// has only ever had one person: no one else used its agents' browsers, so each profile stays that person's, as
// a first invite leaves it today (inherit), and whoever joins starts on an empty team profile. With other
// people already here, the profile they shared is the team's (laneOf).
if (!db.meta('browserLanes')) {
  if (db.teamMode() && !db.meta(BROWSER_OWNER) && db.people({ removed: true }).length <= 1) {
    db.setMeta(BROWSER_OWNER, db.ownerId())
    db.giveBrowserSites(db.ownerId())
  }
  db.setMeta('browserLanes', '1')
}
const connectors = new ConnectorManager({
  db,
  secrets,
  vaultValue: (name) => vault.teamValue(name),
  emit,
  // On a server there's nothing to open it in: authorizeConnector hands it to the page.
  openUrl: (url) => serverMode || toMain({ type: 'open', url }),
  // On a server behind https (TUCANO_URL), the provider sends the person back to the server's own
  // address, which src/server hands over here; on a desktop, to the gateway on this computer.
  oauthCallbackUrl: () => (serverMode && publicUrl?.startsWith('https://') ? `${publicUrl}/oauth/callback` : gateway.url('/oauth/callback')),
  // A provider that takes only a loopback address back (Canva's): on that server, the address the person pastes.
  localCallbackUrl: () => gateway.url('/oauth/callback'),
  // Slack's app registers its address once: the workspace's webhook port, which doesn't change.
  fixedCallbackUrl: () => (serverMode && publicUrl?.startsWith('https://') ? `${publicUrl}/oauth/callback` : `http://localhost:${runtimePorts.webhook}/oauth/callback`),
  // The Microsoft connector's server, inside Tucano: its sign-in under the data folder, run by the app itself.
  builtinRoot: join(dataDir, 'connectors'),
  runtime: process.env['TUCANO_RUNTIME'] || process.execPath
})
// A connector comes to exist: the store's agents that were waiting for one like it get its access.
connectors.onAdded(() => giveAwaitedAccess())
const oauthCallback = async (url: URL): Promise<string> => {
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state') ?? ''
  if (!code) return notAuthorized(url)
  return (await connectors.finishOAuth(state, code))
    ? L('core.index.connectorAuthorizedYouCan')
    : L('core.index.thisAuthorizationRequest')
}
gateway.route('/oauth/callback', oauthCallback)
// What each person reads of a connector that is each person's: their own account, from the manager that holds it.
people.accountOf = (id, personId) => connectors.accountStatus(id, personId)

const memory = new Memories({ db, engines: operationEngines(engineImpls, { operation: 'memory' }), settings: () => enginesReady.then(settings), emit, workDir: join(dataDir, 'agents') })
titles = new Titles({ db, engines: operationEngines(engineImpls, { operation: 'title' }), settings: () => enginesReady.then(settings), emit, workDir: join(dataDir, 'agents') })
const wikiEngines = operationEngines(engineImpls, { operation: 'wiki' })

const computers = new Computers({ db, dataDir, emit, shoot, secrets: (agentId) => vault.openedFor(agentId) })

// Once: folders lent before the computer checked where each really is are kept as where they lead today.
if (!db.meta('lentReal')) {
  for (const agent of db.agents()) {
    const lent = agent.folders ?? []
    const real = lentWhereTheyAre(lent, { dataDir })
    if (real.some((f, i) => f.path !== lent[i]!.path)) db.setFolders(agent.id, real)
  }
  db.setMeta('lentReal', '1')
}

// This computer lent to servers' Tucanos (core/node-server.ts, core/node-link.ts): the app calls each server it
// was paired with and lends it (Settings › Servers), and that server's agents use this computer's terminal, files,
// browser, apps and local connectors under the server's approvals. The main process says which servers, with
// their keys (it keeps them in the keychain): only the default workspace lends, and never a server's own core.
const nodeLog = new NodeLog(join(dataDir, 'node', 'log.jsonl'))
const nodeServer = new NodeServer(new MacComputer({ db, dataDir, emit, shoot }), {
  // Not a connector that is each person's: a server's agents get the team's accounts here, never someone's own.
  connectors: { list: () => connectors.list().filter((c) => !nodeOf(c.url) && c.scope !== 'person'), tools: (id) => db.tools(id), call: (id, name, args) => connectors.call(id, name, args) },
  // Not the tools that hand files to this app's chat or type the logins saved here: the server's agents have neither.
  browser: { tools: () => browserTools().filter((t) => !CHAT_ONLY_BROWSER_TOOLS.has(t.name)), call: (agent, name, args, ctx) => browser.call(agent, name, args, ctx), approved: (agent, args) => browser.approved(agent, args) },
  apps: { tools: appTools, call: (agent, name, args) => desktopApps.call(agent, name, args), approved: (agent, args) => desktopApps.approved(agent, args), lent: () => settings().node?.apps ?? [] },
  folders: () => settings().node?.folders ?? [],
  dataDir,
  log: nodeLog,
  shoot,
  shrink
})
const uplinks = new Map<string, { origin: string; token: string; link: NodeUplink }>()
// This computer's id on the servers it's lent to (core/node-device.ts), read once. Versions before kept it in the
// settings: it moves out of them at the first start, so no backup made from here on carries it.
let deviceId = ''
function thisNode(): string {
  if (deviceId) return deviceId
  const { device: before, ...node } = settings().node ?? {}
  const r = nodeDevice({ dir: installDir, before })
  if (before && r.kept) db.setSettings({ node })
  return (deviceId = r.device)
}
if (!serverMode && defaultWorkspace && settings().node?.device) thisNode()
function nodeInfo(): NodeInfo {
  const n = settings().node ?? {}
  return { apps: n.apps ?? [], folders: n.folders ?? [], links: [...uplinks.values()].map((u) => u.link.state), nets: [...nets.values()].map((n) => ({ status: n.link.state, bytes: n.link.bytes, pages: n.pages, sites: n.sites })) }
}
// After a change to what it lends: every screen showing it hears (Settings › Servers and the card under it).
function lentNow(): NodeInfo {
  const info = nodeInfo()
  emit({ type: 'node', info })
  // The app shows it on the page of the server it is lent to, as well (src/main/lending.ts).
  if (!serverMode && defaultWorkspace) toMain({ type: 'node', info, ...(deviceId || uplinks.size || existsSync(join(installDir, 'node-device.json')) ? { device: thisNode() } : {}) })
  return info
}
function lendNodeFolder(path: string): NodeInfo {
  const why = checkFolder(path, { dataDir, named: true })
  if (why) throw new UserError(why)
  const real = realpathSync(path)
  const prev = settings().node ?? {}
  const folders = prev.folders ?? []
  if (!folders.includes(real)) db.setSettings({ node: { ...prev, folders: [...folders, real] } })
  return lentNow()
}
function takeNodeFolder(path: string): NodeInfo {
  const prev = settings().node ?? {}
  db.setSettings({ node: { ...prev, folders: (prev.folders ?? []).filter((f) => f !== path) } })
  return lentNow()
}
// The servers that use this computer's internet (core/net-link.ts), apart from the rest it lends: the same way in,
// and nothing but connections to public websites. The sites asked for are kept in memory only, for the person to see.
const MAX_NET_SITES = 30
const nets = new Map<string, { origin: string; token: string; link: NetUplink; pages: string[]; sites: { host: string; at: number; ok: boolean }[] }>()
let netTold: NodeJS.Timeout | undefined
function setNets(name: string, links: { serverId: string; origin: string; token: string }[]): void {
  if (serverMode || !defaultWorkspace) return
  const wanted = new Map(links.map((l) => [l.serverId, l]))
  for (const [id, n] of nets) {
    const w = wanted.get(id)
    if (!w || w.origin !== n.origin || w.token !== n.token) (n.link.stop(), nets.delete(id))
  }
  for (const l of links) {
    if (nets.has(l.serverId)) continue
    const mine: { host: string; at: number; ok: boolean }[] = []
    const pages: string[] = []
    const link = new NetUplink({
      serverId: l.serverId,
      origin: l.origin,
      token: l.token,
      device: thisNode(),
      name,
      onStatus: () => lentNow(),
      onPage: (site) => {
        if (!site) return
        if (pages.includes(site)) pages.splice(pages.indexOf(site), 1)
        pages.unshift(site)
        pages.length = Math.min(pages.length, 5)
        lentNow()
      },
      onSite: (host, ok) => {
        const at = mine.findIndex((s) => s.host === host)
        if (at >= 0) mine.splice(at, 1)
        mine.unshift({ host, at: Date.now(), ok })
        mine.length = Math.min(mine.length, MAX_NET_SITES)
        netTold ??= setTimeout(() => ((netTold = undefined), lentNow()), 1000) // a page opens dozens at once
      }
    })
    nets.set(l.serverId, { origin: l.origin, token: l.token, link, pages, sites: mine })
    link.start()
  }
  lentNow()
}
// The servers to lend this computer to now: a new one calls, one no longer there (or with another key) hangs up.
function setUplinks(name: string, links: { serverId: string; origin: string; token: string }[]): void {
  if (serverMode || !defaultWorkspace) return
  const wanted = new Map(links.map((l) => [l.serverId, l]))
  for (const [id, u] of uplinks) {
    const w = wanted.get(id)
    if (!w || w.origin !== u.origin || w.token !== u.token) (u.link.stop(), uplinks.delete(id))
  }
  for (const l of links) {
    if (uplinks.has(l.serverId)) continue
    const link = new NodeUplink({ serverId: l.serverId, origin: l.origin, token: l.token, device: thisNode(), name, server: () => nodeServer.mcp(), onStatus: () => lentNow() })
    uplinks.set(l.serverId, { origin: l.origin, token: l.token, link })
    link.start()
  }
  lentNow()
}
// A server's side: a computer that called in (src/server/node-link-http.ts) becomes its person's connector.
const nodeLinks = new NodeLinks({ db, attach: (id, transport) => connectors.attachNode(id, transport), connected: (id) => connectors.get(id)?.status === 'connected', answers: (id) => connectors.nodeAnswers(id), remove: (id) => connectors.remove(id) })
const backups = join(dataDir, 'backups')

// Who left without what they wanted, and what changed since (src/core/stale.ts).
const reachEngines = operationEngines(engineImpls, { operation: 'reach' })
const reachOn = (person: Person): boolean => settings().onboarding?.done !== false && people.settingsFor(person, settings()).reachOut !== false
// A server's clock is its own (often UTC): each person's window says where they are.
const zoneOf = (person: Person): string | null | undefined => (serverMode ? serverZone(people.settingsFor(person, settings()).timeZone, process.env['TZ']) : undefined)
const stale = new Stale({
  db,
  settings: () => enginesReady.then(settings),
  ask: (o) => askOnce({ db, engines: reachEngines, workDir: join(dataDir, 'agents') }, { ...o, timeoutMs: 180_000 }),
  blocked: () => !!settings().paused,
  busy: (id) => runner.quietSince(id) === undefined,
  on: reachOn,
  zone: zoneOf,
  chat: (key, from, to) => whatsapp.between(key, from, to)
})

// Agents writing to a person first, about what is stopped on them (src/core/reach.ts).
const reachOut: Reach = new Reach({
  db,
  engines: reachEngines,
  settings: () => enginesReady.then(settings),
  workDir: join(dataDir, 'agents'),
  emit,
  notify: (title, text, conversationId, threadId, to) => notifyAll(title, text, conversationId, undefined, { ...(threadId ? { threadId } : {}), to }),
  blocked: () => !!settings().paused || inQuietHours(settings().quietHours),
  busy: (id) => runner.quietSince(id) === undefined,
  on: reachOn,
  turnOff: (person) => {
    const off = people.takePrefs(person, { reachOut: false })
    if (Object.keys(off).length) db.setSettings(off)
    emit({ type: 'settings', settings: settings() })
  },
  zone: zoneOf,
  changes: { found: (person, now) => stale.found(person, now), settle: (found, state) => stale.settle(found, state), mute: (ids, on) => stale.mute(ids, on) },
  bring: (o) => runner.bring(o),
  dm: (agentId, personId) => dmWith(agentId, personId),
  // His conversation with them, once the introduction made him.
  tuca: (person) => {
    const agent = db.agents().find((a) => a.kind === 'tuca' && !a.archived)
    return agent && { agent, conversationId: ensureTuca(undefined, false, person.id).conversationId }
  }
})

// The runner runs routines, and agents schedule routines through the runner's tools.
const routines = new Routines({
  db,
  runner: { runRoutine: (r, when) => runner.runRoutine(r, when), retryRoutine: (r, when, id) => runner.retryRoutine(r, when, id), quietSince: (id) => runner.quietSince(id), planBack: (id) => runner.planBack(id) },
  connectors: { call: (id, tool, args) => connectors.call(id, tool, args), list: () => connectors.list() },
  connectorsReady: () => connectors.settled(),
  blocked: () => !!settings().paused || inQuietHours(settings().quietHours),
  paused: () => !!settings().paused,
  // A routine changed or deleted: its address from outside follows (on the relay, off it).
  emit: (e) => {
    emit(e)
    if (e.type === 'routine_removed') void outsideHooks.forget(e.id)
    else if (e.type === 'routine' && e.routine.trigger?.kind !== 'webhook') void outsideHooks.sync()
  },
  notify: (title, body, conversationId, fullText, to) => notifyAll(title, body, conversationId, fullText, to ? { to } : {}),
  ran: ({ trigger, status, ms }) =>
    usageData.track('routine_run', { trigger, status: status === 'stopped' ? 'stopped' : status === 'failed' || status === 'limit_reached' || status === 'interrupted' || status === 'none' ? 'error' : 'done', duration_ms: ms })
})

// "Receber de fora" (hooks-outside.ts): a server with an https address takes the calls itself
// (src/server: /gatilho/<id>); anything else, through the relay on tucano.sh (TUCANO_RELAY_URL for another).
const outsideHooks: OutsideHooks = new OutsideHooks({
  db,
  secrets,
  routines,
  save: (r) => {
    db.saveRoutine(r)
    emit({ type: 'routine', routine: r })
  },
  // Its person; the team's routine, the admins (they're who change it).
  notify: (r, text) => notifyAll(`${db.agent(r.agentId)?.name ?? L('core.index.agent2')} · ${r.name}`, text, r.conversationId, undefined, { to: r.scope === 'channel' ? db.people().filter((p) => p.role === 'owner' || p.role === 'admin').map((p) => p.id) : [r.owner ?? db.ownerId()] }),
  ...(serverMode && publicUrl?.startsWith('https://') ? { server: publicUrl } : {}),
  relay: relayBase()
})

// A proposal waits for a decision: the knock at the door, and a click opens Skills.
const skills = new Skills({ db, emit, notify: (title, body) => notifyAll(title, body, undefined, undefined, { kind: 'approval', page: 'skills' }) })
// The wiki's folder is the truth (Markdown, as Obsidian opens it); TUCANO_WIKI points it elsewhere.
// The default folder keeps wiki.db; another folder gets an index of its own, so going back finds the old one.
const wikiHome = join(dataDir, 'wiki')
const wikiIndex = (dir: string): string => (dir === wikiHome ? join(dataDir, 'wiki.db') : join(dataDir, `wiki-${createHash('sha256').update(dir).digest('hex').slice(0, 12)}.db`))
const wikiDir = (): string => process.env['TUCANO_WIKI'] || settings().wikiDir || wikiHome
// Whose DM a conversation is (null: not a DM; undefined: gone), for where each page's versions came from.
const dmOf = (conversationId: string): string | null | undefined => {
  const c = db.conversationOwner(conversationId)
  return c ? (dmOwner(c, db.ownerId()) ?? null) : undefined
}
// The git sync (wiki-git.ts) hears of every page written here, and says when the wiki takes no writes.
let wikiGit: WikiGit | undefined
const wiki = new Wiki({ dir: wikiDir(), indexPath: wikiIndex(wikiDir()), onChange: () => emit({ type: 'wiki' }), dmOf, onWrite: (w) => wikiGit?.wrote(w.title, w.byName), readOnly: () => wikiGit?.readOnlyReason() })
// The folder is read behind the window: a big Obsidian vault takes a while.
wiki.init(true, true)
toMain({ type: 'wiki_dir', path: wiki.dir })
// Documentos: files in folders that say who sees them (core/docs.ts). The folder is the truth, docs.db its index.
const docs = new Docs({
  dir: join(dataDir, 'documents'),
  indexPath: join(dataDir, 'docs.db'),
  artifactsDir: join(dataDir, 'artifacts'),
  agents: () => db.agents(),
  people: () => db.people(),
  artifact: (id) => db.artifact(id),
  canSeeArtifact: (person, a) => people.canSeeConversation(person, db.conversation(a.conversationId)) && people.artifactVisible(person, a),
  // What waits for approval, and the dates found, are in each person's inbox: it is told whenever documents change.
  emit: () => {
    emit({ type: 'docs' })
    emit({ type: 'inbox' })
  },
  // A document began waiting for approval: the people who may approve it get the knock (to: only them).
  onReview: (doc, folder) => {
    const folders = docs.index.folders()
    const to = db.people().filter((p) => mayApprove(p, folders, doc.folderId)).map((p) => p.id)
    if (!to.length) return
    notifyAll(L('core.index.documentIsWaitingForApproval'), L('core.index.nameInName2IsWaitingForYour', { name: doc.name, name2: folder.name }), undefined, undefined, { kind: 'approval', to })
  }
})
docs.init() // the folder is read behind: `docs.loaded`
people.docsInbox = (person) => ({ documents: docs.waitingFor(person), docDates: docs.datesFor(person) })
// What never goes to the wiki's repository: the pages held for someone, the sources that came from a
// DM (or may have: a conversation gone), and Tucano's own index and log, which name every page.
const gitPrivate = (): Set<string> => {
  const out = new Set<string>(['índice.md', 'registro.md'])
  for (const f of wiki.heldFiles()) out.add(f)
  for (const s of wiki.sources(100_000)) {
    const conv = s.origin.conversationId
    if (!conv || dmOf(conv) === null) continue
    out.add(`${s.file}.md`)
    if (s.origin.original) out.add(s.origin.original)
  }
  return out
}
wikiGit = new WikiGit({
  dataDir,
  secrets,
  load: () => db.meta('wikiGit') || undefined,
  store: (json) => db.setMeta('wikiGit', json ?? ''),
  privatePaths: gitPrivate,
  // a held page git moved aside (the repository brought a file by its name): its copy stays held
  movedPrivate: (from, to) => {
    const key = pageKey(from.split('/').pop()!.replace(/\.md$/i, ''))
    if (!to.endsWith('.md')) return
    const next = pageKey(to.split('/').pop()!.replace(/\.md$/i, ''))
    const h = wiki.heldKeys().find((x) => x.key === key)
    if (h) wiki.holdKey(next, h.person)
  },
  // any copy git makes of a page (conflict, read-only, moved aside): the cut for a restricted member goes along (PersonAccess)
  copied: (from, to) => {
    if (!from.endsWith('.md') || !to.endsWith('.md')) return
    wiki.carryKey(pageKey(from.split('/').pop()!.replace(/\.md$/i, '')), pageKey(to.split('/').pop()!.replace(/\.md$/i, '')))
  },
  quiet: (on) => wiki.quiet(on),
  refresh: () => wiki.refresh(),
  notice: (n) => wiki.addNotice(n),
  changed: () => emit({ type: 'wiki' }),
  currentPages: () => wiki.count(),
  ...(process.env['TUCANO_GIT_SSH'] ? { ssh: process.env['TUCANO_GIT_SSH'] } : {}),
  local: fake || process.env['TUCANO_GIT_LOCAL'] === '1',
  log: (line) => console.error(line)
})
const gitSync = wikiGit
// Connected: a round once the folder's first read is done, then every 2 minutes.
void wiki.loaded.then(async () => {
  await gitSync.loadKey()
  if (gitSync.connected) gitSync.start()
})

// "Juntar": the pages the wiki had, copied into the clone it now is. Nothing there is overwritten: a
// file by the same name with something else in it comes in as "(versão do Tucano)". Held pages stay held.
function mergeWiki(from: { root: string; dir: string; held: { key: string; person: string }[] }): { copied: number; copies: string[] } {
  const to = wiki.pagesRoot
  const held = new Map(from.held.map((h) => [h.key, h.person]))
  const own = new Set(['esquema.md', 'índice.md', 'registro.md'])
  let copied = 0
  const copies: string[] = []
  const pagesThere = new Map(wiki.list().flatMap((p) => { const f = wiki.page(p.title)?.file; return f ? [[pageKey(p.title), join(wiki.dir, f)] as const] : [] }))
  const go = (rel: string): void => {
    for (const e of readdirSync(rel ? join(from.root, rel) : from.root, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const r = rel ? `${rel}/${e.name}` : e.name
      if (!rel && from.root === from.dir && (own.has(e.name) || e.name === 'fontes')) continue
      if (e.isDirectory()) {
        go(r)
        continue
      }
      const src = join(from.root, r)
      let dest = r
      // the same path, or (a page) the same title in another folder: Obsidian would see one page
      const same = existsSync(join(to, dest)) ? join(to, dest) : r.endsWith('.md') ? pagesThere.get(pageKey(r.split('/').pop()!.replace(/\.md$/i, ''))) : undefined
      if (same) {
        if (readFileSync(same).equals(readFileSync(src))) continue
        const dot = r.lastIndexOf('.')
        const [base, ext] = dot > r.lastIndexOf('/') ? [r.slice(0, dot), r.slice(dot)] : [r, '']
        dest = `${base}${COPY_SUFFIX()}${ext}`
        for (let k = 2; existsSync(join(to, dest)); k++) dest = `${base}${COPY_SUFFIX().replace(/\)$/, ` ${k})`)}${ext}`
        copies.push(dest)
      }
      mkdirSync(join(to, dest, '..'), { recursive: true })
      copyFileSync(src, join(to, dest))
      copied++
      const title = (s: string): string => s.split('/').pop()!.replace(/\.md$/i, '')
      const person = r.endsWith('.md') ? held.get(pageKey(title(r))) : undefined
      if (person) wiki.holdKey(pageKey(title(dest)), person)
    }
  }
  if (existsSync(from.root)) go('')
  wiki.scan()
  return { copied, copies }
}
// The cheap background model, for the wiki's curator and Documentos' cataloguer (`tag`: which one, for the receipts).
const backgroundModel = (): ReturnType<typeof modelInfo> => usable(modelInfo(settings().memoryModel)) ?? modelInfo('haiku')
const backgroundReady = (): boolean => {
  const model = backgroundModel()
  const st = model && settings().engines[model.engine]
  return !!st && st.installed && st.loggedIn
}
const backgroundLlm = async (system: string, prompt: string, tag: 'wiki' | 'docs' | 'specialty', timeoutMs = 180_000): Promise<string> => {
  await enginesReady
  const model = backgroundModel()!
  const st = settings().engines[model.engine]
  const label = ENGINES[model.engine].label
  if (!st.installed || !st.loggedIn) throw new Error(tag === 'wiki' ? L('core.index.labelIsntReadyToOrganize', { label }) : L('core.index.labelIsntReadyConnectAModel', { label }))
  const cwd = join(dataDir, 'agents', `_${tag}`)
  mkdirSync(cwd, { recursive: true })
  const started = Date.now()
  let text = ''
  for await (const ev of wikiEngines[model.engine].run({ model: model.id, effort: 'low', system, prompt, cwd, signal: AbortSignal.timeout(timeoutMs) })) {
    if (ev.type === 'text') text += ev.delta
    else if (ev.type === 'done') {
      text = ev.text || text
      db.addReceipt({ ...ev.usage, model: model.id, ms: Date.now() - started, messageId: tag, agentId: tag, engine: model.engine, at: Date.now() })
    } else if (ev.type === 'error') throw new Error(ev.message)
  }
  return text
}
const wikiLlm = (system: string, prompt: string): Promise<string> => backgroundLlm(system, prompt, 'wiki')
// Documentos' cataloguer: summaries, dates, and putting away what people drop in their inbox (core/docs-brain.ts).
const docsBrain = new DocsBrain({
  docs,
  llm: (system, prompt, timeoutMs) => backgroundLlm(system, prompt, 'docs', timeoutMs),
  ready: backgroundReady,
  tucaId: () => db.agents().find((a) => a.kind === 'tuca')?.id,
  notify: (personId, title, text) => notifyAll(title, text, undefined, undefined, { to: [personId] }),
  routines,
  // The same limit `schedule_routine` keeps (Routines.schedule): the agent's own, counting the routines it has on.
  routineRoom: (agentId) => {
    const agent = db.agent(agentId)
    return !!agent && routines.forAgent(agentId).length < routineCap(agent.maxRoutines)
  },
  dmWith: (personId, agentId) => {
    const person = db.people().find((p) => p.id === personId)
    if (!person) return undefined
    try {
      assertAgentVisible(db, person, agentId)
    } catch {
      return undefined
    }
    const existing = db.conversations().find((c) => c.kind === 'dm' && c.name === agentId && dmOwner(c, db.ownerId()) === personId)
    if (existing) return existing.id
    const id = randomUUID()
    db.createConversation({ id, kind: 'dm', name: agentId, members: [agentId], owner: personId })
    emitConversations([id])
    return id
  },
  agents: () => db.agents()
})
// Files found on disk by the scan are not queued here: they are catalogued a few at a time at the next start (brain.start).
docs.deps.onSaved = (doc, why) => {
  if (why !== 'outside') docsBrain.enqueue(doc.id)
}
bg(docs.loaded.then(() => docsBrain.start()), 'docsBrain')
// A curation from someone's DM may read the pages held for them; any other, none that's held.
const curator = new WikiCurator({ wiki, db, settings, emitMessage: (message) => emit({ type: 'message', message }), llm: wikiLlm, hidden: (id) => wiki.heldTitles(id ? (dmOf(id) ?? undefined) : undefined), beforeWrite: () => gitSync.pull() })
// The review: by hand, or once a week when asked (checked every hour).
const reviewer = new WikiReviewer({ wiki, settings, llm: wikiLlm })
setInterval(() => {
  if (reviewer.due()) void reviewer.review().then(() => emit({ type: 'wiki' }))
}, 3600_000).unref()

// One DM per agent and person: found, or made (and shown) when there is none yet.
const dmWith = (agentId: string, personId: string): string => {
  const existing = db.conversations().find((c) => c.kind === 'dm' && c.name === agentId && dmOwner(c, db.ownerId()) === personId)
  if (existing) return existing.id
  const id = randomUUID()
  db.createConversation({ id, kind: 'dm', name: agentId, members: [agentId], owner: personId })
  emitConversations([id])
  return id
}

// WhatsApp messages arrived for an agent: it is woken in its DM with the owner, who reads one line
// about it there; the agent reads the messages themselves, told they come from outside.
const wakeAgent = (agentId: string, inbound: Inbound): void => {
  const agent = db.agent(agentId)
  if (!agent || agent.archived || !inbound.messages.length) return
  const conv = db.conversation(dmWith(agentId, db.ownerId()))
  if (!conv) return
  const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t)
  const hm = (at: number): string => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const { chat, messages } = inbound
  const last = messages[messages.length - 1]!
  const many = messages.length > 1 ? ` (${messages.length})` : ''
  const by = last.author ? `${last.author.name}: ` : ''
  const note = `WhatsApp · ${inbound.numberName} · ${chat.name}${many}: ${by}${clip(last.text.replace(/\s+/g, ' '), 200)}`
  // Text from outside that spells the block's closing tag would end the block early: its "<" gets a zero-width space.
  const safe = (t: string): string => t.replace(/<\/whatsapp/gi, '<​/whatsapp')
  // Each line carries the message's short id, what it answers and its label ([imagem], an audio's words).
  const linesOf = (ms: readonly WhatsAppMessage[]): string => ms.map((m) => safe(lineOf(m, chat.name, hm(m.at)))).join('\n')
  // From a group: its latest messages, with the ones that are for the agent named apart.
  const recent = inbound.recent ? [...inbound.recent.filter((r) => !messages.some((m) => m.id === r.id)), ...messages].sort((a, b) => a.at - b.at) : []
  const task = inbound.recent
    ? L('core.index.messagesInAWhatsappGroup', { number: safe(inbound.numberName), numberId: inbound.numberId, group: safe(chat.name), id: chat.id, lines: linesOf(recent), forYou: messages.map((m) => `#${shortId(m.id)}`).join(', '), send: inbound.send })
    : L('core.index.messagesArrivedOnWhatsapp', { safe: safe(inbound.numberName), numberId: inbound.numberId, safe2: safe(chat.name), id: chat.id, lines: linesOf(messages), send: inbound.send })
  void runner.runInbound(agent, conv, note, task, chatKey(inbound.numberId, chat.id), `WhatsApp · ${inbound.numberName} · ${chat.name}`).catch((e: unknown) => console.error('[whatsapp]', e))
}

// One audio at a time goes through dictation: several numbers receiving at once must not start several whisper runs.
let transcribing: Promise<unknown> = Promise.resolve()

// The team's WhatsApp numbers, in every workspace: each keeps its own (whatsapp.db, the links' sessions and the
// keys in its own data folder and secrets). With the test engines nothing links on its own (start is skipped).
const whatsapp = new WhatsApp({
  dir: dataDir,
  agents: () => db.agents().map((a) => ({ id: a.id, name: a.name, ...(a.archived ? { archived: true } : {}) })),
  changed: () => emit({ type: 'whatsapp' }),
  artifact: (id) => {
    const a = db.artifact(id)
    return a ? { path: join(dataDir, 'artifacts', a.id, a.name), name: a.name } : undefined
  },
  // What an audio says, through the same dictation as the microphone button; undefined when it isn't set up.
  transcribe: (wav) => {
    const run = transcribing.then(async () => {
      const status = await dictation()
      if (!status.ready) return undefined
      const voice = settings().voice
      return transcriber.transcribe(`whatsapp-${randomUUID()}`, wav.toString('base64'), status, voice?.detect ? undefined : settings().language)
    })
    transcribing = run.catch(() => undefined)
    return run
  },
  wake: wakeAgent,
  log: (text) => console.log(`[whatsapp] ${text}`),
  // Meta's official API: keys sealed with the app's secrets; Meta calls this server's https address, or the relay.
  secrets,
  ...(serverMode && publicUrl?.startsWith('https://') ? { server: publicUrl } : {}),
  relay: relayBase(),
  // A message an agent sent that Meta couldn't deliver: the owner hears why, in the agent's DM.
  failed: (agentId, text) => notifyAll(`WhatsApp · ${db.agent(agentId)?.name ?? ''}`, text, dmWith(agentId, db.ownerId()))
})

const runner = new Runner({
  mayAsk: (person) => reachOut.mayWrite(person, Date.now()),
  // With one person to write to, a yes that went through settles it; with several, the next reading says who was told.
  ownDone: (waiting) => waiting.length === 1 && stale.told(waiting[0]!.id),
  db,
  feedbackOn: () => feedback.on,
  engines: engineImpls,
  settings: () => enginesReady.then(settings),
  emit,
  workDir: join(dataDir, 'agents'),
  dataDir,
  // What an agent can ask for on a card: an isolated Linux only where Docker is (never inside a server's container).
  machine: { linux: !serverMode || onPath('docker'), here: serverMode ? 'server' : osOf() === 'mac' ? 'mac' : 'computer' },
  gateway,
  connectors,
  memory,
  computers,
  vault,
  traceText: (reply) => {
    if (envTraces || !vaultWarm) return false // the screen's text goes to the screen's address only, once the Vault's values are known
    const s = storedTraces()
    const by = s.text && s.textBy ? db.person(s.textBy) : undefined // gone, or no longer an admin: it goes nowhere until another admin turns it on
    return !!by && isAdmin(by) && readsFor(by)(reply)
  },
  // Once the reply it ended with is written down.
  workEnded: (job) => void setImmediate(usageWork, job),
  turnEnded: (t) => {
    const status = t.status === 'stopped' ? 'stopped' : t.status === 'failed' || t.status === 'limit_reached' || t.status === 'interrupted' ? 'error' : 'done'
    usageData.track(
      'turn_completed',
      {
        engine: t.engine,
        model: modelForUsage(t.model),
        model_name: modelNameOf(t.model),
        effort: t.effort ?? 'none',
        origin: t.origin,
        status,
        duration_ms: t.durationMs,
        first_output_ms: t.firstOutputMs,
        queue_ms: t.queueMs,
        start_ms: t.startMs,
        input_tokens: t.inputTokens,
        output_tokens: t.outputTokens,
        cache_read_tokens: t.cacheReadTokens,
        tool_calls: t.toolCalls,
        compacted: t.compacted,
        helpers: t.helpers
      },
      t.person
    )
    newAgents.replied(t.agentId, status, { engine: t.engine, model: modelForUsage(t.model), model_name: modelNameOf(t.model) }, t.person)
    if (status !== 'error') return
    // What the person saw it fail on, by kind: the app's own stops have their own code.
    const reason = t.reason === 'limit' || t.status === 'limit_reached' ? 'limit' : t.reason === 'loop' || t.reason === 'sleeping' || t.reason === 'errors' ? 'loop' : t.reason === 'stall' ? 'stalled' : t.reason === 'computer' ? 'computer' : undefined
    usageData.track('error_shown', { area: 'turn', code: reason ?? (t.error !== undefined ? errorKind(t.error) : 'unexpected') }, t.person)
  },
  browser,
  ...(serverMode ? {} : { apps: desktopApps }),
  whatsapp,
  routines,
  skills,
  wiki,
  docs,
  wikiCurator: curator,
  models: () => availableModels(settings(), allListed()),
  applyNow: (messageId, personId) => applyNow(messageId, personId),
  // Approvals and questions reach the phone with their buttons, through toPhone; a finished reply stays on the Mac.
  notify: (title, body, conversationId, kind, threadId, to, messageId) => {
    if (!kind) return notifyAll(title, body, conversationId, undefined, { threadId, ...(to ? { to } : {}) })
    const who = notifyTo(conversationId, to)
    toMain({ type: 'notify', title, body, conversationId, threadId, kind, ...(messageId ? { messageId } : {}), ...(who ? { to: who } : {}), sound: settings().sounds !== false })
    void push.send({ title, body, ...(conversationId ? { conversationId } : {}), ...(threadId ? { threadId } : {}), kind }, who)
  },
  jev: {
    key: (job) => {
      // A job reads the classifier chosen for it; with no job, Jev's own classifier, which is also
      // what an install from before the classifiers keeps using.
      const c = job ? classifierFor(settings(), job) : JEV_CLASSIFIER
      return c ? classifierKeyOf(c) : Promise.resolve(undefined)
    },
    target: (job) => classifierFor(settings(), job ?? 'routing')
  },
  onBusy: (busy) => toMain({ type: 'busy', busy }),
  onQuota: (quota, accountId) => {
    if (accountId) {
      const q = claudeWindows(quota)
      if (q) saveAccountQuota(accountId, q)
      return
    }
    db.setSettings({ quota })
    emit({ type: 'settings', settings: settings() })
  }
})

// Agents made specialists (src/core/specialty.ts): each topic studied as a reply of its own in a thread of
// the DM of whoever started it, and what it learned kept as a skill of the agent's.
const specializer = new Specializer({
  db,
  skills,
  emit,
  workspaceName: () => settings().workspaceName,
  dm: (agentId, personId) => dmWith(agentId, personId),
  reply: (agent, conv, threadId, note, task) => runner.runInThread(agent, conv, threadId, note, task),
  stop: (id) => runner.stop(id),
  ask: async (system, prompt) => (backgroundReady() ? backgroundLlm(system, prompt, 'specialty', 60_000) : undefined),
  extract: (name, data) => extractFile(name, data),
  // A given file's text, kept in the data folder until the agent reads it: <data>/specialty/<agent>/<id>.txt.
  files: {
    keep: (agentId, text) => {
      const key = `${agentId}/${randomUUID()}.txt`
      mkdirSync(join(dataDir, 'specialty', agentId), { recursive: true })
      writeFileSync(join(dataDir, 'specialty', key), text)
      return key
    },
    read: (key) => {
      if (!/^[\w-]+\/[\w-]+\.txt$/.test(key)) return undefined
      try {
        return readFileSync(join(dataDir, 'specialty', key), 'utf8')
      } catch {
        return undefined
      }
    }
  },
  // The same card the Tuca leaves to change an agent: the person applies it, or not, and can undo it.
  propose: (agent, conversationId, instructions) => {
    const message: Message = {
      id: randomUUID(),
      conversationId,
      author: { kind: 'agent', id: agent.id },
      text: L('core.specialty.iWroteMyInstructions'),
      at: Date.now(),
      run: { status: 'done', steps: [], proposals: [{ kind: 'agent', agentId: agent.id, changes: { instructions }, before: { instructions: agent.instructions }, id: randomUUID(), reason: L('core.specialty.fromWhatIStudied') }] }
    }
    db.saveMessage(message)
    emit({ type: 'message', message })
  }
})
runner.setPaused(!!settings().paused)
// With the text going in traces, the Vault's values are known before the first reply, so each is masked.
let vaultWarm = false
async function warmTraceText(): Promise<void> {
  if (!storedTraces().text) return
  await vault.warmAll().catch((e: unknown) => console.error('[telemetry]', e))
  vaultWarm = true
}
void warmTraceText()
// What the app cut when it closed goes on by itself once the agents' engines are found (see resumeInterrupted).
if (interrupted.length) void enginesReady.then(() => runner.resumeInterrupted(interrupted))
// Installs from before the Tuca get him at the first start after the introduction.
void enginesReady.then(() => {
  if (settings().onboarding?.done) ensureTuca()
  usageInventory()
  usageComputer()
})

if (defaultWorkspace) telegram = new Telegram({
  secrets,
  decide: (id, decision, reason) => (usageAction(db.ownerId(), 'approval', 'telegram'), runner.decide(id, decision, reason)),
  approval: (id) => db.approval(id),
  answer: (conversationId, text, threadId) => (usageAction(db.ownerId(), 'answer', 'telegram'), void runner.send(conversationId, text, [], threadId)),
  changed: () => emit({ type: 'settings', settings: settings() })
})

// Routines started by something on this Mac: POST http://127.0.0.1:WEBHOOK_PORT/gatilho/<token>.
const hooks = createServer((req, res) => {
  // The sign-in of a connector whose app registers a fixed address (Slack's) comes back here.
  if (req.method === 'GET' && req.url?.startsWith('/oauth/callback')) {
    void oauthCallback(new URL(req.url, 'http://localhost')).then(
      (text) => res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(text),
      (e: unknown) => res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(e instanceof Error ? e.message : String(e))
    )
    return
  }
  const m = /^\/gatilho\/([\w-]{10,})$/.exec(req.url ?? '')
  if (req.method !== 'POST' || !m) return void res.writeHead(404).end(L('core.index.usePostGatilhoCode'))
  let body = ''
  let tooBig = false
  req.setEncoding('utf8')
  req.on('data', (chunk: string) => {
    body += chunk
    if (body.length > 64_000) tooBig = true
  })
  req.on('end', () => {
    if (tooBig) return void res.writeHead(413).end(L('core.index.tooBigMax64Kb'))
    const r = routines.webhook(m[1]!, body, cleanHeaders(req.headers))
    res
      .writeHead(r === 'ok' ? 202 : r === 'busy' || r === 'paused' ? 409 : 404)
      .end(
        r === 'ok'
          ? L('core.index.routineFired')
          : r === 'busy'
            ? L('core.index.routineIsStillRunning')
            : r === 'paused'
              ? L('core.index.agentsArePaused')
              : L('core.index.noRoutineOnWithThatAddress')
      )
  })
})
hooks.on('error', (e) => console.error(`[gatilhos] porta ${runtimePorts.webhook}:`, e.message))


void ready.then(async () => {
  toMain({ type: 'ready' })
  workspaceSummary()
  await runner.expireApprovals()
  const settled = await runner.settleDecidedRuns()
  if (settled) console.log(`[core] ${settled} reply(ies) closed: their approval was decided without them`)
  setInterval(() => void runner.expireApprovals(), 60_000).unref()
  // A thread that went quiet gets its own summary, and the memories in it.
  setInterval(() => void memory.sweep().catch((e: unknown) => console.error('[memory]', e)), 60_000).unref()
  // A question to someone that waited past its deadline: its requester hears of it.
  setInterval(() => runner.sweepQuestions(), 60_000).unref()
  setInterval(() => runner.sweepDelegations(), 60_000).unref()
  setInterval(() => runner.sweepRetries(), 60_000).unref()
  setInterval(() => runner.sweepBackground(), 60_000).unref()
  setInterval(() => void runner.putCopiesAway(), 3_600_000).unref()
  if (!fake) {
    // A port taken (another Tucano open, say) is logged and the rest goes on: a call there reaches
    // a server that doesn't know its token, never this workspace's data.
    hooks.listen(runtimePorts.webhook, '127.0.0.1')
    void telegram?.start()
    void whatsapp.start().catch((e: unknown) => console.error('[whatsapp]', e))
  }
  // The addresses from outside its people turned on: each one's line to the relay (none: nothing to do).
  void outsideHooks.sync()
  // A copy of the database once a day, the last 7 kept. The core goes on answering while it is written.
  const daily = async (): Promise<void> => {
    await backupIfDue(db, backups, workspaceLabel(db.getSettings(DEFAULTS))).catch((e: unknown) => console.error('[backup]', e))
    // People removed over 30 days ago: their DMs and memories go (checked hourly, due once a day at most),
    // after the copy, which still has them.
    try {
      purged(people.sweep())
    } catch (e) {
      console.error('[people]', e)
    }
  }
  void daily()
  setInterval(() => void daily(), 3_600_000).unref()
  // Connectors and computers start programs: they're found on the login shell's PATH.
  await pathReady
  connectors.connectAll()
  giveAwaitedAccess() // a connector that came while the app was closed (a restored copy)
  returnChannelFolders()
  for (const a of db.agents()) if (a.computer && !a.archived) void computers.refresh(a)
  await enginesReady
  routines.start()
  // A prompt of mine that was still queued when the app closed goes now (runs.ts, resumeQueued).
  void runner.resumeQueued()
  runner.resumeBackground()
  // What the wiki's curator was about to read when the app closed.
  curator.resume()
  // A study the app closed on goes on from the topic it was on; the ones kept weekly look for what changed.
  specializer.resume()
  setInterval(() => specializer.sweepWeekly(), 3_600_000).unref()
  // Not with the test engines: what they answer isn't an answer to this.
  if (!fake) {
    setInterval(() => void reachOut.sweep(), 60_000).unref()
    setInterval(() => void stale.sweep(), 60_000).unref()
  }
  // A Tucano that had more people (or an invite out) before the heritage existed gets it now.
  if (db.people({ removed: true }).length > 1 || db.invites().length) inherit()
}).catch((e: unknown) => {
  console.error('[core] startup failed', e)
  process.exit(1)
})
toMain({ type: 'login_item', open: !!settings().openAtLogin })

// Channels used to lend a project folder to their members; those folders go back.
function returnChannelFolders(): void {
  for (const agent of db.agents()) {
    const folders = agent.folders ?? []
    const kept = folders.filter((f) => !('channelId' in f))
    if (kept.length < folders.length) setFolders(agent, kept)
  }
}

// A card's change to an agent. Folders don't go through saveAgent (it never stores them):
// they are set apart, and a folder newly lent is checked again as lendFolder checks it, since the card
// may have waited. `check`: false when undoing, which puts back folders that were lent before.
function applyAgentChanges(agent: Agent, changes: AgentChanges, channelIds: string[], ctx: Ctx, check: boolean): void {
  const { folders, ...rest } = changes
  let lent: LentFolder[] | undefined
  if (folders !== undefined) {
    const had = new Set((agent.folders ?? []).map((f) => f.path))
    lent = (folders ?? []).map((f) => {
      if (!check || had.has(f.path)) return f
      const why = checkFolder(f.path, { dataDir, named: true })
      if (why) throw new UserError(why)
      return { ...f, path: realpathSync(f.path) }
    })
  }
  if (Object.keys(rest).length) api.saveAgent({ agent: { ...agent, ...rest }, channelIds }, ctx)
  if (lent) setFolders(db.agent(agent.id) ?? agent, lent)
}

function setFolders(agent: Agent, folders: NonNullable<Agent['folders']>): void {
  db.setFolders(agent.id, folders)
  emit({ type: 'agent', agent: db.agent(agent.id)! })
  if (agent.computer) void computers.ensure(agent.id).catch((e: unknown) => console.error('[computer]', e))
}

function emitConversations(ids?: string[]): void {
  for (const c of db.conversations()) if (!ids || ids.includes(c.id)) emit({ type: 'conversation', conversation: c })
}

// The #names the channels have (but `except`'s own).
const channelNames = (except?: string): string[] => db.conversations().filter((c) => c.kind === 'channel' && c.id !== except).map((c) => c.name)
// A #name no channel has: the one asked, or it with a number.
const freeChannelName = (name: string, except?: string): string => freeName(name, channelNames(except))
// The #name a person asked for by hand. Taken by a channel they see: that is said. Taken only by closed channels
// they aren't in: it gets a number without a word (that those exist is not theirs to know).
function askedChannelName(ctx: Ctx, name: string, except?: string): string {
  const clash = db.conversations().filter((c) => c.kind === 'channel' && c.name === name && c.id !== except)
  if (clash.some((c) => people.canSeeConversation(ctx.person, c))) throw new Error(L('core.index.theresAlreadyANameChannel', { name }))
  return clash.length ? freeChannelName(name, except) : name
}
const personNamed = (id: string): string => db.person(id)?.name ?? L('core.index.someoneElse')
// A line of the Tucano's own in a conversation ("Agora quem cuida deste grupo é a Júlia").
function systemLine(conversationId: string, text: string): void {
  const m: Message = { id: randomUUID(), conversationId, author: { kind: 'system' }, text, at: Date.now() }
  db.saveMessage(m)
  emit({ type: 'message', message: m })
}
// A closed channel gets a new keeper: said in the channel, and told to them.
function keepChannel(id: string, to: string, line: string): void {
  db.setChannelKeeper(id, to)
  systemLine(id, line)
  const c = db.conversation(id)
  notifyAll(L('core.index.youLookAfterAGroupNow'), L('core.index.nameYouAddAndRemovePeople', { label: c?.label, hasLabel: c?.label != null, name: c?.label == null ? c?.name : undefined }), id, undefined, { to: [to] })
}
// Someone no longer reads a channel: their open pages drop it, with what was theirs alone there.
function leftChannel(id: string, personId: string): void {
  db.unwatchIn(id, personId)
  emit({ type: 'conversation_removed', id, for: personId })
}

const demoPath = join(process.cwd(), 'scripts', 'demo-mcp-server.mjs')

// The Tuca, made once (the introduction, or the first start after it) and kept
// even when archived. His model: the one given, else a plan's, else the router's
// or the memory's, which the introduction made sure work.
// Each person has several conversations with him, one per request, each kept with its own session:
// every way to him opens the one that was last talked in. `fresh` ("Nova conversa") starts another and
// keeps the others; one that nobody wrote in yet is the new one already, so empty ones don't pile up.
// A model runs here when its harness is chosen and signed in.
function worksWith(s: Settings): (id: string) => boolean {
  return (id) => {
    const m = modelInfo(id)
    return !!m?.id && s.engines[m.engine].loggedIn
  }
}
// The first that runs: the one given, a plan's, the router's or the memory's, or any a harness lists.
function readyModel(s: Settings, first?: string): string | undefined {
  const works = worksWith(s)
  return [first, 'sonnet', 'gpt-5.6-luna', s.routerModel, s.memoryModel, availableModels(s, allListed())[0]?.id].find((id): id is string => !!id && id !== 'jev' && works(id))
}

// What an agent made without anyone picking starts with: a model that runs here, and the install's limit.
const newAgentDefaults = (): { modelId: string; limit: number } => {
  const s = settings()
  return { modelId: readyModel(s, s.defaultModel) ?? 'sonnet', limit: s.defaultLimit }
}

// Agents made here by something other than their form (the store, a team file, another app): the ones with the
// team's own model and limit follow them, and the first team of a Tucano sets its model.
function joining<T>(make: () => T): T {
  const here = new Set(db.agents().map((a) => a.id))
  const made = make()
  seedTeamDefaults(db, settings())
  for (const a of db.agents()) if (!here.has(a.id)) db.saveAgent(withFollows(a, undefined, settings()))
  return made
}

// In a Tucano with people an agent's @ may not read as a person's, nor its name, as in saveAgent: what the
// store's review and its add both go by.
const storeGuard = (): StoreGuard => ({
  taken: db.teamMode() ? [...db.people(), ...db.removedPeople()].flatMap((p) => Object.values(personHandles(p))).filter(Boolean) : [],
  refuse: (a) => people.agentNameError(a)
})
// Why a Linux computer can't run here now, or nothing: a server without Docker never offers one (the agent
// page leaves it out, see isolatedComputers); elsewhere, what Docker says about itself.
const linuxProblem = async (): Promise<string | undefined> => (serverMode && !onPath('docker') ? dockerMissing(true) : computers.linuxProblem())
// For a store item whose agent comes with a computer: Docker installed but closed doesn't keep it off. The
// computer arrives on and starts the first time it's used with Docker open; until then its card says to open it.
const storeComputerProblem = async (): Promise<string | undefined> => {
  const problem = await linuxProblem()
  return problem === noDocker() ? undefined : problem
}

// The store's agents that were waiting for a service get its access now that a connector for it is here
// (src/core/store.ts). No one did it: the activity says so with no person, as the app's own doing.
function giveAwaitedAccess(): void {
  for (const g of giveAwaited(db)) {
    emit({ type: 'agent', agent: db.agent(g.agent)! })
    record(undefined, 'agent.updated', g.agent, { name: g.name, access: g.connectors.join(', ') })
  }
}

// `person`: whose builder screen it is: each person has their own DM with him. `hello`: his first message in a
// DM made now, in place of the usual one (someone invited gets their welcome).
function ensureTuca(modelId?: string, fresh = false, person = db.ownerId(), hello?: string): { agentId: string; conversationId: string } {
  const s = settings()
  const works = worksWith(s)
  let tuca = db.agents().find((a) => a.kind === 'tuca')
  // Made before he helped with the app: what he does and says, as it is now.
  const current = tuca && tucaUpToDate(tuca)
  if (current) {
    tuca = current
    db.saveAgent(tuca)
    emit({ type: 'agent', agent: tuca })
  }
  // A harness turned off since: the model given now, if it works.
  if (tuca && !works(tuca.modelId) && modelId && works(modelId)) {
    tuca = { ...tuca, modelId }
    db.saveAgent(tuca)
    emit({ type: 'agent', agent: tuca })
  }
  if (!tuca) {
    const model = readyModel(s, modelId)
    tuca = tucaAgent(model ?? 'sonnet', db.agents().map((a) => a.handle))
    db.saveAgent(tuca)
    emit({ type: 'agent', agent: tuca })
  }
  // The one last talked in comes first; one nobody wrote in yet is where a new conversation starts.
  const mine = tucaConversations(tuca.id, person)
  let dm = fresh ? mine.find((c) => !db.firstRequest(c.id)) : mine[0]
  if (!dm) {
    const id = randomUUID()
    db.createConversation({ id, kind: 'dm', name: tuca.id, members: [tuca.id], owner: person })
    const first: Message = { id: randomUUID(), conversationId: id, author: { kind: 'agent', id: tuca.id }, text: hello ?? tucaHello(), at: Date.now() }
    db.saveMessage(first)
    emitConversations([id])
    emit({ type: 'message', message: first })
    dm = db.conversation(id)!
  }
  return { agentId: tuca.id, conversationId: dm.id }
}

// Someone who just came in with an invite: the Tuca's welcome waits in their DM with him, written once, in their
// language (who invited them and for what, where to begin), and their app opens there. Not before the owner's
// introduction made the Tuca: there's no one to welcome them yet.
function welcomeGuest(person: Person, language: Lang): void {
  if (!settings().onboarding?.done) return
  const guest = db.prefs(person.id).onboarding?.guest
  const leve = db.viewModeOf(person.id) === 'leve'
  const channels = db
    .conversations()
    .filter((c) => c.kind === 'channel' && !c.pair && !c.archived && people.canSeeConversation(person, c))
    .slice(0, 5)
    .map((c) => (leve ? (c.label ?? c.name) : `#${c.name}`))
  const others = db
    .people()
    .filter((p) => p.id !== person.id)
    .slice(0, 6)
    .map((p) => p.name)
  const team = settings().workspaceLabel?.trim()
  const hello = inLang(language, () => tucaWelcome({ name: person.name, ...(team ? { team } : {}), ...(guest?.by ? { by: guest.by } : {}), ...(person.about ? { about: person.about } : {}), channels, people: others, leve }))
  ensureTuca(undefined, false, person.id, hello)
}

// A person's conversations with the Tuca, the one last talked in first.
function tucaConversations(tucaId: string, person: string): Conversation[] {
  return db
    .conversations()
    .filter((c) => c.kind === 'dm' && c.name === tucaId && dmOwner(c, db.ownerId()) === person)
    .sort((a, b) => (b.lastAt ?? b.createdAt ?? 0) - (a.lastAt ?? a.createdAt ?? 0))
}

// A conversation with the Tuca is named after what the person first asked there: its own words at once
// (src/shared/titles.ts), then the title a cheap model gives that request (src/core/titles.ts), unless
// the person named the conversation themselves meanwhile.
function nameTucaConversation(m: Message): void {
  if (m.author.kind !== 'person' || m.threadId) return
  const where = db.conversationOwner(m.conversationId)
  if (where?.kind !== 'dm' || db.agent(where.name)?.kind !== 'tuca') return
  const c = db.conversation(m.conversationId)!
  const first = db.firstRequest(c.id)
  if (first?.id !== m.id) return
  const own = shortTitle(m.text)
  const next = !c.title ? m.title || own : c.title === own && m.title ? m.title : undefined
  if (!next || next === c.title) return
  db.setConversationTitle(c.id, next)
  hub.emit({ type: 'conversation', conversation: db.conversation(c.id)! })
}

// One of a reply's proposals changed: settled once (applied, with what it made or changed, or
// dismissed), or told why applying it didn't work. A reply from before (one `proposal`) gets the list.
type ProposalPatch = { state?: 'applied' | 'dismissed'; appliedId?: string; error?: string; agentIds?: string[]; auto?: true; undo?: UndoInfo; changes?: AgentChanges }
function patchProposal(messageId: string, index: number, patch: ProposalPatch): void {
  restoreCards(messageId)
  const m = db.message(messageId)
  const list = proposalsOf(m?.run)
  const p = list[index]
  if (!m?.run || !p || p.state) return
  const proposals = list.map((x, i) => (i === index ? ({ ...x, ...patch } as Proposal) : x))
  if (patch.state || !patch.error) delete proposals[index]!.error
  saveProposals(m, proposals)
  if (patch.state) emit({ type: 'inbox' }) // one a member had sent the admins leaves their inbox
}
// A reply's cards as they are now (a reply from before, with one `proposal`, gets the list).
function saveProposals(m: Message, proposals: Proposal[]): void {
  proposals.forEach((p, i) => remember(m.id, i, p))
  const { proposal: _old, ...run } = m.run!
  const updated: Message = { ...m, run: { ...run, proposals } }
  db.saveMessage(updated)
  emit({ type: 'message', message: updated })
}
function settleProposal(messageId: string, index: number, appliedId?: string, extra: ProposalPatch = {}): void {
  patchProposal(messageId, index, { ...extra, state: appliedId ? 'applied' : 'dismissed', ...(appliedId ? { appliedId } : {}) })
}

// The agents a card needs from its own reply (`needs`), as made: the new-agent card's, a team's.
function neededAgents(messageId: string, p: Proposal): string[] {
  const run = db.message(messageId)?.run
  return (p.needs ?? []).map((name) => {
    const same = (n: string): boolean => n.toLowerCase() === name.toLowerCase()
    const d = run?.agentDraft
    if (d && same(d.name) && d.state === 'created' && d.agentId && db.agent(d.agentId)) return d.agentId
    for (const t of proposalsOf(run)) {
      if (t.kind !== 'team' || t.state !== 'applied') continue
      const at = t.agents.findIndex((a) => same(a.name))
      const id = at >= 0 ? t.agentIds?.[at] : undefined
      if (id && db.agent(id)) return id
    }
    // Still to make from a card of this reply: that card first.
    const here = (d && !d.state && same(d.name)) || proposalsOf(run).some((t) => t.kind === 'team' && !t.state && t.agents.some((a) => same(a.name)))
    // In no card of this reply (another took its place, or it was never proposed), but there is one by
    // that name, made from another card or by hand: that one.
    const named = here ? [] : db.agents().filter((a) => !a.archived && a.kind !== 'tuca' && same(a.name))
    if (named.length === 1) return named[0]!.id
    throw new Error(
      here
        ? L('core.index.createNameFirstItsInACard', { name })
        : L('core.index.createNameFirstItIsntInAny', { name })
    )
  })
}

// A Tuca's card is settled once: created (with the agent) or dismissed.
function settleDraft(messageId: string, agentId?: string, extra: Pick<AgentDraft, 'auto' | 'undo'> = {}): void {
  restoreCards(messageId)
  const m = db.message(messageId)
  if (!m?.run?.agentDraft || m.run.agentDraft.state) return
  saveDraft(m, { ...m.run.agentDraft, state: agentId ? 'created' : 'dismissed', ...(agentId ? { agentId, ...extra } : {}) })
  emit({ type: 'inbox' }) // one a member had sent the admins leaves their inbox
}
function saveDraft(m: Message, agentDraft: AgentDraft): void {
  remember(m.id, 'draft', agentDraft)
  const updated: Message = { ...m, run: { ...m.run!, agentDraft } }
  db.saveMessage(updated)
  emit({ type: 'message', message: updated })
}

// What each card became once settled (applied, discarded, undone), kept by the core apart from the
// message, by the card's id (one from before ids: its message and place). The message is what the
// screens show, and a copy of it from before a click once overwrote it (see keepDecided): this still
// says "applied" then, so the card is put back as it was and applying it again makes nothing twice.
const cardKey = (messageId: string, at: number | 'draft', id?: string): string => `card:${id ?? `${messageId}#${at}`}`
function remember(messageId: string, at: number | 'draft', card: Proposal | AgentDraft): void {
  if (card.state) db.setMeta(cardKey(messageId, at, card.id), JSON.stringify(card))
}
function remembered<T extends Proposal | AgentDraft>(messageId: string, at: number | 'draft', card: T): T | undefined {
  const saved = db.meta(cardKey(messageId, at, card.id))
  return saved ? (JSON.parse(saved) as T) : undefined
}
// A reply's cards that lost what was done with them, back as they were settled.
function restoreCards(messageId: string): void {
  const m = db.message(messageId)
  if (!m?.run) return
  let lost = false
  const list = proposalsOf(m.run).map((p, i) => {
    const was = p.state ? undefined : remembered(messageId, i, p)
    if (!was?.state || was.kind !== p.kind) return p
    lost = true
    return was
  })
  if (lost) saveProposals(m, list)
  const now = db.message(messageId)!
  const d = now.run?.agentDraft
  const was = d && !d.state ? remembered(messageId, 'draft', d) : undefined
  if (was?.state) saveDraft(now, was)
}

// The agent a new-agent card proposes, made the way "Criar" makes it, with how to take it back.
function createDraft(ctx: Ctx, messageId: string, auto = false): { agentId: string; conversationId: string } {
  restoreCards(messageId)
  const d = db.message(messageId)?.run?.agentDraft
  if (!d) throw new Error(L('core.index.thatProposalNoLongerExists'))
  if (d.state === 'created' && d.agentId) throw new Error(L('core.index.thatAgentWasAlreadyCreated'))
  if (d.state === 'undone') throw new Error(L('core.index.thatProposalWasUndone'))
  const agent = withFollows({ ...agentFromDraft(d, db.agents().map((a) => a.handle), settings().defaultLimit), owner: ctx.person.id }, undefined, settings())
  db.saveAgent(agent)
  emit({ type: 'agent', agent })
  record(ctx, 'agent.created', agent.id, { name: agent.name })
  usageAgent(agent, 'tuca', ctx.person.id)
  settleDraft(messageId, agent.id, { ...(auto ? { auto: true as const } : {}), undo: { until: Date.now() + UNDO_MS, stamps: { [agent.id]: agentStamp(db.agent(agent.id)!) } } })
  const conversationId = randomUUID()
  db.createConversation({ id: conversationId, kind: 'dm', name: agent.id, members: [agent.id], owner: ctx.person.id })
  emitConversations([conversationId])
  return { agentId: agent.id, conversationId }
}


// An agent's new @handle, written where the old one was called: routine requests and the other agents'
// instructions (its own too, unless `skip`: the same card gives it new ones). The Tuca's are the app's, and
// what was said in conversations stays as it was said. Desfazer renames back the same way (to → from).
// Only the text changes: when a routine runs next stays as it was. What was rewritten, for the card.
function renameMentions(ctx: Ctx, from: string, to: string, skip?: string): NonNullable<UndoInfo['mentions']> {
  const out: NonNullable<UndoInfo['mentions']> = { routines: {}, agents: {} }
  for (const r of db.routines()) {
    const next = renameMention(r.prompt, from, to)
    if (next === r.prompt) continue
    const saved = routines.setPrompt(r.id, next)
    if (saved) record(ctx, 'routine.updated', r.id, routineDetail(db, saved))
    out.routines[r.id] = { before: r.prompt, after: next }
  }
  for (const a of db.agents()) {
    if (a.deleted || a.kind === 'tuca' || a.id === skip) continue
    const next = renameMention(a.instructions, from, to)
    if (next === a.instructions) continue
    db.saveAgent({ ...a, instructions: next })
    emit({ type: 'agent', agent: db.agent(a.id)! })
    record(ctx, 'agent.updated', a.id, { name: a.name })
    out.agents[a.id] = { before: a.instructions, after: next }
  }
  return out
}

// The @handle changes a reply's cards made, in order: applied (the agent is @to now) or applied and
// taken back since (it is @from again). Its other cards were written in the words of the moment they were
// proposed, so what they put in (an agent's instructions, a routine's request) goes in as the renames
// stand now, and what they compare (has it changed since?) is compared with the agent under either @.
type Rename = { index: number; agentId: string; from: string; to: string; on: boolean }
function renamesIn(messageId: string): Rename[] {
  return proposalsOf(db.message(messageId)?.run).flatMap((q, index) =>
    q.kind === 'agent' && q.changes.handle && q.undo?.prior?.handle && (q.state === 'applied' || q.state === 'undone') ? [{ index, agentId: q.agentId, from: q.undo.prior.handle, to: q.changes.handle, on: q.state === 'applied' }] : []
  )
}
// A text in the @s of now: an applied rename's old @ becomes the new one, an undone one's new @ the old one.
const asNow = (text: string, rs: Rename[], except?: number): string => rs.reduce((t, r) => (r.index === except ? t : r.on ? renameMention(t, r.from, r.to) : renameMention(t, r.to, r.from)), text)
// A text with each renamed agent under one name, whichever @ it was written with: to compare across a rename.
const canon = (text: string, rs: Rename[]): string => rs.reduce((t, r) => renameMention(renameMention(t, r.from, `~${r.agentId}`), r.to, `~${r.agentId}`), text)
// Whether a routine is as a stamp took it (routineStamp), its request compared across the reply's renames.
const sameRoutineStamp = (stamp: string, r: Routine, rs: Rename[]): boolean => {
  if (!rs.length) return stamp === routineStamp(r)
  const then = JSON.parse(stamp) as Routine
  return routineStamp({ ...then, prompt: canon(then.prompt ?? '', rs) }) === routineStamp({ ...r, prompt: canon(r.prompt, rs) })
}
// A routine this card would add next to one the agent already has by that name: refused (the Tuca changes that one with substitui).
function twinRoutine(agentId: string, name: string, except?: string): void {
  const twin = db.routines().find((r) => r.agentId === agentId && r.id !== except && r.name.trim().toLowerCase() === name.trim().toLowerCase())
  if (twin) throw new Error(L('core.index.thatAgentAlreadyHasTheRoutine', { name: db.agent(agentId)?.name, hasName: db.agent(agentId)?.name != null, name2: twin.name }))
}

// A member's card for agents or a team: it went to the admins instead of being applied.
class Forwarded extends Error {}
// A card the Tuca's reply would have applied by itself, left for the person to click: what they
// couldn't apply by clicking, they can't have applied for them either.
class Skipped extends Error {}

// One card of a reply, done the way the screens do it (and checked the same way). `batch`: part of
// "apply all", which tells the admins once for everything a member sent them. `auto`: applied by
// itself as the Tuca proposed it (applyNow), where a member's card for agents stays a card instead.
function applyOne(ctx: Ctx, messageId: string, index: number, batch = false, auto = false): { id: string } {
  restoreCards(messageId)
  const p = proposalsOf(db.message(messageId)?.run)[index]
  if (!p) throw new Error(L('core.index.thatProposalNoLongerExists'))
  if (p.state) throw new Error(p.state === 'applied' ? L('core.index.thatProposalWasAlreadyApplied') : p.state === 'undone' ? L('core.index.thatProposalWasUndone') : L('core.index.thatProposalWasDiscarded'))
  // Agents are the admins': a member's card goes to them instead (they get what it proposes).
  if ((p.kind === 'agent' || p.kind === 'team' || p.kind === 'archive') && !isAdmin(ctx.person)) {
    if (auto) throw new Skipped()
    const what = p.kind === 'agent' ? L('core.index.changeAnAgent', { name: db.agent(p.agentId)?.name, hasName: db.agent(p.agentId)?.name != null }) : p.kind === 'archive' ? L('core.index.archiveNames', { names: p.names.join(', ') }) : L('core.index.createAgents', { agents: p.agents.map((a) => a.name).join(', ') })
    if (!batch) notifyAll(L('core.index.nameAsksToWhat', { name: ctx.person.name, what }), p.reason ?? L('core.index.tucaProposalOnlyAnAdminCan'), undefined, undefined, { to: db.people().filter(isAdmin).map((x) => x.id) })
    record(ctx, 'proposal.forwarded', messageId, { kind: p.kind, index })
    if (!batch) emit({ type: 'inbox' })
    throw new Forwarded(L('core.index.onlyAnAdminCanApplyThisThe'))
  }
  if (p.kind === 'routine' && !p.replaces) mayRoutine(ctx, { scope: p.routine.scope, owner: ctx.person.id })
  const needed = neededAgents(messageId, p)
  let id: string
  // How to take it back, kept with the card: what it changed, as it was, and what it made, as made.
  const until = Date.now() + UNDO_MS
  const extra: ProposalPatch = auto ? { auto: true } : {}
  if (p.kind === 'agent') {
    const agent = db.agent(p.agentId)
    if (!agent || agent.archived) throw new Error(L('core.index.thatAgentNoLongerExists'))
    // A skill is checked before the agent fields: a missing one refuses the card whole, instead of
    // leaving the fields applied and the skill not.
    const everyone = db.agents().filter(isTeam).map((a) => a.id)
    for (const sc of p.skills ?? []) {
      const k = db.skill(sc.skillId)
      if (!k) throw new Error(L('core.index.thatSkillNoLongerExists'))
      // Checked again here: another card may have taken the others off since this one was proposed.
      if (!sc.on && lastFollower(k, agent.id, everyone)) throw new Error(lastFollowerError(agent.name, k.name))
    }
    const channelIds = db.conversations().filter((c) => c.kind === 'channel' && c.members.includes(agent.id)).map((c) => c.id)
    const prior = Object.fromEntries(Object.keys(p.changes).map((k) => [k, agent[k as keyof AgentChanges]])) as AgentChanges
    // Instructions written before a rename in this same reply call the agent by its @ of now.
    const changes = p.changes.instructions !== undefined ? { ...p.changes, instructions: asNow(p.changes.instructions, renamesIn(messageId)) } : p.changes
    applyAgentChanges(agent, changes, channelIds, ctx, true)
    // A new @handle: what calls the old one (routine requests, instructions) calls the new one.
    const mentions = p.changes.handle && p.changes.handle !== agent.handle ? renameMentions(ctx, agent.handle, p.changes.handle, p.changes.instructions !== undefined ? agent.id : undefined) : undefined
    if (p.skills?.length) {
      const skillPriors: Record<string, { before: string[]; after: string[] }> = {}
      for (const sc of p.skills) {
        const k = db.skill(sc.skillId)!
        const after = skillAgentsFor(k, agent.id, sc.on, everyone)
        skillPriors[sc.skillId] = { before: k.agents, after }
        skills.save({ id: k.id, name: k.name, description: k.description, body: k.body, agents: after, source: k.source })
      }
      extra.undo = { until, prior, skillPriors }
    } else extra.undo = { until, prior }
    if (mentions) extra.undo.mentions = mentions
    id = agent.id
  } else if (p.kind === 'routine' && p.replaces) {
    // A routine that exists, changed in place: as it was is kept to put it back.
    const prev = db.routine(p.replaces)
    if (!prev) throw new Error(L('core.index.routineNameNoLongerExists', { name: p.was?.name ?? p.routine.name }))
    reach(ctx, prev.conversationId)
    mayRoutine(ctx, prev)
    // Changed since it was proposed: refused. A rename this same reply made in its request isn't a change.
    const rs = renamesIn(messageId)
    if (p.was && !sameRoutineStamp(routineStamp({ ...prev, ...p.was }), prev, rs)) throw new Error(L('core.index.routineNameChangedAfterThis', { name: prev.name }))
    if (p.routine.conversationId) reach(ctx, p.routine.conversationId)
    assertAgentVisible(db, ctx.person, p.routine.agentId)
    twinRoutine(p.routine.agentId, p.routine.name, prev.id)
    const conversationId = p.routine.conversationId || api.openDm({ agentId: p.routine.agentId }, ctx)
    const saved = routines.save({ ...p.routine, prompt: asNow(p.routine.prompt, rs), id: prev.id, conversationId, ...(prev.trigger ? { trigger: prev.trigger } : {}), ...(prev.scope ? { scope: prev.scope } : {}) }, ctx.person.id)
    id = saved.id
    record(ctx, 'routine.updated', id, routineDetail(db, saved))
    extra.undo = { until, routines: [prev], stamps: { [id]: routineStamp(db.routine(id) ?? saved) } }
  } else if (p.kind === 'routines') {
    // Routines that exist, all checked before any changes: deleted, or turned on or off. As they were is kept.
    const list = p.ids.map((rid, i) => {
      const r = db.routine(rid)
      if (!r) throw new Error(L('core.index.routineNamesNoLongerExists', { names: p.names[i] ?? rid }))
      reach(ctx, r.conversationId)
      mayRoutine(ctx, r)
      const a = db.agent(r.agentId)
      if (p.action === 'enable' && (!a || a.archived)) throw new Error(L('core.index.agentOfTheRoutineNameIsArchived', { name: r.name }))
      return r
    })
    for (const r of list) {
      if (p.action === 'delete') {
        record(ctx, 'routine.removed', r.id, routineDetail(db, r))
        routines.remove(r.id)
      } else {
        const now = routines.setEnabled(r.id, p.action === 'enable')
        record(ctx, 'routine.updated', r.id, routineDetail(db, now ?? r))
      }
    }
    id = list[0]!.id
    extra.undo = { until, routines: list, ...(p.action === 'delete' ? {} : { stamps: Object.fromEntries(list.map((r) => [r.id, routineStamp(db.routine(r.id) ?? r)])) }) }
  } else if (p.kind === 'archive') {
    // Agents archived at once: the routines that were on (archiving turns them off) are kept, to turn back on.
    const agents = p.agentIds.map((aid, i) => {
      const a = db.agent(aid)
      if (!a || a.deleted) throw new Error(L('core.index.thatAgentNoLongerExists2', { names: p.names[i], hasNames: p.names[i] != null }))
      if (a.kind === 'tuca') throw new Error(L('core.index.tucaIsPartOfTheAppAndCant'))
      if (a.archived) throw new Error(L('core.index.nameIsAlreadyArchived', { name: a.name }))
      assertAgentVisible(db, ctx.person, a.id)
      return a
    })
    const wereOn = db.routines().filter((r) => p.agentIds.includes(r.agentId) && r.enabled)
    for (const a of agents) api.archiveAgent({ id: a.id, archived: true }, ctx)
    id = agents[0]!.id
    // Each agent and each routine as left, so Desfazer turns back on only what no one touched since.
    extra.undo = { until, routines: wereOn, stamps: Object.fromEntries([...agents.map((a) => [a.id, agentStamp(db.agent(a.id)!)]), ...wereOn.map((r) => [r.id, routineStamp(db.routine(r.id) ?? r)])]) }
  } else if (p.kind === 'routine') {
    if (p.routine.conversationId) reach(ctx, p.routine.conversationId)
    const agentId = needed[0] ?? p.routine.agentId
    assertAgentVisible(db, ctx.person, agentId)
    // Checked again here: one by that name may have been made by hand since the card was proposed.
    twinRoutine(agentId, p.routine.name)
    const conversationId = p.routine.conversationId || api.openDm({ agentId }, ctx)
    const made = routines.save({ ...p.routine, prompt: asNow(p.routine.prompt, renamesIn(messageId)), agentId, conversationId }, ctx.person.id)
    id = made.id
    record(ctx, 'routine.created', id, routineDetail(db, made))
    extra.undo = { until, stamps: { [id]: routineStamp(db.routine(id) ?? made) } }
  } else if (p.kind === 'channel') {
    id = api.createChannel({ name: p.name, ...(p.threads ? { threads: true } : {}) }, ctx)
    api.setChannelMembers({ id, agentIds: [...new Set([...p.members, ...needed])] }, ctx)
    if (p.topic) api.setTopic({ id, topic: p.topic }, ctx)
    extra.undo = { until }
  } else {
    // A team: its agents, each with a DM, and the channel they share when there is one.
    if (p.channel && db.conversations().some((c) => c.kind === 'channel' && c.name === p.channel!.name)) throw new Error(L('core.index.theresAlreadyANameChannel', { name: p.channel.name }))
    const made: string[] = []
    for (const d of p.agents) {
      const agent = withFollows({ ...agentFromDraft(d, db.agents().map((a) => a.handle), settings().defaultLimit), owner: ctx.person.id }, undefined, settings())
      db.saveAgent(agent)
      emit({ type: 'agent', agent })
      record(ctx, 'agent.created', agent.id, { name: agent.name })
      usageAgent(agent, 'tuca', ctx.person.id)
      api.openDm({ agentId: agent.id }, ctx)
      made.push(agent.id)
    }
    extra.agentIds = made
    if (p.channel) {
      id = api.createChannel({ name: p.channel.name, ...(p.channel.threads ? { threads: true } : {}) }, ctx)
      api.setChannelMembers({ id, agentIds: made }, ctx)
      if (p.channel.topic) api.setTopic({ id, topic: p.channel.topic }, ctx)
    } else id = made[0]!
    extra.undo = { until, stamps: Object.fromEntries(made.map((a) => [a, agentStamp(db.agent(a)!)])) }
  }
  settleProposal(messageId, index, id, extra)
  return { id }
}

// The end of a Tuca reply: what it proposed inside the app is applied now, as the person would by
// clicking, with the same checks for the person he worked for. What grants access stays a card (a
// change to an agent's connectors or limit is split off into one of its own; a new agent is made
// without its connectors, which come as a card to confirm); what they couldn't apply by clicking stays
// a card as before. Nothing is forwarded to the admins on its own: the member does that from the card.
function applyNow(messageId: string, personId: string): void {
  if (!appliesNow(settings())) return
  const person = db.person(personId)
  restoreCards(messageId)
  const m = db.message(messageId)
  if (!person || !m?.run) return
  const ctx: Ctx = { person }
  try {
    reachMessage(ctx, messageId)
  } catch {
    return
  }
  const admin = isAdmin(person)
  const later: Proposal[] = [] // access cards for the agents made now: added once the rest is applied
  let applied = 0
  // The new-agent card first: the cards that need that agent find it made.
  const d = m.run.agentDraft
  if (d && !d.state && admin) {
    try {
      if (Object.keys(d.grants).length) saveDraft(db.message(messageId)!, { ...d, grants: {} })
      const { agentId } = createDraft(ctx, messageId, true)
      const card = accessCard(agentId, d)
      if (card) later.push(card)
      applied++
    } catch {
      // Stays a card, with its connectors back: "Criar" says why.
      const now = db.message(messageId)
      if (now?.run?.agentDraft && !now.run.agentDraft.state) saveDraft(now, d)
    }
  }
  for (const index of applyOrder(proposalsOf(m.run))) {
    const before = proposalsOf(db.message(messageId)?.run)
    const p = before[index]
    if (!p || p.state) continue
    if ((p.kind === 'agent' || p.kind === 'team' || p.kind === 'archive') && !admin) continue
    // What applies now, and the access it carried, set apart for a card of its own.
    let now: Proposal = p
    const access: Proposal[] = []
    if (p.kind === 'agent') {
      const split = splitChange(p)
      if (!split.inside) continue
      now = split.inside
      if (split.access) access.push(split.access)
    } else if (p.kind === 'team') now = { ...p, agents: p.agents.map((a) => ({ ...a, grants: {} })) }
    if (now !== p) saveProposals(db.message(messageId)!, before.map((x, i) => (i === index ? now : x)))
    try {
      applyOne(ctx, messageId, index, true, true)
      applied++
      const made = proposalsOf(db.message(messageId)?.run)[index]
      if (p.kind === 'team' && made?.kind === 'team')
        p.agents.forEach((a, i) => {
          const card = made.agentIds?.[i] ? accessCard(made.agentIds[i]!, a) : undefined
          if (card) access.push(card)
        })
      later.push(...access)
    } catch {
      // Stays a card, as it was: clicking it gives the same answer, with why.
      if (now !== p) saveProposals(db.message(messageId)!, proposalsOf(db.message(messageId)?.run).map((x, i) => (i === index ? p : x)))
    }
  }
  if (later.length) {
    const now = db.message(messageId)!
    saveProposals(now, [...proposalsOf(now.run), ...later.map((card) => ({ ...card, id: randomUUID() }))])
  }
  if (applied) record(ctx, 'proposals.applied', messageId, { applied, auto: true })
}

// ---------- Desfazer: taking back what an applied card did ----------

// A conversation gone, with everything that only made sense there: replies still running stop, its
// routines and its pending approvals go.
function dropConversation(ctx: Ctx, c: Conversation): void {
  const id = c.id
  record(ctx, c.kind === 'channel' ? 'channel.deleted' : 'dm.deleted', id, c.kind === 'channel' ? (c.people ? { closed: true } : { name: c.name }) : undefined)
  for (const m of db.messagesWithRun(['working', 'waiting_approval'])) if (m.conversationId === id) runner.stop(m.id)
  for (const r of db.routines()) if (r.conversationId === id) routines.remove(r.id)
  for (const a of db.approvals()) if (a.conversationId === id && a.state === 'pending' && db.decideApproval(a.id, 'expired', L('core.index.channelWasDeleted'))) emit({ type: 'approval', approval: db.approvals().find((x) => x.id === a.id)! })
  runner.forgetSessions({ conversationId: id })
  removeMiniAppPagesIn(db, dataDir, id)
  db.deleteConversation(id)
  emit({ type: 'conversation_removed', id, ...(c.kind === 'dm' ? { for: dmOwner(c, db.ownerId()) } : {}) })
}

// A message gone for good, with its thread: what was going on for it stops, its open questions and approvals
// close, and its files leave the disk. Its mini-apps stay: they have a page of their own.
function dropMessages(ctx: Ctx, c: Conversation, messageId: string): void {
  const threaded = db.threadReplyIds(messageId)
  const gone = new Set(runner.letGo([messageId, ...threaded], ctx.person))
  for (const id of [...gone]) for (const reply of db.threadReplyIds(id)) gone.add(reply) // what stopping them just said there
  const ids = [...gone]
  runner.forgetSessions({ conversationId: c.id }) // the harness's own transcript of it, on disk, goes too: the next reply reads what is left
  const { artifacts } = db.deleteMessages(ids)
  for (const a of artifacts) rmSync(join(dataDir, 'artifacts', a.id), { recursive: true, force: true })
  // A channel's people may ask where a message went; a DM, and what two people say to each other, is theirs alone.
  if (c.kind === 'channel' && !c.pair) record(ctx, 'message.deleted', c.id, c.people ? { closed: true } : { name: c.name })
  emit({ type: 'messages_removed', conversationId: c.id, ids, artifacts: artifacts.map((a) => a.id) })
  emit({ type: 'inbox' })
  emit({ type: 'delegations' })
  emitConversations([c.id])
}

// What followed a message where it was written, and goes with the version of it that is shown.
const followed = (m: Message, c: Conversation): Message[] => tailOf(m, db.messagesAfter(c.id, m.at - 1), answersInThread(c, db.severalPeople()))

// Two changes to a message in the same instant are still two: what was asked for the first knows it is late.
const laterThan = (before = 0): number => Math.max(Date.now(), before + 1)

// Another version of a message takes the place of the one shown, for everyone who reads the conversation: what
// followed the old one leaves the screens and the agents' reach, and what followed the new one is back.
function changeVersion(c: Conversation, m: Message, tail: string[], to: { text: string } | { n: number }): void {
  const replies = tail.flatMap((id) => db.message(id) ?? [])
  const learned = memory.learnedIn([m.id, ...tail], replies)
  const gone = learned.flatMap((id) => db.memory(id) ?? [])
  const { back, memories, startOver } = db.swapVersion(m.id, tail, learned, to, laterThan(m.editedAt))
  memory.swapped(gone, memories)
  emit({ type: 'messages_removed', conversationId: c.id, ids: tail, artifacts: [] })
  emit({ type: 'message', message: db.message(m.id)! })
  // Straight to the pages: it was all news once, and coming back it isn't (no unread mark, no notice on the phone).
  for (const x of back) hub.emit({ type: 'message', message: x })
  const root = m.threadId ? db.message(m.threadId) : undefined
  if (root) emit({ type: 'message', message: root }) // its thread's summary may have changed
  emit({ type: 'inbox' })
  emit({ type: 'delegations' })
  emitConversations([c.id])
  if (startOver) memory.startOver(c.id)
}

// A card taken back: its state, and nothing else changes on it.
function markUndone(messageId: string, index: number): void {
  const m = db.message(messageId)
  const list = proposalsOf(m?.run)
  if (!m?.run || !list[index] || list[index]!.state === 'undone') return
  saveProposals(m, list.map((x, i) => (i === index ? ({ ...x, state: 'undone' } as Proposal) : x)))
}

// Agents a card made, deleted, with what this reply made only for them (their routines, a channel
// that needed them) and their access cards. Everything is checked before anything goes: refused,
// with why, when one of them worked, was adjusted or is used since.
function unmake(ctx: Ctx, messageId: string, ids: string[], stamps: Record<string, string>, channelId?: string): void {
  const agents = ids.map((id) => db.agent(id)).filter((a): a is Agent => !!a)
  const list = proposalsOf(db.message(messageId)?.run)
  const mine = (q: Proposal): boolean =>
    q.state === 'applied' && !!q.appliedId && ((q.kind === 'routine' && ids.includes(db.routine(q.appliedId)?.agentId ?? '')) || (q.kind === 'channel' && !!q.needs?.length && !!db.conversation(q.appliedId)?.members.some((a) => ids.includes(a))))
  const deps = list.flatMap((q, i) => (mine(q) ? [i] : []))
  const depRoutines = new Set(deps.map((i) => list[i]!).filter((q) => q.kind === 'routine').map((q) => q.appliedId!))
  for (const a of agents) {
    if (a.archived) throw new Error(undoErrors.archived(a.name))
    if (stamps[a.id] && stamps[a.id] !== agentStamp(a)) throw new Error(undoErrors.edited(a.name))
    if (db.agentUsed(a.id) || db.conversations().some((c) => c.kind === 'dm' && c.name === a.id && db.hasMessages(c.id))) throw new Error(undoErrors.worked(a.name))
    if (db.agents().some((x) => x.reportsTo === a.id)) throw new Error(undoErrors.boss(a.name))
    const other = db.routines().find((r) => r.agentId === a.id && !depRoutines.has(r.id))
    if (other) throw new Error(undoErrors.routine(a.name, other.name))
  }
  const rs = renamesIn(messageId)
  for (const i of deps) checkUndo(ctx, list[i]!, rs)
  const team = channelId ? db.conversation(channelId) : undefined
  if (team && db.hasMessages(team.id)) throw new Error(undoErrors.talked(team.name))
  for (const i of deps) {
    takeBack(ctx, list[i]!, rs)
    markUndone(messageId, i)
  }
  // Their access cards: one still open goes, one confirmed goes with the agent.
  proposalsOf(db.message(messageId)?.run).forEach((q, i) => {
    if (q.kind !== 'agent' || !ids.includes(q.agentId)) return
    if (!q.state) settleProposal(messageId, i)
    else if (q.state === 'applied') markUndone(messageId, i)
  })
  for (const a of agents) {
    for (const c of db.conversations().filter((c) => c.kind === 'dm' && c.name === a.id)) dropConversation(ctx, c)
    const channels = db.conversations().filter((c) => c.kind === 'channel' && c.members.includes(a.id)).map((c) => c.id)
    runner.forgetSessions({ agentId: a.id })
    db.deleteAgent(a.id)
    record(ctx, 'agent.removed', a.id, { name: a.name })
    emit({ type: 'agent_removed', id: a.id })
    emitConversations(channels)
  }
  if (team) dropConversation(ctx, team)
  refreshRestricted()
}

// Whether a routine's or a channel's card can be taken back by this person, as it stands now.
function checkUndo(ctx: Ctx, p: Proposal, rs: Rename[] = []): void {
  if (p.kind === 'routine') {
    const r = p.appliedId ? db.routine(p.appliedId) : undefined
    // One it changed in place and someone deleted since: putting it back would undo that deletion.
    if (!r && p.replaces) throw new Error(undoErrors.routineGone(p.routine.name))
    if (!r) return
    reach(ctx, r.conversationId)
    mayRoutine(ctx, r)
    if (p.undo?.stamps?.[r.id] && !sameRoutineStamp(p.undo.stamps[r.id]!, r, rs)) throw new Error(undoErrors.routineChanged(r.name))
  } else if (p.kind === 'routines') {
    for (const was of p.undo?.routines ?? []) {
      if (p.action === 'delete') {
        // Back where it was: its agent and its conversation must still be there.
        const a = db.agent(was.agentId)
        if (!a || a.deleted || !db.conversation(was.conversationId)) throw new Error(undoErrors.routineHome(was.name))
        reach(ctx, was.conversationId)
        mayRoutine(ctx, was)
        continue
      }
      const r = db.routine(was.id)
      if (!r) throw new Error(undoErrors.routineGone(was.name))
      reach(ctx, r.conversationId)
      mayRoutine(ctx, r)
      if (p.undo?.stamps?.[r.id] && !sameRoutineStamp(p.undo.stamps[r.id]!, r, rs)) throw new Error(undoErrors.routineChanged(r.name))
    }
  } else if (p.kind === 'channel') {
    const c = p.appliedId ? db.conversation(p.appliedId) : undefined
    if (!c) return
    if (!mayEditChannel(ctx.person, c, db.ownerId())) throw new Error(channelEditError())
    if (db.hasMessages(c.id)) throw new Error(undoErrors.talked(c.name))
  }
}
// …and taking it back, once checked: what it made goes (gone already: nothing to do).
function takeBack(ctx: Ctx, p: Proposal, rs: Rename[] = []): void {
  if (p.kind === 'routine') {
    const r = p.appliedId ? db.routine(p.appliedId) : undefined
    if (!r) return
    // Changed in place: back as it was (its request in the @s of now; off, if its agent was archived since). Made by the card: gone.
    const was = p.replaces ? p.undo?.routines?.find((x) => x.id === r.id) : undefined
    if (was) {
      const back = routines.restore({ ...was, prompt: asNow(was.prompt, rs), lastAt: r.lastAt, lastMessageId: r.lastMessageId })
      record(ctx, 'routine.updated', r.id, routineDetail(db, back))
      return
    }
    record(ctx, 'routine.removed', r.id, routineDetail(db, r))
    routines.remove(r.id)
  } else if (p.kind === 'routines') {
    for (const was of p.undo?.routines ?? []) {
      if (p.action === 'delete') {
        // As it was, with its id: its runs and its address from outside are its own again. Off, if its agent was archived since (restore).
        const back = routines.restore({ ...was, prompt: asNow(was.prompt, rs) })
        record(ctx, 'routine.created', back.id, routineDetail(db, back))
      } else {
        // On again only if its agent still works (setEnabled → restore keeps an archived agent's off).
        const back = routines.setEnabled(was.id, was.enabled)
        if (back) record(ctx, 'routine.updated', back.id, routineDetail(db, back))
      }
    }
  } else if (p.kind === 'channel') {
    const c = p.appliedId ? db.conversation(p.appliedId) : undefined
    if (c) dropConversation(ctx, c)
  }
}

// One card taken back: refused, saying why, when its time is up or what it touched changed since.
// The same person may take it back who may apply it: agents and teams, the admins; a routine, by
// its rules; a channel, whoever made it (or an admin).
function undoOne(ctx: Ctx, messageId: string, index: number): void {
  const p = proposalsOf(db.message(messageId)?.run)[index]
  if (!p) throw new Error(L('core.index.thatProposalNoLongerExists'))
  if (p.state === 'undone') return
  if (p.state !== 'applied' || !p.undo) throw new Error(undoErrors.nothing())
  if (Date.now() > p.undo.until) throw new Error(undoErrors.expired())
  if ((p.kind === 'agent' || p.kind === 'team' || p.kind === 'archive') && !isAdmin(ctx.person)) throw new Error(adminError())
  const rs = renamesIn(messageId)
  if (p.kind === 'agent') {
    const agent = db.agent(p.agentId)
    if (agent) {
      if (agent.archived) throw new Error(undoErrors.archived(agent.name))
      // Its instructions are compared with each agent this reply renamed under either @.
      const inst = (x: AgentChanges): AgentChanges => (x.instructions !== undefined ? { ...x, instructions: canon(x.instructions, rs) } : x)
      const moved = changedSince({ ...agent, instructions: canon(agent.instructions, rs) }, inst(p.changes))
      if (moved.length) throw new Error(undoErrors.changed(agent.name, moved))
      // Guard every skill before reverting anything: a skill is shared across agents, so if any
      // changed since, the whole card is refused before the agent fields come back — the card is
      // never left half-undone (colour back, skill not).
      if (p.undo.skillPriors) {
        for (const [skillId, pri] of Object.entries(p.undo.skillPriors)) {
          const k = db.skill(skillId)
          if (!k) continue // the skill is gone: nothing to restore over
          if (k.state !== 'active' || !sameAgentSet(k.agents, pri.after)) throw new Error(undoErrors.skillChanged(k.name))
        }
      }
      const channelIds = db.conversations().filter((c) => c.kind === 'channel' && c.members.includes(agent.id)).map((c) => c.id)
      const prior = p.undo.prior ?? {}
      // The instructions it had, in the @s of now (the other renames of this reply as they stand).
      applyAgentChanges(agent, prior.instructions !== undefined ? { ...prior, instructions: asNow(prior.instructions, rs, index) } : prior, channelIds, ctx, false)
      // Its old @handle back (refused above by saveAgent if someone took it since), and everything
      // that calls the new one now calls the old one again: what it rewrote, and what was written since.
      if (p.changes.handle && prior.handle && p.changes.handle !== prior.handle) renameMentions(ctx, p.changes.handle, prior.handle, p.changes.instructions !== undefined ? agent.id : undefined)
      if (p.undo.skillPriors) {
        for (const [skillId, pri] of Object.entries(p.undo.skillPriors)) {
          const k = db.skill(skillId)
          if (!k) continue
          skills.save({ id: k.id, name: k.name, description: k.description, body: k.body, agents: pri.before, source: k.source })
        }
      }
    }
  } else if (p.kind === 'team') unmake(ctx, messageId, p.agentIds ?? [], p.undo.stamps ?? {}, p.channel ? p.appliedId : undefined)
  else if (p.kind === 'archive') {
    // Each back from the archive, unless someone changed it since; then the routines it had on, on again.
    const agents = p.agentIds.map((aid, i) => {
      const a = db.agent(aid)
      if (!a || a.deleted) throw new Error(undoErrors.deleted(a?.name ?? p.names[i] ?? ''))
      if (a.archived && p.undo!.stamps?.[aid] && p.undo!.stamps[aid] !== agentStamp(a)) throw new Error(undoErrors.edited(a.name))
      return a
    })
    // The routines it turned off, checked before anything changes. One deleted since has nothing to turn
    // on; one whose agent someone brought back by hand is theirs now; one changed since refuses the card.
    const back = new Set(agents.filter((a) => a.archived).map((a) => a.id))
    const turnOn = (p.undo.routines ?? []).flatMap((was) => {
      const r = db.routine(was.id)
      if (!r || !back.has(r.agentId) || r.enabled) return []
      if (p.undo!.stamps?.[r.id] && !sameRoutineStamp(p.undo!.stamps[r.id]!, r, rs)) throw new Error(undoErrors.routineChanged(r.name))
      return [r.id]
    })
    for (const a of agents) if (a.archived) api.archiveAgent({ id: a.id, archived: false }, ctx)
    for (const id of turnOn) routines.setEnabled(id, true)
  } else {
    checkUndo(ctx, p, rs)
    takeBack(ctx, p, rs)
  }
  markUndone(messageId, index)
}

// The new-agent card taken back: the agent goes, as a team's would.
function undoDraft(ctx: Ctx, messageId: string): void {
  const d = db.message(messageId)?.run?.agentDraft
  if (!d) throw new Error(L('core.index.thatProposalNoLongerExists'))
  if (d.state === 'undone') return
  if (d.state !== 'created' || !d.undo || !d.agentId) throw new Error(undoErrors.nothing())
  if (Date.now() > d.undo.until) throw new Error(undoErrors.expired())
  if (!isAdmin(ctx.person)) throw new Error(adminError())
  unmake(ctx, messageId, [d.agentId], d.undo.stamps ?? {})
  const m = db.message(messageId)!
  saveDraft(m, { ...m.run!.agentDraft!, state: 'undone' })
}

const PAGE = 100 // messages outside threads per conversation, per page sent to the window

// Each method gets who is asking: every human action is that person's.
type Handlers = { [M in Method]: (p: Params<M>, ctx: Ctx) => ReturnType<Api[M]> }

// Someone else's DM is out of reach (and says so, no more); one that's gone, gone.
function reach(ctx: Ctx, conversationId: string | undefined): void {
  const why = people.conversationError(ctx.person, conversationId)
  if (why) throw new Error(why)
}
// A message from a channel's heritage (People.visibleAt) is, to a member, as if it weren't there.
// The person's DM with an agent: the one there is, or a new one.
// Tucano na tela: the agents a person may ask from the screen, the Tuca first (where a question goes
// when the router can't pick), then the team in the sidebar's order.
function screenCandidates(ctx: Ctx): Agent[] {
  const all = agentsFor(db, ctx.person, db.agents()).filter((a) => !a.archived && !a.deleted)
  return [...all.filter((a) => a.kind === 'tuca'), ...all.filter((a) => a.kind !== 'tuca')]
}
// What the app sent about the screen, as kept: only the fields there are, each its size.
function cleanScreen(s: ScreenContext): ScreenContext {
  const t = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
  const el = s.element && typeof s.element === 'object' ? s.element : undefined
  const role = t(el?.role, 40)
  const element = role ? { role, ...(t(el?.name, 500) ? { name: t(el?.name, 500)! } : {}), ...(t(el?.value, 2000) ? { value: t(el?.value, 2000)! } : {}), ...(el?.editable === true ? { editable: true as const } : {}) } : undefined
  const title = t(s.title, 300)
  const url = t(s.url, 2000)
  const text = t(s.text, 8000)
  return { app: t(s.app, 100) ?? '?', ...(title ? { title } : {}), ...(url ? { url } : {}), ...(s.area && typeof s.area === 'object' ? { area: t(s.area.text, 8000) ? { text: t(s.area.text, 8000)! } : {} } : element ? { element } : {}), ...(text ? { text } : {}) }
}
// The questions asked from the screen while the app runs, and the text their replies have streamed so
// far (deltas never reach the database): the bar reads it with screenAnswer.
const screenAsked = new Set<string>()
const screenStreams = new Map<string, string>()
// The ones that never got to the DM, and why: the balloon says so instead of waiting.
const screenLost = new Map<string, string>()
function sendFromScreen(id: string, sent: Promise<unknown>, what: string): void {
  screenAsked.add(id)
  bg(sent.catch((e: unknown) => {
    screenLost.set(id, e instanceof Error ? e.message : String(e))
    throw e
  }), what)
}
function followScreen(event: CoreEvent): void {
  if (event.type === 'message') {
    const replyTo = event.message.run?.replyTo
    if (!replyTo || !screenAsked.has(replyTo)) return
    if (event.message.run?.status === 'working') screenStreams.set(event.message.id, event.message.text || (screenStreams.get(event.message.id) ?? ''))
    else screenStreams.delete(event.message.id)
  } else if (event.type === 'delta') {
    const so = screenStreams.get(event.id)
    if (so !== undefined) screenStreams.set(event.id, so + event.text)
  }
}

function dmFor(ctx: Ctx, agentId: string): string {
  assertAgentVisible(db, ctx.person, agentId)
  // With the Tuca a person has several: the one last talked in.
  if (db.agent(agentId)?.kind === 'tuca') return ensureTuca(undefined, false, ctx.person.id).conversationId
  return dmWith(agentId, ctx.person.id)
}
// A to-do's text as kept: no control characters but newlines, no longer than `max`.
const cleanTaskText = (s: unknown, max: number): string => (typeof s === 'string' ? s.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '')

function reachMessage(ctx: Ctx, messageId: string): void {
  reach(ctx, db.messageConversation(messageId))
  const m = db.message(messageId)
  if (m && !people.visibleAt(ctx.person, m)) throw new Error(L('core.index.thatMessageNoLongerExists'))
}
// An artifact's file, for what only the computer's own window does with it (show it in Finder, save
// a copy): a paired device or a member would get a dialog on a screen they can't see.
function ownArtifactFile(ctx: Ctx, id: string): string {
  if (serverMode || ctx.device || ctx.person.role !== 'owner') throw new Error(L('core.index.onlyInThisComputersOwnWindow'))
  const a = db.artifact(id)
  if (!a || !people.canSeeConversation(ctx.person, db.conversation(a.conversationId)) || !people.artifactVisible(ctx.person, a)) throw new Error(L('core.index.thisFileNoLongerExists'))
  // Neither the id nor the name may climb out: no `..` anywhere, the folder inside artifacts/, the file inside its folder.
  const root = resolve(dataDir, 'artifacts')
  const folder = resolve(root, a.id)
  const file = resolve(folder, a.name)
  const climbs = (s: string): boolean => s.split(/[\\/]/).includes('..')
  if (climbs(a.id) || climbs(a.name) || !folder.startsWith(root + sep) || !file.startsWith(folder + sep) || !existsSync(file)) throw new Error(L('core.index.fileIsNoLongerHere'))
  return file
}
// How a conversation works (threads, the wiki, its summary): a DM's person's; a channel's, whoever
// made it and the admins, like its name and agents.
function manage(ctx: Ctx, conversationId: string): void {
  reach(ctx, conversationId)
  const c = db.conversation(conversationId)
  if (c?.kind === 'channel' && !mayEditChannel(ctx.person, c, db.ownerId())) throw new Error(channelEditError())
}
// A person's own memories are theirs alone to change; an agent's notes are the admins'.
function ownMemory(ctx: Ctx, id: string): void {
  const m = db.memory(id)
  if (m) must(ctx.person, { kind: 'memory', scope: m.scope, ...(m.privateTo ? { privateTo: m.privateTo } : {}) })
}
// Whether this person may read a reply, for Execuções and the Boletim's tools. A page of them asks about
// the same few conversations over and over.
const readsFor = (person: Person): CanRead => {
  const conversations = new Map<string, boolean>()
  return (r) => {
    let sees = conversations.get(r.conversationId)
    if (sees === undefined) conversations.set(r.conversationId, (sees = people.canSeeConversation(person, db.conversationOwner(r.conversationId))))
    return sees && people.visibleAt(person, r)
  }
}
const readsReply = (ctx: Ctx): CanRead => readsFor(ctx.person)
// What the wiki made of a source is seen by whoever sees the source: one from someone's DM, by
// them alone. A change or version whose source is gone went with it.
const seesSource = (ctx: Ctx) => (sourceId: string): boolean => {
  const src = wiki.source(sourceId)
  return !!src && people.canSeeFrom(ctx.person, src.origin.conversationId)
}
// A change this person may know of: not from a source they don't see, not on a page held (or ever
// held) for someone else, and, once decided, not from before the heritage (the owner's history, as
// its versions are: wikiHistory). One rule for the list, a single read, and every action by id.
const seesChange = (ctx: Ctx, c: WikiChange): boolean =>
  (!c.source || seesSource(ctx)(c.source.id)) && !c.ops.some((o) => heldFrom(ctx, o.page) || everHeldFrom(ctx, o.page)) && (c.state === 'pending' || c.state === 'conflict' || (c.decidedAt ?? c.at) >= historySince(ctx))
function changeInReach(ctx: Ctx, id: string): void {
  const c = wiki.change(id)
  if (c && !seesChange(ctx, c)) throw new Error(L('core.index.thatChangeNoLongerExists'))
}
// Someone's DM, to an admin: that a source came from one, nothing of what it says.
const privateSource = (s: WikiSource): WikiSource => ({ id: s.id, file: s.id, title: L('core.index.sourceFromAPrivateConversation'), kind: s.kind, origin: {}, addedBy: s.addedBy, addedAt: s.addedAt, private: true })
const wikiSourcesFor = (ctx: Ctx, limit = 100): WikiSource[] =>
  wiki.sources(limit).flatMap((s) => (people.canSeeFrom(ctx.person, s.origin.conversationId) ? [s] : isAdmin(ctx.person) ? [privateSource(s)] : []))
// The team's log (owners and admins read it): who did what, never what a DM said.
// Done by a harness over MCP: the key's name goes with it (the Activity shows it, the inbox counts it).
// Who asks the Cofre (src/core/vault.ts): with no team (one person on a desktop) there are only the team's keys.
const asker = (ctx: Ctx): { id: string; admin: boolean; owner: boolean; team: boolean } => ({ id: ctx.person.id, admin: isAdmin(ctx.person), owner: ctx.person.role === 'owner', team: serverMode || db.people().length > 1 })
// The card of request_account a person connects their account from names its request: theirs, still waiting, and for
// that connector. Anything else is refused before an account is connected in its name.
function connectRequest(ctx: Ctx, connectorId: string, approval: string | undefined): void {
  if (!approval) return
  const a = db.approval(approval)
  if (!a || a.tool !== CONNECT_ACCOUNT || a.connectorId !== connectorId || a.account !== ctx.person.id || a.state !== 'pending') throw new UserError(L('core.index.thatRequestNoLongerExists'))
}

const record = (ctx: Ctx | undefined, kind: string, target?: string, detail?: Record<string, unknown>): void => {
  const all = ctx?.via ? { ...detail, via: ctx.via } : detail
  void db.addActivity({ ...(ctx ? { personId: ctx.person.id } : {}), kind, ...(target ? { target } : {}), ...(all ? { detail: all } : {}) })
  if (ctx?.via) emit({ type: 'inbox' }) // its line in the person's inbox ("Claude Code criou…") changed
}
// A routine's rules: the team's are the admins'; a person's, theirs (and the admins').
const mayRoutine = (ctx: Ctx, r: Pick<Routine, 'scope' | 'owner'> | undefined): void => must(ctx.person, { kind: 'routine', routine: r ?? { scope: 'channel' } })
// A routine this person may change (as saveRoutine and runRoutine check it), recorded in the activity.
const changeable = (ctx: Ctx, id: string, kind: string): Routine => {
  const r = db.routine(id)
  if (!r) throw new Error(L('core.index.thatRoutineNoLongerExists'))
  assertAgentVisible(db, ctx.person, r.agentId)
  reach(ctx, r.conversationId)
  mayRoutine(ctx, r)
  record(ctx, kind, r.id, routineDetail(db, r))
  return r
}
// The open pages of the people whose view is cut down read it again (a moment after the answer) when what they see changes.
const refreshRestricted = (): void => {
  for (const id of restrictedIds(db)) setTimeout(() => hub.closeFor(id), 200)
}
// Whether this person may take over, drive or clear an agent's browser, and in which profile: returns whose
// (unset: the team's, or the only one).
// Alone, as always: one working for a conversation they see is theirs to take over; any other, and clearing, the admins'.
// With several people: their own profile of an agent they see is theirs for everything, and no one else's; the
// team's is the admins' (a member working in a channel never signs in there: the agent carries on in their DM).
function mayBrowser(ctx: Ctx, agentId: string, whose: 'mine' | 'team' | undefined, action: 'show' | 'hide' | 'clear' | 'input'): string | undefined {
  if (db.teamMode()) {
    assertAgentVisible(db, ctx.person, agentId)
    if (whose === 'mine') return ctx.person.id
    must(ctx.person, { kind: 'admin' })
    return undefined
  }
  if (action === 'clear') {
    must(ctx.person, { kind: 'admin' })
    return undefined
  }
  assertAgentVisible(db, ctx.person, agentId)
  const working = browser.view(browser.lane(agentId))?.conversationId
  if (!working || !people.canSeeFrom(ctx.person, working)) must(ctx.person, { kind: 'admin' })
  return undefined
}
// Where the agents' browsers are signed in, as this person reads it (BrowserSessions): alone, everything; with
// several people, their own profiles' sites, and the team's for an admin (anyone else, how many there are).
// Never an agent they don't see, or one that is gone.
function browserSessionsFor(person: Person): BrowserSessions {
  const seen = new Set(agentsFor(db, person, db.agents().filter((a) => !a.deleted)).map((a) => a.id))
  const rows = db.browserSites().filter((r) => seen.has(r.agentId))
  const shown = (of: typeof rows): BrowserSession[] => of.map(({ personId: _p, ...r }) => r)
  if (!db.teamMode()) return { mine: shown(rows) }
  const team = rows.filter((r) => !r.personId)
  return { mine: shown(rows.filter((r) => r.personId === person.id)), ...(isAdmin(person) ? { team: shown(team) } : { teamCount: { sites: team.length, agents: new Set(team.map((r) => r.agentId)).size } }) }
}
// What a removed person's DMs had running stops; their files go from the disk, and what the wiki
// took from those DMs goes too. Only they could see any of it: no one else is told (not even the ids).
function purged(all: Purged[]): void {
  for (const p of all) {
    for (const id of p.dms) {
      runner.forgetSessions({ conversationId: id })
      emit({ type: 'conversation_removed', id, for: p.person })
    }
    for (const r of p.routines) emit({ type: 'routine_removed', id: r.id, for: p.person })
    for (const a of p.artifacts) rmSync(join(dataDir, 'artifacts', a.id), { recursive: true, force: true })
    for (const v of p.appPages) rmSync(miniAppDir(dataDir, v), { recursive: true, force: true })
    docs.purgePerson(p.person) // their personal folder goes for good, and their name leaves every folder's access
    for (const src of wiki.sources(100_000)) if (src.origin?.conversationId && p.dms.includes(src.origin.conversationId)) wiki.removeSource(src.id)
  }
  if (all.some((p) => p.dms.length)) {
    wiki.scrub() // what those sources proposed leaves the index's file too
    emit({ type: 'wiki' })
  }
}
// The Tucano gets its second person (its first invite, or someone joining): what was one person's
// becomes a team's. Once. The channels' summaries (and their threads') are made again from what was
// said there alone: while alone, the owner's DM memories fed them. The pages that came from the
// owner's DMs stay theirs until they release each one, and the wiki's history from before is theirs.
function inherit(): void {
  if (db.meta('heritageAt')) return
  const at = Date.now()
  db.setMeta('heritageAt', String(at))
  // The services that are each person's (mail, calendar, documents: the catalog says which) were signed in by
  // whoever was alone here: they become that person's own account, so their mailbox doesn't turn into the team's.
  // Only from a Tucano of one: a team from before accounts had owners keeps every connector as it set it up.
  if (db.people({ removed: true }).length <= 1) {
    for (const c of db.connectors()) if (c.scope !== 'person' && entryOf(c)?.scope === 'person') bg(connectors.handToOwner(c.id, db.ownerId()), 'handToOwner')
    // The same for what they signed in to in the agents' browsers: each agent's profile stays theirs, where
    // it is, with its list of sites, and the team's profile starts empty. A team from before keeps the
    // profile it shared as the team's (no one is named here), and each person's starts empty.
    db.setMeta(BROWSER_OWNER, db.ownerId())
    db.giveBrowserSites(db.ownerId())
    browser.retag()
  }
  wiki.inherit(db.ownerId(), at)
  // What a channel held before stays the owner's (People.visibleAt): the team's summaries start here.
  for (const c of db.conversations()) if (c.kind === 'channel') bg(memory.rebuild(c.id, at), 'heritage')
  emit({ type: 'wiki' })
}
const heritageAt = (): number => Number(db.meta('heritageAt') ?? 0)
// The wiki's history from before the heritage: the owner's alone.
const historySince = (ctx: Ctx): number => (ctx.person.role === 'owner' ? 0 : heritageAt())
// The wiki as this person reads it: without the pages held for someone else, and (but the owner's)
// its log from the heritage on.
// A restricted member (PersonAccess) doesn't read either a page that took something from a conversation they don't see.
// What a restricted person's wiki leaves out: a read of every version, so once per request. A handler
// asks many times (the page list, each pending change, each finding); the memo lasts until the
// current task ends, so the next request (after a save, a new source, a change of access) reads again.
const reachMemo = new WeakMap<Ctx, Set<string>>()
const outOfReach = (ctx: Ctx): Set<string> => {
  if (!restricted(ctx.person)) return new Set()
  let out = reachMemo.get(ctx)
  if (!out) {
    out = wiki.outOfReach((id) => people.canSeeFrom(ctx.person, id))
    reachMemo.set(ctx, out)
    setImmediate(() => reachMemo.delete(ctx))
  }
  return out
}
const hiddenFrom = (ctx: Ctx): Set<string> => new Set([...wiki.heldTitles(ctx.person.id), ...outOfReach(ctx)])
const wikiFor = (ctx: Ctx): WikiView => wiki.view(hiddenFrom(ctx), ctx.person.role === 'owner' ? {} : { viewer: ctx.person.id, afterSwitch: true, everHidden: new Set([...wiki.everHeld(ctx.person.id), ...outOfReach(ctx)]) })
// Whether a title (any spelling of it: see pageKey) is a page held for someone else.
const heldFrom = (ctx: Ctx, title: string | undefined): boolean => !!title && hiddenFrom(ctx).has(pageKey(title))
// ...or ever was (gone or renamed since, not released): what names it (a change's pages) isn't theirs either.
const everHeldFrom = (ctx: Ctx, title: string | undefined): boolean => !!title && wiki.everHeld(ctx.person.id).has(pageKey(title))
// A name someone may not take, said the same whether it's a page held for someone else or not.
const titleUnavailable = (title: string): string => L('core.index.titleTitleCantBeUsedPick', { title: title.trim() })

// How the wiki's history names someone: the owner by the workspace's name, as before.
const nameOf = (ctx: Ctx): string => (ctx.person.role === 'owner' ? settings().workspaceName : ctx.person.name) || L('core.index.you')
const emitPeople = (): void => emit({ type: 'people', people: db.people(), former: db.formerPeople() })

// Documentos errors reach the person as a plain sentence, never a disk path (Docs.cleanError).
const viaDocs = <T>(run: () => T): T => { try { return run() } catch (e) { throw new Error(docs.cleanError(e)) } }
const viaDocsAsync = async <T>(run: () => Promise<T>): Promise<T> => { try { return await run() } catch (e) { throw new Error(docs.cleanError(e)) } }

// The same list the pickers read, from the last check: a plan's catalog, a harness's own list,
// or the gateway's. The gateway's promise is cleared by every check (see the engineCheck above).
const listedModels = async (engine: EngineId): Promise<{ models: string[]; labels?: Record<string, { label: string; hint?: string }>; error?: string }> => {
  if (engine === 'codex' && codexCatalog.length)
    return { models: codexCatalog.map((m) => m.slug), labels: Object.fromEntries(codexCatalog.map((m) => [m.slug, { label: m.label, ...(m.description ? { hint: m.description } : {}) }])) }
  if (allListed()[engine]) return { models: allListed()[engine]! }
  if (engines[engine].route !== 'gateway') return { models: [] }
  if (!gatewayLists.has(engine))
    gatewayLists.set(
      engine,
      (async () => {
        const t = await gatewayTarget(engine)
        if (!t) return { models: [], error: L('core.index.noGatewayAddress') }
        return { models: await listModels(engine, t.baseUrl, t.key) }
      })().catch((e: unknown) => ({ models: [], error: e instanceof Error ? e.message : String(e) }))
    )
  return gatewayLists.get(engine)!
}

// ⌘K's message search: one per person this often, and one at a time in the whole core (core/message-search.ts).
const searchGate = new SearchGate(250)

const api: Handlers = {
  markRead: ({ conversationId }, ctx) => {
    reach(ctx, conversationId)
    db.markRead(conversationId, ctx.person.id)
    emitConversations([conversationId])
  },
  // The page loads from file://, which can't fetch tucano:// (CORS); text comes through the core instead.
  artifactText: ({ id }, ctx) => {
    const a = db.artifact(id)
    if (!a || !people.canSeeConversation(ctx.person, db.conversation(a.conversationId)) || !people.artifactVisible(ctx.person, a)) return null
    const file = join(dataDir, 'artifacts', a.id, a.name)
    try {
      return writtenText(readFileSync(file)).slice(0, 2_000_000)
    } catch {
      return null
    }
  },

  // Only reveals: opening a file of any other type could run an app or a script.
  // And only on the computer's own window: a paired device (it comes with a device key) or a member would open a Finder on a screen they can't see.
  revealArtifact: ({ id }, ctx) => {
    toMain({ type: 'open_local', path: ownArtifactFile(ctx, id), how: 'reveal' })
  },
  // A copy where the person picks (the app asks with the system's Save dialog). On a server the
  // browser saves it instead, from /artifact/…?download (src/server/artifact-http.ts).
  saveArtifact: ({ id }, ctx) => {
    toMain({ type: 'save_artifact', path: ownArtifactFile(ctx, id) })
  },

  // Finished replies' steps go in brief (src/shared/run-brief.ts): the inbox and the rest are worked out
  // from the whole messages first, and runSteps brings the details when someone opens them.
  snapshot: (_, ctx) => db.reading(() => {
    const agents = db.agents()
    const snap = people.snapshotFor(ctx.person, {
      storeCatalog: onlineStore.items,
      webhookPort: runtimePorts.webhook,
      defaultWorkspace,
      settings: settings(),
      agents,
      ...db.openingMessages(PAGE, people.conversationsFor(ctx.person).map((c) => c.id)), // each conversation's latest: the rest come as the scroll gets there
      connectors: connectors.list(),
      approvals: db.approvals(),
      memories: db.memories(),
      artifacts: db.artifacts(),
      miniApps: db.miniApps(),
      computers: agents.map((a) => computers.info(a)),
      browsers: browser.list(),
      routines: db.routines(),
      skills: db.skills(),
      platform: osOf(),
      packaged: process.env['TUCANO_PACKAGED'] === '1',
      // On a desktop it's always offered (the page says when Docker is missing); a server without Docker,
      // inside a container, can't have one, so it isn't.
      isolatedComputers: !serverMode || onPath('docker'),
      demoServer: existsSync(demoPath) ? { command: 'node', args: [demoPath] } : undefined
    }, { server: serverMode })
    return { ...snap, messages: snap.messages.map(briefSteps), ...(serverMode ? { zone: snap.settings.timeZone ?? '' } : {}) }
  }),
  // The whole of what one step got back. A message's steps go to everyone who reads the conversation;
  // this is what a command printed or a tool returned (a file of someone's computer, rows of a
  // database), so it goes to whoever the reply was for and to admins, and to nobody else.
  stepOutput: ({ messageId, stepId }, ctx) => {
    reachMessage(ctx, messageId)
    const run = db.message(messageId)?.run
    if (!run || !(isAdmin(ctx.person) || run.by === ctx.person.id)) throw new Error(L('core.index.onlyWhoAskedAndAdminsSeeTheOutput'))
    const text = db.stepOutput(messageId, stepId)
    if (text === undefined) throw new Error(L('core.index.thatOutputWasntKept'))
    return { text }
  },
  runSteps: ({ ids }, ctx) => {
    const out: Record<string, Step[]> = {}
    for (const id of ids.slice(0, 200)) {
      try {
        reachMessage(ctx, id)
      } catch {
        continue
      }
      const run = db.message(id)?.run
      if (run) out[id] = run.steps
    }
    return out
  },

  olderMessages: ({ conversationId, before, through }, ctx) => {
    reach(ctx, conversationId)
    // Back to a message to show (a reply: from its thread's first message), or one more page.
    const target = through ? db.message(through) : undefined
    const start = target?.threadId ? db.message(target.threadId) : target
    const page = db.messagesBefore(conversationId, before, PAGE, start?.conversationId === conversationId ? start.at : undefined)
    const messages = people.pageFor(ctx.person, page.messages)
    // Past the heritage, to a member, there's nothing more to read.
    return { messages: messages.map(briefSteps), since: messages.length < page.messages.length ? 0 : page.since }
  },
  threadMessages: ({ rootId }, ctx) => {
    const root = db.message(rootId)
    if (!root) return []
    reach(ctx, root.conversationId)
    return people.pageFor(ctx.person, [root, ...db.recentMessages(root.conversationId, 100_000, rootId)]).map(briefSteps)
  },

  sendMessage: ({ conversationId, text, images, files, threadId, mode, steerTo }, ctx) => {
    reach(ctx, conversationId)
    if (db.conversationOwner(conversationId)?.archived) throw new Error(L('core.index.thisGroupIsSetAsideBring'))
    // `mode` 'steer': written in a running reply's own pill, for that reply (`steerTo`), not a prompt.
    bg(runner.send(conversationId, text, images, threadId, ctx.person.id, { ...(files?.length ? { files } : {}), ...(mode === 'steer' ? { mode } : {}), ...(steerTo ? { steerTo } : {}) }), 'sendMessage')
    usageAction(ctx.person.id, 'message', placeOf(conversationId, threadId), [...(images ?? []), ...(files ?? [])])
  },

  typing: ({ conversationId, threadId, opened }, ctx) => {
    reach(ctx, conversationId)
    void runner.typing(conversationId, threadId, opened).catch((e: unknown) => console.warn('[typing]', e))
  },

  stopRun: ({ messageId }, ctx) => (reachMessage(ctx, messageId), runner.stop(messageId)),
  stopBackground: async ({ messageId, id }, ctx) => {
    reachMessage(ctx, messageId)
    if (db.background(id)?.messageId === messageId) await runner.stopBackground(id)
  },

  // Edited, it is as if sent again: whoever its new words call answers them, and what followed the old ones goes
  // with them to the version they are now (src/shared/message-versions.ts). Unanswered, it is only corrected.
  editMessage: ({ messageId, text }, ctx) => {
    reachMessage(ctx, messageId)
    const m = db.message(messageId)
    if (!m) throw new Error(L('core.index.thatMessageNoLongerExists'))
    if (!mayEditMessage(ctx.person, m)) throw new Error(L('core.index.onlyWhoWroteItCanEditIt'))
    const said = text.trim()
    if (!said) throw new Error(L('core.index.writeSomethingOrDeleteIt'))
    const c = db.conversation(m.conversationId)!
    const tail = followed(m, c)
    if (!editable(m, tail, c, db.severalPeople())) throw new Error(L('core.index.someoneWroteAfterIt'))
    const answered = tail.some((x) => x.author.kind === 'agent')
    if (said === m.text && !answered) return
    // Among people, a message they wrote under stays with what is under it: only its words change.
    if (!tail.some((x) => x.author.kind === 'person')) {
      const stopped = runner.letGo([m.id, ...tail.map((x) => x.id)], ctx.person, L('core.runs.itsMessageWasEdited'))
      const gone = [...new Set([...stopped, ...followed(m, c).map((x) => x.id)])].filter((id) => id !== m.id) // with what stopping them just said there
      if (answered || gone.some((id) => db.message(id)?.author.kind === 'agent')) changeVersion(c, m, gone, { text: said })
      else {
        if (gone.length) db.deleteMessages(gone) // lines of the app about the old words ("Ana was told")
        db.editMessage(messageId, said, laterThan(m.editedAt))
        if (gone.length) emit({ type: 'messages_removed', conversationId: c.id, ids: gone, artifacts: [] })
        emit({ type: 'message', message: db.message(messageId)! })
      }
    } else {
      db.editMessage(messageId, said, laterThan(m.editedAt))
      emit({ type: 'message', message: db.message(messageId)! })
    }
    bg(runner.send(c.id, said, [], m.threadId, ctx.person.id, { again: { id: m.id, before: m.text } }), 'editMessage')
  },
  // The version picked is the one the conversation goes on from, for everyone there and for the agents.
  showVersion: ({ messageId, n }, ctx) => {
    reachMessage(ctx, messageId)
    const m = db.message(messageId)
    const c = m && db.conversation(m.conversationId)
    if (!m || !c) throw new Error(L('core.index.thatMessageNoLongerExists'))
    if (!mayEditMessage(ctx.person, m)) throw new Error(L('core.index.onlyWhoWroteItCanEditIt'))
    if (!m.version || n === m.version.n || !Number.isInteger(n) || n < 1 || n > m.version.of) return
    const tail = followed(m, c)
    if (!onlyMine(ctx.person.id, tail)) throw new Error(L('core.index.someoneWroteAfterIt'))
    const ids = new Set(tail.map((x) => x.id))
    if (underWay(m, tail) || db.openDelegations().some((d) => ids.has(d.originMessageId) || ids.has(d.rootId))) throw new Error(L('core.index.waitForTheReplyToSwitch'))
    changeVersion(c, m, [...ids], { n })
  },
  deleteMessage: ({ messageId }, ctx) => {
    reachMessage(ctx, messageId)
    assertReplyVisible(db, ctx.person, messageId)
    const m = db.message(messageId)
    const c = m && db.conversation(m.conversationId)
    if (!m || !c) throw new Error(L('core.index.thatMessageNoLongerExists'))
    const answers = m.run?.replyTo ? db.message(m.run.replyTo) : undefined
    if (!mayDeleteMessage(ctx.person, m, c, db.ownerId(), answers)) throw new Error(L('core.index.youCantDeleteThatMessage'))
    dropMessages(ctx, c, messageId)
  },
  // Kept on the thread's first message, so it is set aside for everyone who reads the conversation.
  archiveThread: ({ rootId, archived }, ctx) => {
    reachMessage(ctx, rootId)
    const root = db.message(rootId)
    if (!root || root.threadId) throw new Error(L('core.index.thatMessageNoLongerExists'))
    if (!!root.threadArchivedAt === archived) return
    db.setThreadArchived(rootId, archived ? Date.now() : null)
    emit({ type: 'message', message: db.message(rootId)! })
  },
  cancelRequest: ({ id }, ctx) => runner.cancelRequest(id, ctx.person),

  retryRun: ({ messageId, note }, ctx) => (reachMessage(ctx, messageId), assertReplyVisible(db, ctx.person, messageId), runner.retry(messageId, note ?? undefined)),

  continueRun: ({ messageId }, ctx) => (reachMessage(ctx, messageId), assertReplyVisible(db, ctx.person, messageId), bg(runner.continue(messageId), 'continueRun')),
  // The note a job left where it stopped on its brakes: Continuar, by whoever can see it.
  continueJob: ({ messageId }, ctx) => {
    reachMessage(ctx, messageId)
    const job = db.message(messageId)?.stop?.job
    if (job) bg(runner.continueJob(job, ctx.person), 'continueJob')
  },

  setAgentModels: ({ agentIds, modelId }, ctx) => {
    const value = modelId.trim()
    const model = modelInfo(value)
    if (!model?.id) throw new Error(L('core.index.chooseAValidModel'))
    const agents = [...new Set(agentIds)].map((id) => {
      const agent = db.agent(id)
      if (!agent) throw new Error(L('core.index.agentNoLongerExistsRefresh'))
      return agent
    })
    const changed = agents.filter((a) => a.modelId !== value).map((a): Agent => ({
      ...a,
      modelId: value,
      ...(modelInfo(a.modelId)?.engine !== model.engine ? { accountId: undefined } : {})
    }))
    db.tx(() => {
      for (const agent of changed) {
        db.saveAgent({ ...agent, followsModel: undefined }) // picked for it by hand: its own from now on
        record(ctx, 'agent.updated', agent.id, { name: agent.name, modelId: value })
      }
    })
    for (const agent of changed) emit({ type: 'agent', agent: db.agent(agent.id)! })
    return changed.length
  },

  saveAgent: ({ agent, channelIds }, ctx) => {
    const before = db.agent(agent.id)
    if (before?.deleted) throw new Error(deletedError(before.name))
    // Archived changes only through archiveAgent, which also stops what the agent was doing.
    // Its owner changes only with the removal hand-over, never by an edit (one with none is the
    // Tucano owner's, as db.agent reads it): a new one is whoever made it.
    const clean: Agent = { ...cleanLook(agent), name: agent.name.trim(), handle: agent.handle.trim().toLowerCase(), archived: before?.archived ?? false, owner: before ? (before.owner ?? db.ownerId()) : ctx.person.id }
    // One handle per agent (archived ones keep theirs), and none that reads as a person's (People.agentNameError).
    const taken = people.agentNameError({ id: clean.id, name: clean.name, handle: clean.handle })
    if (taken) throw new Error(taken)
    // How far it goes on its own: only known rules and levels (saving an agent is an admin's, policy-people.ts).
    clean.actionRules = cleanRules(clean.actionRules)
    if (!isAutonomy(clean.autonomy)) delete clean.autonomy
    if (typeof clean.outsideGuard !== 'boolean' || (before && freesGuard(before, clean))) delete clean.outsideGuard
    if (clean.proactive !== false) delete clean.proactive // on unless turned off
    if (clean.oneAtATime !== true) delete clean.oneAtATime // as many at once unless turned on
    // An app from before the choice existed doesn't send it: the stored one stays.
    clean.workplace ??= before?.workplace
    if (!isWorkplace(clean.workplace)) delete clean.workplace
    if (clean.skillsAuto !== true) delete clean.skillsAuto // its skills wait for a yes unless turned on
    // Whom it answers to (src/shared/org.ts): another agent that isn't itself, below it, archived or the Tuca. Anything else: no one.
    // One that already answered to the same agent keeps doing so: only a change is checked.
    if (!clean.reportsTo || clean.kind === 'tuca' || (db.agent(clean.id)?.reportsTo !== clean.reportsTo && !possibleBosses(db.agents(), clean.id).some((a) => a.id === clean.reportsTo))) delete clean.reportsTo
    // An entry point is chosen by hand, and only for an agent that answers to no one. Absent keeps the stored one.
    if ((clean.entry === undefined ? db.agent(clean.id)?.entry : clean.entry) === true && !clean.reportsTo && clean.kind !== 'tuca') clean.entry = true
    else delete clean.entry
    // A sector's name and what it solves (on its head): trimmed and capped; empty clears it. Absent keeps the stored one (other callers don't send them).
    const sectorName = (clean.sectorName === undefined ? db.agent(clean.id)?.sectorName : clean.sectorName)
    const nameNext = typeof sectorName === 'string' ? sectorName.trim().slice(0, 40) : ''
    if (nameNext) clean.sectorName = nameNext
    else delete clean.sectorName
    const sectorDoes = (clean.sectorDoes === undefined ? db.agent(clean.id)?.sectorDoes : clean.sectorDoes)
    const doesNext = typeof sectorDoes === 'string' ? sectorDoes.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    if (doesNext) clean.sectorDoes = doesNext
    else delete clean.sectorDoes
    const linux = (a?: Agent): boolean => !!a?.computer && a.computerKind !== 'mac'
    const mac = (a?: Agent): boolean => !!a?.computer && a.computerKind === 'mac'
    db.saveAgent(withFollows(clean, before, settings()))
    // The first agent of a Tucano sets the team's model.
    if (seedTeamDefaults(db, settings())) {
      emit({ type: 'settings', settings: settings() })
      for (const a of db.agents()) if (a.id !== clean.id && a.followsModel) emit({ type: 'agent', agent: a })
    }
    if (!before && clean.kind !== 'tuca') usageAgent(clean, 'manual', ctx.person.id)
    if (before?.reportsTo !== clean.reportsTo || !!before?.entry !== !!clean.entry) refreshRestricted() // a sector's reach moves with whom it answers to, and with whether it is an entry point
    // A Linux computer starts right away when turned on (the first time downloads the system) and stops when
    // turned off or moved to the Mac; a computer on the Mac has nothing to start, only its services to stop.
    if (linux(clean) && !linux(before)) void computers.ensure(clean.id).catch(() => {})
    if (linux(before) && !linux(clean))
      bg(computers.stopLinux(clean.id).then(() => {
        if (mac(clean)) db.removeServices(clean.id) // the container's services don't exist on the Mac
        return computers.refresh(clean)
      }), 'saveAgent')
    if (mac(before) && !mac(clean)) bg(computers.mac.stopAll(clean.id).then(() => computers.refresh(clean)), 'saveAgent')
    if (mac(clean) && !mac(before)) bg(computers.refresh(clean), 'saveAgent')
    if (before?.browser && !clean.browser) bg(browser.close(clean.id), 'saveAgent') // every profile of it stops; its logins stay, for when it's turned back on
    const changed = db.setAgentChannels(clean.id, channelIds, (c) => mayEditChannel(ctx.person, c, db.ownerId()))
    emit({ type: 'agent', agent: db.agent(clean.id)! })
    emitConversations(changed)
    record(ctx, before ? 'agent.updated' : 'agent.created', clean.id, { name: clean.name })
  },

  // Archived, an agent keeps its history and receipts but stops: replies running end,
  // its routines turn off, its browser closes. Its channels and settings stay for when it comes back.
  // Who looks after an agent: its approvals go to them (and to the admins, and to whoever covers for them).
  setAgentOwner: ({ id, owner }, ctx) => {
    const agent = db.agent(id)
    const to = db.person(owner)
    if (!agent || agent.kind === 'tuca') throw new Error(L('core.index.thatAgentNoLongerExists'))
    if (!to) throw new Error(L('core.index.thatPersonIsntHereAnyMore'))
    if (!seesAgent(db, to, id)) throw new Error(L('core.index.nameDoesntSeeThatAgentChange', { name: to.name }))
    if (agent.owner === to.id) return
    db.setAgentOwner(id, to.id)
    record(ctx, 'agent.owner', id, { name: agent.name, to: to.name })
    emit({ type: 'agent', agent: db.agent(id)! })
    emit({ type: 'inbox' })
  },
  archiveAgent: ({ id, archived }, ctx) => {
    const agent = db.agent(id)
    if (!agent || agent.archived === archived) return
    if (agent.deleted) throw new Error(deletedError(agent.name))
    record(ctx, archived ? 'agent.archived' : 'agent.restored', id, { name: agent.name })
    if (archived) {
      for (const m of db.messagesWithRun(['working', 'waiting_approval'])) if (m.author.kind === 'agent' && m.author.id === id) runner.stop(m.id)
      routines.pauseAgent(id)
      specializer.stop(id)
      runner.forgetSessions({ agentId: id })
      if (agent.browser) bg(browser.close(id), 'archiveAgent')
      whatsapp.agentGone(id) // its numbers and conversations go back to nobody
    }
    db.saveAgent({ ...agent, archived })
    refreshRestricted()
    emit({ type: 'agent', agent: db.agent(id)! })
    emitConversations()
    if (!archived) giveAwaitedAccess() // a connector that came while it was put away
  },
  suggestSpecialtyTopics: ({ area, role, instructions }) => specializer.suggest(area, role ?? '', instructions ?? ''),
  draftAgentFromJob: ({ job }) => specializer.draft(job, db.agents().filter((a) => !a.deleted).map((a) => a.name)),
  specializeAgent: ({ id, area, topics, sources }, ctx) => {
    assertAgentVisible(db, ctx.person, id)
    const agent = db.agent(id)
    if (agent?.deleted) throw new Error(deletedError(agent.name))
    if (agent?.kind === 'tuca') throw new Error(L('core.specialty.notTheTuca'))
    return specializer.start(id, { area, topics, sources, by: ctx.person.id })
  },
  addToSpecialty: ({ id, text }, ctx) => specializer.add(id, text, ctx.person.id),
  addFileToSpecialty: ({ id, name, data }, ctx) => specializer.addFile(id, name, Buffer.from(data, 'base64'), ctx.person.id),
  stopSpecialty: ({ id }) => specializer.stop(id),
  setSpecialtyWeekly: ({ id, weekly }) => specializer.setWeekly(id, weekly),
  // For good, and only once archived (so nothing of it is still running). What it wrote stays,
  // signed by its name the way Slack keeps a deactivated person's messages, and so do its receipts
  // (Usage keeps adding up) and its DMs' history; everything else goes (db.retireAgent), with its
  // computer, its browser's logins and its folder on disk.
  deleteAgent: ({ id }, ctx) => {
    const agent = db.agent(id)
    if (!agent || agent.deleted) return
    if (agent.kind === 'tuca') throw new Error(L('core.index.tucaIsPartOfTheAppAndCant2'))
    if (!agent.archived) throw new Error(L('core.index.archiveNameBeforeDeleting', { name: agent.name }))
    record(ctx, 'agent.deleted', id, { name: agent.name })
    for (const m of db.messagesWithRun(['working', 'waiting_approval'])) if (m.author.kind === 'agent' && m.author.id === id) runner.stop(m.id)
    for (const r of db.routines()) if (r.agentId === id) routines.remove(r.id)
    runner.forgetSessions({ agentId: id })
    if (agent.computer) bg(computers.erase(id), 'deleteAgent')
    bg(browser.clearAgent(id), 'deleteAgent') // every profile it had: each person's and the team's
    rmSync(join(dataDir, 'agents', id), { recursive: true, force: true })
    const channels = db.conversations().filter((c) => c.kind === 'channel' && c.members.includes(id)).map((c) => c.id)
    const reports = db.agents().filter((a) => a.reportsTo === id).map((a) => a.id)
    db.retireAgent(id)
    refreshRestricted()
    for (const a of [id, ...reports]) emit({ type: 'agent', agent: db.agent(a)! })
    emitConversations(channels)
  },
  renameChannel: ({ id, name, label }, ctx) => {
    const conv = db.conversation(id)
    if (conv?.kind !== 'channel') return
    if (!mayEditChannel(ctx.person, conv, db.ownerId())) throw new Error(channelEditError())
    assertChannelVisible(db, ctx.person, conv)
    const typed = label?.trim()
    const asked = channelName(name) || channelName(typed ?? '')
    if (!asked) throw new Error(L('core.index.giveTheChannelAName'))
    const clean = typed ? freeChannelName(asked, id) : askedChannelName(ctx, asked, id)
    db.renameConversation(id, clean)
    if (label !== undefined) db.setLabel(id, typed)
    emitConversations([id])
  },
  // Who reads a channel: exactly these people (whoever looks after it always stays), or everyone again.
  setChannelPeople: ({ id, people: who }, ctx) => {
    const conv = db.conversation(id)
    if (conv?.kind !== 'channel' || conv.pair) return
    if (!mayEditChannel(ctx.person, conv, db.ownerId())) throw new Error(channelEditError())
    assertChannelVisible(db, ctx.person, conv)
    // Whoever looks after it: its maker while they are here. One whose maker left is taken by whoever closes it now,
    // or no one could change it again (an admin doesn't edit a closed channel).
    const made = conv.createdBy ?? db.ownerId()
    const keeper = db.person(made) ? made : ctx.person.id
    if (who === null) {
      if (!conv.people) return
      // What was said there was said to its people: it doesn't become everyone's afterwards.
      if (conv.people.length > 1 || db.othersWrote(id, keeper)) throw new Error(L('core.index.closedGroupThatHadOtherPeople'))
      db.setChannelPeople(id, null)
      emitConversations([id])
      return
    }
    const known = new Set(db.people().map((p) => p.id))
    const next = [...new Set([keeper, ...who.filter((p) => known.has(p))])]
    // Whoever read it and is left out drops it now, as they would one that was deleted.
    const before = conv.people ? conv.people.map((p) => p.id) : [...known]
    db.setChannelPeople(id, next)
    if (keeper !== made) db.setChannelKeeper(id, keeper)
    for (const p of before) if (!next.includes(p)) leftChannel(id, p)
    emitConversations([id])
    emit({ type: 'inbox' })
  },
  // Out of a closed channel. Whoever looks after it says who does next; its only person sets it aside.
  leaveChannel: ({ id, to }, ctx) => {
    const conv = db.conversation(id)
    if (conv?.kind !== 'channel' || conv.pair || !conv.people || !inChannel(conv, ctx.person.id)) throw new Error(L('core.index.youCanOnlyLeaveAClosedGroup'))
    const others = conv.people.filter((p) => p.id !== ctx.person.id)
    if (!others.length) {
      db.setArchived(id, true)
      for (const r of db.routines()) if (r.conversationId === id) emit({ type: 'routine', routine: r })
      emitConversations([id])
      return
    }
    if ((conv.createdBy ?? db.ownerId()) === ctx.person.id) {
      if (!to || !others.some((p) => p.id === to)) throw new Error(L('core.index.beforeLeavingPickWhoLooks'))
      keepChannel(id, to, L('core.index.nameLeftTheGroupPersonnamed', { name: ctx.person.name, personNamed: personNamed(to) }))
    }
    db.setChannelPeople(id, others.map((p) => p.id))
    leftChannel(id, ctx.person.id)
    emitConversations([id])
  },
  passChannel: ({ id, to }, ctx) => {
    const conv = db.conversation(id)
    if (conv?.kind !== 'channel' || conv.pair || !conv.people) return
    if (!mayEditChannel(ctx.person, conv, db.ownerId())) throw new Error(channelEditError())
    if (to === ctx.person.id || !inChannel(conv, to)) throw new Error(L('core.index.pickSomeoneWhosInTheGroup'))
    keepChannel(id, to, L('core.index.personnamedLooksAfterThis', { personNamed: personNamed(to) }))
    emitConversations([id])
  },
  restoreChannel: ({ id }, ctx) => {
    const conv = db.conversation(id)
    if (!conv?.archived || !inChannel(conv, ctx.person.id)) return
    routines.resume(db.setArchived(id, false))
    for (const r of db.routines()) if (r.conversationId === id) emit({ type: 'routine', routine: r })
    emitConversations([id])
  },
  // A conversation between two people: one per pair, and only the two of them read it (the owner and the
  // admins don't). No agent lives there; either of them calls one in with @.
  openPair: ({ personId }, ctx) => {
    const other = db.person(personId)
    if (!other || other.id === ctx.person.id) throw new Error(L('core.index.thatPersonIsntHereAnyMore'))
    const name = pairName(ctx.person.id, other.id)
    const has = db.conversations().find((c) => c.kind === 'channel' && c.pair && c.name === name)
    if (has) return has.id
    const id = randomUUID()
    db.createConversation({ id, kind: 'channel', name, members: [], createdBy: ctx.person.id, people: [{ id: ctx.person.id, since: 0 }, { id: other.id, since: 0 }], pair: true })
    emitConversations([id])
    return id
  },
  setTopic: ({ id, topic }, ctx) => {
    const conv = db.conversation(id)
    if (conv?.kind !== 'channel') return
    if (!mayEditChannel(ctx.person, conv, db.ownerId())) throw new Error(channelEditError())
    assertChannelVisible(db, ctx.person, conv)
    db.setTopic(id, topic.trim() || undefined)
    emitConversations([id])
  },
  setChannelMembers: ({ id, agentIds }, ctx) => {
    const conv = db.conversation(id)
    if (conv?.kind !== 'channel') return
    if (!mayEditChannel(ctx.person, conv, db.ownerId())) throw new Error(channelEditError())
    assertChannelVisible(db, ctx.person, conv)
    const known = new Set(db.agents().filter((a) => !a.archived).map((a) => a.id))
    db.setMembers(id, membersFor(db, ctx.person, conv.members, agentIds.filter((a) => known.has(a))))
    emitConversations([id])
  },
  // Everything that only made sense there goes too: replies still running stop,
  // its routines, its pending approvals.
  localPath: ({ messageId, path }, ctx) => {
    reachMessage(ctx, messageId)
    const reach = localReach(messageId)
    const found = reach && resolveLocal(path, reach)
    if (!found) return null
    const base = serverMode ? '/local' : undefined
    // On a server, signed for this person: the address opens nothing for anyone else.
    const whose = serverMode ? ctx.person.id : undefined
    const seen = (found.kind === 'image' || found.kind === 'video') && localKey ? { url: localUrl(localKey, found.path, base, whose) } : {}
    // On a server the file isn't on the person's computer: showing it in Finder means nothing, saving it does.
    const saved = serverMode && localKey && found.kind !== 'folder' ? { download: `${localUrl(localKey, found.path, base, whose)}?download=1` } : {}
    return { kind: found.kind, ...seen, ...saved }
  },
  openLocal: ({ messageId, path, how }, ctx) => {
    reachMessage(ctx, messageId)
    const reach = localReach(messageId)
    const found = reach && resolveLocal(path, reach)
    if (found) toMain({ type: 'open_local', path: found.path, how: how === 'open' && (found.kind === 'folder' || found.kind === 'pdf') ? 'open' : 'reveal' })
  },

  deleteConversation: ({ id }, ctx) => {
    const c = db.conversation(id)
    if (!c) return
    reach(ctx, id)
    // An open channel is the admins' to delete; a closed one, its keeper's (no admin outside it sees it). A
    // conversation between two people is neither's to delete: it is the other's too.
    if (c.kind === 'channel' && c.pair) throw new Error(L('core.index.conversationBetweenTwoPeople'))
    if (c.kind === 'channel' && c.people) {
      if (!mayEditChannel(ctx.person, c, db.ownerId())) throw new Error(channelEditError())
    } else if (c.kind === 'channel') must(ctx.person, { kind: 'admin' })
    dropConversation(ctx, c)
  },

  createChannel: ({ name, threads, label, topic, people: who, agentIds }, ctx) => {
    const typed = label?.trim()
    // With a name as it was typed, the #slug is made free without asking: nobody picked it.
    const asked = channelName(name) || channelName(typed ?? '')
    if (!asked) throw new Error(L('core.index.giveTheChannelAName'))
    const clean = typed ? freeChannelName(asked) : askedChannelName(ctx, asked)
    const id = randomUUID()
    const known = new Set(db.people().map((p) => p.id))
    const people = who ? [...new Set([ctx.person.id, ...who.filter((p) => known.has(p))])].map((p) => ({ id: p, since: 0 })) : undefined
    const agents = new Set(agentsFor(db, ctx.person, db.agents()).filter((a) => !a.archived && a.kind !== 'tuca').map((a) => a.id))
    db.createConversation({ id, kind: 'channel', name: clean, members: (agentIds ?? []).filter((a) => agents.has(a)), createdBy: ctx.person.id, ...(threads ? { threads } : {}), ...(typed ? { label: typed } : {}), ...(topic?.trim() ? { topic: topic.trim() } : {}), ...(people ? { people } : {}) })
    grantOwnChannel(db, ctx.person, id)
    emitConversations([id])
    // A closed channel's name is its people's: the team's log says only that one was made.
    record(ctx, 'channel.created', id, people ? { closed: true } : { name: clean })
    return id
  },

  ensureTuca: ({ modelId, fresh }, ctx) => ensureTuca(modelId, fresh, ctx.person.id),
  // A conversation with the Tuca, named by its person ('' goes back to what was first asked there).
  setConversationTitle: ({ id, title }, ctx) => {
    reach(ctx, id)
    const c = db.conversation(id)
    if (!c || c.kind !== 'dm' || db.agent(c.name)?.kind !== 'tuca' || dmOwner(c, db.ownerId()) !== ctx.person.id) throw new Error(L('core.index.onlyYourConversationsWith'))
    const first = db.firstRequest(id)
    db.setConversationTitle(id, cleanTaskText(title, 80) || (first ? first.title || shortTitle(first.text) : ''))
    emitConversations([id])
  },
  createFromDraft: ({ messageId }, ctx) => {
    reachMessage(ctx, messageId)
    return createDraft(ctx, messageId)
  },
  settleDraft: ({ messageId, agentId }, ctx) => (reachMessage(ctx, messageId), settleDraft(messageId, agentId)),
  // What a Tuca's card proposed, done the way the screens do it (and checked the same way).
  applyProposal: ({ messageId, index = 0, instructions }, ctx) => {
    if (!people.forwarded(ctx.person, messageId, index)) reachMessage(ctx, messageId)
    // Instructions proposed for an agent, changed by an admin before applying them: the card takes the new
    // words first, so what it applies, shows and takes back on Desfazer is what was applied.
    const p = proposalsOf(db.message(messageId)?.run)[index]
    if (instructions !== undefined && p?.kind === 'agent' && p.changes.instructions !== undefined && !p.state && isAdmin(ctx.person) && instructions.trim())
      patchProposal(messageId, index, { changes: { ...p.changes, instructions: instructions.trim() } })
    try {
      return applyOne(ctx, messageId, index)
    } catch (e) {
      if (!(e instanceof Forwarded)) patchProposal(messageId, index, { error: e instanceof Error ? e.message : String(e) })
      throw e
    }
  },
  // Every card of the reply still open, in an order that makes agents first. One failing (or sent to
  // the admins) doesn't stop the others; the admins hear once about what a member sent them.
  applyProposals: ({ messageId, draft }, ctx) => {
    reachMessage(ctx, messageId)
    restoreCards(messageId)
    const m = db.message(messageId)
    const list = proposalsOf(m?.run)
    if (!m?.run || (!list.length && !m.run.agentDraft)) throw new Error(L('core.index.thoseProposalsNoLongerExist'))
    const out: ProposalsResult = { applied: [], failed: [], forwarded: [] }
    const d = m.run.agentDraft
    if (draft && d && !d.state) {
      try {
        if (!isAdmin(ctx.person)) throw new Error(adminError()) // as createFromDraft checks it at the door
        out.draft = { agentId: api.createFromDraft({ messageId }, ctx).agentId }
      } catch (e) {
        out.draft = { error: e instanceof Error ? e.message : String(e) }
      }
    }
    for (const index of applyOrder(list)) {
      if (proposalsOf(db.message(messageId)?.run)[index]?.state) continue
      try {
        out.applied.push({ index, id: applyOne(ctx, messageId, index, true).id })
      } catch (e) {
        if (e instanceof Forwarded) {
          out.forwarded.push(index)
          continue
        }
        const error = e instanceof Error ? e.message : String(e)
        patchProposal(messageId, index, { error })
        out.failed.push({ index, error })
      }
    }
    if (out.forwarded.length) {
      const n = out.forwarded.length
      notifyAll(L('core.index.nameAsksToApplyNTucaProposals', { name: ctx.person.name, n }), L('core.index.changesToAgentsOnlyAnAdmin'), undefined, undefined, { to: db.people().filter(isAdmin).map((x) => x.id) })
      emit({ type: 'inbox' })
    }
    record(ctx, 'proposals.applied', messageId, { applied: out.applied.length, failed: out.failed.length, forwarded: out.forwarded.length })
    return out
  },
  dismissProposal: ({ messageId, index = 0 }, ctx) => (people.forwarded(ctx.person, messageId, index) || reachMessage(ctx, messageId), settleProposal(messageId, index)),
  dismissProposals: ({ messageId, draft }, ctx) => {
    reachMessage(ctx, messageId)
    restoreCards(messageId)
    const m = db.message(messageId)
    proposalsOf(m?.run).forEach((p, i) => p.state || settleProposal(messageId, i))
    if (draft && m?.run?.agentDraft && !m.run.agentDraft.state) settleDraft(messageId)
  },
  undoProposal: ({ messageId, index = 0, draft }, ctx) => {
    if (draft || !people.forwarded(ctx.person, messageId, index)) reachMessage(ctx, messageId)
    if (draft) undoDraft(ctx, messageId)
    else undoOne(ctx, messageId, index)
  },
  // Every applied card of the reply taken back, the last made first (a routine before its agent); the
  // new-agent card last. One refused doesn't stop the others, and says why.
  undoProposals: ({ messageId }, ctx) => {
    reachMessage(ctx, messageId)
    const m = db.message(messageId)
    const list = proposalsOf(m?.run)
    if (!m?.run) throw new Error(L('core.index.thoseProposalsNoLongerExist'))
    const out: ProposalsResult = { applied: [], failed: [], forwarded: [] }
    for (const index of applyOrder(list).reverse()) {
      const p = proposalsOf(db.message(messageId)?.run)[index]
      if (p?.state !== 'applied' || !p.undo) continue
      try {
        undoOne(ctx, messageId, index)
        out.applied.push({ index, id: p.appliedId ?? '' })
      } catch (e) {
        out.failed.push({ index, error: e instanceof Error ? e.message : String(e) })
      }
    }
    const d = db.message(messageId)?.run?.agentDraft
    if (d?.state === 'created' && d.undo) {
      try {
        undoDraft(ctx, messageId)
        out.draft = { ...(d.agentId ? { agentId: d.agentId } : {}) }
      } catch (e) {
        out.draft = { error: e instanceof Error ? e.message : String(e) }
      }
    }
    record(ctx, 'proposals.undone', messageId, { undone: out.applied.length + (out.draft?.agentId ? 1 : 0), failed: out.failed.length + (out.draft?.error ? 1 : 0) })
    return out
  },
  // One DM per agent and person.
  openDm: ({ agentId }, ctx) => dmFor(ctx, agentId),

  // ---------- Tucano na tela (src/main/screen-ask.ts) ----------
  screenAgents: (_p, ctx) =>
    screenCandidates(ctx).map((a) => ({ id: a.id, name: a.name, handle: a.handle, role: a.role, color: a.color, ...(a.customColor ? { customColor: a.customColor } : {}), ...(a.picture ? { picture: a.picture } : {}), ...(a.avatar ? { avatar: a.avatar } : {}), ...(a.avatarFinish ? { avatarFinish: a.avatarFinish } : {}), ...(a.kind ? { kind: a.kind } : {}) })),
  screenAsk: async ({ text, screen, image, agentId, followUp }, ctx) => {
    const candidates = screenCandidates(ctx)
    if (candidates.length === 0) throw new Error(L('core.index.screenNoAgent'))
    let body = text.trim()
    if (!body) throw new Error(L('core.index.screenEmptyQuestion'))
    // A question after the answer, in the bar: it goes on in the same DM, as a plain message.
    if (followUp) {
      reachMessage(ctx, followUp)
      const first = db.message(followUp)
      if (!first?.screen || first.author.kind !== 'person' || first.author.id !== ctx.person.id) throw new Error(L('core.index.thatMessageNoLongerExists'))
      const agent = candidates.find((a) => a.id === agentId)
      if (!agent || dmFor(ctx, agent.id) !== first.conversationId) throw new Error(L('core.index.thatAgentNoLongerExists'))
      const id = randomUUID()
      sendFromScreen(id, runner.send(first.conversationId, body, [], undefined, ctx.person.id, { id }), 'screenAsk')
      usageAction(ctx.person.id, 'message', placeOf(first.conversationId), [])
      return { messageId: id, conversationId: first.conversationId, agentId: agent.id }
    }
    // "@lia o que é isso?": straight to her, no router.
    let agent = agentId ? candidates.find((a) => a.id === agentId) : undefined
    if (agentId && !agent) throw new Error(L('core.index.thatAgentNoLongerExists'))
    const named = !agent ? /^@([\p{L}\p{N}_.-]+)[\s,:]*/u.exec(body) : null
    if (named) {
      const n = named[1]!.toLowerCase()
      agent = candidates.find((a) => a.handle.toLowerCase() === n || a.name.toLowerCase() === n)
      if (agent && body.length > named[0].length) body = body.slice(named[0].length).trim()
    }
    const messageId = randomUUID()
    const context = cleanScreen(screen)
    let reason: string | undefined
    if (!agent) {
      const picked = await runner.pickForScreen({ text: body, screen: context, agents: candidates, person: ctx.person, messageId })
      agent = picked.agent
      reason = picked.reason || undefined
    }
    const conversationId = dmFor(ctx, agent.id)
    sendFromScreen(messageId, runner.send(conversationId, body, image ? [image] : [], undefined, ctx.person.id, { id: messageId, screen: context }), 'screenAsk')
    usageAction(ctx.person.id, 'message', placeOf(conversationId), image ? [image] : [])
    return { messageId, conversationId, agentId: agent.id, ...(reason ? { reason } : {}) }
  },
  screenMove: async ({ messageId, agentId }, ctx) => {
    reachMessage(ctx, messageId)
    const m = db.message(messageId)
    if (!m?.screen || m.author.kind !== 'person' || m.author.id !== ctx.person.id) throw new Error(L('core.index.thatMessageNoLongerExists'))
    const agent = screenCandidates(ctx).find((a) => a.id === agentId)
    if (!agent) throw new Error(L('core.index.thatAgentNoLongerExists'))
    const from = m.conversationId
    if (dmFor(ctx, agent.id) === from) return { messageId, conversationId: from, agentId }
    // Its replies stop first, and end, so nothing of them is written back after they're gone.
    const replies = (): Message[] => db.recentMessages(from, 200).filter((r) => r.run?.replyTo === m.id)
    for (const r of replies()) if (r.run?.status === 'working' || r.run?.status === 'waiting_input') runner.stop(r.id)
    for (let i = 0; i < 50 && replies().some((r) => r.run?.status === 'working'); i++) await new Promise((r) => setTimeout(r, 100))
    const images = db.artifactsOf(m.id).flatMap((a): ImageUpload[] => {
      if (a.kind !== 'image') return []
      try {
        const data = readFileSync(join(dataDir, 'artifacts', a.id, a.name)).toString('base64')
        return [{ name: a.name, mime: a.name.endsWith('.png') ? 'image/png' : a.name.endsWith('.webp') ? 'image/webp' : 'image/jpeg', data }]
      } catch {
        return []
      }
    })
    const gone = [m.id, ...replies().map((r) => r.id)]
    const { artifacts } = db.deleteMessages(gone)
    emit({ type: 'messages_removed', conversationId: from, ids: gone, artifacts: artifacts.map((a) => a.id) })
    const id = randomUUID()
    const conversationId = dmFor(ctx, agent.id)
    sendFromScreen(id, runner.send(conversationId, m.text, images, undefined, ctx.person.id, { id, screen: m.screen }), 'screenMove')
    return { messageId: id, conversationId, agentId: agent.id }
  },
  screenAnswer: ({ messageId }, ctx) => {
    const m = db.message(messageId)
    const lost = screenLost.get(messageId)
    if (!m) return lost !== undefined ? { state: 'failed', text: '', error: lost } : { state: 'waiting', text: '' }
    reachMessage(ctx, messageId)
    const recent = db.recentMessages(m.conversationId, 50).filter((r) => r.author.kind === 'agent')
    let reply = recent.filter((r) => r.run?.replyTo === m.id).at(-1)
    // A reply woken by an approval goes on from the one that asked: the answer is the last of them.
    for (let next = reply, n = 0; next && n < 50; n++) {
      const from: string = next.id
      next = recent.filter((r) => r.run?.continues === from).at(-1)
      if (next) reply = next
    }
    const run = reply?.run
    if (!reply || !run) return lost !== undefined ? { state: 'failed', text: '', error: lost } : { state: 'waiting', text: '' }
    const asked = run.approvalId ? db.approval(run.approvalId) : undefined
    // Decided: the call is being made, and the reply that goes on from it hasn't started yet.
    if (asked && asked.state !== 'pending' && run.status !== 'working' && asked.decidedAt && Date.now() - asked.decidedAt < 120_000 && (run.status === 'done' || run.status === 'waiting_approval')) return { state: 'working', text: '' }
    const step = run.steps.at(-1)
    if (run.status === 'working') return { state: 'working', text: reply.text || screenStreams.get(reply.id) || '', ...(step?.label ? { doing: step.label } : {}) }
    if (run.status === 'waiting_input') {
      const [only, ...more] = questionsOf(run)
      const options = only && !more.length && only.kind === 'single' ? only.options?.map((o) => o.label) : undefined
      return { state: 'asking', text: [reply.text, only && !more.length ? only.question : run.question].filter((x, i, all) => x && all.indexOf(x) === i).join('\n\n'), ...(options?.length ? { options } : {}), ...(more.length ? { inApp: true as const } : {}) }
    }
    if (run.status === 'waiting_approval') {
      const approval = asked && people.canDecide(ctx.person, asked) && people.canSeeApproval(ctx.person, asked) ? screenApproval(asked) : undefined
      return { state: 'asking', text: reply.text || (approval ? '' : L('core.index.screenWaitsApproval')), ...(approval ? { approval } : { inApp: true as const }) }
    }
    if (run.status === 'failed' || run.status === 'interrupted' || run.status === 'limit_reached') return { state: 'failed', text: reply.text, error: run.error ?? (run.status === 'limit_reached' && reply.text ? '' : L('core.index.screenAnswerFailed')) }
    return { state: 'done', text: reply.text }
  },

  // ---------- the board's to-dos (Quadro) ----------
  tasks: (_p, ctx) => db.tasks(ctx.person.id),
  saveTask: ({ task }, ctx) => {
    const prev = task.id ? db.task(task.id) : undefined
    if (task.id && prev?.owner !== ctx.person.id) throw new UserError(L('core.index.thatTaskNoLongerExists'))
    const title = cleanTaskText(task.title, MAX_TASK_TITLE).replace(/\s+/g, ' ')
    if (!title) throw new UserError(L('core.index.writeWhatIsToBeDone'))
    const notes = task.notes === undefined ? prev?.notes : cleanTaskText(task.notes, MAX_TASK_NOTES) || undefined
    const agentId = task.agentId === undefined ? prev?.agentId : task.agentId || undefined
    if (agentId) {
      assertAgentVisible(db, ctx.person, agentId)
      const a = db.agent(agentId)
      if (!a || !isTeam(a)) throw new UserError(L('core.index.pickOneOfTheTeamsAgents'))
    }
    const conversationId = task.conversationId === undefined ? prev?.conversationId : task.conversationId || undefined
    if (conversationId) {
      reach(ctx, conversationId)
      const conv = db.conversation(conversationId)
      if (conv?.kind !== 'channel') throw new UserError(L('core.index.pickAChannelOrLeaveItInThe'))
      if (agentId && !conv.members.includes(agentId)) throw new UserError(L('core.index.thatAgentIsntInThatChannel'))
    }
    const mine = db.tasks(ctx.person.id)
    const position = Number.isFinite(task.position) ? Number(task.position) : (prev?.position ?? (mine.length ? Math.min(...mine.map((t) => t.position)) - 1 : 0))
    const dueAt = task.dueAt === undefined ? prev?.dueAt : Number.isFinite(task.dueAt) && task.dueAt! > 0 ? Math.round(task.dueAt!) : undefined
    const saved: Task = { id: prev?.id ?? randomUUID(), owner: ctx.person.id, title, position, createdAt: prev?.createdAt ?? Date.now(), ...(notes ? { notes } : {}), ...(agentId ? { agentId } : {}), ...(conversationId ? { conversationId } : {}), ...(dueAt ? { dueAt } : {}) }
    db.saveTask(saved)
    emit({ type: 'tasks', for: ctx.person.id })
    return saved
  },
  removeTask: ({ id }, ctx) => {
    if (db.task(id)?.owner !== ctx.person.id) return
    db.removeTask(id)
    emit({ type: 'tasks', for: ctx.person.id })
  },
  // Posted as the person's own message: in the agent's DM, or in the channel set, addressed to it.
  startTask: ({ id }, ctx) => {
    const t = db.task(id)
    if (t?.owner !== ctx.person.id) throw new UserError(L('core.index.thatTaskNoLongerExists'))
    if (!t.agentId) throw new UserError(L('core.index.pickWhoDoesItBeforeStarting'))
    assertAgentVisible(db, ctx.person, t.agentId)
    const agent = db.agent(t.agentId)
    if (!agent || !isTeam(agent)) throw new UserError(L('core.index.thatAgentIsNoLongerOnThe'))
    const channel = t.conversationId ? db.conversation(t.conversationId) : undefined
    if (t.conversationId) reach(ctx, t.conversationId)
    const conversationId = channel?.kind === 'channel' && channel.members.includes(agent.id) ? channel.id : dmFor(ctx, agent.id)
    const body = `${t.title}${t.notes ? `\n\n${t.notes}` : ''}${t.dueAt ? `\n\n${L('core.index.due')}: ${new Date(t.dueAt).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}` : ''}`
    const text = conversationId === channel?.id ? `@${agent.handle} ${body}` : body
    db.removeTask(id)
    emit({ type: 'tasks', for: ctx.person.id })
    bg(runner.send(conversationId, text, [], undefined, ctx.person.id), 'startTask')
    return { conversationId }
  },

  saveSkill: ({ skill }, ctx) => {
    const saved = skills.save(skill)
    record(ctx, skill.id ? 'skill.updated' : 'skill.created', saved.id, { name: saved.name })
    return saved
  },
  localSkills: () => findLocalSkills(),
  linkSkill: ({ source, agents }, ctx) => {
    if (!findLocalSkills().some((k) => k.source === source)) throw new Error(L('core.index.thatSkillIsNoLongerInYour'))
    const linked = skills.link(source, agents)
    record(ctx, 'skill.created', linked.id, { name: linked.name, source })
    return linked
  },
  linkSkills: ({ sources, agents }, ctx) => {
    const found = new Set(findLocalSkills().map((k) => k.source))
    const { linked, failed } = skills.linkMany(sources.filter((s) => found.has(s)), agents)
    for (const k of linked) record(ctx, 'skill.created', k.id, { name: k.name, source: k.source })
    return { linked: linked.length, failed: [...failed, ...sources.filter((s) => !found.has(s)).map((source) => ({ source, error: L('core.index.thatSkillIsNoLongerInYour') }))] }
  },
  // A .skill file (Claude's export: a zip with <name>/SKILL.md and its files) or a bare SKILL.md, unpacked
  // into the app's folder and linked like a Claude Code skill, so its scripts and references come along.
  importSkill: ({ name, data }, ctx) => {
    const dir = join(dataDir, 'skills', randomUUID())
    const source = unpackSkill(name, Buffer.from(data, 'base64'), dir)
    try {
      const linked = skills.link(source, [])
      record(ctx, 'skill.created', linked.id, { name: linked.name, source })
      return linked
    } catch (e) {
      rmSync(dir, { recursive: true, force: true })
      throw e
    }
  },
  decideSkill: ({ id, approve }, ctx) => (record(ctx, 'skill.decided', id, { approve }), void skills.decide(id, approve)),
  restoreSkill: ({ skillId, versionId }, ctx) => (record(ctx, 'skill.updated', skillId, { restored: versionId }), void skills.restore(skillId, versionId)),
  archiveSkill: ({ id, archived }, ctx) => (record(ctx, archived ? 'skill.archived' : 'skill.restored', id), void skills.archive(id, archived)),
  removeSkill: ({ id }, ctx) => (record(ctx, 'skill.removed', id), skills.remove(id)),
  skillVersions: ({ skillId }) => db.skillVersions(skillId),

  checkTrigger: ({ trigger }) => routines.preview(trigger),

  setTelegramToken: ({ token }) => {
    if (!telegram) throw new Error(L('core.index.telegramBelongsToTheDefault'))
    return telegram.setToken(token)
  },
  // WhatsApp numbers (admins only). Another workspace or the test engines have none.
  whatsappState: async (_, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.state()
  },
  whatsappAdd: async ({ number }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    const added = await whatsapp.add(number)
    record(ctx, 'whatsapp.created', added.id, { name: added.name })
    return added
  },
  whatsappUpdate: async ({ id, ...patch }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.update(id, patch)
  },
  whatsappRemove: async ({ id }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    const wa = whatsapp
    const name = (await wa.state()).numbers.find((n) => n.id === id)?.name
    const out = await wa.remove(id)
    record(ctx, 'whatsapp.removed', id, { name })
    return out
  },
  whatsappConnect: ({ id, phone }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.connect(id, phone)
  },
  whatsappDisconnect: ({ id }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.disconnect(id)
  },
  whatsappChats: ({ id, q }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.chats(id, q)
  },
  whatsappSetAccess: async ({ id, access }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    const updated = await whatsapp.setAccess(id, access)
    record(ctx, 'whatsapp.updated', id, { name: updated.name, access: true })
    return updated
  },
  whatsappHistory: ({ id, chat }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.history(id, chat)
  },
  whatsappTemplates: ({ id, fresh }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.templates(id, fresh === true)
  },
  whatsappSubscribe: ({ id }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    return whatsapp.subscribe(id)
  },
  whatsappReplaceKeys: async ({ id, token, appSecret }, ctx) => {
    must(ctx.person, { kind: 'admin' })
    const updated = await whatsapp.replaceKeys(id, { token, appSecret })
    record(ctx, 'whatsapp.updated', id, { name: updated.name, keys: true })
    return updated
  },
  exportTeam: (_, ctx) => exportTeam(db, ctx.person.id),
  importTeam: ({ text }, ctx) => {
    const had = new Set(db.agents().map((a) => a.id))
    const r = joining(() => importTeam(db, text, settings().defaultLimit, ctx.person.id))
    usageImported(had, ctx.person.id)
    record(ctx, 'team.imported')
    for (const a of db.agents()) emit({ type: 'agent', agent: a })
    emitConversations()
    for (const k of db.skills()) emit({ type: 'skill', skill: k })
    for (const r2 of db.routines()) emit({ type: 'routine', routine: r2 })
    return r
  },
  // The store (src/shared/store.ts). Its review asks what an item would become here, and the add makes
  // exactly that: the item's agents, their channel and their routines (off).
  // The Tucano account (account.ts): optional, and the owner's sign-in links this Tucano to it.
  accountState: (_, ctx) => tucanoAccount.state(ctx.person.id),
  accountSignedIn: (_, ctx) => tucanoAccount.signedIn(ctx.person.id),
  accountCode: ({ email, lang }) => tucanoAccount.code(email, lang),
  accountEnter: ({ email, code, lang, name }, ctx) => tucanoAccount.enter(ctx.person.id, email, code, lang, name),
  accountLeave: (_, ctx) => tucanoAccount.leave(ctx.person.id),
  accountProfile: ({ name, links }, ctx) => tucanoAccount.profile(ctx.person.id, name, links),
  accountUnlink: ({ id }, ctx) => tucanoAccount.unlink(ctx.person.id, id),
  storeMine: (_, ctx) => onlineStore.mine(ctx.person.id),
  storeFreshen: () => onlineStore.freshen(),
  storePublish: ({ submission }, ctx) => onlineStore.publish(ctx.person.id, submission),
  storeWithdraw: ({ slug }, ctx) => onlineStore.withdraw(ctx.person.id, slug),
  storeReport: ({ slug, reason }) => onlineStore.report(slug, reason),
  reviewFromStore: async ({ item, version }) => {
    const computerProblem = storeItem(item)?.agents.some((a) => a.computer) ? await storeComputerProblem() : undefined
    checkStoreVersion(item, version)
    return reviewFromStore(db, { item, ...storeGuard(), computerProblem })
  },
  // With the review's switch (`routinesOn`), the routines of the agents that wait for nothing are then turned
  // on the way the person would on the Routines page: by saveRoutine itself, with all it checks.
  // A service that a no-sign-in connector serves gets that connector first, added the way the person adds one
  // (addCatalogConnector), so it is an ordinary connector afterwards. A computer the item's agent comes with is
  // started as saveAgent starts one turned on by hand, when this machine can run it.
  addFromStore: async ({ item, version, handles, routinesOn }, ctx) => {
    checkStoreVersion(item, version)
    const guard = storeGuard()
    const picked = handles ? { handles } : {}
    const brought: string[] = []
    for (const entry of toBring(db, { item, ...picked, ...guard })) {
      await api.addCatalogConnector({ id: entry.id }, ctx)
      brought.push(entry.name)
    }
    const coming = storeItem(item)?.agents.filter((a) => !handles || storeItem(item)?.kind !== 'team' || handles.includes(a.handle)) ?? []
    const computerProblem = coming.some((a) => a.computer) ? await storeComputerProblem() : undefined
    checkStoreVersion(item, version)
    const { ready, ...made } = joining(() => addFromStore(db, { item, ...picked, by: ctx.person.id, ...newAgentDefaults(), ...guard, routinesOn: routinesOn === true, ...(computerProblem ? { computerProblem } : {}) }))
    const added = { ...made, brought }
    for (const id of added.agents) {
      const agent = db.agent(id)!
      emit({ type: 'agent', agent })
      record(ctx, 'agent.created', id, { name: agent.name })
    }
    emitConversations(added.conversations)
    if (added.channel) record(ctx, 'channel.created', added.conversation, { name: added.channel })
    for (const id of added.routines) {
      const routine = db.routine(id)!
      emit({ type: 'routine', routine })
      record(ctx, 'routine.created', id, routineDetail(db, routine))
    }
    for (const id of added.computers) void computers.ensure(id).catch(() => {}) // as saveAgent does: the card says how it goes
    const on = turnRoutinesOn(db, ready, (r) => void api.saveRoutine({ routine: { id: r.id, name: r.name, agentId: r.agentId, conversationId: r.conversationId, prompt: r.prompt, schedule: r.schedule, enabled: true } }, ctx))
    onlineStore.installed(item)
    return { ...added, on }
  },
  importAgents: ({ path, data }, ctx) => {
    record(ctx, 'team.imported')
    if (!path && !data) throw new Error(L('core.index.chooseAZipFile'))
    const zip = path ? zipFromFile(path) : zipFromBuffer(Buffer.from(data!, 'base64'))
    try {
      const s = settings()
      const r = joining(() => applyForeignTeam(db, readForeignZip(zip), { defaultLimit: s.defaultLimit, defaultModel: readyModel(s, s.defaultModel) ?? 'sonnet', works: worksWith(s) }))
      for (const id of r.agents) emit({ type: 'agent', agent: db.agent(id)! })
      for (const id of r.agents) usageAgent(db.agent(id)!, 'import', ctx.person.id)
      emitConversations()
      for (const k of db.skills()) emit({ type: 'skill', skill: k })
      for (const r2 of db.routines()) emit({ type: 'routine', routine: r2 })
      for (const m of r.memories) emit({ type: 'memory', memory: m })
      return r.summary
    } finally {
      zip.close()
    }
  },
  // Hermes Agent (spec §26): its folder, read where it is (src/core/hermes-import.ts). The preview adds
  // nothing; the import adds the chosen profiles the same way as an OpenBot export.
  hermesPreview: ({ path }) => hermesPreview(readHermes(path?.trim() || hermesRoot())),
  importHermes: ({ path, profiles }, ctx) => {
    record(ctx, 'team.imported')
    const s = settings()
    const r = joining(() => applyForeignTeam(db, hermesTeam(readHermes(path), profiles), { defaultLimit: s.defaultLimit, defaultModel: readyModel(s, s.defaultModel) ?? 'sonnet', works: worksWith(s), personId: ctx.person.id }))
    for (const id of r.agents) emit({ type: 'agent', agent: db.agent(id)! })
    for (const id of r.agents) usageAgent(db.agent(id)!, 'import', ctx.person.id)
    emitConversations()
    for (const k of db.skills()) emit({ type: 'skill', skill: k })
    for (const r2 of db.routines()) emit({ type: 'routine', routine: r2 })
    for (const m of r.memories) emit({ type: 'memory', memory: m })
    return r.summary
  },
  backupNow: () => backup(db, backups, workspaceLabel(db.getSettings(DEFAULTS))),
  // Everything in one .zip in Downloads, shown in the Finder: to take to a server, which restores it.
  exportBackup: () => {
    if (serverMode) throw new Error(L('core.index.fullBackupComesFromTheDesktop'))
    const downloads = join(homedir(), 'Downloads')
    const dir = existsSync(downloads) ? downloads : backups
    const day = new Date().toISOString().slice(0, 10)
    let out = join(dir, `Tucano-backup-${day}.zip`)
    for (let n = 2; existsSync(out); n++) out = join(dir, `Tucano-backup-${day} (${n}).zip`)
    const summary = writeBackup({ db, dataDir, wikiDir: wiki.dir, wikiIndex: wikiIndex(wiki.dir), docsDir: docs.root, docsIndex: join(dataDir, 'docs.db'), out, app: appVersion })
    toMain({ type: 'open_local', path: out, how: 'reveal' })
    return { path: out, ...summary }
  },
  // On a server: a backup the owner sent up, only from the uploads folder; checked and set apart.
  restoreCheck: ({ path }) => {
    const uploads = join(dataDir, 'uploads')
    if (!serverMode || typeof path !== 'string' || !resolve(path).startsWith(uploads + sep)) throw new Error(L('core.index.sendTheBackupThroughTheBrowser'))
    return stageRestore({ file: path, dataDir, schemaMax: MIGRATIONS.length, app: appVersion })
  },
  // The swap happens at the next start (src/server applies it before the core opens anything).
  restoreApply: ({ restoreId }) => {
    if (!serverMode) throw new Error(L('core.index.onlyATucanoOnAServerRestores'))
    markRestoreReady(dataDir, restoreId)
    setTimeout(() => toMain({ type: 'restart' }), 500)
  },
  restoreCancel: ({ restoreId }) => cancelRestore(dataDir, restoreId),
  restoreInfo: () => {
    const at = Number(db.meta('restoredAt') ?? 0)
    return at ? { at, routines: Number(db.meta('restoredRoutines') ?? 0) } : null
  },
  openBackups: () => {
    mkdirSync(backups, { recursive: true })
    toMain({ type: 'open_path', path: backups })
  },
  report: ({ week }, ctx) => report(db, Date.now(), week, readsReply(ctx)),
  usage: () => {
    refreshPlanQuotas()
    return usage(db)
  },
  executions: (q, ctx) => {
    if (!EXECUTION_DAYS.includes(q.days) && !(Number.isInteger(q.days) && q.days >= 1 && q.days <= EXECUTION_MAX_DAYS)) throw new UserError(L('core.index.thatPeriodIsntAvailable'))
    return executions(db, readsReply(ctx), q)
  },
  traces: () => tracesView(),
  setTraces: async ({ on, endpoint, text, headers }, ctx) => {
    if (envTraces) throw new UserError(L('core.index.serversEnvironmentAlready'))
    mayTraceTo(endpoint, on)
    const was = storedTraces()
    const next: StoredTraces = { on, endpoint: endpoint.trim(), text: !!text }
    // Text already going doesn't follow the traces to a new address, or to new credentials (another account
    // at the same backend): an admin turns it on again for those.
    if (was.text && (next.endpoint !== was.endpoint || headers !== undefined)) next.text = false
    // Whoever turned the text on: it goes only for what they may read.
    if (next.text) next.textBy = was.text && was.textBy ? was.textBy : ctx.person.id
    if (headers !== undefined) await secrets.set(TRACES_HEADERS, headers?.trim() || undefined)
    db.setMeta(TRACES_META, JSON.stringify(next))
    tracesCache = next
    if (next.on !== was.on || next.endpoint !== was.endpoint || next.text !== was.text || headers !== undefined)
      record(ctx, 'traces.changed', undefined, { on: next.on, endpoint: pageOrigin(next.endpoint) ?? '', text: next.text, ...(headers === undefined ? {} : { headers: headers?.trim() ? 'changed' : 'removed' }) })
    await applyTraces()
    await warmTraceText()
    return tracesView()
  },
  testTraces: async ({ endpoint, headers }) => {
    mayTraceTo(endpoint, true)
    // The saved key goes only to the address it was saved for: another one gets the form's headers, or none.
    const saved = endpoint.trim() === storedTraces().endpoint ? await savedHeaders() : ''
    return testTelemetry({ url: tracesUrl(endpoint), protocol: 'http/json', headers: parseHeaders(headers ?? saved) }, tracesAbout)
  },
  executionSteps: ({ messageId }, ctx) => {
    reachMessage(ctx, messageId)
    const steps = executionSteps(db, messageId)
    if (!steps) throw new UserError(L('core.index.thatReplyIsntAvailable'))
    return steps
  },
  unpairTelegram: () => void (telegram && bg(telegram.unpair(), 'unpairTelegram')),

  nodeInfo: async () => nodeInfo(),
  setNode: async ({ apps }) => {
    db.setSettings({ node: { ...(settings().node ?? {}), apps } })
    return nodeInfo()
  },
  // A folder lent to the servers' agents: inside home, not Library, a dot folder or Tucano's data (checkFolder).
  addNodeFolder: async ({ path }) => lendNodeFolder(path),
  removeNodeFolder: async ({ path }) => takeNodeFolder(path),
  nodeLog: async ({ limit }) => nodeLog.read(limit ?? 100),
  setBrowserProxy: async ({ address, when }) => {
    const prev = settings().browserProxy
    let seen: { ip?: string; country?: string } = {}
    if (address === null) {
      await secrets.set(PROXY_SECRET, undefined)
      browserProxy = undefined
      db.setSettings({ browserProxy: undefined })
    } else {
      const next = address === undefined ? browserProxy : parseProxy(address)
      if (!next) throw new UserError(L('core.index.proxyNotAnAddress'))
      if (address !== undefined) {
        seen = await tryProxy(next).catch((e: unknown) => {
          throw new UserError(L(e instanceof ProxyRefused && e.why === 'auth' ? 'core.index.proxyRefusedTheSignIn' : 'core.index.proxyDidntAnswer', { name: proxyLabel(next) }))
        })
        await secrets.set(PROXY_SECRET, address.trim())
        browserProxy = next
      }
      db.setSettings({ browserProxy: { when: when === 'always' || when === 'blocked' ? when : (prev?.when ?? 'blocked'), label: proxyLabel(next) } })
    }
    emit({ type: 'settings', settings: settings() })
    return seen
  },
  // Checked with TypeSafe before it's saved; null removes it. Jev's own row, for the pages that
  // still ask for it; Settings › Classifiers uses setClassifierKey, which takes the id.
  setJevKey: async ({ key }) => {
    const k = key?.trim()
    if (k) await checkJevKey(k)
    await secrets.set(classifierSecret(JEV_CLASSIFIER.id), k || undefined)
    await secrets.set(JEV_SECRET, undefined) // the old name is retired the first time the key is saved here
    if (!k) stopRoutingOn(JEV_CLASSIFIER.id)
    emit({ type: 'settings', settings: settings() })
  },

  // An address in OpenAI's format and its key, tried before anything is saved: the models it lists, or
  // why it can't be used. With no key given, the one saved goes (trying it again after a change of URL).
  probeEndpoint: async ({ baseUrl, key }) => {
    const base = cleanEndpoint(baseUrl)
    try {
      const models = await listModels('endpoint', base, key?.trim() || (await secrets.get(ENDPOINT_SECRET)))
      if (!models.length) return { models: [], error: L('core.index.endpointAnsweredButListed') }
      return { models }
    } catch (e) {
      return { models: [], error: e instanceof Error ? e.message : String(e) }
    }
  },
  // Saved as the person left it: the address, the models the agents may use and the key (undefined
  // keeps the saved one, null removes it). An empty address takes the endpoint away.
  setEndpoint: async ({ baseUrl, models, key }) => {
    const base = baseUrl.trim() ? cleanEndpoint(baseUrl) : ''
    if (key !== undefined) await secrets.set(ENDPOINT_SECRET, key?.trim() || undefined)
    if (!base) {
      db.deleteSetting('endpoint')
      await secrets.set(ENDPOINT_SECRET, undefined)
    } else {
      const picked = [...new Set(models.map((m) => m.trim()).filter(Boolean))].slice(0, 200)
      db.setSettings({ endpoint: { baseUrl: base, models: picked } })
      // Someone who chose which harnesses to use has picked this one too, by setting it up.
      const chosen = db.getSettings(DEFAULTS).harnesses
      if (chosen && !chosen.includes('endpoint')) db.setSettings({ harnesses: [...chosen, 'endpoint'] })
    }
    emit({ type: 'settings', settings: settings() })
  },

  // A classifier's key, checked with its own provider before it's saved; null removes it. Each
  // classifier keeps its own key, so two accounts of one provider never share one.
  setClassifierKey: async ({ id, key }) => {
    const c = classifierList(classifierSettings()).find((x) => x.id === id)
    if (!c) throw new Error(L('core.index.thatClassifierNoLongerExists'))
    const k = key?.trim()
    if (k) await checkClassifierKey(c, k)
    await secrets.set(classifierSecret(c.id), k || undefined)
    if (c.id === JEV_CLASSIFIER.id) await secrets.set(JEV_SECRET, undefined) // one home for the key
    if (!k && !keyOptional(c)) stopRoutingOn(c.id) // a gateway that takes no key keeps working without one
    emit({ type: 'settings', settings: settings() })
  },

  // The models a harness offers, besides the app's list for a plan: what OpenCode
  // and Pi list, or what the gateway in Claude Code's or Codex's config lists.
  engineModels: async ({ engine }) => {
    if (!engineCheck.known) await enginesReady
    return listedModels(engine)
  },

  // A real question through the chosen engine and model: what fails here would fail every reply.
  testEngine: async ({ model }) => {
    await enginesReady
    const m = modelInfo(model)
    if (!m?.id) return { ok: false, message: L('core.index.pickAModelToTest') }
    const st = settings().engines[m.engine]
    if (!st.installed) return { ok: false, message: L('core.index.labelIsntInstalled', { label: ENGINES[m.engine].label }) }
    const cwd = join(dataDir, 'teste')
    mkdirSync(cwd, { recursive: true })
    const started = Date.now()
    let text = ''
    let error: string | undefined
    for await (const ev of engineImpls[m.engine].run({ model: m.id, effort: 'low', system: L('core.index.replyOnlyWithTheWordReady'), prompt: L('core.index.connectionTest'), cwd, signal: AbortSignal.timeout(90_000) })) {
      if (ev.type === 'text') text += ev.delta
      else if (ev.type === 'done') text = ev.text || text
      else if (ev.type === 'error') error = ev.message
    }
    if (error || !text.trim()) return { ok: false, message: error ?? L('core.index.modelDidntAnswer') }
    const secs = ((Date.now() - started) / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    return { ok: true, seconds: (Date.now() - started) / 1000, message: L('core.index.idAnsweredInSecsSText', { id: m.id, secs, text: text.trim().slice(0, 60) }) }
  },

  voiceStatus: () => dictation(),
  transcribe: async ({ id, audio }) => {
    const voice = settings().voice
    return { text: await transcriber.transcribe(id, audio, await dictation(), voice?.detect ? undefined : settings().language) }
  },
  voiceDownload: ({ model }) => {
    if (!Object.hasOwn(VOICE_MODELS, model)) throw new Error(L('core.index.thatVoiceModelDoesntExist'))
    bg(modelDownload.start(model), 'voiceDownload')
  },
  voiceCancelDownload: () => modelDownload.cancel(),
  voiceRemoveModel: ({ model }) => {
    modelDownload.remove(model)
    if (voicePlaces.own !== voicePlaces.models) rmSync(join(voicePlaces.own, VOICE_MODELS[model].file), { force: true }) // and an older copy of this workspace's
  },
  cancelTranscribe: ({ id }) => transcriber.cancel(id),

  updateSettings: ({ patch: { jevKey: _computed, classifierKeys: _computedKeys, telegram: _phone, accounts: _own, endpoint: _endpoint, telemetryOn: _usageOn, telemetryLock: _usageLock, ...all } }, ctx) => {
    // Only the settings there are, each of its kind and size: what's kept goes to everyone, every snapshot.
    const bad = settingsPatchError(all)
    if (bad) throw new Error(bad)
    must(ctx.person, { kind: 'settings', keys: Object.keys(all) })
    // The settings' name is the owner's own: only they change it, and never to someone else's.
    // Kept as typed (spaces too: the field saves at each key), less what can't be seen; the person's
    // name is the same, cleaned, under the same rules as setMyName.
    if (all.workspaceName !== undefined) {
      if (ctx.person.role !== 'owner') throw new Error(L('core.index.onlyTheOwnerChangesTheir'))
      if (typeof all.workspaceName !== 'string') throw new Error('Invalid workspaceName')
      all.workspaceName = stripInvisible(all.workspaceName)
      const clean = cleanName(all.workspaceName)
      if (clean.length > MAX_NAME) throw new Error(nameLongError())
      if (clean && people.nameTaken(clean, ctx.person.id)) throw new Error(nameTakenError())
    }
    // Whether this Tucano sends usage data is the owner's to say.
    if ((all.telemetry !== undefined || all.telemetryInvited !== undefined) && ctx.person.role !== 'owner') throw new Error(ownerError())
    // The workspace's picture, as a desktop's: an inline image or a safe https address, never one into this network.
    if (typeof all.workspacePicture === 'string') validateWorkspacePicture(all.workspacePicture)
    if (all.theme !== undefined && !isTheme(all.theme)) throw new Error('Invalid theme')
    if (typeof all.timeZone === 'string' && !isZone(all.timeZone)) throw new Error('Invalid timeZone')
    if (all.language !== undefined && !isLang(all.language)) throw new Error('Invalid language')
    if (all.skin !== undefined) usageSkin(ctx.person, all.skin)
    // Someone else's display preferences are theirs: kept on them, the rest is the Tucano's.
    const patch = people.takePrefs(ctx.person, all)
    if (Object.keys(patch).length === 0) return void emit({ type: 'settings', settings: settings() })
    const why = voiceRefusal(patch.voice)
    if (why) throw new Error(why)
    if (patch.actionRules) patch.actionRules = cleanRules(patch.actionRules)
    const now = settings()
    if (patch.autonomy && freesGuard(now, { outsideGuard: now.outsideGuard, ...patch })) (patch as { outsideGuard?: boolean | null }).outsideGuard = null // unsaid again: the level says
    if (patch.defaultModel !== undefined && !modelInfo(patch.defaultModel)?.id) throw new Error(L('core.index.chooseAValidModel'))
    const removedClassifiers = settleClassifiers(patch)
    db.setSettings(patch)
    if (patch.defaultModel !== undefined || patch.defaultLimit !== undefined) {
      const moved = followersOf(db.agents().filter((a) => !a.deleted), settings())
      db.tx(() => moved.forEach((a) => db.saveAgent(a)))
      for (const a of moved) emit({ type: 'agent', agent: db.agent(a.id)! })
    }
    for (const c of removedClassifiers) {
      db.setSecret(classifierSecret(c.id), undefined)
      if (c.id === JEV_CLASSIFIER.id) db.setSecret(JEV_SECRET, undefined)
    }
    // The settings' name is the owner's: what the agents call them.
    if (patch.workspaceName && cleanName(patch.workspaceName)) {
      db.renamePerson(db.ownerId(), cleanName(patch.workspaceName))
      emitPeople()
    }
    if (!serverMode && patch.theme !== undefined) toMain({ type: 'theme', theme: patch.theme })
    if (patch.paused !== undefined) runner.setPaused(patch.paused)
    if (patch.openAtLogin !== undefined) toMain({ type: 'login_item', open: patch.openAtLogin })
    if (!serverMode && defaultWorkspace && patch.menuBarOnly !== undefined) toMain({ type: 'dock', hide: !!patch.menuBarOnly })
    if (!serverMode && defaultWorkspace && patch.holidayDecor !== undefined) toMain({ type: 'holiday', on: patch.holidayDecor !== false })
    if (patch.onboarding?.done) bg(enginesReady.then(() => ensureTuca()), 'ensureTuca') // skipping the introduction still gets the Tuca
    if (patch.language) toMain({ type: 'lang', lang: patch.language })
    // Turned off (one last event says so), on (what the introduction kept goes), or the introduction ended without a yes.
    if (patch.telemetry !== undefined || patch.onboarding !== undefined) usageData.settle()
    if (patch.telemetry) usageComputer()
    emit({ type: 'settings', settings: settings() })
  },

  // Validation errors come back to the form; connecting continues in the background.
  // Alone, every connector is the team's; with people, mail, calendar and documents are each person's (the catalog says which).
  addConnector: async ({ input }, ctx) => {
    const id = await usageConnector(entryOf(input)?.id, ctx, connectors.add(input, !serverMode, defaultScope(input, db.teamMode()))) // a server hands the sign-in page over with Authorize instead
    record(ctx, 'connector.created', id, { name: input.name })
    return id
  },
  // Whose a connector's account is: the team's, or each person's. Nothing saved is deleted either way.
  setConnectorScope: async ({ id, scope }, ctx) => {
    const c = connectors.get(id)
    await connectors.setScope(id, scope)
    if (c && c.scope !== scope) record(ctx, 'connector.scope', id, { name: c.name, scope })
  },
  // One's own account on a connector that is each person's: anyone's to connect and to take off, and no one else's.
  // `approval`: the card of request_account it was clicked on, which has to be the caller's own, still waiting, for
  // this connector. Named or not, every request of theirs waiting on that account is settled when it connects
  // (runner.accountConnected, told by the connector manager); the call here covers one that was connected already.
  connectMyAccount: async ({ id, approval }, ctx) => {
    connectRequest(ctx, id, approval)
    const url = await connectors.connectAccount(id, ctx.person.id)
    if (approval) await runner.accountConnected(id, ctx.person.id)
    return serverMode && url ? { url } : {}
  },
  setMyConnectorToken: async ({ id, token, approval }, ctx) => {
    connectRequest(ctx, id, approval)
    await connectors.setToken(id, token, ctx.person.id)
    if (approval) await runner.accountConnected(id, ctx.person.id)
  },
  disconnectMyAccount: ({ id }, ctx) => connectors.disconnectAccount(id, ctx.person.id),
  githubSignInStart: (_, ctx) => connectors.githubSignInStart(ctx.person.id),
  githubSignInCheck: ({ attempt }, ctx) => connectors.githubSignInCheck(attempt, ctx.person.id),
  addGitHubConnector: async ({ attempt }, ctx) => {
    const entry = CATALOG.find((e) => e.id === 'github')!
    const made = await usageConnector('github', ctx, connectors.addGitHub(attempt, ctx.person.id, defaultScope({ kind: 'remote', url: entry.url }, db.teamMode())))
    record(ctx, 'connector.created', made.id, { name: entry.name })
    return made
  },
  setConnectorGitHub: ({ id, attempt }, ctx) => connectors.setGitHub(id, attempt, ctx.person.id),
  setMyConnectorGitHub: async ({ id, attempt, approval }, ctx) => {
    connectRequest(ctx, id, approval)
    const done = await connectors.setGitHub(id, attempt, ctx.person.id, ctx.person.id)
    if (approval) await runner.accountConnected(id, ctx.person.id)
    return done
  },

  updateConnector: async ({ id, patch }, ctx) => {
    await connectors.update(id, patch)
    record(ctx, 'connector.updated', id, { name: connectors.get(id)?.name })
  },
  removeConnector: ({ id }, ctx) => (record(ctx, 'connector.removed', id, { name: connectors.list().find((c) => c.id === id)?.name }), bg(connectors.remove(id), 'removeConnector')),
  reconnectConnector: ({ id }) => {
    if (!connectors.list().some((c) => c.id === id)) throw new Error(L('core.index.thatConnectorNoLongerExists'))
    bg(connectors.connect(id), 'reconnectConnector')
  },
  setConnectorToken: ({ id, token }) => connectors.setToken(id, token),
  setConnectorIcon: ({ id, icon }) => connectors.setIcon(id, icon),
  setConnectorTimeout: ({ id, timeoutSeconds }) => connectors.setTimeout(id, timeoutSeconds),
  // The store for a screen without the catalog's file (the iPhone app): its entries as data, in the
  // person's language; a connector added by its entry and the values asked, filled in here.
  connectorCatalog: () => ({ categories: CATEGORIES(), entries: catalogView(), added: connectors.list().map((c) => entryOf(c)?.id).filter((id): id is string => !!id) }),
  addCatalogConnector: async ({ id, values }, ctx) => {
    const entry = CATALOG.find((c) => c.id === id)
    if (!entry) throw new Error(L('core.index.thatConnectorIsNoLongerIn'))
    const input = catalogInput(entry, Object.fromEntries(Object.entries(values ?? {}).filter((v): v is [string, string] => typeof v[1] === 'string')))
    const added = await usageConnector(entry.id, ctx, connectors.add(input, !serverMode, db.teamMode() && entry.scope === 'person' ? 'person' : 'team'))
    record(ctx, 'connector.created', added, { name: input.name })
    return added
  },
  ownAppGuide: async ({ provider }) => {
    const app = await connectors.ownApp(provider)
    return { guide: ownAppGuide(provider, app.redirectUrl), ...(app.clientId ? { clientId: app.clientId } : {}) }
  },
  ownApp: ({ provider }) => connectors.ownApp(provider),
  setOwnApp: ({ provider, clientId, clientSecret }) => connectors.setOwnApp(provider, { clientId, clientSecret }),
  authorizeConnector: async ({ id }) => {
    const url = await connectors.authorize(id)
    return serverMode && url ? { url } : {}
  },
  // A person finishes their own account's sign-in, and no one another's; the team's is the admins' to finish.
  finishConnectorAuth: ({ url }, ctx) => connectors.finishOAuthFromUrl(url, { person: ctx.person.id, admin: isAdmin(ctx.person) }),
  // Leve's "Ligar o Google": once Composio is signed in, each Google app's own sign-in, asked for all at once.
  linkApps: async ({ id, apps }, ctx) => {
    const c = connectors.list().find((x) => x.id === id)
    if (!c || !isComposio(c.url)) throw new Error(L('core.index.thatServiceDoesntLinkApps'))
    const wanted = [...new Set(apps.map((a) => a.toLowerCase()).filter((a) => /^[a-z0-9]+$/.test(a)))].slice(0, 8)
    // On one that is each person's, the apps linked are the caller's own.
    const r = await connectors.call(id, MANAGE_CONNECTIONS, { toolkits: wanted.map((name) => ({ name })) }, { timeoutMs: 60_000, ...(c.scope === 'person' ? { person: ctx.person.id } : {}) })
    const text = (r.content ?? []).map((x) => (x.type === 'text' ? x.text : '')).join('\n')
    if (r.isError) throw new Error(text.slice(0, 300) || L('core.index.composioDidntAnswer'))
    return appLinks(text, wanted)
  },
  harnessMcps: async () => (await foundMcps()).map(publicMcp),
  importHarnessMcp: async ({ key }, ctx) => {
    const m = (await foundMcps()).find((x) => x.key === key)
    if (!m) throw new Error(L('core.index.thatServerIsNoLongerInThe'))
    if (m.added) throw new Error(L('core.index.nameIsAlreadyAConnector', { name: m.name }))
    const id = await usageConnector(entryOf(m.input)?.id, ctx, connectors.add(m.input, false, defaultScope(m.input, db.teamMode())))
    record(ctx, 'connector.created', id, { name: m.name })
    return id
  },
  updateTool: ({ connectorId, name, patch }, ctx) => (record(ctx, 'connector.updated', connectorId, { tool: name, ...patch }), connectors.updateTool(connectorId, name, patch)),
  updateTools: ({ connectorId, names, patch }, ctx) => (record(ctx, 'connector.updated', connectorId, { tools: names.length, ...patch }), connectors.updateTools(connectorId, names, patch)),
  // A lent computer, for exactly the agents its person (or an admin) picks: people.ts says who may.
  shareComputer: ({ connectorId, agentIds }, ctx) => {
    for (const agent of shareComputerFor(db, ctx.person, connectorId, agentIds)) emit({ type: 'agent', agent })
    record(ctx, 'computer.shared', connectorId, { agents: agentIds.length })
  },
  // The agent's person, admins, and whoever covers for that person now.
  decideApproval: ({ id, decision, reason, always, askEach }, ctx) => {
    const a = db.approval(id)
    if (!a) return
    if (!people.canSeeApproval(ctx.person, a)) throw new Error(L('core.index.thatRequestNoLongerExists'))
    // Whoever looks after the agent (with the admins and whoever covers for them); or, for a kind of action the
    // agent leaves to whoever asked, the person who asked. "Always allow" stays with the first.
    const keeps = can(ctx.person, { kind: 'approval', agentOwner: agentOwner(db, a.agentId) })
    if (!people.canDecide(ctx.person, a)) {
      must(ctx.person, { kind: 'approval', agentOwner: agentOwner(db, a.agentId) })
      throw new UserError(L('core.index.thatRunsOnSomeoneElsesComputer'))
    }
    if (a.connectorId === COFRE && decision === 'approved') throw new UserError(L('core.index.pasteTheKeyInTheCardOrGive'))
    // Asked to connect their account: saying yes connects nothing. The card connects it, and that settles the request.
    if (a.tool === CONNECT_ACCOUNT && decision === 'approved') throw new UserError(L('core.index.connectYourAccountInTheCard'))
    // Nor does a service: its card connects it, then says yes.
    const service = serviceAsked(a)
    if (service && decision === 'approved' && !runner.serviceReady(service)) throw new UserError(L('core.index.connectTheServiceInTheCard', { name: a.connectorName }))
    bg(runner.decide(id, decision, reason?.trim() || undefined, always && keeps, ctx.person.id, askEach === true), 'decideApproval')
    usageAction(ctx.person.id, 'approval', a.conversationId ? placeOf(a.conversationId) : 'other')
  },

  // A mini-app's call (src/core/mini-apps.ts): for someone who sees the app; one that writes only once
  // they confirmed it in the window, and never while they look at an app as someone it isn't theirs to decide for.
  miniAppCall: ({ appId, name, args, confirmed }, ctx) =>
    callMiniApp({ db, emit, settings, connectors, sees: (p, a) => people.miniAppVisible(p, a), decides: (p, a) => people.canDecide(p, a) }, ctx.person, String(appId), String(name), args && typeof args === 'object' ? args : {}, confirmed === true),
  // What a mini-app keeps of its own: for whoever sees it, no confirmation (it goes nowhere else).
  miniAppData: async ({ appId, op }, ctx) => {
    const read = readMiniAppDataOp(op)
    if (!read) throw new UserError(L('core.miniApps.badDataOp'))
    return dataMiniApp({ db, emit, sees: (p, a) => people.miniAppVisible(p, a) }, ctx.person, String(appId), read)
  },
  pinMiniApp: ({ id, pinned }, ctx) => {
    const app = db.miniApp(String(id))
    if (!app || !people.miniAppVisible(ctx.person, app)) throw new UserError(L('core.miniApps.appNotFound'))
    db.pinMiniApp(ctx.person.id, app.id, pinned === true)
    emit({ type: 'mini_app', app: { ...app, pinned: pinned === true }, for: ctx.person.id })
  },

  // "About me" ('me', from screens of before people) is the person's own scope; no one writes in another's.
  addMemory: ({ scope, text }, ctx) => {
    const of = scope === 'me' ? ctx.person.id : scopePerson(scope)
    if (of && of !== ctx.person.id) throw new Error(L('core.index.onlyAPersonKeepsMemories'))
    const final = of ? personScope(of) : scope
    must(ctx.person, { kind: 'memory', scope: final })
    memory.add(final, text)
  },
  editMemory: ({ id, text }, ctx) => (ownMemory(ctx, id), memory.edit(id, text)),
  confirmMemory: ({ id }, ctx) => (ownMemory(ctx, id), memory.confirm(id)),
  decideMemory: ({ id, accept }, ctx) => (ownMemory(ctx, id), memory.decide(id, accept)),
  forgetMemory: ({ id, reason }, ctx) => (ownMemory(ctx, id), memory.forget(id, reason?.trim() || undefined)),
  purgeMemory: ({ id }, ctx) => (ownMemory(ctx, id), memory.purge(id)),
  // The agents read it as the conversation so far: a channel's is its managers' to write.
  editSummary: ({ conversationId, text }, ctx) => {
    manage(ctx, conversationId)
    memory.editSummary(conversationId, text)
    if (db.conversationOwner(conversationId)?.kind === 'channel') record(ctx, 'channel.summary_edited', conversationId)
  },
  summarizeNow: ({ conversationId }, ctx) => (manage(ctx, conversationId), bg(memory.consolidate(conversationId, true), 'summarizeNow')),
  // A thread's summary goes by its conversation's rule: a channel's, its managers'.
  editThreadSummary: ({ rootId, text }, ctx) => (manage(ctx, db.messageConversation(rootId) ?? ''), reachMessage(ctx, rootId), memory.editThreadSummary(rootId, text)),
  summarizeThreadNow: ({ rootId }, ctx) => (manage(ctx, db.messageConversation(rootId) ?? ''), reachMessage(ctx, rootId), bg(memory.consolidateThread(rootId, 'now'), 'summarizeThreadNow')),

  computerAction: ({ agentId, action }, ctx) => {
    admitComputer(ctx.person, action)
    assertAgentVisible(db, ctx.person, agentId)
    const agent = db.agent(agentId)
    if (!agent) return
    if (action === 'open_folder') {
      mkdirSync(computers.folder(agentId), { recursive: true })
      return toMain({ type: 'open_path', path: computers.folder(agentId) })
    }
    const run = { start: () => computers.ensure(agentId), restart: () => computers.restart(agentId), erase: () => computers.erase(agentId), refresh: () => computers.refresh(agent) }[action]
    void run().catch((e: unknown) => console.error('[computer]', e))
  },
  stopService: ({ agentId, name }) => {
    if (!db.agent(agentId)) throw new Error(L('core.index.thatAgentNoLongerExists'))
    bg(computers.stopService(agentId, name), 'stopService')
  },
  // Driving a taken-over browser from the panel (Tucano as a server: no window to open).
  browserInput: async ({ agentId, input, whose }, ctx) => {
    if (!serverMode || !chrome) throw new Error(L('core.index.onlyOnTucanoAsAServer'))
    const profile = mayBrowser(ctx, agentId, whose, 'input')
    await chrome.run(browser.lane(agentId, profile), 'input', input)
  },

  // The logins the person saves for an agent's browser (browser-logins.ts): the page lists sites and
  // usernames, never a password, and nothing here goes to a log.
  // ---------- the Cofre (src/core/vault.ts) ----------
  // Values never come back: a key reads as its name, its agents and its last characters. A person's own
  // keys stay out of the activity log, which the admins read.
  vaultKeys: (_, ctx) => vault.list(ctx.person),
  vaultUses: (_, ctx) => {
    const own = new Set([...vault.list(ctx.person), ...vault.logins(ctx.person)].filter((k) => k.owner === ctx.person.id).map((k) => k.id))
    const personal = new Set([...db.vaultKeys(), ...db.vaultLogins()].filter((k) => k.owner).map((k) => k.id))
    return db.vaultUses().filter((u) => {
      if (!(own.has(u.keyId) || (isAdmin(ctx.person) && !personal.has(u.keyId)))) return false
      if (people.agentHidden(ctx.person, u.agentId)) return false
      if (u.conversationId) {
        if (!people.canSeeConversation(ctx.person, db.conversationOwner(u.conversationId))) return false
        if (!people.visibleAt(ctx.person, { conversationId: u.conversationId, at: u.at })) return false
      }
      return true
    })
  },
  saveVaultKey: async ({ key }, ctx) => {
    const saved = await vault.save(asker(ctx), key)
    if (!saved.owner) record(ctx, key.id ? 'vault_key.updated' : 'vault_key.created', saved.id, { name: saved.name })
    return saved
  },
  removeVaultKey: async ({ id }, ctx) => {
    const gone = await vault.remove(asker(ctx), id)
    if (gone && !gone.owner) record(ctx, 'vault_key.removed', id, { name: gone.name })
  },
  setVaultKeyAgent: ({ id, agentId, on }, ctx) => {
    const k = vault.setAgent(asker(ctx), id, agentId, on)
    if (!k.owner) record(ctx, 'vault_key.updated', id, { name: k.name })
    return k
  },
  // An .env pasted on the page, read there (parseEnv): the lines to save, and the names to put over keys already saved.
  importVaultKeys: async ({ lines, mine, replace }, ctx) => {
    const who = asker(ctx)
    const have = vault.list(ctx.person)
    let saved = 0
    for (const l of lines) {
      const owner = who.team && (mine || !who.admin) ? who.id : undefined
      const same = have.find((k) => k.name === l.name && k.owner === owner)
      if (same && !replace.includes(l.name)) continue
      await vault.save(who, same ? { id: same.id, name: same.name, value: l.value, agents: same.agents, approve: same.approve, ...(same.note ? { note: same.note } : {}) } : { name: l.name, value: l.value, mine: !!mine, agents: [], approve: false })
      saved++
    }
    if (saved && !(who.team && (mine || !who.admin))) record(ctx, 'vault_key.imported', undefined, { count: saved })
    return { saved }
  },
  // The Cofre's site logins: as its keys, the team's (an admin's) and each person's own.
  vaultLogins: (_, ctx) => vault.logins(ctx.person),
  saveVaultLogin: async ({ login }, ctx) => {
    const saved = await vault.saveLogin(asker(ctx), login)
    if (!saved.owner) record(ctx, login.id ? 'vault_login.updated' : 'vault_login.created', saved.id, { name: saved.origin })
    return saved
  },
  removeVaultLogin: async ({ id }, ctx) => {
    const gone = await vault.removeLogin(asker(ctx), id)
    if (gone && !gone.owner) record(ctx, 'vault_login.removed', id, { name: gone.origin })
  },
  setVaultLoginAgent: ({ id, agentId, on }, ctx) => {
    const l = vault.setLoginAgent(asker(ctx), id, agentId, on)
    if (!l.owner) record(ctx, 'vault_login.updated', id, { name: l.origin })
    return l
  },
  // The card of request_key: anyone in the conversation pastes the key or the login (it goes to their own,
  // or the team's when an admin says so), or gives one already in the Cofre (the team's: an admin). Then
  // the agent goes on, as after any approval.
  answerKeyRequest: async ({ answer }, ctx) => {
    const a = db.approval(answer.id)
    if (!a || a.connectorId !== COFRE || a.state !== 'pending' || !people.canSeeApproval(ctx.person, a)) throw new UserError(L('core.index.thatRequestNoLongerExists'))
    const done = await vault.answer(asker(ctx), a.agentId, a.args, answer)
    if (!done.item.owner) record(ctx, `vault_${done.kind}.${done.created ? 'created' : 'updated'}`, done.item.id, { name: 'name' in done.item ? done.item.name : done.item.origin })
    await runner.decide(a.id, 'approved', undefined, false, ctx.person.id)
  },

  // The page never names a profile: it says mine or the team's, and the profile is made here from who is asking.
  browserAction: ({ agentId, action, whose }, ctx) => {
    const profile = mayBrowser(ctx, agentId, whose, action)
    const agent = db.agent(agentId)
    if (agent) void browser.action(agent, action, { profile }).catch((e: unknown) => console.error('[navegador]', e))
  },
  browserSessions: (_, ctx) => browserSessionsFor(ctx.person),
  // Signing out: one site of one agent's profile, an agent's whole profile, or every profile. Mine unless
  // `team` says the team's, which is the admins' (alone there is only one, and it is both).
  browserSignOut: async ({ agentId, site, team }, ctx) => {
    const shared = db.teamMode() && team === true
    if (shared || !db.teamMode()) must(ctx.person, { kind: 'admin' })
    const profile = db.teamMode() && !shared ? ctx.person.id : undefined
    // Left out, or null: what is optional may come either way (rpc-shapes.ts).
    if (agentId == null) {
      if (site != null) throw new Error(L('core.index.sayWhichAgentsBrowserThat'))
      // Every profile of mine (or every one of the team's): the agents that are gone were cleared when they went.
      return browser.clearAll(db.agents().filter((a) => !a.deleted).map((a) => a.id), { profile })
    }
    assertAgentVisible(db, ctx.person, agentId)
    const agent = db.agent(agentId)
    if (!agent || agent.deleted) throw new Error(L('core.index.thatAgentNoLongerExists'))
    if (site == null) return browser.action(agent, 'clear', { profile })
    const clean = site.trim().toLowerCase().replace(/^www\./, '')
    if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(clean)) throw new Error(L('core.index.thatSiteIsntAValidAddress'))
    await browser.forget(agentId, clean, { profile })
  },

  // Lending or returning a folder remakes the computer with the new mounts (what it installed stays).
  lendFolder: ({ agentId, path }) => {
    const agent = db.agent(agentId)
    if (!agent) return
    const why = checkFolder(path, { dataDir })
    if (why) throw new Error(why)
    // Kept as where it really is, as addNodeFolder does: the computer checks it is still there when it starts.
    const real = realpathSync(path)
    const folders = agent.folders ?? []
    if (folders.some((f) => f.path === real || f.path === path)) return
    setFolders(agent, [...folders, { name: folderName(real, folders.map((f) => f.name)), path: real, readOnly: false }])
  },
  folderAction: ({ agentId, name, action }) => {
    const agent = db.agent(agentId)
    if (!agent) return
    const folders = agent.folders ?? []
    setFolders(agent, action === 'return' ? folders.filter((f) => f.name !== name) : folders.map((f) => (f.name === name ? { ...f, readOnly: action === 'read_only' } : f)))
  },
  openExternal: ({ url }) => toMain({ type: 'open', url }),

  // A person's own routine is anyone's to make for themselves; a channel's, the admins'. A connector
  // check (a trigger reading a connector) is the admins' too: connectors are.
  saveRoutine: ({ routine }, ctx) => {
    const prev = people.routineSave(ctx.person, routine)
    const saved = routines.save(routine, ctx.person.id)
    record(ctx, prev ? 'routine.updated' : 'routine.created', saved.id, routineDetail(db, saved))
    return saved
  },
  removeRoutine: ({ id }, ctx) => {
    const r = db.routine(id)
    reach(ctx, r?.conversationId)
    mayRoutine(ctx, r)
    record(ctx, 'routine.removed', id, routineDetail(db, r))
    routines.remove(id)
  },
  // "Receber de fora" (hooks-outside.ts): whoever may change the routine turns it on and off, changes
  // its address and sets the secret its calls must carry; whoever sees it sees its last calls.
  routineOutside: ({ id, on, service }, ctx) => outsideHooks.turn(changeable(ctx, id, on ? 'routine.outside_on' : 'routine.outside_off').id, on, service),
  routineNewAddress: ({ id }, ctx) => outsideHooks.change(changeable(ctx, id, 'routine.outside_address').id),
  routineHookSecret: ({ id, check, secret }, ctx) => outsideHooks.setSecret(changeable(ctx, id, 'routine.outside_secret').id, check, secret),
  routineCalls: ({ id }, ctx) => {
    const r = db.routine(id)
    if (!r) throw new Error(L('core.index.thatRoutineNoLongerExists'))
    assertAgentVisible(db, ctx.person, r.agentId)
    reach(ctx, r.conversationId)
    return outsideHooks.calls(id)
  },
  // "Me avise": told of a channel routine's runs (one's own routine always tells its person).
  sendFeedback: ({ kind, message, image, lang: l }) => feedback.send({ kind, message, ...(image ? { image } : {}), lang: l ?? lang() }),
  trackUsage: ({ events }, ctx) => {
    for (const e of events.slice(0, 100)) {
      const { name, props, ago } = (e ?? {}) as { name?: unknown; props?: Record<string, unknown>; ago?: unknown }
      if (!CLIENT_EVENTS.includes(name as never)) continue
      if (name === 'display_daily' && !usageData.firstToday(`display:${ctx.person.id}`)) continue
      usageData.track(name as (typeof CLIENT_EVENTS)[number], name === 'display_daily' ? { ...props, client: cameBy.get(ctx.person.id) } : (props ?? {}), ctx.person.id, typeof ago === 'number' ? ago : 0)
    }
  },
  panel: ({ lang: l }) => (settings().surveys === false ? Promise.resolve(null) : panels.due(l ?? lang())),
  panelWent: ({ id, what }) => panels.went(id, what),
  answerPanel: ({ id, step, value, lang: l }) => panels.answer({ id, step, value, lang: l ?? lang() }),
  // Off in the settings: no survey, and nothing asked of tucano.sh.
  survey: ({ lang: l }) => (settings().surveys === false ? Promise.resolve(null) : feedback.survey({ lang: l ?? lang() })),
  answerSurvey: ({ survey, choice, comment, dismiss, lang: l }) => feedback.answer({ survey, ...(choice ? { choice } : {}), ...(comment ? { comment } : {}), ...(dismiss ? { dismiss } : {}), lang: l ?? lang() }),
  watchRoutine: ({ id, on }, ctx) => {
    people.watch(ctx.person, id)
    db.watchRoutine(id, ctx.person.id, on)
    emit({ type: 'routine', routine: db.routine(id)! })
  },
  wiki: (_, ctx) => {
    const w = wikiFor(ctx)
    const owner = ctx.person.role === 'owner' && heritageAt() > 0
    return {
      dir: ctx.person.role === 'owner' ? wiki.dir : '', // a path on the owner's machine
      pages: w.list(),
      kinds: w.kinds(),
      log: w.log(),
      pending: [...wiki.changes('pending'), ...wiki.changes('conflict')].filter((c) => c.by !== 'review' && seesChange(ctx, c)).length,
      findings: wiki.findings().filter((f) => !f.pages.some((t) => heldFrom(ctx, t))).length,
      server: serverMode,
      graph: w.graph(),
      recent: w.recent(12, seesSource(ctx), historySince(ctx)),
      sources: wikiSourcesFor(ctx, 100_000).length,
      // The owner's, after the heritage: the pages still held for them, and the notice until they've read it.
      ...(owner ? { held: wiki.held(ctx.person.id) } : {}),
      ...(owner && !db.meta('heritageSeen') ? { heritage: { at: heritageAt() } } : {}),
      ...(gitSync.connected ? { git: (({ readOnly, state, lastSync }) => ({ readOnly, state, ...(lastSync ? { lastSync } : {}) }))(gitSync.status()) } : {})
    }
  },
  wikiPage: ({ title }, ctx) => wikiFor(ctx).page(title) ?? null,
  wikiSearch: ({ q }, ctx) => wikiFor(ctx).search(q, 20),
  // A page held for someone else is as good as taken: its name isn't free, and it isn't there to change.
  wikiSave: ({ title, body, kind, expectedHash, rename }, ctx) => {
    if (heldFrom(ctx, rename)) throw new Error(L('core.index.thatPageNoLongerExists'))
    if (heldFrom(ctx, title)) throw new Error(titleUnavailable(title))
    return wiki.save({ title, body, by: ctx.person.id, byName: nameOf(ctx), ...(kind !== undefined ? { kind } : {}), ...(expectedHash !== undefined ? { expectedHash } : {}), ...(rename ? { rename } : {}) })
  },
  wikiRemove: ({ title }, ctx) => (heldFrom(ctx, title) ? undefined : wiki.remove(title, ctx.person.id, nameOf(ctx))),
  wikiHistory: ({ title }, ctx) => (heldFrom(ctx, title) ? [] : wiki.history(title, seesSource(ctx), historySince(ctx), ctx.person.id)),
  // Like editing the page (anyone), but never a version this person can't see: from a source they
  // don't see, of a page held for someone else, or from before the heritage (the owner's).
  wikiRestore: ({ id }, ctx) => {
    const from = wiki.versionSource(id)
    const v = wiki.versionInfo(id)
    if (!v || (from && !seesSource(ctx)(from)) || hiddenFrom(ctx).has(v.key) || (v.heldFor && v.heldFor !== ctx.person.id) || v.at < historySince(ctx)) throw new Error(L('core.index.thatVersionNoLongerExists'))
    const { reheld, ...page } = wiki.restore(id, ctx.person.id, nameOf(ctx))
    // Text from a DM put back on a page the team could read: the page is held again (never published
    // in silence), and its owner hears why.
    if (reheld) {
      notifyAll(L('core.index.pageHeldForYou'), L('core.index.titleHasTextFromAPrivate', { title: page.title }), undefined, undefined, { to: [db.ownerId()] })
      emit({ type: 'wiki' })
    }
    return page
  },
  // "Liberar pro time": a page held for this person is everyone's from now on.
  wikiRelease: ({ title }, ctx) => {
    const page = wiki.held(ctx.person.id).find((h) => pageKey(h.title) === pageKey(title))
    if (!page) throw new Error(L('core.index.thatPageIsntHeldForYou'))
    wiki.release(page.title)
    record(ctx, 'wiki.released', undefined, { title: page.title })
  },
  heritageSeen: (_, ctx) => {
    must(ctx.person, { kind: 'owner' })
    db.setMeta('heritageSeen', '1')
    emit({ type: 'wiki' })
  },
  wikiSchema: () => wiki.schema(),
  wikiSaveSchema: ({ text }) => wiki.saveSchema(text),
  wikiChanges: ({ state }, ctx) => wiki.changes(state).filter((c) => seesChange(ctx, c)),
  wikiChange: ({ id }, ctx) => {
    const c = wiki.change(id)
    return c && seesChange(ctx, c) ? c : null
  },
  wikiApplyChange: ({ id }, ctx) => (changeInReach(ctx, id), wiki.applyChange(id, nameOf(ctx))),
  wikiRefuseChange: ({ id }, ctx) => (changeInReach(ctx, id), wiki.refuseChange(id)),
  wikiApplyWaiting: (_, ctx) => wiki.applyWaiting(nameOf(ctx), (c) => seesChange(ctx, c)),
  // Undoing puts back what the pages were: from before the heritage, that's the owner's history to restore.
  wikiUndoChange: ({ id }, ctx) => {
    // Said in so many words (before the reach check hides the change as the owner's history).
    if ((wiki.change(id)?.decidedAt ?? Infinity) < historySince(ctx)) throw new Error(L('core.index.onlyTheOwnerUndoesAChange'))
    changeInReach(ctx, id)
    wiki.undoChange(id, nameOf(ctx), ctx.person.id)
  },
  // A source that came from a conversation is for whoever can see that conversation. An admin sees
  // that one from someone's DM exists (decision 1), and may delete it, never what it says.
  wikiSources: (_, ctx) => wikiSourcesFor(ctx),
  wikiSource: ({ id }, ctx) => {
    const src = wiki.source(id)
    if (!src) return null
    if (people.canSeeFrom(ctx.person, src.origin.conversationId)) return src
    return isAdmin(ctx.person) ? { ...privateSource(src), text: '' } : null
  },
  // The admins', and a DM's own person's for a source from their DM.
  wikiRemoveSource: ({ id }, ctx) => {
    const src = wiki.source(id)
    if (!src) return
    const c = src.origin.conversationId ? db.conversationOwner(src.origin.conversationId) : undefined
    const theirs = !!c && dmOwner(c, db.ownerId()) === ctx.person.id
    if (!isAdmin(ctx.person) && !theirs) throw new Error(L('core.index.onlyAnAdminCanDoThat'))
    if (!wiki.removeSource(src.id)) return
    // A DM's source leaves no title in the log (its words are the DM's); any other, its title.
    record(ctx, 'wiki.source_removed', src.id, c?.kind === 'dm' ? { private: true } : { title: src.title })
  },
  wikiKeepMessage: async ({ messageId }, ctx) => (reachMessage(ctx, messageId), (await curator.keepMessage(messageId)).length),
  wikiRedoChange: async ({ id }, ctx) => (changeInReach(ctx, id), (await curator.redo(id)).length),
  wikiAddFile: async ({ name: given, data }, ctx) => {
    const name = cleanTitle(given)
    if (!name || /[\u0000-\u001f]/.test(given)) throw new Error(L('core.index.thatFileNameHasCharacters'))
    const buf = Buffer.from(data, 'base64')
    const text = await extractFile(name, buf)
    const src = wiki.addSource({ title: name, text, kind: 'file', file: { name, data: buf }, by: ctx.person.id, status: 'reading' })
    bg(curator.ingest(src.id), 'wikiIngest')
    return src
  },
  wikiAddLink: async ({ url }, ctx) => {
    // The desktop's owner reads any link, a local one too, as always; on a server, or for anyone
    // else, the machine's own network (loopback, LAN, the cloud's metadata) is out of reach.
    const page = await extractLink(url.trim(), !serverMode && ctx.person.role === 'owner' ? fetch : undefined)
    const src = wiki.addSource({ title: page.title, text: `${url.trim()}\n\n${page.text}`, kind: 'link', origin: { url: url.trim() }, by: ctx.person.id, status: 'reading' })
    bg(curator.ingest(src.id), 'wikiIngest')
    return src
  },
  // Documentos: each call goes on with the person asking; who may do what is the folder's own access (core/docs.ts).
  docs: (_p, ctx) => viaDocs(() => docs.tree(ctx.person)),
  docFolderSave: (p, ctx) => {
    // Who sees a folder decides who sees everything in it: a change of that goes to the team's log.
    const before = p.id ? docs.folderAccess(p.id) : undefined
    const saved = viaDocs(() => docs.saveFolder(ctx.person, p))
    if (p.id && !saved.privateTo && JSON.stringify(before ?? null) !== JSON.stringify(saved.access ?? null)) record(ctx, 'document.folder_access', saved.id, { name: docs.folderName(saved.id) })
    return saved
  },
  docFolderRemove: ({ id }, ctx) => viaDocs(() => docs.removeFolder(ctx.person, id)),
  docAdd: ({ folderId, name, data, summary }, ctx) => viaDocsAsync(() => docs.add(ctx.person, { folderId, name, data: Buffer.from(data, 'base64'), ...(summary ? { summary } : {}) })),
  docSaveArtifact: ({ artifactId, folderId }, ctx) => viaDocsAsync(() => docs.saveFromArtifact(ctx.person, artifactId, folderId)),
  docMove: ({ id, folderId, name }, ctx) => {
    // Out of the team's folders into a personal one: from there on only its person reads its history,
    // so the team's log keeps that it went, and from where.
    const before = docs.peek(id)
    const moved = viaDocs(() => docs.move(ctx.person, id, folderId, name))
    const taken = before ? docs.takenToPersonal(before, moved) : null
    if (taken) record(ctx, 'document.to_personal', id, taken)
    return moved
  },
  docRename: ({ id, name }, ctx) => viaDocs(() => docs.rename(ctx.person, id, name)),
  docTrash: ({ id }, ctx) => viaDocs(() => docs.trash(ctx.person, id)),
  docRestore: ({ id }, ctx) => viaDocs(() => docs.restore(ctx.person, id)),
  docPurge: ({ id }, ctx) => {
    // Nothing is left of it to tell what happened: the team's log keeps who deleted what, and from where.
    const gone = viaDocs(() => docs.purge(ctx.person, id))
    if (gone) record(ctx, 'document.deleted', id, gone)
  },
  docText: ({ id, version }, ctx) => viaDocsAsync(() => docs.text(ctx.person, id, version)),
  docHistory: ({ id }, ctx) => viaDocs(() => docs.history(ctx.person, id)),
  docRestoreVersion: ({ id, n }, ctx) => viaDocsAsync(() => docs.restoreVersion(ctx.person, id, n)),
  // The same road as a file dropped on the wiki (wikiAddFile), from where the file already is: no second upload.
  docToWiki: async ({ id }, ctx) => {
    const { name, data } = viaDocs(() => docs.forWiki(ctx.person, id))
    const text = await extractFile(name, data)
    const src = wiki.addSource({ title: cleanTitle(name) || name, text, kind: 'file', file: { name, data }, by: ctx.person.id, status: 'reading' })
    bg(curator.ingest(src.id), 'wikiIngest')
    docs.sentToWiki(ctx.person, id)
    return src
  },
  docSearch: ({ q, folderId }, ctx) => viaDocs(() => docs.search(ctx.person, q, folderId)),
  // One search every SEARCH_GAP_MS per person and one at a time for everyone (SearchGate): the screen waits for
  // typing to stop, and a loop on /rpc doesn't keep the core busy for everyone. Held back, it throws 'busy'.
  searchMessages: ({ q, conversationId }, ctx) => searchGate.run(ctx.person.id, () => searchMessagesFor(db, people, ctx.person, q, undefined, conversationId)),
  docByArtifact: (_p, ctx) => viaDocs(() => docs.docByArtifact(ctx.person)),
  docDecide: async ({ id, ok, note, version }, ctx) => {
    const r = viaDocs(() => docs.decide(ctx.person, id, ok, note, version))
    // The agent that made it hears what to change, in its conversation; only when this person can reach that conversation. Never fails the decision.
    if (r.tell) {
      try {
        reach(ctx, r.tell.conversationId)
        bg(runner.send(r.tell.conversationId, r.tell.text, [], r.tell.threadId, ctx.person.id), 'docDecide')
      } catch (e) {
        console.warn('[docs] could not tell the agent', e)
      }
    }
    return r.doc
  },
  docMakeOfficial: ({ id }, ctx) => viaDocs(() => docs.makeOfficial(ctx.person, id)),
  docInboxAdd: ({ name, data }, ctx) => viaDocsAsync(() => docs.addInbox(ctx.person, { name, data: Buffer.from(data, 'base64') })),
  docUnfile: ({ id }, ctx) => viaDocs(() => docs.unfile(ctx.person, id)),
  docDateDismiss: ({ id }, ctx) => viaDocs(() => docs.dismissDate(ctx.person, id)),
  docRemind: ({ id }, ctx) =>
    viaDocsAsync(async () => {
      const made = docsBrain.remind(ctx.person, id)
      const routine = db.routine(made.routineId)
      if (routine) record(ctx, 'routine.created', routine.id, routineDetail(db, routine))
      return made
    }),
  docAsk: ({ q, folderId, docId }, ctx) => viaDocsAsync(() => docsBrain.ask(ctx.person, q, { ...(folderId ? { folderId } : {}), ...(docId ? { docId } : {}) })),
  wikiAddNote: ({ text, title }, ctx) => {
    if (title && /\u0000/.test(title)) throw new Error(L('core.index.thatTitleHasCharactersThat'))
    const first = cleanTitle(text.trim().split('\n')[0]!.replace(/^#+\s*/, '')).slice(0, 60)
    const src = wiki.addSource({ title: cleanTitle(title ?? '') || first || L('core.index.note'), text, kind: 'note', by: ctx.person.id, status: 'reading' })
    bg(curator.ingest(src.id), 'wikiIngest')
    return src
  },
  wikiOpenOriginal: ({ id }, ctx) => {
    if (!people.canSeeFrom(ctx.person, wiki.source(id)?.origin.conversationId)) return null
    const p = wiki.originalPath(id)
    if (!p || !existsSync(p)) return null
    if (serverMode) return { name: basename(p), data: readFileSync(p).toString('base64') }
    toMain({ type: 'open_path', path: p })
    return null
  },
  wikiIngestAgain: ({ id }, ctx) => {
    if (people.canSeeFrom(ctx.person, wiki.source(id)?.origin.conversationId)) bg(curator.ingest(id), 'wikiIngest')
  },
  wikiReview: (_, ctx) => {
    const r = reviewer.status()
    return { ...r, findings: r.findings.filter((f) => !f.pages.some((t) => heldFrom(ctx, t)) && !(f.change && !seesChange(ctx, f.change))) }
  },
  wikiRunReview: () => {
    bg(reviewer.review().then(() => emit({ type: 'wiki' })), 'wikiRunReview')
    emit({ type: 'wiki' })
  },
  wikiDismissFinding: ({ id }) => wiki.dismissFinding(id),
  wikiImport: ({ dir }, ctx) => {
    if (serverMode) throw new Error(L('core.index.sendTheVaultAsAZipFile'))
    return wiki.importVault(dir, nameOf(ctx))
  },
  // On a server: a vault zipped on the person's computer and sent up. Only from the uploads folder
  // the server writes to; unpacked apart, copied in as any vault, then both go.
  wikiImportZip: ({ path }, ctx) => {
    const uploads = join(dataDir, 'uploads')
    if (!serverMode || typeof path !== 'string' || !resolve(path).startsWith(uploads + sep) || !path.toLowerCase().endsWith('.zip')) throw new Error(L('core.index.sendTheVaultAsAZipFile'))
    const unpacked = mkdtempSync(join(uploads, 'vault-'))
    const zip = zipFromFile(path)
    try {
      return wiki.importVault(extractZip(zip, unpacked), nameOf(ctx))
    } finally {
      zip.close()
      rmSync(unpacked, { recursive: true, force: true })
      rmSync(path, { force: true })
    }
  },
  setWikiCapture: ({ conversationId, on }, ctx) => {
    manage(ctx, conversationId)
    db.setWikiCapture(conversationId, on)
    const c = db.conversation(conversationId)
    if (c) emit({ type: 'conversation', conversation: c })
  },
  setProactive: ({ conversationId, on }, ctx) => {
    manage(ctx, conversationId)
    db.setProactive(conversationId, on)
    const c = db.conversation(conversationId)
    if (c) emit({ type: 'conversation', conversation: c })
  },
  setThreads: ({ conversationId, on }, ctx) => {
    manage(ctx, conversationId)
    db.setThreads(conversationId, on)
    const c = db.conversation(conversationId)
    if (c) emit({ type: 'conversation', conversation: c })
  },
  setWikiDir: async ({ dir }) => {
    if (gitSync.connected) throw new Error(L('core.index.wikisFolderIsTheGitRepositorys'))
    if (serverMode) throw new Error(L('core.index.onAServerTheWikiStays'))
    const next = dir?.trim() || wikiHome
    if (!existsSync(next)) throw new Error(L('core.index.thatFolderDoesntExist'))
    db.setSettings({ wikiDir: next === wikiHome ? undefined : next })
    wiki.relocate(next, wikiIndex(next))
    toMain({ type: 'wiki_dir', path: next })
    emit({ type: 'settings', settings: settings() })
    return next
  },
  openWikiFolder: () => (serverMode ? undefined : toMain({ type: 'open_path', path: wiki.dir })),
  wikiGitStatus: () => gitSync.status(),
  wikiGitSetup: ({ url }) => gitSync.setup(url),
  wikiGitTest: () => gitSync.test(),
  // The tested clone becomes the wiki's folder; the folder it had stays as it was (the backup).
  wikiGitConnect: async ({ how }, ctx) => {
    if (process.env['TUCANO_WIKI']) throw new Error(L('core.index.wikisFolderComesFromTucano'))
    if (how !== 'repo' && how !== 'merge') throw new Error(L('core.index.chooseHowToConnect'))
    const before = { root: wiki.pagesRoot, dir: wiki.dir, held: wiki.heldKeys(), pages: wiki.count() }
    const dir = await gitSync.adopt()
    if (wiki.dir !== dir) {
      db.setSettings({ wikiDir: dir })
      wiki.relocate(dir, wikiIndex(dir))
      toMain({ type: 'wiki_dir', path: dir })
      emit({ type: 'settings', settings: settings() })
    }
    let message: string | undefined
    if (how === 'merge' && before.pages) {
      const m = mergeWiki(before)
      if (m.copies.length) wiki.addNotice({ key: `git-merge:${Date.now()}`, pages: m.copies.filter((c) => c.endsWith('.md')).map((c) => c.split('/').pop()!.replace(/\.md$/i, '')), text: L('core.index.whileMergingCopiescountFiles', { copiesCount: m.copies.length }) })
      message = L('core.index.tucanoMergedCopiedFilesFrom', { copied: m.copied, nameOf: nameOf(ctx) })
    }
    record(ctx, 'wiki.git_connected', undefined, { how })
    const st = await gitSync.sync(message ? { message, who: nameOf(ctx) } : {})
    gitSync.start(false)
    return st
  },
  wikiGitSync: ({ write }) => gitSync.sync({ write: !!write }),
  wikiGitDisconnect: async (_, ctx) => {
    await gitSync.disconnect()
    record(ctx, 'wiki.git_disconnected')
    return gitSync.status()
  },

  // Each person's own picture, and only theirs: a small square image (the app shrinks it to 128 px).
  setMyPicture: ({ picture }, ctx) => {
    const clean = picture?.trim()
    if (clean && !isPersonPicture(clean)) throw new Error(L('core.index.thatImageWontDoUseAPngJpeg'))
    db.setPersonPicture(ctx.person.id, clean || null)
    emitPeople()
  },

  // The owner's name is also the settings' (what the agents have always called them).
  setMyName: ({ name, about }, ctx) => {
    const clean = cleanName(name)
    if (!clean) throw new Error(L('core.index.tellUsYourName'))
    if (clean.length > MAX_NAME) throw new Error(nameLongError())
    if (people.nameTaken(clean, ctx.person.id)) throw new Error(nameTakenError())
    db.renamePerson(ctx.person.id, clean)
    if (typeof about === 'string') db.setAbout(ctx.person.id, about.trim().slice(0, 500))
    if (ctx.person.role === 'owner') {
      db.setSettings({ workspaceName: clean })
      emit({ type: 'settings', settings: settings() })
    }
    emitPeople()
  },
  setDelegation: ({ to, until }, ctx) => {
    people.setDelegation(ctx.person, to, until)
    emitPeople()
    emit({ type: 'inbox' })
  },
  createInvite: (p, ctx) => {
    const invite = people.createInvite(ctx.person, p)
    inherit()
    emit({ type: 'invites' })
    return invite
  },
  revokeInvite: ({ id }, ctx) => {
    people.revokeInvite(ctx.person, id)
    emit({ type: 'invites' })
  },
  renewInvite: ({ id }, ctx) => {
    const invite = people.renewInvite(ctx.person, id)
    emit({ type: 'invites' })
    return invite
  },
  listInvites: () => db.invites(),
  removedPeople: () => db.removedPeople(),
  myDevices: (_, ctx) => db.personKeys(ctx.person.id).map((k) => ({ id: k.hash, label: k.label, createdAt: k.createdAt, ...(k.seenAt ? { seenAt: k.seenAt } : {}), ...(k.hash === ctx.device ? { current: true } : {}) })),
  // One of my devices signs out: its open pages lose the line (a moment after the answer, which may
  // be going down that very line: this page's own device), and the server asks again for my keys.
  // This phone's push handle (from the relay, src/core/push.ts), or none: kept on its device key.
  setPush: ({ handle, tag }, ctx) => {
    if (!ctx.device) throw new Error(L('core.index.onlyADeviceSignedInWithIts'))
    db.setKeyPush(ctx.person.id, ctx.device, handle ? { handle, ...(tag ? { tag } : {}) } : null)
    return { on: push.on }
  },
  removeDevice: ({ id }, ctx) => {
    if (!db.removePersonKey(ctx.person.id, id)) throw new Error(L('core.index.thatDeviceWasAlreadyDisconnected'))
    toMain({ type: 'person-changed', id: ctx.person.id })
    emitPeople()
    setTimeout(() => hub.closeDevice(id), 200)
  },
  // Harnesses over MCP (src/core/mcp.ts): each person's own keys.
  harnessKeys: (_, ctx) => db.harnessKeys(ctx.person.id),
  createHarnessKey: ({ name, level }, ctx) => newHarnessKey(ctx, name, level),
  removeHarnessKey: ({ id }, ctx) => {
    if (!db.removeHarnessKey(ctx.person.id, id)) throw new Error(L('core.index.thatKeyWasAlreadyRemoved'))
    record(ctx, 'harness.removed', id)
  },
  mcpInfo: () => mcpInfo(),
  connectHarness: async ({ harness, replace }, ctx) => {
    if (serverMode) throw new Error(L('core.index.thisIsOnlyInTheDesktopApp'))
    const url = mcpInfo().url
    if (!url) throw new Error(mcpInfo().error ?? L('core.index.tucanosMcpIsntUp'))
    const name = `${CONNECTABLE_LABEL[harness]} ${L('core.index.onThisComputer')}`
    const made = newHarnessKey(ctx, name, 'configure')
    const env = { ...process.env, ...(await loginEnv()) }
    const claudeBin = harness === 'claude' ? settings().engines.claude?.path : undefined
    const out = await writeHarnessConfig(harness, { url, key: made.key, name: mcpEntryName(defaultWorkspace ? undefined : process.env['TUCANO_WORKSPACE_LABEL']), ...(replace ? { replace } : {}), env, ...(claudeBin ? { claudeBin } : {}) }).catch(
      (e: unknown) => ({ done: false, where: harness, name: 'tucano', error: e instanceof Error ? e.message : String(e) })
    )
    if (!out.done) db.removeHarnessKey(ctx.person.id, made.harness.id)
    // Connected again: the key the harness had before stops (it's no longer in its config).
    else for (const k of db.harnessKeys(ctx.person.id)) if (k.name === name && k.id !== made.harness.id) db.removeHarnessKey(ctx.person.id, k.id)
    return out
  },
  harnessNoticeSeen: (_, ctx) => {
    people.harnessNoticeSeen(ctx.person)
    emit({ type: 'inbox' })
  },
  joinedNoticeSeen: ({ personId }, ctx) => {
    people.joinedNoticeSeen(ctx.person, personId)
    emit({ type: 'inbox' })
  },
  // Access ends now: keys, open connections, the server's remembered sign-ins. Their agents and
  // routines go to the owner; their DMs and memories wait 30 days for a re-invite (the daily sweep).
  removePerson: ({ id }, ctx) => {
    const gone = db.formerPeople().find((p) => p.id === id)?.name ?? db.person(id)?.name ?? ''
    const { agents, routines: given, channels } = people.remove(ctx.person, id)
    // The accounts they connected went with their access (Db.removePerson); what was open of them closes now.
    bg(connectors.forgetPerson(id), 'forgetPerson')
    bg(browser.forgetPerson(id), 'forgetPerson') // and their own profile of every agent's browser, with what they signed in to
    hub.closeFor(id)
    viewing.delete(id)
    toMain({ type: 'person-removed', id })
    for (const a of agents) emit({ type: 'agent', agent: db.agent(a)! })
    for (const r of given) emit({ type: 'routine', routine: db.routine(r)! })
    // A closed channel they looked after is its oldest person's now: said there, and told to them.
    for (const c of channels) keepChannel(c.id, c.to, L('core.index.whoeverLookedAfterThisGroup', { gone, hasGone: !!gone, personNamed: personNamed(c.to) }))
    emitConversations()
    emitPeople()
    emit({ type: 'inbox' })
  },
  setRole: ({ id, role }, ctx) => {
    people.setRole(ctx.person, id, role)
    // The server's remembered sign-in carries the role: it asks again on the next request.
    toMain({ type: 'person-changed', id })
    emitPeople()
    emit({ type: 'inbox' })
    setTimeout(() => hub.closeFor(id), 200) // their open pages read the view again: a new role changes what they see
  },
  setPersonEmail: ({ id, email }, ctx) => {
    const p = people.setPersonEmail(ctx.person, id, email)
    emitPeople()
    // The person hears of it on the devices they have: with that email, someone comes in as them.
    notifyAll(L('core.index.nameWroteYourSignInEmail', { name: ctx.person.name }), L('core.index.openTucanoToSayIfEmailIsYours', { email: p.email ?? '' }), undefined, undefined, { to: [id] })
  },
  // My answer to an email someone wrote for me (the home's notice): it is mine, or it isn't (it goes,
  // with the devices that came in since).
  answerMyEmail: ({ mine }, ctx) => {
    const { removed } = people.answerMyEmail(ctx.person, mine, ctx.device)
    if (removed.length) toMain({ type: 'person-changed', id: ctx.person.id })
    emitPeople()
    for (const hash of removed) setTimeout(() => hub.closeDevice(hash), 200)
  },
  setPersonAccess: ({ id, access }, ctx) => {
    people.setPersonAccess(ctx.person, id, access)
    toMain({ type: 'person-changed', id })
    emitPeople()
    emit({ type: 'inbox' })
    // Their open pages reconnect and read the snapshot again with the new view (a moment after the answer).
    setTimeout(() => hub.closeFor(id), 200)
  },
  purgePerson: ({ id }, ctx) => purged([people.purge(ctx.person, id)]),
  // Leaving on one's own: gone now, with what was theirs alone. Their own line closes a moment after
  // the answer, so the app hears that it worked.
  leave: (_, ctx) => {
    const id = ctx.person.id
    const { agents, routines: given, channels, purged: gone } = people.leave(ctx.person)
    bg(connectors.forgetPerson(id), 'forgetPerson') // the accounts they connected, with their credentials
    bg(browser.forgetPerson(id), 'forgetPerson') // their own profile of every agent's browser
    purged([gone])
    for (const a of agents) emit({ type: 'agent', agent: db.agent(a)! })
    for (const r of given) emit({ type: 'routine', routine: db.routine(r)! })
    for (const c of channels) keepChannel(c.id, c.to, L('core.index.nameLeftTheCompanyPersonnamed', { name: ctx.person.name, personNamed: personNamed(c.to) }))
    emitConversations()
    setTimeout(() => {
      hub.closeFor(id)
      viewing.delete(id)
      toMain({ type: 'person-removed', id })
      emitPeople()
      emit({ type: 'inbox' })
    }, 200)
  },
  activity: ({ personId, kind, before }) => db.activity({ personId, kind, before }),
  inbox: (_, ctx) => people.inbox(ctx.person),
  answerQuestion: async ({ id, text }, ctx) => {
    const r = await runner.answer(id, text, ctx.person)
    usageAction(ctx.person.id, 'answer', usagePlaceOfMessage(id))
    return r
  },
  removeTucaLeave: ({ id }, ctx) => {
    if (db.removeTucaLeave(id, ctx.person.id)) emit({ type: 'leaves' })
  },
  confirmQuestion: ({ id, ok }, ctx) => runner.confirm(id, ok, ctx.person),
  // A question's decisions, answered on the card one at a time and then sent: by whoever may answer it (Runner.decidable).
  answerDecision: ({ messageId, index, answer }, ctx) => runner.answerDecision(messageId, index, answer, ctx.person),
  submitDecisions: async ({ messageId }, ctx) => {
    const r = await runner.submitDecisions(messageId, ctx.person)
    usageAction(ctx.person.id, 'answer', usagePlaceOfMessage(messageId))
    return r
  },
  cancelQuestion: ({ messageId }, ctx) => runner.cancelQuestion(messageId, ctx.person),
  muteReach: ({ messageId, on }, ctx) => {
    reachMessage(ctx, messageId)
    if (!reachOut.mute(ctx.person, messageId, on)) throw new Error(L('core.index.thatMessageWasntForYou'))
  },
  runRoutine: ({ id }, ctx) => {
    const r = db.routine(id)
    if (!r) throw new Error(L('core.index.thatRoutineNoLongerExists'))
    assertAgentVisible(db, ctx.person, r.agentId)
    reach(ctx, r.conversationId)
    mayRoutine(ctx, r)
    return routines.runNow(id)
  },

  // While a sign-in or an install is being watched, only that harness: the screens ask every few seconds.
  refreshEngines: () => {
    bg(watched ? engineCheck.recheck(watched) : detect(), 'refreshEngines')
  },

  // Refresh Models: recheck the harnesses already signed in, then say which model lists changed.
  refreshModels: async () => {
    if (!engineCheck.known) await enginesReady
    return refreshModelLists({
      statuses: engineCheck.current.engines,
      before: (engine) => listedModels(engine),
      recheck: (engine) => engineCheck.recheck(engine),
      after: (engine) => listedModels(engine)
    })
  },

  // Login always happens in the CLI's own flow; the app never sees credentials.
  // Codex and Cline log into the app's own folders (see codexEnv, clineLoginEnv), separate from the user's.
  loginEngine: ({ engine, screen }) => {
    if (engine === 'endpoint') throw new UserError(NOTHING_TO_INSTALL())
    // On a server, for a page or a phone that can show it: the sign-in in a terminal of the server's.
    const shown = screen && engines[engine].installed ? loginTerminal.start(engine) : undefined
    if (shown) return { opened: true, command: ENGINES[engine].login, screen: shown }
    // The sign-in happens in a terminal: check again until it lands, wherever the person is. A harness
    // that already lists models is getting one more provider: it lands as a model that wasn't there.
    const had = new Set(engines[engine].loggedIn ? (listed[engine] ?? []) : [])
    watchEngine(engine, (s) => s.loggedIn && (!had.size || (listed[engine] ?? []).some((m) => !had.has(m))))
    return openLogin(engine, engine === 'codex' ? { HOME: codexHome, CODEX_HOME: join(codexHome, '.codex'), ...asdfEnv(engines.codex.path) } : engine === 'cline' ? clineLoginEnv(clineLogin) : {})
  },

  // The introduction's setup with no terminal: Codex or Claude Code downloaded into the app's folder,
  // then the CLI's own sign-in in the browser. The screen asks how it goes every moment.
  setupEngine: ({ engine }) => {
    if (!SETUP_ENGINES.includes(engine as SetupEngine)) throw new Error(L('core.index.onlyCodexOrClaudeCodeCan'))
    if (serverMode) throw new Error(L('core.index.onAServerTheSignInHappens'))
    return fake ? fakeSetup(engine as SetupEngine) : engineSetup.start(engine as SetupEngine)
  },
  // The sign-in on the server's terminal (loginEngine with screen): how it looks now, keys to it, its end.
  loginScreen: () => loginTerminal.current(),
  loginInput: ({ id, text, key, enter }) => loginTerminal.send(id, { ...(text ? { text } : {}), ...(key ? { key: key as LoginKey } : {}), ...(enter ? { enter } : {}) }),
  stopLogin: ({ id }) => loginTerminal.stop(id),
  engineSetupState: () => (fake ? fakeSetupState : engineSetup.current),
  cancelEngineSetup: () => {
    if (fake) return void (fakeSetupState = fakeSetupState && { ...fakeSetupState, state: 'cancelled' })
    engineSetup.cancel()
  },

  // Another login of Claude Code, Codex or Antigravity: a folder of its own, signed into in a terminal like the first.
  addAccount: ({ engine, name }) => {
    if (!ACCOUNT_ENGINES.includes(engine)) throw new Error(L('core.index.onlyClaudeCodeCodexOrAntigravity'))
    if (!accountsOn(engine, osOf())) throw new Error(L('core.index.anotherAntigravityAccount'))
    const account: Account = { id: randomUUID().slice(0, 8), engine, name: name.trim() || ENGINES[engine].label }
    mkdirSync(join(accountDir(dataDir, account.id), '.codex'), { recursive: true })
    db.setSettings({ accounts: [...savedAccounts(), account] })
    bg(
      checkAccounts(account.id).then(() => {
        engineCheck.setAccounts(Object.fromEntries(accountLogins))
        emit({ type: 'settings', settings: settings() })
      }),
      'addAccount'
    )
    emit({ type: 'settings', settings: settings() })
    return account
  },
  loginAccount: ({ id, screen }) => {
    const a = savedAccounts().find((x) => x.id === id)
    if (!a) return { opened: false, command: '' }
    const shown = screen && engines[a.engine].installed ? loginTerminal.start(a.engine, a.id) : undefined
    if (shown) return { opened: true, command: ENGINES[a.engine].login, screen: shown }
    const dir = accountDir(dataDir, a.id)
    watchAccount(a.id)
    return openLogin(a.engine, a.engine === 'claude' ? { CLAUDE_CONFIG_DIR: dir } : a.engine === 'antigravity' ? { HOME: dir } : { HOME: dir, CODEX_HOME: join(dir, '.codex'), ...asdfEnv(engines.codex.path) })
  },
  renameAccount: ({ id, name }) => {
    const nextName = name.trim()
    if (!nextName) return
    const accounts = savedAccounts()
    const existing = accounts.find((a) => a.id === id)
    if (!existing || existing.name === nextName) return
    db.setSettings({ accounts: accounts.map((a) => (a.id === id ? { ...a, name: nextName } : a)) })
    emit({ type: 'settings', settings: settings() })
  },
  // Its agents go back to the harness's usual login; the folder, with the login in it, goes away.
  removeAccount: ({ id }) => {
    const { [id]: _gone, ...quotas } = db.getSettings(DEFAULTS).accountQuotas ?? {}
    db.setSettings({ accounts: savedAccounts().filter((a) => a.id !== id), accountQuotas: quotas })
    accountLogins.delete(id)
    for (const agent of db.agents().filter((x) => x.accountId === id || x.fallbackAccountId === id || x.moreReserves?.some((r) => r.accountId === id))) {
      const rest = { ...agent }
      if (rest.accountId === id) delete rest.accountId
      if (rest.fallbackAccountId === id) delete rest.fallbackAccountId
      if (rest.moreReserves) rest.moreReserves = rest.moreReserves.map((r) => (r.accountId === id ? { modelId: r.modelId } : r))
      db.saveAgent(rest)
      emit({ type: 'agent', agent: db.agent(agent.id)! })
    }
    rmSync(accountDir(dataDir, id), { recursive: true, force: true })
    emit({ type: 'settings', settings: settings() })
  },

  // The harness's own installer, in a terminal the person sees: its progress, its
  // questions and its errors stay theirs. Detection picks the CLI up once it lands.
  installEngine: ({ engine }) => {
    if (engine === 'endpoint') throw new UserError(NOTHING_TO_INSTALL())
    const r = installer((isWin && ENGINES[engine].windows) || ENGINES[engine].install)
    // It installs in a terminal: check again until it lands, wherever the person is.
    if (r.opened) watchEngine(engine, (st) => st.installed)
    return r
  },

  // The person's apps (agent-desktop): whether it's there and allowed, and what's open.
  desktopStatus: async () => (serverMode ? { installed: false, server: true } : desktopApps.status()),
  // The installed apps come from a shelf kept on disk (instant, refreshed behind); the open
  // ones are asked each time, apart, so the list never waits for them.
  installedApps: async () => (serverMode ? [] : shelfNow()),
  openApps: async () => (serverMode ? [] : desktopApps.foreground().catch(() => [])),
  installDesktop: () => installer('npm install -g agent-desktop@1.0.2'), // the version the apps feature is tested with
  desktopPermissions: () => {
    // Opens the system's privacy settings at Accessibility (agent-desktop knows where).
    bg(desktopApps.guide(), 'desktopPermissions')
  }
}

// An installer in a terminal the person sees: its progress, its questions and its
// errors stay theirs. Detection picks the program up once it lands.
function installer(command: string): { opened: boolean; command: string; needsNode?: boolean } {
  // An npm package needs Node.js first; without it the command would only fail.
  if (/^npm\s/.test(command) && !findOnPath('npm')) return { opened: false, command, needsNode: true }
  if (isWin) {
    // A PowerShell window running a small script: the install commands are PowerShell.
    const script = join(dataDir, 'install.ps1')
    writeFileSync(script, `${command}\r\n`)
    spawn(process.env['ComSpec'] || 'cmd.exe', ['/d', '/c', 'start', '"Tucano"', 'powershell.exe', '-NoProfile', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', `"${script}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref()
    return { opened: true, command }
  }
  const term = terminalCommand(command, osOf(), onPath)
  if (term) spawn(term.bin, term.args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
  return { opened: !!term, command }
}

// What a call leaves running in the background: a failure there is logged, never a crash (an
// unhandled rejection ends the process: on a server, everyone's Tucano).
function bg(p: Promise<unknown>, what: string): void {
  p.catch((e: unknown) => console.error(`[core] ${what}`, e))
}
// The last line of defense, for one that slipped through: logged, the core goes on.
process.on('unhandledRejection', (e) => console.error('[core] unhandled rejection', e))

// ---------- MCP for the person's harnesses (src/core/mcp.ts) ----------

// A new key of this person's, shown once: the hash is all that's kept.
function newHarnessKey(ctx: Ctx, name: string, level: HarnessLevel): { key: string; harness: HarnessKey } {
  const clean = cleanName(name)
  if (!clean) throw new Error(L('core.index.nameTheKeyTheHarnessAndWhere'))
  if (clean.length > MAX_HARNESS_NAME) throw new Error(L('core.index.useANameOfUpToMaxharnessname', { maxHarnessName: MAX_HARNESS_NAME }))
  if (db.harnessKeys(ctx.person.id).length >= MAX_HARNESS_KEYS) throw new Error(L('core.index.youAlreadyHaveMaxharnesskeys', { maxHarnessKeys: MAX_HARNESS_KEYS }))
  const key = `tk_${randomBytes(32).toString('base64url')}`
  const hash = hashSecret(key)
  db.addHarnessKey(hash, ctx.person.id, clean, level)
  record(ctx, 'harness.created', hash, { name: clean, level })
  return { key, harness: db.harnessKeys(ctx.person.id).find((k) => k.id === hash)! }
}

let mcpListening: { ok: boolean; error?: string } = { ok: serverMode }
function mcpInfo(): McpInfo {
  if (serverMode) return { local: false, ...(publicUrl ? { url: `${publicUrl}/mcp` } : {}) }
  return mcpListening.ok ? { local: true, url: `http://127.0.0.1:${runtimePorts.mcp}/mcp` } : { local: true, ...(mcpListening.error ? { error: mcpListening.error } : {}) }
}

// A harness call as its person: re-read now (removed since: no one), the contract's shape, the policy, the handler.
const asCtx = (who: McpCaller): Ctx => {
  const person = db.person(who.person.id)
  if (!person) throw new Error(L('core.index.yourAccessToThisTucanoHas'))
  return { person, via: who.key.name }
}

const mcpDoor = new McpDoor({
  authenticate: (token) => {
    if (!HARNESS_KEY.test(token)) return undefined
    const found = db.harnessByKey(hashSecret(token))
    return found ? { person: found.person, key: found.key } : undefined
  },
  call: async (who, method, params) => {
    const ctx = asCtx(who)
    const wrong = paramsError(method, params) ?? limitError(method, params)
    if (wrong) throw new Error(wrong)
    admit(ctx.person, method)
    const fn = api[method] as unknown as (p: unknown, c: Ctx) => unknown
    return (await fn(params ?? {}, ctx)) as never
  },
  send: async (who, conversationId, text, threadId, id) => {
    const ctx = asCtx(who)
    reach(ctx, conversationId)
    record(ctx, 'mcp.sent', conversationId)
    await runner.send(conversationId, text, [], threadId, ctx.person.id, { id, via: who.key.name })
    usageAction(ctx.person.id, 'message', 'other')
  },
  message: (id) => db.message(id),
  messagesAfter: (conversationId, at) => db.messagesAfter(conversationId, at),
  runs: (who, f) => {
    const ctx = asCtx(who)
    const out: RunLine[] = []
    for (const m of db.recentReplies({ ...f, limit: f.limit * 3 })) {
      if (out.length >= f.limit) break
      if (!people.canSeeConversation(ctx.person, db.conversation(m.conversationId)) || !people.visibleAt(ctx.person, m) || m.author.kind !== 'agent') continue
      const conv = db.conversation(m.conversationId)
      const r = m.run!.receipt
      out.push({
        message: m.id,
        agent: db.agent(m.author.id)?.name ?? m.author.id,
        conversation: conv?.kind === 'channel' ? `#${conv.name}` : `DM ${db.agent(conv?.name ?? '')?.name ?? ''}`.trim(),
        at: m.at,
        status: m.run!.status,
        ...(m.run!.endedAt ? { seconds: Math.round((m.run!.endedAt - m.at) / 1000) } : {}),
        ...(r ? { tokens: r.inputTokens + r.outputTokens } : {}),
        ...(r?.apiCostUsd !== undefined ? { costUsd: Math.round(r.apiCostUsd * 10_000) / 10_000 } : {}),
        ...(m.run!.error ? { error: m.run!.error } : {})
      })
    }
    return out
  },
  addPendingMemory: (who, agentId, text) => {
    const ctx = asCtx(who)
    if (!db.agent(agentId)) throw new Error(L('core.index.thatAgentNoLongerExists'))
    must(ctx.person, { kind: 'memory', scope: agentId })
    memory.suggest(agentId, text)
    record(ctx, 'memory.proposed', agentId)
  },
  newAgent: newAgentDefaults,
  models: () => availableModels(settings(), allListed()),
  freeHandle,
  creation: (keyId, idem) => db.mcpCreation(keyId, idem),
  saveCreation: (keyId, idem, result) => db.saveMcpCreation(keyId, idem, result),
  guideIndex: () => guideIndex(),
  readGuide: (topic) => readGuide(topic),
  version: appVersion
})

// The desktop answers MCP on 127.0.0.1 (a server takes /mcp on its own address: src/server).
if (!serverMode) {
  const mcpServer = startMcpHttp(mcpDoor, runtimePorts.mcp, (err) => {
    mcpListening = { ok: false, error: L('core.index.portMcpIsTakenByAnotherProgram', { mcp: runtimePorts.mcp }) }
    console.warn('[mcp]', err.message)
  })
  mcpServer.on('listening', () => (mcpListening = { ok: true }))
  process.on('exit', () => mcpServer.close())
}

function handle(port: MessagePortMain, req: Request): void {
  const reply = (r: Omit<Extract<Wire, { id: number }>, 'id'>): void => port.postMessage({ id: req.id, ...r } satisfies Wire)
  const fn = api[req.method as Method] as ((p: unknown, ctx: Ctx) => unknown) | undefined
  if (!fn) return reply({ error: `unknown method ${req.method}` })
  if (closing) return reply({ error: L('core.index.thisWorkspaceIsBeingDeleted') })
  // Who asks is read now: a person removed since doesn't act anymore.
  const person = hub.personOf(port)
  if (!person) return reply({ error: L('core.index.yourAccessToThisTucanoHas') })
  // The params must have the shape the contract says, before any handler reads them.
  const wrong = paramsError(req.method as Method, req.params) ?? limitError(req.method as Method, req.params)
  if (wrong) return reply({ error: wrong })
  Promise.resolve()
    .then(() => (admit(person, req.method as Method), fn(req.params ?? {}, { person, device: hub.deviceOf(port) })))
    .then(
      (result) => {
        reply({ result })
        usageDid(person, req.method as Method, req.params)
      },
      (e: unknown) => {
        console.error(`[core] ${req.method}`, e)
        // The page shows it as it comes: in people's words, the raw text stays in the log above
        // (and for anyone but the owner, no path on this machine).
        reply({ error: errorFor(e, person.role === 'owner') })
        usageError(/connector/i.test(req.method) ? 'connector' : /engine|login|account|endpoint/i.test(req.method) ? 'engine' : 'action', e, person.id, req.method)
      }
    )
}

// A desktop's window sends no data (the owner); a server names the person it signed in.
process.parentPort.on('message', (e) => {
  const port = e.ports[0]
  if (!port) return
  // A computer lent to this server, calling in (src/server/node-link-http.ts): a connector of its person's.
  const link = e.data as { type?: unknown; person?: unknown; key?: unknown; device?: unknown; name?: unknown } | null
  if (link?.type === 'node-link') {
    if (!serverMode) return port.close()
    nodeLinks.attach(port as unknown as LinkPort, { person: typeof link.person === 'string' ? link.person : undefined, key: link.key, device: link.device, name: link.name }).catch((e: unknown) => (console.error('[node-link]', e), port.close()))
    return
  }
  // A person's internet, lent to this server's browsers (src/server/net-link-http.ts).
  if (link?.type === 'node-net') {
    if (!serverMode) return port.close()
    const m = link as { person?: unknown; device?: unknown; name?: unknown; ip?: unknown }
    homeLines.attach(port as unknown as LinkPort, { ...(typeof m.person === 'string' ? { person: m.person } : {}), device: String(m.device ?? ''), name: String(m.name ?? ''), ip: String(m.ip ?? '') })
    return
  }
  const person = hub.add(port, e.data)
  if (!person) return
  usageOpened(person, e.data)
  port.on('message', (m) => handle(port, m.data as Request))
  port.on('close', () => hub.delete(port))
  port.start()
})

process.on('exit', () => {
  for (const e of Object.values(engineImpls)) e.dispose?.() // the Claude Code processes kept open between replies
  void whatsapp.stop() // each number's link program is told to shut down (and its input closes with this process anyway)
  db.close()
})
// The app stops the core with SIGTERM, which by default skips the 'exit' handlers
// above and leaves the agents' Chromes running with nothing to drive them.
// On a server, what's queued gets a moment to leave first (its shutdown caps the wait). A desktop exits
// at once: the app doesn't wait for this process, and the cleanup above has to run. It flushed on before-quit.
process.on('SIGTERM', () => {
  cleanQuit()
  if (!serverMode) process.exit(0)
  void Promise.all([usageData.quit(), tracing() ? stopTelemetry() : undefined]).finally(() => process.exit(0))
})
// Ctrl+C on a server run by hand stops it as cleanly as SIGTERM does (with the code a shell expects).
if (serverMode)
  process.on('SIGINT', () => {
    cleanQuit()
    void Promise.all([usageData.quit(), tracing() ? stopTelemetry() : undefined]).finally(() => process.exit(130))
  })
