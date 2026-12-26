import Foundation

/// Where a conversation turns a day: the messages that open one, each with its day. The phone's calendar.
public enum DayStarts {
    /// `messages`: only the ones on screen, in order, so the first shown says its day even when more of it is
    /// further back. `root`: in a thread, the message it started from; replies of its day need no line.
    /// No day opens before it comes here (a server's clock a little ahead).
    public static func of(_ messages: [Message], root: Message? = nil, now: Date = .now, calendar: Calendar = .current) -> [String: Date] {
        var out: [String: Date] = [:]
        let today = calendar.startOfDay(for: now)
        var last = root.map { calendar.startOfDay(for: $0.date) }
        for m in messages {
            let day = min(calendar.startOfDay(for: m.date), today)
            if let last, day <= last { continue }
            out[m.id] = day
            last = day
        }
        return out
    }
}
