import Foundation
import Testing
@testable import TucanoCore

@Suite("VoiceRosterCache")
struct VoiceRosterCacheTests {
    private struct Fixture: Decodable {
        let version: Int
        let cases: [MergeCase]
        let freshnessCases: [FreshnessCase]
        let contextualStringCases: [ContextualStringCase]
        let lenientDecodeCases: [LenientDecodeCase]

        enum CodingKeys: String, CodingKey {
            case version, cases, freshnessCases, contextualStringCases, lenientDecodeCases
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            version = try c.decodeIfPresent(Int.self, forKey: .version) ?? 1
            cases = try c.decodeIfPresent([MergeCase].self, forKey: .cases) ?? []
            freshnessCases = try c.decodeIfPresent([FreshnessCase].self, forKey: .freshnessCases) ?? []
            contextualStringCases = try c.decodeIfPresent([ContextualStringCase].self, forKey: .contextualStringCases) ?? []
            lenientDecodeCases = try c.decodeIfPresent([LenientDecodeCase].self, forKey: .lenientDecodeCases) ?? []
        }
    }

    private struct MergeCase: Decodable {
        let name: String
        let initial: VoiceRosterCacheState
        let remoteEntries: [VoiceRosterEntry]
        let remoteDefaultAgentId: String?
        let generatedAtMs: Int64
        let nowMs: Int64
        let expectedIds: [String]
        let expectedDefaultAgentId: String?
        let expectedUpdatedAtMs: Int64
        let expectedPinned: [String]
        let expectedRecentDmAt: [String: Int64]

        enum CodingKeys: String, CodingKey {
            case name, initial, remoteEntries, remoteDefaultAgentId, generatedAtMs, nowMs
            case expectedIds, expectedDefaultAgentId, expectedUpdatedAtMs, expectedPinned, expectedRecentDmAt
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            initial = try c.decodeIfPresent(VoiceRosterCacheState.self, forKey: .initial) ?? VoiceRosterCacheState()
            remoteEntries = try c.decodeIfPresent([VoiceRosterEntry].self, forKey: .remoteEntries) ?? []
            remoteDefaultAgentId = try c.decodeIfPresent(String.self, forKey: .remoteDefaultAgentId)
            generatedAtMs = try c.decodeIfPresent(Int64.self, forKey: .generatedAtMs) ?? 0
            nowMs = try c.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            expectedIds = try c.decodeIfPresent([String].self, forKey: .expectedIds) ?? []
            expectedDefaultAgentId = try c.decodeIfPresent(String.self, forKey: .expectedDefaultAgentId)
            expectedUpdatedAtMs = try c.decodeIfPresent(Int64.self, forKey: .expectedUpdatedAtMs) ?? 0
            expectedPinned = try c.decodeIfPresent([String].self, forKey: .expectedPinned) ?? []
            expectedRecentDmAt = try c.decodeIfPresent([String: Int64].self, forKey: .expectedRecentDmAt) ?? [:]
        }
    }

    private struct FreshnessCase: Decodable {
        let name: String
        let updatedAtMs: Int64
        let nowMs: Int64
        let expected: VoiceRosterFreshness

        enum CodingKeys: String, CodingKey {
            case name, updatedAtMs, nowMs, expected
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            updatedAtMs = try c.decodeIfPresent(Int64.self, forKey: .updatedAtMs) ?? 0
            nowMs = try c.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            expected = try c.decodeIfPresent(VoiceRosterFreshness.self, forKey: .expected) ?? .expired
        }
    }

    private struct ContextualStringCase: Decodable {
        let name: String
        let entries: [VoiceRosterEntry]
        let extraAliases: [String: [String]]
        let maxCount: Int
        let expected: [String]

        enum CodingKeys: String, CodingKey {
            case name, entries, extraAliases, maxCount, expected
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            entries = try c.decodeIfPresent([VoiceRosterEntry].self, forKey: .entries) ?? []
            extraAliases = try c.decodeIfPresent([String: [String]].self, forKey: .extraAliases) ?? [:]
            maxCount = try c.decodeIfPresent(Int.self, forKey: .maxCount) ?? 100
            expected = try c.decodeIfPresent([String].self, forKey: .expected) ?? []
        }
    }

    private struct LenientDecodeCase: Decodable {
        let name: String
        let json: String
        let expectedServerId: String
        let expectedAccountKey: String
        let expectedVersion: Int
        let expectedUpdatedAtMs: Int64
        let expectedEntryCount: Int
        let expectedFirstAvatarFinish: String?

