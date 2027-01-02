import { NotificationBatch } from './notification-batch'
import { placement } from './window-placement'
import { randomBytes, randomUUID } from 'node:crypto'
import { openSigned, verifyLocalUrl } from '../core/local-paths'
import { localResponse, localType } from './local-file'
import { readInstall } from '../core/feedback'
import { downloadsFolder } from '../core/downloads'
import { app, BrowserWindow, clipboard, ClipboardItem, session, type MediaAccessPermissionRequest, dialog, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, Menu, MessageChannelMain, nativeImage, type NativeImage, nativeTheme, net, Notification, powerMonitor, powerSaveBlocker, protocol, safeStorage, screen, shell, Tray, utilityProcess, type UtilityProcess } from 'electron'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { basename, dirname, join, normalize, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { homedir, hostname } from 'node:os'
import { L, langOf, setLang, type Lang } from '../shared/lang'
import { chirpOf, type BrowserOp, type NodeInfo, type Settings } from '../shared/types'
import { isHolidaySeason } from '../shared/holiday'
import { frameMayLeave, MINI_APP_CSP, wrapMiniApp } from '../shared/mini-app-kit'
import { appMayCheck, appMayHave, isAppPage, isOutsideLink } from '../shared/links'
import { Browsers } from './browser'
import { ScreenAsk } from './screen-ask'
import { Servers } from './servers'
import { thisDevice } from './redeem'
import { lendingAsk, placeLabel, placeOf, serverNote, type DesktopPlaces } from '../shared/servers'
import { LendingDesk } from './lending'
import { shrinkPicture } from './shrink'
import { artifactImagePath, fileNameFor, freeName, imageBytesOf, mimeOfImage } from './image-bytes'
import { bundleOf, moveFromAgentDesk, type Moved } from './migrate'
import { Updates } from './updates'
import { Workspaces } from './workspaces'
import { backgroundOptions } from './background-qa'
import { homePhone } from './home-phone'
import { readOmarchy, watchOmarchy, type OmarchyTheme } from './omarchy'
import type { OmarchyPalette, OmarchyState } from '../shared/omarchy'
import { sortWorkspaces, suggestWorkspaceCopyName, workspaceParts, type Workspace, type WorkspaceList, type WorkspaceSummary } from '../shared/workspaces'
import { autostartEntry, autostartFile, electronPasswordStore, onPath } from '../core/platform'
import { proxyFromPac } from '../core/network'

const NAME = 'Tucano'
app.setName(NAME)
const launch = (() => {
  try {
    return backgroundOptions(process.argv, process.env, [app.getPath('userData'), join(app.getPath('appData'), NAME), join(app.getPath('appData'), `${NAME} Dev`)], [47717, 47718])
  } catch (error) {
    // Electron's uncaught-error dialog would itself interrupt a background test.
    console.error(error)
    process.exit(1)
  }
})()
// Set here and not in the menu entry, so it holds when an update restarts the app. Someone who
// chose a store with --password-store keeps it.
const passwordStore = electronPasswordStore()
if (passwordStore && !app.commandLine.hasSwitch('password-store')) app.commandLine.appendSwitch('password-store', passwordStore)
// The AppImage's runtime sets ARGV0 for the app alone, but everything the app starts would inherit
// it. In a login shell with mise, that made `mise activate zsh` open the AppImage again, and the
// shell never came back.
delete process.env['ARGV0']
// Windows shows notifications only for an app with an id, the same as the installer's.
if (process.platform === 'win32') app.setAppUserModelId('dev.tucano.app')

// Until the core says which language the person picked, the Mac's.
const systemLocale = ((): string | undefined => {
  if (process.env['TUCANO_LOCALE']) return process.env['TUCANO_LOCALE'] // a test picks it
  try {
    return app.getPreferredSystemLanguages()[0]
  } catch {
    return undefined
  }
})()
setLang(langOf(systemLocale))

// Run from the code (npm run dev), the app keeps its own data, apart from an installed Tucano.
if (!app.isPackaged && !process.env['TUCANO_DATA']) app.setPath('userData', join(app.getPath('appData'), `${NAME} Dev`))

// The data from when the app was called agent-desk comes over first (see migrate.ts). If it
// can't yet, the app opens on a scratch folder only to say why, and the data stays put.
// Only on the Mac: agent-desk never shipped for Windows, and the key lives in the macOS Keychain.
const moved: Moved =
  app.isPackaged && process.platform === 'darwin' && !process.env['TUCANO_DATA'] ? moveFromAgentDesk({ appData: app.getPath('appData'), dataDir: app.getPath('userData'), name: NAME, appPath: bundleOf(process.execPath) }) : 'nothing'
if (moved === 'old-app-open' || moved === 'keychain-denied') app.setPath('userData', join(app.getPath('temp'), 'tucano-esperando'))

const dataDir = (): string => process.env['TUCANO_DATA'] ?? app.getPath('userData')
// tucano://artifact/<id>/<name> serves what agents showed in the chat.
protocol.registerSchemesAsPrivileged([{ scheme: 'tucano', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

let registry: Workspaces
// `wikiFolder`: the wiki's folder, as that core says (an Obsidian vault, say): the one folder outside the app's own it may open.
type Runtime = { child: UtilityProcess; browsers: Browsers; ready: Promise<void>; summary: WorkspaceSummary; busy: boolean; wikiFolder: string; usagePending?: boolean; usageFlushed?: () => void }
const cores = new Map<string, Runtime>()
const workspaceList = (): WorkspaceList => ({ selected: registry.selected().id, workspaces: registry.list().map((w) => ({ ...(cores.get(w.id)?.summary ?? { id: w.id, name: w.name, isDefault: w.isDefault, paused: false, unread: 0, approvals: 0, status: 'starting' as const }), picture: w.picture })) })
const publishWorkspaces = (): void => { mainWindow?.webContents.send('workspaces', workspaceList()); tellPlaces() }
// A server's page in this window lists this computer's workspaces and the servers in its own menu
// (src/preload/server.ts): told when their names or which is on screen change, it asks again.
let toldPlaces = ''
let tellPlaces = (): void => {} // set once the servers are (below)

// The core (database, engines, runs) lives in its own process so agent work
// never blocks the window or the main process.
const localKey = randomBytes(32).toString('hex')
// The iPhone on the home Wi-Fi (Settings › Celular › Seu iPhone), once the app is ready.
let phone: ReturnType<typeof homePhone> | undefined

function startCore(workspace: Workspace): Runtime {
  const existing = cores.get(workspace.id)
  if (existing && existing.summary.status !== 'failed') return existing
  if (existing) {
    existing.browsers.quit()
    existing.child.kill()
    cores.delete(workspace.id)
  }
  const child = utilityProcess.fork(join(import.meta.dirname, 'core.js'), [], {
    serviceName: `tucano-core-${workspace.id}`,
    env: { ...process.env, TUCANO_DATA: workspace.dataDir, TUCANO_INSTALL_DIR: dataDir(), TUCANO_WORKSPACE_ID: workspace.id, ...(workspace.isDefault ? {} : { TUCANO_WORKSPACE_LABEL: workspace.name }), TUCANO_DEFAULT_WORKSPACE: workspace.isDefault ? '1' : '0', TUCANO_THEME: registry.theme() ?? (workspace.isDefault ? '' : 'system'), TUCANO_WEBHOOK_PORT: String(workspace.webhookPort), TUCANO_GIT_PORT: String(workspace.gitPort), TUCANO_MCP_PORT: String(workspace.mcpPort), TUCANO_PACKAGED: app.isPackaged ? '1' : '0', TUCANO_RUNTIME: process.execPath, TUCANO_VERSION: app.getVersion(), TUCANO_WORKSPACES: String(registry.list().length), TUCANO_WHISPER: whisperDir(), TUCANO_WHATSAPP_BIN: whatsappBin(), TUCANO_LOCAL_KEY: localKey, TUCANO_LOCALE: systemLocale ?? '', ...(systemProxy ? { TUCANO_SYSTEM_PROXY: systemProxy } : {}) }
  })
  let resolve!: () => void
  let reject!: (e: Error) => void
  const ready = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  // Background startup errors are visible in the switcher, not unhandled rejections.
  void ready.catch(() => {})
  const runtime: Runtime = { child, ready, busy: false, wikiFolder: '', summary: { id: workspace.id, name: workspace.name, isDefault: workspace.isDefault, paused: false, unread: 0, approvals: 0, status: 'starting' }, browsers: new Browsers((agentId, shown) => child.postMessage({ type: 'browser-shown', agentId, shown }), workspace.isDefault ? '' : `${workspace.id}-`, (agentId) => downloadsFolder(workspace.dataDir, agentId)) }
  cores.set(workspace.id, runtime)
  const timer = setTimeout(() => {
    reject(new Error(L('main.index.workspaceTookTooLongToStart')))
    runtime.summary.status = 'failed'
    publishWorkspaces()
    child.kill()
  }, 90_000)
  phone?.coreStarted(workspace.id, child)
  child.on('message', (msg: CoreRequest) => {
    if (phone?.fromCore(msg as { type?: string; id?: string })) return
    if (msg.type === 'ready') {
      clearTimeout(timer)
      const theme = registry.theme()
      if (theme) child.postMessage({ type: 'workspace-theme', theme })
      runtime.summary.status = 'ready'
      resolve()
      publishWorkspaces()
      if (workspace.isDefault) lendTo()
    } else if (msg.type === 'workspace-summary') {
      registry.rename(workspace.id, msg.name)
      runtime.summary = { ...runtime.summary, name: msg.name || runtime.summary.name, paused: msg.paused, unread: msg.unread, approvals: msg.approvals }
      publishWorkspaces()
    } else handleCore(child, msg, workspace, runtime)
  })
  child.on('exit', (code) => {
    console.error(`[main] core of workspace ${workspace.id} exited with code ${code}`)
    clearTimeout(timer)
    if (cores.get(workspace.id) !== runtime) return // replaced by a new one already
    reject(new Error(`Workspace core exited (${code})`))
    runtime.summary.status = 'failed'
    runtime.busy = false
    runtime.browsers.quit()
    syncBusy()
    if (!quitting) publishWorkspaces()
    // The one on screen: the window says so. Reloading the page connects again, and connecting starts a new core.
    if (!quitting && registry.selected().id === workspace.id && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('core:down')
  })
  return runtime
}

// The proxy in the system's network settings (or its PAC), which Node in the core never asks about:
// Chromium resolves it here, once, and each core gets it (src/core/network.ts). A slow PAC doesn't
// hold the launch up for more than a moment.
let systemProxy = ''
let systemProxyRead: Promise<void> = Promise.resolve()
async function readSystemProxy(): Promise<void> {
  try {
    const answer = await Promise.race([session.defaultSession.resolveProxy('https://api.github.com/'), new Promise<string>((r) => setTimeout(() => r('DIRECT'), 1500))])
    systemProxy = proxyFromPac(answer) ?? ''
  } catch (e) {
    console.error('[main] system proxy', e)
  }
}

// The workspace on screen starts first; the others follow it one at a time, a few seconds
// apart, so they don't all run their login shell and check every harness at once.
function startWorkspaces(): void {
  const first = registry.selected()
  const rest = registry.list().filter((w) => w.id !== first.id)
  void startCore(first).ready.catch(() => {}).then(async () => {
    for (const w of rest) {
      await new Promise((r) => setTimeout(r, 5_000))
      if (quitting) return
      if (registry.list().some((x) => x.id === w.id)) startCore(w) // not deleted meanwhile
    }
  })
}

type CoreRequest =
  | { type: 'theme'; theme: Settings['theme']; initial?: boolean }
  | { type: 'ready' }
  | { type: 'usage-pending'; any: boolean }
  | { type: 'usage-flushed' }
  | { type: 'workspace-summary'; name: string; paused: boolean; unread: number; approvals: number }
  | { type: 'workspace-cleaned'; agentIds?: string[]; error?: string }
  | { type: 'workspace-duplicated'; error?: string }
  | { type: 'workspace-paused'; error?: string }
  | { type: 'workspace-renamed'; error?: string }
  | { type: 'wiki-relocated'; error?: string }
  | { type: 'secret'; id: string; op: 'encrypt' | 'decrypt'; data: string }
  | { type: 'open'; url: string }
  | { type: 'open_path'; path: string }
  | { type: 'open_local'; path: string; how: 'open' | 'reveal' }
  | { type: 'save_artifact'; path: string }
  | { type: 'wiki_dir'; path: string }
  | { type: 'doc-file-result'; id: string; data: { path: string } | null }
  | { type: 'notify'; title: string; body: string; conversationId?: string; threadId?: string; messageId?: string; kind?: 'approval' | 'question' | 'done'; page?: 'skills'; sound?: boolean }
  | { type: 'login_item'; open: boolean }
  | { type: 'dock'; hide: boolean }
  | { type: 'holiday'; on: boolean }
  | { type: 'busy'; busy: boolean }
  | { type: 'lang'; lang: Lang }
  | { type: 'node'; info: NodeInfo; device?: string }
  | { type: 'node-folder-result'; id: string; error?: string }
  | { type: 'screenshot'; id: string; url: string; width: number; height: number; fullPage: boolean }
  | { type: 'shrink'; id: string; data: string; bytes: number; side: number }
  | { type: 'icons'; id: string; paths: string[] }
  | { type: 'browser'; id: string; agentId: string; op: BrowserOp; args?: Record<string, unknown> }

// The app's page: the dev server while developing, the built index.html otherwise.
const APP_PAGE = process.env['ELECTRON_RENDERER_URL'] ?? pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).toString()

// Only the app's own page, in the app's window, talks to main: never a page that window
// was somehow taken to, nor a frame inside it. Its bridge reaches the core.
function fromApp(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame
  const ok = !!frame && frame === event.sender.mainFrame && !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents && isAppPage(frame.url, APP_PAGE)
  if (!ok) console.error('[main] ignored a message from', frame?.url ?? 'a closed frame')
  return ok
}

// The conversation open in the window, so a notification about it can stay quiet.
let viewing: string | null = null
ipcMain.on('viewing', (e, id: unknown) => {
  if (!fromApp(e)) return
  viewing = typeof id === 'string' ? id : null
  cores.get(registry.selected().id)?.child.postMessage({ type: 'viewing', conversationId: viewing })
})

// The toucan's own sound, instead of the system's: a knock at the door when an agent needs
// you, two notes when the work is done. Never more than one at a time.
let chirpedAt = 0
const resource = (name: string): string => (app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'build', name))
// Dictation's whisper-cli, packed with the app (scripts/whisper.mjs); in development, the one built for this machine.
const whisperDir = (): string => (app.isPackaged ? join(process.resourcesPath, 'whisper') : join(app.getAppPath(), 'build', 'whisper', `${({ darwin: 'mac', win32: 'win' } as Record<string, string>)[process.platform] ?? process.platform}-${process.arch}`))
// The program that links a WhatsApp number (scripts/whatsapp-link.mjs), packed with the app; in development, this machine's build.
const whatsappBin = (): string => join(app.isPackaged ? join(process.resourcesPath, 'whatsapp') : join(app.getAppPath(), 'build', 'whatsapp', `${({ darwin: 'mac', win32: 'win' } as Record<string, string>)[process.platform] ?? process.platform}-${process.arch}`), process.platform === 'win32' ? 'tucano-whatsapp.exe' : 'tucano-whatsapp')
// Tucano na tela's program (native/screen): Swift on a Mac, Go elsewhere (scripts/screen-helper.mjs).
const screenBin = (): string => join(app.isPackaged ? join(process.resourcesPath, 'screen') : join(app.getAppPath(), 'build', 'screen', `${({ darwin: 'mac', win32: 'win' } as Record<string, string>)[process.platform] ?? process.platform}-${process.arch}`), process.platform === 'win32' ? 'tucano-screen.exe' : 'tucano-screen')
// The system's own player: afplay on a Mac; on Windows .NET's SoundPlayer, with nothing
// to install; on Linux PipeWire's or PulseAudio's, else ALSA's.
const player = ((): ((file: string) => [string, string[]]) | null => {
  if (process.platform === 'darwin') return (f) => ['afplay', ['-v', '0.7', f]]
  if (process.platform === 'win32') return (f) => ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(New-Object Media.SoundPlayer '${f.replace(/'/g, "''")}').PlaySync()`]]
  if (process.platform !== 'linux') return null
  if (onPath('pw-play')) return (f) => ['pw-play', ['--volume=0.7', f]]
  if (onPath('paplay')) return (f) => ['paplay', ['--volume=45875', f]]
  if (onPath('aplay')) return (f) => ['aplay', ['-q', f]]
  return null
})()
function chirp(sound: 'chama' | 'pronto'): void {
  if (launch.qa) return
  if (!player || Date.now() - chirpedAt < 1500) return
  chirpedAt = Date.now()
  const [bin, args] = player(join(resource('sounds'), `tucano-${sound}.wav`))
  execFile(bin, args, { windowsHide: true }, () => {})
}

// While an agent is replying, the Mac doesn't go to sleep on its own (closing the lid still does).
let awakeBlocker: number | null = null
function syncBusy(): void {
  const busy = [...cores.values()].some((r) => r.busy)
  if (busy && awakeBlocker === null) awakeBlocker = powerSaveBlocker.start('prevent-app-suspension')
  else if (!busy && awakeBlocker !== null) {
    powerSaveBlocker.stop(awakeBlocker)
    awakeBlocker = null
  }
}

// Opening at login: the system's login items on a Mac; on Linux a desktop entry in
// ~/.config/autostart (an AppImage starts from wherever the person keeps it).
function openAtLogin(open: boolean): void {
  if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: open })
  const file = autostartFile()
  try {
    if (!open) return rmSync(file, { force: true })
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, autostartEntry(process.env['APPIMAGE'] ?? process.execPath))
  } catch (e) {
    console.error('[main] autostart', e)
  }
}

