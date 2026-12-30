import Foundation

/// A routine's days and time, on the server's clock and on the phone's. The server keeps "HH:MM"
/// and reads it on its own clock (src/shared/types.ts nextRun), and it doesn't say its time zone. A
/// routine's next run does: at `nextAt`, the server's clock read the routine's time. So a 9:00 set
/// in São Paulo is sent as the server's 12:00 when the server runs on UTC, and shown back as 9:00.
public enum RoutineClock {
    /// "HH:MM" as minutes since midnight; nil when it isn't a time.
    public static func minutes(_ time: String) -> Int? {
        let parts = time.split(separator: ":")
        guard parts.count == 2, let h = Int(parts[0]), let m = Int(parts[1]), (0..<24).contains(h), (0..<60).contains(m) else { return nil }
        return h * 60 + m
    }

    /// Minutes since midnight as "HH:MM".
    public static func time(_ minutes: Int) -> String { String(format: "%02d:%02d", minutes / 60, minutes % 60) }

    /// The server's offset from UTC in minutes, from a routine: its time, on the server's clock, and
    /// the moment that is (`nextAt`, in ms). A day has room for every offset but one way round, so
    /// it's taken between -9:59 and +14:00 (a server at -10:00 or further west reads as 14 hours ahead,
    /// and still lands on the right minute, a day off).
    public static func serverOffset(time: String, nextAt: Double) -> Int? {
        guard let local = minutes(time), nextAt > 0 else { return nil }
        let utc = mod(Int((nextAt / 60_000).rounded()), 1440)
        let offset = mod(local - utc, 1440)
        return offset > 840 ? offset - 1440 : offset
    }

    /// Days (0 = Sunday) and a time moved `delta` minutes ahead: past midnight, the days move too.
    public static func shift(days: Set<Int>, minutes: Int, by delta: Int) -> (days: Set<Int>, minutes: Int) {
        let total = minutes + delta
        let dayShift = Int((Double(total) / 1440).rounded(.down))
        return (Set(days.map { mod($0 + dayShift, 7) }), mod(total, 1440))
    }

    public static func upcoming(days: Set<Int>, minutes: Int, once: Bool, now: Date = Date(), calendar: Calendar = .current) -> [Date] {
        var dates: [Date] = []
        for day in 0...21 {
            guard let base = calendar.date(byAdding: .day, value: day, to: calendar.startOfDay(for: now)),
                  days.contains(calendar.component(.weekday, from: base) - 1),
                  let date = calendar.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: base),
                  date > now else { continue }
            dates.append(date)
            if once || dates.count == 3 { break }
        }
        return dates
    }

    private static func mod(_ a: Int, _ n: Int) -> Int { ((a % n) + n) % n }
}
