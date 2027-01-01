// Leve: the simple face of the Tucano (settings.viewMode 'leve'). The same agents, conversations,
// routines and files as Completo, without channels or tools (each one's model is on its card): a short sidebar (Início,
// Pedidos ao Tuca, O que foi feito, Meus arquivos, the team, Ajustes) and pages that say things
// the way a person who isn't technical would.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { isTeam, type Agent } from '../../../../shared/types'
import { amAdmin, chatWith, navigate, setNav, teamMode, useStore, youPerson, type State, type View } from '../../store'
import { AgentAvatar, Icon, type IconName } from '../ui'
import { WorkspaceMenu } from '../Workspaces'
import { Dialogs } from '../Dialogs'
import { Lightbox } from '../Lightbox'
import { CoreDown, Toasts } from '../Toast'
import { NameModal } from '../People'
import { WhatsNew } from '../Update'
import { Panels } from '../Panels'
import { UsageInvite } from '../UsageSetting'
import { MiniAppPage, MiniAppsPage } from '../MiniApp'
import { UsagePage } from '../Usage'
import { StorePage } from '../store/Store'
import { ServicesPage } from './Accounts'
import { LeveLogins } from './Logins'
import { SignedIn } from './SignedIn'
import { RoutinePage } from './Routine'
import { Home } from './Home'
import { Requests, LeveConversation, NewColleague } from './Chat'
import { isStudying, LeveNewColleague, LeveStudy } from './Specialist'
import { Done } from './Done'
import { Files } from './Files'
import { Colleague } from './Colleague'
import { Decide } from './Decide'
import { LeveSettings } from './LeveSettings'
import { NewVersionCard } from './NewVersion'
import { useNeeds, useNow } from './hooks'
import { newRequest } from './Home'
import { shortAgo } from './leve-data'
import { Talks } from './team/Talks'
import { GroupTalk } from './team/Group'
import { TeamPage } from './team/Team'
import { PeoplePage } from './team/People'
import { WaitingPage } from './team/Waiting'
import { QuestionPage } from './team/Question'
import { PersonFace, personLine } from './team/bits'
import { talksUnread } from './team/talk-data'
import { lastSaid, tucaConversations, tucaTitle } from '../../tuca-conversations'

export function LeveApp(): ReactNode {
  const view = useStore((s) => s.view)
  const navOpen = useStore((s) => s.navOpen)
  return (
    // An approval to decide takes the whole window, as the prototype: nothing else to look at.
    <div className={`app lv ${navOpen ? 'is-nav-open' : ''} ${view && SOLO.includes(view.kind) ? 'is-solo' : ''}`}>
      <button className="mobile-nav" aria-label={L('ui.leve.leve.openTheMenu')} onClick={() => setNav(true)}>
        <Icon name="menu" size={18} />
      </button>
      <div className="nav-shade" onClick={() => setNav(false)} />
      <LeveSidebar />
      <main className="lv-main">{view && <LevePage view={view} />}</main>
      <Dialogs />
      <NameModal />
      <WhatsNew />
      <UsageInvite />
      <Panels />
      <Lightbox />
      <Toasts />
      <CoreDown />
    </div>
  )
}

// The pages that take the whole window: one thing to decide, answer or follow.
const SOLO: View['kind'][] = ['decide', 'espera', 'pergunta']

// A conversation between people (a group, or two of them) has its own face; one with a colleague or the
// Tuca is a request.
function Talk({ id, focus }: { id: string; focus?: string }): ReactNode {
  // Alone, a channel (a seeded or imported one) is a request as before: groups are a team's.
  const between = useStore((s) => teamMode(s) && s.conversations.find((c) => c.id === id)?.kind === 'channel')
  return between ? <GroupTalk id={id} focus={focus} /> : <LeveConversation id={id} focus={focus} />
}

