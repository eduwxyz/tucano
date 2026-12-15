// The Loja's home: one kind at a time (agents or teams), its featured item as a large dark cover,
// then every item of that kind as a card. Everything here comes from the catalog (src/shared/store.ts).
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { STORE, storeItems, type StoreItem } from '../../../../shared/store'
import { amAdmin, makeWithTuca, navigate, useStore, type View } from '../../store'
import { openFeedback } from '../Feedback'
import { Icon } from '../ui'
import { askToPublish, MineShelf, showStoreRules, StoreMenu, useMine } from './Community'
import { Badges, Byline, Lineup, Card } from './parts'
import { featuredOf } from './words'

// 'mine': the person's own publications, for an admin signed in who has published something.
export type StoreTab = 'agents' | 'teams' | 'mine'
const TABS: readonly StoreTab[] = ['agents', 'teams', 'mine']
const kindOf = (tab: StoreTab): StoreItem['kind'] => (tab === 'teams' ? 'team' : 'agent')
const open = (item: StoreItem): void => navigate({ kind: 'store', item: item.id })

// `back`: where Leve came from (its sidebar has no Loja of its own).
// The two kinds behind a filter only when both have items: with one kind, it shows alone, and an address
// that asks for the empty kind gets the one there is.
export function StoreHome({ tab: asked, back }: { tab: StoreTab; back?: { to: View; label: string } }): ReactNode {
  const admin = useStore(amAdmin) // publishing is an admin's, as the menu is
  const mine = useMine(admin)
  const kinds = TABS.filter((t) => (t === 'mine' ? admin && ((mine.items?.length ?? 0) > 0 || asked === 'mine') : storeItems(kindOf(t)).length > 0))
  const tab = kinds.includes(asked) ? asked : (kinds[0] ?? asked)
  const filter = kinds.length > 1
  const items = tab === 'mine' ? [] : storeItems(kindOf(tab))
  const featured = featuredOf(items)
  // An item alone is its large cover: the same one again as a card under it would only repeat it.
  const cards = items.length > 1 ? items : []
  const label = (t: StoreTab): string => (t === 'agents' ? L('ui.store.home.agents') : t === 'teams' ? L('ui.store.home.teams') : L('ui.store.home.mine'))
  const count = (t: StoreTab): number => (t === 'mine' ? (mine.items?.length ?? 0) : storeItems(kindOf(t)).length)
  // Arrows walk the two, as in any tab list.
  const keys = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const next = kinds[(kinds.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + kinds.length) % kinds.length]!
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
          <div className="lj-seg" role="tablist" aria-label={L('ui.store.home.whatToShow')} onKeyDown={keys} style={{ '--n': kinds.length, '--i': Math.max(0, kinds.indexOf(tab)) } as CSSProperties}>
            {kinds.map((t) => (
              <button key={t} type="button" role="tab" id={`lj-tab-${t}`} aria-selected={t === tab} aria-controls="lj-shelf" tabIndex={t === tab ? 0 : -1} className={`lj-seg__b ${t === tab ? 'is-on' : ''}`} onClick={() => navigate({ kind: 'store', tab: t })}>
                {label(t)}
                {(t !== 'mine' || mine.items) && <small>{count(t)}</small>}
              </button>
            ))}
          </div>
        )}
        <span className="lj-hint">
          {tab === 'agents'
            ? L('ui.store.home.eachOneArrivesKnowingHow')
            : tab === 'teams'
            ? L('ui.store.home.severalAgentsThatAlready')
            : L('ui.store.home.whatYouPublishedWhereItStands')}
        </span>
      </div>

      <div key={tab} className="lj-shelf" id="lj-shelf" {...(filter ? { role: 'tabpanel', 'aria-labelledby': `lj-tab-${tab}` } : {})}>
        {tab === 'mine' && <MineShelf {...mine} />}
        {featured && <Featured item={featured} />}
        {tab === 'mine' ? null : cards.length > 0 ? (
          <div className={tab === 'teams' ? 'lj-grid' : 'lj-grid lj-grid--solo'}>
            {cards.map((item) => (
              <Card key={item.id} item={item} onOpen={() => open(item)} />
            ))}
          </div>
        ) : (
          !featured && <p className="lj-quiet">{L('ui.store.home.nothingHereYet')}</p>
        )}
      </div>

      {admin && tab !== 'mine' && (
        <section className="lj-share">
          <div>
            <h2>{L('ui.store.home.madeAnAgentThatSolvesAProblem')}</h2>
            <p>{L('ui.store.home.publishItInTheStoreForOther')}</p>
          </div>
          <div className="lj-share__do">
            <button type="button" className="btn btn--primary" onClick={() => askToPublish()}>{L('ui.store.home.publishInTheStore')}</button>
            <button type="button" className="lj-link" onClick={showStoreRules}>{L('ui.store.home.readTheRules')}</button>
          </div>
        </section>
      )}

      {tab !== 'mine' && <p className="lj-more">
        {L('ui.store.home.didntFindWhatYouNeed')}
        <button type="button" className="lj-link" onClick={() => void openFeedback()}>
          {L('ui.store.home.askForAnAgentOrATeam')}
        </button>
        {L('ui.store.home.or')}
        <button type="button" className="lj-link" onClick={makeWithTuca}>
          {L('ui.store.home.buildYourOwnWithTuca')}
        </button>
        .
      </p>}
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
        <Byline item={item} />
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
