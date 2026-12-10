// The "Você" card on top of Pessoas, for whoever works here: what I am here, what I see, whom I look after and
// answer for, and who answers for me while I am away (only I set mine). Whoever looks after Tucano has the same
// in their own line of the list, with `Cover` in its detail.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { setDelegation, useStore, youPerson } from '../../../store'
import { message as errorText } from '../../Invite'
import { useNow } from '../hooks'
import { PersonFace, firstName, personLine, roleWords } from './bits'
import { caredBy, coverChoices, coverOf, coveredBy, dateInput, dayWords, endOfDay, sentence, seesWords } from './people-data'

export function YouCard(): ReactNode {
  const me = useStore(youPerson)
  const people = useStore((s) => s.people)
  const agents = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  const now = useNow()
  if (!me) return null
  const cares = caredBy(agents, people, me.id).map((a) => a.name)
  const answering = coveredBy(me.id, people, now)
  const keepers = people.filter((p) => p.role !== 'member' && p.id !== me.id).map((p) => firstName(p.name))
  return (
    <section className="lv-card lvt-pyou" aria-label={L('ui.leve.team.peopleYou.you')}>
      <div className="lvt-pyou__head">
        <PersonFace id={me.id} name={me.name} size={44} />
        <span className="lvt-pyou__who">
          <strong>{L('ui.leve.team.peopleYou.you')}</strong>
          <span>{[me.name, me.role === 'owner' ? '' : me.about.trim()].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="lvt-ptag">{roleWords(me.role)}</span>
      </div>

      <div className="lvt-pyou__rows">
        <div className="lvt-pyou__row">
          <span>{L('ui.leve.team.peopleYou.whatYouSee')}</span>
          <span>
            {seesWords(me, agents, conversations)} {L('ui.leve.team.peopleYou.closedGroupsAndConversations')}
          </span>
        </div>
        {cares.length > 0 && (
          <div className="lvt-pyou__row">
            <span>{L('ui.leve.team.peopleYou.youLookAfter')}</span>
            <span>{L('ui.leve.team.peopleYou.sentenceTheirOksComeToYou', { sentence: sentence(cares) })}</span>
          </div>
        )}
        {answering.length > 0 && (
          <div className="lvt-pyou__row">
            <span>{L('ui.leve.team.peopleYou.youAnswerFor')}</span>
            <span>{sentence(answering.map((p) => L('ui.leve.team.peopleYou.firstnameUntilDaywords', { firstName: firstName(p.name), dayWords: dayWords(p.delegateUntil!) })))}.</span>
          </div>
        )}
      </div>
      {me.role === 'member' && keepers.length > 0 && <p className="lvt-pyou__note">{L('ui.leve.team.peopleYou.whoeverLooksAfterTucanoChanges', { sentence: sentence(keepers) })}</p>}

      <Cover key={`${me.delegateTo ?? ''}:${me.delegateUntil ?? 0}`} />
    </section>
  )
}

// "Quem responde por mim": pick someone and until when; once set, who it is and "Voltei". `bare`: inside a
// person's detail, which already has the heading.
export function Cover({ bare }: { bare?: boolean } = {}): ReactNode {
  const me = useStore(youPerson)
  const people = useStore((s) => s.people)
  const now = useNow()
  const choices = me ? coverChoices(me, people) : []
  const [to, setTo] = useState('')
  const [until, setUntil] = useState(() => dateInput(Date.now() + 7 * 86_400_000))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!me) return null
  const set = coverOf(me, people, now)
  const picked = choices.find((p) => p.id === to)
  const end = endOfDay(until)
  const ready = !!picked && end > now
  const run = (job: Promise<void>): void => {
    if (busy) return
    setBusy(true)
    setError('')
    job.catch((e: unknown) => setError(errorText(e))).finally(() => setBusy(false))
  }
  return (
    <div className={`lvt-pyou__cover ${bare ? 'lvt-pyou__cover--bare' : ''}`}>
      {bare ? (
        <span className="lvt-psees__note">{L('ui.leve.team.peopleYou.goingToBeAwayPickSomeone')}</span>
      ) : (
        <div className="lvt-pyou__cover-head">
          <h2>{L('ui.leve.team.peopleYou.whoAnswersForMe')}</h2>
          <p>{L('ui.leve.team.peopleYou.goingToBeAwayPickSomeone')}</p>
        </div>
      )}

      {set ? (
        <div className="lvt-pyou__set">
          <PersonFace id={set.by.id} name={set.by.name} size={34} />
          <span className="lvt-pyou__set-text">
            <strong>{L('ui.leve.team.peopleYou.firstnameAnswersForYouUntil', { firstName: firstName(set.by.name), dayWords: dayWords(set.until) })}</strong>
            <span>{L('ui.leve.team.peopleYou.questionsAndTheOksGoToFirstname', { firstName: firstName(set.by.name) })}</span>
          </span>
          <button type="button" className="lvt-pyou__back" disabled={busy} onClick={() => run(setDelegation(null))}>
            {L('ui.leve.team.peopleYou.imBack')}
          </button>
        </div>
      ) : choices.length === 0 ? (
        <span className="lvt-pyou__hint">{L('ui.leve.team.peopleYou.onceSomeoneElseHereSeesThe')}</span>
      ) : (
        <>
          <div className="lvt-pchips" role="radiogroup" aria-label={L('ui.leve.team.peopleYou.whoAnswersForMe')}>
            {choices.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={to === p.id} title={`${p.name} · ${personLine(p)}`} className={`lvt-pchip lvt-pchip--face lvt-pchip--tall ${to === p.id ? 'is-on' : ''}`} onClick={() => setTo(p.id)}>
                <PersonFace id={p.id} name={p.name} size={26} /> {firstName(p.name)}
              </button>
            ))}
          </div>
          <div className="lvt-pyou__when">
            <label className="lv-field">
              <span>{L('ui.leve.team.peopleYou.untilWhen')}</span>
              <input type="date" value={until} min={dateInput(now)} onChange={(e) => setUntil(e.target.value)} />
            </label>
            <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={!ready || busy} onClick={() => ready && run(setDelegation(to, end))}>
              {L('ui.leve.team.peopleYou.save')}
            </button>
          </div>
          <span className="lvt-pyou__hint">
            {ready
              ? L('ui.leve.team.peopleYou.meanwhileFirstnameAnswers', { firstName: firstName(picked.name) })
              : L('ui.leve.team.peopleYou.pickAPersonAndUntilWhen')}
          </span>
        </>
      )}
      {error && <p className="lv-field__bad">{error}</p>}
    </div>
  )
}
