import type { Skill } from '../../shared/types'
import { RpcRejection } from './rpc'

type Selection = {
  skills: readonly Pick<Skill, 'id' | 'state'>[]
  selectedSkills: ReadonlySet<string>
}

// Confirmation fixes the upper bound. A skill that leaves the selection is out
// for good, even if another admin reactivates it before its turn.
export async function archiveSelectedSkills(
  ids: ReadonlySet<string>,
  current: () => Selection,
  archive: (id: string) => Promise<void>
): Promise<{ archived: number; failed: Set<string>; unconfirmed: number; skipped: number }> {
  const dispatched = new Set<string>()
  const refused = new Set<string>()
  for (const id of ids) {
    const { skills, selectedSkills } = current()
    if (!selectedSkills.has(id) || !skills.some((k) => k.id === id && k.state === 'active')) continue
    dispatched.add(id)
    try {
      await archive(id)
    } catch (e) {
      if (e instanceof RpcRejection) refused.add(id)
    }
  }

  // The core emits the saved skill before replying. A void reply can also be
  // a no-op, and the reply can be lost even when the write was delivered.
  // Reconcile once at the end so later events also affect counts and retries.
  const { skills, selectedSkills } = current()
  let archived = 0
  let unconfirmed = 0
  const failed = new Set<string>()
  for (const skill of skills) {
    if (!dispatched.has(skill.id)) continue
    if (skill.state === 'archived') archived++
    else if (skill.state === 'active' && selectedSkills.has(skill.id)) {
      if (refused.has(skill.id)) failed.add(skill.id)
      else unconfirmed++
    }
  }
  return { archived, failed, unconfirmed, skipped: ids.size - archived - failed.size - unconfirmed }
}
