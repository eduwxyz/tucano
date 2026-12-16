package sh.tucano.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** A routine's time, between the server's clock and the phone's. */
class RoutineClockTests {
    // 2026-11-09 12:00 UTC, a Monday
    private val noonUTC = 1_794_225_600_000.0

    @Test
    fun `the server's offset, read from a routine's next run`() {
        assertEquals(0, RoutineClock.serverOffset("12:00", noonUTC)) // a server on UTC
        assertEquals(-180, RoutineClock.serverOffset("09:00", noonUTC)) // São Paulo
        assertEquals(540, RoutineClock.serverOffset("21:00", noonUTC)) // Tokyo
        assertEquals(330, RoutineClock.serverOffset("17:30", noonUTC)) // India
        assertEquals(-480, RoutineClock.serverOffset("04:00", noonUTC)) // Los Angeles
        assertEquals(780, RoutineClock.serverOffset("01:00", noonUTC)) // New Zealand in summer
        assertEquals(-180, RoutineClock.serverOffset("9:00", noonUTC))
        assertNull(RoutineClock.serverOffset("25:00", noonUTC))
        assertNull(RoutineClock.serverOffset("12:00", 0.0))
    }

    @Test
    fun `a time moved to another clock, with its days when it crosses midnight`() {
        // 9:00 in São Paulo, weekdays, onto a UTC server: 12:00, the same days
        val utc = RoutineClock.shift(setOf(1, 2, 3, 4, 5), 9 * 60, 180)
        assertEquals(RoutineClock.Shifted(setOf(1, 2, 3, 4, 5), 12 * 60), utc)
        // 22:30 in São Paulo onto UTC: 01:30 the next day, Saturday wraps to Sunday
        val late = RoutineClock.shift(setOf(5, 6), 22 * 60 + 30, 180)
        assertEquals(RoutineClock.Shifted(setOf(6, 0), 90), late)
        // and back: 01:30 Saturday and Sunday on UTC is 22:30 Friday and Saturday in São Paulo
        val back = RoutineClock.shift(late.days, late.minutes, -180)
        assertEquals(RoutineClock.Shifted(setOf(5, 6), 22 * 60 + 30), back)
        // nothing to move
        assertEquals(RoutineClock.Shifted(setOf(0, 3), 600), RoutineClock.shift(setOf(0, 3), 600, 0))
    }

    @Test
    fun `times as the server writes them`() {
        assertEquals("00:00", RoutineClock.time(0))
        assertEquals("09:05", RoutineClock.time(9 * 60 + 5))
        assertEquals(1439, RoutineClock.minutes("23:59"))
    }
}
