// Each agent's browser (spec §24): a hidden window of Electron's Chromium with
// a session of its own, so its logins stay apart from everything else and last
// between conversations. The core decides what to do; this file only drives the
// page and reports back. "Assumir" shows the same window so I can log in.
import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, session, type DownloadItem, type WebContents } from 'electron'
import { L } from '../shared/lang'
import { cookieOfSite, onSite, siteOrigins } from '../shared/lane'
import { AT, fillRefused, FILL, HIDE_SECRETS, POINT, PICK, SNAPSHOT, TEXT } from '../shared/page'
import { MAX_FILE_BYTES, type BrowserOp, type BrowserReply as Reply } from '../shared/types'
import { land, partialFolder, refuse } from '../core/downloads'

const W = 1280
const H = 800
const WORLD = 1001 // an isolated world: same DOM, but the page can't see or touch our variables
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const KEYS: Record<string, { code: string; char?: string }> = {
  enter: { code: 'Enter', char: '\r' },
  escape: { code: 'Escape' },
  tab: { code: 'Tab' },
  backspace: { code: 'Backspace' },
  space: { code: 'Space', char: ' ' },
  arrowdown: { code: 'Down' },
  arrowup: { code: 'Up' },
  arrowleft: { code: 'Left' },
  arrowright: { code: 'Right' },
  pagedown: { code: 'PageDown' },
  pageup: { code: 'PageUp' }
}

// Every `agentId` below is a lane: one profile of one agent (shared/lane.ts). Alone that is the agent's id, as
// it always was; with several people an agent has one per person and one for the team, each with a session,
// a window and downloads of its own.
export class Browsers {
  private wins = new Map<string, BrowserWindow>()
  private reopening = new Map<string, Promise<void>>()
  private titles = new Map<string, string>() // "Lia's browser · close the window to hand it back", from the core
  private quitting = false
  private wired = new Set<string>() // the sessions whose downloads are already taken care of

  constructor(
    private onShown: (agentId: string, shown: boolean) => void,
    private namespace = '',
    // Where each lane's downloads land (core/downloads.ts); without it, nothing downloads.
    private downloads?: (agentId: string) => string
  ) {}

  // "{page} — Lia's browser · close the window to hand it back".
  private titled(agentId: string, page: string): string {
    const own = this.titles.get(agentId) ?? L('main.browser.browser')
    return page ? `${page} — ${own}` : own
  }

  quit(): void {
    this.quitting = true
    for (const w of this.wins.values()) w.destroy()
    this.wins.clear()
  }

  private partition(agentId: string): string {
    return `persist:navegador-${this.namespace}${agentId}`
  }

