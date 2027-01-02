import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice connection advisor")
struct VoiceConnectionAdvisorTests {
    private struct FixtureFile: Decodable {
        let version: Int
        let classifyCases: [ClassifyCase]
        let adviseCases: [AdviseCase]
        let backoffCases: [BackoffCase]
    }

    private struct ClassifyCase: Decodable {
        let id: String
        let serverUrl: String
        let requireTlsForRemote: Bool
        let expected: VoiceEndpointKind
    }

    private struct AdviseCase: Decodable {
        let id: String
        let input: VoiceConnectionInput
        let expected: ExpectedAdvice
    }

    private struct ExpectedAdvice: Decodable {
        let endpointKind: VoiceEndpointKind
        let status: VoiceConnectionStatus
        let shouldAttemptSocket: Bool
        let shouldQueueLocally: Bool
        let requiresRePair: Bool
        let requiresSettingsAction: Bool
        let messageContains: String
    }

    private struct BackoffCase: Decodable {
        let id: String
        let attempt: Int
        let baseMs: Int64
        let maxMs: Int64
        let jitterSeed: UInt64
        let expectedMs: Int64
    }

    private func loadFixture() throws -> FixtureFile {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let url = mobile.appendingPathComponent("fixtures/voice-connection-advisor.json")
        let data = try Data(contentsOf: url)
        return try JSONDecoder().decode(FixtureFile.self, from: data)
    }

    @Test("Classifies cloud, LAN, VPN tunnel, and invalid endpoints deterministically")
    func classifyFixtureCases() throws {
        let fixture = try loadFixture()
        #expect(fixture.classifyCases.count >= 25)
        for item in fixture.classifyCases {
            let actual = VoiceConnectionAdvisor.classifyEndpoint(
                item.serverUrl,
                requireTlsForRemote: item.requireTlsForRemote
            )
            #expect(actual == item.expected, "Case \(item.id) failed: got \(actual.rawValue), expected \(item.expected.rawValue)")
        }
    }

    @Test("Evaluates advice matrix across transports, permissions, pins, and locales")
    func adviseFixtureCases() throws {
        let fixture = try loadFixture()
        for item in fixture.adviseCases {
            let advice = VoiceConnectionAdvisor.advise(item.input)
            #expect(advice.endpointKind == item.expected.endpointKind, "Case \(item.id) endpointKind")
            #expect(advice.status == item.expected.status, "Case \(item.id) status")
            #expect(advice.shouldAttemptSocket == item.expected.shouldAttemptSocket, "Case \(item.id) shouldAttemptSocket")
            #expect(advice.shouldQueueLocally == item.expected.shouldQueueLocally, "Case \(item.id) shouldQueueLocally")
            #expect(advice.requiresRePair == item.expected.requiresRePair, "Case \(item.id) requiresRePair")
            #expect(advice.requiresSettingsAction == item.expected.requiresSettingsAction, "Case \(item.id) requiresSettingsAction")
            #expect(advice.message.contains(item.expected.messageContains), "Case \(item.id) message: \(advice.message)")
        }
    }

    @Test("Computes overflow-safe deterministic exponential backoff with optional jitter")
    func backoffFixtureCases() throws {
        let fixture = try loadFixture()
        for item in fixture.backoffCases {
            let actual = VoiceConnectionAdvisor.reconnectDelayMs(
                attempt: item.attempt,
                baseMs: item.baseMs,
                maxMs: item.maxMs,
                jitterSeed: item.jitterSeed
            )
            #expect(actual == item.expectedMs, "Case \(item.id) failed: got \(actual), expected \(item.expectedMs)")
            #expect(actual >= 0 && actual <= item.maxMs, "Case \(item.id) out of bounds")
        }
    }

    @Test("Decodes partial input JSON with safe defaults")
    func lenientCodableDefaults() throws {
        let data = Data(#"{"serverUrl":"https://app.tucano.sh","extraField":123}"#.utf8)
        let decoded = try JSONDecoder().decode(VoiceConnectionInput.self, from: data)
        #expect(decoded.serverUrl == "https://app.tucano.sh")
        #expect(decoded.transport == .offline)
        #expect(decoded.localNetworkPermission == .unknown)
        #expect(decoded.tlsPinState == .unpinned)
        #expect(decoded.requireTlsForRemote == true)
        #expect(decoded.locale == .ptBR)
    }
}
