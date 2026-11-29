// The board's "Épicos" view: the goal in focus (the others a click away), how much is left, and the epics
// that lead there, as rows on the board's own four tracks. With no goal yet it is one sentence and one button.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { tasksOfGoal, type Epic, type Goal } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import { call } from '../../rpc'
import { isTeam, loadGoals, loadTasks, navigate, toast, useStore } from '../../store'
import { BoardSeg } from './BoardSeg'
import { BurnCard } from './Burn'
import { DeliveryPanel } from './DeliveryPanel'
import { EpicPanel } from './EpicPanel'
import { EpicRow } from './EpicRow'
import { epicsOf, act, goalsShown, readingsOf, standing, waitingTasks } from './epics'
import { GoalCard } from './GoalCard'
import { GoalDialog } from './GoalDialog'
import { GoalMenu } from './GoalMenu'
import { burnOutlook, climbOutlook } from './outlook'

const NO_TASKS: Task[] = []

const Ring = ({ f }: { f: number }): ReactNode => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <circle cx="9" cy="9" r="7" fill="none" stroke="var(--bd-line2)" strokeWidth="2.4" />
    <circle cx="9" cy="9" r="7" fill="none" stroke="var(--text)" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={`${(f * 44).toFixed(1)} 44`} transform="rotate(-90 9 9)" />
  </svg>
)

