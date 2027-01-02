// Tucano na tela: a shortcut (Ctrl+Space by default) opens a bar about the window in front, as Spotlight
// opens; while it is open, a click on anything in any app points the question at that thing.
// tucano-screen (screen-helper.ts) watches the shortcut, takes those clicks and reads what is under the
// pointer; this takes the picture of the window, opens the bar (src/renderer/src/ask/) and, while it is
// open, draws the highlight under the pointer. The bar asks the core of the place on screen (this
// computer's workspace, or a server's Tucano) and shows the answer. The question lands in
// the picked agent's DM (src/core/index.ts, screenAsk).
import { app, BrowserWindow, desktopCapturer, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, MessageChannelMain, type MessagePortMain, type NativeImage, nativeImage, screen, shell, systemPreferences, type Display, type UtilityProcess, type WebContents } from 'electron'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { L, lang } from '../shared/lang'
import { DEFAULT_HOTKEY, HOTKEYS, placeLabel, type AskPayload, type ScreenPrefs, type ScreenState } from '../shared/screen'
import type { ScreenContext } from '../shared/types'
import { HelperError, ScreenHelper, type HelperWin, type Hit, type Reading, type Rect, type Started } from './screen-helper'

export { HOTKEYS }

const BAR_WIDTH = 640
const SHADOW = 28 // room around the card for its shadow (the window is transparent)
const MAX_IMAGE = 1800 // the window's picture, at most this wide or tall
const METHODS = new Set(['screenAgents', 'screenAsk', 'screenMove', 'screenAnswer'])

export interface ScreenAskDeps {
  bin: string
  prefsFile: string
  preload: string
  page: () => { url: string } | { file: string; hash?: string } // the bar's page (ask.html)
  core: () => Promise<UtilityProcess | undefined> // the core of the workspace on screen
  server: () => { name: string; contents: WebContents } | null // the server on screen, if one is
  openConversation: (conversationId: string) => void
  changed: (state: ScreenState) => void
}

const isMac = process.platform === 'darwin'

