// Tucanos on servers (docs/server.md), shown in the app's own window: picking one puts its page
// over the app, under a bar the app draws (BAR px) to go back. The page is in a view of its own,
// which brings its own bridge to its core over HTTP: it never gets this app's preload, so a server,
// even one taken over, can't reach this computer through it. Its own small preload
// (src/preload/server.ts) only hands the app the notifications to show. Each server keeps its own
// session (cookies, storage), apart from this app's and from the others'.
import { BrowserWindow, dialog, session, shell, WebContentsView, type MenuItemConstructorOptions, type Session, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { L } from '../shared/lang'
import { isOutsideLink } from '../shared/links'
import { frameMayLeave } from '../shared/mini-app-kit'
import { CALM_MS, isPreviewOf, isServerFile, onServer, pairProblem, parsePairing, retryIn, serverMayHave, serverName, unreachablePage, type ServerNote } from '../shared/servers'
import { redeemCode, thisDevice } from './redeem'

interface Saved {
  id: string
  origin: string
  token: string // sealed with the system's keychain
  open?: boolean // it was on screen when the app last quit: it comes back there
  node?: boolean // this computer is lent to it: its agents use this computer's terminal, files, browser and apps (core/node-link.ts)
  label?: string // what its workspace is called there, as its page last said (own)
  net?: boolean // its agents' browsers may go out through this computer's internet (core/net-link.ts), apart from the rest
}

// The app's bar above a server's page (the renderer's ServerBar): where to go back. A page that
// draws the way back in its own workspace menu says so (own), and then fills the window: an older
// server's page, or one that isn't drawn yet (it doesn't answer, it's still loading), keeps the bar.
export const BAR = 40
// How long a server's page may wait for the server's first answer before it's taken as not loading.
const HANG_MS = 15_000

// What the app's own page sees of a server: never its token.
export interface ServerInfo {
  id: string
  name: string // its address, as people read it
  label?: string // what its workspace is called there: for lists, never where the person decides to trust it
  origin: string
  open: boolean // on screen now, in the app's window
  node: boolean // this computer is lent to it
  net: boolean // its browsers may use this computer's internet
  own: boolean // its page draws the way back itself (its workspace menu): no bar over it
}

// paired; cancelled (the person said no); invalid (not a pairing link); unsafe (nowhere safe to keep it);
// used (a one-time code already spent or past its time); unreachable (the server didn't answer)
export type PairResult = 'paired' | 'cancelled' | 'invalid' | 'unsafe' | 'used' | 'unreachable'

// A server this computer lends something to, with its key: the computer itself, its internet, or both.
export interface LentLink {
  serverId: string
  origin: string
  token: string
  node: boolean
  net: boolean
}

export interface ServersDeps {
  dataDir: () => string
  seal: (text: string) => string | null // null: this computer can't keep it safely
  unseal: (sealed: string) => string | null
  changed: () => void // the menus and the app's page list the servers, and which is on screen
  lent?: (links: LentLink[]) => void // the servers this computer is lent to, with their keys, for the core
  window: () => BrowserWindow | null // the app's window, where a server is shown
  showLocal: () => void // the app's window, on screen
}

// What a server's page may ask for: notifications, writing to the clipboard, the microphone for
// dictation (audio only), full screen. Never the camera, the screen, files, devices or the location.
function guard(ses: Session, origin: string): void {
  ses.setPermissionRequestHandler((_c, permission, done, details) => {
    if (!onServer((details as { requestingUrl?: string }).requestingUrl ?? '', origin)) return done(false)
    if (permission === 'media') {
      const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
      return done(types.length > 0 && types.every((t) => t === 'audio'))
    }
    done(['notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission))
  })
  ses.setPermissionCheckHandler((_c, permission, requestingOrigin) => serverMayHave(permission, requestingOrigin, origin))
  ses.setDevicePermissionHandler(() => false)
}

export class Servers {
  private views = new Map<string, WebContentsView>() // kept while the app runs: going back and forth is instant
  private owned = new Set<string>() // the servers whose page draws the way back itself, as it is now
  private active: string | null = null // the server on screen; null: this computer
  private host: BrowserWindow | null = null // the window the view is in now
  private guarded = new WeakSet<Session>()
  private quitting = false
  // A server's page that didn't load: the address it was at, since when, how many tries so far, the next one.
  private retries = new Map<string, { url: string; since: number; n: number; timer?: ReturnType<typeof setTimeout> }>()
  private hangs = new Map<string, ReturnType<typeof setTimeout>>() // a load still waiting for the server's first answer
  private crashed = new Map<string, number>() // when each server's page last crashed

  constructor(private deps: ServersDeps) {}

  private file(): string {
    return join(this.deps.dataDir(), 'servers.json')
  }

  list(): Saved[] {
    try {
      const l = JSON.parse(readFileSync(this.file(), 'utf8')) as Saved[]
      return Array.isArray(l) ? l.filter((s) => s && typeof s.id === 'string' && typeof s.origin === 'string' && typeof s.token === 'string') : []
    } catch {
      return []
    }
  }

  private save(list: Saved[]): void {
    writeFileSync(this.file(), JSON.stringify(list, null, 2), { mode: 0o600 })
    this.deps.changed()
    this.deps.lent?.(this.lentLinks())
  }

  // The servers this computer is lent to, each with its key opened from the keychain (one it can't open is left out).
  lentLinks(): LentLink[] {
    return this.list().flatMap((s) => {
      if (!s.node && !s.net) return []
      const token = this.deps.unseal(s.token)
      return token ? [{ serverId: s.id, origin: s.origin, token, node: !!s.node, net: !!s.net }] : []
    })
  }

  // Lends this computer to a server, or stops: the core calls it, or hangs up, right away.
  setNode(id: string, on: boolean, what: 'node' | 'net' = 'node'): void {
    const list = this.list()
    if (!list.some((s) => s.id === id)) return
    this.save(list.map((s) => (s.id === id ? { ...s, [what]: on || undefined } : s)))
  }

  summary(): ServerInfo[] {
    return this.list().map((s) => ({ id: s.id, name: serverName(s.origin), ...(s.label ? { label: s.label } : {}), origin: s.origin, open: this.active === s.id, node: !!s.node, net: !!s.net, own: this.owned.has(s.id) }))
  }

  // What a server's workspace is called, said by its page; kept, so the lists have it before the page loads.
  called(id: string, label: string | undefined): void {
    const list = this.list()
    const s = list.find((x) => x.id === id)
    if (!s || !label || s.label === label) return
    s.label = label
    writeFileSync(this.file(), JSON.stringify(list, null, 2), { mode: 0o600 })
    this.deps.changed()
  }

  // A server's page draws the way back in its own menu (on), or stopped (its menu is gone: the
  // first run's screens, a page going away). The bar comes back the moment it stops.
  own(id: string, on: boolean): void {
    if (this.owned.has(id) === on || !this.views.has(id)) return
    if (on) this.owned.add(id)
    else this.owned.delete(id)
    if (this.active === id) this.place()
    this.deps.changed()
  }

  // A pairing link from outside the app (the system, the menu's clipboard): it says so when it isn't one.
  async pairFromOutside(link: string): Promise<void> {
    const r = await this.pair(link, true)
    if (r !== 'invalid' && r !== 'used' && r !== 'unreachable') return
    const { title, detail } = pairProblem(r)
    await dialog.showMessageBox({ type: 'warning', message: title, detail })
  }


  // A pairing link. One from outside the app may come from any web page (it can make the system
  // hand one over), so the person is asked first, with the address in plain sight. One pasted in
  // Settings was put there by the person, who reads the same warning on that screen.
  async pair(link: string, ask: boolean): Promise<PairResult> {
    const p = parsePairing(link)
    if (!p) return 'invalid'
    const name = serverName(p.origin)
    const { response } = !ask ? { response: 0 } : await dialog.showMessageBox({
      type: 'question',
      buttons: [L('main.servers.connect'), L('main.servers.cancel')],
      defaultId: 0,
      cancelId: 1,
      message: L('main.servers.connectToTheTucanoAtName', { name }),
      detail: L('main.servers.thisLinkGivesAccessToATucano')
    })
    if (response !== 0) return 'cancelled'
    // A one-time code is spent here, after the click, never by opening the link: a key of this
    // computer's own comes back, and it signs in the way the server's token would.
    let token: string
    if ('code' in p) {
      const r = await redeemCode(p.origin, p.code, thisDevice(hostname(), process.platform))
      if ('error' in r) return r.error
      token = r.key
    } else token = p.token
    const sealed = this.deps.seal(token)
    if (!sealed) {
      await dialog.showMessageBox({
        type: 'error',
        message: L('main.servers.thisAccessCantBeKeptSafely'),
        detail: L('main.servers.systemsPasswordStoreIsnt')
      })
      return 'unsafe'
    }
    const list = this.list()
    const known = list.find((s) => s.origin === p.origin)
    // A new token for a server already here: its page starts again with it.
    if (known) this.drop(known.id)
    const id = known?.id ?? randomUUID()
    // Paired again, with a new key: not lent any more. The key could be someone else's (a link someone sent),
    // and the computer would be theirs on that server: the person turns it on again, knowing.
    this.save([...list.filter((s) => s.origin !== p.origin), { id, origin: p.origin, token: sealed, open: true }])
    await this.show(id)
    return 'paired'
  }

  // A server on screen, in the app's window, over the app; made the first time, kept after.
  async show(id: string): Promise<void> {
    const s = this.list().find((x) => x.id === id)
    if (!s) return
    let view = this.views.get(id)
    if (!view || view.webContents.isDestroyed()) {
      const made = await this.making(s)
      // Not made again (its access can't be opened any more) while it was the one on screen, its
      // page crashed: back to this computer, not a window that still says a server is shown (#970).
      if (!made) return void (this.active === id && this.showLocal())
      view = made
    }
    this.active = id
    this.setOpen(id, true)
    this.place()
    this.deps.showLocal() // the window, in front
    view.webContents.focus()
    this.deps.changed()
  }

  // The server on screen, for what asks its Tucano from outside its page (Tucano na tela, src/main/screen-ask.ts).
  onScreen(): { name: string; contents: WebContents } | null {
    const view = this.active ? this.views.get(this.active) : undefined
    const saved = this.active ? this.list().find((x) => x.id === this.active) : undefined
    return view && saved && !view.webContents.isDestroyed() ? { name: serverName(saved.origin), contents: view.webContents } : null
  }

  // Back to this computer's Tucano, in the same window.
  showLocal(): void {
    if (this.active) this.setOpen(this.active, false)
    this.active = null
    this.place()
    this.deps.changed()
  }

  // The view on screen, or none, in the app's window as it is now (made again, resized).
  place(): void {
    const win = this.deps.window()
    if (this.host && this.host !== win && !this.host.isDestroyed()) for (const v of this.views.values()) this.host.contentView.removeChildView(v)
    this.host = win
    if (!win || win.isDestroyed()) return
    for (const [id, v] of this.views) if (id !== this.active) win.contentView.removeChildView(v)
    const view = this.active ? this.views.get(this.active) : undefined
    if (!view) return void win.setTitle('Tucano')
    const { width, height } = win.getContentBounds()
    const top = this.owned.has(this.active!) ? 0 : BAR
    view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) })
    win.contentView.addChildView(view)
    const s = this.list().find((x) => x.id === this.active)
    if (s) win.setTitle(`Tucano · ${serverName(s.origin)}`)
  }

  // One view per server, even when it's asked for again while the first is being made.
  private pending = new Map<string, Promise<WebContentsView | null>>()
  private making(s: Saved, quiet = false): Promise<WebContentsView | null> {
    const p = this.pending.get(s.id) ?? this.make(s, quiet).finally(() => this.pending.delete(s.id))
    this.pending.set(s.id, p)
    return p
  }

  private async make(s: Saved, quiet = false): Promise<WebContentsView | null> {
    const token = this.deps.unseal(s.token)
    if (!token) {
      console.error('[servers] the saved access could not be unsealed')
      if (!quiet) void dialog.showMessageBox({ type: 'error', message: L('main.servers.couldntOpenTheSavedAccess'), detail: L('main.servers.connectAgainWithTheServers') })
      return null
    }
    const ses = session.fromPartition(`persist:server-${s.id}`)
    if (!this.guarded.has(ses)) {
      guard(ses, s.origin)
      this.guarded.add(ses)
    }
    // Signed in the way the server's own link would: its cookie, so the token is never in an address.
    await ses.cookies.set({ url: s.origin, name: 'tucano', value: token, httpOnly: true, secure: s.origin.startsWith('https:'), sameSite: 'lax', expirationDate: Date.now() / 1000 + 365 * 86400 })
    const name = serverName(s.origin)
    const webPreferences = { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false }
    // Only the server's own page gets the notifications' preload, not an agent's page from it.
    const view = new WebContentsView({ webPreferences: { ...webPreferences, preload: join(import.meta.dirname, '../preload/server.cjs') } })
    const wc = view.webContents
    this.views.set(s.id, view)
    // A window of this server's own session, where its sign-in is (the system's browser hasn't signed
    // in to the server). It goes only to the server and its preview addresses; the rest opens in the system.
    const windowOptions = { width: 1100, height: 760, title: `Tucano · ${name}`, webPreferences }
    const fence = (child: BrowserWindow): void => {
      const keep = (event: { preventDefault: () => void }, url: string): void => {
        if (onServer(url, s.origin) || isPreviewOf(url, s.origin)) return
        event.preventDefault()
        if (isOutsideLink(url)) void shell.openExternal(url)
      }
      child.webContents.on('will-navigate', keep)
      child.webContents.on('will-redirect', keep)
      child.webContents.setWindowOpenHandler(({ url }) => {
        if (isOutsideLink(url) && !onServer(url, s.origin) && !isPreviewOf(url, s.origin)) void shell.openExternal(url)
        return { action: 'deny' }
      })
    }
    // One of the server's files (a PDF, say): in this view it would replace the page, with no way back,
    // so it gets a window of its own, on screen once there's something to show. One that isn't shown but
    // saved (a .docx) is downloaded from this view, as before, and leaves no empty window behind.
    const openFile = (url: string): void => {
      const child = new BrowserWindow({ ...windowOptions, show: false })
      fence(child)
      const saved = (event: { preventDefault: () => void }, _item: unknown, from: WebContents): void => {
        if (child.isDestroyed() || from !== child.webContents || child.isVisible()) return
        event.preventDefault()
        child.destroy()
        if (!wc.isDestroyed()) wc.downloadURL(url)
      }
      ses.on('will-download', saved)
      child.once('closed', () => ses.removeListener('will-download', saved))
      child.webContents.once('did-navigate', () => child.show())
      // The server didn't answer: Chromium's own error page, better than a click that does nothing.
      child.webContents.once('did-fail-load', (_e, code) => void (code !== -3 && !child.isDestroyed() && child.show())) // -3: became a download
      child.loadURL(url).catch(() => {})
    }
    // Only the server's own pages in this view. Web and mail links open in the system, and the server's
    // files in a window of their own; anything else (a local file, the app's own tucano: pages, another
    // server) goes nowhere. An agent's page, opened from the panel, gets a window too.
    wc.setWindowOpenHandler(({ url }) => {
      if (onServer(url, s.origin) && new URL(url).pathname.startsWith('/preview/')) return { action: 'allow', overrideBrowserWindowOptions: windowOptions }
      if (isServerFile(url, s.origin)) openFile(url)
      else if (isOutsideLink(url) && !onServer(url, s.origin)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    wc.on('did-create-window', fence)
    const stay = (event: { preventDefault: () => void }, url: string): void => {
      const file = isServerFile(url, s.origin)
      if (onServer(url, s.origin) && !file) return
      event.preventDefault()
      if (file) openFile(url)
      else if (isOutsideLink(url)) void shell.openExternal(url)
    }
    wc.on('will-navigate', stay)
    wc.on('will-redirect', stay)
    // A mini-app's page from the server never goes anywhere else (frameMayLeave).
    wc.on('will-frame-navigate', (e) => {
      if (!frameMayLeave(e.frame?.url ?? '', e.isMainFrame)) e.preventDefault()
    })
    wc.on('will-attach-webview', (e) => e.preventDefault())
    // Didn't load (the computer just woke and its network isn't back, the server is restarting): tries
    // again by itself, sooner first; waking up or coming back to the app tries at once. Meanwhile the
    // window says it's reconnecting, and only after half a minute that the server didn't answer.
    // All of it here, in the app: it works the same with a server of any version, kept up to date or not.
    const failed = (url: string): void => {
      this.unhang(s.id)
      const r = this.retries.get(s.id) ?? { url: `${s.origin}/`, since: Date.now(), n: 0 }
      if (onServer(url, s.origin)) r.url = url
      const seconds = retryIn(r.n++)
      clearTimeout(r.timer)
      r.timer = setTimeout(() => this.retry(s.id), seconds * 1000)
      this.retries.set(s.id, r)
      const long = Date.now() - r.since >= CALM_MS
      void wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(unreachablePage(name, s.origin, r.url, seconds, long))}`).catch(() => {})
    }
    // A load the server never answers (after a sleep, the old connection can be dead without the
    // system knowing it yet) would leave the window blank for minutes: cut after HANG_MS, and taken
    // as a load that failed. Only until the server's first answer: a slow page after that is fine.
    wc.on('did-start-navigation', (d) => {
      if (!d.isMainFrame || d.isSameDocument || !onServer(d.url, s.origin)) return
      this.unhang(s.id)
      this.hangs.set(s.id, setTimeout(() => {
        this.hangs.delete(s.id)
        if (wc.isDestroyed() || !wc.isLoading()) return
        wc.stop() // ends in a did-fail-load -3, left alone below
        failed(d.url)
      }, HANG_MS))
    })
    // A new page (a reload, the server's own restart) says again, once drawn, that it has the way back.
    // The server answered: nothing left to try again (a failed load's error page finishes loading at
    // the server's address too, but never gets here). Unless what answered is the proxy in front of
    // a server that isn't up yet (502, 503): a blank page otherwise, so taken as not loading.
    wc.on('did-navigate', (_e, url, code) => {
      this.unhang(s.id)
      this.own(s.id, false)
      if (!onServer(url, s.origin)) return
      if (code >= 500) failed(url)
      else this.settle(s.id)
    })
    wc.on('did-fail-load', (_e, code, _desc, url, mainFrame) => {
      if (!mainFrame || code === -3) return // -3: a navigation cut short, not a failure
      failed(url)
    })
    // Its page crashed, or the system took its memory while the computer slept: made again at once
    // (on screen if it was), unless it crashed a moment ago too; then back to this computer, not a loop.
    wc.on('render-process-gone', () => {
      const shown = this.active === s.id
      this.drop(s.id)
      if (this.quitting) return
      const again = Date.now() - (this.crashed.get(s.id) ?? 0) > 60_000
      this.crashed.set(s.id, Date.now())
      if (!again) return void (shown && this.showLocal())
      if (shown) void this.show(s.id).catch(() => this.showLocal())
      else void this.making(s, true).catch(() => {})
    })
    // Not awaited: the view is there, its page comes as the server answers (or the page above says why not).
    void wc.loadURL(`${s.origin}/`).catch(() => {})
    return view
  }

  // The server whose page this is: its main frame, on its own address. Anything else, none.
  serverOf(sender: WebContents, frameUrl: string | undefined): string | undefined {
    for (const [id, v] of this.views) {
      if (v.webContents !== sender) continue
      const s = this.list().find((x) => x.id === id)
      return s && frameUrl && onServer(frameUrl, s.origin) ? id : undefined
    }
    return undefined
  }

  // Something for every server's page (the app's update state).
  tell(channel: string, payload: unknown): void {
    for (const v of this.views.values()) if (!v.webContents.isDestroyed()) v.webContents.send(channel, payload)
  }

  // A click on a server's notification: that server on screen, at what it's about.
  async openNote(id: string, note: ServerNote): Promise<void> {
    await this.show(id)
    const v = this.views.get(id)
    if (!v || v.webContents.isDestroyed()) return
    const go = (): void => v.webContents.send('server:open', { conversationId: note.conversationId, threadId: note.threadId, messageId: note.messageId, page: note.page })
    if (v.webContents.isLoading()) v.webContents.once('did-finish-load', go)
    else go()
  }

  // A server's page that didn't load, asked again (at its time, or now).
  private retry(id: string): void {
    const r = this.retries.get(id)
    const v = this.views.get(id)
    if (!r) return
    clearTimeout(r.timer)
    if (!v || v.webContents.isDestroyed()) return void this.retries.delete(id)
    void v.webContents.loadURL(r.url).catch(() => {})
  }

  private settle(id: string): void {
    this.unhang(id)
    clearTimeout(this.retries.get(id)?.timer)
    this.retries.delete(id)
  }

  private unhang(id: string): void {
    clearTimeout(this.hangs.get(id))
    this.hangs.delete(id)
  }

  // The computer woke up, or the app came back on screen: each page that didn't load is tried now,
  // and from the start of its waits again (the network may still take a few seconds). Every page is
  // drawn again too: after a wake the system can lose what was drawn and leave a view blank.
  wake(): void {
    for (const [id, r] of this.retries) {
      r.n = 0
      this.retry(id)
    }
    this.repaint()
  }

  // The views drawn again (the GPU process went away, the computer woke), not left blank.
  repaint(): void {
    for (const v of this.views.values()) if (!v.webContents.isDestroyed()) v.webContents.invalidate()
  }

  // A server's view, gone (forgotten, paired again, crashed).
  private drop(id: string): void {
    this.settle(id)
    const v = this.views.get(id)
    if (!v) return
    this.views.delete(id)
    this.owned.delete(id)
    if (this.host && !this.host.isDestroyed()) this.host.contentView.removeChildView(v)
    if (!v.webContents.isDestroyed()) v.webContents.close()
  }

  private setOpen(id: string, open: boolean): void {
    const list = this.list()
    const s = list.find((x) => x.id === id)
    if (!s || !!s.open === open) return
    s.open = open
    writeFileSync(this.file(), JSON.stringify(list, null, 2), { mode: 0o600 })
  }

  // Forgetting a server: its window, its cookie and storage, its saved access. Settings asks in
  // its own dialog first; the menu asks here.
  async forget(id: string, ask: boolean): Promise<boolean> {
    const s = this.list().find((x) => x.id === id)
    if (!s) return false
    const { response } = !ask ? { response: 0 } : await dialog.showMessageBox({
      type: 'warning',
      buttons: [L('main.servers.forget'), L('main.servers.cancel')],
      defaultId: 1,
      cancelId: 1,
      message: L('main.servers.forgetTheTucanoAtServername', { serverName: serverName(s.origin) }),
      detail: L('main.servers.onlyThisComputerForgetsThe')
    })
    if (response !== 0) return false
    if (this.active === id) this.showLocal()
    this.drop(id)
    await session.fromPartition(`persist:server-${id}`).clearStorageData()
    this.save(this.list().filter((x) => x.id !== id))
    return true
  }

  // At launch: the server that was on screen when the app quit, on screen again.
  // The others load behind it, off screen, so their notifications come from the start.
  restore(): void {
    const last = this.list().find((s) => s.open)
    if (last) void this.show(last.id).catch((e: unknown) => console.error('[servers] restore', e instanceof Error ? e.message : e))
    for (const s of this.list()) if (s.id !== last?.id && !this.views.has(s.id)) void this.making(s, true).catch((e: unknown) => console.error('[servers] restore', e instanceof Error ? e.message : e))
  }

  quit(): void {
    this.quitting = true
  }

  // For the tray: each server, to show.
  windowsMenu(): MenuItemConstructorOptions[] {
    return this.list().map((s): MenuItemConstructorOptions => ({ label: serverName(s.origin), click: () => void this.show(s.id) }))
  }

  // For the app's menu: this computer, each server, and pairing.
  menu(pasted: () => string | Promise<string>): MenuItemConstructorOptions[] {
    const list = this.list()
    return [
      { label: L('main.servers.thisComputer'), click: () => (this.showLocal(), this.deps.showLocal()) },
      ...this.windowsMenu(),
      { type: 'separator' },
      { label: L('main.servers.connectWithTheCopiedLink'), click: () => void Promise.resolve(pasted()).then((t) => this.pairFromOutside(t)) },
      ...(list.length
        ? [{ label: L('main.servers.forgetAServer'), submenu: list.map((s): MenuItemConstructorOptions => ({ label: serverName(s.origin), click: () => void this.forget(s.id, true) })) }]
        : [])
    ]
  }
}
