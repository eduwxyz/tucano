// A connector's secret (its token, a variable of its command) can be a 1Password reference instead of
// the value: op://Vault/Item/field. The app keeps only the reference; the value is read with the
// 1Password CLI on each connection, so it's never saved here, and 1Password asks you to unlock it.
import { execFile } from 'node:child_process'
import { L } from '../shared/lang'

export const isOpRef = (v: string | undefined): v is string => !!v && /^op:\/\/[^/]+\/[^/]+\/.+$/.test(v.trim())

// Time to unlock 1Password (Touch ID, the password) when it asks.
const READ_TIMEOUT_MS = 90_000

type Read = (ref: string) => Promise<string>

export class OpError extends Error {}

const opRead: Read = (ref) =>
  new Promise((resolve, reject) => {
    execFile('op', ['read', '--no-newline', ref], { timeout: READ_TIMEOUT_MS, windowsHide: true }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout)
      reject(new OpError(opMessage(err as NodeJS.ErrnoException & { killed?: boolean }, String(stderr), ref)))
    })
  })

// Why a reference wasn't read, and what to do.
export function opMessage(err: { code?: string | number; killed?: boolean; message?: string }, stderr: string, ref: string): string {
  if (err.code === 'ENOENT')
    return L('core.onepassword.thisConnectorUsesA1password')
  if (err.killed) return L('core.onepassword.n1passwordWasntUnlockedIn')
  const why = stderr.replace(/^\[ERROR\]\s*\S+\s+\S+\s*/m, '').trim()
  if (/not (currently )?signed in|no accounts configured|sign in|authoriz/i.test(why))
    return L('core.onepassword.n1passwordCliIsntSignedIn')
  if (/isn't an item|not found|no item|could not find|isn't a vault|doesn't have a field/i.test(why))
    return L('core.onepassword.n1passwordDidntFindRefCheck', { ref })
  return L('core.onepassword.n1passwordDidntReadRefWhy', { ref, why: why || err.message })
}

export const resolveOp = async (v: string, read: Read = opRead): Promise<string> => (isOpRef(v) ? read(v.trim()) : v)

// Each value that's a reference, read; the others as they are.
export async function resolveOpRefs(values: Record<string, string>, read: Read = opRead): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(values)) out[k] = await resolveOp(v, read)
  return out
}