// Each screen of the app, as Leve shows it. Completo's screens that Leve has no face for land
// on Início; a few (usage, connectors) open inside Leve's frame as they are.
function LevePage({ view }: { view: View }): ReactNode {
  const admin = useStore(amAdmin)
  switch (view.kind) {
    case 'pedidos':
      return <Requests />
    case 'conversation':
      return <Talk key={view.id} id={view.id} focus={view.message} />
    case 'conversas':
      return <Talks saved={view.saved} />
    case 'time':
      return <TeamPage />
    case 'pessoas':
      return <PeoplePage id={view.id} />
    case 'espera':
      return <WaitingPage key={view.id} id={view.id} />
    case 'pergunta':
      return <QuestionPage key={view.id} id={view.id} />
    case 'feito':
      return <Done tab={view.tab ?? 'feito'} agent={view.agent} />
    case 'routines':
      return <Done tab="rotinas" />
    case 'rotina':
      return <RoutinePage key={view.id} id={view.id} />
    case 'report':
      return <Done tab="feito" />
    case 'arquivos':
      return <Files tab={view.tab ?? 'arquivos'} page={view.page} />
    case 'documents':
      return <Files tab="arquivos" />
    case 'memory':
    case 'wiki':
      return <Files tab="sabe" page={view.kind === 'wiki' ? view.title : undefined} />
    case 'agent':
      return view.study ? <LeveStudy key={`${view.id}:study`} id={view.id} /> : <Colleague key={view.id} id={view.id} from={view.from} />
    case 'decide':
      return <Decide key={view.id} id={view.id} />
    case 'new-agent':
      // Made from what they'll do, by whoever sets up colleagues; anyone else asks the Tuca, who passes it on.
      return admin ? <LeveNewColleague /> : <NewColleague />
    case 'tuca':
      return view.making ? <NewColleague /> : <Requests />
    case 'settings':
      return <LeveSettings />
    case 'vault':
      // The Cofre's Sessões, as Leve has it: Onde você entrou. Its other tabs are Logins guardados here.
      return view.tab === 'sessions' ? <SignedIn /> : <LeveLogins />
    case 'usage':
      return (
        <Frame title={L('ui.leve.leve.usage')}>
          <UsagePage />
        </Frame>
      )
    case 'connectors':
      return <ServicesPage mine={view.mine} />
    case 'store':
      // The Loja as it is, in Leve's frame. The sidebar here has no row for it: it opens from the
      // page that adds someone new, and its way back goes there.
      return <StorePage item={view.item} tab={view.tab} back={{ to: { kind: 'new-agent' }, label: L('ui.leve.leve.someoneNew') }} />
    case 'apps':
      return <MiniAppsPage leve />
    case 'app':
      return <MiniAppPage key={view.id} id={view.id} />
    default:
      return <Home />
  }
}

// A Completo page inside Leve: a way back to Ajustes over it.
function Frame({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <div className="lv-frame">
      <Back to={{ kind: 'settings' }} label={L('ui.leve.leve.settings')} />
      <h1 className="sr-only">{title}</h1>
      <div className="lv-frame__body">{children}</div>
    </div>
  )
}

// ---------- the sidebar ----------

const NAV = (): { kind: View['kind']; label: string; icon: IconName; to: View; also: View['kind'][] }[] => [
  { kind: 'home', label: L('ui.leve.leve.home'), icon: 'home', to: { kind: 'home' }, also: ['approvals', 'decide'] },
  { kind: 'pedidos', label: L('ui.leve.leve.requestsToTuca'), icon: 'bubble', to: { kind: 'pedidos' }, also: [] },
  { kind: 'feito', label: L('ui.leve.leve.whatWasDone'), icon: 'lines', to: { kind: 'feito' }, also: ['routines', 'report'] },
  { kind: 'arquivos', label: L('ui.leve.leve.myFiles'), icon: 'doc', to: { kind: 'arquivos' }, also: ['documents', 'memory', 'wiki'] }
]

// The few colleagues this person asks the most (the ones they last talked to, then the rest): with a team,
// the others are one click away, by area, in "Todo o time".
function mostAsked(s: Pick<State, 'agents' | 'conversations' | 'messages' | 'you' | 'people'>, max = 4): Agent[] {
  const team = s.agents.filter(isTeam)
  const owner = s.people.find((p) => p.role === 'owner')?.id
  const when = new Map<string, number>()
  for (const c of s.conversations) if (c.kind === 'dm' && (!s.you || (c.owner ?? owner ?? s.you) === s.you)) when.set(c.name, Math.max(when.get(c.name) ?? 0, lastSaid(s, c)))
  return [...team].sort((a, b) => (when.get(b.id) ?? 0) - (when.get(a.id) ?? 0)).slice(0, max)
}

const TALKS = (): ReturnType<typeof NAV>[number] => ({ kind: 'conversas', label: L('ui.leve.leve.conversations'), icon: 'thread', to: { kind: 'conversas' }, also: [] })

