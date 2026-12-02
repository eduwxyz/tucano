// The goal in focus: where it stands, read in the way it is measured without ever naming the way, and at the
// bottom the one thing that needs the person (a delivery to decide, an alert, or a calm "nothing").
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { goalAlerts, progressOf, tasksOfEpic, type Epic, type Goal, type GoalAlert, type Reading } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import { navigate, runRoutine, useStore, type Agent } from '../../store'
import { scheduleWords } from '../routines-view'
import { Check, Face } from '../BoardTasks'
import { ago } from '../ui'
import { dayLabel, fmt, standing, withUnit } from './epics'
import { Bar, Legend } from './Bar'
import { ReadingForm } from './ReadingForm'

interface Props {
  goal: Goal
  epics: Epic[]
  tasks: Task[] // the goal's own
  readings: Reading[]
  agents: Map<string, Agent>
  waiting: Task[] // deliveries of this goal that wait for the person's ok
  menu: ReactNode
  onDecide: (t: Task) => void
  onNewEpic: () => void
}

const ALERT: Record<GoalAlert, () => [string, string]> = {
  'work-ending': () => [L('O trabalho está acabando antes da meta.', 'The work is running out before the target.'), L('Vale pensar em um novo épico.', 'It may be time for a new epic.')],
  'reached-early': () => [L('A meta chegou antes do trabalho.', 'The target came before the work.'), L('O que sobrou nos épicos pode esperar.', 'What is left in the epics can wait.')],
  'guard-worse': () => [L('A proteção piorou.', 'The guard got worse.'), L('O número principal só vale se ela voltar.', "The main number only counts if it comes back.")]
}

const Dot = (): ReactNode => <span className="dot" />
const Person = (): ReactNode => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="5.4" r="2.6" fill="none" stroke="var(--text-3)" strokeWidth="1.5" /><path d="M3 13.2c.6-2.4 2.5-3.6 5-3.6s4.4 1.2 5 3.6" fill="none" stroke="var(--text-3)" strokeWidth="1.5" strokeLinecap="round" /></svg>
const Warn = (): ReactNode => <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="var(--warn)" /></svg>

// Readings asked for by hand, by routine: the reading and the run that were the latest then. Kept outside the
// card, so leaving the page and coming back still says one is on its way.
const asked = new Map<string, { at: number; reading: string | undefined; ran: number | undefined }>()
const GIVE_UP = 10 * 60_000 // a run that never said how it ended stops being waited for

// "Medir agora" for a goal an agent measures: runs its routine, says so while it runs, and says so when it
// ended without a reading.
function MeasureNow({ goal, last }: { goal: Goal; last: Reading | undefined }): ReactNode {
  const routine = useStore((s) => s.routines.find((r) => r.id === goal.measure.routineId))
  const [, redraw] = useState(0)
  if (!routine || goal.state !== 'active') return null
  const ask = asked.get(routine.id)
  const waiting = !!ask && ask.reading === last?.id && Date.now() - ask.at < GIVE_UP
  const state = !waiting ? 'idle' : routine.lastAt === ask.ran ? 'running' : 'missed'
  const run = (): void => {
    asked.set(routine.id, { at: Date.now(), reading: last?.id, ran: routine.lastAt })
    redraw((n) => n + 1)
    runRoutine(routine.id)
  }
  if (state === 'running') return <span className="ep-measuring" role="status"><i />{L('Medindo agora…', 'Measuring now…')}</span>
  return (
    <>
      {state === 'missed' && (
        <span className="ep-missed" role="status">
          {L('Rodou, mas não anotou a medição.', 'It ran, but wrote no reading down.')}
          <button className="ep-edit-btn" onClick={() => navigate({ kind: 'conversation', id: routine.conversationId, message: routine.lastMessageId })}>{L('Ver o que aconteceu', 'See what happened')}</button>
        </span>
      )}
      <button className="ep-edit-btn" onClick={run}>{state === 'missed' ? L('Medir de novo', 'Measure again') : L('Medir agora', 'Measure now')}</button>
    </>
  )
}

