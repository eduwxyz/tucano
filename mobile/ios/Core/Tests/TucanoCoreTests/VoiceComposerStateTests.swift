import Foundation
import Testing
@testable import TucanoCore

@Suite("VoiceComposerState and PocketActivityState")
struct VoiceComposerStateTests {
    private struct FixtureFile: Decodable {
        let roster: [Agent]
        let machineCases: [MachineCase]
        let rankingCases: [RankingCase]
        let paletteCases: [PaletteCase]
        let sanitizerCases: [SanitizerCase]
        let activityCases: [ActivityCase]
    }

    private struct MachineCase: Decodable {
        let id: String
        let useEmptyRoster: Bool?
        let pinnedIds: [String]
        let recentAgentIds: [String]
        let events: [VoiceComposerEvent]
        let expected: MachineExpected
    }

    private struct MachineExpected: Decodable {
        let phase: VoiceComposerPhase
        let rawTranscript: String?
        let text: String?
        let selectedAgentId: String??
        let suggestedAgentId: String??
        let manualOverride: Bool?
        let audioLevel: Double?
        let speaking: Bool?
        let draftSaved: Bool?
        let pendingClientMessageId: String??
        let errorMessage: String??
        let canSend: Bool

        enum CodingKeys: String, CodingKey {
            case phase, rawTranscript, text, selectedAgentId, suggestedAgentId
            case manualOverride, audioLevel, speaking, draftSaved
            case pendingClientMessageId, errorMessage, canSend
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            phase = try c.decode(VoiceComposerPhase.self, forKey: .phase)
            rawTranscript = try? c.decodeIfPresent(String.self, forKey: .rawTranscript)
            text = try? c.decodeIfPresent(String.self, forKey: .text)
            selectedAgentId = c.contains(.selectedAgentId) ? .some(try c.decodeIfPresent(String.self, forKey: .selectedAgentId)) : .none
            suggestedAgentId = c.contains(.suggestedAgentId) ? .some(try c.decodeIfPresent(String.self, forKey: .suggestedAgentId)) : .none
            manualOverride = try? c.decodeIfPresent(Bool.self, forKey: .manualOverride)
            audioLevel = try? c.decodeIfPresent(Double.self, forKey: .audioLevel)
            speaking = try? c.decodeIfPresent(Bool.self, forKey: .speaking)
            draftSaved = try? c.decodeIfPresent(Bool.self, forKey: .draftSaved)
            pendingClientMessageId = c.contains(.pendingClientMessageId) ? .some(try c.decodeIfPresent(String.self, forKey: .pendingClientMessageId)) : .none
            errorMessage = c.contains(.errorMessage) ? .some(try c.decodeIfPresent(String.self, forKey: .errorMessage)) : .none
            canSend = try c.decode(Bool.self, forKey: .canSend)
        }
    }

    private struct RankingCase: Decodable {
        let id: String
        let pinnedIds: [String]
        let recentAgentIds: [String]
        let selectedAgentId: String?
        let expectedOrder: [String]
        let expectedPinned: [String]
        let expectedSelected: String?
    }

    private struct PaletteCase: Decodable {
        let id: String
        let colorName: String
        let customColor: String?
        let isDark: Bool
        let oled: Bool
        let expected: VoiceComposerPalette
    }

    private struct SanitizerCase: Decodable {
        let id: String
        let input: String
        let maxLength: Int
        let expected: String
    }

    private struct ActivityCase: Decodable {
        let id: String
        let agentId: String
        let agentName: String
        let queuedSummary: String
        let queuedAtMs: Int64
        let workingSummary: String?
        let workingAtMs: Int64?
        let approvalCount: Int
        let highRisk: Bool
        let approvalAtMs: Int64
        let expectedAllowsOneTapOnApproval: Bool
        let replyPreview: String?
        let replyAtMs: Int64?
        let expectedPreview: String?
        let failReason: String?
        let failAtMs: Int64?
        let expectedFailSummary: String?
    }

    private func loadFixture() throws -> FixtureFile {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-composer.json"))
        return try JSONDecoder().decode(FixtureFile.self, from: data)
    }

