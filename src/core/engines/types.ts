import type { CodexQuota, Effort, EngineId, Quota } from '../../shared/types'

export interface Turn {
  model: string
  effort: Effort
  system: string
  prompt: string
  blocks?: string[] // the same prompt in pieces (one per message), so an engine that caches by block reuses the conversation
  images?: TurnImage[] // images attached to messages of the conversation, the newest ones
  cwd: string // an empty per-agent directory; the CLI gets no project files
  agentKey?: string // stable per-agent identity: an engine that keeps per-agent state (Hermes) names its files with it
  signal: AbortSignal
  mcpUrl?: string // the app's gateway for this turn: the only tools the CLI gets, besides the web ones
  web?: boolean // the CLI's own web search and page reading
  account?: string // the folder of another login of this harness (Settings › Accounts); unset: its usual one
  // A session the engine keeps on disk: `resume` false starts it with this id,
  // true goes on from it, and then `blocks` hold only what's new since its last reply. `keep`: the
  // process may stay open a few minutes after the reply, for the next one. `compact`: resuming, it
  // grew past what a fresh start would cost, so the engine compacts it first (see `compacts`).
  session?: { id: string; resume: boolean; keep?: boolean; compact?: boolean }
}

// An image file, shown to the model right after block `block` (the message it came with).
export interface TurnImage {
  block: number
  path: string
  mime: string
}

export interface Usage {
  inputTokens: number // everything sent, including cache reads
  cacheReadTokens: number
  outputTokens: number
  apiCostUsd?: number
  responseModel?: string // the model id the harness says answered (claude-sonnet-4-5-…), when it says; a receipt's `model` stays the one asked for
}

export type EngineEvent =
  | { type: 'text'; delta: string }
  // The model's own reasoning, when the CLI streams it apart from the reply (Pi's
  // thinking_delta). Never part of the message text: it is shown as it goes, dim and small.
  | { type: 'thinking'; delta: string }
  // Running total for the turn so far (everything sent, cache reads included, plus output)
  // and how much of it came from the cache, used to enforce limits mid-turn.
  | { type: 'progress'; tokens: number; cacheRead?: number }
  // A web search or page read the CLI did on its own (not through the gateway).
  | { type: 'web'; action: 'search' | 'fetch'; detail: string }
  // A call to the gateway made by a helper the harness opened by itself (Claude Code's subagents), by the id
  // the call carries: what's meant for the agent waits for a call of its own.
  | { type: 'helper'; call: string }
  | { type: 'quota'; quota: Quota } // the subscription's usage windows, when the CLI tells
  // The harness summed up the session's history to make room: its context in tokens before, when it
  // says, and after.
  | { type: 'compacted'; before?: number; after?: number }
  // `context`: the tokens the last model call of the turn saw, its reply included (how big a kept session is).
  | { type: 'done'; text: string; usage: Usage; context?: number }
  // `stopped`: the harness ended the turn because it was asked to, and its session holds what the turn did.
  | { type: 'error'; message: string; stopped?: { context?: number } }
  // A kept session's turn was stopped (its signal), and the session can go on from there: it holds what
  // the turn read and did up to the stop. Nothing else comes after it. Without it, a stopped turn's
  // session can't be trusted to go on. `unread`: the stop came before the turn went to it, so the
  // session is as it was, and what was new for it still is.
  | { type: 'stopped'; context?: number; unread?: true }

// A turn's settings without what it says: enough to start its process ahead of time.
export type TurnShape = Omit<Turn, 'prompt' | 'blocks' | 'images' | 'signal' | 'session'>

export interface Engine {
  id: EngineId
  run(turn: Turn): AsyncIterable<EngineEvent>
  sessions?: boolean // takes `turn.session`; without it, every turn gets the whole conversation
  // Takes `session.compact`: a kept session that grew too big is summed up in place by the harness
  // and goes on, instead of being dropped for a fresh start from the app's own summary and window.
  compacts?: boolean
  // The same between turns: right after a reply, a kept session compacted in its open process (or
  // one started to resume it). Its size before and after when the harness says; undefined when it
  // couldn't (gone, busy, failed), and the next reply compacts it first instead.
  compact?(sessionId: string): Promise<{ before?: number; after?: number } | undefined>
  // What it needs to go on with a kept session after the app restarts (JSON), and taking that back
  // at the next start: false when the session can't go on any more (its file is gone).
  saved?(sessionId: string): unknown
  restore?(sessionId: string, state: unknown): boolean
  // Its own daemon keeps the MCP connection from one turn to the next, so the URL it gets has to
  // outlive the turn: the runner hands it a token that stays the same (Hermes' gateway daemon).
  keepsMcp?: boolean
  release?(sessionId: string): void // a session that won't be resumed: its process and its file go
  clean?(workDir: string, accountDirs?: string[]): void // sessions left from an earlier run of the app, by agents under workDir
  dispose?(): void // the app is quitting: processes kept open close
  planUsage?(account?: string): Promise<CodexQuota | undefined> // a login's subscription windows (account: its folder; unset: the usual login), when the CLI tells
  settle?(): Promise<void> // the files of sessions let go are gone (their processes write on their way out)
  // Starting the CLI takes about a second before any model call; these do it ahead of time.
  warm?(turn: TurnShape): void // a process ready for the next turn with these settings and no session (the router's)
  rewarm?(sessionId: string): void // the session's process again, if it closed, ready for its next turn
}
