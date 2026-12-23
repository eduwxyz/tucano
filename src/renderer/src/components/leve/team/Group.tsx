// A conversation between people, in Leve: a group (people and colleagues together) or two people alone.
// The messages and the field are the same as everywhere; around them, who is here, who reads it, the
// group's routines, and the replies to one message on the side. Its sheets: the group's settings, who
// is in it, leaving it (and who looks after it next) and setting it aside.
import { useEffect, useState, type ReactNode } from 'react'
import { L, tagOf } from '../../../../../shared/lang'
import { isTeam, type Agent, type Conversation } from '../../../../../shared/types'
import {
  canEditChannel,
  channelTitle,
  conversationIndex,
  keepsChannel,
  leaveChannel,
  loadThread,
  markRead,
  messageById,
  navigate,
  openPanel,
  pairOther,
  passChannel,
  personName,
  renameChannel,
  repliesOf,
  restoreChannel,
  seeThread,
  setChannelDefaultAgent,
  setChannelMembers,
  setChannelPeople,
  setThreads,
  setTopic,
  timelineOf,
  toast,
  chatWith,
  mentionsOnly,
  useStore,
  watchRoutine
} from '../../../store'
import { AgentAvatar, Icon } from '../../ui'
import { ChannelDefaultAgent } from '../../ChannelDefaultAgent'
import { Composer, MessageList, MessageRow } from '../../Conversation'
import { message as errorText } from '../../Invite'
import { scheduleWords } from '../../routines-view'
import { Toggle } from '../../Pages'
import { Back } from '../Leve'
import { Choice, Pick, PersonFace, Sheet, firstName, othersOf, personLine } from './bits'
import { NewGroup } from './Talks'
import { groupPeople, longestIn } from './talk-data'

type SheetKind = 'settings' | 'people' | 'leave' | 'pass' | 'group' | null

