export type VoicePermissionStatus = 'authorized' | 'denied' | 'restricted' | 'undetermined'

export type VoiceAudioRoute = 'builtIn' | 'wiredHeadset' | 'bluetooth' | 'carPlay' | 'speaker'

export type VoiceInterruptionReason = 'phoneCall' | 'siri' | 'alarm' | 'otherApp'

export type VoiceSessionPhase =
  | 'idle'
  | 'capturing'
  | 'pausedInterrupted'
  | 'pausedRouteChange'
  | 'fallbackTyping'
  | 'rolloverRestarting'

export interface VoiceSessionConfig {
  maxSegmentMs: number
  silenceTimeoutMs: number
}

export const DEFAULT_VOICE_SESSION_CONFIG: Readonly<VoiceSessionConfig> = {
  maxSegmentMs: 55_000,
  silenceTimeoutMs: 15_000,
}

export function decodeVoiceSessionConfig(raw?: Partial<VoiceSessionConfig> | null): VoiceSessionConfig {
  return {
    maxSegmentMs: typeof raw?.maxSegmentMs === 'number' ? raw.maxSegmentMs : 55_000,
    silenceTimeoutMs: typeof raw?.silenceTimeoutMs === 'number' ? raw.silenceTimeoutMs : 15_000,
  }
}

export interface VoiceAudioSessionState {
  phase: VoiceSessionPhase
  micPermission: VoicePermissionStatus
  speechPermission: VoicePermissionStatus
  route: VoiceAudioRoute
  accumulatedText: string
  currentSegmentText: string
  composedText: string
  segmentStartedAtMs: number
  lastSpeechAtMs: number
  rolloverCount: number
  needsSettings: boolean
  fallbackToKeyboard: boolean
  noticeCode: string | null
  shouldAutoSend: boolean
}

export type VoiceAudioSessionEvent =
  | { type: 'startCapture'; mic: VoicePermissionStatus; speech: VoicePermissionStatus; route: VoiceAudioRoute; nowMs: number }
  | { type: 'transcriptUpdate'; segmentText: string; nowMs: number }
  | { type: 'interruptionBegan'; reason: VoiceInterruptionReason; nowMs: number }
  | { type: 'interruptionEnded'; shouldResume: boolean; nowMs: number }
  | { type: 'routeChanged'; newRoute: VoiceAudioRoute; previousRemoved: boolean; nowMs: number }
  | { type: 'tick'; nowMs: number }
  | { type: 'stop' }
  | { type: 'reset' }

function tokenize(text: string): string[] {
  const trimmed = text.trim()
  if (trimmed.length === 0) return []
  return trimmed.split(/\s+/).filter((w) => w.length > 0)
}

function overlapWordCount(accWords: readonly string[], curWords: readonly string[]): number {
  const maxK = Math.min(accWords.length, curWords.length)
  for (let k = maxK; k >= 1; k--) {
    let match = true
    for (let i = 0; i < k; i++) {
      if (accWords[accWords.length - k + i]!.toLowerCase() !== curWords[i]!.toLowerCase()) {
        match = false
        break
      }
    }
    if (match) return k
  }
  return 0
}

export function stripVoiceOverlapPrefix(accumulated: string, current: string): string {
  const curWords = tokenize(current)
  if (curWords.length === 0) return ''
  const accWords = tokenize(accumulated)
  const overlap = overlapWordCount(accWords, curWords)
  return overlap === 0 ? curWords.join(' ') : curWords.slice(overlap).join(' ')
}

export function joinVoiceSegments(accumulated: string, current: string): string {
  const accWords = tokenize(accumulated)
  const curWords = tokenize(current)
  if (accWords.length === 0) return curWords.join(' ')
  if (curWords.length === 0) return accWords.join(' ')
  const overlap = overlapWordCount(accWords, curWords)
  return [...accWords, ...curWords.slice(overlap)].join(' ')
}

export function initialVoiceAudioSessionState(): VoiceAudioSessionState {
  return {
    phase: 'idle',
    micPermission: 'undetermined',
    speechPermission: 'undetermined',
    route: 'builtIn',
    accumulatedText: '',
    currentSegmentText: '',
    composedText: '',
    segmentStartedAtMs: 0,
    lastSpeechAtMs: 0,
    rolloverCount: 0,
    needsSettings: false,
    fallbackToKeyboard: false,
    noticeCode: null,
    shouldAutoSend: false,
  }
}

export function decodeVoiceAudioSessionState(raw?: Partial<VoiceAudioSessionState> | null): VoiceAudioSessionState {
  const accumulatedText = typeof raw?.accumulatedText === 'string' ? raw.accumulatedText : ''
  const currentSegmentText = typeof raw?.currentSegmentText === 'string' ? raw.currentSegmentText : ''
  return {
    phase: raw?.phase ?? 'idle',
    micPermission: raw?.micPermission ?? 'undetermined',
    speechPermission: raw?.speechPermission ?? 'undetermined',
    route: raw?.route ?? 'builtIn',
    accumulatedText,
    currentSegmentText,
    composedText: typeof raw?.composedText === 'string' ? raw.composedText : joinVoiceSegments(accumulatedText, currentSegmentText),
    segmentStartedAtMs: typeof raw?.segmentStartedAtMs === 'number' ? raw.segmentStartedAtMs : 0,
    lastSpeechAtMs: typeof raw?.lastSpeechAtMs === 'number' ? raw.lastSpeechAtMs : 0,
    rolloverCount: typeof raw?.rolloverCount === 'number' ? raw.rolloverCount : 0,
    needsSettings: typeof raw?.needsSettings === 'boolean' ? raw.needsSettings : false,
    fallbackToKeyboard: typeof raw?.fallbackToKeyboard === 'boolean' ? raw.fallbackToKeyboard : false,
    noticeCode: typeof raw?.noticeCode === 'string' ? raw.noticeCode : null,
    shouldAutoSend: typeof raw?.shouldAutoSend === 'boolean' ? raw.shouldAutoSend : false,
  }
}

