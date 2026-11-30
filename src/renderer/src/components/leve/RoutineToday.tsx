// Rotinas › Hoje: "when". One row per hour that has something, and in it a chip per colleague's
// routine (a round that repeats within the hour is one chip with a count). What already ran is full,
// what is still to come an outline, a failure red. The morning folds into one line once it is behind,
// a failure goes above everything with what to do about it, and a line marks where the clock is.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { nextRun, type Agent } from '../../../../shared/types'
import { navigate, runRoutine, toast, useStore } from '../../store'
import { AgentAvatar, agentHex, Icon } from '../ui'
import { useNow } from './hooks'
import { clock, dayStart } from './leve-data'
import { addDays, familyName, hoursOf, pastRuns, tally, type HourChip, type HourRow, type Run } from './routine-tracks'

const KEEP = 3 // the hours behind that stay open; the ones before fold into a line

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
    <button className={`lv-hr__chip is-${chip.state}`} style={{ '--c': agent ? agentHex(agent) : 'var(--lv-ink-3)' } as CSSProperties} title={times} aria-label={`${agent?.name ?? ''}, ${chip.name}, ${times}: ${state}`} onClick={onOpen}>
      {agent && <AgentAvatar agent={agent} size={18} still />}
      <span className="lv-hr__chipname">{chip.name}</span>
      {time && <span className="lv-hr__time">{time}</span>}
      {n > 1 && <span className="lv-hr__n">×{n}</span>}
    </button>
  )
}

export function RoutineToday({ onOpen }: { onOpen: (agentId: string, family: string) => void }): ReactNode {
  const routines = useStore((s) => s.routines)
  const agents = useStore((s) => s.agents)
  const messages = useStore((s) => s.messages)
  const now = useNow()
  const [unfolded, setUnfolded] = useState(false)
  const start = dayStart(now)
  const end = addDays(start, 1)

  // What the schedules still hold for today: worked out once a day, the rows drop what has passed.
  const coming = useMemo(() => {
    const out: Run[] = []
    for (const r of routines) {
      if (r.trigger || !r.enabled) continue
      let after = start
      for (let i = 0; i < 300; i++) {
        const at = nextRun(r.schedule, after)
        if (!at || at >= end) break
        out.push({ routine: r, at, past: false, day: 0 })
        after = at + 60_000
      }
    }
    return out
  }, [routines, start, end])

  const runs = useMemo(() => {
    const past = pastRuns(Object.values(messages).flat(), routines, start, end, () => 0)
    return [...past, ...coming.filter((r) => r.at > now)]
  }, [messages, routines, coming, start, end, now])

  if (!runs.length) return null
  const t = tally(runs)
  const rows = hoursOf(runs)
  const behind = rows.filter((r) => !r.later)
  const ahead = rows.filter((r) => r.later)
  const folded = unfolded ? [] : behind.slice(0, Math.max(0, behind.length - KEEP))
  const shown = behind.slice(folded.length)
  const foldedRuns = folded.flatMap((r) => r.chips.flatMap((c) => c.runs))
  const ft = tally(foldedRuns)
  const failures = runs.filter((r) => r.failed).sort((a, b) => b.at - a.at)
  const next = runs.filter((r) => !r.past).sort((a, b) => a.at - b.at)[0]
  const agent = (id: string): Agent | undefined => agents.find((a) => a.id === id)
  const date = new Date(now).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric' })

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

      {failures.map((f) => {
        const who = agent(f.routine.agentId)
        return (
          <div key={`${f.routine.id}${f.at}`} className="lv-hr__fail" role="alert">
            {who && <AgentAvatar agent={who} size={28} still />}
            <span className="lv-hr__failtext">
              <strong>
                {who?.name} · {familyName(f.routine.name)} {L(`das ${clock(f.at)} não terminou`, `at ${clock(f.at)} did not finish`)}
              </strong>
              {f.reply?.why && <span className="lv-muted">{f.reply.why}</span>}
            </span>
            {f.reply && (
              <button className="lv-btn lv-btn--small" onClick={() => navigate({ kind: 'conversation', id: f.reply!.conversationId, message: f.reply!.id })}>
                {L('Ver o que houve', 'See what happened')}
              </button>
            )}
            <button
              className="lv-btn lv-btn--go lv-btn--small"
              onClick={() => {
                runRoutine(f.routine.id)
                toast(L(`Pedi pra fazer de novo: ${f.routine.name}`, `Asked to do it again: ${f.routine.name}`))
              }}
            >
              {L('Fazer de novo', 'Do it again')}
            </button>
          </div>
        )
      })}

      <div className="lv-hr__rows">
        {folded.length > 0 && (
          <button className="lv-hr__fold" onClick={() => setUnfolded(true)}>
            <Icon name="chevron" size={12} />
            <span>
              {L(`Até as ${folded.at(-1)!.hour + 1}h:`, `Up to ${folded.at(-1)!.hour + 1}h:`)} <b>{ft.done}</b> {ft.done === 1 ? L('feita', 'done') : L('feitas', 'done')}
              {ft.failed > 0 ? <span className="is-bad">, {ft.failed === 1 ? L('1 falhou', '1 failed') : L(`${ft.failed} falharam`, `${ft.failed} failed`)}</span> : L(', todas certas', ', all fine')}
            </span>
          </button>
        )}
        {unfolded && behind.length > KEEP && (
          <button className="lv-hr__fold is-open" onClick={() => setUnfolded(false)}>
            <Icon name="chevron" size={12} />
            <span>{L('Mostrar só as últimas horas', 'Show only the last hours')}</span>
          </button>
        )}
        {shown.map(row)}
        <div className="lv-hr__now" aria-label={L(`Agora são ${clock(now)}`, `It is ${clock(now)} now`)}>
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