    @Test("All state machine fixture scenarios match identically")
    func machineScenarios() throws {
        let fixture = try loadFixture()
        #expect(fixture.machineCases.count >= 16)
        for testCase in fixture.machineCases {
            let roster = (testCase.useEmptyRoster == true) ? [] : fixture.roster
            var state = VoiceComposerMachine.initial(
                agents: roster,
                pinnedIds: testCase.pinnedIds,
                recentAgentIds: testCase.recentAgentIds
            )
            for event in testCase.events {
                state = VoiceComposerMachine.reduce(
                    state,
                    event,
                    agents: roster,
                    pinnedIds: testCase.pinnedIds,
                    recentAgentIds: testCase.recentAgentIds
                )
            }
            #expect(state.phase == testCase.expected.phase, Comment(rawValue: testCase.id))
            #expect(state.canSend == testCase.expected.canSend, Comment(rawValue: testCase.id))
            if let raw = testCase.expected.rawTranscript {
                #expect(state.rawTranscript == raw, Comment(rawValue: testCase.id))
            }
            if let text = testCase.expected.text {
                #expect(state.text == text, Comment(rawValue: testCase.id))
            }
            if let expectedSelected = testCase.expected.selectedAgentId {
                #expect(state.selectedAgentId == expectedSelected, Comment(rawValue: testCase.id))
            }
            if let expectedSuggested = testCase.expected.suggestedAgentId {
                #expect(state.suggestedAgentId == expectedSuggested, Comment(rawValue: testCase.id))
            }
            if let manualOverride = testCase.expected.manualOverride {
                #expect(state.manualOverride == manualOverride, Comment(rawValue: testCase.id))
            }
            if let audioLevel = testCase.expected.audioLevel {
                #expect(abs(state.audioLevel - audioLevel) <= 1e-6, Comment(rawValue: testCase.id))
            }
            if let speaking = testCase.expected.speaking {
                #expect(state.speaking == speaking, Comment(rawValue: testCase.id))
            }
            if let draftSaved = testCase.expected.draftSaved {
                #expect(state.draftSaved == draftSaved, Comment(rawValue: testCase.id))
            }
            if let pending = testCase.expected.pendingClientMessageId {
                #expect(state.pendingClientMessageId == pending, Comment(rawValue: testCase.id))
            }
            if let err = testCase.expected.errorMessage {
                #expect(state.errorMessage == err, Comment(rawValue: testCase.id))
            }
        }
    }

    @Test("Recipient ranking preserves priority tiers and excludes archived agents")
    func rankingScenarios() throws {
        let fixture = try loadFixture()
        for testCase in fixture.rankingCases {
            let ranked = VoiceComposerMachine.rankedRecipients(
                agents: fixture.roster,
                pinnedIds: testCase.pinnedIds,
                recentAgentIds: testCase.recentAgentIds,
                selectedAgentId: testCase.selectedAgentId
            )
            #expect(ranked.map(\.agentId) == testCase.expectedOrder, Comment(rawValue: testCase.id))
            #expect(ranked.filter(\.pinned).map(\.agentId) == testCase.expectedPinned, Comment(rawValue: testCase.id))
            #expect(ranked.first(where: \.selected)?.agentId == testCase.expectedSelected, Comment(rawValue: testCase.id))
        }
    }

    @Test("WCAG 2.1 palette resolution guarantees >= 4.5:1 button contrast and OLED black")
    func paletteScenarios() throws {
        let fixture = try loadFixture()
        for testCase in fixture.paletteCases {
            let actual = VoiceComposerPalette.resolve(
                colorName: testCase.colorName,
                customColor: testCase.customColor,
                isDark: testCase.isDark,
                oled: testCase.oled
            )
            #expect(actual.accentHex == testCase.expected.accentHex, Comment(rawValue: testCase.id))
            #expect(actual.surfaceHex == testCase.expected.surfaceHex, Comment(rawValue: testCase.id))
            #expect(actual.buttonFillHex == testCase.expected.buttonFillHex, Comment(rawValue: testCase.id))
            #expect(actual.onAccentHex == testCase.expected.onAccentHex, Comment(rawValue: testCase.id))
            #expect(abs(actual.accentContrastRatio - testCase.expected.accentContrastRatio) <= 1e-4, Comment(rawValue: testCase.id))
            #expect(actual.accentContrastRatio >= 4.5, Comment(rawValue: testCase.id))
        }
    }

