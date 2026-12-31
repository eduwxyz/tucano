import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dockerProblem, ownedBack } from '../src/core/computer'
import { autostartEntry, autostartFile, chromeCandidates, chromeKeyringFlags, electronPasswordStore, executableNames, fallbackPath, findChrome, findOnPath, gitRoot, loginShell, npmPrefix, onPath, openWindowsConsole, osOf, shellCommand, spawnable, systemName, terminalCommand, userAgentPlatform, withInstallDirs } from '../src/core/platform'
import { shortcut } from '../src/shared/types'

const win = process.platform === 'win32'

describe('the system the app runs on', () => {
  it('names each platform', () => {
    expect(osOf('darwin')).toBe('mac')
    expect(osOf('linux')).toBe('linux')
    expect(osOf('win32')).toBe('windows')
    expect(systemName('mac')).toBe('macOS')
    expect(systemName('linux')).toBe('Linux')
    expect(systemName('windows')).toBe('Windows')
  })

  it('takes the login shell from the environment, else a default per system', () => {
    expect(loginShell('linux', { SHELL: '/usr/bin/fish' })).toBe('/usr/bin/fish')
    expect(['/bin/zsh', '/bin/bash']).toContain(loginShell('mac', {}).replace(/.*\/(zsh|bash)$/, '/bin/$1'))
  })

  it('falls back to where programs usually live', () => {
    expect(fallbackPath('mac')).toMatch(/^\/opt\/homebrew\/bin:/)
    expect(fallbackPath('linux', '/home/edu')).toBe(`${join('/home/edu', '.local', 'bin')}:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`)
  })

  it('shows shortcuts with ⌘ on a Mac and Ctrl elsewhere', () => {
    expect(shortcut('mac', 'N')).toBe('⌘N')
    expect(shortcut('linux', 'N')).toBe('Ctrl+N')
  })
})

describe('a terminal for the person', () => {
  const cmd = "'/usr/bin/claude' auth login"

  it("opens the Mac's Terminal with the command", () => {
    const t = terminalCommand(cmd, 'mac', () => false)!
    expect(t.bin).toBe('osascript')
    expect(t.args.at(-1)).toBe(`tell application "Terminal" to do script ${JSON.stringify(cmd)}`)
  })

  it("opens the desktop's own terminal on Linux, and keeps it on the shell after", () => {
    expect(terminalCommand(cmd, 'linux', (b) => b === 'gnome-terminal')).toEqual({ bin: 'gnome-terminal', args: ['--', 'sh', '-c', `${cmd}; exec "\${SHELL:-/bin/sh}"`] })
    expect(terminalCommand(cmd, 'linux', (b) => b === 'konsole')?.args.slice(0, 3)).toEqual(['-e', 'sh', '-c'])
    expect(terminalCommand(cmd, 'linux', (b) => b === 'xfce4-terminal')?.args[0]).toBe('-x')
    // GNOME's comes before the Debian alternative when both are there.
    expect(terminalCommand(cmd, 'linux', (b) => b === 'gnome-terminal' || b === 'x-terminal-emulator')?.bin).toBe('gnome-terminal')
  })

  it('opens Ghostty with the login command and keeps the shell open', () => {
    const command = "'/opt/CLI tools/claude' auth login"
    expect(terminalCommand(command, 'linux', (b) => b === 'ghostty')).toEqual({
      bin: 'ghostty',
      args: ['-e', 'sh', '-c', `${command}; exec "\${SHELL:-/bin/sh}"`]
    })
  })

  it.each([
    ['kitty', []],
    ['alacritty', ['-e']]
  ] as const)('opens %s with the login command and keeps the shell open', (bin, prefix) => {
    const command = "'/opt/CLI tools/claude' auth login"
    expect(terminalCommand(command, 'linux', (b) => b === bin)).toEqual({
      bin,
      args: [...prefix, 'sh', '-c', `${command}; exec "\${SHELL:-/bin/sh}"`]
    })
  })

  it.each(['ghostty', 'kitty', 'alacritty'])('prefers the desktop terminal when %s is also installed', (bin) => {
    expect(terminalCommand(cmd, 'linux', (b) => b === 'gnome-terminal' || b === bin)?.bin).toBe('gnome-terminal')
  })

  it('says when there is no terminal to open', () => {
    expect(terminalCommand(cmd, 'linux', () => false)).toBeUndefined()
    // Windows opens its console from a script of its own (loginEngine).
    expect(terminalCommand(cmd, 'windows', () => true)).toBeUndefined()
  })

  // Windows has no execute bit: any file counts as runnable there.
  it.skipIf(win)('finds a program on the PATH only when it can run', () => {
    const dir = mkdtempSync(join(tmpdir(), 'path-'))
    writeFileSync(join(dir, 'runs'), '#!/bin/sh\n')
    chmodSync(join(dir, 'runs'), 0o755)
    writeFileSync(join(dir, 'text'), 'not a program')
    expect(onPath('runs', { PATH: dir })).toBe(true)
    expect(onPath('text', { PATH: dir })).toBe(false)
    expect(onPath('missing', { PATH: dir })).toBe(false)
  })
})

