// Tucano on screen: a shortcut (Ctrl+Space by default) calls the Tuca over any app. What is under the
// pointer lights up, a click opens the balloon beside it, and an agent answers right there.
// tucano-screen (screen-helper.ts) reads what is under the pointer and, on a Mac, watches the shortcut and takes
// those clicks. On Windows and X11 the system gives the shortcut to Tucano, and the clicks land on the light, a
// window of its own over the screen: nothing of the other programs' mouse or keyboard is touched. On Wayland no
// click is seen, and an area is drawn on the picture of the screen instead. This takes the picture of the window,
// draws the light and places the balloon's window
// (src/renderer/src/ask/). The balloon asks the core of the place on screen (this computer's workspace, or
// a server's Tucano). The question lands in the picked agent's DM (src/core/index.ts, screenAsk).
import { app, BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, MessageChannelMain, type MessagePortMain, type NativeImage, nativeImage, screen, shell, systemPreferences, type Display, type UtilityProcess, type WebContents } from 'electron'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { L, lang } from '../shared/lang'
import { areaBetween, CARD, defaultHotkey, HOTKEYS, PAD, placeCard, placeLabel, type AskPayload, type Place, type ScreenPrefs, type ScreenState } from '../shared/screen'
import type { ScreenContext } from '../shared/types'
import { HelperError, ScreenHelper, type HelperWin, type Hit, type Reading, type Rect, type Started } from './screen-helper'

export { HOTKEYS }

const SETTLE = 220 // with something clicked already, the light goes to another thing only when the pointer rests on it
const WARM = 4000 // after the start, for the balloon's page to be made
const SAME = 12 // a reading this close to what was pointed at is the same thing: the balloon stays where it landed
const DRAG = 6 // the pointer moved this much with the button down: an area is being drawn
const HELD = 550 // a shortcut held down repeats, and a repeat isn't another press
const WATCH = 600 // how often what was clicked is looked at again, while its ring shows
const ORANGE = '#d9581a'
const MAX_IMAGE = 1800 // the window's picture, at most this wide or tall
const METHODS = new Set(['screenAgents', 'screenAsk', 'screenMove', 'screenAnswer', 'decideApproval'])

export interface ScreenAskDeps {
  bin: string
  prefsFile: string
  preload: string
  lightPreload: string
  as?: 'shade' | 'picture' // a development run on a Mac, as Windows and X11 do it or as Wayland does
  page: () => { url: string } | { file: string; hash?: string } // the bar's page (ask.html)
  core: () => Promise<UtilityProcess | undefined> // the core of the workspace on screen
  server: () => { name: string; contents: WebContents } | null // the server on screen, if one is
  openConversation: (conversationId: string) => void
  changed: (state: ScreenState) => void
}