// On Linux and Windows, closing the window keeps the app running (routines, triggers,
// Telegram), as the Dock does on a Mac; the tray icon brings it back or quits it. A desktop
// without a tray (plain GNOME) reopens it from the app menu: a second launch shows it.
// A Mac gets the icon in the menu bar too: with a Tucano on a server, it's the shortest way
// to put that server's channels on screen without going through the Dock.
let tray: Tray | null = null
let quitting = false
let toldStillOpen = false
function trayIcon(): NativeImage {
  const icon = nativeImage.createFromPath(resource('tray.png'))
  // The menu bar is 18 pt tall: drawn at twice that, so it stays sharp on a Retina screen.
  if (process.platform === 'darwin') return nativeImage.createFromBuffer(icon.resize({ width: 36, height: 36 }).toPNG(), { scaleFactor: 2 })
  // Windows draws tray icons at 16 px (scaled up on a high-DPI screen); Linux panels at 22.
  const size = process.platform === 'win32' ? 16 : 22
  return icon.resize({ width: size, height: size })
}
function setTray(): void {
  tray ??= new Tray(trayIcon())
  tray.setToolTip(NAME)
  tray.removeAllListeners('click')
  tray.removeAllListeners('right-click')
  tray.on('click', toggleWindow)
  // A Mac's menu bar icon would open its menu on any click: there, a click shows or hides the
  // window, and the menu waits for a right-click (or a Control-click), made then, so it's current.
  if (process.platform !== 'darwin') return tray.setContextMenu(trayMenu())
  tray.on('right-click', () => tray?.popUpContextMenu(trayMenu()))
}
function trayMenu(): Menu {
  return Menu.buildFromTemplate([
    { label: L('main.index.openName', { name: NAME }), click: () => showWindow() },
    ...(servers.list().length ? [{ type: 'separator' as const }, ...servers.windowsMenu()] : []),
    ...(process.platform === 'darwin'
      ? [{ type: 'separator' as const }, { label: L('main.index.showInDock'), type: 'checkbox' as const, checked: !menuBarOnly, click: (item: Electron.MenuItem) => askMenuBarOnly(!item.checked) }]
      : []),
    { type: 'separator' },
    { label: L('main.index.quitName', { name: NAME }), click: () => app.quit() }
  ])
}
// A click in a Mac's menu bar doesn't take the focus from the app in front: the window in front
// goes away, as a second click on a menu bar icon closes what the first opened. Anywhere else,
// and on Linux and Windows, it comes back.
function toggleWindow(): void {
  const win = mainWindow
  if (process.platform === 'darwin' && win && !win.isDestroyed() && win.isVisible() && win.isFocused()) return win.hide()
  showWindow()
}

