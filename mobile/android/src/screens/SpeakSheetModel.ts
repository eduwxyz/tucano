// Pure presentation and accessibility helpers for `SpeakSheet.tsx`.
// Zero React Native / Expo imports so Vitest runs them directly under Node.
import type { Agent } from '../core/Models'
import {
  VoiceComposerMachine,
  VoiceComposerPaletteUtil,
  type VoiceComposerPalette,
  type VoiceComposerSnapshot,
  type VoiceRecipientCandidate,
} from '../core/VoiceComposerState'

export type SpeakSuggestion = {
  readonly agentId?: string | null
  readonly cleanedText?: string | null
} | null | undefined

export function createInitialSpeakState(
  agents: readonly Agent[],
  pinnedIds: readonly string[],
  recentAgentIds: readonly string[],
  initialAgentId: string | null | undefined,
  initialText: string | null | undefined,
): VoiceComposerSnapshot {
  const seeded = VoiceComposerMachine.initial(agents, pinnedIds, recentAgentIds, initialAgentId ?? null)
  const started = VoiceComposerMachine.reduce(
    seeded,
    {
      type: 'startListening',
      initialAgentId: initialAgentId ?? null,
      initialText: initialText ?? null,
    },
    agents,
    pinnedIds,
    recentAgentIds,
  )
  if (initialText != null && initialText.trim().length > 0) {
    return VoiceComposerMachine.reduce(
      started,
      { type: 'editText', text: initialText },
      agents,
      pinnedIds,
      recentAgentIds,
    )
  }
  return started
}

export function resolveSelectedAgent(
  agents: readonly Agent[],
  state: VoiceComposerSnapshot,
): Agent | null {
  if (state.selectedAgentId == null) return null
  return agents.find((a) => a.id === state.selectedAgentId && !a.archived) ?? null
}

export function resolveSpeakPalette(
  agent: Pick<Agent, 'color' | 'customColor'> | null,
  isDark: boolean,
  oled: boolean,
): VoiceComposerPalette {
  return VoiceComposerPaletteUtil.resolve(
    agent?.color ?? 'graphite',
    agent?.customColor ?? null,
    isDark,
    oled,
  )
}

export function speakStatusKey(
  state: VoiceComposerSnapshot,
  listening: boolean,
  hasProblem = false,
): 'Enviando…' | 'Ouvindo…' | 'Rascunho guardado' | 'Toque para editar' {
  if (state.phase === 'sending') return 'Enviando…'
  if (listening && !hasProblem) return 'Ouvindo…'
  if (state.phase === 'cancelled' && state.draftSaved) return 'Rascunho guardado'
  return 'Toque para editar'
}

export function speakCandidateBadgeKey(
  candidate: VoiceRecipientCandidate,
): 'Fixado' | 'Recente' | null {
  if (candidate.pinned) return 'Fixado'
  if (candidate.recentRank != null) return 'Recente'
  return null
}

export function clampHaloScale(
  audioLevel: number,
  speaking: boolean,
  reduceMotion: boolean,
  intensity = 0.24,
): number {
  if (reduceMotion) return 1
  const safeLevel = Number.isFinite(audioLevel) ? Math.min(1, Math.max(0, audioLevel)) : 0
  const floor = speaking ? 0.14 : 0
  return 1 + Math.max(safeLevel, floor) * intensity
}
