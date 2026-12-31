import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bundleOf, moveFromAgentDesk } from '../src/main/migrate'

// A folder the system holds for a moment: the rename is refused until the lock lifts.
const lock = vi.hoisted(() => ({ refusals: 0 }))
vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>()
  const renameSync: typeof fs.renameSync = (from, to) => {
    if (lock.refusals > 0) {
      lock.refusals--
      throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
    }
    return fs.renameSync(from, to)
  }
  return { ...fs, renameSync }
})

beforeEach(() => {
  lock.refusals = 0
})

// Names no Keychain has: the key lookups find nothing, so nothing is asked or written.
const names = { name: 'tucano-test-no-such-app', old: 'agent-desk-test-no-such-app', appPath: '/Applications/Tucano.app' }

function oldInstall(): { appData: string; dataDir: string } {
  const appData = mkdtempSync(join(tmpdir(), 'tucano-migrate-'))
  const old = join(appData, names.old)
  mkdirSync(join(old, 'computers', 'a1', 'work'), { recursive: true })
  writeFileSync(join(old, `${names.old}.db`), 'db')
  writeFileSync(join(old, `${names.old}.db-wal`), 'wal')
  writeFileSync(join(old, 'computers', 'a1', 'work', 'notes.md'), 'kept')
  return { appData, dataDir: join(appData, 'Tucano') }
}

describe('moving the data from agent-desk', () => {
  it('renames the folder and the database, with everything in it', () => {
    const { appData, dataDir } = oldInstall()
    expect(moveFromAgentDesk({ appData, dataDir, ...names })).toBe('moved')
    expect(readFileSync(join(dataDir, 'tucano.db'), 'utf8')).toBe('db')
    expect(readFileSync(join(dataDir, 'tucano.db-wal'), 'utf8')).toBe('wal')
    expect(readFileSync(join(dataDir, 'computers', 'a1', 'work', 'notes.md'), 'utf8')).toBe('kept')
    expect(existsSync(join(appData, names.old))).toBe(false)
  })

  it('does nothing once moved, or on a new install', () => {
    const { appData, dataDir } = oldInstall()
    moveFromAgentDesk({ appData, dataDir, ...names })
    expect(moveFromAgentDesk({ appData, dataDir, ...names })).toBe('nothing')
    const fresh = mkdtempSync(join(tmpdir(), 'tucano-migrate-'))
    expect(moveFromAgentDesk({ appData: fresh, dataDir: join(fresh, 'Tucano'), ...names })).toBe('nothing')
  })

  it('waits, touching nothing, while the old app is open', () => {
    const { appData, dataDir } = oldInstall()
    symlinkSync(`host-${process.pid}`, join(appData, names.old, 'SingletonLock'))
    expect(moveFromAgentDesk({ appData, dataDir, ...names })).toBe('old-app-open')
    expect(existsSync(join(appData, names.old, `${names.old}.db`))).toBe(true)
    expect(existsSync(dataDir)).toBe(false)
  })

  it('moves aside a folder Chromium made before, never mixing it in', () => {
    const { appData, dataDir } = oldInstall()
    mkdirSync(dataDir)
    writeFileSync(join(dataDir, 'Local State'), '{}')
    expect(moveFromAgentDesk({ appData, dataDir, ...names })).toBe('moved')
    expect(existsSync(join(dataDir, 'Local State'))).toBe(false)
    expect(readFileSync(join(dataDir, 'tucano.db'), 'utf8')).toBe('db')
  })

  it('retries a folder rename the system refuses for a moment', () => {
    const { appData, dataDir } = oldInstall()
    lock.refusals = 2
    expect(moveFromAgentDesk({ appData, dataDir, ...names })).toBe('moved')
    expect(readFileSync(join(dataDir, 'tucano.db'), 'utf8')).toBe('db')
    expect(lock.refusals).toBe(0)
  })

  it('gives up when the lock outlasts its retries and leaves the old folder in place', () => {
    const { appData, dataDir } = oldInstall()
    lock.refusals = 99
    expect(() => moveFromAgentDesk({ appData, dataDir, ...names })).toThrow(/EPERM/)
    expect(existsSync(join(appData, names.old, `${names.old}.db`))).toBe(true)
    expect(existsSync(dataDir)).toBe(false)
  })

  it('finds the app bundle from its executable', () => {
    expect(bundleOf('/Applications/Tucano.app/Contents/MacOS/Tucano')).toBe('/Applications/Tucano.app')
  })
})
