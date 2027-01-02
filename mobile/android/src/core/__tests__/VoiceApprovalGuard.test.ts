import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-approval-guard.json'
import { VoiceApprovalGuard, type VoiceActionRequest } from '../VoiceApprovalGuard'

describe('VoiceApprovalGuard', () => {
  test('global iron invariants prohibit voice auto-approve and always flag', () => {
    expect(VoiceApprovalGuard.allowVoiceAutoApprove).toBe(false)
    expect(VoiceApprovalGuard.allowAlwaysFlagForVoice).toBe(false)
    const proxy = VoiceApprovalGuard.evaluate({
      toolName: 'composio_proxy_execute',
      actionSummary: 'Proxy call',
      originatedByVoice: true,
    })
    expect(proxy.risk).toBe('highRisk')
    expect(proxy.confirmation).toBe('holdAndBiometric')
    expect(proxy.allowAlways).toBe(false)
    expect(proxy.requiresApprovalHash).toBe(true)
    expect(proxy.canProceed).toBe(false)
  })

  test('matches every shared approval guard fixture scenario', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(18)
    for (const tc of fixture.cases) {
      const got = VoiceApprovalGuard.evaluate(tc.request as unknown as VoiceActionRequest)
      expect(got.risk, tc.name).toBe(tc.expected.risk)
      expect(got.confirmation, tc.name).toBe(tc.expected.confirmation)
      expect(got.allowVoiceAutoApprove, tc.name).toBe(false)
      expect(got.allowVoiceAutoApprove, tc.name).toBe(tc.expected.allowVoiceAutoApprove)
      expect(got.allowAlways, tc.name).toBe(tc.expected.allowAlways)
      expect(got.requiresApprovalHash, tc.name).toBe(tc.expected.requiresApprovalHash)
      expect(got.hasValidApprovalHash, tc.name).toBe(tc.expected.hasValidApprovalHash)
      expect(got.canProceed, tc.name).toBe(tc.expected.canProceed)
    }
  })
})
