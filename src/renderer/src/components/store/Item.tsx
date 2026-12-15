// One item of the Loja: an agent or a team. Who comes, how the work goes, what has to be connected
// for it to work and what stays with the person. Adding goes through the review (Review.tsx), from
// the buttons here; "Levar só …" opens it with that one agent picked.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { STORE_SERVICES, type StoreAgent, type StoreItem } from '../../../../shared/store'
import { freeEntry, servedBy, storeNeeds } from '../../../../shared/store-plan'
import { describeSchedule } from '../../../../shared/types'
import { amAdmin, navigate, useStore } from '../../store'
import { RoutinePrompt } from '../RoutinePrompt'
import { Icon } from '../ui'
import { Report } from './Community'
import { accessLabel, Badges, Face, Lineup, ServiceIcon } from './parts'
import { StoreReview } from './Review'
import { agentsCount, lowerFirst, routinesOf, teamOf } from './words'

export function StoreItemPage({ item }: { item: StoreItem }): ReactNode {
  const team = item.kind === 'team'
  const solo = item.agents[0]!
  const admin = useStore(amAdmin)
  // The review, open on these handles (a team's whole, or the one taken alone); null: closed.
  const [review, setReview] = useState<string[] | null>(null)
  const add = (): void => setReview(item.agents.map((a) => a.handle))
  const cta = team ? L('ui.store.item.setUpThisTeam') : L('ui.store.item.addName', { name: solo.name })
  const byHandle = (h: string): StoreAgent | undefined => item.agents.find((a) => a.handle === h)
  const routines = routinesOf(item.agents)
  const also = teamOf(item)
  return (
    <div className="lj-page lj-item">
      <button type="button" className="lj-crumb" onClick={() => navigate({ kind: 'store', ...(team ? { tab: 'teams' as const } : {}) })}>
        <Icon name="chevronBack" size={14} />
        {L('ui.store.item.store')}
      </button>

      <section className={`lj-cover lj-t-${item.tint} lj-hero`}>
        <div className="lj-hero__text">
          <span className="lj-cover__eyebrow">{item.official === false
            ? (team ? L('ui.store.community.team', { title: item.title() }) : L('ui.store.community.agent', { title: item.title() }))
            : (team ? L('ui.store.item.titleOfficialTucanoTeam', { title: item.title() }) : L('ui.store.item.agentMadeByTucano'))}</span>
          <h1 className="lj-cover__title">{item.headline()}</h1>
          <p className="lj-cover__text">{item.about()}</p>
          <Badges item={item} />
          <div className="lj-hero__act">
            <button type="button" className="lj-cta lj-cta--ink" disabled={!admin} onClick={add}>
              {cta}
            </button>
            <span>{admin ? (team ? L('ui.store.item.freeYouReviewEverythingBefore') : L('ui.store.item.freeYouReviewBeforeCreating')) : L('ui.store.item.freeOnlyAnAdminAddsAgents')}</span>
          </div>
        </div>
        <Lineup agents={item.agents} size={team ? 92 : 148} />
      </section>

      <div className="lj-cols">
        <div className="lj-cols__main">
          {item.steps.length > 0 && (
            <section className="lj-sec">
              <h2 className="lj-h2">{team ? stepsHeading(item) : L('ui.store.item.howItWorks')}</h2>
              <div className={`lj-tl ${team ? 'lj-tl--team' : ''}`}>
                {item.steps.map((s, i) => {
                  const who = byHandle(s.agent)
                  return (
                    <div key={i} className="lj-tl__row">
                      {s.when ? <span className={`lj-day lj-t-${item.tint}`}>{s.when()}</span> : <span className={`lj-num lj-t-${item.tint}`}>{i + 1}</span>}
                      {team && who && <Face agent={who} size={32} still />}
                      <div className="lj-tl__text">
                        <b>{s.title()}</b>
                        <p>{s.text()}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              {routines > 0 && <p className="lj-note">{routinesNote(item)}</p>}
            </section>
          )}

          {team && (
            <section className="lj-sec">
              <div className="lj-sec__head">
                <h2 className="lj-h2">{L('ui.store.item.whosWho')}</h2>
                <p>{L('ui.store.item.dontNeedTheWholeTeamEach')}</p>
              </div>
              <div className="lj-whos">
                {item.agents.map((a) => (
                  <div key={a.handle} className="lj-who">
                    <div className="lj-who__head">
                      <Face agent={a} size={48} still />
                      <div>
                        <b>{a.name}</b>
                        <small>{a.role()}</small>
                      </div>
                    </div>
                    <p>{a.does()}</p>
                    <div className="lj-who__foot">
                      {a.keeps() && <span className={`tag ${a.asks ? 'tag--warn' : ''}`}>{a.keeps()}</span>}
                      {admin && (
                        <button type="button" className="lj-link" onClick={() => setReview([a.handle])}>
                          {L('ui.store.item.takeOnlyName', { name: a.name })}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {!team && <Instructions text={solo.instructions()} />}
          {item.version !== undefined && (team || routines > 0) && item.agents.map((a) => (
            <section key={a.handle} className="lj-sec lj-sec--tight">
              {team && <><h2 className="lj-h2">{a.name}</h2><Instructions text={a.instructions()} /></>}
              {a.routines.map((r, i) => (
                <details key={i} className="lj-instr">
                  <summary>{r.name()} · {describeSchedule(r.schedule)}</summary>
                  <p className="lj-instr__text">{r.prompt()}</p>
                </details>
              ))}
            </section>
          ))}

          <Tasks item={item} />

          {also && (
            <section className="lj-sec lj-sec--tight">
              <h2 className="lj-h2">{L('ui.store.item.alsoComesInATeam')}</h2>
              <button type="button" className="lj-solo" onClick={() => navigate({ kind: 'store', item: also.id })}>
                <span className="lj-solo__faces" aria-hidden="true">
                  {also.agents.map((a) => (
                    <Face key={a.handle} agent={a} size={36} still />
                  ))}
                </span>
                <span>
                  <b>
                    {also.title()} · {also.headline()}
                  </b>
                  <small>
                    {also.pitch()} {agentsCount(also.agents.length)}.
                  </small>
                </span>
              </button>
            </section>
          )}
        </div>

        <aside className="lj-cols__side">
          <Needs item={item} />
          <div className="lj-box">
            <h2>{L('ui.store.item.staysWithYou')}</h2>
            {keeps(item).map((line) => (
              <div key={line} className="lj-keep">
                <Icon name="check" size={16} />
                <span>{line}</span>
              </div>
            ))}
          </div>
          <button type="button" className="lj-cta lj-cta--primary lj-cta--wide" disabled={!admin} onClick={add}>
            {cta}
          </button>
          {item.version !== undefined && <Report slug={item.id} />}
        </aside>
      </div>

      {review && <StoreReview key={review.join()} item={item} picked={review} onClose={() => setReview(null)} />}
    </div>
  )
}

// Over a team's steps: the stretch of time they fill, as the item says it; none said, no stretch is named.
const stepsHeading = (item: StoreItem): string =>
  item.rhythm === 'week' ? L('ui.store.item.weekWithThisTeam') : item.rhythm === 'month' ? L('ui.store.item.monthWithThisTeam') : L('ui.store.item.howThisTeamWorks')

// Under the steps: the routines that come, said from the data. Whether they arrive on is the person's
// to say in the review (and only those whose agent has everything connected can), so nothing here
// promises either way.
function routinesNote(item: StoreItem): string {
  const all = item.agents.flatMap((a) => a.routines)
  const when = (i: number): string => lowerFirst(describeSchedule(all[i]!.schedule))
  const one = L('ui.store.item.youChooseInTheReviewWhether')
  const many = L('ui.store.item.youChooseInTheReviewWhether2')
  if (item.kind === 'team') {
    if (all.length === 1) return L('ui.store.item.itComesWith1RoutineOne', { one })
    const each = item.agents.every((a) => a.routines.length === 1)
    return L('ui.store.item.thereAreAllcountRoutines', { allCount: all.length, hasEach: !!each, many })
  }
  if (all.length === 1) return L('ui.store.item.comesWith1RoutineNameWhen', { name: all[0]!.name(), when: when(0), one })
  const list = all.map((r, i) => `“${r.name()}” (${when(i)})`).join(', ')
  return L('ui.store.item.comesWithAllcountRoutines', { allCount: all.length, list, many })
}

// What the design promises on every item, said for what this one has.
function keeps(item: StoreItem): string[] {
  const team = item.kind === 'team'
  const routines = routinesOf(item.agents)
  return [
    ...(storeNeeds(item.agents).some((n) => n.service === 'email') ? [L('ui.store.item.noEmailGoesOutWithoutYour')] : []),
    ...(routines > 1 ? [L('ui.store.item.youChooseWhetherTheRoutines')] : routines === 1 ? [L('ui.store.item.youChooseWhetherTheRoutine')] : []),
    L('ui.store.item.noneOfYourAccountsComesConnected'),
    team ? L('ui.store.item.youChangeTheNameInstructions') : L('ui.store.item.youChangeTheNameInstructions2')
  ]
}

// What an agent's item arrives with, as it is: the first lines, and the rest on "Ver tudo" (the app's
// own way of showing a long text, RoutinePrompt).
function Instructions({ text }: { text: string }): ReactNode {
  return (
    <section className="lj-sec lj-sec--tight">
      <div className="lj-sec__head">
        <h2 className="lj-h2">{L('ui.store.item.instructions')}</h2>
        <p>{L('ui.store.item.thisIsWhatArrivesInYourTucano')}</p>
      </div>
      <div className="lj-instr">
        <RoutinePrompt text={text} className="lj-instr__text" buttonClass="lj-link" lines={4} perLine={110} />
      </div>
    </section>
  )
}

// Requests to try: an agent's own, or the first of each one of a team. The first goes into the message
// box when the item is added (Review.tsx).
function Tasks({ item }: { item: StoreItem }): ReactNode {
  const team = item.kind === 'team'
  const asks = team ? item.agents.flatMap((a) => (a.tasks[0] ? [{ a, task: a.tasks[0] }] : [])) : item.agents[0]!.tasks.map((task) => ({ a: item.agents[0]!, task }))
  if (!asks.length) return null
  return (
    <section className="lj-sec lj-sec--tight">
      <div className="lj-sec__head">
        <h2 className="lj-h2">{L('ui.store.item.toTryOnTheFirstDay')}</h2>
        <p>{team && item.channel ? L('ui.store.item.firstOneArrivesWrittenIn') : L('ui.store.item.firstOneArrivesWrittenIn2')}</p>
      </div>
      {asks.map(({ a, task }, i) => (
        <div key={i} className="lj-say">
          @{a.name}, {task()}
        </div>
      ))}
    </section>
  )
}

// "Pra funcionar": each service the item needs, by what it is for, and whether a connector here serves it already.
function Needs({ item }: { item: StoreItem }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const needs = storeNeeds(item.agents)
  return (
    <div className="lj-box">
      <h2>{L('ui.store.item.toWork')}</h2>
      {needs.map((n) => {
        const here = servedBy(n.service, connectors)
        // Nothing here serves it, but a connector with no sign-in does: the Loja adds it when the agent comes.
        const free = here.length ? undefined : freeEntry(n.service)
        return (
          <div key={n.service} className="lj-svc">
            <ServiceIcon service={n.service} />
            <div className="lj-svc__text">
              <div className="lj-svc__name">
                <b>{STORE_SERVICES[n.service].name()}</b>
                <span className={`tag ${here.length || free ? 'tag--ok' : ''}`} title={here.map((c) => c.name).join(', ') || undefined}>
                  {here.length ? L('ui.store.item.connectedHere') : free ? L('ui.store.item.noSignIn') : L('ui.store.item.notConnected')}
                </span>
              </div>
              <small>{item.version !== undefined ? [accessLabel(n.level), n.why()].filter(Boolean).join(' · ') : n.why()}</small>
            </div>
          </div>
        )
      })}
      {item.agents.some((a) => a.computer) && (
        <div className="lj-svc">
          <span className="lj-svc__ic" aria-hidden="true">
            <Icon name="laptop" size={18} />
          </span>
          <div className="lj-svc__text">
            <b>{L('ui.store.item.computerOfItsOwn')}</b>
            <small>{L('ui.store.item.turnsOnByItselfALinuxIsolated')}</small>
          </div>
        </div>
      )}
      <p className="lj-box__note">
        {needs.length
          ? L('ui.store.item.eachServiceComesInWithYour')
          : item.agents.some((a) => a.web !== false)
            ? L('ui.store.item.nothingToConnectItWorksWith')
            : L('ui.store.item.nothingToConnect')}
      </p>
    </div>
  )
}
