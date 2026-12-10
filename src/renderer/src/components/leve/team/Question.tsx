// Leve with a team: a colleague's question for me, on its own (prototype "t-pergunta"). It comes here when
// the colleague asks because of someone else's request, or where I don't read: who needs the answer and for
// whose request, the question in a card (its choices as big buttons, with a field for another answer, or a
// field alone), and what happens if I don't answer.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { draftAnswer, formatAnswers, isAnswered, type AnswerDraft, type Decision } from '../../../../../shared/questions'
import { answerQuestion, navigate, personById, personName, toast, useStore, youPerson } from '../../../store'
import { message as errorText } from '../../Invite'
import { Face } from '../Home'
import { Back } from '../Leve'
import { useNow } from '../hooks'
import { PersonFace, firstName } from './bits'
import { otherThan, untilWords, whenWords } from './home-data'

const EMPTY: AnswerDraft = { chosen: [], other: '', text: '' }

export function QuestionPage({ id }: { id: string }): ReactNode {
  const q = useStore((s) => s.inbox.questions.find((x) => x.id === id))
  const gone = useStore((s) => s.inbox.answered?.find((x) => x.id === id))
  const goneBy = useStore((s) => (gone?.answeredBy ? firstName(personName(s, gone.answeredBy)) : ''))
  const name = useStore((s) => s.agents.find((a) => a.id === (q ?? gone)?.agentId)?.name ?? L('ui.leve.team.question.colleague'))
  const me = useStore(youPerson)
  const you = useStore((s) => s.you)
  const requester = useStore((s) => personById(s, otherThan(q?.requestedBy, s.you)))
  const askedTo = useStore((s) => personById(s, otherThan(q?.askedTo, s.you)))
  const now = useNow()
  const decisions: Decision[] = q?.decisions?.length ? q.decisions : []
  const [drafts, setDrafts] = useState<AnswerDraft[]>(() => decisions.map((_, i) => ({ ...EMPTY, chosen: q?.answers?.[i]?.chosen ?? [], other: q?.answers?.[i]?.other ?? '', text: q?.answers?.[i]?.text ?? '' })))
  const [otherOn, setOtherOn] = useState<boolean[]>(() => decisions.map((_, i) => !!q?.answers?.[i]?.other))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!q || q.confirm === 'pending')
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('ui.leve.team.question.home')} />
        <div className="lv-solo__col">
          <p className="lv-calm">
            {q
              ? L('ui.leve.team.question.nameStillWaitsForYourYes', { name })
              : gone
                ? goneBy
                  ? L('ui.leve.team.question.thisQuestionWasAlreadyAnswered', { goneBy })
                  : L('ui.leve.team.question.thisQuestionWasAlreadyAnswered2')
                : L('ui.leve.team.question.thisQuestionIsNoLongerHere')}
          </p>
          <div className="lv-decide__actions">
            {q?.conversationId && (
              <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => navigate({ kind: 'conversation', id: q.conversationId!, message: q.id })}>
                {L('ui.leve.team.question.seeInTheConversation')}
              </button>
            )}
            <button className={`lv-btn lv-btn--tall ${q?.conversationId ? '' : 'lv-btn--go'}`} onClick={() => navigate({ kind: 'home' })}>
              {L('ui.leve.team.question.backToHome')}
            </button>
          </div>
        </div>
      </div>
    )

  const draft = (i: number): AnswerDraft => drafts[i] ?? EMPTY
  const change = (i: number, patch: Partial<AnswerDraft>): void => setDrafts((all) => decisions.map((_, n) => (n === i ? { ...(all[n] ?? EMPTY), ...patch } : (all[n] ?? EMPTY))))
  const other = (i: number, on: boolean): void => setOtherOn((all) => decisions.map((_, n) => (n === i ? on : !!all[n])))
  // A choice of one: picking it lets go of what was written; picking "Outra resposta" lets go of the choice.
  const pick = (i: number, d: Decision, n: number): void => {
    if (d.kind === 'single') return other(i, false), change(i, { chosen: [n], other: '' })
    const has = draft(i).chosen.includes(n)
    change(i, { chosen: has ? draft(i).chosen.filter((x) => x !== n) : [...draft(i).chosen, n] })
  }
  const pickOther = (i: number, d: Decision): void => {
    if (d.kind === 'single') return other(i, true), change(i, { chosen: [] })
    if (otherOn[i]) change(i, { other: '' })
    other(i, !otherOn[i])
  }
  const answers = decisions.map((d, i) => draftAnswer(d, draft(i)))
  const say = decisions.length ? (answers.every((a) => isAnswered(a)) ? formatAnswers(decisions, answers) : '') : text.trim()
  const send = (): void => {
    if (!say || busy) return
    setBusy(true)
    setError('')
    answerQuestion(q.id, say).then(
      () => {
        toast(L('ui.leve.team.question.answeredNameCarriesOnFrom', { name }))
        navigate({ kind: 'home' })
      },
      (e: unknown) => {
        setError(errorText(e) || L('ui.leve.team.question.iCouldntAnswerTryAgain'))
        setBusy(false)
      }
    )
  }

  const toMe = q.askedTo === you
  const late = now >= q.deadlineAt
  const forWhom = askedTo ? firstName(askedTo.name) : ''
  const from = requester ? firstName(requester.name) : ''
  return (
    <div className="lv-solo">
      <div className="lv-solo__top">
        <Back to={{ kind: 'home' }} label={L('ui.leve.team.question.home')} />
        {me && (
          <span className="lvt-h-me">
            <PersonFace id={me.id} name={me.name} size={26} />
            {me.name}
          </span>
        )}
      </div>
      <div className="lv-solo__col">
        <header className="lv-decide__who">
          <Face agentId={q.agentId} size={52} />
          <div className="grow">
            <h1 className="lv-decide__h1">{L('ui.leve.team.question.nameNeedsAnAnswerFromYou', { name })}</h1>
            <p className="lv-decide__lead">
              {from ? (
                <>
                  {L('ui.leve.team.question.itIsFor')}
                  <span className="lvt-h-from">{L('ui.leve.team.question.fromSRequest', { from })}</span>.
                </>
              ) : (
                L('ui.leve.team.question.itIsForARequestOfYours')
              )}
            </p>
          </div>
        </header>

        <form
          className="lv-card lvt-h-question"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          {decisions.length === 0 ? (
            <div className="lvt-h-question__one">
              <h2 id="lvt-h-q" className="lvt-h-question__title">
                {q.text}
              </h2>
              <textarea className="lvt-h-question__field" aria-labelledby="lvt-h-q" rows={3} value={text} placeholder={L('ui.leve.team.question.writeYourAnswer')} onChange={(e) => setText(e.target.value)} autoFocus />
            </div>
          ) : (
            decisions.map((d, i) => (
              <div key={i} className="lvt-h-question__one">
                <h2 id={`lvt-h-q${i}`} className="lvt-h-question__title">
                  {d.question}
                </h2>
                {d.kind === 'text' ? (
                  <textarea className="lvt-h-question__field" aria-labelledby={`lvt-h-q${i}`} rows={3} value={draft(i).text} placeholder={L('ui.leve.team.question.writeYourAnswer')} onChange={(e) => change(i, { text: e.target.value })} />
                ) : (
                  <>
                    {d.kind === 'multiple' && <p className="lvt-h-question__hint">{L('ui.leve.team.question.youCanMarkMoreThanOne')}</p>}
                    <div className="lvt-h-options" role={d.kind === 'single' ? 'radiogroup' : 'group'} aria-labelledby={`lvt-h-q${i}`}>
                      {(d.options ?? []).map((o, n) => {
                        const on = draft(i).chosen.includes(n) && !(d.kind === 'single' && otherOn[i])
                        return (
                          <button key={n} type="button" className={`lvt-h-option ${on ? 'is-on' : ''}`} {...(d.kind === 'single' ? { role: 'radio', 'aria-checked': on } : { 'aria-pressed': on })} onClick={() => pick(i, d, n)}>
                            <strong>{o.label}</strong>
                            {o.description && <span>{o.description}</span>}
                          </button>
                        )
                      })}
                      <button type="button" className={`lvt-h-option ${otherOn[i] ? 'is-on' : ''}`} {...(d.kind === 'single' ? { role: 'radio', 'aria-checked': !!otherOn[i] } : { 'aria-pressed': !!otherOn[i] })} onClick={() => pickOther(i, d)}>
                        <strong>{L('ui.leve.team.question.anotherAnswer')}</strong>
                        <span>{L('ui.leve.team.question.iWriteIt')}</span>
                      </button>
                    </div>
                    {otherOn[i] && (
                      <label className="lvt-h-question__other">
                        {L('ui.leve.team.question.writeYourAnswer')}
                        <input type="text" value={draft(i).other} onChange={(e) => change(i, { other: e.target.value })} autoFocus />
                      </label>
                    )}
                  </>
                )}
              </div>
            ))
          )}
          {error && (
            <p className="lvt-h-question__error" role="alert">
              {error}
            </p>
          )}
          <div className="lvt-h-question__send">
            <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={!say || busy}>
              {busy ? L('ui.leve.team.question.answering') : L('ui.leve.team.question.answer')}
            </button>
            <span className="lvt-h-quiet">{L('ui.leve.team.question.nameCarriesOnAsSoonAsYou', { name })}</span>
          </div>
        </form>

        <div className="lvt-h-notes">
          <p className="lvt-calm lvt-h-note">
            {toMe ? (
              <>
                <strong>{L('ui.leve.team.question.answerIsYours')}</strong>{' '}
                {from &&
                  (late
                    ? L('ui.leve.team.question.timeRanOutFromWasToldAnd', { from })
                    : L('ui.leve.team.question.withNoAnswerByWhenwordsFrom', { whenWords: whenWords(q.deadlineAt, now), from }))}
              </>
            ) : askedTo?.delegateTo === you ? (
              <>
                <strong>{L('ui.leve.team.question.youAnswerForForwhom', { forWhom })}</strong>
                {askedTo.delegateUntil ? L('ui.leve.team.question.untilUntilwords', { untilWords: untilWords(askedTo.delegateUntil, now) }) : '.'} {L('ui.leve.team.question.questionWasForForwhomWho', { forWhom })}
              </>
            ) : (
              <>
                <strong>{L('ui.leve.team.question.questionWasForSomeoneElse', { forWhom, hasForWhom: !!forWhom })}</strong> {L('ui.leve.team.question.timeRanOutWithNoAnswerThe')}
              </>
            )}
          </p>
          {toMe && (
            <p className="lvt-h-notes__away">
              {L('ui.leve.team.question.goingToBeAwayPickWhoAnswers')}
              <button type="button" className="lv-link" onClick={() => navigate({ kind: 'pessoas' })}>
                {L('ui.leve.team.question.people')}
              </button>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
