import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-audio-session.json'
import {
  VoiceAudioSessionPolicy,
  decodeVoiceAudioSessionState,
  decodeVoiceSessionConfig,
  type VoiceAudioSessionEvent,
  type VoiceAudioSessionState,
  type VoiceSessionConfig,
} from '../VoiceAudioSessionPolicy'

type FixtureCase = {
  id: string
  config?: Partial<VoiceSessionConfig>
  initial?: Partial<VoiceAudioSessionState>
  events: VoiceAudioSessionEvent[]
  expected: Partial<VoiceAudioSessionState>
}

describe('VoiceAudioSessionPolicy', () => {
  test('fixture has at least 22 cases', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(22)
  })

  for (const entry of fixture.cases as FixtureCase[]) {
    test(entry.id, () => {
      const config = decodeVoiceSessionConfig(entry.config)
      let state = entry.initial
        ? decodeVoiceAudioSessionState(entry.initial)
        : VoiceAudioSessionPolicy.initial()

      for (const event of entry.events) {
        state = VoiceAudioSessionPolicy.reduce(state, event, config)
        expect(state.shouldAutoSend).toBe(false)
      }

      for (const [key, value] of Object.entries(entry.expected)) {
        expect(state[key as keyof VoiceAudioSessionState]).toEqual(value)
      }
    })
  }

  test('partial config decode fills defaults', () => {
    expect(decodeVoiceSessionConfig({ silenceTimeoutMs: 9000 })).toEqual({
      maxSegmentMs: 55_000,
      silenceTimeoutMs: 9000,
    })
    expect(decodeVoiceSessionConfig({})).toEqual({
      maxSegmentMs: 55_000,
      silenceTimeoutMs: 15_000,
    })
  })
})
