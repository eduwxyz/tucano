/**
 * A routine's days and time, on the server's clock and on the phone's. The server keeps "HH:MM"
 * and reads it on its own clock (src/shared/types.ts nextRun), and it doesn't say its time zone. A
 * routine's next run does: at `nextAt`, the server's clock read the routine's time. So a 9:00 set
 * in São Paulo is sent as the server's 12:00 when the server runs on UTC, and shown back as 9:00.
 */
export namespace RoutineClock {
  export function upcoming(days: Set<number>, minutes: number, once: boolean, now = new Date()): Date[] {
    const dates: Date[] = []
    for (let day = 0; day <= 21; day++) {
      const date = new Date(now)
      date.setDate(date.getDate() + day)
      if (!days.has(date.getDay())) continue
      date.setHours(Math.trunc(minutes / 60), minutes % 60, 0, 0)
      if (date <= now) continue
      dates.push(date)
      if (once || dates.length === 3) break
    }
    return dates
  }

  /** Days (0 = Sunday) and minutes since midnight. */
  export class Shifted {
    constructor(
      readonly days: Set<number>,
      readonly minutes: number,
    ) {}
  }

  /** Kotlin's String.toIntOrNull: an optional sign and digits, within an Int. */
  function toIntOrNull(s: string): number | null {
    if (!/^[+-]?\d+$/.test(s)) return null
    const n = parseInt(s, 10)
    return n >= -2147483648 && n <= 2147483647 ? n : null
  }

  /** "HH:MM" as minutes since midnight; null when it isn't a time. */
  export function minutes(time: string): number | null {
    const parts = time.split(':').filter((p) => p.length > 0)
    if (parts.length !== 2) return null
    const h = toIntOrNull(parts[0])
    if (h === null) return null
    const m = toIntOrNull(parts[1])
    if (m === null) return null
    if (h < 0 || h >= 24 || m < 0 || m >= 60) return null
    return h * 60 + m
  }

  /** "%02d", as Java formats it. */
  function two(n: number): string {
    return n < 0 ? '-' + String(-n) : String(n).padStart(2, '0')
  }

  /** Minutes since midnight as "HH:MM". */
  export function time(minutes: number): string {
    return two(Math.trunc(minutes / 60)) + ':' + two(minutes % 60)
  }

  /**
   * The server's offset from UTC in minutes, from a routine: its time, on the server's clock, and
   * the moment that is (`nextAt`, in ms). A day has room for every offset but one way round, so
   * it's taken between -9:59 and +14:00 (a server at -10:00 or further west reads as 14 hours ahead,
   * and still lands on the right minute, a day off).
   */
  export function serverOffset(time: string, nextAt: number): number | null {
    const local = minutes(time)
    if (local === null) return null
    if (nextAt <= 0) return null
    const utc = mod(Math.round(nextAt / 60_000), 1440)
    const offset = mod(local - utc, 1440)
    return offset > 840 ? offset - 1440 : offset
  }

  /** Days (0 = Sunday) and a time moved `by` minutes ahead: past midnight, the days move too. */
  export function shift(days: Set<number>, minutes: number, by: number): Shifted {
    const total = minutes + by
    const dayShift = Math.floor(total / 1440)
    return new Shifted(new Set([...days].map((d) => mod(d + dayShift, 7))), mod(total, 1440))
  }

  function mod(a: number, n: number): number {
    return ((a % n) + n) % n
  }
}
