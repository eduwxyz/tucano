// Tuco on the launcher's icon on Linux: a copy of the installed launcher, and nothing of the person's touched.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchersOf, setLauncherIcon } from '../src/main/launcher-icon'

const ENTRY = '[Desktop Entry]\nName=Tucano\nExec=/opt/Tucano/tucano %U\nIcon=tucano\nStartupWMClass=Tucano\nMimeType=x-scheme-handler/tucano;\n'
let dir: string
let kept: string
const env = (): NodeJS.ProcessEnv => ({ XDG_DATA_DIRS: `${join(dir, 'none')}:${join(dir, 'usr')}` })
const installed = (): string => join(dir, 'usr/applications/tucano.desktop')
const own = (): string => join(dir, '.local/share/applications/tucano.desktop')
const set = (on: boolean): void => {
  const picture = join(dir, 'picture.png')
  writeFileSync(picture, on ? 'tuco' : 'toucan')
  setLauncherIcon(launchersOf('tucano', dir, env()), picture, kept, '/opt/Tucano/tucano', on)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'launcher-icon-'))
  kept = join(dir, 'launcher-icon.png')
  mkdirSync(join(dir, 'usr/applications'), { recursive: true })
  writeFileSync(installed(), ENTRY)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe.skipIf(process.platform === 'win32')('the launcher’s icon', () => {
  it('is Tuco while he is on, on a launcher that is otherwise the installed one', () => {
    set(true)
    expect(readFileSync(own(), 'utf8')).toBe(ENTRY.replace('Icon=tucano', `Icon=${kept}\nTryExec=/opt/Tucano/tucano`))
    expect(readFileSync(kept, 'utf8')).toBe('tuco')
    expect(readFileSync(installed(), 'utf8')).toBe(ENTRY)
  })

  it('goes back to the installed launcher when he is turned off, and leaves the toucan for a desktop that remembers the copy', () => {
    set(true)
    set(false)
    expect(existsSync(own())).toBe(false)
    expect(readFileSync(kept, 'utf8')).toBe('toucan')
  })

  it('writes nothing for whoever never turned him on', () => {
    set(false)
    expect(existsSync(own())).toBe(false)
    expect(existsSync(kept)).toBe(false)
  })

  it('follows the installed launcher when an update changes it', () => {
    set(true)
    writeFileSync(installed(), ENTRY.replace('%U', '--new %U'))
    set(true)
    expect(readFileSync(own(), 'utf8')).toContain('Exec=/opt/Tucano/tucano --new %U')
  })

  it('leaves a launcher the person made for the app', () => {
    mkdirSync(join(dir, '.local/share/applications'), { recursive: true })
    writeFileSync(own(), 'mine')
    set(true)
    set(false)
    expect(readFileSync(own(), 'utf8')).toBe('mine')
  })

  it('has nothing to copy where no launcher is installed, as with an AppImage', () => {
    rmSync(installed())
    set(true)
    expect(existsSync(own())).toBe(false)
  })
})
