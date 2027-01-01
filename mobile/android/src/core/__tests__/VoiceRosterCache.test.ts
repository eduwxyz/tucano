import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-roster-cache.json'
import {
  VoiceRosterCache,
  type VoiceRosterCacheState,
  type VoiceRosterEntry,
} from '../VoiceRosterCache'

describe('VoiceRosterCache', () => {
  test('merge fixtures preserve pins, recent DM activity, order, and idempotency', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(6)
    for (const tc of fixture.cases) {
      const initial = tc.initial as unknown as VoiceRosterCacheState
      const remoteEntries = tc.remoteEntries as unknown as VoiceRosterEntry[]
      const once = VoiceRosterCache.merge({
        state: { ...initial, version: 1 },
        remoteEntries,
        remoteDefaultAgentId: tc.remoteDefaultAgentId,
        generatedAtMs: tc.generatedAtMs,
        nowMs: tc.nowMs,
      })
      expect(once.entries.map((e) => e.id), tc.name).toEqual(tc.expectedIds)
      expect(once.defaultAgentId ?? null, tc.name).toBe(tc.expectedDefaultAgentId)
      expect(once.updatedAtMs, tc.name).toBe(tc.expectedUpdatedAtMs)
      expect(once.pinnedAgentIds, tc.name).toEqual(tc.expectedPinned)
      expect(once.recentDmAt, tc.name).toEqual(tc.expectedRecentDmAt)

      const twice = VoiceRosterCache.merge({
        state: once,
        remoteEntries,
        remoteDefaultAgentId: tc.remoteDefaultAgentId,
        generatedAtMs: tc.generatedAtMs,
        nowMs: tc.nowMs,
      })
      expect(twice, `${tc.name} must be idempotent`).toEqual(once)
      if (tc.expectedDefaultAgentId === null) {
        expect('defaultAgentId' in once, `${tc.name} omits defaultAgentId`).toBe(false)
        expect(VoiceRosterCache.decodeJSON(VoiceRosterCache.encodeJSON(once)), `${tc.name} roundtrip`).toEqual(once)
      }
    }
  })

  test('freshness TTL boundaries', () => {
    for (const tc of fixture.freshnessCases) {
      const state: VoiceRosterCacheState = {
        version: 1,
        serverId: '',
        accountKey: '',
        updatedAtMs: tc.updatedAtMs,
        entries: [],
        pinnedAgentIds: [],
        recentDmAt: {},
      }
      expect(VoiceRosterCache.freshness(state, tc.nowMs), tc.name).toBe(tc.expected)
    }
  })

  test('contextual strings deduplicate, exclude archived, and respect maxCount', () => {
    for (const tc of fixture.contextualStringCases) {
      const state: VoiceRosterCacheState = {
        version: 1,
        serverId: '',
        accountKey: '',
        updatedAtMs: 0,
        entries: tc.entries as unknown as VoiceRosterEntry[],
        pinnedAgentIds: [],
        recentDmAt: {},
      }
      const extraAliases = tc.extraAliases as unknown as Record<string, string[]>
      expect(VoiceRosterCache.contextualStrings(state, extraAliases, tc.maxCount), tc.name).toEqual(
        tc.expected,
      )
    }
  })

  test('lenient JSON decode and persistence roundtrip', () => {
    for (const tc of fixture.lenientDecodeCases) {
      const decoded = VoiceRosterCache.decodeJSON(tc.json)
      expect(decoded.serverId, tc.name).toBe(tc.expectedServerId)
      expect(decoded.accountKey, tc.name).toBe(tc.expectedAccountKey)
      expect(decoded.version, tc.name).toBe(tc.expectedVersion)
      expect(decoded.updatedAtMs, tc.name).toBe(tc.expectedUpdatedAtMs)
      expect(decoded.entries.length, tc.name).toBe(tc.expectedEntryCount)
      expect(decoded.entries[0]?.avatarFinish ?? null, tc.name).toBe(tc.expectedFirstAvatarFinish)

      const roundtrip = VoiceRosterCache.decodeJSON(VoiceRosterCache.encodeJSON(decoded))
      expect(roundtrip, `${tc.name} roundtrip`).toEqual(decoded)
    }
  })
})
