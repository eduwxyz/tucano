// A server's own file (a PDF an agent linked) opened from its page: in a window of its own with that
// server's sign-in, never over the page, which has no way back from it.
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Open = (d: { url: string }) => { action: string }
class Contents extends EventEmitter {
  open: Open = () => ({ action: 'deny' })
  downloads: string[] = []
  isDestroyed = (): boolean => false
  loadURL = async (): Promise<void> => {}
  downloadURL = (url: string): void => void this.downloads.push(url)
  focus = (): void => {}
  setWindowOpenHandler = (h: Open): void => void (this.open = h)
}
const h = vi.hoisted(() => ({ views: [] as unknown[], windows: [] as unknown[], external: [] as string[], ses: null as unknown }))
class Win extends EventEmitter {
  webContents = new Contents()
  visible = false
  destroyed = false
  loaded = ''
  constructor(public options: { webPreferences?: { session?: unknown; preload?: string } }) {
    super()
    h.windows.push(this)
  }
  isDestroyed = (): boolean => this.destroyed
  isVisible = (): boolean => this.visible
  show = (): void => void (this.visible = true)
  destroy = (): void => {
    this.destroyed = true
    this.emit('closed')
  }
  loadURL = async (url: string): Promise<void> => void (this.loaded = url)
}
vi.mock('electron', () => ({
  dialog: {},
  session: { fromPartition: () => h.ses },
  shell: { openExternal: async (url: string) => void h.external.push(url) },
  WebContentsView: class {
    webContents = new Contents()
    setBounds(): void {}
    constructor() {
      h.views.push(this)
    }
  },
  BrowserWindow: Win
}))

const { Servers } = await import('../src/main/servers')

const origin = 'https://kobi.example.com'
const pdf = `${origin}/artifact/0193b6a0-1111-7aaa-8bbb-cccccccccccc/report.pdf`
const win = { isDestroyed: () => false, getContentBounds: () => ({ width: 1000, height: 800 }), setTitle() {}, contentView: { addChildView() {}, removeChildView() {} } }
let dir = ''
let page: Contents
let ses: EventEmitter

beforeEach(async () => {
  h.views.length = h.windows.length = h.external.length = 0
  ses = Object.assign(new EventEmitter(), { cookies: { set: async () => {} }, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDevicePermissionHandler() {} })
  h.ses = ses
  dir = mkdtempSync(join(tmpdir(), 'tucano-servers-'))
  writeFileSync(join(dir, 'servers.json'), JSON.stringify([{ id: 's1', origin, token: 'sealed', open: true }]))
  await new Servers({ dataDir: () => dir, seal: (t) => t, unseal: () => 'token', changed: () => {}, window: () => win as never, showLocal: () => {} }).show('s1')
  page = (h.views[0] as { webContents: Contents }).webContents
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const click = (url: string): boolean => {
  const event = { preventDefault: vi.fn() }
  page.emit('will-navigate', event, url)
  return event.preventDefault.mock.calls.length > 0
}
const windows = (): Win[] => h.windows as Win[]

describe("a server's file, opened from its page", () => {
  it('opens in a window with the server’s sign-in, and the page stays', () => {
    expect(click(pdf)).toBe(true)
    expect(h.external).toEqual([])
    expect(windows()).toHaveLength(1)
    const [w] = windows()
    expect(w!.loaded).toBe(pdf)
    expect(w!.options.webPreferences?.session).toBe(ses)
    expect(w!.options.webPreferences?.preload).toBeUndefined()
    expect(w!.visible).toBe(false)
    w!.webContents.emit('did-navigate')
    expect(w!.visible).toBe(true)
  })

  it('does the same for a link to a new window', () => {
    expect(page.open({ url: pdf })).toEqual({ action: 'deny' })
    expect(windows().map((w) => w.loaded)).toEqual([pdf])
  })

  it('downloads one that is saved, not shown, with no empty window left', () => {
    click(pdf)
    const [w] = windows()
    const event = { preventDefault: vi.fn() }
    ses.emit('will-download', event, {}, w!.webContents)
    expect(event.preventDefault).toHaveBeenCalled()
    expect(w!.destroyed).toBe(true)
    expect(page.downloads).toEqual([pdf])
    expect(ses.listenerCount('will-download')).toBe(0)
  })

  it('leaves the server’s pages in place and sends other sites to the system', () => {
    expect(click(`${origin}/`)).toBe(false)
    expect(click('https://example.com/')).toBe(true)
    expect(windows()).toHaveLength(0)
    expect(h.external).toEqual(['https://example.com/'])
  })
})