// The agent that takes the readings, or the person.
function Source({ goal, last, agents, onUpdate }: { goal: Goal; last: Reading | undefined; agents: Map<string, Agent>; onUpdate: () => void }): ReactNode {
  const agent = goal.measure.agentId ? agents.get(goal.measure.agentId) : undefined
  const when = goal.measure.schedule ? scheduleWords(goal.measure.schedule) : ''
  const lastWords = last ? L(`Última medição ${ago(last.at)}.`, `Last reading ${ago(last.at)}.`) : L('Ainda sem nenhuma medição.', 'No reading yet.')
  if (goal.measure.agentId)
    return (
      <>
        <Face agent={agent} />
        <span><b>{agent?.name ?? L('Um agente', 'An agent')}</b> {when ? L(`faz a medição (${when}).`, `takes the readings (${when}).`) : L('faz a medição.', 'takes the readings.')} {lastWords}<MeasureNow goal={goal} last={last} /></span>
      </>
    )
  return (
    <>
      <span className="ic"><Person /></span>
      <span><b>{L('Você', 'You')}</b> {goal.measure.how === 'check' ? L('confere isso.', 'check this.') : L('anota o número.', 'write the number down.')} {lastWords}<button className="ep-edit-btn" onClick={onUpdate}>{L('Atualizar', 'Update')}</button></span>
    </>
  )
}

function WorkReading({ epics, tasks }: { epics: Epic[]; tasks: Task[] }): ReactNode {
  const p = progressOf(tasks)
  const empty = epics.filter((e) => e.state === 'open' && !tasksOfEpic(tasks, e.id).length).length
  return (
    <>
      <div className="ep-num">
        {p.total ? <><b>{L(`${p.accepted} de ${p.total}`, `${p.accepted} of ${p.total}`)}</b><small>{L('tarefas aceitas', 'tasks accepted')}</small></> : <><b>{L('Sem tarefas', 'No tasks')}</b><small>{epics.length ? L('Quebre um épico em tarefas para ver o quanto falta.', 'Split an epic into tasks to see how much is left.') : L('Crie um épico, e depois as tarefas dele.', 'Create an epic, then its tasks.')}</small></>}
      </div>
      {(p.total > 0 || empty > 0) && (
        <>
          <Bar p={p} unk={empty} />
          <Legend p={p} unk={empty} />
        </>
      )}
    </>
  )
}

function NumberReading({ goal, readings, agents, onUpdate }: { goal: Goal; readings: Reading[]; agents: Map<string, Agent>; onUpdate: () => void }): ReactNode {
  const { start, target, unit, label } = goal.measure
  const last = readings.at(-1)
  const { fraction } = standing(goal, [], readings)
  const guardRead = [...readings].reverse().find((r) => r.guardValue !== undefined)?.guardValue
  const g = goal.guard
  const broken = g && guardRead !== undefined ? (g.direction === 'below' ? guardRead > g.limit : guardRead < g.limit) : false
  const left = last && target !== undefined ? Math.abs(target - last.value) : undefined
  const reached = last && target !== undefined && fraction >= 1
  return (
    <>
      <div className="ep-num">
        <b>{last ? fmt(last.value) : '—'}</b>
        <small>{[label, target !== undefined ? L(`meta ${withUnit(target, unit)}`, `target ${withUnit(target, unit)}`) : ''].filter(Boolean).join(' · ')}</small>
      </div>
      <div className="ep-track" role="img" aria-label={last ? L(`${Math.round(fraction * 100)}% do caminho até a meta`, `${Math.round(fraction * 100)}% of the way to the target`) : L('Ainda sem medição', 'No reading yet')}><i style={{ width: `${(fraction * 100).toFixed(1)}%` }} /></div>
      <div className="ep-ends">
        <span>{L('começou em', 'started at')} <b>{start !== undefined ? fmt(start) : readings[0] ? fmt(readings[0].value) : '—'}</b></span>
        <span>{reached ? L('chegou à meta', 'target reached') : left !== undefined ? L(`faltam ${withUnit(left, unit)}`, `${withUnit(left, unit)} to go`) : L('esperando a primeira medição', 'waiting for the first reading')}</span>
      </div>
      <div className="ep-src">
        <Source goal={goal} last={last} agents={agents} onUpdate={onUpdate} />
        {g && (
          <>
            <span className="ic">{broken ? <Warn /> : <Check />}</span>
            <span><b>{L('Sem deixar piorar:', 'Without letting it get worse:')}</b> {g.label} {g.direction === 'below' ? L('abaixo de', 'below') : L('acima de', 'above')} {fmt(g.limit)}. {guardRead !== undefined ? L(`Hoje, ${fmt(guardRead)}.`, `Today, ${fmt(guardRead)}.`) : L('Ainda sem medição.', 'No reading yet.')}</span>
          </>
        )}
      </div>
    </>
  )
}

