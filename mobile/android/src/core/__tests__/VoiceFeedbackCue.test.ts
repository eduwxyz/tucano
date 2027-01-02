import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-feedback-cue.json'
import {
  VOICE_CUE_EVENTS,
  VoiceFeedbackCue,
  decodeVoiceFeedbackPreferences,
  type VoiceCueContext,
  type VoiceCueEvent,
  type VoiceFeedbackPlan,
  type VoiceFeedbackPreferences,
} from '../VoiceFeedbackCue'

type FixtureCase = {
  id: string
  event: VoiceCueEvent
  preferences?: Partial<VoiceFeedbackPreferences>
  context?: VoiceCueContext
  expected: VoiceFeedbackPlan
}

describe('VoiceFeedbackCue', () => {
  test('fixture has at least 22 cases', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(22)
  })

  for (const entry of fixture.cases as FixtureCase[]) {
    test(entry.id, () => {
      const plan = VoiceFeedbackCue.resolve(
        entry.event,
        decodeVoiceFeedbackPreferences(entry.preferences),
        entry.context ?? {},
      )
      expect(plan).toEqual(entry.expected)
    })
  }

  test('all 12 cue events produce non-empty announcements in pt-BR and en-US', () => {
    for (const event of VOICE_CUE_EVENTS) {
      for (const locale of ['pt-BR', 'en-US'] as const) {
        const plan = VoiceFeedbackCue.resolve(event, decodeVoiceFeedbackPreferences({ locale }))
        expect(plan.announcement.length).toBeGreaterThan(0)
      }
    }
  })

  test('truncates agent name to 40 unicode scalars', () => {
    const longName = 'A'.repeat(55)
    expect(Array.from(VoiceFeedbackCue.sanitizeAgentName(longName, 'pt-BR', true) ?? '').length).toBe(40)
  })

  test('partial preferences decode fills defaults', () => {
    expect(decodeVoiceFeedbackPreferences({ silentMode: true })).toEqual({
      reduceMotion: false,
      hapticsEnabled: true,
      soundEnabled: true,
      silentMode: true,
      locale: 'pt-BR',
      lockscreenSafe: false,
    })
  })
})
