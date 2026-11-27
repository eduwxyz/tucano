// Someone new the Tuca proposes, as Leve shows it: "O combinado com …" in plain rows (what they do,
// when, what they use, what they always ask first), then "Começar a trabalhar" or "Mudar algo". Above it,
// when the Tuca had a real case at hand, the rehearsal: what they would have sent, and that nothing was.
// No model, effort or connector levels: those stay in Completo.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { autonomyChosen } from '../../../../shared/onboarding'
import { proposalsOf, type Message } from '../../../../shared/types'
import { createFromDraft, messagesIn, navigate, openDm, sendMessage, undoProposal, useStore } from '../../store'
import { describeRoutine } from '../Routines'
import { AgentAvatar, Icon } from '../ui'
import { rulesOf } from './leve-data'

const errorText = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

export function LeveDraft({ message }: { message: Message }): ReactNode {
  const d = message.run!.agentDraft!
  const connectors = useStore((s) => s.connectors)
  const level = useStore((s) => autonomyChosen(undefined, s.settings.autonomy))
  const guard = useStore((s) => s.settings.outsideGuard ?? true)
  const created = useStore((s) => (d.agentId ? s.agents.find((a) => a.id === d.agentId) : undefined))
  const replaced = useStore((s) => messagesIn(s, message.conversationId).some((m) => m.at > message.at && !!m.run?.agentDraft))
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The first request, once made here: the button doesn't send it twice, then or after a restart.
  const [askedNow, setAsked] = useState(false)
  const askedBefore = useStore((s) => !!created && messagesIn(s, message.conversationId).some((m) => m.author.kind === 'person' && m.at > message.at && (m.text.startsWith(`Pede pro ${created.name}:`) || m.text.startsWith(`Ask ${created.name}:`))))
  const asked = askedNow || askedBefore

  const routines = proposalsOf(message.run).flatMap((p) => (p.kind === 'routine' && (p.needs?.some((n) => n.toLowerCase() === d.name.toLowerCase()) || (!!d.agentId && p.routine.agentId === d.agentId)) ? [p.routine] : []))
  const does = d.instructions.split('\n').find((l) => l.trim())?.trim() ?? ''
  const uses = [
    ...Object.entries(d.grants).flatMap(([id, level]) => {
      const name = connectors.find((c) => c.id === id)?.name
      return name ? [`${name} (${level === 'read_write' ? L('lê e escreve', 'reads and writes') : L('só lê', 'only reads')})`] : []
    }),
    ...(d.web ? [L('A internet', 'The web')] : [])
  ]
  const asks = rulesOf(level, guard).asks

  async function start(): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const { conversationId } = await createFromDraft(message.id)
      if (d.task) sendMessage(conversationId, d.task)
      navigate({ kind: 'conversation', id: conversationId })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const change = (): void => {
    const field = document.querySelector<HTMLTextAreaElement>('.lv-chat__compose textarea')
    field?.focus()
  }

  const settled = d.state === 'dismissed' || d.state === 'undone' || (replaced && d.state !== 'created')
  const who = created?.name ?? d.name
  return (
    <>
    {d.rehearsal && (
      // The rehearsal: what they would have delivered on the real case, done once by the Tuca, reading only.
      <div className={`lv-rehearsal ${settled ? 'is-settled' : ''}`}>
        <p className="lv-rehearsal__lead">{L(`${who} te mandaria isto:`, `${who} would send you this:`)}</p>
        <div className="lv-rehearsal__bubble">
          <p>{d.rehearsal}</p>
          <p className="lv-rehearsal__note">
            <Icon name="check" size={14} /> {L('Nada foi enviado. Foi só um ensaio.', 'Nothing was sent. It was only a rehearsal.')}
          </p>
        </div>
      </div>
    )}
    <div className={`lv-draft ${settled ? 'is-settled' : ''}`}>
      <div className="lv-draft__head">
        <AgentAvatar agent={created ?? { name: d.name, color: d.color }} size={40} still />
        <div className="grow">
          <strong>{L(`O combinado com ${created?.name ?? d.name}`, `The deal with ${created?.name ?? d.name}`)}</strong>
          {d.role && <span>{d.role}</span>}
        </div>
      </div>
      <dl className="lv-draft__rows">
        <div>
          <dt>{L('Faz', 'Does')}</dt>
          <dd className={open ? 'is-open' : ''} onClick={() => setOpen(!open)} title={open ? undefined : L('Ver tudo', 'Show all')}>
            {open ? d.instructions : does}
          </dd>
        </div>
        <div>
          <dt>{L('Quando', 'When')}</dt>
          <dd>{routines.length ? routines.map((r) => describeRoutine(r)).join('; ') : L('Quando você pedir', 'When you ask')}</dd>
        </div>
        <div>
          <dt>{L('Usa', 'Uses')}</dt>
          <dd>{uses.length ? uses.join(', ') : L('Só o que você mandar na conversa', 'Only what you send in the conversation')}</dd>
        </div>
        <div>
          <dt>{L('Sempre pede', 'Always asks')}</dt>
          <dd>{asks.join('. ')}.</dd>
        </div>
        {d.task && (
          <div>
            <dt>{L('Pra começar', 'To start')}</dt>
            <dd>“{d.task}”</dd>
          </div>
        )}
      </dl>
      {error && <p className="lv-draft__error">{error}</p>}
      <div className="lv-draft__foot">
        {d.state === 'created' ? (
          <>
            <span className="lv-draft__note lv-good">
              <Icon name="check" size={13} /> {L(`${created?.name ?? d.name} entrou no time.`, `${created?.name ?? d.name} joined the team.`)}
            </span>
            {created && (
              <>
                <button className="lv-btn" onClick={() => navigate({ kind: 'agent', id: created.id })}>
                  {L('Ver a ficha', 'See the card')}
                </button>
                {d.auto && d.task ? (
                  // Asked here, to the Tuca: he hands it on, and what comes back shows in this conversation under who did it.
                  <button className="lv-btn lv-btn--go" disabled={asked} onClick={() => {
                    setAsked(true)
                    sendMessage(message.conversationId, L(`Pede pro ${created.name}: ${d.task!}`, `Ask ${created.name}: ${d.task!}`))
                  }}>
                    {asked ? L('Pedido feito', 'Asked') : L('Fazer o primeiro pedido', 'Make the first request')}
                  </button>
                ) : (
                  <button className="lv-btn lv-btn--go" onClick={() => void openDm(created.id)}>
                    {L(`Pedir algo pra ${created.name}`, `Ask ${created.name} something`)}
                  </button>
                )}
                {d.auto && d.undo && Date.now() < d.undo.until && (
                  <button className="lv-link" onClick={() => void undoProposal(message.id, undefined, true).catch((e: unknown) => setError(errorText(e)))}>
                    {L('Desfazer', 'Undo')}
                  </button>
                )}
              </>
            )}
          </>
        ) : settled ? (
          <span className="lv-draft__note">{d.state === 'undone' ? L('Desfeito.', 'Undone.') : d.state === 'dismissed' ? L('Deixado de lado.', 'Set aside.') : L('Trocado por uma proposta mais nova.', 'Replaced by a newer proposal.')}</span>
        ) : (
          <>
            <span className="lv-draft__note">{level === 'free' ? L('O que é de alto risco passa por você antes.', 'What’s high risk goes through you first.') : L('Pagar, comprar, enviar e apagar passam por você antes.', 'Paying, buying, sending and deleting go through you first.')}</span>
            <button className="lv-btn" disabled={busy} onClick={change}>
              {L('Mudar algo', 'Change something')}
            </button>
            <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => void start()}>
              <Icon name="check" size={14} /> {busy ? L('Criando…', 'Creating…') : L('Começar a trabalhar', 'Start working')}
            </button>
          </>
        )}
      </div>
    </div>
    </>
  )
}