    @Test("Lockscreen sanitizer strips control/bidi chars, redacts secrets, and truncates safely")
    func sanitizerScenarios() throws {
        let fixture = try loadFixture()
        for testCase in fixture.sanitizerCases {
            let output = PocketActivitySanitizer.sanitizePreview(testCase.input, maxLength: testCase.maxLength)
            #expect(output == testCase.expected, Comment(rawValue: testCase.id))
            #expect(output.unicodeScalars.count <= testCase.maxLength, Comment(rawValue: testCase.id))
        }
    }

    @Test("PocketActivityState transitions enforce high-risk lockscreen guardrails")
    func activityScenarios() throws {
        let fixture = try loadFixture()
        for testCase in fixture.activityCases {
            var activity = PocketActivityMachine.queued(
                agentId: testCase.agentId,
                agentName: testCase.agentName,
                summary: testCase.queuedSummary,
                nowMs: testCase.queuedAtMs
            )
            #expect(activity.phase == .queued)
            if let workingSummary = testCase.workingSummary, let workingAtMs = testCase.workingAtMs {
                activity = PocketActivityMachine.startWorking(activity, summary: workingSummary, nowMs: workingAtMs)
                #expect(activity.phase == .working)
            }
            activity = PocketActivityMachine.waitForApproval(
                activity,
                count: testCase.approvalCount,
                highRisk: testCase.highRisk,
                nowMs: testCase.approvalAtMs
            )
            #expect(activity.phase == .waitingApproval)
            #expect(activity.approvalCount == testCase.approvalCount)
            #expect(activity.allowsOneTapLockscreenAction == testCase.expectedAllowsOneTapOnApproval, Comment(rawValue: testCase.id))

            if let replyPreview = testCase.replyPreview, let replyAtMs = testCase.replyAtMs, let expectedPreview = testCase.expectedPreview {
                activity = PocketActivityMachine.finishWithReply(activity, preview: replyPreview, nowMs: replyAtMs)
                #expect(activity.phase == .replied)
                #expect(activity.preview == expectedPreview)
                #expect(!activity.allowsOneTapLockscreenAction)
            }
            if let failReason = testCase.failReason, let failAtMs = testCase.failAtMs, let expectedFailSummary = testCase.expectedFailSummary {
                activity = PocketActivityMachine.fail(activity, reason: failReason, nowMs: failAtMs)
                #expect(activity.phase == .failed)
                #expect(activity.summary == expectedFailSummary)
            }
        }
    }

    @Test("Partial JSON payloads decode leniently with safe defaults")
    func partialCodableDecoding() throws {
        let palette = try JSONDecoder().decode(VoiceComposerPalette.self, from: Data("{}".utf8))
        #expect(palette.accentHex == "#5d6470")
        #expect(palette.accentContrastRatio >= 4.5)

        let candidate = try JSONDecoder().decode(VoiceRecipientCandidate.self, from: Data(#"{"agentId":"nina"}"#.utf8))
        #expect(candidate.agentId == "nina")
        #expect(candidate.color == "graphite")
        #expect(!candidate.pinned)

        let snapshot = try JSONDecoder().decode(VoiceComposerSnapshot.self, from: Data(#"{"audioLevel":2.5}"#.utf8))
        #expect(snapshot.phase == .idle)
        #expect(snapshot.audioLevel == 1.0)
        #expect(!snapshot.canSend)

        let activity = try JSONDecoder().decode(PocketActivityState.self, from: Data(#"{"summary":"ok\ntoken=secretvalue123","approvalCount":-3}"#.utf8))
        #expect(activity.phase == .queued)
        #expect(activity.summary == "ok token=[•••]")
        #expect(activity.approvalCount == 0)
    }
}