export function GroupTalk({ id, focus }: { id: string; focus?: string }): ReactNode {
  const conv = useStore((s) => s.conversations.find((c) => c.id === id))
  const state = useStore((s) => s)
  const timeline = useStore((s) => timelineOf(s, id))
  // The index, not its Map: the store compares a Map as always equal, and a reply that came in wouldn't show under its message.
  const { replies } = useStore((s) => conversationIndex(s, id))
  const thread = useStore((s) => (s.panel?.kind === 'thread' ? s.panel.id : undefined))
  const [side, setSide] = useState(true)
  const [sheet, setSheet] = useState<SheetKind>(null)
  const calledOnly = useStore(mentionsOnly) // with more than one person, a colleague acts only when @'d
  const count = useStore((s) => (s.messages[id] ?? []).length)
  useEffect(() => markRead(id), [id, count])
  // The replies on the side belong to the conversation that opened them.
  useEffect(() => () => openPanel(null), [id])
  if (!conv)
    return (
      <div className="lv-page lv-narrow">
        <Back to={{ kind: 'conversas' }} label={L('ui.leve.team.group.conversations')} />
        <p className="lv-calm">{L('ui.leve.team.group.thisConversationNoLonger')}</p>
      </div>
    )
  const other = conv.pair ? pairOther(state, conv) : undefined
  const otherPerson = state.people.find((p) => p.id === other)
  const members = state.agents.filter((a) => conv.members.includes(a.id) && isTeam(a))
  const keeper = keepsChannel(state, conv)
  const mayEdit = canEditChannel(state, conv)
  const people = groupPeople(conv, state.people)
  const title = conv.pair ? (other ? personName(state, other) : L('ui.leve.team.group.someone')) : channelTitle(conv)
  const threadHere = thread && messageById(state, thread, id) ? thread : undefined
  const hint = conv.pair
    ? L('ui.leve.team.group.onlyTheTwoOfYouReadItType')
    : conv.people
      ? L('ui.leve.team.group.onlyWhoeverIsInItReadsWhat')
      : L('ui.leve.team.group.wholeCompanyReadsWhatIsSaid')

  return (
    <div className={`lv-chat lvt-group-page ${side || threadHere ? 'has-side' : ''}`}>
      <header className="lv-chat__head lvt-ghead">
        <Back to={{ kind: 'conversas' }} label={L('ui.leve.team.group.conversations')} />
        {conv.pair && other && <PersonFace id={other} size={36} />}
        <div className="lvt-ghead__title">
          <h1>{title}</h1>
          <span>{conv.pair ? (otherPerson ? personLine(otherPerson) : '') : conv.topic}</span>
        </div>
        {conv.pair ? (
          <span className="lvt-lockline">
            <Icon name="lock" size={13} /> {L('ui.leve.team.group.onlyTheTwoOfYouReadIt')}
          </span>
        ) : (
          <>
            <span className="lvt-stack" aria-hidden>
              {people.slice(0, 5).map((p) => (
                <PersonFace key={p} id={p} size={26} />
              ))}
            </span>
            <button className="lv-btn" aria-pressed={side} onClick={() => setSide(!side)}>
              <Icon name="users" size={16} /> {L('ui.leve.team.group.whosHere')}
            </button>
          </>
        )}
      </header>

      <div className="lvt-gbody">
        <div className="lvt-gmain">
          {conv.archived ? (
            <div className="lvt-banner">
              <span className="lvt-banner__icon" aria-hidden>
                <Icon name="archive" size={20} />
              </span>
              <div className="lvt-banner__text">
                <h2>{L('ui.leve.team.group.thisGroupIsSetAside')}</h2>
                <span>{L('ui.leve.team.group.itsColleaguesAndRoutines')}</span>
              </div>
              <button className="lv-btn lv-btn--go" onClick={() => void restoreChannel(id).catch((e: unknown) => toast(errorText(e)))}>
                {L('ui.leve.team.group.bringItBack')}
              </button>
            </div>
          ) : (
            keeper && conv.people && conv.keptAt && <KeeperBanner conv={conv} onPass={() => setSheet('pass')} />
          )}
          <div className="lv-chat__body">
            <MessageList messages={timeline} replies={replies} conversationId={id} focus={focus} empty={false} />
          </div>
          {!conv.archived && (
            <div className="lv-chat__compose lvt-compose">
              <Composer conversationId={id} members={members} placeholder={conv.pair ? L('ui.leve.team.group.writeToFirstname', { firstName: firstName(title) }) : calledOnly ? L('ui.leve.team.group.writeToTheGroupToHaveAColleague') : L('ui.leve.team.group.writeToTheGroup')} plain />
              <span className="lvt-compose__hint">{hint}</span>
            </div>
          )}
        </div>

        {threadHere ? (
          <Replies conv={conv} rootId={threadHere} members={members} />
        ) : (
          side &&
          (conv.pair ? (
            <PairSide conv={conv} other={other} members={members} onGroup={() => setSheet('group')} />
          ) : (
            <GroupSide conv={conv} people={people} members={members} mayEdit={mayEdit} keeper={keeper} open={setSheet} />
          ))
        )}
      </div>

      {sheet === 'settings' && <GroupSettings conv={conv} onClose={() => setSheet(null)} onLeave={() => setSheet('leave')} />}
      {sheet === 'people' && <GroupPeople conv={conv} onClose={() => setSheet(null)} />}
      {sheet === 'leave' && <LeaveGroup conv={conv} onClose={() => setSheet(null)} />}
      {sheet === 'pass' && <LeaveGroup conv={conv} pass onClose={() => setSheet(null)} />}
      {sheet === 'group' && <NewGroup onClose={() => setSheet(null)} {...(other ? { withPerson: other } : {})} />}
    </div>
  )
}

// A group that just became mine to look after (someone left, or passed it on): said once, until I say I saw it.
function KeeperBanner({ conv, onPass }: { conv: Conversation; onPass: () => void }): ReactNode {
  const key = `tucano.leve.kept.${conv.id}`
  const [seen, setSeen] = useState(() => {
    try {
      return Number(localStorage.getItem(key) ?? 0)
    } catch {
      return 0
    }
  })
  if (!conv.keptAt || seen >= conv.keptAt) return null
  const ok = (): void => {
    try {
      localStorage.setItem(key, String(conv.keptAt))
    } catch {
      /* a page that keeps nothing still closes it */
    }
    setSeen(conv.keptAt!)
  }
  const others = (conv.people?.length ?? 0) > 1
  return (
    <section className="lvt-banner" aria-labelledby="lvt-keeper">
      <span className="lvt-banner__icon" aria-hidden>
        <Icon name="user" size={20} />
      </span>
      <div className="lvt-banner__text">
        <h2 id="lvt-keeper">{L('ui.leve.team.group.youLookAfterThisGroupNow')}</h2>
        <span>{others ? L('ui.leve.team.group.youAddAndRemovePeopleAnd') : L('ui.leve.team.group.youAddAndRemovePeopleAnd2')}</span>
      </div>
      <div className="lvt-banner__actions">
        {others && (
          <button className="lv-btn" onClick={onPass}>
            {L('ui.leve.team.group.passItToSomeoneElse')}
          </button>
        )}
        <button className="lv-btn lv-btn--go" onClick={ok}>
          {L('ui.leve.team.group.gotIt')}
        </button>
      </div>
    </section>
  )
}

