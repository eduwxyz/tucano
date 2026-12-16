import Foundation

/// Match shared/holiday.ts, even on phones using a non-Gregorian display calendar.
public enum Holiday {
    public static func isOn(_ date: Date, enabled: Bool = true) -> Bool {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        let month = calendar.component(.month, from: date)
        return enabled && (month == 12 || (month == 1 && calendar.component(.day, from: date) <= 6))
    }
}