  private win(agentId: string): BrowserWindow {
    const existing = this.wins.get(agentId)
    if (existing && !existing.isDestroyed()) return existing
    const ses = session.fromPartition(this.partition(agentId))
    // A plain Chrome, as far as sites can tell: some refuse logins in "embedded" browsers.
    ses.setUserAgent(ses.getUserAgent().replace(/\s(agent-desk|Tucano|Electron)\/\S+/g, ''))
    ses.setPermissionRequestHandler((_wc, _perm, done) => done(false)) // no camera, mic, location, notifications
    if (!this.wired.has(agentId)) {
      this.wired.add(agentId)
      const folder = this.downloads?.(agentId)
      if (folder) rmSync(partialFolder(folder), { recursive: true, force: true }) // left by a download the app quit in the middle of
      ses.on('will-download', (_e, item) => this.download(agentId, item))
    }
    const win = new BrowserWindow({
      show: false,
      width: W,
      height: H,
      useContentSize: true,
      title: L('main.browser.browser'),
      webPreferences: { partition: this.partition(agentId), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    })
    // The page's own title would hide whose browser this is and how to hand it back: it goes in front.
    win.on('page-title-updated', (e, title) => {
      e.preventDefault()
      win.setTitle(this.titled(agentId, title))
    })
    // New tabs open in place while the agent drives; as real windows while I do.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (win.isVisible()) return { action: 'allow', overrideBrowserWindowOptions: { webPreferences: { partition: this.partition(agentId), sandbox: true } } }
      if (/^https?:\/\//.test(url)) void win.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    // Closing it hands the browser back to the agent; it keeps its page and logins.
    win.on('close', (e) => {
      if (this.quitting) return
      e.preventDefault()
      win.hide()
      this.fresh(agentId, win)
    })
    win.on('hide', () => {
      this.onShown(agentId, false)
      setImmediate(() => this.fresh(agentId, win))
    })
    win.on('show', () => this.onShown(agentId, true))
    this.wins.set(agentId, win)
    return win
  }

  // A window that was shown and hidden again stops painting (captures fail or
  // hang), so handing it back swaps it for a new hidden one on the same page.
  // The logins live in the session, so they stay.
  private fresh(agentId: string, old: BrowserWindow): void {
    if (this.quitting || this.wins.get(agentId) !== old) return
    const url = old.webContents.getURL()
    this.wins.delete(agentId) // from now on every action goes to the new window
    setImmediate(() => old.destroy())
    this.onShown(agentId, false)
    const wc = this.win(agentId).webContents
    const p = /^https?:/.test(url) ? wc.loadURL(url).catch(() => {}).then(() => this.settle(wc)) : Promise.resolve()
    this.reopening.set(agentId, p)
    void p.finally(() => this.reopening.get(agentId) === p && this.reopening.delete(agentId))
  }

  async run(agentId: string, op: BrowserOp, args: Record<string, unknown> = {}): Promise<Reply> {
    await this.reopening.get(agentId)
    if (op === 'close' || op === 'clear') {
      this.wins.get(agentId)?.destroy()
      this.wins.delete(agentId)
      if (op === 'clear') await session.fromPartition(this.partition(agentId)).clearData()
      return { url: '', title: '' }
    }
    // Another way out to the internet is the real Chrome's alone (core/exits.ts).
    if (op === 'exit') return { url: this.wins.get(agentId)?.webContents.getURL() ?? '', title: '' }
    // Signs this profile out of one site: its cookies (the site's, its parts' and its domain's) and what it
    // stored there go; every other site stays signed in. No window is made for it: the session is enough.
    if (op === 'forget') {
      const site = String(args['site'] ?? '')
      const open = this.wins.get(agentId)
      const wc = open && !open.isDestroyed() ? open.webContents : undefined
      if (!site) return { url: wc?.getURL() ?? '', title: '' }
      // A page of that site left open would write its storage back, and still show who was signed in.
      // Its own origin is cleared by name too: it may be a part of the site, or on a port of its own.
      const here = wc && onSite(wc.getURL(), site) ? new URL(wc.getURL()).origin : undefined
      if (wc && here) await wc.loadURL('about:blank').catch(() => {})
      const ses = session.fromPartition(this.partition(agentId))
      for (const c of await ses.cookies.get({})) {
        if (!c.domain || !cookieOfSite(c.domain, site)) continue
        await ses.cookies.remove(`http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path ?? '/'}`, c.name).catch(() => {})
      }
      for (const origin of new Set([...siteOrigins(site), ...(here ? [here] : [])])) await ses.clearStorageData({ origin }).catch(() => {})
      return { url: wc?.getURL() ?? '', title: '' }
    }
    const win = this.win(agentId)
    const wc = win.webContents
    const iso = <T>(code: string): Promise<T> => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]) as Promise<T>
    const here = (): Reply => ({ url: wc.getURL(), title: wc.getTitle(), shown: win.isVisible() })
    const point = (at: { x: number; y: number }): Reply['point'] => {
      const [w, h] = win.getContentSize() as [number, number]
      return { x: at.x / w, y: at.y / h }
    }

    switch (op) {
      case 'show':
        if (typeof args['title'] === 'string') this.titles.set(agentId, args['title'])
        win.setTitle(this.titled(agentId, wc.getTitle()))
        win.show()
        win.focus()
        return here()
      case 'hide':
        win.hide()
        this.fresh(agentId, win)
        return { url: wc.getURL(), title: wc.getTitle(), shown: false }
      // A real window is not something this fallback can do: it is one window, the app's. The page's
      // own note (shared/wall.ts) is the answer, and the person can take it over.
      case 'headful':
        return { ...here(), headful: false }
      // Only Google Chrome is driven closely enough for it (core/chrome-captcha.ts): here it's the person's to solve.
      case 'captcha':
        return { ...here(), frame: await this.frame(win) }
      case 'open': {
        const url = String(args['url'] ?? '')
        if (!/^https?:\/\//.test(url)) throw new Error(L('main.browser.onlyHttpAndHttpsAddresses'))
        await Promise.race([
          wc.loadURL(url).catch((e: Error) => {
            // A redirect or a page that changes itself aborts the first load; the page still comes.
            if (!/ERR_ABORTED/.test(e.message)) throw e
          }),
          wait(30_000)
        ])
        await this.settle(wc)
        return { ...here(), frame: await this.frame(win) }
      }
      case 'snapshot':
        return { ...(await iso<Reply>(SNAPSHOT)), shown: win.isVisible() }
      case 'click': {
        const at = typeof args['ref'] === 'number' ? await iso<{ x: number; y: number } | null>(POINT(args['ref'], false)) : { x: Number(args['x']), y: Number(args['y']) }
        if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) throw new Error(L('main.browser.thatElementIsntOnThePage'))
        await wait(80) // after scrolling it into view
        this.click(wc, at.x, at.y)
        await this.settle(wc)
        return { ...here(), point: point(at), frame: await this.frame(win) }
      }
      case 'at':
        return { ...here(), under: (await iso<Reply['under'] | null>(AT(Number(args['x']) || 0, Number(args['y']) || 0))) ?? undefined }
      case 'type': {
        const ref = Number(args['ref'])
        const text = String(args['text'] ?? '')
        const at = await iso<{ x: number; y: number; select: boolean } | null>(POINT(ref, false))
        if (!at) throw new Error(L('main.browser.thatFieldIsntOnThePageAnymore'))
        if (at.select) {
          const r = await iso<true | string[]>(PICK(ref, text))
          if (r !== true) throw new Error(L('main.browser.thatListHasNoTextTheOptions', { text, r: r.join(', ') }))
        } else {
          await wait(80)
          this.click(wc, at.x, at.y)
          await wait(120)
          await iso(POINT(ref, true)) // focus, and select what's there so the text replaces it
          await wc.insertText(text)
          await wait(150) // the page reacts to the input (autocomplete, validation) before Enter
        }
        if (args['enter'] === true) this.key(wc, 'enter')
        await this.settle(wc)
        return { ...here(), point: point(at), frame: await this.frame(win) }
      }
      case 'fill': {
        // A saved login (browser_login): checked in the page right before typing, on that exact origin
        // and, for a password, in a password field. Errors never carry the text: it may be the password.
        const ref = Number(args['ref'])
        const text = String(args['text'] ?? '')
        const password = args['password'] === true
        const check = (focus: boolean): string => FILL(ref, String(args['origin'] ?? ''), password, focus, password && focus ? text : '')
        const at = await iso<{ x: number; y: number } | string>(check(false))
        if (typeof at === 'string') throw new Error(fillRefused(at))
        await wait(80)
        this.click(wc, at.x, at.y)
        await wait(120)
        const again = await iso<{ x: number; y: number } | string>(check(true))
        if (typeof again === 'string') throw new Error(fillRefused(again))
        await wc.insertText(text)
        await wait(150)
        await this.settle(wc)
        return { ...here(), point: point(at), frame: await this.frame(win) }
      }
      case 'key': {
        const key = String(args['key'] ?? '').toLowerCase().replace(/[^a-z]/g, '')
        if (!KEYS[key]) throw new Error(L('main.browser.unknownKeyUseOneOfTheseKeys', { keys: Object.keys(KEYS).join(', ') }))
        this.key(wc, key)
        await this.settle(wc)
        return { ...here(), frame: await this.frame(win) }
      }
      case 'scroll': {
        const [w, h] = win.getContentSize() as [number, number]
        wc.sendInputEvent({ type: 'mouseWheel', x: Math.round(w / 2), y: Math.round(h / 2), deltaX: -Number(args['dx'] ?? 0), deltaY: -Number(args['dy'] ?? 600) })
        await wait(500)
        return { ...here(), frame: await this.frame(win) }
      }
      case 'back':
        if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
        await this.settle(wc)
        return { ...here(), frame: await this.frame(win) }
      case 'text':
        return { ...here(), text: wc.getURL() === '' ? '' : await iso<string>(TEXT) }
      case 'frame': {
        if (args['toPoint'] !== true) return { ...here(), frame: await this.frame(win) }
        // One pixel of the picture is one of the page, whatever the screen: what the agent points at is there.
        const size = await iso<{ w: number; h: number; scrollY: number }>('({ w: innerWidth, h: innerHeight, scrollY: Math.round(scrollY) })')
        return { ...here(), ...size, frame: await this.frame(win, size.w) }
      }
      case 'input': // only Chrome on a server takes input from the panel; a window here is used directly
        throw new Error('input is for a windowless browser')
    }
  }

