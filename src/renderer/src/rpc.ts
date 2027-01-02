import { L } from '../../shared/lang'
import type { CoreEvent, Method, Params, Request, Result, Wire } from '../../shared/rpc'
import type { UpdateState } from '../../shared/types'
import type { OmarchyState } from '../../shared/omarchy'
import type { WorkspaceList, WorkspaceParts } from '../../shared/workspaces'
import type { DesktopPlaces, Lending, LendingAnswer, LendingAsk, Place } from '../../shared/servers'
import type { ScreenHotkey, ScreenState } from '../../shared/screen'

// Seu iPhone: on, where the phone finds this computer, and how many are on the line now.
export type NotifyState = 'on' | 'ask' | 'blocked' | 'insecure' | 'unsupported'

export type PhoneState = { on: boolean; address: string; connected: number; workspace: string; error?: string }

declare global {
  interface Window {
    tucano: {
      workspaces?: {
        list: () => Promise<WorkspaceList>
        create: (name?: string) => Promise<void>
        delete: (id?: string) => Promise<void>
        duplicate: (id: string, name?: string, parts?: WorkspaceParts) => Promise<string>
        setPaused: (paused: boolean, id?: string) => Promise<void>
        switch: (id: string) => Promise<void>
        rename: (id: string, name: string) => Promise<void>
        setPicture: (id: string, picture: string) => Promise<void>
        subscribe: (cb: (list: WorkspaceList) => void) => () => void
      }
      connect: () => void
      pickFolder: (o?: { start?: string; hidden?: boolean }) => Promise<string | null> // start: from the home folder
      // desktop only: the picture on the clipboard, if there is one; a right-clicked picture, saved where
      // the person says or put in the clipboard. `dir` without `dialog` is the one click into the last
      // folder; `dialog` opens the system's.
      image?: {
        paste: () => Promise<{ mime: string; data: string } | null>
        save: (
          url: string,
          title: string,
          opts?: { dir?: string; dialog?: boolean }
        ) => Promise<{ result: 'saved'; path: string; folder: string } | { result: 'missing_folder'; folder: string } | { result: 'cancelled' | 'failed' }>
        copy: (url: string) => Promise<boolean>
        read: (url: string) => Promise<{ mime: string; data: string } | null>
        // The folder a one-click save lands in before anything has been saved: the system's own.
        folder?: () => Promise<{ folder: string } | null>
      }
      pathOf?: (file: File) => string // a dropped or picked file's path on this computer (desktop only)
      upload?: (file: File, purpose?: 'message') => Promise<string> // a file sent to the server, and where it landed there (server only)
      onNavigate: (cb: (conversationId: string, threadId?: string, messageId?: string) => void) => void
      onNavigatePage?: (cb: (page: 'skills' | 'servers' | 'connectors') => void) => void // desktop; on a server's page in the app, 'connectors' is the computer lent to it, and the agents that use it
      openLending?: () => void // a server's page in the desktop app: this computer's Tucano, on Settings › Servers
      // A server's page in the desktop app: this computer's workspaces and the servers, for its own
      // workspace menu; going to one; and whether that menu is drawn (own), so the app's bar goes away.
      places?: {
        list: () => Promise<DesktopPlaces | null>
        onChanged: (cb: () => void) => () => void // returns the unsubscribe
        go: (place: Place) => void
        own: (on: boolean, name?: string) => void // name: what the workspace is called, for the app's lists
        os: string // the desktop's process.platform: 'darwin' keeps room for the window's buttons
      }
      // A server's page in the desktop app: this computer, lent to it from here. Giving it more opens the app's own
      // dialog (src/main/lending.ts); the answer says whether it was done.
      lending?: {
        get: () => Promise<Lending | null>
        onChanged: (cb: () => void) => () => void // returns the unsubscribe
        ask: (ask: LendingAsk) => Promise<LendingAnswer>
      }
      onCoreDown?: (cb: () => void) => void // desktop only: a browser reloads on its own
      // desktop, on a Mac: a mouse whose side buttons play the page swipe (Logi Options+) arrives
      // as the window's gesture, not as a click; left is back, right is forward (nav-keys.ts)
      onSwipe?: (cb: (direction: 'left' | 'right') => void) => () => void
      viewing: (conversationId: string | null) => void
      // Settings › General › Notifications: one sent now ('shown'), or why none can come here
      // (a browser: blocked by the person, or a page without HTTPS, where browsers show none).
      testNotify?: () => Promise<NotifyState | 'shown'>
      notifyState?: () => NotifyState // a browser only: where its notifications stand now
      capture?: () => Promise<{ type: 'image/png' | 'image/jpeg'; data: string } | null> // desktop only: this window's picture, base64
      updateState: () => Promise<UpdateState>
      onUpdate: (cb: (state: UpdateState) => void) => void
      checkUpdates: () => void
      omarchy?: {
        // desktop only: the Omarchy desktop's theme (null off Omarchy) and whether the window follows it
        initial: OmarchyState | null // as main had it when the page loaded
        state: () => Promise<OmarchyState | null>
        set: (on: boolean) => Promise<OmarchyState | null>
        onChanged: (cb: (state: OmarchyState | null) => void) => () => void
      }
      installUpdate: () => void
      phone?: {
        // desktop only: the iPhone app over the home Wi-Fi (src/main/home-phone.ts)
        state: () => Promise<PhoneState | undefined>
        set: (on: boolean) => Promise<PhoneState | undefined>
        code: () => Promise<{ link: string; expiresAt: number } | undefined>
        onChanged: (cb: (state: PhoneState) => void) => () => void
      }
      // desktop only: Tucano na tela (src/main/screen-ask.ts), this computer's settings for it
      screen?: {
        state: () => Promise<ScreenState>
        set: (prefs: { on?: boolean; hotkey?: ScreenHotkey }) => Promise<ScreenState>
        allow: () => Promise<ScreenState>
        onChanged: (cb: (state: ScreenState) => void) => () => void
      }
      servers?: {
        // desktop only: Tucanos on servers, shown in this window over the app; open: the one on screen
        list: () => Promise<{ id: string; name: string; label?: string; origin: string; open: boolean; node: boolean; own?: boolean }[]> // name: its address; label: what its people call it
        pair: (link: string) => Promise<'paired' | 'cancelled' | 'invalid' | 'unsafe' | 'used' | 'unreachable'>
        open: (id: string) => void
        local: () => void // back to this computer's Tucano
        forget: (id: string) => Promise<boolean>
        setNode: (id: string, on: boolean) => void // lends this computer to that server, or stops
        setNet?: (id: string, on: boolean) => void // lets that server's browsers use this computer's internet, or stops
        openAgents?: (id: string) => void // that server on screen, at this computer's page: the agents that use it
        onChanged: (cb: () => void) => () => void // returns the unsubscribe
      }
    }
  }
}

