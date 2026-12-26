// How a local connector starts. People add one with the command its page tells them to paste, most often
// `npx -y <package>` or `uvx <package>`, and both go to the registry on every start before they run anything:
// npx also loads itself and all that is installed globally, stays beside the server until it closes, and with no
// network waits over a minute. So what npx ran last is started by itself, and uvx is told to run what it has.
//
// What npx would run is never guessed. npx itself says it, asked in the background once the connector is open, with
// the folder and the variables it gives the program; the same question tells of a newer version, which npx then
// installs at the next start. That is once a day at most, and never for a package at a fixed version.
// Whatever isn't understood here, has changed since, or doesn't open, starts as the person wrote it.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, delimiter, dirname, join } from 'node:path'
import { findOnPath, isWin, killTree, spawnable } from './platform'
import type { Secrets } from './secrets'

export interface Start {
  command: string
  args: string[]
  env: Record<string, string>
  known?: true // what npx or uvx already has here, not the command the person wrote
}

// What is kept between starts, among the connector's secrets: npx hands its settings on, a proxy's password included.
export interface Known {
  of: string // the command, folder and settings it is about (settingsOf)
  at: number // when npx or uvx last looked for a newer version
  newer?: true // npx found one, for the next start
  npx?: { program: string; env: Record<string, string>; tree: string; node: string }
  uvx?: true
}

const DAY_MS = 24 * 3_600_000
// The first question waits until the app has finished opening.
const FIRST_LOOK_MS = 60_000
// npx only answers. It takes a registry that doesn't for good news, from its cache, but only after 70 s of trying.
const NPX_LOOK_MS = 60_000
// To install a newer version while a connector opens: as long as npx has to open one (CONNECT_TIMEOUT_MS).
const NPX_INSTALL_MS = 20_000
// uvx fetches the newer version too.
const UVX_LOOK_MS = 10 * 60_000

// name, name@1.2.3, name@latest. A range, an address, a repository or a folder is npx's business.
const PACKAGE = /^((?:@\w[\w.~-]*\/)?\w[\w.~-]*)(?:@(\d+\.\d+\.\d+[\w.+-]*|[a-z][\w-]*))?$/i
const PROGRAM = /^\w[\w.-]*$/
// name, name[extra], name@latest. At a fixed version uvx still renews what the package needs, so that one stays its business.
const TOOL = /^\w[\w.-]*(\[[\w.,-]+\])?(@latest)?$/

const isNpx = (s: Start): boolean => /^npx(\.cmd|\.exe)?$/i.test(basename(s.command))

function npxAsked(s: Start) {
  if (!isNpx(s)) return undefined
  const named: string[] = []
  let yes = false
  let i = 0
  for (; i < s.args.length; i++) {
    const a = s.args[i]!
    const p = /^(?:-p|--package)(?:=(.*))?$/.exec(a)
    if (a === '-y' || a === '--yes') yes = true
    else if (p) named.push(p[1] ?? s.args[++i] ?? '')
    else break
  }
  if (s.args[i] === '--') i++
  const word = s.args[i] ?? ''
  const packages = named.length ? named : [word]
  if (!packages.every((p) => PACKAGE.test(p) && !/\.(tgz|tar|tar\.gz)$/i.test(p)) || (named.length && !PROGRAM.test(word))) return undefined
  return { packages, named: named.length > 0, word, rest: s.args.slice(i + 1), yes, fixed: packages.every((p) => /^\d/.test(PACKAGE.exec(p)![2] ?? '')) }
}

function uvxAsked(s: Start) {
  const name = basename(s.command).replace(/\.exe$/i, '').toLowerCase()
  const head = name === 'uvx' ? 0 : name === 'uv' && s.args[0] === 'tool' && s.args[1] === 'run' ? 2 : undefined
  if (head === undefined) return undefined
  let from: string | undefined
  let i = head
  for (; i < s.args.length; i++) {
    const flag = /^(--from|--with|--python|-p)(?:=(.*))?$/.exec(s.args[i]!)
    if (!flag) break
    const value = flag[2] ?? s.args[++i] ?? ''
    if (flag[1] === '--from') from = value
    else if (/[\\/:]/.test(value)) return undefined // a folder or an address
  }
  const word = s.args[i] ?? ''
  if (!TOOL.test(from ?? word) || word.startsWith('-')) return undefined
  return { head: s.args.slice(0, head), flags: s.args.slice(head, i), from: from ?? word, named: from !== undefined, rest: s.args.slice(head) }
}

