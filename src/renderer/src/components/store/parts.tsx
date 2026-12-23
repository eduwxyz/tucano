// The pieces the store's pages share: an agent's face as the app draws it, the team lined up with
// name tags (a cover's "photo"), and the icon of what an agent needs connected.
import type { CSSProperties, ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { StoreAgent, StoreItem, StoreService } from '../../../../shared/store'
import { agentsCount, routinesCount, routinesOf, worksWith } from './words'
import { AgentAvatar, Icon, type IconName } from '../ui'
import { NETWORK_NAMES, NETWORKS, linkOf } from '../../../../shared/social'
import { FELT_LOOK } from '../../../../shared/felt'
import { openExternal } from '../../store'
import { SocialMark } from './Social'

// The app's own face (ui.tsx), so a store agent looks like the agent it becomes. `--lj-s` lets the
// shade under it grow with the face: the app's is drawn for small ones.
export function Face({ agent, size, still }: { agent: Pick<StoreAgent, 'name' | 'color'>; size: number; still?: boolean }): ReactNode {
  return (
    <span className="lj-face" style={{ '--lj-s': `${size}px` } as CSSProperties}>
      <AgentAvatar agent={{ name: agent.name, color: agent.color, ...FELT_LOOK }} size={size} still={still} />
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

const SERVICE_ICON: Record<StoreService, IconName> = { email: 'mail', calendar: 'calendar', files: 'folder', sheets: 'grid', code: 'code', vulnerabilities: 'shield' }
export function ServiceIcon({ service }: { service: StoreService }): ReactNode {
  return (
    <span className="lj-svc__ic" aria-hidden="true">
      <Icon name={SERVICE_ICON[service]} size={18} />
    </span>
  )
}

export function Badges({ item }: { item: StoreItem }): ReactNode {
  return (
    <div className="lj-badges">
      <b>{item.official === false ? L('ui.store.community.community') : L('ui.store.community.official')}</b>
      {item.verified && <span><Icon name="check" size={13} /> {L('ui.store.community.verified')}</span>}
      {item.featured && <span>{L('ui.store.community.featured')}</span>}
      {!!item.installs && <span>{L('ui.store.community.installs', { n: item.installs })}</span>}
    </div>
  )
}

// Who made it, on a line of its own. `social`: with the author's networks, each opening their profile (the
// card itself opens the item, so only the item's page has them).
export function Byline({ item, social }: { item: StoreItem; social?: boolean }): ReactNode {
  if (!item.author) return null
  const links = social ? NETWORKS.filter((n) => item.authorLinks?.[n]) : []
  return (
    <p className="lj-byline">
      <span>{L('ui.store.community.by', { name: item.author })}</span>
      {links.map((n) => (
        <button key={n} type="button" className="lj-social" title={`${NETWORK_NAMES[n]} · ${item.authorLinks![n]}`}
          aria-label={L('ui.store.parts.authorOnNetworknames', { author: item.author, networkNames: NETWORK_NAMES[n] })}
          onClick={() => openExternal(linkOf(n, item.authorLinks![n]!))}>
          <SocialMark network={n} size={15} />
        </button>
      ))}
    </p>
  )
}

export const accessLabel = (level: 'read' | 'read_write'): string => level === 'read' ? L('ui.pages.readOnly') : L('ui.pages.readAndWrite')

export function Card({ item, onOpen }: { item: StoreItem; onOpen?: () => void }): ReactNode {
  const team = item.kind === 'team'
  const solo = item.agents[0]
  // An agent is named by its name, a team by what it delivers: the same for Tucano's items and the community's.
  const heading = team ? item.headline() : (solo?.name ?? item.title())
  const routines = routinesOf(item.agents)
  const meta = team ? [agentsCount(item.agents.length), ...(routines ? [routinesCount(routines)] : [])] : [[routines ? routinesCount(routines) : '', solo ? worksWith(solo) : ''].filter(Boolean).join(' · ')].filter(Boolean)
  return (
    <article className={`lj-card ${team ? '' : 'lj-card--solo'}`}>
      <div className={`lj-cover lj-t-${item.tint}`}>
        <span className="lj-cover__title" key={item.title()}>{item.title()}</span>
        <Peek agents={item.agents} size={team ? undefined : 68} />
      </div>
      <div className="lj-card__body">
        <h3 key={heading}>
          {onOpen ? <button type="button" className="lj-stretch" onClick={onOpen}>{heading}</button> : heading}
        </h3>
        <p key={item.pitch()}>{item.pitch()}</p>
        <Byline item={item} />
        <Badges item={item} />
        {/* The price keeps its place at the end of the first line: what comes before it wraps under itself. */}
        <div className="lj-card__meta">
          <span className="lj-card__facts">
            {meta.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </span>
          <span className="lj-card__free">{L('ui.store.home.free')}</span>
        </div>
      </div>
    </article>
  )
}

export function ItemCover({ item, children }: { item: StoreItem; children?: ReactNode }): ReactNode {
  const team = item.kind === 'team'
  return (
    <section className={`lj-cover lj-t-${item.tint} lj-hero`}>
      <div className="lj-hero__text">
        <span className="lj-cover__eyebrow">{item.official === false
          ? (team ? L('ui.store.community.team', { title: item.title() }) : L('ui.store.community.agent', { title: item.title() }))
          : (team ? L('ui.store.item.titleOfficialTucanoTeam', { title: item.title() }) : L('ui.store.item.agentMadeByTucano'))}</span>
        <h1 className="lj-cover__title">{item.headline()}</h1>
        <p className="lj-cover__text">{item.about()}</p>
        <Byline item={item} social />
        <Badges item={item} />
        {children}
      </div>
      <Lineup agents={item.agents} size={children ? (team ? 92 : 148) : 48} />
    </section>
  )
}