export class ScreenAsk {
  private helper: ScreenHelper
  private started: Started | undefined
  private error: string | undefined
  private overlays = new Map<number, BrowserWindow>()
  private tracking: NodeJS.Timeout | undefined
  private querying = false
  private lastPoint = { x: NaN, y: NaN }
  private pointing = false // the bar is open and a click on screen picks
  private helperPointing = false // what the program was last told (off while the pointer is over our windows)
  private opening = false
  private capturing = false // the bar hides for the picture where content protection doesn't work (Linux)
  private seq = 0 // captures in flight: the latest one wins
  private armed = false // the pointer moved since pointing started: the outline shows
  private pointedFrom = { x: NaN, y: NaN }
  private lastHit: { box: Rect; label: string; name?: string; role?: string } | undefined
  private sized: (() => void) | undefined
  private icons = new Map<string, string>()
  private bar: BrowserWindow | undefined
  private barReady: Promise<void> | undefined
  private shown = 0
  private local: { child: UtilityProcess; port: MessagePortMain; seq: number; pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }> } | undefined
  private waitingPermission: NodeJS.Timeout | undefined

  constructor(private deps: ScreenAskDeps) {
    this.helper = new ScreenHelper(deps.bin)
    this.helper.on('event', (e) => {
      if (e.event === 'ready') void this.begin()
      else if (e.event === 'trigger') void this.trigger()
      else if (e.event === 'pick') void this.pick(e.x, e.y)
      else if (e.event === 'error') {
        this.error = e.message
        this.tell()
      }
    })
    this.helper.on('exit', () => {
      this.started = undefined
      this.helperPointing = false
      this.stopPointing()
      this.tell()
    })
    ipcMain.handle('ask:call', (e, method: unknown, params: unknown) => this.fromBar(e) && typeof method === 'string' && METHODS.has(method) ? this.call(method, params) : Promise.reject(new Error('not allowed')))
    ipcMain.on('ask:resize', (e, height: unknown) => this.fromBar(e) && typeof height === 'number' && this.resize(height))
    ipcMain.on('ask:close', (e) => this.fromBar(e) && this.hideBar())
    ipcMain.on('ask:point', (e) => this.fromBar(e) && this.started?.canPick && this.startPointing())
    ipcMain.on('ask:open', (e, conversationId: unknown) => {
      if (!this.fromBar(e) || typeof conversationId !== 'string') return
      this.hideBar()
      this.deps.openConversation(conversationId)
    })
    screen.on('display-added', () => this.dropOverlays())
    screen.on('display-removed', () => this.dropOverlays())
    screen.on('display-metrics-changed', () => this.dropOverlays())
  }

  // ---------- settings ----------

  prefs(): ScreenPrefs {
    const fallback: ScreenPrefs = { on: true, hotkey: DEFAULT_HOTKEY }
    try {
      const p = JSON.parse(readFileSync(this.deps.prefsFile, 'utf8')) as Partial<ScreenPrefs>
      return { on: p.on !== false, hotkey: p.hotkey && HOTKEYS.includes(p.hotkey) ? p.hotkey : fallback.hotkey }
    } catch {
      return fallback
    }
  }

  state(): ScreenState {
    return {
      ...this.prefs(),
      available: this.helper.available(),
      running: !!this.started,
      ...(this.started ? { platform: this.started.platform } : {}),
      accessibility: isMac ? systemPreferences.isTrustedAccessibilityClient(false) : true,
      screenRecording: isMac ? systemPreferences.getMediaAccessStatus('screen') === 'granted' : true,
      ...(this.error ? { error: this.error } : {})
    }
  }

  set(p: Partial<ScreenPrefs>): ScreenState {
    const next = { ...this.prefs(), ...p }
    writeFileSync(this.deps.prefsFile, JSON.stringify(next))
    this.error = undefined
    if (next.on) {
      if (!this.helper.running()) this.helper.start()
      else void this.begin()
    } else {
      void this.helper.request('stop').catch(() => {})
      this.started = undefined
      this.hideBar()
    }
    const s = this.state()
    this.deps.changed(s)
    return s
  }

  // macOS: the system's own prompt for Accessibility, then System Settings at that list; the key starts
  // working as soon as it is allowed. Screen Recording is asked by taking a picture once.
  async allow(): Promise<ScreenState> {
    if (!isMac) return this.state()
    if (!systemPreferences.isTrustedAccessibilityClient(false)) {
      systemPreferences.isTrustedAccessibilityClient(true)
      void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility')
      clearInterval(this.waitingPermission)
      const until = Date.now() + 5 * 60_000
      this.waitingPermission = setInterval(() => {
        if (systemPreferences.isTrustedAccessibilityClient(false)) {
          clearInterval(this.waitingPermission)
          // A process keeps what it was refused: the program starts again to see it allowed.
          this.helper.stop()
          setTimeout(() => this.helper.start(), 300)
        } else if (Date.now() > until) clearInterval(this.waitingPermission)
        this.tell()
      }, 1500)
    } else if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => [])
      if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
    }
    return this.state()
  }

  private tell(): void {
    this.deps.changed(this.state())
  }

  // ---------- the program ----------

  start(): void {
    if (this.prefs().on) this.helper.start()
  }

  quit(): void {
    clearInterval(this.waitingPermission)
    this.helper.stop()
    this.dropOverlays()
    this.bar?.destroy()
    this.local?.port.close()
  }

  private async begin(): Promise<void> {
    const p = this.prefs()
    if (!p.on) return
    try {
      this.started = await this.helper.request<Started>('start', { hotkey: p.hotkey, appPid: process.pid })
      this.error = undefined
    } catch (e) {
      this.started = undefined
      // macOS without Accessibility: Settings says so and offers to allow it; nothing to log.
      this.error = e instanceof HelperError && e.code === 'no_permission' ? undefined : e instanceof Error ? e.message : String(e)
      if (this.error) console.error('[screen] start', this.error)
    }
    this.tell()
  }

  // The program's points and the app's: the same on a Mac; physical pixels on Windows and X11.
  private toDip(r: Rect): Rect {
    if (this.started?.units !== 'pixels') return r
    if (process.platform === 'win32') {
      const d = screen.screenToDipRect(null, { x: r.x, y: r.y, width: r.w, height: r.h })
      return { x: d.x, y: d.y, w: d.width, h: d.height }
    }
    const k = screen.getPrimaryDisplay().scaleFactor || 1
    return { x: r.x / k, y: r.y / k, w: r.w / k, h: r.h / k }
  }

  private toNative(p: { x: number; y: number }): { x: number; y: number } {
    if (this.started?.units !== 'pixels') return { x: Math.round(p.x), y: Math.round(p.y) }
    if (process.platform === 'win32') return screen.dipToScreenPoint(p)
    const k = screen.getPrimaryDisplay().scaleFactor || 1
    return { x: Math.round(p.x * k), y: Math.round(p.y * k) }
  }

  // ---------- the shortcut, and pointing while the bar is open ----------

  private async trigger(): Promise<void> {
    // Pressed again with the bar open: it closes, as Spotlight does.
    if (this.barVisible()) return this.hideBar()
    if (this.opening) return
    this.opening = true
    try {
      // Mac and Windows: the bar opens at once with the window's name, and its picture and text come
      // after. Linux draws the bar into its own pictures, so there the picture comes first.
      if (this.started?.platform === 'mac' || this.started?.platform === 'windows') await this.openFast()
      else await this.capture(undefined, { whole: true })
    } finally {
      this.opening = false
    }
    if (this.barVisible() && this.started?.canPick) this.startPointing()
  }

  private async openFast(): Promise<void> {
    const quick = await this.helper.request<Reading>('read', { quick: true }, 1000).catch((): Reading => ({}))
    const mine = ++this.seq
    const win = quick.window && this.toDip(quick.window)
    const display = win ? screen.getDisplayNearestPoint({ x: Math.round(win.x + win.w / 2), y: Math.round(win.y + win.h / 2) }) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const context = this.contextOf({ ...(quick.window ? { window: quick.window } : {}) })
    await this.showBar(display, { ...this.base(context), ...(await this.iconOf(quick.window)), pending: true })
    // The rest is read at the window's middle (past the bar, which isn't what's read).
    const w = quick.window
    if (w) void this.capture({ x: Math.round(w.x + w.w / 2), y: Math.round(w.y + w.h / 2) }, { whole: true, update: true, after: mine })
    else this.bar?.webContents.send('ask:show', { ...this.base(context), update: true })
  }

  private async pick(x: number, y: number): Promise<void> {
    if (!this.pointing || !this.barVisible()) return
    const p = this.started?.units === 'pixels' ? this.toDip({ x, y, w: 0, h: 0 }) : { x, y }
    if (this.overOurs(p)) return
    // The click settles it: the outline stays on it a moment, and the bar says what it is right away.
    const hit = this.lastHit
    this.stopPointing({ keep: true })
    if (hit) {
      this.draw(hit.box, hit.label, true)
      setTimeout(() => !this.pointing && this.hideOverlays(), 650)
    } else this.hideOverlays()
    const bar = this.bar
    if (hit && bar && !bar.isDestroyed()) bar.webContents.send('ask:picked', { ...(hit.name ? { name: hit.name } : {}), ...(hit.role ? { role: hit.role } : {}) })
    await this.capture({ x, y }, { update: true })
  }

  private startPointing(): void {
    this.pointing = true
    this.armed = false
    this.lastHit = undefined
    this.pointedFrom = screen.getCursorScreenPoint()
    this.lastPoint = { x: NaN, y: NaN }
    this.bar?.webContents.send('ask:pointing', true)
    this.showOverlays()
    clearInterval(this.tracking)
    this.tracking = setInterval(() => void this.track(), 33)
    void this.track()
  }

  // Something was picked, the question was sent, or the bar closed.
  private stopPointing(o: { keep?: boolean } = {}): void {
    const was = this.pointing
    this.pointing = false
    clearInterval(this.tracking)
    this.tracking = undefined
    if (!o.keep) this.hideOverlays()
    this.tellPointing(false)
    if (was) this.bar?.webContents.send('ask:pointing', false)
  }

  private hideOverlays(): void {
    for (const w of this.overlays.values()) if (!w.isDestroyed()) w.hide()
  }

  private tellPointing(on: boolean): void {
    if (this.helperPointing === on) return
    this.helperPointing = on
    void this.helper.request('pointing', { on }, 2000).catch(() => {
      this.helperPointing = false
    })
  }

  // Over the bar (or another window of ours) clicks are its own; anywhere else, they pick.
  private overOurs(p: { x: number; y: number }): boolean {
    return BrowserWindow.getAllWindows().some((w) => {
      if (w.isDestroyed() || !w.isVisible() || [...this.overlays.values()].includes(w)) return false
      const b = w.getBounds()
      return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
    })
  }

  private draw(box: Rect | undefined, label: string, picked = false): void {
    for (const [id, w] of this.overlays) {
      if (w.isDestroyed()) continue
      const d = screen.getAllDisplays().find((x) => x.id === id)
      if (!d) continue
      const onIt = !!box && box.x < d.bounds.x + d.bounds.width && box.x + box.w > d.bounds.x && box.y < d.bounds.y + d.bounds.height && box.y + box.h > d.bounds.y
      const local = onIt && box ? { x: box.x - d.bounds.x, y: box.y - d.bounds.y, w: box.w, h: box.h } : null
      void w.webContents.executeJavaScript(`draw(${JSON.stringify({ box: local, label: onIt ? label : '', picked })})`).catch(() => {})
    }
  }

  private async track(): Promise<void> {
    if (!this.tracking || this.querying) return
    const p = screen.getCursorScreenPoint()
    if (p.x === this.lastPoint.x && p.y === this.lastPoint.y) return
    this.lastPoint = p
    if (this.overOurs(p)) {
      this.tellPointing(false)
      return this.draw(undefined, '')
    }
    this.tellPointing(true)
    // The outline shows once the pointer moves on purpose, not the moment the bar opens.
    if (!this.armed && Math.hypot(p.x - this.pointedFrom.x, p.y - this.pointedFrom.y) < 8) return
    this.armed = true
    this.querying = true
    try {
      const hit = await this.helper.request<Hit>('at', this.toNative(p), 1000)
      if (!this.tracking) return
      const target = hit.element ?? hit.window
      const box = target ? this.toDip(target) : undefined
      const label = hit.element?.name?.slice(0, 60) || hit.window?.app || ''
      this.lastHit = box ? { box, label, ...(hit.element?.name ? { name: hit.element.name.slice(0, 80) } : {}), ...(hit.element?.role ? { role: hit.element.role } : {}) } : undefined
      this.draw(box, label)
    } catch {
      // A slow app's tree: the next move asks again.
    } finally {
      this.querying = false
    }
  }

  // The highlight: a transparent window over each display that the pointer goes through.
  private showOverlays(): void {
    for (const d of screen.getAllDisplays()) {
      let w = this.overlays.get(d.id)
      if (!w || w.isDestroyed()) {
        w = new BrowserWindow({
          ...{ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height },
          transparent: true,
          frame: false,
          hasShadow: false,
          resizable: false,
          movable: false,
          focusable: false,
          skipTaskbar: true,
          show: false,
          enableLargerThanScreen: true,
          ...(isMac ? { type: 'panel' } : process.platform === 'linux' ? { type: 'dock' } : { type: 'toolbar' }),
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true }
        })
        w.setIgnoreMouseEvents(true)
        w.setAlwaysOnTop(true, 'screen-saver')
        w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
        w.setContentProtection(true) // never in the window's picture
        void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(OVERLAY)}`)
        this.overlays.set(d.id, w)
      }
      w.setBounds(d.bounds)
      w.showInactive()
    }
  }

  private dropOverlays(): void {
    for (const w of this.overlays.values()) if (!w.isDestroyed()) w.destroy()
    this.overlays.clear()
  }

  // ---------- the picture and the bar ----------

  // What the bar shows of the place on screen, before the picture and the text.
  private contextOf(reading: Reading): ScreenContext {
    return {
      app: reading.window?.app || L('main.screen.unknownApp'),
      ...(reading.window?.title ? { title: reading.window.title } : {}),
      ...(reading.url ? { url: reading.url } : {}),
      ...(reading.element ? { element: { role: reading.element.role, ...(reading.element.name ? { name: reading.element.name } : {}), ...(reading.element.value ? { value: reading.element.value } : {}) } } : {}),
      ...(reading.text ? { text: reading.text } : {})
    }
  }

  private base(context: ScreenContext): AskPayload {
    const server = this.deps.server()
    return { id: this.shown, lang: lang(), os: process.platform, hotkey: this.prefs().hotkey, screen: context, label: placeLabel(context), canPick: !!this.started?.canPick, ...(server ? { server: server.name } : {}) }
  }

  // The app's own icon, small, for the bar's first line: the program sends it on a Mac; elsewhere it
  // comes from the app's file.
  private async iconOf(win: HelperWin | undefined): Promise<{ icon?: string }> {
    if (win?.icon?.startsWith('data:image/')) return { icon: win.icon }
    const path = win?.appPath
    if (!path || isMac) return {}
    const known = this.icons.get(path)
    if (known) return { icon: known }
    try {
      const icon = (await app.getFileIcon(path, { size: 'normal' })).toDataURL()
      this.icons.set(path, icon)
      return { icon }
    } catch {
      return {}
    }
  }

  // `after`: a capture started for a bar that is already open; a newer one (a click) wins over it.
  private async capture(point: { x: number; y: number } | undefined, opts: { whole?: boolean; update?: boolean; after?: number } = {}): Promise<void> {
    const { whole = false, update = false } = opts
    const mine = opts.after ?? ++this.seq
    try {
      const reading = await this.helper.request<Reading>('read', point ?? {}, 3000).catch((e: unknown): Reading => {
        console.warn('[screen] read', e instanceof Error ? e.message : e)
        return {}
      })
      if (whole) delete reading.element
      const win = reading.window && this.toDip(reading.window)
      const pointDip = point ? (this.started?.units === 'pixels' ? this.toDip({ ...point, w: 0, h: 0 }) : { ...point, w: 0, h: 0 }) : undefined
      const display = win
        ? screen.getDisplayNearestPoint({ x: Math.round(win.x + win.w / 2), y: Math.round(win.y + win.h / 2) })
        : screen.getDisplayNearestPoint(pointDip ? { x: Math.round(pointDip.x), y: Math.round(pointDip.y) } : screen.getCursorScreenPoint())
      if (mine !== this.seq) return
      // The bar and the highlight stay out of the picture: content protection on a Mac and Windows
      // (only while it is taken, so the person's own screenshots still show the bar); on Linux, which
      // draws them anyway, they leave the screen for it.
      const linux = process.platform === 'linux'
      if (linux) this.hideOverlays()
      const hideBar = update && linux && this.barVisible()
      if (hideBar) {
        this.capturing = true
        this.bar!.hide()
      }
      const protect = !linux && this.barVisible() ? this.bar : undefined
      protect?.setContentProtection(true)
      if (linux) await new Promise((r) => setTimeout(r, 60))
      const shot = await (this.started?.platform === 'wayland' ? this.waylandShot() : this.shot(display, win)).finally(() => {
        if (protect && !protect.isDestroyed()) protect.setContentProtection(false)
        if (!hideBar) return
        this.capturing = false
        this.bar?.show()
        this.bar?.focus()
      })
      if (mine !== this.seq) return
      const el = reading.element && this.toDip(reading.element)
      const outline = shot && el && win ? clampRect({ x: (el.x - shot.origin.x) * shot.k, y: (el.y - shot.origin.y) * shot.k, w: el.w * shot.k, h: el.h * shot.k }, shot.image.getSize()) : undefined
      const context = this.contextOf(reading)
      const size = shot?.image.getSize()
      // JPEG: a fraction of a PNG's time and size, and it is what the agent gets anyway.
      const payload: AskPayload = {
        ...this.base(context),
        ...(await this.iconOf(reading.window)),
        ...(shot && size ? { image: { data: shot.image.toJPEG(86).toString('base64'), mime: 'image/jpeg' as const, width: size.width, height: size.height } } : {}),
        ...(outline ? { outline } : {}),
        ...(update ? { update: true } : {})
      }
      if (update) this.bar?.webContents.send('ask:show', payload)
      else await this.showBar(display, payload)
    } catch (e) {
      console.error('[screen] capture', e)
    }
  }

  // The display's picture, cut to the window. `k`: the picture's pixels per point; `origin`: where it starts.
  private async shot(display: Display, win: Rect | undefined): Promise<{ image: NativeImage; k: number; origin: { x: number; y: number } } | undefined> {
    const sf = display.scaleFactor || 1
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(display.size.width * sf), height: Math.round(display.size.height * sf) } }).catch((e: unknown) => {
      console.warn('[screen] picture', e instanceof Error ? e.message : e)
      return []
    })
    const src = sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : undefined)
    if (!src || src.thumbnail.isEmpty()) return undefined
    let image = src.thumbnail
    let k = image.getSize().width / display.size.width
    let origin = { x: display.bounds.x, y: display.bounds.y }
    if (win) {
      const area = clampRect({ x: (win.x - display.bounds.x) * k, y: (win.y - display.bounds.y) * k, w: win.w * k, h: win.h * k }, image.getSize())
      if (area && area.w > 8 && area.h > 8) {
        image = image.crop({ x: Math.round(area.x), y: Math.round(area.y), width: Math.round(area.w), height: Math.round(area.h) })
        origin = { x: display.bounds.x + area.x / k, y: display.bounds.y + area.y / k }
      }
    }
    const { width, height } = image.getSize()
    const scale = Math.min(1, MAX_IMAGE / Math.max(width, height))
    if (scale < 1) {
      image = image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' })
      k *= scale
    }
    return { image, k, origin }
  }

  private async waylandShot(): Promise<{ image: NativeImage; k: number; origin: { x: number; y: number } } | undefined> {
    try {
      const { path } = await this.helper.request<{ path: string }>('screenshot', {}, 30_000)
      let image = nativeImage.createFromPath(path)
      rmSync(path, { force: true })
      if (image.isEmpty()) return undefined
      const { width, height } = image.getSize()
      const scale = Math.min(1, MAX_IMAGE / Math.max(width, height))
      if (scale < 1) image = image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' })
      return { image, k: scale, origin: { x: 0, y: 0 } }
    } catch (e) {
      console.warn('[screen] wayland picture', e instanceof Error ? e.message : e)
      return undefined
    }
  }

  private createBar(): BrowserWindow {
    const win = new BrowserWindow({
      width: BAR_WIDTH + SHADOW * 2,
      height: 200,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      ...(isMac ? { type: 'panel' as const } : {}),
      webPreferences: { preload: this.deps.preload, sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.on('blur', () => {
      if (!win.webContents.isDevToolsOpened() && !this.capturing) this.hideBar()
    })
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (e, url) => {
      e.preventDefault()
      if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    })
    const page = this.deps.page()
    this.barReady = new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()))
    if ('url' in page) void win.loadURL(page.url)
    else void win.loadFile(page.file, page.hash ? { hash: page.hash } : undefined)
    return win
  }

  private async showBar(display: Display, payload: AskPayload): Promise<void> {
    if (!this.bar || this.bar.isDestroyed()) this.bar = this.createBar()
    await this.barReady
    const bar = this.bar
    const area = display.workArea
    const width = Math.min(BAR_WIDTH + SHADOW * 2, area.width)
    const b = bar.getBounds()
    bar.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + area.height * 0.22 - SHADOW), width, height: b.height })
    // Shown at the card's own height: the page draws, says its size, and only then the window shows.
    const sized = new Promise<void>((resolve) => {
      this.sized = resolve
      setTimeout(resolve, 120)
    })
    bar.webContents.send('ask:show', { ...payload, id: ++this.shown })
    await sized
    this.sized = undefined
    if (isMac) bar.showInactive()
    else bar.show()
    bar.focus()
    bar.webContents.focus()
  }

  private resize(height: number): void {
    const bar = this.bar
    if (!bar || bar.isDestroyed()) return
    const display = screen.getDisplayMatching(bar.getBounds())
    const max = Math.round(display.workArea.height * 0.72)
    const b = bar.getBounds()
    const h = Math.max(80, Math.min(Math.round(height) + SHADOW * 2, max))
    if (h !== b.height) bar.setBounds({ ...b, height: h })
    this.sized?.()
  }

  private barVisible(): boolean {
    return !!this.bar && !this.bar.isDestroyed() && this.bar.isVisible()
  }

  private hideBar(): void {
    this.stopPointing()
    if (this.bar && !this.bar.isDestroyed() && this.bar.isVisible()) {
      this.bar.hide()
      this.bar.webContents.send('ask:hidden')
    }
  }

  private fromBar(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
    return !!this.bar && !this.bar.isDestroyed() && e.sender === this.bar.webContents && e.senderFrame === e.sender.mainFrame
  }

  // ---------- the core of the place on screen ----------

  private async call(method: string, params: unknown): Promise<unknown> {
    // Sent: what it is about is settled, and clicks go back to the apps.
    if (method === 'screenAsk') this.stopPointing()
    const server = this.deps.server()
    if (server) return server.contents.executeJavaScript(serverCall(method, params))
    const child = await this.deps.core()
    if (!child) throw new Error(L('main.screen.notReady'))
    if (this.local?.child !== child) {
      this.local?.port.close()
      const { port1, port2 } = new MessageChannelMain()
      child.postMessage(null, [port1])
      const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
      port2.on('message', (m) => {
        const data = m.data as { id?: number; result?: unknown; error?: string; event?: unknown }
        if (data.event || typeof data.id !== 'number') return
        const p = pending.get(data.id)
        if (!p) return
        pending.delete(data.id)
        if (data.error !== undefined) p.reject(new Error(data.error))
        else p.resolve(data.result)
      })
      port2.on('close', () => {
        for (const p of pending.values()) p.reject(new Error(L('main.screen.notReady')))
        pending.clear()
        if (this.local?.port === port2) this.local = undefined
      })
      port2.start()
      child.once('exit', () => port2.close())
      this.local = { child, port: port2, seq: 0, pending }
    }
    const local = this.local
    const id = ++local.seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        local.pending.delete(id)
        reject(new Error(L('main.screen.notReady')))
      }, 120_000)
      local.pending.set(id, { resolve: (v) => (clearTimeout(timer), resolve(v)), reject: (e) => (clearTimeout(timer), reject(e)) })
      local.port.postMessage({ id, method, params })
    })
  }
}

export function clampRect(r: Rect, size: { width: number; height: number }): Rect | undefined {
  const x = Math.max(0, r.x)
  const y = Math.max(0, r.y)
  const w = Math.min(size.width, r.x + r.w) - x
  const h = Math.min(size.height, r.y + r.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : undefined
}

// A call to a server's core from its own page in the app's window: its signed-in session, over its own
// event stream (one of its own, apart from the page's), the way its page calls (src/server/index.ts).
export function serverCall(method: string, params: unknown): string {
  return `(async (method, params) => {
  const w = window
  if (!w.__tucanoScreen) {
    const s = { n: 0, pending: new Map() }
    s.ready = new Promise((resolve, reject) => {
      const es = new EventSource('./events')
      s.es = es
      es.addEventListener('hello', (e) => { s.client = e.data; resolve() })
      es.onmessage = (e) => {
        let m
        try { m = JSON.parse(e.data) } catch { return }
        const p = m && typeof m.id === 'number' && s.pending.get(m.id)
        if (!p) return
        s.pending.delete(m.id)
        if (m.error !== undefined) p.reject(new Error(m.error))
        else p.resolve(m.result)
      }
      es.onerror = () => { if (es.readyState === 2) { w.__tucanoScreen = undefined; reject(new Error('closed')) } }
      setTimeout(() => reject(new Error('no answer')), 15000)
    })
    s.ready.catch(() => { if (w.__tucanoScreen === s) w.__tucanoScreen = undefined })
    w.__tucanoScreen = s
  }
  const s = w.__tucanoScreen
  await s.ready
  const id = 2000000000 + ++s.n
  const answer = new Promise((resolve, reject) => {
    s.pending.set(id, { resolve, reject })
    setTimeout(() => { if (s.pending.delete(id)) reject(new Error('no answer')) }, 120000)
  })
  const r = await fetch('./rpc?c=' + encodeURIComponent(s.client), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, method, params }) })
  if (!r.ok) {
    s.pending.delete(id)
    if (r.status === 410) { s.es.close(); w.__tucanoScreen = undefined }
    throw new Error('HTTP ' + r.status)
  }
  return answer
})(${JSON.stringify(method)}, ${JSON.stringify(params ?? null)})`
}

// The highlight's page: a thin orange ring around what is under the pointer, and its name in a small
// dark tag once the pointer rests on it. No easing on the ring: it is where the pointer is, now.
const OVERLAY = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font:500 12px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,system-ui,sans-serif}
#box{position:fixed;left:0;top:0;border:2px solid #ff7a1a;border-radius:7px;background:rgba(255,122,26,.05);opacity:0;pointer-events:none;will-change:transform;transition:opacity .12s}
#box.picked{border-width:2.5px;background:rgba(255,122,26,.12);animation:pick .45s cubic-bezier(.2,.8,.2,1)}
@keyframes pick{0%{box-shadow:0 0 0 0 rgba(255,122,26,.5)}100%{box-shadow:0 0 0 10px rgba(255,122,26,0)}}
#label{position:fixed;left:0;top:0;padding:4px 8px;border-radius:6px;background:rgba(24,24,27,.88);color:#fff;white-space:nowrap;max-width:360px;overflow:hidden;text-overflow:ellipsis;opacity:0;transition:opacity .12s;box-shadow:0 4px 12px rgba(0,0,0,.18)}
</style></head><body><div id="box"></div><div id="label"></div><script>
const box=document.getElementById('box'),label=document.getElementById('label')
let rest=0,last=''
window.draw=(s)=>{
  clearTimeout(rest)
  if(!s.box){box.style.opacity=0;label.style.opacity=0;last='';return}
  const p=3,b=s.box
  box.className=s.picked?'picked':''
  Object.assign(box.style,{transform:'translate('+(b.x-p)+'px,'+(b.y-p)+'px)',width:(b.w+p*2)+'px',height:(b.h+p*2)+'px',opacity:1})
  const key=s.label+'|'+b.x+','+b.y
  if(key!==last)label.style.opacity=0
  last=key
  if(!s.label||s.picked)return
  rest=setTimeout(()=>{label.textContent=s.label;const top=b.y-30;label.style.transform='translate('+Math.max(6,b.x-3)+'px,'+(top<6?b.y+b.h+8:top)+'px)';label.style.opacity=1},280)
}
</script></body></html>`
