// One approval on its own, as Leve shows it: who stopped and before what, the agent's browser when
// the step is a click there (the page as it is, the person can take over), what will be done in
// plain lines, and one bar with the buttons. A step that can't be undone says so, and has no
// "always allow": paying, buying, sending and deleting are always the person's.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { browserAction, browserOf, decideApproval, navigate, useStore } from '../../store'
import { toolWords } from '../Conversation'
import { BrowserCard } from '../Panel'
import { approvalWhat } from '../Pages'
import { Icon } from '../ui'
import { Face } from './Home'
import { Back } from './Leve'

// What the call carries, as a few readable lines: the short text values, not ids or JSON.
export function argLines(args: Record<string, unknown>, max = 5): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = []
  for (const [k, v] of Object.entries(args)) {
    if (out.length >= max) break
    if (typeof v !== 'string' && typeof v !== 'number') continue
    const value = String(v).trim()
    if (!value || /^[0-9a-f-]{20,}$/i.test(value)) continue
    out.push({ key: toolWords(k), value: value.length > 160 ? `${value.slice(0, 159)}…` : value })
  }
  return out
}

export function Decide({ id }: { id: string }): ReactNode {
  const approval = useStore((s) => s.approvals.find((a) => a.id === id) ?? s.inbox.approvals.find((a) => a.id === id))
  const name = useStore((s) => s.agents.find((a) => a.id === approval?.agentId)?.name ?? L('O agente', 'The agent'))
  const browser = useStore((s) => (approval ? browserOf(s, approval.agentId) : undefined))
  const [busy, setBusy] = useState(false)
  if (!approval || approval.state !== 'pending')
    return (
      <div className="lv-page lv-narrow">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <p className="lv-calm">{approval ? L('Isso já foi decidido.', 'This was already decided.') : L('Esse pedido não está mais aqui.', 'This request is no longer here.')}</p>
      </div>
    )
  const inBrowser = approval.connectorId === 'navegador' && !!browser?.url
  const lines = argLines(approval.args)
  const decide = (d: 'approved' | 'refused'): void => {
    setBusy(true)
    void decideApproval(approval.id, d).then((ok) => {
      setBusy(false)
      if (ok) navigate({ kind: 'home' })
    })
  }
  return (
    <div className="lv-page lv-mid lv-decide">
      <div className="lv-decide__top">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <button className="lv-link" onClick={() => navigate({ kind: 'home' })}>
          {L('Decidir depois', 'Decide later')}
        </button>
      </div>
      <header className="lv-who">
        <Face agentId={approval.agentId} size={48} />
        <div className="grow">
          <h1 className="lv-title lv-title--sheet">{L(`${name} parou antes de continuar.`, `${name} stopped before going on.`)}</h1>
          <p className="lv-lead">{approval.highRisk ? L('Esse passo não tem volta, então ele é seu.', 'This step can’t be undone, so it’s yours.') : L('Precisa do seu ok pra seguir.', 'It needs your ok to go on.')}</p>
        </div>
      </header>
      {inBrowser && (
        <section className="lv-decide__browser" aria-label={L('O navegador do agente, parado nesse passo', 'The agent’s browser, stopped at this step')}>
          <BrowserCard agentId={approval.agentId} big />
        </section>
      )}
      <section className="lv-card lv-decide__what">
        <strong className="lv-decide__title">{approvalWhat(approval)}</strong>
        {approval.why && <p className="lv-need__text">{approval.why}</p>}
        {lines.length > 0 && (
          <dl className="lv-decide__lines">
            {lines.map((l) => (
              <div key={l.key}>
                <dt>{l.key}</dt>
                <dd>{l.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      {approval.highRisk && (
        <p className="lv-lock lv-decide__lock">
          <Icon name="lock" size={12} /> {L('Pagar, comprar, enviar e apagar é sempre com você. Depois do ok, desfazer só por fora do Tucano.', 'Paying, buying, sending and deleting are always up to you. After the ok, undoing it happens outside Tucano.')}
        </p>
      )}
      <div className="lv-bar-actions">
        <span className="grow lv-muted">{approval.connectorName}</span>
        {inBrowser && (
          <button className="lv-btn lv-btn--quiet" onClick={() => browserAction(approval.agentId, 'show')}>
            {L('Eu mesmo faço', 'I’ll do it myself')}
          </button>
        )}
        <button className="lv-btn" disabled={busy} onClick={() => decide('refused')}>
          {L('Não', 'No')}
        </button>
        <button className="lv-btn lv-btn--go lv-btn--big" disabled={busy} onClick={() => decide('approved')}>
          {L('Pode fazer', 'Go ahead')}
        </button>
      </div>
      <button className="lv-link lv-decide__conv" onClick={() => navigate({ kind: 'conversation', id: approval.conversationId, message: approval.messageId })}>
        {L('Ver na conversa', 'See it in the conversation')}
      </button>
    </div>
  )
}
