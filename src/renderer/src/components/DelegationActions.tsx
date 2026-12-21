// While a request is out, whoever asked for it (or an admin) can stop it: Cancelar pedido. How it ends otherwise
// is the doer's to say (its answer, or cant_do), so there is no "mark done" by hand.
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { Delegation } from '../../../shared/types'
import { cancelRequest, useStore } from '../store'
import { isSpectator } from '../spectator-mode'

export function DelegationActions({ delegation, board, label }: { delegation?: Delegation; board?: boolean; label?: string }): ReactNode {
  const allowed = useStore((s) => {
    const role = s.people.find((p) => p.id === s.you)?.role
    return delegation?.requestedBy === s.you || role === 'owner' || role === 'admin'
  })
  const [busy, setBusy] = useState(false)
  if (delegation?.state !== 'open' || !allowed || isSpectator()) return null

  const cancel = async (): Promise<void> => {
    setBusy(true)
    try {
      await cancelRequest(delegation.id)
    } finally {
      setBusy(false)
    }
  }
  const button = board ? 'bd-btn quiet sm' : 'link'
  return (
    <span className={board ? 'delegation-actions bd-close-actions' : 'delegation-actions'} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      {label && <span className="muted small bd-close-actions__label">{label}</span>}
      <button type="button" className={button} disabled={busy} onClick={() => void cancel()}>{L('ui.delegationActions.cancelRequest')}</button>
    </span>
  )
}
