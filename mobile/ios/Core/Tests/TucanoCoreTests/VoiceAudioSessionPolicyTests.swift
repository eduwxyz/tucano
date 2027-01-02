import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice audio session policy")
struct VoiceAudioSessionPolicyTests {
    private struct Fixture: Decodable, Sendable {
        let cases: [Case]

        struct Expected: Decodable, Sendable {
            let phase: VoiceSessionPhase?
            let micPermission: VoicePermissionStatus?
            let speechPermission: VoicePermissionStatus?
            let route: VoiceAudioRoute?
            let accumulatedText: String?
            let currentSegmentText: String?
            let composedText: String?
            let segmentStartedAtMs: Int64?
            let lastSpeechAtMs: Int64?
            let rolloverCount: Int?
            let needsSettings: Bool?
            let fallbackToKeyboard: Bool?
            let noticeCode: String?
            let noticeCodePresent: Bool
            let shouldAutoSend: Bool?

            private enum CodingKeys: String, CodingKey {
                case phase
                case micPermission
                case speechPermission
                case route
                case accumulatedText
                case currentSegmentText
                case composedText
                case segmentStartedAtMs
                case lastSpeechAtMs
                case rolloverCount
                case needsSettings
                case fallbackToKeyboard
                case noticeCode
                case shouldAutoSend
            }

            init(from decoder: any Decoder) throws {
                let container = try decoder.container(keyedBy: CodingKeys.self)
                self.phase = try container.decodeIfPresent(VoiceSessionPhase.self, forKey: .phase)
                self.micPermission = try container.decodeIfPresent(VoicePermissionStatus.self, forKey: .micPermission)
                self.speechPermission = try container.decodeIfPresent(VoicePermissionStatus.self, forKey: .speechPermission)
                self.route = try container.decodeIfPresent(VoiceAudioRoute.self, forKey: .route)
                self.accumulatedText = try container.decodeIfPresent(String.self, forKey: .accumulatedText)
                self.currentSegmentText = try container.decodeIfPresent(String.self, forKey: .currentSegmentText)
                self.composedText = try container.decodeIfPresent(String.self, forKey: .composedText)
                self.segmentStartedAtMs = try container.decodeIfPresent(Int64.self, forKey: .segmentStartedAtMs)
                self.lastSpeechAtMs = try container.decodeIfPresent(Int64.self, forKey: .lastSpeechAtMs)
                self.rolloverCount = try container.decodeIfPresent(Int.self, forKey: .rolloverCount)
                self.needsSettings = try container.decodeIfPresent(Bool.self, forKey: .needsSettings)
                self.fallbackToKeyboard = try container.decodeIfPresent(Bool.self, forKey: .fallbackToKeyboard)
                self.noticeCodePresent = container.contains(.noticeCode)
                self.noticeCode = try container.decodeIfPresent(String.self, forKey: .noticeCode)
                self.shouldAutoSend = try container.decodeIfPresent(Bool.self, forKey: .shouldAutoSend)
            }
        }

        struct Case: Decodable, Sendable {
            let id: String
            let config: VoiceSessionConfig
            let initial: VoiceAudioSessionState
            let events: [VoiceAudioSessionEvent]
            let expected: Expected

            private enum CodingKeys: String, CodingKey {
                case id
                case config
                case initial
                case events
                case expected
            }

            init(from decoder: any Decoder) throws {
                let container = try decoder.container(keyedBy: CodingKeys.self)
                self.id = try container.decode(String.self, forKey: .id)
                self.config = try container.decodeIfPresent(VoiceSessionConfig.self, forKey: .config) ?? VoiceSessionConfig()
                self.initial = try container.decodeIfPresent(VoiceAudioSessionState.self, forKey: .initial) ?? VoiceAudioSessionPolicy.initial()
                self.events = try container.decodeIfPresent([VoiceAudioSessionEvent].self, forKey: .events) ?? []
                self.expected = try container.decode(Expected.self, forKey: .expected)
            }
        }
    }

    private func loadFixture() throws -> Fixture {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-audio-session.json"))
        return try JSONDecoder().decode(Fixture.self, from: data)
    }

    @Test("All voice audio session fixture cases match deterministically")
    func fixtureCases() throws {
        let fixture = try loadFixture()
        #expect(fixture.cases.count >= 22)

        for entry in fixture.cases {
            var state = entry.initial
            for event in entry.events {
                state = VoiceAudioSessionPolicy.reduce(state: state, event: event, config: entry.config)
                #expect(state.shouldAutoSend == false, "Case \(entry.id) must never auto-send")
            }

            let exp = entry.expected
            if let v = exp.phase { #expect(state.phase == v, "phase in \(entry.id)") }
            if let v = exp.micPermission { #expect(state.micPermission == v, "mic in \(entry.id)") }
            if let v = exp.speechPermission { #expect(state.speechPermission == v, "speech in \(entry.id)") }
            if let v = exp.route { #expect(state.route == v, "route in \(entry.id)") }
            if let v = exp.accumulatedText { #expect(state.accumulatedText == v, "accumulated in \(entry.id)") }
            if let v = exp.currentSegmentText { #expect(state.currentSegmentText == v, "current in \(entry.id)") }
            if let v = exp.composedText { #expect(state.composedText == v, "composed in \(entry.id)") }
            if let v = exp.segmentStartedAtMs { #expect(state.segmentStartedAtMs == v, "segmentStart in \(entry.id)") }
            if let v = exp.lastSpeechAtMs { #expect(state.lastSpeechAtMs == v, "lastSpeech in \(entry.id)") }
            if let v = exp.rolloverCount { #expect(state.rolloverCount == v, "rollover in \(entry.id)") }
            if let v = exp.needsSettings { #expect(state.needsSettings == v, "needsSettings in \(entry.id)") }
            if let v = exp.fallbackToKeyboard { #expect(state.fallbackToKeyboard == v, "fallback in \(entry.id)") }
            if exp.noticeCodePresent { #expect(state.noticeCode == exp.noticeCode, "noticeCode in \(entry.id)") }
            if let v = exp.shouldAutoSend { #expect(state.shouldAutoSend == v, "shouldAutoSend in \(entry.id)") }
        }
    }

    @Test("Partial VoiceSessionConfig decodes missing fields with safe defaults")
    func partialConfigDecode() throws {
        let onlySilence = try JSONDecoder().decode(VoiceSessionConfig.self, from: Data(#"{"silenceTimeoutMs":9000}"#.utf8))
        #expect(onlySilence.maxSegmentMs == 55_000)
        #expect(onlySilence.silenceTimeoutMs == 9_000)

        let empty = try JSONDecoder().decode(VoiceSessionConfig.self, from: Data("{}".utf8))
        #expect(empty == VoiceSessionConfig())
    }
}
