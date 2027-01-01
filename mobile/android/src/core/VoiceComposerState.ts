// Pure TypeScript 1:1 mirror of `mobile/ios/Core/Sources/TucanoCore/VoiceComposerState.swift`.
// Zero React Native / Expo imports so it runs directly under Node/Vitest.
import type { Agent } from './Models'

// MARK: - Voice Composer Phase

export type VoiceComposerPhase =
  | 'idle'
  | 'listening'
  | 'review'
  | 'recipientPicker'
  | 'sending'
  | 'sent'
  | 'queuedOffline'
  | 'cancelled'

// MARK: - WCAG AA Accessible Palette

export interface VoiceComposerPalette {
  readonly accentHex: string
  readonly surfaceHex: string
  readonly buttonFillHex: string
  readonly onAccentHex: string
  readonly accentContrastRatio: number
}

const FALLBACK_HEX = '#5d6470'
const DARK_INK_HEX = '#1d1a16'
const LIGHT_INK_HEX = '#ffffff'
const OLED_SURFACE_HEX = '#000000'
const DARK_BASE_SURFACE_HEX = '#1c1a18'
const LIGHT_BASE_SURFACE_HEX = '#fffdf9'
const MIN_CONTRAST_RATIO = 4.5

/** Exact eight agent palette colors shared with `Theme.swift` and `Theme.tsx`. */
export const VOICE_AGENT_COLORS: Readonly<Record<string, string>> = {
  sky: '#3b9eea',
  indigo: '#5b6cf0',
  violet: '#8b5cf6',
  rose: '#e5557a',
  amber: '#e3a008',
  green: '#22a35a',
  teal: '#14a3a3',
  graphite: '#5d6470',
}

function linearize(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function rgbComponents(hex: string): [number, number, number] | null {
  if (hex.length !== 7 || !hex.startsWith('#')) return null
  const value = parseInt(hex.slice(1), 16)
  if (!Number.isFinite(value)) return null
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]
}

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)))
}

