// Rotinas › Hoje: "when". One row per hour that has something, and in it a chip per colleague's routine (a
// round that repeats within the hour is one chip with a count): full when it ran, an outline while it is to
// come, red when it failed. Hours well behind fold into one line, but never one with a failure in it. Failures
// go above everything with their reason and what to do (the first three, the rest one tap away), and a line
// marks where the clock is. A day with nothing set says so calmly and names the next run.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { nextRun, type Agent, type Routine } from '../../../../shared/types'
import { navigate, retryRun, runRoutine, toast, useStore } from '../../store'
import { AgentAvatar, agentHex, Icon } from '../ui'
import { useNow } from './hooks'
import { clock, dayStart } from './leve-data'
import { addDays, familyName, hoursOf, pastRuns, tally, type HourChip, type HourRow, type Run } from './routine-tracks'

const KEEP = 3 // the hours behind that stay open; the ones before fold into a line (unless one has a failure)
const ALERTS = 3 // failures shown before the rest are folded into one line

// "em 10 min", "em 2 h"
const inWords = (ms: number): string => {
  const min = Math.max(1, Math.round(ms / 60_000))
  return min < 60 ? L(`em ${min} min`, `in ${min} min`) : L(`em ${Math.round(min / 60)} h`, `in ${Math.round(min / 60)} h`)
}

function Chip({ chip, agent, onOpen }: { chip: HourChip; agent?: Agent; onOpen: () => void }): ReactNode {
  const n = chip.runs.length
  // One run off the hour says its time; several say how many, and their times on hover.
  const first = chip.runs[0]!
  const time = n === 1 && new Date(first.at).getMinutes() !== 0 ? clock(first.at) : ''
  const times = chip.runs.map((r) => clock(r.at)).join(', ')
  const state = chip.state === 'failed' ? L('falhou', 'failed') : chip.state === 'done' ? L('feita', 'done') : L('ainda vem', 'to come')
  return (
    <button className={`lv-hr__chip is-${chip.state}`} style={{ '--c': agent ? agentHex(agent) : 'var(--lv-ink-3)' } as CSSProperties} title={`${chip.name} · ${times}`} aria-label={`${[agent?.name, chip.name].filter(Boolean).join(', ')}, ${times}: ${state}`} onClick={onOpen}>
      {agent && <AgentAvatar agent={agent} size={18} still />}
      <span className="lv-hr__chipname">{chip.name}</span>
      {time && <span className="lv-hr__time">{time}</span>}
      {n > 1 && <span className="lv-hr__n">×{n}</span>}
    </button>
  )
}

function Failure({ run: f, agent: who }: { run: Run; agent?: Agent }): ReactNode {
  const name = familyName(f.routine.name)
  return (
    <div className="lv-hr__fail" role="alert">
      {who && <AgentAvatar agent={who} size={28} still />}
      <span className="lv-hr__failtext">
        <strong>
          {[who?.name, name].filter(Boolean).join(' · ')} {L(`das ${clock(f.at)} não terminou`, `at ${clock(f.at)} did not finish`)}
        </strong>
        {f.reply?.why && (
          <span className="lv-muted" title={f.reply.why}>
            {f.reply.why}
          </span>
        )}
      </span>
      {f.reply && (
        <button className="lv-btn lv-btn--small" aria-label={L(`Ver o que houve com ${name} das ${clock(f.at)}`, `See what happened with ${name} at ${clock(f.at)}`)} onClick={() => navigate({ kind: 'conversation', id: f.reply!.conversationId, message: f.reply!.id })}>
          {L('Ver o que houve', 'See what happened')}
        </button>
      )}
      <button
        className="lv-btn lv-btn--go lv-btn--small"
        aria-label={L(`Fazer de novo: ${f.routine.name}`, `Do it again: ${f.routine.name}`)}
        onClick={() => {
          // Answering the same run again keeps it on its own hour; a failure without its reply just runs the routine.
          if (f.reply) retryRun(f.reply.id)
          else runRoutine(f.routine.id)
          toast(L(`Pedi pra fazer de novo: ${f.routine.name}`, `Asked to do it again: ${f.routine.name}`))
        }}
      >
        {L('Fazer de novo', 'Do it again')}
      </button>
    </div>
  )
}

