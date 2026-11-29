// What the board's cards say about epic work: which epic a task belongs to, what it waits on, who is reviewing
// its delivery, that it needs the person's ok, that it finished without handing in, and who accepted it.
// Board.tsx places them; they keep the same data-card / focus / open behaviour as the board's other cards.
import { useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { MAX_REVIEW_ROUNDS, type Epic } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import { call } from '../../rpc'
import { navigate, toast, type Agent } from '../../store'
import { Check, Face } from '../BoardTasks'
import { ago } from '../ui'
import { act } from './epics'

interface CardProps {
  t: Task
  focus: boolean
  onOpen: () => void
  agents: Map<string, Agent>
  tag?: ReactNode
  onDecide?: () => void // a quiet way to decide the delivery before the reviewing agent answers
}

const stop = (e: ReactMouseEvent): void => e.stopPropagation()
const openOnKey = (onOpen: () => void) => (e: ReactKeyboardEvent): void => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault()
    onOpen()
  }
}
const Lock = (): ReactNode => <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>

// The small label with the epic a task is part of; it opens that epic's page.
export function EpicTag({ epic }: { epic: Epic }): ReactNode {
  return (
    <button className="ep-tag" title={epic.title} aria-label={L(`Abrir o épico ${epic.title}`, `Open the epic ${epic.title}`)} onClick={(e) => (stop(e), navigate({ kind: 'board', tab: 'epics', epic: epic.id }))} onPointerDown={stop}>
      <span>{epic.title}</span>
    </button>
  )
}

// Under a to-do or a card: the epic it belongs to and what it waits on.
export function EpicExtras({ epic, blocker, showTag }: { epic: Epic | undefined; blocker: Task | undefined; showTag: boolean }): ReactNode {
  return (
    <>
      {epic && showTag && <EpicTag epic={epic} />}
      {blocker && <div className="ep-lock"><Lock /><span>{L(`Espera “${blocker.title}” ser aceita`, `Waits for “${blocker.title}” to be accepted`)}</span></div>}
    </>
  )
}

// On an agent's card that is the work of an epic task: its epic, and that it is being redone after an adjustment.
export function WorkExtras({ t, epic, showTag }: { t: Task; epic: Epic | undefined; showTag: boolean }): ReactNode {
  const redo = (t.reviewRound ?? 0) > 0 && !!t.reviewNote
  return (
    <>
      {epic && showTag && <EpicTag epic={epic} />}
      {redo && <div className="ep-rv warm">{L(`Pediram um ajuste · rodada ${Math.min((t.reviewRound ?? 0) + 1, MAX_REVIEW_ROUNDS)} de ${MAX_REVIEW_ROUNDS}`, `An adjustment was asked · round ${Math.min((t.reviewRound ?? 0) + 1, MAX_REVIEW_ROUNDS)} of ${MAX_REVIEW_ROUNDS}`)}</div>}
    </>
  )
}

// Handed in: while an agent looks at it (in Fazendo), and when it waits for the person's ok (in Precisa de você).
export function ReviewCard({ t, focus, onOpen, agents, tag, onDecide }: CardProps): ReactNode {
  const maker = t.agentId ? agents.get(t.agentId) : undefined
  const reviewer = t.reviewerAgentId ? agents.get(t.reviewerAgentId) : undefined
  const mine = t.reviewStage === 'person'
  return (
    <div data-card={`t:${t.id}`} tabIndex={0} className={`bd-card ${mine ? 'wait' : ''} ${focus ? 'focus' : ''}`} onClick={onOpen} onKeyDown={openOnKey(onOpen)} aria-label={mine ? L(`${t.title}, entregue, espera o seu ok`, `${t.title}, handed in, waits for your ok`) : L(`${t.title}, entregue, em revisão`, `${t.title}, handed in, being reviewed`)}>
      <div className="bd-c-top"><Face agent={maker} /><span className="nm">{maker?.name ?? L('Agente', 'Agent')}</span>{mine ? <span className="st">{L('entregou para o seu ok', 'handed in for your ok')}</span> : <span className="time">{t.delivery ? ago(t.delivery.at) : ''}</span>}</div>
      <div className="bd-c-title">{t.title}</div>
      {tag}
      {mine ? (
        <>
          {reviewer && t.reviewNote && <div className="ep-rv"><Face agent={reviewer} size={18} /><span><b>{reviewer.name}</b> {L('revisou e passou', 'reviewed it and passed it')}</span></div>}
          <div className="bd-acts" onClick={stop}><button className="bd-btn ink sm" onClick={onOpen}>{L('Ver e decidir', 'See and decide')}</button></div>
        </>
      ) : (
        <div className="ep-rv">
          {reviewer ? <><Face agent={reviewer} size={18} /><span><b>{reviewer.name}</b> {L('está revisando a entrega', 'is reviewing the delivery')}</span></> : <span>{L('A entrega está sendo revisada', 'The delivery is being reviewed')}</span>}
        </div>
      )}
      {!mine && onDecide && (
        <div className="bd-acts" onClick={stop}><button className="bd-btn quiet sm" onClick={onDecide}>{L('Decidir eu mesmo', 'Decide it myself')}</button></div>
      )}
    </div>
  )
}

