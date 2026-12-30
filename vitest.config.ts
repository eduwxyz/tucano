import { configDefaults, defineConfig } from 'vitest/config'
import { controlList } from './scripts/lib/usage-controls.mjs'
import { ByWeight, OutdatedWeights } from './test/helpers/shards.ts'
import { localWorkers } from './test/helpers/test-runs.ts'

// On Windows, tests that write a lot to SQLite run several times slower (the summary
// tests took 6 s on GitHub's runner), so they get more time there than vitest's 5 s.
// site/ has its own node:test files (`node --test site/`), which vitest can't run; mobile/
// has its own apps, each with its own tests (mobile/README.md).
// 60 s, not 30: the whole of team-round3 takes 99 s on GitHub's Windows runner, and one
// of its wiki tests crossed 30 s while a Chrome test in the same shard held the CPU — the
// worker was starved, not stuck. A real hang now costs 30 s more before it's called.
// 15 s elsewhere, not vitest's 5: with a test worker per core, one test of team-stress that takes 1 s on
// its own took 4.6 s on CI's machines, and more than 5 s on a computer with something else going on.
export default defineConfig({
  // The names of the window's controls, which the core's build lists (src/core/index.ts).
  plugins: [controlList()],
  // The catalogs in locales/ (2.5 MB, in nearly every test file) as one parsed string. By default each
  // of their messages becomes JavaScript, with a source map as big, that every file reads again.
  json: { stringify: true, namedExports: false },
  test: {
    globalSetup: ['./test/helpers/run-temp.ts', './test/helpers/last-failures.ts'],
    setupFiles: ['./test/helpers/worker-temp.ts'],
    exclude: [...configDefaults.exclude, 'site/**', 'mobile/**'],
    // Runs on the same computer share its cores.
    maxWorkers: localWorkers(),
    // Split across CI's machines by how long each file takes, not by how many there are.
    sequence: { sequencer: ByWeight },
    // vitest's own reporters on CI, and one that says when those times are out of date.
    ...(process.env['CI'] ? { reporters: ['default', 'github-actions', new OutdatedWeights()] } : {}),
    // No waiting for the disk on each write to a database the test throws away (src/core/db.ts),
    // nor for the fake engine to write its replies at a pace a person could follow (engines/fake.ts).
    env: { TUCANO_DB_SYNC: 'off', TUCANO_FAKE_DELAY_MS: '1' },
    testTimeout: process.platform === 'win32' ? 60_000 : 15_000,
    hookTimeout: process.platform === 'win32' ? 60_000 : 15_000
  }
})
