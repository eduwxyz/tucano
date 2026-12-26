// Whether the machine has memory for one more reply (TUCANO_MIN_FREE_MB; unset, it never holds one back).
// What just started hasn't taken its memory yet, so each counts as EACH_MB for its first SETTLE_MS: a burst
// of calls opens little by little and the rest waits in the runner's queue, instead of the machine running out.
import { readFileSync } from 'node:fs'

const EACH_MB = Math.max(1, Number(process.env['TUCANO_REPLY_MB']) || 350)
const SETTLE_MS = 15_000

export function freeMb(): number | undefined {
  try {
    const kb = /^MemAvailable:\s+(\d+) kB/m.exec(readFileSync('/proc/meminfo', 'utf8'))?.[1]
    return kb ? Number(kb) / 1024 : undefined
  } catch {
    return undefined // not Linux: nothing to go by
  }
}

export class MemoryRoom {
  private started: number[] = []
  constructor(private min = Number(process.env['TUCANO_MIN_FREE_MB']) || 0, private free = freeMb, private now = Date.now) {}

  // `active`: replies running. With none, one always starts, or nothing ever would.
  ok(active: number): boolean {
    if (!this.min || active === 0) return true
    const free = this.free()
    if (free === undefined) return true
    this.started = this.started.filter((t) => this.now() - t < SETTLE_MS)
    return free - (this.started.length + 1) * EACH_MB >= this.min
  }

  took(): void {
    if (this.min) this.started.push(this.now())
  }
}