describe("the agents' Chrome", () => {
  it('looks where Chrome lives on each system, Google Chrome first', () => {
    expect(chromeCandidates('mac')).toEqual(['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'])
    expect(chromeCandidates('linux')[0]).toBe('/usr/bin/google-chrome-stable')
    expect(chromeCandidates('linux')).toContain('/usr/bin/chromium')
    expect(findChrome('linux', (p) => p === '/usr/bin/chromium')).toBe('/usr/bin/chromium')
    expect(findChrome('linux', () => false)).toBeUndefined()
    // Installed per machine or per user.
    expect(chromeCandidates('windows', { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\edu\\AppData\\Local' })).toEqual([
      join('C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join('C:\\Users\\edu\\AppData\\Local', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ])
  })

  it("tells sites the real system, so it matches the browser's own user agent", () => {
    expect(userAgentPlatform('mac', 'arm64')).toEqual({ platform: 'macOS', platformVersion: '15.0.0', architecture: 'arm' })
    expect(userAgentPlatform('linux', 'x64')).toEqual({ platform: 'Linux', platformVersion: '', architecture: 'x86' })
    expect(userAgentPlatform('windows', 'x64')).toEqual({ platform: 'Windows', platformVersion: '10.0.0', architecture: 'x86' })
  })
})

describe('opening at login on Linux', () => {
  it('is a desktop entry in the autostart folder', () => {
    expect(autostartFile('/home/edu', {})).toBe(join('/home/edu', '.config', 'autostart', 'tucano.desktop'))
    expect(autostartFile('/home/edu', { XDG_CONFIG_HOME: '/cfg' })).toBe(join('/cfg', 'autostart', 'tucano.desktop'))
    const entry = autostartEntry('/opt/Tucano/tucano')
    expect(entry).toContain('[Desktop Entry]\nType=Application\nName=Tucano\nExec=/opt/Tucano/tucano\n')
  })

  it('quotes a path with spaces', () => {
    expect(autostartEntry('/home/edu/Apps/Tucano 0.2.AppImage')).toContain('Exec="/home/edu/Apps/Tucano 0.2.AppImage"')
  })
})

describe('Docker on Linux', () => {
  it('gives back to the person what root wrote in the shared folders, keeping the exit code', () => {
    const s = ownedBack("'timeout' '-k' '5' '120' 'bash' '-lc' 'npm i'", ['/work', '/projetos/loja'], 1000, 1000)
    expect(s).toBe("'timeout' '-k' '5' '120' 'bash' '-lc' 'npm i'; s=$?; find '/work' '/projetos/loja' -xdev -uid 0 -exec chown -h 1000:1000 {} + 2>/dev/null; exit $s")
  })

  it('says what is wrong with Docker itself', () => {
    expect(dockerProblem('permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock')).toContain('usermod -aG docker')
    expect(dockerProblem('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?')).toMatch(/Docker/)
    expect(dockerProblem('Error: No such container: tucano-x')).toBeUndefined()
  })
})

describe('spawning a CLI', () => {
  it('runs an executable as it is', () => {
    expect(spawnable('/usr/local/bin/claude', ['-p', 'a b'])).toEqual({ file: '/usr/local/bin/claude', args: ['-p', 'a b'], verbatim: false })
  })

  it.runIf(win)('looks for the Windows names of a command, never the bare shell script', () => {
    expect(executableNames('codex')).toContain('codex.cmd')
    expect(executableNames('codex')).toContain('codex.exe')
    expect(executableNames('codex')).not.toContain('codex')
    const before = process.env['PATHEXT']
    process.env['PATHEXT'] = '.COM;.EXE;.BAT;.CMD;.VBS;.JS;.PY'
    expect(executableNames('codex')).toEqual(['codex.com', 'codex.exe', 'codex.bat', 'codex.cmd'])
    process.env['PATHEXT'] = before
  })

  // A .cmd that isn't an npm shim still goes through cmd.exe: each argument has to reach the
  // program intact, including Codex's -c TOML values with quotes, & and %.
  it.runIf(win)('passes arguments through any other .cmd script unchanged', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano shim '))
    const echo = join(dir, 'echo-args.js')
    writeFileSync(echo, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    const shim = join(dir, 'fake cli.cmd')
    writeFileSync(shim, `@"${process.execPath}" "${echo}" %*\r\n`)
    const args = ['exec', '--json', '-c', 'mcp_servers.tucano.url="http://127.0.0.1:5000/mcp/a?b=1&c=2"', 'two words', '100%', '%PATH%', 'a^b', '(x)|<y>', 'back\\slash\\', 'say "hi"', '']
    const s = spawnable(shim, args)
    expect(s.verbatim).toBe(true)
    const out = spawnSync(s.file, s.args, { windowsVerbatimArguments: true, encoding: 'utf8' }).stdout
    expect(JSON.parse(out)).toEqual(args)
  })

  // Claude and Pi get the system prompt as an argument, many lines long, before
  // the flags that keep them isolated: cmd.exe ends a command at a line break,
  // so an npm shim runs its script directly, as npm writes it.
  const npmShim = (target: string): string =>
    [
      '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0', '',
      'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"', '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '',
      `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${target}" %*`, ''
    ].join('\r\n')
  const lines = ['--system-prompt', 'line one\nline two\r\n& echo pwned %PATH%', '--no-builtin-tools', '--offline']

  it.runIf(win)('runs an npm shim directly, so a multi-line argument and every flag after it arrive', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano shim '))
    mkdirSync(join(dir, 'node_modules', 'fake-cli'), { recursive: true })
    writeFileSync(join(dir, 'node_modules', 'fake-cli', 'cli.js'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    writeFileSync(join(dir, 'fake.cmd'), npmShim('node_modules\\fake-cli\\cli.js'))
    const s = spawnable(join(dir, 'fake.cmd'), lines)
    expect(s.verbatim).toBe(false)
    expect(s.args[0]).toBe(join(dir, 'node_modules', 'fake-cli', 'cli.js'))
    const out = spawnSync(s.file, s.args, { encoding: 'utf8', timeout: 10_000 }).stdout
    expect(JSON.parse(out)).toEqual(lines)
  })

  // Pi's official Windows installer writes `"%node%" "%~dp0pi-launcher.js" %*`:
  // %~dp0 is not followed by a backslash, unlike npm's "%dp0%\...".
  const piShim = [
    '@ECHO off', 'SETLOCAL', 'SET "node=node"', '"%node%" "%~dp0pi-launcher.js" %*', ''
  ].join('\r\n')

  it.runIf(win)('runs the Pi installer shim directly, so a multi-line system prompt is not refused', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano shim '))
    writeFileSync(join(dir, 'pi-launcher.js'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    writeFileSync(join(dir, 'pi.cmd'), piShim)
    const s = spawnable(join(dir, 'pi.cmd'), lines)
    expect(s.verbatim).toBe(false)
    expect(s.args[0]).toBe(join(dir, 'pi-launcher.js'))
    const out = spawnSync(s.file, s.args, { encoding: 'utf8', timeout: 10_000 }).stdout
    expect(JSON.parse(out)).toEqual(lines)
  })

  // When Node was too old or missing, Pi's installer puts its own under %LOCALAPPDATA%\pi-node and the shim
  // prefers it while it's there: running the one on PATH would be the wrong Node, or none.
  const piStandaloneShim = [
    '@ECHO off', 'SETLOCAL', 'SET "node=node"', 'IF EXIST "%LOCALAPPDATA%\\pi-node\\current\\node.exe" SET "node=%LOCALAPPDATA%\\pi-node\\current\\node.exe"', '"%node%" "%~dp0pi-launcher.js" %*', ''
  ].join('\r\n')

  it.runIf(win)("runs the Pi installer shim with the installer's own Node while it's there, else the one on PATH", () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano shim '))
    const localAppData = mkdtempSync(join(tmpdir(), 'tucano appdata '))
    writeFileSync(join(dir, 'pi-launcher.js'), '')
    writeFileSync(join(dir, 'pi.cmd'), piStandaloneShim)
    const before = process.env['LOCALAPPDATA']
    process.env['LOCALAPPDATA'] = localAppData
    try {
      const standalone = join(localAppData, 'pi-node', 'current', 'node.exe')
      mkdirSync(dirname(standalone), { recursive: true })
      writeFileSync(standalone, '')
      expect(spawnable(join(dir, 'pi.cmd'), lines)).toMatchObject({ file: standalone, args: [join(dir, 'pi-launcher.js'), ...lines], verbatim: false })
      rmSync(standalone)
      expect(spawnable(join(dir, 'pi.cmd'), lines).file).toBe(findOnPath('node'))
    } finally {
      if (before === undefined) delete process.env['LOCALAPPDATA']
      else process.env['LOCALAPPDATA'] = before
    }
  })

  it.runIf(win)("runs a package's own .exe straight from its shim", () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano shim '))
    mkdirSync(join(dir, 'node_modules', 'fake-cli', 'bin'), { recursive: true })
    writeFileSync(join(dir, 'node_modules', 'fake-cli', 'bin', 'fake.exe'), '')
    writeFileSync(join(dir, 'fake.cmd'), `@ECHO off\r\n"%~dp0\\node_modules\\fake-cli\\bin\\fake.exe"   %*\r\n`)
    expect(spawnable(join(dir, 'fake.cmd'), ['-p'])).toEqual({ file: join(dir, 'node_modules', 'fake-cli', 'bin', 'fake.exe'), args: ['-p'], verbatim: false })
  })

  it.runIf(win)('refuses a multi-line argument for any other script, instead of losing the flags after it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano shim '))
    writeFileSync(join(dir, 'own.cmd'), `@"${process.execPath}" -e "" %*\r\n`)
    expect(() => spawnable(join(dir, 'own.cmd'), lines)).toThrow(/line breaks/)
  })
})

describe('the shell for an agent on this computer', () => {
  it.skipIf(win)('is bash on a Mac or Linux', () => {
    const bash = existsSync('/bin/bash') ? '/bin/bash' : (findOnPath('bash') ?? 'bash')
    expect(shellCommand('ls')).toMatchObject({ file: bash, args: ['-c', 'ls'], kind: 'bash' })
  })

  it.runIf(win && !!gitRoot())("is Git's own bash on Windows, set up as its launcher would", () => {
    const sh = shellCommand('echo "$MSYSTEM"', { PATH: 'C:\\Windows', SystemRoot: process.env['SystemRoot'] })
    expect(sh.file.toLowerCase()).toMatch(/\\usr\\bin\\bash\.exe$/)
    expect(sh.env['PATH']!.split(';').slice(-1)[0]).toBe('C:\\Windows')
    expect(execFileSync(sh.file, sh.args, { env: sh.env, encoding: 'utf8' }).trim()).toMatch(/^(UCRT64|MINGW64)$/)
  })
})

describe('folders the CLIs install into', () => {
  const home = join('/h', 'eduar')
  const local = join(home, '.local', 'bin')
  const npm = join('/h', 'eduar', 'AppData', 'Roaming', 'npm')
  const env = { APPDATA: join('/h', 'eduar', 'AppData', 'Roaming') }

  it('adds ~/.local/bin when the installer left it off the PATH (Claude Code on Windows)', () => {
    expect(withInstallDirs(['/a', '/b'].join(delimiter), 'windows', home, env, (p) => p === local)).toBe(['/a', '/b', local].join(delimiter))
  })

  it('adds the npm global folder on Windows, and only folders that exist', () => {
    expect(withInstallDirs('/a', 'windows', home, env, (p) => p === npm)).toBe(['/a', npm].join(delimiter))
    expect(withInstallDirs('/a', 'windows', home, env, () => false)).toBe('/a')
  })

  it("adds Cursor's install folder on Windows (%LOCALAPPDATA%\\cursor-agent)", () => {
    const cursor = join('/h', 'eduar', 'AppData', 'Local', 'cursor-agent')
    const withLocal = { ...env, LOCALAPPDATA: join('/h', 'eduar', 'AppData', 'Local') }
    expect(withInstallDirs('/a', 'windows', home, withLocal, (p) => p === cursor)).toBe(['/a', cursor].join(delimiter))
    expect(withInstallDirs('/a', 'mac', home, withLocal, (p) => p === cursor)).toBe('/a')
  })

  it("adds Antigravity's install folder on Windows (~/.gemini/bin)", () => {
    const agy = join(home, '.gemini', 'bin')
    expect(withInstallDirs('/a', 'windows', home, env, (p) => p === agy)).toBe(['/a', agy].join(delimiter))
  })

  it('adds the npm global folder under a user-level prefix on macOS and Linux', () => {
    const npmGlobal = join(home, '.npm-global', 'bin')
    expect(withInstallDirs('/a', 'mac', home, env, (p) => p === npmGlobal)).toBe(['/a', npmGlobal].join(delimiter))
    expect(withInstallDirs('/a', 'linux', home, env, (p) => p === npmGlobal)).toBe(['/a', npmGlobal].join(delimiter))
    expect(withInstallDirs('/a', 'windows', home, env, (p) => p === npmGlobal)).toBe('/a')
  })

  it('adds a custom NPM_CONFIG_PREFIX bin folder without repeating defaults', () => {
    const customPrefix = join(home, '.npm-custom')
    const customBin = join(customPrefix, 'bin')
    const withPrefix = { ...env, NPM_CONFIG_PREFIX: customPrefix }
    expect(withInstallDirs('/a', 'mac', home, withPrefix, (p) => p === customBin)).toBe(['/a', customBin].join(delimiter))
    expect(withInstallDirs('/a', 'linux', home, withPrefix, (p) => p === customBin)).toBe(['/a', customBin].join(delimiter))
    expect(withInstallDirs('/a', 'windows', home, withPrefix, (p) => p === customPrefix)).toBe(['/a', customPrefix].join(delimiter))
    const npmGlobal = join(home, '.npm-global', 'bin')
    expect(withInstallDirs('/a', 'mac', home, { ...env, NPM_CONFIG_PREFIX: join(home, '.npm-global') }, (p) => p === npmGlobal)).toBe(['/a', npmGlobal].join(delimiter))
  })

  it("adds the bin folder of the prefix set in ~/.npmrc, whatever its name", () => {
    const rc = (text: string) => (p: string) => (p === join(home, '.npmrc') ? text : undefined)
    const packages = join(home, '.npm-packages')
    const bin = join(packages, 'bin')
    expect(withInstallDirs('/a', 'mac', home, env, (p) => p === bin, rc('registry=https://r\nprefix=~/.npm-packages\n'))).toBe(['/a', bin].join(delimiter))
    expect(withInstallDirs('/a', 'linux', home, env, (p) => p === bin, rc('prefix = "${HOME}/.npm-packages"'))).toBe(['/a', bin].join(delimiter))
    expect(withInstallDirs('/a', 'windows', home, env, (p) => p === packages, rc(`prefix=${packages}`))).toBe(['/a', packages].join(delimiter))
    // NPM_CONFIG_PREFIX wins over ~/.npmrc, as it does for npm.
    const custom = join(home, '.npm-custom')
    expect(withInstallDirs('/a', 'mac', home, { ...env, NPM_CONFIG_PREFIX: custom }, (p) => p === bin || p === join(custom, 'bin'), rc('prefix=~/.npm-packages'))).toBe(['/a', join(custom, 'bin')].join(delimiter))
  })

  it("reads npm's prefix the way npm does", () => {
    const rc = (text: string) => (p: string) => (p === join(home, '.npmrc') ? text : undefined)
    expect(npmPrefix(home, {}, rc('prefix=~/a\nprefix=~/b'))).toBe(join(home, 'b'))
    expect(npmPrefix(home, {}, rc('; prefix=~/a\n# prefix=~/b'))).toBeUndefined()
    expect(npmPrefix(home, {}, rc('prefix=relative/dir'))).toBeUndefined()
    expect(npmPrefix(home, {}, () => undefined)).toBeUndefined()
    expect(npmPrefix(home, { npm_config_prefix: join(home, 'x') }, rc('prefix=~/b'))).toBe(join(home, 'x'))
  })

  it("doesn't repeat a folder already there, whatever its case or trailing slash on Windows", () => {
    expect(withInstallDirs([local.toUpperCase() + '/'].join(delimiter), 'windows', home, env, (p) => p === local)).toBe(local.toUpperCase() + '/')
    expect(withInstallDirs(local, 'mac', home, env, () => true)).toBe([local, join(home, '.grok', 'bin'), join(home, '.npm-global', 'bin')].join(delimiter))
  })
})

// A sign-in console on Windows, from a user folder with accents (C:\Users\Glaúcia): cmd reads
// the script in its own code page, so the paths go in the environment, not in the script.
it.skipIf(process.platform !== 'win32')('opens a sign-in console that works from a folder with accents', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'tucano-')), 'Glaúcia Ação')
  mkdirSync(dir, { recursive: true })
  const marker = join(dir, 'ran.txt')
  openWindowsConsole(join(dir, 'login.cmd'), ['echo %TUCANO_HOME%> "%TUCANO_MARK%"', 'exit'], { TUCANO_HOME: dir, TUCANO_MARK: marker })
  for (let i = 0; i < 40 && !existsSync(marker); i++) await new Promise((r) => setTimeout(r, 250))
  expect(existsSync(marker)).toBe(true)
  // The console wrote the folder in its code page; the folder itself was found, accents and all.
  expect(readFileSync(marker, 'latin1').trim().length).toBeGreaterThan(0)
}, 20_000)

