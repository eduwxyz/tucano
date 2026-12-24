// What the account's menu starts with in Completo: whose it is, and the workspaces and servers this window
// can go to, each saying in words what is new there. The rest of the menu is WorkspaceMenu's (Workspaces.tsx).
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { DesktopPlaces } from '../../../shared/servers'
import type { WorkspaceSummary } from '../../../shared/workspaces'
import { initials, roleLabel, type Person } from '../store'
import { Icon, MeAvatar } from './ui'
import { WorkspaceMark } from './Workspaces'

export function AccountHead({ me, onOpen }: { me: Person; onOpen: () => void }): ReactNode {
  return (
    <button className="acct__me" data-use="my_profile" role="menuitem" title={L('ui.sidebar.yourNameAndWhoCoversForYou')} onClick={onOpen}>
      <MeAvatar initials={initials(me.name)} picture={me.picture} size={52} />
      <span className="acct__who">
        <strong>{me.name}</strong>
        <span>{roleLabel(me.role)}</span>
      </span>
      <span className="acct__edit">{L('ui.workspaces.myProfile')}</span>
    </button>
  )
}

// What a workspace says under its name. The one on screen says no counts: they are beside the menu already.
export function workspaceNote(w: WorkspaceSummary, here: boolean): { text: string; waits?: boolean } {
  if (w.status === 'failed') return { text: L('ui.workspaces.didntOpenClickToTry'), waits: true }
  const paused = w.paused ? [L('ui.workspaces.paused')] : []
  if (here) return { text: [L('ui.workspaces.youAreHere'), ...paused].join(' · ') }
  if (w.status === 'starting') return { text: L('ui.workspaces.opening') }
  const news = [
    ...(w.approvals ? [L('ui.workspaces.nApprovals', { n: w.approvals })] : []),
    ...(w.unread ? [w.approvals ? L('ui.workspaces.nNew', { n: w.unread }) : L('ui.workspaces.nNewMessages', { n: w.unread })] : [])
  ]
  return { text: [...paused, ...news].join(' · ') || L('ui.workspaces.nothingNew'), waits: !!w.approvals }
}

function Place({ name, mark, note, here, waits, busy, onOpen, onEdit }: { name: string; mark: ReactNode; note: string; here?: boolean; waits?: boolean; busy?: boolean; onOpen: () => void; onEdit?: () => void }): ReactNode {
  return (
    <div className={`acct__place ${here ? 'is-here' : ''}`}>
      <button data-use="workspace_switch" role="menuitemradio" aria-checked={!!here} disabled={busy} onClick={onOpen}>
        {mark}
        <span className="acct__who">
          <strong>{name}</strong>
          <span className={waits ? 'is-waiting' : ''}>{note}</span>
        </span>
      </button>
      {onEdit && (
        <button className="acct__pencil" data-use="workspace_edit" role="menuitem" title={L('ui.workspaces.editName', { name })} aria-label={L('ui.workspaces.editName', { name })} onClick={onEdit}>
          <Icon name="edit" size={15} />
        </button>
      )}
    </div>
  )
}

const globe = <span className="acct__logo" aria-hidden="true"><Icon name="globe" size={18} /></span>

// The app's own page: this computer's workspaces, then the servers it knows.
export function AccountPlaces({ workspaces, selected, servers, busy, onSwitch, onEdit, onCreate, onServer }: {
  workspaces: WorkspaceSummary[]
  selected: string | undefined
  servers: readonly { id: string; name: string; open?: boolean }[]
  busy: boolean
  onSwitch: (id: string) => void
  onEdit: (id: string) => void
  onCreate: () => void
  onServer: (id: string) => void
}): ReactNode {
  return (
    <div className="acct__places">
      {workspaces.length + servers.length > 1 && <span className="acct__label">Workspaces</span>}
      {[...workspaces].sort((a, b) => Number(b.id === selected) - Number(a.id === selected)).map((w) => {
        const here = w.id === selected
        const note = workspaceNote(w, here)
        return (
          <Place
            key={w.id}
            name={w.name}
            mark={<WorkspaceMark key={w.picture ?? ''} className="acct__logo" name={w.name} picture={w.picture} decorative />}
            note={note.text}
            waits={note.waits}
            here={here}
            busy={busy}
            onOpen={() => onSwitch(w.id)}
            onEdit={() => onEdit(w.id)}
          />
        )
      })}
      {servers.map((s) => <Place key={s.id} name={s.name} mark={globe} note={L('ui.workspaces.onAServer')} here={s.open} busy={busy} onOpen={() => onServer(s.id)} />)}
      <button className="acct__new" data-use="workspace_new" role="menuitem" disabled={busy} onClick={onCreate}>
        <span className="acct__logo is-new" aria-hidden="true"><Icon name="plus" size={15} /></span>
        {L('ui.workspaces.createWorkspace')}
      </button>
    </div>
  )
}

// A server's page in the desktop app: the server on screen, the others, and the way back to this computer's.
export function AccountServerPlaces({ places, name, picture, onWorkspace, onServer }: { places: DesktopPlaces; name: string; picture?: string; onWorkspace: (id: string) => void; onServer: (id: string) => void }): ReactNode {
  return (
    <div className="acct__places">
      <span className="acct__label">Workspaces</span>
      {[...places.servers].sort((a, b) => Number(b.open) - Number(a.open)).map((s) => (
        <Place
          key={s.id}
          name={s.open ? name : s.name}
          mark={s.open && picture ? <WorkspaceMark className="acct__logo" name={name} picture={picture} decorative /> : globe}
          note={s.open ? `${L('ui.workspaces.youAreHere')} · ${s.name}` : L('ui.workspaces.onAServer')}
          here={s.open}
          onOpen={() => { if (!s.open) onServer(s.id) }}
        />
      ))}
      {places.workspaces.map((w) => <Place key={w.id} name={w.name} mark={<WorkspaceMark className="acct__logo" name={w.name} decorative />} note={L('ui.workspaces.onThisComputer')} onOpen={() => onWorkspace(w.id)} />)}
    </div>
  )
}