export function EpicsPage(): ReactNode {
  const goals = useStore((s) => s.goals)
  const tasks = useStore((s) => s.tasks) ?? NO_TASKS
  const agentsAll = useStore((s) => s.agents)
  const [failed, setFailed] = useState(false)
  const [pick, setPick] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ goal?: Goal } | null>(null)
  const [epicPanel, setEpicPanel] = useState<{ epic?: Epic } | null>(null)
  const [deliveryId, setDeliveryId] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)

  const load = (): void => {
    setFailed(false)
    void loadTasks()
    void loadGoals().then((ok) => setFailed(!ok))
  }
  useEffect(load, [])

  const team = useMemo(() => agentsAll.filter(isTeam), [agentsAll])
  const agents = useMemo(() => new Map(agentsAll.map((a) => [a.id, a])), [agentsAll])
  const list = useMemo(() => (goals ? goalsShown(goals) : []), [goals])
  const goal = list.find((g) => g.id === pick) ?? list[0]
  const now = Date.now()
  // Put-away goals leave the screen; this is the quiet way back to them.
  const archived = goals ? goals.goals.filter((g) => g.state === 'archived') : []
  const restore = async (g: Goal): Promise<void> => {
    setRestoring(g.id)
    const r = await act(() => call('saveGoal', { id: g.id, title: g.title, measure: g.measure, guard: g.measure.how === 'work' ? null : (g.guard ?? null), state: 'active' }), L('Não consegui trazer o objetivo de volta.', "I couldn't bring the goal back."))
    setRestoring(null)
    if (r) toast(L(`“${g.title}” voltou para a tela.`, `“${g.title}” is back on the screen.`))
  }
  const guardButton = archived.length ? <button className="bd-btn quiet sm" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>{L(`Guardados (${archived.length})`, `Put away (${archived.length})`)}</button> : null
  const guardList = showArchived && archived.length ? (
    <div className="ep-arch" role="list" aria-label={L('Objetivos guardados', 'Goals put away')}>
      {archived.map((g) => (
        <div className="ep-arch-row" role="listitem" key={g.id}>
          <span className="t">{g.title}</span>
          <button className="bd-btn soft sm" disabled={restoring === g.id} onClick={() => void restore(g)}>{L('Trazer de volta', 'Bring back')}</button>
        </div>
      ))}
    </div>
  ) : null

  const head = (
    <div className="bd-top">
      <header className="bd-head">
        <div>
          <h1>{L('Quadro', 'Board')}</h1>
          <div className="bd-date">{new Date(now).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
        <div className="bd-grow" />
        <div className="bd-tools"><BoardSeg mode="epics" /></div>
      </header>
    </div>
  )

  let body: ReactNode
  if (!goals) {
    body = failed ? (
      <div className="ep-empty">
        <h2>{L('Não consegui carregar os seus objetivos', "I couldn't load your goals")}</h2>
        <p>{L('Pode ser a conexão. Nada foi perdido.', 'It may be the connection. Nothing was lost.')}</p>
        <button className="bd-btn ink" onClick={load}>{L('Tentar de novo', 'Try again')}</button>
      </div>
    ) : (
      <>
        <div className="ep-skel" aria-hidden="true" />
        <div className="ep-skel" aria-hidden="true" />
        <span className="ep-sub" role="status" style={{ gridColumn: '1 / -1', margin: '0 4px' }}>{L('Abrindo os seus objetivos…', 'Opening your goals…')}</span>
      </>
    )
  } else if (!goal) {
    body = (
      <div className="ep-empty">
        <span className="mark" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></svg></span>
        <h2>{L('Escreva o que você quer alcançar', 'Write what you want to reach')}</h2>
        <p>{L('Uma frase basta. Depois você divide em épicos, e o Quadro mostra o quanto falta para chegar lá.', 'One sentence is enough. Then you split it into epics, and the board shows how much is left to get there.')}</p>
        <button className="bd-btn ink" onClick={() => setDialog({})}>{L('Escrever o objetivo', 'Write the goal')}</button>
        {guardButton}
        {guardList}
      </div>
    )
  } else {
    const epics = epicsOf(goals, goal.id)
    const goalTasks = tasksOfGoal(tasks, goals.epics, goal.id)
    const readings = readingsOf(goals, goal.id)
    const waiting = waitingTasks(goalTasks)
    const outlook = goal.measure.how === 'number' ? climbOutlook(goal, epics, readings) : burnOutlook(goalTasks, now, L('o time', 'the team'))
    const choose = (g: Goal): void => {
      setPick(g.id)
      if (g.id !== list[0]?.id) void act(() => call('focusGoal', { id: g.id }), L('Não consegui trocar o objetivo em foco.', "I couldn't change the goal in focus."))
    }
    body = (
      <>
        <div className="ep-goals" role="group" aria-label={L('Objetivos', 'Goals')}>
          {list.map((g) => {
            const s = standing(g, tasksOfGoal(tasks, goals.epics, g.id), readingsOf(goals, g.id))
            return (
              <button key={g.id} className="ep-chip" aria-pressed={g.id === goal.id} onClick={() => choose(g)}>
                <Ring f={s.fraction} />
                <span className="t">{g.title}</span>
                <small>{s.words}</small>
              </button>
            )
          })}
          <button className="ep-chip new" onClick={() => setDialog({})}>+ {L('Novo objetivo', 'New goal')}</button>
          {guardButton}
        </div>
        {guardList}
        <GoalCard goal={goal} epics={epics} tasks={goalTasks} readings={readings} agents={agents} waiting={waiting} menu={<GoalMenu goal={goal} epicCount={epics.length} onEdit={() => setDialog({ goal })} />} onDecide={(t) => setDeliveryId(t.id)} onNewEpic={() => setEpicPanel({})} />
        <BurnCard outlook={outlook} />
        <div className="ep-h">
          <h3>{L('Épicos', 'Epics')}</h3>
          <small>{goal.measure.how === 'number' ? L('cada um diz quanto aposta mover, e quanto moveu', 'each says how much it bets to move, and how much it moved') : L('na ordem em que levam ao objetivo', 'in the order they lead to the goal')}</small>
          <span className="bd-grow" />
          {epics.length > 0 && <button className="bd-btn soft sm" onClick={() => setEpicPanel({})}>+ {L('Novo épico', 'New epic')}</button>}
        </div>
        {epics.length ? epics.map((e, i) => (
          <EpicRow key={e.id} n={i + 1} epic={e} goal={goal} tasks={tasks.filter((t) => t.epicId === e.id)} readings={readings} agent={e.agentId ? agents.get(e.agentId) : undefined} onOpen={() => navigate({ kind: 'board', tab: 'epics', epic: e.id })} />
        )) : (
          <div className="ep-empty slim">
            <p>{L('Este objetivo ainda não tem épicos. Um épico é uma parte grande do caminho, com o porquê escrito para o time.', 'This goal has no epics yet. An epic is a big part of the way there, with the why written for the team.')}</p>
            <button className="bd-btn ink" onClick={() => setEpicPanel({})}>{L('Criar o primeiro épico', 'Create the first epic')}</button>
          </div>
        )}
      </>
    )
  }

  const waitingTask = deliveryId ? tasks.find((t) => t.id === deliveryId) : undefined
  return (
    <div className="bd">
      {head}
      <div className="bd-wrap">
        <div className="ep-grid">{body}</div>
      </div>
      {dialog && <GoalDialog goal={dialog.goal} team={team} onClose={() => setDialog(null)} onSaved={(g) => {
        setDialog(null)
        setPick(g.id)
        if (!dialog.goal) void act(() => call('focusGoal', { id: g.id }), L('Não consegui pôr o objetivo em foco.', "I couldn't put the goal in focus."))
      }} />}
      {epicPanel && goal && <EpicPanel epic={epicPanel.epic} goal={goal} team={team} onClose={() => setEpicPanel(null)} onSaved={(e) => {
        setEpicPanel(null)
        if (!epicPanel.epic) navigate({ kind: 'board', tab: 'epics', epic: e.id })
      }} onRemoved={() => setEpicPanel(null)} />}
      {waitingTask && goals && waitingTask.state === 'review' && waitingTask.reviewStage === 'person' && (
        <DeliveryPanel t={waitingTask} allTasks={tasks} epic={goals.epics.find((e) => e.id === waitingTask.epicId)} agents={agents} onClose={() => setDeliveryId(null)} />
      )}
    </div>
  )
}
