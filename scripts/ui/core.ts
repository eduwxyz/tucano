// The parts of scripts/ui.mjs that need no browser (Node runs this file as it is): its command line, when a build is new, running a
// piece of Playwright code, and the text of a failure. test/ui-driver.test.ts covers them.
import { createHash } from 'node:crypto'
import { readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A click on something that isn't there fails after this, not after Playwright's 30 s. The app is
// already open, so what a script asks for is on the screen or a moment away.
export const ACTION_MS = 5_000
// A whole run ends before an agent's shell gives up on it (two minutes, usually).
export const RUN_MS = 100_000
// Nobody sent a command for this long: the app closes itself, so a forgotten one holds no memory.
export const IDLE_MS = 15 * 60_000

export class UsageError extends Error {}

export const USAGE = `node scripts/ui.mjs <command>

  run [file]   Playwright code from a file, or from stdin. Opens the app first when it is closed.
               In scope: page, context, app, shot(name, selector?), see(), still(), console
  see          what is on the screen: its text and its controls
  stop         closes the app and deletes its data

  --size WxH   the window (1440x900)          --locale xx-XX   the app's language (en-US)
  --seed 0     start empty, no sample team    --out <dir>      where shot() writes
  --timeout s  the longest a run may take (${RUN_MS / 1000})

  The first four count when the app opens: to change them, stop it first.`

const FLAGS: Record<string, 'size' | 'locale' | 'seed' | 'out' | 'timeout'> = { '--size': 'size', '--locale': 'locale', '--seed': 'seed', '--out': 'out', '--timeout': 'timeout' }

export type Args = { command: string; file: string | null; size: string; locale: string; seed: string; out: string | null; timeout: string }

export function parseArgs(argv: string[]): Args {
  const [command = '', ...rest] = argv
  const args: Args = { command, file: null, size: '1440x900', locale: 'en-US', seed: '1', out: null, timeout: String(RUN_MS / 1000) }
  if (!['run', 'see', 'stop', 'serve'].includes(command)) throw new UsageError(command ? `unknown command ${command}\n\n${USAGE}` : USAGE)
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i]!
    const name = FLAGS[word]
    if (name) {
      const value = rest[++i]
      if (value === undefined || value.startsWith('--')) throw new UsageError(`${word} needs a value`)
      args[name] = value
    } else if (word.startsWith('-')) throw new UsageError(`unknown option ${word}\n\n${USAGE}`)
    else if (command === 'run' && !args.file) args.file = word
    else throw new UsageError(`unexpected ${word}\n\n${USAGE}`)
  }
  if (!/^[1-9]\d*x[1-9]\d*$/.test(args.size)) throw new UsageError(`--size takes WxH, like 1440x900; got ${args.size}`)
  if (!(Number(args.timeout) > 0)) throw new UsageError(`--timeout takes seconds; got ${args.timeout}`)
  return args
}

// One app per checkout, so two worktrees never drive each other's. In the temp folder and short: a
// socket's path has about a hundred characters on macOS. Windows has named pipes instead.
export function places(root: string, platform: string = process.platform, tmp = tmpdir()): { dir: string; socket: string; log: string } {
  const id = createHash('sha256').update(root).digest('hex').slice(0, 10)
  const dir = join(tmp, `tucano-ui-${id}`)
  return { dir, socket: platform === 'win32' ? `\\\\.\\pipe\\tucano-ui-${id}` : join(dir, 's'), log: join(dir, 'log') }
}

const newest = (dir: string): number => {
  let at = 0
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) at = Math.max(at, statSync(join(entry.parentPath, entry.name)).mtimeMs)
  }
  return at
}

export type Build = { server: number; window: number }

/** When each half of the build was written: the server's side, and the window's. */
export const buildOf = (out: string): Build => ({ server: newest(join(out, 'main')), window: Math.max(newest(join(out, 'renderer')), newest(join(out, 'preload'))) })

/** What a new build asks for: the server started again, the page loaded again, or nothing. */
export const refreshFor = (seen: Build, now: Build): 'server' | 'page' | null => (now.server !== seen.server ? 'server' : now.window !== seen.window ? 'page' : null)

const AsyncFunction = (async () => {}).constructor as new (...words: string[]) => (...values: unknown[]) => Promise<unknown>

const text = (value: unknown): string => (typeof value === 'string' ? value : value instanceof Error ? String(value) : (JSON.stringify(value, null, 2) ?? String(value)))

export type Ran = { ok: boolean; lines: string[]; late?: boolean; error?: string }

/** Runs a script against the open page. What it logs and returns goes back as lines. */
export async function runCode(code: string, scope: Record<string, unknown>, ms: number): Promise<Ran> {
  const lines: string[] = []
  const log = (...values: unknown[]): void => void lines.push(values.map(text).join(' '))
  const all = { ...scope, console: { log, info: log, warn: log, error: log } }
  let timer: NodeJS.Timeout | undefined
  try {
    const run = new AsyncFunction(...Object.keys(all), code)
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(Object.assign(new Error(`the run took more than ${ms / 1000} s`), { late: true })), ms)))
    const value = await Promise.race([run(...Object.values(all)), late])
    if (value !== undefined) log(value)
    return { ok: true, lines }
  } catch (error) {
    return { ok: false, lines, late: (error as { late?: boolean })?.late === true, error: why(error) }
  } finally {
    clearTimeout(timer)
  }
}

/** Playwright's message without the colors and the stack: what failed, and the last things it saw. */
export function why(error: unknown): string {
  const message = String((error as Error)?.message ?? error).replace(/\x1b\[[0-9;]*m/g, '')
  const [head, ...rest] = message.split('\n').filter((line) => line.trim())
  return [head ?? '', ...rest.filter((line) => !/^Call log:/.test(line)).slice(-4)].join('\n')
}
