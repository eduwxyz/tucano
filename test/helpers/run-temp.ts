import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  export interface ProvidedContext {
    runTemp: string
  }
}

// One owned root per Vitest run (including each CI shard). Teardown runs after the
// workers, so even a failed test with an open SQLite handle can be cleaned on Windows.
export default function setup(project: TestProject): () => void {
  const root = mkdtempSync(join(tmpdir(), 'tc-'))
  project.provide('runTemp', root)
  return () => {
    const entries = readdirSync(root).length
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    const remaining = existsSync(root) ? readdirSync(root).length : 0
    console.info(`[test temp] ${entries} entries before cleanup, ${remaining} remaining`)
    if (remaining) throw new Error('Test artifacts remain in the run directory')
  }
}
