import Foundation

/// Where a conversation turns a day: the messages that open one, each with its day. The phone's calendar.
public enum DayStarts {
    /// `messages` in the order they show. `inThread`: the first is the thread's own, and replies of its day need no line.
    public static func of(_ messages: [Message], inThread: Bool = false, calendar: Calendar = .current) -> [String: Date] {
        var out: [String: Date] = [:]
        var last: Date?
        for (i, m) in messages.enumerated() {
            let day = calendar.startOfDay(for: m.date)
            if let last, day <= last { continue }
            if !(inThread && i == 0) { out[m.id] = day }
            last = day
        }
        return out
    }
}
