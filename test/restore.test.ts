import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import { Db, MIGRATIONS } from '../src/core/db'
import { applyRestore, cancelRestore, finishRestore, markRestoreReady, stageRestore, staged, writeBackup } from '../src/core/restore'
import { initializeWorkspace } from '../src/core/seed'
import { TrajectoryIndex } from '../src/core/trajectory-db'
import { zipFromBuffer, zipFromFile } from '../src/core/zip'
import { ZipWriter } from '../src/core/zip-write'

const fault = vi.hoisted(() => ({ after: 0 }))
vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync(from: string, to: string) {
      fs.renameSync(from, to)
      if (fault.after && --fault.after === 0) throw new Error('interrupted')
    }
  }
})

const dirs: string[] = []
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'tucano-restore-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  fault.after = 0
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const raw = (file: string): DatabaseSync => new DatabaseSync(file)
const one = <T = Record<string, unknown>>(d: DatabaseSync, sql: string, ...args: (string | number)[]): T => d.prepare(sql).get(...args) as T
const all = <T = Record<string, unknown>>(d: DatabaseSync, sql: string): T[] => d.prepare(sql).all() as T[]

it('writes a .zip that the reader takes back, stored and deflated, with UTF-8 names', () => {
  const d = tmp()
  const file = join(d, 'a.zip')
  const z = new ZipWriter(file)
  const text = Buffer.from('olá, tucano '.repeat(500))
  const noise = Buffer.from(Array.from({ length: 2000 }, (_, i) => (i * 7919) % 251))
  z.add('páginas/Decisões.md', text)
  z.add('bin', noise)
  z.add('vazio', Buffer.alloc(0))
  z.close()
  const zip = zipFromFile(file)
  expect([...zip.entries.keys()]).toEqual(['páginas/Decisões.md', 'bin', 'vazio'])
  expect(zip.entries.get('páginas/Decisões.md')!.method).toBe(8)
  expect(zip.read('páginas/Decisões.md', 1e6)!.equals(text)).toBe(true)
  expect(zip.read('bin', 1e6)!.equals(noise)).toBe(true)
  expect(zip.read('vazio', 1e6)!.length).toBe(0)
  zip.close()
})

// A computer's Tucano with what only works there, and a server's with its own logins.
function desktop(dir: string): Db {
  const db = new Db(join(dir, 'tucano.db'))
  initializeWorkspace(db, { TUCANO_FAKE_ENGINES: '1', TUCANO_SEED: '1' })
  db.setSettings({ wikiDir: '/Users/ana/Obsidian', telegram: { chatId: 1 } as never, accounts: [{ id: 'a1', engine: 'claude', label: 'Work' }] as never, harnesses: ['cursor'] as never })
  db.close()
  const d = raw(join(dir, 'tucano.db'))
  const agent = one<{ id: string }>(d, "SELECT id FROM agents WHERE kind IS NULL OR kind <> 'tuca' LIMIT 1").id
  const conv = one<{ id: string }>(d, "SELECT id FROM conversations WHERE kind = 'channel' LIMIT 1").id
  d.prepare("UPDATE agents SET computer = 1, computer_kind = 'mac', apps = '[{\"app\":\"Notes\"}]', folders = '[{\"path\":\"/Users/ana/x\"}]', account = 'a1' WHERE id = ?").run(agent)
  d.prepare("INSERT INTO routines (id, name, agent_id, conversation_id, prompt, days, time, enabled, created_at) VALUES ('r1', 'Resumo', ?, ?, 'resuma', '[1]', '09:00', 1, 1)").run(agent, conv)
  d.prepare("INSERT INTO secrets (key, value) VALUES ('connector:x:token', 'sealed-on-the-mac')").run()
  d.prepare("INSERT INTO person_keys (hash, person_id, label, created_at) VALUES ('mac-phone', (SELECT id FROM people WHERE role = 'owner'), 'iPhone', 1)").run()
  d.close()
  mkdirSync(join(dir, 'wiki', 'Projetos'), { recursive: true })
  writeFileSync(join(dir, 'wiki', 'Projetos', 'Checkout.md'), '# Checkout\n')
  mkdirSync(join(dir, 'wiki', '.git'), { recursive: true })
  writeFileSync(join(dir, 'wiki', '.git', 'HEAD'), 'ref')
  const w = raw(join(dir, 'wiki.db'))
  w.exec('CREATE TABLE pages (title TEXT); INSERT INTO pages VALUES (\'Checkout\')')
  w.close()
  mkdirSync(join(dir, 'artifacts', 'art1'), { recursive: true })
  writeFileSync(join(dir, 'artifacts', 'art1', 'grafico.png'), Buffer.from([1, 2, 3]))
  return new Db(join(dir, 'tucano.db'))
}

