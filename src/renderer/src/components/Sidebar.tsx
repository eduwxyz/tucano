import { L } from '../../../shared/lang'
import { usedShare } from '../../../shared/limits'
import { headsOf, sectorName, sectorOf } from '../../../shared/org'
import { isWaiting, mineIn, notWentUp, waitingIn, waitingTitle, type Waiting } from './waiting'
import { memo, useCallback, useId, useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import {
  agentById,
  archiveAgent,
  isWorking,
  messagesIn,
  makeAgent,
  openTuca,
  isTeam,
  deleteConversation,
  openPair,
  personName,
  restoreChannel,
  markRead,
  navigate,
  openDialog,
  setTab,
  openDm,
  pendingApprovals,
  pinMiniApp,
  shortcut,
  updateSettings,
  useStore,
  amAdmin,
  amOwner,
  canEditChannel,
  inboxCount,
  docsWaitingCount,
  initials,
  personById,
  roleLabel,
  teamMode,
  youPerson,
  windowless,
  canInvite,
  inviteFor,
  pendingInvites,
  useInvites,
  type Agent,
  type Conversation,
  type Invite,
  type Message,
  type Person,
  type State,
  type View
} from '../store'
import type { SidebarPart } from '../../../shared/onboarding'
import { addGroup, arrange, moveChannel, nudgeChannel, removeGroup, renameGroup, type ChannelLayout } from '../../../shared/channel-layout'
import { moveBefore, nudge, ordered } from '../../../shared/list-order'
import { useHoldReorder, type HoldReorder } from '../reorder'
import { call } from '../rpc'
import { SurveyLine } from './Feedback'
import { ContextMenu, confirmDialog, type MenuItem, type MenuState } from './Dialogs'
import { FoldToggle, useFold } from './Fold'
import { MissionsCard, useSidebarParts } from './Missions'
import { UpdateNote } from './Update'
import { SidebarFoot, WorkspaceMark, WorkspaceMenu } from './Workspaces'
import { workspaceLabel } from '../../../shared/workspaces'
import { isSpectator } from '../spectator-mode'
import { useDesktopLayout } from './DesktopBar'
import { ActivityButton } from './Activity'
import { chatDrop } from './Conversation'
import { Glyph, hubOf, hubTab, hubTitle, openHub, useHubTabs, type HubId } from './Hubs'
import { AgentAvatar, Icon, MeAvatar, TucaMark, useJustEnded, type IconName } from './ui'
import { setChannelHidden, setHidden, topLabel, useAvailable, useHidden, useHiddenChannels, useWaitingIn, type TopItem } from './sidebar-top'
import { TourOffer } from './Coach'
import { markStoreSeen, storeSeen } from './store/seen'
import { MiniAppMark } from './MiniApp'
import { canRevoke } from './People'
import { cancelInvite, inviteDates, inviteSummary, renewAndShow } from './InviteFlow'

// The wiki stays lit on any of its pages, and the Loja on any of its own.
const same = (a: View | null, b: View): boolean => (b.kind === 'wiki' || b.kind === 'store' ? a?.kind === b.kind : JSON.stringify(a) === JSON.stringify(b))

// `fresh`: a mission just brought it (a new install's short sidebar): tagged until it's opened.
function NavItem({ view, icon, label, badge, fresh }: { view: View; icon: IconName; label: string; badge?: number; fresh?: () => void }): ReactNode {
  const active = useStore((s) => same(s.view, view))
  return (
    <button className={`nav-item ${active ? 'is-active' : ''} ${fresh ? 'is-fresh' : ''}`} onClick={() => (fresh?.(), navigate(view))}>
      <Icon name={icon} />
      <span className="nav-item__label">{label}</span>
      {badge ? (
        <span key={badge} className="badge">
          {badge}
        </span>
      ) : fresh ? (
        <span className="nav-item__new">{L('ui.sidebar.new')}</span>
      ) : null}
    </button>
  )
}

// The Tuca is a screen, not one of the agents, but he sits first in their list: the one who passes
// a request to whoever does it. Its role shows on hover, like theirs.
function TucaItem(): ReactNode {
  return (
    <button className="nav-item" data-coach="tuca" onClick={openTuca} title={L('ui.sidebar.askTucaHePassesItToWhoever')}>
      <TucaMark size={18} />
      <span className="nav-item__label">Tuca</span>
      <span className="nav-item__meta nav-item__role">{L('ui.sidebar.routesYourRequests')}</span>
    </button>
  )
}

// The org chart, as the agents list's last row: quiet, like a way to see them rather than one of them.
function OrgItem(): ReactNode {
  const active = useStore((s) => s.view?.kind === 'org')
  return (
    <button className={`nav-item nav-item--quiet agents-org ${active ? 'is-active' : ''}`} title={L('ui.sidebar.orgChartWhoAnswersToWhom')} onClick={() => navigate({ kind: 'org' })}>
      <Glyph name="org" size={16} />
      <span className="nav-item__label">{L('ui.sidebar.orgChart')}</span>
    </button>
  )
}

function Section({ id, label, unread = 0, waiting, action, children }: { id: string; label: string; unread?: number; waiting?: boolean; action?: ReactNode; children: ReactNode }): ReactNode {
  const { open, toggle } = useFold(`section:${id}`)
  return (
    <div className={`section ${open ? '' : 'is-folded'}`}>
      <div className="section__head">
        <FoldToggle open={open} onToggle={toggle}>
          {label}
        </FoldToggle>
        {/* A closed section still says when something in it is waiting. */}
        {!open && waiting && <WaitingMark title={L('ui.sidebar.agentIsWaitingForYouInHere')} />}
        {!open && unread > 0 && (
          <span key={unread} className="badge badge--soft">
            {unread}
          </span>
        )}
        {action}
      </div>
      {children}
    </div>
  )
}

// A group folds like the sections, in the same list (Fold.tsx), and keeps showing the channel you're in.
function GroupFold({ id, label, unread, waiting, head, naming, children }: { id: string; label: string; unread: number; waiting?: boolean; head: HTMLAttributes<HTMLDivElement>; naming?: ReactNode; children: ReactNode }): ReactNode {
  const { open, toggle } = useFold(`group:${id}`)
  return (
    <div className={`channel-group ${open ? '' : 'is-folded'}`}>
      {naming || (
        <div className="channel-group__head" {...head}>
          <FoldToggle open={open} onToggle={toggle}>
            {label}
          </FoldToggle>
          {!open && waiting && <WaitingMark title={L('ui.sidebar.agentIsWaitingForYouInHere')} />}
          {!open && unread > 0 && <span className="badge badge--soft">{unread}</span>}
        </div>
      )}
      {children}
    </div>
  )
}

const unreadIn = (conversations: { unread?: number }[]): number => conversations.reduce((sum, c) => sum + (c.unread ?? 0), 0)

// An agent waits on me there (a question, an approval): it shows instead of the working dot, since it's my turn.
// A solid speech bubble with the "?" cut out of it, so it reads on any row (hovered, active).
function WaitingMark({ title }: { title: string }): ReactNode {
  const mask = `waiting-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <span className="waiting-mark" title={title} aria-label={title}>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
        <mask id={mask}>
          <rect width="24" height="24" fill="white" />
          <path d="M9.6 9.2a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.7" fill="none" stroke="black" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="12" cy="16.3" r="1.2" fill="black" />
        </mask>
        <path mask={`url(#${mask})`} fill="currentColor" d="M12 2.5c5.5 0 9.5 3.9 9.5 8.8s-4 8.8-9.5 8.8c-1.2 0-2.4-.2-3.5-.5L3.5 21.5l1.4-4.3C3.4 15.7 2.5 13.6 2.5 11.3 2.5 6.4 6.5 2.5 12 2.5Z" />
      </svg>
    </span>
  )
}

// Who waits on me in a conversation, as the hint says it: a string, so the sidebar redraws only when it changes.
// With a team, only what waits on me (my inbox), not a question to someone else or an approval for them.
// Alone, everything but a question on handed work that went up to whoever asked for it: that one answers
// it, or brings it to me in its own conversation, which is where it waits on me (once, not twice).
const mineOf = (s: State): { key: unknown; test: (m: Message) => boolean } => (teamMode(s) ? { key: s.inbox, test: mineIn(s.inbox) } : { key: s.delegations, test: notWentUp(s.delegations) })
const waitsIn = (s: State, conversationId: string): Waiting => waitingIn(messagesIn(s, conversationId), conversationId, mineOf(s))
const anyWaiting = (s: State, ids: string[]): boolean => ids.some((id) => isWaiting(waitsIn(s, id)))
const useWaitingTitle = (conversationId: string | undefined): string =>
  useStore((s) => (conversationId ? waitingTitle(waitsIn(s, conversationId), (agentId) => agentById(s, agentId)?.name ?? L('ui.sidebar.agent')) : ''))

// How many things wait on me in a conversation (questions and approvals), read once per change of its messages.
const counted = new WeakMap<Message[], { mine: unknown; n: number }>()
function waitingCount(s: State, conversationId: string): number {
  const list = messagesIn(s, conversationId)
  const { key, test } = mineOf(s)
  const had = counted.get(list)
  if (had && had.mine === key) return had.n
  const n = list.filter((m) => m.author.kind === 'agent' && (m.run?.status === 'waiting_input' || m.run?.status === 'waiting_approval') && test(m)).length
  counted.set(list, { mine: key, n })
  return n
}
const waitingTotal = (s: State, ids: string[]): number => ids.reduce((n, id) => n + (id ? waitingCount(s, id) : 0), 0)

// The Loja's row: tagged new until this person opens the store once (store/seen.ts).
function StoreNavItem({ label }: { label: string }): ReactNode {
  const at = useStore((s) => s.view?.kind === 'store')
  return <NavItem view={{ kind: 'store' }} icon="store" label={label} fresh={at || storeSeen() ? undefined : markStoreSeen} />
}

// A hub's row: Conhecimento or Operação. It shows while one of its tabs does, lit on any of them,
// with what waits inside it, and opens where the person left it.
function HubNavItem({ hub, icon }: { hub: HubId; icon: 'knowledge' | 'operations' }): ReactNode {
  const tabs = useHubTabs(hub)
  const active = useStore((s) => hubOf(hubTab(s.view)) === hub)
  if (!tabs.length) return null
  const badge = tabs.reduce((n, t) => n + t.badge, 0)
  const fresh = tabs.some((t) => t.fresh) && !active
  return (
    <button className={`nav-item ${active ? 'is-active' : ''} ${fresh ? 'is-fresh' : ''}`} data-hub={hub} onClick={() => openHub(hub, tabs)}>
      <Glyph name={icon} />
      <span className="nav-item__label">{hubTitle(hub)}</span>
      {badge ? (
        <span key={badge} className="badge">
          {badge}
        </span>
      ) : fresh ? (
        <span className="nav-item__new">{L('ui.sidebar.new')}</span>
      ) : null}
    </button>
  )
}

// One item at the top of the sidebar, with what it can do besides opening: a right click or its "•••"
// opens a menu that takes it out of the sidebar (sidebar-top.ts). `back`: Aprovações, taken out, back
// while something waits on the person, with a line that says so. `sort`: held, it moves among the others.
function TopRow({ item, back, onMenu, sort, className = '', children }: { item: TopItem; back?: boolean; onMenu: (at: { x: number; y: number }, items: MenuItem[]) => void; sort?: HoldReorder; className?: string; children: ReactNode }): ReactNode {
  const row = useRef<HTMLDivElement>(null)
  const team = useStore(teamMode)
  const items = (): MenuItem[] => [
    { label: L('ui.sidebar.open'), icon: 'expand', onClick: () => row.current?.querySelector<HTMLButtonElement>('.nav-item')?.click() },
    { label: L('ui.sidebar.takeOutOfTheSidebar'), icon: 'hide', onClick: () => setHidden(item, true) }
  ]
  return (
    <div
      ref={row}
      className={`top-row ${className} ${back ? 'is-back' : ''}${sort ? sortClass(sort, item) : ''}`}
      {...sort?.rowProps(item)}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu({ x: e.clientX, y: e.clientY }, items())
      }}
    >
      {children}
      {!back && (
        <button
          type="button"
          className="icon-btn icon-btn--sm top-row__more"
          title={L('ui.sidebar.moreOptionsToplabel', { topLabel: topLabel(item, team) })}
          aria-label={L('ui.sidebar.moreOptionsToplabel', { topLabel: topLabel(item, team) })}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            onMenu({ x: r.left, y: r.bottom + 4 }, items())
          }}
        >
          <Icon name="more" size={14} />
        </button>
      )}
      {back && <p className="top-row__back">{L('ui.sidebar.youRemovedThisFromTheSidebar')}</p>}
    </div>
  )
}