// Settings › General › Menu bar: on a Mac, Tucano can live in the menu bar only, out of the Dock
// (and out of ⌘Tab); the toucan up there brings the window back.
let menuBarOnly = false
function setDock(hide: boolean): void {
  if (process.platform !== 'darwin' || !app.dock) return
  menuBarOnly = hide
  if (hide) app.dock.hide()
  else void app.dock.show()
}
// Christmas (shared/holiday.ts): the Dock's toucan wears the hat while the season lasts and the
// default workspace's switch is on. Checked again every hour, so it comes off on January 7th.
let holidayWanted = false
let holidayIcon = false
let holidayTimer: ReturnType<typeof setInterval> | undefined
function setHolidayIcon(on: boolean): void {
  if (process.platform !== 'darwin' || !app.dock) return
  holidayWanted = on
  const apply = (): void => {
    const wear = holidayWanted && isHolidaySeason(new Date())
    if (wear === holidayIcon) return
    const image = nativeImage.createFromPath(resource(wear ? 'icon-natal.png' : 'icon.png'))
    if (image.isEmpty()) return
    app.dock?.setIcon(image)
    holidayIcon = wear
  }
  apply()
  holidayTimer ??= setInterval(apply, 60 * 60 * 1000)
}
// The tray's Show in Dock: the setting is the default workspace's, so its core keeps it and says
// so back (a 'dock' message), the way the switch in Settings does.
function askMenuBarOnly(on: boolean): void {
  const home = registry.list().find((w) => w.isDefault)
  const core = home && cores.get(home.id)
  if (core) core.child.postMessage({ type: 'menu-bar-only', on })
  else setDock(on)
}
// Linux shows a notification with the icon it's given (a Mac uses the app's own).
// Use the 64 px tray icon: libnotify sends the bitmap as raw RGBA in the D-Bus
// image-data hint, and the 1024 px app icon (~4 MiB) makes Notification.show()
// block the main process for seconds on some notification servers.
const noteIcon = (): { icon?: string } => (process.platform === 'linux' ? { icon: resource('tray.png') } : {})
function stillOpen(): void {
  if (launch.qa || process.platform === 'darwin' || quitting || toldStillOpen || !Notification.isSupported()) return
  toldStillOpen = true
  new Notification({
    ...noteIcon(),
    title: L('main.index.nameIsStillOpen', { name: NAME }),
    body:
      process.platform === 'win32'
        ? L('main.index.routinesKeepRunningToGet')
        : L('main.index.routinesKeepRunningToGet2'),
    silent: true
  }).show()
}

// Things the core can't do itself: the OS keychain, the browser, notifications.
const batches = new NotificationBatch()
// What the default workspace's core last said this computer lends, and the folders asked of it, until it answers.
let nodeNow: (NodeInfo & { device?: string }) | undefined
const folderAsks = new Map<string, (error?: string) => void>()

