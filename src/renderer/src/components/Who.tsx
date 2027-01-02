// Who is in a channel, in a column at its right: the agents, then the people who read it. The icon in the
// channel's header opens and closes it. In a team it starts open where the window has the room; alone, where
// the only people here are me, it starts closed. What the person chose stays (session.ts).
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { seesChannel } from '../../../shared/access'
import { canEditChannel, initials, openDialog, openPair, openPanel, teamMode, useStore, type Agent, type Conversation, type Person } from '../store'
import { closeBeside } from '../keep-keyboard'
import { readSession, writeSession } from '../session'
import { used } from '../usage'
import { AgentCardButton } from './AgentCard'
import { AgentAvatar, Icon, MeAvatar } from './ui'

// Narrower than this, the column would leave the conversation too little: it opens only when asked, each time.
export const WHO_FITS = 1100
const KEY = 'who'

export type Who = { open: boolean; toggle: () => void; close: () => void }

// `on`: a channel that has a column at all (not a DM, not a conversation between two people).
export function useWho(on: boolean): Who {
  const team = useStore(teamMode)
  const panel = useStore((s) => !!s.panel)
  const [fits, setFits] = useState(() => window.innerWidth >= WHO_FITS)
  const [saved, setSaved] = useState(() => readSession(KEY))
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    const measure = (): void => setFits(window.innerWidth >= WHO_FITS)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  // A thread or a file open beside the conversation has that side; closed, the column is back as it was.
  const open = on && !panel && (fits ? (saved ? saved === 'open' : team) : asked)
  const set = (next: boolean): void => {
    if (next) openPanel(null)
    if (!fits) return setAsked(next)
    setSaved(next ? 'open' : 'closed')
    writeSession(KEY, next ? 'open' : 'closed')
  }
  const press = (next: boolean): void => (used(next ? 'channel_people_show' : 'channel_people_hide'), set(next))
  return { open, toggle: () => press(!open), close: () => press(false) }
}

// Who reads a channel: its own people when it's closed; otherwise everyone who may see it. Me first.
export function readersOf(conv: Pick<Conversation, 'id' | 'people'>, people: Person[], you: string): Person[] {
  const here = conv.people ? people.filter((p) => conv.people!.some((x) => x.id === p.id)) : people.filter((p) => seesChannel(p, conv.id))
  return [...here.filter((p) => p.id === you), ...here.filter((p) => p.id !== you)]
}

export function WhoButton({ who }: { who: Who }): ReactNode {
  return (
    <button className={`icon-btn topbar__who ${who.open ? 'is-active' : ''}`} title={L('ui.who.title')} aria-label={L('ui.who.title')} aria-pressed={who.open} onClick={who.toggle}>
      <Icon name="users" size={17} />
    </button>
  )
}

export function WhoColumn({ conv, agents, onClose }: { conv: Conversation; agents: Agent[]; onClose: () => void }): ReactNode {
  const team = useStore(teamMode)
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const edits = useStore((s) => canEditChannel(s, conv))
  const readers = team ? readersOf(conv, people, you) : []
  return (
    <aside className="in-room" aria-label={L('ui.who.title')}>
      <div className="in-room__head">
        <h2>
          {L('ui.who.agents')} <span>{agents.length}</span>
        </h2>
        <button className="icon-btn icon-btn--sm" title={L('ui.who.close')} aria-label={L('ui.who.close')} onClick={(e) => closeBeside(onClose, e)}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {agents.map((a) => (
        <AgentCardButton key={a.id} agentId={a.id} className="in-room__row">
          <AgentAvatar agent={a} size={34} />
          <span className="in-room__name" title={a.name}>
            {a.name}
          </span>
          {a.role && (
            <span className="in-room__role">
              <span>{a.role}</span>
            </span>
          )}
        </AgentCardButton>
      ))}
      {edits && (
        <button className="in-room__row in-room__add" onClick={() => openDialog({ kind: 'members', id: conv.id })}>
          <Icon name="plus" size={16} />
          <span className="in-room__name">{L('ui.who.addToTheChannel')}</span>
        </button>
      )}
      {readers.length > 0 && (
        <>
          <div className="in-room__head">
            <h2>
              {L('ui.who.people')} <span>{readers.length}</span>
            </h2>
            {(edits || conv.people) && (
              <button className="icon-btn icon-btn--sm" title={L('ui.who.whoReads')} aria-label={L('ui.who.whoReads')} onClick={() => openDialog({ kind: 'channel-people', id: conv.id })}>
                <Icon name={edits ? 'plus' : 'lock'} size={14} />
              </button>
            )}
          </div>
          {readers.map((p) =>
            p.id === you ? (
              <div key={p.id} className="in-room__row">
                <MeAvatar initials={initials(p.name)} picture={p.picture} size={34} />
                <span className="in-room__name" title={p.name}>
                  {p.name}
                </span>
                <span className="in-room__role">
                  <span>{L('ui.who.you')}</span>
                </span>
              </div>
            ) : (
              <button key={p.id} className="in-room__row" title={L('ui.who.messageName', { name: p.name })} onClick={() => void openPair(p.id)}>
                <MeAvatar initials={initials(p.name)} picture={p.picture} size={34} />
                <span className="in-room__name">{p.name}</span>
              </button>
            )
          )}
        </>
      )}
    </aside>
  )
}
