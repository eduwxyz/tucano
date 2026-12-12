import { inject } from 'vitest'

// Node's os.tmpdir() and processes spawned by a test inherit the same owned root.
const root = inject('runTemp')
for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = root