// Under the top items, what the person took out of them: one quiet line ("2 escondidos") that opens
// to those items, dimmed, each going back to its place on a click. Where they were, not in a menu.
function Tucked({ items }: { items: TopItem[] }): ReactNode {
  const [open, setOpen] = useState(false)
  const team = useStore(teamMode)
  const glyph = (i: TopItem): ReactNode =>
    i === 'tuca' ? <TucaMark size={18} /> : i === 'approvals' ? <Icon name="shield" /> : i === 'board' ? <Icon name="board" /> : i === 'store' ? <Icon name="store" /> : <Glyph name={i} />
  return (
    <div className={`tucked ${open ? 'is-open' : ''}`}>
      <button type="button" className="tucked__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" size={11} />
        {items.length === 1 ? L('ui.sidebar.n1Hidden') : L('ui.sidebar.itemscountHidden', { itemsCount: items.length })}
      </button>
      {open &&
        items.map((i) => (
          <button key={i} type="button" className="nav-item tucked__item" title={L('ui.sidebar.putItBackInTheSidebar')} onClick={() => setHidden(i, false)}>
            {glyph(i)}
            <span className="nav-item__label">{topLabel(i, team)}</span>
            <span className="tucked__back">{L('ui.sidebar.putBack')}</span>
          </button>
        ))}
    </div>
  )
}

