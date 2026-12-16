// The report (spec §20): computed on demand from replies, approvals and receipts,
// for one calendar week (Monday to Sunday), with the five before it for the trend.
import { countedTokens, isTeam, OK_STATUSES, type AgentReport, type Message, type Problem, type Rate, type Report, type SkillReport } from '../shared/types'
import type { Db } from './db'
import { backstage, toolStats, type CanRead } from './executions'

const WEEKS = 6
const PROBLEMS = 6 // per agent, the latest

// Monday 00:00 of the week `t` is in.
export const weekStart = (t: number): number => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}
const plusWeeks = (week: number, n: number): number => {
  const d = new Date(week)
  d.setDate(d.getDate() + 7 * n)
  return d.getTime()
}
// Only legacy runs need the words displayed in the UI.
const legacyCut = /^(?:Parei: (?:repeti|\d+ ferramentas falharam|fiquei)|I stopped: (?:I repeated|\d+ tools failed|I kept trying to wait|I went \d+ minutes))/
const isCut = (m: Message): boolean => !!m.run?.cutReason || legacyCut.test(m.run?.error ?? '')

function append<T>(groups: Map<string, T[]>, key: string, value: T): void {
  const list = groups.get(key)
  if (list) list.push(value)
  else groups.set(key, [value])
}

const rate = (ms: Message[]): Rate => ({ replies: ms.length, ok: ms.filter((m) => OK_STATUSES.has(m.run!.status)).length })

export function report(db: Db, now = Date.now(), week = weekStart(now), canRead: CanRead = () => true): Report {
  const until = plusWeeks(week, 1)
  const since = plusWeeks(week, 1 - WEEKS)
  const all = db.reportReplies(since, until)
  const replies = all.filter((m) => m.at >= week)
  const approvals = db.reportApprovals(week, until)
  const active = db.skills().filter((k) => k.state === 'active')
  const legacyIds = new Map(active.map((k) => [k.name, k.id]))
  const bySkill = new Map<string, Message[]>()
  const byAgent = new Map<string, Message[]>()
  const byApprover = new Map<string, typeof approvals>()
  for (const a of approvals) append(byApprover, a.agentId, a)
  for (const m of all) {
    if (m.author.kind !== 'agent') continue
    append(byAgent, m.author.id, m)
    const read = new Set<string>()
    for (const step of m.run!.steps) {
      if (step.status !== 'done') continue
      if (step.action === 'skill.read' && step.skillId) read.add(step.skillId)
      else if (!step.action && step.detail && (step.label === 'Leu a skill' || step.label === 'Read the skill')) {
        const id = legacyIds.get(step.detail.split(' · ')[0]!)
        if (id) read.add(id)
      }
    }
    for (const id of read) append(bySkill, id, m)
  }
  const starts = Array.from({ length: WEEKS }, (_, i) => plusWeeks(week, i - (WEEKS - 1)))
  const app = backstage(db)

  const agents: AgentReport[] = db
    .agents()
    .filter(isTeam)
    .map((a) => {
      const history = byAgent.get(a.id) ?? []
      const mine = history.filter((m) => m.at >= week)
      const costs = mine.flatMap((m) => (m.run!.receipt ? [{ tokens: countedTokens(m.run!.receipt), ms: m.run!.receipt.ms }] : []))
      const avg = (xs: number[]): number => (xs.length ? Math.round(xs.reduce((x, y) => x + y, 0) / xs.length) : 0)
      const asked = byApprover.get(a.id) ?? []
      const failed = mine.filter((m) => m.run!.status === 'failed' && !isCut(m))
      const cut = mine.filter(isCut)
      const paused = mine.filter((m) => m.run!.status === 'paused' || m.run!.budget !== undefined)
      const refused = asked.filter((x) => x.state === 'refused')
      const problems: Problem[] = [
        ...failed.map((m) => ({ kind: 'failed' as const, at: m.at, conversationId: m.conversationId, messageId: m.id, detail: m.run!.error })),
        ...cut.map((m) => ({ kind: 'cut' as const, at: m.at, conversationId: m.conversationId, messageId: m.id, detail: m.run!.error })),
        ...paused.map((m) => ({ kind: 'paused' as const, at: m.at, conversationId: m.conversationId, messageId: m.id })),
        ...refused.map((x) => ({ kind: 'refused' as const, at: x.createdAt, conversationId: x.conversationId, messageId: x.messageId, detail: `${x.connectorName}: ${x.tool}` }))
      ]
        .filter(canRead) // a problem's text is the reply's: only who may read the conversation sees it
        .sort((x, y) => y.at - x.at)
        .slice(0, PROBLEMS)
      return {
        agentId: a.id,
        total: rate(mine),
        failed: failed.length,
        cut: cut.length,
        paused: paused.length,
        approvals: { asked: asked.length, refused: refused.length },
        avgTokens: avg(costs.map((c) => c.tokens)),
        avgMs: avg(costs.map((c) => c.ms)),
        problems,
        weeks: starts.map((start, i) => {
          const end = starts[i + 1] ?? until
          const w = history.filter((m) => m.at >= start && m.at < end)
          return { start, rate: rate(w), avgTokens: avg(w.flatMap((m) => (m.run!.receipt ? [countedTokens(m.run!.receipt)] : []))) }
        })
      }
    })

  const skills: SkillReport[] = active
    .map((k) => {
      const read = bySkill.get(k.id) ?? []
      const changedAt = db.lastSkillChange(k.id)
      return {
        skillId: k.id,
        name: k.name,
        reads: rate(read),
        changedAt,
        ...(changedAt ? { before: rate(read.filter((m) => m.at < changedAt)), since: rate(read.filter((m) => m.at >= changedAt)) } : {})
      }
    })

  return { since: week, until, agents, skills, work: db.costByWork(week, until), tools: toolStats(replies.filter((m) => canRead(m) && !app.has(m.author.kind === 'agent' ? m.author.id : ''))) }
}
