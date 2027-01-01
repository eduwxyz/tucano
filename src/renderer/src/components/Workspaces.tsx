import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { sortWorkspaces, workspaceLabel, type WorkspaceList } from '../../../shared/workspaces'
import type { DesktopPlaces } from '../../../shared/servers'
import { canInvite, amAdmin, amOwner, getState, initials, navigate, openDialog, setTab, shortcut, teamMode, updateSettings, useStore, windowless, type Person, type State } from '../store'
import { useDark } from '../skin'
import { AccountHead, AccountPlaces, AccountServerPlaces, thisComputer } from './AccountMenu'
import { useDesktopLayout } from './DesktopBar'
import { NoticesButton } from './Notices'
import { Icon, MeAvatar } from './ui'
import { useServers } from './Servers'
import { useSidebarParts } from './Missions'
import { used } from '../usage'
import { openFeedback } from './Feedback'
import { setChannelHidden, topLabel, setHidden, useAvailable, useHidden, useHiddenChannels } from './sidebar-top'
import { followOmarchy, useOmarchy } from '../omarchy'

export function useWorkspaceList(): { list: WorkspaceList | null; error: string } {
  const [list, setList] = useState<WorkspaceList | null>(null)
  const [error, setError] = useState('')
  const api = window.tucano.workspaces
  useEffect(() => {
    if (!api) return
    let active = true
    const off = api.subscribe((next) => { if (active) setList(next) })
    void api.list().then((next) => { if (active) setList(next) }, (e: unknown) => { if (active) setError(String(e)) })
    return () => { active = false; off() }
  }, [api])
  return { list, error }
}

// A workspace's mark in the header or switcher: its own picture when it loads, else the name's first
// letter. The key at the call site remounts the mark when the picture value changes, clearing a failed one.
export function WorkspaceMark({ name, picture, className, decorative = false }: { name: string; picture?: string; className: string; decorative?: boolean }): ReactNode {
  const [failed, setFailed] = useState(false)
  return <span className={className} aria-hidden={decorative || undefined}>{picture && !failed ? <img src={picture} alt="" onError={() => setFailed(true)} /> : name.slice(0, 1)}</span>
}

