// An agent whose computer is this one (spec §23; "this Mac" on a Mac): the same tools
// as the Linux computer, run directly here as the user, with what is installed here.
// Chosen per agent, by the user, knowing it reaches everything the user reaches.
// What stays: every call is a step in the chat, the run guards still apply, and
// commands get the user's own shell environment, never the app's.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync, closeSync, unlinkSync } from 'node:fs'
import { leakedError, maskShown, type ShownKey } from './vault'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { lastOf } from '../shared/cut'
import { L } from '../shared/lang'
import { workspacePorts } from './ports'
import type { CoreEvent } from '../shared/rpc'
import type { Agent, Artifact, ComputerInfo, Service } from '../shared/types'
import type { Db } from './db'
import { fallbackPath, isWin, killTree, loginShell, osOf, shellCommand, systemName } from './platform'
import { takeOtelEnv } from './telemetry'
import { textResult, type ToolDef } from './gateway'
import { artifactKind, badName, edited, clipOutput, diedAtStart, editText, emptyOld, fileText, formatExec, isBinary, linuxTools, MAX_EDIT_BYTES, noService, noShots, notOpenYet, portTaken, seenImage, shown, tooBig, tooBigToEdit, type Shooter, type ToolOutcome } from './computer'

const MAX_FILE = 200_000
const MAX_SHOW_BYTES = 50 * 1024 * 1024
const RESERVED_PORTS = Object.values(workspacePorts()) // this workspace's webhook and git proxy

// What the agent is told about this computer: the system, and what is usually installed.
const installed = (): string => ({ mac: 'Homebrew, Python, Node…', linux: 'apt, Python, Node…', windows: 'Python, Node, git…' })[osOf()]

// On Windows, which shell the bash tool opens, so the model writes the right syntax.
const windowsShell = (): string =>
  !isWin
    ? ''
    : shellCommand('').kind === 'bash'
      ? L('core.mac.itRunsInGitBashBashSyntax')
      : L('core.mac.itRunsInCmdExeCmdSyntaxNot')

const macDescriptions = (): Record<string, string> => ({
  bash: L('core.mac.runsACommandOnTheUsersComputer', { systemName: systemName(), installed: installed(), windowsShell: windowsShell() }),
  read_file: L('core.mac.readsATextFileFromThisComputer'),
  write_file: L('core.mac.createsOrOverwritesAFile'),
  start_service: L('core.mac.leavesAProcessRunningInThe'),
  screenshot: L('core.mac.takesAScreenshotOfAWebPage'),
  show_file: L('core.mac.showsAFileFromThisComputer')
})

// The same tools, described for this computer (a function: computer.ts and this file import each other).
export const macTools = (): ToolDef[] => {
  const descriptions = macDescriptions()
  return linuxTools().map((t) => {
    const description = descriptions[t.name] ?? t.description
    const props = (t.inputSchema as { properties?: Record<string, { description?: string }> }).properties ?? {}
    const properties = Object.fromEntries(
      Object.entries(props).map(([k, v]) => [
        k,
        k === 'path'
          ? { ...v, description: L('core.mac.absolutePathWithOrRelative') }
          : k === 'command' && t.name === 'start_service'
            ? { ...v, description: L('core.mac.commandRunInTheWorkingFolder') }
            : v
      ])
    )
    return { ...t, description, inputSchema: { ...t.inputSchema, properties } as ToolDef['inputSchema'] }
  })
}

// A path as the agent writes it, on this computer.
export function macPath(p: string, cwd: string): string {
  const s = p.trim()
  if (s === '~' || s.startsWith('~/') || (isWin && s.startsWith('~\\'))) return normalize(join(homedir(), s.slice(1)))
  return normalize(isAbsolute(s) ? s : join(cwd, s))
}

type Exec = { code: number; stdout: string; stderr: string }

