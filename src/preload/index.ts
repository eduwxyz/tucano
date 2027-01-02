import { contextBridge, ipcRenderer, webUtils } from 'electron'

// The page asks for a port to the core; it arrives here and is handed to the
// page through window.postMessage, the only way to pass a port across
// context isolation.
ipcRenderer.on('core:port', (event) => {
  window.postMessage('core:port', '*', event.ports)
})

contextBridge.exposeInMainWorld('tucano', {
  workspaces: {
    list: () => ipcRenderer.invoke('workspaces:list'),
    create: (name?: string) => ipcRenderer.invoke('workspaces:create', name),
    delete: (id?: string) => ipcRenderer.invoke('workspaces:delete', id),
    duplicate: (id: string, name?: string, parts?: object) => ipcRenderer.invoke('workspaces:duplicate', id, name, parts),
    setPaused: (paused: boolean, id?: string) => ipcRenderer.invoke('workspaces:pause', paused, id),
    switch: (id: string) => ipcRenderer.invoke('workspaces:switch', id),
    rename: (id: string, name: string) => ipcRenderer.invoke('workspaces:rename', id, name),
    setPicture: (id: string, picture: string) => ipcRenderer.invoke('workspaces:setPicture', id, picture),
    subscribe: (cb: (list: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, list: unknown): void => cb(list)
      ipcRenderer.on('workspaces', listener)
      return () => ipcRenderer.removeListener('workspaces', listener)
    }
  },
  connect: (): void => ipcRenderer.send('core:connect'),
  pickFolder: (o?: { start?: string; hidden?: boolean }): Promise<string | null> => ipcRenderer.invoke('pick-folder', o) as Promise<string | null>,
  // A picture: the one on the clipboard, so a connector's icon can be pasted in instead of picked, or one
  // right-clicked in a conversation, saved where the person says or put in the clipboard.
  image: {
    paste: (): Promise<{ mime: string; data: string } | null> => ipcRenderer.invoke('image:fromClipboard') as Promise<{ mime: string; data: string } | null>,
    save: (
      url: string,
      title: string,
      opts?: { dir?: string; dialog?: boolean }
    ): Promise<{ result: 'saved'; path: string; folder: string } | { result: 'missing_folder'; folder: string } | { result: 'cancelled' | 'failed' }> =>
      ipcRenderer.invoke('image:save', { url, title, ...(opts ?? {}) }) as Promise<
        { result: 'saved'; path: string; folder: string } | { result: 'missing_folder'; folder: string } | { result: 'cancelled' | 'failed' }
      >,
    copy: (url: string): Promise<boolean> => ipcRenderer.invoke('image:clipboard', { url }) as Promise<boolean>,
    read: (url: string): Promise<{ mime: string; data: string } | null> => ipcRenderer.invoke('image:read', { url }) as Promise<{ mime: string; data: string } | null>,
    // Where a picture goes in one click before the person has saved one themselves.
    folder: (): Promise<{ folder: string } | null> => ipcRenderer.invoke('image:folder') as Promise<{ folder: string } | null>
  },
  // A picked file's path, so the core reads a big .zip in parts instead of through the page.
  pathOf: (file: File): string => webUtils.getPathForFile(file),
  // A click on a notification opens its conversation, the thread it's about, and goes to its message.
  onNavigate: (cb: (conversationId: string, threadId?: string, messageId?: string) => void): void => {
    const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
    ipcRenderer.on('navigate', (_e, id: unknown, thread: unknown, message: unknown) => typeof id === 'string' && cb(id, text(thread), text(message)))
  },
  // …or a screen (a skill proposal opens Skills).
  onNavigatePage: (cb: (page: 'skills' | 'servers') => void): void => {
    ipcRenderer.on('navigate-page', (_e, page: unknown) => (page === 'skills' || page === 'servers') && cb(page))
  },
  // The core's process ended: the page says so and offers to reload, which starts a new one.
  onCoreDown: (cb: () => void): void => {
    ipcRenderer.on('core:down', () => cb())
  },
  // The Mac's page swipe — a mouse whose side buttons play it (Logi Options+), the trackpad's own
  // gesture — never reaches the page as a click: main hears it and sends the direction (nav-keys.ts).
  onSwipe: (cb: (direction: 'left' | 'right') => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, direction: unknown): void => {
      if (direction === 'left' || direction === 'right') cb(direction)
    }
    ipcRenderer.on('swipe', listener)
    return () => ipcRenderer.removeListener('swipe', listener)
  },
  // Settings › General › Notifications: one now, to see that they come.
  testNotify: (): Promise<unknown> => ipcRenderer.invoke('notify:test'),
  // The conversation on screen: the Mac doesn't notify about the one you're reading.
  viewing: (conversationId: string | null): void => ipcRenderer.send('viewing', conversationId),
  // "Enviar feedback": a picture of this window, before the dialog opens over it (null: it didn't work).
  capture: (): Promise<unknown> => ipcRenderer.invoke('window:capture'),
  // The app's own updates.
  updateState: (): Promise<unknown> => ipcRenderer.invoke('update:state'),
  onUpdate: (cb: (state: unknown) => void): void => {
    ipcRenderer.on('update', (_e, state: unknown) => cb(state))
  },
  // Linux with Omarchy: the desktop's theme, and whether the window follows it (src/main/omarchy.ts).
  omarchy: {
    // Before the page's first frame: the window opens in the theme's colours, not Tucano's for a moment.
    initial: ((): unknown => {
      try { return ipcRenderer.sendSync('omarchy:initial') } catch { return null }
    })(),
    state: (): Promise<unknown> => ipcRenderer.invoke('omarchy:state'),
    set: (on: boolean): Promise<unknown> => ipcRenderer.invoke('omarchy:set', on),
    onChanged: (cb: (state: unknown) => void): (() => void) => {
      const listener = (_e: unknown, state: unknown): void => cb(state)
      ipcRenderer.on('omarchy', listener)
      return () => ipcRenderer.removeListener('omarchy', listener)
    }
  },
  // Tucano na tela (src/main/screen-ask.ts): its settings, for this computer.
  screen: {
    state: (): Promise<unknown> => ipcRenderer.invoke('screen:state'),
    set: (prefs: { on?: boolean; hotkey?: string }): Promise<unknown> => ipcRenderer.invoke('screen:set', prefs),
    allow: (): Promise<unknown> => ipcRenderer.invoke('screen:allow'),
    onChanged: (cb: (state: unknown) => void): (() => void) => {
      const listener = (_e: unknown, state: unknown): void => cb(state)
      ipcRenderer.on('screen', listener)
      return () => ipcRenderer.removeListener('screen', listener)
    }
  },
  checkUpdates: (): void => ipcRenderer.send('update:check'),
  installUpdate: (): void => ipcRenderer.send('update:install'),
  // Seu iPhone: the app on the phone, over the home Wi-Fi (src/main/home-phone.ts).
  phone: {
    state: (): Promise<unknown> => ipcRenderer.invoke('home-phone:state'),
    set: (on: boolean): Promise<unknown> => ipcRenderer.invoke('home-phone:set', on),
    code: (): Promise<unknown> => ipcRenderer.invoke('home-phone:code'),
    onChanged: (cb: (state: unknown) => void): (() => void) => {
      const listener = (_e: unknown, state: unknown): void => cb(state)
      ipcRenderer.on('home-phone', listener)
      return () => ipcRenderer.removeListener('home-phone', listener)
    }
  },
  // Tucanos on servers, shown in this window over the app (Settings › Servers, the workspace list).
  servers: {
    list: (): Promise<unknown> => ipcRenderer.invoke('servers:list'),
    pair: (link: string): Promise<unknown> => ipcRenderer.invoke('servers:pair', link),
    open: (id: string): void => ipcRenderer.send('servers:open', id),
    local: (): void => ipcRenderer.send('servers:local'),
    forget: (id: string): Promise<unknown> => ipcRenderer.invoke('servers:forget', id),
    setNode: (id: string, on: boolean): void => ipcRenderer.send('servers:node', id, on),
    setNet: (id: string, on: boolean): void => ipcRenderer.send('servers:net', id, on),
    openAgents: (id: string): void => ipcRenderer.send('servers:agents', id),
    // Returns how to stop listening: each screen showing the list listens while it's open.
    onChanged: (cb: () => void): (() => void) => {
      const listener = (): void => cb()
      ipcRenderer.on('servers', listener)
      return () => ipcRenderer.removeListener('servers', listener)
    }
  }
})