// A row being carried dims; the row it would land before shows an orange line above it.
const sortClass = (sort: HoldReorder, id: string): string => `${sort.picked === id ? ' is-picked' : ''}${sort.over === id && sort.picked !== id ? ' is-over' : ''}`
// A place that only takes a drop (a list's end): no room at rest, awake while a row of its list is carried.
function DropZone({ sort, id, group, className }: { sort: HoldReorder; id: string; group?: string; className: string }): ReactNode {
  const live = sort.carrying(group)
  return <div className={`${className} drop-zone${live ? ' is-live' : ''}${live && sort.over === id ? ' is-over' : ''}`} {...sort.zoneProps(id, group)} />
}

// The agents grouped by sector (src/shared/org.ts), each head first; those in no sector last. No sectors: no groups.
// Within a sector, and the sectors themselves, in the person's order (agentOrder, sectorOrder).
interface AgentGroup {
  id: string
  name: string
  agents: Agent[]
}
function groupAgents(agents: Agent[], agentOrder?: string[], sectorOrder?: string[]): AgentGroup[] | null {
  const heads = headsOf(agents)
  if (!heads.length) return null
  const team = agents.filter(isTeam)
  const of = new Map(team.map((a) => [a.id, sectorOf(agents, a.id)?.id]))
  const groups: AgentGroup[] = heads.map((h) => ({ id: h.id, name: sectorName(h, L('ui.sidebar.sectorOf')), agents: ordered([h, ...team.filter((a) => a.id !== h.id && of.get(a.id) === h.id)], agentOrder) }))
  const loose = ordered(team.filter((a) => !of.get(a.id)), agentOrder)
  if (loose.length) groups.push({ id: 'none', name: L('ui.sidebar.noSector'), agents: loose })
  return ordered(groups, sectorOrder)
}

export function Sidebar(): ReactNode {
  return isSpectator() ? <WatchSidebar /> : <FullSidebar />
}

// Someone only watching (spectator-mode.ts): the workspace's name, the routines and the usage, the
// channels in their order and the agents' DMs, each a row to open. Nothing here makes, edits, moves
// or hides anything, so none of the full sidebar's menus, buttons or drag and drop.
function WatchSidebar(): ReactNode {
  const name = useStore((s) => workspaceLabel(s.settings))
  const picture = useStore((s) => s.settings.workspacePicture || undefined)
  const conversations = useStore((s) => s.conversations)
  const agents = useStore((s) => s.agents)
  const layout = useStore((s) => s.settings.channelLayout)
  const channels = conversations.filter((c) => c.kind === 'channel' && !c.pair && !c.archived)
  const arranged = arrange(channels, layout)
  const ordered = [...arranged.loose, ...arranged.groups.flatMap((g) => g.channels)]
  const dms = conversations.filter((c) => c.kind === 'dm' && agents.some((a) => a.id === c.name && isTeam(a) && !a.deleted))
  return (
    <aside className="sidebar sidebar--watching">
      <div className="sidebar__drag" />
      <div className="workspace">
        <div className="workspace-picker">
          <span className="workspace-picker__button">
            <WorkspaceMark className="workspace__logo" name={name} picture={picture} />
            <span className="workspace__text">
              <span className="workspace__name">{name}</span>
              <span className="workspace__where">
                <span className="pulse" aria-hidden /> {L('ui.spectator.watchingLive')}
              </span>
            </span>
          </span>
        </div>
      </div>
      <nav className="sidebar__scroll">
        <NavItem view={{ kind: 'routines' }} icon="clock" label={L('ui.hubs.routines')} />
        <NavItem view={{ kind: 'usage' }} icon="chart" label={L('ui.hubs.usageAndLimits')} />
        <Section id="channels" label={L('ui.sidebar.channels')} unread={unreadIn(channels)}>
          {ordered.map((c) => (
            <div key={c.id} className="channel-row">
              <ChannelItem id={c.id} name={c.name} unread={c.unread} closed={!!c.people} />
            </div>
          ))}
        </Section>
        {dms.length > 0 && (
          <Section id="agents" label={L('ui.sidebar.agents')} unread={unreadIn(dms)}>
            {dms.map((c) => (
              <div key={c.id} className="agent-row">
                <WatchAgentRow agentId={c.name} dm={c.id} unread={c.unread} />
              </div>
            ))}
          </Section>
        )}
      </nav>
    </aside>
  )
}

// An agent's DM, as its row in the full sidebar draws it, without the gear to its page.
function WatchAgentRow({ agentId, dm, unread }: { agentId: string; dm: string; unread?: number }): ReactNode {
  const agent = useStore((s) => agentById(s, agentId))
  const active = useStore((s) => s.view?.kind === 'conversation' && s.view.id === dm)
  const working = useStore((s) => isWorking(s, dm))
  if (!agent) return null
  return (
    <button className={`nav-item ${active ? 'is-active' : ''} ${unread ? 'is-unread' : ''}`} onClick={() => navigate({ kind: 'conversation', id: dm })}>
      <AgentAvatar agent={agent} size={18} busy={working} />
      <span className="nav-item__label">{agent.name}</span>
      <RoleMeta role={agent.role} />
      <WorkingDots working={working} />
      {unread ? (
        <span key={unread} className="badge badge--soft">
          {unread}
        </span>
      ) : null}
    </button>
  )
}

