import Foundation
import Testing
@testable import TucanoCore

/// Against a real server, when TUCANO_TEST_LINK has its pairing link (never committed, never printed).
@Suite("A real server", .enabled(if: ProcessInfo.processInfo.environment["TUCANO_TEST_LINK"] != nil))
struct LiveTests {
    @Test("connects, reads the whole snapshot, and the wiki")
    func snapshot() async throws {
        let pairing = try #require(Pairing.parse(ProcessInfo.processInfo.environment["TUCANO_TEST_LINK"]!))
        let link = Link(origin: pairing.origin, token: try #require(pairing.token, "TUCANO_TEST_LINK: a link with a token or a device key, not a one-time code"), pin: pairing.pin)
        let events = await link.incoming()
        var iterator = events.makeAsyncIterator()
        let first = await iterator.next()
        guard case .hello = first else { Issue.record("no hello: \(String(describing: first))"); return }
        let started = Date()
        let snap = try await link.call("snapshot", as: Snapshot.self)
        print("snapshot in \(Int(Date().timeIntervalSince(started) * 1000)) ms: \(snap.agents.count) agents, \(snap.conversations.count) conversations, \(snap.messages.count) messages, \(snap.approvals.count) approvals, \(snap.routines.count) routines, \(snap.memories.count) memories")
        #expect(!snap.agents.isEmpty && !snap.messages.isEmpty)
        #expect(snap.messages.allSatisfy { !$0.id.isEmpty })
        let wiki = try await link.call("wiki", as: WikiIndex.self)
        print("wiki: \(wiki.pages.count) pages, kinds: \(wiki.kinds.joined(separator: ", "))")
        if let first = wiki.pages.first {
            let page = try await link.call("wikiPage", ["title": .string(first.title)], as: WikiPage.self)
            #expect(page.title == first.title)
            print("page '\(page.title)': \(Markdown.blocks(page.body).count) blocks")
        }
        await link.stop()
    }
}

/// Sends a message and follows the reply live, as the chat does. Only with TUCANO_TEST_SEND (it spends a reply).
@Suite("A real reply", .enabled(if: ProcessInfo.processInfo.environment["TUCANO_TEST_SEND"] != nil))
struct LiveReplyTests {
    @Test("a message goes up and the reply comes down, live")
    func reply() async throws {
        let pairing = try #require(Pairing.parse(ProcessInfo.processInfo.environment["TUCANO_TEST_LINK"] ?? ""))
        let link = Link(origin: pairing.origin, token: try #require(pairing.token, "TUCANO_TEST_LINK: a link with a token or a device key, not a one-time code"), pin: pairing.pin)
        var events = await link.incoming().makeAsyncIterator()
        guard case .hello = await events.next() else { Issue.record("no hello"); return }
        let snap = try await link.call("snapshot", as: Snapshot.self)
        let vera = try #require(snap.agents.first { $0.name == ProcessInfo.processInfo.environment["TUCANO_TEST_SEND"] })
        let dm = try #require(try await link.call("openDm", ["agentId": .string(vera.id)])?.plain)
        let sentAt = Date()
        try await link.call("sendMessage", ["conversationId": .string(dm), "text": .string("[teste do app iOS] Responda só: ok")])
        var mine = false, working = false, deltas = 0, final: Message?
        while final == nil, Date().timeIntervalSince(sentAt) < 120, let next = await events.next() {
            guard case .event(let e) = next else { continue }
            switch e {
            case .message(let m) where m.conversationId == dm:
                if m.author == .me || (snap.you != nil && m.author.personId == snap.you) { mine = true }
                if m.author.agentId == vera.id, let run = m.run {
                    if run.isWorking { working = true }
                    if run.status == "done" { final = m }
                }
            case .delta: deltas += 1
            default: break
            }
        }
        print("my message: \(mine) | working seen: \(working) | text pieces live: \(deltas) | reply in \(Int(Date().timeIntervalSince(sentAt))) s: \(final?.text.prefix(60) ?? "none")")
        #expect(mine && working && final != nil)
        await link.stop()
    }
}
