import {
  redactVoiceSecrets,
  secretReplacement,
  stripControlAndBidi,
  type VoiceLocale,
} from './VoiceReplyPlayback'

export const VOICE_CUE_EVENTS = [
  'micOpened',
  'listeningStarted',
  'agentMatched',
  'agentAmbiguous',
  'agentSwitched',
  'readyToSend',
  'sent',
  'queuedOffline',
  'approvalRequired',
  'interrupted',
  'error',
  'cancelled',
] as const

export type VoiceCueEvent = (typeof VOICE_CUE_EVENTS)[number]

export type VoiceHapticPattern =
  | 'none'
  | 'lightTap'
  | 'mediumTap'
  | 'selectionTick'
  | 'successDouble'
  | 'warningPulse'
  | 'errorTriple'

export type VoiceEarconId =
  | 'none'
  | 'chimeStart'
  | 'chimeMatch'
  | 'chimeReady'
  | 'chimeSent'
  | 'chimeQueued'
  | 'chimeAttention'
  | 'chimeCancel'
  | 'chimeError'

export type VoiceAnnouncementPriority = 'polite' | 'assertive'

export interface VoiceFeedbackPreferences {
  reduceMotion: boolean
  hapticsEnabled: boolean
  soundEnabled: boolean
  silentMode: boolean
  locale: VoiceLocale
  lockscreenSafe: boolean
}

export const DEFAULT_VOICE_FEEDBACK_PREFERENCES: Readonly<VoiceFeedbackPreferences> = {
  reduceMotion: false,
  hapticsEnabled: true,
  soundEnabled: true,
  silentMode: false,
  locale: 'pt-BR',
  lockscreenSafe: false,
}

export function decodeVoiceFeedbackPreferences(
  raw?: Partial<VoiceFeedbackPreferences> | null,
): VoiceFeedbackPreferences {
  return {
    reduceMotion: typeof raw?.reduceMotion === 'boolean' ? raw.reduceMotion : false,
    hapticsEnabled: typeof raw?.hapticsEnabled === 'boolean' ? raw.hapticsEnabled : true,
    soundEnabled: typeof raw?.soundEnabled === 'boolean' ? raw.soundEnabled : true,
    silentMode: typeof raw?.silentMode === 'boolean' ? raw.silentMode : false,
    locale: raw?.locale === 'en-US' ? 'en-US' : 'pt-BR',
    lockscreenSafe: typeof raw?.lockscreenSafe === 'boolean' ? raw.lockscreenSafe : false,
  }
}

export interface VoiceCueContext {
  agentName?: string | null
  candidateCount?: number | null
  highRisk?: boolean
}

export interface VoiceFeedbackPlan {
  event: VoiceCueEvent
  haptic: VoiceHapticPattern
  earcon: VoiceEarconId
  announcement: string
  priority: VoiceAnnouncementPriority
  visualPulse: boolean
}

const MAX_AGENT_NAME_SCALARS = 40

function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim()
}

export function sanitizeVoiceCueAgentName(
  raw: string | null | undefined,
  locale: VoiceLocale,
  lockscreenSafe: boolean,
): string | null {
  if (typeof raw !== 'string') return null
  const stripped = stripControlAndBidi(raw)
  const redacted = redactVoiceSecrets(stripped, locale)
  const collapsed = collapseWhitespace(redacted)
  if (collapsed.length === 0) return null
  const marker = secretReplacement(locale)
  if (lockscreenSafe && collapsed.includes(marker)) {
    return null
  }
  const scalars = Array.from(collapsed)
  if (scalars.length <= MAX_AGENT_NAME_SCALARS) return collapsed
  return scalars.slice(0, MAX_AGENT_NAME_SCALARS).join('').trim()
}