function GroupSide({ conv, people, members, mayEdit, keeper, open }: { conv: Conversation; people: string[]; members: Agent[]; mayEdit: boolean; keeper: boolean; open: (s: SheetKind) => void }): ReactNode {
  const state = useStore((s) => s)
  const routines = state.routines.filter((r) => r.conversationId === conv.id)
  const keptBy = conv.createdBy ?? state.people.find((p) => p.role === 'owner')?.id
  return (
    <aside className="lvt-gside" aria-label={L('ui.leve.team.group.whosHere')}>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('ui.leve.team.group.whosHere')}</h2>
        <div className="lvt-list">
          <span className="lvt-list__head">{conv.people ? L('ui.leve.team.group.peoplePeoplecount', { peopleCount: people.length }) : L('ui.leve.team.group.peopleTheWholeCompany')}</span>
          {people.map((p) => {
            const person = state.people.find((x) => x.id === p)
            return (
              <div key={p} className="lvt-list__row">
                <PersonFace id={p} size={28} />
                <span className="lvt-list__text">
                  <span>{p === state.you ? L('ui.leve.team.group.you') : firstName(personName(state, p))}</span>
                  {person && p !== state.you && <small>{personLine(person)}</small>}
                </span>
                {conv.people && p === keptBy && <span className="lvt-tag">{L('ui.leve.team.group.looksAfterIt')}</span>}
              </div>
            )
          })}
        </div>
        <div className="lvt-list">
          <span className="lvt-list__head">{L('ui.leve.team.group.colleaguesMemberscount', { membersCount: members.length })}</span>
          {members.map((a) => (
            <button key={a.id} className="lvt-list__row lvt-list__row--go" onClick={() => chatWith(a.id)}>
              <AgentAvatar agent={a} size={28} still />
              <span className="lvt-list__text">
                <span>{a.name}</span>
                {a.role && <small>{a.role}</small>}
              </span>
            </button>
          ))}
          {members.length === 0 && <span className="lvt-list__none">{L('ui.leve.team.group.noColleagueInThisGroupYet')}</span>}
        </div>
        <span className="lvt-card__note">{conv.people ? L('ui.leve.team.group.onlyWhoeverIsHereReadsThis') : L('ui.leve.team.group.wholeCompanyReadsThisGroup')}</span>
        {mayEdit && (
          <button className="lv-btn lvt-wide" onClick={() => open('people')}>
            {L('ui.leve.team.group.addSomeone')}
          </button>
        )}
        {mayEdit && (
          <button className="lv-btn lvt-wide" onClick={() => open('settings')}>
            {L('ui.leve.team.group.groupSettings')}
          </button>
        )}
        {conv.people && !keeper && (
          <button className="lv-btn lv-btn--quiet lvt-wide lvt-leave" onClick={() => open('leave')}>
            {L('ui.leve.team.group.leaveTheGroup')}
          </button>
        )}
      </section>

      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('ui.leve.team.group.groupsRoutines')}</h2>
        {routines.length === 0 && <span className="lvt-card__note">{L('ui.leve.team.group.noRoutineHereYetAskAColleague')}</span>}
        {routines.map((r) => {
          const who = state.agents.find((a) => a.id === r.agentId)
          const mine = r.scope !== 'channel' && r.owner === state.you
          const watching = !!r.watchers?.includes(state.you)
          return (
            <div key={r.id} className="lvt-routine">
              <button className="lvt-routine__what" onClick={() => navigate({ kind: 'rotina', id: r.id })}>
                <small>{scheduleWords(r.schedule)}</small>
                <span>{who ? `${who.name}: ${r.name}` : r.name}</span>
              </button>
              {r.scope === 'channel' ? (
                <label className="lvt-routine__watch">
                  <span>{L('ui.leve.team.group.tellMe')}</span>
                  <Toggle on={watching} onChange={(on) => watchRoutine(r.id, on)} label={L('ui.leve.team.group.tellMe')} />
                </label>
              ) : (
                <small className="lvt-routine__note">{mine ? L('ui.leve.team.group.itIsYoursItTellsOnlyYou') : L('ui.leve.team.group.itIsSomeoneElsesInTheGroup')}</small>
              )}
            </div>
          )
        })}
      </section>
    </aside>
  )
}

