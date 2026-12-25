import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestProject } from 'vitest/node'
import { OWNER, ownerMark, removeRun, sweepDeadRuns } from './test-runs'

declare module 'vitest' {
  export interface ProvidedContext {
    runTemp: string
  }
}

// One owned root per Vitest run (including each CI shard). Teardown runs after the
// workers, so even a failed test with an open SQLite handle can be cleaned on Windows.
export default function setup(project: TestProject): () => Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'tc-'))
  writeFileSync(join(root, OWNER), ownerMark(process.pid, project.config.watch))
  project.provide('runTemp', root)
  // A run that is killed (a timeout, an agent that was stopped, a crash) never gets to its teardown and
  // leaves its whole folder, up to 2 GB. The next run takes it, while its own tests go on.
  const swept = sweepDeadRuns(tmpdir()).catch(() => [])
  return async () => {
    const dead = await swept
    if (dead.length) console.info(`[test temp] removed what ${dead.length} run(s) that were killed had left`)
    const entries = readdirSync(root).filter((name) => name !== OWNER).length
    await removeRun(root)
    const remaining = existsSync(root) ? readdirSync(root).length : 0
    console.info(`[test temp] ${entries} entries before cleanup, ${remaining} remaining`)
    if (remaining) throw new Error('Test artifacts remain in the run directory')
  }
}