// The user's own environment, as a new terminal would have it (PATH from the
// shell's profile: Homebrew, asdf, pyenv…), built from a clean start so that
// nothing of the app's process goes along.
let envOnce: Promise<NodeJS.ProcessEnv> | undefined
export function loginEnv(): Promise<NodeJS.ProcessEnv> {
  // Windows has no login shell to ask: every app already gets the user's full
  // environment (PATH included, spelled Path there). What the app itself added stays out.
  if (isWin) envOnce ??= Promise.resolve({ HOME: homedir(), ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TUCANO_|ELECTRON_|VITE_)/i.test(k) && k !== 'NODE_OPTIONS')) })
  envOnce ??= new Promise((resolve) => {
    const base: NodeJS.ProcessEnv = {
      HOME: homedir(),
      USER: process.env['USER'],
      LOGNAME: process.env['LOGNAME'] ?? process.env['USER'],
      SHELL: loginShell(),
      LANG: process.env['LANG'] ?? 'pt_BR.UTF-8',
      TMPDIR: process.env['TMPDIR'],
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin'
    }
    const marker = '__TUCANO_ENV__'
    const child = spawn(base.SHELL!, ['-ilc', `printf '${marker}\\0'; env -0`], { env: base, stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d))
    const done = (): void => {
      const at = out.indexOf(`${marker}\0`)
      if (at < 0) return resolve({ ...base, PATH: fallbackPath() })
      const env: NodeJS.ProcessEnv = {}
      for (const pair of out.slice(at + marker.length + 1).split('\0')) {
        const i = pair.indexOf('=')
        if (i > 0) env[pair.slice(0, i)] = pair.slice(i + 1)
      }
      takeOtelEnv(env) // this environment goes to harnesses and agents' commands
      resolve(env)
    }
    const timer = setTimeout(() => (child.kill('SIGKILL'), done()), 15_000)
    child.on('close', () => (clearTimeout(timer), done()))
    child.on('error', () => (clearTimeout(timer), done()))
  })
  return envOnce
}

function run(command: string, opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutSeconds: number; signal?: AbortSignal }): Promise<Exec> {
  return new Promise((resolve) => {
    // Its own process group, so a timeout or a stop takes the children with it.
    // (On Windows, detached would open a console window; taskkill finds the tree anyway.)
    const sh = shellCommand(command, { ...opts.env, TERM: 'dumb' })
    const child = spawn(sh.file, sh.args, { cwd: opts.cwd, env: sh.env, detached: !isWin, windowsHide: true, windowsVerbatimArguments: sh.verbatim, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout = lastOf(stdout + d, 2_000_000)))
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = lastOf(stderr + d, 200_000)))
    const killGroup = (sig: NodeJS.Signals): void => {
      if (child.pid) killTree(child.pid, sig)
    }
    const stop = (): void => {
      killGroup('SIGTERM')
      if (!isWin) setTimeout(() => killGroup('SIGKILL'), 5000).unref() // taskkill is already forceful
    }
    const timer = setTimeout(() => ((timedOut = true), stop()), opts.timeoutSeconds * 1000)
    opts.signal?.addEventListener('abort', stop, { once: true })
    child.on('error', (e) => (stderr += e.message))
    child.on('close', (code) => {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', stop)
      resolve({ code: timedOut ? 124 : (code ?? -1), stdout, stderr })
    })
  })
}

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host: '127.0.0.1', port })
    const end = (ok: boolean): void => (s.destroy(), resolve(ok))
    s.setTimeout(800, () => end(false))
    s.once('connect', () => end(true))
    s.once('error', () => end(false))
  })
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export interface MacDeps {
  db: Db
  dataDir: string
  emit: (e: CoreEvent) => void
  shoot?: Shooter
  env?: () => Promise<NodeJS.ProcessEnv> // tests pass their own
  secrets?: (agentId: string) => ShownKey[] // the Cofre's values this agent may have: a file it shows comes out masked
}

export class MacComputer {
  constructor(private deps: MacDeps) {}

  // Its own working folder.
  folder(agentId: string): string {
    return join(this.deps.dataDir, 'computers', agentId, 'work')
  }

  // Where commands start: the agent's own folder.
  cwd(agent: Agent): string {
    const own = this.folder(agent.id)
    mkdirSync(own, { recursive: true })
    return own
  }

