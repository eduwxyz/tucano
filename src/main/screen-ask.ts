// Tucano na tela: hold a key (the right Option on a Mac, Ctrl+Space elsewhere), click anything in any
// app, and ask about it. tucano-screen (screen-helper.ts) watches the key, takes the click and reads
// what is under the pointer; this draws the highlight over the screen while the key is held, takes the
// picture of the window, and opens the bar (src/renderer/src/ask/), which asks the core of the place on
// screen (this computer's workspace, or a server's Tucano) and shows the answer. The question lands in
// the picked agent's DM (src/core/index.ts, screenAsk).
import { BrowserWindow, desktopCapturer, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, MessageChannelMain, type MessagePortMain, type NativeImage, nativeImage, screen, shell, systemPreferences, type Display, type UtilityProcess, type WebContents } from 'electron'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { L, lang } from '../shared/lang'
import { HOTKEYS, hotkeyLabel, placeLabel, type AskPayload, type ScreenPrefs, type ScreenState } from '../shared/screen'
import type { ScreenContext } from '../shared/types'
import { HelperError, ScreenHelper, type Hit, type Reading, type Rect, type Started } from './screen-helper'

export { HOTKEYS }

const BAR_WIDTH = 760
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
  private picked = false
  private holding = false
  private bar: BrowserWindow | undefined
  private barReady: Promise<void> | undefined
  private shown = 0
  private local: { child: UtilityProcess; port: MessagePortMain; seq: number; pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }> } | undefined
  private waitingPermission: NodeJS.Timeout | undefined

  constructor(private deps: ScreenAskDeps) {
    this.helper = new ScreenHelper(deps.bin)
    this.helper.on('event', (e) => {
      if (e.event === 'ready') void this.begin()
      else if (e.event === 'hold' && e.state === 'down') void this.holdDown()
      else if (e.event === 'hold' && e.state === 'up') void this.holdUp()
      else if (e.event === 'pick') void this.pick(e.x, e.y)
      else if (e.event === 'cancel') this.endHold()
      else if (e.event === 'error') {
        this.error = e.message
        this.tell()
      }
    })
    this.helper.on('exit', () => {
      this.started = undefined
      this.endHold()
      this.tell()
    })
    ipcMain.handle('ask:call', (e, method: unknown, params: unknown) => this.fromBar(e) && typeof method === 'string' && METHODS.has(method) ? this.call(method, params) : Promise.reject(new Error('not allowed')))
    ipcMain.on('ask:resize', (e, height: unknown) => this.fromBar(e) && typeof height === 'number' && this.resize(height))
    ipcMain.on('ask:close', (e) => this.fromBar(e) && this.hideBar())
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
    const fallback: ScreenPrefs = { on: true, hotkey: isMac ? 'right-option' : 'ctrl+space' }
    try {
      const p = JSON.parse(readFileSync(this.deps.prefsFile, 'utf8')) as Partial<ScreenPrefs>
      const keys = isMac ? HOTKEYS.mac : HOTKEYS.other
      return { on: p.on !== false, hotkey: p.hotkey && keys.includes(p.hotkey) ? p.hotkey : fallback.hotkey }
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
      this.started = await this.helper.request<Started>('start', { hotkey: p.hotkey, holdMs: 300, appPid: process.pid })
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

  // ---------- while the key is held ----------

  private async holdDown(): Promise<void> {
    this.holding = true
    this.picked = false
    // Wayland: no program sees the pointer outside its own windows, so the key alone asks about the
    // window in front.
    if (this.started && !this.started.canPick) {
      this.picked = true
      return this.capture(undefined)
    }
    this.lastPoint = { x: NaN, y: NaN }
    this.showOverlays()
    clearInterval(this.tracking)
    this.tracking = setInterval(() => void this.track(), 33)
    void this.track()
  }

  private async holdUp(): Promise<void> {
    const picked = this.picked
    this.endHold()
    // Let go without a click: the window under the pointer, whole.
    if (!picked && this.started?.canPick) await this.capture(this.toNative(screen.getCursorScreenPoint()), true)
  }

  private async pick(x: number, y: number): Promise<void> {
    if (!this.holding || this.picked) return
    this.picked = true
    this.stopTracking()
    await this.capture({ x, y })
  }

  private endHold(): void {
    this.holding = false
    this.stopTracking()
  }

  private stopTracking(): void {
    clearInterval(this.tracking)
    this.tracking = undefined
    for (const w of this.overlays.values()) if (!w.isDestroyed()) w.hide()
  }

  private async track(): Promise<void> {
    if (!this.tracking || this.querying) return
    const p = screen.getCursorScreenPoint()
    if (p.x === this.lastPoint.x && p.y === this.lastPoint.y) return
    this.lastPoint = p
    this.querying = true
    try {
      const hit = await this.helper.request<Hit>('at', this.toNative(p), 1000)
      if (!this.tracking) return
      const target = hit.element ?? hit.window
      const box = target ? this.toDip(target) : undefined
      const label = hit.element?.name?.slice(0, 60) || hit.window?.app || ''
      for (const [id, w] of this.overlays) {
        if (w.isDestroyed()) continue
        const d = screen.getAllDisplays().find((x) => x.id === id)
        if (!d) continue
        const local = box && { x: box.x - d.bounds.x, y: box.y - d.bounds.y, w: box.w, h: box.h }
        const onIt = !!box && box.x < d.bounds.x + d.bounds.width && box.x + box.w > d.bounds.x && box.y < d.bounds.y + d.bounds.height && box.y + box.h > d.bounds.y
        const pointer = p.x >= d.bounds.x && p.x < d.bounds.x + d.bounds.width && p.y >= d.bounds.y && p.y < d.bounds.y + d.bounds.height
        void w.webContents.executeJavaScript(`draw(${JSON.stringify({ box: onIt ? local : null, label: onIt ? label : '', hint: pointer ? L('main.screen.hint', { hotkey: this.keyName() }) : '' })})`).catch(() => {})
      }
    } catch {
      // A slow app's tree: the next move asks again.
    } finally {
      this.querying = false
    }
  }

  private keyName(): string {
    return hotkeyLabel(this.prefs().hotkey, { rightOption: L('main.screen.rightOption'), space: L('main.screen.space') })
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

  private async capture(point: { x: number; y: number } | undefined, whole = false): Promise<void> {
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
      // The highlight leaves the screen before the picture (Linux draws it even with content protection).
      for (const w of this.overlays.values()) if (!w.isDestroyed()) w.hide()
      if (process.platform === 'linux') await new Promise((r) => setTimeout(r, 60))
      const shot = this.started?.platform === 'wayland' ? await this.waylandShot() : await this.shot(display, win)
      const el = reading.element && this.toDip(reading.element)
      const outline = shot && el && win ? clampRect({ x: (el.x - shot.origin.x) * shot.k, y: (el.y - shot.origin.y) * shot.k, w: el.w * shot.k, h: el.h * shot.k }, shot.image.getSize()) : undefined
      const context: ScreenContext = {
        app: reading.window?.app || L('main.screen.unknownApp'),
        ...(reading.window?.title ? { title: reading.window.title } : {}),
        ...(reading.url ? { url: reading.url } : {}),
        ...(reading.element ? { element: { role: reading.element.role, ...(reading.element.name ? { name: reading.element.name } : {}), ...(reading.element.value ? { value: reading.element.value } : {}) } } : {}),
        ...(reading.text ? { text: reading.text } : {})
      }
      const size = shot?.image.getSize()
      const server = this.deps.server()
      await this.showBar(display, {
        id: ++this.shown,
        lang: lang(),
        os: process.platform,
        hotkey: this.prefs().hotkey,
        screen: context,
        ...(shot && size ? { image: { data: shot.image.toPNG().toString('base64'), mime: 'image/png' as const, width: size.width, height: size.height } } : {}),
        ...(outline ? { outline } : {}),
        label: placeLabel(context),
        ...(server ? { server: server.name } : {})
      })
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
      if (!win.webContents.isDevToolsOpened()) this.hideBar()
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
    bar.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + area.height * 0.2 - SHADOW), width, height: 200 })
    bar.webContents.send('ask:show', payload)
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
    bar.setBounds({ ...b, height: Math.max(80, Math.min(Math.round(height) + SHADOW * 2, max)) })
  }

  private hideBar(): void {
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

// The highlight's page: an orange ring around what is under the pointer, its name above it, and how
// to use it at the bottom of the screen.
const OVERLAY = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font:500 13px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,system-ui,sans-serif}
#box{position:fixed;border:2px solid #ff7a1a;border-radius:8px;box-shadow:0 0 0 4px rgba(255,122,26,.22),0 0 24px rgba(255,122,26,.45);background:rgba(255,122,26,.06);transition:all .09s cubic-bezier(.2,.8,.2,1);opacity:0;pointer-events:none}
#label{position:fixed;padding:4px 9px;border-radius:7px;background:#ff7a1a;color:#fff;white-space:nowrap;max-width:420px;overflow:hidden;text-overflow:ellipsis;transition:all .09s cubic-bezier(.2,.8,.2,1);opacity:0;box-shadow:0 4px 14px rgba(0,0,0,.25)}
#hint{position:fixed;left:50%;bottom:48px;transform:translateX(-50%);padding:9px 16px;border-radius:999px;background:rgba(20,20,24,.82);color:#fff;backdrop-filter:blur(12px);box-shadow:0 10px 30px rgba(0,0,0,.3);opacity:0;transition:opacity .15s}
#hint b{color:#ffb27a;font-weight:600}
</style></head><body><div id="box"></div><div id="label"></div><div id="hint"></div><script>
const box=document.getElementById('box'),label=document.getElementById('label'),hint=document.getElementById('hint')
window.draw=(s)=>{
  if(s.box){const p=3;Object.assign(box.style,{left:(s.box.x-p)+'px',top:(s.box.y-p)+'px',width:(s.box.w+p*2)+'px',height:(s.box.h+p*2)+'px',opacity:1})}else box.style.opacity=0
  if(s.box&&s.label){label.textContent=s.label;const top=s.box.y-34;Object.assign(label.style,{left:Math.max(6,s.box.x-3)+'px',top:(top<6?s.box.y+s.box.h+8:top)+'px',opacity:1})}else label.style.opacity=0
  hint.textContent=s.hint||'';hint.style.opacity=s.hint?1:0
}
</script></body></html>`

