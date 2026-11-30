// Above the columns on an epic's page, on the same four tracks as the columns: how far the epic is and how
// much is left. Its briefing and editing it sit behind the card's "⋯" (EpicBrief.tsx): the agents read the
// briefing every time, the person only now and then, and the page stays light.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { progressOf, type Epic, type EpicNote, type Goal } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import type { Agent } from '../../store'
import { Bar, Legend } from './Bar'
import { BurnCard } from './Burn'
import { EpicMenu } from './EpicBrief'
import { fmt, waitingTasks } from './epics'
import { burnOutlook } from './outlook'

interface Props {
  epic: Epic
  goal: Goal
  tasks: Task[] // the epic's own
  allTasks: Task[]
  notes: EpicNote[] // newest first
  agents: Map<string, Agent>
  now: number
  onEdit: () => void
  onDecide: (t: Task) => void
  onAddTask: () => void
}

export function EpicHeader({ epic, goal, tasks, allTasks, notes, agents, now, onEdit, onDecide, onAddTask }: Props): ReactNode {
  const p = progressOf(tasks)
  const waiting = waitingTasks(tasks)
  const first = waiting[0]
  const unlocks = first ? allTasks.filter((x) => x.blockedBy === first.id && x.state !== 'done').length : 0
  const bet = goal.measure.how === 'number' && epic.bet !== undefined ? L(`Aposta: ${epic.bet >= 0 ? 'subir' : 'cair'} ${fmt(Math.abs(epic.bet))}${goal.measure.label ? ` em ${goal.measure.label}` : ''}.`, `Bet: ${epic.bet >= 0 ? 'rise' : 'drop'} ${fmt(Math.abs(epic.bet))}${goal.measure.label ? ` in ${goal.measure.label}` : ''}.`) : ''
  const owner = epic.agentId ? agents.get(epic.agentId) : undefined
  const outlook = burnOutlook(tasks, now, L('o épico', 'the epic'))
  return (
    <div className="ep-grid above">
      <section className="ep-card w2 has-menu">
        <EpicMenu epic={epic} notes={notes} tasks={allTasks} agents={agents} onEdit={onEdit} />
        <div className="ep-eyebrow">{epic.state === 'done' ? L('Épico concluído', 'Epic done') : L('Progresso do épico', 'Epic progress')}</div>
        {p.total ? (
          <>
            <div className="ep-num" style={{ marginTop: 10 }}><b>{L(`${p.accepted} de ${p.total}`, `${p.accepted} of ${p.total}`)}</b><small>{L('tarefas aceitas', 'tasks accepted')}</small></div>
            <Bar p={p} />
            <Legend p={p} />
          </>
        ) : (
          <>
            <div className="ep-num" style={{ marginTop: 10 }}><b>{L('Sem tarefas', 'No tasks')}</b></div>
            <div className="ep-sub">{L('Quebre o épico em tarefas pequenas. Cada uma vai para um agente com o porquê já escrito.', 'Split the epic into small tasks. Each goes to an agent with the why already written.')}</div>
          </>
        )}
        {(bet || owner) && <div className="ep-sub">{[bet, owner ? L(`${owner.name} cuida deste épico.`, `${owner.name} looks after this epic.`) : ''].filter(Boolean).join(' ')}</div>}
        <div className="ep-gap" />
        {first ? (
          <div className="ep-you" role="status">
            <span className="dot" />
            <span><b>{waiting.length === 1 ? L('1 decisão espera você.', '1 decision waits for you.') : L(`${waiting.length} decisões esperam você.`, `${waiting.length} decisions wait for you.`)}</b>{unlocks > 0 ? ' ' + (unlocks === 1 ? L('Uma tarefa depende dela.', 'One task depends on it.') : L(`${unlocks} tarefas dependem dela.`, `${unlocks} tasks depend on it.`)) : ''}</span>
            <span className="bd-grow" />
            <button className="bd-btn ink sm" onClick={() => onDecide(first)}>{L('Ver e decidir', 'See and decide')}</button>
          </div>
        ) : !p.total ? (
          <div className="ep-you clear"><span className="dot" /><span>{L('Comece escrevendo a primeira tarefa.', 'Start by writing the first task.')}</span><span className="bd-grow" /><button className="bd-btn ink sm" onClick={onAddTask}>{L('Quebrar em tarefas', 'Split into tasks')}</button></div>
        ) : (
          <div className="ep-you clear"><span className="dot" /><span>{L('Nada espera você. O time segue sozinho.', 'Nothing waits for you. The team carries on.')}</span></div>
        )}
      </section>
      <BurnCard outlook={outlook} />
    </div>
  )
}
