// The disposable PostgreSQL proof (docs/postgres-proof.md). The isolation tests start two real
// PostgreSQL servers in Docker, so they run only with POSTGRES_PROOF=1, as the PostgreSQL proof
// workflow does; the cleanup guards need no Docker and run everywhere.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openInstallation } from '../src/core/postgres/installation'
import { loadMigrations } from '../src/core/postgres/migrations'
import {
  cleanProof,
  connection,
  FIXTURE,
  loadProof,
  POSTGRES_VERSION,
  prepareProof,
  restartProof,
  startInstallation,
  startServer,
  stopServer,
  verifyProof
} from './helpers/postgres-proof'

// A directory that someone already uses: a file of theirs and a .gitignore of their own.
function occupied(): string {
  const dir = mkdtempSync(join(tmpdir(), 'occupied-'))
  writeFileSync(join(dir, 'sentinel.txt'), 'mine')
  writeFileSync(join(dir, '.gitignore'), 'their-rules\n')
  return dir
}

function untouched(dir: string): void {
  expect(readdirSync(dir).sort()).toEqual(['.gitignore', 'sentinel.txt'])
  expect(readFileSync(join(dir, 'sentinel.txt'), 'utf8')).toBe('mine')
  expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toBe('their-rules\n')
}

// Creating a symbolic link on Windows needs a privilege CI's runners may not have.
const links = process.platform !== 'win32'

describe('where the PostgreSQL proof may live', () => {
  it('refuses to prepare in a directory that holds other files, and leaves them as they were', async () => {
    const dir = occupied()
    await expect(prepareProof(dir)).rejects.toThrow(/not empty and is not a PostgreSQL proof root/)
    untouched(dir)
  })

  it('refuses a marker that does not hold a proof id, for preparing and for cleaning', async () => {
    const dir = occupied()
    writeFileSync(join(dir, 'proof.json'), JSON.stringify({ id: '../../*' }))
    await expect(prepareProof(dir)).rejects.toThrow(/not a PostgreSQL proof root/)
    await expect(cleanProof(dir)).rejects.toThrow(/not a PostgreSQL proof root/)
    expect(readdirSync(dir).sort()).toEqual(['.gitignore', 'proof.json', 'sentinel.txt'])
    expect(readFileSync(join(dir, 'sentinel.txt'), 'utf8')).toBe('mine')
  })

  it('refuses to clean a directory that is not a proof root', async () => {
    const dir = occupied()
    await expect(cleanProof(dir)).rejects.toThrow(/not a PostgreSQL proof root/)
    untouched(dir)
  })

  it.skipIf(!links)('refuses a root reached through a symbolic link', async () => {
    const target = mkdtempSync(join(tmpdir(), 'link-target-'))
    const link = join(mkdtempSync(join(tmpdir(), 'link-')), 'proof')
    symlinkSync(target, link, 'dir')
    await expect(prepareProof(link)).rejects.toThrow(/link or not a directory/)
    await expect(cleanProof(link)).rejects.toThrow(/link or not a directory/)
    expect(readdirSync(target)).toEqual([])
  })

  it('refuses the filesystem root, the home directory and a directory holding the current one', async () => {
    for (const dir of [parse(process.cwd()).root, homedir(), process.cwd(), join(process.cwd(), '..')]) {
      await expect(prepareProof(dir)).rejects.toThrow(/directory of its own/)
      await expect(cleanProof(dir)).rejects.toThrow(/directory of its own/)
    }
    expect(existsSync(join(process.cwd(), 'proof.json'))).toBe(false)
  })

  it('has nothing to clean for a root that does not exist', async () => {
    await expect(cleanProof(join(tmpdir(), 'never-prepared'))).resolves.toEqual({ containers: 0, volumes: 0, kept: [] })
  })
})

