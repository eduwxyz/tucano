import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-reply-playback.json'
import {
  VoiceReplyPlayback,
  VoiceSpeechChunker,
  VoiceSpeechSanitizer,
  decodeVoicePlaybackConfig,
  type VoiceLocale,
  type VoicePlaybackConfig,
} from '../VoiceReplyPlayback'

type SanitizeCase = {
  id: string
  locale: VoiceLocale
  input: string
  expected: string
}

type ChunkCase = {
  id: string
  maxChunkScalars: number
  input: string
  expected: string[]
}

type PlaybackStep =
  | { op: 'enqueue'; replyId: string; markdown: string; locale: VoiceLocale }
  | { op: 'play' }
  | { op: 'pause' }
  | { op: 'resume' }
  | { op: 'skipNext' }
  | { op: 'advanceCompleted' }
  | { op: 'stop' }
  | { op: 'setRate'; rate: number }
  | { op: 'bargeIn' }

type PlaybackCase = {
  id: string
  config?: Partial<VoicePlaybackConfig>
  steps: PlaybackStep[]
  expected: {
    status?: string
    rate?: number
    currentChunkId?: string | null
    currentChunkText?: string
    queueCount?: number
    lastInterruptedReplyId?: string
    completedChunkCount?: number
  }
}

describe('VoiceReplyPlayback', () => {
  test('fixture has at least 26 cases total', () => {
    const total = fixture.sanitizeCases.length + fixture.chunkCases.length + fixture.playbackCases.length
    expect(total).toBeGreaterThanOrEqual(26)
  })

  for (const entry of fixture.sanitizeCases as SanitizeCase[]) {
    test(`sanitize: ${entry.id}`, () => {
      expect(VoiceSpeechSanitizer.sanitize(entry.input, entry.locale)).toBe(entry.expected)
    })
  }

  for (const entry of fixture.chunkCases as ChunkCase[]) {
    test(`chunk: ${entry.id}`, () => {
      expect(VoiceSpeechChunker.split(entry.input, entry.maxChunkScalars)).toEqual(entry.expected)
    })
  }

  for (const entry of fixture.playbackCases as PlaybackCase[]) {
    test(`playback: ${entry.id}`, () => {
      const playback = new VoiceReplyPlayback(decodeVoicePlaybackConfig(entry.config))
      for (const step of entry.steps) {
        switch (step.op) {
          case 'enqueue':
            playback.enqueue(step.replyId, step.markdown, step.locale)
            break
          case 'play':
            playback.play()
            break
          case 'pause':
            playback.pause()
            break
          case 'resume':
            playback.resume()
            break
          case 'skipNext':
            playback.skipNext()
            break
          case 'advanceCompleted':
            playback.advanceCompleted()
            break
          case 'stop':
            playback.stop()
            break
          case 'setRate':
            playback.setRate(step.rate)
            break
          case 'bargeIn':
            playback.bargeIn()
            break
        }
      }

      const exp = entry.expected
      if (exp.status !== undefined) expect(playback.state.status).toBe(exp.status)
      if (exp.rate !== undefined) expect(playback.state.rate).toBe(exp.rate)
      if ('currentChunkId' in exp) {
        expect(playback.state.currentChunk?.id ?? null).toBe(exp.currentChunkId ?? null)
      }
      if (exp.currentChunkText !== undefined) {
        expect(playback.state.currentChunk?.text).toBe(exp.currentChunkText)
      }
      if (exp.queueCount !== undefined) expect(playback.state.queue.length).toBe(exp.queueCount)
      if (exp.lastInterruptedReplyId !== undefined) {
        expect(playback.state.lastInterruptedReplyId).toBe(exp.lastInterruptedReplyId)
      }
      if (exp.completedChunkCount !== undefined) {
        expect(playback.state.completedChunkCount).toBe(exp.completedChunkCount)
      }
    })
  }

  test('ignores non-finite playback rates safely', () => {
    const playback = new VoiceReplyPlayback()
    playback.setRate(1.25)
    playback.setRate(Number.NaN)
    playback.setRate(Number.POSITIVE_INFINITY)
    playback.setRate(Number.NEGATIVE_INFINITY)
    expect(playback.state.rate).toBe(1.25)
  })

  test('partial config decode fills defaults', () => {
    expect(decodeVoicePlaybackConfig({ maxQueueChunks: 12 })).toEqual({
      minRate: 0.75,
      maxRate: 1.75,
      defaultRate: 1.0,
      maxChunkScalars: 180,
      maxQueueChunks: 12,
    })
  })
})