// On a server's page in the desktop app: this computer's workspaces and the servers, for the menu.
// Elsewhere (the app's own page, a browser) none: null.
function useDesktopPlaces(): DesktopPlaces | null {
  const api = window.tucano?.places
  const [places, setPlaces] = useState<DesktopPlaces | null>(null)
  useEffect(() => {
    if (!api) return
    let alive = true
    const load = (): void => void api.list().then((p) => alive && setPlaces(p), () => {})
    load()
    const off = api.onChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [api])
  return places
}

// What needs the person on the connectors' side: one line for the menu, empty when nothing does.
// A string, so the sidebar redraws only when it changes.
function connectorsHint(s: State): string {
  const auth = s.connectors.filter((c) => c.status === 'needs_auth')
  const broken = s.connectors.filter((c) => c.status === 'error')
  if (auth.length === 1) return L('ui.workspaces.nameNeedsAuthorizing', { name: auth[0]!.name })
  if (auth.length > 1) return L('ui.workspaces.authcountNeedAuthorizing', { authCount: auth.length })
  if (broken.length === 1) return L('ui.workspaces.nameHasAnError', { name: broken[0]!.name })
  if (broken.length > 1) return L('ui.workspaces.brokencountHaveErrors', { brokenCount: broken.length })
  return ''
}

// The workspace's name at the sidebar's foot (at its top in Leve) opens this menu: the workspaces (switch, create,
// manage), pausing the agents, and the missions when they were hidden. The theme and what shows in
// the sidebar live in Configurações › Aparência; Conectores and Configurações sit at the sidebar's
// foot (SidebarFoot), where people look for them.
// `leve`: Leve's sidebar, where the workspace and the person are one card. `face` goes on the
// workspace's mark, `who` under its name, and `me` opens the menu (it is handed what closes it).
// `account`: Completo's, at the sidebar's foot. In a team it wears the person (`me`), the workspace under
// the name, and the menu starts with them; then the workspaces, each with its pencil (AccountMenu.tsx), and,
// for everyone, the way to tell us something.
export function WorkspaceMenu({ leve, account, me }: { leve?: { face: ReactNode; who: ReactNode; me: (close: () => void) => ReactNode }; account?: boolean; me?: Person } = {}): ReactNode {
  const name = useStore((s) => workspaceLabel(s.settings))
  const paused = useStore((s) => !!s.settings.paused)
  const omarchy = useOmarchy()
  const admin = useStore(amAdmin)
  const missionsHidden = useStore((s) => amOwner(s) && !!s.settings.onboarding?.done && !!s.settings.onboarding.checklistHidden)
  const { list, error: loadError } = useWorkspaceList()
  const selectedId = list?.selected
  const workspaces = sortWorkspaces(list?.workspaces)
  const ready = workspaces.filter((w) => w.status === 'ready')
  const allPaused = ready.length > 0 && ready.every((w) => w.paused)
  const servers = useServers()
  // A server's page in the desktop app lists the app's workspaces and servers here, as the app's own
  // menu does, and once it does, the app takes away its bar over the page (src/main/servers.ts).
  const desktop = window.tucano?.places
  const places = useDesktopPlaces()
  const onServer = windowless()
  // The header wears the selected workspace's own picture; a server's is in its settings (whoever looks
  // after it picks it in Settings), and without one it keeps the initial.
  const serverPicture = useStore((s) => s.settings.workspacePicture || undefined)
  const selectedPicture = onServer ? serverPicture : list?.workspaces.find((w) => w.id === selectedId)?.picture
  useEffect(() => {
    if (!desktop || !places) return
    desktop.own(true, name)
    return () => desktop.own(false)
  }, [desktop, !!places, name])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const api = window.tucano.workspaces
  // With more than one place to go to, the foot of the sidebar says which one this is: on this computer or on a server.
  const mac = useStore((s) => s.platform === 'mac')
  const where = places ? L('ui.workspaces.onAServer') : api && workspaces.length + servers.length > 1 ? thisComputer(mac) : ''
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', outside)
    const menu = root.current
    ;(menu?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]') ?? menu?.querySelector<HTMLButtonElement>('[role^="menuitem"]'))?.focus()
    return () => document.removeEventListener('mousedown', outside)
  }, [open])
  const perform = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError('')
    try { await action() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  // Picking something closes the menu first, so the page it opens isn't under it.
  const pick = (action: () => void) => (): void => {
    setOpen(false)
    action()
  }
  return (
    <div className="workspace-picker ws-menu" ref={root}>
      <button ref={button} className="workspace-picker__button" title={name} aria-label={L('ui.workspaces.nameWorkspacesAndSettings', { name })} aria-haspopup="menu" aria-expanded={open} onClick={() => (open || used('account_menu'), setOpen(!open))}>
        {me && !where ? <MeAvatar initials={initials(me.name)} picture={me.picture} size={30} /> : <WorkspaceMark key={selectedPicture ?? ''} className="workspace__logo" name={name} picture={selectedPicture} />}
        {me ? (
          <span className="workspace__text">
            {/* Somewhere to switch to: the place, not the person, who is at the top of the menu. */}
            <span className="workspace__name">{where ? name : me.name}</span>
            <span className="workspace__where"><span className="truncate">{where || name}</span></span>
          </span>
        ) : leve ? (
          <>
            <span className="workspace__face">{leve.face}</span>
            <span className="workspace__text">
              <span className="workspace__name">{name}</span>
              <span className="workspace__where">
                {onServer && <Icon name="globe" size={11} />} {leve.who}
              </span>
            </span>
          </>
        ) : onServer ? (
          <span className="workspace__text">
            <span className="workspace__name">{name}</span>
            <span className="workspace__where"><Icon name="globe" size={11} /> {L('ui.workspaces.onTheServer')}</span>
          </span>
        ) : where ? (
          <span className="workspace__text">
            <span className="workspace__name">{name}</span>
            <span className="workspace__where"><span className="truncate">{where}</span></span>
          </span>
        ) : (
          <span className="workspace__name">{name}</span>
        )}
        <span className="ws-menu__caret">
          <Icon name="caret" size={12} />
        </span>
      </button>
      {open && <div className="workspace-picker__menu ws-menu__list" role="menu" aria-label={name} onKeyDown={(event) => {
        if (event.key === 'Escape') { setOpen(false); button.current?.focus() }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault()
          const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
          const index = items.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          items[next]?.focus()
        }
      }}>
        {leve && leve.me(() => setOpen(false))}
        {leve && <div className="menu__sep" role="separator" />}
        {account && me && <AccountHead me={me} onOpen={pick(() => (setTab('settings', 'pessoas'), navigate({ kind: 'settings' })))} />}
        {account && api && (
          <AccountPlaces
            workspaces={workspaces}
            selected={selectedId}
            servers={servers}
            busy={busy}
            onSwitch={(id) => void perform(() => api.switch(id))}
            onEdit={(id) => pick(() => openDialog({ kind: 'workspaces', edit: id }))()}
            onCreate={pick(() => openDialog({ kind: 'workspaces', create: true }))}
            onServer={(id) => pick(() => window.tucano.servers!.open(id))()}
          />
        )}
        {account && !api && desktop && places && (
          <AccountServerPlaces places={places} name={name} picture={selectedPicture} onWorkspace={(id) => pick(() => desktop.go({ kind: 'workspace', id }))()} onServer={(id) => pick(() => desktop.go({ kind: 'server', id }))()} />
        )}
        {account && (me || api || places) && <div className="menu__sep" role="separator" />}
        {/* The workspaces, where this window can switch them (not in a browser on a server). */}
        {!account && api && <>
          <div className="workspace-picker__head">
            <span className="ws-menu__label">{servers.length ? L('ui.workspaces.onThisComputer') : 'Workspaces'}</span>
            <div className="workspace-picker__actions">
              <button className="icon-btn icon-btn--sm" role="menuitem" disabled={busy} title={L('ui.workspaces.createWorkspace')} aria-label={L('ui.workspaces.createWorkspace')} onClick={pick(() => openDialog({ kind: 'workspaces', create: true }))}><Icon name="plus" size={14} /></button>
            </div>
          </div>
          {workspaces.map((w) => <button key={w.id} className="menu__item" role="menuitemradio" aria-checked={w.id === selectedId} disabled={busy} onClick={() => void perform(() => api.switch(w.id))}>
            <WorkspaceMark key={w.picture ?? ''} className="ws-menu__logo" name={w.name} picture={w.picture} decorative />
            <span className="grow">{w.name}</span>
            {w.status === 'failed' ? <span className="muted small">{L('ui.workspaces.retry')}</span> : <>
              {!!w.approvals && <span className="badge" title={L('ui.workspaces.approvals')}>{w.approvals}</span>}
              {!!w.unread && <span className="badge badge--soft" title={L('ui.workspaces.unread')}>{w.unread}</span>}
            </>}
            <span className="workspace-picker__check" aria-hidden="true">{w.id === selectedId && <Icon name="check" size={14} />}</span>
          </button>)}
          {servers.length > 0 && <>
            <div className="workspace-picker__head workspace-picker__head--servers"><span className="ws-menu__label">{L('ui.workspaces.servers')}</span></div>
            {servers.map((s) => <button key={s.id} className="menu__item" role="menuitemradio" aria-checked={s.open} disabled={busy} onClick={pick(() => window.tucano.servers!.open(s.id))}>
              <span className="ws-menu__logo is-server" aria-hidden="true"><Icon name="globe" size={12} /></span>
              <span className="grow">{s.label ?? s.name}</span>
            </button>)}
          </>}
          <button className="menu__item ws-menu__quiet" role="menuitem" disabled={busy} onClick={pick(() => openDialog({ kind: 'workspaces' }))}>
            {L('ui.workspaces.manageWorkspaces')}
          </button>
          <div className="menu__sep" role="separator" />
        </>}
        {/* A server's page in the desktop app: the way back, the app's workspaces and the other servers. */}
        {!account && !api && desktop && places && <>
          <div className="workspace-picker__head"><span className="ws-menu__label">{L('ui.workspaces.onThisComputer')}</span></div>
          {places.workspaces.map((w) => <button key={w.id} className="menu__item" role="menuitem" onClick={pick(() => desktop.go({ kind: 'workspace', id: w.id }))}>
            <span className="ws-menu__logo" aria-hidden="true">{w.name.slice(0, 1)}</span>
            <span className="grow">{w.name}</span>
          </button>)}
          <div className="workspace-picker__head workspace-picker__head--servers"><span className="ws-menu__label">{L('ui.workspaces.servers')}</span></div>
          {places.servers.map((s) => <button key={s.id} className="menu__item" role="menuitemradio" aria-checked={s.open} onClick={pick(() => { if (!s.open) desktop.go({ kind: 'server', id: s.id }) })}>
            <span className="ws-menu__logo is-server" aria-hidden="true"><Icon name="globe" size={12} /></span>
            {s.open ? <span className="grow">{name} <span className="muted small">{s.name}</span></span> : <span className="grow">{s.name}</span>}
            <span className="workspace-picker__check" aria-hidden="true">{s.open && <Icon name="check" size={14} />}</span>
          </button>)}
          <div className="menu__sep" role="separator" />
        </>}
        {admin && (
          <button
            className="menu__item"
            role="menuitem"
            title={paused ? L('ui.workspaces.resumeAgentsInThisWorkspace') : L('ui.workspaces.pauseThisWorkspaceNoAgent')}
            onClick={pick(() => updateSettings({ paused: !paused }))}
          >
            <Icon name={paused ? 'play' : 'pause'} size={15} />
            <span className="grow">{paused ? L('ui.workspaces.resumeTheTeam') : L('ui.workspaces.pauseTheTeam')}</span>
          </button>
        )}
        {account && api && workspaces.length > 1 && (
          <button className="menu__item" data-use="workspace_pause_all" role="menuitem" disabled={busy} onClick={() => void perform(() => api.setPaused(!allPaused)).then(() => setOpen(false))}>
            <Icon name={allPaused ? 'play' : 'pause'} size={15} />
            <span className="grow">{allPaused ? L('ui.workspaces.resumeEveryWorkspace') : L('ui.workspaces.pauseEveryWorkspace')}</span>
          </button>
        )}
        {omarchy && (
          <button className="menu__item ws-menu__part" role="menuitemcheckbox" aria-checked={omarchy.on} onClick={() => followOmarchy(!omarchy.on)}>
            <span className={`ws-menu__box ${omarchy.on ? 'is-on' : ''}`} aria-hidden="true">{omarchy.on && <Icon name="check" size={11} />}</span>
            <span className="grow ws-menu__part-text">
              <span>{L('ui.workspaces.omarchyColors')}</span>
              <span className="ws-menu__sub">{L('ui.workspaces.followsTheDesktopTheme')}</span>
            </span>
          </button>
        )}
        {missionsHidden && (
          <button className="menu__item" role="menuitem" onClick={pick(() => updateSettings({ onboarding: { ...getState().settings.onboarding, done: true, checklistHidden: false } }))}>
            <Icon name="spark" size={15} />
            <span className="grow">{L('ui.workspaces.showTheMissions')}</span>
          </button>
        )}
        {account && (
          <button className="menu__item" role="menuitem" onClick={pick(() => void openFeedback())}>
            <Icon name="ask" size={15} />
            <span className="grow">{L('ui.workspaces.sendFeedback')}</span>
          </button>
        )}
        {(error || loadError) && <p className="field__error" role="alert">{error || loadError}</p>}
      </div>}
    </div>
  )
}

