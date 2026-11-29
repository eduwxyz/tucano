// A panel with typed text must not lose it to a stray click on the shade or to Esc: the first try asks once,
// inline in the foot, and only "Sair" gives the text up. A panel with nothing typed closes as before.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'

export function useLeaveAsk(dirty: boolean, busy: boolean, onClose: () => void): { asking: boolean; tryClose: () => void; stay: () => void } {
  const [asking, setAsking] = useState(false)
  const tryClose = (): void => {
    if (busy) return
    if (dirty) setAsking(true)
    else onClose()
  }
  const stay = (): void => setAsking(false)
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || busy) return
      // Esc on the question means "keep editing", the same as its primary button.
      if (asking) return stay()
      tryClose()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [asking, busy, dirty, onClose])
  return { asking, tryClose, stay }
}

// The question that replaces the foot's buttons while the text is unsaved.
export function LeaveAsk({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }): ReactNode {
  return (
    <>
      <span className="rv-foot-note" role="alert">{L('Sair sem salvar?', 'Leave without saving?')}</span>
      <button className="bd-btn quiet" onClick={onLeave}>{L('Sair', 'Leave')}</button>
      <button className="bd-btn ink" autoFocus onClick={onStay}>{L('Continuar editando', 'Keep editing')}</button>
    </>
  )
}
