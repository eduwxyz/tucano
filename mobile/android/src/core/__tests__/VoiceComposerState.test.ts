import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { Agent } from '../Models'
import {
  PocketActivityMachine,
  PocketActivitySanitizer,
  VoiceComposerMachine,
  VoiceComposerPaletteUtil,
  allowsOneTapLockscreenAction,
  canSendVoiceComposer,
  type VoiceComposerEvent,
  type VoiceComposerPalette,
  type VoiceComposerPhase,
} from '../VoiceComposerState'

interface MachineExpected {
  phase: VoiceComposerPhase
  rawTranscript?: string
  text?: string
  selectedAgentId?: string | null
  suggestedAgentId?: string | null
  manualOverride?: boolean
  audioLevel?: number
  speaking?: boolean
  draftSaved?: boolean
  pendingClientMessageId?: string | null
  errorMessage?: string | null
  canSend: boolean
}

interface FixtureFile {
  roster: Record<string, unknown>[]
  machineCases: {
    id: string
    useEmptyRoster?: boolean
    pinnedIds: string[]
    recentAgentIds: string[]
    events: VoiceComposerEvent[]
    expected: MachineExpected
  }[]
  rankingCases: {
    id: string
    pinnedIds: string[]
    recentAgentIds: string[]
    selectedAgentId: string | null
    expectedOrder: string[]
    expectedPinned: string[]
    expectedSelected: string | null
  }[]
  paletteCases: {
    id: string
    colorName: string
    customColor: string | null
    isDark: boolean
    oled: boolean
    expected: VoiceComposerPalette
  }[]
  sanitizerCases: {
    id: string
    input: string
    maxLength: number
    expected: string
  }[]
  activityCases: {
    id: string
    agentId: string
    agentName: string
    queuedSummary: string
    queuedAtMs: number
    workingSummary?: string
    workingAtMs?: number
    approvalCount: number
    highRisk: boolean
    approvalAtMs: number
    expectedAllowsOneTapOnApproval: boolean
    replyPreview?: string
    replyAtMs?: number
    expectedPreview?: string
    failReason?: string
    failAtMs?: number
    expectedFailSummary?: string
  }[]
}

const fixturePath = join(import.meta.dirname, '..', '..', '..', '..', 'fixtures', 'voice-composer.json')
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as FixtureFile
const roster = fixture.roster.map((item) => Agent.decode(item as never))

