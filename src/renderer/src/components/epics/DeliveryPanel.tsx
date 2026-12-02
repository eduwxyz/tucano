// A delivery that waits for the person's ok, at the side: who handed it in, what they said, the files
// themselves (shown, not just named), what the reviewing agent thought, what opens up if it is approved, and
// the two ways out: "Aprovar", or "Pedir ajuste" with a few words about what to change.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { MAX_REVIEW_ROUNDS, type Epic } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import { call } from '../../rpc'
import { artifactUrl, toast, useStore, type Agent } from '../../store'
import { Face } from '../BoardTasks'
import { ReplyText } from '../Conversation'
import { bytes, FileViewer } from '../FileViewer'
import { act } from './epics'
import { LeaveAsk, useLeaveAsk } from './LeaveAsk'

function Files({ ids, who }: { ids: string[]; who: string }): ReactNode {
  const artifacts = useStore((s) => s.artifacts)
  const [at, setAt] = useState(0)
  if (!ids.length) return null
  const list = ids.flatMap((id) => artifacts.find((a) => a.id === id) ?? [])
  const a = list[Math.min(at, list.length - 1)]
  return (
    <div className="rv-view">
      <div className="rv-view-top">
        {list.length > 1 ? (
          <div className="bd-seg" role="group" aria-label={L('Arquivos da entrega', 'Files of the delivery')}>
            {list.map((x, i) => <button key={x.id} aria-pressed={i === at} onClick={() => setAt(i)}>{x.title || x.name}</button>)}
          </div>
        ) : a ? <b style={{ fontSize: 13 }}>{a.title || a.name}</b> : null}
        {a && <small>{bytes(a.size)}</small>}
      </div>
      {a ? (
        <div className="rv-body">
          <FileViewer key={a.id} url={artifactUrl(a)} kind={a.kind} name={a.name} title={a.title} size={a.size} loadText={() => call('artifactText', { id: a.id })} />
        </div>
      ) : (
        <div className="rv-gone">{L(`O arquivo não está mais aqui. Peça um ajuste e ${who} entrega de novo.`, `The file isn't here anymore. Ask for an adjustment and ${who} hands it in again.`)}</div>
      )}
      {list.length > 0 && list.length < ids.length && <div className="rv-gone">{L('Um dos arquivos não está mais aqui.', "One of the files isn't here anymore.")}</div>}
    </div>
  )
}