// What npx and uvx pick a program by: another command, folder, PATH or setting of theirs is another question.
const SETTINGS = /^(path|home|userprofile|(local)?appdata|prefix|xdg_\w+|node_options|npm_config_.*|uv_\w+)$/i
const settingsOf = (s: Start): string =>
  createHash('sha256').update(JSON.stringify([s.command, s.args, process.cwd(), Object.entries(s.env).filter(([k]) => SETTINGS.test(k)).sort()])).digest('hex')

const pathOf = (env: Record<string, string>): string => env[Object.keys(env).find((k) => /^path$/i.test(k)) ?? 'PATH'] ?? ''

const parsed = (text: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return undefined
  }
}
const json = (file: string): Record<string, unknown> | undefined => (existsSync(file) ? parsed(readFileSync(file, 'utf8')) : undefined)

const stampOf = (file: string): string | undefined => {
  const s = statSync(file, { throwIfNoEntry: false })
  return s && `${s.mtimeMs} ${s.size}`
}
// npm's own record of what it put in a folder, written again whenever it changes it.
const treeOf = (bin: string): string | undefined => stampOf(join(bin, '..', '.package-lock.json'))

// The program npx picks when it is asked for a package: the only one, or the one with the package's name.
function programOf(manifest: Record<string, unknown> | undefined, name: string): string | undefined {
  const short = name.replace(/^@[^/]+\//, '')
  const bin = manifest?.['bin']
  const all = (typeof bin === 'string' ? { [short]: bin } : (bin ?? {})) as Record<string, string>
  const program = new Set(Object.values(all)).size === 1 ? Object.keys(all)[0] : all[short] ? short : undefined
  return program && PROGRAM.test(program) ? program : undefined
}

// npx's answer: the variables it gives a program, and where it looks for one first.
function learned(asked: Start, npx: NonNullable<ReturnType<typeof npxAsked>>, said: string): Known['npx'] {
  const env = parsed(said.trim().split('\n').at(-1)!) as Record<string, string> | undefined
  if (!env) return undefined
  const bin = pathOf(env).split(delimiter)[0]!
  // Somewhere else, the package comes from this folder's own: npx's to sort out.
  if (!/[\\/]_npx[\\/][0-9a-f]{16}[\\/]node_modules[\\/]\.bin$/.test(bin)) return undefined
  const name = PACKAGE.exec(npx.packages[0]!)![1]!
  const program = npx.named ? npx.word : programOf(json(join(bin, '..', name, 'package.json')), name)
  const tree = treeOf(bin)
  const node = stampOf(env['npm_node_execpath'] ?? '')
  if (!program || !tree || !node) return undefined
  // Only what npx added, and as it would be for the command itself and not for the question.
  const added = Object.fromEntries(Object.entries(env).filter(([k, v]) => asked.env[k] !== v))
  delete added['npm_config_yes']
  if (added['npm_config_fetch_retries'] === '0') delete added['npm_config_fetch_retries'] // install, below
  if (npx.yes) added['npm_config_yes'] = 'true'
  if (!npx.named) delete added['npm_config_package']
  added['npm_lifecycle_script'] = (env['npm_lifecycle_script'] ?? '').replace('node', program)
  const file = join(bin, isWin ? `${program}.cmd` : program)
  if (added['_']) added['_'] = file
  return { program: file, env: added, tree, node }
}

// The program by itself, while all that npx went by is as it was; undefined when npx has to be asked again.
function installed(asked: Start, npx: NonNullable<Known['npx']>): Start | undefined {
  const { word, named, rest } = npxAsked(asked)!
  const { program, env } = npx
  const bin = dirname(program)
  if (treeOf(bin) !== npx.tree || existsSync(join(bin, '..', '..', 'concurrency.lock'))) return undefined // npm changed it, or is changing it
  // Another Node now, perhaps in the same place: what was built for the old one may not load.
  if (stampOf(env['npm_node_execpath'] ?? '') !== npx.node || ![program, env['npm_execpath'] ?? ''].every(existsSync)) return undefined
  if (!named) {
    // One of that name in this folder, above it or installed globally comes first for npx.
    const prefix = env['npm_config_global_prefix'] ?? ''
    const before = [...pathOf(env).split(delimiter).filter((d) => d !== bin && /[\\/]node_modules[\\/]\.bin$/.test(d)), isWin ? prefix : join(prefix, 'bin')]
    if (before.some((d) => existsSync(join(d, word)) || existsSync(join(d, basename(program, '.cmd'))))) return undefined
    if ((json(join(env['npm_config_local_prefix'] ?? '', 'package.json'))?.['bin'] as Record<string, string> | undefined)?.[word]) return undefined
  }
  return { command: program, args: rest, env: { ...asked.env, ...env }, known: true }
}

function here(asked: Start, known: Known): Start | undefined {
  if (known.npx) return installed(asked, known.npx)
  const uvx = known.uvx && uvxAsked(asked)
  return uvx ? { ...asked, args: [...uvx.head, '--offline', ...uvx.rest], known: true } : undefined
}

// Runs npx or uvx to its end, out of sight. No `code`: it took too long, or the app is closing.
function run(s: Start, args: string[], ms: number, quit: AbortSignal): Promise<{ code?: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const r: { code?: number; out: string; err: string } = { out: '', err: '' }
    if (quit.aborted) return resolve(r)
    const p = spawnable(isWin ? (findOnPath(s.command) ?? s.command) : s.command, args)
    const child = spawn(p.file, p.args, { env: s.env, stdio: ['ignore', 'pipe', 'pipe'], detached: !isWin, windowsHide: true, windowsVerbatimArguments: p.verbatim })
    child.stdout.setEncoding('utf8').on('data', (d: string) => (r.out += d))
    child.stderr.setEncoding('utf8').on('data', (d: string) => (r.err += d))
    let stopped: NodeJS.Timeout | undefined
    const stop = (): void => {
      const kill = (signal: NodeJS.Signals): void => void (child.pid && killTree(child.pid, signal))
      kill('SIGTERM') // npm puts back what it was changing
      stopped ??= setTimeout(() => kill('SIGKILL'), 2000).unref()
    }
    const timer = setTimeout(stop, ms)
    const done = (code: number | null): void => {
      clearTimeout(timer)
      clearTimeout(stopped)
      quit.removeEventListener('abort', stop)
      resolve({ ...r, ...(stopped ? {} : { code: code ?? -1 }) })
    }
    quit.addEventListener('abort', stop)
    child.on('error', () => done(-1)).on('close', done)
  })
}

