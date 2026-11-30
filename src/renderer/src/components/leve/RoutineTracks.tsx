// Rotinas › A semana: "is everything running?". Under today by the hour (RoutineToday.tsx), the week is
// a table: one row per colleague, one cell per day, and in the cell how many times they ran, full
// where it is done, an outline where it is still to come, red where something failed. Routines that
// are the same work at different times ("Ronda 09:00", "Ronda 09:30"…) count as one, a colleague
// opens into their routines with the schedule in full, and one with a failure this week goes to the top.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { nextRun, type Agent, type Routine } from '../../../../shared/types'
import { navigate, runRoutine, saveRoutine, toast, useStore } from '../../store'
import { AgentAvatar, agentHex, Icon } from '../ui'
import { scheduleWords } from '../routines-view'
import { useNow } from './hooks'
import { clock, dayStart } from './leve-data'
import { RoutineToday } from './RoutineToday'
import { addDays, cadence, cellFace, dayIndex, familyName, mondayOf, pastRuns, tally, type Family, type Run } from './routine-tracks'

interface Row {
  agent: Agent
  families: Family[]
  runs: Run[]
  failed: number
  idle: boolean // has routines of its own, and every one of them is paused
}
interface Pick {
  agentId: string
  day: number
  family?: string
}

const failedWords = (n: number): string => L(`${n} ${n === 1 ? 'falhou' : 'falharam'}`, `${n} failed`)

// A day's cell: how many times, or the one time. Full when the day is done, an outline when it is still
// to come, filled as far as it got while under way, red when something failed, a dot when nothing runs.
function Face({ runs }: { runs: Run[] }): ReactNode {
  const f = cellFace(runs)
  if (f.kind === 'none') return <span className="lv-trk__dot" aria-hidden />
  return (
    <span className={`lv-trk__count is-${f.kind} ${f.failed ? 'is-failed' : ''}`} style={{ '--done': f.fill } as CSSProperties}>
      {f.text}
      {f.failed && <b aria-hidden>!</b>}
    </span>
  )
}

const weekday = (i: number): string => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'long' }).replace(/-feira$/, '')

// "Clara, sexta-feira 27: 18 rodadas, 17 feitas, 1 falhou"
function cellLabel(who: string, day: number, runs: Run[]): string {
  const date = new Date(day).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric' })
  if (!runs.length) return `${who}, ${date}: ${L('nenhuma rodada', 'no runs')}`
  const t = tally(runs)
  const parts = [L(`${t.n} ${t.n === 1 ? 'rodada' : 'rodadas'}`, `${t.n} ${t.n === 1 ? 'run' : 'runs'}`)]
  if (t.done) parts.push(L(`${t.done} ${t.done === 1 ? 'feita' : 'feitas'}`, `${t.done} done`))
  if (t.later) parts.push(L(`${t.later} ${t.later === 1 ? 'ainda vem' : 'ainda vêm'}`, `${t.later} to come`))
  if (t.failed) parts.push(failedWords(t.failed))
  return `${who}, ${date}: ${parts.join(', ')}`
}

// The routine a family's "do it now" and "see more" act on: the one that runs next, else the first.
const leadOf = (f: Family, now: number): Routine => f.routines.filter((r) => r.enabled && r.nextAt && r.nextAt > now).sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))[0] ?? f.routines[0]!

