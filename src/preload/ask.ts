import { contextBridge, ipcRenderer } from 'electron'

// The bar of Tucano na tela (src/main/screen-ask.ts) gets only this: what the question is about (when it
// opens, and when something is clicked on screen), whether a click on screen picks, its four calls to
// the core of the place on screen, and its own size, closing and pointing again.
contextBridge.exposeInMainWorld('tucanoAsk', {
  onShow: (cb: (payload: unknown) => void): void => {
    ipcRenderer.on('ask:show', (_e, payload: unknown) => cb(payload))
  },
  onHidden: (cb: () => void): void => {
    ipcRenderer.on('ask:hidden', () => cb())
  },
  onPicked: (cb: (hit: unknown) => void): void => {
    ipcRenderer.on('ask:picked', (_e, hit: unknown) => cb(hit))
  },
  onPointing: (cb: (on: boolean) => void): void => {
    ipcRenderer.on('ask:pointing', (_e, on: unknown) => cb(on === true))
  },
  point: (): void => ipcRenderer.send('ask:point'),
  call: (method: string, params?: unknown): Promise<unknown> => ipcRenderer.invoke('ask:call', method, params),
  resize: (height: number): void => ipcRenderer.send('ask:resize', height),
  close: (): void => ipcRenderer.send('ask:close'),
  open: (conversationId: string): void => ipcRenderer.send('ask:open', conversationId)
})