function handleCore(child: UtilityProcess, msg: CoreRequest, workspace: Workspace, runtime: Runtime): void {
  // Usage data waiting to leave (src/core/usage-telemetry.ts): quitting gives it a second.
  if (msg.type === 'usage-pending') return void (runtime.usagePending = msg.any)
  if (msg.type === 'usage-flushed') return void runtime.usageFlushed?.()
  // What this computer lends, as it changes: the pages of the servers it is lent to show it (Settings › Computer there).
  if (msg.type === 'node') {
    if (!workspace.isDefault) return
    nodeNow = { ...msg.info, ...(msg.device ? { device: msg.device } : {}) }
    return servers.tell('server:lending', null)
  }
  if (msg.type === 'node-folder-result') {
    folderAsks.get(msg.id)?.(msg.error)
    return void folderAsks.delete(msg.id)
  }
  if (msg.type === 'theme') {
    // Adopt the default workspace's old preference once. Other startup events
    // and stale workspace snapshots must never overwrite the app preference.
    if (msg.initial && (!workspace.isDefault || registry.theme() !== undefined)) return
    registry.setTheme(msg.theme)
    applyTheme()
    for (const core of cores.values()) if (core.summary.status !== 'failed') core.child.postMessage({ type: 'workspace-theme', theme: msg.theme })
  } else if (msg.type === 'secret') {
    try {
      // Linux without an open keyring falls back to a fixed key, or to nothing: Tucano keeps no
      // secret that way, and says what to do.
      if (process.platform === 'linux' && (!safeStorage.isEncryptionAvailable() || ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())))
        throw new Error(
          L('main.index.thisLinuxHasNoKeyringOpen')
        )
      if (!safeStorage.isEncryptionAvailable())
        throw new Error(
          process.platform === 'darwin'
            ? L('main.index.tucanoCouldntUseTheMacos')
            : process.platform === 'win32'
              ? L('main.index.tucanoCouldntUseWindowsData')
              : L('main.index.tucanoCouldntUseTheSystems')
        )
      let data: string
      if (msg.op === 'encrypt') data = safeStorage.encryptString(msg.data).toString('base64')
      else {
        try {
          data = safeStorage.decryptString(Buffer.from(msg.data, 'base64'))
        } catch (e) {
          // Saved under another key (the system's changed, or the data came from another computer).
          console.error('[main] decrypt', e)
          throw new Error(L('main.index.iCouldntOpenTheSavedCredentials'))
        }
      }
      child.postMessage({ type: 'secret-result', id: msg.id, data })
    } catch (e) {
      child.postMessage({ type: 'secret-result', id: msg.id, error: e instanceof Error ? e.message : String(e) })
    }
  } else if (msg.type === 'open') {
    if (/^https?:\/\//.test(msg.url)) void shell.openExternal(msg.url)
  } else if (msg.type === 'open_local') {
    // Never openPath on what isn't a folder or a PDF: that would run an app or a script.
    if (msg.how === 'open') void shell.openPath(msg.path)
    else shell.showItemInFolder(msg.path)
  } else if (msg.type === 'save_artifact') {
    // Only a file of what the agents showed, copied to where the person picks (Downloads to start).
    const path = normalize(msg.path)
    if (!path.startsWith(join(workspace.dataDir, 'artifacts') + sep)) return
    const ask = { defaultPath: join(app.getPath('downloads'), basename(path)) }
    void (mainWindow ? dialog.showSaveDialog(mainWindow, ask) : dialog.showSaveDialog(ask))
      .then((r) => (r.canceled || !r.filePath ? undefined : copyFile(path, r.filePath)))
      .catch((e) => console.error('[main] save artifact', e))
  } else if (msg.type === 'wiki_dir') {
    runtime.wikiFolder = normalize(msg.path)
  } else if (msg.type === 'doc-file-result') {
    docWaits.get(msg.id)?.(msg.data)
  } else if (msg.type === 'open_path') {
    // Only folders the app keeps (an agent's computer, the backups), never an arbitrary path.
    const path = normalize(msg.path)
    const wikiFolder = runtime.wikiFolder
    if (path.startsWith(join(workspace.dataDir, 'computers') + sep) || path === join(workspace.dataDir, 'backups') || (!!wikiFolder && (path === wikiFolder || path.startsWith(join(wikiFolder, 'fontes', 'arquivos') + sep)))) void shell.openPath(path)
  } else if (msg.type === 'notify') {
    phone?.notify(workspace.id, msg)
    // Already looking at that conversation: nothing to tell.
    if (registry.selected().id === workspace.id && msg.conversationId && msg.conversationId === viewing && mainWindow?.isFocused()) return
    const deliver = (count: number): void => {
      if (cores.get(workspace.id) !== runtime) return
      if (registry.selected().id === workspace.id && msg.conversationId && msg.conversationId === viewing && mainWindow?.isFocused()) return
      const sound = chirpOf(msg.kind, msg.sound)
      if (sound) chirp(sound)
      if (launch.qa || !Notification.isSupported()) return
      const body = count > 1 ? L('main.index.batch', { count }) + ' · ' + msg.body : msg.body
      const n = new Notification({ title: msg.title, body, silent: true, ...noteIcon() })
      n.on('click', () => { void switchWorkspace(workspace.id).then(() => showWindow(msg.conversationId, msg.page, msg.threadId, msg.messageId)).catch(console.error) })
      n.show()
    }
    // Questions and approvals are time-sensitive. Only batch ordinary completions.
    if (msg.kind === 'done' && msg.conversationId) batches.add(JSON.stringify([workspace.id, msg.conversationId, msg.threadId]), deliver)
    else deliver(1)
  } else if (msg.type === 'dock') {
    if (workspace.isDefault) setDock(msg.hide)
  } else if (msg.type === 'holiday') {
    if (workspace.isDefault) setHolidayIcon(msg.on)
  } else if (msg.type === 'busy') {
    runtime.busy = msg.busy
    syncBusy()
  } else if (msg.type === 'lang') {
    if (registry.selected().id !== workspace.id) return
    setLang(msg.lang)
    setMenu()
  } else if (msg.type === 'login_item') {
    // Only the installed app: in dev this would register the bare Electron binary.
    if (app.isPackaged && workspace.isDefault) openAtLogin(msg.open)
  } else if (msg.type === 'browser') {
    runtime.browsers.run(msg.agentId, msg.op, msg.args).then(
      (data) => child.postMessage({ type: 'browser-result', id: msg.id, data }),
      (e: unknown) => child.postMessage({ type: 'browser-result', id: msg.id, error: e instanceof Error ? e.message : String(e) })
    )
  } else if (msg.type === 'icons') {
    // The apps' own icons, small, for the picker of the apps an agent may use.
    // The system's own thumbnail of an app bundle is its real icon (getFileIcon gives a generic one for bundles on a Mac).
    const icon = (p: string): Promise<string> =>
      nativeImage.createThumbnailFromPath(p, { width: 64, height: 64 }).then((i) => (i.isEmpty() ? Promise.reject(new Error('empty')) : i.toDataURL())).catch(() => app.getFileIcon(p, { size: 'normal' }).then((i) => i.toDataURL(), () => ''))
    void Promise.all(msg.paths.map(icon))
      .then((urls) => child.postMessage({ type: 'icons-result', id: msg.id, data: Object.fromEntries(msg.paths.map((p, i) => [p, urls[i]])) }))
  } else if (msg.type === 'screenshot') {
    screenshot(msg).then(
      (png) => child.postMessage({ type: 'screenshot-result', id: msg.id, data: png.toString('base64') }),
      (e: unknown) => child.postMessage({ type: 'screenshot-result', id: msg.id, error: e instanceof Error ? e.message : String(e) })
    )
  } else if (msg.type === 'shrink') {
    let small: Buffer | undefined
    try {
      small = shrinkPicture(nativeImage.createFromBuffer(Buffer.from(msg.data, 'base64')), { bytes: msg.bytes, side: msg.side })
    } catch (e) {
      console.error('[main] shrink', e)
    }
    child.postMessage({ type: 'screenshot-result', id: msg.id, data: small?.toString('base64') ?? '' })
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// Loads the page in a hidden window with its own throwaway session (no cookies
// from anything else) and captures it.
async function screenshot(o: { url: string; width: number; height: number; fullPage: boolean }): Promise<Buffer> {
  if (!/^https?:\/\//.test(o.url)) throw new Error(L('main.index.onlyHttpAndHttpsAddresses'))
  const win = new BrowserWindow({
    show: false,
    ...(launch.qa ? { focusable: false, skipTaskbar: true } : {}),
    width: o.width,
    height: o.height,
    useContentSize: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'screenshots' }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  try {
    await Promise.race([win.loadURL(o.url), wait(30_000).then(() => Promise.reject(new Error(L('main.index.pageDidntLoadIn30SCheckThe'))))])
    await wait(1200) // fonts, charts and client-side rendering
    if (o.fullPage) {
      const h = Number(await win.webContents.executeJavaScript('Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)'))
      if (h > o.height) {
        win.setContentSize(o.width, Math.min(h, 6000))
        await wait(600)
      }
    }
    return (await win.webContents.capturePage()).toPNG()
  } finally {
    win.destroy()
  }
}

// tucano://doc/<id>/<name>[?v=<n>]: a document of Documentos. Only the core knows where it is (the folders' names make its
// path), so it is asked; it answers null for one that is missing or that the window's person (the owner) may not see.
const docWaits = new Map<string, (found: { path: string } | null) => void>()
function serveDoc(u: URL): Promise<Response> {
  const notFound = (): Response => new Response('not found', { status: 404 })
  const id = u.pathname.slice(1).split('/')[0] ?? ''
  const runtime = cores.get(registry.selected().id)
  if (!/^[0-9a-f-]{36}$/.test(id) || !runtime) return Promise.resolve(notFound())
  const v = Number(u.searchParams.get('v')) || undefined
  const reqId = randomBytes(8).toString('hex')
  return new Promise<{ path: string } | null>((resolveFile) => {
    const timer = setTimeout(() => (docWaits.delete(reqId), resolveFile(null)), 10_000)
    docWaits.set(reqId, (found) => (clearTimeout(timer), docWaits.delete(reqId), resolveFile(found)))
    runtime.child.postMessage({ type: 'doc-file', id: reqId, doc: id, ...(v ? { v } : {}) })
  }).then((found) => {
    const file = found ? normalize(found.path) : ''
    if (!file.startsWith(resolve(join(registry.selected().dataDir, 'documents')) + sep)) return notFound()
    return net.fetch(pathToFileURL(file).toString()).then((r) => {
      const headers = new Headers(r.headers)
      headers.set('Content-Security-Policy', 'sandbox allow-scripts allow-popups') // a web page someone kept runs in a sandbox, as an agent's does
      return new Response(r.body, { status: r.status, headers })
    })
  })
}

// A mini-app's page (src/core/mini-apps.ts), with Tucano's kit around it: no origin, no network, no popups.
function serveMiniApp(u: URL): Response {
  const [id = '', name = ''] = u.pathname.slice(1).split('/')
  if (!/^[0-9a-f-]{36}$/.test(id) || name !== 'index.html') return new Response('not found', { status: 404 })
  let page: string
  try {
    page = readFileSync(join(registry.selected().dataDir, 'apps', id, 'index.html'), 'utf8')
  } catch {
    return new Response('not found', { status: 404 })
  }
  return new Response(wrapMiniApp(page), { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': MINI_APP_CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } })
}

function serveArtifact(req: Request): Promise<Response> | Response {
  const u = new URL(req.url)
  if (u.host === 'doc') return serveDoc(u)
  if (u.host === 'app') return serveMiniApp(u)
  if (u.host === 'local') {
    // A file the core checked and signed for the window: see resolveLocal.
    const signed = verifyLocalUrl(localKey, u)
    // Read from one descriptor, checked to be the very file that was signed: an agent can't put a
    // link in its place after the core looked at it.
    const opened = signed && openSigned(signed)
    if (!signed || !opened) return new Response('not found', { status: 404 })
    return localResponse(req, opened, localType(signed.path))
  }
  const [id = '', name = ''] = u.pathname.slice(1).split('/')
  const dir = join(registry.selected().dataDir, 'artifacts', id)
  const file = normalize(join(dir, decodeURIComponent(name)))
  if (u.host !== 'artifact' || !/^[0-9a-f-]{36}$/.test(id) || !file.startsWith(dir + sep)) return new Response('not found', { status: 404 })
  return net.fetch(pathToFileURL(file).toString()).then((r) => {
    const headers = new Headers(r.headers)
    // A page an agent made runs scripts, but in a sandbox with no access to the app.
    headers.set('Content-Security-Policy', 'sandbox allow-scripts allow-popups')
    return new Response(r.body, { status: r.status, headers })
  })
}

// Each page load asks for a port; one end goes to the core, the other to the page.
ipcMain.on('core:connect', async (event) => {
  if (!fromApp(event)) return
  await systemProxyRead
  const workspace = registry.selected()
  const runtime = startCore(workspace)
  try { await runtime.ready } catch { return }
  if (event.sender.isDestroyed() || registry.selected().id !== workspace.id) return
  const { port1, port2 } = new MessageChannelMain()
  runtime.child.postMessage(null, [port1])
  event.sender.postMessage('core:port', null, [port2])
})

let switching = false
async function switchWorkspace(id: string): Promise<void> {
  if (id === registry.selected().id) return // already on screen: nothing to reload
  if (switching) throw new Error(L('main.index.waitForTheWorkspaceSwitch'))
  switching = true
  try {
    const workspace = registry.get(id)
    await startCore(workspace).ready
    cores.get(registry.selected().id)?.child.postMessage({ type: 'viewing', conversationId: null })
    registry.select(id)
    viewing = null
    mainWindow?.reload()
  } finally { switching = false }
}

function trustedWorkspaceRequest(event: Electron.IpcMainInvokeEvent): void {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Not the app window')
}
function requestWorkspace(runtime: Runtime, request: object, response: 'workspace-cleaned' | 'workspace-duplicated' | 'workspace-paused' | 'workspace-renamed' | 'wiki-relocated'): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('Workspace operation timed out')) }, 180_000)
    const onExit = (): void => { cleanup(); reject(new Error('Workspace stopped before the operation finished')) }
    const onMessage = (msg: CoreRequest): void => {
      if (msg.type !== response) return
      cleanup()
      if (msg.error) reject(new Error(msg.error))
      else resolve('agentIds' in msg ? msg.agentIds ?? [] : [])
    }
    const cleanup = (): void => { clearTimeout(timer); runtime.child.removeListener('message', onMessage); runtime.child.removeListener('exit', onExit) }
    runtime.child.on('message', onMessage)
    runtime.child.once('exit', onExit)
    runtime.child.postMessage(request)
  })
}
// Seu iPhone (home-phone.ts): on or off, and a one-time code for the QR.
ipcMain.handle('home-phone:state', (event) => (fromApp(event) ? phone?.state() : undefined))
ipcMain.handle('home-phone:set', (event, on: unknown) => (fromApp(event) && typeof on === 'boolean' ? phone?.set(on) : undefined))
ipcMain.handle('home-phone:code', (event) => (fromApp(event) ? phone?.code() : undefined))
ipcMain.handle('workspaces:list', (event) => { trustedWorkspaceRequest(event); return workspaceList() })
// A workspace's own picture, kept in its registry entry so a backup carries it. The registry's
// setter validates the image and the address again, whatever the page sends.
ipcMain.handle('workspaces:setPicture', (event, id: unknown, picture: unknown) => {
  trustedWorkspaceRequest(event)
  if (typeof id !== 'string' || typeof picture !== 'string') throw new Error('Invalid workspace picture request')
  registry.setPicture(id, picture)
  publishWorkspaces()
})
ipcMain.handle('workspaces:pause', async (event, paused: unknown, id?: unknown) => {
  trustedWorkspaceRequest(event)
  if (switching) throw new Error('Wait for the workspace operation')
  if (typeof paused !== 'boolean' || (id !== undefined && typeof id !== 'string')) throw new Error('Invalid workspace pause request')
  const targets = typeof id === 'string' ? [registry.get(id)] : registry.list()
  switching = true
  try {
    const results = await Promise.allSettled(targets.map(async (w) => {
      const runtime = cores.get(w.id)
      // Pausing must never start a failed core and accidentally fire its jobs.
      if (!runtime || runtime.summary.status === 'failed') throw new Error('Workspace is unavailable')
      await runtime.ready
      await requestWorkspace(runtime, { type: 'workspace-pause', paused }, 'workspace-paused')
    }))
    const failed = targets.filter((_w, index) => results[index]!.status === 'rejected')
    if (failed.length) throw new Error(L('main.index.couldNotUpdatePauseState', { failed: failed.map((w) => w.name).join(', ') }))
  } finally { switching = false }
})
// The name is that workspace's own setting (Settings › General), so its core keeps it, on screen or not;
// the summary it sends back brings the new name to the registry and to every list.
ipcMain.handle('workspaces:rename', async (event, id: unknown, name: unknown) => {
  trustedWorkspaceRequest(event)
  if (typeof id !== 'string' || typeof name !== 'string') throw new Error('Invalid workspace name request')
  if (!name.trim() || name.trim().length > 120) throw new Error(L('main.index.giveTheWorkspaceANameUpTo'))
  const runtime = cores.get(registry.get(id).id)
  if (!runtime || runtime.summary.status === 'failed') throw new Error('Workspace is unavailable')
  await runtime.ready
  await requestWorkspace(runtime, { type: 'workspace-rename', name: name.trim() }, 'workspace-renamed')
})
ipcMain.handle('workspaces:switch', async (event, id: unknown) => {
  trustedWorkspaceRequest(event)
  if (typeof id !== 'string') throw new Error('Invalid workspace')
  await switchWorkspace(id)
})
ipcMain.handle('workspaces:create', async (event, name?: unknown) => {
  trustedWorkspaceRequest(event)
  if (switching) throw new Error('Wait for the workspace switch')
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 120)) throw new Error(L('main.index.giveTheWorkspaceANameUpTo'))
  const workspace = registry.create(typeof name === 'string' ? name.trim() : undefined)
  startCore(workspace)
  await switchWorkspace(workspace.id)
})
// `parts`: what comes along; unset, all of it.
ipcMain.handle('workspaces:duplicate', async (event, id: unknown, requestedName?: unknown, parts?: unknown) => {
  trustedWorkspaceRequest(event)
  if (switching) throw new Error('Wait for the workspace operation')
  if (typeof id !== 'string') throw new Error('Invalid workspace')
  if (requestedName !== undefined && (typeof requestedName !== 'string' || !requestedName.trim() || requestedName.trim().length > 120)) throw new Error(L('main.index.giveTheWorkspaceANameUpTo'))
  const source = registry.get(id)
  const carried = parts === undefined ? undefined : workspaceParts(parts)
  switching = true
  let target: Workspace | undefined
  try {
    const runtime = startCore(source)
    await runtime.ready
    const name = typeof requestedName === 'string' ? requestedName.trim() : suggestWorkspaceCopyName(source.name, registry.list().map((w) => w.name))
    target = registry.create(name)
    await requestWorkspace(runtime, { type: 'duplicate-workspace', targetDir: target.dataDir, name: target.name, ...(carried ? { parts: carried } : {}) }, 'workspace-duplicated')
    await startCore(target).ready
    // The picture goes with General settings, not on its own: an unchecked General leaves the copy
    // with the neutral tile, the same way it leaves the source's name and language behind.
    registry.copyPicture(source.id, target.id, carried)
    publishWorkspaces()
    return target.id
  } catch (error) {
    // Only remove a failed, newly generated copy, never the source workspace.
    if (target && !cores.has(target.id)) registry.deleteData(target.id)
    publishWorkspaces()
    throw error
  } finally { switching = false }
})
ipcMain.handle('workspaces:delete', async (event, id: unknown) => {
  trustedWorkspaceRequest(event)
  if (switching) throw new Error('Wait for the workspace switch')
  if (id !== undefined && typeof id !== 'string') throw new Error('Invalid workspace')
  const workspace = id === undefined ? registry.selected() : registry.get(id as string)
  if (workspace.isDefault) throw new Error(L('main.index.defaultWorkspaceCannotBe'))
  // Workspaces made with this one's wiki brought along use its folder: the wiki stays, moved to them.
  const inside = (p: string): boolean => p === workspace.dataDir || p.startsWith(workspace.dataDir + sep)
  const sharers = registry.list().filter((w) => w.id !== workspace.id && inside(cores.get(w.id)?.wikiFolder ?? ''))
  if (sharers.some((w) => cores.get(w.id)?.summary.status !== 'ready'))
    throw new Error(L('main.index.thisWorkspacesWikiIsAlso', { sharers: sharers.map((w) => `“${w.name}”`).join(', ') }))
  switching = true
  try {
    const answer = await dialog.showMessageBox(mainWindow!, {
      type: 'warning',
      title: L('main.index.deleteWorkspace'),
      message: L('main.index.deleteNameAndAllItsData', { name: workspace.name }),
      detail: L('main.index.conversationsAgentsMemories') +
        (sharers.length ? L('main.index.wikiStaysItsAlsoNameSAnd', { name: sharers[0]!.name }) : ''),
      buttons: [L('main.index.cancel'), L('main.index.deleteAllData')], defaultId: 0, cancelId: 0, noLink: true
    })
    if (answer.response !== 1) return
    const runtime = startCore(workspace)
    await runtime.ready
    const agentIds = await requestWorkspace(runtime, { type: 'delete-workspace' }, 'workspace-cleaned')
    for (const agentId of agentIds) await runtime.browsers.run(agentId, 'clear')
    runtime.browsers.quit()
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Workspace did not stop. Data has not been removed.')), 10_000)
      runtime.child.once('exit', () => { clearTimeout(timer); resolve() })
      if (!runtime.child.kill()) { clearTimeout(timer); reject(new Error('Could not stop workspace')) }
    })
    // Each wiki folder still in use moves to the first workspace using it, and they all follow it.
    for (const folder of new Set(sharers.map((w) => cores.get(w.id)!.wikiFolder))) {
      const using = sharers.filter((w) => cores.get(w.id)!.wikiFolder === folder)
      const to = join(using[0]!.dataDir, `wiki-${workspace.id.slice(-7)}`)
      renameSync(folder, to)
      try {
        for (const w of using) await requestWorkspace(cores.get(w.id)!, { type: 'wiki-relocate', path: to }, 'wiki-relocated')
      } catch (error) {
        renameSync(to, folder) // back where they all look for it; nothing is deleted
        throw error
      }
    }
    const active = registry.selected().id === workspace.id
    registry.deleteData(workspace.id)
    cores.delete(workspace.id)
    for (const w of registry.list()) startCore(w)
    if (active) { viewing = null; mainWindow?.reload() }
    else publishWorkspaces()
  } catch (error) {
    const runtime = cores.get(workspace.id)
    if (runtime) {
      runtime.summary.status = 'failed'
      runtime.child.kill()
      publishWorkspaces()
    }
    throw error
  } finally { switching = false }
})

