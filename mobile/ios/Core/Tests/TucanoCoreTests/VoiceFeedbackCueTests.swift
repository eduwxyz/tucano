import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice feedback cues")
struct VoiceFeedbackCueTests {
    private struct Fixture: Decodable, Sendable {
        let cases: [Case]

        struct Case: Decodable, Sendable {
            let id: String
            let event: VoiceCueEvent
            let preferences: VoiceFeedbackPreferences
            let context: VoiceCueContext
            let expected: VoiceFeedbackPlan

            private enum CodingKeys: String, CodingKey {
                case id
                case event
                case preferences
                case context
                case expected
            }

            init(from decoder: any Decoder) throws {
                let container = try decoder.container(keyedBy: CodingKeys.self)
                self.id = try container.decode(String.self, forKey: .id)
                self.event = try container.decode(VoiceCueEvent.self, forKey: .event)
                self.preferences = try container.decodeIfPresent(VoiceFeedbackPreferences.self, forKey: .preferences) ?? VoiceFeedbackPreferences()
                self.context = try container.decodeIfPresent(VoiceCueContext.self, forKey: .context) ?? VoiceCueContext()
                self.expected = try container.decode(VoiceFeedbackPlan.self, forKey: .expected)
            }
        }
    }

    private func loadFixture() throws -> Fixture {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-feedback-cue.json"))
        return try JSONDecoder().decode(Fixture.self, from: data)
    }

    @Test("All voice feedback cue fixture cases match deterministically")
    func fixtureCases() throws {
        let fixture = try loadFixture()
        #expect(fixture.cases.count >= 22)

        for entry in fixture.cases {
            let plan = VoiceFeedbackCue.resolve(
                event: entry.event,
                preferences: entry.preferences,
                context: entry.context
            )
            #expect(plan == entry.expected, "cue case \(entry.id)")
        }
    }

    @Test("Every cue event resolves to a non-empty announcement in both locales")
    func allEventsCovered() {
        for event in VoiceCueEvent.allCases {
            for locale in [VoiceLocale.ptBR, VoiceLocale.enUS] {
                let plan = VoiceFeedbackCue.resolve(
                    event: event,
                    preferences: VoiceFeedbackPreferences(locale: locale)
                )
                #expect(!plan.announcement.isEmpty)
            }
        }
    }

    @Test("Agent name is truncated to 40 unicode scalars")
    func agentNameTruncation() {
        let longName = String(repeating: "A", count: 55)
        let sanitized = VoiceFeedbackCue.sanitizeAgentName(longName, locale: .ptBR, lockscreenSafe: true)
        #expect(sanitized?.unicodeScalars.count == 40)
    }

    @Test("Partial VoiceFeedbackPreferences decodes with defaults")
    func partialPreferencesDecode() throws {
        let prefs = try JSONDecoder().decode(VoiceFeedbackPreferences.self, from: Data(#"{"silentMode":true}"#.utf8))
        #expect(prefs.reduceMotion == false)
        #expect(prefs.hapticsEnabled == true)
        #expect(prefs.soundEnabled == true)
        #expect(prefs.silentMode == true)
        #expect(prefs.locale == .ptBR)
        #expect(prefs.lockscreenSafe == false)
    }
}
