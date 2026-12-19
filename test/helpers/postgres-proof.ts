// A disposable PostgreSQL proof (docs/postgres-proof.md): two installations, alpha and beta, each
// with its own PostgreSQL server (a container of the pinned image), data volume, credentials,
// server key and home directory, seeded with fictitious people and content under the same ids.
//
// Everything lives under a proof root: a new or empty directory that preparing marks with
// proof.json. The containers and volumes are named after the marker's id, never after what a file
// says, and carry it as a label; every Docker action checks that label first. Cleaning removes
// only those resources and the files the proof wrote. Preparing again resumes what exists:
// identities, keys, credentials and data are kept.
import { execFile } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, type Stats, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import pg from 'pg'
import type { Pool, PoolConfig } from 'pg'
import { claimIdentity, type InstallationIdentity, keyFingerprint, openInstallation } from '../../src/core/postgres/installation'
import { loadMigrations, migrate } from '../../src/core/postgres/migrations'

// The version for the proof and for each installation's server. 19.0 is out, but the 18 series
// has had seven fixes; the digest pins the exact image.
export const POSTGRES_VERSION = '18.7'
export const POSTGRES_IMAGE = 'postgres:18.7-trixie@sha256:768da55bc59463b98ff61568830df30af8bd092a37cd58b96de65ce3ceb8b2a1'
export const INSTALLATIONS = ['alpha', 'beta'] as const

const MARKER = 'proof.json'
const IGNORE = '.gitignore'
const INSTALLATION_FILE = 'installation.json'
const SECRETS_FILE = 'secrets.json'
const LABEL = 'postgres-proof.root'
const INSTALLATION_LABEL = 'postgres-proof.installation'
const DATABASE = 'chat'
const ADMIN_ROLE = 'postgres' // runs migrations and setup; the image's superuser
const APP_ROLE = 'chat_app' // what the installation runs with: rows only, no schema changes
const READY_TIMEOUT = 90_000

// The same ids in both installations; only what they hold differs.
export const FIXTURE = {
  owner: 'person-owner',
  member: 'person-member',
  general: 'conversation-general',
  closed: 'conversation-closed',
  welcome: 'message-welcome',
  secret: 'message-closed',
  routine: 'routine-daily'
} as const

export interface ProofSecrets {
  adminPassword: string
  appPassword: string
  serverKey: string // base64; the database keeps only its fingerprint
}

export interface ProofInstallation {
  name: string
  proofId: string
  home: string
  container: string
  volume: string
  port: number
  identity: InstallationIdentity
  secrets: ProofSecrets
}

interface StoredInstallation {
  id: string
  port: number
}

export interface IsolationReport {
  serverVersion: string
  installations: {
    name: string
    id: string
    keyFingerprint: string
    home: string
    volume: string
    people: Record<string, string>
    messages: Record<string, string>
  }[]
}

const run = promisify(execFile)

async function docker(args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  try {
    const { stdout } = await run('docker', args, { env: env ?? process.env, maxBuffer: 1 << 20 })
    return stdout.trim()
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim()
    throw new Error(`docker ${args[0]} failed: ${stderr || (error as Error).message}`, { cause: error })
  }
}

function title(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function lstat(path: string): Stats | undefined {
  try {
    return lstatSync(path)
  } catch {
    return undefined
  }
}

// A proof root is a directory of its own: not the filesystem's root, the home directory or one
// that holds the current directory (a checkout, say), and not reached through a symbolic link.
function checkRootPath(root: string): string {
  const path = resolve(root)
  const fromRoot = relative(path, resolve(process.cwd()))
  const holdsCwd = !fromRoot.startsWith('..') && !isAbsolute(fromRoot)
  if (path === parse(path).root || path === resolve(homedir()) || holdsCwd) {
    throw new Error(`Refusing ${path} as a PostgreSQL proof root: give the proof a directory of its own`)
  }
  const stat = lstat(path)
  if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) throw new Error(`Refusing ${path} as a PostgreSQL proof root: it is a link or not a directory`)
  return path
}