function PairSide({ conv, other, members, onGroup }: { conv: Conversation; other?: string; members: Agent[]; onGroup: () => void }): ReactNode {
  const state = useStore((s) => s)
  const name = other ? firstName(personName(state, other)) : L('ui.leve.team.group.otherPerson')
  void conv
  return (
    <aside className="lvt-gside" aria-label={L('ui.leve.team.group.aboutThisConversation')}>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('ui.leve.team.group.whoReadsThisConversation')}</h2>
        <div className="lvt-list">
          <div className="lvt-list__row">
            <PersonFace id={state.you} size={28} />
            <span className="lvt-list__text">
              <span>{L('ui.leve.team.group.you')}</span>
            </span>
          </div>
          {other && (
            <div className="lvt-list__row">
              <PersonFace id={other} size={28} />
              <span className="lvt-list__text">
                <span>{name}</span>
              </span>
            </div>
          )}
        </div>
        <span className="lvt-card__note">{L('ui.leve.team.group.inTucanoNoOneElseOpensThis')}</span>
      </section>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('ui.leve.team.group.whenYouCallAColleagueIn')}</h2>
        <span className="lvt-card__note">{L('ui.leve.team.group.theyReadThisConversation')}</span>
        {members.length > 0 && (
          <div className="lvt-agents lvt-agents--wrap">
            {members.slice(0, 6).map((a) => (
              <span key={a.id} className="lvt-agent-chip">
                <AgentAvatar agent={a} size={20} still /> {a.name}
              </span>
            ))}
          </div>
        )}
        {members.length === 0 && <span className="lvt-card__note">{L('ui.leve.team.group.youTwoHaveNoColleagueInCommon')}</span>}
      </section>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('ui.leve.team.group.needMorePeople')}</h2>
        <span className="lvt-card__note">{L('ui.leve.team.group.thisConversationIsAlways')}</span>
        <button className="lv-btn lvt-wide" onClick={onGroup}>
          {L('ui.leve.team.group.makeAGroupWithName', { name })}
        </button>
      </section>
    </aside>
  )
}

// The replies to one message, on the side: the message, what was answered, and a field to answer.
function Replies({ conv, rootId, members }: { conv: Conversation; rootId: string; members: Agent[] }): ReactNode {
  const target = useStore((s) => s.panel?.kind === 'thread' ? s.panel : null)
  const root = useStore((s) => messageById(s, rootId, conv.id))
  const replies = useStore((s) => repliesOf(s, conv.id, rootId))
  const calledOnly = useStore(mentionsOnly)
  const latest = replies.at(-1)?.at
  useEffect(() => {
    if (!root) void loadThread(rootId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootId, !root])
  useEffect(() => {
    seeThread(rootId)
    return () => seeThread(rootId)
  }, [rootId, latest])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.lv-sheet, .mention-menu, .lightbox')) openPanel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <aside className="lvt-gside lvt-replies" aria-label={L('ui.leve.team.group.replies')}>
      <header className="lvt-replies__head">
        <h2 className="lvt-card__title">{L('ui.leve.team.group.replies')}</h2>
        <button className="lv-round" aria-label={L('ui.leve.team.group.closeTheReplies')} onClick={() => openPanel(null)}>
          <Icon name="x" size={15} />
        </button>
      </header>
      <div className="lvt-replies__body lv-chat">
        <MessageList
          key={rootId} rootId={rootId} focus={target?.focus} focusKey={target?.token}
          messages={replies}
          conversationId={conv.id}
          lead={
            root && (
              <div className="lvt-replies__root">
                <MessageRow message={root} grouped={false} />
              </div>
            )
          }
        />
      </div>
      <div className="lvt-replies__compose">
        <Composer conversationId={conv.id} threadId={rootId} members={members} placeholder={L('ui.leve.team.group.replyToThisMessage')} plain />
        <span className="lvt-compose__hint">
          {conv.pair
            ? L('ui.leve.team.group.onlyTheTwoOfYouReadItAColleague')
            : calledOnly && !conv.threads
              ? L('ui.leve.team.group.wholeGroupCanReadItAColleague')
              : L('ui.leve.team.group.wholeGroupCanReadItAColleague2')}
        </span>
      </div>
    </aside>
  )
}

