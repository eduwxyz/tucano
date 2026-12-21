import Foundation
import Testing
@testable import TucanoCore

@Suite("This month's usage")
struct UsageTests {
    private func report(_ json: String) throws -> UsageReport { try JSONDecoder().decode(UsageReport.self, from: Data(json.utf8)) }

    @Test("shows every token and the cache's share, compared with last month the same way")
    func raw() throws {
        let r = try report(#"{"total":4000,"raw":15700,"cacheRead":13000,"lastMonth":1100,"lastMonthRaw":2000}"#)
        #expect(r.month == 15_700)
        #expect(r.monthBefore == 2_000)
        #expect(r.cacheShare == 83)
    }

    @Test("falls back to the weighted total from a server from before raw, with no cache line")
    func older() throws {
        let r = try report(#"{"total":4000,"lastMonth":1100}"#)
        #expect(r.month == 4_000)
        #expect(r.monthBefore == 1_100)
        #expect(r.cacheShare == nil)
        #expect(try report(#"{"total":0,"raw":0,"cacheRead":0}"#).cacheShare == nil)
    }
}
