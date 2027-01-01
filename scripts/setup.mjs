// node_modules for this checkout: `npm run setup`.
//
// `npm ci` writes 365 MB in each git worktree and takes most of a minute on a busy computer. When another
// worktree of this repository already has exactly the packages package-lock.json asks for, this clones its
// folder instead: the two share the same blocks on the disk until one changes a file, and each can change
// its own (a symlink can't: one `npm ci` empties it for everyone).
// Otherwise, or where the disk can't clone (only APFS on a Mac, and Btrfs or XFS on Linux), it runs `npm ci`.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const at = (root, ...path) => join(root, 'node_modules', ...path)
// The system's own answer: Node's would leave a Windows short name (TUCANO~1) as it is.
const real = (path) => realpathSync.native(path)
const json = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

// A package npm leaves out here because it is for another system. Any other that is missing is a failed
// download, which `npm ci` lets pass when the package is optional. The lock doesn't say which C library
// a Linux one is for: only its name does.
const LIBC = process.platform === 'linux' && (process.report.getReport().header.glibcVersionRuntime ? 'gnu' : 'musl')
const foreign = (path, { optional, os, cpu }) =>
  !!optional && ((os && !os.includes(process.platform)) || (cpu && !cpu.includes(process.arch)) || (!!LIBC && /-(gnu|musl)/.test(path) && !path.includes(`-${LIBC}`)))

/** Whether npm says that what it installed in `root` is what `lock` asks for. It writes that down as its last step. */
export function saysInstalled(root, lock) {
  const has = lstatSync(at(root), { throwIfNoEntry: false })?.isDirectory() && json(at(root, '.package-lock.json'))?.packages
  if (!has) return false
  return Object.entries(lock.packages).every(([path, want]) => !path || (has[path] ? isDeepStrictEqual(has[path], want) : foreign(path, want))) && Object.keys(has).every((path) => lock.packages[path])
}

/** The same, and each package is really there: one can be gone (a cleaner of old temporary files) or be another version (an install under way). */
export function installed(root, lock) {
  if (!saysInstalled(root, lock)) return false
  return Object.entries(lock.packages).every(([path, want]) => {
    if (!path || !path.startsWith('node_modules/') || foreign(path, want)) return true
    if (want.link) return !!lstatSync(join(root, path), { throwIfNoEntry: false })
    const found = json(join(root, path, 'package.json'))
    return !!found && (!want.version || found.version === want.version)
  })
}

/** The repository's other checkouts on this disk that npm says have what `lock` asks for, those with Electron first. */
export function donors(root, lock) {
  let list
  try {
    list = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return [] // no git, or not a repository here (a source archive, a container that sees only this folder)
  }
  const here = real(root)
  const disk = statSync(root).dev
  return [...list.matchAll(/^worktree (.+)$/gm)]
    .map((m) => m[1])
    .filter((other) => existsSync(other) && real(other) !== here && saysInstalled(other, lock) && statSync(at(other)).dev === disk)
    .sort((a, b) => Number(hasElectron(b)) - Number(hasElectron(a)))
}

const hasElectron = (root) => existsSync(at(root, 'electron', 'dist', 'version'))

/** Clones a whole folder. False when this system or disk can't. */
function clone(from, to) {
  // One call for the whole tree on a Mac: 1.5 s, where `cp -Rc`, a file at a time, takes longer than npm.
  const mac = `ObjC.bindFunction('clonefile', ['int', ['char *', 'char *', 'unsigned int']]); function run(a) { return $.clonefile(a[0], a[1], 0) }`
  if (process.platform === 'darwin') return spawnSync('osascript', ['-l', 'JavaScript', '-e', mac, from, to], { encoding: 'utf8' }).stdout?.trim() === '0'
  return process.platform === 'linux' && spawnSync('cp', ['-a', '--reflink=always', from, to], { stdio: 'ignore' }).status === 0
}

function setup(root) {
  const lock = json(join(root, 'package-lock.json'))
  if (installed(root, lock)) return console.log('node_modules: already what package-lock.json asks for')

  // Beside the real one, in a folder of its own shape, until it is whole and checked: a clone that is cut
  // short, or of a folder that npm was changing at that moment, never passes for an install.
  const half = join(root, 'node_modules.cloning')
  let from
  for (const donor of donors(root, lock)) {
    rmSync(half, { recursive: true, force: true })
    mkdirSync(half)
    if (!clone(at(donor), at(half))) break // the others are on the same disk
    if (saysInstalled(donor, lock) && installed(half, lock)) {
      from = donor
      break
    }
  }
  // Only the link: the folder it leads to is another checkout's, and `npm ci` would empty it.
  if (lstatSync(at(root), { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(at(root))
  if (from) {
    // What tools keep there about the other checkout (.vite and the like).
    for (const name of readdirSync(at(half))) if (/^\.(?!bin$|package-lock\.json$)/.test(name)) rmSync(at(half, name), { recursive: true, force: true })
    rmSync(at(root), { recursive: true, force: true })
    renameSync(at(half), at(root))
    console.log(`node_modules: cloned from ${from}`)
  }
  rmSync(half, { recursive: true, force: true })
  if (from) return

  console.log('node_modules: no other worktree to clone from, running npm ci')
  const { status } = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (status !== 0) process.exit(status ?? 1)
}

// Not import.meta.main, which the first Node 24s don't have: there this would do nothing and say nothing.
if (process.argv[1] && real(process.argv[1]) === real(import.meta.filename)) setup(join(import.meta.dirname, '..'))
