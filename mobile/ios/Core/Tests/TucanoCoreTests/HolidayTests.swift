import Foundation
import Testing
import TucanoCore

@Test func christmasWindow() throws {
    func day(_ month: Int, _ day: Int) throws -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return try #require(calendar.date(from: DateComponents(year: 2026, month: month, day: day)))
    }
    #expect(try !Holiday.isOn(day(11, 30)))
    #expect(try Holiday.isOn(day(12, 1)))
    #expect(try !Holiday.isOn(day(12, 25), enabled: false))
    #expect(try Holiday.isOn(day(1, 6)))
    #expect(try !Holiday.isOn(day(1, 7)))
}
