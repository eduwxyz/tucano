// "Tarefas | Épicos": the way into goals and epics, always there on the board, so the feature is easy to find.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { navigate } from '../../store'

export function BoardSeg({ mode }: { mode: 'tasks' | 'epics' }): ReactNode {
  return (
    <div className="bd-seg" role="group" aria-label={L('Ver', 'View')}>
      <button aria-pressed={mode === 'tasks'} onClick={() => navigate({ kind: 'board' })}>{L('Tarefas', 'Tasks')}</button>
      <button aria-pressed={mode === 'epics'} onClick={() => navigate({ kind: 'board', tab: 'epics' })}>{L('Épicos', 'Epics')}</button>
    </div>
  )
}
