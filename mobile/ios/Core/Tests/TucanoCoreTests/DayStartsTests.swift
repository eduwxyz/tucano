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

    private var now: Date { at(26, 12) }

    @Test("each day once, over its first message, midnight on the phone's clock")
    func days() throws {
        let all = [try message("a", at(17, 10)), try message("b", at(17, 11)), try message("c", at(25, 23, 59)), try message("d", at(26, 0, 1))]
        #expect(DayStarts.of(all, now: now, calendar: calendar) == ["a": at(17, 0), "c": at(25, 0), "d": at(26, 0)])
        #expect(DayStarts.of([], now: now, calendar: calendar).isEmpty)
    }

    @Test("only the latest on screen: the first of them says its day, though it began further back")
    func window() throws {
        let all = try (0..<51).map { try message("m\($0)", at(26, 9, $0)) }
        #expect(DayStarts.of(Array(all.suffix(50)), now: now, calendar: calendar) == ["m1": at(26, 0)])
        #expect(DayStarts.of(all, now: now, calendar: calendar) == ["m0": at(26, 0)])
    }

    @Test("in a thread, only what came after the day of its first message, on screen or not")
    func thread() throws {
        let root = try message("root", at(25, 10)), a = try message("a", at(25, 11)), b = try message("b", at(26, 9))
        #expect(DayStarts.of([root, a], root: root, now: now, calendar: calendar).isEmpty)
        #expect(DayStarts.of([root, a, b], root: root, now: now, calendar: calendar) == ["b": at(26, 0)])
        #expect(DayStarts.of([a], root: root, now: now, calendar: calendar).isEmpty)
        #expect(DayStarts.of([b], root: root, now: now, calendar: calendar) == ["b": at(26, 0)])
    }

    @Test("a server ahead at midnight opens no day before it comes here")
    func ahead() throws {
        let all = [try message("late", at(25, 23, 58)), try message("ahead", at(26, 0))]
        #expect(DayStarts.of(all, now: at(25, 23, 59), calendar: calendar) == ["late": at(25, 0)])
        #expect(DayStarts.of(all, now: at(26, 0, 1), calendar: calendar) == ["late": at(25, 0), "ahead": at(26, 0)])
    }
}
