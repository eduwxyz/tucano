// This computer's id on the servers it is lent to (core/node-link.ts): how a server knows it when it calls again.
// In a file of its own beside install.json, not in tucano.db: the database can be deleted, replaced or restored
// from a backup without the computer turning into another one there. The file says which machine it was made on, so
// a data folder copied to another computer doesn't take the id along: two computers with one id would keep
// taking each other's line.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanDevice } from '../shared/node-link'
import { machineMark } from './platform'

export const NODE_DEVICE_FILE = 'node-device.json'

function read(file: string): { device: string; machine?: string } | undefined {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { device?: unknown; machine?: unknown } | null
    const device = cleanDevice(raw?.device)
    return device ? { device, ...(typeof raw?.machine === 'string' ? { machine: raw.machine } : {}) } : undefined
  } catch {
    return undefined
  }
}

// `before`: the id the settings held (versions before this file), which goes on. `kept`: it's in the file now.
export function nodeDevice(o: { dir: string; before?: string; machine?: () => string | undefined }): { device: string; kept: boolean } {
  const file = join(o.dir, NODE_DEVICE_FILE)
  const machine = (o.machine ?? machineMark)()
  const found = read(file)
  const elsewhere = !!found?.machine && !!machine && found.machine !== machine
  if (found && !elsewhere) return { device: found.device, kept: true }
  // Copied from another computer, what the settings held came along with it.
  const device = (!elsewhere && cleanDevice(o.before)) || randomBytes(12).toString('base64url')
  try {
    mkdirSync(o.dir, { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify({ device, ...(machine ? { machine } : {}) }), { mode: 0o600 })
    renameSync(tmp, file)
    return { device, kept: true }
  } catch (e) {
    console.error('[node-link] could not keep this computer’s id:', e instanceof Error ? e.message : e)
    return { device, kept: false }
  }
}