        enum CodingKeys: String, CodingKey {
            case name, json, expectedServerId, expectedAccountKey, expectedVersion
            case expectedUpdatedAtMs, expectedEntryCount, expectedFirstAvatarFinish
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            json = try c.decodeIfPresent(String.self, forKey: .json) ?? "{}"
            expectedServerId = try c.decodeIfPresent(String.self, forKey: .expectedServerId) ?? ""
            expectedAccountKey = try c.decodeIfPresent(String.self, forKey: .expectedAccountKey) ?? ""
            expectedVersion = try c.decodeIfPresent(Int.self, forKey: .expectedVersion) ?? 1
            expectedUpdatedAtMs = try c.decodeIfPresent(Int64.self, forKey: .expectedUpdatedAtMs) ?? 0
            expectedEntryCount = try c.decodeIfPresent(Int.self, forKey: .expectedEntryCount) ?? 0
            expectedFirstAvatarFinish = try c.decodeIfPresent(String.self, forKey: .expectedFirstAvatarFinish)
        }
    }

    private func loadFixture() throws -> Fixture {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-roster-cache.json"))
        return try JSONDecoder().decode(Fixture.self, from: data)
    }

    @Test("Merge fixtures preserve pins, recent DM activity, order, and idempotency")
    func mergeFixtures() throws {
        let fixture = try loadFixture()
        #expect(fixture.cases.count >= 6)
        for tc in fixture.cases {
            let once = VoiceRosterCache.merge(
                state: tc.initial,
                remoteEntries: tc.remoteEntries,
                remoteDefaultAgentId: tc.remoteDefaultAgentId,
                generatedAtMs: tc.generatedAtMs,
                nowMs: tc.nowMs
            )
            #expect(once.entries.map(\.id) == tc.expectedIds, "\(tc.name)")
            #expect(once.defaultAgentId == tc.expectedDefaultAgentId, "\(tc.name)")
            #expect(once.updatedAtMs == tc.expectedUpdatedAtMs, "\(tc.name)")
            #expect(once.pinnedAgentIds == tc.expectedPinned, "\(tc.name)")
            #expect(once.recentDmAt == tc.expectedRecentDmAt, "\(tc.name)")

            let twice = VoiceRosterCache.merge(
                state: once,
                remoteEntries: tc.remoteEntries,
                remoteDefaultAgentId: tc.remoteDefaultAgentId,
                generatedAtMs: tc.generatedAtMs,
                nowMs: tc.nowMs
            )
            #expect(twice == once, "\(tc.name) must be idempotent")
        }
    }

    @Test("Freshness TTL boundaries")
    func freshnessFixtures() throws {
        let fixture = try loadFixture()
        for tc in fixture.freshnessCases {
            let state = VoiceRosterCacheState(updatedAtMs: tc.updatedAtMs)
            #expect(VoiceRosterCache.freshness(state: state, nowMs: tc.nowMs) == tc.expected, "\(tc.name)")
        }
    }

    @Test("Contextual strings deduplicate, exclude archived, and respect maxCount")
    func contextualFixtures() throws {
        let fixture = try loadFixture()
        for tc in fixture.contextualStringCases {
            let state = VoiceRosterCacheState(entries: tc.entries)
            let got = VoiceRosterCache.contextualStrings(state: state, extraAliases: tc.extraAliases, maxCount: tc.maxCount)
            #expect(got == tc.expected, "\(tc.name)")
        }
    }

    @Test("Lenient JSON decode and persistence roundtrip")
    func lenientDecodeAndRoundtrip() throws {
        let fixture = try loadFixture()
        for tc in fixture.lenientDecodeCases {
            let decoded = try VoiceRosterCache.decodeJSON(Data(tc.json.utf8))
            #expect(decoded.serverId == tc.expectedServerId, "\(tc.name)")
            #expect(decoded.accountKey == tc.expectedAccountKey, "\(tc.name)")
            #expect(decoded.version == tc.expectedVersion, "\(tc.name)")
            #expect(decoded.updatedAtMs == tc.expectedUpdatedAtMs, "\(tc.name)")
            #expect(decoded.entries.count == tc.expectedEntryCount, "\(tc.name)")
            #expect(decoded.entries.first?.avatarFinish?.rawValue == tc.expectedFirstAvatarFinish, "\(tc.name)")

            let roundtrip = try VoiceRosterCache.decodeJSON(VoiceRosterCache.encodeJSON(decoded))
            #expect(roundtrip == decoded, "\(tc.name) roundtrip")
        }
    }
}
