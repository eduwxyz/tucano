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
    <section className="lv-card lvt-pyou" aria-label={L('Você', 'You')}>
      <div className="lvt-pyou__head">
        <PersonFace id={me.id} name={me.name} size={44} />
        <span className="lvt-pyou__who">
          <strong>{L('Você', 'You')}</strong>
          <span>{[me.name, me.role === 'owner' ? '' : me.about.trim()].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="lvt-ptag">{roleWords(me.role)}</span>
      </div>

      <div className="lvt-pyou__rows">
        <div className="lvt-pyou__row">
          <span>{L('O que você vê', 'What you see')}</span>
          <span>
            {seesWords(me, agents, conversations)} {L('Grupos fechados e conversas, só os que você participa.', 'Closed groups and conversations, only the ones you are in.')}
          </span>
        </div>
        {cares.length > 0 && (
          <div className="lvt-pyou__row">
            <span>{L('Você cuida de', 'You look after')}</span>
            <span>{L(`${sentence(cares)}. Os oks chegam pra você.`, `${sentence(cares)}. Their oks come to you.`)}</span>
          </div>
        )}
        {answering.length > 0 && (
          <div className="lvt-pyou__row">
            <span>{L('Você responde por', 'You answer for')}</span>
            <span>{sentence(answering.map((p) => L(`${firstName(p.name)}, até ${dayWords(p.delegateUntil!)}`, `${firstName(p.name)}, until ${dayWords(p.delegateUntil!)}`)))}.</span>
          </div>
        )}
      </div>
      {me.role === 'member' && keepers.length > 0 && <p className="lvt-pyou__note">{L(`Quem muda isso é quem cuida do Tucano: ${sentence(keepers)}.`, `Whoever looks after Tucano changes this: ${sentence(keepers)}.`)}</p>}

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
        <span className="lvt-psees__note">{L('Vai ficar fora? Escolha alguém pra responder as perguntas e dar os oks no seu lugar.', 'Going to be away? Pick someone to answer the questions and give the oks in your place.')}</span>
      ) : (
        <div className="lvt-pyou__cover-head">
          <h2>{L('Quem responde por mim', 'Who answers for me')}</h2>
          <p>{L('Vai ficar fora? Escolha alguém pra responder as perguntas e dar os oks no seu lugar.', 'Going to be away? Pick someone to answer the questions and give the oks in your place.')}</p>
        </div>
      )}

      {set ? (
        <div className="lvt-pyou__set">
          <PersonFace id={set.by.id} name={set.by.name} size={34} />
          <span className="lvt-pyou__set-text">
            <strong>{L(`${firstName(set.by.name)} responde por você até ${dayWords(set.until)}.`, `${firstName(set.by.name)} answers for you until ${dayWords(set.until)}.`)}</strong>
            <span>{L(`As perguntas e os oks vão pra ${firstName(set.by.name)}.`, `The questions and the oks go to ${firstName(set.by.name)}.`)}</span>
          </span>
          <button type="button" className="lvt-pyou__back" disabled={busy} onClick={() => run(setDelegation(null))}>
            {L('Voltei', "I'm back")}
          </button>
        </div>
      ) : choices.length === 0 ? (
        <span className="lvt-pyou__hint">{L('Quando tiver mais alguém aqui que veja todo o time, dá pra escolher quem responde por você.', 'Once someone else here sees the whole team, you can pick who answers for you.')}</span>
      ) : (
        <>
          <div className="lvt-pchips" role="radiogroup" aria-label={L('Quem responde por mim', 'Who answers for me')}>
            {choices.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={to === p.id} title={`${p.name} · ${personLine(p)}`} className={`lvt-pchip lvt-pchip--face lvt-pchip--tall ${to === p.id ? 'is-on' : ''}`} onClick={() => setTo(p.id)}>
                <PersonFace id={p.id} name={p.name} size={26} /> {firstName(p.name)}
              </button>
            ))}
          </div>
          <div className="lvt-pyou__when">
            <label className="lv-field">
              <span>{L('Até quando', 'Until when')}</span>
              <input type="date" value={until} min={dateInput(now)} onChange={(e) => setUntil(e.target.value)} />
            </label>
            <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={!ready || busy} onClick={() => ready && run(setDelegation(to, end))}>
              {L('Salvar', 'Save')}
            </button>
          </div>
          <span className="lvt-pyou__hint">
            {ready
              ? L(`Nesse período, ${firstName(picked.name)} responde e aprova por você. Você continua vendo tudo o que é seu.`, `Meanwhile ${firstName(picked.name)} answers and approves for you. You still see everything that is yours.`)
              : L('Escolha uma pessoa e até quando.', 'Pick a person and until when.')}
          </span>
        </>
      )}
      {error && <p className="lv-field__bad">{error}</p>}
    </div>
  )
}
