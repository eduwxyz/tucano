import { contextBridge, ipcRenderer } from 'electron'

// The bar of Tucano na tela (src/main/screen-ask.ts) gets only this: what was picked when it opens,
// its four calls to the core of the place on screen, and its own size and closing.
contextBridge.exposeInMainWorld('tucanoAsk', {
  onShow: (cb: (payload: unknown) => void): void => {
    ipcRenderer.on('ask:show', (_e, payload: unknown) => cb(payload))
  },
  onHidden: (cb: () => void): void => {
    ipcRenderer.on('ask:hidden', () => cb())
  },
  call: (method: string, params?: unknown): Promise<unknown> => ipcRenderer.invoke('ask:call', method, params),
  resize: (height: number): void => ipcRenderer.send('ask:resize', height),
  close: (): void => ipcRenderer.send('ask:close'),
  open: (conversationId: string): void => ipcRenderer.send('ask:open', conversationId)
})
