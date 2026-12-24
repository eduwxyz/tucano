// A colleague's card in Leve with a team, the two cards a team adds: who looks after the colleague (the
// person their oks go to, changed by whoever looks after the Tucano) and, per kind of action, whose ok it
// waits for: does it alone, asks whoever asked, asks whoever looks after it, or never.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { ActionKind } from '../../../../../shared/actions'
import type { Agent } from '../../../../../shared/types'
import { call } from '../../../rpc'
import { amAdmin, patchAgent, personName, useStore } from '../../../store'
import { Icon } from '../../ui'
import { message as errorText } from '../../Invite'
import { PersonFace, Sheet, personLine, roleWords } from './bits'
import { fold, guardOn, keeperOf, kindWords, LEVE_KINDS, okChoices, okLabel, okForOthers, okMeans, okPatch, okState, type OkState } from './org-data'

// Who looks after this colleague, and (for whoever looks after the Tucano) a way to hand them to someone else.
export function KeeperCard({ agent }: { agent: Agent }): ReactNode {
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const admin = useStore(amAdmin)
  const keeper = keeperOf(agent, people)
  const person = people.find((p) => p.id === keeper)
  const name = useStore((s) => (keeper ? personName(s, keeper) : ''))
  const [picking, setPicking] = useState(false)
  // "Você · Dono", "Financeiro · Trabalha aqui": who they are here.
  const line = person ? [keeper === you ? L('ui.leve.team.keeperCards.you') : person.role !== 'owner' ? person.about.trim() : '', roleWords(person.role)].filter(Boolean).join(' · ') : ''
  return (
    <section className="lv-card lvt-keeper" aria-labelledby="lvt-keeper-title">
      <h2 id="lvt-keeper-title" className="lvt-card__title">
        {L('ui.leve.team.keeperCards.whoLooksAfterIt')}
      </h2>
      <div className="lvt-keeper__who">
        {keeper ? <PersonFace id={keeper} name={name} size={40} /> : null}
        <span className="lvt-keeper__text">
          <strong>{keeper ? name : L('ui.leve.team.keeperCards.noOneYet')}</strong>
          {line && <span>{line}</span>}
        </span>
        {admin && (
          <button type="button" className="lv-btn" aria-haspopup="dialog" onClick={() => setPicking(true)}>
            {L('ui.leve.team.keeperCards.change')}
          </button>
        )}
      </div>
      <span className="lvt-card__note">{L('ui.leve.team.keeperCards.whoeverLooksAfterNameGets', { name: agent.name })}</span>
      {picking && admin && <KeeperSheet agent={agent} keeper={keeper} onClose={() => setPicking(false)} />}
    </section>
  )
}

// Pick the person who looks after a colleague. The engine refuses someone who doesn't see the colleague:
// its own words say so, and what to change first.
function KeeperSheet({ agent, keeper, onClose }: { agent: Agent; keeper?: string; onClose: () => void }): ReactNode {
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const found = [...people].sort((a, b) => a.name.localeCompare(b.name)).filter((p) => !q.trim() || fold(p.name).includes(fold(q.trim())))
  const pick = (owner: string): void => {
    if (busy) return
    if (owner === keeper) return onClose()
    setBusy(true)
    setError('')
    call('setAgentOwner', { id: agent.id, owner })
      .then(onClose)
      .catch((e: unknown) => {
        setError(errorText(e))
        setBusy(false)
      })
  }
  return (
    <Sheet id="lvt-keeper-sheet" title={L('ui.leve.team.keeperCards.whoLooksAfterName', { name: agent.name })} lead={L('ui.leve.team.keeperCards.nameSOksGoToThisPersonFrom', { name: agent.name })} onClose={onClose}>
      <label className="lvt-search">
        <Icon name="search" size={17} />
        <span className="sr-only">{L('ui.leve.team.keeperCards.lookForAPerson')}</span>
        <input autoFocus value={q} placeholder={L('ui.leve.team.keeperCards.searchByName')} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="lvt-people">
        {found.map((p) => (
          <button key={p.id} type="button" className="lvt-person" aria-pressed={p.id === keeper} disabled={busy} onClick={() => pick(p.id)}>
            <PersonFace id={p.id} name={p.name} size={36} />
            <span className="lvt-person__text">
              <strong>{p.id === you ? L('ui.leve.team.keeperCards.nameYou', { name: p.name }) : p.name}</strong>
              <span>{personLine(p)}</span>
            </span>
            {p.id === keeper && <span className="lvt-person__note">{L('ui.leve.team.keeperCards.looksAfterItNow')}</span>}
          </button>
        ))}
        {found.length === 0 && <span className="lvt-people__none">{L('ui.leve.team.keeperCards.noOneByThatNameInTheCompany')}</span>}
      </div>
      {error && (
        <p className="lv-field__bad" role="alert">
          {error}
        </p>
      )}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.keeperCards.notNow')}
        </button>
      </div>
    </Sheet>
  )
}

// One row per kind of action, with what the colleague does about it today. Whoever looks after the Tucano
// changes a row; everyone else reads it.
export function OkRulesCard({ agent }: { agent: Agent }): ReactNode {
  const settings = useStore((s) => s.settings)
  const admin = useStore(amAdmin)
  const mine = useStore((s) => !!s.you && keeperOf(agent, s.people) === s.you)
  const guard = guardOn(agent, settings)
  const set = (kind: ActionKind, next: OkState): void => patchAgent(agent.id, okPatch(kind, next, agent))
  return (
    <section className="lv-card lvt-oks" aria-labelledby="lvt-oks-title">
      <h2 id="lvt-oks-title" className="lvt-card__title">
        {L('ui.leve.team.keeperCards.whenItNeedsAnOk')}
      </h2>
      <span className="lvt-card__note lvt-oks__note">
        {admin
          ? L('ui.leve.team.keeperCards.tapARuleToChangeIt')
          : mine
            ? L('ui.leve.team.keeperCards.onlyWhoeverLooksAfterTucano')
            : L('ui.leve.team.keeperCards.whatNameDoesBeforeEachKind', { name: agent.name })}
      </span>
      {LEVE_KINDS.map((kind) => {
        const state = okState(kind, agent, settings)
        const choices = okChoices(kind)
        // Paying has one answer: a lock, nothing to pick. Unless a rule made elsewhere says otherwise today:
        // then the row shows what is true, and the way back to the one answer.
        const locked = choices.length === 1 && choices[0] === state
        const options = choices.includes(state) ? choices : [state, ...choices]
        return (
          <div key={kind} className="lvt-ok">
            <span className="lvt-ok__text">
              <strong>{kindWords(kind)}</strong>
              <span>{okMeans(kind, state, agent.name, guard, okForOthers(kind, agent, settings))}</span>
            </span>
            {locked ? (
              <span className={`lvt-ok__pill is-${state} is-locked`}>
                <Icon name="lock" size={13} /> {okLabel(state)}
              </span>
            ) : admin ? (
              <span className={`lvt-ok__pill is-${state} is-pick`}>
                {okLabel(state)}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />
                </svg>
                <select aria-label={kindWords(kind)} value={state} onChange={(e) => set(kind, e.target.value as OkState)}>
                  {options.map((o) => (
                    <option key={o} value={o}>
                      {okLabel(o)}
                    </option>
                  ))}
                </select>
              </span>
            ) : (
              <span className={`lvt-ok__pill is-${state}`}>{okLabel(state)}</span>
            )}
          </div>
        )
      })}
    </section>
  )
}
