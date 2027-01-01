// What the account's menu starts with in Completo: whose it is, and the workspaces and servers this window
// can go to, each saying in words what is new there. The rest of the menu is WorkspaceMenu's (Workspaces.tsx).
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { DesktopPlaces } from '../../../shared/servers'
import type { WorkspaceSummary } from '../../../shared/workspaces'
import { initials, roleLabel, useStore, type Person } from '../store'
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

// Short enough for the foot of the sidebar: "On this Mac", "On this PC".
export const thisComputer = (mac: boolean): string => (mac ? L('ui.workspaces.onThisMac') : L('ui.workspaces.onThisPc'))

// What a workspace of this computer says under its name: where it is, and what is new there. The one on screen says no
// counts: they are beside the menu already.
export function workspaceNote(w: WorkspaceSummary, here: boolean, mac: boolean): { text: string; waits?: boolean } {
  if (w.status === 'failed') return { text: L('ui.workspaces.didntOpenClickToTry'), waits: true }
  const where = [thisComputer(mac), ...(w.paused ? [L('ui.workspaces.paused')] : [])]
  if (here) return { text: where.join(' · ') }
  if (w.status === 'starting') return { text: L('ui.workspaces.opening') }
  const news = [
    ...(w.approvals ? [L('ui.workspaces.nApprovals', { n: w.approvals })] : []),
    ...(w.unread ? [w.approvals ? L('ui.workspaces.nNew', { n: w.unread }) : L('ui.workspaces.nNewMessages', { n: w.unread })] : [])
  ]
  return { text: [...where, ...news].join(' · '), waits: !!w.approvals }
}

type Row = { key: string; name: string; mark: ReactNode; note: string; title?: string; here: boolean; waits?: boolean; onOpen: () => void; onEdit?: () => void }

// The places this window can go to, the same list in the same order wherever the person is: this computer's first, then
// the servers'. Only the check moves.
function Places({ rows, busy, children }: { rows: Row[]; busy?: boolean; children?: ReactNode }): ReactNode {
  return (
    <div className="acct__places">
      {rows.length > 1 && <span className="acct__label">{L('ui.workspaces.whereToGo')}</span>}
      {rows.map(({ key, name, mark, note, title, here, waits, onOpen, onEdit }) => (
        <div key={key} className={`acct__place ${here ? 'is-here' : ''}`}>
          <button data-use="workspace_switch" role="menuitemradio" aria-checked={here} title={title} disabled={busy} onClick={onOpen}>
            {mark}
            <span className="acct__who">
              <strong>{name}</strong>
              <span className={waits ? 'is-waiting' : ''}>{note}</span>
            </span>
            {here && rows.length > 1 && <span className="acct__here"><Icon name="check" size={16} /></span>}
          </button>
          {onEdit && (
            <button className="acct__pencil" data-use="workspace_edit" role="menuitem" title={L('ui.workspaces.editName', { name })} aria-label={L('ui.workspaces.editName', { name })} onClick={onEdit}>
              <Icon name="edit" size={15} />
            </button>
          )}
        </div>
      ))}
      {children}
    </div>
  )
}

const markOf = (name: string, picture?: string): ReactNode => <WorkspaceMark key={picture ?? ''} className="acct__logo" name={name} picture={picture} decorative />
// A server by its workspace's name, its address one hover away; two of the same name say it on the line.
function serverRow<T extends { id: string; name: string; host?: string; open?: boolean }>(s: T, all: readonly T[], picture?: string): Pick<Row, 'key' | 'name' | 'mark' | 'note' | 'title'> {
  const twin = all.some((x) => x.id !== s.id && x.name === s.name)
  return { key: s.id, name: s.name, mark: markOf(s.name, picture), note: twin && s.host ? `${L('ui.workspaces.onAServer')} · ${s.host}` : L('ui.workspaces.onAServer'), title: s.host ?? s.name }
}

// The app's own page: this computer's workspaces, then the servers it knows.
export function AccountPlaces({ workspaces, selected, servers, busy, onSwitch, onEdit, onCreate, onServer }: {
  workspaces: WorkspaceSummary[]
  selected: string | undefined
  servers: readonly { id: string; name: string; label?: string; open?: boolean }[]
  busy: boolean
  onSwitch: (id: string) => void
  onEdit: (id: string) => void
  onCreate: () => void
  onServer: (id: string) => void
}): ReactNode {
  const mac = useStore((s) => s.platform === 'mac')
  const there = servers.map((s) => ({ ...s, name: s.label ?? s.name, host: s.name }))
  return (
    <Places
      busy={busy}
      rows={[
        ...workspaces.map((w): Row => {
          const here = w.id === selected
          const note = workspaceNote(w, here, mac)
          return { key: w.id, name: w.name, mark: markOf(w.name, w.picture), note: note.text, waits: note.waits, here, onOpen: () => onSwitch(w.id), onEdit: () => onEdit(w.id) }
        }),
        ...there.map((s): Row => ({ ...serverRow(s, there), here: false, onOpen: () => onServer(s.id) }))
      ]}
    >
      <button className="acct__new" data-use="workspace_new" role="menuitem" disabled={busy} onClick={onCreate}>
        <span className="acct__logo is-new" aria-hidden="true"><Icon name="plus" size={15} /></span>
        {L('ui.workspaces.createWorkspace')}
      </button>
    </Places>
  )
}

// A server's page in the desktop app: the same list, with the server on screen checked.
export function AccountServerPlaces({ places, name, picture, onWorkspace, onServer }: { places: DesktopPlaces; name: string; picture?: string; onWorkspace: (id: string) => void; onServer: (id: string) => void }): ReactNode {
  const there = places.servers.map((s) => (s.open ? { ...s, name, host: s.host ?? s.name } : s))
  return (
    <Places
      rows={[
        ...places.workspaces.map((w): Row => ({ key: w.id, name: w.name, mark: markOf(w.name), note: thisComputer(window.tucano.places?.os === 'darwin'), here: false, onOpen: () => onWorkspace(w.id) })),
        ...there.map((s): Row => ({ ...serverRow(s, there, s.open ? picture : undefined), here: s.open, onOpen: () => { if (!s.open) onServer(s.id) } }))
      ]}
    />
  )
}