// Configurações › Aparência: what the sidebar shows, each with whether it's in it. Unticking takes it
// out, ticking brings it back (sidebar-top.ts); the channels taken out are listed here to come back.
export function SidebarParts(): ReactNode {
  const available = useAvailable()
  const hidden = useHidden()
  const team = useStore(teamMode)
  const hiddenChannels = useHiddenChannels()
  const channels = useStore((s) => s.conversations).filter((c) => c.kind === 'channel' && !c.pair && !c.archived && hiddenChannels.includes(c.id))
  const box = (on: boolean): ReactNode => <span className={`sidebar-parts__box ${on ? 'is-on' : ''}`} aria-hidden="true">{on && <Icon name="check" size={11} />}</span>
  return (
    <div className="sidebar-parts">
      {available.map((item) => {
        const on = !hidden.includes(item)
        return (
          <button key={item} type="button" className="sidebar-parts__item" role="checkbox" aria-checked={on} onClick={() => setHidden(item, on, true)}>
            {box(on)}
            <span className="sidebar-parts__text">
              <span>{topLabel(item, team)}</span>
              {item === 'approvals' && <span className="sidebar-parts__sub">{L('ui.workspaces.comesBackWhenSomethingWaits')}</span>}
            </span>
          </button>
        )
      })}
      {channels.length > 0 && <span className="sidebar-parts__head">{L('ui.workspaces.channelsOutOfTheSidebar')}</span>}
      {channels.map((c) => (
        <button key={c.id} type="button" className="sidebar-parts__item" role="checkbox" aria-checked={false} onClick={() => setChannelHidden(c.id, false, true)}>
          {box(false)}
          <span className="sidebar-parts__text">
            <span>#{c.name}</span>
            <span className="sidebar-parts__sub">{L('ui.workspaces.comesBackWhenSomethingIn')}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

// The sidebar's foot: a way to bring people in, for whoever may; Conectores by name (it's what a new person needs to find) with what needs them
// there, and the Cofre under it (what the agents may reach outside, both).
export function SidebarFoot(): ReactNode {
  const hint = useStore(connectorsHint)
  const onConnectors = useStore((s) => s.view?.kind === 'connectors')
  const onVault = useStore((s) => s.view?.kind === 'vault')
  const parts = useSidebarParts()
  const fresh = parts.fresh('connectors')
  const inviting = useStore(canInvite)
  return (
    <div className="sidebar__foot-rows">
      {inviting && (
        <button className="sidebar__tool sidebar__tool--invite" onClick={() => openDialog({ kind: 'invite' })}>
          <Icon name="userPlus" size={15} />
          <span className="grow">{L('ui.workspaces.invitePeople')}</span>
        </button>
      )}
      <button className={`sidebar__tool sidebar__tool--connectors ${onConnectors ? 'is-active' : ''}`} title={hint || undefined} onClick={() => (fresh && parts.seen('connectors'), navigate({ kind: 'connectors' }))}>
        <Icon name="plug" size={15} />
        <span className="grow">{L('ui.workspaces.connectors')}</span>
        {hint ? <span className="ws-dot" aria-label={hint} /> : fresh ? <span className="nav-item__new">{L('ui.workspaces.new')}</span> : null}
      </button>
      <button className={`sidebar__tool ${onVault ? 'is-active' : ''}`} onClick={() => navigate({ kind: 'vault' })}>
        <Icon name="key" size={15} />
        <span className="grow">{L('ui.workspaces.vault')}</span>
      </button>
    </div>
  )
}

// The last line of the sidebar: whose this is (its menu opens upward), what happened, light or dark, and
// the gear everyone looks for in this corner.
export function SidebarAccount({ me }: { me?: Person }): ReactNode {
  const desktop = useDesktopLayout()
  const platform = useStore((s) => s.platform)
  const onSettings = useStore((s) => s.view?.kind === 'settings')
  const omarchy = useOmarchy()
  const dark = useDark()
  const side = dark ? L('ui.workspaces.switchToLight') : L('ui.workspaces.switchToDark')
  return (
    <div className="bar-account">
      <WorkspaceMenu account me={me} />
      {desktop && <NoticesButton />}
      {/* Following an Omarchy desktop's theme, the side is the desktop's. */}
      {!omarchy?.on && (
        <button className="icon-btn" data-use="theme_side" title={side} aria-label={side} onClick={() => updateSettings({ theme: dark ? 'light' : 'dark' })}>
          <Icon name={dark ? 'sun' : 'moon'} size={16} />
        </button>
      )}
      <button data-use="settings_gear" className={`icon-btn sidebar__gear ${onSettings ? 'is-active' : ''}`} title={L('ui.workspaces.settingsShortcut', { shortcut: shortcut(platform, ',') })} aria-label={L('ui.workspaces.settings')} onClick={() => navigate({ kind: 'settings' })}>
        <Icon name="gear" size={16} />
      </button>
    </div>
  )
}
