import { configDefaults, defineConfig } from 'vitest/config'
import { ByWeight } from './test/helpers/shards.ts'

// On Windows, tests that write a lot to SQLite run several times slower (the summary
// tests took 6 s on GitHub's runner), so they get more time there than vitest's 5 s.
// site/ has its own node:test files (`node --test site/`), which vitest can't run; mobile/
// has its own apps, each with its own tests (mobile/README.md).
// 60 s, not 30: the whole of team-round3 takes 99 s on GitHub's Windows runner, and one
// of its wiki tests crossed 30 s while a Chrome test in the same shard held the CPU — the
// worker was starved, not stuck. A real hang now costs 30 s more before it's called.
export default defineConfig({
  // The catalogs in locales/ (2.5 MB, in nearly every test file) as one parsed string. By default each
  // of their messages becomes JavaScript, with a source map as big, that every file reads again.
  json: { stringify: true, namedExports: false },
  test: {
    globalSetup: ['./test/helpers/run-temp.ts'],
    setupFiles: ['./test/helpers/worker-temp.ts'],
    exclude: [...configDefaults.exclude, 'site/**', 'mobile/**'],
    // Split across CI's machines by how long each file takes, not by how many there are.
    sequence: { sequencer: ByWeight },
    // No waiting for the disk on each write to a database the test throws away (src/core/db.ts).
    env: { TUCANO_DB_SYNC: 'off' },
    testTimeout: process.platform === 'win32' ? 60_000 : 5_000,
    hookTimeout: process.platform === 'win32' ? 60_000 : 10_000
  }
})