let port: MessagePort | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()

// An explicit refusal is different from losing the reply to a request that may have run.
export class RpcRejection extends Error {}

// Resolves once the core's port arrives. Events flow to onEvent from then on.
export function connect(onEvent: (e: CoreEvent) => void): Promise<void> {
  return new Promise((resolve) => {
    const onMessage = (e: MessageEvent): void => {
      if (e.source !== window || e.data !== 'core:port' || !e.ports[0]) return
      window.removeEventListener('message', onMessage)
      port = e.ports[0]
      port.onmessage = (m: MessageEvent<Wire>) => {
        const data = m.data
        if ('event' in data) return onEvent(data.event)
        const p = pending.get(data.id)
        if (!p) return
        pending.delete(data.id)
        if ('transport' in data) p.reject(data.transport === 413 ? new RpcRejection(L('ui.rpc.tooLarge')) : new Error(L('ui.rpc.noConfirmation')))
        else if (data.error !== undefined) p.reject(new RpcRejection(data.error))
        else p.resolve(data.result)
      }
      resolve()
    }
    window.addEventListener('message', onMessage)
    window.tucano.connect()
  })
}

// The core's process ended: nothing in flight will be answered, and nothing new goes out.
let down = false
const downError = (): Error => new Error(L('ui.rpc.tucanoStoppedWorkingReopen'))
export function disconnect(): void {
  down = true
  port = null
  for (const p of pending.values()) p.reject(downError())
  pending.clear()
}

type Args<M extends Method> = Params<M> extends undefined ? [] : [Params<M>]

export function call<M extends Method>(method: M, ...params: Args<M>): Promise<Result<M>> {
  return callWithTimeout(method === 'sendMessage' || method === 'openDm' ? 120_000 : undefined, method, ...params)
}

export function callWithTimeout<M extends Method>(timeoutMs: number | undefined, method: M, ...params: Args<M>): Promise<Result<M>> {
  if (!port) return Promise.reject(new RpcRejection(down ? downError().message : L('ui.rpc.tucanoIsStillStartingTry')))
  const id = ++seq
  const req: Request = { id, method, params: params[0] }
  return new Promise((resolve, reject) => {
    // A successful POST can still lose its reply on the event stream. Never retry a send automatically.
    const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
      pending.delete(id)
      reject(new Error(L('ui.rpc.noConfirmation')))
    }, timeoutMs)
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value as Result<M>) },
      reject: (error) => { clearTimeout(timer); reject(error) }
    })
    try {
      port!.postMessage(req)
    } catch (e) {
      pending.delete(id)
      clearTimeout(timer)
      reject(e)
    }
  })
}
