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
  voice: boolean // the agent has its own voice in Tucano (Voz, in its profile)
}

export type WatchPending =
  | { type: 'approval'; id: string; agentId: string; kind: WatchApprovalKind; title: string; why: string | null; command?: string; conversation: string; at: number }
  | { type: 'question'; id: string; agentId: string; question: string; multiple: boolean; options: { label: string; recommended?: boolean }[]; conversation: string; at: number }
  | { type: 'skill'; id: string; agentId: string | null; name: string; title: string; reason: string | null; change: 'new' | 'change'; steps: { added: string[]; removed: string[]; same: string[] }; at: number } // admins only

// One finished reply kept for the person (the watch's "Respostas"), as listed.
export interface WatchReplyItem { id: string; agentId: string | null; at: number; lead: string; minutes: number; routine: boolean; unread: boolean }
export interface WatchReplyPage { items: WatchReplyItem[]; more: boolean } // more: older read ones remain
export interface WatchRepliesSummary { unread: number; latest: WatchReplyItem | null } // latest = the newest unread

export interface WatchState {
  me: { name: string; voice: boolean } // voice: the server can read aloud (it has an ElevenLabs key)
  agents: WatchAgent[]
  pending: WatchPending[] // newest first, risk on top
  replies: WatchRepliesSummary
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
  skillId?: string
  replyId?: string // a finished reply (DONE); never messageId, which means a question
}

// A reply (or a skill's body) cut into pieces the watch draws; `text` keeps inline Markdown.
export interface WatchBlock {
  kind: 'p' | 'item' | 'heading' | 'quote' | 'code'
  text: string // for 'code': the raw code
  lines?: number // for 'code': its line count
}
export interface WatchReply {
  id: string
  agentId: string | null
  at: number
  lead: string // the first sentence of the first paragraph, plain
  blocks: WatchBlock[]
  parts: string[] // plain spoken text, one per paragraph or item, code skipped, none over 1,200 chars
  minutes: number // reading time at 200 words a minute, at least 1
}
export type WatchSkillBody = { blocks: WatchBlock[] } | { error: 'gone' | 'forbidden' }
export type WatchSkillDecideResult = { ok: true; undo?: { skillId: string; versionId?: number } } | { error: 'gone' | 'forbidden' }
export type WatchSkillUndoResult = { ok: true } | { error: 'gone' | 'forbidden' }
// What the server needs to speak a part of a reply, or a sample of an agent's voice.
export interface WatchSpeech {
  text: string
  voiceId?: string // the agent's own voice in Tucano, when asked for and set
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