// Brings the window back (closing it keeps the app and its routines running),
// optionally opening a conversation (and a thread in it).
// The app's own window; agents' browsers are windows too, hidden, and never count as it.
let mainWindow: BrowserWindow | null = null

function showWindow(conversationId?: string, page?: 'skills' | 'servers', threadId?: string, messageId?: string): void {
  if (launch.qa) return
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (!conversationId && !page) return
  servers.showLocal() // a conversation of this computer's: its Tucano on screen
  const go = (): void => (page ? win.webContents.send('navigate-page', page) : win.webContents.send('navigate', conversationId, threadId, messageId))
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', go)
  else go()
}

// New versions: the window shows when one is ready, and restarting puts it in.
const updates = new Updates((state) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update', state)
  // With a server on screen, its page is what the person sees: it says a version is ready too.
  servers.tell('server:update', state)
})
// "Enviar feedback": the app's window as it is, taken before the dialog opens over it. At most 1600
// pixels wide, a PNG, or a JPEG when the PNG would pass what the feedback bucket takes (core/feedback.ts).
ipcMain.handle('window:capture', async (e) => {
  if (!fromApp(e)) return null
  try {
    let image = await e.sender.capturePage()
    const { width } = image.getSize()
    if (width > 1600) image = image.resize({ width: 1600, quality: 'good' })
    const png = image.toPNG()
    if (png.length <= 2_500_000) return { type: 'image/png', data: png.toString('base64') }
    for (const quality of [80, 60, 40]) {
      const jpg = image.toJPEG(quality)
      if (jpg.length <= 2_500_000) return { type: 'image/jpeg', data: jpg.toString('base64') }
    }
    return null
  } catch (err) {
    console.error('[main] capture:', err instanceof Error ? err.message : err)
    return null
  }
})
ipcMain.handle('update:state', (e) => (fromApp(e) ? updates.get() : null))

