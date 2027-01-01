// Versioned schema for an installation on PostgreSQL: db/migrations/0001_name.sql, 0002_…, each
// applied once and in order. Each applied file is recorded with its checksum, so a file edited
// after it ran is refused instead of leaving databases that differ for the same version.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Pool } from 'pg'

export interface Migration {
  version: number
  name: string
  sql: string
  checksum: string
}

export interface AppliedMigration {
  version: number
  checksum: string
}

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../../db/migrations/', import.meta.url))

const FILE = /^(\d{4})_([a-z0-9_]+)\.sql$/

// Any fixed number: two processes migrating the same database take turns on it.
const MIGRATION_LOCK = 7_318_043_210

const BOOKKEEPING = `
  CREATE SCHEMA IF NOT EXISTS meta;
  CREATE TABLE IF NOT EXISTS meta.schema_migrations (
    version integer PRIMARY KEY,
    name text NOT NULL,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  );
`

export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  return files.map((file, i) => {
    const match = FILE.exec(file)
    if (!match) throw new Error(`A migration file is named like 0001_name.sql, not ${file}`)
    const version = Number(match[1])
    if (version !== i + 1) throw new Error(`Migrations are numbered 1, 2, 3… without gaps or repeats: ${file} should be number ${i + 1}`)
    // The same checksum on every system, whatever line endings the checkout used.
    const sql = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n')
    return { version, name: match[2]!, sql, checksum: createHash('sha256').update(sql).digest('hex') }
  })
}

export function pendingMigrations(known: Migration[], applied: AppliedMigration[]): Migration[] {
  const byVersion = new Map(known.map((m) => [m.version, m]))
  for (const row of applied) {
    const migration = byVersion.get(row.version)
    if (!migration) throw new Error(`The database has migration ${row.version}, which this code does not have: the database is newer than this code`)
    if (migration.checksum !== row.checksum) throw new Error(`Migration ${row.version} (${migration.name}) changed after it was applied; add a new migration instead`)
  }
  const done = new Set(applied.map((row) => row.version))
  return known.filter((m) => !done.has(m.version))
}

// Applies what is missing, all in one transaction: on any error, nothing of this run stays.
// Returns the versions applied now (none when the database was up to date).
export async function migrate(pool: Pool, migrations: Migration[]): Promise<number[]> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK])
    await client.query(BOOKKEEPING)
    const { rows } = await client.query<AppliedMigration>('SELECT version, checksum FROM meta.schema_migrations')
    const pending = pendingMigrations(migrations, rows)
    for (const migration of pending) {
      await client.query(migration.sql)
      await client.query('INSERT INTO meta.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [migration.version, migration.name, migration.checksum])
    }
    await client.query('COMMIT')
    return pending.map((m) => m.version)
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}
