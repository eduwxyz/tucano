import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Db, freshSchema, MIGRATIONS } from '../src/core/db'

const file = (): string => join(mkdtempSync(join(tmpdir(), 'tucano-ahead-')), 'tucano.db')

// The whole shape of a file: every table with its columns (name, type, NOT NULL, default) and every
// index with its statement. A repaired file has to match a fresh one in all of it, not only in names.
function shape(f: string): { tables: Record<string, string[]>; indexes: Record<string, string> } {
  const raw = new DatabaseSync(f, { readOnly: true })
  try {
    const rows = raw.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all() as { type: string; name: string; sql: string }[]
    const tables: Record<string, string[]> = {}
    for (const r of rows.filter((r) => r.type === 'table'))
      tables[r.name] = (raw.prepare(`PRAGMA table_info(${r.name})`).all() as { name: string; type: string; notnull: number; dflt_value: string | null }[])
        .map((c) => `${c.name} ${c.type}${c.notnull ? ' NOT NULL' : ''}${c.dflt_value !== null ? ` DEFAULT ${c.dflt_value}` : ''}`)
        .sort()
    const indexes: Record<string, string> = {}
    for (const r of rows.filter((r) => r.type === 'index')) indexes[r.name] = r.sql
    return { tables, indexes }
  } finally {
    raw.close()
  }
}

const freshFile = (): string => {
  const f = file()
  new Db(f).close()
  return f
}

// A file taken to the state #603 found: what `change` does to it, with the count left at the end of
// the list, so no migration runs again.
const counted = (change: (raw: DatabaseSync) => void): string => {
  const f = freshFile()
  const raw = new DatabaseSync(f)
  change(raw)
  raw.exec(`PRAGMA user_version = ${MIGRATIONS.length}`)
  raw.close()
  return f
}

afterEach(() => vi.restoreAllMocks())

// A migration runs only while its index is past the file's counter, so a list that once got shorter
// (a merge that dropped a migration, a rollback) leaves the file counted as done with migrations it
// never ran, and every migration added afterwards is skipped as well.
describe('a database counted past its migrations', () => {
  it('gets back the tables of the last migrations, with every column and index a fresh file has', () => {
    // 0.2.44's tables, and `questions`, which later migrations add columns and an index to.
    const late = ['jobs', 'harness_keys', 'mcp_creations', 'vault_keys', 'vault_uses', 'vault_logins', 'questions']
    const f = counted((raw) => {
      for (const t of late) raw.exec(`DROP TABLE ${t}`)
    })
    const db = new Db(f)
    expect(db.vaultKeys()).toEqual([])
    expect(db.job('missing')).toBeUndefined()
    db.close()
    expect(shape(f)).toEqual(shape(freshFile()))
    // The count it came with is left alone: the next migration is still the one after the list.
    const raw = new DatabaseSync(f, { readOnly: true })
    expect(Number(raw.prepare('PRAGMA user_version').get()!['user_version'])).toBe(MIGRATIONS.length)
    raw.close()
  })

  it('opens with every table gone, and comes back whole: tables written on one line too', () => {
    const f = counted((raw) => {
      const tables = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name)
      raw.exec('PRAGMA foreign_keys = OFF')
      for (const t of tables) raw.exec(`DROP TABLE ${t}`)
    })
    new Db(f).close()
    expect(shape(f)).toEqual(shape(freshFile()))
  })

  it('gets back a column a later migration added to a table that is there', () => {
    const f = counted((raw) => raw.exec('ALTER TABLE conversations DROP COLUMN summary_until'))
    new Db(f).close()
    expect(shape(f).tables['conversations']).toEqual(shape(freshFile()).tables['conversations'])
  })

  it('puts back an index whose migration was skipped, without touching the table', () => {
    const f = counted((raw) => raw.exec('DROP INDEX messages_retry'))
    new Db(f).close()
    expect(shape(f)).toEqual(shape(freshFile()))
  })

  it("says an index it can't make, and opens anyway", () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    // Two owners: the index that allows one can't be made over them.
    const f = counted((raw) => {
      raw.exec('DROP INDEX people_one_owner')
      raw.exec("INSERT INTO people (id, name, role, created_at) VALUES ('p2', 'Two', 'owner', 0)")
    })
    const db = new Db(f)
    expect(db.vaultKeys()).toEqual([])
    db.close()
    expect(said.mock.calls.some(([m]) => String(m).includes("couldn't make index people_one_owner"))).toBe(true)
  })

  it("leaves a current file as it is, and never brings back a table a migration dropped", () => {
    const f = freshFile()
    const before = shape(f)
    new Db(f).close()
    expect(shape(f)).toEqual(before)
    const dropped = MIGRATIONS.flatMap((sql) => [...sql.matchAll(/DROP TABLE (?:IF EXISTS )?(\w+)/g)].map((m) => m[1]!))
    for (const t of dropped) if (!Object.hasOwn(before.tables, t)) expect(freshSchema().tables.has(t)).toBe(false)
    expect([...freshSchema().tables.keys()].sort()).toEqual(Object.keys(before.tables).sort())
  })
})
