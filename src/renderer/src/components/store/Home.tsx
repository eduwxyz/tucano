// The Loja's home: one kind at a time (agents or teams), its featured item as a large dark cover,
// then every item of that kind as a card. Everything here comes from the catalog (src/shared/store.ts).
import type { KeyboardEvent, ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { storeItems, type StoreItem } from '../../../../shared/store'
import { makeWithTuca, navigate, type View } from '../../store'
import { openFeedback } from '../Feedback'
import { Icon } from '../ui'
import { Lineup, Peek } from './parts'
import { agentsCount, featuredOf, routinesCount, routinesOf, worksWith } from './words'

export type StoreTab = 'agents' | 'teams'
const TABS: readonly StoreTab[] = ['agents', 'teams']
const kindOf = (tab: StoreTab): StoreItem['kind'] => (tab === 'teams' ? 'team' : 'agent')
const open = (item: StoreItem): void => navigate({ kind: 'store', item: item.id })

// `back`: where Leve came from (its sidebar has no Loja of its own).
// The two kinds behind a filter only when both have items: with one kind, it shows alone, and an address
// that asks for the empty kind gets the one there is.
export function StoreHome({ tab: asked, back }: { tab: StoreTab; back?: { to: View; label: string } }): ReactNode {
  const kinds = TABS.filter((t) => storeItems(kindOf(t)).length > 0)
  const tab = kinds.includes(asked) ? asked : (kinds[0] ?? asked)
  const filter = kinds.length > 1
  const items = storeItems(kindOf(tab))
  const featured = featuredOf(items)
  // An item alone is its large cover: the same one again as a card under it would only repeat it.
  const cards = items.length > 1 ? items : []
  const label = (t: StoreTab): string => (t === 'agents' ? L('Agentes', 'Agents') : L('Times', 'Teams'))
  // Arrows walk the two, as in any tab list.
  const keys = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const next = TABS[(TABS.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]!
    e.preventDefault()
    navigate({ kind: 'store', tab: next })
    requestAnimationFrame(() => document.getElementById(`lj-tab-${next}`)?.focus())
  }
  return (
    <div className="lj-page lj-home">
      {back && (
        <button type="button" className="lj-crumb" onClick={() => navigate(back.to)}>
          <Icon name="chevronBack" size={14} />
          {back.label}
        </button>
      )}
      <header className="lj-head">
        <h1 className="lj-h1">{L('Loja', 'Store')}</h1>
        <p className="lj-sub">{L('Agentes e times prontos, feitos pelo Tucano. Você revisa antes de criar, e o que eles mandam pra outra pessoa pede o seu ok.', 'Ready-made agents and teams, made by Tucano. You review before creating, and what they send to someone else asks for your OK.')}</p>
      </header>

      <div className="lj-filter">
        {filter && (
          <div className="lj-seg" role="tablist" aria-label={L('O que mostrar', 'What to show')} onKeyDown={keys}>
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" id={`lj-tab-${t}`} aria-selected={t === tab} aria-controls="lj-shelf" tabIndex={t === tab ? 0 : -1} className={`lj-seg__b ${t === tab ? 'is-on' : ''}`} onClick={() => navigate({ kind: 'store', tab: t })}>
                {label(t)}
                <small>{storeItems(kindOf(t)).length}</small>
              </button>
            ))}
          </div>
        )}
        <span className="lj-hint">
          {tab === 'agents'
            ? L('Cada um chega sabendo fazer um trabalho. Bom pra começar pequeno.', 'Each one arrives knowing how to do one job. Good for starting small.')
            : L('Vários agentes que já trabalham juntos. Dá pra levar o time inteiro ou só um deles.', 'Several agents that already work together. You can take the whole team or just one of them.')}
        </span>
      </div>

      <div className="lj-shelf" id="lj-shelf" {...(filter ? { role: 'tabpanel', 'aria-labelledby': `lj-tab-${tab}` } : {})}>
        {featured && <Featured item={featured} />}
        {cards.length > 0 ? (
          <div className={tab === 'teams' ? 'lj-grid' : 'lj-grid lj-grid--solo'}>
            {cards.map((item) => (
              <Card key={item.id} item={item} />
            ))}
          </div>
        ) : (
          !featured && <p className="lj-quiet">{L('Nada por aqui ainda.', 'Nothing here yet.')}</p>
        )}
      </div>

      <p className="lj-more">
        {L('Não achou o que precisa? ', "Didn't find what you need? ")}
        <button type="button" className="lj-link" onClick={() => void openFeedback()}>
          {L('Peça um agente ou um time', 'Ask for an agent or a team')}
        </button>
        {L(', ou ', ', or ')}
        <button type="button" className="lj-link" onClick={makeWithTuca}>
          {L('monte o seu com o Tuca', 'build your own with Tuca')}
        </button>
        .
      </p>
    </div>
  )
}

// The whole cover opens the item: the button's own area is stretched over it (store.css, lj-stretch).
function Featured({ item }: { item: StoreItem }): ReactNode {
  const team = item.kind === 'team'
  return (
    <section className="lj-cover lj-t-ink lj-feature">
      <div className="lj-feature__text">
        <span className="lj-cover__eyebrow">{team ? L(`Time em destaque · ${item.title()}`, `Featured team · ${item.title()}`) : L('Agente em destaque', 'Featured agent')}</span>
        <h2 className="lj-cover__title">{item.headline()}</h2>
        <p className="lj-cover__text">{item.about()}</p>
        <button type="button" className="lj-cta lj-cta--beak lj-stretch" onClick={() => open(item)}>
          {team ? L('Ver o time', 'See the team') : L(`Ver ${item.agents[0]?.name ?? ''}`, `See ${item.agents[0]?.name ?? ''}`)}
          <Icon name="forward" size={16} />
        </button>
      </div>
      <Lineup agents={item.agents} size={team ? 84 : 128} />
    </section>
  )
}

// A team's card says how many come and how many routines; an agent's, its routines and what it works with.
function Card({ item }: { item: StoreItem }): ReactNode {
  const team = item.kind === 'team'
  const solo = item.agents[0]
  const routines = routinesOf(item.agents)
  const meta = team ? [agentsCount(item.agents.length), ...(routines ? [routinesCount(routines)] : [])] : [[routines ? routinesCount(routines) : '', solo ? worksWith(solo) : ''].filter(Boolean).join(' · ')].filter(Boolean)
  return (
    <article className={`lj-card ${team ? '' : 'lj-card--solo'}`}>
      <div className={`lj-cover lj-t-${item.tint}`}>
        <span className="lj-cover__title">{item.title()}</span>
        <Peek agents={item.agents} size={team ? undefined : 68} />
      </div>
      <div className="lj-card__body">
        <h3>
          <button type="button" className="lj-stretch" onClick={() => open(item)}>
            {team ? item.headline() : (solo?.name ?? item.title())}
          </button>
        </h3>
        <p>{item.pitch()}</p>
        {/* The price keeps its place at the end of the first line: what comes before it wraps under itself. */}
        <div className="lj-card__meta">
          <span className="lj-card__facts">
            {meta.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </span>
          <span className="lj-card__free">{L('Gratuito', 'Free')}</span>
        </div>
      </div>
    </article>
  )
}
