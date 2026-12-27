// Routines (spec §14, §17): requests for an agent that run on their own, at a
// time or when something happens (a new item in a connector, a call on the Mac).
// Two ways to see them: the week (the default), where every run sits at its own hour, and a light
// list that starts with what needs me.
import { L, locale } from '../../../shared/lang'
import { nodeOf } from '../../../shared/node-link'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  agentById,
  checkTrigger,
  cleanTimes,
  dateAt,
  describeSchedule,
  isoDay,
  MAX_TIMES,
  nextRun,
  POLL_MINUTES,
  QUIET_DAY_MAX,
  QUIET_IDLE_STOP,
  QUIET_MINUTES,
  timesOf,
  toast,
  validTime,
  WEBHOOK_PORT,
  dmWith,
  navigate,
  removeRoutine,
  runRoutine,
  saveRoutine,
  useStore,
  type Agent,
  type Message,
  type Routine,
  type State,
  type RoutineInput,
  OK_STATUSES,
  type RunStatus,
  type Schedule,
  type Trigger,
  type HookOutside,
  isTeam,
  amAdmin,
  personById,
  teamMode,
  watchRoutine,
  windowless
} from '../store'
import { AdminOnly } from './People'
import { applySource, OutsideSetup, RoutineOutside, sourceHint, sourceOf, SourcePicker, type Source } from './RoutineOutside'
import { Field, Sheet, Toggle, MoreBox } from './Pages'
import { AgentAvatar, Icon, ownColor, shiftWeek, startOfWeek, weekRange } from './ui'
import { Modal } from './Modal'
import { AgentFaces, FACES } from './AgentFaces'
import { Select } from './Select'
import { calledWords, canTurnOn, FAILED, failedWords, finished, firstLine, isOff, listSections, markOf, nextWords, quietWords, routineWords, waitWords, WAITS, type Need, type Occ } from './routines-view'
import { RoutinePrompt } from './RoutinePrompt'

// Sunday first, seven separated by commas in each catalog.
const DAYS = (): string[] => L('ui.routines.dayInitials').split(',')
const DAY_NAMES = (): string[] => L('ui.routines.dayNames').split(',')
const WEEKDAYS = [1, 2, 3, 4, 5]
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]

type Example = { name: string; prompt: string; days: number[]; time: string }
const EXAMPLES = (): Example[] => [
  {
    name: L('ui.routines.goodMorning'),
    prompt: L('ui.routines.giveMeASummaryOfWhatsOpen'),
    days: WEEKDAYS,
    time: '09:00'
  },
  {
    name: L('ui.routines.weekWrapUp'),
    prompt: L('ui.routines.sumUpWhatWeDidThisWeekIn'),
    days: [5],
    time: '17:00'
  },
  {
    name: L('ui.routines.aiNews'),
    prompt: L('ui.routines.takeAScreenshotOfTheNews'),
    days: EVERY_DAY,
    time: '08:30'
  }
]

const LAST = (): Partial<Record<RunStatus, { label: string; tone: string }>> => ({
  working: { label: L('ui.routines.runningNow'), tone: 'is-live' },
  done: { label: L('ui.routines.replied'), tone: 'is-ok' },
  waiting_approval: { label: L('ui.routines.waitingForApproval'), tone: 'is-warn' },
  waiting_input: { label: L('ui.routines.askedAQuestion'), tone: 'is-warn' },
  limit_reached: { label: L('ui.routines.stoppedAtTheLimit'), tone: 'is-danger' },
  failed: { label: L('ui.routines.failed'), tone: 'is-danger' },
  stopped: { label: L('ui.routines.interrupted'), tone: '' },
  interrupted: { label: L('ui.routines.interrupted'), tone: '' }
})

export const webhookUrl = (token: string, port = WEBHOOK_PORT): string => `http://127.0.0.1:${port}/gatilho/${token}`

// A routine started by a call: from the machine Tucano runs on (this computer, or the server in a
// browser), or by a service on the internet ("quando o GitHub chamar").
export function webhookWhen(outside?: HookOutside, server = windowless()): string {
  if (outside) return capital(calledWords(outside))
  return server ? L('ui.routines.whenCalledOnTheServer') : L('ui.routines.whenCalledOnThisComputer')
}
const capital = (s: string): string => s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1)

// "Todo dia às 9h", "A cada 5 min, quando aparecer algo novo em Linear · list_issues"
export function describeRoutine(r: Pick<Routine, 'schedule' | 'trigger'>, connectorName?: string): string {
  const t = r.trigger
  if (!t) return describeSchedule(r.schedule)
  if (t.kind === 'webhook') return webhookWhen(t.outside)
  if (t.kind === 'quiet') return capital(quietWords(t.minutes))
  return L('ui.routines.everyEveryminutesMinWhen', { everyMinutes: t.everyMinutes, connectorName, hasConnectorName: connectorName != null, tool: t.tool })
}

// "hoje 9:00", "amanhã 9:00", "seg, 20/10 9:00"
export function when(at: number): string {
  const d = new Date(at)
  const hm = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toDateString()
  if (d.toDateString() === day(0)) return L('ui.routines.todayHm', { hm })
  if (d.toDateString() === day(1)) return L('ui.routines.tomorrowHm', { hm })
  if (d.toDateString() === day(-1)) return L('ui.routines.yesterdayHm', { hm })
  return `${d.toLocaleDateString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '')} ${hm}`
}

type Repeat = 'week' | 'once' | 'date' | 'month'

type Draft = RoutineInput & { conversationId: string } // '' while the agent's DM doesn't exist yet: created on save

// A fresh copy to open in the form: same content, but no id (saves as new) and no owner (it's yours).
// It starts off, so it doesn't run next to the original until it's turned on; a webhook gets its own address on save.
export function duplicateDraft(r: Routine): Draft {
  return {
    name: `${r.name} ${L('ui.routines.copy')}`,
    prompt: r.prompt,
    agentId: r.agentId,
    conversationId: r.conversationId,
    schedule: { ...r.schedule, days: [...r.schedule.days] },
    enabled: false,
    trigger: r.trigger?.kind === 'webhook' ? { kind: 'webhook', token: '', includeHistory: r.trigger.includeHistory !== false }
      : r.trigger?.kind === 'poll' ? { ...r.trigger, includeHistory: r.trigger.includeHistory !== false }
      : r.trigger ? { ...r.trigger } : undefined
  }
}

// On or off from a list or the card; when the server refuses (a date that has passed), it says why.
const turn = (r: Routine, enabled: boolean): void => void saveRoutine({ ...r, enabled }).catch((e: unknown) => toast(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e)))

type View = 'week' | 'list'
// The way of seeing them picked last, kept while the app is open: the week, the first time.
let lastView: View = 'week'

