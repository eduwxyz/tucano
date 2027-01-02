// Deterministic parser, privacy filter, suppression engine, and tap router for APNs/FCM payloads.
// Exact parity with mobile/ios/Core/Sources/TucanoCore/VoicePushPayload.swift.

import type { VoiceAdvisorLocale } from './VoiceConnectionAdvisor'

export type VoicePushEventKind =
  | 'replyReady'
  | 'approvalNeeded'
  | 'runProgress'
  | 'runDone'
  | 'runFailed'

export type VoiceLockscreenPrivacy = 'hidden' | 'senderOnly' | 'sanitizedSnippet'

export type VoicePushTapRouteKind =
  | 'openSpeakReply'
  | 'openApprovalHold'
  | 'openConversation'
  | 'ignore'

export interface VoicePushMessage {
  kind: VoicePushEventKind
  conversationId?: string | null
  threadId?: string | null
  approvalId?: string | null
  agentId?: string | null
  agentName?: string | null
  title?: string | null
  body?: string | null
  highRisk?: boolean
  tag?: string | null
  sentAtMs?: number | null
}

export interface VoicePushContext {
  appInForeground?: boolean
  activeConversationId?: string | null
  activeServerTag?: string | null
  lockscreenPrivacy?: VoiceLockscreenPrivacy
  locale?: VoiceAdvisorLocale
}

export interface VoicePushTapAction {
  route: VoicePushTapRouteKind
  conversationId: string | null
  threadId: string | null
  approvalId: string | null
  allowsQuickApproveFromNotification: false
}

export interface VoicePushDecision {
  shouldPresentBanner: boolean
  suppressedReason: string | null
  displayTitle: string
  displayBody: string
  tapAction: VoicePushTapAction
}

const VALID_KINDS = new Set<VoicePushEventKind>([
  'replyReady',
  'approvalNeeded',
  'runProgress',
  'runDone',
  'runFailed',
])

const VALID_PRIVACY = new Set<VoiceLockscreenPrivacy>([
  'hidden',
  'senderOnly',
  'sanitizedSnippet',
])

export const MAX_PUSH_DISPLAY_SCALARS = 140
export const PUSH_REDACTED_MARKER = '[•••]'

const isStrippedControlOrBidi = (value: number): boolean => {
  if (value <= 0x1f || value === 0x7f || value === 0xfeff || value === 0x200e || value === 0x200f) {
    return true
  }
  if (value >= 0x202a && value <= 0x202e) return true
  if (value >= 0x2066 && value <= 0x2069) return true
  return false
}

const cleanIdentifier = (raw: string | null | undefined): string | null => {
  if (!raw) return null
  let out = ''
  for (const ch of raw) {
    const cp = ch.codePointAt(0)
    if (cp === undefined || isStrippedControlOrBidi(cp)) continue
    out += ch
  }
  const trimmed = out.trim()
  return trimmed.length ? trimmed : null
}

const truncateScalars = (text: string, limit: number): string => {
  const scalars = Array.from(text)
  if (scalars.length <= limit) return text
  if (limit <= 1) return '…'
  return scalars.slice(0, limit - 1).join('') + '…'
}

export function sanitizePushText(raw: string, maxScalars = MAX_PUSH_DISPLAY_SCALARS): string {
  if (!raw || maxScalars <= 0) return ''

  let cleaned = ''
  for (const ch of raw) {
    const cp = ch.codePointAt(0)
    if (cp === undefined) continue
    if (cp === 0x09 || cp === 0x0a || cp === 0x0d) {
      cleaned += ' '
      continue
    }
    if (isStrippedControlOrBidi(cp)) continue
    cleaned += ch
  }

  let text = cleaned
  const patterns: Array<[RegExp, string]> = [
    [/eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, PUSH_REDACTED_MARKER],
    [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, `Bearer ${PUSH_REDACTED_MARKER}`],
    [/\bsk_live_[A-Za-z0-9_-]{8,}/g, PUSH_REDACTED_MARKER],
    [/\bsk_test_[A-Za-z0-9_-]{8,}/g, PUSH_REDACTED_MARKER],
    [/\bsk-[A-Za-z0-9_-]{8,}/g, PUSH_REDACTED_MARKER],
    [/\bgh[pousr]_[A-Za-z0-9_-]{8,}/g, PUSH_REDACTED_MARKER],
    [/\bAIza[A-Za-z0-9_-]{12,}/g, PUSH_REDACTED_MARKER],
    [/\bxox[baprs]-[A-Za-z0-9-]{8,}/g, PUSH_REDACTED_MARKER],
    [/\bp_[A-Za-z0-9_-]{12,}/g, PUSH_REDACTED_MARKER],
    [
      /([A-Za-z0-9_]*(?:cookie|token|code|secret|password|apikey|api_key|tucano)\s*[=:]\s*)[^\s,;)]{8,}/gi,
      `$1${PUSH_REDACTED_MARKER}`,
    ],
  ]

  for (const [pattern, replacement] of patterns) {
    text = text.replace(pattern, replacement)
  }

  text = text.replace(/\s+/g, ' ').trim()
  return truncateScalars(text, maxScalars)
}

const genericBodyText = (kind: VoicePushEventKind, locale: VoiceAdvisorLocale): string => {
  const isEn = locale === 'en-US'
  switch (kind) {
    case 'approvalNeeded':
      return isEn ? 'Approval needed' : 'Aprovação necessária'
    case 'replyReady':
      return isEn ? 'New reply' : 'Nova resposta'
    case 'runProgress':
      return isEn ? 'In progress' : 'Em andamento'
    case 'runDone':
      return isEn ? 'Task finished' : 'Tarefa concluída'
    case 'runFailed':
      return isEn ? 'Task failed' : 'Tarefa falhou'
  }
}

