import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice session queue (4G idempotency & scoped SSE cursors)")
struct VoiceSessionQueueTests {
    private struct FixtureFile: Decodable {
        let scenarios: [Scenario]

        private enum CodingKeys: String, CodingKey {
            case scenarios
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            self.scenarios = try container.decodeIfPresent([Scenario].self, forKey: .scenarios) ?? []
        }
    }

    private struct Scenario: Decodable {
        let name: String
        let config: VoiceQueueConfig?
        let steps: [Step]
        let expectItems: [ExpectedItem]?
        let expectDue: [ExpectedDue]?
        let expectCursors: [ExpectedCursor]?

        private enum CodingKeys: String, CodingKey {
            case name, config, steps, expectItems, expectDue, expectCursors
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.name = try c.decode(String.self, forKey: .name)
            self.config = try c.decodeIfPresent(VoiceQueueConfig.self, forKey: .config)
            self.steps = try c.decodeIfPresent([Step].self, forKey: .steps) ?? []
            self.expectItems = try c.decodeIfPresent([ExpectedItem].self, forKey: .expectItems)
            self.expectDue = try c.decodeIfPresent([ExpectedDue].self, forKey: .expectDue)
            self.expectCursors = try c.decodeIfPresent([ExpectedCursor].self, forKey: .expectCursors)
        }
    }

    private struct Step: Decodable {
        let op: String
        let serverId: String?
        let accountKey: String?
        let conversationId: String?
        let agentId: String?
        let text: String?
        let newText: String?
        let clientMessageId: String?
        let newClientMessageId: String?
        let serverMessageId: String?
        let deduplicated: Bool?
        let kind: VoiceSendFailureKind?
        let httpStatus: Int?
        let errorCode: String?
        let error: String?
        let eventId: String?
        let nowMs: Int64?
        let expectError: String?
        let expectBool: Bool?

        private enum CodingKeys: String, CodingKey {
            case op, serverId, accountKey, conversationId, agentId, text, newText
            case clientMessageId, newClientMessageId, serverMessageId, deduplicated
            case kind, httpStatus, errorCode, error, eventId, nowMs, expectError, expectBool
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.op = try c.decode(String.self, forKey: .op)
            self.serverId = try c.decodeIfPresent(String.self, forKey: .serverId)
            self.accountKey = try c.decodeIfPresent(String.self, forKey: .accountKey)
            self.conversationId = try c.decodeIfPresent(String.self, forKey: .conversationId)
            self.agentId = try c.decodeIfPresent(String.self, forKey: .agentId)
            self.text = try c.decodeIfPresent(String.self, forKey: .text)
            self.newText = try c.decodeIfPresent(String.self, forKey: .newText)
            self.clientMessageId = try c.decodeIfPresent(String.self, forKey: .clientMessageId)
            self.newClientMessageId = try c.decodeIfPresent(String.self, forKey: .newClientMessageId)
            self.serverMessageId = try c.decodeIfPresent(String.self, forKey: .serverMessageId)
            self.deduplicated = try c.decodeIfPresent(Bool.self, forKey: .deduplicated)
            self.kind = try c.decodeIfPresent(VoiceSendFailureKind.self, forKey: .kind)
            self.httpStatus = try c.decodeIfPresent(Int.self, forKey: .httpStatus)
            self.errorCode = try c.decodeIfPresent(String.self, forKey: .errorCode)
            self.error = try c.decodeIfPresent(String.self, forKey: .error)
            self.eventId = try c.decodeIfPresent(String.self, forKey: .eventId)
            self.nowMs = try c.decodeIfPresent(Int64.self, forKey: .nowMs)
            self.expectError = try c.decodeIfPresent(String.self, forKey: .expectError)
            self.expectBool = try c.decodeIfPresent(Bool.self, forKey: .expectBool)
        }
    }

    private struct ExpectedItem: Decodable {
        let clientMessageId: String
        let serverId: String?
        let hasConversationId: Bool
        let conversationId: String?
        let hasAgentId: Bool
        let agentId: String?
        let text: String?
        let status: VoiceQueueItemStatus?
        let attempts: Int?
        let nextAttemptAtMs: Int64?
        let serverMessageId: String?
        let deduplicated: Bool?
        let hasLastError: Bool
        let lastError: String?