function LeveSidebar(): ReactNode {
  const view = useStore((s) => s.view)
  const team = useStore(teamMode)
  const hasApps = useStore((s) => s.miniApps.length > 0)
  const all = useStore((s) => s.agents.filter(isTeam))
  const few = useStore((s) => mostAsked(s).map((a) => a.id).join(' '))
  const agents = team ? few.split(' ').flatMap((id) => all.find((a) => a.id === id) ?? []) : all
  const me = useStore((s) => s.me)
  const myself = useStore(youPerson)
  const you = useStore((s) => s.you)
  const unread = useStore(talksUnread)
  const needs = useNeeds().length
  // Someone came in with an invite of mine and I haven't put the notice away: a dot on Pessoas.
  const joined = useStore((s) => (s.inbox.joined ?? []).some((j) => s.people.some((p) => p.id === j.personId)))
  // A conversation lights up whose it is: an agent's own conversation its row, the Tuca's Pedidos.
  const whose = useStore((s) => {
    if (s.view?.kind !== 'conversation') return undefined
    const id = s.view.id
    const conv = s.conversations.find((c) => c.id === id)
    const tuca = s.agents.find((a) => a.kind === 'tuca')
    if (!conv) return undefined
    if (tuca && conv.kind === 'dm' && conv.name === tuca.id) return 'pedidos'
    if (conv.kind === 'channel' && teamMode(s)) return 'conversas'
    return conv.members.find((m) => s.agents.some((a) => a.id === m && isTeam(a)))
  })
  const at = (kinds: View['kind'][]): boolean => !!view && (kinds.includes(view.kind) || (view.kind === 'conversation' && (whose === 'pedidos' || whose === 'conversas') && kinds.includes(whose)))
  const base = team
    ? NAV().flatMap((n) => (n.kind === 'pedidos' ? [n, TALKS()] : n.kind === 'arquivos' ? [{ ...n, label: L('ui.leve.leve.files') }] : [n]))
    : NAV()
  // Apps, once there is one: what the agents made, after the files.
  const nav = hasApps ? [...base, { kind: 'apps' as const, label: L('ui.sidebar.apps'), icon: 'grid' as IconName, to: { kind: 'apps' } as View, also: ['app'] as View['kind'][] }] : base
  return (
    <nav className="lv-side" aria-label={L('ui.leve.leve.main')}>
      <div className="sidebar__drag" />
      {/* One card for where I am and who I am: the workspace's mark with my face on it, its name, and
          me under it. It opens Completo's own menu (the other workspaces and the servers, pausing the
          team, the theme), which here starts with my own line. */}
      <div className="lv-side__top">
        <WorkspaceMenu
          leve={{
            face: team && you ? <PersonFace id={you} name={me.name} size={20} /> : <span className="lv-me">{me.initials}</span>,
            // Only the name fits on the card; the role goes on the menu's own line.
            who: me.name,
            me: (close) => (
              <button className="menu__item lv-side__mine" role="menuitem" onClick={() => (close(), navigate({ kind: 'settings' }))}>
                {team && you ? <PersonFace id={you} name={me.name} size={26} /> : <span className="lv-me">{me.initials}</span>}
                <span className="grow lv-side__who">
                  {me.name}
                  <small>{team && myself ? personLine(myself) : L('ui.leve.leve.yourNameAndYourSettings')}</small>
                </span>
              </button>
            )
          }}
        />
      </div>
      {nav.flatMap((n) => [
        <button key={n.kind} className={`lv-nav ${at([n.kind, ...n.also]) ? 'is-on' : ''}`} aria-current={at([n.kind, ...n.also]) ? 'page' : undefined} onClick={() => navigate(n.to)}>
          <Icon name={n.icon} size={18} />
          <span className="grow">{n.label}</span>
          {n.kind === 'home' && needs > 0 && <span className="lv-badge">{needs}</span>}
          {n.kind === 'conversas' && unread > 0 && <span className="lv-badge">{unread}</span>}
        </button>,
        ...(n.kind === 'pedidos' ? [<RecentRequests key="recent" on={view?.kind === 'conversation' ? view.id : undefined} />] : [])
      ])}
      <div className="lv-side__head">{L('ui.leve.leve.yourTeam')}</div>
      {/* Only the team scrolls: with many colleagues the pages above and what is under the list
          (someone new, Pessoas, Ajustes) stay where they are. */}
      <div className="lv-side__team">
        {agents.map((a) => (
          <TeamRow key={a.id} agent={a} on={(view?.kind === 'agent' && view.id === a.id) || whose === a.id} />
        ))}
      </div>
      {team ? (
        <button className={`lv-nav lv-nav--add ${at(['time', 'new-agent', 'store']) ? 'is-on' : ''}`} aria-current={at(['time']) ? 'page' : undefined} onClick={() => navigate({ kind: 'time' })}>
          <span className="lv-add lv-add--all" aria-hidden>
            <Icon name="plus" size={13} />
          </span>
          <span className="grow">{L('ui.leve.leve.wholeTeam')}</span>
          <span className="lv-nav__n">{all.length}</span>
        </button>
      ) : (
        <button className={`lv-nav lv-nav--add ${at(['new-agent', 'store']) ? 'is-on' : ''}`} onClick={() => navigate({ kind: 'new-agent' })}>
          <span className="lv-add" aria-hidden>
            <Icon name="plus" size={13} />
          </span>
          <span>{L('ui.leve.leve.someoneNew')}</span>
        </button>
      )}
      <span className="grow" />
      <NewVersionCard />
      {team && (
        <button className={`lv-nav ${at(['pessoas']) ? 'is-on' : ''}`} aria-current={at(['pessoas']) ? 'page' : undefined} onClick={() => navigate({ kind: 'pessoas' })}>
          <Icon name="users" size={18} />
          <span className="grow">{L('ui.leve.leve.people')}</span>
          {joined && <span className="lv-dot lv-dot--new" role="img" aria-label={L('ui.leve.leve.someoneJustJoined')} />}
        </button>
      )}
      <button className={`lv-nav ${at(['settings', 'vault', 'usage', 'connectors']) ? 'is-on' : ''}`} onClick={() => navigate({ kind: 'settings' })}>
        <Icon name="sun" size={18} />
        <span>{L('ui.leve.leve.settings')}</span>
      </button>
    </nav>
  )
}

