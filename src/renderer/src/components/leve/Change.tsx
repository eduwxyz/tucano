// A change to someone on the team, as Leve shows it ("Mudar o combinado com Lia"): only what changes, in
// plain words (what they start or stop using, the web, how they work), never the whole list of connectors
// or the model's name. Pode mudar / Agora não; applied, Desfazer while it can be undone.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { hasMonthlyLimit } from '../../../../shared/limits'
import { delegationRows } from '../DelegationSettings'
import type { AgentChanges, GrantLevel, Message, Proposal } from '../../../../shared/types'
import { amAdmin, applyProposal, dismissProposal, navigate, undoProposal, useStore } from '../../store'
import { AgentAvatar, Icon, monthlyLimitText } from '../ui'
import { serviceName } from './Services'

type AgentProposal = Extract<Proposal, { kind: 'agent' }>

// Instructions as a person reads them: without Markdown's bold marks (what an agent writes for itself uses them).
const plainWords = (t: string): string => t.replace(/\*\*([^*\n]+)\*\*/g, '$1')

const can = (g: GrantLevel): string => (g === 'read_write' ? L('ui.leve.change.readAndChange') : L('ui.leve.change.read'))

// What changes, one row each: [label, words].
export function changeRows(c: AgentChanges, was: AgentChanges, name: (id: string) => string): [string, string][] {
  const rows: [string, string][] = []
  if (c.name !== undefined && c.name !== was.name) rows.push([L('ui.leve.change.name'), c.name])
  if (c.handle !== undefined && c.handle !== was.handle) rows.push([L('ui.leve.change.calledWith'), `@${c.handle}`])
  if (c.role !== undefined && c.role !== was.role) rows.push([L('ui.leve.change.looksAfter'), c.role])
  if (c.limit !== undefined) rows.push([L('ui.tuca.monthsLimit'), `${monthlyLimitText(was.limit ?? 0)} → ${monthlyLimitText(c.limit)}`])
  if (c.delegationLimits !== undefined) {
    for (const [label, from, to] of delegationRows(was.delegationLimits, c.delegationLimits)) rows.push([label, `${from} → ${to}`])
  }
  if (c.grants !== undefined) {
    const before = was.grants ?? {}
    for (const [id, g] of Object.entries(c.grants)) {
      if (!before[id]) rows.push([L('ui.leve.change.startsUsing'), `${name(id)}, ${L('ui.leve.change.to')} ${can(g)}`])
      else if (before[id] !== g) rows.push([g === 'read_write' ? L('ui.leve.change.canNowChange') : L('ui.leve.change.nowOnlyReads'), name(id)])
    }
    for (const id of Object.keys(before)) if (!c.grants[id]) rows.push([L('ui.leve.change.stopsUsing'), name(id)])
  }
  if (c.web !== undefined && c.web !== (was.web !== false)) rows.push([L('ui.leve.change.web'), c.web ? L('ui.leve.change.startsSearching') : L('ui.leve.change.stopsSearching')])
  if (c.instructions !== undefined) rows.push([L('ui.leve.change.howItWorks'), L('ui.leve.change.changesSeeBelow')])
  if ((c.modelId !== undefined && c.modelId !== was.modelId) || (c.effort !== undefined && c.effort !== was.effort)) rows.push([L('ui.leve.change.intelligence'), L('ui.leve.change.changes')])
  return rows
}