        private enum CodingKeys: String, CodingKey {
            case clientMessageId, serverId, conversationId, agentId, text, status
            case attempts, nextAttemptAtMs, serverMessageId, deduplicated, lastError
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.clientMessageId = try c.decode(String.self, forKey: .clientMessageId)
            self.serverId = try c.decodeIfPresent(String.self, forKey: .serverId)
            self.hasConversationId = c.contains(.conversationId)
            self.conversationId = try c.decodeIfPresent(String.self, forKey: .conversationId)
            self.hasAgentId = c.contains(.agentId)
            self.agentId = try c.decodeIfPresent(String.self, forKey: .agentId)
            self.text = try c.decodeIfPresent(String.self, forKey: .text)
            self.status = try c.decodeIfPresent(VoiceQueueItemStatus.self, forKey: .status)
            self.attempts = try c.decodeIfPresent(Int.self, forKey: .attempts)
            self.nextAttemptAtMs = try c.decodeIfPresent(Int64.self, forKey: .nextAttemptAtMs)
            self.serverMessageId = try c.decodeIfPresent(String.self, forKey: .serverMessageId)
            self.deduplicated = try c.decodeIfPresent(Bool.self, forKey: .deduplicated)
            self.hasLastError = c.contains(.lastError)
            self.lastError = try c.decodeIfPresent(String.self, forKey: .lastError)
        }
    }

    private struct ExpectedDue: Decodable {
        let serverId: String
        let nowMs: Int64
        let ids: [String]
    }

    private struct ExpectedCursor: Decodable {
        let serverId: String
        let accountKey: String
        let eventId: String?

        private enum CodingKeys: String, CodingKey {
            case serverId, accountKey, eventId
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.serverId = try c.decode(String.self, forKey: .serverId)
            self.accountKey = try c.decode(String.self, forKey: .accountKey)
            self.eventId = try c.decodeIfPresent(String.self, forKey: .eventId)
        }
    }

    private func loadFixture() throws -> FixtureFile {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-session-queue.json"))
        return try JSONDecoder().decode(FixtureFile.self, from: data)
    }

