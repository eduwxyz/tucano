// O que foi feito: the team's work in two tabs. "O que foi feito" is the history (a line on how the
// week went, five weeks of bars by who did it, then day by day). "Rotinas" is the routines' week as
// an agenda, like Completo's but simpler: 7h to 21h, each block in the color of who does it.
// With a team: the history is filtered by who asked and by area, and says under each line who asked for
// it; the routines are listed by whose they are; and whoever looks after the Tucano gets a third tab,
// "Quem fez o quê" (the team's log).
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { L, lang, locale } from '../../../../shared/lang'
import { isTeam, nextRun, type Agent, type Routine } from '../../../../shared/types'
import { amAdmin, channelTitle, navigate, personName, runRoutine, saveRoutine, teamMode, toast, useStore } from '../../store'
import { scheduleWords } from '../routines-view'
import { RoutinePrompt } from '../RoutinePrompt'
import { AgentAvatar, agentHex, Icon, shiftWeek, startOfWeek } from '../ui'
import { useDone, useNeeds, useNow } from './hooks'
import { DoneRow, Face, startWithTuca } from './Home'
import { clock, DAY, dayStart, dayTitle, mostActive, routineRuns, type Done as DoneItem } from './leve-data'
import { PageHead, Tabs } from './Leve'
import { ActivityLog } from './team/ActivityLog'
import { ActivityRoutines } from './team/ActivityRoutines'
import { areasOf, askedLine, askersOf, filterDone, type AskedLine, type Asker, type DoneFilter } from './team/shared-data'

export function Done({ tab: route, agent }: { tab: 'feito' | 'rotinas'; agent?: string }): ReactNode {
  const team = useStore(teamMode)
  const admin = useStore(amAdmin)
  // The third tab has no address of its own: it is open while this page is.
  const [log, setLog] = useState(false)
  const tab = team && admin && log ? 'quem' : route
  const lead = !team
    ? L('ui.leve.done.teamsWorkWhatItDidAndWhat')
    : admin
      ? L('ui.leve.done.teamsWorkInTheCompanyWhat')
      : L('ui.leve.done.teamsWorkInTheCompanyWhat2')
  return (
    <div className={`lv-page ${tab === 'rotinas' ? 'lv-wide lv-routines' : ''}`}>
      <PageHead
        title={L('ui.leve.done.whatWasDone')}
        lead={lead}
        right={
          tab === 'rotinas' ? (
            <button className="lv-btn lv-btn--go" onClick={() => void startWithTuca(L('ui.leve.done.iWantANewRoutine'))}>
              <Icon name="plus" size={14} /> {L('ui.leve.done.newRoutine')}
            </button>
          ) : undefined
        }
      />
      <Tabs<'feito' | 'rotinas' | 'quem'>
        tabs={[
          { id: 'feito', label: L('ui.leve.done.whatWasDone') },
          { id: 'rotinas', label: L('ui.leve.done.routines') },
          ...(team && admin ? [{ id: 'quem' as const, label: L('ui.leve.done.whoDidWhat') }] : [])
        ]}
        on={tab}
        pick={(t) => {
          setLog(t === 'quem')
          if (t !== 'quem') navigate({ kind: 'feito', tab: t })
        }}
      />
      {tab === 'quem' ? (
        <ActivityLog />
      ) : tab === 'feito' ? (
        <History key={agent ?? ''} agent={agent} />
      ) : (
        <>
          <Week />
          {team && <ActivityRoutines />}
        </>
      )}
    </div>
  )
}

// ---------- the history ----------

// How many rows of a day the history shows before "Ver as outras".
const DAY_ROWS = 15
const NO_ASKERS: [string, Asker][] = []