function server(dir: string): void {
  const db = new Db(join(dir, 'tucano.db'))
  db.setSettings({ harnesses: ['claude'] as never })
  db.close()
  const d = raw(join(dir, 'tucano.db'))
  d.prepare("INSERT INTO person_keys (hash, person_id, label, created_at) VALUES ('browser-key', (SELECT id FROM people WHERE role = 'owner'), 'Chrome', 2)").run()
  d.prepare("INSERT INTO secrets (key, value) VALUES ('push:keys', 'sealed-on-the-server')").run()
  d.close()
  mkdirSync(join(dir, 'wiki'), { recursive: true })
  writeFileSync(join(dir, 'wiki', 'Old.md'), 'old')
}

it("takes a computer's Tucano to a server whole, keeping the server's logins", () => {
  const mac = tmp()
  const srv = tmp()
  const db = desktop(mac)
  const out = join(mac, 'Tucano-backup.zip')
  const made = writeBackup({ db, dataDir: mac, wikiDir: join(mac, 'wiki'), wikiIndex: join(mac, 'wiki.db'), out, app: '0.2.26' })
  db.close()
  expect(made).toMatchObject({ version: 1, app: '0.2.26', wikiPages: 1, files: 1, filesLeftOut: 0, schema: MIGRATIONS.length })
  expect(made.agents).toBeGreaterThan(0)
  const archive = zipFromFile(out)
  const names = [...archive.entries.keys()]
  archive.close()
  expect(names).toContain('wiki/Projetos/Checkout.md')
  expect(names).toContain('artifacts/art1/grafico.png')
  expect(names).toContain('wiki.db')
  expect(names.some((n) => n.includes('.git'))).toBe(false)

  server(srv)
  mkdirSync(join(srv, 'uploads'))
  const up = join(srv, 'uploads', 'x-Tucano-backup.zip')
  writeFileSync(up, readFileSync(out))
  const found = stageRestore({ file: up, dataDir: srv, schemaMax: MIGRATIONS.length, app: '0.2.26' })
  expect(found).toMatchObject({ databaseOnly: false, agents: made.agents, messages: made.messages, wikiPages: 1, files: 1, app: '0.2.26' })
  expect(existsSync(up)).toBe(false) // the upload goes once read
  expect(staged(srv)).toBe(true)
  // Checked but not confirmed: a start changes nothing.
  expect(applyRestore(srv)).toBe(false)
  markRestoreReady(srv, found.restoreId)
  expect(applyRestore(srv)).toBe(true)
  expect(existsSync(join(srv, 'wiki', 'Projetos', 'Checkout.md'))).toBe(true)
  expect(existsSync(join(srv, 'wiki', 'Old.md'))).toBe(false)
  expect(existsSync(join(srv, 'artifacts', 'art1', 'grafico.png'))).toBe(true)
  const before = readdirSync(join(srv, 'restore')).filter((f) => f.startsWith('before-'))
  expect(before).toHaveLength(1)
  expect(existsSync(join(srv, 'restore', before[0]!, 'wiki', 'Old.md'))).toBe(true)

  const restored = new Db(join(srv, 'tucano.db'))
  expect(finishRestore(restored, srv)).toBe(1)
  expect(finishRestore(restored, srv)).toBeUndefined() // once
  const owner = restored.ownerId()
  restored.close()
  const d = raw(join(srv, 'tucano.db'))
  // Whoever restored stays signed in; the computer's phone key doesn't come.
  expect(all(d, 'SELECT hash, person_id FROM person_keys')).toEqual([{ hash: 'browser-key', person_id: owner }])
  expect(all(d, 'SELECT key, value FROM secrets')).toEqual([{ key: 'push:keys', value: 'sealed-on-the-server' }])
  const settings = Object.fromEntries(all<{ key: string; value: string }>(d, 'SELECT key, value FROM settings').map((r) => [r.key, JSON.parse(r.value)]))
  expect(settings['harnesses']).toEqual(['claude'])
  expect(settings['wikiDir']).toBeUndefined()
  expect(settings['accounts']).toBeUndefined()
  expect(settings['telegram']).toBeUndefined()
  expect(all(d, 'SELECT enabled FROM routines')).toEqual([{ enabled: 0 }])
  const a = one<Record<string, unknown>>(d, "SELECT computer, apps, folders, account FROM agents WHERE computer_kind = 'mac'")
  expect(a).toEqual({ computer: 0, apps: '[]', folders: '[]', account: null })
  expect(one<{ n: number }>(d, 'SELECT count(*) AS n FROM messages').n).toBe(made.messages)
  expect(one<{ value: string }>(d, "SELECT value FROM meta WHERE key = 'restoredRoutines'").value).toBe('1')
  d.close()
})

