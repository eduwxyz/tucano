// Picking one agent by its face, where a list of names would do: a routine's. Past FACES of them, the list is
// quicker to read, and the form shows that instead.
import type { ReactNode } from 'react'
import type { Agent } from '../../../shared/types'
import { AgentAvatar } from './ui'

export const FACES = 8

export function AgentFaces({ label, agents, value, onPick }: { label: string; agents: Agent[]; value: string | undefined; onPick: (id: string) => void }): ReactNode {
  return (
    <div className="agent-faces" role="radiogroup" aria-label={label}>
      {agents.map((a) => (
        <button key={a.id} type="button" role="radio" aria-checked={value === a.id} className={`agent-face ${value === a.id ? 'is-on' : ''}`} title={a.role || undefined} onClick={() => onPick(a.id)}>
          <AgentAvatar agent={a} size={30} />
          {a.name}
        </button>
      ))}
    </div>
  )
}