// ---------- the sheets ----------

function GroupSettings({ conv, onClose, onLeave }: { conv: Conversation; onClose: () => void; onLeave: () => void }): ReactNode {
  const [name, setName] = useState(channelTitle(conv))
  const [topic, setTopicText] = useState(conv.topic ?? '')
  const [defaultAgent, setDefaultAgent] = useState<string | null>()
  const [way, setWay] = useState<'chat' | 'each'>(conv.threads ? 'each' : 'chat')
  const calledOnly = useStore(mentionsOnly)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = (): void => {
    if (!name.trim() || busy) return
    setBusy(true)
    const jobs: Promise<void>[] = []
    if (name.trim() !== channelTitle(conv)) jobs.push(renameChannel(conv.id, '', name.trim()))
    if (topic.trim() !== (conv.topic ?? '')) jobs.push(setTopic(conv.id, topic.trim()))
    if ((way === 'each') !== !!conv.threads) jobs.push(setThreads(conv.id, way === 'each'))
    if (!calledOnly && defaultAgent !== undefined && defaultAgent !== (conv.defaultAgentId ?? null)) jobs.push(setChannelDefaultAgent(conv.id, defaultAgent))
    Promise.all(jobs)
      .then(onClose)
      .catch((e: unknown) => {
        setError(errorText(e))
        setBusy(false)
      })
  }
  return (
    <Sheet title={L('ui.leve.team.group.groupSettings')} onClose={onClose} wide form={save}>
      <label className="lv-field">
        <span>{L('ui.leve.team.group.name')}</span>
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="lv-field">
        <span>{L('ui.leve.team.group.whatTheGroupIsAbout')}</span>
        <input value={topic} maxLength={200} onChange={(e) => setTopicText(e.target.value)} />
      </label>
      {!calledOnly && <ChannelDefaultAgent conv={conv} value={defaultAgent} onChange={setDefaultAgent} />}
      {calledOnly ? (
        <div className="lvt-group">
          <span className="lvt-group__label">{L('ui.leve.team.group.whereTheRepliesShow')}</span>
          <span className="lvt-sheet__hint">{L('ui.leve.team.group.withMoreThanOnePersonInThe')}</span>
        </div>
      ) : (
      <div className="lvt-group" role="radiogroup" aria-labelledby="lvt-where">
        <span id="lvt-where" className="lvt-group__label">
          {L('ui.leve.team.group.whereTheRepliesShow')}
        </span>
        <Choice on={way === 'chat'} pick={() => setWay('chat')} title={L('ui.leve.team.group.inTheConversationOneUnder')} text={L('ui.leve.team.group.likeAChatGoodForASmallGroup')} />
        <Choice on={way === 'each'} pick={() => setWay('each')} title={L('ui.leve.team.group.eachMessageKeepsItsOwnReplies')} text={L('ui.leve.team.group.listShowsOnlyWhatWasAsked')} />
        <span className="lvt-sheet__hint">{L('ui.leve.team.group.eitherWayAnyoneCanReplyTo')}</span>
      </div>
      )}
      {conv.people && (
        <div className="lvt-sheet__row">
          <span>{L('ui.leve.team.group.toLeaveFirstPickWhoLooks')}</span>
          <button type="button" className="lvt-danger-link" onClick={onLeave}>
            {L('ui.leve.team.group.leaveTheGroup')}
          </button>
        </div>
      )}
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lvt-sheet__foot lvt-sheet__foot--row">
        <span className="lvt-sheet__hint">{L('ui.leve.team.group.onlyWhoeverLooksAfterThe')}</span>
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('ui.leve.team.group.notNow')}
          </button>
          <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={!name.trim() || busy}>
            {L('ui.leve.team.group.save')}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// Who is in the group: its people (or the whole company) and its colleagues.
function GroupPeople({ conv, onClose }: { conv: Conversation; onClose: () => void }): ReactNode {
  const state = useStore((s) => s)
  const others = othersOf(state)
  const team = state.agents.filter((a) => isTeam(a) && !a.archived)
  const [everyone, setEveryone] = useState(!conv.people)
  const [people, setPeople] = useState<string[]>(conv.people ? conv.people.map((p) => p.id).filter((p) => p !== state.you) : [])
  const [agents, setAgents] = useState<string[]>(conv.members)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // What was said to its people stays theirs: a closed group that had someone else doesn't open again.
  const locked = !!conv.people && conv.people.length > 1
  const flip = (list: string[], id: string, on: boolean): string[] => (on ? [...list, id] : list.filter((x) => x !== id))
  const save = (): void => {
    if (busy) return
    setBusy(true)
    const jobs: Promise<void>[] = []
    const was = conv.people ? conv.people.map((p) => p.id).filter((p) => p !== state.you) : null
    const next = everyone ? null : people
    // Whoever saves it stays in it: closing someone else's open group doesn't shut them out of it.
    if (JSON.stringify(was ? [...was].sort() : null) !== JSON.stringify(next ? [...next].sort() : null)) jobs.push(setChannelPeople(conv.id, next && [state.you, ...next]))
    if (JSON.stringify([...conv.members].sort()) !== JSON.stringify([...agents].sort())) jobs.push(setChannelMembers(conv.id, agents))
    Promise.all(jobs)
      .then(onClose)
      .catch((e: unknown) => {
        setError(errorText(e))
        setBusy(false)
      })
  }
  return (
    <Sheet title={L('ui.leve.team.group.whosInIt')} lead={channelTitle(conv)} onClose={onClose} wide form={save}>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.group.people')}</span>
        <div className="lvt-picks">
          <Pick on={everyone} disabled={locked} onChange={setEveryone}>
            <Icon name="users" size={15} /> {L('ui.leve.team.group.wholeCompany')}
          </Pick>
          {others.map((p) => (
            <Pick key={p.id} on={everyone || people.includes(p.id)} disabled={everyone} onChange={(on) => setPeople(flip(people, p.id, on))}>
              <PersonFace id={p.id} name={p.name} size={22} /> {firstName(p.name)}
            </Pick>
          ))}
        </div>
        {locked && <span className="lvt-sheet__hint">{L('ui.leve.team.group.closedGroupThatHadOtherPeople')}</span>}
      </div>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.group.colleagues')}</span>
        <div className="lvt-picks">
          {team.map((a) => (
            <Pick key={a.id} on={agents.includes(a.id)} onChange={(on) => setAgents(flip(agents, a.id, on))}>
              <AgentAvatar agent={a} size={22} still /> {a.name}
            </Pick>
          ))}
        </div>
      </div>
      <p className="lvt-sheet__hint">{everyone ? L('ui.leve.team.group.wholeCompanyReadsWhatIsSaid2') : L('ui.leve.team.group.whoeverYouTakeOutStopsReading')}</p>
      {/* Said plainly: an ok goes to whoever looks after the colleague, who sees what will be done to decide it. */}
      {!everyone && <p className="lvt-sheet__hint">{L('ui.leve.team.group.colleaguesRequestsForAnOk')}</p>}
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.group.notNow')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy}>
          {L('ui.leve.team.group.done')}
        </button>
      </div>
    </Sheet>
  )
}

// Leaving a group. Whoever looks after it picks who does next (the person there the longest comes picked);
// its only person sets it aside; anyone else just leaves. `pass`: hand it on without leaving.
function LeaveGroup({ conv, onClose, pass }: { conv: Conversation; onClose: () => void; pass?: boolean }): ReactNode {
  const state = useStore((s) => s)
  const keeper = keepsChannel(state, conv)
  const others = (conv.people ?? []).filter((p) => p.id !== state.you)
  const [to, setTo] = useState(longestIn(conv, state.you) ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = channelTitle(conv)
  const chosen = to ? firstName(personName(state, to)) : ''
  const since = (t: number): string => new Date(t).toLocaleDateString(tagOf(state.settings.language), { day: 'numeric', month: 'long' })
  const go = (job: Promise<void>, then: () => void): void => {
    if (busy) return
    setBusy(true)
    job.then(then).catch((e: unknown) => {
      setError(errorText(e))
      setBusy(false)
    })
  }
  const away = (): void => {
    onClose()
    navigate({ kind: 'conversas' })
  }

  // The only person there: the group is set aside, nothing is deleted.
  if (!pass && others.length === 0)
    return (
      <Sheet title={L('ui.leve.team.group.leaveTheGroupName', { name })} lead={L('ui.leve.team.group.youAreTheOnlyOneInThisGroup')} onClose={onClose}>
        <div className="lvt-points">
          <Point icon="archive" title={L('ui.leve.team.group.groupLeavesYourListOfConversations')} text={L('ui.leve.team.group.itGoesToGroupsSetAsideAt')} />
          <Point icon="pause" title={L('ui.leve.team.group.colleaguesStopWorkingInIt')} text={L('ui.leve.team.group.thisGroupsRoutinesStayStopped')} />
          <Point icon="lock" title={L('ui.leve.team.group.onlyYouOpenItAgain')} text={L('ui.leve.team.group.everythingThatWasSaidIsStill')} />
        </div>
        {error && <p className="lv-field__bad">{error}</p>}
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('ui.leve.team.group.notNow')}
          </button>
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy} onClick={() => go(leaveChannel(conv.id), away)}>
            {L('ui.leve.team.group.setTheGroupAside')}
          </button>
        </div>
      </Sheet>
    )

  // Not its keeper: out, and that is all.
  if (!pass && !keeper)
    return (
      <Sheet title={L('ui.leve.team.group.leaveTheGroupName', { name })} lead={L('ui.leve.team.group.youStopReadingTheGroupNow')} onClose={onClose}>
        {error && <p className="lv-field__bad">{error}</p>}
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('ui.leve.team.group.notNow')}
          </button>
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy} onClick={() => go(leaveChannel(conv.id), away)}>
            {L('ui.leve.team.group.leaveTheGroup')}
          </button>
        </div>
      </Sheet>
    )

  return (
    <Sheet
      title={pass ? L('ui.leve.team.group.passTheGroupToSomeoneElse') : L('ui.leve.team.group.leaveTheGroupName', { name })}
      lead={pass ? L('ui.leve.team.group.pickWhoLooksAfterItYouStay') : L('ui.leve.team.group.youLookAfterThisGroupBefore')}
      onClose={onClose}
      wide
    >
      <div className="lvt-group" role="radiogroup" aria-labelledby="lvt-next">
        <span id="lvt-next" className="lvt-group__label">
          {L('ui.leve.team.group.whoLooksAfterTheGroupNow')}
        </span>
        {others.map((p, i) => {
          const person = state.people.find((x) => x.id === p.id)
          return (
            <button key={p.id} type="button" role="radio" aria-checked={to === p.id} className={`lvt-choice lvt-choice--person ${to === p.id ? 'is-on' : ''}`} onClick={() => setTo(p.id)}>
              <span className="lvt-choice__dot" aria-hidden>
                <span />
              </span>
              <PersonFace id={p.id} size={36} />
              <span className="lvt-choice__text">
                <strong>{personName(state, p.id)}</strong>
                <span>{[person ? personLine(person) : '', L('ui.leve.team.group.sinceSince', { since: since(p.since) })].filter(Boolean).join(' · ')}</span>
              </span>
              {i === 0 && <span className="lvt-tag">{L('ui.leve.team.group.hereTheLongest')}</span>}
            </button>
          )
        })}
      </div>
      <div className="lvt-points">
        <Point icon="user" text={L('ui.leve.team.group.chosenGetsToAddAndRemove', { chosen })} />
        {!pass && <Point icon="lock" text={L('ui.leve.team.group.afterLeavingYouNoLongerRead')} />}
      </div>
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.group.notNow')}
        </button>
        <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={!to || busy} onClick={() => (pass ? go(passChannel(conv.id, to), onClose) : go(leaveChannel(conv.id, to), away))}>
          {pass ? L('ui.leve.team.group.passItToChosen', { chosen }) : L('ui.leve.team.group.passItToChosenAndLeave', { chosen })}
        </button>
      </div>
    </Sheet>
  )
}

function Point({ icon, title, text }: { icon: 'archive' | 'pause' | 'lock' | 'user'; title?: string; text: string }): ReactNode {
  return (
    <div className="lvt-point">
      <span className="lvt-point__icon" aria-hidden>
        <Icon name={icon} size={17} />
      </span>
      <span className="lvt-point__text">
        {title && <strong>{title}</strong>}
        <span>{text}</span>
      </span>
    </div>
  )
}