it('carries the Trajectory database, notes and all, into a restore', () => {
  const mac = tmp()
  const srv = tmp()
  const db = desktop(mac)
  // A note is what has to outlive a restore: it is written once and never rebuilt from the reply.
  const index = new TrajectoryIndex(join(mac, 'trajectory.db'))
  const node = index.putNode({ key: 'reply:m1', kind: 'reply', conversationId: 'c1', messageId: 'm1', agentId: 'a1', title: 'Lia', status: 'done', at: 1 })
  index.putBlob(node.id, '{"text":"no canal"}', 16, false)
  index.putNote({ id: 'note-1', nodeId: node.id, personId: 'p1', text: 'conferir isso', at: 2, editedAt: null })
  index.close()

  const out = join(mac, 'Tucano-backup.zip')
  writeBackup({ db, dataDir: mac, wikiDir: join(mac, 'wiki'), wikiIndex: join(mac, 'wiki.db'), trajectoryIndex: join(mac, 'trajectory.db'), out, app: '0.2.26' })
  db.close()
  const archive = zipFromFile(out)
  expect([...archive.entries.keys()]).toContain('trajectory.db')
  archive.close()

  server(srv)
  mkdirSync(join(srv, 'uploads'))
  const up = join(srv, 'uploads', 'x-Tucano-backup.zip')
  writeFileSync(up, readFileSync(out))
  const found = stageRestore({ file: up, dataDir: srv, schemaMax: MIGRATIONS.length, app: '0.2.26' })
  markRestoreReady(srv, found.restoreId)
  expect(applyRestore(srv)).toBe(true)

  const restored = new TrajectoryIndex(join(srv, 'trajectory.db'))
  expect(restored.nodeByKey('reply:m1')).toMatchObject({ title: 'Lia' })
  expect(restored.notes({}).notes).toMatchObject([{ id: 'note-1', text: 'conferir isso' }])
  restored.close()
})

