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
  return list.length > 3 ? `${shown}, ${L(`+${list.length - 3} mais`, `+${list.length - 3} more`)}` : shown
}

export function refreshModelToasts(result: ModelRefreshResult): string[] {
  return [
    ...result.added.map((group) => `${label(group)} ${L('novos modelos', 'new models')}: ${names(group.names)}`),
    ...result.removed.map((group) => `${label(group)} ${L('modelos removidos', 'removed models')}: ${names(group.names)}`),
    ...result.errors.map((error) => `${L('Não consegui atualizar os modelos do', "Couldn’t refresh models from")} ${ENGINES[error.engine].label}: ${error.message}`)
  ]
}