// Omarchy: the window may follow the desktop's colours (src/main/omarchy.ts). It's this
// computer's choice, kept in workspaces.json beside light/dark, so every workspace shows it
// and a server's page, which is someone else's computer, never does.
let omarchy: OmarchyTheme | null = null
// The colours the window takes: none while not following, or with a theme that has none.
const followedOmarchy = (): OmarchyPalette | null => (registry.omarchy() ? (omarchy?.palette ?? null) : null)
const omarchyState = (): OmarchyState | null => (omarchy ? { ...omarchy, on: registry.omarchy() } : null)
// What the window shows before the page draws, so a dark desktop doesn't flash cream.
function windowBackground(): string {
  return followedOmarchy()?.background ?? (nativeTheme.shouldUseDarkColors ? '#121110' : '#f3f0ea')
}
// Electron's light/dark (scrollbars, menus, the page's prefers-color-scheme): the Omarchy
// theme's own side while following it, the person's choice otherwise.
function applyTheme(): void {
  const source = followedOmarchy()?.mode ?? registry.theme() ?? 'system'
  if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(windowBackground())
}
function publishOmarchy(): void {
  applyTheme()
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('omarchy', omarchyState())
}
ipcMain.handle('omarchy:state', (e) => (fromApp(e) ? omarchyState() : null))
// Asked once by the preload, before the page draws, so it starts in the theme's colours.
ipcMain.on('omarchy:initial', (e) => {
  e.returnValue = fromApp(e) ? omarchyState() : null
})
ipcMain.handle('omarchy:set', (e, on: unknown) => {
  if (!fromApp(e) || typeof on !== 'boolean' || !omarchy) return null
  registry.setOmarchy(on)
  publishOmarchy()
  return omarchyState()
})
ipcMain.on('update:check', (e) => fromApp(e) && updates.check())
ipcMain.on('update:install', (e) => {
  if (!fromApp(e)) return
  // A reply in progress would be cut off: the person decides.
  if (awakeBlocker !== null && mainWindow && !mainWindow.isDestroyed()) {
    const answer = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: [L('main.index.restartNow'), L('main.index.later')],
      defaultId: 1,
      cancelId: 1,
      message: L('main.index.agentIsStillWorking'),
      detail: L('main.index.restartingNowStopsWhatIt')
    })
    if (answer !== 0) return
  }
  updates.install()
})
// The same from a server's page (src/preload/server.ts), which shows the app's updates while it is
// on screen. It reads the state and asks for a look; restarting is always asked of the person
// here, so a server can't restart this app on its own word.
const fromServer = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => {
  const frame = e.senderFrame
  return !!frame && frame === e.sender.mainFrame && !!servers.serverOf(e.sender, frame.url)
}
ipcMain.handle('server:update-state', (e) => (fromServer(e) ? updates.get() : null))
ipcMain.on('server:update-check', (e) => fromServer(e) && updates.check())
ipcMain.on('server:update-install', (e) => {
  const state = updates.get()
  if (!fromServer(e) || state.status !== 'ready' || !mainWindow || mainWindow.isDestroyed()) return
  const answer = dialog.showMessageBoxSync(mainWindow, {
    type: 'question',
    buttons: [L('main.index.restartNow'), L('main.index.later')],
    defaultId: 0,
    cancelId: 1,
    message: L('main.index.restartToInstallTucano', { next: state.next ?? '' }).replace(' ?', '?'),
    detail:
      awakeBlocker !== null
        ? L('main.index.agentOnThisComputerIsStill')
        : L('main.index.appClosesAndOpensAgainOn')
  })
  if (answer === 0) updates.install()
})

// The Mac's folder picker, for a folder lent to an agent's computer. The core checks the choice.
// `start`: where it opens, from the home folder (".hermes"); `hidden`: show folders starting with a dot.
ipcMain.handle('pick-folder', async (event, o?: { start?: string; hidden?: boolean }) => {
  if (!fromApp(event)) return null
  const win = BrowserWindow.fromWebContents(event.sender)
  const start = typeof o?.start === 'string' ? resolve(homedir(), o.start) : undefined
  const opts = {
    title: L('main.index.chooseAFolder'),
    buttonLabel: L('main.index.choose'),
    properties: (o?.hidden ? ['openDirectory', 'showHiddenFiles'] : ['openDirectory']) as ('openDirectory' | 'showHiddenFiles')[],
    ...(start && existsSync(start) ? { defaultPath: start } : {})
  }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return r.canceled ? null : (r.filePaths[0] ?? null)
})

// "Paste image": the picture sitting on the system clipboard, handed to the page so a connector can
// wear it. The page shrinks it to the same 96 px icon a picked file becomes; an empty clipboard, or one
// holding text, comes back as null.
ipcMain.handle('image:fromClipboard', async (event) => {
  if (!fromApp(event)) return null
  const items = await clipboard.read().catch(() => [])
  for (const item of items) {
    const mime = item.types.find((t) => t.startsWith('image/'))
    if (!mime) continue
    // getType hands back a Blob for every MIME type but a bookmark, which an image is never.
    const blob = await item.getType(mime)
    if (!(blob instanceof Blob) || !blob.size) continue
    return { mime, data: Buffer.from(await blob.arrayBuffer()).toString('base64') }
  }
  return null
})

// A picture right-clicked in a conversation: saved where the person says, or taken to the clipboard.
// The page names it by the URL it was shown from; the bytes are read here (src/main/image-bytes.ts),
// so a page never gets to ask for a file of its choosing.
// A picture a reply links to on this computer, signed for the window by the core (src/core/local-paths).
const localImagePath = (url: string): string | null => {
  try {
    return verifyLocalUrl(localKey, new URL(url))?.path ?? null
  } catch {
    return null
  }
}
const imageBytes = (url: unknown): Promise<Buffer | null> =>
  typeof url === 'string' && url.length <= 8192
    ? imageBytesOf(url, (u) => artifactImagePath(registry.selected().dataDir, u) ?? localImagePath(u))
    : Promise.resolve(null)

ipcMain.handle('image:save', async (event, arg: unknown) => {
  if (!fromApp(event)) return null
  const { url, title, dir, dialog: wantsDialog } = (arg ?? {}) as { url?: unknown; title?: unknown; dir?: unknown; dialog?: unknown }
  const bytes = await imageBytes(url)
  if (!bytes) return { result: 'failed' as const }
  const name = fileNameFor(typeof title === 'string' ? title : '', String(url))
  const folder = typeof dir === 'string' ? dir : ''
  const win = BrowserWindow.fromWebContents(event.sender)
  // One click, no dialog: into the folder the last picture went to. A folder that has gone is said
  // out loud (a drive unplugged, a share down) so the page can open the dialog instead of saving
  // into nowhere, and a name already there gets a number rather than replacing it.
  if (folder && wantsDialog !== true) {
    if (!isFolder(folder)) return { result: 'missing_folder' as const, folder }
    try {
      const target = join(folder, freeName(name, (candidate) => existsSync(join(folder, candidate))))
      writeFileSync(target, bytes)
      return { result: 'saved' as const, path: target, folder }
    } catch {
      return { result: 'failed' as const }
    }
  }
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  const opts = {
    title: L('main.index.saveImage'),
    // The dialog opens where the last picture went, so choosing another folder is one step from there.
    defaultPath: folder ? join(folder, name) : join(app.getPath('downloads'), name),
    buttonLabel: L('main.index.save'),
    filters: [{ name: L('main.index.image'), extensions: [ext] }]
  }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return { result: 'cancelled' as const }
  try {
    writeFileSync(r.filePath, bytes)
    // Where it landed is where the next one goes in one click — a folder made in the dialog too.
    return { result: 'saved' as const, path: r.filePath, folder: dirname(r.filePath) }
  } catch {
    return { result: 'failed' as const }
  }
})

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

// "Send to prompt": the picture goes back into the field as an attachment, so the page needs its bytes.
ipcMain.handle('image:read', async (event, arg: unknown) => {
  if (!fromApp(event)) return null
  const { url } = (arg ?? {}) as { url?: unknown }
  const bytes = await imageBytes(url)
  const mime = bytes ? mimeOfImage(bytes) : null
  if (!bytes || !mime) return null
  return { mime, data: bytes.toString('base64') }
})

// Where a picture goes in one click before the person has saved one themselves: the folder the system
// keeps downloads in. The page names it in the menu, so a first save needs no dialog either.
ipcMain.handle('image:folder', (event) => {
  if (!fromApp(event)) return null
  try {
    return { folder: app.getPath('downloads') }
  } catch {
    return null
  }
})

ipcMain.handle('image:clipboard', async (event, arg: unknown) => {
  if (!fromApp(event)) return false
  const { url } = (arg ?? {}) as { url?: unknown }
  const bytes = await imageBytes(url)
  const mime = bytes ? mimeOfImage(bytes) : null
  if (!bytes || !mime) return false
  try {
    await clipboard.write([new ClipboardItem({ [mime]: new Blob([new Uint8Array(bytes)], { type: mime }) })])
    return true
  } catch {
    return false
  }
})

function createWindow(): BrowserWindow {
  const path = join(dataDir(), 'window.json')
  let bounds
  let maximized = false
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    bounds = placement(saved, screen.getAllDisplays().map((d) => d.workArea))
    maximized = !!bounds && saved.maximized === true
  } catch { /* First launch or invalid preferences. */ }
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    ...bounds,
    minWidth: 900,
    minHeight: 600,
    show: false,
    ...(launch.qa ? { focusable: false, skipTaskbar: true } : {}),
    title: NAME,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // Off a Mac the menu lives in the window: hidden until Alt, so the app looks the same.
    autoHideMenuBar: process.platform !== 'darwin',
    ...(process.platform === 'linux' ? { icon: resource('icon.png') } : {}),
    trafficLightPosition: { x: 16, y: 18 },
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      plugins: true // the PDF viewer, for PDFs agents show
    }
  })

  win.on('close', () => {
    if (launch.qa) return
    try { writeFileSync(path, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })) } catch { /* Best effort. */ }
  })
  win.once('ready-to-show', () => {
    if (maximized && !launch.qa) win.maximize()
    if (launch.qa) return
    if (launch.background) win.showInactive()
    else win.show()
  })
  mainWindow = win
  // A server on screen keeps the window's size (servers.ts), and comes back in a window made again.
  win.on('resize', () => servers.place())
  win.webContents.once('did-finish-load', () => servers.place())
  win.on('closed', () => {
    if (mainWindow === win) {
      cores.get(registry.selected().id)?.child.postMessage({ type: 'viewing', conversationId: null })
      viewing = null
      mainWindow = null
    }
    stillOpen()
  })

  // Links in messages open in the default browser or the mail app, never inside the app;
  // any other scheme isn't handed to the system either.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOutsideLink(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // react-markdown renders message links as plain <a href>, and a plain click navigates
  // this whole window. The window only ever shows the app: a reload stays, web and mail
  // links go to the system, and anything else (a local page, which would get the app's
  // bridge to the core) goes nowhere.
  const guard = (event: { preventDefault: () => void }, url: string): void => {
    if (isAppPage(url, APP_PAGE)) return
    event.preventDefault()
    if (isOutsideLink(url)) void shell.openExternal(url)
  }
  win.webContents.on('will-navigate', guard)
  win.webContents.on('will-redirect', guard)
  // A mini-app's page never goes anywhere else (frameMayLeave): its links ask Tucano first.
  win.webContents.on('will-frame-navigate', (e) => {
    if (!frameMayLeave(e.frame?.url ?? '', e.isMainFrame)) e.preventDefault()
  })

  // The Mac's page swipe — a mouse whose side buttons play it (Logi Options+, and no window ever
  // sees a click) or the trackpad's own gesture: back and forward, the app's own steps, which the
  // page takes from here (nav-keys.ts). Up and down are other gestures and none of ours.
  win.on('swipe', (_event, direction) => {
    if (direction === 'left' || direction === 'right') win.webContents.send('swipe', direction)
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }
  return win
}

