// Pure, 100% offline deterministic engine for the "Peça falando" showcase/demo mode.
// Exact parity with mobile/ios/Core/Sources/TucanoCore/VoiceShowcaseScenario.swift.

import type { VoiceAdvisorLocale } from './VoiceConnectionAdvisor'

export type VoiceShowcaseScenarioId =
  | 'postDeSexta'
  | 'trocarDestinatario'
  | 'aprovacaoAltoRisco'

export type VoiceShowcaseStepPhase =
  | 'listening'
  | 'matched'
  | 'switched'
  | 'review'
  | 'sending'
  | 'replied'
  | 'approvalHold'

export interface VoiceShowcaseAgent {
  id: string
  name: string
  role: string
  accentHex: string
  handle: string
  isTuca: boolean
}

export interface VoiceShowcaseFrame {
  index: number
  phase: VoiceShowcaseStepPhase
  transcript: string
  audioLevel: number
  selectedAgentId: string
  replyText: string | null
  requiresHoldApproval: boolean
  isDemoMode: true
  allowNetworkSend: false
  allowRealApproval: false
  allowRealPersistence: false
}

export interface VoiceShowcaseState {
  scenarioId: VoiceShowcaseScenarioId
  locale: VoiceAdvisorLocale
  currentIndex: number
  totalSteps: number
  frame: VoiceShowcaseFrame
  isFinished: boolean
  isDemoMode: true
  allowNetworkSend: false
  allowRealApproval: false
  allowRealPersistence: false
}

const VALID_SCENARIOS = new Set<VoiceShowcaseScenarioId>([
  'postDeSexta',
  'trocarDestinatario',
  'aprovacaoAltoRisco',
])

const VALID_PHASES = new Set<VoiceShowcaseStepPhase>([
  'listening',
  'matched',
  'switched',
  'review',
  'sending',
  'replied',
  'approvalHold',
])

const clampAudio = (level: number): number => Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0))

const makeFrame = (
  index: number,
  phase: VoiceShowcaseStepPhase,
  transcript: string,
  audioLevel: number,
  selectedAgentId: string,
  replyText: string | null = null,
  requiresHoldApproval = false
): VoiceShowcaseFrame => ({
  index,
  phase,
  transcript,
  audioLevel: clampAudio(audioLevel),
  selectedAgentId,
  replyText,
  requiresHoldApproval,
  isDemoMode: true,
  allowNetworkSend: false,
  allowRealApproval: false,
  allowRealPersistence: false,
})

export function roster(locale: VoiceAdvisorLocale = 'pt-BR'): VoiceShowcaseAgent[] {
  const isEn = locale === 'en-US'
  return [
    {
      id: 'demo-nina',
      name: 'Nina',
      role: 'Marketing',
      accentHex: '#E11D74',
      handle: 'nina',
      isTuca: false,
    },
    {
      id: 'demo-rafa',
      name: 'Rafa',
      role: isEn ? 'Product' : 'Produto',
      accentHex: '#2563EB',
      handle: 'rafa',
      isTuca: false,
    },
    {
      id: 'demo-bia',
      name: 'Bia',
      role: isEn ? 'Finance' : 'Financeiro',
      accentHex: '#059669',
      handle: 'bia',
      isTuca: false,
    },
    {
      id: 'demo-tuca',
      name: 'Tuca',
      role: isEn ? 'Assistant' : 'Assistente',
      accentHex: '#D97706',
      handle: 'tuca',
      isTuca: true,
    },
  ]
}