// Started, but the agent's own card isn't on the board: it was only just handed over, or it came to rest
// without handing anything in (then the person says what to do about it).
export function UnfinishedCard({ t, focus, onOpen, agents, tag, starting }: CardProps & { starting: boolean }): ReactNode {
  const [busy, setBusy] = useState(false)
  const a = t.agentId ? agents.get(t.agentId) : undefined
  const name = a?.name ?? L('O agente', 'The agent')
  const run = async (job: () => Promise<unknown>, done: string, failed: string): Promise<void> => {
    setBusy(true)
    const r = await act(job, failed)
    setBusy(false)
    if (r) toast(done)
  }
  return (
    <div data-card={`t:${t.id}`} tabIndex={0} className={`bd-card ${starting ? 'live' : ''} ${focus ? 'focus' : ''}`} onClick={onOpen} onKeyDown={openOnKey(onOpen)} aria-label={starting ? L(`${t.title}, começando`, `${t.title}, starting`) : L(`${t.title}, terminou sem entregar`, `${t.title}, finished without handing in`)}>
      <div className="bd-c-top"><Face agent={a} busy={starting} /><span className="nm">{name}</span>{starting && <span className="time"><span className="bd-typing" aria-hidden="true"><i /><i /><i /></span></span>}</div>
      <div className="bd-c-title">{t.title}</div>
      {tag}
      {starting ? (
        <div className="ep-rv">{L('Começando…', 'Starting…')}</div>
      ) : (
        <>
          <div className="ep-rv warm">{L('Terminou sem entregar', 'Finished without handing in')}</div>
          <div className="bd-acts" onClick={stop}>
            <button className="bd-btn ink sm" disabled={busy} onClick={() => void run(() => call('deliverTask', { taskId: t.id }), L('Entrega registrada.', 'Delivery recorded.'), L('Não consegui registrar a entrega.', "I couldn't record the delivery."))}>{L('Contar como entregue', 'Count as handed in')}</button>
            <button className="bd-btn soft sm" disabled={busy} onClick={() => void run(() => call('askDelivery', { taskId: t.id }), L(`${name} foi avisado e vai entregar.`, `${name} was told and will hand it in.`), L('Não consegui pedir a entrega.', "I couldn't ask for the delivery."))}>{L('Pedir a entrega', 'Ask for the delivery')}</button>
          </div>
        </>
      )}
    </div>
  )
}

// Accepted: small, with who said yes.
export function AcceptedCard({ t, focus, onOpen, agents, you, tag }: CardProps & { you: string }): ReactNode {
  const by = !t.acceptedBy ? undefined : t.acceptedBy === you ? L('Aceito por você', 'Accepted by you') : agents.has(t.acceptedBy) ? L(`Aceito por ${agents.get(t.acceptedBy)!.name}`, `Accepted by ${agents.get(t.acceptedBy)!.name}`) : L('Aceito por outra pessoa', 'Accepted by someone else')
  const said = t.result || t.delivery?.text.split('\n').map((l) => l.replace(/[*_`#>]+/g, '').trim()).find(Boolean)
  const at = t.acceptedAt ?? t.doneAt
  return (
    <div data-card={`t:${t.id}`} tabIndex={0} className={`bd-card done acc ${focus ? 'focus' : ''}`} onClick={onOpen} onKeyDown={openOnKey(onOpen)} aria-label={L(`${t.title}, aceita`, `${t.title}, accepted`)}>
      <div className="bd-done-row"><Check /><div className="bd-c-title">{t.title}</div>{!!at && <span className="time">{new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</span>}</div>
      {said && <div className="bd-res"><span>{said}</span></div>}
      <div className="bd-made"><span className="ep-acc">{by ?? L('Aceito ao ser entregue', 'Accepted on delivery')}</span></div>
      {tag}
    </div>
  )
}