describe('VoiceComposerState & PocketActivityState', () => {
  test('fixture has at least 32 scenarios total', () => {
    const total =
      fixture.machineCases.length +
      fixture.rankingCases.length +
      fixture.paletteCases.length +
      fixture.sanitizerCases.length +
      fixture.activityCases.length
    expect(total).toBeGreaterThanOrEqual(32)
  })

  test.each(fixture.machineCases)('machine: $id', (testCase) => {
    const activeRoster = testCase.useEmptyRoster ? [] : roster
    let state = VoiceComposerMachine.initial(activeRoster, testCase.pinnedIds, testCase.recentAgentIds)
    for (const event of testCase.events) {
      state = VoiceComposerMachine.reduce(state, event, activeRoster, testCase.pinnedIds, testCase.recentAgentIds)
    }
    expect(state.phase).toBe(testCase.expected.phase)
    expect(canSendVoiceComposer(state)).toBe(testCase.expected.canSend)
    if (testCase.expected.rawTranscript !== undefined) expect(state.rawTranscript).toBe(testCase.expected.rawTranscript)
    if (testCase.expected.text !== undefined) expect(state.text).toBe(testCase.expected.text)
    if ('selectedAgentId' in testCase.expected) expect(state.selectedAgentId).toBe(testCase.expected.selectedAgentId)
    if ('suggestedAgentId' in testCase.expected) expect(state.suggestedAgentId).toBe(testCase.expected.suggestedAgentId)
    if (testCase.expected.manualOverride !== undefined) expect(state.manualOverride).toBe(testCase.expected.manualOverride)
    if (testCase.expected.audioLevel !== undefined) expect(state.audioLevel).toBeCloseTo(testCase.expected.audioLevel, 6)
    if (testCase.expected.speaking !== undefined) expect(state.speaking).toBe(testCase.expected.speaking)
    if (testCase.expected.draftSaved !== undefined) expect(state.draftSaved).toBe(testCase.expected.draftSaved)
    if ('pendingClientMessageId' in testCase.expected) {
      expect(state.pendingClientMessageId).toBe(testCase.expected.pendingClientMessageId)
    }
    if ('errorMessage' in testCase.expected) expect(state.errorMessage).toBe(testCase.expected.errorMessage)
  })

  test.each(fixture.rankingCases)('ranking: $id', (testCase) => {
    const ranked = VoiceComposerMachine.rankedRecipients(
      roster,
      testCase.pinnedIds,
      testCase.recentAgentIds,
      testCase.selectedAgentId,
    )
    expect(ranked.map((r) => r.agentId)).toEqual(testCase.expectedOrder)
    expect(ranked.filter((r) => r.pinned).map((r) => r.agentId)).toEqual(testCase.expectedPinned)
    expect(ranked.find((r) => r.selected)?.agentId ?? null).toBe(testCase.expectedSelected)
  })

  test.each(fixture.paletteCases)('palette: $id', (testCase) => {
    const actual = VoiceComposerPaletteUtil.resolve(
      testCase.colorName,
      testCase.customColor,
      testCase.isDark,
      testCase.oled,
    )
    expect(actual.accentHex).toBe(testCase.expected.accentHex)
    expect(actual.surfaceHex).toBe(testCase.expected.surfaceHex)
    expect(actual.buttonFillHex).toBe(testCase.expected.buttonFillHex)
    expect(actual.onAccentHex).toBe(testCase.expected.onAccentHex)
    expect(Math.abs(actual.accentContrastRatio - testCase.expected.accentContrastRatio)).toBeLessThanOrEqual(1e-4)
    expect(actual.accentContrastRatio).toBeGreaterThanOrEqual(4.5)
  })

  test.each(fixture.sanitizerCases)('sanitizer: $id', (testCase) => {
    const output = PocketActivitySanitizer.sanitizePreview(testCase.input, testCase.maxLength)
    expect(output).toBe(testCase.expected)
    expect(Array.from(output).length).toBeLessThanOrEqual(testCase.maxLength)
  })

  test.each(fixture.activityCases)('activity: $id', (testCase) => {
    let activity = PocketActivityMachine.queued(
      testCase.agentId,
      testCase.agentName,
      testCase.queuedSummary,
      testCase.queuedAtMs,
    )
    expect(activity.phase).toBe('queued')
    if (testCase.workingSummary !== undefined && testCase.workingAtMs !== undefined) {
      activity = PocketActivityMachine.startWorking(activity, testCase.workingAtMs, testCase.workingSummary)
      expect(activity.phase).toBe('working')
    }
    activity = PocketActivityMachine.waitForApproval(
      activity,
      testCase.approvalCount,
      testCase.highRisk,
      testCase.approvalAtMs,
    )
    expect(activity.phase).toBe('waitingApproval')
    expect(activity.approvalCount).toBe(testCase.approvalCount)
    expect(allowsOneTapLockscreenAction(activity)).toBe(testCase.expectedAllowsOneTapOnApproval)
    if (testCase.replyPreview !== undefined && testCase.replyAtMs !== undefined) {
      activity = PocketActivityMachine.finishWithReply(activity, testCase.replyPreview, testCase.replyAtMs)
      expect(activity.phase).toBe('replied')
      expect(activity.preview).toBe(testCase.expectedPreview)
      expect(allowsOneTapLockscreenAction(activity)).toBe(false)
    }
    if (testCase.failReason !== undefined && testCase.failAtMs !== undefined) {
      activity = PocketActivityMachine.fail(activity, testCase.failReason, testCase.failAtMs)
      expect(activity.phase).toBe('failed')
      expect(activity.summary).toBe(testCase.expectedFailSummary)
    }
  })

  test('audio level rejects NaN and negative values', () => {
    let state = VoiceComposerMachine.initial(roster, ['nina'])
    state = VoiceComposerMachine.reduce(state, { type: 'startListening' }, roster, ['nina'])
    state = VoiceComposerMachine.reduce(state, { type: 'updateAudioLevel', level: Number.NaN, speaking: true }, roster, ['nina'])
    expect(state.audioLevel).toBe(0)
    state = VoiceComposerMachine.reduce(state, { type: 'updateAudioLevel', level: -0.4, speaking: false }, roster, ['nina'])
    expect(state.audioLevel).toBe(0)
  })
})
