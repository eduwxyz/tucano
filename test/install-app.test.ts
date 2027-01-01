// `npm run install-app`: the new app takes the old one's place whole, and an app that doesn't close stays as it was.
// The script runs with /Applications in a temporary folder and stand-ins for what only macOS has.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let dir: string
let apps: string
let built: string

const put = (file: string, text: string): void => {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
}
const command = (name: string, body: string): void => {
  put(join(dir, 'bin', name), `#!/bin/sh\n${body}\n`)
  chmodSync(join(dir, 'bin', name), 0o755)
}
const install = (): { status: number; err: string } => {
  const script = join(dir, 'install-app.sh')
  writeFileSync(script, readFileSync(join(__dirname, '..', 'scripts', 'install-app.sh'), 'utf8').replaceAll('/Applications/', `${apps}/`))
  try {
    execFileSync('sh', [script], { env: { ...process.env, HOME: dir, PATH: `${join(dir, 'bin')}:${process.env['PATH']}` }, stdio: 'pipe' })
    return { status: 0, err: '' }
  } catch (e) {
    const { status, stderr } = e as { status: number; stderr: Buffer }
    return { status, err: String(stderr) }
  }
}
const read = (...path: string[]): string => readFileSync(join(apps, 'Tucano.app', ...path), 'utf8')

describe.skipIf(process.platform === 'win32')('installing the built app', () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'install-app-'))
    apps = join(dir, 'Applications')
    built = join(dir, 'Library/Caches/tucano/dist/mac-arm64/Tucano.app')
    mkdirSync(apps)
    put(join(built, 'Contents/version'), 'new')
    put(join(built, 'Contents/Resources/new-chunk.js'), 'new')
    // As ditto does: into a folder that is there already, it adds and replaces, and takes nothing away.
    command('ditto', 'mkdir -p "$2" && cp -R "$1/." "$2/"')
    command('osascript', 'exit 0')
    command('sleep', 'exit 0')
    command('pgrep', 'exit 1')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('puts it there the first time', () => {
    expect(install()).toEqual({ status: 0, err: '' })
    expect(read('Contents/version')).toBe('new')
    expect(readdirSync(apps)).toEqual(['Tucano.app'])
  })

  it('leaves nothing of the version it replaces', () => {
    put(join(apps, 'Tucano.app/Contents/version'), 'old')
    put(join(apps, 'Tucano.app/Contents/Resources/old-chunk.js'), 'old')
    expect(install().status).toBe(0)
    expect(read('Contents/version')).toBe('new')
    expect(readdirSync(join(apps, 'Tucano.app/Contents/Resources'))).toEqual(['new-chunk.js'])
    expect(readdirSync(apps)).toEqual(['Tucano.app'])
  })

  it('shows a search of the Mac no other name for the app', () => {
    put(join(apps, 'Tucano.app/Contents/version'), 'old')
    // What can be seen in Applications at each step: `ls` leaves out hidden names, and so does a search.
    const look = `ls "${apps}" >> "${dir}/names"`
    command('ditto', `mkdir -p "$2" && cp -R "$1/." "$2/"; ${look}`)
    command('mv', `/bin/mv "$@"; ${look}`)
    expect(install().status).toBe(0)
    const names = readFileSync(join(dir, 'names'), 'utf8').split('\n').filter(Boolean)
    expect([...new Set(names)]).toEqual(['Tucano.app'])
  })

  it('replaces the app only once it has closed', () => {
    put(join(apps, 'Tucano.app/Contents/version'), 'old')
    // Open until asked to quit, and with the old version in place all that time.
    command('pgrep', `cat "${apps}/Tucano.app/Contents/version" >> "${dir}/seen"; test ! -e "${dir}/quit"`)
    command('osascript', `touch "${dir}/quit"`)
    expect(install().status).toBe(0)
    expect(readFileSync(join(dir, 'seen'), 'utf8')).toMatch(/^(old)+$/)
    expect(read('Contents/version')).toBe('new')
  })

  it('leaves an app that does not close as it was, with no copy beside it', () => {
    put(join(apps, 'Tucano.app/Contents/version'), 'old')
    command('pgrep', 'exit 0')
    const { status, err } = install()
    expect(status).toBe(1)
    expect(err).toContain('did not close')
    expect(read('Contents/version')).toBe('old')
    expect(readdirSync(apps)).toEqual(['Tucano.app'])
  })

  it('leaves the installed app as it was when the copy fails', () => {
    put(join(apps, 'Tucano.app/Contents/version'), 'old')
    command('ditto', 'mkdir -p "$2/Contents" && echo half > "$2/Contents/version"; exit 1')
    expect(install().status).toBe(1)
    expect(read('Contents/version')).toBe('old')
    expect(readdirSync(apps)).toEqual(['Tucano.app'])
  })

  it('puts the installed app back when the new one cannot take its place', () => {
    put(join(apps, 'Tucano.app/Contents/version'), 'old')
    command('mv', 'case "$1" in *.installing.app) exit 1 ;; *) exec /bin/mv "$@" ;; esac')
    expect(install().status).toBe(1)
    expect(read('Contents/version')).toBe('old')
    expect(readdirSync(apps)).toEqual(['Tucano.app'])
  })

  it('still removes the old agent-desk', () => {
    put(join(apps, 'agent-desk.app/Contents/version'), 'older')
    expect(install().status).toBe(0)
    expect(existsSync(join(apps, 'agent-desk.app'))).toBe(false)
  })
})
