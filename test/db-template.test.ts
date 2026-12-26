// The tests' databases start as copies of the run's first one (TUCANO_DB_TEMPLATES, src/core/db.ts).
// A copy has to be what the migrations make, or every other test would be reading a different schema.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'

import { Db, MIGRATIONS } from '../src/core/db'

afterEach(() => vi.unstubAllEnvs())

const folder = (): string => mkdtempSync(join(tmpdir(), 'db-template-'))

// Everything in the file: each table, index and trigger with its statement, and every row.
function dump(file: string): { schema: unknown[]; rows: Record<string, unknown[]>; version: unknown } {
  const d = new DatabaseSync(file, { readOnly: true })
  try {
    const schema = d.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()
    const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name)
    return { schema, rows: Object.fromEntries(tables.map((t) => [t, d.prepare(`SELECT * FROM "${t}"`).all()])), version: d.prepare('PRAGMA user_version').get() }
  } finally {
    d.close()
  }
}

const make = (templates: string | undefined, file = join(folder(), 'test.db')): string => {
  vi.stubEnv('TUCANO_DB_TEMPLATES', templates)
  const db = new Db(file)
  expect(db.created).toBe(true)
  db.close()
  return file
}

const ownerId = (file: string): unknown => (dump(file).rows['people'] as { id: string }[])[0]!.id
// Without the owner's id, the one value the migrations make at random.
const settled = (file: string): ReturnType<typeof dump> => {
  const all = dump(file)
  return { ...all, rows: { ...all.rows, people: (all.rows['people'] as { id: string }[]).map((p) => ({ ...p, id: '' })) } }
}

it('a copy is what the migrations make, with an owner of its own', () => {
  const templates = folder()
  const first = make(templates) // runs the migrations and leaves the template
  expect(readdirSync(templates).filter((f) => /^schema-[0-9a-f]{12}\.db$/.test(f))).toHaveLength(1)
  const copy = make(templates)
  const other = make(templates)
  const migrated = make(undefined)

  // Two databases that both ran the migrations differ only in the owner's id. If this fails, a new
  // migration makes something else at random, and the copy (Db's constructor) has to make it again too.
  expect(settled(first)).toEqual(settled(migrated))
  expect(settled(copy)).toEqual(settled(migrated))
  expect((dump(copy).version as { user_version: number }).user_version).toBe(MIGRATIONS.length)
  expect(new Set([first, copy, other, migrated].map(ownerId)).size).toBe(4)
})

it('works in memory too, each database on its own', () => {
  const templates = folder()
  make(templates)
  const [a, b] = [new Db(':memory:'), new Db(':memory:')]
  a.createConversation({ id: 'c', kind: 'channel', name: 'c', members: [] })
  expect(a.conversation('c')).toBeTruthy()
  expect(b.conversation('c')).toBeFalsy()
  expect([a.created, b.created]).toEqual([true, true])
  expect(a.ownerId()).not.toBe(b.ownerId())
  a.close()
  b.close()
})

it('leaves a file that is already there to the migrations', () => {
  const templates = folder()
  make(templates)
  const old = join(folder(), 'old.db')
  const raw = new DatabaseSync(old)
  for (const m of MIGRATIONS.slice(0, 5)) raw.exec(m)
  raw.exec('PRAGMA user_version = 5')
  raw.close()
  const db = new Db(old)
  expect(db.created).toBe(false)
  db.close()
  expect(existsSync(join(old, '..', 'backups'))).toBe(true) // the copy from before the update
  expect(settled(old).version).toEqual({ user_version: MIGRATIONS.length })

  // An empty file is there: it migrates, and is a new database.
  const empty = join(folder(), 'empty.db')
  writeFileSync(empty, '')
  expect(settled(make(templates, empty))).toEqual(settled(make(undefined)))
})

it('has nothing in the migrations that depends on when they run', () => {
  // The copies are made later than the template: one that wrote the time would carry the template's.
  // If this fails, the copy (Db's constructor) has to write that value again, as it does the owner's id.
  for (const m of MIGRATIONS) expect(m).not.toMatch(/unixepoch|julianday|strftime|CURRENT_(TIME|DATE)|'now'/i)
})

it('runs the migrations when the template cannot be copied, or a journal was left without its database', () => {
  const templates = folder()
  const file = make(templates)
  const template = join(templates, readdirSync(templates).find((f) => f.startsWith('schema-'))!)

  // A journal with a row that was never in the database file.
  const db = new Db(file)
  db.setMeta('left', 'behind')
  const wal = readFileSync(`${file}-wal`)
  db.close()
  const alone = join(folder(), 'alone.db')
  writeFileSync(`${alone}-wal`, wal)
  const fresh = new Db(alone)
  expect(fresh.meta('left')).toBeUndefined()
  fresh.close()

  // A folder in its place: there, and not a file to copy.
  rmSync(template)
  mkdirSync(template)
  expect(settled(make(templates))).toEqual(settled(make(undefined)))
})