// One app per data folder: two would both run the same routines. Opening it
// again (Dock, Spotlight, at login) just brings the window back. A test run
// with its own data folder is a separate app. `Tucano --quit` (install.ps1, before
// it replaces the app) asks the open one to quit as its tray menu does, and never
// opens one itself.
if (process.env['TUCANO_DATA']) app.setPath('userData', process.env['TUCANO_DATA'])
const quitOnly = process.argv.includes('--quit')
const primary = app.requestSingleInstanceLock() && !quitOnly
if (!primary) app.quit()
// Tucanos on servers, shown in the app's window (servers.ts). The keychain keeps their access, as it
// keeps the core's secrets; where it can't, nothing is saved.
const servers = new Servers({
  dataDir,
  seal: (text) => (safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text' ? safeStorage.encryptString(text).toString('base64') : null),
  unseal: (sealed) => {
    try {
      return safeStorage.decryptString(Buffer.from(sealed, 'base64'))
    } catch {
      return null
    }
  },
  changed: () => {
    setMenu()
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('servers')
    tellPlaces()
    servers.tell('server:lending', null)
  },
  window: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  showLocal: () => showWindow(),
  lent: (links) => lendTo(links)
})
// The default workspace's core: the one that lends this computer.
function lendingCore(): Runtime | undefined {
  const core = [...cores.entries()].find(([id]) => registry.list().find((w) => w.id === id)?.isDefault)?.[1]
  return core?.summary.status === 'ready' ? core : undefined
}
// The servers this computer is lent to go to that core, which calls them (core/node-link.ts).
function lendTo(links = servers.lentLinks()): void {
  lendingCore()?.child.postMessage({ type: 'node-uplinks', name: machineName(), links })
}
// Lending it from the server's own page (lending.ts).
const lending = new LendingDesk({
  server: (id) => servers.summary().find((s) => s.id === id),
  lentTo: () => servers.summary().filter((s) => s.node).length,
  set: (id, on, what) => servers.setNode(id, on, what),
  name: () => machineName(),
  info: () => nodeNow,
  folder: (how, path) => {
    const core = lendingCore()
    if (!core) return Promise.resolve(L('main.lending.stillOpening'))
    const id = randomUUID()
    return new Promise((done) => {
      const late = setTimeout(() => (folderAsks.delete(id), done(L('main.lending.stillOpening'))), 10_000)
      folderAsks.set(id, (error) => (clearTimeout(late), done(error)))
      core.child.postMessage({ type: 'node-folder', id, how, path })
    })
  },
  confirm: async (message, detail) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false
    const { response } = await dialog.showMessageBox(mainWindow, { type: 'question', buttons: [L('main.lending.letIt'), L('main.servers.cancel')], defaultId: 0, cancelId: 1, message, detail })
    return response === 0
  },
  pick: async (message) => {
    if (!mainWindow || mainWindow.isDestroyed()) return undefined
    const r = await dialog.showOpenDialog(mainWindow, { title: message, message, properties: ['openDirectory'] })
    return r.canceled ? undefined : r.filePaths[0]
  }
})
ipcMain.handle('server:lending', (e) => {
  const id = fromServer(e) ? servers.serverOf(e.sender, e.senderFrame?.url) : undefined
  return id ? lending.state(id) : null
})
ipcMain.handle('server:lending-ask', (e, raw: unknown) => {
  const id = fromServer(e) ? servers.serverOf(e.sender, e.senderFrame?.url) : undefined
  const ask = lendingAsk(raw)
  return id && ask ? lending.ask(id, ask) : { done: false }
})
// This computer's name as people see it: a Mac's from its Sharing settings ("MacBook Pro de Eduardo"), not the hostname.
let machine = ''
function machineName(): string {
  if (machine) return machine
  if (process.platform === 'darwin') {
    try {
      machine = execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2000 }).trim()
    } catch {
      // the hostname below
    }
  }
  machine ||= thisDevice(hostname(), process.platform).name.replace(/-/g, ' ')
  return machine
}
// What a server's page lists in its workspace menu: names, ids and the servers' addresses, never a token.
function desktopPlaces(): DesktopPlaces {
  return {
    workspaces: sortWorkspaces(workspaceList().workspaces).map((w) => ({ id: w.id, name: w.name })), // in the app's own menu's order
    servers: servers.summary().map((s) => ({ id: s.id, name: s.label ?? s.name, ...(s.label ? { host: s.name } : {}), open: s.open }))
  }
}
tellPlaces = () => {
  const now = JSON.stringify(desktopPlaces())
  if (now === toldPlaces) return
  toldPlaces = now
  servers.tell('server:places', null)
}
ipcMain.handle('server:places', (e) => (fromServer(e) ? desktopPlaces() : null))
// Picked in a server's menu: one of this computer's workspaces (its Tucano on screen, switched to it),
// or a server. The page only names where; nothing is changed but what's on screen.
ipcMain.on('server:go', (e, raw: unknown) => {
  const place = fromServer(e) ? placeOf(raw) : null
  if (!place) return
  if (place.kind === 'server') return void servers.show(place.id).catch(console.error)
  if (!registry.list().some((w) => w.id === place.id)) return
  servers.showLocal()
  void switchWorkspace(place.id).catch(console.error)
})
// The page draws the way back itself (its workspace menu is on screen), or stopped: the bar goes or comes back.
// `name` is what its workspace is called there, for the lists here.
ipcMain.on('server:own', (e, on: unknown, name: unknown) => {
  const frame = e.senderFrame
  const id = frame && frame === e.sender.mainFrame ? servers.serverOf(e.sender, frame.url) : undefined
  if (!id || typeof on !== 'boolean') return
  servers.own(id, on)
  servers.called(id, placeLabel(name))
})
// Settings › Servers, on the app's own page only (fromApp): the list without tokens, pairing with a
// pasted link, opening and forgetting.
ipcMain.handle('servers:list', (e) => (fromApp(e) ? servers.summary() : []))
ipcMain.handle('servers:pair', (e, link: unknown) => (fromApp(e) && typeof link === 'string' && link.length < 4096 ? servers.pair(link, false) : 'invalid'))
ipcMain.on('servers:open', (e, id: unknown) => fromApp(e) && typeof id === 'string' && void servers.show(id))
ipcMain.on('servers:local', (e) => fromApp(e) && servers.showLocal())
ipcMain.handle('servers:forget', (e, id: unknown) => (fromApp(e) && typeof id === 'string' ? servers.forget(id, false) : false))
ipcMain.on('servers:node', (e, id: unknown, on: unknown) => fromApp(e) && typeof id === 'string' && typeof on === 'boolean' && servers.setNode(id, on))
ipcMain.on('servers:net', (e, id: unknown, on: unknown) => fromApp(e) && typeof id === 'string' && typeof on === 'boolean' && servers.setNode(id, on, 'net'))
// Its server on screen at Connectors, where the person picks the agents that use this computer.
ipcMain.on('servers:agents', (e, id: unknown) => fromApp(e) && typeof id === 'string' && void servers.openNote(id, { title: '', body: '', page: 'connectors' }).catch(console.error))
// A server's page in this window hands its notifications here (src/preload/server.ts): the app
// shows them as its own, and a click puts that server, and what it's about, on screen. The page
// already left out the conversation being read there; a server can't send more than a few a minute.
const serverNotes = new Map<string, number[]>()
ipcMain.on('server:notify', (e, raw: unknown) => {
  const frame = e.senderFrame
  const id = frame && frame === e.sender.mainFrame ? servers.serverOf(e.sender, frame.url) : undefined
  const note = id ? serverNote(raw) : null
  if (launch.qa || !id || !note || !Notification.isSupported()) return
  const now = Date.now()
  const recent = (serverNotes.get(id) ?? []).filter((t) => now - t < 60_000)
  if (recent.length >= 20) return
  serverNotes.set(id, [...recent, now])
  const sound = chirpOf(note.kind, note.sound)
  if (sound) chirp(sound)
  const n = new Notification({ title: note.title, body: note.body, silent: true, ...noteIcon() })
  n.on('click', () => void servers.openNote(id, note).catch(console.error))
  n.show()
})
// A server's page asks to lend this computer (its folder picker, an agent's Computer): this computer's Tucano
// comes on screen on Settings › Servers. Only a server's own page asks, and it changes nothing by itself.
ipcMain.on('server:lend', (e) => {
  const frame = e.senderFrame
  if (frame && frame === e.sender.mainFrame && servers.serverOf(e.sender, frame.url)) showWindow(undefined, 'servers')
})
// Settings › General › Notifications: one now, so the system asks about them (a Mac lists the app
// under Notifications only after its first one), and the person sees whether they come.
ipcMain.handle('notify:test', (e) => {
  if (launch.qa || !fromApp(e) || !Notification.isSupported()) return 'unsupported'
  new Notification({ title: NAME, body: L('main.index.notificationsAreComingThrough'), silent: true, ...noteIcon() }).show()
  return 'shown'
})
// A tucano://connect link: on a Mac the system hands it over by open-url; on Windows and Linux it
// comes as an argument, to this instance or (the app already open) to second-instance.
const linkIn = (argv: string[]): string | undefined => argv.find((a) => a.startsWith('tucano://'))
let pendingLink = linkIn(process.argv)
const openLink = (link: string): void => {
  if (app.isReady()) void servers.pairFromOutside(link)
  else pendingLink = link
}
app.on('open-url', (e, url) => {
  e.preventDefault()
  openLink(url)
})
app.on('second-instance', (_e, argv) => {
  if (argv.includes('--quit')) return app.quit()
  const link = linkIn(argv)
  if (link) openLink(link)
  else if (!argv.includes('--background') && !argv.includes('--qa-background')) showWindow()
})

