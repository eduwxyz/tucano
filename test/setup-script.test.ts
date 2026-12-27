// `npm run setup` (scripts/setup.mjs): a worktree's node_modules, cloned from another worktree that has the same.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

// @ts-expect-error a plain .mjs script, with no types
import { donors, installed } from '../scripts/setup.mjs'

type Entry = { version?: string; name?: string; optional?: boolean; os?: string[]; cpu?: string[] }
const lock = (version = '1.0.0') => ({
  name: 'x',
  lockfileVersion: 3,
  packages: { '': { name: 'x' }, 'node_modules/a': { version }, 'node_modules/other-system': { version: '1.0.0', optional: true, os: ['sunos'] } } as Record<string, Entry>
})
// What npm leaves: the package, and its own note of what it installed.
const install = (root: string, version = '1.0.0'): void => {
  mkdirSync(join(root, 'node_modules/a'), { recursive: true })
  writeFileSync(join(root, 'node_modules/a/package.json'), JSON.stringify({ name: 'a', version }))
  writeFileSync(join(root, 'node_modules/.package-lock.json'), JSON.stringify({ packages: { 'node_modules/a': { version } } }))
}
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })

let main: string
let other: string
beforeEach(() => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'setup-')))
  main = join(dir, 'main')
  other = join(dir, 'other one') // a path with a space
  mkdirSync(join(main, 'scripts'), { recursive: true })
  writeFileSync(join(main, 'package-lock.json'), JSON.stringify(lock()))
  writeFileSync(join(main, 'package.json'), '{"name":"x","type":"module"}')
  writeFileSync(join(main, '.gitignore'), 'node_modules')
  cpSync(join(import.meta.dirname, '../scripts/setup.mjs'), join(main, 'scripts/setup.mjs'))
  git(main, 'init', '-q')
  git(main, 'add', '-A')
  git(main, 'commit', '-qm', 'x')
  git(main, 'worktree', 'add', '-q', '-b', 'other', other)
})

it('knows an install that is what the lock asks for from one that is not', () => {
  expect(installed(main, lock())).toBe(false) // nothing there
  install(main)
  expect(installed(main, lock())).toBe(true) // the package for another system is missing, as it should
  expect(installed(main, lock('2.0.0'))).toBe(false)
  const more = lock()
  more.packages['node_modules/b'] = { version: '1.0.0' }
  expect(installed(main, more)).toBe(false) // one is missing
  more.packages['node_modules/b'] = { version: '1.0.0', optional: true, os: [process.platform], cpu: [process.arch] }
  expect(installed(main, more)).toBe(false) // optional, but for this system: its download failed
  const fewer = lock()
  delete fewer.packages['node_modules/a']
  expect(installed(main, fewer)).toBe(false) // one is left over
  writeFileSync(join(main, 'node_modules/.package-lock.json'), '{"packages": {') // cut short
  expect(installed(main, lock())).toBe(false)
})

it("doesn't take npm's word for a package that is gone or is another version", () => {
  install(main)
  writeFileSync(join(main, 'node_modules/a/package.json'), JSON.stringify({ name: 'a', version: '2.0.0' })) // npm install under way
  expect(installed(main, lock())).toBe(false)
  rmSync(join(main, 'node_modules/a/package.json')) // emptied by a cleaner of old temporary files
  expect(installed(main, lock())).toBe(false)
})

it('clones only from a worktree with a folder of its own and the same packages', () => {
  expect(donors(other, lock())).toEqual([])
  install(main, '2.0.0')
  expect(donors(other, lock())).toEqual([])
  install(main)
  expect(donors(other, lock()).map((d: string) => realpathSync.native(d))).toEqual([main])
  expect(donors(main, lock())).toEqual([]) // never itself
  if (process.platform !== 'win32') {
    symlinkSync(join(main, 'node_modules'), join(other, 'node_modules'))
    expect(donors(main, lock())).toEqual([])
  }
  // A container that sees only this folder. Removed first: git hides the file on Windows, where Node can't write over it.
  rmSync(join(other, '.git'))
  writeFileSync(join(other, '.git'), 'gitdir: /not/here')
  expect(donors(other, lock())).toEqual([])
})

// The clone itself needs APFS, which every Mac has.
describe.runIf(process.platform === 'darwin')('on a Mac', () => {
  // An npm that only says it was called, so nothing is downloaded.
  const run = (): string => {
    const bin = join(main, '..', 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'npm'), '#!/bin/sh\necho "called npm $1"\n', { mode: 0o755 })
    return execFileSync(process.execPath, ['scripts/setup.mjs'], { cwd: other, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env['PATH']}` } })
  }

  it('gives a worktree a folder of its own, also where there was a link', () => {
    install(main)
    mkdirSync(join(main, 'node_modules/.vite'))
    symlinkSync(join(main, 'node_modules'), join(other, 'node_modules'))
    expect(run()).toContain('cloned from')
    expect(lstatSync(join(other, 'node_modules')).isDirectory()).toBe(true)
    expect(existsSync(join(other, 'node_modules/.vite'))).toBe(false) // about the other checkout
    expect(existsSync(join(other, 'node_modules.cloning'))).toBe(false)
    writeFileSync(join(other, 'node_modules/a/package.json'), 'changed')
    expect(readFileSync(join(main, 'node_modules/a/package.json'), 'utf8')).toContain('1.0.0')
    install(other)
    expect(run()).toContain('already')
  })

  it('runs npm ci, away from the linked folder, when the other checkout is not whole', () => {
    install(main)
    rmSync(join(main, 'node_modules/a/package.json'))
    symlinkSync(join(main, 'node_modules'), join(other, 'node_modules'))
    expect(run()).toContain('called npm ci')
    expect(existsSync(join(other, 'node_modules'))).toBe(false)
    expect(existsSync(join(other, 'node_modules.cloning'))).toBe(false)
    expect(existsSync(join(main, 'node_modules/a'))).toBe(true)
  })
})