export function RoutinesPage(): ReactNode {
  const routines = useStore((s) => s.routines)
  const agents = useStore((s) => s.agents.filter(isTeam))
  const runs = useStore(allRuns)
  const [view, setView] = useState<View>(lastView)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [week, setWeek] = useState(() => startOfWeek(Date.now()))
  const [open, setOpen] = useState<{ occ: Occ; rect: DOMRect } | null>(null)
  const [only, setOnly] = useState<string | null>(null)
  const [problems, setProblems] = useState(false)
  const [showOff, setShowOff] = useState(false)
  const now = useNow()

  const show = (v: View): void => {
    lastView = v
    setView(v)
    setOpen(null)
  }
  const blank = (patch: Partial<Draft> = {}, example?: Example): Draft => ({
    name: example?.name ?? '',
    prompt: example?.prompt ?? '',
    agentId: agents[0]?.id ?? '',
    conversationId: '',
    schedule: { days: example?.days ?? WEEKDAYS, time: example?.time ?? '09:00' },
    enabled: true,
    ...patch
  })
  const create = (patch: Partial<Draft> = {}): void => {
    if (agents.length === 0) return
    setOpen(null)
    setDraft(blank(patch))
  }
  const fromExample = (ex: Example): void => {
    if (agents.length === 0) return
    setOpen(null)
    setDraft(blank({}, ex))
  }

  // ← → change the week, T comes back to this one (in the week), N creates, Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]')
      if (draft || typing || e.metaKey || e.ctrlKey || e.altKey) return
      const inWeek = view === 'week'
      if (inWeek && e.key === 'ArrowLeft') setWeek((w) => shiftWeek(w, -1))
      else if (inWeek && e.key === 'ArrowRight') setWeek((w) => shiftWeek(w, 1))
      else if (inWeek && e.key.toLowerCase() === 't') setWeek(startOfWeek(Date.now()))
      else if (e.key.toLowerCase() === 'n') create()
      else if (e.key === 'Escape') setOpen(null)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const mine = (agentId: string): boolean => !only || only === agentId
  const days = Array.from({ length: 7 }, (_, i) => dayAt(week, i))
  const end = dayAt(week, 7)
  // A routine that's off keeps its place in the week; a deleted one leaves it with its runs.
  const occs = [...runs, ...planned(routines, week, now)].filter((o) => o.routine && o.at >= week && o.at < end)
  const grid = occs
  const failedHere = occs.filter((o) => !o.upcoming && o.status && FAILED.has(o.status) && mine(o.agentId)).length
  const onlyProblems = problems && failedHere > 0
  // Dimmed: another agent's (with one picked), or one that went fine while looking at what failed.
  const dim = (list: Occ[]): boolean => list.every((o) => !mine(o.agentId)) || (onlyProblems && !list.some((o) => markOf(o) === 'bad'))
  const watching = routines.filter((r) => r.enabled && r.trigger)
  const off = routines.filter((r) => !r.enabled && !finished(r, now))
  const people = agents.filter((a) => routines.some((r) => r.agentId === a.id))

  // Only the hours that have something, with some room, and at least a working day.
  const hours = grid.map((o) => new Date(o.at).getHours())
  if (now >= week && now < end) hours.push(new Date(now).getHours())
  let h0 = hours.length ? Math.max(0, Math.min(...hours) - 1) : 8
  let h1 = hours.length ? Math.min(24, Math.max(...hours) + 2) : 18
  if (h1 - h0 < 9) (h1 = Math.min(24, h0 + 9)), (h0 = Math.max(0, h1 - 9))

  const pick = (occ: Occ, rect: DOMRect): void => setOpen({ occ, rect })

  return (
    <Sheet
      fill
      title={L('ui.routines.routines')}
      actions={
        <button className="btn btn--primary btn--sm" disabled={agents.length === 0} title={L('ui.routines.newRoutineN')} onClick={() => create()}>
          <Icon name="plus" size={14} /> {L('ui.routines.newRoutine')}
        </button>
      }
    >
      <div className="rt-bar">
        <div className="segmented rt-bar__views" role="radiogroup" aria-label={L('ui.routines.howToSeeThem')}>
          {(
            [
              ['week', L('ui.routines.week')],
              ['list', L('ui.routines.list')]
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={view === k} className={view === k ? 'is-active' : ''} onClick={() => show(k)}>
              {label}
            </button>
          ))}
        </div>
        {view === 'week' && (
          <>
            <span className="rt-bar__range">{weekRange(week)}</span>
            <div className="cal-nav">
              <button title={L('ui.routines.previousWeek')} onClick={() => setWeek(shiftWeek(week, -1))}>
                <Icon name="back" size={14} />
              </button>
              <button title={L('ui.routines.thisWeekT')} onClick={() => setWeek(startOfWeek(Date.now()))}>
                {L('ui.routines.today')}
              </button>
              <button title={L('ui.routines.nextWeek')} onClick={() => setWeek(shiftWeek(week, 1))}>
                <Icon name="back" size={14} />
              </button>
            </div>
          </>
        )}
        <span className="grow" />
        {view === 'week' && failedHere > 0 && (
          <button
            className={`rt-failed ${onlyProblems ? 'is-on' : ''}`}
            aria-pressed={onlyProblems}
            title={onlyProblems ? L('ui.routines.showAll') : L('ui.routines.highlightOnlyTheOnesThat')}
            onClick={() => setProblems(!onlyProblems)}
          >
            <i />
            {failedHere === 1 ? L('ui.routines.n1Failed') : L('ui.routines.failedhereFailed', { failedHere })}
            {onlyProblems && <Icon name="x" size={11} />}
          </button>
        )}
        {people.length > 1 && (
          <div className="rt-agent">
            <Select
              aria-label={L('ui.routines.filterRoutinesByAgent')}
              value={only ?? ''}
              onChange={(v) => setOnly(v || null)}
              options={[{ value: '', label: L('ui.routines.allAgents') }, ...people.map((a) => ({ value: a.id, label: a.name }))]}
            />
          </div>
        )}
      </div>

      {view === 'week' ? (
        <>
          {watching.length > 0 && (
            <div className="cal-watch">
              <span className="cal-watch__label">{L('ui.routines.eventTriggeredRoutines')}</span>
              {watching.map((r) => {
                const a = agents.find((x) => x.id === r.agentId)
                return (
                  <button
                    key={r.id}
                    className={`cal-watch__chip ${!mine(r.agentId) || onlyProblems ? 'is-dim' : ''}`}
                    onClick={(e) => pick({ key: `watch-${r.id}`, routine: r, name: r.name, agentId: r.agentId, at: 0, conversationId: r.conversationId }, e.currentTarget.getBoundingClientRect())}
                  >
                    <i />
                    {a && <AgentAvatar agent={a} size={15} />}
                    {r.name}
                  </button>
                )
              })}
            </div>
          )}

          <Calendar
            days={days}
            grid={grid}
            h0={h0}
            h1={h1}
            now={now}
            dim={dim}
            selected={open?.occ.key}
            empty={routines.length === 0}
            onPick={pick}
            onSlot={(day, time) => create({ schedule: { days: [new Date(day).getDay()], time } })}
            onExample={fromExample}
          />

          {off.length > 0 && (
            <footer className="cal-foot">
              <button className="text-btn" onClick={() => setShowOff(!showOff)}>
                {off.length === 1 ? L('ui.routines.n1RoutineOff') : L('ui.routines.offcountRoutinesOff', { offCount: off.length })} {showOff ? '▾' : '▸'}
              </button>
            </footer>
          )}
          {showOff && off.length > 0 && (
            <div className="cal-off">
              {off.map((r) => {
                const a = agents.find((x) => x.id === r.agentId)
                return (
                  <div key={r.id} className="cal-off__row">
                    {a && <AgentAvatar agent={a} size={18} />}
                    <strong className="truncate">{r.name}</strong>
                    <span className="muted small truncate">{describeRoutine(r)}</span>
                    <span className="grow" />
                    <button className="text-btn" onClick={() => setDraft({ ...r })}>
                      {L('ui.routines.edit')}
                    </button>
                    <Toggle on={r.enabled} onChange={(enabled) => turn(r, enabled)} />
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : (
        <RoutineList routines={routines.filter((r) => mine(r.agentId))} runs={runs} now={now} empty={routines.length === 0} onPick={pick} onEdit={(r) => (setOpen(null), setDraft({ ...r }))} onExample={fromExample} />
      )}

      {open && <Popover occ={open.occ} rect={open.rect} onClose={() => setOpen(null)} onEdit={(r) => (setOpen(null), setDraft({ ...r }))} onDuplicate={(r) => (setOpen(null), setDraft(duplicateDraft(r)))} />}

      {draft && (
        <Modal usage="routine" title={draft.id ? L('ui.routines.editRoutine') : L('ui.routines.newRoutine')} variant="form" onClose={() => setDraft(null)}>
          <RoutineForm key={draft.id ?? 'new'} draft={draft} onChange={setDraft} onClose={() => setDraft(null)} />
        </Modal>
      )}
    </Sheet>
  )
}

// ---------- the week ----------

const HOUR = 56 // px per hour
const BLOCK = 34 // px, two lines: the name, then the agent and the time

function useNow(): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

const dayAt = (week: number, i: number): number => {
  const d = new Date(week)
  d.setDate(d.getDate() + i)
  return d.getTime()
}
// The next midnight: a day is 23 or 25 hours long when the clock changes.
const dayEnd = (d: number): number => dayAt(d, 1)
const hm = (t: number): string => new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

// What actually ran: each request a routine posted, with the agent's reply after it. Worked out per
// conversation, once per change of it, so a reply elsewhere doesn't redo the calendar.
const runsCache = new WeakMap<Message[], { routines: Routine[]; occs: Occ[] }>()
function allRuns(s: State): Occ[] {
  return Object.values(s.messages).flatMap((list) => {
    const had = runsCache.get(list)
    if (had?.routines === s.routines) return had.occs
    const occs = runsOf(list, s.routines)
    runsCache.set(list, { routines: s.routines, occs })
    return occs
  })
}

// In one conversation's messages, oldest first.
function runsOf(messages: Message[], routines: Routine[]): Occ[] {
  const out: Occ[] = []
  messages.forEach((ask, i) => {
    if (ask.author.kind !== 'routine') return
    const id = ask.author.id
    const r = routines.find((x) => x.id === id)
    let reply: Message | undefined
    for (let j = i + 1; j < messages.length && !reply; j++) {
      const m = messages[j]!
      if (m.author.kind === 'agent' && (!r || m.author.id === r.agentId)) reply = m
    }
    const agentId = r?.agentId ?? (reply?.author.kind === 'agent' ? reply.author.id : undefined)
    if (!agentId) return
    out.push({ key: ask.id, routine: r, name: r?.name ?? ask.routine?.name ?? L('ui.routines.routine'), agentId, at: ask.at, conversationId: ask.conversationId, status: reply?.run?.status, replyId: reply?.id, reply })
  })
  return out
}

// What's still to come this week, from each routine's clock — the ones that are off too: a routine
// the person turned off keeps its place in the week, greyed, so it can be turned back on from its
// own panel. Only a deleted routine leaves the timetable.
function planned(routines: Routine[], week: number, now: number): Occ[] {
  const out: Occ[] = []
  for (const r of routines) {
    if (r.trigger) continue
    // A one-off (a date too) is at its next time; a repeating one, each time it falls in the week.
    // While it's off the core keeps no next time, so it is read from its own clock — unless it's finished.
    const times: number[] = []
    if (r.schedule.once) {
      const at = r.nextAt ?? (finished(r, now) ? undefined : nextRun(r.schedule, Math.max(week, now) - 1))
      if (at !== undefined) times.push(at)
    } else for (let t = nextRun(r.schedule, Math.max(week, now) - 1); t !== undefined && t < dayAt(week, 7); t = nextRun(r.schedule, t)) times.push(t)
    for (const t of times) if (t > now) out.push({ key: `${r.id}-${t}`, routine: r, name: r.name, agentId: r.agentId, at: t, conversationId: r.conversationId, upcoming: true })
  }
  return out
}

// A run's state in words, for a tick's or a block's tooltip.
const statusWords = (o: Occ): string => (o.upcoming ? (isOff(o) ? L('ui.routines.off') : L('ui.routines.willRun')) : (o.status && LAST()[o.status]?.label) || '')

function Calendar({
  days,
  grid,
  h0,
  h1,
  now,
  dim,
  selected,
  empty,
  onPick,
  onSlot,
  onExample
}: {
  days: number[]
  grid: Occ[]
  h0: number
  h1: number
  now: number
  dim: (list: Occ[]) => boolean
  selected?: string
  empty: boolean
  onPick: (occ: Occ, rect: DOMRect) => void
  onSlot: (day: number, time: string) => void
  onExample: (ex: Example) => void
}): ReactNode {
  const agents = useStore((s) => s.agents)
  const scroller = useRef<HTMLDivElement>(null)
  const [ghost, setGhost] = useState<{ day: number; min: number } | null>(null)
  const today = new Date(now).toDateString()
  const occs = grid

  // A crowded hour grows taller (same for all seven days, so rows stay aligned) instead of
  // pushing its routines into the next hours. Extra room accrues at the end of the hour.
  const { offsets, total } = useMemo(() => {
    const n = h1 - h0
    const heights = Array.from({ length: n }, () => HOUR)
    for (const d of days) {
      const last = Array.from({ length: n }, () => -Infinity)
      for (const o of occs.filter((x) => x.at >= d && x.at < dayEnd(d)).sort((a, b) => a.at - b.at)) {
        const t = new Date(o.at)
        const i = t.getHours() - h0
        if (i < 0 || i >= n) continue
        const top = Math.max((t.getMinutes() / 60) * HOUR, (last[i] ?? -Infinity) + BLOCK + 2)
        last[i] = top
        heights[i] = Math.max(heights[i] ?? HOUR, Math.ceil(top + BLOCK + 2)) // whole pixels keep the hour lines sharp
      }
    }
    const offsets: number[] = []
    let sum = 0
    for (const h of heights) {
      offsets.push(sum)
      sum += h
    }
    return { offsets, total: sum }
  }, [days, occs, h0, h1])
  const y = (hour: number, minute: number): number => (offsets[Math.max(0, Math.min(offsets.length - 1, hour - h0))] ?? 0) + (minute / 60) * HOUR

  // Opens on the first thing of the week (or now, when the week is empty).
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const focus = occs.length ? Math.min(...occs.map((o) => new Date(o.at).getHours())) : days.some((d) => new Date(d).toDateString() === today) ? new Date(now).getHours() : h0
    el.scrollTop = Math.max(0, y(focus, 0) - 1.5 * HOUR)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]])

  const slot = (e: React.MouseEvent<HTMLDivElement>): number => {
    const py = e.clientY - e.currentTarget.getBoundingClientRect().top
    let row = offsets.length - 1
    while (row > 0 && (offsets[row] ?? 0) > py) row--
    const half = Math.min(1, Math.floor(((py - (offsets[row] ?? 0)) / HOUR) * 2))
    return Math.max(h0 * 60, Math.min(h1 * 60 - 30, (h0 + row) * 60 + half * 30))
  }
  const time = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

  return (
    <div className="cal">
      <div className="cal__days">
        <span />
        {days.map((d) => {
          const date = new Date(d)
          const isToday = date.toDateString() === today
          return (
            <div key={d} className={`cal__day ${isToday ? 'is-today' : dayEnd(d) <= now ? 'is-past' : ''}`}>
              <span>{date.toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')}</span>
              <b>{date.getDate()}</b>
            </div>
          )
        })}
      </div>
      <div className="cal__scroll" ref={scroller}>
        <div className="cal__grid" style={{ height: total }}>
          <div className="cal__hours">
            {Array.from({ length: h1 - h0 }, (_, i) => (
              <span key={i} style={{ top: offsets[i] }}>
                {String(h0 + i).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          {days.map((d) => {
            const isToday = new Date(d).toDateString() === today
            const list = occs.filter((o) => o.at >= d && o.at < dayEnd(d)).sort((a, b) => a.at - b.at)
            // Blocks closer than their height stack down under each other, but only inside their own hour (its row is tall enough).
            let bottom = -Infinity
            let rowHour = -1
            const placed = list.map((o) => {
              const t = new Date(o.at)
              if (t.getHours() !== rowHour) {
                rowHour = t.getHours()
                bottom = -Infinity
              }
              const top = Math.max(y(rowHour, t.getMinutes()), bottom + 2)
              bottom = top + BLOCK
              return { o, top }
            })
            return (
              <div
                key={d}
                className={`cal__col ${isToday ? 'is-today' : ''}`}
                onMouseMove={(e) => e.target === e.currentTarget && setGhost({ day: d, min: slot(e) })}
                onMouseLeave={() => setGhost(null)}
                onClick={(e) => e.target === e.currentTarget && onSlot(d, time(slot(e)))}
              >
                {offsets.map((top, i) => (
                  <div key={i} className="cal__line" style={{ top }} />
                ))}
                {ghost?.day === d && (
                  <div className="cal__ghost" style={{ top: y(Math.floor(ghost.min / 60), ghost.min % 60) }}>
                    <Icon name="plus" size={11} /> {time(ghost.min)}
                  </div>
                )}
                {placed.map(({ o, top }) => {
                  const a = agents.find((x) => x.id === o.agentId)
                  const mark = markOf(o)
                  const live = mark === 'live'
                  const off = isOff(o)
                  return (
                    <button
                      key={o.key}
                      className={`cal__ev cal__ev--two ${o.upcoming ? '' : 'is-past'} ${live ? 'is-live' : ''} ${off ? 'is-off' : ''} ${selected === o.key ? 'is-selected' : ''} ${dim([o]) ? 'is-dim' : ''} c-${a?.color ?? 'graphite'}`}
                      style={{ ...(a ? ownColor(a) : {}), top }}
                      title={`${hm(o.at)} · ${o.name}${statusWords(o) ? ` · ${statusWords(o)}` : ''}`}
                      onMouseEnter={() => setGhost(null)}
                      onClick={(e) => onPick(o, e.currentTarget.getBoundingClientRect())}
                    >
                      <span className="cal__ev-top">
                        <strong>{o.name}</strong>
                        {(mark === 'ok' || mark === 'wait' || mark === 'bad') && <i className={`cal__mark is-${mark}`} />}
                      </span>
                      <span className="cal__ev-sub">
                        {a && <AgentAvatar agent={a} size={12} busy={live} />}
                        <span className="truncate">
                          {a ? `${a.name} · ` : ''}
                          {hm(o.at)}
                        </span>
                      </span>
                    </button>
                  )
                })}
                {isToday && now >= d && <div className="cal__now" style={{ top: y(new Date(now).getHours(), new Date(now).getMinutes()) }} />}
              </div>
            )
          })}
        </div>
        {empty && (
          <div className="cal__empty">
            <strong>{L('ui.routines.clickATimeSlotToCreateARoutine')}</strong>
            <span>{L('ui.routines.orStartFromOneOfThese')}</span>
            <Examples onExample={onExample} />
          </div>
        )}
      </div>
    </div>
  )
}

function Examples({ onExample }: { onExample: (ex: Example) => void }): ReactNode {
  return (
    <div>
      {EXAMPLES().map((ex) => (
        <button key={ex.name} onClick={() => onExample(ex)}>
          {ex.name} <span>{describeSchedule(ex)}</span>
        </button>
      ))}
    </div>
  )
}

// ---------- the list ----------

// Someone else's own routine, or the channel's for a member: seen, not changed here (the editor says why).
const mayChangeIn = (admin: boolean, you: string | undefined) => (r: Routine): boolean => admin || (r.scope !== 'channel' && (!r.owner || r.owner === you))

// What a row opens the card on: its last run, or the next one, or the routine itself.
const occOf = (r: Routine, last: Occ | undefined, next: number | undefined): Occ =>
  last ?? { key: next ? `${r.id}-${next}` : `routine-${r.id}`, routine: r, name: r.name, agentId: r.agentId, at: next ?? 0, conversationId: r.conversationId, upcoming: !!next }

// The card opens beside the name, not beside the whole row.
const nameRect = (e: React.MouseEvent<HTMLElement>): DOMRect => (e.currentTarget.querySelector('.rt-row__name') ?? e.currentTarget).getBoundingClientRect()

function RoutineList({
  routines,
  runs,
  now,
  empty,
  onPick,
  onEdit,
  onExample
}: {
  routines: Routine[]
  runs: Occ[]
  now: number
  empty: boolean
  onPick: (occ: Occ, rect: DOMRect) => void
  onEdit: (r: Routine) => void
  onExample: (ex: Example) => void
}): ReactNode {
  const agents = useStore((s) => s.agents)
  const connectors = useStore((s) => s.connectors)
  const admin = useStore(amAdmin)
  const you = useStore((s) => s.you)
  const mayChange = mayChangeIn(admin, you)
  const { needs, next, off } = useMemo(() => listSections(routines, runs, now), [routines, runs, now])
  // One problem is open at a time: the first, until another is picked (or it's closed).
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  const expanded = picked === undefined ? needs[0]?.routine.id : picked
  const [showOff, setShowOff] = useState(false)

  const agentOf = (r: Routine): Agent | undefined => agents.find((a) => a.id === r.agentId)
  const words = (r: Routine): string => routineWords(r, r.trigger?.kind === 'poll' ? connectors.find((c) => c.id === (r.trigger as { connectorId: string }).connectorId)?.name : undefined, windowless())
  const who = (r: Routine): ReactNode => {
    const a = agentOf(r)
    return (
      <>
        {a ? <AgentAvatar agent={a} size={20} /> : <span className="rt-row__noavatar" />}
        <span className="rt-row__name">{r.name}</span>
        <span className="rt-row__sub">
          {a ? `${a.name} · ` : ''}
          {words(r)}
        </span>
      </>
    )
  }

  if (empty)
    return (
      <div className="rt-list">
        <div className="rt-empty">
          <strong>{L('ui.routines.noRoutinesYet')}</strong>
          <span>{L('ui.routines.createARoutineWithNewRoutine')}</span>
          <Examples onExample={onExample} />
        </div>
      </div>
    )

  return (
    <div className="rt-list">
      <div className="rt-list__inner">
        {needs.length > 0 && (
          <section className="rt-sec">
            <h2 className="rt-sec__title">
              {L('ui.routines.needsYou')} · {needs.length}
            </h2>
            {needs.map((n) => (
              <NeedRow key={n.routine.id} need={n} now={now} open={expanded === n.routine.id} mayChange={mayChange(n.routine)} who={who(n.routine)} onToggle={() => setPicked(expanded === n.routine.id ? null : n.routine.id)} onPick={onPick} />
            ))}
          </section>
        )}

        {(next.length > 0 || off.length > 0) && (
          <section className="rt-sec">
            {next.length > 0 && <h2 className="rt-sec__title">{L('ui.routines.comingUp')}</h2>}
            {next.map(({ routine: r, next: at, last }) => {
              const live = last?.status === 'working'
              return (
                <div key={r.id} className="rt-row">
                  <button className="rt-row__open rt-open" onClick={(e) => onPick(occOf(r, last, at), nameRect(e))}>
                    {who(r)}
                    <span className="rt-row__last">{live ? L('ui.routines.runningNow2') : last ? (last.reply?.text ? firstLine(last.reply.text) : statusWords(last)) : L('ui.routines.hasntRunYet')}</span>
                  </button>
                  <span className="rt-row__acts">
                    {mayChange(r) && (
                      <button className="text-btn" disabled={live} onClick={() => runRoutine(r.id)}>
                        {L('ui.routines.runNow')}
                      </button>
                    )}
                    <Toggle on={r.enabled} label={L('ui.routines.turnNameOnOrOff', { name: r.name })} onChange={(enabled) => turn(r, enabled)} />
                  </span>
                  <span className={`rt-row__next ${r.trigger ? 'is-watch' : ''}`}>
                    {r.trigger ? (
                      <>
                        <i />
                        {L('ui.routines.watching')}
                      </>
                    ) : at ? (
                      nextWords(at, now)
                    ) : (
                      ''
                    )}
                  </span>
                </div>
              )
            })}
            {off.length > 0 && (
              <button className="text-btn rt-offbtn" aria-expanded={showOff} onClick={() => setShowOff(!showOff)}>
                {off.length === 1 ? L('ui.routines.n1Off') : L('ui.routines.offcountOff', { offCount: off.length })} <span className={showOff ? 'is-open' : ''}>›</span>
              </button>
            )}
            {showOff &&
              off.map((r) => (
                <div key={r.id} className="rt-row is-off">
                  <button className="rt-row__open rt-open" onClick={(e) => onPick(occOf(r, runs.filter((o) => o.routine?.id === r.id).at(-1), undefined), nameRect(e))}>
                    {who(r)}
                    <span className="rt-row__last" />
                  </button>
                  <span className="rt-row__acts is-shown">
                    <button className="text-btn" onClick={() => onEdit(r)}>
                      {L('ui.routines.edit')}
                    </button>
                    {finished(r, now) && <span className="rt-row__done">{L('ui.routines.ranWhen', { when: when(r.lastAt!) })}</span>}
                    {canTurnOn(r, now) && <Toggle on={r.enabled} label={L('ui.routines.turnNameOn', { name: r.name })} onChange={(enabled) => turn(r, enabled)} />}
                  </span>
                </div>
              ))}
          </section>
        )}
      </div>
    </div>
  )
}

// A routine that failed or waits on me: what happened at the right; opened, why, and what to do.
function NeedRow({ need, now, open, mayChange, who, onToggle, onPick }: { need: Need; now: number; open: boolean; mayChange: boolean; who: ReactNode; onToggle: () => void; onPick: (occ: Occ, rect: DOMRect) => void }): ReactNode {
  const { routine: r, occ, kind, okSince } = need
  const failed = kind === 'failed'
  const later = okSince === 0 ? '' : okSince === 1 ? L('ui.routines.afterThatItRanOnceAsUsual') : L('ui.routines.afterThatItRanOksinceTimes', { okSince })
  const why = failed
    ? `${occ.reply?.run?.error ?? (occ.status === 'limit_reached' ? L('ui.routines.itStoppedAtTheAgentsUsage') : L('ui.routines.runFailedWithoutReporting'))}${later}`
    : occ.status === 'waiting_input'
      ? L('ui.routines.itAskedAQuestionInTheConversation')
      : L('ui.routines.itStoppedAtAStepThatNeeds')
  const go = (): void => navigate({ kind: 'conversation', id: occ.conversationId, message: occ.replyId })
  return (
    <div className={`rt-need ${open ? 'is-open' : ''}`}>
      <button className="rt-row__open rt-need__head" aria-expanded={open} onClick={onToggle}>
        {who}
        <span className="grow" />
        <span className={`rt-need__what ${failed ? 'is-bad' : 'is-wait'}`}>
          <i />
          {failed ? failedWords(occ.at, now) : waitWords(occ.status)}
        </span>
      </button>
      {open && (
        <div className="rt-need__body">
          <p>{why}</p>
          <div className="rt-need__acts">
            {failed && mayChange && (
              <button className="btn btn--sm btn--primary" onClick={() => runRoutine(r.id)}>
                <Icon name="play" size={12} /> {L('ui.routines.runNow')}
              </button>
            )}
            <button className={`btn btn--sm ${failed ? '' : 'btn--primary'}`} onClick={go}>
              {L('ui.routines.openTheConversation')}
            </button>
            <button className="icon-btn rt-more" title={L('ui.routines.more')} aria-label={L('ui.routines.more')} onClick={(e) => onPick(occ, e.currentTarget.getBoundingClientRect())}>
              •••
            </button>
          </div>
        </div>
      )}
    </div>
  )
}


function Hook({ token }: { token: string }): ReactNode {
  const [copied, setCopied] = useState(false)
  const port = useStore((s) => s.webhookPort)
  const cmd = `curl -d "${L('ui.routines.whatHappened')}" ${webhookUrl(token, port)}`
  return (
    <div className="row row--center routine__hook">
      <code className="small grow truncate">{cmd}</code>
      <button className="btn btn--xs" onClick={() => void navigator.clipboard.writeText(cmd).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}>
        {copied ? L('ui.routines.copied') : L('ui.routines.copy2')}
      </button>
    </div>
  )
}

// A routine's card, next to the block: what it does, how it's been going, and what to do with it.
function Popover({ occ, rect, onClose, onEdit, onDuplicate }: { occ: Occ; rect: DOMRect; onClose: () => void; onEdit: (r: Routine) => void; onDuplicate: (r: Routine) => void }): ReactNode {
  const r = useStore((s) => (occ.routine ? s.routines.find((x) => x.id === occ.routine!.id) : undefined))
  const agent = useStore((s) => agentById(s, occ.agentId))
  const conv = useStore((s) => s.conversations.find((c) => c.id === (r?.conversationId ?? occ.conversationId)))
  const history = useStore((s) => (r ? allRuns(s).filter((o) => o.routine?.id === r.id) : []))
  const connector = useStore((s) => (r?.trigger?.kind === 'poll' ? s.connectors.find((c) => c.id === (r.trigger as { connectorId: string }).connectorId) : undefined))
  const now = useNow()
  const [confirm, setConfirm] = useState(false)
  // Someone else's own routine, or the channel's for a member: seen, not changed here (the editor says why).
  const mayChange = useStore((s) => !r || amAdmin(s) || (r.scope !== 'channel' && (!r.owner || r.owner === s.you)))
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  // A long request opened whole: the panel grows, and places itself again to stay inside the window.
  const [whole, setWhole] = useState(false)
  useEffect(() => setWhole(false), [occ.key])

  // Beside the block, inside the window; closes on a click elsewhere.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = rect.right + 10 + w < window.innerWidth - 12 ? rect.right + 10 : Math.max(12, rect.left - 10 - w)
    const top = Math.min(Math.max(12, rect.top - 12), window.innerHeight - h - 12)
    setPos({ left, top })
  }, [rect, occ.key, whole])
  useEffect(() => {
    const away = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('.cal__ev, .cal-watch__chip, .rt-open, .rt-more, .modal')) onClose()
    }
    window.addEventListener('mousedown', away)
    return () => window.removeEventListener('mousedown', away)
  }, [onClose])

  const live = occ.status === 'working' || history.at(-1)?.status === 'working'
  const where = conv?.kind === 'channel' ? `#${conv.name}` : 'DM'
  const status = occ.status ? LAST()[occ.status] : undefined
  const happened = !occ.upcoming && occ.at > 0
  const go = (o: { conversationId: string; replyId?: string }): void => (onClose(), navigate({ kind: 'conversation', id: o.conversationId, message: o.replyId }))

  return (
    <div ref={ref} className="cal-pop" style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}>
      <div className="cal-pop__top">
        {agent && <AgentAvatar agent={agent} size={18} busy={live} />}
        <span className="truncate">
          {agent?.name ?? L('ui.routines.agent')} · {where}
        </span>
        <span className="grow" />
        {r && canTurnOn(r, now) && <Toggle on={r.enabled} onChange={(enabled) => turn(r, enabled)} />}
        <button className="icon-btn" title={L('ui.routines.closeEsc')} onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <h3>{occ.name}</h3>
      <p className="cal-pop__when">
        {happened ? (
          <span>
            {L('ui.routines.ran')} {when(occ.at)}
            {status && <span className={`cal-pop__status ${status.tone}`}> · {status.label}</span>}
          </span>
        ) : occ.upcoming ? (
          <span>{isOff(occ) ? L('ui.routines.offWouldRun') : L('ui.routines.willRun2')} {when(occ.at)}</span>
        ) : null}
        {r && <span className="cal-pop__rule">{describeRoutine(r, connector?.name)}</span>}
        {!r && <span className="cal-pop__rule">{L('ui.routines.thisRoutineWasDeleted')}</span>}
      </p>
      {r && <RoutinePrompt text={r.prompt} className="cal-pop__prompt" lines={5} perLine={52} open={whole} onOpen={setWhole} />}
      {r?.trigger?.kind === 'webhook' && !r.trigger.outside && <Hook token={r.trigger.token} />}
      {r?.trigger?.kind === 'webhook' && <RoutineOutside r={r} mayChange={mayChange} />}
      {r?.trigger?.kind === 'poll' && r.trigger.error && (
        <p className="cal-pop__error" title={r.trigger.error}>
          {L('ui.routines.couldntReadTheConnectorCheck', { name: connector?.name, hasName: connector?.name != null })}
          <span className="muted small"> ({r.trigger.error})</span>
        </p>
      )}
      {history.length > 0 && (
        <div className="cal-pop__runs">
          {history.slice(-14).map((h) => (
            <button
              key={h.key}
              className={h.status === 'working' ? 'is-live' : h.status && WAITS.has(h.status) ? 'is-wait' : h.status && OK_STATUSES.has(h.status) ? 'is-ok' : h.status ? 'is-bad' : ''}
              title={`${when(h.at)}${h.status && LAST()[h.status] ? ` · ${LAST()[h.status]!.label}` : ''}`}
              onClick={() => go(h)}
            />
          ))}
          <span>{history.length === 1 ? L('ui.routines.ranOnce') : L('ui.routines.ranHistorycountTimes', { historyCount: history.length })}</span>
        </div>
      )}
      <div className="cal-pop__acts">
        {confirm ? (
          <>
            <span className="small">{L('ui.routines.deleteNameTheRepliesItAlready', { name: occ.name })}</span>
            <span className="grow" />
            <button className="btn btn--sm btn--ghost" onClick={() => setConfirm(false)}>
              {L('ui.routines.cancel')}
            </button>
            <button className="btn btn--sm btn--danger" onClick={() => (r && removeRoutine(r.id), onClose())}>
              {L('ui.routines.delete')}
            </button>
          </>
        ) : (
          <>
            {r && mayChange && (
              <button className="btn btn--sm btn--primary" disabled={live} onClick={() => runRoutine(r.id)}>
                <Icon name="play" size={12} /> {L('ui.routines.runNow')}
              </button>
            )}
            {(happened || history.length > 0) && (
              <button className="btn btn--sm" onClick={() => go(happened ? occ : history.at(-1)!)}>
                {happened ? L('ui.routines.seeTheReply') : L('ui.routines.seeTheLastOne')}
              </button>
            )}
            <span className="grow" />
            {r && (
              <>
                <button className="icon-btn" title={L('ui.routines.duplicate')} onClick={() => onDuplicate(r)}>
                  <Icon name="copy" size={14} />
                </button>
                <button className="icon-btn" title={L('ui.routines.edit')} onClick={() => onEdit(r)}>
                  <Icon name="edit" size={14} />
                </button>
                {mayChange && (
                  <button className="icon-btn" title={L('ui.routines.delete')} onClick={() => setConfirm(true)}>
                    <Icon name="trash" size={14} />
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function RoutineForm({ draft, onChange, onClose }: { draft: Draft; onChange: (d: Draft) => void; onClose: () => void }): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam))
  const conversations = useStore((s) => s.conversations)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const agent = agents.find((a) => a.id === draft.agentId)
  // With a team: a routine is one's own ("só pra mim") or the channel's (admins make those, and
  // they tell only who asks to be told). Someone else's own routine is theirs (or an admin's) to change.
  const team = useStore(teamMode)
  const admin = useStore(amAdmin)
  const you = useStore((s) => s.you)
  const saved = draft.id ? (draft as Partial<Routine>) : undefined
  const ownerName = useStore((s) => personById(s, saved?.owner)?.name)
  const locked = team && !!saved && !admin && (saved.scope === 'channel' || (!!saved.owner && saved.owner !== you))
  const scope = draft.scope ?? 'me'
  const [watch, setWatch] = useState(() => !!saved?.watchers?.includes(you))
  const dm = conversations.find((c) => c.kind === 'dm' && c.name === draft.agentId)
  // Not a conversation between two people, unless this routine already posts in one.
  const channels = conversations.filter((c) => c.kind === 'channel' && c.members.includes(draft.agentId) && (!c.pair || c.id === draft.conversationId))
  // An empty or stale choice means the agent's DM.
  const target = channels.some((c) => c.id === draft.conversationId) ? draft.conversationId : ''
  // Folded, the form still says where it posts, and who sees it.
  const room = channels.find((c) => c.id === target)
  const place = room ? L('ui.routines.inRoom', { name: room.name }) : team && scope === 'channel' ? L('ui.routines.pickAChannel') : L('ui.routines.inTheDm', { name: agent?.name, hasName: agent?.name != null })
  const postsLine = team ? `${scope === 'channel' ? L('ui.routines.channels') : saved?.owner && saved.owner !== you && ownerName ? L('ui.routines.onlyForOwnername', { ownerName }) : L('ui.routines.justForMe')} · ${place}` : place
  const set = (patch: Partial<Draft>): void => onChange({ ...draft, ...patch })
  const days = draft.schedule.days
  // How a routine at a time repeats: the days of each week, once, on a date, or a day of every month.
  const mode: Repeat = draft.schedule.date !== undefined ? 'date' : draft.schedule.monthDay !== undefined ? 'month' : draft.schedule.once ? 'once' : 'week'
  // Several times a day go with a week's days and a day of the month; once and a date run at one.
  const several = mode === 'week' || mode === 'month'
  const times = several ? timesOf(draft.schedule) : [draft.schedule.time]
  const repeat = (m: Repeat): void => {
    const time = draft.schedule.time
    const many = (m === 'week' || m === 'month') && draft.schedule.times ? { times: draft.schedule.times } : {}
    const schedule: Schedule =
      m === 'date'
        ? { days: [], time, once: true, date: isoDay(Date.now() + 86_400_000) }
        : m === 'month'
          ? { days: EVERY_DAY, time, ...many, monthDay: new Date().getDate() }
          : m === 'once'
            ? { days: EVERY_DAY, time, once: true }
            : { days: mode === 'week' ? days : WEEKDAYS, time, ...many }
    set({ schedule })
  }
  // The list as it's typed (put in order once a field is left); the first is also `time`.
  const setTimes = (list: string[]): void => set({ schedule: { ...draft.schedule, time: list[0] ?? '', times: list.length > 1 ? list : undefined } })
  // Once every one is a time: one left empty stays, and says so, rather than going quietly.
  const tidyTimes = (): void => {
    if (!times.every(validTime)) return
    const clean = cleanTimes(times)
    if (clean.length && clean.join() !== times.join()) setTimes(clean)
  }
  // A new time an hour after the last one, or the next free hour.
  const addTime = (): void => {
    const last = Number((times.at(-1) ?? '08:00').slice(0, 2))
    const min = (times.at(-1) ?? '08:00').slice(3, 5)
    for (let h = 1; h < 24; h++) {
      const next = `${String((last + h) % 24).padStart(2, '0')}:${min}`
      if (!times.includes(next)) return setTimes(cleanTimes([...times, next]))
    }
  }
  const repeated = times.filter((x, i) => times.indexOf(x) !== i)
  const timeError = !times.every(validTime)
    ? times.length > 1
      ? L('ui.routines.fillInEachTimeOrRemoveThe')
      : L('ui.routines.pickATime')
    : repeated.length
      ? L('ui.routines.thatTimeIsAlreadyOnTheList')
      : null
  const noDays = (mode === 'week' || mode === 'once') && days.length === 0
  const perWeek = days.length * times.length
  const past = mode === 'date' && !!draft.schedule.date && validTime(draft.schedule.time) && dateAt(draft.schedule.date, draft.schedule.time) <= Date.now()
  const toggleDay = (d: number): void => set({ schedule: { ...draft.schedule, days: days.includes(d) ? days.filter((x) => x !== d) : [...days, d] } })
  // A lent computer isn't offered: a check that runs on its own would read it for someone else (core/routines.ts).
  const connectors = useStore((s) => s.connectors.filter((c) => !nodeOf(c.url) && c.tools.some((t) => t.cls === 'read' && t.enabled)))
  const t = draft.trigger
  const [argsText, setArgsText] = useState(t?.kind === 'poll' ? JSON.stringify(t.args, null, 1) : '{}')
  const [preview, setPreview] = useState<string | null>(null)
  const pollTrigger = (patch: Partial<Extract<Trigger, { kind: 'poll' }>> = {}): Trigger => {
    const c = connectors.find((x) => x.id === (patch.connectorId ?? (t?.kind === 'poll' ? t.connectorId : ''))) ?? connectors[0]
    const tools = c?.tools.filter((x) => x.cls === 'read' && x.enabled) ?? []
    const prev = t?.kind === 'poll' ? t : undefined
    const tool = tools.some((x) => x.name === (patch.tool ?? prev?.tool)) ? (patch.tool ?? prev!.tool) : (tools.find((x) => /list|search/.test(x.name))?.name ?? tools[0]?.name ?? '')
    return { kind: 'poll', connectorId: c?.id ?? '', tool, args: prev?.args ?? {}, everyMinutes: prev?.everyMinutes ?? 5, includeHistory: prev ? prev.includeHistory !== false : false, ...patch, ...(patch.connectorId ? { tool } : {}) }
  }
  let argsError = ''
  try {
    const parsed: unknown = JSON.parse(argsText || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) argsError = L('ui.routines.useAJsonObjectEGLabelAgent')
  } catch {
    argsError = L('ui.routines.invalidJson')
  }
  const withArgs = (x: Trigger | undefined): Trigger | undefined => (x?.kind === 'poll' && !argsError ? { ...x, args: JSON.parse(argsText || '{}') as Record<string, unknown> } : x)
  const test = (): void => {
    const x = withArgs(t)
    if (!x) return
    setPreview(L('ui.routines.checking'))
    const name = x.kind === 'poll' ? connectors.find((c) => c.id === x.connectorId)?.name : undefined
    checkTrigger(x).then(setPreview, (e: unknown) =>
      setPreview(
        `${L('ui.routines.couldntReadTheConnectorCheck', { name, hasName: name != null })} (${e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e)})`
      )
    )
  }

  // Who calls a routine started by a call: a service on the internet, or only this machine.
  const [source, setSource] = useState<Source | null>(() => (saved?.trigger?.kind === 'webhook' ? sourceOf(saved) : null))
  const [setup, setSetup] = useState<{ id: string; made?: string } | null>(null)

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      const conversationId = target || dm?.id || (await dmWith(draft.agentId))
      // Every time it has, even one: without them, the server would keep the ones it had.
      const schedule = draft.trigger ? draft.schedule : { ...draft.schedule, times: cleanTimes(timesOf(draft.schedule)) }
      const r = await saveRoutine({ ...draft, schedule, trigger: withArgs(draft.trigger), conversationId })
      if (team && r.scope === 'channel' && watch !== !!r.watchers?.includes(you)) watchRoutine(r.id, watch)
      // Called from the internet: its address, and the step left in the service, here before closing.
      if (r.trigger?.kind === 'webhook' && source) {
        const left = await applySource(r, source)
        if (left) return setSetup({ id: r.id, made: left.made })
      }
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e))
    } finally {
      setSaving(false)
    }
  }

  if (setup)
    return (
      <div className="agent-form routine-form">
        <OutsideSetup id={setup.id} made={setup.made} created={!draft.id} onDone={onClose} />
      </div>
    )

  return (
    <div className="agent-form routine-form">
      <section className="card" aria-label={draft.id ? L('ui.routines.editRoutine') : L('ui.routines.newRoutine')}>
        {/* The name is the form's title, typed where it stands. */}
        <input className="form-title" autoFocus aria-label={L('ui.routines.name')} value={draft.name} placeholder={L('ui.routines.nameTheRoutine')} onChange={(e) => set({ name: e.target.value })} />
        <Field group={agents.length <= FACES} label={L('ui.routines.whoDoesIt')}>
          {agents.length <= FACES ? (
            <AgentFaces label={L('ui.routines.whoDoesIt')} agents={agents} value={draft.agentId} onPick={(id) => set({ agentId: id, conversationId: '' })} />
          ) : (
            <Select
              value={draft.agentId ?? null}
              onChange={(v) => { if (v) set({ agentId: v, conversationId: '' }) }}
              options={agents.map((a) => ({ value: a.id, label: a.name + (a.role ? ` · ${a.role}` : '') }))}
              placeholder={L('ui.routines.pickAnAgent')}
            />
          )}
        </Field>
        <Field label={L('ui.routines.whatToDo')} hint={L('ui.routines.asYoudWriteItInAMessageIt')}>
          <textarea rows={4} value={draft.prompt} placeholder={L('ui.routines.eGGiveMeASummaryOfWhatsOpen')} onChange={(e) => set({ prompt: e.target.value })} />
        </Field>
        <Field group label={L('ui.routines.whenItRuns')}>
          <div className="segmented segmented--wide" role="radiogroup" aria-label={L('ui.routines.whenItRuns')}>
            {(
              [
                ['clock', L('ui.routines.atATime')],
                ['poll', L('ui.routines.whenSomethingNewShowsUp')],
                ['webhook', L('ui.routines.whenAServiceCalls')],
                ['quiet', L('ui.routines.whenItGoesQuiet')]
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={(t?.kind ?? 'clock') === k}
                className={(t?.kind ?? 'clock') === k ? 'is-active' : ''}
                onClick={() => (setPreview(null), set({ trigger: k === 'clock' ? undefined : k === 'poll' ? pollTrigger() : k === 'quiet' ? { kind: 'quiet', minutes: t?.kind === 'quiet' ? t.minutes : 30 } : t?.kind === 'webhook' ? t : { kind: 'webhook', token: '', includeHistory: false } }))}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
        {t?.kind === 'poll' &&
          (connectors.length === 0 ? (
            <p className="hint">{L('ui.routines.connectAConnectorLinearGithub')}</p>
          ) : (
            <>
              <div className="grid2">
                <Field label={L('ui.routines.connector')}>
                  <Select
                    value={t.connectorId ?? null}
                    onChange={(v) => { if (v) { setPreview(null); set({ trigger: pollTrigger({ connectorId: v }) }) } }}
                    options={connectors.map((c) => ({ value: c.id, label: c.name }))}
                    placeholder={L('ui.routines.pickAConnector')}
                  />
                </Field>
                <Field label={L('ui.routines.readTool')}>
                  <Select
                    value={t.tool ?? null}
                    onChange={(v) => { if (v) { setPreview(null); set({ trigger: pollTrigger({ tool: v }) }) } }}
                    options={connectors.find((c) => c.id === t.connectorId)?.tools.filter((x) => x.cls === 'read' && x.enabled).map((x) => ({ value: x.name, label: x.name }))}
                    placeholder={L('ui.routines.pickATool')}
                  />
                </Field>
              </div>
              <div className="grid2">
                <Field label={L('ui.routines.argumentsJson')} hint={argsError || L('ui.routines.searchFilterEGLabelAgent')}>
                  <textarea rows={2} className="mono" value={argsText} onChange={(e) => (setPreview(null), setArgsText(e.target.value))} />
                </Field>
                <Field label={L('ui.routines.checkEvery')}>
                  <Select
                    value={String(t.everyMinutes)}
                    onChange={(v) => { if (v) set({ trigger: pollTrigger({ everyMinutes: Number(v) }) }) }}
                    options={POLL_MINUTES.map((m) => ({ value: String(m), label: m < 60 ? `${m} min` : L('ui.routines.n1Hour') }))}
                    placeholder={L('ui.routines.pickAnInterval')}
                  />
                </Field>
              </div>
              <div className="row row--center routine-test">
                <button type="button" className="btn btn--sm" disabled={!!argsError || !t.tool} onClick={test}>
                  {L('ui.routines.testNow')}
                </button>
                {preview && <span className="small muted grow">{preview}</span>}
              </div>
            </>
          ))}
        {t?.kind === 'quiet' && (
          <Field label={L('ui.routines.quietFor')} hint={L('ui.routines.quietHint', { stop: QUIET_IDLE_STOP, max: QUIET_DAY_MAX })}>
            <Select
              value={String(t.minutes)}
              onChange={(v) => { if (v) set({ trigger: { kind: 'quiet', minutes: Number(v) } }) }}
              options={[...new Set([...QUIET_MINUTES, t.minutes])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: m < 60 ? `${m} min` : L('ui.routines.quietHours', { n: m / 60 }) }))}
              placeholder={L('ui.routines.pickAnInterval')}
            />
          </Field>
        )}
        {t?.kind === 'webhook' && (
          <Field group label={L('ui.routines.whereDoesTheCallComeFrom')}>
            <SourcePicker value={source} onChange={setSource} disabled={locked} />
            {source === 'local' ? (
              <p className="hint hint--text">
                {windowless()
                  ? L('ui.routines.routineGetsAnAddressOnThe')
                  : L('ui.routines.routineGetsAnAddressOnThis')}{' '}
                <code>curl -d "{L('ui.routines.whatHappened')}" …</code>
                {L('ui.routines.andTheTextSentReachesThe')}
              </p>
            ) : (
              source && <p className="hint hint--text">{sourceHint(source, !draft.id)}</p>
            )}
          </Field>
        )}
        {(t?.kind === 'webhook' || t?.kind === 'poll') && (
          <div className="key-row">
            <Icon name="bubble" />
            <div className="grow">
              <strong>{L('ui.routines.includeHistory')}</strong>
              <p className="muted small">{L('ui.routines.includeHistoryHint')}</p>
            </div>
            <Toggle label={L('ui.routines.includeHistory')} on={t.includeHistory !== false} disabled={locked || (team && !admin && t.kind === 'poll')} onChange={(includeHistory) => set({ trigger: { ...t, includeHistory } })} />
          </div>
        )}
        {!t && (
          <div className="routine-when">
            <div className="routine-when__row">
              <span className="routine-when__k">{L('ui.routines.repeats')}</span>
              <div className="segmented" role="radiogroup" aria-label={L('ui.routines.repeat')}>
                {(
                  [
                    ['week', L('ui.routines.everyWeek')],
                    ['month', L('ui.routines.monthly')],
                    ['once', L('ui.routines.once')],
                    ['date', L('ui.routines.onADate')]
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? 'is-active' : ''} onClick={() => repeat(k)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="routine-when__row">
              <span className="routine-when__k">{mode === 'date' ? L('ui.routines.date') : mode === 'month' ? L('ui.routines.day') : L('ui.routines.days')}</span>
              {mode === 'date' ? (
                <input
                  type="date"
                  aria-label={L('ui.routines.date')}
                  min={isoDay(Date.now())}
                  value={draft.schedule.date ?? ''}
                  onChange={(e) => e.target.value && set({ schedule: { ...draft.schedule, date: e.target.value, days: [new Date(dateAt(e.target.value, '12:00')).getDay()] } })}
                />
              ) : mode === 'month' ? (
                <div className="routine-when__pick">
                  <Select
                    value={String(draft.schedule.monthDay ?? 1)}
                    onChange={(v) => { if (v) set({ schedule: { ...draft.schedule, monthDay: Number(v) } }) }}
                    options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: L('ui.routines.dayI', { i: i + 1 }) }))}
                    placeholder={L('ui.routines.pickADay')}
                  />
                </div>
              ) : (
                <>
                  <div className="days" role="group" aria-label={L('ui.routines.daysOfTheWeek')}>
                    {DAYS().map((label, d) => (
                      <button key={d} type="button" title={DAY_NAMES()[d]} aria-pressed={days.includes(d)} className={days.includes(d) ? 'is-on' : ''} onClick={() => toggleDay(d)}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <button type="button" className="link small" onClick={() => set({ schedule: { ...draft.schedule, days: WEEKDAYS } })}>
                    {L('ui.routines.monFri')}
                  </button>
                  <button type="button" className="link small" onClick={() => set({ schedule: { ...draft.schedule, days: EVERY_DAY } })}>
                    {L('ui.routines.everyDay')}
                  </button>
                </>
              )}
            </div>
            <div className="routine-when__row">
              <span className="routine-when__k">{L('ui.routines.at')}</span>
              <div className="time-pills" role="group" aria-label={times.length > 1 ? L('ui.routines.times') : L('ui.routines.time')}>
                {times.map((time, i) => (
                  <span key={i} className={`time-pill ${!validTime(time) || repeated.includes(time) ? 'is-bad' : ''}`}>
                    <input
                      type="time"
                      required
                      aria-label={times.length > 1 ? L('ui.routines.timeI', { i: i + 1 }) : L('ui.routines.time')}
                      value={time}
                      onChange={(e) => setTimes(times.map((x, j) => (j === i ? e.target.value : x)))}
                      onBlur={tidyTimes}
                    />
                    {times.length > 1 && (
                      <button type="button" className="time-pill__x" title={L('ui.routines.removeThisTime')} aria-label={L('ui.routines.removeTime', { time })} onClick={() => setTimes(times.filter((_, j) => j !== i))}>
                        <Icon name="x" size={12} />
                      </button>
                    )}
                  </span>
                ))}
                {several && times.length < MAX_TIMES && (
                  <button type="button" className="time-pills__add" onClick={addTime}>
                    {L('ui.routines.time2')}
                  </button>
                )}
              </div>
            </div>
            <p className={`routine-when__sum ${timeError || past || noDays ? 'is-bad' : ''}`} role={timeError || past ? 'alert' : undefined}>
              {timeError ? (
                timeError
              ) : past ? (
                L('ui.routines.thatDateHasAlreadyPassed')
              ) : noDays ? (
                L('ui.routines.pickAtLeastOneDay')
              ) : (
                <>
                  <b>{describeSchedule(draft.schedule)}</b>
                  {' · '}
                  {mode === 'week' && perWeek > 1
                    ? L('ui.routines.perweekTimesAWeekOnYourComputers', { perWeek })
                    : mode === 'once'
                      ? L('ui.routines.runsOnceAtTheNextScheduled')
                      : mode === 'date'
                        ? L('ui.routines.runsOnceThenTurnsItselfOff')
                        : mode === 'month'
                          ? L('ui.routines.inShorterMonthsRunsOnThe')
                          : L('ui.routines.onYourComputersClock')}
                </>
              )}
            </p>
          </div>
        )}
        <MoreBox fields title={team ? L('ui.routines.whoSeesItAndWhere') : L('ui.routines.whereToPost')} sub={postsLine} startOpen={team && scope === 'channel' && !target}>
        {team && (
          <Field group label={L('ui.routines.whoseItIs')} hint={scope === 'channel' ? L('ui.routines.teamsItPostsInTheChannel') : L('ui.routines.yoursItRunsOnYourBehalfAnd', { hasOwner: !!(saved?.owner && saved.owner !== you && ownerName), ownerName })}>
            <div className="segmented segmented--wide" role="radiogroup" aria-label={L('ui.routines.whoseItIs')}>
              <button type="button" role="radio" aria-checked={scope === 'me'} className={scope === 'me' ? 'is-active' : ''} disabled={locked} onClick={() => set({ scope: 'me' })}>
                {saved?.owner && saved.owner !== you && ownerName ? L('ui.routines.onlyForOwnername', { ownerName }) : L('ui.routines.justForMe')}
              </button>
              <button type="button" role="radio" aria-checked={scope === 'channel'} className={scope === 'channel' ? 'is-active' : ''} disabled={!admin || locked} onClick={() => set({ scope: 'channel', conversationId: target || channels[0]?.id || '' })}>
                {L('ui.routines.channels')}
              </button>
            </div>
          </Field>
        )}
        {team && !admin && !locked && <AdminOnly>{L('ui.routines.onlyAnAdminCreatesChannel')}</AdminOnly>}
        <Field label={L('ui.routines.whereToPost')}>
          <Select
            value={target ?? null}
            onChange={(v) => set({ conversationId: v ?? '' })}
            options={[
              ...(team && scope === 'channel' ? [] : [{ value: '', label: L('ui.routines.dmWithTheAgent', { name: agent?.name, hasName: agent?.name != null }) }]),
              ...channels.map((c) => ({ value: c.id, label: `#${c.name}` }))
            ]}
            placeholder={team && scope === 'channel' ? L('ui.routines.pickAChannel') : L('ui.routines.dmWithTheAgent', { name: agent?.name, hasName: agent?.name != null })}
          />
        </Field>
        {team && scope === 'channel' && (
          <div className="key-row">
            <Icon name="volume" />
            <div className="grow">
              <strong>{L('ui.routines.letMeKnow')}</strong>
              <p className="muted small">{L('ui.routines.youGetANoticeWhenItRunsIt')}</p>
            </div>
            <Toggle on={watch} onChange={(v) => (setWatch(v), saved?.id && watchRoutine(saved.id, v))} />
          </div>
        )}
        </MoreBox>
        {locked && <AdminOnly>{scope === 'channel' ? L('ui.routines.onlyAnAdminChangesChannel') : L('ui.routines.thisRoutineIsSomeoneElses', { ownerName, hasOwnerName: ownerName != null })}</AdminOnly>}
        <div className="row row--between form-foot">
          <span className="hint">
            {t?.kind === 'poll'
              ? L('ui.routines.whatExistsNowDoesntTrigger')
              : t?.kind === 'webhook'
                ? L('ui.routines.runsOncePerCallIfItsStill')
                : t?.kind === 'quiet'
                  ? L('ui.routines.quietRunsWhereItPosts')
                  : L('ui.routines.ifTheAppIsClosedAtThatTime')}
          </span>
          <div className="row">
            {error && <span className="field__error">{error}</span>}
            <button className="btn btn--sm btn--ghost" onClick={onClose}>
              {L('ui.routines.cancel')}
            </button>
            <button className="btn btn--sm btn--primary" disabled={locked || saving || !draft.name.trim() || !draft.prompt.trim() || (!t && (noDays || !!timeError)) || (!t && past && draft.enabled) || (t?.kind === 'poll' && (!!argsError || !t.tool)) || (t?.kind === 'webhook' && !source)} onClick={() => void save()}>
              {draft.id ? L('ui.routines.save') : L('ui.routines.createRoutine')}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
