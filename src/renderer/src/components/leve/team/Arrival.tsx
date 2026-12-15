// Início with people coming in. For an owner (or whoever looks after the Tucano) still alone on a server: the
// card that calls the team in, with the company's name while it has none. For whoever invited someone: "<Nome>
// entrou no time", with a way to see them in Pessoas and to say hi. For whoever just came in: their first day,
// who called them and for what, who is here, and three ways to start in the team.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { restricted } from '../../../../../shared/access'
import { isTeam } from '../../../../../shared/types'
import { getState, joinedNoticeSeen, navigate, personName, updateSettings, useInvites, useStore } from '../../../store'
import { AgentAvatar, Icon, type IconName } from '../../ui'
import { askTuca } from '../Home'
import { talkTo } from '../Decide'
import { useInviteFlow } from './InviteSheets'
import { PersonFace, firstName, inviteLine, roleWords } from './bits'
import { waitingInvites, inviteWords } from './people-data'

// "Trabalhe com o seu time aqui": the company's name (asked here while it has none: it goes on the invite and
// on everyone's sidebar) and Chamar alguém. Once an invite waits, it says for whom. Agora não puts it away for
// good (alone on a server on purpose); Pessoas keeps Chamar alguém.
export function LoneTeam({ now }: { now: number }): ReactNode {
  const me = useStore((s) => s.people[0])
  const unnamed = useStore((s) => !s.settings.workspaceLabel?.trim())
  const invites = useInvites()
  const flow = useInviteFlow(invites)
  const [company, setCompany] = useState('')
  const waiting = waitingInvites(invites ?? [], now)
  const call = (): void => {
    if (unnamed && company.trim()) updateSettings({ workspaceLabel: company.trim() })
    flow.call()
  }
  const hide = (): void => updateSettings({ onboarding: { ...(getState().settings.onboarding ?? { done: true }), loneCardHidden: true } })
  // The sheets go beside the card, not in it: the card's light-on-dark words would reach them.
  return (
    <>
      <section className="lvt-h-lone" aria-labelledby="lvt-h-lone-title">
        <div className="lvt-h-lone__text">
          <span className="lvt-h-lone__faces" aria-hidden>
            {me && <PersonFace id={me.id} name={me.name} size={36} />}
            <span className="lvt-h-lone__seat" />
            <span className="lvt-h-lone__seat" />
          </span>
          <h2 id="lvt-h-lone-title">{L('ui.leve.team.arrival.workWithYourTeamHere')}</h2>
          <p>{L('ui.leve.team.arrival.callWhoWorksWithYou')}</p>
          {waiting.length > 0 && (
            <button type="button" className="lvt-h-lone__waiting" onClick={() => navigate({ kind: 'pessoas' })}>
              {L('ui.leve.team.arrival.inviteSentTo', {
                names: waiting.map((i) => inviteWords(i).what).join(', ')
              })}{' '}
              <Icon name="forward" size={13} />
            </button>
          )}
        </div>
        <form
          className="lvt-h-lone__box"
          onSubmit={(e) => {
            e.preventDefault()
            call()
          }}
        >
          {unnamed && (
            <label className="lv-field">
              <span>{L('ui.leve.team.arrival.companyName')}</span>
              <input value={company} maxLength={60} placeholder={L('ui.leve.team.arrival.eGCostaLima')} onChange={(e) => setCompany(e.target.value)} />
            </label>
          )}
          <button type="submit" className="lv-btn lv-btn--go lv-btn--tall">
            <Icon name="plus" size={15} /> {L('ui.leve.team.arrival.inviteSomeone')}
          </button>
          <button type="button" className="lvt-h-lone__later" onClick={hide}>
            {L('ui.invite.notNow')}
          </button>
        </form>
      </section>
      {flow.sheets}
    </>
  )
}

// "<Nome> entrou no time": whoever came in with an invite I made (the inbox keeps it two weeks), the newest
// first, until one of its buttons puts it away.
export function JoinedCards(): ReactNode {
  const joined = useStore((s) => s.inbox.joined)
  const people = useStore((s) => s.people)
  const [gone, setGone] = useState<string[]>([])
  const shown = [...(joined ?? [])]
    .sort((a, b) => b.at - a.at)
    .filter((j) => !gone.includes(j.personId))
    .flatMap((j) => {
      const p = people.find((x) => x.id === j.personId)
      return p ? [{ ...j, person: p }] : []
    })
    .slice(0, 3)
  if (!shown.length) return null
  const dismiss = (id: string): void => {
    setGone((g) => [...g, id])
    void joinedNoticeSeen(id).catch(() => undefined)
  }
  return (
    <div className="lvt-h-joined-list">
      {shown.map(({ person: p, restored }) => (
        <div key={p.id} className="lv-card lvt-h-joined" role="status">
          <span className="lvt-h-joined__face">
            <PersonFace id={p.id} name={p.name} size={44} />
            <span className="lvt-h-joined__dot" aria-hidden />
          </span>
          <span className="lvt-h-joined__text">
            <strong>{restored ? L('ui.leve.team.arrival.nameIsBack', { name: p.name }) : L('ui.leve.team.arrival.nameJoinedTheTeam', { name: p.name })}</strong>
            <span>{inviteLine(p.role === 'admin' ? 'admin' : 'member', p.about, restricted(p))}</span>
          </span>
          <span className="lvt-h-joined__actions">
            <button type="button" className="lv-btn" onClick={() => (dismiss(p.id), navigate({ kind: 'pessoas', id: p.id }))}>
              {L('ui.leve.team.arrival.seeInPeople')}
            </button>
            <button type="button" className="lv-btn lv-btn--go" onClick={() => (dismiss(p.id), talkTo(p.id))}>
              {L('ui.leve.team.arrival.sayHi')}
            </button>
          </span>
        </div>
      ))}
    </div>
  )
}

