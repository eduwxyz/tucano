import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-routing.json'
import { Agent, parseJSON, VoiceRouter, type VoiceMatchKind, type VoiceRoutingContext } from '../index'

interface FixtureCase {
  id: string
  transcript: string
  context?: VoiceRoutingContext
  expectedAgentId: string | null
  expectedKind: VoiceMatchKind
  expectedPrompt: string
  expectedAmbiguous: boolean
  expectedTopCandidates?: string[]
}

const agents: Agent[] = fixture.agents.map((a) => Agent.decode(parseJSON(JSON.stringify(a))))
const cases = fixture.cases as FixtureCase[]

describe('VoiceRouter', () => {
  test('matches every shared fixture case', () => {
    expect(cases.length).toBeGreaterThanOrEqual(45)

    for (const item of cases) {
      const route = VoiceRouter.route(item.transcript, agents, item.context ?? {})
      expect(route.agentId, `${item.id}: agentId`).toBe(item.expectedAgentId)
      expect(route.kind, `${item.id}: kind`).toBe(item.expectedKind)
      expect(route.cleanedPrompt, `${item.id}: prompt`).toBe(item.expectedPrompt)
      expect(route.ambiguous, `${item.id}: ambiguous`).toBe(item.expectedAmbiguous)

      if (item.expectedTopCandidates) {
        expect(
          route.candidates.slice(0, item.expectedTopCandidates.length).map((c) => c.agentId),
          `${item.id}: top candidates`,
        ).toEqual(item.expectedTopCandidates)
      }

      // Archived agents must never appear in candidates.
      expect(route.candidates.some((c) => c.agentId === 'bruno-old'), `${item.id}: archived excluded`).toBe(false)
    }
  })

  test('builds deduplicated, sorted contextualStrings excluding archived agents', () => {
    const hints = VoiceRouter.contextualStrings(agents, fixture.contextualStrings.extraAliases)
    const folded = hints.map(VoiceRouter.fold)
    expect(new Set(folded).size).toBe(hints.length)
    expect(folded).toEqual([...folded].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))

    const hintSet = new Set(hints)
    for (const expected of fixture.contextualStrings.mustInclude) {
      expect(hintSet.has(expected), `missing contextual string: ${expected}`).toBe(true)
    }
    for (const excluded of fixture.contextualStrings.mustExclude) {
      expect(hintSet.has(excluded), `unexpected contextual string: ${excluded}`).toBe(false)
    }
  })

  test('returns null destination when no active agents exist', () => {
    const archived = new Agent({ id: 'old', name: 'Bruno', archived: true })
    const route = VoiceRouter.route('Bruno, oi', [archived])
    expect(route.agentId).toBeNull()
    expect(route.agentName).toBeNull()
    expect(route.kind).toBe('fallback')
    expect(route.candidates).toEqual([])
    expect(VoiceRouter.contextualStrings([archived])).toEqual([])
  })

  test('breaks ties by entry flag when no pin or recent history exists', () => {
    const a = new Agent({ id: 'ana-1', name: 'Ana Clara', entry: false })
    const b = new Agent({ id: 'ana-2', name: 'Ana Paula', entry: true })
    const route = VoiceRouter.route('Ana, revisa isso', [a, b])
    expect(route.agentId).toBe('ana-2')
    expect(route.ambiguous).toBe(false)
    expect(route.candidates.map((c) => c.agentId)).toEqual(['ana-2', 'ana-1'])
  })

  test('routes deterministically under 1ms on average', () => {
    const iterations = 50
    const start = performance.now()
    for (let i = 0; i < iterations; i += 1) {
      for (const item of cases) {
        VoiceRouter.route(item.transcript, agents, item.context ?? {})
      }
    }
    const elapsedMs = performance.now() - start
    const avgMs = elapsedMs / (iterations * cases.length)
    expect(avgMs).toBeLessThan(1.0)
  })
})