it("refuses a backup from a newer Tucano than the server's, and a file that isn't one", () => {
  const srv = tmp()
  mkdirSync(join(srv, 'uploads'))
  const newer = join(srv, 'uploads', 'newer.db')
  const d = raw(newer)
  d.exec(`CREATE TABLE t (x); PRAGMA user_version = ${MIGRATIONS.length + 1}`)
  d.close()
  expect(() => stageRestore({ file: newer, dataDir: srv, schemaMax: MIGRATIONS.length, app: '0.2.21' })).toThrow(/mais nova|newer/)
  expect(staged(srv)).toBe(false)

  const other = join(srv, 'uploads', 'fotos.zip')
  const z = new ZipWriter(other)
  z.add('foto.jpg', Buffer.from([1]))
  z.close()
  expect(() => stageRestore({ file: other, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })).toThrow(/backup/)
  expect(staged(srv)).toBe(false)
})

it("takes a daily backup's .db alone", () => {
  const mac = tmp()
  const srv = tmp()
  const db = desktop(mac)
  mkdirSync(join(srv, 'uploads'))
  const up = join(srv, 'uploads', 'tucano-2026-11-10-08-00.db')
  db.backupTo(up)
  db.close()
  const found = stageRestore({ file: up, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })
  expect(found.agents).toBeGreaterThan(0)
  expect(found.databaseOnly).toBe(true)
  expect(found.wikiPages).toBe(0)
  markRestoreReady(srv, found.restoreId)
  expect(applyRestore(srv)).toBe(true)
  const restored = new Db(join(srv, 'tucano.db'))
  expect(finishRestore(restored, srv)).toBe(1)
  expect(restored.agents().length).toBeGreaterThan(0)
  restored.close()
})

function stage(srv: string, name: string) {
  const file = join(srv, name + '.db')
  const db = new Db(file)
  db.setMeta('sample', name)
  db.close()
  return stageRestore({ file, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })
}

it('only confirms or cancels the current preview and freezes it on confirmation', () => {
  const srv = tmp()
  server(srv)
  const a = stage(srv, 'A')
  const b = stage(srv, 'B')
  expect(() => markRestoreReady(srv, a.restoreId)).toThrow()
  expect(() => cancelRestore(srv, a.restoreId)).toThrow()
  markRestoreReady(srv, b.restoreId)
  expect(() => stage(srv, 'C')).toThrow()
  expect(() => cancelRestore(srv, b.restoreId)).toThrow()
  expect(applyRestore(srv)).toBe(true)
  const restored = new Db(join(srv, 'tucano.db'))
  expect(restored.meta('sample')).toBe('B')
  restored.close()
})

it('keeps the checked file when checking a different upload fails', () => {
  const srv = tmp()
  const a = stage(srv, 'A')
  const bad = join(srv, 'broken.zip')
  writeFileSync(bad, 'broken')
  expect(() => stageRestore({ file: bad, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })).toThrow()
  expect(staged(srv)).toBe(true)
  cancelRestore(srv, a.restoreId)
  expect(staged(srv)).toBe(false)
})