describe.skipIf(process.env['POSTGRES_PROOF'] !== '1')('two disposable PostgreSQL installations', () => {
  let root = ''

  beforeAll(async () => {
    root = join(mkdtempSync(join(tmpdir(), 'pg-proof-')), 'proof')
    mkdirSync(root)
    await prepareProof(root)
  }, 300_000)

  afterAll(async () => {
    if (root && existsSync(join(root, 'proof.json'))) await cleanProof(root)
  }, 120_000)

  it('gives the same ids different people and content in each installation', async () => {
    const report = await verifyProof(root)
    expect(report.serverVersion.startsWith(POSTGRES_VERSION)).toBe(true)
    const [alpha, beta] = report.installations
    expect(alpha!.id).not.toBe(beta!.id)
    expect(alpha!.keyFingerprint).not.toBe(beta!.keyFingerprint)
    expect(alpha!.people[FIXTURE.owner]).toBe('Owner of Alpha')
    expect(beta!.people[FIXTURE.owner]).toBe('Owner of Beta')
    expect(alpha!.messages[FIXTURE.welcome]).not.toBe(beta!.messages[FIXTURE.welcome])
  }, 60_000)

  it('keeps data, identity and keys when prepared again', async () => {
    const before = loadProof(root)
    const alpha = await startInstallation(before[0]!)
    await alpha.query(
      `INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at) VALUES ('message-kept', $1, 'person', $2, 'written between two runs', 1)`,
      [FIXTURE.general, FIXTURE.member]
    )
    await alpha.end()

    await prepareProof(root)
    const after = loadProof(root)
    expect(after.map((i) => [i.identity, i.secrets])).toEqual(before.map((i) => [i.identity, i.secrets]))
    const again = await startInstallation(after[0]!)
    const { rows } = await again.query(`SELECT text FROM messages WHERE id = 'message-kept'`)
    await again.end()
    expect(rows).toEqual([{ text: 'written between two runs' }])
  }, 60_000)

  it('does not let the application credentials change the schema or the identity', async () => {
    const pool = await startInstallation(loadProof(root)[0]!)
    try {
      await expect(pool.query('CREATE TABLE intruder (id text)')).rejects.toMatchObject({ code: '42501' })
      await expect(pool.query(`UPDATE meta.installation SET id = 'someone-else'`)).rejects.toMatchObject({ code: '42501' })
      await expect(pool.query('DELETE FROM meta.schema_migrations')).rejects.toMatchObject({ code: '42501' })
    } finally {
      await pool.end()
    }
  }, 60_000)

  it("refuses to start an installation on another installation's database", async () => {
    const [alpha, beta] = loadProof(root)
    const opening = openInstallation({ connection: connection(beta!, 'app'), identity: alpha!.identity, migrations: loadMigrations() })
    await expect(opening).rejects.toMatchObject({ reason: 'identity' })
  }, 60_000)

  it("rejects one installation's credentials on the other's server", async () => {
    const [alpha, beta] = loadProof(root)
    const crossed = { ...connection(beta!, 'app'), password: alpha!.secrets.appPassword }
    const opening = openInstallation({ connection: crossed, identity: beta!.identity, migrations: loadMigrations() })
    await expect(opening).rejects.toMatchObject({ reason: 'connection' })
  }, 60_000)

  it('keeps each installation to its own data after both servers restart', async () => {
    await restartProof(root)
    const report = await verifyProof(root)
    expect(report.installations.map((i) => i.people[FIXTURE.owner])).toEqual(['Owner of Alpha', 'Owner of Beta'])
    const alpha = await startInstallation(loadProof(root)[0]!)
    const { rows } = await alpha.query(`SELECT count(*)::int AS n FROM messages WHERE id = 'message-kept'`)
    await alpha.end()
    expect(rows).toEqual([{ n: 1 }])
  }, 120_000)

  it('fails closed while its server is down, without touching the other installation', async () => {
    const [alpha, beta] = loadProof(root)
    await stopServer(alpha!)
    try {
      await expect(startInstallation(alpha!)).rejects.toMatchObject({ reason: 'connection' })
      const other = await startInstallation(beta!)
      await other.end()
    } finally {
      await startServer(alpha!)
    }
    const back = await startInstallation(alpha!)
    await back.end()
  }, 120_000)

  it('cleans only what the proof made, and keeps a file it did not', async () => {
    const proof = loadProof(root)
    writeFileSync(join(root, 'sentinel.txt'), 'mine')
    const cleaned = await cleanProof(root)
    expect(cleaned).toEqual({ containers: 2, volumes: 2, kept: ['sentinel.txt'] })
    expect(readFileSync(join(root, 'sentinel.txt'), 'utf8')).toBe('mine')
    await expect(stopServer(proof[0]!)).rejects.toThrow(/does not exist/)
  }, 120_000)
})