export function LeveChange({ message, index, proposal: p }: { message: Message; index: number; proposal: AgentProposal }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === p.agentId))
  const connectors = useStore((s) => s.connectors)
  const admin = useStore(amAdmin)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  // The instructions proposed, changed here before going ahead (null: as proposed).
  const [words, setWords] = useState<string | null>(null)
  if (!agent) return null
  const name = (id: string): string => {
    const c = connectors.find((x) => x.id === id)
    return c ? serviceName(c) : L('ui.leve.change.removedService')
  }
  const was: AgentChanges = { ...agent, ...p.before }
  const rows = changeRows(p.changes, was, name)
  const access = p.changes.grants !== undefined || p.changes.limit !== undefined || p.changes.delegationLimits !== undefined
  const go = (): void => {
    setBusy(true)
    setError('')
    applyProposal(message.id, index, words !== null && words.trim() !== plainWords(p.changes.instructions ?? '').trim() ? words : undefined)
      .then(() => setWords(null))
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => setBusy(false))
  }
  const settled = p.state === 'dismissed' || p.state === 'undone'
  return (
    <div className={`lv-draft lv-change ${settled ? 'is-settled' : ''}`}>
      <div className="lv-draft__head">
        <AgentAvatar agent={agent} size={40} still />
        <div className="grow">
          <strong>{L('ui.leve.change.changeTheDealWithName', { name: agent.name })}</strong>
          {agent.role && <span>{agent.role}</span>}
        </div>
      </div>
      {rows.length > 0 && (
        <dl className="lv-draft__rows">
          {rows.map(([label, words], i) => (
            <div key={i}>
              <dt>{label}</dt>
              <dd>{words}</dd>
            </div>
          ))}
        </dl>
      )}
      {p.changes.instructions !== undefined &&
        (words !== null ? (
          <textarea className="lv-change__edit" rows={10} autoFocus value={words} aria-label={L('ui.leve.change.howItWorks')} onChange={(e) => setWords(e.target.value)} />
        ) : (
          <p className={`lv-change__how ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('ui.leve.change.showAll')}>
            {plainWords(p.changes.instructions)}
          </p>
        ))}
      {p.changes.delegationLimits && !p.state && !hasMonthlyLimit(p.changes.limit ?? agent.limit) && (
        <p className="lv-change__why">{L('ui.delegationLimits.noMonthlyLimit')}</p>
      )}
      {p.reason && <p className="lv-change__why">{p.reason}</p>}
      {(error || p.error) && <p className="lv-draft__error">{error || p.error}</p>}
      <div className="lv-draft__foot">
        {p.state === 'applied' ? (
          <>
            <span className="lv-draft__note lv-good">
              <Icon name="check" size={13} /> {L('ui.leve.change.dealChanged')}
            </span>
            <button className="lv-btn" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
              {L('ui.leve.change.seeTheCard')}
            </button>
            {admin && p.undo && Date.now() < p.undo.until && (
              <button className="lv-link" onClick={() => void undoProposal(message.id, index).catch((e: unknown) => setError(String(e)))}>
                {L('ui.leve.change.undo')}
              </button>
            )}
          </>
        ) : settled ? (
          <span className="lv-draft__note">{p.state === 'undone' ? L('ui.leve.change.undone') : L('ui.leve.change.setAside')}</span>
        ) : (
          <>
            <span className="lv-draft__note">
              {access && (
                <>
                  <Icon name="lock" size={12} /> {p.changes.delegationLimits || p.changes.limit !== undefined ? L('ui.tuca.thisGrantsAccessOrChanges') : L('ui.leve.change.givingAccessToAServiceIs')}
                </>
              )}
            </span>
            {/* How it works, changed in its place before going ahead (an admin's, as agents are). */}
            {admin && p.changes.instructions !== undefined && words === null && (
              <button className="lv-btn" disabled={busy} onClick={() => setWords(plainWords(p.changes.instructions ?? ''))}>
                {L('ui.leve.change.edit')}
              </button>
            )}
            <button className="lv-btn" disabled={busy} onClick={() => (words !== null ? setWords(null) : dismissProposal(message.id, index))}>
              {words !== null ? L('ui.leve.change.cancelEdit') : L('ui.leve.change.notNow')}
            </button>
            <button className="lv-btn lv-btn--go" disabled={busy || (words !== null && !words.trim())} onClick={go}>
              {busy ? L('ui.leve.change.changing') : L('ui.leve.change.goAhead')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
