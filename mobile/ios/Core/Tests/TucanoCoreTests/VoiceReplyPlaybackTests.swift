import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice reply playback")
struct VoiceReplyPlaybackTests {
    private struct Fixture: Decodable, Sendable {
        let sanitizeCases: [SanitizeCase]
        let chunkCases: [ChunkCase]
        let playbackCases: [PlaybackCase]

        struct SanitizeCase: Decodable, Sendable {
            let id: String
            let locale: VoiceLocale
            let input: String
            let expected: String
        }

        struct ChunkCase: Decodable, Sendable {
            let id: String
            let maxChunkScalars: Int
            let input: String
            let expected: [String]
        }

        struct Step: Decodable, Sendable {
            let op: String
            let replyId: String
            let markdown: String
            let locale: VoiceLocale
            let rate: Double

            private enum CodingKeys: String, CodingKey {
                case op
                case replyId
                case markdown
                case locale
                case rate
            }

            init(from decoder: any Decoder) throws {
                let container = try decoder.container(keyedBy: CodingKeys.self)
                self.op = try container.decode(String.self, forKey: .op)
                self.replyId = try container.decodeIfPresent(String.self, forKey: .replyId) ?? ""
                self.markdown = try container.decodeIfPresent(String.self, forKey: .markdown) ?? ""
                self.locale = try container.decodeIfPresent(VoiceLocale.self, forKey: .locale) ?? .ptBR
                self.rate = try container.decodeIfPresent(Double.self, forKey: .rate) ?? 1.0
            }
        }

        struct ExpectedPlayback: Decodable, Sendable {
            let status: VoicePlaybackStatus?
            let rate: Double?
            let currentChunkId: String?
            let currentChunkIdPresent: Bool
            let currentChunkText: String?
            let queueCount: Int?
            let lastInterruptedReplyId: String?
            let completedChunkCount: Int?

            private enum CodingKeys: String, CodingKey {
                case status
                case rate
                case currentChunkId
                case currentChunkText
                case queueCount
                case lastInterruptedReplyId
                case completedChunkCount
            }

            init(from decoder: any Decoder) throws {
                let container = try decoder.container(keyedBy: CodingKeys.self)
                self.status = try container.decodeIfPresent(VoicePlaybackStatus.self, forKey: .status)
                self.rate = try container.decodeIfPresent(Double.self, forKey: .rate)
                self.currentChunkIdPresent = container.contains(.currentChunkId)
                self.currentChunkId = try container.decodeIfPresent(String.self, forKey: .currentChunkId)
                self.currentChunkText = try container.decodeIfPresent(String.self, forKey: .currentChunkText)
                self.queueCount = try container.decodeIfPresent(Int.self, forKey: .queueCount)
                self.lastInterruptedReplyId = try container.decodeIfPresent(String.self, forKey: .lastInterruptedReplyId)
                self.completedChunkCount = try container.decodeIfPresent(Int.self, forKey: .completedChunkCount)
            }
        }

        struct PlaybackCase: Decodable, Sendable {
            let id: String
            let config: VoicePlaybackConfig
            let steps: [Step]
            let expected: ExpectedPlayback

            private enum CodingKeys: String, CodingKey {
                case id
                case config
                case steps
                case expected
            }

            init(from decoder: any Decoder) throws {
                let container = try decoder.container(keyedBy: CodingKeys.self)
                self.id = try container.decode(String.self, forKey: .id)
                self.config = try container.decodeIfPresent(VoicePlaybackConfig.self, forKey: .config) ?? VoicePlaybackConfig()
                self.steps = try container.decodeIfPresent([Step].self, forKey: .steps) ?? []
                self.expected = try container.decode(ExpectedPlayback.self, forKey: .expected)
            }
        }
    }

    private func loadFixture() throws -> Fixture {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-reply-playback.json"))
        return try JSONDecoder().decode(Fixture.self, from: data)
    }

    @Test("All voice reply playback fixture cases match deterministically")
    func fixtureCases() throws {
        let fixture = try loadFixture()
        let totalCases = fixture.sanitizeCases.count + fixture.chunkCases.count + fixture.playbackCases.count
        #expect(totalCases >= 26)

        for entry in fixture.sanitizeCases {
            let got = VoiceSpeechSanitizer.sanitize(entry.input, locale: entry.locale)
            #expect(got == entry.expected, "sanitize case \(entry.id)")
        }

        for entry in fixture.chunkCases {
            let got = VoiceSpeechChunker.split(entry.input, maxChunkScalars: entry.maxChunkScalars)
            #expect(got == entry.expected, "chunk case \(entry.id)")
        }

        for entry in fixture.playbackCases {
            var playback = VoiceReplyPlayback(config: entry.config)
            for step in entry.steps {
                switch step.op {
                case "enqueue":
                    playback.enqueue(replyId: step.replyId, markdown: step.markdown, locale: step.locale)
                case "play":
                    playback.play()
                case "pause":
                    playback.pause()
                case "resume":
                    playback.resume()
                case "skipNext":
                    playback.skipNext()
                case "advanceCompleted":
                    playback.advanceCompleted()
                case "stop":
                    playback.stop()
                case "setRate":
                    playback.setRate(step.rate)
                case "bargeIn":
                    playback.bargeIn()
                default:
                    Issue.record("Unknown op \(step.op) in \(entry.id)")
                }
            }

            let exp = entry.expected
            if let v = exp.status { #expect(playback.state.status == v, "status in \(entry.id)") }
            if let v = exp.rate { #expect(playback.state.rate == v, "rate in \(entry.id)") }
            if exp.currentChunkIdPresent {
                #expect(playback.state.currentChunk?.id == exp.currentChunkId, "currentChunkId in \(entry.id)")
            }
            if let v = exp.currentChunkText {
                #expect(playback.state.currentChunk?.text == v, "currentChunkText in \(entry.id)")
            }
            if let v = exp.queueCount { #expect(playback.state.queue.count == v, "queueCount in \(entry.id)") }
            if let v = exp.lastInterruptedReplyId {
                #expect(playback.state.lastInterruptedReplyId == v, "lastInterruptedReplyId in \(entry.id)")
            }
            if let v = exp.completedChunkCount {
                #expect(playback.state.completedChunkCount == v, "completedChunkCount in \(entry.id)")
            }
        }
    }

    @Test("Non-finite playback rates are ignored safely")
    func nonFiniteRates() {
        var playback = VoiceReplyPlayback()
        playback.setRate(1.25)
        playback.setRate(.nan)
        playback.setRate(.infinity)
        playback.setRate(-.infinity)
        #expect(playback.state.rate == 1.25)
    }

    @Test("Partial VoicePlaybackConfig decodes with defaults")
    func partialConfigDecode() throws {
        let cfg = try JSONDecoder().decode(VoicePlaybackConfig.self, from: Data(#"{"maxQueueChunks":12}"#.utf8))
        #expect(cfg.minRate == 0.75)
        #expect(cfg.maxRate == 1.75)
        #expect(cfg.defaultRate == 1.0)
        #expect(cfg.maxChunkScalars == 180)
        #expect(cfg.maxQueueChunks == 12)
    }
}
