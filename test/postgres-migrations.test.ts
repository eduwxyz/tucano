import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadMigrations, pendingMigrations } from '../src/core/postgres/migrations'

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'pg-migrations-'))
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql)
  return dir
}

describe('PostgreSQL migrations', () => {
  it('loads the repository migrations in order, starting at 1', () => {
    const migrations = loadMigrations()
    expect(migrations.length).toBeGreaterThan(0)
    expect(migrations.map((m) => m.version)).toEqual(migrations.map((_, i) => i + 1))
    expect(migrations[0]!.sql).toMatch(/CREATE TABLE meta\.installation/)
  })

  it('reads the files in version order and gives each a checksum', () => {
    const migrations = loadMigrations(folder({ '0002_second.sql': 'SELECT 2;\n', '0001_first.sql': 'SELECT 1;\n' }))
    expect(migrations.map((m) => [m.version, m.name])).toEqual([[1, 'first'], [2, 'second']])
    expect(migrations[0]!.checksum).toMatch(/^[0-9a-f]{64}$/)
    expect(migrations[0]!.checksum).not.toBe(migrations[1]!.checksum)
  })

  it('gives the same checksum to a file checked out with Windows line endings', () => {
    const [unix] = loadMigrations(folder({ '0001_first.sql': 'SELECT 1;\nSELECT 2;\n' }))
    const [windows] = loadMigrations(folder({ '0001_first.sql': 'SELECT 1;\r\nSELECT 2;\r\n' }))
    expect(windows!.checksum).toBe(unix!.checksum)
  })

  it('refuses gaps, repeated versions and names out of pattern', () => {
    expect(() => loadMigrations(folder({ '0001_a.sql': '', '0003_c.sql': '' }))).toThrow(/without gaps/)
    expect(() => loadMigrations(folder({ '0001_a.sql': '', '0001_b.sql': '' }))).toThrow(/without gaps/)
    expect(() => loadMigrations(folder({ '1_a.sql': '' }))).toThrow(/0001_name\.sql/)
  })

  it('lists what is still to apply and refuses a database the code does not match', () => {
    const known = loadMigrations(folder({ '0001_a.sql': 'SELECT 1;', '0002_b.sql': 'SELECT 2;' }))
    const [first, second] = known as [(typeof known)[0], (typeof known)[0]]
    expect(pendingMigrations(known, [])).toEqual(known)
    expect(pendingMigrations(known, [{ version: 1, checksum: first.checksum }])).toEqual([second])
    expect(pendingMigrations(known, known)).toEqual([])
    expect(() => pendingMigrations(known, [{ version: 1, checksum: 'edited' }])).toThrow(/changed after it was applied/)
    expect(() => pendingMigrations(known, [{ version: 3, checksum: 'x' }])).toThrow(/newer than this code/)
  })
})
