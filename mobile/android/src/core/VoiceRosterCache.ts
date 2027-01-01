import { parseFinish, type AvatarFinish } from './Plush'

/** Lightweight agent record matching `RosterAgent` from the server's `roster` RPC. */
export interface VoiceRosterEntry {
  id: string
  name: string
  handle: string
  role: string
  color: string
  customColor?: string
  avatarFinish?: AvatarFinish | null
  kind?: string
  sectorName?: string
  entry: boolean
  archived: boolean
  dmConversationId?: string
  lastActivityAt?: number
}

export type VoiceRosterFreshness = 'fresh' | 'stale' | 'expired'

export interface VoiceRosterCacheConfig {
  freshTtlMs: number
  staleTtlMs: number
  maxContextualStrings: number
}

export const DEFAULT_VOICE_ROSTER_CACHE_CONFIG: VoiceRosterCacheConfig = {
  freshTtlMs: 5 * 60_000,
  staleTtlMs: 24 * 60 * 60 * 1_000,
  maxContextualStrings: 100,
}

export interface VoiceRosterCacheState {
  version: number
  serverId: string
  accountKey: string
  updatedAtMs: number
  entries: VoiceRosterEntry[]
  defaultAgentId?: string | null
  pinnedAgentIds: string[]
  recentDmAt: Record<string, number>
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

function asBoolean(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined
}

function asObject(v: unknown): Record<string, unknown> | undefined {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

/** Lenient decoder for `VoiceRosterEntry` (ignores unknown future fields, fills safe defaults). */
export function decodeVoiceRosterEntry(raw: unknown): VoiceRosterEntry {
  const o = asObject(raw) ?? {}
  const customColor = asString(o.customColor)
  const avatarFinish = parseFinish(asString(o.avatarFinish))
  const kind = asString(o.kind)
  const sectorName = asString(o.sectorName)
  const dmConversationId = asString(o.dmConversationId)
  const lastActivityAt = asNumber(o.lastActivityAt)
  return {
    id: asString(o.id) ?? '',
    name: asString(o.name) ?? '',
    handle: asString(o.handle) ?? '',
    role: asString(o.role) ?? '',
    color: asString(o.color) ?? 'graphite',
    ...(customColor !== undefined ? { customColor } : {}),
    ...(avatarFinish !== null ? { avatarFinish } : {}),
    ...(kind !== undefined ? { kind } : {}),
    ...(sectorName !== undefined ? { sectorName } : {}),
    entry: asBoolean(o.entry) ?? false,
    archived: asBoolean(o.archived) ?? false,
    ...(dmConversationId !== undefined ? { dmConversationId } : {}),
    ...(lastActivityAt !== undefined ? { lastActivityAt } : {}),
  }
}

/** Lenient decoder for `VoiceRosterCacheState` (ignores unknown future fields, fills safe defaults). */
export function decodeVoiceRosterCacheState(raw: unknown): VoiceRosterCacheState {
  const o = asObject(raw) ?? {}
  const entries = Array.isArray(o.entries) ? o.entries.map(decodeVoiceRosterEntry) : []
  const pinnedAgentIds = Array.isArray(o.pinnedAgentIds)
    ? o.pinnedAgentIds.filter((x): x is string => typeof x === 'string')
    : []
  const recentRaw = asObject(o.recentDmAt) ?? {}
  const recentDmAt: Record<string, number> = {}
  for (const [k, v] of Object.entries(recentRaw)) {
    const n = asNumber(v)
    if (n !== undefined) recentDmAt[k] = n
  }
  const defaultAgentId = asString(o.defaultAgentId)
  return {
    version: asNumber(o.version) ?? 1,
    serverId: asString(o.serverId) ?? '',
    accountKey: asString(o.accountKey) ?? '',
    updatedAtMs: asNumber(o.updatedAtMs) ?? 0,
    entries,
    ...(defaultAgentId !== undefined ? { defaultAgentId } : {}),
    pinnedAgentIds,
    recentDmAt,
  }
}

/** Lowercase, accent-folded comparison key (locale-independent). */
export function foldRosterKey(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Pure, deterministic instant-start cache helpers for the mobile voice agent roster. */
export const VoiceRosterCache = {
  fold: foldRosterKey,

  /**
   * Merges a fresh remote roster payload into local state, preserving valid pins and max DM activity.
   * Idempotent when called repeatedly with the same remote payload and timestamps.
   */
  merge(params: {
    state: VoiceRosterCacheState
    remoteEntries: VoiceRosterEntry[]
    remoteDefaultAgentId?: string | null
    generatedAtMs: number
    nowMs: number
  }): VoiceRosterCacheState {
    const { state, remoteEntries, remoteDefaultAgentId, generatedAtMs, nowMs } = params

    // Deduplicate by id (excluding archived entries); prefer higher lastActivityAt, then later item.
    const deduped = new Map<string, VoiceRosterEntry>()
    for (const item of remoteEntries) {
      if (!item.id || item.archived) continue
      const existing = deduped.get(item.id)
      if (!existing) {
        deduped.set(item.id, item)
      } else {
        const itemAt = item.lastActivityAt ?? 0
        const existingAt = existing.lastActivityAt ?? 0
        if (itemAt >= existingAt) {
          deduped.set(item.id, item)
        }
      }
    }

    // Preserve pinned order for active agents that still exist, deduplicating pins.
    const seenPins = new Set<string>()
    const keptPins: string[] = []
    for (const id of state.pinnedAgentIds) {
      if (deduped.has(id) && !seenPins.has(id)) {
        seenPins.add(id)
        keptPins.push(id)
      }
    }
    const pinOrder = new Map<string, number>(keptPins.map((id, idx) => [id, idx]))

    // Merge recentDmAt for active agents only: max(local, remote.lastActivityAt).
    const mergedRecent: Record<string, number> = {}
    for (const [id, entry] of deduped.entries()) {
      const localAt = state.recentDmAt[id] ?? 0
      const remoteAt = entry.lastActivityAt ?? 0
      const best = Math.max(localAt, remoteAt)
      if (best > 0) {
        mergedRecent[id] = best
      }
    }

    const sorted = [...deduped.values()].sort((a, b) => {
      const aPin = pinOrder.get(a.id)
      const bPin = pinOrder.get(b.id)
      if (aPin !== undefined && bPin !== undefined) {
        if (aPin !== bPin) return aPin - bPin
      } else if (aPin !== undefined) {
        return -1
      } else if (bPin !== undefined) {
        return 1
      }

      const aAt = mergedRecent[a.id] ?? 0
      const bAt = mergedRecent[b.id] ?? 0
      if (aAt !== bAt) return bAt - aAt

      if (Boolean(a.entry) !== Boolean(b.entry)) return a.entry ? -1 : 1

      const aTuca = a.kind === 'tuca'
      const bTuca = b.kind === 'tuca'
      if (aTuca !== bTuca) return aTuca ? -1 : 1

      const aName = foldRosterKey(a.name)
      const bName = foldRosterKey(b.name)
      if (aName !== bName) return aName < bName ? -1 : 1

      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })

    const nextDefault =
      remoteDefaultAgentId && deduped.has(remoteDefaultAgentId)
        ? remoteDefaultAgentId
        : (sorted[0]?.id ?? null)

    return {
      version: 1,
      serverId: state.serverId,
      accountKey: state.accountKey,
      updatedAtMs: nowMs > 0 ? nowMs : generatedAtMs,
      entries: sorted,
      ...(nextDefault !== null ? { defaultAgentId: nextDefault } : {}),
      pinnedAgentIds: keptPins,
      recentDmAt: mergedRecent,
    }
  },

  freshness(
    state: VoiceRosterCacheState,
    nowMs: number,
    config: VoiceRosterCacheConfig = DEFAULT_VOICE_ROSTER_CACHE_CONFIG,
  ): VoiceRosterFreshness {
    if (state.updatedAtMs <= 0) return 'expired'
    const age = nowMs - state.updatedAtMs
    if (age >= config.staleTtlMs) return 'expired'
    if (age >= config.freshTtlMs) return 'stale'
    return 'fresh'
  },

  /** Returns a deterministic, case/accent-folded deduplicated list of speech recognition contextual strings. */
  contextualStrings(
    state: VoiceRosterCacheState,
    extraAliases: Record<string, string[]> = {},
    maxCount?: number,
  ): string[] {
    const cap = maxCount ?? DEFAULT_VOICE_ROSTER_CACHE_CONFIG.maxContextualStrings
    if (cap <= 0) return []

    const active = state.entries.filter((e) => !e.archived)
    const seen = new Set<string>()
    const out: string[] = []

    const push = (raw: string | undefined | null): void => {
      if (out.length >= cap || raw == null) return
      const trimmed = raw.trim()
      if (!trimmed) return
      const key = foldRosterKey(trimmed)
      if (!key || seen.has(key)) return
      seen.add(key)
      out.push(trimmed)
    }

    // 1. Full names
    for (const e of active) push(e.name)
    // 2. First names (>= 3 Unicode scalars)
    for (const e of active) {
      const first = e.name.trim().split(/\s+/)[0]
      if (first && [...first].length >= 3) push(first)
    }
    // 3. Handles without leading '@'
    for (const e of active) {
      let h = e.handle.trim()
      while (h.startsWith('@')) h = h.slice(1)
      push(h)
    }
    // 4. Extra aliases for active agents
    for (const e of active) {
      const aliases = extraAliases[e.id]
      if (aliases) {
        for (const alias of aliases) push(alias)
      }
    }
    // 5. Sector names
    for (const e of active) push(e.sectorName)
    // 6. Fixed brand/assistant names
    push('Tucano')
    push('Tuca')

    return out
  },

  encodeJSON(state: VoiceRosterCacheState): string {
    return globalThis.JSON.stringify(state)
  },

  decodeJSON(text: string): VoiceRosterCacheState {
    return decodeVoiceRosterCacheState(globalThis.JSON.parse(text))
  },
}