    @Test("All shared fixture scenarios execute identically")
    func fixtureScenarios() throws {
        let fixture = try loadFixture()
        #expect(fixture.scenarios.count >= 28)

        for scenario in fixture.scenarios {
            var queue = VoiceSessionQueue(config: scenario.config ?? VoiceQueueConfig())

            for (idx, step) in scenario.steps.enumerated() {
                var caughtError: String?
                do {
                    switch step.op {
                    case "enqueue":
                        try queue.enqueue(
                            serverId: step.serverId ?? "",
                            conversationId: step.conversationId,
                            agentId: step.agentId,
                            text: step.text ?? "",
                            clientMessageId: step.clientMessageId ?? "",
                            nowMs: step.nowMs ?? 0
                        )
                    case "markSending":
                        try queue.markSending(
                            clientMessageId: step.clientMessageId ?? "",
                            nowMs: step.nowMs ?? 0,
                            serverId: step.serverId
                        )
                    case "markDelivered":
                        try queue.markDelivered(
                            clientMessageId: step.clientMessageId ?? "",
                            serverMessageId: step.serverMessageId,
                            deduplicated: step.deduplicated ?? false,
                            nowMs: step.nowMs ?? 0,
                            serverId: step.serverId
                        )
                    case "markFailed":
                        try queue.markFailed(
                            clientMessageId: step.clientMessageId ?? "",
                            kind: step.kind ?? .transient,
                            error: step.error,
                            nowMs: step.nowMs ?? 0,
                            serverId: step.serverId
                        )
                    case "markFailedHttp":
                        let kind = VoiceSendFailureKind.classify(httpStatus: step.httpStatus, errorCode: step.errorCode)
                        try queue.markFailed(
                            clientMessageId: step.clientMessageId ?? "",
                            kind: kind,
                            error: step.error,
                            nowMs: step.nowMs ?? 0,
                            serverId: step.serverId
                        )
                    case "cancel":
                        try queue.cancel(
                            clientMessageId: step.clientMessageId ?? "",
                            nowMs: step.nowMs ?? 0,
                            serverId: step.serverId
                        )
                    case "revise":
                        try queue.revise(
                            clientMessageId: step.clientMessageId ?? "",
                            newText: step.newText ?? "",
                            newClientMessageId: step.newClientMessageId ?? "",
                            nowMs: step.nowMs ?? 0,
                            serverId: step.serverId
                        )
                    case "prune":
                        queue.prune(nowMs: step.nowMs ?? 0)
                    case "compact":
                        queue.compact()
                    case "recordCursor":
                        let result = queue.recordCursor(
                            serverId: step.serverId ?? "",
                            accountKey: step.accountKey ?? "",
                            eventId: step.eventId ?? "",
                            nowMs: step.nowMs ?? 0
                        )
                        if let expected = step.expectBool {
                            #expect(result == expected, "\(scenario.name) step \(idx)")
                        }
                    case "handleSseReset":
                        queue.handleSseReset(
                            serverId: step.serverId ?? "",
                            accountKey: step.accountKey ?? "",
                            nowMs: step.nowMs ?? 0
                        )
                    case "clearAccount":
                        queue.clearAccount(serverId: step.serverId ?? "", accountKey: step.accountKey ?? "")
                    case "clearServer":
                        queue.clearServer(serverId: step.serverId ?? "")
                    default:
                        Issue.record("Unknown step op \(step.op) in \(scenario.name)")
                    }
                } catch let error as VoiceQueueError {
                    caughtError = error.rawValue
                }

                #expect(caughtError == step.expectError, "\(scenario.name) step \(idx) (\(step.op))")
            }

            if let expectItems = scenario.expectItems {
                let actualItems = queue.allItems
                #expect(actualItems.count == expectItems.count, "\(scenario.name) item count")
                for expected in expectItems {
                    let actual = try #require(actualItems.first { $0.clientMessageId == expected.clientMessageId }, "\(scenario.name) missing \(expected.clientMessageId)")
                    if let s = expected.serverId { #expect(actual.serverId == s) }
                    if expected.hasConversationId { #expect(actual.conversationId == expected.conversationId) }
                    if expected.hasAgentId { #expect(actual.agentId == expected.agentId) }
                    if let t = expected.text { #expect(actual.text == t) }
                    if let st = expected.status { #expect(actual.status == st) }
                    if let a = expected.attempts { #expect(actual.attempts == a) }
                    if let n = expected.nextAttemptAtMs { #expect(actual.nextAttemptAtMs == n) }
                    if let sm = expected.serverMessageId { #expect(actual.serverMessageId == sm) }
                    if let d = expected.deduplicated { #expect(actual.deduplicated == d) }
                    if expected.hasLastError { #expect(actual.lastError == expected.lastError) }
                }
            }

            if let expectDue = scenario.expectDue {
                for due in expectDue {
                    let ids = queue.dueItems(serverId: due.serverId, nowMs: due.nowMs).map(\.clientMessageId)
                    #expect(ids == due.ids, "\(scenario.name) dueItems(\(due.serverId), \(due.nowMs))")
                }
            }

            if let expectCursors = scenario.expectCursors {
                for cursor in expectCursors {
                    #expect(
                        queue.cursorFor(serverId: cursor.serverId, accountKey: cursor.accountKey) == cursor.eventId,
                        "\(scenario.name) cursor(\(cursor.serverId), \(cursor.accountKey))"
                    )
                }
            }
        }
    }

    @Test("Snapshot JSON roundtrip preserves items, retry state, and scoped cursors")
    func snapshotRoundtrip() throws {
        var queue = VoiceSessionQueue()
        try queue.enqueue(serverId: "srv-1", agentId: "nina", text: "Áudio 4G", clientMessageId: "v-rt-1", nowMs: 1_000)
        try queue.markSending(clientMessageId: "v-rt-1", nowMs: 1_000)
        try queue.markFailed(clientMessageId: "v-rt-1", kind: .transient, error: "offline", nowMs: 1_200)
        queue.recordCursor(serverId: "srv-1", accountKey: "owner", eventId: "001122334455:7", nowMs: 1_300)

        let json = try queue.encodeSnapshotJSON()
        let restored = try VoiceSessionQueue(snapshotJSON: json)
        #expect(restored == queue)
        #expect(restored.cursorFor(serverId: "srv-1", accountKey: "owner") == "001122334455:7")
    }

    @Test("Partial JSON decoding applies defaults for VoiceQueueConfig and VoiceSessionSnapshot")
    func partialCodableDefaults() throws {
        let cfg = try JSONDecoder().decode(VoiceQueueConfig.self, from: Data("{}".utf8))
        #expect(cfg == VoiceQueueConfig())

        let snap = try JSONDecoder().decode(VoiceSessionSnapshot.self, from: Data("{}".utf8))
        #expect(snap.version == VoiceSessionSnapshot.currentVersion)
        #expect(snap.items.isEmpty && snap.cursors.isEmpty)
    }

    @Test("HTTP and error code failure classification")
    func failureClassification() {
        #expect(VoiceSendFailureKind.classify(httpStatus: nil) == .transient)
        #expect(VoiceSendFailureKind.classify(httpStatus: 429) == .transient)
        #expect(VoiceSendFailureKind.classify(httpStatus: 503) == .transient)
        #expect(VoiceSendFailureKind.classify(httpStatus: 400) == .permanent)
        #expect(VoiceSendFailureKind.classify(httpStatus: 401) == .permanent)
        #expect(VoiceSendFailureKind.classify(httpStatus: 403) == .permanent)
        #expect(VoiceSendFailureKind.classify(httpStatus: 404) == .permanent)
        #expect(VoiceSendFailureKind.classify(httpStatus: 500, errorCode: "archived") == .permanent)
    }

    @Test("makeClientMessageId produces valid deterministic IDs when seeded")
    func clientMessageIdGenerator() {
        let id = VoiceSessionQueue.makeClientMessageId(prefix: "voice", seed: "abc 123/def")
        #expect(id == "voice-abc123def")
        #expect(VoiceSessionQueue.isValidClientMessageId(id))
    }
}
