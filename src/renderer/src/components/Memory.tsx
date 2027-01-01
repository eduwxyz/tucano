// Memory: what the agents remember, as a page to read. Each memory is just its
// sentence; where it came from and what to do with it show on hover.
import { L, locale } from '../../../shared/lang'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  addMemory,
  agentById,
  confirmMemory,
  decideMemory,
  editMemory,
  forgetMemory,
  isStale,
  navigate,
  purgeMemory,
  splitForPrompt,
  useStore,
  STALE_DAYS,
  type Agent,
  type Memory,
  isTeam,
  personScope
} from '../store'
import { ownClick } from '../repeat-click'
import { Sheet } from './Pages'
import { ago, AgentAvatar, Icon } from './ui'

const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

type Tab = 'all' | 'me' | 'review' | 'forgotten' | string // or an agent id

export function MemoryPage(): ReactNode {
  const memories = useStore((s) => s.memories)
  const agents = useStore((s) => s.agents.filter(isTeam))
  const me = useStore((s) => s.me.name)
  // "You": this person's own memories (the core keeps them under their scope).
  const mine = personScope(useStore((s) => s.you))
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [finding, setFinding] = useState(false)
  const find = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (finding) find.current?.focus()
  }, [finding])

  const hit = (m: Memory): boolean => !q.trim() || norm(m.text).includes(norm(q.trim()))
  const pending = memories.filter((m) => m.state === 'pending')
  const stale = memories.filter((m) => isStale(m))
  const forgotten = memories.filter((m) => m.state === 'forgotten')
  const activeIn = (scope: string): Memory[] => memories.filter((m) => m.scope === scope && m.state === 'active' && !isStale(m)).sort((a, b) => b.confirmedAt - a.confirmedAt)
  const withNotes = agents.filter((a) => memories.some((m) => m.scope === a.id && m.state === 'active'))
  const groups: { scope: string; agent?: Agent }[] = [{ scope: mine }, ...withNotes.map((a) => ({ scope: a.id, agent: a }))]
  const shown = tab === 'all' ? groups : groups.filter((g) => g.scope === (tab === 'me' ? mine : tab))
  const review = pending.length + stale.length

  // The strip holds a tab per bot, and there is no limit on bots, so it scrolls inside the bar
  // instead of running past the page. The tab picked comes back to the middle of the strip: with a
  // dozen bots the one clicked would otherwise sit under an edge or outside the view. The arrows
  // walk the same strip a screenful at a time, for a person reading along it.
  const strip = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState({ back: 0, on: 0 })
  const measure = (): void => {
    const s = strip.current
    if (!s) return
    setOver({ back: s.scrollLeft, on: s.scrollWidth - s.clientWidth - s.scrollLeft })
  }
  useEffect(() => {
    measure()
  }, [withNotes.length, forgotten.length, finding])
  useEffect(() => {
    const on = (): void => measure()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  // Selecting is where the sliding happens: the chosen tab is put in the middle, whether the click
  // came from a tab or from an arrow that only moved the strip.
  useEffect(() => {
    const s = strip.current
    const el = s?.querySelector<HTMLElement>(`[data-tab="${tab}"]`)
    if (!s || !el) return
    // The strip fits: there is no middle to bring the tab to. Written this way so a host without
    // layout, where both widths are absent, also leaves the strip alone.
    if (!(s.scrollWidth > s.clientWidth)) return
    const box = el.getBoundingClientRect()
    const own = s.getBoundingClientRect()
    const middle = s.scrollLeft + (box.left - own.left) - (s.clientWidth - box.width) / 2
    s.scrollTo({ left: Math.max(0, middle), behavior: 'smooth' })
  }, [tab])
  const page = (by: 1 | -1): void => {
    const s = strip.current
    if (!s) return
    s.scrollBy({ left: by * Math.max(160, s.clientWidth - 48), behavior: 'smooth' })
  }

  const tabBtn = (id: Tab, label: ReactNode): ReactNode => (
    <button key={id} data-tab={id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>
      {label}
    </button>
  )

  return (
    <Sheet title={L('ui.memory.memory')} lede={L('ui.memory.whatTheAgentsKnowAboutYou')}>
      <nav className="tabs-line">
        <div className="tabs-line__strip" ref={strip} onScroll={measure}>
          {tabBtn('all', L('ui.memory.all'))}
          {tabBtn('me', L('ui.memory.you'))}
          {withNotes.map((a) =>
            tabBtn(
              a.id,
              <>
                <AgentAvatar agent={a} size={14} /> {a.name}
              </>
            )
          )}
          {forgotten.length > 0 && tabBtn('forgotten', L('ui.memory.forgotten'))}
        </div>
        {over.back > 1 && (
          <button className="tabs-line__page tabs-line__page--back" aria-label={L('ui.memory.earlierTabs')} title={L('ui.memory.earlierTabs')} onClick={() => page(-1)}>
            <Icon name="chevron" size={16} />
          </button>
        )}
        {over.on > 1 && (
          <button className="tabs-line__page" aria-label={L('ui.memory.moreTabs')} title={L('ui.memory.moreTabs')} onClick={() => page(1)}>
            <Icon name="chevron" size={16} />
          </button>
        )}
        {finding || q ? (
          <label className="tabs-line__find">
            <Icon name="search" size={13} />
            <input ref={find} value={q} placeholder={L('ui.memory.search')} onChange={(e) => setQ(e.target.value)} onBlur={() => !q && setFinding(false)} onKeyDown={(e) => e.key === 'Escape' && (setQ(''), setFinding(false))} />
          </label>
        ) : (
          <button className="tabs-line__icon" title={L('ui.memory.search')} onClick={() => setFinding(true)}>
            <Icon name="search" size={14} />
          </button>
        )}
      </nav>

      {review > 0 && tab !== 'review' && tab !== 'forgotten' && (
        <div className="notice-line">
          <span>
            <b>{review}</b> {review === 1 ? L('ui.memory.memoryWaitingFor') : L('ui.memory.memoriesWaitingFor')} {L('ui.memory.you2')}
          </span>
          <button onClick={() => setTab('review')}>{L('ui.memory.review')}</button>
        </div>
      )}

      {tab === 'review' ? (
        <>
          {pending.length > 0 && (
            <ReadGroup title={L('ui.memory.new')} lead={L('ui.memory.saveASuggestionToAddItTo')}>
              {pending.map((m) => (
                <Line key={m.id} memory={m} shown>
                  <button className="text-btn text-btn--strong" onClick={ownClick(() => decideMemory(m.id, true))}>
                    {L('ui.memory.keep')}
                  </button>
                  <button className="text-btn" onClick={ownClick(() => decideMemory(m.id, false))}>
                    {L('ui.memory.discard')}
                  </button>
                </Line>
              ))}
            </ReadGroup>
          )}
          {stale.length > 0 && (
            <ReadGroup title={L('ui.memory.stillTrue')} lead={L('ui.memory.notConfirmedInOverStaledays', { staleDays: STALE_DAYS })}>
              {stale.map((m) => (
                <Line key={m.id} memory={m} shown>
                  <button className="text-btn text-btn--strong" onClick={ownClick(() => confirmMemory(m.id))}>
                    {L('ui.memory.stillTrue2')}
                  </button>
                  <button className="text-btn" onClick={ownClick(() => forgetMemory(m.id))}>
                    {L('ui.memory.forget')}
                  </button>
                </Line>
              ))}
            </ReadGroup>
          )}
          {review === 0 && <p className="read-empty">{L('ui.memory.nothingWaitingForYou')}</p>}
          <button className="text-btn read-back" onClick={() => setTab('all')}>
            {L('ui.memory.back')}
          </button>
        </>
      ) : tab === 'forgotten' ? (
        <ReadGroup title={L('ui.memory.forgotten')} lead={L('ui.memory.excludedFromPromptsRecords')}>
          {forgotten.filter(hit).map((m) => (
            <Line key={m.id} memory={m}>
              <button className="text-btn" onClick={ownClick(() => purgeMemory(m.id))}>
                {L('ui.memory.deletePermanently')}
              </button>
            </Line>
          ))}
        </ReadGroup>
      ) : (
        <>
          {shown.map((g) => {
            const list = activeIn(g.scope).filter(hit)
            if (q.trim() && list.length === 0) return null
            return (
              <ReadGroup
                key={g.scope}
                title={
                  g.agent ? (
                    <button className="row row--center" onClick={() => navigate({ kind: 'agent', id: g.agent!.id })}>
                      <AgentAvatar agent={g.agent} size={14} /> {L('ui.memory.nameSNotes', { name: g.agent.name })}
                    </button>
                  ) : (
                    L('ui.memory.you')
                  )
                }
                lead={g.agent ? L('ui.memory.onlyNameSeesThese', { name: g.agent.name }) : undefined}
              >
                {g.scope === mine && !q.trim() && <Add me={me} />}
                {list.map((m) => (
                  <EditableLine key={m.id} memory={m} />
                ))}
              </ReadGroup>
            )
          })}
          {q.trim() && shown.every((g) => activeIn(g.scope).filter(hit).length === 0) && <p className="read-empty">{L('ui.memory.noMemoryWith')} “{q.trim()}”.</p>}
        </>
      )}
    </Sheet>
  )
}

function ReadGroup({ title, lead, children }: { title: ReactNode; lead?: string; children: ReactNode }): ReactNode {
  return (
    <section className="read-group">
      <h2>
        {title}
        {lead && <span>{lead}</span>}
      </h2>
      {children}
    </section>
  )
}

// Where it came from, when, and whether it's in the prompt: one quiet line.
function Meta({ memory, searchable }: { memory: Memory; searchable?: boolean }): ReactNode {
  const agent = useStore((s) => (memory.agentId ? agentById(s, memory.agentId) : undefined))
  const conv = useStore((s) => s.conversations.find((c) => c.id === memory.conversationId))
  const dmWith = useStore((s) => (conv?.kind === 'dm' ? agentById(s, conv.name)?.name : undefined))
  const who = memory.origin === 'agent' ? L('ui.memory.agentKeptThis', { name: agent?.name, hasName: agent?.name != null, state: memory.state }) : memory.origin === 'extraction' ? L('ui.memory.learned') : L('ui.memory.youWroteThis')
  return (
    <span className="read-line__meta-text">
      {who}
      {conv && (
        <>
          {' '}
          <button onClick={() => navigate({ kind: 'conversation', id: conv.id })}>{conv.kind === 'channel' ? L('ui.memory.inName', { name: conv.name }) : L('ui.memory.inTheDmWithAnAgent', { dmWith, hasDmWith: dmWith != null })}</button>
        </>
      )}
      {' · '}
      <span title={new Date(memory.createdAt).toLocaleString(locale())}>{ago(memory.createdAt)}</span>
      {searchable && <span title={L('ui.memory.notIncludedInPromptsAgents')}>{L('ui.memory.searchable')}</span>}
    </span>
  )
}

function Line({ memory, searchable, shown, children }: { memory: Memory; searchable?: boolean; shown?: boolean; children?: ReactNode }): ReactNode {
  const previous = useStore((s) => (memory.replaces ? s.memories.find((m) => m.id === memory.replaces) : undefined))
  const [showPrev, setShowPrev] = useState(false)
  return (
    <div className={`read-line ${shown ? 'is-shown' : ''}`}>
      <p>{memory.text}</p>
      {showPrev && previous && <p className="read-line__prev">{L('ui.memory.before')}: {previous.text}</p>}
      <div className="read-line__meta">
        <Meta memory={memory} searchable={searchable} />
        {previous && (
          <button className="text-btn" onClick={() => setShowPrev(!showPrev)}>
            {showPrev ? L('ui.memory.hidePreviousVersion') : L('ui.memory.viewPreviousVersion')}
          </button>
        )}
        <span className="grow" />
        {children}
      </div>
    </div>
  )
}

function EditableLine({ memory }: { memory: Memory }): ReactNode {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(memory.text)
  const searchable = useStore((s) => splitForPrompt(s.memories.filter((m) => m.scope === memory.scope && m.state === 'active')).searchable.some((m) => m.id === memory.id))
  if (editing)
    return (
      <form
        className="read-line is-editing"
        onSubmit={(e) => {
          e.preventDefault()
          editMemory(memory.id, text)
          setEditing(false)
        }}
      >
        <textarea
          rows={2}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(false), setText(memory.text)
            if (e.key === 'Enter' && !e.shiftKey && text.trim()) e.preventDefault(), editMemory(memory.id, text), setEditing(false)
          }}
        />
        <div className="read-line__meta is-on">
          <span className="read-line__meta-text">{L('ui.memory.enterSavesEscCancels')}</span>
          <span className="grow" />
          <button type="button" className="text-btn" onClick={() => (setEditing(false), setText(memory.text))}>
            {L('ui.memory.cancel')}
          </button>
          <button className="text-btn text-btn--strong" disabled={!text.trim()}>
            {L('ui.memory.save')}
          </button>
        </div>
      </form>
    )
  return (
    <Line memory={memory} searchable={searchable}>
      <button className="text-btn" onClick={() => setEditing(true)}>
        {L('ui.memory.edit')}
      </button>
      <button className="text-btn" onClick={ownClick(() => forgetMemory(memory.id))}>
        {L('ui.memory.forget')}
      </button>
    </Line>
  )
}

function Add({ me }: { me: string }): ReactNode {
  const [text, setText] = useState('')
  return (
    <form
      className="read-add"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        addMemory('me', text)
        setText('')
      }}
    >
      <Icon name="plus" size={15} />
      <input value={text} placeholder={L('ui.memory.teachItSomethingAboutYou', { me })} onChange={(e) => setText(e.target.value)} />
      {text.trim() && <span className="read-add__hint">{L('ui.memory.enterToSave')}</span>}
    </form>
  )
}
