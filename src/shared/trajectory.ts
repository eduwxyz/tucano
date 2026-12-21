// The Trajectory: what each reply of an agent did, step by step, kept apart from the chat.
// One node per what happened (a job, a reply, an attempt, a request or response, a step, a tool
// call), a payload for the ones that carry text, and the notes people write on any of them.
// The tree is read from here by the page (src/renderer/src/components/Trajectory.tsx).

export type TrajectoryNodeKind = 'job' | 'reply' | 'attempt' | 'request' | 'response' | 'step' | 'call'

export type TrajectoryStatus = 'running' | 'done' | 'error'

export interface TrajectoryNode {
  id: string
  key: string
  parentId: string | null
  kind: TrajectoryNodeKind
  conversationId: string
  messageId: string | null
  agentId: string | null
  title: string
  detail: string | null
  tool: string | null
  status: TrajectoryStatus | null
  at: number
  endedAt: number | null
  ms: number | null
  seq: number
  checkedBy: string | null
  checkedAt: number | null
  noteCount: number
  hasBlob: boolean
  blobBytes: number | null
  blobCut: boolean
}

export interface TrajectoryNote {
  id: string
  nodeId: string
  personId: string
  text: string
  at: number
  editedAt: number | null
  // Only in the list of every note: where it was written.
  nodeKey?: string
  nodeTitle?: string
  conversationId?: string
  agentId?: string
  messageId?: string
  nodeAt?: number // when the node happened (the note's own time is `at`), for who may read it
}

export interface TrajectoryTree {
  nodes: TrajectoryNode[]
  nextBefore: number | null
}

export interface TrajectoryNotesPage {
  notes: TrajectoryNote[]
  nextBefore: number | null
}

export interface TrajectoryQuery {
  conversationId?: string
  threadId?: string
  messageId?: string
  limit?: number
  before?: number
}

export interface TrajectoryNotesQuery {
  conversationId?: string
  agentId?: string
  personId?: string
  checkedOnly?: boolean
  since?: number
  limit?: number
  before?: number
}

// How much of a payload survives the capture. It is cut here, never on the way to the page: the
// size of a tree never depends on how much was sent or answered.
export const TRAJECTORY_PAGE = 200
export const TRAJECTORY_PAGE_MAX = 500
export const TRAJECTORY_NOTES_PAGE = 200
export const TRAJECTORY_REQUEST_MAX = 16_000
export const TRAJECTORY_RESPONSE_MAX = 32_000
export const TRAJECTORY_CALL_MAX = 16_000
export const TRAJECTORY_NOTE_MAX = 4_000
// How long a payload is kept: past this the text is dropped and the tree stays (nodes, steps, notes).
// It is a setting (1 to 365 days): blank, invalid or out of range falls back to the 30-day default.
const DAY_MS = 24 * 60 * 60 * 1000
export const TRAJECTORY_RETENTION_DEFAULT_DAYS = 30
export const TRAJECTORY_RETENTION_MIN_DAYS = 1
export const TRAJECTORY_RETENTION_MAX_DAYS = 365
export const TRAJECTORY_PAYLOAD_TTL_MS = TRAJECTORY_RETENTION_DEFAULT_DAYS * DAY_MS
export const trajectoryRetentionDays = (value: unknown): number => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isInteger(n) && n >= TRAJECTORY_RETENTION_MIN_DAYS && n <= TRAJECTORY_RETENTION_MAX_DAYS ? n : TRAJECTORY_RETENTION_DEFAULT_DAYS
}
export const trajectoryRetentionMs = (value: unknown): number => trajectoryRetentionDays(value) * DAY_MS

// A node's stable name: built only from ids that already exist and don't change. Writing the same
// key twice updates the node (and keeps its id), so a retry never duplicates the tree.
export const trajectoryKey = {
  job: (jobId: string): string => `job:${jobId}`,
  reply: (messageId: string): string => `reply:${messageId}`,
  attempt: (messageId: string, startedAt: number): string => `attempt:${messageId}:${startedAt}`,
  request: (messageId: string, startedAt: number, n: number): string => `request:${messageId}:${startedAt}:${n}`,
  response: (messageId: string, startedAt: number): string => `response:${messageId}:${startedAt}`,
  step: (stepId: string): string => `step:${stepId}`,
  call: (id: string): string => `call:${id}`
}

// What the recorder hands the index: everything but the fields the index owns.
export interface TrajectoryNodeInput {
  key: string
  parentId?: string | null
  kind: TrajectoryNodeKind
  conversationId: string
  threadId?: string | null
  messageId?: string | null
  agentId?: string | null
  title: string
  detail?: string | null
  tool?: string | null
  status?: TrajectoryStatus | null
  at: number
  endedAt?: number | null
  ms?: number | null
}
