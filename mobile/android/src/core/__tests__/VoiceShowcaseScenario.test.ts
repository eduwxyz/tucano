import { describe, expect, it } from 'vitest'
import fixture from '../../../../fixtures/voice-showcase.json'
import {
  VoiceShowcaseEngine,
  type VoiceShowcaseScenarioId,
} from '../VoiceShowcaseScenario'
import type { VoiceAdvisorLocale } from '../VoiceConnectionAdvisor'

describe('VoiceShowcaseScenario', () => {
  it('matches roster and deterministic step progression across fixture cases', () => {
    expect(fixture.rosterCases.length + fixture.stepCases.length).toBeGreaterThanOrEqual(18)

    for (const rosterCase of fixture.rosterCases) {
      const actual = VoiceShowcaseEngine.roster(rosterCase.locale as VoiceAdvisorLocale)
      expect(actual, rosterCase.id).toEqual(rosterCase.expected)
    }

    for (const item of fixture.stepCases) {
      const state = VoiceShowcaseEngine.step(
        item.scenarioId as VoiceShowcaseScenarioId,
        item.index,
        item.locale as VoiceAdvisorLocale
      )
      expect(state.currentIndex, item.id).toBe(item.expected.currentIndex)
      expect(state.totalSteps, item.id).toBe(item.expected.totalSteps)
      expect(state.frame.phase, item.id).toBe(item.expected.phase)
      expect(state.frame.selectedAgentId, item.id).toBe(item.expected.selectedAgentId)
      expect(state.frame.requiresHoldApproval, item.id).toBe(item.expected.requiresHoldApproval)
      expect(state.isFinished, item.id).toBe(item.expected.isFinished)
      expect(state.frame.replyText !== null, item.id).toBe(item.expected.hasReply)
      expect(state.frame.audioLevel, item.id).toBeGreaterThanOrEqual(0)
      expect(state.frame.audioLevel, item.id).toBeLessThanOrEqual(1)

      // Inviolable safety invariants.
      expect(state.isDemoMode, item.id).toBe(true)
      expect(state.allowNetworkSend, item.id).toBe(false)
      expect(state.allowRealApproval, item.id).toBe(false)
      expect(state.allowRealPersistence, item.id).toBe(false)
      expect(state.frame.isDemoMode, item.id).toBe(true)
      expect(state.frame.allowNetworkSend, item.id).toBe(false)
      expect(state.frame.allowRealApproval, item.id).toBe(false)
      expect(state.frame.allowRealPersistence, item.id).toBe(false)
    }
  })

  it('advances safely with next and resets to frame 0', () => {
    let state = VoiceShowcaseEngine.step('trocarDestinatario', 0, 'pt-BR')
    for (let i = 0; i < 10; i++) state = VoiceShowcaseEngine.next(state)
    expect(state.currentIndex).toBe(state.totalSteps - 1)
    expect(state.isFinished).toBe(true)
    const reset = VoiceShowcaseEngine.reset(state)
    expect(reset.currentIndex).toBe(0)
    expect(reset.isFinished).toBe(false)
  })

  it('enforces demo invariants even when decoding tampered JSON', () => {
    const decoded = VoiceShowcaseEngine.decodeFrame({
      index: 1,
      phase: 'review',
      transcript: 'hi',
      audioLevel: 2.5,
      selectedAgentId: 'demo-nina',
      isDemoMode: false,
      allowNetworkSend: true,
      allowRealApproval: true,
      allowRealPersistence: true,
    })
    expect(decoded.audioLevel).toBe(1)
    expect(decoded.isDemoMode).toBe(true)
    expect(decoded.allowNetworkSend).toBe(false)
    expect(decoded.allowRealApproval).toBe(false)
    expect(decoded.allowRealPersistence).toBe(false)
  })
})
