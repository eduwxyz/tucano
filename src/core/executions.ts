// Uso e limites › Execuções: the agents' finished replies, as a list someone can investigate.
import { firstLine } from '../shared/titles'
import { countedTokens, OK_STATUSES, type ExecutionFilter, type ExecutionPage, type ExecutionQuery, type ExecutionRow, type ExecutionStep, type Message, type RunStatus, type ToolStat } from '../shared/types'
import { toolName } from '../shared/tool-aliases'
import type { Db, ReplyOutcome as Outcome } from './db'

const DAY = 86_400_000
const PREVIEW_MAX = 120
const PAGE = 50
const MOST = 600 // rows in one answer, for a screen that only counts them

export type CanRead = (reply: Pick<Message, 'conversationId' | 'at'>) => boolean
// The Tuca is the app's own, like the router and memory: Usage counts it backstage, not as the team's work.
export const backstage = (db: Db): Set<string> => new Set(db.agents().flatMap((a) => (a.kind === 'tuca' ? [a.id] : [])))


// How long it took: what the harness reported, else from when this attempt started to when it ended.
const durationOf = (r: Outcome): number | undefined => r.ms ?? (r.endedAt === undefined ? undefined : Math.max(0, r.endedAt - (r.startedAt ?? r.at)))

// Only the rows on the page read their whole reply.
const toRow = (db: Db, r: Outcome): ExecutionRow => {
  const m = db.storedMessage(r.id)!
  const { receipt, steps } = m.run!
  const hidden = db.wasCleared(m.id)
  // Work another agent handed it: in the request's thread (or carried on a reply that goes on with it).
  const handed = m.run!.handed ? db.delegation(m.run!.handed) : m.threadId ? db.delegationAt(m.threadId) : undefined
  const askedBy = handed && !handed.private && handed.to === r.agentId ? handed.from : undefined
  return {
    id: r.id,
    conversationId: r.conversationId,
    agentId: r.agentId,
    preview: hidden ? '' : firstLine(m.text.slice(0, 400)).slice(0, PREVIEW_MAX),
    status: r.status,
    at: r.at,
    tools: steps.filter((s) => s.tool).length,
    model: receipt?.model,
    tokens: receipt && countedTokens(receipt),
    ms: durationOf(r),
    ...(m.run!.routineAsk ? { routine: true as const } : {}),
    ...(m.run!.approvalId || m.run!.question || m.run!.noNews ? { noWork: true as const } : {}),
    ...(askedBy ? { askedBy } : {}),
    ...(!hidden && m.run!.blocked ? { blocked: m.run!.blocked } : {})
  }
}

const IN_FILTER: Record<ExecutionFilter, ReadonlySet<RunStatus>> = {
  ok: OK_STATUSES,
  failed: new Set(['failed']),
  stopped: new Set(['stopped', 'limit_reached', 'paused', 'interrupted'])
}

// The value at or below which this share of them falls (nearest rank): always one that really happened.
function percentile(values: number[], share: number): number | undefined {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]
}

// One reply's steps. What a person steered is theirs, and isn't a step of the work.
export function executionSteps(db: Db, messageId: string): ExecutionStep[] | undefined {
  const m = db.message(messageId)
  if (!m?.run || m.author.kind !== 'agent') return undefined
  return m.run.steps.filter((s) => s.kind !== 'steer').map(({ id, label, detail, tool, status, ms, error }) => ({ id, label, detail, tool, status, ms, error }))
}

// Each tool's uses, p95 and error rate across these replies, slowest first.
export function toolStats(replies: Pick<Message, 'run'>[]): ToolStat[] {
  const byTool = new Map<string, { uses: number; failed: number; times: number[] }>()
  for (const r of replies) {
    for (const s of r.run?.steps ?? []) {
      if (!s.tool) continue
      const name = toolName(s.tool) // a step from before the tools moved to English counts with today's name
      const t = byTool.get(name) ?? { uses: 0, failed: 0, times: [] }
      t.uses++
      if (s.status === 'error' && s.ms !== undefined) t.failed++ // a call that never came back (the reply ended under it) isn't the tool failing
      if (s.ms !== undefined) t.times.push(s.ms)
      byTool.set(name, t)
    }
  }
  return [...byTool].map(([tool, t]) => ({ tool, uses: t.uses, p95: percentile(t.times, 0.95), errorRate: t.failed / t.uses })).sort((a, b) => (b.p95 ?? -1) - (a.p95 ?? -1))
}

// `after`: what is left of the list, one more than fits when there is more.
const pageOf = (db: Db, after: Outcome[], size: number): Pick<ExecutionPage, 'rows' | 'next'> => {
  const shown = after.slice(0, size)
  const last = shown.at(-1)
  return { rows: shown.map((r) => toRow(db, r)), next: after.length > size && last ? { at: last.at, id: last.id } : undefined }
}

export function executions(db: Db, canRead: CanRead, query: ExecutionQuery, now = Date.now()): ExecutionPage {
  const { agentId, status, beforeAt, beforeId } = query
  const app = backstage(db)
  const picked = (r: Outcome): boolean => r.status !== 'working' && !app.has(r.agentId) && (!agentId || r.agentId === agentId) && (!status || IN_FILTER[status].has(r.status)) && canRead(r)
  // By position in the order (newest first, then id), so a reply landing meanwhile moves nothing.
  const left = (r: Outcome): boolean => beforeAt === undefined || beforeId === undefined || r.at < beforeAt || (r.at === beforeAt && r.id < beforeId)
  const since = now - query.days * DAY
  if (query.rows != null) {
    const size = Math.min(MOST, Math.max(1, Math.floor(query.rows)))
    const after: Outcome[] = []
    for (const r of db.latestReplyOutcomes(since)) if (picked(r) && left(r) && after.push(r) > size) break
    return pageOf(db, after, size)
  }
  const selected = db.agentReplyOutcomes(since).filter(picked)
  const times = selected.flatMap((r) => durationOf(r) ?? [])
  return {
    ...pageOf(db, selected.filter(left), PAGE),
    count: selected.length,
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    errorRate: selected.length ? selected.filter((r) => r.status === 'failed').length / selected.length : undefined
  }
}