// The root's id, from its marker; anything else is not a proof root.
function rootId(path: string): string {
  const marker = join(path, MARKER)
  const stat = lstat(marker)
  const id = stat?.isFile() ? (readJson<{ id?: unknown }>(marker).id as unknown) : undefined
  if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) throw new Error(`${path} is not a PostgreSQL proof root (no valid ${MARKER}); refusing to touch it`)
  return id
}

// Marks a new or empty directory as a proof root. A directory that holds anything else is
// refused, so preparing never writes over files the proof did not make.
function ensureRoot(root: string): { path: string; id: string } {
  const path = checkRootPath(root)
  if (!lstat(path)) mkdirSync(path, { recursive: true })
  else if (!lstat(join(path, MARKER)) && readdirSync(path).length) {
    throw new Error(`${path} is not empty and is not a PostgreSQL proof root; refusing to prepare a proof there`)
  }
  if (!lstat(join(path, MARKER))) {
    // Keys and passwords live here: never let them into a commit. Written before the marker, so
    // a root interrupted between the two is still refused as not empty.
    writeFileSync(join(path, IGNORE), '*\n', { flag: 'wx' })
    writeFileSync(join(path, MARKER), JSON.stringify({ id: randomBytes(8).toString('hex'), image: POSTGRES_IMAGE }, null, 2) + '\n', { flag: 'wx' })
  }
  return { path, id: rootId(path) }
}

function openRoot(root: string): { path: string; id: string } {
  const path = checkRootPath(root)
  return { path, id: rootId(path) }
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  if (!address || typeof address === 'string') throw new Error('No free local port')
  return address.port
}

function homeOf(path: string, name: string): string {
  const home = join(path, name)
  const stat = lstat(home)
  if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) throw new Error(`Refusing ${home}: it is a link or not a directory`)
  return home
}

// Container and volume names come from the marker's id, so no file can point the proof at
// another container.
function readInstallation(path: string, id: string, name: string): ProofInstallation {
  const home = homeOf(path, name)
  const stored = readJson<StoredInstallation>(join(home, INSTALLATION_FILE))
  if (typeof stored.id !== 'string' || !Number.isInteger(stored.port) || stored.port < 1024 || stored.port > 65535) {
    throw new Error(`${join(home, INSTALLATION_FILE)} is not a valid installation file`)
  }
  const secrets = readJson<ProofSecrets>(join(home, SECRETS_FILE))
  const identity = { id: stored.id, name, keyFingerprint: keyFingerprint(Buffer.from(secrets.serverKey, 'base64')) }
  const container = `postgres-proof-${id}-${name}`
  return { name, proofId: id, home, container, volume: `${container}-data`, port: stored.port, identity, secrets }
}