function clampLevel(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function byteHex(n: number): string {
  return n.toString(16).padStart(2, '0')
}

export const VoiceComposerPaletteUtil = {
  fallbackHex: FALLBACK_HEX,
  darkInkHex: DARK_INK_HEX,
  lightInkHex: LIGHT_INK_HEX,
  oledSurfaceHex: OLED_SURFACE_HEX,
  darkBaseSurfaceHex: DARK_BASE_SURFACE_HEX,
  lightBaseSurfaceHex: LIGHT_BASE_SURFACE_HEX,
  minimumContrastRatio: MIN_CONTRAST_RATIO,

  /** Validates strict `#RRGGBB` and returns lowercase `#rrggbb`, or `null` if invalid. */
  normalizeHex(raw: string | null | undefined): string | null {
    if (raw == null) return null
    const trimmed = raw.trim()
    if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) return null
    return trimmed.toLowerCase()
  },

  /** Relative luminance per WCAG 2.1 with sRGB linearization. */
  relativeLuminance(hex: string): number {
    const rgb = rgbComponents(this.normalizeHex(hex) ?? FALLBACK_HEX)
    if (rgb == null) return 0
    const [r, g, b] = rgb
    return (
      0.2126 * linearize(r / 255) +
      0.7152 * linearize(g / 255) +
      0.0722 * linearize(b / 255)
    )
  },

  /** Contrast ratio `(L1 + 0.05) / (L2 + 0.05)` per WCAG 2.1. */
  contrastRatio(hexA: string, hexB: string): number {
    const la = this.relativeLuminance(hexA)
    const lb = this.relativeLuminance(hexB)
    const lighter = Math.max(la, lb)
    const darker = Math.min(la, lb)
    return (lighter + 0.05) / (darker + 0.05)
  },

  /** Linearly blends `top` over `bottom` by `amount` in `0...1`. */
  blendHex(top: string, overBottom: string, amount: number): string {
    const t = clampLevel(amount)
    const rgb1 = rgbComponents(this.normalizeHex(top) ?? FALLBACK_HEX)
    const rgb2 = rgbComponents(this.normalizeHex(overBottom) ?? LIGHT_BASE_SURFACE_HEX)
    if (rgb1 == null || rgb2 == null) return FALLBACK_HEX
    const r = clampByte(rgb2[0] + (rgb1[0] - rgb2[0]) * t)
    const g = clampByte(rgb2[1] + (rgb1[1] - rgb2[1]) * t)
    const b = clampByte(rgb2[2] + (rgb1[2] - rgb2[2]) * t)
    return `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`
  },

  /** Resolves an accessible palette for the given agent color and display mode. */
  resolve(
    colorName: string,
    customColor: string | null | undefined,
    isDark: boolean,
    oled = false,
  ): VoiceComposerPalette {
    const key = colorName.toLowerCase()
    const named = Object.prototype.hasOwnProperty.call(VOICE_AGENT_COLORS, key)
      ? VOICE_AGENT_COLORS[key]
      : undefined
    const accent = this.normalizeHex(customColor) ?? named ?? FALLBACK_HEX
    const surface =
      oled && isDark
        ? OLED_SURFACE_HEX
        : this.blendHex(
            accent,
            isDark ? DARK_BASE_SURFACE_HEX : LIGHT_BASE_SURFACE_HEX,
            isDark ? 0.24 : 0.17,
          )

    const contrastWhite = this.contrastRatio(accent, LIGHT_INK_HEX)
    const contrastDark = this.contrastRatio(accent, DARK_INK_HEX)
    const onAccent = contrastWhite >= contrastDark ? LIGHT_INK_HEX : DARK_INK_HEX
    let buttonFill = accent
    let ratio = Math.max(contrastWhite, contrastDark)

    if (ratio < MIN_CONTRAST_RATIO) {
      const target = onAccent === LIGHT_INK_HEX ? '#000000' : '#ffffff'
      for (let step = 1; step <= 100; step++) {
        const candidate = this.blendHex(target, accent, step / 100)
        const candidateRatio = this.contrastRatio(candidate, onAccent)
        buttonFill = candidate
        ratio = candidateRatio
        if (candidateRatio >= MIN_CONTRAST_RATIO) break
      }
    }

    return {
      accentHex: accent,
      surfaceHex: surface,
      buttonFillHex: buttonFill,
      onAccentHex: onAccent,
      accentContrastRatio: ratio,
    }
  },
}

// MARK: - Recipient Candidate

export interface VoiceRecipientCandidate {
  readonly agentId: string
  readonly name: string
  readonly handle: string
  readonly color: string
  readonly customColor: string | null
  readonly pinned: boolean
  readonly recentRank: number | null
  readonly entry: boolean
  readonly isTuca: boolean
  readonly selected: boolean
}

// MARK: - Composer Snapshot & Events

export interface VoiceComposerSnapshot {
  readonly phase: VoiceComposerPhase
  readonly rawTranscript: string
  readonly text: string
  readonly selectedAgentId: string | null
  readonly suggestedAgentId: string | null
  readonly manualOverride: boolean
  readonly audioLevel: number
  readonly speaking: boolean
  readonly draftSaved: boolean
  readonly pendingClientMessageId: string | null
  readonly errorMessage: string | null
  readonly candidates: readonly VoiceRecipientCandidate[]
  readonly returnPhase: VoiceComposerPhase | null
}

export type VoiceComposerEvent =
  | { readonly type: 'startListening'; readonly initialAgentId?: string | null; readonly initialText?: string | null }
  | {
      readonly type: 'updateTranscript'
      readonly raw: string
      readonly cleanedText?: string | null
      readonly suggestedAgentId?: string | null
      readonly isFinal?: boolean
    }
  | { readonly type: 'updateAudioLevel'; readonly level: number; readonly speaking: boolean }
  | { readonly type: 'editText'; readonly text: string }
  | { readonly type: 'openRecipientPicker' }
  | { readonly type: 'closeRecipientPicker' }
  | { readonly type: 'selectRecipient'; readonly agentId: string }
  | { readonly type: 'confirmSend'; readonly clientMessageId?: string | null }
  | { readonly type: 'sendSucceeded' }
  | { readonly type: 'sendQueuedOffline' }
  | { readonly type: 'sendFailed'; readonly message: string }
  | { readonly type: 'cancel' }
  | { readonly type: 'reset' }

