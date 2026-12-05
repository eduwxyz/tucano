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
  const name = useStore((s) => s.agents.find((a) => a.id === approval?.agentId)?.name ?? L('O colega', 'The colleague'))
  const keeper = useStore((s) => (approval ? keeperOf(s, approval.agentId) : undefined))
  const mine = useStore((s) => !!approval && canDecide(s, approval))
  const you = useStore((s) => s.you)
  const decider = useStore((s) => (approval?.decidedBy ? (approval.decidedBy === s.you ? L('Você', 'You') : firstName(personName(s, approval.decidedBy))) : ''))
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
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <div className="lv-solo__col">
          <p className="lv-calm">{L('Esse pedido não está mais aqui.', 'This request is no longer here.')}</p>
        </div>
      </div>
    )
  const toConversation = (): void => navigate({ kind: 'conversation', id: approval.conversationId, message: approval.messageId })
  const card = <ApprovalCard approval={approval} by={name} label={L('O que foi pedido, só pra ler', 'What was asked, to read only')} />

  // Decided: what was said and by whom, and the way to where the colleague carried on.
  if (approval.state !== 'pending') {
    const ok = approval.state === 'approved'
    const title =
      approval.state === 'expired'
        ? L('O pedido passou do prazo', 'The request ran out of time')
        : decider
          ? ok
            ? L(`${decider} deu o ok`, `${decider} gave the ok`)
            : L(`${decider} não deu o ok`, `${decider} did not give the ok`)
          : ok
            ? L('O ok foi dado', 'The ok was given')
            : L('O ok não foi dado', 'The ok was not given')
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <div className="lv-solo__col">
          <header className="lv-decide__who">
            <span className={`lv-done-mark ${ok ? '' : 'lvt-h-mark--no'}`} aria-hidden>
              <Icon name={ok ? 'check' : 'x'} size={26} />
            </span>
            <div className="grow">
              <h1 className="lv-decide__h1">{title}</h1>
              <p className="lv-decide__lead">
                {approval.state === 'expired'
                  ? L(`Ninguém decidiu a tempo. ${name} não fez isso.`, `No one decided in time. ${name} did not do it.`)
                  : ok
                    ? L(`${name} seguiu com o que você pediu.`, `${name} went ahead with what you asked.`)
                    : L(`${name} não fez isso.`, `${name} did not do it.`)}
                {approval.decidedAt ? ` ${L(`Decidido às ${clock(approval.decidedAt)}.`, `Decided at ${clock(approval.decidedAt)}.`)}` : ''}
              </p>
            </div>
          </header>
          {approval.reason?.trim() && (
            <p className="lv-why lvt-h-why">
              <strong>{L('O motivo:', 'The reason:')}</strong> {approval.reason.trim()}
            </p>
          )}
          {card}
          <div className="lv-decide__actions">
            <button className="lv-btn lv-btn--go lv-btn--tall" onClick={toConversation}>
              {L('Ver na conversa', 'See in the conversation')}
            </button>
            <button className="lv-btn lv-btn--tall lv-btn--no" onClick={() => navigate({ kind: 'home' })}>
              {L('Voltar pro Início', 'Back to Home')}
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
      title: L('Cancelar o pedido?', 'Cancel the request?'),
      body: L(`${name} para por aqui e não faz isso. O que já foi conferido continua na conversa.`, `${name} stops here and does not do it. What was already checked stays in the conversation.`),
      confirm: L('Cancelar o pedido', 'Cancel the request'),
      danger: true
    }).then((ok) => {
      if (!ok) return
      stopRun(approval.messageId)
      navigate({ kind: 'home' })
    })
  return (
    <div className="lv-solo">
      <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
      <div className="lv-solo__col">
        <header className="lv-decide__who">
          {keeper ? <PersonFace id={keeper.id} name={keeper.name} size={52} /> : <Face agentId={approval.agentId} size={52} />}
          <div className="grow">
            <h1 className="lv-decide__h1">{who ? L(`Esperando ${who}`, `Waiting for ${who}`) : L('Esperando um ok', 'Waiting for an ok')}</h1>
            <p className="lv-decide__lead">
              {asked ? L(`Você pediu, ${name} deixou pronto.`, `You asked, ${name} got it ready.`) : L(`${name} deixou pronto.`, `${name} got it ready.`)}{' '}
              {isPaying(approval) ? L(`Pagar é com quem cuida de ${name}.`, `Paying is up to whoever looks after ${name}.`) : L(`Esse ok é de quem cuida de ${name}.`, `This ok belongs to whoever looks after ${name}.`)}
            </p>
          </div>
        </header>

        <ol className="lv-card lvt-h-steps" aria-label={L('Como está o pedido', 'How the request stands')}>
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
                  <strong>{L('Você pediu', 'You asked')}</strong>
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
                <strong>{L(`${name} deixou pronto`, `${name} got it ready`)}</strong>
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
                <strong>{who ? L(`Com ${who}`, `With ${who}`) : L('Com quem cuida do Tucano', 'With whoever looks after Tucano')}</strong>
                <span className="lvt-h-step__what"> {L('pra dar o ok', 'to give the ok')}</span>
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
                {L('Ver e decidir', 'See and decide')}
              </button>
            ) : (
              keeper && (
                <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => talkTo(keeper.id)}>
                  {L(`Falar com ${who}`, `Talk to ${who}`)}
                </button>
              )
            )}
            {asked && (
              <button className="lv-btn lv-btn--tall lv-btn--no" onClick={cancel}>
                {L('Cancelar o pedido', 'Cancel the request')}
              </button>
            )}
          </div>
          <span className="lvt-h-quiet">
            {mine
              ? L('Esse ok também é seu pra dar.', 'This ok is yours to give too.')
              : who
                ? L(`Se ${who} não puder, quem cuida do Tucano também decide.`, `If ${who} can’t, whoever looks after Tucano decides too.`)
                : L('Quem cuida do Tucano decide.', 'Whoever looks after Tucano decides.')}
          </span>
        </div>
      </div>
    </div>
  )
}
