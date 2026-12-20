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

// When the plan lets the login work again: the earliest reset of a window that is full. With the
// five hours and the week both full, that's the five hours': a try then finds the week still out, and
// by then the week is the only full window left, so the next wait is the right one. undefined: no full
// window that resets later, so nothing says it's out, or until when.
export function freesUpAt(q: CodexQuota | undefined, now: number): number | undefined {
  const full = (q?.windows ?? []).filter((w) => w.utilization >= FULL && w.resetsAt > now)
  return full.length ? Math.min(...full.map((w) => w.resetsAt)) : undefined
}
