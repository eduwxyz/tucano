// The top of an agent's page: who it is, large, over a band of its own color (as on its card). The name, the
// role and the @handle are typed right there; the face opens how it looks. Whoever may only look sees the same,
// with nothing to change.
import { useId, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { Agent } from '../../../shared/types'
import { AgentAvatar, Icon, ownColor } from './ui'

export function AgentHero({
  agent,
  isNew,
  edits,
  handleError,
  badge,
  back,
  saying,
  action,
  onMore,
  onType,
  onLeave,
  look
}: {
  agent: Agent
  isNew: boolean
  edits: boolean // whether this person may change it
  handleError: string | null
  badge?: ReactNode
  back?: { label: string; onClick: () => void }
  saying?: ReactNode // "Salvando…", or why it wasn't saved
  action?: ReactNode // what to do with it: talk, or create it
  onMore?: (button: HTMLElement) => void
  onType: (field: 'name' | 'role' | 'handle', value: string) => void
  onLeave: () => void // left a field: what was typed is saved now
  look: ReactNode // its color, face and finish
}): ReactNode {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const face = <AgentAvatar agent={{ ...agent, name: agent.name || '?' }} size={104} />
  const name = agent.name || L('ui.pages.newAgent')
  return (
    <header className={`agent-hero c-${agent.color}`} style={ownColor(agent)}>
      <h1 className="sr-only">{name}</h1>
      <div className="agent-hero__band">
        {back && (
          <button className="agent-hero__back" onClick={back.onClick}>
            ‹ {back.label}
          </button>
        )}
        <span className="grow" />
        {saying}
        {onMore && (
          <button className="agent-hero__more" aria-label={L('ui.pages.moreActions')} aria-haspopup="menu" onClick={(e) => onMore(e.currentTarget)}>
            <Icon name="more" size={17} />
          </button>
        )}
      </div>
      <div className="agent-hero__body">
        {edits ? (
          <button type="button" className="agent-hero__face" data-use="agent_face" title={L('ui.pages.changeTheLook')} aria-label={L('ui.pages.changeTheLook')} aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
            {face}
            <span className="agent-hero__pencil" aria-hidden>
              <Icon name="edit" size={14} />
            </span>
          </button>
        ) : (
          <span className="agent-hero__face">{face}</span>
        )}
        <div className="agent-hero__who">
          <div className="agent-hero__line">
            <input className="agent-hero__name" aria-label={L('ui.pages.name')} value={agent.name} placeholder={isNew ? L('ui.pages.nameIt') : L('ui.pages.eGLia')} disabled={!edits} onChange={(e) => onType('name', e.target.value)} onBlur={onLeave} />
            {badge}
          </div>
          <div className="agent-hero__line agent-hero__sub">
            <input aria-label={L('ui.pages.role')} title={L('ui.pages.roleHint')} value={agent.role} placeholder={L('ui.pages.eGEngineering')} disabled={!edits} onChange={(e) => onType('role', e.target.value)} onBlur={onLeave} />
            <span aria-hidden>·</span>
            <label>
              @
              <input aria-label="@handle" aria-invalid={!!handleError} value={agent.handle} placeholder="lia" disabled={!edits} onChange={(e) => onType('handle', e.target.value.toLowerCase().replace(/[\s@]/g, ''))} onBlur={onLeave} />
            </label>
          </div>
          {handleError && <span className="field__error">{handleError}</span>}
        </div>
        {action}
      </div>
      {edits && open && (
        <div id={panel} className="agent-hero__look">
          {look}
        </div>
      )}
    </header>
  )
}
