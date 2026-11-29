// Three more lines in a to-do's panel, each in plain words: which epic it is part of, what it waits on, and
// who says "ok" to its delivery. The last two only show once an epic is chosen.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Task, TaskInput } from '../../../../shared/types'
import { isTeam, useStore } from '../../store'

type Mode = 'none' | 'me' | 'agent-me' | 'agent'

export function EpicFields({ t, name, save }: { t: Task; name: string; save: (t: TaskInput) => Promise<Task | undefined> }): ReactNode {
  const goals = useStore((s) => s.goals)
  const tasks = useStore((s) => s.tasks) ?? []
  const agentsAll = useStore((s) => s.agents)
  const live = new Set((goals?.goals ?? []).filter((g) => g.state !== 'archived').map((g) => g.id))
  const epics = (goals?.epics ?? []).filter((e) => live.has(e.goalId) && (e.state === 'open' || e.id === t.epicId))
  const several = live.size > 1
  const goalName = (id: string): string => goals?.goals.find((g) => g.id === id)?.title ?? ''
  const reviewers = agentsAll.filter((a) => isTeam(a) && a.id !== t.agentId)
  const mode: Mode = t.reviewerAgentId ? (t.personOk ? 'agent-me' : 'agent') : t.personOk ? 'me' : 'none'
  const waitsOn = tasks.filter((x) => x.epicId === t.epicId && x.id !== t.id && !x.suggestedBy && ((x.state !== 'done' && x.blockedBy !== t.id) || x.id === t.blockedBy))

  const setEpic = (id: string): void => void save({ id: t.id, title: name, epicId: id || null, blockedBy: null, ...(id ? {} : { reviewerAgentId: null, personOk: null }) })
  const setMode = (m: Mode): void => {
    const agent = m === 'agent' || m === 'agent-me' ? (t.reviewerAgentId ?? reviewers[0]?.id) : undefined
    void save({ id: t.id, title: name, reviewerAgentId: agent ?? null, personOk: m === 'me' || m === 'agent-me' })
  }
  const pick = (m: Mode, label: string): ReactNode => {
    const needsAgent = m === 'agent' || m === 'agent-me'
    return <button key={m} type="button" aria-pressed={mode === m} disabled={needsAgent && !reviewers.length && mode !== m} onClick={() => setMode(m)}>{label}</button>
  }

  if (!epics.length && !t.epicId)
    return <div className="ep-hint" style={{ fontSize: 12.5, color: 'var(--text-3)' }}>{L('Para ligar esta tarefa a um objetivo, crie um épico na aba Épicos.', 'To link this task to a goal, create an epic in the Epics tab.')}</div>
  return (
    <>
      <label>
        {L('Épico', 'Epic')}
        <select value={t.epicId ?? ''} onChange={(e) => setEpic(e.target.value)}>
          <option value="">{L('Nenhum', 'None')}</option>
          {epics.map((e) => <option key={e.id} value={e.id}>{several ? `${goalName(e.goalId)} · ${e.title}` : e.title}</option>)}
        </select>
      </label>
      {t.epicId && (
        <>
          <label>
            {L('Depende de', 'Depends on')}
            <select value={t.blockedBy ?? ''} onChange={(e) => void save({ id: t.id, title: name, blockedBy: e.target.value || null })}>
              <option value="">{L('Nada: pode começar já', 'Nothing: it can start now')}</option>
              {waitsOn.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          </label>
          <label>
            {L('Quem dá o ok', 'Who says ok')}
            <span className="bd-pick txt" role="group" aria-label={L('Quem dá o ok', 'Who says ok')}>
              {pick('none', L('Ninguém, conta ao entregar', 'Nobody, counts when handed in'))}
              {pick('me', L('Você', 'You'))}
              {pick('agent-me', L('Um agente e depois você', 'An agent, then you'))}
              {pick('agent', L('Só um agente', 'Only an agent'))}
            </span>
          </label>
          {t.reviewerAgentId && (
            <label>
              {L('Qual agente revisa', 'Which agent reviews')}
              <select value={t.reviewerAgentId} onChange={(e) => void save({ id: t.id, title: name, reviewerAgentId: e.target.value })}>
                {reviewers.map((a) => <option key={a.id} value={a.id}>{a.name}{a.role ? ` · ${a.role}` : ''}</option>)}
                {!reviewers.some((a) => a.id === t.reviewerAgentId) && <option value={t.reviewerAgentId}>{agentsAll.find((a) => a.id === t.reviewerAgentId)?.name ?? '—'}</option>}
              </select>
            </label>
          )}
        </>
      )}
    </>
  )
}
