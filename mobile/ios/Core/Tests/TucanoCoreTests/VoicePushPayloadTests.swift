import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice push payload")
struct VoicePushPayloadTests {
    private struct FixtureFile: Decodable {
        let version: Int
        let cases: [PushCase]
    }

    private struct PushCase: Decodable {
        let id: String
        let payload: VoicePushMessage
        let context: VoicePushContext
        let expected: ExpectedDecision
    }

    private struct ExpectedDecision: Decodable {
        let shouldPresentBanner: Bool
        let suppressedReason: String?
        let displayTitle: String
        let displayBody: String
        let route: VoicePushTapRouteKind
        let conversationId: String?
        let threadId: String?
        let approvalId: String?
        let allowsQuickApproveFromNotification: Bool
    }

    private func loadFixture() throws -> FixtureFile {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let url = mobile.appendingPathComponent("fixtures/voice-push-payload.json")
        let data = try Data(contentsOf: url)
        return try JSONDecoder().decode(FixtureFile.self, from: data)
    }

    @Test("Evaluates suppression, privacy, redaction, and routing across fixture cases")
    func evaluateFixtureCases() throws {
        let fixture = try loadFixture()
        #expect(fixture.cases.count >= 26)
        for item in fixture.cases {
            let decision = VoicePushPayload.evaluate(item.payload, context: item.context)
            #expect(decision.shouldPresentBanner == item.expected.shouldPresentBanner, "Case \(item.id) shouldPresentBanner")
            #expect(decision.suppressedReason == item.expected.suppressedReason, "Case \(item.id) suppressedReason")
            #expect(decision.displayTitle == item.expected.displayTitle, "Case \(item.id) displayTitle: \(decision.displayTitle)")
            #expect(decision.displayBody == item.expected.displayBody, "Case \(item.id) displayBody: \(decision.displayBody)")
            #expect(decision.tapAction.route == item.expected.route, "Case \(item.id) route")
            #expect(decision.tapAction.conversationId == item.expected.conversationId, "Case \(item.id) conversationId")
            #expect(decision.tapAction.threadId == item.expected.threadId, "Case \(item.id) threadId")
            #expect(decision.tapAction.approvalId == item.expected.approvalId, "Case \(item.id) approvalId")
            #expect(decision.tapAction.allowsQuickApproveFromNotification == false, "Case \(item.id) quick approve invariant")
        }
    }

    @Test("Never allows quick approve even when decoded JSON sets it true")
    func tamperedTapActionInvariant() throws {
        let json = Data(#"{"route":"openApprovalHold","approvalId":"a1","allowsQuickApproveFromNotification":true}"#.utf8)
        let decoded = try JSONDecoder().decode(VoicePushTapAction.self, from: json)
        #expect(decoded.allowsQuickApproveFromNotification == false)
    }

    @Test("Truncates by Unicode scalar count without splitting emojis")
    func truncatesUnicodeScalars() {
        let input = String(repeating: "🦜", count: 160)
        let out = VoicePushPayload.sanitizeText(input)
        #expect(out.unicodeScalars.count == VoicePushPayload.maxDisplayScalars)
        #expect(out.hasSuffix("…"))
    }
}