describe("Chrome's keyring on a server", () => {
  it('uses its own cookie store on a Linux server, where nobody can unlock the desktop keyring', () => {
    expect(chromeKeyringFlags('linux', { TUCANO_SERVER: '1' })).toEqual(['--password-store=basic'])
  })

  it('leaves a desktop alone: its cookies are in the keyring already', () => {
    expect(chromeKeyringFlags('linux', {})).toEqual([])
    expect(chromeKeyringFlags('linux', { TUCANO_SERVER: '0' })).toEqual([])
  })

  it('is a Linux matter only', () => {
    expect(chromeKeyringFlags('mac', { TUCANO_SERVER: '1' })).toEqual([])
    expect(chromeKeyringFlags('windows', { TUCANO_SERVER: '1' })).toEqual([])
  })
})

describe('the keyring the app asks Electron to use', () => {
  it('names the Secret Service on a desktop Electron would leave with no keyring', () => {
    for (const desktop of ['Hyprland', 'niri', 'sway', 'MATE', 'LXQt']) {
      expect(electronPasswordStore('linux', { XDG_CURRENT_DESKTOP: desktop })).toBe('gnome-libsecret')
    }
    expect(electronPasswordStore('linux', {})).toBe('gnome-libsecret')
  })

  it('leaves KDE on KWallet, where its saved secrets are', () => {
    expect(electronPasswordStore('linux', { XDG_CURRENT_DESKTOP: 'KDE' })).toBeUndefined()
    expect(electronPasswordStore('linux', { XDG_CURRENT_DESKTOP: 'plasma:KDE' })).toBeUndefined()
    expect(electronPasswordStore('linux', { DESKTOP_SESSION: 'plasma', KDE_FULL_SESSION: 'true' })).toBeUndefined()
    expect(electronPasswordStore('linux', { DESKTOP_SESSION: 'kde' })).toBeUndefined()
  })

  it('is a Linux matter only', () => {
    expect(electronPasswordStore('mac', { XDG_CURRENT_DESKTOP: 'Hyprland' })).toBeUndefined()
    expect(electronPasswordStore('windows', {})).toBeUndefined()
  })
})
