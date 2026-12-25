// The team's numbers on Início, three ways the person flips through: the day on a line, the week in
// bars, the month in squares. Only what the Tucano counts: things finished, by whom, when. It opens
// where it was left, and the "…" says which ones show. Nothing turns on its own.
import { useCallback, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { isTeam, type Agent } from '../../../../shared/types'
import { canDecide, navigate, teamMode, useStore, type State } from '../../store'
import { windowNow } from '../../../../shared/quota-window'
import { AgentAvatar, agentHex, Icon } from '../ui'
import { useDismiss, useDone, useNeeds, useNow } from './hooks'
import { clock, countByDay, DAY, dayStart, lastDays, laterToday, leaderOf, monthDays, mostActive, tallyOf, things, totalOf, type Done } from './leve-data'

type Page = 'day' | 'week' | 'month'
// In the order the switch shows them: today, the week, the month.
const PAGES: Page[] = ['day', 'week', 'month']
const KEY = 'tucano.leve.numbers'

interface Saved {
  at: Page
  hide: Page[]
}

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>
    const hide = Array.isArray(v.hide) ? v.hide.filter((p): p is Page => PAGES.includes(p as Page)) : []
    return { at: PAGES.includes(v.at as Page) ? (v.at as Page) : 'week', hide: hide.length >= PAGES.length ? [] : hide }
  } catch {
    return { at: 'week', hide: [] }
  }
}

function keep(v: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    // a private window: it opens on the week next time
  }
}

const SHORT = (p: Page): string => (p === 'week' ? L('ui.leve.numbers.week') : p === 'month' ? L('ui.leve.numbers.month') : L('ui.leve.numbers.today'))
const NAME = (p: Page): string => (p === 'week' ? L('ui.leve.numbers.weekInBars') : p === 'month' ? L('ui.leve.numbers.monthInSquares') : L('ui.leve.numbers.dayOnALine'))

export function Numbers(): ReactNode {
  const [saved, setSaved] = useState(load)
  const [menu, setMenu] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setMenu(false), [])
  useDismiss(menu, box, close, opener)
  const team = useStore((s) => s.agents.filter(isTeam))
  const tuca = useStore((s) => s.agents.find((a) => a.kind === 'tuca'))
  const { done } = useDone(35)
  const now = useNow()
  const counts = useMemo(() => countByDay(done), [done])
  // The Tuca has a lane of his own once he did something himself in these weeks.
  const agents = tuca && done.some((d) => d.agentId === tuca.id) ? [...team, tuca] : team
  const shown = PAGES.filter((p) => !saved.hide.includes(p))
  const at = shown.includes(saved.at) ? saved.at : shown[0]!
  const set = (v: Saved): void => (setSaved(v), keep(v))
  const toggle = (p: Page): void => {
    const hidden = saved.hide.includes(p)
    if (!hidden && shown.length === 1) return
    set({ ...saved, hide: hidden ? saved.hide.filter((x) => x !== p) : [...saved.hide, p] })
  }
  if (!agents.length) return null
  const view = (p: Page): ReactNode => (p === 'week' ? <Week agents={agents} done={done} counts={counts} now={now} /> : p === 'month' ? <Month agents={agents} done={done} counts={counts} now={now} /> : <Day agents={agents} done={done} now={now} />)
  return (
    <section className="lv-sec lv-nums" aria-labelledby="lv-nums">
      <div className="lv-nums__head">
        <h2 id="lv-nums" className="lv-h2 grow">
          {L('ui.leve.numbers.numbers')}
        </h2>
        {shown.length > 1 && (
          <div className="lv-seg" role="group" aria-label={L('ui.leve.numbers.period')}>
            {shown.map((p) => (
              <button key={p} type="button" aria-pressed={p === at} onClick={() => set({ ...saved, at: p })}>
                {SHORT(p)}
              </button>
            ))}
          </div>
        )}
        {/* The "…" and its menu: a click anywhere else, or Escape, closes it. */}
        <div className="lv-nums__more" ref={box}>
          <button ref={opener} className="lv-round" aria-label={L('ui.leve.numbers.chooseWhatShows')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <Icon name="more" size={14} />
          </button>
          {menu && (
            <div className="lv-menu" role="menu" aria-label={L('ui.leve.numbers.whatShowsHere')}>
              <span className="lv-menu__head">{L('ui.leve.numbers.whatShowsHere')}</span>
              {PAGES.map((p) => {
                const on = !saved.hide.includes(p)
                return (
                  <button key={p} role="menuitemcheckbox" aria-checked={on} aria-disabled={on && shown.length === 1} className="lv-menu__item" onClick={() => toggle(p)}>
                    <span className={`lv-check ${on ? 'is-on' : ''}`}>{on && <Icon name="check" size={11} />}</span>
                    {NAME(p)}
                  </button>
                )
              })}
              <span className="lv-menu__foot">{L('ui.leve.numbers.alwaysOpensWhereYouLeftIt')}</span>
            </div>
          )}
        </div>
      </div>
      {/* Every view that shows sits in the same cell, only the chosen one seen: the card is as tall as the
          tallest of them, so switching never makes the page jump. */}
      <div className="lv-card lv-nums__card">
        {[at, ...shown.filter((p) => p !== at)].map((p) => (
          <div key={p} className={`lv-nums__view ${p === at ? 'is-on' : ''}`} aria-hidden={p !== at || undefined} inert={p !== at || undefined}>
            {view(p)}
          </div>
        ))}
      </div>
      <PlanLine />
    </section>
  )
}