// Interrupt after each consecutive rename, including the transitions between phases.
it('resumes every file move with one complete previous workspace and one complete restored workspace', () => {
  const mac = tmp()
  const db = desktop(mac)
  const out = join(mac, 'backup.zip')
  const docsDir = join(mac, 'documents')
  mkdirSync(docsDir)
  writeFileSync(join(docsDir, 'doc.txt'), 'new')
  writeBackup({ db, dataDir: mac, wikiDir: join(mac, 'wiki'), wikiIndex: join(mac, 'wiki.db'), docsDir, out, app: '' })
  db.close()
  let interrupted = 0
  for (let step = 1; step <= 30; step++) {
    const srv = tmp()
    server(srv)
    mkdirSync(join(srv, 'documents'))
    writeFileSync(join(srv, 'documents', 'doc.txt'), 'old')
    const file = join(srv, 'upload.zip')
    writeFileSync(file, readFileSync(out))
    const found = stageRestore({ file, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })
    markRestoreReady(srv, found.restoreId)
    fault.after = step
    try {
      applyRestore(srv)
    } catch (e) {
      expect(String(e)).toContain('interrupted')
      interrupted++
      applyRestore(srv)
    } finally {
      fault.after = 0
    }
    const restored = new Db(join(srv, 'tucano.db'))
    expect(finishRestore(restored, srv), 'step ' + step).toBe(1)
    expect(finishRestore(restored, srv)).toBeUndefined()
    restored.close()
    expect(readFileSync(join(srv, 'documents', 'doc.txt'), 'utf8')).toBe('new')
    expect(existsSync(join(srv, 'wiki', 'Projetos', 'Checkout.md'))).toBe(true)
    expect(existsSync(join(srv, 'artifacts', 'art1', 'grafico.png'))).toBe(true)
    const snapshots = readdirSync(join(srv, 'restore')).filter((f) => f.startsWith('before-'))
    expect(snapshots).toHaveLength(1)
    const before = join(srv, 'restore', snapshots[0]!)
    expect(existsSync(join(before, 'tucano.db'))).toBe(true)
    expect(readFileSync(join(before, 'documents', 'doc.txt'), 'utf8')).toBe('old')
    expect(existsSync(join(before, 'wiki', 'Old.md'))).toBe(true)
    const check = raw(join(srv, 'tucano.db'))
    expect(all(check, 'SELECT hash FROM person_keys')).toEqual([{ hash: 'browser-key' }])
    check.close()
    if (step > interrupted) break
  }
  expect(interrupted).toBeGreaterThanOrEqual(8)
}, 30_000)

it.each([false, true])('rejects an entry whose CRC no longer matches (deflate=%s)', (compress) => {
  const file = join(tmp(), 'a.zip')
  const z = new ZipWriter(file)
  z.add('a', Buffer.from('abc'.repeat(100)), compress)
  z.close()
  const bytes = readFileSync(file)
  const offset = bytes.indexOf(Buffer.from([0x50, 0x4b, 1, 2]))
  bytes.writeUInt32LE(0, offset + 16)
  expect(() => zipFromBuffer(bytes).read('a', 500)).toThrow()
})

it('keeps oversized artifacts out, but refuses to silently omit a document or a version', () => {
  const dataDir = tmp()
  const db = new Db(join(dataDir, 'tucano.db'))
  const docsDir = join(dataDir, 'documents')
  const args = { db, dataDir, docsDir, wikiDir: join(dataDir, 'wiki'), wikiIndex: join(dataDir, 'wiki.db'), out: join(dataDir, 'backup.zip'), app: '' }
  const limits = { file: 2_000_000, total: 3_000_000 }
  mkdirSync(join(dataDir, 'artifacts'))
  writeFileSync(join(dataDir, 'artifacts', 'large'), Buffer.alloc(limits.file + 1))
  expect(writeBackup(args, limits).filesLeftOut).toBe(1)
  const found = stageRestore({ file: args.out, dataDir: tmp(), schemaMax: MIGRATIONS.length, app: '' })
  expect(found.filesLeftOut).toBe(1)
  mkdirSync(join(docsDir, '.versions'), { recursive: true })
  writeFileSync(join(docsDir, '.versions', '1-test.txt'), Buffer.alloc(limits.file + 1))
  expect(() => writeBackup(args, limits)).toThrow()
  expect(existsSync(args.out)).toBe(false)
  writeFileSync(join(docsDir, '.versions', '1-test.txt'), Buffer.alloc(1_600_000))
  writeFileSync(join(docsDir, 'test.txt'), Buffer.alloc(1_600_000))
  expect(() => writeBackup(args, limits)).toThrow()
  expect(existsSync(args.out)).toBe(false)
  db.close()
})

it('does not replace a server with an unrelated but healthy SQLite file', () => {
  const srv = tmp()
  const file = join(srv, 'other.db')
  const unrelated = raw(file)
  unrelated.exec('CREATE TABLE sample (x); PRAGMA user_version = 1')
  unrelated.close()
  expect(() => stageRestore({ file, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })).toThrow()
  expect(staged(srv)).toBe(false)
})

