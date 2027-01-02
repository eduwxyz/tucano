import { describe, expect, it } from 'vitest'
import fixture from '../../../../fixtures/voice-push-payload.json'
import {
  VoicePushPayload,
  type VoicePushContext,
} from '../VoicePushPayload'

describe('VoicePushPayload', () => {
  it('evaluates suppression, privacy, redaction, and routing across fixture cases', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(26)
    for (const item of fixture.cases) {
      const message = VoicePushPayload.decodeMessage(item.payload as Record<string, unknown>)
      const context = item.context as VoicePushContext
      const decision = VoicePushPayload.evaluate(message, context)

      expect(decision.shouldPresentBanner, item.id).toBe(item.expected.shouldPresentBanner)
      expect(decision.suppressedReason, item.id).toBe(item.expected.suppressedReason)
      expect(decision.displayTitle, item.id).toBe(item.expected.displayTitle)
      expect(decision.displayBody, item.id).toBe(item.expected.displayBody)
      expect(decision.tapAction.route, item.id).toBe(item.expected.route)
      expect(decision.tapAction.conversationId, item.id).toBe(item.expected.conversationId)
      expect(decision.tapAction.threadId, item.id).toBe(item.expected.threadId)
      expect(decision.tapAction.approvalId, item.id).toBe(item.expected.approvalId)
      expect(decision.tapAction.allowsQuickApproveFromNotification, item.id).toBe(false)
    }
  })

  it('truncates by Unicode code points without splitting emojis', () => {
    const raw = '🦜'.repeat(160)
    const out = VoicePushPayload.sanitizeText(raw)
    expect(Array.from(out).length).toBe(VoicePushPayload.maxDisplayScalars)
    expect(out.endsWith('…')).toBe(true)
  })
})