async function ensureHome(path: string, id: string, name: string): Promise<ProofInstallation> {
  const home = homeOf(path, name)
  mkdirSync(home, { recursive: true })
  // Each file is written once and never replaced, so a run cut short never changes the secrets
  // of a server that already uses them.
  if (!lstat(join(home, SECRETS_FILE))) {
    const secrets: ProofSecrets = {
      adminPassword: randomBytes(24).toString('hex'),
      appPassword: randomBytes(24).toString('hex'),
      serverKey: randomBytes(32).toString('base64')
    }
    writeFileSync(join(home, SECRETS_FILE), JSON.stringify(secrets, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
  }
  if (!lstat(join(home, INSTALLATION_FILE))) {
    const stored: StoredInstallation = { id: randomUUID(), port: await freePort() }
    writeFileSync(join(home, INSTALLATION_FILE), JSON.stringify(stored, null, 2) + '\n', { flag: 'wx' })
  }
  return readInstallation(path, id, name)
}

export function loadProof(root: string): ProofInstallation[] {
  const { path, id } = openRoot(root)
  return INSTALLATIONS.map((name) => readInstallation(path, id, name))
}

export function connection(installation: ProofInstallation, role: 'admin' | 'app'): PoolConfig {
  return {
    host: '127.0.0.1',
    port: installation.port,
    database: DATABASE,
    user: role === 'admin' ? ADMIN_ROLE : APP_ROLE,
    password: role === 'admin' ? installation.secrets.adminPassword : installation.secrets.appPassword,
    connectionTimeoutMillis: 5_000
  }
}

// Whether this installation's container runs; one with its name but not its labels is refused.
async function containerState(installation: ProofInstallation): Promise<'running' | 'stopped' | 'missing'> {
  const format = `{{.State.Running}} {{index .Config.Labels "${LABEL}"}} {{index .Config.Labels "${INSTALLATION_LABEL}"}}`
  let out: string
  try {
    out = await docker(['container', 'inspect', '--format', format, installation.container])
  } catch (error) {
    if (/no such (container|object)/i.test((error as Error).message)) return 'missing'
    throw error
  }
  const [running, proof, name] = out.split(' ')
  if (proof !== installation.proofId || name !== installation.name) {
    throw new Error(`Container ${installation.container} is not this proof's ${installation.name}; refusing to touch it`)
  }
  return running === 'true' ? 'running' : 'stopped'
}

async function ownedContainer(installation: ProofInstallation): Promise<void> {
  if ((await containerState(installation)) === 'missing') throw new Error(`Container ${installation.container} does not exist; run prepare`)
}

async function ensureServer(installation: ProofInstallation): Promise<void> {
  const state = await containerState(installation)
  if (state === 'running') return
  if (state === 'stopped') return startServer(installation)
  const labels = ['--label', `${LABEL}=${installation.proofId}`, '--label', `${INSTALLATION_LABEL}=${installation.name}`]
  await docker(['volume', 'create', ...labels, installation.volume])
  const owner = await docker(['volume', 'inspect', '--format', `{{index .Labels "${LABEL}"}}`, installation.volume])
  if (owner !== installation.proofId) throw new Error(`Volume ${installation.volume} is not this proof's; refusing to use it`)
  // The password goes through the environment, not the command line.
  const env = { ...process.env, POSTGRES_PASSWORD: installation.secrets.adminPassword }
  await docker(
    [
      'run', '--detach', '--name', installation.container, ...labels,
      '--env', 'POSTGRES_PASSWORD', '--env', `POSTGRES_DB=${DATABASE}`,
      '--volume', `${installation.volume}:/var/lib/postgresql`,
      '--publish', `127.0.0.1:${installation.port}:5432`,
      POSTGRES_IMAGE
    ],
    env
  )
  await waitReady(installation)
}

// The image's first start runs its setup on a local socket only, so a connection over TCP means
// the server is up for good.
async function waitReady(installation: ProofInstallation): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT
  for (;;) {
    const client = new pg.Client({ ...connection(installation, 'admin'), connectionTimeoutMillis: 2_000 })
    client.on('error', () => undefined)
    try {
      await client.connect()
      await client.query('SELECT 1')
      return
    } catch (error) {
      if (Date.now() > deadline) throw new Error(`PostgreSQL of ${installation.name} did not start in time: ${(error as Error).message}`, { cause: error })
      await new Promise((resolve) => setTimeout(resolve, 500))
    } finally {
      await client.end().catch(() => undefined)
    }
  }
}

export async function startServer(installation: ProofInstallation): Promise<void> {
  await ownedContainer(installation)
  await docker(['start', installation.container])
  await waitReady(installation)
}

export async function stopServer(installation: ProofInstallation): Promise<void> {
  await ownedContainer(installation)
  await docker(['stop', installation.container])
}

// The application role reads and writes rows; it can't change the schema, the identity or the
// record of migrations. Kept in step with the secrets on every run.
async function setUpRoles(admin: Pool, installation: ProofInstallation): Promise<void> {
  const { rows } = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE])
  const password = installation.secrets.appPassword.replace(/'/g, "''")
  await admin.query(`${rows.length ? 'ALTER' : 'CREATE'} ROLE ${APP_ROLE} LOGIN PASSWORD '${password}'`)
  await admin.query(`
    REVOKE ALL ON DATABASE ${DATABASE} FROM PUBLIC;
    GRANT CONNECT ON DATABASE ${DATABASE} TO ${APP_ROLE};
    GRANT USAGE ON SCHEMA public TO ${APP_ROLE};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP_ROLE};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${APP_ROLE};
    GRANT USAGE ON SCHEMA meta TO ${APP_ROLE};
    GRANT SELECT ON ALL TABLES IN SCHEMA meta TO ${APP_ROLE};
  `)
}

