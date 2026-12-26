import { inject } from 'vitest'

// Node's os.tmpdir() and processes spawned by a test inherit the same owned root.
const root = inject('runTemp')
for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = root
// A new database starts as a copy of the run's first one instead of running every migration (src/core/db.ts).
process.env['TUCANO_DB_TEMPLATES'] = root