function CheckReading({ goal, readings, agents, onUpdate }: { goal: Goal; readings: Reading[]; agents: Map<string, Agent>; onUpdate: () => void }): ReactNode {
  const last = readings.at(-1)
  const holds = last?.value === 1
  const g = goal.guard
  const guardRead = [...readings].reverse().find((r) => r.guardValue !== undefined)?.guardValue
  const broken = g && guardRead !== undefined ? (g.direction === 'below' ? guardRead > g.limit : guardRead < g.limit) : false
  return (
    <>
      <div className="ep-num">
        <b>{!last ? L('Sem conferência', 'Not checked') : holds ? L('Vale', 'It holds') : L('Ainda não vale', 'Not yet')}</b>
        <small>{goal.measure.label}</small>
      </div>
      <div className="ep-src">
        <Source goal={goal} last={last} agents={agents} onUpdate={onUpdate} />
        {last?.note && (
          <>
            <span className="ic"><Check /></span>
            <span><b>{L('A prova', 'The proof')}</b> ({dayLabel(last.at)})<p className="proof">{last.note}</p></span>
          </>
        )}
        {g && (
          <>
            <span className="ic">{broken ? <Warn /> : <Check />}</span>
            <span><b>{L('Sem deixar piorar:', 'Without letting it get worse:')}</b> {g.label} {g.direction === 'below' ? L('abaixo de', 'below') : L('acima de', 'above')} {fmt(g.limit)}. {guardRead !== undefined ? L(`Hoje, ${fmt(guardRead)}.`, `Today, ${fmt(guardRead)}.`) : L('Ainda sem medição.', 'No reading yet.')}</span>
          </>
        )}
      </div>
    </>
  )
}

export function GoalCard({ goal, epics, tasks, readings, agents, waiting, menu, onDecide, onNewEpic }: Props): ReactNode {
  const [updating, setUpdating] = useState(false)
  const how = goal.measure.how
  const alert = goalAlerts(goal, epics, tasks, readings)[0]
  const first = waiting[0]
  const who = first?.agentId ? (agents.get(first.agentId)?.name ?? L('um agente', 'an agent')) : L('um agente', 'an agent')
  return (
    <section className="ep-card w2 has-menu">
      {menu}
      <div className="ep-eyebrow">{goal.state === 'reached' ? L('Objetivo alcançado', 'Goal reached') : L('Objetivo em foco', 'Goal in focus')}</div>
      <h2>{goal.title}</h2>
      {how === 'work' ? <WorkReading epics={epics} tasks={tasks} /> : how === 'number' ? <NumberReading goal={goal} readings={readings} agents={agents} onUpdate={() => setUpdating(true)} /> : <CheckReading goal={goal} readings={readings} agents={agents} onUpdate={() => setUpdating(true)} />}
      {updating && !goal.measure.agentId && <ReadingForm goal={goal} last={readings.at(-1)} onClose={() => setUpdating(false)} />}
      <div className="ep-gap" />
      {first ? (
        <div className="ep-you" role="status">
          <Dot />
          <span><b>{waiting.length === 1 ? L('1 decisão espera você:', '1 decision waits for you:') : L(`${waiting.length} decisões esperam você:`, `${waiting.length} decisions wait for you:`)}</b> {L(`aprovar “${first.title}”, de ${who}.`, `approve “${first.title}”, from ${who}.`)}</span>
          <span className="bd-grow" />
          <button className="bd-btn ink sm" onClick={() => onDecide(first)}>{L('Ver e decidir', 'See and decide')}</button>
        </div>
      ) : alert ? (
        <div className="ep-you" role="status">
          <Dot />
          <span><b>{ALERT[alert]()[0]}</b> {ALERT[alert]()[1]}</span>
          <span className="bd-grow" />
          {alert === 'work-ending' && <button className="bd-btn ink sm" onClick={onNewEpic}>{L('Novo épico', 'New epic')}</button>}
        </div>
      ) : goal.state === 'reached' ? (
        <div className="ep-you clear" role="status"><Dot /><span>{goal.reachedAt ? L(`Objetivo alcançado em ${dayLabel(goal.reachedAt)}.`, `Goal reached on ${dayLabel(goal.reachedAt)}.`) : L('Objetivo alcançado.', 'Goal reached.')}</span></div>
      ) : (
        <div className="ep-you clear" role="status"><Dot /><span>{L('Nada espera você. O time segue sozinho.', 'Nothing waits for you. The team carries on.')}</span></div>
      )}
    </section>
  )
}
