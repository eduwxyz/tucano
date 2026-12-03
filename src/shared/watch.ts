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

// Usage, for the watch's usage screen (GET /api/watch/usage?tz=): what the agents this person sees spent
// today and the pace of the Claude logins. Tokens are the app's counted tokens (countedTokens).
export interface WatchUsageWindow { minutes: number; used: number; pace: number; resetsAt: number } // used/pace 0..1; used is 0 when resetsAt already passed (usedOf); pace = 0 when reset passed or unknown; resetsAt ms, 0 = unknown
export interface WatchUsageLogin { id: string; name: string; week: WatchUsageWindow | null; short: WatchUsageWindow | null; readAt: number | null } // week = budget window (longest, budgetOf); short = the 300-minute window if any
export interface WatchUsage {
  now: number
  day: {
    start: number // ms, local midnight of the watch's time zone
    total: number // counted tokens today, summed over the agents below
    apiUsd: number
    sameHourYesterday: number // counted tokens from yesterday's start until now-24h
    agents: { id: string; name: string; color: string; avatar: WatchAgent['avatar']; tokens: number; apiUsd: number }[] // tokens desc, only agents with tokens > 0 today
    week: { start: number; tokens: number }[] // exactly 7 local days, oldest first, last one is today (partial)
    models: { name: string; share: number }[] // share 0..1 of today's total, desc; name = model family 'opus' | 'sonnet' | 'haiku' when the model string contains it, else the raw model
  }
  pace: {
    windows: { minutes: number; used: number; pace: number; counted: number; firstResetAt: number }[] // each window of the subscription (5 h, week) against an even pace; counted: how many logins it adds up; firstResetAt: its next reset (0 if none)
    verdict: 'ok' | 'over' | null // null when windows is empty; 'over' when any window is over by the desktop's rule
    logins: WatchUsageLogin[] // the Claude logins with what they last reported (the usual one; more when several logins are tracked)
    spare: { loginId: string; name: string; left: number; resetsAt: number } | null
  }
}