function foldForSort(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function canSendVoiceComposer(state: VoiceComposerSnapshot): boolean {
  return (
    state.text.trim().length > 0 &&
    state.selectedAgentId != null &&
    (state.phase === 'listening' || state.phase === 'review')
  )
}

export type VoiceComposerAgent = Pick<
  Agent,
  'id' | 'name' | 'handle' | 'color' | 'customColor' | 'archived' | 'entry' | 'kind'
>

// MARK: - Pure State Machine

export const VoiceComposerMachine = {
  /**
   * Ranks active (non-archived) agents deterministically:
   * pinned (in order) -> recent (in order) -> entry -> Tuca -> case/diacritic-folded name -> id.
   */
  rankedRecipients(
    agents: readonly VoiceComposerAgent[],
    pinnedIds: readonly string[] = [],
    recentAgentIds: readonly string[] = [],
    selectedAgentId: string | null = null,
  ): VoiceRecipientCandidate[] {
    const pinnedOrder = new Map<string, number>()
    pinnedIds.forEach((id, index) => {
      if (!pinnedOrder.has(id)) pinnedOrder.set(id, index)
    })

    const recentOrder = new Map<string, number>()
    recentAgentIds.forEach((id, index) => {
      if (!recentOrder.has(id)) recentOrder.set(id, index)
    })

    const sorted = agents
      .filter((a) => !a.archived)
      .slice()
      .sort((lhs, rhs) => {
        const lPin = pinnedOrder.get(lhs.id)
        const rPin = pinnedOrder.get(rhs.id)
        if (lPin !== undefined && rPin !== undefined) return lPin - rPin
        if (lPin !== undefined) return -1
        if (rPin !== undefined) return 1

        const lRecent = recentOrder.get(lhs.id)
        const rRecent = recentOrder.get(rhs.id)
        if (lRecent !== undefined && rRecent !== undefined) return lRecent - rRecent
        if (lRecent !== undefined) return -1
        if (rRecent !== undefined) return 1

        if (lhs.entry !== rhs.entry) return lhs.entry ? -1 : 1

        const lTuca = lhs.kind === 'tuca'
        const rTuca = rhs.kind === 'tuca'
        if (lTuca !== rTuca) return lTuca ? -1 : 1

        const lName = foldForSort(lhs.name)
        const rName = foldForSort(rhs.name)
        if (lName !== rName) return lName < rName ? -1 : 1
        return lhs.id < rhs.id ? -1 : lhs.id > rhs.id ? 1 : 0
      })

    return sorted.map((agent) => ({
      agentId: agent.id,
      name: agent.name,
      handle: agent.handle,
      color: agent.color,
      customColor: agent.customColor ?? null,
      pinned: pinnedOrder.has(agent.id),
      recentRank: recentOrder.get(agent.id) ?? null,
      entry: agent.entry,
      isTuca: agent.kind === 'tuca',
      selected: selectedAgentId != null && agent.id === selectedAgentId,
    }))
  },

  /** Creates a fresh idle snapshot with ranked recipients. */
  initial(
    agents: readonly VoiceComposerAgent[] = [],
    pinnedIds: readonly string[] = [],
    recentAgentIds: readonly string[] = [],
    selectedAgentId: string | null = null,
  ): VoiceComposerSnapshot {
    const activeIds = new Set(agents.filter((a) => !a.archived).map((a) => a.id))
    const resolvedSelected =
      selectedAgentId != null && activeIds.has(selectedAgentId) ? selectedAgentId : null
    return {
      phase: 'idle',
      rawTranscript: '',
      text: '',
      selectedAgentId: resolvedSelected,
      suggestedAgentId: null,
      manualOverride: false,
      audioLevel: 0,
      speaking: false,
      draftSaved: false,
      pendingClientMessageId: null,
      errorMessage: null,
      candidates: this.rankedRecipients(agents, pinnedIds, recentAgentIds, resolvedSelected),
      returnPhase: null,
    }
  },

  /** Pure reducer for "Peça falando". */
  reduce(
    state: VoiceComposerSnapshot,
    event: VoiceComposerEvent,
    agents: readonly VoiceComposerAgent[],
    pinnedIds: readonly string[] = [],
    recentAgentIds: readonly string[] = [],
  ): VoiceComposerSnapshot {
    const activeIds = new Set(agents.filter((a) => !a.archived).map((a) => a.id))
    let next: VoiceComposerSnapshot = {
      ...state,
      audioLevel: clampLevel(state.audioLevel),
    }

    switch (event.type) {
      case 'startListening': {
        const ranked = this.rankedRecipients(agents, pinnedIds, recentAgentIds, null)
        let resolvedAgentId: string | null
        let manualOverride: boolean
        if (event.initialAgentId != null && activeIds.has(event.initialAgentId)) {
          resolvedAgentId = event.initialAgentId
          manualOverride = true
        } else if (next.selectedAgentId != null && activeIds.has(next.selectedAgentId)) {
          resolvedAgentId = next.selectedAgentId
          manualOverride = next.manualOverride
        } else {
          resolvedAgentId = ranked[0]?.agentId ?? null
          manualOverride = false
        }
        const text = event.initialText ?? ''
        next = {
          ...next,
          phase: 'listening',
          rawTranscript: text,
          text,
          selectedAgentId: resolvedAgentId,
          suggestedAgentId: null,
          manualOverride,
          audioLevel: 0,
          speaking: false,
          draftSaved: false,
          pendingClientMessageId: null,
          errorMessage: null,
          returnPhase: null,
        }
        break
      }

      case 'updateTranscript': {
        if (next.phase !== 'listening' && next.phase !== 'recipientPicker') break
        let suggestedAgentId = next.suggestedAgentId
        let selectedAgentId = next.selectedAgentId
        if (event.suggestedAgentId != null && activeIds.has(event.suggestedAgentId)) {
          suggestedAgentId = event.suggestedAgentId
          if (!next.manualOverride) selectedAgentId = event.suggestedAgentId
        }
        // Human-in-the-loop invariant: finishing speech always stops at 'review', never 'sending'.
        const finishListening = (event.isFinal ?? false) && next.phase === 'listening'
        next = {
          ...next,
          rawTranscript: event.raw,
          text: event.cleanedText ?? event.raw,
          suggestedAgentId,
          selectedAgentId,
          phase: finishListening ? 'review' : next.phase,
          audioLevel: finishListening ? 0 : next.audioLevel,
          speaking: finishListening ? false : next.speaking,
        }
        break
      }

      case 'updateAudioLevel': {
        if (next.phase === 'listening') {
          next = {
            ...next,
            audioLevel: clampLevel(event.level),
            speaking: event.speaking,
          }
        } else {
          next = { ...next, audioLevel: 0, speaking: false }
        }
        break
      }

      case 'editText': {
        if (next.phase === 'sending' || next.phase === 'sent' || next.phase === 'queuedOffline') break
        const pauseToReview = next.phase === 'listening' || next.phase === 'idle'
        next = {
          ...next,
          text: event.text,
          errorMessage: null,
          phase: pauseToReview ? 'review' : next.phase,
          audioLevel: pauseToReview ? 0 : next.audioLevel,
          speaking: pauseToReview ? false : next.speaking,
        }
        break
      }

      case 'openRecipientPicker': {
        if (next.phase !== 'listening' && next.phase !== 'review') break
        next = {
          ...next,
          returnPhase: next.phase,
          phase: 'recipientPicker',
          audioLevel: 0,
          speaking: false,
        }
        break
      }

      case 'closeRecipientPicker': {
        if (next.phase !== 'recipientPicker') break
        next = {
          ...next,
          phase: next.returnPhase ?? (next.text.trim().length === 0 ? 'listening' : 'review'),
          returnPhase: null,
        }
        break
      }

      case 'selectRecipient': {
        if (next.phase === 'sending' || next.phase === 'sent' || next.phase === 'queuedOffline') break
        if (!activeIds.has(event.agentId)) break
        // Shared Swift/TS rule: return to 'review' when there is text, or 'listening' when empty.
        next = {
          ...next,
          selectedAgentId: event.agentId,
          manualOverride: true,
          errorMessage: null,
          returnPhase: null,
          phase: next.text.trim().length === 0 ? 'listening' : 'review',
          audioLevel: 0,
          speaking: false,
        }
        break
      }

      case 'confirmSend': {
        // Double-tap & empty-send protection: only allow from listening/review with text and recipient.
        if (!canSendVoiceComposer(next)) break
        next = {
          ...next,
          phase: 'sending',
          pendingClientMessageId: event.clientMessageId ?? null,
          errorMessage: null,
          audioLevel: 0,
          speaking: false,
          returnPhase: null,
        }
        break
      }

      case 'sendSucceeded': {
        if (next.phase !== 'sending') break
        next = { ...next, phase: 'sent', errorMessage: null, draftSaved: false }
        break
      }

      case 'sendQueuedOffline': {
        if (next.phase !== 'sending') break
        next = { ...next, phase: 'queuedOffline', errorMessage: null, draftSaved: false }
        break
      }

      case 'sendFailed': {
        if (next.phase !== 'sending') break
        next = { ...next, phase: 'review', errorMessage: event.message }
        break
      }

      case 'cancel': {
        if (next.phase === 'sending' || next.phase === 'sent') break
        next = {
          ...next,
          phase: 'cancelled',
          draftSaved: next.text.trim().length > 0,
          audioLevel: 0,
          speaking: false,
          returnPhase: null,
        }
        break
      }

      case 'reset':
        return this.initial(agents, pinnedIds, recentAgentIds)
    }

    if (
      next.selectedAgentId != null &&
      !activeIds.has(next.selectedAgentId) &&
      next.phase !== 'sent' &&
      next.phase !== 'queuedOffline'
    ) {
      next = { ...next, selectedAgentId: null }
    }

    return {
      ...next,
      candidates: this.rankedRecipients(agents, pinnedIds, recentAgentIds, next.selectedAgentId),
    }
  },
}

// MARK: - Pocket Activity (Live Activity / Dynamic Island / Android Live Notification)

export type PocketActivityPhase = 'queued' | 'working' | 'waitingApproval' | 'replied' | 'failed'

export interface PocketActivityState {
  readonly phase: PocketActivityPhase
  readonly agentId: string
  readonly agentName: string
  readonly summary: string
  readonly startedAtMs: number
  readonly updatedAtMs: number
  readonly approvalCount: number
  readonly highRiskApproval: boolean
  readonly preview: string | null
}

export const POCKET_MAX_SUMMARY_LENGTH = 80
export const POCKET_MAX_PREVIEW_LENGTH = 120
export const POCKET_REDACTION_MARKER = '[•••]'

function truncateScalars(text: string, maxLength: number): string {
  const scalars = Array.from(text)
  if (scalars.length <= maxLength) return text
  if (maxLength === 1) return '…'
  const prefix = scalars.slice(0, maxLength - 1).join('').trimEnd()
  return `${prefix}…`
}

/** Sanitizes lockscreen text by stripping control/bidi characters, redacting secrets, and truncating safely. */
export const PocketActivitySanitizer = {
  redactionMarker: POCKET_REDACTION_MARKER,

  sanitizePreview(raw: string, maxLength = POCKET_MAX_PREVIEW_LENGTH): string {
    if (maxLength <= 0) return ''

    let cleaned = ''
    for (const char of raw) {
      const cp = char.codePointAt(0) ?? 0
      if (cp === 0x0a || cp === 0x0d || cp === 0x09) {
        cleaned += ' '
      } else if (cp <= 0x1f || cp === 0x7f) {
        continue
      } else if (
        (cp >= 0x202a && cp <= 0x202e) ||
        (cp >= 0x2066 && cp <= 0x2069) ||
        cp === 0x200e ||
        cp === 0x200f ||
        cp === 0xfeff
      ) {
        continue
      } else {
        cleaned += char
      }
    }

    let text = cleaned.replace(/\s+/g, ' ').trim()

    // Redact Bearer first so `Bearer <jwt>` collapses cleanly to `[•••]`.
    text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, POCKET_REDACTION_MARKER)
    text = text.replace(/eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, POCKET_REDACTION_MARKER)
    text = text.replace(/\bsk_(?:live|test)_[A-Za-z0-9]{12,}/g, POCKET_REDACTION_MARKER)
    text = text.replace(/\bsk-[A-Za-z0-9_-]{12,}/g, POCKET_REDACTION_MARKER)
    text = text.replace(/\bgh[pousr]_[A-Za-z0-9]{16,}/g, POCKET_REDACTION_MARKER)
    text = text.replace(/\bAIza[0-9A-Za-z_-]{20,}/g, POCKET_REDACTION_MARKER)
    text = text.replace(/\bxox[baprs]-[A-Za-z0-9-]{12,}/g, POCKET_REDACTION_MARKER)
    text = text.replace(/\bp_[A-Za-z0-9_-]{20,}/g, POCKET_REDACTION_MARKER)
    text = text.replace(
      /\b([A-Za-z0-9_]*(?:cookie|token|code|secret|password|apikey|api_key|tucano))(\s*[=:]\s*)([^\s&;,"']{8,})/gi,
      `$1$2${POCKET_REDACTION_MARKER}`,
    )

    return truncateScalars(text, maxLength)
  },
}

/** High-risk approvals must never expose one-tap destructive actions on a locked screen. */
export function allowsOneTapLockscreenAction(state: PocketActivityState): boolean {
  return state.phase === 'waitingApproval' && !state.highRiskApproval && state.approvalCount > 0
}

function makeActivity(input: PocketActivityState): PocketActivityState {
  return {
    phase: input.phase,
    agentId: input.agentId,
    agentName: input.agentName,
    summary: PocketActivitySanitizer.sanitizePreview(input.summary, POCKET_MAX_SUMMARY_LENGTH),
    startedAtMs: input.startedAtMs,
    updatedAtMs: input.updatedAtMs,
    approvalCount: Math.max(0, Math.trunc(input.approvalCount)),
    highRiskApproval: input.highRiskApproval,
    preview:
      input.preview == null
        ? null
        : PocketActivitySanitizer.sanitizePreview(input.preview, POCKET_MAX_PREVIEW_LENGTH),
  }
}

/** Pure transitions for `PocketActivityState`. */
export const PocketActivityMachine = {
  queued(agentId: string, agentName: string, summary: string, nowMs: number): PocketActivityState {
    return makeActivity({
      phase: 'queued',
      agentId,
      agentName,
      summary,
      startedAtMs: nowMs,
      updatedAtMs: nowMs,
      approvalCount: 0,
      highRiskApproval: false,
      preview: null,
    })
  },

  startWorking(state: PocketActivityState, nowMs: number, summary?: string | null): PocketActivityState {
    return makeActivity({
      ...state,
      phase: 'working',
      summary: summary ?? state.summary,
      updatedAtMs: nowMs,
      approvalCount: 0,
      highRiskApproval: false,
      preview: null,
    })
  },

  waitForApproval(
    state: PocketActivityState,
    count: number,
    highRisk: boolean,
    nowMs: number,
    summary?: string | null,
  ): PocketActivityState {
    return makeActivity({
      ...state,
      phase: 'waitingApproval',
      summary: summary ?? state.summary,
      updatedAtMs: nowMs,
      approvalCount: count,
      highRiskApproval: highRisk,
      preview: null,
    })
  },

  finishWithReply(
    state: PocketActivityState,
    preview: string,
    nowMs: number,
    summary?: string | null,
  ): PocketActivityState {
    return makeActivity({
      ...state,
      phase: 'replied',
      summary: summary ?? state.summary,
      updatedAtMs: nowMs,
      approvalCount: 0,
      highRiskApproval: false,
      preview,
    })
  },

  fail(state: PocketActivityState, reason: string, nowMs: number): PocketActivityState {
    return makeActivity({
      ...state,
      phase: 'failed',
      summary: reason,
      updatedAtMs: nowMs,
      approvalCount: 0,
      highRiskApproval: false,
      preview: null,
    })
  },
}
