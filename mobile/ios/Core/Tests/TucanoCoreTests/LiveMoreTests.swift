import Foundation
import Testing
@testable import TucanoCore

/// The rest of what the app reads, against a real server: usage, the wiki's extras, the server's own
/// skills and MCPs, artifacts, computers. Only with TUCANO_TEST_MORE. Reads only, plus one tiny upload.
@Suite("Reading the rest of a real server", .enabled(if: ProcessInfo.processInfo.environment["TUCANO_TEST_MORE"] != nil))
struct LiveMoreTests {
    @Test("usage, wiki extras, local skills and MCPs, artifacts, computers, upload")
    func more() async throws {
        let pairing = try #require(Pairing.parse(ProcessInfo.processInfo.environment["TUCANO_TEST_LINK"] ?? ""))
        let link = Link(origin: pairing.origin, token: try #require(pairing.token, "TUCANO_TEST_LINK: a link with a token or a device key, not a one-time code"), pin: pairing.pin)
        var events = await link.incoming().makeAsyncIterator()
        guard case .hello = await events.next() else { Issue.record("no hello"); return }
        let snap = try await link.call("snapshot", as: Snapshot.self)
        print("artifacts: \(snap.artifacts.count) (\(Set(snap.artifacts.compactMap(\.kind)).sorted().joined(separator: ","))), computers: \(snap.computers.map { "\($0.state ?? "?")/\($0.services?.count ?? 0)" }), browsers: \(snap.browsers.count), memories: \(snap.memories.count) pending \(snap.memories.filter { $0.state == "pending" }.count)")
        if let img = snap.artifacts.first(where: { $0.kind == "image" }) {
            let data = try await link.fetch(img.path)
            print("artifact image: \(data.count) bytes")
            #expect(data.count > 100)
        }
        let usage = try await link.call("usage", as: UsageReport.self)
        print("usage: total \(Int(usage.total ?? 0)), who \(usage.who?.count ?? 0), days \(usage.days?.count ?? 0)")
        let review = try await link.call("wikiReview", as: WikiReview.self)
        print("wiki review: findings \(review.findings?.count ?? 0), running \(review.running ?? false)")
        let sources = try await link.call("wikiSources", as: [WikiSource].self)
        print("wiki sources: \(sources.count)")
        let schema = try await link.call("wikiSchema")?.plain ?? ""
        print("wiki schema: \(schema.count) chars")
        let index = try await link.call("wiki", as: WikiIndex.self)
        if let p = index.pages.first {
            let h = try await link.call("wikiHistory", ["title": .string(p.title)], as: [WikiVersion].self)
            print("history of '\(p.title)': \(h.count)")
        }
        let applied = try await link.call("wikiChanges", ["state": .string("applied")], as: [WikiChange].self)
        print("applied wiki changes: \(applied.count)")
        let skills = try await link.call("localSkills", as: [LocalSkill].self)
        print("server's own skills: \(skills.count)")
        let mcps = try await link.call("harnessMcps", as: [HarnessMcp].self)
        print("server's MCPs: \(mcps.count)")
        if case .object(let e)? = snap.settings.raw["engines"] {
            print("engines: " + e.compactMap { k, v in (try? v.decode(EngineStatus.self)).map { "\(k)=\($0.installed == true ? ($0.loggedIn == true ? "ok" : "no login") : "missing")" } }.sorted().joined(separator: " "))
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("teste-app-ios-\(UUID().uuidString).txt")
        try Data("teste do app iOS\n".utf8).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let path = try await link.upload(file: file, forMessage: true)
        print("uploaded to \(path)")
        #expect(path.hasSuffix(".txt"))
        await link.stop()
    }
}
