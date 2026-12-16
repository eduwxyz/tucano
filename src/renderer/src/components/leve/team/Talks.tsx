// Conversas, in Leve with a team: the people I talk to and the groups I am in, in one list. A conversation
// with a person is read by the two of us alone; a group, by whoever is in it. In either one a colleague
// (an agent) can be called in. Two sheets live here too: a new conversation with a person, and a new group.
import { useMemo, useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { isTeam, type Conversation } from '../../../../../shared/types'
import { createGroup, navigate, openPair, pairOther, personName, restoreChannel, toast, useStore, channelTitle } from '../../../store'
import { AgentAvatar, Icon } from '../../ui'
import { message as errorText } from '../../Invite'
import { PageHead } from '../Leve'
import { ago, firstLine } from '../leve-data'
import { useNow } from '../hooks'
import { Pick, PersonFace, Sheet, firstName, othersOf, personLine } from './bits'
import { calledMe, groupCount, groupPeople, groupTint, lastAt, lastLine, talksOf } from './talk-data'

export function Talks({ saved = false }: { saved?: boolean }): ReactNode {
  const state = useStore((s) => s)
  const now = useNow()
  const [sheet, setSheet] = useState<'talk' | 'group' | null>(null)
  const { pairs, groups, saved: kept } = useMemo(() => talksOf(state), [state.conversations, state.messages])
  const others = othersOf(state)
  const who = (m: ReturnType<typeof lastLine>): string => {
    if (!m) return ''
    if (m.author.kind === 'agent') return state.agents.find((a) => a.id === (m.author as { id: string }).id)?.name ?? L('ui.leve.team.talks.colleague')
    if (m.author.kind === 'person') return m.author.id === state.you ? L('ui.leve.team.talks.you') : firstName(personName(state, m.author.id))
    return ''
  }
  const said = (c: Conversation): ReactNode => {
    const m = lastLine(state, c)
    return m ? (
      <span className="lvt-talk__last">
        <strong>{who(m)}:</strong> {firstLine(m.text, 120)}
      </span>
    ) : (
      <span className="lvt-talk__last lvt-talk__last--none">{L('ui.leve.team.talks.nothingSaidYet')}</span>
    )
  }
  const side = (c: Conversation): ReactNode => (
    <span className="lvt-talk__side">
      <span className="lvt-talk__when">{lastLine(state, c) ? ago(lastAt(state, c), now) : ''}</span>
      {!!c.unread && (
        <span className="lv-badge" aria-label={L('ui.leve.team.talks.unreadNewMessages', { unread: c.unread })}>
          {c.unread}
        </span>
      )}
    </span>
  )
  const open = (c: Conversation): void => navigate({ kind: 'conversation', id: c.id })

  if (saved)
    return (
      <div className="lv-page lvt-talks">
        <PageHead title={L('ui.leve.team.talks.groupsSetAside')} lead={L('ui.leve.team.talks.onlyYouOpenTheseAgainEverything')} right={<button className="lv-btn" onClick={() => navigate({ kind: 'conversas' })}>{L('ui.leve.team.talks.backToConversations')}</button>} />
        {kept.length ? (
          <section className="lv-card lvt-talk-list" aria-label={L('ui.leve.team.talks.groupsSetAside')}>
            {kept.map((c) => (
              <div key={c.id} className="lvt-talk lvt-talk--static">
                <GroupTile c={c} />
                <span className="lvt-talk__text">
                  <span className="lvt-talk__top">
                    <span className="lvt-talk__name">{channelTitle(c)}</span>
                    {c.topic && <span className="lvt-talk__topic">{c.topic}</span>}
                  </span>
                  {said(c)}
                </span>
                <button
                  className="lv-btn"
                  onClick={() =>
                    void restoreChannel(c.id)
                      .then(() => navigate({ kind: 'conversation', id: c.id }))
                      .catch((e: unknown) => toast(errorText(e)))
                  }
                >
                  {L('ui.leve.team.talks.bringItBack')}
                </button>
              </div>
            ))}
          </section>
        ) : (
          <p className="lv-calm">{L('ui.leve.team.talks.noGroupSetAside')}</p>
        )}
      </div>
    )

  return (
    <div className="lv-page lvt-talks">
      <PageHead
        title={L('ui.leve.team.talks.conversations')}
        lead={L('ui.leve.team.talks.withSomeoneFromTheCompany')}
        right={
          <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => setSheet('talk')}>
            <Icon name="plus" size={15} /> {L('ui.leve.team.talks.newConversation')}
          </button>
        }
      />

      <section className="lv-sec">
        <div className="lvt-sec-head">
          <h2 className="lv-h2">{L('ui.leve.team.talks.people')}</h2>
          <span className="lvt-sec-note">
            <Icon name="lock" size={13} /> {L('ui.leve.team.talks.onlyYouAndTheOtherPerson')}
          </span>
        </div>
        {pairs.length ? (
          <div className="lv-card lvt-talk-list" role="list" aria-label={L('ui.leve.team.talks.conversationsWithAPerson')}>
            {pairs.map((c) => {
              const other = pairOther(state, c)
              const person = state.people.find((p) => p.id === other)
              return (
                <button key={c.id} role="listitem" className="lvt-talk" onClick={() => open(c)}>
                  <PersonFace id={other ?? c.id} size={44} />
                  <span className="lvt-talk__text">
                    <span className="lvt-talk__top">
                      <span className="lvt-talk__name">{other ? personName(state, other) : L('ui.leve.team.talks.someone')}</span>
                      {person && <span className="lvt-talk__topic">{personLine(person)}</span>}
                    </span>
                    {said(c)}
                  </span>
                  {side(c)}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="lv-card lvt-none">
            <span>{others.length ? L('ui.leve.team.talks.youHaventTalkedToAnyoneFrom') : L('ui.leve.team.talks.noOneElseIsHereYetInvite')}</span>
            {others.length > 0 && (
              <button className="lv-btn" onClick={() => setSheet('talk')}>
                {L('ui.leve.team.talks.newConversation')}
              </button>
            )}
          </div>
        )}
      </section>

      <section className="lv-sec">
        <div className="lvt-sec-head">
          <h2 className="lv-h2">{L('ui.leve.team.talks.groups')}</h2>
          <span className="lvt-sec-note">{L('ui.leve.team.talks.whoeverIsInItReadsEverything')}</span>
        </div>
        {groups.length ? (
          <div className="lv-card lvt-talk-list" role="list" aria-label={L('ui.leve.team.talks.yourGroups')}>
            {groups.map((c) => {
              const called = calledMe(state, c)
              return (
                <button key={c.id} role="listitem" className="lvt-talk lvt-talk--group" onClick={() => open(c)}>
                  <GroupTile c={c} />
                  <span className="lvt-talk__text">
                    <span className="lvt-talk__top">
                      <span className="lvt-talk__name">{channelTitle(c)}</span>
                      {c.topic && <span className="lvt-talk__topic">{c.topic}</span>}
                    </span>
                    {said(c)}
                    <span className="lvt-talk__who">
                      <span className="lvt-stack">
                        {groupPeople(c, state.people, 4).map((p) => (
                          <PersonFace key={p} id={p} size={24} />
                        ))}
                      </span>
                      <span className="lvt-agents">
                        {state.agents
                          .filter((a) => c.members.includes(a.id) && isTeam(a))
                          .slice(0, 4)
                          .map((a) => (
                            <AgentAvatar key={a.id} agent={a} size={22} still />
                          ))}
                      </span>
                      <span className="lvt-talk__count">{groupCount(c)}</span>
                      {called && <span className="lvt-called">{L('ui.leve.team.talks.firstnameCalledYou', { firstName: firstName(personName(state, called)) })}</span>}
                    </span>
                  </span>
                  {side(c)}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="lv-card lvt-none">
            <span>{L('ui.leve.team.talks.noGroupYetAGroupBringsPeople')}</span>
            <button className="lv-btn" onClick={() => setSheet('group')}>
              {L('ui.leve.team.talks.makeAGroup')}
            </button>
          </div>
        )}
        <div className="lvt-talks__foot">
          {groups.length > 0 && (
            <button className="lv-btn lv-btn--quiet" onClick={() => setSheet('group')}>
              <Icon name="plus" size={15} /> {L('ui.leve.team.talks.newGroup')}
            </button>
          )}
          {kept.length > 0 && (
            <button className="lv-btn lv-btn--quiet" onClick={() => navigate({ kind: 'conversas', saved: true })}>
              <Icon name="archive" size={15} /> {L('ui.leve.team.talks.groupsSetAsideKeptcount', { keptCount: kept.length })}
            </button>
          )}
        </div>
      </section>

      {sheet === 'talk' && <NewTalk onClose={() => setSheet(null)} onGroup={() => setSheet('group')} />}
      {sheet === 'group' && <NewGroup onClose={() => setSheet(null)} />}
    </div>
  )
}

export function GroupTile({ c, size = 44 }: { c: Conversation; size?: number }): ReactNode {
  return (
    <span className="lvt-tile" aria-hidden style={{ width: size, height: size, ['--lvt-tint' as string]: groupTint(c) }}>
      <Icon name="bubble" size={Math.round(size / 2)} />
    </span>
  )
}

// A new conversation with one person: pick who. More people is a group.
export function NewTalk({ onClose, onGroup }: { onClose: () => void; onGroup: () => void }): ReactNode {
  const state = useStore((s) => s)
  const [q, setQ] = useState('')
  const fold = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const have = new Set(talksOf(state).pairs.map((c) => pairOther(state, c)))
  const found = othersOf(state)
    .filter((p) => !q.trim() || fold(`${p.name} ${personLine(p)}`).includes(fold(q.trim())))
    .sort((a, b) => Number(have.has(b.id)) - Number(have.has(a.id)))
  return (
    <Sheet title={L('ui.leve.team.talks.newConversation')} lead={L('ui.leve.team.talks.pickSomeoneFromTheCompany')} onClose={onClose}>
      <label className="lvt-search">
        <Icon name="search" size={17} />
        <span className="sr-only">{L('ui.leve.team.talks.lookForAPerson')}</span>
        <input autoFocus value={q} placeholder={L('ui.leve.team.talks.searchByNameOrArea')} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="lvt-people">
        {found.map((p) => (
          <button
            key={p.id}
            type="button"
            className="lvt-person"
            onClick={() =>
              void openPair(p.id)
                .then(onClose)
                .catch((e: unknown) => toast(errorText(e)))
            }
          >
            <PersonFace id={p.id} name={p.name} size={36} />
            <span className="lvt-person__text">
              <strong>{p.name}</strong>
              <span>{personLine(p)}</span>
            </span>
            {have.has(p.id) && <span className="lvt-person__note">{L('ui.leve.team.talks.youAlreadyTalk')}</span>}
          </button>
        ))}
        {found.length === 0 && <span className="lvt-people__none">{L('ui.leve.team.talks.noOneByThatNameInTheCompany')}</span>}
      </div>
      <div className="lvt-sheet__foot">
        <span className="lvt-sheet__hint">{L('ui.leve.team.talks.toTalkToMoreThanOnePerson')}</span>
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('ui.leve.team.talks.notNow')}
          </button>
          <button type="button" className="lv-btn lv-btn--tall" onClick={onGroup}>
            {L('ui.leve.team.talks.makeAGroup')}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// A new group: its name, what it is about, who is in it (or the whole company) and its colleagues.
export function NewGroup({ onClose, withPerson }: { onClose: () => void; withPerson?: string }): ReactNode {
  const state = useStore((s) => s)
  const others = othersOf(state)
  const team = state.agents.filter((a) => isTeam(a) && !a.archived)
  const [name, setName] = useState('')
  const [topic, setTopic] = useState('')
  const [everyone, setEveryone] = useState(false)
  const [people, setPeople] = useState<string[]>(withPerson ? [withPerson] : [])
  const [agents, setAgents] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const flip = (list: string[], id: string, on: boolean): string[] => (on ? [...list, id] : list.filter((x) => x !== id))
  const make = (): void => {
    if (!name.trim() || busy) return
    setBusy(true)
    createGroup({ label: name.trim(), ...(topic.trim() ? { topic: topic.trim() } : {}), ...(everyone ? {} : { people }), agentIds: agents })
      .then((id) => {
        onClose()
        navigate({ kind: 'conversation', id })
      })
      .catch((e: unknown) => {
        setError(errorText(e))
        setBusy(false)
      })
  }
  return (
    <Sheet title={L('ui.leve.team.talks.newGroup')} onClose={onClose} wide form={make}>
      <label className="lv-field">
        <span>{L('ui.leve.team.talks.name')}</span>
        <input autoFocus value={name} maxLength={80} placeholder={L('ui.leve.team.talks.eGDecemberFair')} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="lv-field">
        <span>{L('ui.leve.team.talks.subject')}</span>
        <input value={topic} maxLength={200} placeholder={L('ui.leve.team.talks.whatIsItAboutTheColleagues')} onChange={(e) => setTopic(e.target.value)} />
      </label>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.talks.whoIsInIt')}</span>
        <div className="lvt-picks">
          <Pick on={everyone} onChange={setEveryone}>
            <Icon name="users" size={15} /> {L('ui.leve.team.talks.wholeCompany')}
          </Pick>
          {others.map((p) => (
            <Pick key={p.id} on={everyone || people.includes(p.id)} disabled={everyone} onChange={(on) => setPeople(flip(people, p.id, on))}>
              <PersonFace id={p.id} name={p.name} size={22} /> {firstName(p.name)}
            </Pick>
          ))}
        </div>
      </div>
      {team.length > 0 && (
        <div className="lvt-group">
          <span className="lvt-group__label">{L('ui.leve.team.talks.colleagues')}</span>
          <div className="lvt-picks">
            {team.map((a) => (
              <Pick key={a.id} on={agents.includes(a.id)} onChange={(on) => setAgents(flip(agents, a.id, on))}>
                <AgentAvatar agent={a} size={22} still /> {a.name}
              </Pick>
            ))}
          </div>
        </div>
      )}
      <p className="lvt-sheet__hint">
        {everyone
          ? L('ui.leve.team.talks.wholeCompanyReadsWhatIsSaid')
          : L('ui.leve.team.talks.onlyWhoeverIsInItReadsWhat')}
      </p>
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.talks.notNow')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={!name.trim() || busy}>
          {L('ui.leve.team.talks.makeTheGroup')}
        </button>
      </div>
    </Sheet>
  )
}
