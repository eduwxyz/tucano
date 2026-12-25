// The folders of test runs on this computer (test/helpers/run-temp.ts), told apart by who made them:
// each holds the process id of its Vitest. A run whose process is gone left its folder behind.
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { rm } from 'node:fs/promises'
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
export const ownerMark = (pid = process.pid): string => `${pid} ${namespace}`

export interface TestRun {
  folder: string
  alive: boolean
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
      const [id, where] = readFileSync(join(folder, OWNER), 'utf8').split(' ')
      const pid = Number(id)
      if (Number.isSafeInteger(pid) && pid > 0 && where === namespace) runs.push({ folder, alive: isAlive(pid) })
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
