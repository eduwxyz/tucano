// A screen for a Tucano that has none (a server): an X display in memory (Xvfb), so an agent's Chrome can be a
// window like anyone's. Sites that check for robots refuse the browser with no window most of all (shared/wall.ts).
// One for every agent, started by the first that needs it, and only where Xvfb is installed (the Docker image has it).
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'

const XVFB = ['/usr/bin/Xvfb', '/usr/local/bin/Xvfb', '/run/current-system/sw/bin/Xvfb']
export const findXvfb = (exists: (p: string) => boolean = existsSync): string | undefined => (process.platform === 'linux' ? XVFB.find(exists) : undefined)

const START_MS = 10_000

// The one-entry password file of a display (Xauthority's format): any host, any display number. Without it every
// program of every user on the machine could read this screen and type on it.
export function xauthority(cookie: Buffer): Buffer {
  const field = (b: Buffer): Buffer => Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b])
  return Buffer.concat([Buffer.from([255, 255]), field(Buffer.alloc(0)), field(Buffer.alloc(0)), field(Buffer.from('MIT-MAGIC-COOKIE-1')), field(cookie)])
}

export class VirtualDisplay {
  private proc?: ChildProcess
  private dir?: string
  private starting?: Promise<Record<string, string> | undefined>
  private over = false

  constructor(
    private width: number,
    private height: number,
    private bin: string | undefined = findXvfb()
  ) {}

  // Whether there can be a screen at all, known without starting one.
  get can(): boolean {
    return !!this.bin && !this.over
  }

  // What a program needs in its environment to draw there; undefined when the display won't start.
  env(): Promise<Record<string, string> | undefined> {
    if (!this.can) return Promise.resolve(undefined)
    return (this.starting ??= this.start().catch(() => {
      this.stop()
      this.bin = undefined // it doesn't work here: not tried again on every page
      return undefined
    }))
  }

  private async start(): Promise<Record<string, string>> {
    this.dir = mkdtempSync(join(tmpdir(), 'tucano-display-')) // only this user's to read
    const auth = join(this.dir, 'auth')
    writeFileSync(auth, xauthority(randomBytes(16)), { mode: 0o600 })
    // -displayfd: it picks a free number itself and says which.
    const proc = spawn(this.bin!, ['-displayfd', '3', '-screen', '0', `${this.width}x${this.height}x24`, '-nolisten', 'tcp', '-noreset', '-auth', auth], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] })
    this.proc = proc
    // Gone while in use: the next one that needs a screen starts another.
    proc.once('exit', () => {
      if (this.proc === proc) this.starting = undefined
    })
    const number = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Xvfb did not start')), START_MS)
      let said = ''
      const done = (f: () => void): void => (clearTimeout(timer), f())
      proc.once('error', (e) => done(() => reject(e)))
      proc.once('exit', () => done(() => reject(new Error('Xvfb closed'))))
      ;(proc.stdio[3] as Readable).setEncoding('utf8').on('data', (c: string) => {
        said += c
        if (said.includes('\n')) done(() => resolve(said.trim()))
      })
    })
    return { DISPLAY: `:${number}`, XAUTHORITY: auth }
  }

  stop(): void {
    this.proc?.kill()
    this.proc = undefined
    if (this.dir) rmSync(this.dir, { recursive: true, force: true })
    this.dir = undefined
    this.starting = undefined
  }

  quit(): void {
    this.over = true
    this.stop()
  }
}
