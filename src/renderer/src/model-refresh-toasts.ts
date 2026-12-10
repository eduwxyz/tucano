// Toast copy for Refresh Models. The core says which harness and provider each change came from;
// this only writes the lines a person reads, in the order the core listed them.
import { L } from '../../shared/lang'
import type { ModelRefreshGroup, ModelRefreshResult } from '../../shared/rpc'
import { ENGINES } from '../../shared/types'

const label = (group: ModelRefreshGroup): string => {
  const harness = ENGINES[group.engine].label
  if (!group.prefix) return harness
  return `${harness} · ${group.prefix.charAt(0).toUpperCase()}${group.prefix.slice(1)}`
}

const names = (list: string[]): string => {
  const shown = list.slice(0, 3).join(', ')
  return list.length > 3 ? `${shown}, ${L('ui.modelRefreshToasts.listcountMore', { listCount: list.length - 3 })}` : shown
}

export function refreshModelToasts(result: ModelRefreshResult): string[] {
  return [
    ...result.added.map((group) => `${label(group)} ${L('ui.modelRefreshToasts.newModels')}: ${names(group.names)}`),
    ...result.removed.map((group) => `${label(group)} ${L('ui.modelRefreshToasts.removedModels')}: ${names(group.names)}`),
    ...result.errors.map((error) => `${L('ui.modelRefreshToasts.couldntRefreshModelsFrom')} ${ENGINES[error.engine].label}: ${error.message}`)
  ]
}
