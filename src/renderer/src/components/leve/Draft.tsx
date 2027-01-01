// Someone new the Tuca proposes, as Leve shows it: "O combinado com …" in plain rows (what they do,
// when, what they use, what they always ask first), then "Começar a trabalhar" or "Mudar algo". Above it,
// when the Tuca had a real case at hand, the rehearsal: what they would have sent, and that nothing was.
// No model, effort or connector levels: those stay in Completo.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { autonomyChosen } from '../../../../shared/onboarding'
import { proposalsOf, type Message } from '../../../../shared/types'
import { FELT_LOOK } from '../../../../shared/felt'
import { createFromDraft, messagesIn, navigate, openDm, sendMessage, undoProposal, useStore } from '../../store'
import { describeRoutine } from '../Routines'
import { AgentAvatar, Icon } from '../ui'
import { guardOf } from '../../../../shared/actions'
import { rulesOf } from './leve-data'

const errorText = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

export function LeveDraft({ message }: { message: Message }): ReactNode {
  const d = message.run!.agentDraft!
  const connectors = useStore((s) => s.connectors)
  const level = useStore((s) => autonomyChosen(undefined, s.settings.autonomy))
  const guard = useStore((s) => guardOf(undefined, s.settings))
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
      return name ? [`${name} (${level === 'read_write' ? L('ui.leve.draft.readsAndWrites') : L('ui.leve.draft.onlyReads')})`] : []
    }),
    ...(d.web ? [L('ui.leve.draft.web')] : [])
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
        <p className="lv-rehearsal__lead">{L('ui.leve.draft.whoWouldSendYouThis', { who })}</p>
        <div className="lv-rehearsal__bubble">
          <p>{d.rehearsal}</p>
          <p className="lv-rehearsal__note">
            <Icon name="check" size={14} /> {L('ui.leve.draft.nothingWasSentItWasOnlyA')}
          </p>
        </div>
      </div>
    )}
    <div className={`lv-draft ${settled ? 'is-settled' : ''}`}>
      <div className="lv-draft__head">
        <AgentAvatar agent={created ?? { name: d.name, color: d.color, ...FELT_LOOK }} size={40} still />
        <div className="grow">
          <strong>{L('ui.leve.draft.dealWithName', { name: created?.name ?? d.name })}</strong>
          {d.role && <span>{d.role}</span>}
        </div>
      </div>
      <dl className="lv-draft__rows">
        <div>
          <dt>{L('ui.leve.draft.does')}</dt>
          <dd className={open ? 'is-open' : ''} onClick={() => setOpen(!open)} title={open ? undefined : L('ui.leve.draft.showAll')}>
            {open ? d.instructions : does}
          </dd>
        </div>
        <div>
          <dt>{L('ui.leve.draft.when')}</dt>
          <dd>{routines.length ? routines.map((r) => describeRoutine(r)).join('; ') : L('ui.leve.draft.whenYouAsk')}</dd>
        </div>
        <div>
          <dt>{L('ui.leve.draft.uses')}</dt>
          <dd>{uses.length ? uses.join(', ') : L('ui.leve.draft.onlyWhatYouSendInTheConversation')}</dd>
        </div>
        <div>
          <dt>{L('ui.leve.draft.alwaysAsks')}</dt>
          <dd>{asks.join('. ')}.</dd>
        </div>
        {d.task && (
          <div>
            <dt>{L('ui.leve.draft.toStart')}</dt>
            <dd>“{d.task}”</dd>
          </div>
        )}
      </dl>
      {error && <p className="lv-draft__error">{error}</p>}
      <div className="lv-draft__foot">
        {d.state === 'created' ? (
          <>
            <span className="lv-draft__note lv-good">
              <Icon name="check" size={13} /> {L('ui.leve.draft.nameJoinedTheTeam', { name: created?.name ?? d.name })}
            </span>
            {created && (
              <>
                <button className="lv-btn" onClick={() => navigate({ kind: 'agent', id: created.id })}>
                  {L('ui.leve.draft.seeTheCard')}
                </button>
                {d.auto && d.task ? (
                  // Asked here, to the Tuca: he hands it on, and what comes back shows in this conversation under who did it.
                  <button className="lv-btn lv-btn--go" disabled={asked} onClick={() => {
                    setAsked(true)
                    sendMessage(message.conversationId, L('ui.leve.draft.askNameTask', { name: created.name, task: d.task! }))
                  }}>
                    {asked ? L('ui.leve.draft.asked') : L('ui.leve.draft.makeTheFirstRequest')}
                  </button>
                ) : (
                  <button className="lv-btn lv-btn--go" onClick={() => void openDm(created.id)}>
                    {L('ui.leve.draft.askNameSomething', { name: created.name })}
                  </button>
                )}
                {d.auto && d.undo && Date.now() < d.undo.until && (
                  <button className="lv-link" onClick={() => void undoProposal(message.id, undefined, true).catch((e: unknown) => setError(errorText(e)))}>
                    {L('ui.leve.draft.undo')}
                  </button>
                )}
              </>
            )}
          </>
        ) : settled ? (
          <span className="lv-draft__note">{d.state === 'undone' ? L('ui.leve.draft.undone') : d.state === 'dismissed' ? L('ui.leve.draft.setAside') : L('ui.leve.draft.replacedByANewerProposal')}</span>
        ) : (
          <>
            <span className="lv-draft__note">{level === 'free' ? L('ui.leve.draft.whatsHighRiskGoesThrough') : L('ui.leve.draft.payingBuyingSendingAndDeleting')}</span>
            <button className="lv-btn" disabled={busy} onClick={change}>
              {L('ui.leve.draft.changeSomething')}
            </button>
            <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => void start()}>
              <Icon name="check" size={14} /> {busy ? L('ui.leve.draft.creating') : L('ui.leve.draft.startWorking')}
            </button>
          </>
        )}
      </div>
    </div>
    </>
  )
}
