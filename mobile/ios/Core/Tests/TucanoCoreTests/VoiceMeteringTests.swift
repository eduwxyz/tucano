import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice metering and speech hints")
struct VoiceMeteringTests {
    private static let tolerance = 1e-4

    private struct Fixture: Decodable {
        let config: VoiceMeterConfig
        let conversions: [ConversionCase]
        let sequences: [SequenceCase]
        let contextualStrings: [ContextualCase]
    }

    private struct ConversionCase: Decodable {
        let name: String
        let rms: Double
        let dbfs: Double
        let rawLevel: Double
        let clipping: Bool
    }

    private struct ExpectedReading: Decodable {
        let dbfs: Double
        let rawLevel: Double
        let level: Double
        let speaking: Bool
        let heardSpeech: Bool
        let silenceMs: Double
        let state: VoiceActivityState
        let shouldAutoStop: Bool
        let clipping: Bool
    }

    private struct SequenceStep: Decodable {
        let rms: Double
        let dtMs: Double
        let expected: ExpectedReading
    }

    private struct SequenceCase: Decodable {
        let name: String
        let description: String
        let config: VoiceMeterConfig
        let steps: [SequenceStep]

        enum CodingKeys: String, CodingKey {
            case name
            case description
            case config
            case steps
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.name = try c.decode(String.self, forKey: .name)
            self.description = try c.decodeIfPresent(String.self, forKey: .description) ?? ""
            self.config = try c.decodeIfPresent(VoiceMeterConfig.self, forKey: .config) ?? .default
            self.steps = try c.decode([SequenceStep].self, forKey: .steps)
        }
    }

    private struct ContextualCase: Decodable {
        let name: String
        let agents: [Agent]
        let aliases: [String: [String]]
        let includeCommands: Bool
        let maxCount: Int
        let expected: [String]

        enum CodingKeys: String, CodingKey {
            case name
            case agents
            case aliases
            case includeCommands
            case maxCount
            case expected
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.name = try c.decode(String.self, forKey: .name)
            self.agents = try c.decode([Agent].self, forKey: .agents)
            self.aliases = try c.decodeIfPresent([String: [String]].self, forKey: .aliases) ?? [:]
            self.includeCommands = try c.decodeIfPresent(Bool.self, forKey: .includeCommands) ?? true
            self.maxCount = try c.decodeIfPresent(Int.self, forKey: .maxCount) ?? 100
            self.expected = try c.decode([String].self, forKey: .expected)
        }
    }

    private func loadFixture() throws -> Fixture {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-metering.json"))
        return try JSONDecoder().decode(Fixture.self, from: data)
    }

    private func close(_ a: Double, _ b: Double) -> Bool {
        abs(a - b) <= Self.tolerance
    }

    @Test("RMS to dBFS and normalized level conversions match shared fixture")
    func conversions() throws {
        let fixture = try loadFixture()
        for item in fixture.conversions {
            var meter = VoiceMeter(config: fixture.config)
            let reading = meter.ingest(rms: item.rms, dtMs: 0.0)
            #expect(close(reading.dbfs, item.dbfs), "\(item.name): dbfs \(reading.dbfs) != \(item.dbfs)")
            #expect(close(reading.rawLevel, item.rawLevel), "\(item.name): rawLevel \(reading.rawLevel) != \(item.rawLevel)")
            #expect(reading.clipping == item.clipping, "\(item.name): clipping \(reading.clipping) != \(item.clipping)")
        }
    }

    @Test("RMS helper handles empty buffers and non-finite samples safely")
    func rmsSafety() {
        #expect(VoiceMeter.rms(of: []) == 0.0)
        #expect(VoiceMeter.rms(of: [Float.nan, Float.infinity, -Float.infinity]) == 0.0)
        #expect(close(VoiceMeter.rms(of: [Float.nan, 0.5, -0.5]), 0.5))
        #expect(close(VoiceMeter.rms(of: [0.0, 0.0, 0.0]), 0.0))

        var meter = VoiceMeter()
        let reading = meter.ingest(samples: [0.3, -0.3, 0.3, -0.3], dtMs: 16.667)
        #expect(close(reading.rms, 0.3))
        #expect(reading.level > 0.0)
    }