function History({ agent }: { agent?: string }): ReactNode {
  const colleagues = useStore((s) => s.agents.filter(isTeam))
  const tuca = useStore((s) => s.agents.find((a) => a.kind === 'tuca'))
  const { done, loading } = useDone(35)
  // The Tuca gets a chip once something here is his own work.
  const agents = tuca && done.some((d) => d.agentId === tuca.id) ? [...colleagues, tuca] : colleagues
  const needs = useNeeds()
  const now = useNow()
  const [who, setWho] = useState<string | null>(agent ?? null)
  // With a team: whose request it was and which area did it, instead of one chip per colleague.
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const me = useStore((s) => s.me)
  const people = useStore((s) => s.people)
  const former = useStore((s) => s.former)
  const asking = useStore((s) => (teamMode(s) ? askersOf(s.messages) : NO_ASKERS))
  const routines = useStore((s) => s.routines)
  const conversations = useStore((s) => s.conversations)
  const [filter, setFilter] = useState<DoneFilter>(agent ? `colega:${agent}` : 'todos')
  const askers = useMemo(() => new Map(asking), [asking])
  const areas = useMemo(() => (team ? areasOf(agents) : []), [team, agents])
  const asked = (id: string): AskedLine | undefined =>
    askedLine(askers.get(id), {
      you,
      name: (p) => personName({ you, me, people, former }, p),
      routines,
      group: (c) => {
        const conv = conversations.find((x) => x.id === c)
        return conv ? channelTitle(conv) : undefined
      }
    })
  const weekStart = startOfWeek(now)
  const week = done.filter((d) => d.at >= weekStart)
  const ok = week.filter((d) => !d.failed).length
  const bad = week.filter((d) => d.failed).length
  const weeks = Array.from({ length: 5 }, (_, i) => shiftWeek(weekStart, i - 4))
  const max = Math.max(1, ...weeks.map((w) => done.filter((d) => !d.failed && d.at >= w && d.at < shiftWeek(w, 1)).length))
  // A big team: the six who did the most in these weeks, and the others together in gray (as Início's week).
  const lanes = mostActive(agents, (a) => done.filter((d) => !d.failed && d.agentId === a.id && d.at >= weeks[0]!).length, agents.length <= 7 ? 7 : 6)
  const shown = team ? filterDone(done, filter, { you, askers, areas }) : who ? done.filter((d) => d.agentId === who) : done
  const days = useMemo(() => {
    const by = new Map<number, DoneItem[]>()
    for (const d of shown) by.set(dayStart(d.at), [...(by.get(dayStart(d.at)) ?? []), d])
    return [...by.entries()].sort((a, b) => b[0] - a[0])
  }, [done, team, filter, who, askers, areas])
  // Five weeks of a busy team are thousands of rows: a week of days at a time, the next on a click.
  const [shownDays, setShownDays] = useState(7)
  // and a busy day its first rows (and whatever failed), the rest on a click.
  const [openDays, setOpenDays] = useState<number[]>([])
  const line = ok === 0 ? L('ui.leve.done.weekIsStartingNothingFinished') : bad === 0 ? L('ui.leve.done.goodWeek') : L('ui.leve.done.weekWithAFewStumbles')
  return (
    <>
      <section className="lv-summary">
        <div className="grow">
          <p className="lv-summary__line">
            {line}{' '}
            {ok > 0 && (
              <>
                <span className="lv-good">{L('ui.leve.done.okThingsDone', { ok })}</span>
                {bad === 0 ? L('ui.leve.done.nothingWentWrong') : L('ui.leve.done.badDidNotFinish', { bad })}
              </>
            )}
          </p>
          <p className="lv-muted">{needs.length ? L('ui.leve.done.needscountWaitingForYouOn', { needsCount: needs.length }) : L('ui.leve.done.weekIsStillGoing')}</p>
        </div>
        <div className="lv-weeks" role="img" aria-label={L('ui.leve.done.thingsDoneInTheLast5Weeks')}>
          {weeks.map((w, i) => {
            const inWeek = done.filter((d) => !d.failed && d.at >= w && d.at < shiftWeek(w, 1))
            return (
              <span key={w} className="lv-weeks__col">
                <span className="lv-weeks__stack" style={{ height: 64 }}>
                  {lanes.top.map((a) => {
                    const n = inWeek.filter((d) => d.agentId === a.id).length
                    return n ? <span key={a.id} style={{ height: `${(n / max) * 100}%`, background: agentHex(a) }} /> : null
                  })}
                  {(() => {
                    const rest = new Set(lanes.rest.map((a) => a.id))
                    const n = inWeek.filter((d) => rest.has(d.agentId)).length
                    return n ? <span key="others" style={{ height: `${(n / max) * 100}%`, background: 'var(--lv-ink-4)' }} /> : null
                  })()}
                </span>
                <span className={`lv-weeks__label ${i === 4 ? 'is-now' : ''}`}>{i === 4 ? L('ui.leve.done.this') : `${new Date(w).getDate()}/${new Date(w).getMonth() + 1}`}</span>
              </span>
            )
          })}
        </div>
      </section>
      {team ? (
        <div className="lv-chips" role="group" aria-label={L('ui.leve.done.show')}>
          {(
            [
              { id: 'todos', label: L('ui.leve.done.everything') },
              { id: 'meus', label: L('ui.leve.done.myRequests') },
              ...areas.map((a) => ({ id: `area:${a.id}`, label: a.name })),
              // Arriving from a colleague's page, the history is theirs until another pill is picked.
              ...agents.filter((a) => filter === `colega:${a.id}`).map((a) => ({ id: `colega:${a.id}`, label: a.name }))
            ] as { id: DoneFilter; label: string }[]
          ).map((f) => (
            <button key={f.id} className={`lv-chip ${filter === f.id ? 'is-on' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="lv-chips" role="group" aria-label={L('ui.leve.done.whoDidIt')}>
          <button className={`lv-chip ${who === null ? 'is-on' : ''}`} aria-pressed={who === null} onClick={() => setWho(null)}>
            {L('ui.leve.done.everyone')}
          </button>
          {agents.map((a) => (
            <button key={a.id} className={`lv-chip ${who === a.id ? 'is-on' : ''}`} aria-pressed={who === a.id} onClick={() => setWho(a.id)}>
              <span className="lv-chip__dot" style={{ background: agentHex(a) }} /> {a.name}
            </button>
          ))}
        </div>
      )}
      {days.length === 0 ? (
        <p className="lv-calm">
          {loading ? L('ui.leve.done.readingTheHistory') : team && filter !== 'todos' && done.length > 0 ? L('ui.leve.done.nothingHereInTheLastFewWeeks') : L('ui.leve.done.nothingDoneInTheLastFewWeeks')}
        </p>
      ) : (
        days.slice(0, shownDays).map(([day, items]) => {
          const open = openDays.includes(day)
          const rows = open ? items : items.filter((d, i) => i < DAY_ROWS || d.failed)
          return (
            <section key={day} className="lv-sec lv-day">
              <h2 className="lv-h3">{dayTitle(day, now)}</h2>
              <div className="lv-list">
                {rows.map((d) =>
                  team ? (
                    <AskedRow key={d.id} done={d} asked={asked(d.id)} />
                  ) : (
                    <DoneRow key={d.id} at={d.at} agentId={d.agentId} text={d.text} failed={d.failed} onOpen={() => navigate({ kind: 'conversation', id: d.conversationId, message: d.id })} />
                  )
                )}
              </div>
              {items.length > rows.length && (
                <button type="button" className="lv-more" onClick={() => setOpenDays([...openDays, day])}>
                  {L('ui.leve.done.seeTheOtherItemscountOfThis', { itemsCount: items.length - rows.length })}
                </button>
              )}
            </section>
          )
        })
      )}
      {days.length > shownDays && (
        <button type="button" className="lv-more" onClick={() => setShownDays(shownDays + 7)}>
          {L('ui.leve.done.seeTheWeekBefore')}
        </button>
      )}
    </>
  )
}

// A line of the history with a team: under what was done, who asked for it ("pedido de Júlia" in blue)
// or the routine it came from.
function AskedRow({ done: d, asked }: { done: DoneItem; asked?: AskedLine }): ReactNode {
  const name = useStore((s) => s.agents.find((a) => a.id === d.agentId)?.name ?? '')
  return (
    <div className="lv-done lvt-done">
      <span className="lv-done__at">{clock(d.at)}</span>
      <Face agentId={d.agentId} size={28} />
      <span className="lv-done__text lvt-done__text">
        <span>
          <strong>{name}</strong> {d.text}
        </span>
        {asked && <span className={`lvt-done__for ${asked.person ? 'is-person' : ''}`}>{asked.text}</span>}
      </span>
      {d.failed && <span className="lv-dot" title={L('ui.leve.done.didNotFinish')} />}
      <button className="lv-btn lv-btn--small" onClick={() => navigate({ kind: 'conversation', id: d.conversationId, message: d.id })}>
        {L('ui.leve.done.see')}
      </button>
    </div>
  )
}

// "7h", "8h30": a time the way the prototype's agenda writes it (pt); the clock elsewhere.
const hours = (t: number): string => {
  const d = new Date(t)
  return lang() === 'pt' ? `${d.getHours()}h${d.getMinutes() ? String(d.getMinutes()).padStart(2, '0') : ''}` : clock(t)
}

// ---------- the routines' week ----------

const H0 = 7
const H1 = 20
const ROW = 46

interface Block {
  key: string
  routine: Routine
  day: number // 0 Monday … 6 Sunday
  at: number
  past: boolean
  lane: number // side by side with others at about the same time that day
  lanes: number
}

// 0 Monday … 6 Sunday
const weekday = (t: number): number => (new Date(t).getDay() + 6) % 7

// Blocks that overlap on a day share its column: each gets a lane.
export function laneOut<T extends { day: number; at: number }>(blocks: T[], span = 50 * 60_000): (T & { lane: number; lanes: number })[] {
  const sorted = [...blocks].sort((a, b) => a.day - b.day || a.at - b.at)
  const out: (T & { lane: number; lanes: number })[] = []
  let group: T[] = []
  const flush = (): void => {
    group.forEach((b, i) => out.push({ ...b, lane: i, lanes: group.length }))
    group = []
  }
  for (const b of sorted) {
    const first = group[0]
    if (first && (first.day !== b.day || b.at - first.at >= span)) flush()
    group.push(b)
  }
  flush()
  return out
}

function Week(): ReactNode {
  const routines = useStore((s) => s.routines)
  const agents = useStore((s) => s.agents)
  const runs = useStore((s) => routineRuns(s.messages))
  const now = useNow()
  const [shift, setShift] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  // By the calendar, not by hours: a week has 167 or 169 of them when the clocks change.
  const monday = shiftWeek(startOfWeek(now), shift)
  const end = shiftWeek(monday, 1)
  const blocks = useMemo(() => {
    const out: Omit<Block, 'lane' | 'lanes'>[] = []
    for (const m of runs) {
      if (m.at < monday || m.at >= end) continue
      const r = m.author.kind === 'routine' ? routines.find((x) => m.author.kind === 'routine' && x.id === m.author.id) : undefined
      if (r) out.push({ key: `p${m.id}`, routine: r, day: weekday(m.at), at: m.at, past: true })
    }
    for (const r of routines) {
      if (r.trigger) continue
      let after = Math.max(now, monday)
      for (let i = 0; i < 40; i++) {
        const at = nextRun(r.schedule, after)
        if (!at || at >= end) break
        out.push({ key: `n${r.id}${at}`, routine: r, day: weekday(at), at, past: false })
        after = at + 60_000
      }
    }
    return laneOut(out.filter((b) => new Date(b.at).getHours() >= H0 && new Date(b.at).getHours() < H1))
  }, [routines, runs, monday, end, now])
  const triggered = routines.filter((r) => r.trigger && r.enabled)
  const chosen = blocks.find((b) => b.key === open)
  const day = (i: number): number => new Date(monday).setDate(new Date(monday).getDate() + i)
  const days = Array.from({ length: 7 }, (_, i) => day(i))
  const range = `${new Date(monday).toLocaleDateString(locale(), { day: 'numeric' })} ${L('ui.leve.done.to')} ${new Date(day(6)).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}`
  const top = (t: number): number => (new Date(t).getHours() - H0 + new Date(t).getMinutes() / 60) * ROW
  return (
    <>
      <div className="lv-weekbar">
        <span className="lv-weekbar__range">{range}</span>
        <button className="lv-round" aria-label={L('ui.leve.done.previousWeek')} onClick={() => setShift(shift - 1)}>
          <Icon name="chevronBack" size={14} />
        </button>
        <button className="lv-btn lv-btn--small" onClick={() => setShift(0)}>
          {L('ui.leve.done.today')}
        </button>
        <button className="lv-round" aria-label={L('ui.leve.done.nextWeek')} onClick={() => setShift(shift + 1)}>
          <Icon name="chevron" size={14} />
        </button>
        <span className="grow" />
        {triggered.slice(0, 2).map((r) => (
          <button key={r.id} className="lv-pill" onClick={() => navigate({ kind: 'conversation', id: r.conversationId })}>
            <Owner agentId={r.agentId} size={16} />
            <span className="lv-muted">{L('ui.leve.done.whenSomethingArrives')}</span> {r.name}
          </button>
        ))}
      </div>
      <section className="lv-card lv-agenda" aria-label={L('ui.leve.done.routinesWeek')}>
        <div className="lv-agenda__days">
          <span />
          {days.map((d) => (
            <span key={d} className={d === dayStart(now) ? 'is-today' : ''}>
              {new Date(d).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')} <b>{new Date(d).getDate()}</b>
            </span>
          ))}
        </div>
        <div className="lv-agenda__grid" style={{ height: (H1 - H0) * ROW }}>
          {Array.from({ length: H1 - H0 - 1 }, (_, i) => (
            <span key={i} className="lv-agenda__hour" style={{ top: (i + 1) * ROW }}>
              <span>{H0 + i + 1}h</span>
            </span>
          ))}
          {days.map((d, i) => (d === dayStart(now) ? <span key={d} className="lv-agenda__today" style={{ '--d': i } as CSSProperties} /> : null))}
          {shift === 0 && new Date(now).getHours() >= H0 && new Date(now).getHours() < H1 && <span className="lv-agenda__now" style={{ top: top(now), '--d': weekday(now) } as CSSProperties} />}
          {blocks.map((b) => {
            const agent = agents.find((a) => a.id === b.routine.agentId)
            const off = !b.routine.enabled
            return (
              <button
                key={b.key}
                className={`lv-block ${b.lanes > 1 ? 'is-split' : ''} ${b.past ? 'is-past' : ''} ${off ? 'is-off' : ''} ${open === b.key ? 'is-open' : ''}`}
                style={{ top: top(b.at) + 2, '--d': b.day, '--i': b.lane, '--n': b.lanes, '--c': agent ? agentHex(agent) : 'var(--lv-ink-3)' } as CSSProperties}
                aria-label={`${b.routine.name}, ${agent?.name ?? ''}, ${clock(b.at)}${off ? `, ${L('ui.leve.done.paused')}` : b.past ? `, ${L('ui.leve.done.done')}` : ''}`}
                onClick={() => setOpen(open === b.key ? null : b.key)}
              >
                <span className="lv-block__top">
                  {agent && <AgentAvatar agent={agent} size={13} still />}
                  <b>{hours(b.at)}</b>
                  {b.past && <span aria-hidden>✓</span>}
                </span>
                <span className="lv-block__name">{b.routine.name}</span>
              </button>
            )
          })}
          {chosen && <Pop block={chosen} agents={agents} now={now} close={() => setOpen(null)} />}
        </div>
      </section>
      {routines.length === 0 && <p className="lv-calm">{L('ui.leve.done.noRoutinesYetAskTucaEvery')}</p>}
    </>
  )
}

function Owner({ agentId, size }: { agentId: string; size: number }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  return agent ? <AgentAvatar agent={agent} size={size} still /> : null
}

function Pop({ block, agents, now, close }: { block: Block; agents: Agent[]; now: number; close: () => void }): ReactNode {
  const r = block.routine
  const agent = agents.find((a) => a.id === r.agentId)
  const off = !r.enabled
  const turn = (enabled: boolean): void => void saveRoutine({ ...r, enabled }).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
  const style = { '--d': block.day, top: Math.max(0, Math.min((new Date(block.at).getHours() - H0) * ROW - 20, (H1 - H0) * ROW - 300)) } as CSSProperties
  return (
    <div className={`lv-pop ${block.day > 3 ? 'is-left' : ''}`} role="dialog" aria-label={r.name} style={style}>
      <div className="lv-pop__who">
        {agent && <AgentAvatar agent={agent} size={24} still />}
        <span className="grow">{agent?.name}</span>
        {off && <span className="lv-tag">{L('ui.leve.done.paused')}</span>}
        <button className="lv-round" aria-label={L('ui.leve.done.close')} onClick={close}>
          <Icon name="x" size={12} />
        </button>
      </div>
      <strong className="lv-pop__title">{r.name}</strong>
      <span className="lv-muted">
        {scheduleWords(r.schedule).replace(/^./, (c) => c.toUpperCase())}
        {!off && r.nextAt && r.nextAt > now ? ` · ${L('ui.leve.done.next')} ${dayStart(r.nextAt) === dayStart(now) ? L('ui.leve.done.today2') : dayStart(r.nextAt) === dayStart(now) + DAY ? L('ui.leve.done.tomorrow') : new Date(r.nextAt).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')}, ${clock(r.nextAt)}` : ''}
      </span>
      <RoutinePrompt text={r.prompt} className="lv-quote" buttonClass="lv-link" quote lines={5} perLine={40} />
      <div className="lv-pop__actions">
        <button className="lv-btn lv-btn--go" onClick={() => runRoutine(r.id)}>
          {L('ui.leve.done.doItNow')}
        </button>
        <button className="lv-btn" onClick={() => turn(off)}>
          {off ? L('ui.leve.done.resume') : L('ui.leve.done.pause')}
        </button>
        <span className="grow" />
        <button className="lv-link" onClick={() => navigate({ kind: 'rotina', id: r.id })}>
          {L('ui.leve.done.seeMore')}
        </button>
      </div>
    </div>
  )
}
