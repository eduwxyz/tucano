// The test runs on this computer, known by their folders (test/helpers/run-temp.ts): each holds the process
// id of its Vitest. A run whose process is gone left its folder behind, and the ones that are going share
// the computer's cores (localWorkers, below). vitest.config.ts reads this file, so it imports no other of ours.
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { availableParallelism, loadavg, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'

export const OWNER = '.vitest-pid'

// On Linux a process id only means something inside its own namespace. An agent's sandbox and a container
// have one each and can share the temporary folder, where another's live run would look gone.
const namespace = ((): string => {
  try {
    return readlinkSync('/proc/self/ns/pid')
  } catch {
    return '-' // no such thing on this system
  }
})()

/** What a run writes in its folder's OWNER file. */
export const ownerMark = (pid = process.pid, watch = false): string => `${pid} ${namespace}${watch ? ' watch' : ''}`

export interface TestRun {
  folder: string
  alive: boolean
  watch: boolean // it mostly waits for a file to change
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0) // only asks
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM' // someone else's, and there
  }
}

// Only a real folder with our name and the mark of a process we can ask about counts. Anything else that
// starts with "tc-" is not ours to judge: a run that hasn't written its mark yet, one from before there
// were marks, one in another namespace, another program's.
export function testRuns(tmp: string): TestRun[] {
  const runs: TestRun[] = []
  for (const name of readdirSync(tmp)) {
    if (!/^tc-[A-Za-z0-9]{6}$/.test(name)) continue
    const folder = join(tmp, name)
    try {
      if (!lstatSync(folder).isDirectory() || !lstatSync(join(folder, OWNER)).isFile()) continue
      const [id, where, watch] = readFileSync(join(folder, OWNER), 'utf8').split(' ')
      const pid = Number(id)
      if (Number.isSafeInteger(pid) && pid > 0 && where === namespace) runs.push({ folder, alive: isAlive(pid), watch: watch === 'watch' })
    } catch {
      // gone, or not readable: another run took it, or it's another user's
    }
  }
  return runs
}

// The mark goes last. A removal takes seconds and can be cut short like the run was: what is left must
// still say whose it is, or no later run would ever take it.
export async function removeRun(folder: string): Promise<void> {
  const options = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }
  for (const name of readdirSync(folder)) if (name !== OWNER) await rm(join(folder, name), options)
  await rm(folder, options)
}

// Removes the folders of the runs that are gone and says which. Two runs may sweep at once: the second
// finds nothing. One that can't be removed stays for the next run.
export async function sweepDeadRuns(tmp: string): Promise<string[]> {
  const removed: string[] = []
  for (const { folder, alive } of testRuns(tmp)) {
    if (alive) continue
    try {
      await removeRun(folder)
      removed.push(folder)
    } catch {
      // in use, already taken by another run, or not ours
    }
  }
  return removed
}

// How many test files run at once on a person's computer. Vitest takes every core but one, whatever else
// is going on: three agents testing in three worktrees started 27 workers on 10 cores and 16 GB, the runs
// took two to four times as long, and tests failed on their time limits, to be run again. Here the runs on
// one computer share its cores: the first takes them, the second half, and so on down to three each.

const GB = 1024 ** 3
// Fewer than this and the whole suite can pass the ten minutes an agent waits for a command.
const LEAST = 3

export function shareOf(machine: { cores: number; memory: number; load: number; runs: number }): number {
  // A worker takes about 300 MB, and the browsers some tests open as much again: 2 GB of the computer's for
  // each leaves room for what the person has open.
  const alone = Math.max(1, Math.min(machine.cores - 1, Math.floor(machine.memory / GB / 2)))
  // Other work counts too, as if it were test runs: an emulator, a build. Load is 0 on Windows.
  const others = Math.max(machine.runs, Math.floor(machine.load / machine.cores))
  return Math.max(Math.min(LEAST, alone), Math.floor(alone / (others + 1)))
}

/** For vitest.config.ts. undefined is Vitest's own number, which --maxWorkers and VITEST_MAX_WORKERS replace too. */
export function localWorkers(): number | undefined {
  if (process.env['CI']) return undefined // one run per machine
  // Watching, Vitest already takes only half the cores. It watches in a terminal, unless told to `run`.
  if (process.stdin.isTTY && !process.argv.some((a) => a === 'run' || a === '--run')) return undefined
  let runs = 0
  try {
    runs = testRuns(tmpdir()).filter((run) => run.alive && !run.watch).length
  } catch {
    // a temporary folder that can't be listed: as if this run were the only one
  }
  return shareOf({ cores: availableParallelism(), memory: totalmem(), load: loadavg()[0] ?? 0, runs })
}
