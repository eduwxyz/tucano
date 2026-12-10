// The pieces the store's pages share: an agent's face as the app draws it, the team lined up with
// name tags (a cover's "photo"), and the icon of what an agent needs connected.
import type { CSSProperties, ReactNode } from 'react'
import type { StoreAgent, StoreService } from '../../../../shared/store'
import { AgentAvatar, Icon, type IconName } from '../ui'

// The app's own face (ui.tsx), so a store agent looks like the agent it becomes. `--lj-s` lets the
// shade under it grow with the face: the app's is drawn for small ones.
export function Face({ agent, size, still }: { agent: Pick<StoreAgent, 'name' | 'color'>; size: number; still?: boolean }): ReactNode {
  return (
    <span className="lj-face" style={{ '--lj-s': `${size}px` } as CSSProperties}>
      <AgentAvatar agent={{ name: agent.name, color: agent.color }} size={size} still={still} />
    </span>
  )
}

// How far each one stands above the floor, so a team doesn't read as a row of icons.
const STEP = [0, 0.24, 0.06, 0.28]

// A cover's photo: each agent with its name and role on a tag. One alone stands in the middle of its corner.
export function Lineup({ agents, size }: { agents: readonly StoreAgent[]; size: number }): ReactNode {
  return (
    <div className={`lj-lineup ${agents.length === 1 ? 'lj-lineup--one' : ''}`}>
      {agents.map((a, i) => (
        <div key={a.handle} className="lj-mate" style={agents.length > 1 ? { marginBottom: Math.round(size * STEP[i % STEP.length]!) } : undefined}>
          <Face agent={a} size={size} />
          <span className="lj-tag">
            {a.name}
            <small>{a.role()}</small>
          </span>
        </div>
      ))}
    </div>
  )
}

// On a card, the faces only peek over the cover's bottom edge, each a little taller or shorter.
const PEEK = [50, 60, 52, 58]
export function Peek({ agents, size }: { agents: readonly StoreAgent[]; size?: number }): ReactNode {
  return (
    <div className="lj-peek" aria-hidden="true">
      {agents.map((a, i) => (
        <Face key={a.handle} agent={a} size={size ?? PEEK[i % PEEK.length]!} still />
      ))}
    </div>
  )
}

const SERVICE_ICON: Record<StoreService, IconName> = { email: 'mail', calendar: 'calendar', files: 'folder', sheets: 'grid', github: 'code', vulnerabilities: 'shield' }
export function ServiceIcon({ service }: { service: StoreService }): ReactNode {
  return (
    <span className="lj-svc__ic" aria-hidden="true">
      <Icon name={SERVICE_ICON[service]} size={18} />
    </span>
  )
}
