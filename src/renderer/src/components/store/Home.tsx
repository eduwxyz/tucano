// The Loja's home: one kind at a time (agents or teams), its featured item as a large dark cover,
// then every item of that kind as a card. Everything here comes from the catalog (src/shared/store.ts).
import type { KeyboardEvent, ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { STORE, storeItems, type StoreItem } from '../../../../shared/store'
import { makeWithTuca, navigate, type View } from '../../store'
import { openFeedback } from '../Feedback'
import { Icon } from '../ui'
import { StoreMenu } from './Community'
import { Badges, Lineup, Card } from './parts'
import { featuredOf } from './words'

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
  const label = (t: StoreTab): string => (t === 'agents' ? L('ui.store.home.agents') : L('ui.store.home.teams'))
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
        <div className="lj-heading">
          <h1 className="lj-h1">{L('ui.store.home.store')}</h1>
          <StoreMenu />
        </div>
        <p className="lj-sub">{STORE.some((i) => i.official === false) ? L('ui.store.community.intro') : L('ui.store.home.readyMadeAgentsAndTeamsMade')}</p>
      </header>

      <div className="lj-filter">
        {filter && (
          <div className="lj-seg" role="tablist" aria-label={L('ui.store.home.whatToShow')} onKeyDown={keys}>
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
            ? L('ui.store.home.eachOneArrivesKnowingHow')
            : L('ui.store.home.severalAgentsThatAlready')}
        </span>
      </div>

      <div key={tab} className="lj-shelf" id="lj-shelf" {...(filter ? { role: 'tabpanel', 'aria-labelledby': `lj-tab-${tab}` } : {})}>
        {featured && <Featured item={featured} />}
        {cards.length > 0 ? (
          <div className={tab === 'teams' ? 'lj-grid' : 'lj-grid lj-grid--solo'}>
            {cards.map((item) => (
              <Card key={item.id} item={item} onOpen={() => open(item)} />
            ))}
          </div>
        ) : (
          !featured && <p className="lj-quiet">{L('ui.store.home.nothingHereYet')}</p>
        )}
      </div>

      <p className="lj-more">
        {L('ui.store.home.didntFindWhatYouNeed')}
        <button type="button" className="lj-link" onClick={() => void openFeedback()}>
          {L('ui.store.home.askForAnAgentOrATeam')}
        </button>
        {L('ui.store.home.or')}
        <button type="button" className="lj-link" onClick={makeWithTuca}>
          {L('ui.store.home.buildYourOwnWithTuca')}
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
        <span className="lj-cover__eyebrow">{item.featured ? (team ? L('ui.store.home.featuredTeamTitle', { title: item.title() }) : L('ui.store.home.featuredAgent')) : item.title()}</span>
        <h2 className="lj-cover__title">{item.headline()}</h2>
        <p className="lj-cover__text">{item.pitch()}</p>
        <Badges item={item} />
        <button type="button" className="lj-cta lj-cta--beak lj-stretch" onClick={() => open(item)}>
          {team ? L('ui.store.home.seeTheTeam') : L('ui.store.home.seeName', { name: item.agents[0]?.name ?? '' })}
          <Icon name="forward" size={16} />
        </button>
      </div>
      <Lineup agents={item.agents} size={team ? 84 : 128} />
    </section>
  )
}
