import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { Delegation } from '../../../shared/types'
import { closeDelegation, useStore } from '../store'

export function DelegationActions({ delegation, board, label }: { delegation?: Delegation; board?: boolean; label?: string }): ReactNode {
  const allowed = useStore((s) => {
    const role = s.people.find((p) => p.id === s.you)?.role
    return delegation?.requestedBy === s.you || role === 'owner' || role === 'admin'
  })
  const [busy, setBusy] = useState(false)
  if (delegation?.state !== 'open' || !allowed) return null

  const submit = async (state: 'done' | 'cancelled'): Promise<void> => {
    setBusy(true)
    try {
      await closeDelegation(delegation.id, state)
    } finally {
      setBusy(false)
    }
  }
  const button = board ? 'bd-btn quiet sm' : 'link'
  return (
    <span className={board ? 'delegation-actions bd-close-actions' : 'delegation-actions'} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      {label && <span className="muted small bd-close-actions__label">{label}</span>}
      <button type="button" className={button} disabled={busy} onClick={() => void submit('done')}>{L('ui.delegationActions.markDone')}</button>
      <button type="button" className={button} disabled={busy} onClick={() => void submit('cancelled')}>{L('ui.delegationActions.cancelRequest')}</button>
    </span>
  )
}