    @Test("All temporal EMA and hysteresis VAD sequences match shared fixture")
    func sequences() throws {
        let fixture = try loadFixture()
        for seq in fixture.sequences {
            var meter = VoiceMeter(config: seq.config)
            for (idx, step) in seq.steps.enumerated() {
                let actual = meter.ingest(rms: step.rms, dtMs: step.dtMs)
                let exp = step.expected
                let ctx = "\(seq.name)[\(idx)]"
                #expect(close(actual.dbfs, exp.dbfs), "\(ctx): dbfs \(actual.dbfs) != \(exp.dbfs)")
                #expect(close(actual.rawLevel, exp.rawLevel), "\(ctx): rawLevel \(actual.rawLevel) != \(exp.rawLevel)")
                #expect(close(actual.level, exp.level), "\(ctx): level \(actual.level) != \(exp.level)")
                #expect(actual.speaking == exp.speaking, "\(ctx): speaking \(actual.speaking) != \(exp.speaking)")
                #expect(actual.heardSpeech == exp.heardSpeech, "\(ctx): heardSpeech \(actual.heardSpeech) != \(exp.heardSpeech)")
                #expect(close(actual.silenceMs, exp.silenceMs), "\(ctx): silenceMs \(actual.silenceMs) != \(exp.silenceMs)")
                #expect(actual.state == exp.state, "\(ctx): state \(actual.state) != \(exp.state)")
                #expect(actual.shouldAutoStop == exp.shouldAutoStop, "\(ctx): shouldAutoStop \(actual.shouldAutoStop) != \(exp.shouldAutoStop)")
                #expect(actual.clipping == exp.clipping, "\(ctx): clipping \(actual.clipping) != \(exp.clipping)")
            }

            if seq.name == "reset_after_ready" {
                #expect(meter.state == .readyToSend)
                #expect(meter.reading.shouldAutoStop)
                meter.reset()
                #expect(meter.level == 0.0)
                #expect(meter.state == .idle)
                #expect(!meter.heardSpeech)
                #expect(meter.silenceMs == 0.0)
                #expect(meter.activeSpeechMs == 0.0)
                #expect(!meter.reading.shouldAutoStop)
            }
        }
    }

    @Test("Partial JSON decodes into defaults for VoiceMeterConfig and VoiceMeterReading")
    func partialCodableDecode() throws {
        let partialConfig = try JSONDecoder().decode(VoiceMeterConfig.self, from: Data(#"{"trailingSilenceMs":750}"#.utf8))
        #expect(close(partialConfig.floorDb, VoiceMeterConfig.default.floorDb))
        #expect(close(partialConfig.ceilingDb, VoiceMeterConfig.default.ceilingDb))
        #expect(close(partialConfig.attackMs, VoiceMeterConfig.default.attackMs))
        #expect(close(partialConfig.releaseMs, VoiceMeterConfig.default.releaseMs))
        #expect(close(partialConfig.speechStartLevel, VoiceMeterConfig.default.speechStartLevel))
        #expect(close(partialConfig.speechStopLevel, VoiceMeterConfig.default.speechStopLevel))
        #expect(close(partialConfig.minSpeechMs, VoiceMeterConfig.default.minSpeechMs))
        #expect(close(partialConfig.trailingSilenceMs, 750.0))

        let emptyReading = try JSONDecoder().decode(VoiceMeterReading.self, from: Data(#"{}"#.utf8))
        #expect(emptyReading == VoiceMeterReading.silent)

        let partialReading = try JSONDecoder().decode(VoiceMeterReading.self, from: Data(#"{"state":"readyToSend","shouldAutoStop":true}"#.utf8))
        #expect(partialReading.state == .readyToSend)
        #expect(partialReading.shouldAutoStop)
        #expect(close(partialReading.level, 0.0))
        #expect(close(partialReading.dbfs, VoiceMeterConfig.default.floorDb))
    }

    @Test("Contextual speech hints match shared fixture rules and limits")
    func contextualHints() throws {
        let fixture = try loadFixture()
        for item in fixture.contextualStrings {
            let actual = VoiceSpeechHints.contextualStrings(
                agents: item.agents,
                aliases: item.aliases,
                includeCommands: item.includeCommands,
                maxCount: item.maxCount
            )
            #expect(actual == item.expected, "\(item.name): \(actual) != \(item.expected)")
        }
    }
}