// A short explanation on hover or keyboard focus, read to a screen reader as the description of what it
// is about (`describedBy` goes on that element). Escape puts it away.
function Tip({ tip, className = '', children }: { tip: ReactNode; className?: string; children: (describedBy: string) => ReactNode }): ReactNode {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <div
      className={`lv-tip ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      {children(id)}
      <div id={id} role="tooltip" className={`lv-tip__pop ${open ? 'is-open' : ''}`}>
        {tip}
      </div>
    </div>
  )
}

// The most used of the week's limits, and whose subscription it is: Claude's, or ChatGPT's (Codex).
function planOf(s: State): { who: 'Claude' | 'ChatGPT'; pct: number } | undefined {
  const used = [
    ...(s.settings.quota?.sevenDay ? [{ who: 'Claude' as const, used: windowNow(s.settings.quota.sevenDay).used }] : []),
    ...(s.settings.codexQuota?.windows.filter((w) => w.minutes === 10_080).map((w) => ({ who: 'ChatGPT' as const, used: windowNow(w).used })) ?? [])
  ]
  const top = used.sort((a, b) => b.used - a.used)[0]
  return top && { who: top.who, pct: Math.round(top.used * 100) }
}

// How much of the AI subscription this week went, under the numbers (prototype: "Plano ▬ 34% usado").
// Only when the subscription says it; the most used one when there are two.
function PlanLine(): ReactNode {
  const pct = useStore((s) => planOf(s)?.pct)
  const who = useStore((s) => planOf(s)?.who)
  if (pct === undefined) return null
  return (
    <Tip
      className="lv-tip--plan"
      tip={
        <>
          <strong>{L('ui.leve.numbers.whoSubscription', { who })}</strong>
          <span>{L('ui.leve.numbers.pctOfThisWeeksLimitIsAlready', { pct })}</span>
        </>
      }
    >
      {(tip) => (
        <button className="lv-plan" aria-describedby={tip} onClick={() => navigate({ kind: 'settings' })}>
          <span>{L('ui.leve.numbers.plan')}</span>
          <span className="lv-plan__bar" aria-hidden>
            <span style={{ width: `${Math.min(100, pct)}%` }} />
          </span>
          <span>{L('ui.leve.numbers.pctUsed', { pct })}</span>
        </button>
      )}
    </Tip>
  )
}

// The colleagues a chart has room for, and the others of a big team in one gray entry.
function Legend({ agents, per, rest, lead }: { agents: Agent[]; per?: (a: Agent) => number; rest?: Agent[]; lead?: ReactNode }): ReactNode {
  return (
    <div className="lv-legend">
      {lead}
      {agents.map((a) => (
        <span key={a.id}>
          <AgentAvatar agent={a} size={16} still />
          <b>{a.name}</b>
          {per && <span className="lv-muted">{per(a)}</span>}
        </span>
      ))}
      {!!rest?.length && (
        <span>
          <span className="lv-legend__rest" aria-hidden />
          <b>{rest.length === 1 ? L('ui.leve.numbers.oneOther') : L('ui.leve.numbers.restcountOthers', { restCount: rest.length })}</b>
          {per && <span className="lv-muted">{rest.reduce((n, a) => n + per(a), 0)}</span>}
        </span>
      )}
    </div>
  )
}

// Past seven, a week's bar keeps the six who did the most in it; the others stack together in gray.
const OTHERS = 'var(--lv-ink-4)'

function Week({ agents, done, counts, now }: { agents: Agent[]; done: Done[]; counts: ReturnType<typeof countByDay>; now: number }): ReactNode {
  const [pick, setPick] = useState<number | null>(null)
  const days = lastDays(now)
  // One thing is 19px of the 100px bar, as the prototype; a day past five shares the bar out.
  const scale = (d: number): number => Math.min(19, 100 / Math.max(1, totalOf(counts.get(d))))
  const sum = (a: Agent): number => (pick === null ? days : [pick]).reduce((n, d) => n + (counts.get(d)?.get(a.id) ?? 0), 0)
  const total = agents.reduce((n, a) => n + sum(a), 0)
  const { top, rest } = mostActive(agents, (a) => days.reduce((n, d) => n + (counts.get(d)?.get(a.id) ?? 0), 0), agents.length <= 7 ? 7 : 6)
  // A new team: nothing on the days before today says so, instead of six empty columns.
  const nothingBefore = days.slice(0, -1).every((d) => totalOf(counts.get(d)) === 0)
  return (
    <div className="lv-num">
      <div className="lv-num__top">
        <span className="lv-muted">{pick === null ? (nothingBefore ? L('ui.leve.numbers.last7DaysNothingBeforeToday') : L('ui.leve.numbers.last7Days')) : new Date(pick).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric' })}</span>
        <span className="lv-big">
          {total} <small>{pick === null ? (total === 1 ? L('ui.leve.numbers.thingDoneByTheTeam') : L('ui.leve.numbers.thingsDoneByTheTeam')) : things(total).replace(/^\d+ /, '')}</small>
        </span>
      </div>
      <div className="lv-bars" role="group" aria-label={L('ui.leve.numbers.thingsDonePerDayClickADay')}>
        {days.map((d, i) => {
          const per = counts.get(d)
          const label = i === days.length - 1 ? L('ui.leve.numbers.today2') : new Date(d).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')
          return (
            <button key={d} className={`lv-bar ${pick !== null && pick !== d ? 'is-dim' : ''}`} aria-pressed={pick === d} aria-label={`${label}: ${things(totalOf(per))}`} onClick={() => setPick(pick === d ? null : d)}>
              <span className="lv-bar__stack">
                {/* A day with nothing: a small 0 over a short gray stub, so it reads as a zero, not as missing. */}
                {!totalOf(per) && (
                  <span className="lv-bar__zero" aria-hidden>
                    0
                  </span>
                )}
                {top.map((a) => {
                  const n = per?.get(a.id) ?? 0
                  return n ? <span key={a.id} style={{ height: `${n * scale(d)}px`, background: agentHex(a) }} /> : null
                })}
                {(() => {
                  const n = rest.reduce((m, a) => m + (per?.get(a.id) ?? 0), 0)
                  return n ? <span key="others" style={{ height: `${n * scale(d)}px`, background: OTHERS }} /> : null
                })()}
              </span>
              <span className={`lv-bar__day ${i === days.length - 1 ? 'is-today' : ''}`}>{label}</span>
            </button>
          )
        })}
      </div>
      <Legend agents={top} per={sum} rest={rest} />
      <Tally all={done} from={pick ?? days[0]!} to={(pick ?? days.at(-1)!) + DAY} />
    </div>
  )
}

// Under each of the numbers: what the person asked, what the team did alone, how often it needed them.
function Tally({ all, from, to, today }: { all: Done[]; from: number; to: number; today?: boolean }): ReactNode {
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const approvals = useStore((s) => (teamMode(s) ? s.approvals.filter((a) => canDecide(s, a)) : s.approvals))
  const messages = useStore((s) => s.messages)
  const waiting = useNeeds().length
  // With a team, "seus" is this person's: their requests, the oks theirs to give, the questions asked to them.
  const done = team ? all.filter((d) => d.routine || d.by === you) : all
  const mine = useMemo(
    () => (team ? Object.fromEntries(Object.entries(messages).map(([id, list]) => [id, list.filter((m) => !m.run?.question || (m.run.askedTo ?? you) === you)])) : messages),
    [team, messages, you]
  )
  const t = tallyOf(done, approvals, mine, from, to)
  const cells = [
    {
      n: t.asked,
      label: t.asked === 1 ? L('ui.leve.numbers.requestOfYours') : L('ui.leve.numbers.requestsOfYours'),
      tip: L('ui.leve.numbers.whatTheTeamFinishedBecause')
    },
    {
      n: t.alone,
      label: t.alone === 1 ? L('ui.leve.numbers.taskOnItsOwn') : L('ui.leve.numbers.tasksOnTheirOwn'),
      tip: L('ui.leve.numbers.whatTheTeamFinishedOnIts')
    },
    today
      ? { n: waiting, label: L('ui.leve.numbers.waitingForYou'), tip: L('ui.leve.numbers.whatIsWaitingForYouRight') }
      : {
          n: t.needed,
          label: t.needed === 1 ? L('ui.leve.numbers.timeItNeededYou') : L('ui.leve.numbers.timesItNeededYou'),
          tip: L('ui.leve.numbers.howManyTimesTheTeamStopped')
        }
  ]
  return (
    <div className="lv-tally">
      {cells.map((c) => (
        <Tip key={c.label} tip={c.tip}>
          {(tip) => (
            <div className="lv-tally__cell" tabIndex={0} aria-describedby={tip}>
              <strong>{c.n}</strong>
              <span>{c.label}</span>
            </div>
          )}
        </Tip>
      ))}
    </div>
  )
}

function Month({ agents, done, counts, now }: { agents: Agent[]; done: Done[]; counts: ReturnType<typeof countByDay>; now: number }): ReactNode {
  const days = monthDays(now)
  const today = dayStart(now)
  const order = agents.map((a) => a.id)
  const total = days.reduce((n, d) => n + totalOf(counts.get(d)), 0)
  const lead = (d: number): Agent | undefined => agents.find((a) => a.id === leaderOf(counts.get(d), order))
  const blanks = new Date(days[0]!).getDay() // weeks start on Sunday, as a Brazilian calendar
  const level = (n: number): number => (n >= 6 ? 1 : n >= 5 ? 0.76 : n >= 3 ? 0.5 : 0.26)
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2023, 11, 31 + i).toLocaleDateString(locale(), { weekday: 'narrow' }))
  return (
    <div className="lv-num">
      <div className="lv-num__top">
        <span className="lv-muted">{L('ui.leve.numbers.doneByTheTeamThisMonth')}</span>
        <span className="lv-big">
          {total} <small>{L('ui.leve.numbers.things')}</small>
        </span>
        <span className="lv-scale" aria-hidden>
          {L('ui.leve.numbers.less')}
          {[0.14, 0.32, 0.56, 0.86].map((o) => (
            <i key={o} style={{ opacity: o }} />
          ))}
          {L('ui.leve.numbers.more')}
        </span>
      </div>
      <div className="lv-cal__grid">
      <div className="lv-cal" aria-hidden>
        {weekdays.map((w, i) => (
          <span key={i} className="lv-cal__wd">
            {w}
          </span>
        ))}
      </div>
      <div className="lv-cal" role="img" aria-label={L('ui.leve.numbers.monthASquarePerDayTheColor')}>
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {days.map((d) => {
          const n = totalOf(counts.get(d))
          const who = lead(d)
          const style: CSSProperties = who && n ? ({ '--lv-c': agentHex(who), '--lv-a': level(n) } as CSSProperties) : {}
          return (
            <span key={d} className={`lv-cal__day ${who && n ? 'is-on' : ''} ${d > today ? 'is-later' : ''} ${d === today ? 'is-today' : ''}`} style={style} title={`${new Date(d).getDate()}: ${things(n)}${who ? ` · ${who.name}` : ''}`}>
              {new Date(d).getDate()}
            </span>
          )
        })}
      </div>
      </div>
      {(() => {
        // Who led a day of the month, the most days first; past six, the others in one entry.
        const led = new Map<string, number>()
        for (const d of days) {
          const who = lead(d)
          if (who && totalOf(counts.get(d))) led.set(who.id, (led.get(who.id) ?? 0) + 1)
        }
        const { top, rest } = mostActive(agents.filter((a) => led.has(a.id)), (a) => led.get(a.id) ?? 0, 6)
        return <Legend agents={top} rest={rest} lead={<span className="lv-muted lv-legend__lead">{L('ui.leve.numbers.whoDidTheMostThatDay')}</span>} />
      })()}
      <Tally all={done} from={days[0]!} to={today + DAY} />
    </div>
  )
}

// Today, 7h to 20h: one lane per agent, a face where they finished something, a ring where they
// wait on me, an empty face where a routine of theirs will run.
function Day({ agents, done, now }: { agents: Agent[]; done: Done[]; now: number }): ReactNode {
  const routines = useStore((s) => s.routines)
  const messages = useStore((s) => s.messages)
  const start = dayStart(now) + 7 * 3_600_000
  const span = 13 * 3_600_000
  const x = (t: number): number => Math.min(100, Math.max(0, ((t - start) / span) * 100))
  const today = done.filter((d) => d.at >= dayStart(now) && !d.failed)
  const later = laterToday(routines, now)
  const waiting = Object.values(messages)
    .flat()
    .filter((m) => m.author.kind === 'agent' && (m.run?.status === 'waiting_approval' || m.run?.status === 'waiting_input'))
  // Five lanes: whoever has the most on today's line (the team's order when nobody has anything).
  const lanes = mostActive(agents, (a) => today.filter((d) => d.agentId === a.id).length + later.filter((l) => l.routine.agentId === a.id).length + waiting.filter((m) => m.author.kind === 'agent' && m.author.id === a.id).length, 5).top
  return (
    <div className="lv-num">
      <div className="lv-num__top">
        <span className="lv-muted">{L('ui.leve.numbers.todaySoFar')}</span>
        <span className="lv-big">
          {today.length} <small>{things(today.length).replace(/^\d+ /, '')}</small>
        </span>
        {later.length > 0 && <span className="lv-muted lv-num__later">{L('ui.leve.numbers.latercountMoreByTonight', { laterCount: later.length })}</span>}
      </div>
      <div className="lv-line" role="img" aria-label={L('ui.leve.numbers.dayFrom7amTo9pmWithWhatEach')}>
        <span className="lv-line__now" style={{ '--lv-at': x(now) / 100 } as CSSProperties}>
          <span>{L('ui.leve.numbers.now')}</span>
        </span>
        {lanes.map((a) => (
          <div key={a.id} className="lv-line__lane">
            <AgentAvatar agent={a} size={22} still />
            <div className="lv-line__track">
              <span className="lv-line__past" style={{ width: `${x(now)}%` }} />
              {today
                .filter((d) => d.agentId === a.id)
                .map((d) => (
                  <span key={d.id} className="lv-mark" style={{ left: `${x(d.at)}%`, background: agentHex(a) }} title={`${clock(d.at)} · ${d.text}`} />
                ))}
              {waiting
                .filter((m) => m.author.kind === 'agent' && m.author.id === a.id)
                .slice(0, 1)
                .map((m) => (
                  <span key={m.id} className="lv-mark is-waiting" style={{ left: `${x(Math.min(now, Math.max(start, m.at)))}%`, background: agentHex(a) }} title={L('ui.leve.numbers.waitingForYou2')} />
                ))}
              {later
                .filter((l) => l.routine.agentId === a.id)
                .map((l) => (
                  <span key={`${l.routine.id}${l.at}`} className="lv-mark is-later" style={{ left: `${x(l.at)}%`, color: agentHex(a) }} title={`${clock(l.at)} · ${l.routine.name}`} />
                ))}
            </div>
          </div>
        ))}
        <div className="lv-line__axis" aria-hidden>
          {[8, 12, 16, 20].map((h) => (
            <span key={h} style={{ left: `${((h - 7) / 13) * 100}%` }}>
              {h}h
            </span>
          ))}
        </div>
      </div>
      <div className="lv-legend">
        <span>
          <span className="lv-mark lv-mark--key" /> {L('ui.leve.numbers.done')}
        </span>
        <span>
          <span className="lv-mark lv-mark--key is-waiting" /> {L('ui.leve.numbers.waitingForYou')}
        </span>
        <span>
          <span className="lv-mark lv-mark--key is-later" /> {L('ui.leve.numbers.planned')}
        </span>
      </div>
      <Tally all={done} from={dayStart(now)} to={dayStart(now) + DAY} today />
    </div>
  )
}
