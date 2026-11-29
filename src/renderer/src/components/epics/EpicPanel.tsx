// Create or edit an epic, at the side: its name, the three short texts every agent that takes one of its
// tasks reads (why, done when, out of scope), who looks after it, and (for a goal measured by a number) what
// it bets to move. Marking it done and deleting it live here too.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { MAX_EPIC_TEXT, MAX_EPIC_TITLE, type Epic, type EpicInput, type Goal } from '../../../../shared/goals'
import { call } from '../../rpc'
import { toast, type Agent } from '../../store'
import { AgentAvatar } from '../ui'
import { act } from './epics'
import { LeaveAsk, useLeaveAsk } from './LeaveAsk'

export function EpicPanel({ epic, goal, team, onClose, onSaved, onRemoved }: { epic?: Epic; goal: Goal; team: Agent[]; onClose: () => void; onSaved: (e: Epic) => void; onRemoved: () => void }): ReactNode {
  const [title, setTitle] = useState(epic?.title ?? '')
  const [why, setWhy] = useState(epic?.why ?? '')
  const [doneWhen, setDoneWhen] = useState(epic?.doneWhen ?? '')
  const [outOfScope, setOutOfScope] = useState(epic?.outOfScope ?? '')
  const [agentId, setAgentId] = useState(epic?.agentId ?? '')
  const [bet, setBet] = useState(epic?.bet !== undefined ? String(epic.bet) : '')
  const [errors, setErrors] = useState<{ title?: string; bet?: string }>({})
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const number = goal.measure.how === 'number'
  const agent = team.find((a) => a.id === agentId)
  // Typed text counts as unsaved once any field differs from how the panel opened.
  const fields = JSON.stringify([title, why, doneWhen, outOfScope, agentId, bet])
  const [opened] = useState(fields)
  const { asking, tryClose, stay } = useLeaveAsk(fields !== opened, busy, onClose)

  const save = async (state?: 'open' | 'done'): Promise<void> => {
    const err: typeof errors = {}
    if (!title.trim()) err.title = L('Dê um nome ao épico.', 'Give the epic a name.')
    const b = bet.trim() ? Number(bet.replace(',', '.')) : undefined
    if (b !== undefined && !Number.isFinite(b)) err.bet = L('A aposta precisa ser um número.', 'The bet has to be a number.')
    setErrors(err)
    if (Object.keys(err).length) return
    const input: EpicInput = {
      ...(epic ? { id: epic.id } : {}),
      goalId: goal.id,
      title: title.trim(),
      why: why.trim(),
      doneWhen: doneWhen.trim(),
      outOfScope: outOfScope.trim(),
      agentId: agentId || null,
      bet: number && b !== undefined ? b : null,
      ...(state ? { state } : {})
    }
    setBusy(true)
    const r = await act(() => call('saveEpic', input), L('Não consegui salvar o épico.', "I couldn't save the epic."))
    setBusy(false)
    if (!r) return
    toast(!epic ? L('Épico criado. Agora escreva as tarefas dele.', 'Epic created. Now write its tasks.') : state === 'done' ? L('Épico concluído.', 'Epic done.') : state === 'open' ? L('Épico reaberto.', 'Epic reopened.') : L('Épico salvo.', 'Epic saved.'))
    onSaved(r.value)
  }
  const remove = async (): Promise<void> => {
    if (!epic) return
    setBusy(true)
    const r = await act(() => call('removeEpic', { id: epic.id }), L('Não consegui apagar o épico.', "I couldn't delete the epic."))
    setBusy(false)
    if (!r) return
    toast(L('Épico apagado. As tarefas dele continuam na lista.', 'Epic deleted. Its tasks stay on the list.'))
    onRemoved()
  }

  return (
    <>
      <div className="rv-shade" onClick={tryClose} />
      <aside className="bd-side" role="dialog" aria-label={epic ? L('Editar épico', 'Edit epic') : L('Novo épico', 'New epic')}>
        <div className="bd-side-body">
          <div className="bd-side-top">
            <div><b>{epic ? L('Editar épico', 'Edit epic') : L('Novo épico', 'New epic')}</b><small>{goal.title}</small></div>
            <span className="bd-grow" />
            <button className="bd-icon-btn" onClick={tryClose} aria-label={L('Fechar', 'Close')}>✕</button>
          </div>
          <div className="bd-form">
            <input className="title-in" value={title} maxLength={MAX_EPIC_TITLE} autoFocus placeholder={L('Nome do épico', 'Epic name')} aria-label={L('Nome do épico', 'Epic name')} aria-invalid={!!errors.title} onChange={(e) => setTitle(e.target.value)} />
            {errors.title && <div className="ep-err" role="alert">{errors.title}</div>}
            <label>
              {L('Por que ele existe?', 'Why does it exist?')}
              <textarea value={why} maxLength={MAX_EPIC_TEXT} placeholder={L('Quem pega uma tarefa daqui lê isto antes de começar.', 'Whoever takes a task from here reads this first.')} onChange={(e) => setWhy(e.target.value)} />
            </label>
            <label>
              {L('Pronto quando…', 'Done when…')}
              <textarea value={doneWhen} maxLength={MAX_EPIC_TEXT} placeholder={L('Como saber que o épico terminou.', 'How to tell the epic is finished.')} onChange={(e) => setDoneWhen(e.target.value)} />
            </label>
            <label>
              {L('Fora deste épico', 'Out of this epic')}
              <textarea value={outOfScope} maxLength={MAX_EPIC_TEXT} placeholder={L('O que não é daqui, para ninguém se perder.', "What isn't part of it, so nobody wanders off.")} onChange={(e) => setOutOfScope(e.target.value)} />
            </label>
            <label>
              {L('Quem cuida dele', 'Who looks after it')}
              <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                <option value="">{L('Ninguém em especial', 'Nobody in particular')}</option>
                {team.map((a) => <option key={a.id} value={a.id}>{a.name}{a.role ? ` · ${a.role}` : ''}</option>)}
              </select>
              {agent && <span className="ep-hint" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><AgentAvatar agent={agent} size={18} />{L(`${agent.name} responde por este épico.`, `${agent.name} answers for this epic.`)}</span>}
            </label>
            {number && (
              <label>
                {L(`Quanto este épico deve mover ${goal.measure.label || 'o número'}?`, `How much should this epic move ${goal.measure.label || 'the number'}?`)}
                <span className="ep-bet-row">
                  <input type="number" step="any" inputMode="decimal" value={bet} aria-invalid={!!errors.bet} onChange={(e) => setBet(e.target.value)} />
                  {goal.measure.unit && <span>{goal.measure.unit}</span>}
                </span>
                {errors.bet ? <span className="ep-err" role="alert">{errors.bet}</span> : <span className="ep-hint">{L('É uma aposta, não uma promessa. A tela mostra depois o que o número fez.', 'It is a bet, not a promise. The screen shows later what the number did.')}</span>}
              </label>
            )}
            {ask && epic && (
              <div className="ep-confirm" role="alert">
                {L('Apagar este épico? As tarefas dele continuam na lista, mas sem épico. Não dá para desfazer.', "Delete this epic? Its tasks stay on the list, with no epic. This can't be undone.")}
                <div className="acts">
                  <button className="bd-btn quiet sm" disabled={busy} onClick={() => setAsk(false)}>{L('Voltar', 'Back')}</button>
                  <button className="bd-btn ink sm" disabled={busy} onClick={() => void remove()}>{L('Apagar épico', 'Delete epic')}</button>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="bd-side-foot">
          {asking ? (
            <LeaveAsk onStay={stay} onLeave={onClose} />
          ) : (
            <>
              {epic && <button className="bd-btn quiet danger" disabled={busy} onClick={() => setAsk(true)}>{L('Apagar', 'Delete')}</button>}
              <span className="bd-grow" />
              {epic && <button className="bd-btn soft" disabled={busy} onClick={() => void save(epic.state === 'done' ? 'open' : 'done')}>{epic.state === 'done' ? L('Reabrir', 'Reopen') : L('Marcar como concluído', 'Mark as done')}</button>}
              <button className="bd-btn ink" disabled={busy} onClick={() => void save()}>{epic ? L('Salvar', 'Save') : L('Criar épico', 'Create epic')}</button>
            </>
          )}
        </div>
      </aside>
    </>
  )
}