// Fictitious rows, under FIXTURE's ids, whose content names the installation. Rows that exist
// are left as they are.
async function seed(admin: Pool, name: string): Promise<void> {
  const t = title(name)
  const at = 1_700_000_000_000
  const client = await admin.connect()
  try {
    await client.query('BEGIN')
    const insert = (sql: string, values: unknown[]): Promise<unknown> => client.query(`${sql} ON CONFLICT DO NOTHING`, values)
    await insert('INSERT INTO people (id, name, role, about, prefs, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [FIXTURE.owner, `Owner of ${t}`, 'owner', `Runs ${t}`, { language: name === 'alpha' ? 'en' : 'pt' }, at])
    await insert('INSERT INTO people (id, name, role, about, created_at) VALUES ($1, $2, $3, $4, $5)', [FIXTURE.member, `Member of ${t}`, 'member', `Works at ${t}`, at])
    await insert('INSERT INTO conversations (id, kind, name, created_by, created_at) VALUES ($1, $2, $3, $4, $5)', [FIXTURE.general, 'channel', `${name}-general`, FIXTURE.owner, at])
    await insert('INSERT INTO conversations (id, kind, name, closed, created_by, created_at) VALUES ($1, $2, $3, true, $4, $5)', [FIXTURE.closed, 'channel', `${name}-board`, FIXTURE.owner, at])
    await insert('INSERT INTO conversation_people (conversation_id, person_id, joined_at) VALUES ($1, $2, $3)', [FIXTURE.closed, FIXTURE.owner, at])
    await insert('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at) VALUES ($1, $2, $3, $4, $5, $6)', [FIXTURE.welcome, FIXTURE.general, 'person', FIXTURE.owner, `Welcome to ${t}`, at + 1])
    await insert('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at) VALUES ($1, $2, $3, $4, $5, $6)', [FIXTURE.secret, FIXTURE.closed, 'person', FIXTURE.owner, `${t} board notes`, at + 2])
    await insert('INSERT INTO read_state (person_id, conversation_id, read_at) VALUES ($1, $2, $3)', [FIXTURE.member, FIXTURE.general, at + 1])
    await insert('INSERT INTO routines (id, name, agent_id, conversation_id, owner, scope, prompt, days, time, enabled, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10)', [FIXTURE.routine, `${t} daily summary`, 'agent-summary', FIXTURE.general, FIXTURE.owner, 'channel', `Summarize ${t}'s day`, '1,2,3,4,5', '18:00', at])
    await insert('INSERT INTO activity (id, at, person_id, kind, target) VALUES ($1, $2, $3, $4, $5)', ['activity-seeded', at, FIXTURE.owner, 'installation.seeded', name])
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

async function prepareInstallation(installation: ProofInstallation): Promise<number[]> {
  await ensureServer(installation)
  const admin = new pg.Pool(connection(installation, 'admin'))
  admin.on('error', () => undefined)
  try {
    const applied = await migrate(admin, loadMigrations())
    await setUpRoles(admin, installation)
    await claimIdentity(admin, installation.identity)
    await seed(admin, installation.name)
    return applied
  } finally {
    await admin.end()
  }
}

// Creates the proof, or resumes it: a server that stopped is started, missing migrations run,
// and nothing that exists is replaced.
export async function prepareProof(root: string): Promise<{ name: string; applied: number[] }[]> {
  const { path, id } = ensureRoot(root)
  const out = []
  for (const name of INSTALLATIONS) {
    const installation = await ensureHome(path, id, name)
    out.push({ name, applied: await prepareInstallation(installation) })
  }
  return out
}

// Starts an installation the way its server would: application credentials, fail closed.
export function startInstallation(installation: ProofInstallation): Promise<Pool> {
  return openInstallation({ connection: connection(installation, 'app'), identity: installation.identity, migrations: loadMigrations() })
}

export async function restartProof(root: string): Promise<void> {
  for (const installation of loadProof(root)) {
    await ownedContainer(installation)
    await docker(['restart', installation.container])
    await waitReady(installation)
  }
}

async function byId(pool: Pool, table: 'people' | 'messages', column: 'name' | 'text', ids: string[]): Promise<Record<string, string>> {
  const { rows } = await pool.query<{ id: string; value: string }>(`SELECT id, ${column} AS value FROM ${table} WHERE id = ANY($1) ORDER BY id`, [ids])
  return Object.fromEntries(rows.map((r) => [r.id, r.value]))
}

// Starts both installations and checks that each reads only its own data under the shared ids.
// Throws on the first difference from what the proof expects.
export async function verifyProof(root: string): Promise<IsolationReport> {
  const installations = loadProof(root)
  const report: IsolationReport = { serverVersion: '', installations: [] }
  for (const installation of installations) {
    const pool = await startInstallation(installation)
    try {
      const { rows } = await pool.query<{ server_version: string }>('SHOW server_version')
      const version = rows[0]!.server_version
      if (!version.startsWith(POSTGRES_VERSION)) throw new Error(`${installation.name} runs PostgreSQL ${version}, not ${POSTGRES_VERSION}`)
      report.serverVersion = version
      const people = await byId(pool, 'people', 'name', [FIXTURE.owner, FIXTURE.member])
      const messages = await byId(pool, 'messages', 'text', [FIXTURE.welcome, FIXTURE.secret])
      const t = title(installation.name)
      const own: Record<string, string> = {
        [FIXTURE.owner]: `Owner of ${t}`,
        [FIXTURE.member]: `Member of ${t}`,
        [FIXTURE.welcome]: `Welcome to ${t}`,
        [FIXTURE.secret]: `${t} board notes`
      }
      const read: Record<string, string> = { ...people, ...messages }
      for (const [key, value] of Object.entries(own)) {
        if (read[key] !== value) throw new Error(`${installation.name} reads ${JSON.stringify(read[key])} under ${key}, not its own ${JSON.stringify(value)}`)
      }
      const { identity, home, volume } = installation
      report.installations.push({ name: installation.name, id: identity.id, keyFingerprint: identity.keyFingerprint, home, volume, people, messages })
    } finally {
      await pool.end()
    }
  }
  const [a, b] = report.installations
  if (!a || !b) throw new Error('The proof needs two installations')
  if (a.id === b.id || a.keyFingerprint === b.keyFingerprint || a.volume === b.volume || a.home === b.home) {
    throw new Error('The two installations share an identity, a key, a volume or a home directory')
  }
  const [first, second] = installations as [ProofInstallation, ProofInstallation]
  for (const secret of ['adminPassword', 'appPassword', 'serverKey'] as const) {
    if (first.secrets[secret] === second.secrets[secret]) throw new Error(`The two installations share their ${secret}`)
  }
  return report
}

// Removes this proof's containers and volumes, found by the root's label and name prefix, and
// the files the proof wrote. Anything else in the root stays, and so does the root then.
export async function cleanProof(root: string): Promise<{ containers: number; volumes: number; kept: string[] }> {
  if (!lstat(resolve(root))) return { containers: 0, volumes: 0, kept: [] }
  const { path, id } = openRoot(root)
  const filter = `label=${LABEL}=${id}`
  const ours = (name: string): boolean => name.startsWith(`postgres-proof-${id}-`)
  const containers = (await docker(['ps', '--all', '--filter', filter, '--format', '{{.Names}}'])).split('\n').filter(ours)
  if (containers.length) await docker(['rm', '--force', '--volumes', ...containers])
  const volumes = (await docker(['volume', 'ls', '--filter', filter, '--format', '{{.Name}}'])).split('\n').filter(ours)
  if (volumes.length) await docker(['volume', 'rm', ...volumes])
  for (const name of INSTALLATIONS) {
    const home = homeOf(path, name)
    for (const file of [INSTALLATION_FILE, SECRETS_FILE]) rmSync(join(home, file), { force: true })
    removeIfEmpty(home)
  }
  rmSync(join(path, IGNORE), { force: true })
  rmSync(join(path, MARKER), { force: true }) // last: until here, cleaning again finds the root
  removeIfEmpty(path)
  return { containers: containers.length, volumes: volumes.length, kept: lstat(path) ? readdirSync(path) : [] }
}

function removeIfEmpty(dir: string): void {
  if (lstat(dir) && !readdirSync(dir).length) rmdirSync(dir)
}
