// The core reads each logged-in harness's list before and after a recheck and says what changed.
// The renderer only turns these groups into toasts; it never guesses a diff from a cached list.
import type { ModelRefreshGroup, ModelRefreshResult } from '../shared/rpc'
import { ENGINE_IDS, type EngineId } from '../shared/types'

export interface ListedModels {
  models: string[]
  error?: string
}

export interface RefreshSources {
  statuses: Record<EngineId, { loggedIn?: boolean }>
  before: (engine: EngineId) => ListedModels | Promise<ListedModels>
  recheck: (engine: EngineId) => unknown | Promise<unknown>
  after: (engine: EngineId) => ListedModels | Promise<ListedModels>
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// A model id is "<prefix>/<name>". The name after the first slash is what a toast shows; an id
// without a slash has no prefix and keeps its whole name.
const groups = (engine: EngineId, ids: string[]): ModelRefreshGroup[] => {
  const byPrefix = new Map<string, string[]>()
  for (const id of ids) {
    const slash = id.indexOf('/')
    const prefix = slash > 0 ? id.slice(0, slash) : ''
    const name = slash > 0 ? id.slice(slash + 1) : id
    const names = byPrefix.get(prefix)
    if (names) names.push(name)
    else byPrefix.set(prefix, [name])
  }
  return [...byPrefix].map(([prefix, names]) => (prefix ? { engine, prefix, names } : { engine, names }))
}

const difference = (from: string[], to: string[]): string[] => {
  const kept = new Set(to)
  return from.filter((id) => !kept.has(id))
}

export async function refreshModelLists(src: RefreshSources): Promise<ModelRefreshResult> {
  // All rechecks run together, but the result follows ENGINE_IDS rather than which one finished first.
  const each = await Promise.all(
    ENGINE_IDS.filter((engine) => src.statuses[engine]?.loggedIn).map(async (engine): Promise<ModelRefreshResult> => {
      try {
        const before = await src.before(engine)
        await src.recheck(engine)
        const after = await src.after(engine)
        if (after.error) return { added: [], removed: [], errors: [{ engine, message: after.error }] }
        return {
          added: groups(engine, difference(after.models, before.models)),
          removed: groups(engine, difference(before.models, after.models)),
          errors: []
        }
      } catch (e) {
        return { added: [], removed: [], errors: [{ engine, message: message(e) }] }
      }
    })
  )
  return each.reduce<ModelRefreshResult>(
    (all, one) => ({
      added: [...all.added, ...one.added],
      removed: [...all.removed, ...one.removed],
      errors: [...all.errors, ...one.errors]
    }),
    { added: [], removed: [], errors: [] }
  )
}
