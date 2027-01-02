// The client of tucano-screen (native/screen, PROTOCOL.md): the program that watches for the shortcut,
// takes the clicks made while the app is pointing and reads what is under the pointer. One process for the
// app; it is started again (a little later each time) if it dies.
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'

export type Rect = { x: number; y: number; w: number; h: number }
export type HelperWin = Rect & { app: string; title?: string; pid?: number; id?: string; appPath?: string; icon?: string }
export type HelperElem = Rect & { role: string; name?: string; value?: string; editable?: boolean }
export type Hit = { window?: HelperWin; element?: HelperElem; own?: boolean }
export type Reading = Hit & { url?: string; text?: string; inside?: string }
export type Started = { platform: 'mac' | 'windows' | 'x11' | 'wayland'; units: 'points' | 'pixels'; canPick: boolean }

export type HelperEvent = { event: 'ready'; version: string } | { event: 'trigger' } | { event: 'press' | 'release'; x: number; y: number } | { event: 'error'; message: string }

export class HelperError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

export class ScreenHelper extends EventEmitter<{ event: [HelperEvent]; exit: [] }> {
  private child: ChildProcess | null = null
  private seq = 0
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>()
  private stopped = false
  private restarts = 0
  private restartTimer: NodeJS.Timeout | undefined

  constructor(private readonly bin: string) {
    super()
  }

  available(): boolean {
    return existsSync(this.bin)
  }

  running(): boolean {
    return !!this.child
  }

  start(): void {
    this.stopped = false
    if (this.child || !this.available()) return
    const child = spawn(this.bin, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    this.child = child
    createInterface({ input: child.stdout! }).on('line', (line) => this.line(line))
    createInterface({ input: child.stderr! }).on('line', (line) => console.warn(line))
    child.on('error', (e) => console.error('[screen] the program', e.message))
    child.on('exit', (code, signal) => {
      if (this.child !== child) return
      this.child = null
      for (const p of this.pending.values()) {
        clearTimeout(p.timer)
        p.reject(new HelperError('exited', 'tucano-screen stopped'))
      }
      this.pending.clear()
      this.emit('exit')
      if (this.stopped) return
      console.error(`[screen] the program exited (${code ?? signal}); starting it again`)
      const wait = Math.min(1000 * 2 ** this.restarts++, 60_000)
      this.restartTimer = setTimeout(() => this.start(), wait)
    })
  }

  stop(): void {
    this.stopped = true
    clearTimeout(this.restartTimer)
    const child = this.child
    if (!child) return
    void this.request('shutdown', {}, 2000).catch(() => {})
    setTimeout(() => child.kill(), 2500).unref()
  }

  request<T>(cmd: string, fields: Record<string, unknown> = {}, ms = 5000): Promise<T> {
    const child = this.child
    if (!child?.stdin?.writable) return Promise.reject(new HelperError('not_running', 'tucano-screen is not running'))
    const id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new HelperError('no_answer', `tucano-screen didn't answer ${cmd}`))
      }, ms)
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      child.stdin!.write(JSON.stringify({ id, cmd, ...fields }) + '\n')
    })
  }

  private line(line: string): void {
    let m: { id?: number | null; ok?: boolean; result?: unknown; error?: { code: string; message: string }; event?: string }
    try {
      m = JSON.parse(line)
    } catch {
      return console.warn('[screen] not JSON:', line.slice(0, 200))
    }
    if (typeof m.event === 'string') {
      if (m.event === 'ready') this.restarts = 0
      return void this.emit('event', m as HelperEvent)
    }
    if (typeof m.id !== 'number') return
    const p = this.pending.get(m.id)
    if (!p) return
    this.pending.delete(m.id)
    clearTimeout(p.timer)
    if (m.ok) p.resolve(m.result ?? {})
    else p.reject(new HelperError(m.error?.code ?? 'failed', m.error?.message ?? 'failed'))
  }
}
