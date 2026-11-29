// O que foi feito: the team's work in two tabs. "O que foi feito" is the history (a line on how the
// week went, five weeks of bars by who did it, then day by day). "Rotinas" is the routines' week as
// an agenda, like Completo's but simpler: 7h to 21h, each block in the color of who does it.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { L, lang, locale } from '../../../../shared/lang'
import { isTeam, nextRun, type Agent, type Routine } from '../../../../shared/types'
import { navigate, runRoutine, saveRoutine, toast, useStore } from '../../store'
import { scheduleWords } from '../routines-view'
import { AgentAvatar, agentHex, Icon } from '../ui'
import { useDone, useNeeds, useNow } from './hooks'
import { DoneRow, startWithTuca } from './Home'
import { clock, DAY, dayStart, dayTitle, type Done as DoneItem } from './leve-data'
import { PageHead, Tabs } from './Leve'

export function Done({ tab, agent }: { tab: 'feito' | 'rotinas'; agent?: string }): ReactNode {
  return (
    <div className={`lv-page ${tab === 'rotinas' ? 'lv-wide lv-routines' : 'lv-mid'}`}>
      <PageHead
        title={L('O que foi feito', 'What was done')}
        lead={L('O trabalho do time: o que já fez e o que vai fazer.', 'The team’s work: what it did and what it will do.')}
        right={
          tab === 'rotinas' ? (
            <button className="lv-btn lv-btn--go" onClick={() => void startWithTuca(L('Quero uma rotina nova: ', 'I want a new routine: '))}>
              <Icon name="plus" size={14} /> {L('Nova rotina', 'New routine')}
            </button>
          ) : undefined
        }
      />
      <Tabs
        tabs={[
          { id: 'feito', label: L('O que foi feito', 'What was done') },
          { id: 'rotinas', label: L('Rotinas', 'Routines') }
        ]}
        on={tab}
        pick={(t) => navigate({ kind: 'feito', tab: t })}
      />
      {tab === 'feito' ? <History key={agent ?? ''} agent={agent} /> : <Week />}
    </div>
  )
}

// ---------- the history ----------

