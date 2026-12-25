// The first two count what each agent asks. The last follows the agent that started the work.
import { L } from './lang'
import type { DelegationLimits } from './types'

export const DELEGATION_DEFAULTS = { perReply: 5, open: 12, depth: 5 } as const
export const DELEGATION_MAX = { perReply: 20, open: 50, depth: 8 } as const
export const DELEGATION_KEYS = ['perReply', 'open', 'depth'] as const

export function validDelegationLimits(raw: unknown): raw is DelegationLimits {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  return Object.entries(raw).every(([key, n]) =>
    Object.hasOwn(DELEGATION_MAX, key) && typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= DELEGATION_MAX[key as keyof DelegationLimits])
}

export const delegationLimitsError = (): string => L('shared.delegationLimits.invalid', { perReply: DELEGATION_MAX.perReply, open: DELEGATION_MAX.open, depth: DELEGATION_MAX.depth })

export function delegationLimits(overrides?: DelegationLimits): Required<DelegationLimits> {
  return validDelegationLimits(overrides) ? { ...DELEGATION_DEFAULTS, ...overrides } : { ...DELEGATION_DEFAULTS }
}

// Only non-default fields travel with the agent. {} explicitly restores defaults on a save or undo.
export function delegationOverrides(limits: DelegationLimits): DelegationLimits {
  const out: DelegationLimits = {}
  for (const k of DELEGATION_KEYS) if (limits[k] !== undefined && limits[k] !== DELEGATION_DEFAULTS[k]) out[k] = limits[k]
  return out
}
