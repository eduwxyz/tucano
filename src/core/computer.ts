// Each agent can have a computer of its own (spec §13): a Linux container,
// created and kept by the app, where the agent installs, builds and runs
// anything without asking. The CLI (and the subscription login) stays on the
// Mac; the computer only receives commands through these tools.
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { blockedAddress } from '../shared/net'
import { leakedError, maskShown, type ShownKey } from './vault'
import { availableParallelism, homedir } from 'node:os'
import { basename, dirname, extname, join, posix, sep } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { L } from '../shared/lang'
import { DESCRIPTION_HINT } from './step-text'
import type { CoreEvent } from '../shared/rpc'
import { PROJECTS_DIR, type Agent, type Artifact, type ArtifactKind, type ComputerInfo, type LentFolder, type Service } from '../shared/types'
import type { Db } from './db'
import { textResult, type ToolDef } from './gateway'
import { MacComputer, macTools } from './mac'
import { isWin, osOf } from './platform'

export const IMAGE = 'node:22-bookworm'
export const MAX_CPUS = 2
// Never ask Docker for more CPUs than the host has (a 1-vCPU host rejects --cpus 2).
export const containerCpus = (hostCpus = availableParallelism()): string => String(Math.max(1, Math.min(MAX_CPUS, hostCpus)))
// Containers of another data directory (tests, a second install) never collide.
const prefixOf = (dataDir: string, name: string): string => `${name}-${createHash('sha1').update(dataDir).digest('hex').slice(0, 6)}`
export const PORTS = [3000, 3001, 4173, 5000, 5173, 8000, 8080, 8501, 8888]
const WORK = '/work'
const MAX_OUTPUT = 30_000 // characters of command output handed back to the model
const MAX_FILE = 200_000 // characters read_file returns
export const MAX_EDIT_BYTES = 10 * 1024 * 1024 // edit_file opens the whole file, up to this
const MAX_SHOW_BYTES = 50 * 1024 * 1024

// ---------- folders lent from the Mac (M5.1) ----------

// Why a folder can't be lent, or null. Only folders inside the home folder,
// never the home itself, Library, hidden folders (~/.ssh, ~/.config…) or the app's own data.
// named: the refusal starts with the folder, as ~/… (~\… on Windows) (the node's lent folders, where a wrong pick is easy).
export function checkFolder(path: string, opts: { home?: string; dataDir: string; named?: boolean }): string | null {
  const why = folderRefusal(path, opts)
  if (!why || !opts.named) return why
  const home = opts.home ?? homedir()
  const shown = path === home ? '~' : path.startsWith(home + sep) ? '~' + path.slice(home.length) : path
  return `${shown}: ${why}`
}

function folderRefusal(path: string, opts: { home?: string; dataDir: string }): string | null {
  let real: string
  try {
    real = realpathSync(path)
    if (!statSync(real).isDirectory()) return L('core.computer.thatIsntAFolder')
  } catch {
    return L('core.computer.thatFolderDoesntExist')
  }
  const home = realpathSync(opts.home ?? homedir())
  if (!real.startsWith(home + sep)) return L('core.computer.onlyFoldersInsideYourHome')
  const top = real.slice(home.length + 1).split(sep)[0]!
  // Library on a Mac, AppData on Windows: settings, caches and credentials of every app.
  if (top === 'Library' || top.toLowerCase() === 'appdata' || top.startsWith('.')) return L('core.computer.thatFolderHoldsTheSystems')
  const data = existsSync(opts.dataDir) ? realpathSync(opts.dataDir) : opts.dataDir
  if (data === real || data.startsWith(real + sep) || real.startsWith(data + sep)) return L('core.computer.thatFolderHoldsTucanosOwn')
  return null
}

// Checked again each time the computer is turned on, not only when lent: what the path is now (a
// link put in its place, a folder moved into Library) has to be what was lent, and still lendable.
export function lentProblem(folders: readonly LentFolder[], opts: { home?: string; dataDir: string }): string | null {
  for (const f of folders) {
    const why = checkFolder(f.path, { ...opts, named: true })
    if (why) return why
    const now = realpathSync(f.path)
    if (now !== f.path)
      return L('core.computer.pathNowLeadsToNowNotToThe', { path: f.path, now })
  }
  return null
}

const realOr = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}

// A folder lent before the check above existed was kept as it was typed. One typed through a link
// (~/work that leads to another disk) would be refused from then on, though nothing changed. So, once
// (the core, on its first start with the check), each is kept as where it leads now, if that is
// still a folder that may be lent; one that isn't stays as it is, and the check says why.
export function lentWhereTheyAre(folders: readonly LentFolder[], opts: { home?: string; dataDir: string }): LentFolder[] {
  return folders.map((f) => {
    const now = realOr(f.path)
    return now !== f.path && !checkFolder(now, opts) ? { ...f, path: now } : f
  })
}

// A folder an agent asks for on a card: "~/…" or a full path, checked as lending it would be.
// Its real path, or why it can't be lent.
export function folderToLend(raw: string, dataDir: string, home = homedir()): { path?: string; error?: string } {
  const given = raw.trim()
  const path = given === '~' ? home : given.startsWith('~/') ? join(home, given.slice(2)) : given
  if (!path.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(path)) return { error: L('core.computer.givenSendTheWholePathLike', { given }) }
  const why = checkFolder(path, { home, dataDir, named: true })
  return why ? { error: why } : { path: realpathSync(path) }
}

// /projetos/<name>: the folder's name, made safe, and unique among the agent's folders.
export function folderName(path: string, taken: string[]): string {
  const base = basename(path).toLowerCase().normalize('NFD').replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'pasta'
  let name = base
  for (let i = 2; taken.includes(name); i++) name = `${base}-${i}`
  return name
}

// Folders the Mac uses for its own builds of dependencies. Inside the computer
// each gets a volume of its own, so Linux installs never replace the Mac's.
const OWN_DEPS = ['node_modules', '.venv']

export function mountArgs(container: string, folders: LentFolder[], exists: (p: string) => boolean = existsSync): string[] {
  return folders.flatMap((f) => {
    const at = `${PROJECTS_DIR}/${f.name}`
    const deps = f.readOnly ? [] : OWN_DEPS.filter((d) => d === 'node_modules' || exists(join(f.path, d)))
    return ['-v', `${f.path}:${at}${f.readOnly ? ':ro' : ''}`, ...deps.flatMap((d) => ['-v', `${container}-${f.name}-${d.replace('.', '')}:${at}/${d}`])]
  })
}

export type Shooter = (opts: { url: string; width: number; height: number; fullPage: boolean }) => Promise<Buffer>