export function RoutineToday({ onOpen }: { onOpen: (agentId: string, family: string) => void }): ReactNode {
  const routines = useStore((s) => s.routines)
  const agents = useStore((s) => s.agents)
  const messages = useStore((s) => s.messages)
  const now = useNow()
  const [unfolded, setUnfolded] = useState(false)
  const [allFailures, setAllFailures] = useState(false)
  const start = dayStart(now)
  const end = addDays(start, 1)

  // What the schedules still hold for today: worked out once a day, the rows drop what has passed.
  const coming = useMemo(() => {
    const out: Run[] = []
    for (const r of routines) {
      if (r.trigger || !r.enabled) continue
      let after = start
      // 2000 is only a guard against a schedule that never advances: a busy day is never cut short.
      for (let i = 0; i < 2000; i++) {
        const at = nextRun(r.schedule, after)
        if (!at || at >= end) break
        out.push({ routine: r, at, past: false, day: 0 })
        after = at + 60_000
      }
    }
    return out
  }, [routines, start, end])

  // What ran today is worked out when messages change, not every minute the clock ticks.
  const past = useMemo(() => pastRuns(Object.values(messages).flat(), routines, start, end, () => 0), [messages, routines, start, end])
  const runs = useMemo(() => [...past, ...coming.filter((r) => r.at > now)], [past, coming, now])

  const agent = (id: string): Agent | undefined => agents.find((a) => a.id === id)
  const date = new Date(now).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric' })

  if (!runs.length) {
    // Nothing runs today. A calm line, and when the schedules know the next one, which it is; no routines
    // that run on the clock at all and the page says its own line.
    const live = routines.filter((r) => !r.trigger && r.enabled)
    if (!live.length) return null
    let upcoming: { r: Routine; at: number } | undefined
    for (const r of live) {
      const at = nextRun(r.schedule, now)
      if (at !== undefined && (!upcoming || at < upcoming.at)) upcoming = { r, at }
    }
    const day = upcoming ? new Date(upcoming.at).toLocaleDateString(locale(), { weekday: 'long' }).replace(/-feira$/, '') : ''
    return (
      <section className="lv-card lv-hr" aria-label={L('As rotinas de hoje, por hora', 'Today’s routines, by the hour')}>
        <header className="lv-hr__head">
          <h2 className="lv-hr__title">
            {L('Hoje', 'Today')}
            <small>{date}</small>
          </h2>
        </header>
        <p className="lv-calm">
          {L('Nada marcado pra hoje.', 'Nothing set for today.')}
          {upcoming && ` ${L(`A próxima é ${familyName(upcoming.r.name)}, ${day} às ${clock(upcoming.at)}.`, `The next one is ${familyName(upcoming.r.name)}, ${day} at ${clock(upcoming.at)}.`)}`}
        </p>
      </section>
    )
  }
  const t = tally(runs)
  const rows = hoursOf(runs)
  const behind = rows.filter((r) => !r.later)
  const ahead = rows.filter((r) => r.later)
  // The hours well behind fold, except one with a failure in it: that one stays where it was.
  const foldable = behind.slice(0, Math.max(0, behind.length - KEEP)).filter((r) => !r.chips.some((c) => c.state === 'failed'))
  const folded = unfolded ? [] : foldable
  const shown = behind.filter((r) => !folded.includes(r))
  const foldedCount = folded.reduce((n, r) => n + r.chips.reduce((m, c) => m + c.runs.length, 0), 0)
  const failures = runs.filter((r) => r.failed).sort((a, b) => b.at - a.at)
  const alerts = allFailures || failures.length <= ALERTS ? failures : failures.slice(0, ALERTS - 1)
  const next = runs.filter((r) => !r.past).sort((a, b) => a.at - b.at)[0]

  const row = (r: HourRow): ReactNode => (
    <div key={r.key} className={`lv-hr__row ${r.later ? 'is-later' : ''}`}>
      <span className="lv-hr__hour">{r.hour}h</span>
      <span className="lv-hr__chips">
        {r.chips.map((c) => (
          <Chip key={c.key} chip={c} agent={agent(c.agentId)} onOpen={() => onOpen(c.agentId, `${c.agentId}/${c.name}`)} />
        ))}
      </span>
    </div>
  )

  return (
    <section className="lv-card lv-hr" aria-label={L('As rotinas de hoje, por hora', 'Today’s routines, by the hour')}>
      <header className="lv-hr__head">
        <h2 className="lv-hr__title">
          {L('Hoje', 'Today')}
          <small>{date}</small>
        </h2>
        <span className="lv-hr__facts">
          <span>
            <b>{t.n}</b> {t.n === 1 ? L('rodada', 'run') : L('rodadas', 'runs')}
          </span>
          {t.done > 0 && (
            <span>
              <b>{t.done}</b> {t.done === 1 ? L('feita', 'done') : L('feitas', 'done')}
            </span>
          )}
          {t.later > 0 && (
            <span>
              <b>{t.later}</b> {t.later === 1 ? L('ainda vem', 'to come') : L('ainda vêm', 'to come')}
            </span>
          )}
          {t.failed > 0 && (
            <span className="is-bad">
              <b>{t.failed}</b> {t.failed === 1 ? L('falhou', 'failed') : L('falharam', 'failed')}
            </span>
          )}
        </span>
      </header>

      {alerts.map((f, i) => (
        <Failure key={`${f.routine.id}-${f.at}-${f.reply?.id ?? i}`} run={f} agent={agent(f.routine.agentId)} />
      ))}
      {alerts.length < failures.length && (
        <p className="lv-hr__more">
          {L(`E mais ${failures.length - alerts.length} que não terminaram`, `And ${failures.length - alerts.length} more that did not finish`)}
          <button className="lv-link" aria-label={L(`Ver todas as ${failures.length} que não terminaram`, `See all ${failures.length} that did not finish`)} onClick={() => setAllFailures(true)}>
            {L('Ver todas', 'See all')}
          </button>
        </p>
      )}

      <div className="lv-hr__rows">
        {folded.length > 0 && (
          <button className="lv-hr__fold" aria-expanded={false} onClick={() => setUnfolded(true)}>
            <Icon name="chevron" size={12} />
            <span>
              {L('Mais cedo:', 'Earlier:')} <b>{foldedCount}</b> {foldedCount === 1 ? L('feita', 'done') : L('feitas', 'done')}
              {L(', todas certas', ', all fine')}
            </span>
          </button>
        )}
        {unfolded && foldable.length > 0 && (
          <button className="lv-hr__fold is-open" aria-expanded onClick={() => setUnfolded(false)}>
            <Icon name="chevron" size={12} />
            <span>{L('Mostrar só as últimas horas', 'Show only the last hours')}</span>
          </button>
        )}
        {shown.map(row)}
        <div className="lv-hr__now" role="separator" aria-label={L(`Agora são ${clock(now)}`, `It is ${clock(now)} now`)}>
          <span>
            {L('agora', 'now')} · {clock(now)}
          </span>
          {next && (
            <span className="lv-hr__nexttext">
              {L('a próxima', 'the next one')} {inWords(next.at - now)}
            </span>
          )}
        </div>
        {ahead.map(row)}
        {ahead.length === 0 && <p className="lv-hr__rest">{t.failed ? L('Não tem mais nada marcado pra hoje.', 'Nothing else is set for today.') : L('Por hoje é só: tudo que estava marcado já rodou.', 'That is all for today: everything set has run.')}</p>}
      </div>
    </section>
  )
}
