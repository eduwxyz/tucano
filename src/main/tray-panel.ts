// A Mac: a click on the toucan in the menu bar opens a small panel under it with how the subscriptions
// are being spent (src/renderer/tray.html). It has its own preload, which can only ask for its data,
// read again, open the app and tell its height: none of the app's bridge to the core.
// With Settings › General › Use in the menu bar on, the week's use also sits next to the toucan.
import { BrowserWindow, ipcMain, screen, type IpcMainEvent, type Tray } from 'electron'
import { join } from 'node:path'
import type { Lang } from '../shared/lang'
import { menuBarTitle, type TrayUsage } from '../shared/tray-usage'

export interface PanelData {
  language: Lang // also before the first numbers arrive
  usage?: TrayUsage
  refreshing?: boolean
  unavailable?: boolean // the workspace's core isn't ready
}

interface Host {
  ask: (refresh: boolean) => Promise<TrayUsage | undefined>
  openApp: () => void
  language: () => Lang
}

const WIDTH = 340
const TITLE_MS = 60_000

export function trayPanel(host: Host): { toggle: (tray: Tray) => void; title: (tray: Tray, on: boolean) => void } {
  let win: BrowserWindow | null = null
  let last: TrayUsage | undefined
  let titleOn = false
  let titleTimer: NodeJS.Timeout | undefined
  let tray: Tray | null = null
  let hiddenAt = 0
  let refreshing = false
  let lastData: Omit<PanelData, 'language'> | undefined

  // What it shows now, sent again when the page (re)loads: the first open shows the window before its page is ready.
  const send = (data: Omit<PanelData, 'language'>): void => {
    lastData = { ...data, refreshing }
    if (win && !win.isDestroyed()) win.webContents.send('tray-panel:data', { ...lastData, language: host.language() } satisfies PanelData)
  }
  const showTitle = (): void => {
    if (tray && !tray.isDestroyed()) tray.setTitle(titleOn && last ? menuBarTitle(last, Date.now()) : '', { fontType: 'monospacedDigit' })
  }
  const load = async (refresh: boolean): Promise<void> => {
    if (refresh) {
      refreshing = true
      send({ usage: last })
    }
    const usage = await host.ask(refresh).catch(() => undefined)
    if (refresh) refreshing = false
    if (usage) last = usage
    send(usage ? { usage } : { usage: last, unavailable: !last })
    showTitle()
  }

  const fromPanel = (event: IpcMainEvent): boolean => !!win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === event.sender.mainFrame
  ipcMain.on('tray-panel:ready', (event) => fromPanel(event) && lastData && send(lastData))
  ipcMain.on('tray-panel:refresh', (event) => fromPanel(event) && void load(true))
  ipcMain.on('tray-panel:open', (event) => {
    if (!fromPanel(event)) return
    win?.hide()
    host.openApp()
  })
  ipcMain.on('tray-panel:size', (event, height: unknown) => {
    if (!fromPanel(event) || typeof height !== 'number' || !Number.isFinite(height)) return
    const area = screen.getDisplayMatching(win!.getBounds()).workArea
    win!.setBounds({ ...win!.getBounds(), height: Math.round(Math.min(Math.max(height, 120), area.height - 12)) })
  })

  function create(): BrowserWindow {
    const w = new BrowserWindow({
      // A Mac's panel takes the keys without bringing the app's window forward.
      ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
      width: WIDTH,
      height: 520,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: true,
      webPreferences: { preload: join(import.meta.dirname, '../preload/tray.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    // Over a full-screen app and on whichever Space is in front, as a menu would be.
    if (process.platform === 'darwin') w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    // Like a menu: it goes away when something else is clicked.
    w.on('blur', () => {
      hiddenAt = Date.now()
      w.hide()
    })
    w.on('closed', () => {
      if (win === w) win = null
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    if (process.env['ELECTRON_RENDERER_URL']) void w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/tray.html`)
    else void w.loadFile(join(import.meta.dirname, '../renderer/tray.html'))
    return w
  }

  function place(w: BrowserWindow, t: Tray): void {
    const icon = t.getBounds()
    const area = screen.getDisplayNearestPoint({ x: icon.x, y: icon.y }).workArea
    const x = Math.round(Math.min(Math.max(icon.x + icon.width / 2 - WIDTH / 2, area.x + 6), area.x + area.width - WIDTH - 6))
    w.setPosition(x, Math.round(icon.y + icon.height + 4))
  }

  return {
    toggle(t) {
      tray = t
      if (win?.isVisible()) return win.hide()
      // The click on the toucan that took the focus away has just closed it: it stays closed.
      if (Date.now() - hiddenAt < 300) return
      win ??= create()
      place(win, t)
      win.show()
      win.focus()
      void load(false)
    },
    title(t, on) {
      tray = t
      titleOn = on
      clearInterval(titleTimer)
      titleTimer = undefined
      showTitle()
      if (!on) return
      void load(false)
      titleTimer = setInterval(() => void load(false), TITLE_MS)
    }
  }
}