it('resumes after the adoption commit without disabling routines or replacing server settings again', () => {
  const srv = tmp()
  server(srv)
  const source = desktop(tmp())
  const file = join(srv, 'backup.db')
  source.backupTo(file)
  source.close()
  const { restoreId } = stageRestore({ file, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })
  markRestoreReady(srv, restoreId)
  applyRestore(srv)
  const finish = join(srv, 'restore', 'finish.json')
  const marker = readFileSync(finish)
  const db = new Db(join(srv, 'tucano.db'))
  expect(finishRestore(db, srv)).toBe(1)
  const at = db.meta('restoredAt')
  writeFileSync(finish, marker)
  expect(finishRestore(db, srv)).toBe(1)
  expect(db.meta('restoredAt')).toBe(at)
  expect(db.meta('restoredRoutines')).toBe('1')
  db.close()
})

it('takes a restore already confirmed by the previous version', () => {
  const srv = tmp()
  server(srv)
  const dir = join(srv, 'restore')
  const incoming = join(dir, 'incoming')
  mkdirSync(incoming, { recursive: true })
  desktop(incoming).close()
  writeFileSync(join(dir, 'ready.json'), JSON.stringify({ at: Date.now() }))
  expect(applyRestore(srv)).toBe(true)
  const db = new Db(join(srv, 'tucano.db'))
  expect(finishRestore(db, srv)).toBe(1)
  db.close()
})

it('drops a restore confirmed by the previous version whose upload is gone, and starts as before', () => {
  const srv = tmp()
  server(srv)
  const dir = join(srv, 'restore')
  mkdirSync(join(dir, 'incoming'), { recursive: true })
  writeFileSync(join(dir, 'ready.json'), JSON.stringify({ at: Date.now() }))
  expect(applyRestore(srv)).toBe(false)
  expect(existsSync(join(dir, 'ready.json'))).toBe(false)
  expect(existsSync(join(dir, 'incoming'))).toBe(false)
  expect(existsSync(join(srv, 'tucano.db'))).toBe(true)
})

it('rolls back adoption on a database error, retaining the marker and both snapshots for retry', () => {
  const srv = tmp()
  server(srv)
  const source = desktop(tmp())
  const file = join(srv, 'backup.db')
  source.backupTo(file)
  source.close()
  const { restoreId } = stageRestore({ file, dataDir: srv, schemaMax: MIGRATIONS.length, app: '' })
  markRestoreReady(srv, restoreId)
  applyRestore(srv)
  const live = join(srv, 'tucano.db')
  const db = new Db(live)
  const check = raw(live)
  check.exec("CREATE TRIGGER fail_restore BEFORE INSERT ON meta WHEN NEW.key = 'restoreId' BEGIN SELECT RAISE(ABORT, 'interrupted'); END")
  expect(() => finishRestore(db, srv)).toThrow(/interrupted/)
  expect(existsSync(join(srv, 'restore', 'finish.json'))).toBe(true)
  expect(all(check, 'SELECT enabled FROM routines')).toEqual([{ enabled: 1 }])
  expect(all(check, 'SELECT hash FROM person_keys')).toEqual([{ hash: 'mac-phone' }])
  check.exec('DROP TRIGGER fail_restore')
  expect(finishRestore(db, srv)).toBe(1)
  expect(all(check, 'SELECT hash FROM person_keys')).toEqual([{ hash: 'browser-key' }])
  check.close()
  db.close()
})

it('does not report success for a stored entry whose declared length differs from the actual bytes', () => {
  const file = join(tmp(), 'wrong-length.zip')
  const z = new ZipWriter(file)
  z.add('a', Buffer.from('abc'), false)
  z.close()
  const bytes = readFileSync(file)
  const offset = bytes.indexOf(Buffer.from([0x50, 0x4b, 1, 2]))
  bytes.writeUInt32LE(2, offset + 24)
  expect(() => zipFromBuffer(bytes).read('a', 10)).toThrow()
})
