// Leve with a team: something I asked for that waits on someone else's ok (prototype "t-esperando"). Who it
// is with, the three steps so far (I asked, the colleague left it ready, it is with them), what will be done
// as the one deciding sees it, read only, and what I can do meanwhile: talk to them, or call the request off.
// Once it is decided, the same page says what was decided and by whom.
import type { ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { canDecide, navigate, personName, stopRun, useStore } from '../../../store'
import { confirmDialog } from '../../Dialogs'
import { Icon } from '../../ui'
import { ApprovalCard, talkTo } from '../Decide'
import { Face } from '../Home'
import { Back } from '../Leve'
import { useNow } from '../hooks'
import { askOf, clock, firstLine } from '../leve-data'
import { PersonFace, firstName } from './bits'
import { isPaying, keeperOf, sinceWords } from './home-data'

export function WaitingPage({ id }: { id: string }): ReactNode {
  const approval = useStore((s) => s.approvals.find((a) => a.id === id) ?? s.inbox.approvals.find((a) => a.id === id))
  const name = useStore((s) => s.agents.find((a) => a.id === approval?.agentId)?.name ?? L('ui.leve.team.waiting.colleague'))
  const keeper = useStore((s) => (approval ? keeperOf(s, approval.agentId) : undefined))
  const mine = useStore((s) => !!approval && canDecide(s, approval))
  const you = useStore((s) => s.you)
  const decider = useStore((s) => (approval?.decidedBy ? (approval.decidedBy === s.you ? L('ui.leve.team.waiting.you') : firstName(personName(s, approval.decidedBy))) : ''))
  // What I wrote when I asked: the message the colleague's reply answers.
  const ask = useStore((s) => {
    if (!approval) return undefined
    const list = s.messages[approval.conversationId] ?? []
    const reply = list.find((m) => m.id === approval.messageId)
    const found = reply ? askOf(list, reply) : undefined
    return found?.author.kind === 'person' ? found : undefined
  })
  const now = useNow()
  if (!approval)
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('ui.leve.team.waiting.home')} />
        <div className="lv-solo__col">
          <p className="lv-calm">{L('ui.leve.team.waiting.thisRequestIsNoLongerHere')}</p>
        </div>
      </div>
    )
  const toConversation = (): void => navigate({ kind: 'conversation', id: approval.conversationId, message: approval.messageId })
  const card = <ApprovalCard approval={approval} by={name} label={L('ui.leve.team.waiting.whatWasAskedToReadOnly')} />

  // Decided: what was said and by whom, and the way to where the colleague carried on.
  if (approval.state !== 'pending') {
    const ok = approval.state === 'approved'
    const title =
      approval.state === 'expired'
        ? L('ui.leve.team.waiting.requestRanOutOfTime')
        : decider
          ? ok
            ? L('ui.leve.team.waiting.deciderGaveTheOk', { decider })
            : L('ui.leve.team.waiting.deciderDidNotGiveTheOk', { decider })
          : ok
            ? L('ui.leve.team.waiting.okWasGiven')
            : L('ui.leve.team.waiting.okWasNotGiven')
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('ui.leve.team.waiting.home')} />
        <div className="lv-solo__col">
          <header className="lv-decide__who">
            <span className={`lv-done-mark ${ok ? '' : 'lvt-h-mark--no'}`} aria-hidden>
              <Icon name={ok ? 'check' : 'x'} size={26} />
            </span>
            <div className="grow">
              <h1 className="lv-decide__h1">{title}</h1>
              <p className="lv-decide__lead">
                {approval.state === 'expired'
                  ? L('ui.leve.team.waiting.noOneDecidedInTimeNameDid', { name })
                  : ok
                    ? L('ui.leve.team.waiting.nameWentAheadWithWhatYou', { name })
                    : L('ui.leve.team.waiting.nameDidNotDoIt', { name })}
                {approval.decidedAt ? ` ${L('ui.leve.team.waiting.decidedAtClock', { clock: clock(approval.decidedAt) })}` : ''}
              </p>
            </div>
          </header>
          {approval.reason?.trim() && (
            <p className="lv-why lvt-h-why">
              <strong>{L('ui.leve.team.waiting.reason')}</strong> {approval.reason.trim()}
            </p>
          )}
          {card}
          <div className="lv-decide__actions">
            <button className="lv-btn lv-btn--go lv-btn--tall" onClick={toConversation}>
              {L('ui.leve.team.waiting.seeInTheConversation')}
            </button>
            <button className="lv-btn lv-btn--tall lv-btn--no" onClick={() => navigate({ kind: 'home' })}>
              {L('ui.leve.team.waiting.backToHome')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  const who = keeper ? firstName(keeper.name) : ''
  const asked = approval.requestedBy === you
  const cancel = (): void =>
    void confirmDialog({
      title: L('ui.leve.team.waiting.cancelTheRequest'),
      body: L('ui.leve.team.waiting.nameStopsHereAndDoesNotDo', { name }),
      confirm: L('ui.leve.team.waiting.cancelTheRequest2'),
      danger: true
    }).then((ok) => {
      if (!ok) return
      stopRun(approval.messageId)
      navigate({ kind: 'home' })
    })
  return (
    <div className="lv-solo">
      <Back to={{ kind: 'home' }} label={L('ui.leve.team.waiting.home')} />
      <div className="lv-solo__col">
        <header className="lv-decide__who">
          {keeper ? <PersonFace id={keeper.id} name={keeper.name} size={52} /> : <Face agentId={approval.agentId} size={52} />}
          <div className="grow">
            <h1 className="lv-decide__h1">{who ? L('ui.leve.team.waiting.waitingForWho', { who }) : L('ui.leve.team.waiting.waitingForAnOk')}</h1>
            <p className="lv-decide__lead">
              {asked ? L('ui.leve.team.waiting.youAskedNameGotItReady', { name }) : L('ui.leve.team.waiting.nameGotItReady', { name })}{' '}
              {isPaying(approval) ? L('ui.leve.team.waiting.payingIsUpToWhoeverLooks', { name }) : L('ui.leve.team.waiting.thisOkBelongsToWhoeverLooks', { name })}
            </p>
          </div>
        </header>

        <ol className="lv-card lvt-h-steps" aria-label={L('ui.leve.team.waiting.howTheRequestStands')}>
          {asked && (
            <li className="lvt-h-step is-done">
              <span className="lvt-h-step__rail">
                <span className="lvt-h-step__dot">
                  <Icon name="check" size={14} />
                </span>
                <span className="lvt-h-step__line" />
              </span>
              <span className="lvt-h-step__body">
                <span>
                  <strong>{L('ui.leve.team.waiting.youAsked')}</strong>
                  {ask?.text.trim() && <span className="lvt-h-step__what"> “{firstLine(ask.text, 90)}”</span>}
                </span>
                {ask && <span className="lvt-h-step__at">{clock(ask.at)}</span>}
              </span>
            </li>
          )}
          <li className="lvt-h-step is-done is-last-done">
            <span className="lvt-h-step__rail">
              <span className="lvt-h-step__dot">
                <Icon name="check" size={14} />
              </span>
              <span className="lvt-h-step__line" />
            </span>
            <span className="lvt-h-step__body">
              <span>
                <strong>{L('ui.leve.team.waiting.nameGotItReady2', { name })}</strong>
                {approval.checked?.trim() && <span className="lvt-h-step__note">{firstLine(approval.checked, 160)}</span>}
              </span>
              <span className="lvt-h-step__at">{clock(approval.createdAt)}</span>
            </span>
          </li>
          <li className="lvt-h-step is-now" aria-current="step">
            <span className="lvt-h-step__rail">
              <span className="lvt-h-step__dot">
                <span />
              </span>
            </span>
            <span className="lvt-h-step__body">
              <span>
                <strong>{who ? L('ui.leve.team.waiting.withWho', { who }) : L('ui.leve.team.waiting.withWhoeverLooksAfterTucano')}</strong>
                <span className="lvt-h-step__what"> {L('ui.leve.team.waiting.toGiveTheOk')}</span>
              </span>
              <span className="lvt-h-step__at">{sinceWords(approval.createdAt, now)}</span>
            </span>
          </li>
        </ol>

        {card}

        <div className="lvt-h-after">
          <div className="lv-decide__actions">
            {mine ? (
              <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => navigate({ kind: 'decide', id: approval.id })}>
                {L('ui.leve.team.waiting.seeAndDecide')}
              </button>
            ) : (
              keeper && (
                <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => talkTo(keeper.id)}>
                  {L('ui.leve.team.waiting.talkToWho', { who })}
                </button>
              )
            )}
            {asked && (
              <button className="lv-btn lv-btn--tall lv-btn--no" onClick={cancel}>
                {L('ui.leve.team.waiting.cancelTheRequest2')}
              </button>
            )}
          </div>
          <span className="lvt-h-quiet">
            {mine
              ? L('ui.leve.team.waiting.thisOkIsYoursToGiveToo')
              : who
                ? L('ui.leve.team.waiting.ifWhoCantWhoeverLooksAfter', { who })
                : L('ui.leve.team.waiting.whoeverLooksAfterTucanoDecides')}
          </span>
        </div>
      </div>
    </div>
  )
}
