import Foundation
import Testing
@testable import TucanoCore

@Suite("A routine's time, between the server's clock and the phone's")
struct RoutineClockTests {
    // 2026-11-09 12:00 UTC, a Monday
    let noonUTC = 1_794_225_600_000.0

    @Test("the server's offset, read from a routine's next run")
    func offset() {
        #expect(RoutineClock.serverOffset(time: "12:00", nextAt: noonUTC) == 0) // a server on UTC
        #expect(RoutineClock.serverOffset(time: "09:00", nextAt: noonUTC) == -180) // São Paulo
        #expect(RoutineClock.serverOffset(time: "21:00", nextAt: noonUTC) == 540) // Tokyo
        #expect(RoutineClock.serverOffset(time: "17:30", nextAt: noonUTC) == 330) // India
        #expect(RoutineClock.serverOffset(time: "04:00", nextAt: noonUTC) == -480) // Los Angeles
        #expect(RoutineClock.serverOffset(time: "01:00", nextAt: noonUTC) == 780) // New Zealand in summer
        #expect(RoutineClock.serverOffset(time: "9:00", nextAt: noonUTC) == -180)
        #expect(RoutineClock.serverOffset(time: "25:00", nextAt: noonUTC) == nil)
        #expect(RoutineClock.serverOffset(time: "12:00", nextAt: 0) == nil)
    }

    @Test("a time moved to another clock, with its days when it crosses midnight")
    func shift() {
        // 9:00 in São Paulo, weekdays, onto a UTC server: 12:00, the same days
        let utc = RoutineClock.shift(days: [1, 2, 3, 4, 5], minutes: 9 * 60, by: 180)
        #expect(utc.minutes == 12 * 60 && utc.days == [1, 2, 3, 4, 5])
        // 22:30 in São Paulo onto UTC: 01:30 the next day, Saturday wraps to Sunday
        let late = RoutineClock.shift(days: [5, 6], minutes: 22 * 60 + 30, by: 180)
        #expect(late.minutes == 90 && late.days == [6, 0])
        // and back: 01:30 Saturday and Sunday on UTC is 22:30 Friday and Saturday in São Paulo
        let back = RoutineClock.shift(days: late.days, minutes: late.minutes, by: -180)
        #expect(back.minutes == 22 * 60 + 30 && back.days == [5, 6])
        // nothing to move
        let same = RoutineClock.shift(days: [0, 3], minutes: 600, by: 0)
        #expect(same.minutes == 600 && same.days == [0, 3])
    }

    @Test("times as the server writes them")
    func text() {
        #expect(RoutineClock.time(0) == "00:00")
        #expect(RoutineClock.time(9 * 60 + 5) == "09:05")
        #expect(RoutineClock.minutes("23:59") == 1439)
    }
}
