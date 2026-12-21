// Everything of a Tucano in one .zip, to take it to another one (a computer's Tucano to a server):
// the database, the wiki's folder and its index, and the files agents showed. On the server it goes
// in three steps, since the database can't be swapped under a running core:
//   stageRestore   checks the file (a backup made here, or a daily backup's .db) and unpacks it apart;
//   applyRestore   at the server's next start, before the core opens anything, swaps the files,
//                  keeping what was there in restore/before-…;
//   Db.adoptRestore  once the core opens it: the server's own logins (devices, secrets) stay, and
//                  what only worked on the other computer goes (finishRestore).
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { L } from '../shared/lang'
import type { BackupSummary, RestorePreview } from '../shared/types'
import type { Db } from './db'
import { extractZip, zipFromFile } from './zip'
import { entryBytes, ZipWriter } from './zip-write'

export const MANIFEST = 'tucano-backup.json'
// What one upload to a server takes (src/server's /upload), with room for the zip's own bytes.
const BUDGET = 950 * 1024 * 1024
const MAX_ENTRIES = 60_000
const RESTORE_LIMITS = { file: 700 * 1024 * 1024, total: 1536 * 1024 * 1024 }
const MAX_MANIFEST = 1024 * 1024

const restoreDir = (dataDir: string): string => join(dataDir, 'restore')
const PARTS = ['tucano.db', 'tucano.db-wal', 'tucano.db-shm', 'wiki.db', 'wiki.db-wal', 'wiki.db-shm', 'wiki', 'artifacts', 'docs.db', 'docs.db-wal', 'docs.db-shm', 'documents', 'trajectory.db', 'trajectory.db-wal', 'trajectory.db-shm']
const partsIn = (dir: string): string[] => PARTS.filter((name) => existsSync(join(dir, name)))

function writeMarker(file: string, value: object): void {
  const temp = file + '.tmp'
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flush: true })
  renameSync(temp, file)
}

const retry = (): Error => new Error(L('core.restore.sendTheBackupAgain'))
function readMarker(file: string): Record<string, unknown> {
  const marker: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!marker || typeof marker !== 'object' || Array.isArray(marker)) throw retry()
  return marker as Record<string, unknown>
}

const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
const locked = (dir: string): boolean => existsSync(join(dir, 'ready.json')) || existsSync(join(dir, 'finish.json'))
const incomingDir = (dir: string, id: string): string => join(dir, 'incoming-' + id)
function previewId(dir: string): string | undefined {
  const file = join(dir, 'preview.json')
  if (!existsSync(file)) return undefined
  const { id } = readMarker(file)
  if (!validId(id)) throw retry()
  return id
}

// Every file under a folder, with its path inside it ('/' between parts); a repository's .git and
// Obsidian's trash stay out.
// `all`: Documentos' own folders (.trash, .versions, .private) come along: they hold files that matter.
function walk(dir: string, all = false): { rel: string; path: string }[] {
  const out: { rel: string; path: string }[] = []
  if (!existsSync(dir)) return out
  const go = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.DS_Store' || (!all && (e.name === '.git' || e.name === '.trash'))) continue
      const p = join(d, e.name)
      if (e.isDirectory()) go(p)
      else if (e.isFile()) out.push({ rel: relative(dir, p).split(sep).join('/'), path: p })
    }
  }
  go(dir)
  return out
}

// What a database holds, for the summary shown before restoring.
function counts(file: string): Pick<BackupSummary, 'schema' | 'agents' | 'channels' | 'messages' | 'memories' | 'workspace'> {
  const d = new DatabaseSync(file, { readOnly: true })
  try {
    const n = (sql: string): number => {
      try {
        return Number((d.prepare(sql).get() as { n: number } | undefined)?.n ?? 0)
      } catch {
        return 0
      }
    }
    let workspace = ''
    try {
      const r = d.prepare("SELECT value FROM settings WHERE key = 'workspaceName'").get() as { value: string } | undefined
      workspace = r ? String(JSON.parse(r.value) ?? '') : ''
    } catch {}
    return {
      schema: n('SELECT user_version AS n FROM pragma_user_version'),
      agents: n("SELECT count(*) AS n FROM agents WHERE archived = 0 AND (kind IS NULL OR kind <> 'tuca')"),
      channels: n("SELECT count(*) AS n FROM conversations WHERE kind = 'channel'"),
      messages: n('SELECT count(*) AS n FROM messages'),
      memories: n('SELECT count(*) AS n FROM memories'),
      workspace
    }
  } finally {
    d.close()
  }
}

