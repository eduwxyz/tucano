// A change to someone on the team, as Leve shows it ("Mudar o combinado com Lia"): only what changes, in
// plain words (what they start or stop using, the web, how they work), never the whole list of connectors
// or the model's name. Pode mudar / Agora não; applied, Desfazer while it can be undone.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { AgentChanges, GrantLevel, Message, Proposal } from '../../../../shared/types'
import { amAdmin, applyProposal, dismissProposal, navigate, undoProposal, useStore } from '../../store'
import { AgentAvatar, Icon } from '../ui'
import { serviceName } from './Services'

type AgentProposal = Extract<Proposal, { kind: 'agent' }>

const can = (g: GrantLevel): string => (g === 'read_write' ? L('ler e mudar', 'read and change') : L('ler', 'read'))

// What changes, one row each: [label, words].
export function changeRows(c: AgentChanges, was: AgentChanges, name: (id: string) => string): [string, string][] {
  const rows: [string, string][] = []
  if (c.name !== undefined && c.name !== was.name) rows.push([L('Nome', 'Name'), c.name])
  if (c.handle !== undefined && c.handle !== was.handle) rows.push([L('Chamado com', 'Called with'), `@${c.handle}`])
  if (c.role !== undefined && c.role !== was.role) rows.push([L('Cuida de', 'Looks after'), c.role])
  if (c.grants !== undefined) {
    const before = was.grants ?? {}
    for (const [id, g] of Object.entries(c.grants)) {
      if (!before[id]) rows.push([L('Passa a usar', 'Starts using'), `${name(id)}, ${L('pra', 'to')} ${can(g)}`])
      else if (before[id] !== g) rows.push([g === 'read_write' ? L('Passa a poder mudar', 'Can now change') : L('Passa a só ler', 'Now only reads'), name(id)])
    }
    for (const id of Object.keys(before)) if (!c.grants[id]) rows.push([L('Deixa de usar', 'Stops using'), name(id)])
  }
  if (c.web !== undefined && c.web !== (was.web !== false)) rows.push([L('Internet', 'The web'), c.web ? L('passa a pesquisar', 'starts searching') : L('deixa de pesquisar', 'stops searching')])
  if (c.instructions !== undefined) rows.push([L('Jeito de trabalhar', 'How it works'), L('muda (veja abaixo)', 'changes (see below)')])
  if ((c.modelId !== undefined && c.modelId !== was.modelId) || (c.effort !== undefined && c.effort !== was.effort)) rows.push([L('Inteligência', 'Intelligence'), L('muda', 'changes')])
  return rows
}

export function LeveChange({ message, index, proposal: p }: { message: Message; index: number; proposal: AgentProposal }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === p.agentId))
  const connectors = useStore((s) => s.connectors)
  const admin = useStore(amAdmin)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  if (!agent) return null
  const name = (id: string): string => {
    const c = connectors.find((x) => x.id === id)
    return c ? serviceName(c) : L('um serviço removido', 'a removed service')
  }
  const was: AgentChanges = { ...agent, ...p.before }
  const rows = changeRows(p.changes, was, name)
  const access = p.changes.grants !== undefined || p.changes.limit !== undefined
  const go = (): void => {
    setBusy(true)
    setError('')
    applyProposal(message.id, index)
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => setBusy(false))
  }
  const settled = p.state === 'dismissed' || p.state === 'undone'
  return (
    <div className={`lv-draft lv-change ${settled ? 'is-settled' : ''}`}>
      <div className="lv-draft__head">
        <AgentAvatar agent={agent} size={40} still />
        <div className="grow">
          <strong>{L(`Mudar o combinado com ${agent.name}`, `Change the deal with ${agent.name}`)}</strong>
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
      {p.changes.instructions !== undefined && (
        <p className={`lv-change__how ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('Ver tudo', 'Show all')}>
          {p.changes.instructions}
        </p>
      )}
      {p.reason && <p className="lv-change__why">{p.reason}</p>}
      {(error || p.error) && <p className="lv-draft__error">{error || p.error}</p>}
      <div className="lv-draft__foot">
        {p.state === 'applied' ? (
          <>
            <span className="lv-draft__note lv-good">
              <Icon name="check" size={13} /> {L('Combinado mudou.', 'The deal changed.')}
            </span>
            <button className="lv-btn" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
              {L('Ver a ficha', 'See the card')}
            </button>
            {admin && p.undo && Date.now() < p.undo.until && (
              <button className="lv-link" onClick={() => void undoProposal(message.id, index).catch((e: unknown) => setError(String(e)))}>
                {L('Desfazer', 'Undo')}
              </button>
            )}
          </>
        ) : settled ? (
          <span className="lv-draft__note">{p.state === 'undone' ? L('Desfeito.', 'Undone.') : L('Deixado de lado.', 'Set aside.')}</span>
        ) : (
          <>
            <span className="lv-draft__note">
              {access && (
                <>
                  <Icon name="lock" size={12} /> {L('Dar acesso a um serviço é sempre com você.', 'Giving access to a service is always up to you.')}
                </>
              )}
            </span>
            <button className="lv-btn" disabled={busy} onClick={() => dismissProposal(message.id, index)}>
              {L('Agora não', 'Not now')}
            </button>
            <button className="lv-btn lv-btn--go" disabled={busy} onClick={go}>
              {busy ? L('Mudando…', 'Changing…') : L('Pode mudar', 'Go ahead')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
