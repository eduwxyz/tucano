// Starting an installation whose data lives in PostgreSQL. Startup fails, and says why, when the
// server can't be reached or refuses the credentials, when the schema is not the one this code
// expects, or when the database belongs to another installation. There is no fallback: writing to
// a local SQLite store instead would leave two histories that diverge.
import { createHash } from 'node:crypto'
import pg from 'pg'
import type { Pool, PoolClient, PoolConfig } from 'pg'
import { type AppliedMigration, type Migration, pendingMigrations } from './migrations'

export type StartupFailure = 'connection' | 'schema' | 'identity'

export class PostgresStartupError extends Error {
  override name = 'PostgresStartupError'
  readonly reason: StartupFailure

  constructor(reason: StartupFailure, message: string, options?: ErrorOptions) {
    super(message, options)
    this.reason = reason
  }
}

// Who an installation is: its id, a name for people, and the fingerprint of its server key. The
// key itself stays with the installation; the database keeps only the fingerprint.
export interface InstallationIdentity {
  id: string
  name: string
  keyFingerprint: string
}

export interface OpenOptions {
  connection: PoolConfig
  identity: InstallationIdentity
  migrations: Migration[]
}

export function keyFingerprint(key: Uint8Array): string {
  return createHash('sha256').update(key).digest('hex')
}

// The pool, once the installation has checked it is talking to its own, up-to-date database.
export async function openInstallation({ connection, identity, migrations }: OpenOptions): Promise<Pool> {
  const pool = new pg.Pool({ connectionTimeoutMillis: 5_000, ...connection })
  // A connection the server drops while idle (a restart, say) is replaced on next use; without a
  // listener the pool's error event would end the process.
  pool.on('error', () => undefined)
  try {
    let client: PoolClient
    try {
      client = await pool.connect()
    } catch (error) {
      const where = `${connection.host ?? 'localhost'}:${connection.port ?? 5432}`
      throw new PostgresStartupError('connection', `Cannot connect to PostgreSQL at ${where}: ${(error as Error).message}`, { cause: error })
    }
    try {
      await checkSchema(client, migrations)
      await checkIdentity(client, identity)
    } finally {
      client.release()
    }
    return pool
  } catch (error) {
    await pool.end().catch(() => undefined)
    throw error
  }
}

// Records the identity in a database that has none yet; one that already belongs to another
// installation is refused. Run with the migration credentials, after migrating.
export async function claimIdentity(pool: Pool, identity: InstallationIdentity): Promise<void> {
  await pool.query(
    'INSERT INTO meta.installation (id, name, key_fingerprint, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (singleton) DO NOTHING',
    [identity.id, identity.name, identity.keyFingerprint, Date.now()]
  )
  const client = await pool.connect()
  try {
    await checkIdentity(client, identity)
  } finally {
    client.release()
  }
}

async function checkSchema(client: PoolClient, migrations: Migration[]): Promise<void> {
  let applied: AppliedMigration[]
  try {
    applied = (await client.query<AppliedMigration>('SELECT version, checksum FROM meta.schema_migrations')).rows
  } catch (error) {
    throw new PostgresStartupError('schema', `The database has no schema yet: run its migrations first (${(error as Error).message})`, { cause: error })
  }
  let pending: Migration[]
  try {
    pending = pendingMigrations(migrations, applied)
  } catch (error) {
    throw new PostgresStartupError('schema', (error as Error).message, { cause: error })
  }
  if (pending.length) throw new PostgresStartupError('schema', `The database is missing migrations ${pending.map((m) => m.version).join(', ')}: run them first`)
}

async function checkIdentity(client: PoolClient, identity: InstallationIdentity): Promise<void> {
  const { rows } = await client.query<{ id: string; key_fingerprint: string }>('SELECT id, key_fingerprint FROM meta.installation')
  const own = rows[0]
  if (!own) throw new PostgresStartupError('identity', 'The database has no installation identity yet')
  if (own.id !== identity.id) throw new PostgresStartupError('identity', `The database belongs to installation ${own.id}, not to ${identity.id}`)
  if (own.key_fingerprint !== identity.keyFingerprint) throw new PostgresStartupError('identity', `The database of installation ${own.id} was set up with another server key`)
}
