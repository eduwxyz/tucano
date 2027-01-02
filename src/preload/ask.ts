import { contextBridge, ipcRenderer } from 'electron'

// The balloon of Tucano on screen (src/main/screen-ask.ts) gets only this: what the question is about (when
// it opens, and when something is clicked on screen), its few calls to the core of the place on screen, its
// own size and closing, and putting a text it was given in the field that was clicked.
const on = (channel: string, cb: (value: unknown) => void): void => {
  ipcRenderer.on(channel, (_e, value: unknown) => cb(value))
}
contextBridge.exposeInMainWorld('tucanoAsk', {
  onShow: (cb: (payload: unknown) => void): void => on('ask:show', cb),
  onHidden: (cb: () => void): void => on('ask:hidden', () => cb()),
  onPicked: (cb: (hit: unknown) => void): void => on('ask:picked', cb),
  onMini: (cb: (mini: boolean) => void): void => on('ask:mini', (v) => cb(v === true)),
  call: (method: string, params?: unknown): Promise<unknown> => ipcRenderer.invoke('ask:call', method, params),
  resize: (width: number, height: number): void => ipcRenderer.send('ask:resize', width, height),
  busy: (on: boolean): void => ipcRenderer.send('ask:busy', on),
  ring: (color: string): void => ipcRenderer.send('ask:ring', color),
  expand: (): void => ipcRenderer.send('ask:expand'),
  write: (text?: string): Promise<boolean> => ipcRenderer.invoke('ask:write', text),
  copy: (text: string): void => ipcRenderer.send('ask:copy', text),
  recording: (yes: boolean): void => ipcRenderer.send('ask:recording', yes),
  area: (): void => ipcRenderer.send('ask:area'),
  close: (): void => ipcRenderer.send('ask:close'),
  open: (conversationId: string): void => ipcRenderer.send('ask:open', conversationId)
})
