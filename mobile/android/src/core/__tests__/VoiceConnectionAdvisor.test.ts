import { describe, expect, it } from 'vitest'
import fixture from '../../../../fixtures/voice-connection-advisor.json'
import {
  VoiceConnectionAdvisor,
  type VoiceAdvisorLocale,
  type VoiceEndpointKind,
  type VoiceLocalNetworkPermission,
  type VoiceNetworkTransport,
  type VoiceTlsPinState,
} from '../VoiceConnectionAdvisor'

describe('VoiceConnectionAdvisor', () => {
  it('classifies all fixture endpoints deterministically', () => {
    expect(fixture.classifyCases.length).toBeGreaterThanOrEqual(25)
    for (const item of fixture.classifyCases) {
      const actual = VoiceConnectionAdvisor.classifyEndpoint(
        item.serverUrl,
        item.requireTlsForRemote
      )
      expect(actual, item.id).toBe(item.expected as VoiceEndpointKind)
    }
  })

  it('evaluates advice matrix across transports, permissions, pins, and locales', () => {
    for (const item of fixture.adviseCases) {
      const input = item.input as {
        serverUrl: string
        transport: VoiceNetworkTransport
        localNetworkPermission?: VoiceLocalNetworkPermission
        tlsPinState?: VoiceTlsPinState
        requireTlsForRemote?: boolean
        locale?: VoiceAdvisorLocale
      }
      const advice = VoiceConnectionAdvisor.advise(input)
      expect(advice.endpointKind, item.id).toBe(item.expected.endpointKind)
      expect(advice.status, item.id).toBe(item.expected.status)
      expect(advice.shouldAttemptSocket, item.id).toBe(item.expected.shouldAttemptSocket)
      expect(advice.shouldQueueLocally, item.id).toBe(item.expected.shouldQueueLocally)
      expect(advice.requiresRePair, item.id).toBe(item.expected.requiresRePair)
      expect(advice.requiresSettingsAction, item.id).toBe(item.expected.requiresSettingsAction)
      expect(advice.message, item.id).toContain(item.expected.messageContains)
    }
  })

  it('computes overflow-safe deterministic exponential backoff with optional jitter', () => {
    for (const item of fixture.backoffCases) {
      const actual = VoiceConnectionAdvisor.reconnectDelayMs(
        item.attempt,
        item.baseMs,
        item.maxMs,
        item.jitterSeed
      )
      expect(actual, item.id).toBe(item.expectedMs)
      expect(actual, `${item.id} lower`).toBeGreaterThanOrEqual(0)
      expect(actual, `${item.id} upper`).toBeLessThanOrEqual(item.maxMs)
    }
  })

  it('treats unknown local network permission on Wi-Fi LAN as ready', () => {
    const advice = VoiceConnectionAdvisor.advise({
      serverUrl: 'http://192.168.1.10:7337',
      transport: 'wifi',
    })
    expect(advice.endpointKind).toBe('homeLan')
    expect(advice.status).toBe('ready')
    expect(advice.shouldAttemptSocket).toBe(true)
  })
})