// What npx is asked: a small program of ours in place of the package's, which says what it was given.
const question = (packages: string[], ...flags: string[]): string[] => [...packages.map((p) => `--package=${p}`), ...flags, '--', 'node', '-p', 'JSON.stringify(process.env)']

// Has npx install the newest and end, instead of staying beside the server it would start. Undefined: it couldn't
// (no network, which it is told not to wait for), and what is here still runs.
async function install(asked: Start, quit: AbortSignal): Promise<Known | undefined> {
  const npx = npxAsked(asked)!
  const r = await run(asked, question(npx.packages, '--yes=true', '--fetch-retries=0'), NPX_INSTALL_MS, quit)
  const got = r.code === 0 ? learned(asked, npx, r.out) : undefined
  return got && { of: settingsOf(asked), at: Date.now(), npx: got }
}

// Asks npx what it would run and whether there is something newer, or has uvx fetch what is newer. Undefined: no answer
// (no network), and what was known stays. An answer that isn't understood leaves nothing known but when it was asked.
async function ask(asked: Start, was: Known | undefined, quit: AbortSignal): Promise<Known | undefined> {
  const nothing: Known = { of: settingsOf(asked), at: Date.now() }
  const npx = npxAsked(asked)
  if (npx) {
    // Told to install nothing, it names what is missing and ends: the folder a server is running from isn't touched.
    const r = await run(asked, question(npx.packages, '--yes=false'), NPX_LOOK_MS, quit)
    if (r.code === undefined) return undefined
    const got = r.code === 0 ? learned(asked, npx, r.out) : undefined
    if (r.code === 0) return got && installed(asked, got) ? { ...nothing, npx: got } : nothing
    return was?.npx && /no YES option/.test(r.err) ? { ...was, at: nothing.at, newer: true } : nothing
  }
  const uvx = uvxAsked(asked)!
  // uv never changes what a server is running from: a newer version gets a folder of its own.
  const r = await run(asked, [...uvx.head, ...uvx.flags, ...(uvx.named ? [] : ['--from', uvx.from]), 'python', '-c', 'pass'], UVX_LOOK_MS, quit)
  if (r.code === undefined || /error sending request/i.test(r.err)) return undefined
  return r.code === 0 ? { ...nothing, uvx: true } : nothing
}

