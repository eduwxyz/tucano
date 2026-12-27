// The stages of a piece of work as the agent tells them (`work_stages`): what is done, what it is on and what is left,
// in words a person reads. When each one started and ended is the app's own clock, never the agent's word.
import { L } from './lang'

export type StageState = 'next' | 'now' | 'done'
export interface Stage {
  title: string
  state: StageState
  at?: number // when it started
  endedAt?: number
}

export const MIN_STAGES = 2
export const MAX_STAGES = 8
export const MAX_STAGE_TITLE = 60

const STATES: readonly string[] = ['next', 'now', 'done']
const key = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// What the agent sent, over the stages it had told before: a stage it names again keeps its start, one that is on
// starts now, and one that ended without having been on started when the one before it ended (`from`, for the first).
export function nextStages(raw: unknown, before: readonly Stage[] | undefined, now: number, from: number): { stages: Stage[] } | { error: string } {
  const list = (Array.isArray(raw) ? raw : []) as Record<string, unknown>[]
  const seen = new Set<string>()
  const stages: Stage[] = []
  let last = from
  for (const x of list) {
    const title = typeof x?.['title'] === 'string' ? x['title'].replace(/\s+/g, ' ').trim().slice(0, MAX_STAGE_TITLE).trim() : ''
    const k = key(title)
    if (!k || seen.has(k)) continue
    seen.add(k)
    const state = (STATES.includes(x['state'] as string) ? x['state'] : 'next') as StageState
    const had = before?.find((s) => key(s.title) === k)
    if (state === 'next') {
      stages.push({ title, state })
      continue
    }
    const at = had?.at ?? (state === 'now' ? now : Math.min(last, now))
    if (state === 'now') stages.push({ title, state, at })
    else {
      const endedAt = Math.max(at, had?.endedAt ?? now)
      stages.push({ title, state, at, endedAt })
      last = endedAt
    }
  }
  if (stages.length < MIN_STAGES) return { error: L('shared.workPlan.sendAtLeast', { min: MIN_STAGES }) }
  return { stages: stages.slice(0, MAX_STAGES) }
}

// The reply is over: the stage it was on ended with it. What was left stays as it is, and is only shown while the work goes on.
export const closeStages = (stages: Stage[], at: number): Stage[] => stages.map((s) => (s.state === 'now' ? { ...s, state: 'done' as const, endedAt: Math.max(s.at ?? at, at) } : s))