function FamilyActions({ family, now }: { family: Family; now: number }): ReactNode {
  const lead = leadOf(family, now)
  const many = family.routines.length > 1
  const anyOn = family.routines.some((r) => r.enabled)
  const affected = family.routines.filter((r) => r.enabled === anyOn)
  const turn = (): void => {
    void Promise.allSettled(affected.map((r) => saveRoutine({ ...r, enabled: !anyOn }))).then((res) => {
      const ok = res.filter((x) => x.status === 'fulfilled').length
      const n = affected.length
      const one = affected[0]?.name ?? ''
      if (ok < n) toast(n === 1 ? L('Não consegui. Tente de novo.', "I couldn't. Try again.") : L(`Só consegui ${ok} de ${n}. Tente de novo.`, `Only ${ok} of ${n} went through. Try again.`))
      else if (n === 1) toast(anyOn ? L(`Pausei: ${one}`, `Paused: ${one}`) : L(`Voltou a fazer: ${one}`, `Resumed: ${one}`))
      else toast(anyOn ? L(`Pausei as ${n} rotinas de ${family.name}`, `Paused the ${n} routines of ${family.name}`) : L(`Voltaram a fazer as ${n} rotinas de ${family.name}`, `Resumed the ${n} routines of ${family.name}`))
    })
  }
  const leadTitle = many ? L(`Age na que vem primeiro: ${lead.name}`, `Acts on the one that comes first: ${lead.name}`) : undefined
  const turnTitle = !many ? undefined : anyOn ? L(`Pausa as ${affected.length} rotinas deste grupo`, `Pauses the ${affected.length} routines of this group`) : L(`Volta a fazer as ${affected.length} rotinas deste grupo`, `Resumes the ${affected.length} routines of this group`)
  return (
    <span className="lv-trk__acts">
      <button
        className="lv-btn lv-btn--go lv-btn--small"
        title={leadTitle}
        onClick={() => {
          runRoutine(lead.id)
          toast(L(`Pedi pra fazer agora: ${lead.name}`, `Asked to do it now: ${lead.name}`))
        }}
      >
        {many ? L('Fazer a próxima agora', 'Do the next one now') : L('Fazer agora', 'Do it now')}
      </button>
      <button className="lv-btn lv-btn--small" title={turnTitle} onClick={turn}>
        {anyOn ? (many ? L('Pausar todas', 'Pause all') : L('Pausar', 'Pause')) : many ? L('Voltar a fazer todas', 'Resume all') : L('Voltar a fazer', 'Resume')}
      </button>
      <button className="lv-link" title={leadTitle} onClick={() => navigate({ kind: 'rotina', id: lead.id })}>
        {L('Ver mais', 'See more')}
      </button>
    </span>
  )
}

function DayPanel({ row, pick, day, now, close }: { row: Row; pick: Pick; day: number; now: number; close: () => void }): ReactNode {
  const families = row.families.filter((f) => (!pick.family || f.key === pick.family) && f.runs.some((r) => r.day === pick.day))
  const date = new Date(day).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  const ref = useRef<HTMLElement>(null)
  // A picked day brings its panel into view and takes focus; reduced motion jumps instead of scrolling.
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ref.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    ref.current?.focus({ preventScroll: true })
  }, [pick.agentId, pick.day, pick.family])
  return (
    <section ref={ref} tabIndex={-1} className="lv-card lv-trk__day" role="region" aria-label={`${row.agent.name} · ${date}`} style={{ '--c': agentHex(row.agent) } as CSSProperties}>
      <header>
        <AgentAvatar agent={row.agent} size={28} still />
        <strong className="grow">
          {row.agent.name} · {date}
        </strong>
        <button className="lv-round" aria-label={L('Fechar', 'Close')} onClick={close}>
          <Icon name="x" size={12} />
        </button>
      </header>
      {families.length === 0 && <p className="lv-calm">{L('Nada mais neste dia.', 'Nothing else on this day.')}</p>}
      {families.map((f) => {
        const mine = f.runs.filter((r) => r.day === pick.day).sort((a, b) => a.at - b.at)
        const t = tally(mine)
        const only = f.routines.length === 1 ? f.routines[0] : undefined
        return (
          <div key={f.key} className="lv-trk__times">
            <span className="lv-trk__times-name">
              <strong>{f.name}</strong>
              {only ? (
                <>
                  <span className="lv-muted">{scheduleWords(only.schedule).replace(/^./, (c) => c.toUpperCase())}</span>
                  <p className="lv-quote">“{only.prompt}”</p>
                </>
              ) : (
                <span className="lv-muted">{cadence(f, weekday)}</span>
              )}
              <span className="lv-muted">
                {t.done} {L('de', 'of')} {t.n} {t.n === 1 ? L('feita', 'done') : L('feitas', 'done')}
                {t.failed > 0 && <span className="lv-trk__bad"> · {failedWords(t.failed)}</span>}
              </span>
            </span>
            <span className="lv-trk__chips">
              {mine.map((r, i) => (
                <button key={`${r.routine.id}-${r.at}-${i}`} className={`lv-trk__chip ${r.failed ? 'is-failed' : r.past ? 'is-done' : ''}`} aria-label={`${clock(r.at)}, ${r.routine.name}: ${r.failed ? L('falhou', 'failed') : r.past ? L('feita', 'done') : L('ainda vem', 'still to come')}`} onClick={() => navigate({ kind: 'rotina', id: r.routine.id })}>
                  {clock(r.at)}
                  {r.failed ? <span aria-hidden> ✕</span> : r.past && <span aria-hidden> ✓</span>}
                </button>
              ))}
            </span>
            <FamilyActions family={f} now={now} />
          </div>
        )
      })}
    </section>
  )
}

