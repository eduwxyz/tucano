import Foundation
import Testing
@testable import TucanoCore

@Suite("VoiceApprovalGuard")
struct VoiceApprovalGuardTests {
    private struct Fixture: Decodable {
        let version: Int
        let cases: [Case]

        enum CodingKeys: String, CodingKey {
            case version, cases
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            version = try c.decodeIfPresent(Int.self, forKey: .version) ?? 1
            cases = try c.decodeIfPresent([Case].self, forKey: .cases) ?? []
        }
    }

    private struct Expected: Decodable {
        let risk: VoiceRiskLevel
        let confirmation: VoiceConfirmationRequirement
        let allowVoiceAutoApprove: Bool
        let allowAlways: Bool
        let requiresApprovalHash: Bool
        let hasValidApprovalHash: Bool
        let canProceed: Bool

        enum CodingKeys: String, CodingKey {
            case risk, confirmation, allowVoiceAutoApprove, allowAlways
            case requiresApprovalHash, hasValidApprovalHash, canProceed
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            risk = try c.decodeIfPresent(VoiceRiskLevel.self, forKey: .risk) ?? .low
            confirmation = try c.decodeIfPresent(VoiceConfirmationRequirement.self, forKey: .confirmation) ?? .previewAndTap
            allowVoiceAutoApprove = try c.decodeIfPresent(Bool.self, forKey: .allowVoiceAutoApprove) ?? false
            allowAlways = try c.decodeIfPresent(Bool.self, forKey: .allowAlways) ?? false
            requiresApprovalHash = try c.decodeIfPresent(Bool.self, forKey: .requiresApprovalHash) ?? false
            hasValidApprovalHash = try c.decodeIfPresent(Bool.self, forKey: .hasValidApprovalHash) ?? false
            canProceed = try c.decodeIfPresent(Bool.self, forKey: .canProceed) ?? false
        }
    }

    private struct Case: Decodable {
        let name: String
        let request: VoiceActionRequest
        let expected: Expected

        enum CodingKeys: String, CodingKey {
            case name, request, expected
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            request = try c.decodeIfPresent(VoiceActionRequest.self, forKey: .request) ?? VoiceActionRequest()
            expected = try c.decode(Expected.self, forKey: .expected)
        }
    }

    private func loadFixture() throws -> Fixture {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-approval-guard.json"))
        return try JSONDecoder().decode(Fixture.self, from: data)
    }

    @Test("Global iron invariants prohibit voice auto-approve and always flag")
    func ironInvariants() {
        #expect(VoiceApprovalGuard.allowVoiceAutoApprove == false)
        #expect(VoiceApprovalGuard.allowAlwaysFlagForVoice == false)
        let proxy = VoiceApprovalGuard.evaluate(VoiceActionRequest(toolName: "composio_proxy_execute", actionSummary: "Proxy call", originatedByVoice: true))
        #expect(proxy.risk == .highRisk)
        #expect(proxy.confirmation == .holdAndBiometric)
        #expect(proxy.allowAlways == false)
        #expect(proxy.requiresApprovalHash == true)
        #expect(proxy.canProceed == false)
    }

    @Test("Matches every shared approval guard fixture scenario")
    func fixtureScenarios() throws {
        let fixture = try loadFixture()
        #expect(fixture.cases.count >= 18)
        for tc in fixture.cases {
            let got = VoiceApprovalGuard.evaluate(tc.request)
            #expect(got.risk == tc.expected.risk, "\(tc.name)")
            #expect(got.confirmation == tc.expected.confirmation, "\(tc.name)")
            #expect(got.allowVoiceAutoApprove == false, "\(tc.name)")
            #expect(got.allowVoiceAutoApprove == tc.expected.allowVoiceAutoApprove, "\(tc.name)")
            #expect(got.allowAlways == tc.expected.allowAlways, "\(tc.name)")
            #expect(got.requiresApprovalHash == tc.expected.requiresApprovalHash, "\(tc.name)")
            #expect(got.hasValidApprovalHash == tc.expected.hasValidApprovalHash, "\(tc.name)")
            #expect(got.canProceed == tc.expected.canProceed, "\(tc.name)")
        }
    }
}