  private pidFile(agentId: string, name: string): string {
    return join(this.folder(agentId), '.run', `${name}.pid`)
  }

  private pid(agentId: string, name: string): number | undefined {
    try {
      const n = Number(readFileSync(this.pidFile(agentId, name), 'utf8').trim())
      return n > 0 ? n : undefined
    } catch {
      return undefined
    }
  }

  services(agentId: string): Service[] {
    return this.deps.db.services(agentId).map((s) => {
      const pid = this.pid(agentId, s.name)
      const running = !!pid && alive(pid)
      return { ...s, running, url: running ? `http://127.0.0.1:${s.port}` : undefined }
    })
  }

  info(agent: Agent): ComputerInfo {
    return { agentId: agent.id, state: agent.computer ? 'running' : 'off', kind: 'mac', folder: this.folder(agent.id), services: agent.computer ? this.services(agent.id) : [] }
  }

  refresh(agent: Agent): void {
    this.deps.emit({ type: 'computer', computer: this.info(agent) })
  }

  async stopService(agentId: string, name: string): Promise<boolean> {
    const pid = this.pid(agentId, name)
    let stopped = true
    if (pid && alive(pid)) {
      if (isWin) killTree(pid)
      else
        try {
          process.kill(-pid, 'SIGTERM')
        } catch {
          stopped = false
        }
      for (let i = 0; i < 6 && alive(pid); i++) await new Promise((r) => setTimeout(r, 500))
      if (alive(pid)) killTree(pid, 'SIGKILL')
    }
    rmSync(this.pidFile(agentId, name), { force: true })
    this.deps.db.removeServices(agentId, name)
    const agent = this.deps.db.agent(agentId)
    if (agent) this.refresh(agent)
    return stopped
  }

  async stopAll(agentId: string): Promise<void> {
    for (const s of this.deps.db.services(agentId)) await this.stopService(agentId, s.name)
  }

  // Only the agent's own folder: its services, prints and logs. Never anything else of the computer.
  async erase(agentId: string): Promise<void> {
    await this.stopAll(agentId)
    rmSync(join(this.deps.dataDir, 'computers', agentId), { recursive: true, force: true })
  }

  private env(): Promise<NodeJS.ProcessEnv> {
    return (this.deps.env ?? loginEnv)()
  }

  private async startService(agent: Agent, args: Record<string, unknown>, cwd: string, signal?: AbortSignal, conversationId?: string, env?: Record<string, string>): Promise<ToolOutcome> {
    const name = typeof args['name'] === 'string' ? args['name'].trim() : ''
    const command = typeof args['command'] === 'string' ? args['command'].trim() : ''
    const port = Number(args['port'])
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(name)) return { result: textResult(badName(), true) }
    if (!command) return { result: textResult(L('core.mac.missingTheCommand'), true) }
    if (!Number.isInteger(port) || port < 1024 || port > 65_535 || RESERVED_PORTS.includes(port)) return { result: textResult(L('core.mac.portPortWontDoUseOneAbove', { port, reservedPorts: RESERVED_PORTS.join(', ') }), true) }
    const taken = this.deps.db.services(agent.id).find((s) => s.port === port && s.name !== name)
    if (taken) return { result: textResult(portTaken(port, taken.name), true) }
    if (this.deps.db.services(agent.id).some((s) => s.name === name)) await this.stopService(agent.id, name)
    if (await portOpen(port)) return { result: textResult(L('core.mac.portPortIsAlreadyInUseOn', { port }), true) }

    const logs = join(this.folder(agent.id), '.logs')
    mkdirSync(logs, { recursive: true })
    mkdirSync(dirname(this.pidFile(agent.id, name)), { recursive: true })
    const log = join(logs, `${name}.log`)
    const fd = openSync(log, 'w')
    const sh = shellCommand(command, { ...(await this.env()), ...env, TERM: 'dumb' })
    const child = spawn(sh.file, sh.args, { cwd, env: sh.env, detached: !isWin, windowsHide: true, windowsVerbatimArguments: sh.verbatim, stdio: ['ignore', fd, fd] })
    closeSync(fd)
    child.unref()
    if (!child.pid) return { result: textResult(L('core.mac.iCouldntStartTheProcess'), true) }
    writeFileSync(this.pidFile(agent.id, name), String(child.pid))
    this.deps.db.saveService(agent.id, { name, command, port, startedAt: Date.now(), conversationId })