// The whole of whoever just came in: who called them and for what, how it works here, and who is here.
export function TeamArrival(): ReactNode {
  const guest = useStore((s) => s.settings.onboarding?.guest)
  const names = useStore((s) => ({
    you: s.you,
    people: s.people,
    me: s.me,
    former: s.former
  }))
  const agents = useStore((s) => s.agents.filter((a) => isTeam(a) && !a.archived))
  const others = names.people.filter((p) => p.id !== names.you).sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.name.localeCompare(b.name)))
  const by = guest?.byId ? personName(names, guest.byId) : guest?.by
  const about = guest?.about?.trim().replace(/[.!\s]+$/, '') ?? ''
  const MAX = 3
  return (
    <section className="lvt-h-arrival" aria-labelledby="lvt-h-arrival-title">
      <div className="lvt-h-arrival__main">
        {by && (
          <span className="lvt-h-arrival__by">
            {guest?.byId && <PersonFace id={guest.byId} name={by} size={24} />}
            {about
              ? L('ui.leve.team.arrival.byCalledYouFor', {
                  by: firstName(by),
                  about
                })
              : L('ui.leve.team.arrival.byCalledYou', { by: firstName(by) })}
          </span>
        )}
        <h2 id="lvt-h-arrival-title">{L('ui.leve.team.arrival.hereYouAskAndTheTeamDoes')}</h2>
        <p>{L('ui.leve.team.arrival.writeToTucaYourWay')}</p>
      </div>
      {(others.length > 0 || agents.length > 0) && (
        <div className="lvt-h-arrival__here">
          <span className="lvt-h-arrival__cap">{L('ui.leve.team.arrival.whoIsHere')}</span>
          {others.slice(0, MAX).map((p) => (
            <span key={p.id} className="lvt-h-arrival__row">
              <PersonFace id={p.id} name={p.name} size={26} />
              <span>
                <strong>{p.name}</strong> · {roleWords(p.role)}
              </span>
            </span>
          ))}
          {others.length > MAX && (
            <span className="lvt-h-arrival__more">
              {L('ui.leve.team.arrival.andMorePeople', {
                count: others.length - MAX
              })}
            </span>
          )}
          {agents.length > 0 && (
            <span className="lvt-h-arrival__row">
              <span className="lvt-h-arrival__stack" aria-hidden>
                {agents.slice(0, MAX).map((a) => (
                  <AgentAvatar key={a.id} agent={a} size={26} still />
                ))}
              </span>
              <span>
                <strong>
                  {L('ui.leve.team.arrival.colleagues', {
                    count: agents.length
                  })}
                </strong>{' '}
                ·{' '}
                {agents
                  .slice(0, MAX)
                  .map((a) => a.name)
                  .join(', ')}
                {agents.length > MAX ? '…' : ''}
              </span>
            </span>
          )}
        </div>
      )}
    </section>
  )
}

// The first day of whoever just came in: three ways to start in the team, each one click from the Tuca (or,
// the e-mail and the calendar, from where they are linked).
export function TeamFirstDay(): ReactNode {
  const about = useStore((s) => s.settings.onboarding?.guest?.about?.trim().replace(/[.!\s]+$/, '') ?? '')
  const starts: { t: string; s: string; icon: IconName; go: () => void }[] = [
    {
      t: L('ui.leve.team.arrival.introduceMeToTheTeam'),
      s: L('ui.leve.team.arrival.whoEachColleagueIs'),
      icon: 'users',
      go: () => void askTuca(L('ui.leve.team.arrival.introduceMeToTheTeamAsk'))
    },
    {
      t: L('ui.leve.team.arrival.whatIsOpenInMyArea'),
      s: about ? L('ui.leve.team.arrival.gathersWhatExistsAbout', { about }) : L('ui.leve.team.arrival.gathersWhatExistsAboutYourArea'),
      icon: 'folder',
      go: () => void askTuca(about ? L('ui.leve.team.arrival.whatIsOpenInMyAreaAsk', { about }) : L('ui.leve.team.arrival.whatIsOpenInTheTeamAsk'))
    },
    {
      t: L('ui.leve.team.arrival.linkMyEmailAndCalendar'),
      s: L('ui.leve.team.arrival.forTheTeamToHelp'),
      icon: 'mail',
      go: () => navigate({ kind: 'connectors', mine: true })
    }
  ]
  return (
    <section className="lv-sec lv-first">
      <h2 className="lv-h2">{L('ui.leve.team.arrival.toStartInTheTeam')}</h2>
      <div className="lv-starts">
        {starts.map((x) => (
          <button key={x.t} className="lv-card lv-start" onClick={x.go}>
            <span className="lv-start__icon">
              <Icon name={x.icon} size={18} />
            </span>
            <strong>{x.t}</strong>
            <span className="lv-start__sub">{x.s}</span>
            <span className="lv-start__go">
              {L('ui.leve.home.start')} <Icon name="forward" size={13} />
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
