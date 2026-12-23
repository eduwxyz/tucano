// What a members card changes, in words: the Tuca's card, its line in a group and Leve's receipt say
// it the same way.
import { L } from '../../shared/lang'
import type { MembersChange } from '../../shared/types'

// "Add: Nora · Remove: Max". `nameOf`: the agent's name now, when the person still sees it.
export function membersPhrase(c: MembersChange, nameOf: (id: string) => string | undefined): string {
  const names = (list: MembersChange['add']): string => list.map((a) => nameOf(a.id) ?? a.name).join(', ')
  return [c.add.length > 0 && L('ui.tuca.addNames', { names: names(c.add) }), c.remove.length > 0 && L('ui.tuca.removeNames', { names: names(c.remove) })].filter(Boolean).join(' · ')
}
