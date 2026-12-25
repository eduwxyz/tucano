// The test runs on one computer (test/helpers/test-runs.ts): a killed one leaves its folder, which the next
// removes, and the ones that are going share the cores.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

import { OWNER, ownerMark, removeRun, shareOf, sweepDeadRuns, testRuns } from './helpers/test-runs'

const folder = (at: string, name: string, owner?: string): string => {
  const dir = join(at, name)
  mkdirSync(join(dir, 'ad-db-1'), { recursive: true })
  writeFileSync(join(dir, 'ad-db-1', 'test.db'), 'x')
  if (owner !== undefined) writeFileSync(join(dir, OWNER), owner)
  return dir
}

it('removes what a killed run left, and nothing else', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dead-runs-'))
  const gone = ownerMark(spawnSync(process.execPath, ['-e', '']).pid) // a process that has ended
  const dead = folder(tmp, 'tc-AAAAAA', gone)
  const kept = [
    folder(tmp, 'tc-BBBBBB', ownerMark()), // a run that is going
    folder(tmp, 'tc-CCCCCC'), // no id: it has just started, or isn't ours
    folder(tmp, 'tc-DDDDDD', 'not a number'),
    folder(tmp, 'tc-EEEEEE', '0 -'),
    folder(tmp, 'tc-GGGGGG', `${gone.split(' ')[0]} pid:[1]`), // another namespace: its process may be there
    folder(tmp, 'tc-something-else', gone), // not a name mkdtemp gives
    folder(tmp, 'project', gone)
  ]
  if (process.platform !== 'win32') symlinkSync(join(tmp, 'project'), join(tmp, 'tc-FFFFFF')) // a link is never followed

  expect(testRuns(tmp).map((r) => [r.folder, r.alive]).sort()).toEqual([[dead, false], [kept[0], true]])
  expect(await sweepDeadRuns(tmp)).toEqual([dead])
  expect(existsSync(dead)).toBe(false)
  for (const dir of kept) expect(existsSync(join(dir, 'ad-db-1', 'test.db')), dir).toBe(true)
  expect(await sweepDeadRuns(tmp)).toEqual([])
})

it('still knows whose a folder is when removing it was cut short', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dead-runs-'))
  const dead = folder(tmp, 'tc-AAAAAA', ownerMark(spawnSync(process.execPath, ['-e', '']).pid))
  mkdirSync(join(dead, 'locked'))
  writeFileSync(join(dead, 'locked', 'file'), 'x')
  if (process.platform === 'win32' || process.getuid?.() === 0) return // nothing to stop it halfway with
  chmodSync(join(dead, 'locked'), 0o500) // its file can't be removed
  await expect(removeRun(dead)).rejects.toThrow()
  expect(await sweepDeadRuns(tmp)).toEqual([])
  expect(testRuns(tmp)).toEqual([{ folder: dead, alive: false, watch: false }])
  chmodSync(join(dead, 'locked'), 0o700)
  expect(await sweepDeadRuns(tmp)).toEqual([dead])
})

it('tells a run that watches, which mostly waits, from one that tests', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dead-runs-'))
  folder(tmp, 'tc-AAAAAA', ownerMark(process.pid, true))
  expect(testRuns(tmp)).toMatchObject([{ alive: true, watch: true }])
})

const GB = 1024 ** 3
const mac = { cores: 10, memory: 16 * GB, load: 2, runs: 0 }

it('gives a run alone nearly every core, and the ones after it a share', () => {
  expect([0, 1, 2, 3, 9].map((runs) => shareOf({ ...mac, runs }))).toEqual([8, 4, 3, 3, 3])
})

it('counts other heavy work as runs, without counting the runs twice', () => {
  expect(shareOf({ ...mac, load: 12 })).toBe(4)
  expect(shareOf({ ...mac, load: 60 })).toBe(3)
  expect(shareOf({ ...mac, load: 12, runs: 1 })).toBe(4)
})

it('fits small and large computers', () => {
  expect(shareOf({ ...mac, memory: 64 * GB })).toBe(9)
  expect(shareOf({ ...mac, memory: 8 * GB })).toBe(4)
  expect(shareOf({ cores: 4, memory: 4 * GB, load: 0, runs: 2 })).toBe(2)
  expect(shareOf({ cores: 2, memory: 8 * GB, load: 9, runs: 4 })).toBe(1)
  expect(shareOf({ cores: 1, memory: GB, load: 0, runs: 0 })).toBe(1)
})
