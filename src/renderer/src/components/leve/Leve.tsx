// Leve: the simple face of the Tucano (settings.viewMode 'leve'). The same agents, conversations,
// routines and files as Completo, without channels, models or tools: a short sidebar (Início,
// Pedidos ao Tuca, O que foi feito, Meus arquivos, the team, Ajustes) and pages that say things
// the way a person who isn't technical would.
import { useEffect, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { isTeam, type Agent } from '../../../../shared/types'
import { makeWithTuca, navigate, setNav, useStore, type View } from '../../store'
import { AgentAvatar, Icon, MeAvatar, type IconName } from '../ui'
import { Dialogs } from '../Dialogs'
import { Lightbox } from '../Lightbox'
import { CoreDown, Toasts } from '../Toast'
import { NameModal } from '../People'
import { VaultPage } from '../Vault'
import { UsagePage } from '../Usage'
import { ConnectorsPage } from '../Pages'
import { Home } from './Home'
import { Requests, LeveConversation } from './Chat'
import { Done } from './Done'
import { Files } from './Files'
import { Colleague } from './Colleague'
import { Decide } from './Decide'
import { LeveSettings } from './LeveSettings'
import { useNeeds } from './hooks'

export function LeveApp(): ReactNode {
  const view = useStore((s) => s.view)
  const navOpen = useStore((s) => s.navOpen)
  return (
    <div className={`app lv ${navOpen ? 'is-nav-open' : ''}`}>
      <button className="mobile-nav" aria-label={L('Abrir o menu', 'Open the menu')} onClick={() => setNav(true)}>
        <Icon name="menu" size={18} />
      </button>
      <div className="nav-shade" onClick={() => setNav(false)} />
      <LeveSidebar />
      <main className="lv-main">{view && <LevePage view={view} />}</main>
      <Dialogs />
      <NameModal />
      <Lightbox />
      <Toasts />
      <CoreDown />
    </div>
  )
}

// Each screen of the app, as Leve shows it. Completo's screens that Leve has no face for land
// on Início; a few (logins, usage, connectors) open inside Leve's frame as they are.
function LevePage({ view }: { view: View }): ReactNode {
  switch (view.kind) {
    case 'pedidos':
      return <Requests />
    case 'conversation':
      return <LeveConversation key={view.id} id={view.id} focus={view.message} />
    case 'feito':
      return <Done tab={view.tab ?? 'feito'} />
    case 'routines':
      return <Done tab="rotinas" />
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
      return <Colleague key={view.id} id={view.id} />
    case 'decide':
      return <Decide key={view.id} id={view.id} />
    case 'new-agent':
      return <MakeAgent />
    case 'settings':
      return <LeveSettings />
    case 'vault':
      return (
        <Frame title={L('Logins guardados', 'Saved logins')}>
          <VaultPage tab={view.tab ?? 'logins'} />
        </Frame>
      )
    case 'usage':
      return (
        <Frame title={L('Uso', 'Usage')}>
          <UsagePage />
        </Frame>
      )
    case 'connectors':
      return (
        <Frame title={L('Serviços', 'Services')}>
          <ConnectorsPage />
        </Frame>
      )
    default:
      return <Home />
  }
}

// Someone new for the team: the Tuca makes them, as in Completo.
function MakeAgent(): ReactNode {
  useEffect(() => makeWithTuca(), [])
  return null
}

// A Completo page inside Leve: a way back to Ajustes over it.
function Frame({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <div className="lv-frame">
      <Back to={{ kind: 'settings' }} label={L('Ajustes', 'Settings')} />
      <h1 className="sr-only">{title}</h1>
      <div className="lv-frame__body">{children}</div>
    </div>
  )
}

// ---------- the sidebar ----------

const NAV = (): { kind: View['kind']; label: string; icon: IconName; to: View; also: View['kind'][] }[] => [
  { kind: 'home', label: L('Início', 'Home'), icon: 'board', to: { kind: 'home' }, also: ['approvals', 'decide'] },
  { kind: 'pedidos', label: L('Pedidos ao Tuca', 'Requests to Tuca'), icon: 'thread', to: { kind: 'pedidos' }, also: ['conversation'] },
  { kind: 'feito', label: L('O que foi feito', 'What was done'), icon: 'report', to: { kind: 'feito' }, also: ['routines', 'report'] },
  { kind: 'arquivos', label: L('Meus arquivos', 'My files'), icon: 'folder', to: { kind: 'arquivos' }, also: ['documents', 'memory', 'wiki'] }
]

function LeveSidebar(): ReactNode {
  const view = useStore((s) => s.view)
  const agents = useStore((s) => s.agents.filter(isTeam))
  const me = useStore((s) => s.me)
  const place = useStore((s) => s.settings.workspaceLabel || L('Meu Tucano', 'My Tucano'))
  const needs = useNeeds().length
  const at = (kinds: View['kind'][]): boolean => !!view && kinds.includes(view.kind)
  return (
    <nav className="lv-side" aria-label={L('Principal', 'Main')}>
      <div className="sidebar__drag" />
      <div className="lv-side__place">
        <span className="lv-side__mark">{place.trim().charAt(0).toUpperCase() || 'T'}</span>
        <span className="lv-side__name">{place}</span>
      </div>
      {NAV().map((n) => (
        <button key={n.kind} className={`lv-nav ${at([n.kind, ...n.also]) ? 'is-on' : ''}`} aria-current={at([n.kind, ...n.also]) ? 'page' : undefined} onClick={() => navigate(n.to)}>
          <Icon name={n.icon} size={17} />
          <span className="grow">{n.label}</span>
          {n.kind === 'home' && needs > 0 && <span className="lv-badge">{needs}</span>}
        </button>
      ))}
      <div className="lv-side__head">{L('Seu time', 'Your team')}</div>
      {agents.map((a) => (
        <TeamRow key={a.id} agent={a} on={view?.kind === 'agent' && view.id === a.id} />
      ))}
      <button className="lv-nav lv-nav--add" onClick={() => makeWithTuca()}>
        <span className="lv-add" aria-hidden>
          <Icon name="plus" size={13} />
        </span>
        <span>{L('Alguém novo', 'Someone new')}</span>
      </button>
      <span className="grow" />
      <button className={`lv-nav ${at(['settings', 'vault', 'usage', 'connectors']) ? 'is-on' : ''}`} onClick={() => navigate({ kind: 'settings' })}>
        <Icon name="gear" size={17} />
        <span>{L('Ajustes', 'Settings')}</span>
      </button>
      <div className="lv-side__me">
        <MeAvatar initials={me.initials} size={28} />
        <span>{me.name}</span>
      </div>
    </nav>
  )
}

function TeamRow({ agent, on }: { agent: Agent; on: boolean }): ReactNode {
  return (
    <button className={`lv-nav lv-nav--agent ${on ? 'is-on' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => navigate({ kind: 'agent', id: agent.id })}>
      <AgentAvatar agent={agent} size={26} still />
      <span className="lv-nav__who">
        <span>{agent.name}</span>
        {agent.role && <span className="lv-nav__role">{agent.role}</span>}
      </span>
    </button>
  )
}

// ---------- pieces the pages share ----------

export function Back({ to, label }: { to: View; label: string }): ReactNode {
  return (
    <button className="lv-back" onClick={() => navigate(to)}>
      <Icon name="back" size={15} /> {label}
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