export function DeliveryPanel({ t, allTasks, epic, agents, onClose }: { t: Task; allTasks: Task[]; epic: Epic | undefined; agents: Map<string, Agent>; onClose: () => void }): ReactNode {
  const [fixing, setFixing] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const maker = t.agentId ? agents.get(t.agentId) : undefined
  const reviewer = t.reviewerAgentId ? agents.get(t.reviewerAgentId) : undefined
  const who = maker?.name ?? L('O agente', 'The agent')
  const unlocks = allTasks.filter((x) => x.blockedBy === t.id && x.state !== 'done')
  const round = Math.min((t.reviewRound ?? 0) + 1, MAX_REVIEW_ROUNDS)
  const delivery = t.delivery
  // Only a typed adjustment counts: a closed box holds nothing the person can lose.
  const dirty = fixing && note.trim() !== ''
  const { asking, tryClose, stay } = useLeaveAsk(dirty, busy, onClose)

  const approve = async (): Promise<void> => {
    setBusy(true)
    const r = await act(() => call('decideDelivery', { taskId: t.id, decision: 'accepted' }), L('Não consegui aprovar. Tente de novo.', "I couldn't approve it. Try again."))
    setBusy(false)
    if (!r) return
    toast(unlocks.length ? L(`Aprovado. ${unlocks.length === 1 ? '1 tarefa foi destravada' : `${unlocks.length} tarefas foram destravadas`}.`, `Approved. ${unlocks.length === 1 ? '1 task was unlocked' : `${unlocks.length} tasks were unlocked`}.`) : L('Aprovado. Conta como feita.', 'Approved. It counts as done.'))
    onClose()
  }
  const adjust = async (): Promise<void> => {
    if (!note.trim()) return setError(L('Escreva o que precisa mudar.', 'Write what needs to change.'))
    setError('')
    setBusy(true)
    const r = await act(() => call('decideDelivery', { taskId: t.id, decision: 'adjust', note: note.trim() }), L('Não consegui enviar o ajuste. Tente de novo.', "I couldn't send the adjustment. Try again."))
    setBusy(false)
    if (!r) return
    toast(L(`${who} recebeu o ajuste e já está refazendo.`, `${who} got the adjustment and is already redoing it.`))
    onClose()
  }

  return (
    <>
      <div className="rv-shade" onClick={tryClose} />
      <aside className="bd-side rv" role="dialog" aria-label={L('Entrega para revisão', 'Delivery to review')}>
        <div className="bd-side-body">
          <div className="bd-side-top">
            <Face agent={maker} size={36} />
            <div><b>{who}</b><small>{[maker?.role, L('entregou para o seu ok', 'handed it in for your ok')].filter(Boolean).join(' · ')}</small></div>
            <span className="bd-grow" />
            <button className="bd-icon-btn" onClick={tryClose} aria-label={L('Fechar', 'Close')}>✕</button>
          </div>
          <h3 style={{ margin: '16px 0 0', fontSize: 20, lineHeight: 1.25, letterSpacing: '-0.015em', overflowWrap: 'anywhere' }}>{t.title}</h3>
          {epic && <span className="rv-chip">{L('Épico', 'Epic')} · {epic.title}</span>}

          {delivery?.text.trim() ? <div className="rv-sec">{L('O que foi entregue', 'What was handed in')}</div> : null}
          {delivery?.text.trim() && <div className="rv-text"><ReplyText text={delivery.text} /></div>}
          <Files ids={delivery?.artifactIds ?? []} who={who} />
          {!delivery?.text.trim() && !delivery?.artifactIds.length && <div className="rv-note" style={{ marginTop: 16 }}><span /><span className="tx">{L('A entrega veio sem texto e sem arquivo. Você pode pedir um ajuste.', 'The delivery came with no text and no file. You can ask for an adjustment.')}</span></div>}

          {reviewer && t.reviewNote && (
            <>
              <div className="rv-sec">{L('O que o revisor achou', 'What the reviewer thought')}</div>
              <div className="rv-note"><Face agent={reviewer} size={28} /><span className="tx"><b>{reviewer.name}</b> {t.reviewNote}</span></div>
            </>
          )}
          {t.reviewStage === 'agent' && !t.reviewNote && (
            <div className="rv-note" style={{ marginTop: 16 }}><span /><span className="tx">{L(`${reviewer?.name ?? 'O revisor'} ainda não respondeu.`, `${reviewer?.name ?? 'The reviewer'} hasn't answered yet.`)}</span></div>
          )}

          <div className="rv-sec">{L('Se você aprovar', 'If you approve')}</div>
          <div className="rv-next">
            {unlocks.length ? (
              <>{unlocks.length === 1 ? L('Uma tarefa destrava: ', 'One task unlocks: ') : L(`${unlocks.length} tarefas destravam: `, `${unlocks.length} tasks unlock: `)}{unlocks.map((x, i) => <span key={x.id}>{i > 0 && ', '}<b>{x.title}</b>{x.agentId && agents.get(x.agentId) ? ` (${agents.get(x.agentId)!.name})` : ''}</span>)}. </>
            ) : L('Nenhuma outra tarefa espera por esta. ', 'No other task waits on this one. ')}
            {epic ? L('O que foi decidido fica guardado no épico.', 'What was decided is kept in the epic.') : L('Ela conta como feita.', 'It counts as done.')}
          </div>

          {fixing && (
            <div className="rv-fix">
              <div className="rv-sec">{L('O que ajustar?', 'What should change?')}</div>
              <textarea autoFocus value={note} maxLength={2000} placeholder={L(`Escreva com suas palavras. ${who} recebe isto e refaz.`, `Write in your own words. ${who} gets this and redoes it.`)} aria-label={L('O que ajustar', 'What should change')} aria-invalid={!!error} onChange={(e) => setNote(e.target.value)} />
              {error && <div className="ng-err" role="alert">{error}</div>}
            </div>
          )}
        </div>
        <div className="bd-side-foot">
          {asking ? (
            <LeaveAsk onStay={stay} onLeave={onClose} />
          ) : (
            <>
              <span className="rv-foot-note">{L(`Rodada ${round} de ${MAX_REVIEW_ROUNDS}`, `Round ${round} of ${MAX_REVIEW_ROUNDS}`)}</span>
              {fixing ? (
                <>
                  <button className="bd-btn quiet" disabled={busy} onClick={() => (setFixing(false), setError(''), setNote(''))}>{L('Cancelar', 'Cancel')}</button>
                  <button className="bd-btn ink" disabled={busy} onClick={() => void adjust()}>{L('Enviar ajuste', 'Send adjustment')}</button>
                </>
              ) : (
                <>
                  <button className="bd-btn quiet" disabled={busy} onClick={() => setFixing(true)}>{L('Pedir ajuste', 'Ask for an adjustment')}</button>
                  <button className="bd-btn go" disabled={busy} onClick={() => void approve()}>{L('Aprovar', 'Approve')}</button>
                </>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  )
}