function FullSidebar(): ReactNode {
  const desktop = useDesktopLayout()
  // Only what it draws: the whole state changes with every step an agent takes.
  const conversations = useStore((s) => s.conversations)
  const agents = useStore((s) => s.agents)
  const settings = useStore((s) => s.settings)
  const platform = useStore((s) => s.platform)
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  // With a team: who I am, what waits on me, and only what my role may change.
  const team = teamMode({ people })
  const admin = amAdmin({ people, you })
  const owner = amOwner({ people, you })
  const me = youPerson({ people, you })
  // A new install's sidebar starts short and grows with the missions (Missions.tsx).
  const parts = useSidebarParts()
  const fresh = (p: SidebarPart): (() => void) | undefined => (parts.fresh(p) ? () => parts.seen(p) : undefined)
  const pending = useStore((s) => (teamMode(s) ? inboxCount(s) : pendingApprovals(s).length + docsWaitingCount(s)))
  const agentOf = (id: string): Agent | undefined => agents.find((a) => a.id === id)
  // A conversation between two people isn't a channel to list, and one set aside is out of the way.
  const channels = conversations.filter((c) => c.kind === 'channel' && !c.pair && !c.archived)
  const pairs = conversations.filter((c) => c.pair)
  // Everyone else here, each with our conversation when there is one; who just came in with my invite.
  const otherIn = (c: Conversation): string => c.people?.find((p) => p.id !== you)?.id ?? ''
  const pairWith = (personId: string): Conversation | undefined => pairs.find((c) => otherIn(c) === personId)
  const others = people.filter((p) => p.id !== you)
  const joined = useStore((s) => (s.inbox.joined ?? []).map((j) => j.personId).join(' ')).split(' ')
  // Whoever may invite here (an admin, on a server): the invites waiting, and a row to make one.
  const inviting = useStore(canInvite)
  const waitingInvites = pendingInvites(useInvites(inviting))
  const setAside = conversations.filter((c) => c.kind === 'channel' && !c.pair && c.archived)
  const dms = conversations.filter((c) => c.kind === 'dm' && agentOf(c.name)?.kind !== 'tuca')
  // Each agent's DM with me: what its row opens, and where its unread, working and waiting come from.
  const dmOf = new Map<string, Conversation>()
  for (const c of dms) if (!dmOf.has(c.name) || c.owner === you) dmOf.set(c.name, c)
  const teamAgents = agents.filter(isTeam)
  const teamShown = ordered(teamAgents, settings.agentOrder)
  // An archived agent leaves the list for a group at its end, folded until opened: its row opens the DM
  // with it, or its page when there's none.
  // A deleted one stays only while there's a DM with it to read (like Slack), its name struck out.
  const archived = agents.filter((a) => a.archived && a.kind !== 'tuca' && (!a.deleted || dmOf.has(a.id)))
  const groups = useMemo(() => groupAgents(agents, settings.agentOrder, settings.sectorOrder), [agents, settings.agentOrder, settings.sectorOrder])
  const [menu, setMenu] = useState<MenuState>(null)
  const pinnedApps = useStore((s) => s.miniApps.filter((a) => a.pinned))
  const anyApps = useStore((s) => s.miniApps.length > 0)
  const view = useStore((s) => s.view)
  const closeMenu = useCallback(() => setMenu(null), [])
  const menuAt = useCallback((at: { x: number; y: number }, items: MenuItem[]) => setMenu({ ...at, items }), [])
  // The top of the sidebar: what this one has, less what the person took out (Aprovações back while something waits).
  const hidden = useHidden()
  const available = useAvailable()
  const waitingIn = useWaitingIn()
  const shows = (i: TopItem): boolean => available.includes(i) && !hidden.includes(i)
  // Taken out, but something waits on the person in it: back, marked, until nothing does.
  const back = (i: TopItem): boolean => available.includes(i) && hidden.includes(i) && (waitingIn[i] ?? 0) > 0
  const tucked = available.filter((i) => hidden.includes(i) && !back(i))
  // The items in the person's order (navOrder), the Tuca apart: he heads the agents. Only those that
  // show are drawn; one taken out keeps its place for when it comes back.
  const navItems = ordered(available.filter((i) => i !== 'tuca').map((id) => ({ id })), settings.navOrder)
  const navShown = navItems.map((i) => i.id).filter((i) => shows(i) || back(i))
  const open = (e: React.MouseEvent, items: MenuItem[]): void => {
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, items })
  }
  // The order and groups are the person's: the core only keeps them.
  const layout = settings.channelLayout
  const arranged = arrange(channels, layout)
  // A channel taken out of the sidebar (sidebar-top.ts) is back while something waits on the person in
  // it, or while it's the one open: values, so only a change redraws.
  const hiddenChannels = useHiddenChannels()
  const channelsBack = useStore((s) => hiddenChannels.filter((id) => (s.view?.kind === 'conversation' && s.view.id === id) || anyWaiting(s, [id])).join(' ')).split(' ')
  const channelShows = (id: string): boolean => !hiddenChannels.includes(id) || channelsBack.includes(id)
  // Folded, a section or group still says an agent waits on me in it: values, so only a change redraws.
  const channelsWaiting = useStore((s) => anyWaiting(s, channels.map((c) => c.id)))
  const waitingGroups = useStore((s) => arranged.groups.filter((g) => anyWaiting(s, g.channels.map((c) => c.id))).map((g) => g.id).join(' ')).split(' ')
  const dmsWaiting = useStore((s) => anyWaiting(s, dms.map((c) => c.id)))
  const whole: ChannelLayout = { loose: arranged.loose.map((c) => c.id), groups: arranged.groups.map((g) => ({ ...g, channels: g.channels.map((c) => c.id) })) }
  const saveLayout = (next: ChannelLayout): void => updateSettings({ channelLayout: next })
  const [naming, setNaming] = useState<string | null>(null)
  const newGroup = (channelId: string): void => {
    const id = crypto.randomUUID()
    saveLayout(moveChannel(channels, addGroup(layout, { id, name: L('ui.sidebar.newGroup') }), channelId, { group: id }))
    setNaming(id)
  }
  // Hold a row to pick it up, let go over the one it should come before (reorder.ts); Alt+↑/↓ steps it.
  // A channel dropped on a group's name goes last in that group; on a list's end, last in that list.
  const groupOf = (channelId: string): string | undefined => arranged.groups.find((g) => g.channels.some((c) => c.id === channelId))?.id
  const dropChannel = (id: string, before: string): void => {
    if (before.startsWith('grp:')) return saveLayout(moveChannel(channels, layout, id, { group: before.slice(4) }))
    if (before.startsWith('end:')) return saveLayout(moveChannel(channels, layout, id, { group: before === 'end:loose' ? undefined : before.slice(4) }))
    saveLayout(moveChannel(channels, layout, id, { group: groupOf(before), before }))
  }
  const channelSort = useHoldReorder({ group: 'channels', onDrop: dropChannel, onNudge: (id, by) => saveLayout(nudgeChannel(channels, layout, id, by)) })
  const navSort = useHoldReorder({
    group: 'nav',
    onDrop: (id, before) => updateSettings({ navOrder: moveBefore(navItems, settings.navOrder, id, before === 'end:nav' ? undefined : before) }),
    onNudge: (id, by) => updateSettings({ navOrder: nudge(navItems, settings.navOrder, id, by, (i) => (navShown as string[]).includes(i)) })
  })
  // The agents keep one order, as the list shows them, and a drop or a step stays in the row's sector.
  const agentList = groups ? groups.flatMap((g) => g.agents).filter((a, i, all) => all.findIndex((b) => b.id === a.id) === i) : teamShown
  const sectorOfRow = (agentId: string): string | undefined => groups?.find((g) => g.agents.some((a) => a.id === agentId))?.id
  // Dropped at a sector's end: just after its last agent, before whatever follows that one.
  const afterSector = (sector: string): string | undefined => {
    const last = groups?.find((g) => g.id === sector)?.agents.at(-1)?.id
    return last ? agentList[agentList.findIndex((a) => a.id === last) + 1]?.id : undefined
  }
  const agentSort = useHoldReorder({
    group: 'agents',
    onDrop: (id, before) => updateSettings({ agentOrder: moveBefore(agentList, null, id, before === 'end:agents' ? undefined : before.startsWith('end:') ? afterSector(before.slice(4)) : before) }),
    onNudge: (id, by) => updateSettings({ agentOrder: nudge(agentList, null, id, by, (a) => sectorOfRow(a) === sectorOfRow(id)) })
  })
  const sectorSort = useHoldReorder({
    group: 'sectors',
    onDrop: (id, before) => updateSettings({ sectorOrder: moveBefore(groups ?? [], settings.sectorOrder, id, before === 'end:sectors' ? undefined : before) }),
    onNudge: (id, by) => updateSettings({ sectorOrder: nudge(groups ?? [], settings.sectorOrder, id, by) })
  })
  // Its "•••", on hover like the top items': open it, or take it out of the sidebar (or put it back).
  const channelShort = (c: (typeof channels)[number]): MenuItem[] => [
    { label: L('ui.sidebar.open'), icon: 'expand', onClick: () => navigate({ kind: 'conversation', id: c.id }) },
    channelHide(c)
  ]
  const channelHide = (c: (typeof channels)[number]): MenuItem =>
    hiddenChannels.includes(c.id)
      ? { label: L('ui.sidebar.putItBackInTheSidebar'), icon: 'eye', onClick: () => setChannelHidden(c.id, false) }
      : { label: L('ui.sidebar.takeOutOfTheSidebar'), icon: 'hide', onClick: () => setChannelHidden(c.id, true) }
  const channelRow = (c: (typeof channels)[number]): ReactNode =>
    channelShows(c.id) && (
      <div key={c.id} className={`channel-row${sortClass(channelSort, c.id)}`} {...channelSort.rowProps(c.id)} onContextMenu={(e) => open(e, channelMenu(c))}>
        <ChannelItem id={c.id} name={c.name} unread={c.unread} closed={!!c.people} />
        <button
          type="button"
          className="icon-btn icon-btn--sm channel-row__more"
          title={L('ui.sidebar.moreOptionsName', { name: c.name })}
          aria-label={L('ui.sidebar.moreOptionsName', { name: c.name })}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setMenu({ x: r.left, y: r.bottom + 4, items: channelShort(c) })
          }}
        >
          <Icon name="more" size={14} />
        </button>
      </div>
    )
  // The wiki's curator reads every conversation; one can be kept out (a personal DM, say).
  const wikiItem = (id: string, on: boolean): MenuItem => ({
    label: on ? L('ui.sidebar.dontKeepInTheWiki') : L('ui.sidebar.keepInTheWikiAgain'),
    icon: 'layers',
    onClick: () => void call('setWikiCapture', { conversationId: id, on: !on })
  })
  // In a channel, an agent may join on its own when something is its to do (the core says who and why).
  const proactiveItem = (id: string, on: boolean): MenuItem => ({
    label: L('ui.sidebar.agentsJoinOnTheirOwn'),
    icon: 'spark',
    checked: on,
    onClick: () => void call('setProactive', { conversationId: id, on: !on })
  })
  const channelMenu = (c: (typeof channels)[number]): MenuItem[] => [
    ...(canEditChannel({ people, you }, c) ? [{ label: L('ui.sidebar.addOrRemoveAgents'), icon: 'users' as const, onClick: () => openDialog({ kind: 'members', id: c.id }) }] : []),
    { label: L('ui.sidebar.channelSettings'), icon: 'gear', onClick: () => openDialog({ kind: 'settings', id: c.id }) },
    ...(team && (canEditChannel({ people, you }, c) || c.people) ? [{ label: L('ui.sidebar.whoReadsThisChannel'), icon: 'lock' as const, onClick: () => openDialog({ kind: 'channel-people', id: c.id }) }] : []),
    ...(c.unread ? [{ label: L('ui.sidebar.markAsRead'), icon: 'check' as const, onClick: () => markRead(c.id) }] : []),
    ...(canEditChannel({ people, you }, c) ? [wikiItem(c.id, c.wikiCapture !== false), proactiveItem(c.id, c.proactive !== false)] : []),
    channelHide(c),
    ...channelMenuRest(c)
  ]
  const channelMenuRest = (c: (typeof channels)[number]): MenuItem[] => [
    'separator',
    // Both ways to move a channel say which way they go with an arrow: a label alone reads as two dead
    // rows in a menu where every other command carries a glyph. (Upstream 0.2.45 lost the two icons.)
    { label: L('ui.sidebar.moveUp'), icon: 'up', onClick: () => saveLayout(nudgeChannel(channels, layout, c.id, -1)) },
    { label: L('ui.sidebar.moveDown'), icon: 'down', onClick: () => saveLayout(nudgeChannel(channels, layout, c.id, 1)) },
    ...arranged.groups.filter((g) => !g.channels.includes(c)).map((g): MenuItem => ({ label: L('ui.sidebar.moveToName', { name: g.name }), onClick: () => saveLayout(moveChannel(channels, layout, c.id, { group: g.id })) })),
    ...(arranged.groups.some((g) => g.channels.includes(c)) ? [{ label: L('ui.sidebar.takeOutOfTheGroup'), onClick: () => saveLayout(moveChannel(channels, layout, c.id, {})) }] : []),
    { label: L('ui.sidebar.newGroupWithThisChannel'), icon: 'plus', onClick: () => newGroup(c.id) },
    // An open channel is the admins' to delete; a closed one, whoever looks after it (the core's rule).
    ...((c.people ? canEditChannel({ people, you }, c) : admin) ? channelDelete(c) : [])
  ]
  const channelDelete = (c: (typeof channels)[number]): MenuItem[] => [
    'separator',
    {
      label: L('ui.sidebar.deleteChannel'),
      icon: 'trash',
      danger: true,
      onClick: () =>
        void confirmDialog({
          title: L('ui.sidebar.deleteName', { name: c.name }),
          body: L('ui.sidebar.itsMessagesAndTheRoutines'),
          confirm: L('ui.sidebar.deleteName2', { name: c.name }),
          danger: true
        }).then((ok) => {
          if (ok) void deleteConversation(c.id)
        })
    }
  ]
  // One menu for an agent's row: what the DM's menu had and what the agent's had.
  const agentMenu = (agent: Agent, dm: Conversation | undefined): MenuItem[] => agent.deleted ? (dm ? dmMenu(dm, agent.name) : []) : [
    { label: L('ui.sidebar.sendAMessage'), icon: 'send', onClick: () => void openDm(agent.id) },
    admin && !agent.archived
      ? { label: L('ui.sidebar.edit'), icon: 'edit', onClick: () => navigate({ kind: 'agent', id: agent.id }) }
      : { label: L('ui.sidebar.seeName', { name: agent.name }), icon: 'eye', onClick: () => navigate({ kind: 'agent', id: agent.id }) },
    ...(dm ? dmMenu(dm, agent.name) : []),
    ...(admin && !agent.archived ? agentArchive(agent.id, agent.name) : [])
  ]
  const dmMenu = (dm: Conversation, agentName: string): MenuItem[] => [
    { label: L('ui.sidebar.markAsRead'), icon: 'check', onClick: () => markRead(dm.id) },
    wikiItem(dm.id, dm.wikiCapture !== false),
    'separator',
    {
      label: L('ui.sidebar.deleteTheConversation'),
      icon: 'trash',
      danger: true,
      onClick: () =>
        void confirmDialog({
          title: L('ui.sidebar.deleteTheConversationWith', { agentName }),
          body: L('ui.sidebar.messagesAndRoutinesOfThis', { agentName }),
          confirm: L('ui.sidebar.deleteTheConversation2'),
          danger: true
        }).then((ok) => {
          if (ok) void deleteConversation(dm.id)
        })
    }
  ]
  const agentArchive = (agentId: string, agentName: string): MenuItem[] => [
    'separator',
    {
      label: L('ui.sidebar.archive'),
      icon: 'archive',
      onClick: () =>
        void confirmDialog({
          title: L('ui.sidebar.archiveAgentname', { agentName }),
          body: L('ui.sidebar.itLeavesTheSidebarAndStops'),
          confirm: L('ui.sidebar.archiveAgentname2', { agentName })
        }).then((ok) => {
          if (ok) void archiveAgent(agentId, true)
        })
    }
  ]
  // `list`: the sector it moves within, for a row that can be picked up (not an archived one).
  const agentRow = (a: Agent, list?: string): ReactNode => {
    const dm = dmOf.get(a.id)
    return (
      <div
        key={a.id}
        className={`agent-row ${a.archived ? 'is-archived' : ''} ${a.deleted ? 'is-deleted' : ''}${list ? sortClass(agentSort, a.id) : ''}`}
        {...(list ? agentSort.rowProps(a.id, list) : {})}
        onContextMenu={(e) => open(e, agentMenu(a, dm))}
      >
        <AgentRow id={a.id} dm={dm?.id} unread={dm?.unread} owner={team && a.owner !== you ? personById({ people }, a.owner)?.name : undefined} />
      </div>
    )
  }

  const sidebarToggleLabel = desktop && (desktop.peek || (!desktop.collapsed && !desktop.focus)) ? L('ui.desktop.collapse') : L('ui.desktop.expand')

  return (
    <aside className="sidebar">
      <div className="sidebar__drag" />
      {/* Back and forward are the keyboard's (⌘[ and ⌘], Alt+arrows) and the mouse's side buttons (App.tsx). */}
      <div className="workspace">
        <WorkspaceMenu />
        {desktop && (
          <div className="workspace__actions">
            <ActivityButton />
            <button
              className="icon-btn icon-btn--sm"
              aria-label={L('ui.dialogs.goTo')}
              title={`${L('ui.dialogs.goTo')} · ${shortcut(platform, 'K')}`}
              onClick={() => openDialog({ kind: 'search' })}
            >
              <Icon name="search" size={14} />
            </button>
            <button
              className="icon-btn icon-btn--sm"
              aria-label={sidebarToggleLabel}
              title={`${sidebarToggleLabel} · ${shortcut(platform, 'Shift+B')}`}
              onClick={desktop.toggle}
            >
              <Icon name="panel" size={15} />
            </button>
          </div>
        )}
      </div>

      {team && me && (
        <button className="me-row" title={L('ui.sidebar.yourNameAndWhoCoversForYou')} onClick={() => (setTab('settings', 'pessoas'), navigate({ kind: 'settings' }))}>
          <MeAvatar initials={initials(me.name)} picture={me.picture} size={24} />
          <span className="me-row__who">
            <strong>{me.name}</strong>
            <span>{roleLabel(me.role)}</span>
          </span>
        </button>
      )}
      {settings.paused && (
        <button className="paused-banner" disabled={!admin} onClick={() => updateSettings({ paused: false })}>
          <Icon name="pause" size={13} /> {L('ui.sidebar.agentsPaused')}{admin && <> · <u>{L('ui.sidebar.resume')}</u></>}
        </button>
      )}
      <nav className="sidebar__scroll">
        {navShown.map((item) => (
          <TopRow key={item} item={item} back={back(item)} onMenu={menuAt} sort={navSort}>
            {item === 'approvals' ? (
              <NavItem view={{ kind: 'approvals' }} icon="shield" label={topLabel('approvals', team)} badge={pending} />
            ) : item === 'board' ? (
              <NavItem view={{ kind: 'board' }} icon="board" label={topLabel('board', team)} fresh={fresh('board')} />
            ) : item === 'store' ? (
              <StoreNavItem label={topLabel('store', team)} />
            ) : (
              <HubNavItem hub={item === 'knowledge' ? 'knowledge' : 'operations'} icon={item === 'knowledge' ? 'knowledge' : 'operations'} />
            )}
          </TopRow>
        ))}
        <DropZone sort={navSort} id="end:nav" className="nav-drop" />
        {tucked.length > 0 && <Tucked items={tucked} />}

        {/* Mini-apps I kept (components/MiniApp.tsx): one click opens each, with its data fetched again. */}
        {anyApps && (
          <Section
            id="apps"
            label={L('ui.sidebar.apps')}
            action={
              <button className={`mapp-seeall ${view?.kind === 'apps' ? 'is-active' : ''}`} onClick={() => navigate({ kind: 'apps' })}>
                {L('ui.miniApp.seeAll')}
              </button>
            }
          >
            {pinnedApps.map((a) => (
              <button
                key={a.id}
                className={`nav-item ${view?.kind === 'app' && view.id === a.id ? 'is-active' : ''}`}
                onClick={() => navigate({ kind: 'app', id: a.id })}
                onContextMenu={(e) => open(e, [{ label: L('ui.miniApp.unpin'), icon: 'x', onClick: () => pinMiniApp(a.id, false) }])}
              >
                <MiniAppMark size={18} />
                <span className="nav-item__label">{a.title}</span>
              </button>
            ))}
          </Section>
        )}

        <Section
          id="channels"
          label={L('ui.sidebar.channels')}
          unread={unreadIn(channels)}
          waiting={channelsWaiting}
          action={
            parts.shows('channels') ? (
              <button className="icon-btn icon-btn--sm" title={L('ui.sidebar.newChannelShortcut', { shortcut: shortcut(platform, 'N') })} onClick={() => (parts.seen('channels'), openDialog({ kind: 'new-channel' }))}>
                <Icon name="plus" size={14} />
              </button>
            ) : undefined
          }
        >
          {arranged.loose.map((c) => channelRow(c))}
          {/* Dropped here, a channel goes last among those in no group. */}
          <div className={`channel-drop${channelSort.carrying() && channelSort.over === 'end:loose' ? ' is-over' : ''}`} {...channelSort.zoneProps('end:loose')} />
          {arranged.groups.map((g) => (
            <GroupFold
              key={g.id}
              id={g.id}
              label={g.name}
              unread={g.channels.reduce((n, c) => n + (c.unread ?? 0), 0)}
              waiting={waitingGroups.includes(g.id)}
              head={{
                ...channelSort.zoneProps(`grp:${g.id}`),
                className: `channel-group__head${channelSort.carrying() && channelSort.over === `grp:${g.id}` ? ' is-over' : ''}`,
                onContextMenu: (e) =>
                  open(e, [
                    { label: L('ui.sidebar.rename'), icon: 'edit', onClick: () => setNaming(g.id) },
                    { label: L('ui.sidebar.ungroup'), icon: 'trash', onClick: () => saveLayout(removeGroup(whole, g.id)) }
                  ])
              }}
              naming={
                naming === g.id && (
                  <input
                    className="channel-group__name"
                    autoFocus
                    defaultValue={g.name}
                    aria-label={L('ui.sidebar.groupName')}
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => {
                      saveLayout(renameGroup(whole, g.id, e.target.value.trim() || g.name))
                      setNaming(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') e.currentTarget.value = g.name
                      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                    }}
                  />
                )
              }
            >
              {g.channels.map((c) => channelRow(c))}
              <DropZone sort={channelSort} id={`end:${g.id}`} className="channel-group__drop" />
            </GroupFold>
          ))}
        </Section>

        {/* Everyone else here (a row opens our conversation), the invites still waiting, a way to invite
            someone, and the channels I set aside. */}
        {team && (
          <Section
            id="people-talks"
            label={L('ui.sidebar.people')}
            unread={unreadIn(pairs)}
            waiting={false}
            action={
              inviting ? (
                <button className="icon-btn icon-btn--sm" title={L('ui.invite.inviteSomeone')} aria-label={L('ui.invite.inviteSomeone')} onClick={() => openDialog({ kind: 'invite' })}>
                  <Icon name="plus" size={14} />
                </button>
              ) : undefined
            }
          >
            {others.map((p) => (
              <PersonItem key={p.id} person={p} pair={pairWith(p.id)} fresh={joined.includes(p.id)} />
            ))}
            {/* Conversations with someone no longer here, to read. */}
            {pairs
              .filter((c) => !others.some((p) => pairWith(p.id) === c))
              .map((c) => (
                <div key={c.id} className="channel-row">
                  <ChannelItem id={c.id} name={personName({ you, people, me: { name: me?.name ?? '', initials: '' } }, otherIn(c))} unread={c.unread} person />
                </div>
              ))}
            {waitingInvites.map((i) => (
              <InviteItem key={i.id} invite={i} mine={!!me && canRevoke(i, me)} onMenu={(e, items, head) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, items, head }))} />
            ))}
            {inviting && (
              <button className="nav-item nav-item--quiet invite-someone" onClick={() => openDialog({ kind: 'invite' })}>
                <Icon name="plus" />
                <span className="nav-item__label">{L('ui.invite.inviteSomeone')}</span>
              </button>
            )}
            {setAside.map((c) => (
              <button key={c.id} className="nav-item nav-item--quiet" title={L('ui.sidebar.setAsideClickToBringItBack')} onClick={() => void restoreChannel(c.id).then(() => navigate({ kind: 'conversation', id: c.id }))}>
                <Icon name="archive" />
                <span className="nav-item__label">{c.name}</span>
              </button>
            ))}
          </Section>
        )}

        {/* One list: an agent's row opens its DM; its page is behind the gear (or the right click). */}
        <Section
          id="agents"
          label={L('ui.sidebar.agents')}
          unread={unreadIn([...dmOf.values()])}
          waiting={dmsWaiting}
          action={
            <span className="section__actions">
              {admin && (
                <button className="icon-btn icon-btn--sm" title={L('ui.sidebar.newAgent')} aria-label={L('ui.sidebar.newAgent')} onClick={makeAgent}>
                  <Icon name="plus" size={14} />
                </button>
              )}
            </span>
          }
        >
          {/* The Tuca heads the list, always there unless the person took him out (sidebar-top.ts). */}
          {shows('tuca') && (
            <TopRow item="tuca" onMenu={menuAt} className="tuca-row">
              <TucaItem />
            </TopRow>
          )}
          <TourOffer />
          {groups ? (
            <>
              {groups.map((g) => (
                <SectorGroup key={g.id} id={g.id} label={g.name} count={g.agents.length} unread={unreadIn(g.agents.map((a) => dmOf.get(a.id) ?? {}))} dms={g.agents.map((a) => dmOf.get(a.id)?.id ?? '').join(' ')} sort={sectorSort}>
                  {g.agents.map((a) => agentRow(a, `sector:${g.id}`))}
                  <DropZone sort={agentSort} id={`end:${g.id}`} group={`sector:${g.id}`} className="agent-sector__drop" />
                </SectorGroup>
              ))}
              <DropZone sort={sectorSort} id="end:sectors" className="agent-sector__drop" />
            </>
          ) : (
            <>
              {teamShown.map((a) => agentRow(a, 'agents'))}
              <DropZone sort={agentSort} id="end:agents" className="agent-sector__drop" />
            </>
          )}
          {teamAgents.length > 0 && <OrgItem />}
          {archived.length > 0 && (
            <SectorGroup id="archived" label={L('ui.sidebar.archived')} startFolded count={archived.length} unread={unreadIn(archived.map((a) => dmOf.get(a.id) ?? {}))} dms={archived.map((a) => dmOf.get(a.id)?.id ?? '').join(' ')}>
              {archived.map((a) => agentRow(a))}
              <button className="nav-item nav-item--quiet agent-sector__more" onClick={() => openDialog({ kind: 'archived' })}>
                <Icon name="layers" />
                <span className="nav-item__label">{L('ui.sidebar.reactivate')}</span>
              </button>
            </SectorGroup>
          )}
        </Section>
      </nav>

      {/* The missions set the Tucano up and walk through it: the owner's. */}
      {owner && settings.onboarding?.done && !settings.onboarding.checklistHidden && <MissionsCard />}
      <ContextMenu menu={menu} onClose={closeMenu} />
      <SurveyLine />
      <div className="sidebar__foot">
        <UpdateNote />
        <SidebarFoot />
      </div>
    </aside>
  )
}