  // A download goes to the agent's own folder, through .partial, and never past the size limit:
  // one that is or grows bigger is cancelled and the agent told (core/downloads.ts).
  private download(agentId: string, item: DownloadItem): void {
    const folder = this.downloads?.(agentId)
    if (!folder) return item.cancel()
    const name = item.getFilename()
    if (item.getTotalBytes() > MAX_FILE_BYTES) {
      refuse(folder, name, item.getTotalBytes())
      return item.cancel()
    }
    const partial = partialFolder(folder)
    mkdirSync(partial, { recursive: true })
    const file = join(partial, randomUUID())
    item.setSavePath(file)
    let refused = false
    item.on('updated', () => {
      if (refused || item.getReceivedBytes() <= MAX_FILE_BYTES) return
      refused = true
      refuse(folder, name, item.getReceivedBytes())
      item.cancel()
    })
    item.once('done', (_e, state) => {
      if (state !== 'completed' || refused) return void rmSync(file, { force: true })
      try {
        land(folder, file, name, item.getURL())
      } catch {
        rmSync(file, { force: true })
      }
    })
  }

  private click(wc: WebContents, x: number, y: number): void {
    const p = { x: Math.round(x), y: Math.round(y) }
    wc.sendInputEvent({ type: 'mouseMove', ...p })
    wc.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1 })
  }

  private key(wc: WebContents, name: string): void {
    const k = KEYS[name]!
    wc.sendInputEvent({ type: 'keyDown', keyCode: k.code })
    if (k.char) wc.sendInputEvent({ type: 'char', keyCode: k.char })
    wc.sendInputEvent({ type: 'keyUp', keyCode: k.code })
  }

  // Lets what an action started finish: a navigation, a request, a re-render.
  private async settle(wc: WebContents): Promise<void> {
    await wait(300)
    if (wc.isLoading()) await Promise.race([new Promise<void>((r) => wc.once('did-stop-loading', () => r())), wait(15_000)])
    await wait(400)
  }

  // Never waits more than 5 s: a page that can't be painted gives no frame, not a stuck agent.
  private async frame(win: BrowserWindow, width?: number): Promise<string | undefined> {
    // A saved password shown as text ("show password") goes back to dots first.
    if (win.webContents.getURL()) await Promise.race([(win.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: HIDE_SECRETS }]) as Promise<unknown>).catch(() => {}), wait(1000)])
    let img = await Promise.race([win.webContents.capturePage(undefined, { stayHidden: true }).catch(() => null), wait(5000).then(() => null)])
    if (!img || img.isEmpty()) return undefined
    if (width ? img.getSize().width !== width : img.getSize().width > W) img = img.resize({ width: width ?? W, quality: 'good' })
    return img.toJPEG(70).toString('base64')
  }
}