export function RoutineTracks(): ReactNode {
  const routines = useStore((s) => s.routines)
  const agents = useStore((s) => s.agents)
  const messages = useStore((s) => s.messages)
  const now = useNow()
  const [shift, setShift] = useState(0)
  const [open, setOpen] = useState<string[]>([])
  const [pick, setPick] = useState<Pick | null>(null)
  const monday = mondayOf(now, shift)
  const end = addDays(monday, 7)
  const todayAt = dayIndex(monday, now)

  // What is still to come this week, by the schedules. Worked out once a day, not every minute the
  // clock ticks: the rows below only drop the ones whose time has passed.
  const todayStart = dayStart(now)
  const coming = useMemo(() => {
    const out: Run[] = []
    for (const r of routines) {
      if (r.trigger || !r.enabled) continue
      let after = Math.max(todayStart, monday)
      // 500, not 80: a routine every few minutes runs well over 80 times in a week.
      for (let i = 0; i < 500; i++) {
        const at = nextRun(r.schedule, after)
        if (!at || at >= end) break
        out.push({ routine: r, at, past: false, day: dayIndex(monday, at) })
        after = at + 60_000
      }
    }
    return out
  }, [routines, monday, end, todayStart])

  const rows = useMemo(() => {
    const past = pastRuns(Object.values(messages).flat(), routines, monday, end, (at) => dayIndex(monday, at))
    const runs = [...past, ...coming.filter((r) => r.at > now)]
    const out: Row[] = []
    for (const agent of agents) {
      const mine = runs.filter((r) => r.routine.agentId === agent.id)
      const own = routines.filter((r) => r.agentId === agent.id && !r.trigger)
      if (!mine.length && !own.length) continue
      const families = new Map<string, Family>()
      const into = (r: Routine): Family => {
        const name = familyName(r.name)
        const f = families.get(name) ?? { key: `${agent.id}/${name}`, name, routines: [], runs: [] }
        if (!f.routines.includes(r)) f.routines.push(r)
        families.set(name, f)
        return f
      }
      for (const run of mine) into(run.routine).runs.push(run)
      // Every routine keeps its row, with or without a run this week (a paused one, a monthly one).
      for (const r of own) into(r)
      const list = [...families.values()].sort((a, b) => b.runs.filter((r) => r.failed).length - a.runs.filter((r) => r.failed).length || b.runs.length - a.runs.length)
      out.push({ agent, runs: mine, families: list, failed: mine.filter((r) => r.failed).length, idle: own.length > 0 && own.every((r) => r.enabled === false) })
    }
    return out.sort((a, b) => Number(b.failed > 0) - Number(a.failed > 0) || b.runs.length - a.runs.length)
  }, [routines, agents, messages, monday, end, now, coming])

  // Escape closes the day panel.
  useEffect(() => {
    if (!pick) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setPick(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pick])

  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const range = `${new Date(monday).toLocaleDateString(locale(), { day: 'numeric' })} ${L('a', 'to')} ${new Date(addDays(monday, 6)).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}`
  const triggered = routines.filter((r) => r.trigger && r.enabled)
  const onlyTriggered = routines.every((r) => r.trigger)
  const toggle = (id: string): void => setOpen(open.includes(id) ? open.filter((o) => o !== id) : [...open, id])
  const picked = pick && rows.find((r) => r.agent.id === pick.agentId)

  const cells = (runs: Run[], agent: Agent, family?: string): ReactNode =>
    days.map((d, i) => {
      const mine = runs.filter((r) => r.day === i)
      const on = pick?.agentId === agent.id && pick.day === i && pick.family === family
      return (
        <button key={d} className={`lv-trk__cell ${i === todayAt ? 'is-today' : ''} ${on ? 'is-on' : ''}`} disabled={!mine.length} aria-label={cellLabel(agent.name, d, mine)} onClick={() => setPick(on ? null : { agentId: agent.id, day: i, family })}>
          <Face runs={mine} />
        </button>
      )
    })

  const go = (week: number): void => (setShift(week), setPick(null))

  return (
    <>
      <RoutineToday
        onOpen={(agentId, family) => {
          // A chip of today opens that colleague's day, in this week.
          setShift(0)
          setOpen((o) => (o.includes(agentId) ? o : [...o, agentId]))
          setPick({ agentId, day: dayIndex(mondayOf(now, 0), now), family })
        }}
      />
      <div className="lv-weekbar">
        <span className="lv-weekbar__range">
          {L('A semana', 'The week')} <small>{range}</small>
        </span>
        <button className="lv-round" aria-label={L('Semana anterior', 'Previous week')} onClick={() => go(shift - 1)}>
          <Icon name="chevronBack" size={14} />
        </button>
        <button className="lv-btn lv-btn--small" onClick={() => go(0)}>
          {L('Hoje', 'Today')}
        </button>
        <button className="lv-round" aria-label={L('Próxima semana', 'Next week')} onClick={() => go(shift + 1)}>
          <Icon name="chevron" size={14} />
        </button>
        <span className="grow" />
        {triggered.slice(0, 2).map((r) => {
          const owner = agents.find((a) => a.id === r.agentId)
          return (
            <button key={r.id} className="lv-pill" onClick={() => navigate({ kind: 'conversation', id: r.conversationId })}>
              {owner && <AgentAvatar agent={owner} size={16} still />}
              <span className="lv-muted">{L('Quando algo chega:', 'When something arrives:')}</span> {r.name}
            </button>
          )
        })}
      </div>
      <section className="lv-card lv-trk" aria-label={L('A semana das rotinas, por colega', 'The routines’ week, by colleague')}>
        {rows.length === 0 && routines.length > 0 ? (
          <p className="lv-calm lv-trk__empty">{onlyTriggered ? L('Nesta semana, só rotinas que rodam quando algo chega.', 'This week, only routines that run when something arrives.') : L('Nenhuma rotina roda nesta semana. Use as setas pra ver outra.', 'No routine runs this week. Use the arrows to see another.')}</p>
        ) : (
          <>
            <div className="lv-trk__row lv-trk__head">
              <span />
              {days.map((d, i) => (
                <span key={d} className={i === todayAt ? 'is-today' : ''}>
                  {new Date(d).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')} <b>{new Date(d).getDate()}</b>
                </span>
              ))}
            </div>
            {rows.map((row) => {
              const isOpen = open.includes(row.agent.id)
              return (
                <div key={row.agent.id} className={`lv-trk__group ${isOpen ? 'is-open' : ''} ${row.idle ? 'is-idle' : ''}`} style={{ '--c': agentHex(row.agent) } as CSSProperties}>
                  <div className="lv-trk__row">
                    <button className="lv-trk__who" aria-expanded={isOpen} onClick={() => toggle(row.agent.id)}>
                      <AgentAvatar agent={row.agent} size={28} still />
                      <span className="lv-trk__name">
                        <strong>{row.agent.name}</strong>
                        <span className="lv-muted">
                          {row.idle ? L('todas pausadas', 'all paused') : `${row.families.length} ${row.families.length === 1 ? L('rotina', 'routine') : L('rotinas', 'routines')} · ${row.runs.length} ${L('na semana', 'this week')}`}
                          {row.failed > 0 && <span className="lv-trk__bad"> · {failedWords(row.failed)}</span>}
                        </span>
                      </span>
                      <Icon name="chevron" size={12} />
                    </button>
                    {cells(row.runs, row.agent)}
                  </div>
                  {isOpen &&
                    row.families.map((f) => {
                      const off = f.routines.every((r) => !r.enabled)
                      return (
                        <div key={f.key} className={`lv-trk__row lv-trk__sub ${off ? 'is-paused' : ''}`}>
                          <button className="lv-trk__fam" onClick={() => navigate({ kind: 'rotina', id: leadOf(f, now).id })}>
                            <span className="lv-trk__famname">
                              <strong>{f.name}</strong>
                              {off && <span className="lv-tag">{L('pausada', 'paused')}</span>}
                            </span>
                            <span className="lv-muted">{cadence(f, weekday)}</span>
                          </button>
                          {cells(f.runs, row.agent, f.key)}
                        </div>
                      )
                    })}
                </div>
              )
            })}
            <p className="lv-trk__key">
              <span className="lv-trk__count is-done lv-trk__count--key" style={{ '--done': 1 } as CSSProperties}>
                4
              </span>{' '}
              {L('rodou', 'ran')}
              <span className="lv-trk__count is-later lv-trk__count--key">4</span> {L('ainda vem', 'to come')}
              <span className="lv-trk__count is-partial is-failed lv-trk__count--key" style={{ '--done': 0.75 } as CSSProperties}>
                3/4<b aria-hidden>!</b>
              </span>{' '}
              {L('algo falhou', 'something failed')}
              <span className="lv-muted">{L('O número é quantas vezes no dia. Clique num colega pra ver as rotinas dele, ou num dia pra ver os horários.', 'The number is how many times that day. Click a colleague to see their routines, or a day to see the times.')}</span>
            </p>
          </>
        )}
      </section>
      {pick && picked && <DayPanel row={picked} pick={pick} day={days[pick.day]!} now={now} close={() => setPick(null)} />}
      {routines.length === 0 && <p className="lv-calm">{L('Nenhuma rotina ainda. Peça ao Tuca: “toda segunda, confere as contas pra mim”.', 'No routines yet. Ask Tuca: “every Monday, check the bills for me”.')}</p>}
    </>
  )
}
