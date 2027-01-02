import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice showcase scenario")
struct VoiceShowcaseScenarioTests {
    private struct FixtureFile: Decodable {
        let version: Int
        let rosterCases: [RosterCase]
        let stepCases: [StepCase]
    }

    private struct RosterCase: Decodable {
        let id: String
        let locale: VoiceAdvisorLocale
        let expected: [VoiceShowcaseAgent]
    }

    private struct StepCase: Decodable {
        let id: String
        let scenarioId: VoiceShowcaseScenarioId
        let locale: VoiceAdvisorLocale
        let index: Int
        let expected: ExpectedStep
    }

    private struct ExpectedStep: Decodable {
        let currentIndex: Int
        let totalSteps: Int
        let phase: VoiceShowcaseStepPhase
        let selectedAgentId: String
        let requiresHoldApproval: Bool
        let isFinished: Bool
        let hasReply: Bool
    }

    private func loadFixture() throws -> FixtureFile {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let url = mobile.appendingPathComponent("fixtures/voice-showcase.json")
        let data = try Data(contentsOf: url)
        return try JSONDecoder().decode(FixtureFile.self, from: data)
    }

    @Test("Matches roster and deterministic step progression across fixture cases")
    func fixtureCases() throws {
        let fixture = try loadFixture()
        #expect(fixture.rosterCases.count + fixture.stepCases.count >= 18)

        for rosterCase in fixture.rosterCases {
            let actual = VoiceShowcaseEngine.roster(locale: rosterCase.locale)
            #expect(actual == rosterCase.expected, "Roster \(rosterCase.id)")
        }

        for item in fixture.stepCases {
            let state = VoiceShowcaseEngine.step(
                scenarioId: item.scenarioId,
                index: item.index,
                locale: item.locale
            )
            #expect(state.currentIndex == item.expected.currentIndex, "Case \(item.id) currentIndex")
            #expect(state.totalSteps == item.expected.totalSteps, "Case \(item.id) totalSteps")
            #expect(state.frame.phase == item.expected.phase, "Case \(item.id) phase")
            #expect(state.frame.selectedAgentId == item.expected.selectedAgentId, "Case \(item.id) selectedAgentId")
            #expect(state.frame.requiresHoldApproval == item.expected.requiresHoldApproval, "Case \(item.id) requiresHoldApproval")
            #expect(state.isFinished == item.expected.isFinished, "Case \(item.id) isFinished")
            #expect((state.frame.replyText != nil) == item.expected.hasReply, "Case \(item.id) hasReply")
            #expect(state.frame.audioLevel >= 0.0 && state.frame.audioLevel <= 1.0, "Case \(item.id) audioLevel")

            // Safety invariants on state and frame.
            #expect(state.isDemoMode == true)
            #expect(state.allowNetworkSend == false)
            #expect(state.allowRealApproval == false)
            #expect(state.allowRealPersistence == false)
            #expect(state.frame.isDemoMode == true)
            #expect(state.frame.allowNetworkSend == false)
            #expect(state.frame.allowRealApproval == false)
            #expect(state.frame.allowRealPersistence == false)
        }
    }

    @Test("Next and reset advance safely and clamp at boundaries")
    func nextAndReset() {
        var state = VoiceShowcaseEngine.step(scenarioId: .trocarDestinatario, index: 0, locale: .ptBR)
        for _ in 0..<10 {
            state = VoiceShowcaseEngine.next(state)
        }
        #expect(state.currentIndex == state.totalSteps - 1)
        #expect(state.isFinished == true)
        let reset = VoiceShowcaseEngine.reset(state)
        #expect(reset.currentIndex == 0)
        #expect(reset.isFinished == false)
    }

    @Test("Enforces demo safety invariants even when decoded JSON tampers flags")
    func tamperedFrameInvariants() throws {
        let json = Data(#"""
        {"index":1,"phase":"review","transcript":"hi","audioLevel":2.5,"selectedAgentId":"demo-nina","isDemoMode":false,"allowNetworkSend":true,"allowRealApproval":true,"allowRealPersistence":true}
        """#.utf8)
        let decoded = try JSONDecoder().decode(VoiceShowcaseFrame.self, from: json)
        #expect(decoded.audioLevel == 1.0)
        #expect(decoded.isDemoMode == true)
        #expect(decoded.allowNetworkSend == false)
        #expect(decoded.allowRealApproval == false)
        #expect(decoded.allowRealPersistence == false)
    }
}
