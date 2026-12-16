package sh.tucano.core

import java.util.Locale

/**
 * A routine's days and time, on the server's clock and on the phone's. The server keeps "HH:MM"
 * and reads it on its own clock (src/shared/types.ts nextRun), and it doesn't say its time zone. A
 * routine's next run does: at `nextAt`, the server's clock read the routine's time. So a 9:00 set
 * in São Paulo is sent as the server's 12:00 when the server runs on UTC, and shown back as 9:00.
 */
object RoutineClock {
    /** Days (0 = Sunday) and minutes since midnight. */
    data class Shifted(val days: Set<Int>, val minutes: Int)

    /** "HH:MM" as minutes since midnight; null when it isn't a time. */
    fun minutes(time: String): Int? {
        val parts = time.split(":").filter { it.isNotEmpty() }
        if (parts.size != 2) return null
        val h = parts[0].toIntOrNull() ?: return null
        val m = parts[1].toIntOrNull() ?: return null
        if (h !in 0 until 24 || m !in 0 until 60) return null
        return h * 60 + m
    }

    /** Minutes since midnight as "HH:MM". */
    fun time(minutes: Int): String = String.format(Locale.ROOT, "%02d:%02d", minutes / 60, minutes % 60)

    /**
     * The server's offset from UTC in minutes, from a routine: its time, on the server's clock, and
     * the moment that is (`nextAt`, in ms). A day has room for every offset but one way round, so
     * it's taken between -9:59 and +14:00 (a server at -10:00 or further west reads as 14 hours ahead,
     * and still lands on the right minute, a day off).
     */
    fun serverOffset(time: String, nextAt: Double): Int? {
        val local = minutes(time) ?: return null
        if (nextAt <= 0) return null
        val utc = mod(Math.round(nextAt / 60_000).toInt(), 1440)
        val offset = mod(local - utc, 1440)
        return if (offset > 840) offset - 1440 else offset
    }

    /** Days (0 = Sunday) and a time moved `by` minutes ahead: past midnight, the days move too. */
    fun shift(days: Set<Int>, minutes: Int, by: Int): Shifted {
        val total = minutes + by
        val dayShift = Math.floorDiv(total, 1440)
        return Shifted(days.map { mod(it + dayShift, 7) }.toSet(), mod(total, 1440))
    }

    private fun mod(a: Int, n: Int): Int = ((a % n) + n) % n
}
