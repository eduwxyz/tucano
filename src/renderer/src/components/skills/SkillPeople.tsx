import { L } from '../../../../shared/lang'
import { type ReactNode } from 'react'
import { agentById, useStore, isTeam } from '../../store'
import { AgentAvatar, Icon } from '../ui'


// Who uses a skill, as faces and names.
export function Who({ ids }: { ids: string[] }): ReactNode {
  const agents = useStore((s) => ids.map((id) => agentById(s, id)).filter((a) => !!a))
  if (ids.length === 0) return <span className="who">{L('ui.skills.skillPeople.allAgents')}</span>
  return (
    <span className="who">
      {agents.map((a) => (
        <span key={a.id} className="who__one">
          <AgentAvatar agent={a} size={14} /> {a.name}
        </span>
      ))}
    </span>
  )
}

// Who uses a skill: every agent, or the ones picked (always at least one;
// an empty list means everyone). The Tuca follows skills too, so he is among them: one he proposed is his until
// someone unticks him.
export function AgentPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }): ReactNode {
  const agents = useStore((s) => s.agents.filter((a) => isTeam(a) || (a.kind === 'tuca' && !a.archived)))
  const everyone = value.length === 0
  const toggle = (id: string): void => {
    // Only who is still here counts: one archived since would otherwise hold the last place with no pill to untick.
    const here = value.filter((x) => agents.some((a) => a.id === x))
    const next = here.includes(id) ? here.filter((x) => x !== id) : [...here, id]
    if (next.length) onChange(next)
  }
  return (
    <div className="agent-picker">
      <div className="segmented">
        <button type="button" className={everyone ? 'is-active' : ''} onClick={() => onChange([])}>
          {L('ui.skills.skillPeople.allAgents2')}
        </button>
        <button type="button" className={everyone ? '' : 'is-active'} onClick={() => everyone && onChange(agents.map((a) => a.id))}>
          {L('ui.skills.skillPeople.selectedAgents')}
        </button>
      </div>
      {!everyone && (
        <div className="agent-picker__list">
          {agents.map((a) => {
            const on = value.includes(a.id)
            return (
              <button key={a.id} type="button" className={`agent-pill ${on ? 'is-on' : ''}`} title={on && value.length === 1 ? L('ui.skills.skillPeople.atLeastOneAgentUsesTheSkill') : undefined} onClick={() => toggle(a.id)}>
                <AgentAvatar agent={a} size={18} />
                {a.name}
                {on && <Icon name="check" size={12} />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
