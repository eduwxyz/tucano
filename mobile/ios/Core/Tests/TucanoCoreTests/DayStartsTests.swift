import Foundation
import Testing
@testable import TucanoCore

@Suite("Where a conversation turns a day")
struct DayStartsTests {
    private let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "America/Sao_Paulo")!
        return c
    }()

    private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: minute))!
    }

    private func message(_ id: String, _ date: Date) throws -> Message {
        try JSONDecoder().decode(Message.self, from: Data(#"{"id":"\#(id)","conversationId":"c","at":\#(date.timeIntervalSince1970 * 1000)}"#.utf8))
    }

    @Test("each day once, over its first message, midnight on the phone's clock")
    func days() throws {
        let all = [try message("a", at(17, 10)), try message("b", at(17, 11)), try message("c", at(25, 23, 59)), try message("d", at(26, 0, 1))]
        #expect(DayStarts.of(all, calendar: calendar) == ["a": at(17, 0), "c": at(25, 0), "d": at(26, 0)])
        #expect(DayStarts.of([], calendar: calendar).isEmpty)
    }

    @Test("in a thread, only what came after the day of its first message")
    func thread() throws {
        let same = [try message("root", at(25, 10)), try message("a", at(25, 11))]
        #expect(DayStarts.of(same, inThread: true, calendar: calendar).isEmpty)
        #expect(DayStarts.of(same + [try message("b", at(26, 9))], inThread: true, calendar: calendar) == ["b": at(26, 0)])
    }
}
