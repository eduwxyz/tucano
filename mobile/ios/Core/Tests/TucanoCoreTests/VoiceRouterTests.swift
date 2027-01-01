import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice destination routing")
struct VoiceRouterTests {
    private struct FixtureFile: Decodable {
        let agents: [Agent]
        let cases: [FixtureCase]
        let contextualStrings: ContextualStringsExpectation
    }

    private struct FixtureCase: Decodable {
        let id: String
        let transcript: String
        let context: VoiceRoutingContext?
        let expectedAgentId: String?
        let expectedKind: VoiceMatchKind
        let expectedPrompt: String
        let expectedAmbiguous: Bool
        let expectedTopCandidates: [String]?
    }

    private struct ContextualStringsExpectation: Decodable {
        let extraAliases: [String: [String]]
        let mustInclude: [String]
        let mustExclude: [String]
    }

    private func loadFixture() throws -> FixtureFile {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-routing.json"))
        return try JSONDecoder().decode(FixtureFile.self, from: data)
    }

    @Test("Matches every shared fixture case identically to TypeScript")
    func sharedFixtureCases() throws {
        let fixture = try loadFixture()
        #expect(fixture.cases.count >= 45)

        for item in fixture.cases {
            let route = VoiceRouter.route(
                item.transcript,
                agents: fixture.agents,
                context: item.context ?? VoiceRoutingContext()
            )
            #expect(route.agentId == item.expectedAgentId, "\(item.id): agentId")
            #expect(route.kind == item.expectedKind, "\(item.id): kind")
            #expect(route.cleanedPrompt == item.expectedPrompt, "\(item.id): prompt")
            #expect(route.ambiguous == item.expectedAmbiguous, "\(item.id): ambiguous")

            if let top = item.expectedTopCandidates {
                let got = Array(route.candidates.prefix(top.count).map(\.agentId))
                #expect(got == top, "\(item.id): top candidates")
            }

            // Archived agents must never appear in candidates.
            #expect(!route.candidates.contains { $0.agentId == "bruno-old" }, "\(item.id): archived excluded")
        }
    }

    @Test("Builds deduplicated, sorted contextualStrings excluding archived agents")
    func contextualStrings() throws {
        let fixture = try loadFixture()
        let hints = VoiceRouter.contextualStrings(
            for: fixture.agents,
            extraAliases: fixture.contextualStrings.extraAliases
        )

        let folded = hints.map(VoiceRouter.fold)
        #expect(Set(folded).count == hints.count)
        #expect(folded == folded.sorted())

        let hintSet = Set(hints)
        for expected in fixture.contextualStrings.mustInclude {
            #expect(hintSet.contains(expected), "missing contextual string: \(expected)")
        }
        for excluded in fixture.contextualStrings.mustExclude {
            #expect(!hintSet.contains(excluded), "unexpected contextual string: \(excluded)")
        }
    }

    @Test("Returns nil destination when no active agents exist")
    func emptyAgents() {
        let archived = Agent(id: "old", name: "Bruno", archived: true)
        let route = VoiceRouter.route("Bruno, oi", agents: [archived])
        #expect(route.agentId == nil)
        #expect(route.agentName == nil)
        #expect(route.kind == .fallback)
        #expect(route.candidates.isEmpty)
        #expect(VoiceRouter.contextualStrings(for: [archived]).isEmpty)
    }

    @Test("Breaks ties by entry flag when no pin or recent history exists")
    func entryTieBreak() {
        let a = Agent(id: "ana-1", name: "Ana Clara", entry: false)
        let b = Agent(id: "ana-2", name: "Ana Paula", entry: true)
        let route = VoiceRouter.route("Ana, revisa isso", agents: [a, b])
        #expect(route.agentId == "ana-2")
        #expect(!route.ambiguous)
        #expect(route.candidates.map(\.agentId) == ["ana-2", "ana-1"])
    }

    @Test("Decodes empty and partial VoiceRoutingContext payloads using defaults")
    func decodesPartialContext() throws {
        let empty = try JSONDecoder().decode(VoiceRoutingContext.self, from: Data("{}".utf8))
        #expect(empty == VoiceRoutingContext())

        let partial = try JSONDecoder().decode(
            VoiceRoutingContext.self,
            from: Data(#"{"pinnedIds":["ana-paula"]}"#.utf8)
        )
        #expect(partial.pinnedIds == ["ana-paula"])
        #expect(partial.recentAgentIds.isEmpty)
        #expect(partial.defaultAgentId == nil)
        #expect(partial.aliases.isEmpty)

        let roundTripped = try JSONDecoder().decode(
            VoiceRoutingContext.self,
            from: JSONEncoder().encode(partial)
        )
        #expect(roundTripped == partial)
    }

    @Test("Routes deterministically under 5ms on average in debug builds")
    func performance() throws {
        let fixture = try loadFixture()
        let clock = ContinuousClock()
        let iterations = 20
        let elapsed = clock.measure {
            for _ in 0..<iterations {
                for item in fixture.cases {
                    _ = VoiceRouter.route(
                        item.transcript,
                        agents: fixture.agents,
                        context: item.context ?? VoiceRoutingContext()
                    )
                }
            }
        }
        let totalMs = Double(elapsed.components.seconds) * 1000.0
            + Double(elapsed.components.attoseconds) / 1e15
        let avgMs = totalMs / Double(iterations * fixture.cases.count)
        // Debug builds on loaded macOS CI runners run significantly slower than release builds.
        #expect(avgMs < 5.0)
    }
}