function makeAnnouncement(
  event: VoiceCueEvent,
  locale: VoiceLocale,
  lockscreenSafe: boolean,
  context: VoiceCueContext,
): string {
  const name = sanitizeVoiceCueAgentName(context.agentName, locale, lockscreenSafe)
  const count = typeof context.candidateCount === 'number' ? context.candidateCount : null

  if (locale === 'pt-BR') {
    switch (event) {
      case 'micOpened':
        return 'Microfone aberto.'
      case 'listeningStarted':
        return 'Ouvindo você.'
      case 'agentMatched':
        return name !== null ? `Agente ${name} selecionado.` : 'Agente selecionado.'
      case 'agentAmbiguous':
        return count !== null && count > 1
          ? `Encontrei ${count} agentes parecidos. Escolha qual.`
          : 'Mais de um agente encontrado. Escolha qual.'
      case 'agentSwitched':
        return name !== null ? `Trocado para ${name}.` : 'Agente trocado.'
      case 'readyToSend':
        if (context.highRisk) return 'Pronto para enviar ação sensível. Confirme.'
        return name !== null ? `Pronto para enviar para ${name}.` : 'Pronto para enviar.'
      case 'sent':
        return 'Mensagem enviada.'
      case 'queuedOffline':
        return 'Sem conexão. Mensagem na fila.'
      case 'approvalRequired':
        if (lockscreenSafe) return 'Aprovação necessária no Tucano.'
        return name !== null ? `Aprovação necessária para ${name}.` : 'Aprovação necessária no Tucano.'
      case 'interrupted':
        return 'Gravação pausada por interrupção.'
      case 'error':
        return 'Não foi possível concluir o comando de voz.'
      case 'cancelled':
        return 'Cancelado.'
    }
  }

  switch (event) {
    case 'micOpened':
      return 'Microphone opened.'
    case 'listeningStarted':
      return 'Listening.'
    case 'agentMatched':
      return name !== null ? `Agent ${name} selected.` : 'Agent selected.'
    case 'agentAmbiguous':
      return count !== null && count > 1
        ? `Found ${count} matching agents. Please choose one.`
        : 'Multiple agents matched. Please choose one.'
    case 'agentSwitched':
      return name !== null ? `Switched to ${name}.` : 'Agent switched.'
    case 'readyToSend':
      if (context.highRisk) return 'Ready to send sensitive action. Please confirm.'
      return name !== null ? `Ready to send to ${name}.` : 'Ready to send.'
    case 'sent':
      return 'Message sent.'
    case 'queuedOffline':
      return 'Offline. Message queued.'
    case 'approvalRequired':
      if (lockscreenSafe) return 'Approval needed in Tucano.'
      return name !== null ? `Approval needed for ${name}.` : 'Approval needed in Tucano.'
    case 'interrupted':
      return 'Recording paused due to interruption.'
    case 'error':
      return 'Could not complete voice command.'
    case 'cancelled':
      return 'Cancelled.'
  }
}

/**
 * Deterministic catalog of Haptics, Earcons, and VoiceOver/TalkBack announcements for pocket use.
 * Discrete haptic patterns remain preserved under `reduceMotion` for tactile accessibility,
 * while `visualPulse` is always disabled when `reduceMotion` is true.
 */
export const VoiceFeedbackCue = {
  sanitizeAgentName: sanitizeVoiceCueAgentName,

  resolve(
    event: VoiceCueEvent,
    preferences: VoiceFeedbackPreferences = DEFAULT_VOICE_FEEDBACK_PREFERENCES,
    context: VoiceCueContext = {},
  ): VoiceFeedbackPlan {
    let haptic: VoiceHapticPattern
    let earcon: VoiceEarconId
    let priority: VoiceAnnouncementPriority
    let visualPulse: boolean

    switch (event) {
      case 'micOpened':
        haptic = 'lightTap'
        earcon = 'chimeStart'
        priority = 'polite'
        visualPulse = true
        break
      case 'listeningStarted':
        haptic = 'selectionTick'
        earcon = 'chimeStart'
        priority = 'polite'
        visualPulse = true
        break
      case 'agentMatched':
        haptic = 'selectionTick'
        earcon = 'chimeMatch'
        priority = 'polite'
        visualPulse = true
        break
      case 'agentAmbiguous':
        haptic = 'warningPulse'
        earcon = 'chimeAttention'
        priority = 'assertive'
        visualPulse = true
        break
      case 'agentSwitched':
        haptic = 'mediumTap'
        earcon = 'chimeMatch'
        priority = 'polite'
        visualPulse = true
        break
      case 'readyToSend':
        haptic = 'mediumTap'
        earcon = 'chimeReady'
        priority = 'polite'
        visualPulse = true
        break
      case 'sent':
        haptic = 'successDouble'
        earcon = 'chimeSent'
        priority = 'polite'
        visualPulse = false
        break
      case 'queuedOffline':
        haptic = 'lightTap'
        earcon = 'chimeQueued'
        priority = 'polite'
        visualPulse = false
        break
      case 'approvalRequired':
        haptic = 'warningPulse'
        earcon = 'chimeAttention'
        priority = 'assertive'
        visualPulse = true
        break
      case 'interrupted':
        haptic = 'warningPulse'
        earcon = 'chimeAttention'
        priority = 'assertive'
        visualPulse = false
        break
      case 'error':
        haptic = 'errorTriple'
        earcon = 'chimeError'
        priority = 'assertive'
        visualPulse = false
        break
      case 'cancelled':
        haptic = 'lightTap'
        earcon = 'chimeCancel'
        priority = 'polite'
        visualPulse = false
        break
    }

    if (context.highRisk && (event === 'readyToSend' || event === 'approvalRequired')) {
      haptic = 'warningPulse'
      earcon = 'chimeAttention'
      priority = 'assertive'
    }

    if (!preferences.hapticsEnabled) haptic = 'none'
    if (!preferences.soundEnabled || preferences.silentMode) earcon = 'none'
    if (preferences.reduceMotion) visualPulse = false

    const announcement = makeAnnouncement(event, preferences.locale, preferences.lockscreenSafe, context)
    return { event, haptic, earcon, announcement, priority, visualPulse }
  },
}