// A sector folds like a channel group (Fold.tsx). Folded, it still says how many agents it has, how
// many messages are new in it and how many things wait on me there. `dms`: its DMs' ids, as a string.
// The archived agents are one too, folded until opened (`startFolded`). `sort`: its head, held, moves
// the whole sector among the others (the archived stay last).
function SectorGroup({ id, label, count, unread, dms, startFolded, sort, children }: { id: string; label: string; count: number; unread: number; dms: string; startFolded?: boolean; sort?: HoldReorder; children: ReactNode }): ReactNode {
  const { open, toggle } = useFold(`sector:${id}`, startFolded)
  const waiting = useStore((s) => waitingTotal(s, dms.split(' ')))
  return (
    <div className={`agent-sector ${open ? '' : 'is-folded'}`}>
      <div className={`agent-sector__head${sort ? sortClass(sort, id) : ''}`} {...sort?.rowProps(id)}>
        <FoldToggle open={open} onToggle={toggle}>
          {label}
        </FoldToggle>
        {!open && <span className="agent-sector__count">{count}</span>}
        {!open && waiting > 0 && <WaitingPill count={waiting} title={L('ui.sidebar.agentIsWaitingForYouInHere')} />}
        {!open && unread > 0 && (
          <span key={unread} className="badge badge--soft">
            {unread}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

// What waits on me (an approval, an answer): a shield and how many.
function WaitingPill({ count, title }: { count: number; title: string }): ReactNode {
  return (
    <span className="waiting-pill" title={title} aria-label={title}>
      <Icon name="shield" size={11} />
      {count}
    </span>
  )
}

// A person here: our conversation (made the first time), with its unread; "acabou de entrar" while the
// notice that they came in with my invite stands.
// The owner and the admins say so in grey after the name; a member says nothing.
function PersonItem({ person, pair, fresh }: { person: { id: string; name: string; picture?: string; role: Person['role'] }; pair?: Conversation; fresh: boolean }): ReactNode {
  const active = useStore((s) => !!pair && s.view?.kind === 'conversation' && s.view.id === pair.id)
  const unread = pair?.unread ?? 0
  return (
    <button className={`nav-item person-item ${active ? 'is-active' : ''} ${unread ? 'is-unread' : ''}`} onClick={() => (pair ? navigate({ kind: 'conversation', id: pair.id }) : void openPair(person.id))}>
      <MeAvatar initials={initials(person.name)} picture={person.picture} size={18} />
      <span className="nav-item__label">{person.name}</span>
      {fresh ? <span className="person-item__new">{L('ui.sidebar.justJoined')}</span> : person.role !== 'member' && <span className="nav-item__meta person-item__role">{roleLabel(person.role)}</span>}
      {unread ? (
        <span key={unread} className="badge badge--soft">
          {unread}
        </span>
      ) : null}
    </button>
  )
}

// An invite no one used yet: whom for (or what they do), "convite enviado". Its menu says when it was
// sent and until when it works; whoever may take it back makes another link or cancels it.
function InviteItem({ invite, mine, onMenu }: { invite: Invite; mine: boolean; onMenu: (e: React.MouseEvent, items: MenuItem[], head: { title: string; lines: string[] }) => void }): ReactNode {
  const who = inviteFor(invite)
  const menu = (e: React.MouseEvent): void =>
    onMenu(
      e,
      mine
        ? [
            { label: L('ui.invite.makeAnotherLink'), icon: 'link', onClick: () => void renewAndShow(invite) },
            { label: L('ui.invite.cancelInvite'), icon: 'x', danger: true, onClick: () => void cancelInvite(invite) }
          ]
        : [],
      { title: L('ui.invite.inviteFor', { name: who, hasName: !!who }), lines: [inviteSummary(invite.role, invite.about, invite.access?.mode === 'picked'), inviteDates(invite)] }
    )
  return (
    <button className="nav-item invite-item" onClick={menu} onContextMenu={menu}>
      <span className="avatar avatar--me invite-face" style={{ width: 18, height: 18, fontSize: 18 * 0.36 }} aria-hidden>
        {(who.slice(0, 1) || '?').toUpperCase()}
      </span>
      <span className="nav-item__label">{who || L('ui.invite.invite')}</span>
      <span className="nav-item__meta invite-item__sent">{L('ui.invite.inviteSent')}</span>
    </button>
  )
}

const ChannelItem = memo(function ChannelItem({ id, name, unread, closed, person }: { id: string; name: string; unread?: number; closed?: boolean; person?: boolean }): ReactNode {
  const active = useStore((s) => s.view?.kind === 'conversation' && s.view.id === id)
  const working = useStore((s) => isWorking(s, id))
  const waiting = useWaitingTitle(id)
  // A question or approval waits on the person here: the row stays in place while its folder is folded.
  const attention = !!waiting
  return (
    <button {...chatDrop(id)} className={`nav-item ${active ? 'is-active' : ''} ${unread ? 'is-unread' : ''} ${attention ? 'is-attention' : ''}`} onClick={() => navigate({ kind: 'conversation', id })}>
      <Icon name={person ? 'user' : closed ? 'lock' : 'hash'} />
      <span className="nav-item__label">{name}</span>
      {waiting ? <WaitingMark title={waiting} /> : <LiveDot working={working} />}
      {unread ? <span key={unread} className="badge badge--soft">{unread}</span> : null}
    </button>
  )
})

// Working: the dot pulses. Just finished: it turns green for a moment and fades out, instead of vanishing.
function LiveDot({ working }: { working: boolean }): ReactNode {
  const done = useJustEnded(working, 1500)
  if (!working && !done) return null
  return <span className={`pulse ${done ? 'is-done' : ''}`} title={working ? L('ui.sidebar.working') : undefined} />
}

// The same on an agent's row, as three dots: the agent is writing in its DM.
function WorkingDots({ working }: { working: boolean }): ReactNode {
  const done = useJustEnded(working, 1500)
  if (!working && !done) return null
  return (
    <span className={`working-dots ${done ? 'is-done' : ''}`} title={working ? L('ui.sidebar.working') : undefined}>
      <i />
      <i />
      <i />
    </span>
  )
}

// The agent's role, in grey after its name (cut with an ellipsis, in full on hover). With a team and
// someone else's agent, the hover says whose it is.
function RoleMeta({ role, owner }: { role: string; owner?: string }): ReactNode {
  return <span className="nav-item__meta nav-item__role" title={owner ? L('ui.sidebar.ownerS', { hasRole: !!role, role, owner }) : role}>{role}</span>
}

// An agent's row: it opens its DM (made the first time), and is lit there and on the agent's page.
// Unread makes the name bold with a count; working shows three dots; waiting on me, a shield with how
// many; the laptop (it runs on this computer) stays last, in one place. The role and the gear (the
// agent's page) show on hover or focus. `owner`: with a team, whose agent it is (its approvals go to
// them), when it isn't mine.
const AgentRow = memo(function AgentRow({ id, dm, unread, owner }: { id: string; dm?: string; unread?: number; owner?: string }): ReactNode {
  const agent = useStore((s) => agentById(s, id))
  const active = useStore((s) => (s.view?.kind === 'conversation' && !!dm && s.view.id === dm) || (s.view?.kind === 'agent' && s.view.id === id))
  const working = useStore((s) => !!dm && isWorking(s, dm))
  const waiting = useWaitingTitle(dm)
  const waits = useStore((s) => (dm ? waitingCount(s, dm) : 0))
  const attention = !!dm && waits > 0
  if (!agent) return null
  // No monthly limit, no dot: undefined share, so nothing here can read as spent.
  const pct = usedShare(agent.used, agent.limit)
  const settingsLabel = L('ui.sidebar.nameSSettings', { name: agent.name })
  return (
    <>
      <button {...(dm && chatDrop(dm))} className={`nav-item ${active ? 'is-active' : ''} ${unread ? 'is-unread' : ''} ${attention ? 'is-attention' : ''}`} onClick={() => (dm ? navigate({ kind: 'conversation', id: dm }) : agent.archived ? navigate({ kind: 'agent', id }) : void openDm(id))}>
        <AgentAvatar agent={agent} size={18} busy={working} />
        <span className="nav-item__label">{agent.name}</span>
        <RoleMeta role={agent.role} owner={owner} />
        {agent.specialty?.state === 'studying' && <span className="nav-item__studying">{L('ui.specialty.studying')}</span>}
        {pct !== undefined && pct >= 0.8 && <span className={`dot ${pct >= 1 ? 'dot--danger' : 'dot--warn'}`} title={pct >= 1 ? L('ui.sidebar.hitTheMonthlyLimit') : L('ui.sidebar.over80OfTheLimitUsed')} />}
        {waits > 0 ? <WaitingPill count={waits} title={waiting} /> : <WorkingDots working={working} />}
        {unread ? (
          <span key={unread} className="badge badge--soft">
            {unread}
          </span>
        ) : null}
        {/* On a server, "this computer" is the server's own: said as that, not as the person's laptop. Revealed on hover with the gear. */}
        {agent.computer && agent.computerKind === 'mac' && (
          <span className="nav-item__mac" title={windowless() ? L('ui.sidebar.runsRightOnTheServer') : L('ui.sidebar.runsOnYourComputer')}>
            <Icon name={windowless() ? 'globe' : 'laptop'} size={12} />
          </span>
        )}
      </button>
      {!agent.deleted && (
        <button className="icon-btn icon-btn--sm agent-row__gear" title={settingsLabel} aria-label={settingsLabel} onClick={() => navigate({ kind: 'agent', id })}>
          <Glyph name="sliders" size={14} />
        </button>
      )}
    </>
  )
})
