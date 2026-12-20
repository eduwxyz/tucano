import Foundation
import Testing
@testable import TucanoCore

struct WorkflowTests {
    @Test func recipientsAndReview() throws {
        let json = #"{"agents":[{"id":"a","name":"Vera","handle":"vera"}],"conversations":[{"id":"c","kind":"channel","name":"geral"}],"inbox":{"documents":[{"doc":{"id":"d","name":"Proposta","version":2},"folderPath":["Comercial"]},{"doc":{}}]},"since":{"c":101}}"#
        let snap = try JSONDecoder().decode(Snapshot.self, from: Data(json.utf8))
        #expect(snap.inbox?.documents.map(\.doc.version) == [2])
        #expect(snap.since?["c"] == 101)
        func target(_ text: String, _ selected: String?) -> RequestTarget {
            .resolve(text, selected: selected, team: snap.agents, channels: snap.conversations)
        }
        #expect(target(" @Vrea teste", "#c") == .invalid("vrea"))
        #expect(target("@ teste", nil) == .invalid(""))
        #expect(target("@VERA, oi", "#c") == .agent("a"))
        #expect(target("oi", "@removed") == .invalid("@removed"))
        #expect(target("oi", "#c") == .channel("c"))
        #expect(target("oi", "@a") == .agent("a"))
    }

    @Test func previewLocalClock() throws {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = try #require(TimeZone(secondsFromGMT: -10800))
        let now = try #require(cal.date(from: DateComponents(year: 2026, month: 12, day: 12, hour: 9)))
        let next = RoutineClock.upcoming(days: [6], minutes: 540, once: false, now: now, calendar: cal)
        #expect(next.map { cal.component(.day, from: $0) } == [19, 26, 2])
        #expect(RoutineClock.upcoming(days: [6], minutes: 541, once: true, now: now, calendar: cal) == [now.addingTimeInterval(60)])
    }
}