// A consistent copy of a SQLite file that may be open elsewhere (the wiki's index).
function snapshot(file: string, to: string): void {
  const d = new DatabaseSync(file, { readOnly: true })
  try {
    d.exec(`VACUUM INTO '${to.replace(/'/g, "''")}'`)
  } finally {
    d.close()
  }
}

// The backup: Settings › Geral › Exportar tudo. `out` is the .zip to write.
export function writeBackup(p: { db: Db; dataDir: string; wikiDir: string; wikiIndex: string; docsDir?: string; docsIndex?: string; trajectoryIndex?: string; out: string; app: string }, limits = RESTORE_LIMITS): BackupSummary {
  const staging = join(p.dataDir, 'backups')
  mkdirSync(staging, { recursive: true, mode: 0o700 })
  const dbCopy = join(staging, `.export-${randomUUID()}.db`)
  const wikiCopy = join(staging, `.export-${randomUUID()}-wiki.db`)
  const docsCopy = join(staging, `.export-${randomUUID()}-docs.db`)
  const trajectoryCopy = join(staging, `.export-${randomUUID()}-trajectory.db`)
  const temp = p.out + '.' + randomUUID() + '.tmp'
  const zip = new ZipWriter(temp)
  let closed = false
  try {
    p.db.backupTo(dbCopy)
    const pages = walk(p.wikiDir)
    const files = walk(join(p.dataDir, 'artifacts')).sort((a, b) => statSync(b.path).mtimeMs - statSync(a.path).mtimeMs)
    const summary: BackupSummary = {
      version: 1, madeAt: Date.now(), app: p.app, ...counts(dbCopy),
      wikiPages: pages.filter((f) => f.rel.endsWith('.md')).length, files: 0, filesLeftOut: 0
    }
    // Reserve the largest possible manifest, including both of its ZIP headers.
    const manifestBytes = Buffer.byteLength(JSON.stringify({ ...summary, files: files.length, filesLeftOut: files.length }, null, 2))
    const tooBig = (): Error => new Error(L('core.restore.backupTooLarge'))
    if (manifestBytes > Math.min(MAX_MANIFEST, limits.file)) throw tooBig()
    const budget = BUDGET - entryBytes(MANIFEST, manifestBytes)
    let expanded = manifestBytes
    let entries = 1
    const add = (name: string, path: string, optional = false): boolean => {
      const fits = (size: number): boolean => entries < MAX_ENTRIES && size <= limits.file && expanded + size <= limits.total && zip.sizeWith(name, size) <= budget
      // A file can grow while the workspace is open. Check the actual bytes too.
      if (fits(statSync(path).size)) {
        const bytes = readFileSync(path)
        if (fits(bytes.length)) {
          zip.add(name, bytes)
          expanded += bytes.length
          entries++
          return true
        }
      }
      if (!optional) throw tooBig()
      return false
    }
    add('tucano.db', dbCopy)
    for (const f of pages) add(`wiki/${f.rel}`, f.path)
    if (existsSync(p.wikiIndex)) {
      snapshot(p.wikiIndex, wikiCopy)
      add('wiki.db', wikiCopy)
    }
    // The document index must travel with its files, versions and trash.
    if (p.docsIndex && existsSync(p.docsIndex)) {
      snapshot(p.docsIndex, docsCopy)
      add('docs.db', docsCopy)
    }
    if (p.docsDir) for (const f of walk(p.docsDir, true)) add(`documents/${f.rel}`, f.path)
    if (p.trajectoryIndex && existsSync(p.trajectoryIndex)) {
      snapshot(p.trajectoryIndex, trajectoryCopy)
      add('trajectory.db', trajectoryCopy)
    }
    for (const f of files) {
      if (add(`artifacts/${f.rel}`, f.path, true)) summary.files++
      else summary.filesLeftOut++
    }
    zip.add(MANIFEST, Buffer.from(JSON.stringify(summary, null, 2)))
    zip.close()
    closed = true
    renameSync(temp, p.out)
    return summary
  } finally {
    if (!closed) zip.abort()
    rmSync(temp, { force: true })
    rmSync(dbCopy, { force: true })
    rmSync(wikiCopy, { force: true })
    rmSync(docsCopy, { force: true })
    rmSync(trajectoryCopy, { force: true })
  }
}

