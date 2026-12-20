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

// When the plan lets the login work again: the latest reset among its full windows. With both the
// five-hour and weekly windows full, the login stays out until the weekly window resets too.
// undefined: no full window that resets later, so nothing says it's out, or until when.
export function freesUpAt(q: CodexQuota | undefined, now: number): number | undefined {
  const full = (q?.windows ?? []).filter((w) => w.utilization >= FULL && w.resetsAt > now)
  return full.length ? Math.max(...full.map((w) => w.resetsAt)) : undefined
}
