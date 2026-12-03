// The wire shapes of the Apple Watch app (src/server/watch-api.ts, src/core/watch.ts). The watch
// codes against the same names (tucano-watch/TucanoWatch/Shared/Contract.swift): do not rename.
import type { AvatarDefinition } from 'open-bot-avatar'

export type WatchApprovalKind = 'normal' | 'risk' | 'paste' | 'account'

export interface WatchAgent {
  id: string
  name: string
  handle: string
  color: string // "#rrggbb"
  avatar: AvatarDefinition | null
  working: boolean
}

export type WatchPending =
  | { type: 'approval'; id: string; agentId: string; kind: WatchApprovalKind; title: string; why: string | null; command?: string; conversation: string; at: number }
  | { type: 'question'; id: string; agentId: string; question: string; multiple: boolean; options: { label: string; recommended?: boolean }[]; conversation: string; at: number }

export interface WatchState {
  me: { name: string }
  agents: WatchAgent[]
  pending: WatchPending[] // newest first, risk on top
}

// What the core says to a decision or an answer: the server maps it to a status.
export type WatchDecideResult = { ok: true } | { error: 'gone' } | { error: 'decided'; by?: string; state: string } | { error: 'hold' } | { error: 'only-in-app' }
export type WatchAnswerResult = { ok: true } | { error: 'gone' } | { error: 'answered' }

// The extra keys next to `aps` in a push for the watch (PushKey in Contract.swift).
export interface NotifyMeta {
  approvalId?: string
  kind?: WatchApprovalKind
  messageId?: string
  agentId?: string
}
