// A server's page that crashes is made again at once; when it can't be (its access no longer opens),
// the window goes back to this computer's page and stops saying a server is shown: that page turns
// off its drag strips while one is (#970), and would come back with no way to drag the window.
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

class Contents extends EventEmitter {
  destroyed = false
  isDestroyed = (): boolean => this.destroyed
  close = (): void => void (this.destroyed = true)
  loadURL = async (): Promise<void> => {}
  focus = (): void => {}
  setWindowOpenHandler = (): void => {}
}
const views: { webContents: Contents }[] = []
vi.mock('electron', () => ({
  dialog: { showMessageBox: vi.fn(async () => ({ response: 0 })) },
  session: { fromPartition: () => ({ cookies: { set: async () => {} }, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDevicePermissionHandler() {} }) },
  shell: { openExternal: vi.fn() },
  WebContentsView: class {
    webContents = new Contents()
    setBounds(): void {}
    constructor() {
      views.push(this)
    }
  },
  BrowserWindow: class {}
}))

const { Servers } = await import('../src/main/servers')

const win = { isDestroyed: () => false, getContentBounds: () => ({ width: 1000, height: 800 }), setTitle() {}, contentView: { addChildView() {}, removeChildView() {} } }
let dir = ''
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('a server’s page that crashes', () => {
  it('goes back to this computer when it can’t be made again', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tucano-servers-'))
    writeFileSync(join(dir, 'servers.json'), JSON.stringify([{ id: 's1', origin: 'https://kobi.example.com', token: 'sealed', open: true }]))
    let opens = true
    const servers = new Servers({ dataDir: () => dir, seal: (t) => t, unseal: () => (opens ? 'token' : null), changed: () => {}, window: () => win as never, showLocal: () => {} })

    await servers.show('s1')
    expect(servers.summary()[0]?.open).toBe(true)

    opens = false
    views[0]!.webContents.emit('render-process-gone')
    await vi.waitFor(() => expect(servers.summary()[0]?.open).toBe(false))
    expect(servers.list()[0]?.open).toBeFalsy()
  })
})