    let open = false
    for (let i = 0; i < 60 && !signal?.aborted && alive(child.pid); i++) {
      if ((open = await portOpen(port))) break
      await new Promise((r) => setTimeout(r, 1000))
    }
    this.refresh(agent)
    let tail = ''
    try {
      tail = readFileSync(log, 'utf8').split(/\r?\n/).slice(-30).join('\n').trim()
    } catch {
      /* no log */
    }
    const withLog = (msg: string): string => `${msg}${tail ? `\n\n${L('core.mac.lastLinesOfTheLogLog', { log })}:\n${clipOutput(tail, 4000)}` : ''}`
    if (!alive(child.pid)) {
      unlinkSync(this.pidFile(agent.id, name))
      this.deps.db.removeServices(agent.id, name)
      return { result: textResult(withLog(diedAtStart()), true) }
    }
    if (!open) return { result: textResult(withLog(notOpenYet(port))), service: name }
    return { result: textResult(withLog(L('core.mac.nameIsUpAtHttpLocalhostPort', { name, port }))), service: name }
  }

  private read(path: string): CallToolResult {
    try {
      if (statSync(path).isDirectory()) return textResult(L('core.mac.pathIsAFolder', { path }), true)
      const buf = readFileSync(path)
      if (buf.subarray(0, 8000).includes(0)) return textResult(isBinary(path), true)
      const text = buf.toString('utf8')
      return textResult(fileText(text, MAX_FILE))
    } catch (e) {
      return textResult(L('core.mac.iCouldntReadPathMessage', { path, message: e instanceof Error ? e.message : String(e) }), true)
    }
  }

  private write(path: string, content: string): CallToolResult {
    try {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, content)
      return textResult(L('core.mac.wrotePathBytelengthBytes', { path, byteLength: Buffer.byteLength(content) }))
    } catch (e) {
      return textResult(L('core.mac.iCouldntWritePathMessage', { path, message: e instanceof Error ? e.message : String(e) }), true)
    }
  }

  private keep(agentId: string, ctx: { conversationId: string; messageId: string }, file: { name: string; title: string; source: string; data?: Buffer; path?: string }): Artifact | { error: string } {
    const name = file.name.replace(/[\\/]/g, '_') || 'arquivo'
    if (file.path) {
      try {
        const st = statSync(file.path)
        if (!st.isFile()) return { error: L('core.mac.pathIsntAFile', { path: file.path }) }
        if (st.size > MAX_SHOW_BYTES) return { error: tooBig() }
      } catch {
        return { error: L('core.mac.iCouldntFindPath', { path: file.path }) }
      }
    }
    const id = randomUUID()
    const dir = join(this.deps.dataDir, 'artifacts', id)
    mkdirSync(dir, { recursive: true })
    if (file.path) copyFileSync(file.path, join(dir, name))
    else writeFileSync(join(dir, name), file.data ?? Buffer.alloc(0))
    // Out of the computer, the masking of what it prints no longer applies: the Cofre's values go here.
    const checked = maskShown(readFileSync(join(dir, name)), this.deps.secrets?.(agentId) ?? [])
    if ('leaked' in checked) {
      rmSync(dir, { recursive: true, force: true })
      return { error: leakedError(checked.leaked) }
    }
    writeFileSync(join(dir, name), checked.data)
    const artifact: Artifact = { id, agentId, conversationId: ctx.conversationId, messageId: ctx.messageId, kind: artifactKind(name), name, title: file.title, source: file.source, size: statSync(join(dir, name)).size, createdAt: Date.now() }
    this.deps.db.saveArtifact(artifact)
    this.deps.emit({ type: 'artifact', artifact })
    return artifact
  }

  private async screenshot(agent: Agent, args: Record<string, unknown>, ctx: { conversationId: string; messageId: string }): Promise<ToolOutcome> {
    if (!this.deps.shoot) return { result: textResult(noShots(), true) }
    const url = String(args['url'] ?? '')
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return { result: textResult(L('core.mac.invalidUrlUrl', { url }), true) }
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { result: textResult(L('core.mac.onlyHttpAndHttpsUrls'), true) }
    let png: Buffer
    try {
      png = await this.deps.shoot({ url: u.toString(), width: Math.min(2560, Math.max(320, Number(args['width']) || 1280)), height: 800, fullPage: args['full_page'] === true })
    } catch (e) {
      return { result: textResult(L('core.mac.iCouldntOpenUrlMessage', { url, message: e instanceof Error ? e.message : String(e) }), true) }
    }
    const file = `print-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
    const saved = join(this.folder(agent.id), '.prints', file)
    mkdirSync(dirname(saved), { recursive: true })
    writeFileSync(saved, png)
    const kept = this.keep(agent.id, ctx, { name: file, title: L('core.mac.screenshotOfUrl', { url }), source: url, data: png })
    if ('error' in kept) return { result: textResult(kept.error, true) }
    return { result: { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: L('core.mac.screenshotOfUrlShownInThe', { url, saved }) }] }, artifact: kept }
  }

  async call(agent: Agent, name: string, args: Record<string, unknown>, ctx: { conversationId: string; messageId: string; signal?: AbortSignal; env?: Record<string, string> }): Promise<ToolOutcome> {
    const cwd = this.cwd(agent)
    const path = (): string => macPath(String(args['path'] ?? ''), cwd)
    switch (name) {
      case 'bash': {
        const command = String(args['command'] ?? '').trim()
        if (!command) return { result: textResult(L('core.mac.missingTheCommand'), true) }
        const t = Math.min(600, Math.max(1, Number(args['timeout_seconds']) || 120))
        const r = await run(command, { cwd, env: { ...(await this.env()), ...ctx.env }, timeoutSeconds: t, signal: ctx.signal })
        return { result: textResult(formatExec(r, t), r.code !== 0) }
      }
      case 'read_file':
        return { result: this.read(path()) }
      case 'write_file':
        return { result: this.write(path(), String(args['content'] ?? '')) }
      case 'edit_file': {
        const file = path()
        if (!String(args['old_text'] ?? '')) return { result: textResult(emptyOld(), true) }
        let data: Buffer
        try {
          const st = statSync(file)
          if (st.isDirectory()) return { result: textResult(L('core.mac.pathIsAFolder', { path: file }), true) }
          if (st.size > MAX_EDIT_BYTES) return { result: textResult(tooBigToEdit(file), true) }
          data = readFileSync(file)
        } catch (e) {
          return { result: textResult(L('core.mac.iCouldntReadPathMessage', { path: file, message: e instanceof Error ? e.message : String(e) }), true) }
        }
        const next = editText(data, file, args)
        if ('error' in next) return { result: textResult(next.error, true) }
        const r = this.write(file, next.text)
        return { result: r.isError ? r : textResult(edited(file, next.count)) }
      }
      case 'start_service':
        return this.startService(agent, args, cwd, ctx.signal, ctx.conversationId, ctx.env)
      case 'stop_service': {
        const svc = String(args['name'] ?? '')
        if (!this.deps.db.services(agent.id).some((s) => s.name === svc)) return { result: textResult(noService(svc), true) }
        await this.stopService(agent.id, svc)
        return { result: textResult(L('core.mac.stoppedSvc', { svc })) }
      }
      case 'screenshot':
        return this.screenshot(agent, args, ctx)
      case 'show_file': {
        const file = path()
        const title = (typeof args['title'] === 'string' && args['title'].trim()) || basename(file)
        const kept = this.keep(agent.id, ctx, { name: basename(file), title, source: file, path: file })
        if ('error' in kept) return { result: textResult(kept.error, true) }
        const image = seenImage(file)
        const said = { type: 'text' as const, text: shown(title, !!image) }
        return { result: { content: image ? [image, said] : [said] }, artifact: kept }
      }
      default:
        return { result: textResult(L('core.mac.unknownToolName', { name }), true) }
    }
  }
}