const isMac = process.platform === 'darwin'
const onWayland = process.platform === 'linux' && (!!process.env['WAYLAND_DISPLAY'] || process.env['XDG_SESSION_TYPE'] === 'wayland')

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
  private lastHit: { box: Rect; name?: string; role?: string; editable?: boolean } | undefined
  private settle: NodeJS.Timeout | undefined
  private target: { box: Rect; at: { x: number; y: number }; area?: boolean } | undefined // what was clicked, and where; or the area drawn
  private press: { from: { x: number; y: number }; drawing: boolean; follow: NodeJS.Timeout } | undefined // the button is down
  private ring: NodeJS.Timeout | undefined
  private place: Place = { x: 0, y: 0, grows: 'up', max: 400, stand: 20 }
  private area: Rect = { x: 0, y: 0, w: 0, h: 0 }
  private card = { w: CARD, h: 60 }
  private busy = false // the balloon has an answer on its way, or a question for the person
  private leaving: NodeJS.Timeout | undefined
  private mini = false // only the agent's face, in the corner, while the person goes on with something else
  private sized: (() => void) | undefined
  private icons = new Map<string, string>()
  private bar: BrowserWindow | undefined
  private barReady: Promise<void> | undefined
  private shown = 0
  private local: { child: UtilityProcess; port: MessagePortMain; seq: number; pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }> } | undefined
  private waitingPermission: NodeJS.Timeout | undefined
  private key: string | undefined // the shortcut, where the system gives it to Tucano
  private keyAt = 0
  private wide: NativeImage | undefined // Wayland: the whole screen, for an area to be drawn on
  private about: ScreenContext | undefined // what the balloon is about
  private picture: BrowserWindow | undefined
  private pictureFrom: { x: number; y: number } | undefined

  constructor(private deps: ScreenAskDeps) {
    this.helper = new ScreenHelper(deps.bin)
    this.helper.on('event', (e) => {
      if (e.event === 'ready') void this.begin()
      else if (e.event === 'trigger') void this.trigger()
      else if (e.event === 'press') this.pressed(this.toDipPoint(e))
      else if (e.event === 'release') this.released(this.toDipPoint(e))
      else if (e.event === 'error') {
        this.error = e.message
        this.tell()
      }
    })
    this.helper.on('exit', () => {
      // Where the key and the clicks are Tucano's, it goes on without what the program reads until it is back.
      if (this.takesClicks()) return
      this.started = undefined
      this.helperPointing = false
      this.stopPointing()
      this.tell()
    })
    ipcMain.handle('ask:call', (e, method: unknown, params: unknown) => this.fromBar(e) && typeof method === 'string' && METHODS.has(method) ? this.call(method, params) : Promise.reject(new Error('not allowed')))
    ipcMain.on('ask:resize', (e, width: unknown, height: unknown) => this.fromBar(e) && typeof width === 'number' && typeof height === 'number' && this.resize(width, height))
    ipcMain.on('ask:close', (e) => this.fromBar(e) && this.hideBar())
    ipcMain.on('ask:busy', (e, on: unknown) => this.fromBar(e) && (this.busy = on === true))
    ipcMain.on('ask:ring', (e, color: unknown) => this.fromBar(e) && typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) && this.showRing(color))
    ipcMain.on('ask:expand', (e) => this.fromBar(e) && this.expand())
    ipcMain.on('ask:copy', (e, text: unknown) => this.fromBar(e) && typeof text === 'string' && clipboard.writeText(text))
    ipcMain.handle('ask:write', (e, text: unknown) => (this.fromBar(e) ? this.write(typeof text === 'string' ? text : undefined) : false))
    ipcMain.on('ask:recording', (e, yes: unknown) => this.fromBar(e) && this.answerRecording(yes === true))
    ipcMain.on('ask:area', (e) => this.fromBar(e) && void this.openPicture())
    ipcMain.on('light:press', (e, x: unknown, y: unknown) => {
      const p = this.lightPoint(e, x, y)
      if (p === 'picture') this.pictureFrom = { x: x as number, y: y as number }
      else if (p) this.pressed(p)
    })
    ipcMain.on('light:release', (e, x: unknown, y: unknown) => {
      const p = this.lightPoint(e, x, y)
      if (p === 'picture') void this.drawnOnPicture({ x: x as number, y: y as number })
      else if (p) this.released(p)
    })
    ipcMain.on('light:cancel', (e) => this.picture && !this.picture.isDestroyed() && e.sender === this.picture.webContents && this.closePicture())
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
    const fallback: ScreenPrefs = { on: true, hotkey: defaultHotkey(process.platform) }
    try {
      const p = JSON.parse(readFileSync(this.deps.prefsFile, 'utf8')) as Partial<ScreenPrefs>
      return { on: p.on ?? fallback.on, hotkey: p.hotkey && HOTKEYS.includes(p.hotkey) ? p.hotkey : fallback.hotkey, ...(p.recordingLater ? { recordingLater: true } : {}), ...(p.used ? { used: true } : {}) }
    } catch {
      return fallback
    }
  }

  state(): ScreenState {
    return {
      ...this.prefs(),
      available: this.helper.available() || this.takesClicks(),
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
      if (!this.helper.running()) this.start()
      if (this.helper.running() || this.takesClicks()) void this.begin()
    } else {
      void this.helper.request('stop').catch(() => {})
      this.takeKey(undefined)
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
    if (!this.prefs().on) return
    this.helper.start()
    // A build without the program, or an antivirus that took it: the key, the picture and areas still work.
    if (!this.helper.available() && this.takesClicks()) void this.begin()
  }

  // Windows and X11: the shortcut comes from the system and the clicks land on the light.
  private takesClicks(): boolean {
    return this.deps.as === 'shade' || (!isMac && !onWayland)
  }

  private drawsOnPicture(): boolean {
    return this.deps.as === 'picture' || this.started?.platform === 'wayland'
  }

  private takeKey(hotkey: ScreenPrefs['hotkey'] | undefined): boolean {
    const key = hotkey?.split('+').map((k) => ({ ctrl: 'Control', alt: 'Alt', shift: 'Shift', space: 'Space' })[k]).join('+')
    if (key === this.key) return true
    if (this.key) globalShortcut.unregister(this.key)
    this.key = undefined
    if (!key) return true
    let got = false
    try {
      got = globalShortcut.register(key, () => {
        const held = Date.now() - this.keyAt < HELD
        this.keyAt = Date.now()
        if (!held) void this.trigger()
      })
    } catch (e) {
      console.error('[screen] shortcut', e)
    }
    if (got) this.key = key
    return got
  }

  quit(): void {
    clearInterval(this.waitingPermission)
    if (!isMac) this.takeKey(undefined)
    this.helper.stop()
    this.dropOverlays()
    this.picture?.destroy()
    this.bar?.destroy()
    this.local?.port.close()
  }

  private async begin(): Promise<void> {
    const p = this.prefs()
    if (!p.on) return
    try {
      const started = this.helper.request<Started>('start', { hotkey: p.hotkey, appPid: process.pid })
      const without: Started = { platform: process.platform === 'win32' ? 'windows' : 'x11', units: 'pixels', canPick: true }
      this.started = this.takesClicks() && !isMac ? await started.catch((e: unknown) => (console.error('[screen] the program', e instanceof Error ? e.message : e), without)) : await started
      this.error = undefined
      if (this.takesClicks() && !isMac && !this.takeKey(p.hotkey)) {
        this.started = undefined
        this.error = L('main.screen.hotkeyTaken')
      }
    } catch (e) {
      this.started = undefined
      // macOS without Accessibility: Settings says so and offers to allow it; nothing to log.
      this.error = e instanceof HelperError && e.code === 'no_permission' ? undefined : e instanceof Error ? e.message : String(e)
      if (this.error) console.error('[screen] start', this.error)
    }
    this.tell()
    // Whoever uses it finds the balloon already made (the first one took a third of a second); nobody else pays for its page.
    if (this.started && p.used) setTimeout(() => this.started && this.ensureBar(), WARM).unref?.()
  }

  private ensureBar(): BrowserWindow {
    if (!this.bar || this.bar.isDestroyed()) this.bar = this.createBar()
    return this.bar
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

  private toDipPoint(p: { x: number; y: number }): { x: number; y: number } {
    const { x, y } = this.toDip({ ...p, w: 0, h: 0 })
    return { x, y }
  }

  private displayAt(p: { x: number; y: number }): Rect {
    const { x, y, width, height } = screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) }).bounds
    return { x, y, w: width, h: height }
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
    if (this.barVisible() && !this.mini) return this.hideBar()
    if (this.opening) return
    this.hideBar()
    this.opening = true
    try {
      // Mac and Windows: the bar opens at once with the window's name, and its picture and text come
      // after. Linux draws the bar into its own pictures, so there the picture comes first.
      if (this.started?.platform === 'mac' || this.started?.platform === 'windows') await this.openFast()
      else await this.capture(undefined, { whole: true })
    } finally {
      this.opening = false
    }
    if (this.barVisible() && this.canPick() && !this.needsRecording()) this.startPointing()
  }

  private canPick(): boolean {
    return !!this.started?.canPick && !this.drawsOnPicture()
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

  // The button went down: a click if it comes up there, an area if the pointer draws one first.
  private pressed(from: { x: number; y: number }): void {
    this.dropPress()
    if (!this.pointing || !this.barVisible() || this.overOurs(from)) return
    this.press = { from, drawing: false, follow: setInterval(() => this.drawArea(screen.getCursorScreenPoint()), 16) }
  }

  private drawArea(to: { x: number; y: number }): void {
    const press = this.press
    if (!press || (!press.drawing && Math.hypot(to.x - press.from.x, to.y - press.from.y) < DRAG)) return
    press.drawing = true
    clearTimeout(this.settle)
    this.draw(areaBetween(press.from, to, this.displayAt(press.from)), 'area')
  }

  private released(to: { x: number; y: number }): void {
    const press = this.press
    if (!press) return
    this.drawArea(to)
    this.dropPress()
    if (!this.pointing || !this.barVisible()) return
    if (!press.drawing) return void this.pick(press.from)
    const area = areaBetween(press.from, to, this.displayAt(press.from))
    // Drawn and taken back: what was pointed at before stays.
    if (!area) return this.drawTarget()
    void this.pickArea(area, to)
  }

  private drawingArea(): boolean {
    return !!this.press?.drawing
  }

  private dropPress(): void {
    clearInterval(this.press?.follow)
    this.press = undefined
  }

  private async pickArea(area: Rect, p: { x: number; y: number }): Promise<void> {
    this.lastHit = undefined
    // The pointer rests on its corner: the light goes to another thing only once it moves on purpose.
    this.armed = false
    this.pointedFrom = p
    const from = this.toNative(area)
    const to = this.toNative({ x: area.x + area.w, y: area.y + area.h })
    this.land(area, { x: Math.round((from.x + to.x) / 2), y: Math.round((from.y + to.y) / 2) }, p, true)
    this.bar?.webContents.send('ask:picked', { area: true, ...this.spot() })
    await this.capture(from, { update: true, area: { box: area, w: to.x - from.x, h: to.y - from.y } })
  }

  private async pick(p: { x: number; y: number }): Promise<void> {
    const at = this.toNative(p)
    clearTimeout(this.settle)
    // The balloon goes there at once, by what the pointer was last seen on; the reading may correct it.
    const hit = this.lastHit
    const on = hit && p.x >= hit.box.x - 2 && p.x <= hit.box.x + hit.box.w + 2 && p.y >= hit.box.y - 2 && p.y <= hit.box.y + hit.box.h + 2 ? hit : undefined
    if (on) {
      this.land(on.box, at, p)
      this.bar?.webContents.send('ask:picked', { ...(on.name ? { name: on.name } : {}), ...(on.role ? { role: on.role } : {}), ...(on.editable ? { editable: true } : {}), ...this.spot() })
    }
    await this.capture(at, { update: true })
  }

  // The balloon's place beside what was clicked. `at`: the click in the program's own coordinates.
  private land(box: Rect, at: { x: number; y: number }, p: { x: number; y: number }, area = false): void {
    this.target = { box, at, area }
    this.area = areaOf(screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) }))
    this.place = placeCard(this.area, box, p)
    this.drawTarget()
    this.putBar()
  }

  private spot(): Pick<AskPayload, 'grows' | 'max' | 'stand'> {
    return { grows: this.place.grows, max: this.place.max, stand: this.place.stand }
  }

  private startPointing(): void {
    this.pointing = true
    this.armed = false
    this.lastHit = undefined
    this.pointedFrom = screen.getCursorScreenPoint()
    this.lastPoint = { x: NaN, y: NaN }
    this.showOverlays()
    this.takeClicks(true)
    clearInterval(this.tracking)
    this.tracking = setInterval(() => void this.track(), 33)
    void this.track()
  }

  // The question was sent, or the balloon closed.
  private stopPointing(o: { keep?: boolean } = {}): void {
    this.pointing = false
    this.dropPress()
    clearInterval(this.tracking)
    clearTimeout(this.settle)
    this.tracking = undefined
    this.takeClicks(false)
    if (!o.keep) this.hideOverlays()
    this.tellPointing(false)
  }

  private hideOverlays(): void {
    clearInterval(this.ring)
    this.ring = undefined
    for (const w of this.overlays.values()) if (!w.isDestroyed()) w.hide()
  }

  // Sent: the screen goes back to normal, with a thin ring in the agent's color around what it is about,
  // for as long as that is still there (a window moved or a page scrolled leaves the ring behind).
  private showRing(color: string): void {
    const t = this.target
    if (!t || this.pointing || !this.barVisible() || this.mini) return
    this.showOverlays()
    this.draw(t.box, 'ring', color)
    clearInterval(this.ring)
    // An area isn't a thing on the screen: what is at its middle says whether it is still there.
    let was = t.area ? undefined : t.box
    this.ring = setInterval(() => {
      void this.helper.request<Hit>('at', t.at, 1000).then(
        (hit) => {
          const found = hit.element ?? hit.window
          const box = found && this.toDip(found)
          was ??= box
          if (!box || !was || Math.abs(box.x - was.x) > 3 || Math.abs(box.y - was.y) > 3) this.hideOverlays()
        },
        () => {}
      )
    }, WATCH)
  }

  // Windows and X11: while pointing, the light is a window the pointer doesn't go through.
  private takeClicks(on: boolean): void {
    if (!this.takesClicks()) return
    for (const w of this.overlays.values()) {
      if (w.isDestroyed()) continue
      w.setIgnoreMouseEvents(!on)
      void w.webContents.executeJavaScript(`document.documentElement.classList.toggle('takes', ${on})`).catch(() => {})
    }
    // The balloon stays over it, with its own clicks.
    if (on && this.barVisible()) this.bar!.moveTop()
  }

  // Where the button was, when it was said by one of the lights (or by the picture, on Wayland).
  private lightPoint(e: IpcMainEvent, x: unknown, y: unknown): { x: number; y: number } | 'picture' | undefined {
    if (typeof x !== 'number' || typeof y !== 'number' || e.senderFrame !== e.sender.mainFrame) return undefined
    if (this.picture && !this.picture.isDestroyed() && e.sender === this.picture.webContents) return 'picture'
    for (const [id, w] of this.overlays) {
      if (w.isDestroyed() || e.sender !== w.webContents) continue
      const d = screen.getAllDisplays().find((a) => a.id === id)
      return d && { x: d.bounds.x + x, y: d.bounds.y + y }
    }
    return undefined
  }

  private tellPointing(on: boolean): void {
    if (this.takesClicks() || this.helperPointing === on) return
    this.helperPointing = on
    void this.helper.request('pointing', { on }, 2000).catch(() => {
      this.helperPointing = false
    })
  }

  // Over the balloon (or another window of ours) clicks are its own; anywhere else, they pick.
  private overOurs(p: { x: number; y: number }): boolean {
    return BrowserWindow.getAllWindows().some((w) => {
      if (w.isDestroyed() || !w.isVisible() || [...this.overlays.values()].includes(w)) return false
      // Tucano's window may be open behind the others: on a Mac the program says whether it is the one in front (`own`).
      if (w !== this.bar && isMac) return false
      const b = w.getBounds()
      // The balloon's window is bigger than it: the air around the card is the app's under it.
      const air = w === this.bar ? { x: PAD.x - 4, top: 6, bottom: PAD.bottom - 4 } : { x: 0, top: 0, bottom: 0 }
      return p.x >= b.x + air.x && p.x < b.x + b.width - air.x && p.y >= b.y + air.top && p.y < b.y + b.height - air.bottom
    })
  }

  private drawTarget(): void {
    this.draw(this.target?.box, this.target?.area ? 'area' : 'light')
  }

  // The light on `box`, with the rest of that display dimmed; the edges of an area; or only a ring, in a color.
  private draw(box: Rect | undefined, as: 'light' | 'area' | 'ring' = 'light', color = ''): void {
    for (const [id, w] of this.overlays) {
      if (w.isDestroyed()) continue
      const d = screen.getAllDisplays().find((x) => x.id === id)
      if (!d) continue
      const onIt = !!box && box.x < d.bounds.x + d.bounds.width && box.x + box.w > d.bounds.x && box.y < d.bounds.y + d.bounds.height && box.y + box.h > d.bounds.y
      const local = onIt && box ? { x: box.x - d.bounds.x, y: box.y - d.bounds.y, w: box.w, h: box.h } : null
      void w.webContents.executeJavaScript(`draw(${JSON.stringify({ box: local, as, color })})`).catch(() => {})
    }
  }

  private async track(): Promise<void> {
    if (!this.tracking || this.querying || this.press) return
    const p = screen.getCursorScreenPoint()
    if (p.x === this.lastPoint.x && p.y === this.lastPoint.y) return
    this.lastPoint = p
    clearTimeout(this.settle)
    if (this.overOurs(p)) {
      this.tellPointing(false)
      this.lastHit = undefined
      return this.drawTarget()
    }
    this.tellPointing(true)
    // The light comes once the pointer moves on purpose, not the moment the balloon opens.
    if (!this.armed && Math.hypot(p.x - this.pointedFrom.x, p.y - this.pointedFrom.y) < 8) return
    this.armed = true
    this.querying = true
    try {
      const hit = await this.helper.request<Hit>('at', this.toNative(p), 1000)
      if (!this.tracking) return
      if (hit.own) {
        this.tellPointing(false)
        this.lastHit = undefined
        return this.drawTarget()
      }
      const found = hit.element ?? hit.window
      const box = found ? this.toDip(found) : undefined
      const el = hit.element
      this.lastHit = box ? { box, ...(el?.name ? { name: el.name.slice(0, 80) } : {}), ...(el?.role ? { role: el.role } : {}), ...(el?.editable ? { editable: true } : {}) } : undefined
      // On its way to the balloon the pointer crosses other things: they light up only if it stops there.
      if (this.drawingArea()) return
      if (!this.target) this.draw(box)
      else this.settle = setTimeout(() => this.pointing && (box ? this.draw(box) : this.drawTarget()), SETTLE)
    } catch {
      // A slow app's tree: the next move asks again.
    } finally {
      this.querying = false
    }
  }

  // The light: a transparent window over each display that the pointer goes through.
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
          webPreferences: { preload: this.deps.lightPreload, sandbox: true, contextIsolation: true, nodeIntegration: false }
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
  private contextOf(reading: Reading, area = false): ScreenContext {
    return {
      app: reading.window?.app || L('main.screen.unknownApp'),
      ...(reading.window?.title ? { title: reading.window.title } : {}),
      ...(reading.url ? { url: reading.url } : {}),
      ...(area ? { area: reading.inside ? { text: reading.inside } : {} } : {}),
      ...(reading.element ? { element: { role: reading.element.role, ...(reading.element.name ? { name: reading.element.name } : {}), ...(reading.element.value ? { value: reading.element.value } : {}), ...(reading.element.editable ? { editable: true as const } : {}) } } : {}),
      ...(reading.text ? { text: reading.text } : {})
    }
  }

  private base(context: ScreenContext): AskPayload {
    const server = this.deps.server()
    this.about = context
    return { id: this.shown, lang: lang(), os: process.platform, hotkey: this.prefs().hotkey, screen: context, label: placeLabel(context), canPick: this.canPick(), ...(this.drawsOnPicture() ? { canArea: true } : {}), ...this.spot(), ...(this.needsRecording() ? { needs: 'recording' as const } : {}), ...(server ? { server: server.name } : {}) }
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
  // `area`: what the person drew (`w` and `h` in the program's own size): only that is read and pictured.
  private async capture(point: { x: number; y: number } | undefined, opts: { whole?: boolean; update?: boolean; after?: number; area?: { box: Rect; w: number; h: number } } = {}): Promise<void> {
    const { whole = false, update = false, area } = opts
    const mine = opts.after ?? ++this.seq
    try {
      const reading = await this.helper.request<Reading>('read', { ...point, ...(area ? { w: area.w, h: area.h } : {}) }, 3000).catch((e: unknown): Reading => {
        console.warn('[screen] read', e instanceof Error ? e.message : e)
        return {}
      })
      if (whole) delete reading.element
      const win = area?.box ?? (reading.window && this.toDip(reading.window))
      const pointDip = point && this.toDipPoint(point)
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
      // Without the permission a Mac would ask for it in the middle of the question: the balloon asks first.
      const shot = await (this.started?.platform === 'wayland' ? this.waylandShot() : this.recordingAllowed() ? this.shot(display, win) : Promise.resolve(undefined)).finally(() => {
        if (protect && !protect.isDestroyed()) protect.setContentProtection(false)
        if (!hideBar) return
        this.capturing = false
        this.bar?.show()
        this.bar?.focus()
      })
      if (linux && this.pointing) {
        this.showOverlays()
        this.takeClicks(true)
      }
      if (mine !== this.seq) return
      const el = reading.element && this.toDip(reading.element)
      // What was clicked, as it was read: the balloon goes to it when the pointer had been seen on something else.
      if (update && !whole && !area && point && pointDip && this.pointing) {
        const box = el ?? win
        const now = this.target?.box
        if (box && (!now || this.target?.at.x !== point.x || this.target.at.y !== point.y || [box.x - now.x, box.y - now.y, box.w - now.w, box.h - now.h].some((d) => Math.abs(d) > SAME))) this.land(box, point, pointDip)
      }
      const outline = shot && el && win ? clampRect({ x: (el.x - shot.origin.x) * shot.k, y: (el.y - shot.origin.y) * shot.k, w: el.w * shot.k, h: el.h * shot.k }, shot.image.getSize()) : undefined
      const context = this.contextOf(reading, !!area)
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
    if (this.deps.as === 'picture') this.wide = src.thumbnail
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
      this.wide = image
      const { width, height } = image.getSize()
      const scale = Math.min(1, MAX_IMAGE / Math.max(width, height))
      if (scale < 1) image = image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' })
      return { image, k: scale, origin: { x: 0, y: 0 } }
    } catch (e) {
      console.warn('[screen] wayland picture', e instanceof Error ? e.message : e)
      return undefined
    }
  }

  // Wayland: the picture that was taken, over the whole screen, for an area of it to be drawn.
  private async openPicture(): Promise<void> {
    if (!this.wide || !this.barVisible() || (this.picture && !this.picture.isDestroyed())) return
    const w = new BrowserWindow({
      fullscreen: true,
      frame: false,
      show: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#140c16',
      webPreferences: { preload: this.deps.lightPreload, sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    this.picture = w
    this.pictureFrom = undefined
    w.on('closed', () => this.picture === w && this.closePicture())
    await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PICTURE)}`)
    await w.webContents.executeJavaScript(`start(${JSON.stringify({ src: `data:image/jpeg;base64,${this.wide.toJPEG(90).toString('base64')}`, hint: L('main.screen.drawArea') })})`)
    if (w.isDestroyed()) return
    this.capturing = true // the balloon isn't being left
    this.bar?.hide()
    w.show()
    w.focus()
  }

  private closePicture(): void {
    const w = this.picture
    this.picture = undefined
    if (w && !w.isDestroyed()) w.destroy()
    this.pictureFrom = undefined
    if (!this.capturing) return
    this.capturing = false
    this.bar?.show()
    this.bar?.focus()
    this.bar?.webContents.focus()
  }

  private async drawnOnPicture(to: { x: number; y: number }): Promise<void> {
    const from = this.pictureFrom
    const w = this.picture
    this.pictureFrom = undefined
    if (!from || !w || !this.wide) return
    const img = (await w.webContents.executeJavaScript('place()')) as Rect
    const box = areaBetween(from, to, img)
    if (!box) return
    const k = this.wide.getSize().width / img.w
    const area = clampRect({ x: (box.x - img.x) * k, y: (box.y - img.y) * k, w: box.w * k, h: box.h * k }, this.wide.getSize())
    this.closePicture()
    if (!area) return
    let image = this.wide.crop({ x: Math.round(area.x), y: Math.round(area.y), width: Math.round(area.w), height: Math.round(area.h) })
    const scale = Math.min(1, MAX_IMAGE / Math.max(area.w, area.h))
    if (scale < 1) image = image.resize({ width: Math.round(area.w * scale), height: Math.round(area.h * scale), quality: 'best' })
    const { element: _, ...about } = this.about ?? { app: L('main.screen.unknownApp') }
    this.bar?.webContents.send('ask:show', { ...this.base({ ...about, area: {} }), image: { data: image.toJPEG(86).toString('base64'), mime: 'image/jpeg', ...image.getSize() }, update: true } satisfies AskPayload)
  }

  private recordingAllowed(): boolean {
    return !isMac || systemPreferences.getMediaAccessStatus('screen') === 'granted'
  }

  // macOS, the first time: the balloon says why before the system asks. "Not now" isn't asked again here
  // (Settings › Tucano on screen still offers it), and questions go without the picture.
  private needsRecording(): boolean {
    return !this.recordingAllowed() && !this.prefs().recordingLater
  }

  private answerRecording(yes: boolean): void {
    if (yes) {
      void this.allow()
      return this.hideBar()
    }
    writeFileSync(this.deps.prefsFile, JSON.stringify({ ...this.prefs(), recordingLater: true }))
    if (this.barVisible() && this.canPick()) this.startPointing()
  }

  // A text the agent wrote, in the field it is about (no text: what was there, back). False: this program
  // can't be written in from outside, or the field changed meanwhile; the balloon copies it instead.
  private async write(text: string | undefined): Promise<boolean> {
    try {
      return (await this.helper.request<{ done: boolean }>('write', text === undefined ? { undo: true } : { text }, 6000)).done
    } catch {
      return false
    }
  }

  private createBar(): BrowserWindow {
    const win = new BrowserWindow({
      width: CARD + PAD.x * 2,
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
    win.setAlwaysOnTop(true, 'screen-saver', 1) // over the light, which is over everything else
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.on('blur', () => this.left())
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
    const bar = this.ensureBar()
    await this.barReady
    const prefs = this.prefs()
    if (!prefs.used) writeFileSync(this.deps.prefsFile, JSON.stringify({ ...prefs, used: true }))
    this.target = undefined
    this.busy = false
    this.mini = false
    this.area = areaOf(display)
    this.place = placeCard(this.area)
    // Shown at the card's own height: the page draws, says its size, and only then the window shows.
    const sized = new Promise<void>((resolve) => {
      this.sized = resolve
      setTimeout(resolve, 120)
    })
    bar.webContents.send('ask:show', { ...payload, ...this.spot(), id: ++this.shown })
    await sized
    this.sized = undefined
    this.putBar()
    if (isMac) bar.showInactive()
    else bar.show()
    bar.focus()
    bar.webContents.focus()
  }

  private resize(width: number, height: number): void {
    // A card that just left the page measures nothing.
    if (width < 1 || height < 1) return
    this.card = { w: Math.max(40, Math.min(Math.round(width), CARD)), h: Math.max(40, Math.round(height)) }
    this.putBar()
    this.sized?.()
  }

  // The window around the card: its top stays still as the answer grows, or its bottom when it opened upward.
  private putBar(): void {
    const bar = this.bar
    if (!bar || bar.isDestroyed()) return
    const { w, h } = this.mini ? this.card : { w: CARD, h: Math.min(this.card.h, this.place.max) }
    const top = this.mini ? this.area.y + this.area.h - 20 - h : this.place.grows === 'up' ? this.place.y - h : this.place.y
    const left = this.mini ? this.area.x + this.area.w - 22 - w : this.place.x
    const next = { x: left - PAD.x, y: top - PAD.top, width: w + PAD.x * 2, height: h + PAD.top + PAD.bottom }
    const b = bar.getBounds()
    if (b.x !== next.x || b.y !== next.y || b.width !== next.width || b.height !== next.height) bar.setBounds(next)
  }

  // The person went on with something else: an answer on its way waits for them in the corner.
  private left(): void {
    if (!this.barVisible() || this.bar!.webContents.isDevToolsOpened() || this.capturing || this.mini) return
    if (this.busy) this.shrink()
    else this.hideBar()
  }
  private shrink(): void {
    clearInterval(this.leaving)
    this.mini = true
    this.hideOverlays()
    this.bar?.webContents.send('ask:mini', true)
  }

  private expand(): void {
    const bar = this.bar
    if (!this.mini || !bar || bar.isDestroyed()) return
    this.mini = false
    bar.webContents.send('ask:mini', false)
    bar.focus()
    bar.webContents.focus()
    // A Mac says nothing when a panel that came back from the corner loses the focus: it is looked at.
    let had = false
    clearInterval(this.leaving)
    this.leaving = setInterval(() => {
      if (!this.barVisible()) return clearInterval(this.leaving)
      if (bar.isFocused()) had = true
      else if (had) this.left()
    }, 150)
  }

  private barVisible(): boolean {
    return !!this.bar && !this.bar.isDestroyed() && this.bar.isVisible()
  }

  private hideBar(): void {
    clearInterval(this.leaving)
    this.stopPointing()
    this.target = undefined
    this.wide = undefined
    this.busy = false
    this.mini = false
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
    if (method === 'screenAsk' && this.pointing) {
      this.stopPointing({ keep: true })
      if (this.target) this.showRing(ORANGE)
      else this.hideOverlays()
    }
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

const areaOf = (d: Display): Rect => ({ x: d.workArea.x, y: d.workArea.y, w: d.workArea.width, h: d.workArea.height })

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

// The light's page: everything dimmed but what is under the pointer. Once the question is sent, only a thin
// ring around it. No easing on its place: it is where the pointer is, now.
const OVERLAY = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden}
.takes{cursor:crosshair}
.takes body{background:rgba(20,12,22,.01)}
#light{position:fixed;left:0;top:0;border-radius:10px;opacity:0;will-change:transform;box-shadow:0 0 0 1.5px rgba(255,250,240,.55),0 0 0 9999px rgba(20,12,22,.42);transition:opacity .18s}
#light.area{border-radius:3px;transition:none}
#light.ring{box-shadow:0 0 0 2px var(--c)}
</style></head><body><div id="light"></div><script>
const el=document.getElementById('light')
window.draw=(s)=>{
  if(!s.box){el.style.opacity=0;return}
  const p={light:5,area:0,ring:3}[s.as],b=s.box
  el.className=s.as
  if(s.color)el.style.setProperty('--c',s.color)
  Object.assign(el.style,{transform:'translate('+(b.x-p)+'px,'+(b.y-p)+'px)',width:(b.w+p*2)+'px',height:(b.h+p*2)+'px',opacity:1})
}
</script></body></html>`

// The picture's page (Wayland): the screen as it was, dimmed but for the area being drawn.
const PICTURE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#140c16;overflow:hidden;cursor:crosshair;user-select:none}
img{position:fixed;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}
#light{position:fixed;left:0;top:0;border-radius:3px;box-shadow:0 0 0 1.5px rgba(255,250,240,.55),0 0 0 9999px rgba(20,12,22,.42)}
p{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);margin:0;padding:10px 16px;border-radius:12px;background:#fffdfa;color:#2b2026;font:15px/1.4 system-ui,sans-serif;pointer-events:none}
</style></head><body><img alt=""><div id="light"></div><p></p><script>
const img=document.querySelector('img'),el=document.getElementById('light'),hint=document.querySelector('p');let from
window.start=(s)=>{hint.textContent=s.hint;img.src=s.src;return img.decode().then(()=>true)}
window.place=()=>{const k=Math.min(innerWidth/img.naturalWidth,innerHeight/img.naturalHeight),w=img.naturalWidth*k,h=img.naturalHeight*k;return{x:(innerWidth-w)/2,y:(innerHeight-h)/2,w,h}}
const draw=(a,b)=>Object.assign(el.style,{transform:'translate('+Math.min(a.x,b.x)+'px,'+Math.min(a.y,b.y)+'px)',width:Math.abs(a.x-b.x)+'px',height:Math.abs(a.y-b.y)+'px'})
addEventListener('pointerdown',(e)=>{if(!e.button){from={x:e.clientX,y:e.clientY};hint.hidden=true;draw(from,from)}})
addEventListener('pointermove',(e)=>from&&draw(from,{x:e.clientX,y:e.clientY}))
addEventListener('pointerup',()=>{from=undefined})
</script></body></html>`