const routeTap = (
  kind: VoicePushEventKind,
  conversationId: string | null,
  threadId: string | null,
  approvalId: string | null
): VoicePushTapAction => {
  switch (kind) {
    case 'approvalNeeded':
      if (approvalId !== null || conversationId !== null) {
        return {
          route: 'openApprovalHold',
          conversationId,
          threadId,
          approvalId,
          allowsQuickApproveFromNotification: false,
        }
      }
      return {
        route: 'ignore',
        conversationId: null,
        threadId: null,
        approvalId: null,
        allowsQuickApproveFromNotification: false,
      }
    case 'replyReady':
    case 'runDone':
      if (conversationId !== null) {
        return {
          route: 'openSpeakReply',
          conversationId,
          threadId,
          approvalId,
          allowsQuickApproveFromNotification: false,
        }
      }
      return {
        route: 'ignore',
        conversationId: null,
        threadId: null,
        approvalId: null,
        allowsQuickApproveFromNotification: false,
      }
    case 'runProgress':
    case 'runFailed':
      if (conversationId !== null) {
        return {
          route: 'openConversation',
          conversationId,
          threadId,
          approvalId,
          allowsQuickApproveFromNotification: false,
        }
      }
      return {
        route: 'ignore',
        conversationId: null,
        threadId: null,
        approvalId: null,
        allowsQuickApproveFromNotification: false,
      }
  }
}

/** Leniently parses an unknown JSON object into a `VoicePushMessage` (tolerates extra/future fields). */
export function decodeVoicePushMessage(raw: Record<string, unknown>): VoicePushMessage {
  const rawKind = typeof raw['kind'] === 'string' ? raw['kind'] : ''
  const kind: VoicePushEventKind = VALID_KINDS.has(rawKind as VoicePushEventKind)
    ? (rawKind as VoicePushEventKind)
    : 'replyReady'
  const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)
  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null
  return {
    kind,
    conversationId: strOrNull(raw['conversationId']),
    threadId: strOrNull(raw['threadId']),
    approvalId: strOrNull(raw['approvalId']),
    agentId: strOrNull(raw['agentId']),
    agentName: strOrNull(raw['agentName']),
    title: strOrNull(raw['title']),
    body: strOrNull(raw['body']),
    highRisk: typeof raw['highRisk'] === 'boolean' ? raw['highRisk'] : false,
    tag: strOrNull(raw['tag']),
    sentAtMs: numOrNull(raw['sentAtMs']),
  }
}

export function evaluateVoicePush(
  payload: VoicePushMessage,
  context: VoicePushContext = {}
): VoicePushDecision {
  const kind: VoicePushEventKind = VALID_KINDS.has(payload.kind) ? payload.kind : 'replyReady'
  const appInForeground = context.appInForeground ?? false
  const rawPrivacy = context.lockscreenPrivacy ?? 'sanitizedSnippet'
  const lockscreenPrivacy: VoiceLockscreenPrivacy = VALID_PRIVACY.has(rawPrivacy)
    ? rawPrivacy
    : 'sanitizedSnippet'
  const locale: VoiceAdvisorLocale = context.locale === 'en-US' ? 'en-US' : 'pt-BR'

  const conversationId = cleanIdentifier(payload.conversationId)
  const threadId = cleanIdentifier(payload.threadId)
  const approvalId = cleanIdentifier(payload.approvalId)
  const tag = cleanIdentifier(payload.tag)
  const activeConversationId = cleanIdentifier(context.activeConversationId)
  const activeServerTag = cleanIdentifier(context.activeServerTag)

  const sameConversation =
    activeConversationId !== null && conversationId !== null && activeConversationId === conversationId
  const tagMatches = tag === null || activeServerTag === null || tag === activeServerTag

  let shouldPresentBanner = true
  let suppressedReason: string | null = null
  if (appInForeground && sameConversation && tagMatches) {
    shouldPresentBanner = false
    suppressedReason = 'viewing_conversation'
  } else if (kind === 'runProgress') {
    shouldPresentBanner = false
    suppressedReason = 'live_activity_update'
  }

  const genericBody = genericBodyText(kind, locale)
  let displayTitle: string
  let displayBody: string

  if (lockscreenPrivacy === 'hidden') {
    displayTitle = 'Tucano'
    displayBody = genericBody
  } else if (lockscreenPrivacy === 'senderOnly') {
    const safeAgent = sanitizePushText(payload.agentName ?? '')
    displayTitle = safeAgent.length ? safeAgent : 'Tucano'
    displayBody = genericBody
  } else {
    const safeTitle = sanitizePushText(payload.title ?? '')
    const safeAgent = sanitizePushText(payload.agentName ?? '')
    if (safeTitle.length) displayTitle = safeTitle
    else if (safeAgent.length) displayTitle = safeAgent
    else displayTitle = 'Tucano'
    const safeBody = sanitizePushText(payload.body ?? '')
    displayBody = safeBody.length ? safeBody : genericBody
  }

  return {
    shouldPresentBanner,
    suppressedReason,
    displayTitle,
    displayBody,
    tapAction: routeTap(kind, conversationId, threadId, approvalId),
  }
}

export const VoicePushPayload = {
  maxDisplayScalars: MAX_PUSH_DISPLAY_SCALARS,
  redactedMarker: PUSH_REDACTED_MARKER,
  sanitizeText: sanitizePushText,
  decodeMessage: decodeVoicePushMessage,
  evaluate: evaluateVoicePush,
} as const