export class ConnectorStarts {
  private looks = new Map<string, NodeJS.Timeout>()
  private last: Promise<void> = Promise.resolve() // one look at a time
  private quit = new AbortController()

  constructor(
    private secrets: Pick<Secrets, 'getJson' | 'setJson'>,
    private firstLookMs = FIRST_LOOK_MS
  ) {}

  // How to start it. `fresh`: the person pressed the button, which gets the newest at once, as the command does.
  async first(id: string, asked: Start, fresh = false): Promise<Start> {
    let known = await this.known(id, asked)
    if (known?.uvx && fresh) return asked
    if (known?.npx && (known.newer || fresh)) {
      const got = await install(asked, this.quit.signal)
      // Nothing changed: there is nothing newer, or npx says so from its cache, with no network. The next look will tell.
      if (got && (got.npx!.tree !== known.npx.tree || !here(asked, known))) await this.save(id, (known = got))
    }
    return (known && here(asked, known)) || asked
  }

  // And when that didn't open: the command itself, or what is here when it was the command (the button, with no network).
  async other(id: string, asked: Start, tried: Start): Promise<Start | undefined> {
    const known = await this.known(id, asked)
    if (!tried.known) return known && here(asked, known)
    await this.save(id, { of: settingsOf(asked), at: Date.now() })
    return asked
  }

  // It opened: npx or uvx is asked about it later, unless it was in the last day.
  async opened(id: string, asked: Start, used: Start): Promise<void> {
    const npx = npxAsked(asked)
    if (!npx && !uvxAsked(asked)) return
    let known = await this.known(id, asked)
    if (!npx && !used.known) await this.save(id, (known = { of: settingsOf(asked), at: Date.now(), uvx: true })) // uvx has just looked
    if (!known || (known.npx && !used.known)) this.lookIn(id, asked, 0) // npx not asked yet, or what it said no longer holds
    else if (!(npx?.fixed && known.npx)) this.lookIn(id, asked, known.at + DAY_MS - Date.now())
  }

  private lookIn(id: string, asked: Start, ms: number): void {
    if (this.quit.signal.aborted) return
    clearTimeout(this.looks.get(id))
    const timer = setTimeout(() => (this.last = this.last.then(() => this.look(id, asked, timer)).catch(() => {})), Math.max(ms, this.firstLookMs))
    timer.unref()
    this.looks.set(id, timer)
  }

  private async look(id: string, asked: Start, timer: NodeJS.Timeout): Promise<void> {
    const mine = (): boolean => this.looks.get(id) === timer // not removed, changed or opened again meanwhile
    if (!mine()) return
    const known = await ask(asked, await this.known(id, asked), this.quit.signal)
    if (!mine()) return
    if (known) await this.save(id, known)
    if (!(npxAsked(asked)?.fixed && known?.npx)) this.lookIn(id, asked, DAY_MS)
  }

  // The connector was removed or changed.
  drop(id: string): void {
    clearTimeout(this.looks.get(id))
    this.looks.delete(id)
  }

  close(): void {
    this.quit.abort()
    for (const id of [...this.looks.keys()]) this.drop(id)
  }

  private async known(id: string, asked: Start): Promise<Known | undefined> {
    if (!npxAsked(asked) && !uvxAsked(asked)) return undefined
    const known = await this.secrets.getJson<Known>(`connector:${id}:start`).catch(() => undefined)
    return known?.of === settingsOf(asked) ? known : undefined
  }

  // Not saved (the system's vault said no), the connector still opens; it is only asked about again.
  private save(id: string, known: Known): Promise<void> {
    return this.secrets.setJson(`connector:${id}:start`, known).catch(() => {})
  }
}
