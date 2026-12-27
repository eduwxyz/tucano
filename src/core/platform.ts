// What differs between the systems Tucano runs on, in one place: the rest of the
// code asks "open a terminal with this", "where is Chrome?", "how do I spawn this
// CLI?", and never checks the platform itself. Most answers are a plain function
// of the system, so they're tested for every system on any machine.
import { createHash, randomBytes } from 'node:crypto'
import { accessSync, constants, existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { homedir, tmpdir, userInfo } from 'node:os'
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path'

import type { Os } from '../shared/types'

export type { Os }

export const osOf = (platform: NodeJS.Platform = process.platform): Os => (platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : 'linux')

export const isWin = process.platform === 'win32'

// The system's name for the agent, which needs it to pick commands (brew or apt).
export const systemName = (os: Os = osOf()): string => ({ mac: 'macOS', linux: 'Linux', windows: 'Windows' })[os]

// The person's login shell, for their PATH and for commands run on this computer.
export function loginShell(os: Os = osOf(), env: NodeJS.ProcessEnv = process.env): string {
  let fromUser: string | undefined
  try {
    fromUser = userInfo().shell ?? undefined
  } catch {
    // no passwd entry (a container): the defaults below
  }
  return env['SHELL'] || fromUser || (os === 'mac' ? '/bin/zsh' : '/bin/bash')
}

// Where programs usually live, when the login shell can't say.
export const fallbackPath = (os: Os = osOf(), home = homedir()): string =>
  os === 'mac' ? '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin' : `${join(home, '.local', 'bin')}:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`

// Whether a program is on the PATH, without starting it.
export function onPath(bin: string, env: NodeJS.ProcessEnv = process.env): boolean {
  for (const dir of (env['PATH'] ?? '').split(delimiter)) {
    if (!dir) continue
    try {
      accessSync(join(dir, bin), constants.X_OK)
      return true
    } catch {
      // not here
    }
  }
  return false
}

// Terminals, in the order tried, each with how it takes a command to run. The desktop's
// own come first (GNOME, its new Console and Ptyxis, KDE, Xfce), then the Debian
// alternative and the popular ones.
const LINUX_TERMINALS: [string, (run: string[]) => string[]][] = [
  ['gnome-terminal', (run) => ['--', ...run]],
  ['ptyxis', (run) => ['--', ...run]],
  ['kgx', (run) => ['--', ...run]],
  ['konsole', (run) => ['-e', ...run]],
  ['xfce4-terminal', (run) => ['-x', ...run]],
  ['x-terminal-emulator', (run) => ['-e', ...run]],
  ['tilix', (run) => ['-e', ...run]],
  ['ghostty', (run) => ['-e', ...run]],
  ['kitty', (run) => run],
  ['alacritty', (run) => ['-e', ...run]],
  ['wezterm', (run) => ['start', '--', ...run]],
  ['xterm', (run) => ['-e', ...run]]
]

// How to show a command to the person in a terminal window (a CLI's own login), or
// undefined when there's no terminal to open: the app shows the command to copy.
// On Linux the window stays open on the person's shell after the command, so they
// see how it went. Windows opens its console from a script instead (see loginEngine).
export function terminalCommand(command: string, os: Os, has: (bin: string) => boolean): { bin: string; args: string[] } | undefined {
  if (os === 'mac') return { bin: 'osascript', args: ['-e', 'tell application "Terminal" to activate', '-e', `tell application "Terminal" to do script ${JSON.stringify(command)}`] }
  if (os !== 'linux') return undefined
  const run = ['sh', '-c', `${command}; exec "\${SHELL:-/bin/sh}"`]
  for (const [bin, args] of LINUX_TERMINALS) if (has(bin)) return { bin, args: args(run) }
  return undefined
}

// Google Chrome first: Google refuses its logins in the app's own browser. Chromium
// from a snap is left out, since a snap can't write the profile in the app's
// (hidden) data folder. On Windows, Chrome installs per machine or per user.
export function chromeCandidates(os: Os = osOf(), env: NodeJS.ProcessEnv = process.env): string[] {
  if (os === 'mac') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  if (os === 'linux') return ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/opt/google/chrome/chrome', '/usr/bin/chromium']
  const tail = join('Google', 'Chrome', 'Application', 'chrome.exe')
  return [env['ProgramFiles'], env['ProgramFiles(x86)'], env['LOCALAPPDATA']].filter((r): r is string => !!r).map((r) => join(r, tail))
}

export const findChrome = (os: Os = osOf(), exists: (p: string) => boolean = existsSync): string | undefined => chromeCandidates(os).find(exists)

// Chrome adds 133 characters for a Service Worker CacheStorage entry. On Windows a 259-character
// file works and 260 fails (#263). Give only Chrome a short name for the lifetime of its process.
// The junction points to the original workspace and full lane, so even an existing login stays put.
const MAX_CHROME_DIR = 259 - 133
const LINK_NAME = /^tc-[0-9a-f]{24}$/
// TEMP itself can be long or on a drive that doesn't support junctions.
const linkDirs = (): string[] => [tmpdir(), homedir()]
export function chromeProfileLink(profile: string, os: Os = osOf()): string | undefined {
  if (os !== 'windows') return
  const target = resolve(profile)
  if (target.length <= MAX_CHROME_DIR) return
  const name = `tc-${randomBytes(12).toString('hex')}`
  for (const dir of linkDirs()) {
    const link = resolve(dir, name)
    if (link.length > MAX_CHROME_DIR) continue
    try {
      symlinkSync(target, link, 'junction')
      return link
    } catch {}
  }
  // No junction here (a network share, a drive without them): Chrome opens the profile under its
  // own long name, as before #263. Most sites work; only a long CacheStorage entry can't be written.
  return undefined
}

// A junction outlives a Tucano that crashed or was killed, still pointing at a profile with its
// logins. Before any Chrome starts, remove the ones that point into this browser folder: only the
// link, never what it points to. Links for other folders (another Tucano) are left alone.
export function sweepChromeProfileLinks(dir: string, os: Os = osOf()): void {
  if (os !== 'windows') return
  const root = resolve(dir)
  for (const parent of linkDirs()) {
    let names: string[]
    try {
      names = readdirSync(parent)
    } catch {
      continue
    }
    for (const name of names) {
      if (!LINK_NAME.test(name)) continue
      const link = join(parent, name)
      try {
        if (!lstatSync(link).isSymbolicLink()) continue
        const inside = relative(root, resolve(parent, readlinkSync(link).replace(/^\\\\\?\\/, '')))
        if (inside && !inside.startsWith('..') && !isAbsolute(inside)) unlinkSync(link)
      } catch {}
    }
  }
}

// On Linux, Chrome keeps the key to its cookies in the desktop's keyring (the D-Bus Secret Service)
// and waits for it before the first page loads. A server on a desktop PC (Ubuntu with GNOME) has that
// keyring locked, with nobody to open it, so every navigation hangs for good: the page's address is
// set, the tab stays blank and nothing says why. The profile is the app's own, so on a server Chrome
// uses its built-in store instead. A desktop keeps the keyring: its profiles' cookies are in it already.
export const chromeKeyringFlags = (os: Os = osOf(), env: NodeJS.ProcessEnv = process.env): string[] => (os === 'linux' && env['TUCANO_SERVER'] === '1' ? ['--password-store=basic'] : [])

// Electron only tries the keyring on desktops it knows. Elsewhere (Hyprland, niri, sway, MATE, LXQt) it
// falls back to a fixed key even with a keyring open, so Tucano can't keep a password there. The
// Secret Service is what the desktops it knows use too, and it answers on any of them. KDE stays
// on KWallet, where its saved secrets are.
export const electronPasswordStore = (os: Os = osOf(), env: NodeJS.ProcessEnv = process.env): 'gnome-libsecret' | undefined => {
  if (os !== 'linux') return undefined
  const kde = env['KDE_FULL_SESSION'] || /kde/i.test(env['XDG_CURRENT_DESKTOP'] ?? '') || /kde/i.test(env['DESKTOP_SESSION'] ?? '')
  return kde ? undefined : 'gnome-libsecret'
}

// What a headless Chrome tells sites about the machine, matching the real one.
export const userAgentPlatform = (os: Os = osOf(), arch: string = process.arch): { platform: string; platformVersion: string; architecture: string } => ({
  platform: systemName(os),
  platformVersion: os === 'mac' ? '15.0.0' : os === 'windows' ? '10.0.0' : '',
  architecture: arch === 'arm64' ? 'arm' : 'x86'
})

// Opening at login on Linux: a desktop entry in ~/.config/autostart, the freedesktop way.
export const autostartFile = (home = homedir(), env: NodeJS.ProcessEnv = process.env): string => join(env['XDG_CONFIG_HOME'] || join(home, '.config'), 'autostart', 'tucano.desktop')

export function autostartEntry(exec: string): string {
  const q = /[\s"'\\$`]/.test(exec) ? `"${exec.replace(/(["\\$`])/g, '\\$1')}"` : exec
  return ['[Desktop Entry]', 'Type=Application', 'Name=Tucano', `Exec=${q}`, 'Icon=tucano', 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''].join('\n')
}

// The executable names a command may have on this system: on Windows, its PATHEXT
// variants (claude.exe, codex.cmd…). The bare name there is a shell script for Git
// Bash, which Windows can't run, so it is never a match. PATHEXT may also list
// .JS, .VBS or .PY, which open in a script host instead of running: those are skipped.
export function executableNames(cmd: string): string[] {
  if (!isWin) return [cmd]
  const exts = (process.env['PATHEXT'] || '.COM;.EXE;.BAT;.CMD').split(';').filter((e) => /^\.(com|exe|bat|cmd)$/i.test(e))
  return exts.map((e) => cmd + e.toLowerCase())
}

export const pathDirs = (): string[] => (process.env['PATH'] ?? process.env['Path'] ?? '').split(delimiter).filter(Boolean)

const readText = (p: string): string | undefined => {
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return undefined
  }
}

// npm's global prefix when the person chose one (`npm config set prefix ~/.npm-packages`
// writes it to ~/.npmrc; NPM_CONFIG_PREFIX overrides it). Global CLIs land in its
// bin folder (in the prefix itself on Windows), which an app opened from the Dock
// doesn't know about. npm expands ~/ and ${VAR} in it, and so does this.
export function npmPrefix(home = homedir(), env: NodeJS.ProcessEnv = process.env, read: (p: string) => string | undefined = readText): string | undefined {
  const fromEnv = env['NPM_CONFIG_PREFIX'] || env['npm_config_prefix']
  const line = fromEnv ? undefined : (read(join(home, '.npmrc')) ?? '').split(/\r?\n/).map((l) => /^\s*prefix\s*=\s*(.*?)\s*$/.exec(l)?.[1]).filter((v) => v !== undefined).pop() // the last one wins, as in npm
  const raw = (fromEnv || line || '').replace(/^(["'])(.*)\1$/, '$2').replace(/\$\{([^}]+)\}/g, (_m, name: string) => env[name] ?? (name === 'HOME' ? home : ''))
  const prefix = raw === '~' ? home : /^~[\\/]/.test(raw) ? join(home, raw.slice(2)) : raw
  return prefix && isAbsolute(prefix) ? prefix : undefined
}

// Where the CLIs' own installers put them, even when they didn't manage to add
// the folder to PATH (Claude Code's native installer on Windows says so and moves
// on). Each one that exists and isn't on the PATH yet is appended to it.
export function withInstallDirs(path: string, os: Os = osOf(), home = homedir(), env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync, read: (p: string) => string | undefined = readText): string {
  // Windows: npm's global folder (the person's prefix, or %APPDATA%\npm), Cursor's installer (%LOCALAPPDATA%\cursor-agent), and Antigravity's (~/.gemini/bin or %LOCALAPPDATA%\agy\bin).
  // macOS/Linux: npm's global bin folder when the person gave npm a prefix of their own (ending up in ~/.npmrc), or the usual ~/.npm-global/bin.
  // Grok's installer puts `grok` in ~/.grok/bin and may not add it to PATH.
  const prefix = npmPrefix(home, env, read)
  const dirs = [
    join(home, '.local', 'bin'),
    join(home, '.grok', 'bin'),
    ...(os === 'windows'
      ? [prefix, env['APPDATA'] && join(env['APPDATA'], 'npm'), env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'cursor-agent'), env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'agy', 'bin'), join(home, '.gemini', 'bin')]
      : [prefix && join(prefix, 'bin'), join(home, '.npm-global', 'bin')])
  ].filter((d): d is string => !!d)
  const have = path.split(delimiter).filter(Boolean)
  const same = (a: string, b: string): boolean => (os === 'windows' ? a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase() : a.replace(/\/+$/, '') === b.replace(/\/+$/, ''))
  const out = [...have]
  for (const d of dirs) if (exists(d) && !out.some((h) => same(h, d))) out.push(d)
  return out.join(delimiter)
}

// cmd.exe's special characters, escaped with ^ (the approach of cross-spawn).
const META = /([()\][%!^"`<>&|;, *?])/g

function cmdArg(arg: string, twice: boolean): string {
  let a = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')
  a = `"${a}"`.replace(META, '^$1')
  return twice ? a.replace(META, '^$1') : a
}

// The program on PATH with this name, as cmd.exe would find it.
export function findOnPath(cmd: string): string | undefined {
  for (const dir of pathDirs()) for (const name of executableNames(cmd)) if (existsSync(join(dir, name))) return join(dir, name)
  return undefined
}

// What an npm shim runs. npm (and pnpm, yarn) write a .cmd that ends in
// `"%_prog%" "%dp0%\node_modules\…\cli.js" %*`: node with the package's script,
// or the package's own .exe. Pi's installer writes `"%node%" "%~dp0pi-launcher.js" %*`,
// with no backslash. Run that directly, and cmd.exe never sees the arguments.
function shimTarget(shim: string): { file: string; args: string[] } | undefined {
  let text: string
  try {
    text = readFileSync(shim, 'utf8')
  } catch {
    return undefined
  }
  const target = [...text.matchAll(/"%~?dp0%?\\?([^"%]+)"\s+%\*/g)].at(-1)?.[1]
  if (!target) return undefined
  const dir = dirname(shim)
  const file = join(dir, target)
  if (!existsSync(file)) return undefined
  if (/\.(exe|com)$/i.test(file)) return { file, args: [] }
  // The interpreter the shim would use: its own node.exe; else the one it sets when that file is there (Pi's
  // installer, `IF EXIST "%LOCALAPPDATA%\pi-node\current\node.exe" SET "node=…"`, when it installed Node itself);
  // else the one its shebang named (node, bun…) on PATH.
  const named = /SET "_prog=([\w.-]+)"/i.exec(text)?.[1] ?? 'node'
  const expand = (p: string): string => p.replace(/%(\w+)%/g, (all, name: string) => process.env[name] ?? all)
  const ifThere = [...text.matchAll(/IF EXIST "([^"%]*(?:%\w+%[^"%]*)*)" SET "node=\1"/gi)].map((m) => expand(m[1]!)).find((p) => existsSync(p))
  const prog = existsSync(join(dir, 'node.exe')) ? join(dir, 'node.exe') : (ifThere ?? findOnPath(named.replace(/\.exe$/i, '')))
  return prog ? { file: prog, args: [file] } : undefined
}

// How to spawn `bin args`. Node won't spawn a .cmd or .bat directly on Windows
// (npm installs codex, opencode and pi that way). An npm shim runs its target
// directly. Any other script goes through cmd.exe, with each argument escaped
// for it (the script parses them a second time, hence the double escaping);
// cmd.exe ends a command at a line break, which would drop every argument after
// it (an engine's isolation flags), so a multi-line argument is refused there.
export function spawnable(bin: string, args: string[]): { file: string; args: string[]; verbatim: boolean } {
  if (!isWin || !/\.(cmd|bat)$/i.test(bin)) return { file: bin, args, verbatim: false }
  const direct = shimTarget(bin)
  if (direct) return { file: direct.file, args: [...direct.args, ...args], verbatim: false }
  if (args.some((a) => /[\r\n]/.test(a))) throw new Error(`${bin} is a script that cmd.exe would run, and cmd.exe can't take an argument with line breaks`)
  const line = [bin.replace(META, '^$1'), ...args.map((a) => cmdArg(a, true))].join(' ')
  return { file: process.env['ComSpec'] || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true }
}

// Stops a process and its children. POSIX: the process group (spawned detached).
// Windows has no groups and no signals: taskkill takes the whole tree.
export function killTree(pid: number, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (isWin) {
    void killWindowsTree(pid)
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    /* already gone */
  }
}

// Git Bash emulates fork: a job sent to the background (`server &`) gets a Windows
// parent that is gone at once, so taskkill /t never finds it, and it would keep
// the output pipe open forever. Git's own ps still knows it by the shell's process
// group, with its Windows pid: those go too.
async function killWindowsTree(pid: number): Promise<void> {
  const pids = new Set([pid])
  const root = gitRoot()
  if (root) {
    const out = await new Promise<string>((resolve) => execFile(join(root, 'usr', 'bin', 'ps.exe'), [], { windowsHide: true, timeout: 5000 }, (_e, so) => resolve(String(so ?? ''))))
    // PID PPID PGID WINPID …, sometimes after a status letter.
    const rows = out.split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/).filter((c, i) => i > 0 || /^\d+$/.test(c)).map(Number))
    const group = rows.find((r) => r[3] === pid)?.[2]
    if (group) for (const r of rows) if (r[2] === group && r[3]) pids.add(r[3])
  }
  await new Promise<void>((resolve) => {
    const k = spawn('taskkill', [...[...pids].flatMap((p) => ['/pid', String(p)]), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
    k.on('error', () => resolve())
    k.on('exit', () => resolve())
  })
}

// Git for Windows, whose bash agents' commands run in (the same one Claude Code
// uses there). WSL's bash in System32 is a different machine, with other paths.
let gitDir: string | null | undefined
export function gitRoot(): string | undefined {
  if (gitDir !== undefined) return gitDir ?? undefined
  const launcher = [
    process.env['CLAUDE_CODE_GIT_BASH_PATH'],
    ...pathDirs().flatMap((d) => (/\\git\\(cmd|bin|mingw64\\bin|ucrt64\\bin|usr\\bin)$/i.test(d) ? [join(dirname(d), 'bin', 'bash.exe'), join(dirname(dirname(d)), 'bin', 'bash.exe')] : [])),
    join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
    join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'),
    join(process.env['LOCALAPPDATA'] || '', 'Programs', 'Git', 'bin', 'bash.exe')
  ].find((c): c is string => !!c && existsSync(c))
  // <root>\bin\bash.exe is a launcher; the shell itself is <root>\usr\bin\bash.exe.
  const root = launcher ? dirname(dirname(launcher)) : undefined
  gitDir = root && existsSync(join(root, 'usr', 'bin', 'bash.exe')) ? root : null
  return gitDir ?? undefined
}

// The environment with dirs put first on PATH, whatever its spelling (Windows: Path).
function withPath(env: NodeJS.ProcessEnv, dirs: string[]): NodeJS.ProcessEnv {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  return { ...env, [key]: [...dirs, env[key]].filter(Boolean).join(delimiter) }
}

// How to run one command line in the user's shell: bash on a Mac or Linux; on
// Windows, Git's bash, or cmd.exe when Git isn't installed. Git's bash runs without
// its launcher, so a stop knows the shell's own pid; the env is what the launcher
// would set (the MSYS system and its tools first on PATH).
// NixOS doesn't put bash at /bin/bash; it's on the PATH. Resolve it through the app's
// PATH so the child env can be a hand-built one and still find the shell.
const bashPath = (): string => (existsSync('/bin/bash') ? '/bin/bash' : (findOnPath('bash') ?? 'bash'))

export function shellCommand(command: string, env: NodeJS.ProcessEnv = process.env): { file: string; args: string[]; verbatim: boolean; kind: 'bash' | 'cmd'; env: NodeJS.ProcessEnv } {
  if (!isWin) return { file: bashPath(), args: ['-c', command], verbatim: false, kind: 'bash', env }
  const root = gitRoot()
  if (root) {
    const system = existsSync(join(root, 'ucrt64', 'bin')) ? 'ucrt64' : 'mingw64'
    const shellEnv = withPath({ ...env, MSYSTEM: env['MSYSTEM'] || system.toUpperCase() }, [join(root, system, 'bin'), join(root, 'usr', 'bin')])
    return { file: join(root, 'usr', 'bin', 'bash.exe'), args: ['-c', command], verbatim: false, kind: 'bash', env: shellEnv }
  }
  return { file: process.env['ComSpec'] || 'cmd.exe', args: ['/d', '/s', '/c', `"${command}"`], verbatim: true, kind: 'cmd', env }
}

// A new console window on Windows that runs a .cmd script and stays open (its output and
// errors stay the person's). cmd reads a script in the console's code page, not UTF-8, so a
// user folder like C:\Users\Glaúcia broke paths written into it: the script stays ASCII and
// the paths go in environment variables, which Windows hands over intact.
export function openWindowsConsole(script: string, lines: string[], env: Record<string, string> = {}): void {
  writeFileSync(script, `@echo off\r\n${lines.join('\r\n')}\r\n`)
  spawn(process.env['ComSpec'] || 'cmd.exe', ['/d', '/c', 'start', '"Tucano"', 'cmd.exe', '/k', `"${script}"`], {
    detached: true,
    stdio: 'ignore',
    windowsVerbatimArguments: true,
    env: { ...process.env, ...env }
  })
    .on('error', () => {})
    .unref()
}

// Which machine this is, as a hash of the id its system gives it: the same after a restart or an update, another on
// another computer. undefined when the system doesn't say.
export function machineMark(os: Os = osOf(), run: (file: string, args: string[]) => string = runNow, text: (p: string) => string | undefined = readText): string | undefined {
  const id =
    os === 'mac'
      ? /"IOPlatformUUID" = "([^"]+)"/.exec(run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']))?.[1]
      : os === 'windows'
        ? /MachineGuid\s+REG_SZ\s+(\S+)/.exec(run(join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'reg.exe'), ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']))?.[1]
        : (text('/etc/machine-id') || text('/var/lib/dbus/machine-id'))?.trim()
  return id ? createHash('sha256').update(`tucano-node:${id}`).digest('base64url') : undefined
}
function runNow(file: string, args: string[]): string {
  try {
    return execFileSync(file, args, { encoding: 'utf8', timeout: 2_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}