// The tools as the agent sees them on its Linux computer, in the app's language.
export const linuxTools = (): ToolDef[] => {
  const relPath = L('core.computer.absolutePathOrRelativeTo', { work: WORK })
  return [
    {
      name: 'bash',
      description: L('core.computer.runsABashCommandOnYourComputer', { work: WORK }),
      inputSchema: {
        type: 'object',
        properties: {
          command: { type: 'string', description: L('core.computer.commandAsInTheTerminal') },
          description: { type: 'string', description: DESCRIPTION_HINT() },
          timeout_seconds: { type: 'number', description: L('core.computer.maximumTime1To600Default') }
        },
        required: ['command']
      }
    },
    {
      name: 'read_file',
      description: L('core.computer.readsATextFileFromYourComputer'),
      inputSchema: { type: 'object', properties: { path: { type: 'string', description: relPath } }, required: ['path'] }
    },
    {
      name: 'write_file',
      description: L('core.computer.createsOrOverwritesAFile'),
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string', description: relPath }, content: { type: 'string' } },
        required: ['path', 'content']
      }
    },
    {
      name: 'edit_file',
      description: L('core.computer.replacesAnExactStretchOf'),
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          old_text: { type: 'string', description: L('core.computer.currentStretchExactlyAsIn') },
          new_text: { type: 'string' },
          replace_all: { type: 'boolean' }
        },
        required: ['path', 'old_text', 'new_text']
      }
    },
    {
      name: 'start_service',
      description: L('core.computer.leavesAProcessRunningInThe', { ports: PORTS.join(', '), work: WORK }),
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: L('core.computer.shortNameEGDashboard') },
          command: { type: 'string', description: L('core.computer.commandRunInWork', { work: WORK }) },
          port: { type: 'number', description: L('core.computer.portItListensOn') }
        },
        required: ['name', 'command', 'port']
      }
    },
    {
      name: 'stop_service',
      description: L('core.computer.stopsAServiceStartedWith'),
      inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }
    },
    {
      name: 'screenshot',
      description: L('core.computer.takesAScreenshotOfAWebPage'),
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          full_page: { type: 'boolean', description: L('core.computer.wholePageNotJustTheFirst') },
          width: { type: 'number', description: L('core.computer.windowWidthDefault1280') }
        },
        required: ['url']
      }
    },
    {
      name: 'show_file',
      description: L('core.computer.showsAFileFromYourComputer'),
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string' }, title: { type: 'string', description: L('core.computer.shortTitleForTheCardInThe') } },
        required: ['path']
      }
    }
  ]
}

export const COMPUTER_TOOL_NAMES = new Set(['bash', 'read_file', 'write_file', 'edit_file', 'start_service', 'stop_service', 'screenshot', 'show_file'])

// The tools as the agent sees them: described for its Linux computer or for the Mac.
export const computerTools = (agent: Pick<Agent, 'computerKind'>): ToolDef[] => (agent.computerKind === 'mac' ? macTools() : linuxTools())

// ---------- pure helpers (tested on their own) ----------

// Replies the Linux computer and the Mac share.
export const noDocker = (): string =>
  osOf() === 'linux'
    ? L('core.computer.dockerIsntRunningStartThe')
    : L('core.computer.dockerIsntRunningOpenDocker')
// On Linux, a user outside the docker group gets "permission denied" on its socket.
export const noDockerAccess = (): string =>
  L('core.computer.yourUserHasNoAccessToDocker')
// No docker command at all: spawn fails before Docker can say anything.
// On a server, "this computer" is the server, which a person often didn't set up (Tucano Pro's): the Docker
// on their own computer isn't reachable from there, but the computer is, lent from the app on it.
export const dockerMissing = (server = process.env['TUCANO_SERVER'] === '1'): string =>
  server
    ? L('core.computer.thisTucanoRunsOnAServerWithout')
    : L('core.computer.dockerIsntInstalledOnThis')
// A quick docker call that never answered (`late`): the daemon is stuck (on Linux, a service that fails to
// start behind its socket leaves every docker command waiting).
export const dockerStuck = (): string =>
  osOf() === 'linux'
    ? L('core.computer.dockerIsntAnsweringRestart')
    : L('core.computer.dockerIsntAnsweringRestart2')
// What a failed docker call says about Docker itself, if anything. `late`: it was killed by its timeout.
export function dockerProblem(stderr: string, late = false): string | undefined {
  if (late) return dockerStuck()
  if (/spawn docker ENOENT/i.test(stderr)) return dockerMissing()
  if (/permission denied[^\n]*docker\.sock/i.test(stderr)) return noDockerAccess()
  if (/daemon|connect to the docker/i.test(stderr)) return noDocker()
  return undefined
}