export function framesForScenario(
  scenarioId: VoiceShowcaseScenarioId,
  locale: VoiceAdvisorLocale = 'pt-BR'
): VoiceShowcaseFrame[] {
  const isEn = locale === 'en-US'
  switch (scenarioId) {
    case 'postDeSexta':
      return [
        makeFrame(0, 'listening', isEn ? 'Nina, draft...' : 'Nina, monta...', 0.35, 'demo-tuca'),
        makeFrame(
          1,
          'matched',
          isEn ? "Nina, draft Friday's launch post" : 'Nina, monta o post de sexta do lançamento',
          0.78,
          'demo-nina'
        ),
        makeFrame(
          2,
          'review',
          isEn
            ? "Nina, draft Friday's launch post with a short hook and CTA"
            : 'Nina, monta o post de sexta do lançamento com gancho curto e CTA',
          0.12,
          'demo-nina'
        ),
        makeFrame(
          3,
          'sending',
          isEn
            ? "Nina, draft Friday's launch post with a short hook and CTA"
            : 'Nina, monta o post de sexta do lançamento com gancho curto e CTA',
          0.0,
          'demo-nina'
        ),
        makeFrame(
          4,
          'replied',
          isEn
            ? "Nina, draft Friday's launch post with a short hook and CTA"
            : 'Nina, monta o post de sexta do lançamento com gancho curto e CTA',
          0.0,
          'demo-nina',
          isEn
            ? 'Draft ready: "Talk to your team from your pocket. Try voice mode this Friday."'
            : 'Rascunho pronto: "Fale com seu time direto do bolso. Teste o modo voz nesta sexta."'
        ),
      ]

    case 'trocarDestinatario':
      return [
        makeFrame(0, 'listening', isEn ? 'Nina, check the...' : 'Nina, vê a...', 0.42, 'demo-tuca'),
        makeFrame(
          1,
          'matched',
          isEn ? 'Nina, check the roadmap priority' : 'Nina, vê a prioridade do roadmap',
          0.74,
          'demo-nina'
        ),
        makeFrame(
          2,
          'switched',
          isEn ? 'Actually Rafa, check the roadmap priority' : 'Na verdade Rafa, vê a prioridade do roadmap',
          0.86,
          'demo-rafa'
        ),
        makeFrame(
          3,
          'review',
          isEn
            ? 'Actually Rafa, check the roadmap priority for mobile voice'
            : 'Na verdade Rafa, vê a prioridade do roadmap de voz no celular',
          0.08,
          'demo-rafa'
        ),
        makeFrame(
          4,
          'replied',
          isEn
            ? 'Actually Rafa, check the roadmap priority for mobile voice'
            : 'Na verdade Rafa, vê a prioridade do roadmap de voz no celular',
          0.0,
          'demo-rafa',
          isEn
            ? 'Got it! Offline queue and quick agent switching are top priority for this sprint.'
            : 'Anotado! Fila offline e troca rápida de agente são prioridade máxima desta sprint.'
        ),
      ]

    case 'aprovacaoAltoRisco':
      return [
        makeFrame(0, 'listening', isEn ? 'Bia, release the...' : 'Bia, libera o...', 0.39, 'demo-tuca'),
        makeFrame(
          1,
          'matched',
          isEn ? 'Bia, release the supplier payment' : 'Bia, libera o pagamento do fornecedor',
          0.81,
          'demo-bia'
        ),
        makeFrame(
          2,
          'review',
          isEn
            ? 'Bia, release the supplier payment of $1,200 today'
            : 'Bia, libera o pagamento do fornecedor de R$ 1.200 hoje',
          0.05,
          'demo-bia'
        ),
        makeFrame(
          3,
          'approvalHold',
          isEn
            ? 'Bia, release the supplier payment of $1,200 today'
            : 'Bia, libera o pagamento do fornecedor de R$ 1.200 hoje',
          0.0,
          'demo-bia',
          null,
          true
        ),
        makeFrame(
          4,
          'replied',
          isEn
            ? 'Bia, release the supplier payment of $1,200 today'
            : 'Bia, libera o pagamento do fornecedor de R$ 1.200 hoje',
          0.0,
          'demo-bia',
          isEn
            ? 'Demo confirmation complete: no real payment or server action was executed.'
            : 'Confirmação de demonstração concluída: nenhum pagamento ou ação real foi executado.'
        ),
      ]
  }
}

export function stepShowcase(
  scenarioId: VoiceShowcaseScenarioId,
  index: number,
  locale: VoiceAdvisorLocale = 'pt-BR'
): VoiceShowcaseState {
  const safeScenario = VALID_SCENARIOS.has(scenarioId) ? scenarioId : 'postDeSexta'
  const safeLocale: VoiceAdvisorLocale = locale === 'en-US' ? 'en-US' : 'pt-BR'
  const scenarioFrames = framesForScenario(safeScenario, safeLocale)
  const totalSteps = scenarioFrames.length
  const clamped = Math.max(0, Math.min(totalSteps - 1, Math.trunc(index)))
  return {
    scenarioId: safeScenario,
    locale: safeLocale,
    currentIndex: clamped,
    totalSteps,
    frame: scenarioFrames[clamped]!,
    isFinished: clamped >= totalSteps - 1,
    isDemoMode: true,
    allowNetworkSend: false,
    allowRealApproval: false,
    allowRealPersistence: false,
  }
}

export function nextShowcaseStep(state: VoiceShowcaseState): VoiceShowcaseState {
  return stepShowcase(state.scenarioId, state.currentIndex + 1, state.locale)
}

export function resetShowcase(state: VoiceShowcaseState): VoiceShowcaseState {
  return stepShowcase(state.scenarioId, 0, state.locale)
}

/** Lenient decoder enforcing demo safety invariants even on tampered JSON. */
export function decodeVoiceShowcaseFrame(raw: Record<string, unknown>): VoiceShowcaseFrame {
  const rawPhase = typeof raw['phase'] === 'string' ? raw['phase'] : ''
  const phase: VoiceShowcaseStepPhase = VALID_PHASES.has(rawPhase as VoiceShowcaseStepPhase)
    ? (rawPhase as VoiceShowcaseStepPhase)
    : 'listening'
  const index = typeof raw['index'] === 'number' && Number.isFinite(raw['index']) ? Math.trunc(raw['index']) : 0
  const transcript = typeof raw['transcript'] === 'string' ? raw['transcript'] : ''
  const audioLevel = typeof raw['audioLevel'] === 'number' ? raw['audioLevel'] : 0
  const selectedAgentId = typeof raw['selectedAgentId'] === 'string' ? raw['selectedAgentId'] : 'demo-tuca'
  const replyText = typeof raw['replyText'] === 'string' ? raw['replyText'] : null
  const requiresHoldApproval = typeof raw['requiresHoldApproval'] === 'boolean' ? raw['requiresHoldApproval'] : false
  return makeFrame(index, phase, transcript, audioLevel, selectedAgentId, replyText, requiresHoldApproval)
}

export const VoiceShowcaseEngine = {
  roster,
  frames: framesForScenario,
  step: stepShowcase,
  next: nextShowcaseStep,
  reset: resetShowcase,
  decodeFrame: decodeVoiceShowcaseFrame,
} as const
