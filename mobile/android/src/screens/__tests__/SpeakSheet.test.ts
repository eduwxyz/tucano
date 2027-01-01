import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { Agent } from '../../core/Models'
import { VoiceComposerMachine } from '../../core/VoiceComposerState'
import {
  clampHaloScale,
  createInitialSpeakState,
  resolveSelectedAgent,
  resolveSpeakPalette,
  speakCandidateBadgeKey,
  speakStatusKey,
} from '../SpeakSheetModel'

const screenPath = join(import.meta.dirname, '..', 'SpeakSheet.tsx')
const stringsPath = join(import.meta.dirname, '..', '..', 'generated', 'strings.json')

const nina = Agent.decode({ id: 'nina', name: 'Nina', handle: 'nina', color: 'amber', entry: true })
const bruno = Agent.decode({ id: 'bruno', name: 'Bruno', handle: 'bruno', color: 'indigo' })

describe('SpeakSheet helpers and localization', () => {
  test('all static t(...) keys used in SpeakSheet.tsx exist in generated strings.json', () => {
    const src = readFileSync(screenPath, 'utf8')
    const catalog = JSON.parse(readFileSync(stringsPath, 'utf8')) as { en: Record<string, { other: string }> }
    const regex = /\bt\(\s*'([^']+)'|\bt\(\s*"([^"]+)"/g
    const found: string[] = []
    let match: RegExpExecArray | null
    while ((match = regex.exec(src)) !== null) {
      found.push(match[1] ?? match[2])
    }
    expect(found.length).toBeGreaterThanOrEqual(10)
    for (const key of found) {
      expect(catalog.en[key]?.other, `missing translation for: ${key}`).toBeTruthy()
    }
  })

  test('resolves accessible palette and OLED surface for selected agent', () => {
    const light = resolveSpeakPalette(nina, false, false)
    expect(light.accentHex).toBe('#e3a008')
    expect(light.accentContrastRatio).toBeGreaterThanOrEqual(4.5)

    const oled = resolveSpeakPalette(bruno, true, true)
    expect(oled.surfaceHex).toBe('#000000')
    expect(oled.accentContrastRatio).toBeGreaterThanOrEqual(4.5)
  })

  test('maps status keys, selected agent, and badges consistently', () => {
    const roster = [nina, bruno]
    let state = VoiceComposerMachine.initial(roster, ['bruno'], ['nina'])
    state = VoiceComposerMachine.reduce(state, { type: 'startListening' }, roster, ['bruno'], ['nina'])

    expect(resolveSelectedAgent(roster, state)?.id).toBe('bruno')
    expect(speakStatusKey(state, true)).toBe('Ouvindo…')
    expect(speakStatusKey(state, false)).toBe('Toque para editar')
    expect(speakStatusKey(state, true, true)).toBe('Toque para editar')
    expect(speakCandidateBadgeKey(state.candidates[0])).toBe('Fixado')
    expect(speakCandidateBadgeKey(state.candidates[1])).toBe('Recente')

    state = VoiceComposerMachine.reduce(state, { type: 'editText', text: 'Rascunho' }, roster, ['bruno'], ['nina'])
    expect(speakStatusKey(state, false)).toBe('Toque para editar')

    state = VoiceComposerMachine.reduce(state, { type: 'cancel' }, roster, ['bruno'], ['nina'])
    expect(speakStatusKey(state, false)).toBe('Rascunho guardado')
  })

  test('initial text starts in review rather than listening', () => {
    const roster = [nina, bruno]
    const withText = createInitialSpeakState(roster, ['bruno'], [], null, 'Rascunho inicial')
    expect(withText.phase).toBe('review')
    expect(withText.text).toBe('Rascunho inicial')
    expect(speakStatusKey(withText, false)).toBe('Toque para editar')

    const empty = createInitialSpeakState(roster, ['bruno'], [], null, '   ')
    expect(empty.phase).toBe('listening')
  })

  test('reduce motion freezes halo scale at 1', () => {
    expect(clampHaloScale(0.9, true, true)).toBe(1)
    expect(clampHaloScale(0.5, true, false)).toBeGreaterThan(1)
  })

  test('SpeakSheet.tsx keeps >= 48dp touch targets and avoids forbidden PR imports', () => {
    const src = readFileSync(screenPath, 'utf8')
    expect(src).not.toMatch(/VoiceRouter|VoiceMetering|VoiceDeepLink|VoiceSessionQueue/)
    expect(src).toContain('minHeight: 48')
    expect(src).toContain('minHeight: 52')
    expect(src).toContain('accessibilityRole="button"')
    expect(src).toContain('accessibilityHint=')
    expect(src).toContain('isReduceMotionEnabled')
    expect(src).toContain('sendingRef.current')
    expect(src).toContain('importantForAccessibility="no-hide-descendants"')
  })
})