/**
 * Pure deterministic state machine for pocket voice-capture lifecycle.
 * Human-in-the-loop invariant: `shouldAutoSend` is always `false`.
 */
export const VoiceAudioSessionPolicy = {
  initial: initialVoiceAudioSessionState,
  stripOverlapPrefix: stripVoiceOverlapPrefix,
  joinSegments: joinVoiceSegments,

  reduce(
    state: VoiceAudioSessionState,
    event: VoiceAudioSessionEvent,
    config: VoiceSessionConfig = DEFAULT_VOICE_SESSION_CONFIG,
  ): VoiceAudioSessionState {
    const next: VoiceAudioSessionState = { ...state }

    switch (event.type) {
      case 'startCapture': {
        next.micPermission = event.mic
        next.speechPermission = event.speech
        next.route = event.route
        if (
          event.mic === 'denied' ||
          event.mic === 'restricted' ||
          event.speech === 'denied' ||
          event.speech === 'restricted'
        ) {
          const denied = event.mic === 'denied' || event.speech === 'denied'
          next.phase = 'fallbackTyping'
          next.fallbackToKeyboard = true
          next.needsSettings = denied
          next.noticeCode = denied ? 'permission_denied' : 'permission_restricted'
        } else if (event.mic === 'undetermined' || event.speech === 'undetermined') {
          next.phase = 'idle'
          next.fallbackToKeyboard = false
          next.needsSettings = false
          next.noticeCode = 'request_permission'
        } else {
          next.phase = 'capturing'
          next.fallbackToKeyboard = false
          next.needsSettings = false
          next.segmentStartedAtMs = event.nowMs
          next.lastSpeechAtMs = event.nowMs
          next.noticeCode = null
        }
        break
      }

      case 'transcriptUpdate': {
        if (next.phase !== 'capturing' && next.phase !== 'rolloverRestarting') {
          next.shouldAutoSend = false
          return next
        }
        if (event.segmentText.trim().length === 0) {
          next.shouldAutoSend = false
          return next
        }
        next.currentSegmentText = stripVoiceOverlapPrefix(next.accumulatedText, event.segmentText)
        next.lastSpeechAtMs = event.nowMs
        break
      }

      case 'interruptionBegan': {
        if (next.phase === 'capturing' || next.phase === 'rolloverRestarting') {
          next.accumulatedText = joinVoiceSegments(next.accumulatedText, next.currentSegmentText)
          next.currentSegmentText = ''
          next.phase = 'pausedInterrupted'
          next.noticeCode = `interrupted_${event.reason}`
        }
        break
      }

      case 'interruptionEnded': {
        if (next.phase !== 'pausedInterrupted') {
          next.shouldAutoSend = false
          return next
        }
        if (event.shouldResume && next.micPermission === 'authorized' && next.speechPermission === 'authorized') {
          next.phase = 'capturing'
          next.currentSegmentText = ''
          next.segmentStartedAtMs = event.nowMs
          next.lastSpeechAtMs = event.nowMs
          next.noticeCode = 'resumed_after_interruption'
        } else {
          next.phase = 'pausedInterrupted'
          next.noticeCode = 'interruption_ended_manual_resume'
        }
        break
      }

      case 'routeChanged': {
        next.route = event.newRoute
        if (next.phase === 'capturing' || next.phase === 'rolloverRestarting') {
          if (event.previousRemoved && (event.newRoute === 'builtIn' || event.newRoute === 'speaker')) {
            next.accumulatedText = joinVoiceSegments(next.accumulatedText, next.currentSegmentText)
            next.currentSegmentText = ''
            next.phase = 'pausedRouteChange'
            next.noticeCode = 'audio_route_disconnected'
          } else if (
            event.newRoute === 'bluetooth' ||
            event.newRoute === 'wiredHeadset' ||
            event.newRoute === 'carPlay'
          ) {
            next.accumulatedText = joinVoiceSegments(next.accumulatedText, next.currentSegmentText)
            next.currentSegmentText = ''
            next.phase = 'capturing'
            next.noticeCode = 'audio_route_switched'
          }
        }
        break
      }

      case 'tick': {
        if (next.phase !== 'capturing') {
          next.shouldAutoSend = false
          return next
        }
        if (event.nowMs - next.lastSpeechAtMs >= config.silenceTimeoutMs) {
          next.accumulatedText = joinVoiceSegments(next.accumulatedText, next.currentSegmentText)
          next.currentSegmentText = ''
          next.phase = 'idle'
          next.noticeCode = 'silence_timeout'
        } else if (event.nowMs - next.segmentStartedAtMs >= config.maxSegmentMs) {
          next.accumulatedText = joinVoiceSegments(next.accumulatedText, next.currentSegmentText)
          next.currentSegmentText = ''
          next.rolloverCount += 1
          next.segmentStartedAtMs = event.nowMs
          next.noticeCode = 'segment_rollover'
        }
        break
      }

      case 'stop': {
        next.accumulatedText = joinVoiceSegments(next.accumulatedText, next.currentSegmentText)
        next.currentSegmentText = ''
        next.phase = 'idle'
        next.noticeCode = null
        break
      }

      case 'reset':
        return initialVoiceAudioSessionState()
    }

    next.composedText = joinVoiceSegments(next.accumulatedText, next.currentSegmentText)
    next.shouldAutoSend = false
    return next
  },
}
