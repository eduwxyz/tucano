// The small menu on a goal's card: edit it, put it away, or delete it (after being asked once more).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Goal } from '../../../../shared/goals'
import { call } from '../../rpc'
import { toast } from '../../store'
import { act } from './epics'

export function GoalMenu({ goal, epicCount, onEdit }: { goal: Goal; epicCount: number; onEdit: () => void }): ReactNode {
  const [open, setOpen] = useState(false)
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent): void => {
      if (!root.current?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', key)
    }
  }, [open])

  const close = (): void => {
    setOpen(false)
    setAsk(false)
  }
  const archive = async (): Promise<void> => {
    setBusy(true)
    const r = await act(() => call('saveGoal', { id: goal.id, title: goal.title, measure: goal.measure, guard: goal.guard ?? null, state: 'archived' }), L('Não consegui arquivar.', "I couldn't put it away."))
    setBusy(false)
    if (r) toast(L('Objetivo guardado. Ele sai da tela, e nada se perde.', 'Goal put away. It leaves the screen, and nothing is lost.'))
    close()
  }
  const remove = async (): Promise<void> => {
    setBusy(true)
    const r = await act(() => call('removeGoal', { id: goal.id }), L('Não consegui apagar.', "I couldn't delete it."))
    setBusy(false)
    if (r) toast(L('Objetivo apagado.', 'Goal deleted.'))
    close()
  }

  return (
    <div className="ep-menu-wrap" ref={root}>
      <button className="ep-menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={L('Opções do objetivo', 'Goal options')} onClick={() => (open ? close() : setOpen(true))}>⋯</button>
      {open && (
        <div className="ep-menu" role="menu">
          {ask ? (
            <>
              <div className="ask">{epicCount ? L(`Apagar este objetivo? Os ${epicCount} épicos dele somem também. As tarefas continuam na lista. Não dá para desfazer.`, `Delete this goal? Its ${epicCount} epics go too. The tasks stay on the list. This can't be undone.`) : L('Apagar este objetivo? Não dá para desfazer.', "Delete this goal? This can't be undone.")}</div>
              <div className="acts">
                <button className="bd-btn quiet sm" disabled={busy} onClick={() => setAsk(false)}>{L('Voltar', 'Back')}</button>
                <button className="bd-btn ink sm" disabled={busy} onClick={() => void remove()}>{L('Apagar', 'Delete')}</button>
              </div>
            </>
          ) : (
            <>
              <button role="menuitem" onClick={() => (close(), onEdit())}>{L('Editar objetivo', 'Edit goal')}</button>
              <button role="menuitem" disabled={busy} onClick={() => void archive()}>{L('Guardar (tirar da tela)', 'Put away (off the screen)')}</button>
              <button role="menuitem" className="danger" onClick={() => setAsk(true)}>{L('Apagar…', 'Delete…')}</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
