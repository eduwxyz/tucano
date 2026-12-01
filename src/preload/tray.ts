import { contextBridge, ipcRenderer } from 'electron'

// The panel under the toucan in the menu bar (src/main/tray-panel.ts) gets only this: its numbers,
// a new reading, the app's window and its own height. No bridge to the core.
contextBridge.exposeInMainWorld('trayPanel', {
  onData: (cb: (data: unknown) => void): void => {
    ipcRenderer.on('tray-panel:data', (_e, data: unknown) => cb(data))
    ipcRenderer.send('tray-panel:ready')
  },
  refresh: (): void => ipcRenderer.send('tray-panel:refresh'),
  open: (): void => ipcRenderer.send('tray-panel:open'),
  size: (height: number): void => ipcRenderer.send('tray-panel:size', height)
})