// The app's own menu, in the app's language (Electron's would be in English).
function setMenu(): void {
  app.setAboutPanelOptions({ applicationName: NAME, applicationVersion: app.getVersion() })
  // Services and hiding the app exist only on a Mac.
  const macOnly: Electron.MenuItemConstructorOptions[] =
    process.platform === 'darwin'
      ? [
          { role: 'services', label: L('main.index.services') },
          { type: 'separator' },
          { role: 'hide', label: L('main.index.hideName', { name: NAME }) },
          { role: 'hideOthers', label: L('main.index.hideOthers') },
          { role: 'unhide', label: L('main.index.showAll') },
          { type: 'separator' }
        ]
      : []
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: NAME,
        submenu: [{ role: 'about', label: L('main.index.aboutName', { name: NAME }) }, { type: 'separator' }, ...macOnly, { role: 'quit', label: L('main.index.quitName', { name: NAME }) }]
      },
      { role: 'editMenu', label: L('main.index.edit') },
      { role: 'viewMenu', label: L('main.index.view') },
      { label: L('main.index.servers'), submenu: servers.menu(() => clipboard.readText()) },
      { role: 'windowMenu', label: L('main.index.window') }
    ])
  )
  if (tray) setTray() // its menu, in the new language
}

// The data couldn't come over yet: say why and close, leaving everything as it was.
if (moved === 'old-app-open' || moved === 'keychain-denied') {
  void app.whenReady().then(async () => {
    await dialog.showMessageBox({
      type: 'warning',
      message: moved === 'old-app-open' ? L('main.index.closeTheOldAppFirst') : L('main.index.tucanoNeedsYourOldKey'),
      detail:
        moved === 'old-app-open'
          ? L('main.index.previousVersionOfTucanoIs')
          : L('main.index.toBringYourSavedLoginsAlong')
    })
    app.exit(0)
  })
} else if (primary) app.whenReady().then(() => {
  // Only the app's own page, in its main frame, is given anything (dictation: audio only). A service open in
  // the side panel, a frame, or anything else asks in vain; the system opens only links that may leave the app.
  session.defaultSession.setPermissionRequestHandler((contents, permission, done, details) => {
    const d = details as MediaAccessPermissionRequest & { externalURL?: string }
    done(appMayHave({ permission, requestingUrl: d.requestingUrl, isMainFrame: d.isMainFrame, fromWindow: !!BrowserWindow.fromWebContents(contents), mediaTypes: d.mediaTypes, externalURL: d.externalURL }, APP_PAGE))
  })
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
    appMayCheck({ permission, requestingUrl: details.requestingUrl, isMainFrame: details.isMainFrame, fromWindow: !!contents && !!BrowserWindow.fromWebContents(contents) }, APP_PAGE)
  )
  setMenu()
  protocol.handle('tucano', serveArtifact)
  // This computer's install (core/feedback.ts), for every workspace: made once. Nothing here yet is a new
  // install; a folder with a Tucano in it is one from before the file existed.
  readInstall(dataDir(), app.getVersion(), !existsSync(join(dataDir(), 'tucano.db')))
  registry = new Workspaces(dataDir(), launch.ports)
  omarchy = readOmarchy()
  applyTheme()
  watchOmarchy((theme) => {
    omarchy = theme
    publishOmarchy()
  })
  systemProxyRead = readSystemProxy()
  void systemProxyRead.then(startWorkspaces)
  phone = homePhone({
    dir: dataDir(),
    selected: () => registry.selected(),
    workspace: (id) => registry.list().find((w) => w.id === id),
    child: async (id) => {
      const w = registry.list().find((x) => x.id === id)
      if (!w) return undefined
      await systemProxyRead
      const r = startCore(w)
      await r.ready
      return r.child
    },
    publish: (state) => mainWindow?.webContents.send('home-phone', state)
  })
  if (!launch.qa) void phone.restore()
  // The Mac wakes for a few seconds at a time while asleep (maintenance, "DarkWake"):
  // routines wait for a real wake, so a run doesn't start and freeze mid-way.
  powerMonitor.on('suspend', () => { for (const r of cores.values()) r.child.postMessage({ type: 'power', awake: false }) })
  powerMonitor.on('resume', () => {
    for (const r of cores.values()) r.child.postMessage({ type: 'power', awake: true })
    servers.wake() // a server's page that didn't load while it slept: tried again now
  })
  powerMonitor.on('unlock-screen', () => servers.wake())
  app.on('browser-window-focus', () => servers.wake())
  app.on('child-process-gone', (_e, d) => d.type === 'GPU' && servers.repaint()) // a wake can take the GPU process down
  createWindow()
  if (!launch.qa) setTray()
  if (!launch.qa) startScreenAsk()
  if (!launch.qa) updates.start()
  // Only the installed app takes tucano:// links: a development run would take them from it.
  if (app.isPackaged && !launch.qa) app.setAsDefaultProtocolClient('tucano')
  if (!launch.qa) servers.restore()
  if (pendingLink && !launch.qa) void servers.pairFromOutside(pendingLink)
  pendingLink = undefined
  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow()
  })
})

// Tucano na tela (src/main/screen-ask.ts): the key held anywhere, the bar over any app.
let screenAsk: ScreenAsk | undefined
function startScreenAsk(): void {
  screenAsk = new ScreenAsk({
    bin: screenBin(),
    prefsFile: join(dataDir(), 'screen.json'),
    preload: join(import.meta.dirname, '../preload/ask.cjs'),
    lightPreload: join(import.meta.dirname, '../preload/light.cjs'),
    ...(!app.isPackaged && process.env['TUCANO_SCREEN_AS'] ? { as: process.env['TUCANO_SCREEN_AS'] as 'shade' | 'picture' } : {}),
    page: () => (process.env['ELECTRON_RENDERER_URL'] ? { url: `${process.env['ELECTRON_RENDERER_URL']}/ask.html` } : { file: join(import.meta.dirname, '../renderer/ask.html') }),
    core: async () => {
      const runtime = startCore(registry.selected())
      try {
        await runtime.ready
        return runtime.child
      } catch {
        return undefined
      }
    },
    server: () => servers.onScreen(),
    openConversation: (conversationId) => {
      const server = servers.onScreen()
      if (!server) return showWindow(conversationId)
      showWindow()
      server.contents.send('server:open', { conversationId })
      server.contents.focus()
    },
    changed: (state) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('screen', state)
  })
  screenAsk.start()
  // A development run's tests drive it from outside (no key to hold there).
  if (!app.isPackaged && process.env['TUCANO_SCREEN_TEST']) Object.assign(globalThis, { tucanoScreenAsk: screenAsk })
}
ipcMain.handle('screen:state', (event) => (fromApp(event) ? screenAsk?.state() : undefined))
ipcMain.handle('screen:set', (event, prefs: unknown) => {
  if (!fromApp(event) || !screenAsk || !prefs || typeof prefs !== 'object') return undefined
  const p = prefs as { on?: unknown; hotkey?: unknown }
  return screenAsk.set({ ...(typeof p.on === 'boolean' ? { on: p.on } : {}), ...(typeof p.hotkey === 'string' ? { hotkey: p.hotkey as never } : {}) })
})
ipcMain.handle('screen:allow', (event) => (fromApp(event) ? screenAsk?.allow() : undefined))

// A Mac keeps the app in the Dock, Linux and Windows in the tray (see setTray); elsewhere it quits.
app.on('window-all-closed', () => {
  if (!['darwin', 'linux', 'win32'].includes(process.platform)) app.quit()
})

// Once, when a core has usage data queued: the quit waits for it to leave, a second at most, and then
// goes on. Never while an update installs (its own quit must go through as it is).
const USAGE_QUIT_WAIT_MS = 1_000
let usageWaited = false
function waitForUsage(event: Electron.Event): boolean {
  const waiting = [...cores.values()].filter((r) => r.usagePending)
  if (usageWaited || !waiting.length || updates.installing) return false
  usageWaited = true
  event.preventDefault()
  const flushed = waiting.map((r) => new Promise<void>((done) => {
    r.usageFlushed = done
    r.child.postMessage({ type: 'usage-flush' })
  }))
  void Promise.race([Promise.all(flushed), new Promise((done) => setTimeout(done, USAGE_QUIT_WAIT_MS))]).then(() => app.quit())
  return true
}

app.on('before-quit', (event) => {
  if (waitForUsage(event)) return
  quitting = true
  void phone?.quit()
  screenAsk?.quit()
  servers.quit()
  for (const r of cores.values()) {
    r.browsers.quit()
    r.child.postMessage({ type: 'flush-traces' }) // the last spans leave while the app is closing
  }
})

app.on('will-quit', () => {
  for (const r of cores.values()) r.child.kill()
})
