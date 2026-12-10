// What a person let the Tuca do himself (src/core/tuca-leave.ts), as a screen says it: what each leave
// lets him use, where it holds, and nothing else of it.
import { L } from '../../shared/lang'
import type { State, TucaLeave } from './store'
import { tucaTitle } from './tuca-conversations'

export interface LeaveRow {
  id: string
  kind: string // the kind of thing, in the person's own words for it
  uses: string // "a web, Linear (leitura)"
  where: string // one conversation, or always
}

export const leaveUses = (l: TucaLeave, connectors: { id: string; name: string }[]): string =>
  [...(l.web ? [L('ui.tucaLeaves.web')] : []), ...Object.entries(l.grants ?? {}).map(([id, g]) => `${connectors.find((c) => c.id === id)?.name ?? L('ui.tucaLeaves.removedService')} (${g === 'read_write' ? L('ui.tucaLeaves.readAndWrite') : L('ui.tucaLeaves.read')})`)].join(', ') ||
  L('ui.tucaLeaves.nothingBeyondWriting')

export function leaveRows(s: Pick<State, 'leaves' | 'connectors' | 'conversations' | 'messages'>): LeaveRow[] {
  // What he did with what he has anyway (free) is no leave of mine: nothing to take back.
  return s.leaves.filter((l) => !l.free).map((l) => {
    const there = l.conversationId ? s.conversations.find((c) => c.id === l.conversationId) : undefined
    const where = !l.conversationId ? L('ui.tucaLeaves.alwaysWithoutAsking') : there ? L('ui.tucaLeaves.onlyInTucatitle', { tucaTitle: tucaTitle(s, there) }) : L('ui.tucaLeaves.inOneConversationOnly')
    return { id: l.id, kind: l.kind, uses: leaveUses(l, s.connectors), where }
  })
}