// Under "Pedidos ao Tuca": a new one, always, and the last three asked (once there is one), each a click
// from its conversation; the whole list is the Pedidos page.
const RECENT = 3
function RecentRequests({ on }: { on: string | undefined }): ReactNode {
  const now = useNow()
  // Only the ones with a request in them: the Tuca's empty new conversation isn't one yet.
  const key = useStore((s) =>
    JSON.stringify(
      tucaConversations(s)
        .filter((c) => c.title || (s.messages[c.id] ?? []).some((m) => m.author.kind === 'person'))
        .slice(0, RECENT)
        .map((c) => [c.id, tucaTitle(s, c), lastSaid(s, c)])
    )
  )
  const recent = JSON.parse(key) as [string, string, number][]
  return (
    <div className="lv-side__asks" role="group" aria-label={L('ui.leve.leve.recentRequests')}>
      <button className="lv-sub lv-sub--new" onClick={newRequest}>
        {L('ui.leve.leve.newRequest')}
      </button>
      {recent.map(([id, title, at]) => (
        <button key={id} className={`lv-sub ${on === id ? 'is-on' : ''}`} aria-current={on === id ? 'page' : undefined} onClick={() => navigate({ kind: 'conversation', id })}>
          <span className="grow">{title}</span>
          {at > 0 && <span className="lv-sub__at">{shortAgo(at, now)}</span>}
        </button>
      ))}
      {recent.length > 0 && (
        <button className="lv-sub lv-sub--all" onClick={() => navigate({ kind: 'pedidos' })}>
          {L('ui.leve.leve.seeAll')}
        </button>
      )}
    </div>
  )
}

function TeamRow({ agent, on }: { agent: Agent; on: boolean }): ReactNode {
  return (
    <button className={`lv-nav lv-nav--agent ${on ? 'is-on' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => chatWith(agent.id)}>
      <AgentAvatar agent={agent} size={28} />
      <span className="grow lv-nav__who">
        <b>{agent.name}</b>
        {isStudying(agent) ? <small className="lv-nav__studying">{L('ui.leve.specialist.studying')}</small> : agent.role && <small>{agent.role}</small>}
      </span>
    </button>
  )
}

// ---------- pieces the pages share ----------

export function Back({ to, label }: { to: View; label: string }): ReactNode {
  return (
    <button className="lv-back" onClick={() => navigate(to)}>
      <Icon name="chevronBack" size={15} /> {label}
    </button>
  )
}

export function PageHead({ title, lead, kicker, right }: { title: string; lead?: string; kicker?: string; right?: ReactNode }): ReactNode {
  return (
    <header className="lv-head">
      <div className="grow">
        {kicker && <span className="lv-kicker">{kicker}</span>}
        <h1 className="lv-title">{title}</h1>
        {lead && <p className="lv-lead">{lead}</p>}
      </div>
      {right}
    </header>
  )
}

export function Tabs<T extends string>({ tabs, on, pick }: { tabs: { id: T; label: string }[]; on: T; pick: (id: T) => void }): ReactNode {
  return (
    <div className="lv-tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={on === t.id} className={on === t.id ? 'is-on' : ''} onClick={() => pick(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}