function History({ agent }: { agent?: string }): ReactNode {
  const colleagues = useStore((s) => s.agents.filter(isTeam))
  const tuca = useStore((s) => s.agents.find((a) => a.kind === 'tuca'))
  const { done, loading } = useDone(35)
  // The Tuca gets a chip once something here is his own work.
  const agents = tuca && done.some((d) => d.agentId === tuca.id) ? [...colleagues, tuca] : colleagues
  const needs = useNeeds()
  const now = useNow()
  const [who, setWho] = useState<string | null>(agent ?? null)
  const weekStart = dayStart(now) - ((new Date(now).getDay() + 6) % 7) * DAY
  const week = done.filter((d) => d.at >= weekStart)
  const ok = week.filter((d) => !d.failed).length
  const bad = week.filter((d) => d.failed).length
  const weeks = Array.from({ length: 5 }, (_, i) => weekStart - (4 - i) * 7 * DAY)
  const max = Math.max(1, ...weeks.map((w) => done.filter((d) => !d.failed && d.at >= w && d.at < w + 7 * DAY).length))
  const shown = who ? done.filter((d) => d.agentId === who) : done
  const days = useMemo(() => {
    const by = new Map<number, DoneItem[]>()
    for (const d of shown) by.set(dayStart(d.at), [...(by.get(dayStart(d.at)) ?? []), d])
    return [...by.entries()].sort((a, b) => b[0] - a[0])
  }, [shown])
  const line = ok === 0 ? L('Semana começando: nada terminado ainda.', 'The week is starting: nothing finished yet.') : bad === 0 ? L('Semana boa:', 'A good week:') : L('Semana com tropeços:', 'A week with a few stumbles:')
  return (
    <>
      <section className="lv-summary">
        <div className="grow">
          <p className="lv-summary__line">
            {line}{' '}
            {ok > 0 && (
              <>
                <span className="lv-good">{L(`${ok} ${ok === 1 ? 'coisa feita' : 'coisas feitas'}`, `${ok} ${ok === 1 ? 'thing' : 'things'} done`)}</span>
                {bad === 0 ? L(', nada deu errado.', ', nothing went wrong.') : L(`, ${bad} não ${bad === 1 ? 'terminou' : 'terminaram'}.`, `, ${bad} did not finish.`)}
              </>
            )}
          </p>
          <p className="lv-muted">{needs.length ? L(`${needs.length} ${needs.length === 1 ? 'coisa espera' : 'coisas esperam'} você no Início.`, `${needs.length} waiting for you on Home.`) : L('A semana ainda está rolando.', 'The week is still going.')}</p>
        </div>
        <div className="lv-weeks" role="img" aria-label={L('Coisas feitas nas últimas 5 semanas, por quem fez', 'Things done in the last 5 weeks, by who did them')}>
          {weeks.map((w, i) => {
            const inWeek = done.filter((d) => !d.failed && d.at >= w && d.at < w + 7 * DAY)
            return (
              <span key={w} className="lv-weeks__col">
                <span className="lv-weeks__stack" style={{ height: 64 }}>
                  {agents.map((a) => {
                    const n = inWeek.filter((d) => d.agentId === a.id).length
                    return n ? <span key={a.id} style={{ height: `${(n / max) * 100}%`, background: agentHex(a) }} /> : null
                  })}
                </span>
                <span className={`lv-weeks__label ${i === 4 ? 'is-now' : ''}`}>{i === 4 ? L('esta', 'this') : `${new Date(w).getDate()}/${new Date(w).getMonth() + 1}`}</span>
              </span>
            )
          })}
        </div>
      </section>
      <div className="lv-chips" role="group" aria-label={L('Quem fez', 'Who did it')}>
        <button className={`lv-chip ${who === null ? 'is-on' : ''}`} aria-pressed={who === null} onClick={() => setWho(null)}>
          {L('Todos', 'Everyone')}
        </button>
        {agents.map((a) => (
          <button key={a.id} className={`lv-chip ${who === a.id ? 'is-on' : ''}`} aria-pressed={who === a.id} onClick={() => setWho(a.id)}>
            <span className="lv-chip__dot" style={{ background: agentHex(a) }} /> {a.name}
          </button>
        ))}
      </div>
      {days.length === 0 ? (
        <p className="lv-calm">{loading ? L('Lendo o histórico…', 'Reading the history…') : L('Nada feito nas últimas semanas.', 'Nothing done in the last few weeks.')}</p>
      ) : (
        days.map(([day, items]) => (
          <section key={day} className="lv-sec lv-day">
            <h2 className="lv-h3">{dayTitle(day, now)}</h2>
            <div className="lv-list">
              {items.map((d) => (
                <DoneRow key={d.id} at={d.at} agentId={d.agentId} text={d.text} failed={d.failed} onOpen={() => navigate({ kind: 'conversation', id: d.conversationId, message: d.id })} />
              ))}
            </div>
          </section>
        ))
      )}
    </>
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
  const messages = useStore((s) => s.messages)
  const now = useNow()
  const [shift, setShift] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const monday = dayStart(now) - ((new Date(now).getDay() + 6) % 7) * DAY + shift * 7 * DAY
  const end = monday + 7 * DAY
  const blocks = useMemo(() => {
    const out: Omit<Block, 'lane' | 'lanes'>[] = []
    const ran = Object.values(messages)
      .flat()
      .filter((m) => m.author.kind === 'routine' && m.at >= monday && m.at < end)
    for (const m of ran) {
      const r = m.author.kind === 'routine' ? routines.find((x) => m.author.kind === 'routine' && x.id === m.author.id) : undefined
      if (r) out.push({ key: `p${m.id}`, routine: r, day: Math.floor((dayStart(m.at) - monday) / DAY), at: m.at, past: true })
    }
    for (const r of routines) {
      if (r.trigger) continue
      let after = Math.max(now, monday)
      for (let i = 0; i < 40; i++) {
        const at = nextRun(r.schedule, after)
        if (!at || at >= end) break
        out.push({ key: `n${r.id}${at}`, routine: r, day: Math.floor((dayStart(at) - monday) / DAY), at, past: false })
        after = at + 60_000
      }
    }
    return laneOut(out.filter((b) => new Date(b.at).getHours() >= H0 && new Date(b.at).getHours() < H1))
  }, [routines, messages, monday, end, now])
  const triggered = routines.filter((r) => r.trigger && r.enabled)
  const chosen = blocks.find((b) => b.key === open)
  const days = Array.from({ length: 7 }, (_, i) => monday + i * DAY)
  const range = `${new Date(monday).toLocaleDateString(locale(), { day: 'numeric' })} ${L('a', 'to')} ${new Date(end - DAY).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}`
  const top = (t: number): number => (new Date(t).getHours() - H0 + new Date(t).getMinutes() / 60) * ROW
  return (
    <>
      <div className="lv-weekbar">
        <span className="lv-weekbar__range">{range}</span>
        <button className="lv-round" aria-label={L('Semana anterior', 'Previous week')} onClick={() => setShift(shift - 1)}>
          <Icon name="chevronBack" size={14} />
        </button>
        <button className="lv-btn lv-btn--small" onClick={() => setShift(0)}>
          {L('Hoje', 'Today')}
        </button>
        <button className="lv-round" aria-label={L('Próxima semana', 'Next week')} onClick={() => setShift(shift + 1)}>
          <Icon name="chevron" size={14} />
        </button>
        <span className="grow" />
        {triggered.slice(0, 2).map((r) => (
          <button key={r.id} className="lv-pill" onClick={() => navigate({ kind: 'conversation', id: r.conversationId })}>
            <Owner agentId={r.agentId} size={16} />
            <span className="lv-muted">{L('Quando algo chega:', 'When something arrives:')}</span> {r.name}
          </button>
        ))}
      </div>
      <section className="lv-card lv-agenda" aria-label={L('A semana das rotinas', 'The routines’ week')}>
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
          {shift === 0 && new Date(now).getHours() >= H0 && new Date(now).getHours() < H1 && <span className="lv-agenda__now" style={{ top: top(now), '--d': (new Date(now).getDay() + 6) % 7 } as CSSProperties} />}
          {blocks.map((b) => {
            const agent = agents.find((a) => a.id === b.routine.agentId)
            const off = !b.routine.enabled
            return (
              <button
                key={b.key}
                className={`lv-block ${b.lanes > 1 ? 'is-split' : ''} ${b.past ? 'is-past' : ''} ${off ? 'is-off' : ''} ${open === b.key ? 'is-open' : ''}`}
                style={{ top: top(b.at) + 2, '--d': b.day, '--i': b.lane, '--n': b.lanes, '--c': agent ? agentHex(agent) : 'var(--lv-ink-3)' } as CSSProperties}
                aria-label={`${b.routine.name}, ${agent?.name ?? ''}, ${clock(b.at)}${off ? `, ${L('pausada', 'paused')}` : b.past ? `, ${L('já feita', 'done')}` : ''}`}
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
      {routines.length === 0 && <p className="lv-calm">{L('Nenhuma rotina ainda. Peça ao Tuca: “toda segunda, confere as contas pra mim”.', 'No routines yet. Ask Tuca: “every Monday, check the bills for me”.')}</p>}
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
        {off && <span className="lv-tag">{L('pausada', 'paused')}</span>}
        <button className="lv-round" aria-label={L('Fechar', 'Close')} onClick={close}>
          <Icon name="x" size={12} />
        </button>
      </div>
      <strong className="lv-pop__title">{r.name}</strong>
      <span className="lv-muted">
        {scheduleWords(r.schedule).replace(/^./, (c) => c.toUpperCase())}
        {!off && r.nextAt && r.nextAt > now ? ` · ${L('próxima:', 'next:')} ${dayStart(r.nextAt) === dayStart(now) ? L('hoje', 'today') : dayStart(r.nextAt) === dayStart(now) + DAY ? L('amanhã', 'tomorrow') : new Date(r.nextAt).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')}, ${clock(r.nextAt)}` : ''}
      </span>
      <p className="lv-quote">“{r.prompt}”</p>
      <div className="lv-pop__actions">
        <button className="lv-btn lv-btn--go" onClick={() => runRoutine(r.id)}>
          {L('Fazer agora', 'Do it now')}
        </button>
        <button className="lv-btn" onClick={() => turn(off)}>
          {off ? L('Voltar a fazer', 'Resume') : L('Pausar', 'Pause')}
        </button>
        <span className="grow" />
        <button className="lv-link" onClick={() => navigate({ kind: 'rotina', id: r.id })}>
          {L('Ver mais', 'See more')}
        </button>
      </div>
    </div>
  )
}