// On Linux the container's root writes as the host's root (Docker Desktop and rootless
// Docker map it to the person instead): after each command, what root created in the
// folders shared with this computer goes back to the person, so they can open, edit and
// erase it. Agents still run as root inside, so apt keeps working.
export function ownedBack(command: string, dirs: string[], uid: number, gid: number): string {
  return `${command}; s=$?; find ${dirs.map(q).join(' ')} -xdev -uid 0 -exec chown -h ${uid}:${gid} {} + 2>/dev/null; exit $s`
}
export const badName = (): string => L('core.computer.invalidNameUseLettersNumbers')
export const portTaken = (port: number, name: string): string => L('core.computer.portPortAlreadyBelongsTo', { port, name })
export const diedAtStart = (): string => L('core.computer.processEndedRightAfterStarting')
export const notOpenYet = (port: number): string => L('core.computer.itStartedButPortPortStill', { port })
export const isBinary = (path: string): string => L('core.computer.pathIsBinaryUseShowFileTo', { path })
export const fileText = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}\n${L('core.computer.fileCutAtMaxCharacters', { max })}` : text || L('core.computer.emptyFile')
export const emptyOld = (): string => L('core.computer.oldTextCantBeEmptyToCreate')
export const tooBigToEdit = (path: string): string => L('core.computer.pathIsTooBigToEdit', { path, mb: MAX_EDIT_BYTES / 1024 / 1024 })
export const notInFile = (): string => L('core.computer.stretchIsntInTheFileRead')
export const tooBig = (): string => L('core.computer.onlyFilesUpTo50MbCanBeShown')
export const noShots = (): string => L('core.computer.screenshotsArentAvailable')
export const manyMatches = (count: number): string => L('core.computer.stretchAppearsCountTimes', { count })
export const edited = (path: string, count: number): string => L('core.computer.editedPathCountReplacements', { path, count })

// What edit_file writes back: the whole file as it is on disk with the stretch swapped, or why not.
// Never from what read_file returns: that one is cut for the model, and writing it back would lose
// the rest of the file. Text that isn't UTF-8 is refused: writing it back would spoil every accent.
export function editText(data: Buffer, path: string, args: Record<string, unknown>): { text: string; count: number } | { error: string } {
  const oldText = String(args['old_text'] ?? '')
  const newText = String(args['new_text'] ?? '')
  if (data.subarray(0, 8000).includes(0)) return { error: isBinary(path) }
  const text = data.toString('utf8')
  if (!Buffer.from(text, 'utf8').equals(data)) return { error: L('core.computer.pathIsntUtf8SoEditing', { path }) }
  const parts = text.split(oldText)
  const count = parts.length - 1
  if (count === 0) return { error: notInFile() }
  if (count > 1 && args['replace_all'] !== true) return { error: manyMatches(count) }
  return { text: parts.join(newText), count }
}
export const noService = (name: string): string => L('core.computer.theresNoServiceName', { name })
export const shown = (title: string, image: boolean): string =>
  image ? L('core.computer.iShowedTitleInTheChatThe', { title }) : L('core.computer.iShowedTitleInTheChat', { title })

// Long output keeps its start and, mostly, its end: errors usually come last.
export function clipOutput(text: string, max = MAX_OUTPUT): string {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.2)
  return `${text.slice(0, head)}\n${L('core.computer.textcountCharactersCut', { textCount: text.length - max })}\n${text.slice(text.length - (max - head))}`
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

export function formatExec(r: { code: number; stdout: string; stderr: string }, timeoutSeconds: number): string {
  const timedOut = r.code === 124
  const out = r.stdout.replace(ANSI, '').trimEnd()
  const err = r.stderr.replace(ANSI, '').trimEnd()
  return clipOutput(
    [
      timedOut ? L('core.computer.stoppedWentPastTimeoutseconds', { timeoutSeconds }) : `exit code ${r.code}`,
      out && `--- stdout ---\n${out}`,
      err && `--- stderr ---\n${err}`,
      !out && !err && L('core.computer.noOutput')
    ]
      .filter(Boolean)
      .join('\n')
  )
}

// A path as the agent writes it, resolved inside the computer.
export function containerPath(p: string): string {
  return linuxPath(p)
}

function linuxPath(p: string): string {
  return posix.normalize(p.startsWith('/') ? p : posix.join(WORK, p))
}

// Whether something listens on a port, from /proc/net/tcp{,6}: on every
// interface (reachable from the Mac) or only on loopback (not reachable).
export function listening(procNet: string, port: number): 'all' | 'loopback' | null {
  const hex = port.toString(16).toUpperCase().padStart(4, '0')
  let found: 'all' | 'loopback' | null = null
  for (const line of procNet.split('\n')) {
    const cols = line.trim().split(/\s+/)
    const [addr, p] = (cols[1] ?? '').split(':')
    if (cols[3] !== '0A' || p !== hex || !addr) continue // 0A = LISTEN
    if (/^0+$/.test(addr)) return 'all'
    found = 'loopback'
  }
  return found
}

// An image the model can see too, when a tool shows one (the API takes up to ~5 MB per image).
const SEEABLE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const MAX_SEEN_BYTES = 4_500_000

export function seenImage(file: string): { type: 'image'; data: string; mimeType: string } | undefined {
  const mimeType = SEEABLE[extname(file).toLowerCase().slice(1)]
  if (!mimeType) return undefined
  try {
    if (statSync(file).size > MAX_SEEN_BYTES) return undefined
    return { type: 'image', data: readFileSync(file).toString('base64'), mimeType }
  } catch {
    return undefined
  }
}

export function artifactKind(name: string): ArtifactKind {
  const ext = extname(name).toLowerCase().slice(1)
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image'
  if (['mp4', 'm4v', 'mov', 'webm'].includes(ext)) return 'video'
  if (['md', 'markdown'].includes(ext)) return 'markdown'
  if (['html', 'htm'].includes(ext)) return 'html'
  if (ext === 'pdf') return 'pdf'
  if (['csv', 'tsv'].includes(ext)) return 'csv'
  if (['txt', 'log', 'json', 'yaml', 'yml', 'toml', 'xml', 'js', 'ts', 'tsx', 'jsx', 'py', 'sql', 'sh', 'css', 'rb', 'go', 'rs', 'java'].includes(ext)) return 'text'
  return 'file'
}

// The URL a screenshot should load on the Mac: localhost ports of the computer map to their published ports.
export function hostUrl(url: string, ports: Record<number, number>): string | { error: string } {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return { error: L('core.computer.invalidUrlUrl', { url }) }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: L('core.computer.onlyHttpAndHttpsUrls') }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
  const isLoopback = host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0' || host === '::' || host === '::1' || (isIP(host) === 4 && host.startsWith('127.')) || /^::ffff:(?:127\.|0\.0\.0\.0|7f)/i.test(host)
  if (!isLoopback) {
    if (isIP(host) && blockedAddress(host)) return { error: L('core.computer.invalidUrlUrl', { url }) }
    return u.toString()
  }
  const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80))
  const mapped = ports[port]
  if (!mapped) return { error: L('core.computer.portPortOfYourComputerIsnt', { port, ports: PORTS.join(', ') }) }
  u.hostname = '127.0.0.1'
  u.port = String(mapped)
  return u.toString()
}

const q = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

// Limits every computer gets. None of them gets in the way of what agents do (root, apt,
// npm, servers, chown of lent folders): no gaining privileges through setuid programs, a
// ceiling on processes against fork bombs, and no raw sockets, device files or audit writes.
export const HARDENING = [
  '--security-opt', 'no-new-privileges',
  '--pids-limit', '2048',
  '--cap-drop', 'NET_RAW',
  '--cap-drop', 'MKNOD',
  '--cap-drop', 'AUDIT_WRITE'
]

// ---------- docker ----------

type Exec = { code: number; stdout: string; stderr: string; late?: boolean } // late: killed by its timeout

// `-e NAME` for each value passed in the docker client's own environment (docker(…, { env })).
const envNames = (env?: Record<string, string>): string[] => Object.keys(env ?? {}).flatMap((k) => ['-e', k])

function docker(args: string[], opts: { stdin?: string | Buffer; timeoutMs?: number; signal?: AbortSignal; env?: Record<string, string>; maxOutput?: number } = {}): Promise<Exec> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'], ...(opts.env ? { env: { ...process.env, ...opts.env } } : {}) })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout = (stdout + d).slice(-(opts.maxOutput ?? 2_000_000))))
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = (stderr + d).slice(-200_000)))
    const kill = (): void => void child.kill('SIGKILL')
    let late = false // killed by the timeout, not by the caller
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          late = true
          kill()
        }, opts.timeoutMs)
      : null
    opts.signal?.addEventListener('abort', kill, { once: true })
    child.on('error', (e) => {
      stderr += e.message
    })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', kill)
      resolve({ code: code ?? -1, stdout, stderr, ...(late ? { late } : {}) })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(opts.stdin ?? '')
  })
}

export interface ToolOutcome {
  result: CallToolResult
  artifact?: Artifact
  service?: string
  // The computer can't run at all (Docker is off or out of reach): what the person has to do. No other
  // call will work either, so the turn ends here instead of trying tool after tool.
  down?: string
}

export interface ComputerDeps {
  db: Db
  dataDir: string
  emit: (e: CoreEvent) => void
  shoot?: Shooter // screenshots need the main process (Electron's Chromium)
  secrets?: (agentId: string) => ShownKey[] // the Cofre's values this agent may have: a file it shows comes out masked
  home?: string // where lent folders have to be, when it isn't the person's home: the tests' own folder
}

export class Computers {
  private infos = new Map<string, ComputerInfo>()
  private gitSet = new Set<string>() // computers whose git was taken off the old GitHub proxy, this session
  private ports = new Map<string, Record<number, number>>()
  private starting = new Map<string, Promise<void>>()
  private prefix: string
  private legacy: string
  private adopted = new Set<string>()
  readonly mac: MacComputer // agents whose computer is this Mac (spec §23)

  constructor(private deps: ComputerDeps) {
    this.mac = new MacComputer({ db: deps.db, dataDir: deps.dataDir, emit: deps.emit, shoot: deps.shoot, ...(deps.secrets ? { secrets: deps.secrets } : {}) })
    this.prefix = prefixOf(deps.dataDir, 'tucano')
    // Before the app was called Tucano its data folder, next to this one, was agent-desk.
    this.legacy = prefixOf(join(dirname(deps.dataDir), 'agent-desk'), 'agentdesk')
  }

  name(agentId: string): string {
    return `${this.prefix}-${agentId.slice(0, 8)}`
  }

  folder(agentId: string): string {
    return join(this.deps.dataDir, 'computers', agentId, 'work')
  }

  private onMac(agentId: string): Agent | undefined {
    const a = this.deps.db.agent(agentId)
    return a?.computerKind === 'mac' ? a : undefined
  }

  info(agent: Agent): ComputerInfo {
    if (agent.computerKind === 'mac') return this.mac.info(agent)
    return this.infos.get(agent.id) ?? { agentId: agent.id, state: agent.computer ? 'stopped' : 'off', folder: this.folder(agent.id), services: [] }
  }

  private set(agentId: string, patch: Partial<ComputerInfo>): void {
    const prev = this.infos.get(agentId) ?? { agentId, state: 'stopped' as const, folder: this.folder(agentId), services: [] }
    const next = { ...prev, ...patch }
    if (!('detail' in patch)) delete next.detail
    this.infos.set(agentId, next)
    this.deps.emit({ type: 'computer', computer: next })
  }

  // Before a turn: when Docker was last seen off, whether it still is (what the person has to do), read
  // again now. A quick `docker inspect`, which fails at once with the daemon down; nothing when it was fine,
  // so a turn never waits on Docker for nothing. A daemon still starting doesn't hold the reply past 3 s.
  async unavailable(agent: Agent): Promise<string | undefined> {
    if (agent.computerKind === 'mac' || this.infos.get(agent.id)?.state !== 'no_docker') return undefined
    await this.refresh(agent, 3_000)
    const info = this.infos.get(agent.id)
    return info?.state === 'no_docker' ? info.detail : undefined
  }

  // Whether a Linux computer can run here now, asked before one is turned on for someone (the store's
  // agents): what the person has to do about Docker when it can't, as the computer's card would say it once
  // it failed; nothing when it can, or when Docker answers with something that isn't about itself.
  async linuxProblem(timeoutMs = 4_000): Promise<string | undefined> {
    const r = await docker(['version', '--format', '{{.Server.Version}}'], { timeoutMs })
    return r.code === 0 ? undefined : dockerProblem(r.stderr, r.late)
  }

  // Reads the container's real state, for the agent page.
  async refresh(agent: Agent, timeoutMs = 10_000): Promise<void> {
    if (agent.computerKind === 'mac') return this.mac.refresh(agent)
    if (!agent.computer) return this.set(agent.id, { state: 'off', services: [] })
    const r = await docker(['inspect', '-f', '{{.State.Running}}', this.name(agent.id)], { timeoutMs })
    if (r.code !== 0) {
      const problem = dockerProblem(r.stderr, r.late)
      return this.set(agent.id, { state: problem ? 'no_docker' : 'stopped', detail: problem, services: [] })
    }
    if (r.stdout.trim() !== 'true') return this.set(agent.id, { state: 'stopped', services: [] })
    await this.readPorts(agent.id)
    this.set(agent.id, { state: 'running', services: await this.serviceStatus(agent.id) })
  }

  // Creates or starts the container. The first time pulls the image, which takes a while.
  ensure(agentId: string): Promise<void> {
    if (this.onMac(agentId)) return Promise.resolve()
    const current = this.starting.get(agentId)
    if (current) return current
    const p = this.doEnsure(agentId).finally(() => this.starting.delete(agentId))
    this.starting.set(agentId, p)
    return p
  }

  // The computer's state (what the agent installed) saved as an image, so it survives a remount.
  private stateImage(agentId: string): string {
    return `${this.name(agentId)}:estado`
  }

  // A computer made before the rename: what the agent installed in it comes along, as the
  // saved state the new container is made from (its folders moved with the data folder).
  private async adopt(agentId: string): Promise<void> {
    if (this.adopted.has(agentId)) return
    const old = `${this.legacy}-${agentId.slice(0, 8)}`
    const found = await docker(['inspect', '-f', '{{.Id}}', old], { timeoutMs: 15_000 })
    if (/daemon|connect to the docker/i.test(found.stderr)) return // ask again once Docker is up
    this.adopted.add(agentId)
    if (found.code !== 0) {
      if ((await docker(['image', 'inspect', `${old}:estado`], { timeoutMs: 15_000 })).code === 0) await docker(['tag', `${old}:estado`, this.stateImage(agentId)], { timeoutMs: 15_000 })
      return
    }
    if ((await docker(['inspect', '-f', '{{.Id}}', this.name(agentId)], { timeoutMs: 15_000 })).code === 0) return
    this.set(agentId, { state: 'starting', detail: L('core.computer.bringingTheComputerOverFrom') })
    const commit = await docker(['commit', old, this.stateImage(agentId)], { timeoutMs: 10 * 60_000 })
    if (commit.code === 0) await docker(['rm', '-f', old], { timeoutMs: 60_000 })
  }

  private async doEnsure(agentId: string): Promise<void> {
    await this.adopt(agentId)
    const name = this.name(agentId)
    // Signed by where each folder really is now: a folder that came to lead elsewhere remakes the container.
    const mounts = mountArgs(name, (this.deps.db.agent(agentId)?.folders ?? []).map((f) => ({ ...f, path: realOr(f.path) })))
    const sig = mounts.length ? createHash('sha1').update(JSON.stringify(mounts)).digest('hex').slice(0, 12) : ''
    let state = await docker(['inspect', '-f', '{{.State.Running}} {{index .Config.Labels "tucano.mounts"}}', name], { timeoutMs: 15_000 })
    const [running, raw = ''] = state.stdout.trim().split(' ')
    const label = raw === '<no' ? '' : raw // "<no value>": made before folders existed
    // Folders are mounted when the container is made: lending or returning one makes it again, from its saved state.
    if (state.code === 0 && label !== sig) {
      this.set(agentId, { state: 'starting', detail: L('core.computer.swappingTheLentFoldersRestarts') })
      const commit = await docker(['commit', name, this.stateImage(agentId)], { timeoutMs: 10 * 60_000 })
      if (commit.code !== 0) return this.fail(agentId, commit.stderr)
      await docker(['rm', '-f', name], { timeoutMs: 60_000 })
      this.deps.db.removeServices(agentId)
      this.ports.delete(agentId)
      state = { code: 1, stdout: '', stderr: 'No such object' }
    }
    if (state.code === 0 && running === 'true') {
      if (!this.ports.has(agentId)) await this.readPorts(agentId)
      await this.unpointGit(agentId)
      if (this.infos.get(agentId)?.state !== 'running') this.set(agentId, { state: 'running', services: await this.serviceStatus(agentId) })
      return
    }
    const problem = dockerProblem(state.stderr, state.late)
    if (problem) {
      this.set(agentId, { state: 'no_docker', detail: problem })
      throw new Error(L('core.computer.dockerIsntAvailableOnThis', { problem }))
    }

    // Before the folders are mounted again (docker start remounts them too): an old container whose
    // folder no longer checks out goes, keeping what was installed in it.
    const lentNow = lentProblem(this.deps.db.agent(agentId)?.folders ?? [], { dataDir: this.deps.dataDir, ...(this.deps.home ? { home: this.deps.home } : {}) })
    if (lentNow) {
      if (state.code === 0) {
        await docker(['commit', name, this.stateImage(agentId)], { timeoutMs: 10 * 60_000 })
        await docker(['rm', '-f', name], { timeoutMs: 60_000 })
        this.deps.db.removeServices(agentId)
        this.ports.delete(agentId)
      }
      return this.fail(agentId, lentNow)
    }

    if (state.code === 0) {
      this.set(agentId, { state: 'starting', detail: L('core.computer.turningTheComputerOn') })
      const r = await docker(['start', name], { timeoutMs: 60_000 })
      if (r.code !== 0) return this.fail(agentId, r.stderr)
    } else {
      const saved = (await docker(['image', 'inspect', this.stateImage(agentId)], { timeoutMs: 15_000 })).code === 0
      const image = saved ? this.stateImage(agentId) : IMAGE
      if (!saved && (await docker(['image', 'inspect', IMAGE], { timeoutMs: 15_000 })).code !== 0) {
        this.set(agentId, { state: 'starting', detail: L('core.computer.downloadingTheComputersSystem') })
        const pull = await docker(['pull', IMAGE], { timeoutMs: 30 * 60_000 })
        if (pull.code !== 0) return this.fail(agentId, pull.stderr)
      }
      this.set(agentId, { state: 'starting', detail: L('core.computer.settingUpTheComputer') })
      const folder = this.folder(agentId)
      mkdirSync(folder, { recursive: true })
      const agent = this.deps.db.agent(agentId)
      const run = await docker(
        [
          'run', '-d',
          '--name', name,
          '--hostname', agent?.handle || 'agente',
          '--label', 'tucano=1',
          '--label', `tucano.agent=${agentId}`,
          '--label', `tucano.mounts=${sig}`,
          '--init',
          '--memory', '3g',
          '--cpus', containerCpus(),
          ...HARDENING,
          '-w', WORK,
          '-v', `${folder}:${WORK}`,
          ...mounts,
          ...PORTS.flatMap((p) => ['-p', `127.0.0.1::${p}`]),
          image,
          'sleep', 'infinity'
        ],
        { timeoutMs: 120_000 }
      )
      if (run.code !== 0) return this.fail(agentId, run.stderr)
      // Lent repositories belong to the Mac's user, not root: let git work in them.
      await docker(['exec', name, 'git', 'config', '--global', '--add', 'safe.directory', '*'], { timeoutMs: 15_000 })
      // Returned folders leave their empty mount points in the saved state. Only empty
      // directories of names no longer lent go, so nothing mounted is ever touched.
      const lent = (this.deps.db.agent(agentId)?.folders ?? []).map((f) => f.name)
      const clean = `cd ${PROJECTS_DIR} 2>/dev/null || exit 0; for d in */; do d="\${d%/}"; case " ${lent.join(' ')} " in *" $d "*) ;; *) find "$d" -xdev -depth -type d -empty -delete ;; esac; done; true`
      await docker(['exec', name, 'bash', '-c', clean], { timeoutMs: 15_000 })
    }
    await this.readPorts(agentId)
    await this.unpointGit(agentId)
    this.set(agentId, { state: 'running', services: await this.serviceStatus(agentId) })
  }

  // A computer made when GitHub went through the app's proxy (push and PR from the agent's computer,
  // since removed) still sends git there: those rewrites go, so git reaches GitHub as it would.
  private async unpointGit(agentId: string): Promise<void> {
    if (this.gitSet.has(agentId)) return
    const name = this.name(agentId)
    const drop = "for k in $(git config --global --name-only --get-regexp '^url\\..*/git/.*\\.insteadof$' 2>/dev/null | sed 's/\\.insteadof$//' | sort -u); do git config --global --remove-section \"$k\" 2>/dev/null; done; true"
    await docker(['exec', name, 'bash', '-c', drop], { timeoutMs: 15_000 }).catch(() => {})
    this.gitSet.add(agentId)
  }

  private fail(agentId: string, stderr: string): never {
    const detail = stderr.trim().split('\n').slice(-2).join(' ') || L('core.computer.failedWithoutAMessage')
    this.set(agentId, { state: 'error', detail })
    throw new Error(L('core.computer.iCouldntTurnTheComputerOn', { detail }))
  }

  private async readPorts(agentId: string): Promise<void> {
    const r = await docker(['port', this.name(agentId)], { timeoutMs: 10_000 })
    const map: Record<number, number> = {}
    for (const m of r.stdout.matchAll(/^(\d+)\/tcp -> 127\.0\.0\.1:(\d+)$/gm)) map[Number(m[1])] = Number(m[2])
    this.ports.set(agentId, map)
  }

  async stop(agentId: string): Promise<void> {
    if (this.onMac(agentId)) return this.mac.stopAll(agentId)
    return this.stopLinux(agentId)
  }

  // The container only, whatever the agent's computer is now (used when it moves to the Mac or turns off).
  async stopLinux(agentId: string): Promise<void> {
    await docker(['stop', '-t', '5', this.name(agentId)], { timeoutMs: 60_000 })
    this.ports.delete(agentId)
    this.set(agentId, { state: 'stopped', services: await this.serviceStatus(agentId) })
  }

  async restart(agentId: string): Promise<void> {
    if (this.onMac(agentId)) return this.mac.stopAll(agentId)
    await this.stop(agentId)
    await this.ensure(agentId)
  }

  // Everything goes: the container, what was installed, and /work.
  async erase(agentId: string): Promise<void> {
    const mac = this.onMac(agentId)
    if (mac) return this.mac.erase(agentId).then(() => this.mac.refresh(mac))
    // What a service wrote as root since the last command would stop the folder from going.
    const owner = this.owners.get(agentId)
    if (owner) await docker(['exec', this.name(agentId), 'chown', '-R', `${owner.uid}:${owner.gid}`, WORK], { timeoutMs: 120_000 })
    await docker(['rm', '-f', this.name(agentId)], { timeoutMs: 60_000 })
    this.owners.delete(agentId)
    await docker(['rmi', '-f', this.stateImage(agentId)], { timeoutMs: 60_000 })
    const volumes = await docker(['volume', 'ls', '-q', '--filter', `name=^${this.name(agentId)}-`], { timeoutMs: 15_000 })
    const ids = volumes.stdout.split('\n').filter(Boolean)
    if (ids.length) await docker(['volume', 'rm', '-f', ...ids], { timeoutMs: 60_000 })
    rmSync(join(this.deps.dataDir, 'computers', agentId), { recursive: true, force: true })
    this.deps.db.removeServices(agentId)
    this.ports.delete(agentId)
    const agent = this.deps.db.agent(agentId)
    this.set(agentId, { state: agent?.computer ? 'stopped' : 'off', services: [] })
  }

  // opts.env: values for this command only. Docker gets their names (-e NAME) and reads each value from
  // its own environment, so a value is never on a command line another process could list.
  async exec(agentId: string, command: string, opts: { timeoutSeconds?: number; signal?: AbortSignal; stdin?: string | Buffer; env?: Record<string, string>; maxOutput?: number } = {}): Promise<Exec> {
    const t = Math.min(600, Math.max(1, Math.round(opts.timeoutSeconds ?? 120)))
    const head = ['exec', ...(opts.stdin !== undefined ? ['-i'] : []), '-w', WORK, '-e', 'TERM=dumb', ...envNames(opts.env), this.name(agentId)]
    // `timeout` runs inside, so the command stops even if the docker client is killed.
    const run = ['timeout', '-k', '5', String(t), 'bash', '-lc', command]
    const owner = await this.hostOwner(agentId)
    const args = owner ? [...head, 'bash', '-c', ownedBack(run.map(q).join(' '), this.shared(agentId), owner.uid, owner.gid)] : [...head, ...run]
    return docker(args, { timeoutMs: (t + 15) * 1000, signal: opts.signal, stdin: opts.stdin, env: opts.env, maxOutput: opts.maxOutput })
  }

  // The folders this computer writes into that are also the person's: /work and what's lent.
  private shared(agentId: string): string[] {
    return [WORK, ...(this.deps.db.agent(agentId)?.folders ?? []).filter((f) => !f.readOnly).map((f) => `${PROJECTS_DIR}/${f.name}`)]
  }

  // Whether files root creates in the container belong to root on this computer
  // (Docker Engine on Linux), checked once per container. The person to give them back to.
  private owners = new Map<string, { uid: number; gid: number } | null>()
  private async hostOwner(agentId: string): Promise<{ uid: number; gid: number } | null> {
    if (osOf() !== 'linux' || !process.getuid || !process.getgid) return null
    const known = this.owners.get(agentId)
    if (known !== undefined) return known
    const probe = join(this.folder(agentId), `.tucano-owner-${randomUUID()}`)
    const r = await docker(['exec', this.name(agentId), 'touch', `${WORK}/${basename(probe)}`], { timeoutMs: 15_000 })
    if (r.code !== 0) return null // not running yet: ask again next time
    let owner: { uid: number; gid: number } | null = null
    try {
      if (statSync(probe).uid === 0) owner = { uid: process.getuid(), gid: process.getgid() }
    } catch {
      // not visible here: nothing to give back
    }
    rmSync(probe, { force: true })
    if (owner) await docker(['exec', this.name(agentId), 'rm', '-f', `${WORK}/${basename(probe)}`], { timeoutMs: 15_000 })
    this.owners.set(agentId, owner)
    return owner
  }

  // ---------- services ----------

  private async serviceStatus(agentId: string): Promise<Service[]> {
    const rows = this.deps.db.services(agentId)
    if (rows.length === 0) return []
    const ports = this.ports.get(agentId) ?? {}
    const r = await docker(
      ['exec', this.name(agentId), 'bash', '-c', rows.map((s) => `kill -0 "$(cat /run/tucano/${s.name}.pid 2>/dev/null)" 2>/dev/null && echo ${s.name}`).join('; ') + '; true'],
      { timeoutMs: 10_000 }
    )
    const alive = new Set(r.stdout.split('\n').filter(Boolean))
    return rows.map((s) => ({ ...s, running: alive.has(s.name), url: alive.has(s.name) && ports[s.port] ? `http://127.0.0.1:${ports[s.port]}` : undefined }))
  }

  private async refreshServices(agentId: string): Promise<Service[]> {
    const services = await this.serviceStatus(agentId)
    this.set(agentId, { services })
    return services
  }

  async stopService(agentId: string, name: string): Promise<boolean> {
    if (this.onMac(agentId)) return this.mac.stopService(agentId, name)
    const pid = `/run/tucano/${name}.pid`
    const r = await docker(
      ['exec', this.name(agentId), 'bash', '-c', `p=$(cat ${pid} 2>/dev/null) || exit 3; kill -TERM -- -$p 2>/dev/null; for i in 1 2 3 4 5 6; do kill -0 $p 2>/dev/null || exit 0; sleep 0.5; done; kill -KILL -- -$p 2>/dev/null; exit 0`],
      { timeoutMs: 20_000 }
    )
    this.deps.db.removeServices(agentId, name)
    await this.refreshServices(agentId)
    return r.code === 0
  }

  private async startService(agentId: string, args: Record<string, unknown>, signal?: AbortSignal, conversationId?: string, env?: Record<string, string>): Promise<ToolOutcome> {
    const name = typeof args['name'] === 'string' ? args['name'].trim() : ''
    const command = typeof args['command'] === 'string' ? args['command'].trim() : ''
    const port = Number(args['port'])
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(name)) return { result: textResult(badName(), true) }
    if (!command) return { result: textResult(L('core.computer.missingTheCommand'), true) }
    if (!PORTS.includes(port)) return { result: textResult(L('core.computer.portPortIsntOpenToTheUsers', { port, ports: PORTS.join(', ') }), true) }
    const taken = this.deps.db.services(agentId).find((s) => s.port === port && s.name !== name)
    if (taken) return { result: textResult(portTaken(port, taken.name), true) }

    if (this.deps.db.services(agentId).some((s) => s.name === name)) await this.stopService(agentId, name)
    const log = `${WORK}/.logs/${name}.log`
    await docker(['exec', this.name(agentId), 'bash', '-c', `mkdir -p /run/tucano ${WORK}/.logs && : > ${q(log)}`], { timeoutMs: 10_000 })
    // setsid gives the service its own process group, so stopping it stops its children too.
    const script = `echo $$ > /run/tucano/${name}.pid; cd ${WORK}; exec bash -lc ${q(command)} >> ${q(log)} 2>&1`
    const start = await docker(['exec', '-d', ...envNames(env), this.name(agentId), 'setsid', 'bash', '-c', script], { timeoutMs: 15_000, ...(env ? { env } : {}) })
    if (start.code !== 0) return { result: textResult(L('core.computer.iCouldntStartItStderr', { stderr: start.stderr.trim() }), true) }
    this.deps.db.saveService(agentId, { name, command, port, startedAt: Date.now(), conversationId })

    // Wait for the port, up to 60 s, and check it is reachable from the Mac.
    let where: 'all' | 'loopback' | null = null
    let alive = true
    for (let i = 0; i < 60 && !signal?.aborted; i++) {
      const r = await docker(
        ['exec', this.name(agentId), 'bash', '-c', `cat /proc/net/tcp /proc/net/tcp6 2>/dev/null; echo ---; kill -0 "$(cat /run/tucano/${name}.pid)" 2>/dev/null && echo alive`],
        { timeoutMs: 10_000 }
      )
      const [net = '', tail = ''] = r.stdout.split('---')
      where = listening(net, port)
      alive = tail.includes('alive')
      if (where || !alive) break
      await new Promise((res) => setTimeout(res, 1000))
    }
    const services = await this.refreshServices(agentId)
    const svc = services.find((s) => s.name === name)
    const logTail = (await this.exec(agentId, `tail -n 30 ${q(log)}`, { timeoutSeconds: 10 })).stdout.trim()
    const withLog = (msg: string): string => `${msg}${logTail ? `\n\n${L('core.computer.lastLinesOfTheLogLog', { log })}:\n${clipOutput(logTail, 4000)}` : ''}`

    if (!alive) return { result: textResult(withLog(diedAtStart()), true) }
    if (where === 'loopback')
      return { result: textResult(withLog(L('core.computer.itsRunningButListensOnly')), true), service: name }
    if (!where) return { result: textResult(withLog(notOpenYet(port))), service: name }
    return {
      result: textResult(withLog(
          L('core.computer.nameIsUpOnPortPortTheUser', { name, port })
        )),
      service: svc ? name : undefined
    }
  }

  // ---------- files ----------
  // Always through the container, never through the mounted folder on the Mac:
  // a symlink the agent creates in /work must resolve inside the computer.

  private async readFile(agentId: string, path: string): Promise<CallToolResult> {
    const abs = containerPath(path)
    const r = await this.exec(agentId, `if [ -d ${q(abs)} ]; then echo ${q(L('core.computer.isAFolder'))} >&2; exit 2; fi; head -c ${MAX_FILE * 4} ${q(abs)}`, { timeoutSeconds: 30 })
    if (r.code !== 0) return textResult(r.stderr.trim() || L('core.computer.iCouldntReadAbs', { abs }), true)
    if (r.stdout.slice(0, 8000).includes('\u0000')) return textResult(isBinary(abs), true)
    const text = r.stdout
    return textResult(fileText(text, MAX_FILE))
  }

  // The whole file, byte for byte: in base64, since what a command prints is read as text, and after
  // its size, so a file that came incomplete is never taken for the whole one.
  private async fileBytes(agentId: string, abs: string): Promise<{ bytes: Buffer } | { error: string }> {
    const f = q(abs)
    const r = await this.exec(
      agentId,
      `if [ -d ${f} ]; then echo ${q(L('core.computer.isAFolder'))} >&2; exit 2; fi; n=$(wc -c < ${f}) || exit 1; if [ "$n" -gt ${MAX_EDIT_BYTES} ]; then echo ${q(tooBigToEdit(abs))} >&2; exit 3; fi; echo "size:$n:"; base64 < ${f}`,
      { timeoutSeconds: 60, maxOutput: MAX_EDIT_BYTES * 2 }
    )
    if (r.code !== 0) return { error: r.stderr.trim() || L('core.computer.iCouldntReadAbs', { abs }) }
    const at = /size:\s*(\d+):/.exec(r.stdout)
    const bytes = Buffer.from(at ? r.stdout.slice(at.index + at[0].length) : '', 'base64')
    return at && bytes.length === Number(at[1]) ? { bytes } : { error: L('core.computer.iCouldntReadAbs', { abs }) }
  }

  private async writeFile(agentId: string, path: string, content: string): Promise<CallToolResult> {
    const abs = containerPath(path)
    const r = await this.exec(agentId, `mkdir -p "$(dirname ${q(abs)})" && cat > ${q(abs)}`, { timeoutSeconds: 30, stdin: content })
    if (r.code !== 0) return textResult(r.stderr.trim() || L('core.computer.iCouldntWriteAbs', { abs }), true)
    return textResult(L('core.computer.wroteAbsBytelengthBytes', { abs, byteLength: Buffer.byteLength(content) }))
  }

  private async editFile(agentId: string, args: Record<string, unknown>): Promise<CallToolResult> {
    const path = String(args['path'] ?? '')
    if (!String(args['old_text'] ?? '')) return textResult(emptyOld(), true)
    const abs = containerPath(path)
    const data = await this.fileBytes(agentId, abs)
    if ('error' in data) return textResult(data.error, true)
    const next = editText(data.bytes, abs, args)
    if ('error' in next) return textResult(next.error, true)
    const r = await this.writeFile(agentId, path, next.text)
    return r.isError ? r : textResult(edited(abs, next.count))
  }

  // Copies a file out of the computer into the app's artifact store, as it is now.
  private async keep(
    agentId: string,
    ctx: { conversationId: string; messageId: string },
    file: { name: string; title: string; source: string; data?: Buffer; containerPath?: string }
  ): Promise<Artifact | { error: string }> {
    const id = randomUUID()
    const name = file.name.replace(/[\\/]/g, '_') || 'arquivo'
    const dir = join(this.deps.dataDir, 'artifacts', id)
    mkdirSync(dir, { recursive: true })
    if (file.containerPath) {
      // `docker cp -L` resolves links inside the container and writes a plain file here. Docker's
      // Windows CLI resolves an absolute link target (/etc/hostname) against the link's folder,
      // so there the path is resolved first, inside the container, and copied as a plain file.
      let from = file.containerPath
      if (isWin) {
        const real = await docker(['exec', this.name(agentId), 'readlink', '-f', '--', from], { timeoutMs: 15_000 })
        if (real.code === 0 && real.stdout.trim()) from = real.stdout.trim()
      }
      const r = await docker(['cp', '-L', `${this.name(agentId)}:${from}`, join(dir, name)], { timeoutMs: 120_000 })
      if (r.code !== 0) {
        rmSync(dir, { recursive: true, force: true })
        return { error: r.stderr.trim() || L('core.computer.iCouldntFindContainerpath', { containerPath: file.containerPath }) }
      }
    } else writeFileSync(join(dir, name), file.data ?? Buffer.alloc(0))
    let size = statSync(join(dir, name)).size
    if (!statSync(join(dir, name)).isFile() || size > MAX_SHOW_BYTES) {
      rmSync(dir, { recursive: true, force: true })
      return { error: tooBig() }
    }
    // Out of the computer, the masking of what it prints no longer applies: the Cofre's values go here.
    const checked = maskShown(readFileSync(join(dir, name)), this.deps.secrets?.(agentId) ?? [])
    if ('leaked' in checked) {
      rmSync(dir, { recursive: true, force: true })
      return { error: leakedError(checked.leaked) }
    }
    writeFileSync(join(dir, name), checked.data)
    size = checked.data.length
    const artifact: Artifact = {
      id,
      agentId,
      conversationId: ctx.conversationId,
      messageId: ctx.messageId,
      kind: artifactKind(name),
      name,
      title: file.title,
      source: file.source,
      size,
      createdAt: Date.now()
    }
    this.deps.db.saveArtifact(artifact)
    this.deps.emit({ type: 'artifact', artifact })
    return artifact
  }

  private async showFile(agentId: string, args: Record<string, unknown>, ctx: { conversationId: string; messageId: string }): Promise<ToolOutcome> {
    const abs = containerPath(String(args['path'] ?? ''))
    const title = (typeof args['title'] === 'string' && args['title'].trim()) || basename(abs)
    const kept = await this.keep(agentId, ctx, { name: basename(abs), title, source: abs, containerPath: abs })
    if ('error' in kept) return { result: textResult(kept.error, true) }
    const image = seenImage(join(this.deps.dataDir, 'artifacts', kept.id, kept.name))
    const said = { type: 'text' as const, text: shown(title, !!image) }
    return { result: { content: image ? [image, said] : [said] }, artifact: kept }
  }

  private async screenshot(agentId: string, args: Record<string, unknown>, ctx: { conversationId: string; messageId: string }): Promise<ToolOutcome> {
    if (!this.deps.shoot) return { result: textResult(noShots(), true) }
    const url = String(args['url'] ?? '')
    const target = hostUrl(url, this.ports.get(agentId) ?? {})
    if (typeof target !== 'string') return { result: textResult(target.error, true) }
    let png: Buffer
    try {
      png = await this.deps.shoot({ url: target, width: Math.min(2560, Math.max(320, Number(args['width']) || 1280)), height: 800, fullPage: args['full_page'] === true })
    } catch (e) {
      return { result: textResult(L('core.computer.iCouldntOpenUrlMessage', { url, message: e instanceof Error ? e.message : String(e) }), true) }
    }
    const file = `print-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
    const saved = `${WORK}/.prints/${file}`
    await this.exec(agentId, `mkdir -p ${WORK}/.prints && cat > ${q(saved)}`, { timeoutSeconds: 30, stdin: png })
    const kept = await this.keep(agentId, ctx, { name: file, title: L('core.computer.screenshotOfUrl', { url }), source: url, data: png })
    if ('error' in kept) return { result: textResult(kept.error, true) }
    return {
      result: {
        content: [
          { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
          { type: 'text', text: L('core.computer.screenshotOfUrlShownInThe', { url, saved }) }
        ]
      },
      artifact: kept
    }
  }

  // ---------- the tools ----------

  // ctx.env: the Cofre's keys this command asked for (src/core/vault.ts), for bash and start_service only.
  async call(agent: Agent, name: string, args: Record<string, unknown>, ctx: { conversationId: string; messageId: string; signal?: AbortSignal; env?: Record<string, string> }): Promise<ToolOutcome> {
    if (agent.computerKind === 'mac') return this.mac.call(agent, name, args, ctx)
    try {
      await this.ensure(agent.id)
    } catch (e) {
      const info = this.infos.get(agent.id)
      const down = info?.state === 'no_docker' ? info.detail : undefined
      return { result: textResult(e instanceof Error ? e.message : String(e), true), ...(down ? { down } : {}) }
    }
    switch (name) {
      case 'bash': {
        const command = String(args['command'] ?? '').trim()
        if (!command) return { result: textResult(L('core.computer.missingTheCommand'), true) }
        const t = Math.min(600, Math.max(1, Number(args['timeout_seconds']) || 120))
        const r = await this.exec(agent.id, command, { timeoutSeconds: t, signal: ctx.signal, ...(ctx.env ? { env: ctx.env } : {}) })
        return { result: textResult(formatExec(r, t), r.code !== 0) }
      }
      case 'read_file':
        return { result: await this.readFile(agent.id, String(args['path'] ?? '')) }
      case 'write_file':
        return { result: await this.writeFile(agent.id, String(args['path'] ?? ''), String(args['content'] ?? '')) }
      case 'edit_file':
        return { result: await this.editFile(agent.id, args) }
      case 'start_service':
        return this.startService(agent.id, args, ctx.signal, ctx.conversationId, ctx.env)
      case 'stop_service': {
        const svc = String(args['name'] ?? '')
        if (!this.deps.db.services(agent.id).some((s) => s.name === svc)) return { result: textResult(noService(svc), true) }
        await this.stopService(agent.id, svc)
        return { result: textResult(L('core.computer.stoppedSvc', { svc })) }
      }
      case 'screenshot':
        return this.screenshot(agent.id, args, ctx)
      case 'show_file':
        return this.showFile(agent.id, args, ctx)
      default:
        return { result: textResult(L('core.computer.unknownToolName', { name }), true) }
    }
  }
}

// A one-line description of a computer tool call, for its step in the chat.
export function stepFor(name: string, args: Record<string, unknown>, onMac = false): { label: string; detail: string } {
  const s = (k: string): string => String(args[k] ?? '')
  const containerPath = (p: string): string => (onMac ? p : linuxPath(p))
  const short = (t: string): string => (t.length > 140 ? `${t.slice(0, 140)}…` : t)
  switch (name) {
    case 'bash':
      return { label: L('core.computer.ran'), detail: short(s('command').split('\n')[0] ?? '') }
    case 'read_file':
      return { label: L('core.computer.read'), detail: containerPath(s('path')) }
    case 'write_file':
      return { label: L('core.computer.wrote'), detail: containerPath(s('path')) }
    case 'edit_file':
      return { label: L('core.computer.edited'), detail: containerPath(s('path')) }
    case 'start_service':
      return { label: L('core.computer.started'), detail: `${s('name')} · ${L('core.computer.port')} ${s('port')}` }
    case 'stop_service':
      return { label: L('core.computer.stopped'), detail: s('name') }
    case 'screenshot':
      return { label: L('core.computer.tookAScreenshot'), detail: s('url') }
    case 'show_file':
      return { label: L('core.computer.showed'), detail: containerPath(s('path')) }
    default:
      return { label: name, detail: '' }
  }
}

