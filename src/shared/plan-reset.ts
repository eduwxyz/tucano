// When a login that ran out of its plan can work again, from the windows the harnesses report (Claude
// Code with each reply, Codex and OpenCode when asked): the usage page shows the same ones.
import type { CodexQuota, EngineId, Settings } from './types'
import { claudeWindows } from './types'

// A window this full is the one that ran out: the CLIs refuse a little before 100%.
export const FULL = 0.98

// A login's windows: an added one's are kept by its id; the usual login's by harness.
export function planWindowsOf(settings: Pick<Settings, 'quota' | 'codexQuota' | 'opencodeQuota' | 'accountQuotas'>, engine: EngineId, accountId: string): CodexQuota | undefined {
  if (accountId) return settings.accountQuotas?.[accountId]
  if (engine === 'claude') return settings.quota ? claudeWindows(settings.quota) : undefined
  if (engine === 'codex') return settings.codexQuota
  if (engine === 'opencode') return settings.opencodeQuota
  return undefined
}

// When the plan lets the login work again. Windows at 100% all have to reset, so it's the latest of
// those. Windows only nearly full (FULL, or a reading from before the last replies) may not be out
// at all: then it's the earliest, since a try that finds the plan still out costs nothing, while
// sitting out until a week's window resets on a stale reading would stop the agent for days.
// undefined: no full window that resets later, so nothing says it's out, or until when.
export function freesUpAt(q: CodexQuota | undefined, now: number): number | undefined {
  const full = (q?.windows ?? []).filter((w) => w.utilization >= FULL && w.resetsAt > now)
  const out = full.filter((w) => w.utilization >= 1)
  if (out.length) return Math.max(...out.map((w) => w.resetsAt))
  return full.length ? Math.min(...full.map((w) => w.resetsAt)) : undefined
}

// When a login is known to be out, before trying it: the latest reset among windows at 100% only. A
// nearly full one may still take a reply, so checking ahead (a quiet routine) doesn't wait on it.
export function outUntil(q: CodexQuota | undefined, now: number): number | undefined {
  const out = (q?.windows ?? []).filter((w) => w.utilization >= 1 && w.resetsAt > now)
  return out.length ? Math.max(...out.map((w) => w.resetsAt)) : undefined
}