const isSqlite = (file: string): boolean => {
  const head = Buffer.alloc(16)
  let fd: number | undefined
  try {
    fd = openSync(file, 'r')
    readSync(fd, head, 0, 16, 0)
    return head.toString('latin1') === 'SQLite format 3\0'
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

// Step 1, on the server: the uploaded file, checked and unpacked apart. A newer database than this
// server reads is refused (the server is updated first); nothing of what's running is touched.
export function stageRestore(p: { file: string; dataDir: string; schemaMax: number; app: string }): RestorePreview {
  const dir = restoreDir(p.dataDir)
  const restoreId = randomUUID()
  const incoming = incomingDir(dir, restoreId)
  try {
    if (locked(dir)) throw retry()
    mkdirSync(incoming, { recursive: true, mode: 0o700 })
    let manifest: Partial<BackupSummary> = {}
    const databaseOnly = isSqlite(p.file)
    if (databaseOnly) {
      // A daily backup (backups/tucano-….db): the database alone.
      renameSync(p.file, join(incoming, 'tucano.db'))
    } else {
      const zip = zipFromFile(p.file)
      try {
        const m = zip.read(MANIFEST, MAX_MANIFEST)
        if (!m || !zip.entries.has('tucano.db'))
          throw new Error(L('core.restore.thatFileIsntATucanoBackup'))
        manifest = JSON.parse(m.toString('utf8')) as Partial<BackupSummary>
        extractZip(zip, incoming, RESTORE_LIMITS)
      } finally {
        zip.close()
      }
    }
    const db = join(incoming, 'tucano.db')
    for (const name of ['tucano.db', 'wiki.db', 'docs.db', 'trajectory.db']) {
      const file = join(incoming, name)
      if (name !== 'tucano.db' && !existsSync(file)) continue
      const check = new DatabaseSync(file, { readOnly: true })
      try {
        if (check.prepare('PRAGMA quick_check').get()?.['quick_check'] !== 'ok') throw new Error()
      } catch {
        throw new Error(L('core.restore.thatBackupsDatabaseIsCorrupted'))
      } finally {
        check.close()
      }
    }
    const c = counts(db)
    if (c.schema > p.schemaMax)
      throw new Error(
        L('core.restore.thatBackupIsFromANewerTucano', { hasApp: !!manifest.app, app: manifest.app, hasApp2: !!p.app, app2: p.app })
      )
    // Every schema, including the first, has these tables. quick_check alone
    // would also accept a perfectly healthy database from a different app.
    const source = new DatabaseSync(db, { readOnly: true })
    try {
      const tables = source.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('settings', 'agents', 'conversations', 'messages')").get()
      if (!c.schema || tables?.['n'] !== 4) throw new Error(L('core.restore.thatFileIsntATucanoBackup'))
    } finally {
      source.close()
    }
    const pages = walk(join(incoming, 'wiki'))
    const summary: RestorePreview = {
      restoreId,
      databaseOnly,
      version: 1,
      madeAt: manifest.madeAt ?? statSync(db).mtimeMs,
      app: manifest.app ?? '',
      ...c,
      wikiPages: pages.filter((f) => f.rel.endsWith('.md')).length,
      files: walk(join(incoming, 'artifacts')).length,
      filesLeftOut: manifest.filesLeftOut ?? 0
    }
    // Publish only after validation. A failed upload leaves the previous preview usable.
    writeMarker(join(dir, 'preview.json'), { id: restoreId, parts: partsIn(incoming) })
    // The preview marker now points to the new file. A cleanup failure must not invalidate it.
    try {
      for (const name of readdirSync(dir)) {
        if (name.startsWith('incoming-') && validId(name.slice(9)) && name !== 'incoming-' + restoreId) {
          rmSync(join(dir, name), { recursive: true, force: true })
        }
      }
    } catch (error) {
      console.warn('[restore] could not remove a superseded preview', error)
    }
    return summary
  } catch (e) {
    rmSync(incoming, { recursive: true, force: true })
    throw e
  } finally {
    rmSync(p.file, { force: true })
  }
}

export function staged(dataDir: string): boolean {
  const dir = restoreDir(dataDir)
  const id = previewId(dir)
  return !!id && existsSync(join(incomingDir(dir, id), 'tucano.db'))
}

function checkedPreview(dir: string, id: string): string {
  if (locked(dir) || !validId(id) || previewId(dir) !== id || !existsSync(join(incomingDir(dir, id), 'tucano.db'))) throw retry()
  return join(dir, 'preview.json')
}

export function markRestoreReady(dataDir: string, id: string): void {
  const dir = restoreDir(dataDir)
  renameSync(checkedPreview(dir, id), join(dir, 'ready.json'))
}

export function cancelRestore(dataDir: string, id: string): void {
  const dir = restoreDir(dataDir)
  rmSync(checkedPreview(dir, id))
  rmSync(incomingDir(dir, id), { recursive: true, force: true })
}

function moveParts(names: string[], from: string, to: string): void {
  for (const name of names) {
    const source = join(from, name)
    const target = join(to, name)
    // Exactly one side must exist. Never overwrite a saved copy on a retry.
    if (existsSync(target)) {
      if (existsSync(source)) throw retry()
    } else {
      renameSync(source, target)
    }
  }
}

function inventory(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((name) => PARTS.includes(name))) throw retry()
  return value
}

// Each phase is published before its first move. At restart, the same inventory and
// destination are used until finishRestore commits adoption of the new database.
export function applyRestore(dataDir: string): boolean {
  const dir = restoreDir(dataDir)
  const ready = join(dir, 'ready.json')
  const finish = join(dir, 'finish.json')
  if (!existsSync(ready)) return false
  if (existsSync(finish)) throw retry()
  const plan = readMarker(ready)
  // A restore confirmed on the previous version has only a timestamp and one incoming folder.
  const legacy = plan.legacy === true || (plan.id === undefined && typeof plan.at === 'number')
  const id = legacy && !plan.id ? randomUUID() : plan.id
  if (!validId(id)) throw retry()
  const incoming = legacy ? join(dir, 'incoming') : incomingDir(dir, id)
  // Confirmed on the previous version with nothing left to install, and nothing moved yet: as that
  // version did, it's dropped and the server starts as it was, instead of failing at every start.
  if (legacy && plan.old === undefined && !existsSync(join(incoming, 'tucano.db'))) {
    rmSync(ready, { force: true })
    rmSync(incoming, { recursive: true, force: true })
    return false
  }
  const parts = inventory(plan.parts ?? (legacy ? partsIn(incoming) : undefined))
  if (!parts.includes('tucano.db')) throw retry()
  const before = join(dir, 'before-' + id)
  const old = plan.old === undefined ? partsIn(dataDir) : inventory(plan.old)
  const state = { id, legacy, parts, old, before }
  if (plan.installing !== undefined && (plan.installing !== true || plan.old === undefined)) throw retry()
  if (!plan.installing) {
    if (parts.some((name) => !existsSync(join(incoming, name)))) throw retry()
    if (plan.old === undefined) writeMarker(ready, state)
    mkdirSync(before, { recursive: true, mode: 0o700 })
    moveParts(old, dataDir, before)
    writeMarker(ready, { ...state, installing: true })
  }
  moveParts(parts, incoming, dataDir)
  renameSync(ready, finish)
  return true
}

// Step 3, once the core has opened the restored database (and brought it up to this version).
export function finishRestore(db: Db, dataDir: string): number | undefined {
  const dir = restoreDir(dataDir)
  const file = join(dir, 'finish.json')
  if (!existsSync(file)) return undefined
  const { before, id, old, legacy } = readMarker(file)
  if (typeof before !== 'string' || dirname(before) !== dir || !basename(before).startsWith('before-')) throw retry()
  if (id !== undefined && (!validId(id) || before !== join(dir, 'before-' + id))) throw retry()
  const previous = join(before, 'tucano.db')
  if (old !== undefined && inventory(old).includes('tucano.db') && !existsSync(previous)) throw retry()
  const routines = db.adoptRestore(id ?? basename(before), existsSync(previous) ? previous : undefined)
  rmSync(file)
  // Keep the last known-good rollback until adoption succeeded. Legacy restores may
  // have split an earlier snapshot, so leave those directories alone on upgrade.
  if (id && !legacy) {
    try {
      for (const name of readdirSync(dir)) {
        const older = name.startsWith('before-') && validId(name.slice(7)) && join(dir, name) !== before
        if (older || name === 'incoming-' + id) rmSync(join(dir, name), { recursive: true, force: true })
      }
    } catch (error) {
      console.warn('[restore] could not remove old restore files', error)
    }
  }
  return routines
}
