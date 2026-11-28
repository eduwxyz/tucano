// The hidden window that opens the extractor page for a video (src/core/video-page.ts): Electron's own
// Chromium decodes the video, so no ffmpeg ships with the app. The page is plain web code served from a
// loopback address the core opens for one job; it has no Node and no bridge to the app.
import { BrowserWindow, session } from 'electron'

// Windows by the address they were opened with, so the core can close one when its job is done.
const open = new Map<string, () => void>()

// Resolves true when the core closed the window, false when it crashed, failed to load or timed out.
export function openVideoPage(url: string, timeoutMs: number): Promise<boolean> {
  // Only the core's own loopback server: never an address somebody else could hand over.
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return Promise.resolve(false)
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 720,
      // It never plays, only seeks; a window nobody sees must still decode at full speed.
      webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'video' }
    })
    let ok = false
    const end = (): void => {
      if (!win.isDestroyed()) win.destroy()
    }
    const timer = setTimeout(end, timeoutMs)
    session.fromPartition('video').setPermissionRequestHandler((_wc, _permission, allow) => allow(false))
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.on('render-process-gone', end)
    win.webContents.on('did-fail-load', (_e, _code, _why, _url, isMainFrame) => isMainFrame && end())
    win.once('closed', () => {
      clearTimeout(timer)
      open.delete(url)
      resolve(ok)
    })
    open.set(url, () => {
      ok = true
      end()
    })
    void win.loadURL(url).catch(end)
  })
}

export const closeVideoPage = (url: string): void => open.get(url)?.()
