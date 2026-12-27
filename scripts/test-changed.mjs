#!/usr/bin/env node
// Runs the tests that what I changed can reach: everything since the branch left main, committed or not.
//
//   npm run test:changed                       run them
//   npm run test:changed -- --list             only say which
//   npm run test:changed -- --base HEAD        only what is not committed yet
//   npm run test:changed -- -t "a test's name" anything else goes to vitest
//
// It is for the loop of work. CI runs every test on every pull request, and `npm test` does here.
// How it chooses is in scripts/lib/changed-tests.ts.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformWithOxc } from 'vite'
import { isCode, isTest, testsFor } from './lib/changed-tests.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
const lines = (text) => text.split('\0').filter(Boolean)
const quiet = (run) => {
  try {
    return run()
  } catch {
    return null
  }
}

const args = process.argv.slice(2)
const list = args.includes('--list')
const at = args.indexOf('--base')
const asked = at < 0 ? null : args[at + 1]
const rest = args.filter((arg, i) => arg !== '--list' && (at < 0 || (i !== at && i !== at + 1)))

const from = asked ?? ['origin/main', 'main'].find((ref) => quiet(() => git('rev-parse', '--verify', ref)))
const base = from && quiet(() => git('merge-base', 'HEAD', from).trim())
if (!base) {
  console.error(`test:changed: ${asked ? `no commit ${asked}` : 'no main to compare with'}. Pass --base <commit>.`)
  process.exit(1)
}

const untracked = lines(git('ls-files', '-z', '--others', '--exclude-standard'))
const files = [...lines(git('ls-files', '-z')), ...untracked].filter((path) => existsSync(join(ROOT, path)) && statSync(join(ROOT, path)).isFile())
const changed = [...new Set([...lines(git('diff', '-z', '--name-only', '--no-renames', base)), ...untracked])]
const after = (path) => quiet(() => readFileSync(join(ROOT, path), 'utf8'))
const strip = async (path, text) => (await transformWithOxc(text, join(ROOT, path), { jsx: { runtime: 'automatic' }, sourcemap: false })).code
const code = new Map(await Promise.all(files.filter(isCode).map(async (path) => [path, await strip(path, after(path))])))

const { tests, all } = await testsFor({ files, code, changed, before: (path) => quiet(() => git('show', `${base}:${path}`)), after, strip })
const total = files.filter(isTest).length
console.log(`${tests.length} of ${total} test files reach what changed since ${from} (${all ? `${all}, which every test runs on` : `${changed.length} file${changed.length === 1 ? '' : 's'}`})`)
if (list) console.log(tests.join('\n'))
if (list || !tests.length) process.exit(0)

// With the few rounds a pull request gives the heaviest randomized tests, unless told otherwise.
const run = spawnSync(process.execPath, [join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', ...tests, ...rest], { cwd: ROOT, stdio: 'inherit', env: { TUCANO_QUICK_TESTS: '1', ...process.env } })
process.exit(run.status ?? 1)
