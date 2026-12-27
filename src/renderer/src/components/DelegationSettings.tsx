// The same limits on the agent's page, in Leve and on the Tuca's review card.
import { useState, type ReactNode } from 'react'
import { DELEGATION_KEYS, DELEGATION_MAX, delegationLimits, delegationLimitsError, delegationOverrides, validDelegationLimits } from '../../../shared/delegation-limits'
import { L } from '../../../shared/lang'
import { hasMonthlyLimit } from '../../../shared/limits'
import type { Agent, DelegationLimits } from '../../../shared/types'
import { Icon } from './ui'

const labels = () => ({
  perReply: L('ui.delegationLimits.perReply'),
  open: L('ui.delegationLimits.open'),
  depth: L('ui.delegationLimits.depth')
})

export function delegationRows(before: DelegationLimits | undefined, after: DelegationLimits): [string, string, string][] {
  const from = delegationLimits(before)
  const to = delegationLimits(after)
  const label = labels()
  return DELEGATION_KEYS.filter((k) => from[k] !== to[k]).map((k) => [label[k], String(from[k]), String(to[k])])
}

export function DelegationSettings({ agent, onChange }: { agent: Agent; onChange: (limits: DelegationLimits) => void }): ReactNode {
  const [error, setError] = useState('')
  const limits = delegationLimits(agent.delegationLimits)
  const label = labels()
  const hint = {
    perReply: L('ui.delegationLimits.perReplyHint'),
    open: L('ui.delegationLimits.openHint'),
    depth: L('ui.delegationLimits.depthHint')
  }
  return (
    <details className="lrow-fold delegation-limits">
      <summary className="lrow">
        <span className="lrow__label">
          <span className="lrow__name">{L('ui.delegationLimits.title')}</span>
          <span className="lrow__sub">{L('ui.delegationLimits.summary', { perReply: limits.perReply, open: limits.open, depth: limits.depth })}</span>
        </span>
        <span className="lrow__value"><Icon name="chevron" size={13} /></span>
      </summary>
      <div className="lrow-fold__body">
        {DELEGATION_KEYS.map((k) => (
          <label key={k} className="lrow">
            <span className="lrow__label">
              <span className="lrow__name">{label[k]}</span>
              <span className="lrow__sub">{hint[k]} (1–{DELEGATION_MAX[k]})</span>
            </span>
            <input
              key={limits[k]}
              type="number"
              aria-label={label[k]}
              min={1}
              max={DELEGATION_MAX[k]}
              step={1}
              defaultValue={limits[k]}
              onChange={() => setError('')}
              onKeyDown={(e) => {
                if (e.key === 'Escape') e.currentTarget.value = String(limits[k])
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault()
                  e.currentTarget.blur()
                }
              }}
              onBlur={(e) => {
                const n = Number(e.currentTarget.value)
                if (n === limits[k]) return
                const next = { ...limits, [k]: n }
                if (validDelegationLimits(next)) onChange(delegationOverrides(next))
                else {
                  e.currentTarget.value = String(limits[k])
                  setError(delegationLimitsError())
                }
              }}
            />
          </label>
        ))}
        {error && <p className="field__error" role="alert">{error}</p>}
        {!hasMonthlyLimit(agent.limit) && <p className="hint">{L('ui.delegationLimits.noMonthlyLimit')}</p>}
        <button type="button" className="text-btn" disabled={!Object.keys(agent.delegationLimits ?? {}).length} onClick={() => (setError(''), onChange({}))}>
          {L('ui.delegationLimits.restore')}
        </button>
      </div>
    </details>
  )
}
