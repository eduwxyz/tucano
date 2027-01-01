// The Connectors page's grid: what's added, then what's ready to add, by category. One click signs
// in through the browser (or needs no sign-in); a service that asks a few things first (its address,
// a token) asks them in a window; anything else goes in by hand, with "Adicionar personalizado".
// Google's and Slack's sign in with an app the person makes once, which the first Connect walks them through.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import { CATALOG, catalogInput, CATEGORIES, entryOf, isBuiltin, MS365_VERSION, ownAppGuide, searchCatalog, type AppProvider, type CatalogCategory, type CatalogEntry } from '../../../shared/connector-catalog'
import { LOGOS } from '../connector-logos'
import { iconFromFile, imageFromClipboard } from '../connector-icon'
import { CONNECT_ACCOUNT, addConnector, addGitHubConnector, setMyConnectorGitHub, agentById, authorizeConnector, connectMyAccount, decideApproval, disconnectMyAccount, isPersonal, myAccountOn, openExternal, ownApp, personName, setConnectorIcon, setMyConnectorToken, setOwnApp, sharesConnectors, toast, useStore, type Approval, type Connector } from '../store'
import { ownClick } from '../repeat-click'
import { confirmDialog } from './Dialogs'
import { GitHubSignIn } from './GitHubSignIn'
import { Modal } from './Modal'
import { Icon, time } from './ui'

// A light brand color takes a dark mark, so every tile reads in both themes.
const light = (hex: string): boolean => {
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.6
}

// Brands without a mark in Simple Icons, or with only a wordmark: their initial, on their color.
const OWN_COLOR: Record<string, string> = { jam: 'FF2D55', monday: '6161FF', granola: '3F6212', canva: '00C4CC', context7: '0F172A', exa: '1F40ED', keenable: '005CFF', logbrew: 'F9BC13', monid: '0016D7', '1password': '0572EC', aave: 'B6509E', coinbase: '0052FF', zapier: 'FF4F00', composio: '1A1A1A', 'azure-devops': '0078D4', cloudwatch: 'E7157B', outlook: '0078D4', 'microsoft-365': 'D83B01' }

export function CatalogLogo({ entry, size = 36 }: { entry: CatalogEntry; size?: number }): ReactNode {
  const logo = LOGOS[entry.id]
  const hex = logo?.hex ?? OWN_COLOR[entry.id] ?? '64748B'
  const ink = light(hex) ? 'var(--on-light)' : 'var(--on-solid)'
  return (
    <span className="catalog__logo" style={{ width: size, height: size, background: `#${hex}`, color: ink }} aria-hidden>
      {logo ? (
        <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56} fill="currentColor">
          <path d={logo.path} />
        </svg>
      ) : (
        <b style={{ fontSize: size * 0.44 }}>{entry.name[0]}</b>
      )}
    </span>
  )
}

// The tile a connector wears: the picture set on it, else the store's mark when it is a service the
// store knows, else the icon of its kind — a terminal for a server that runs here, a globe for one on
// the network. That last one is what a server added by hand wore before it could have a picture.
export function ConnectorTile({ c, size = 36 }: { c: Pick<Connector, 'kind' | 'url' | 'command' | 'args' | 'icon'>; size?: number }): ReactNode {
  if (c.icon) {
    return (
      <span className="catalog__logo catalog__logo--pic" style={{ width: size, height: size }} aria-hidden>
        <img src={c.icon} alt="" width={size} height={size} />
      </span>
    )
  }
  const entry = entryOf(c)
  if (entry) return <CatalogLogo entry={entry} size={size} />
  return (
    <span className="catalog__logo catalog__logo--own" style={{ width: size, height: size }} aria-hidden>
      <Icon name={c.kind === 'stdio' ? 'terminal' : 'globe'} size={Math.round(size * 0.5)} />
    </span>
  )
}

// The picture a connector wears, changed where the connector is: pick an image from this computer, see
// it on the tile, or take it away and go back to the store's mark. The image is shrunk to 128 px and
// kept in the database, so a backup carries it.
export function ConnectorIconPicker({ c }: { c: Connector }): ReactNode {
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const save = async (value: Promise<string> | string): Promise<void> => {
    setBusy(true)
    try {
      await setConnectorIcon(c.id, await value)
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : L('ui.connectorStore.iCouldntUseThatImage'))
    } finally {
      setBusy(false)
    }
  }
  // A picture copied anywhere else and pasted here: the same shrink-and-keep path as a picked file,
  // so the clipboard is only another way in, never another kind of icon.
  const paste = async (file: File | null): Promise<void> => {
    if (!file) return toast(L('ui.connectorStore.thereIsNoImageOnTheClipboard'))
    await save(iconFromFile(file))
  }
  return (
    <div
      className="row connector-modal__icon"
      onPaste={(e) => {
        const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))
        const file = item?.getAsFile()
        if (file) {
          e.preventDefault()
          void paste(file)
        }
      }}
    >
      <ConnectorTile c={c} size={30} />
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        hidden
        onChange={(e) => {
          const picked = e.target.files?.[0]
          e.target.value = '' // the same file again still counts as a choice
          if (picked) void save(iconFromFile(picked))
        }}
      />
      <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => file.current?.click()}>
        {L('ui.connectorStore.chooseImage')}
      </button>
      <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void imageFromClipboard().then(paste)}>
        {L('ui.connectorStore.pasteImage')}
      </button>
      {c.icon && (
        <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void save('')}>
          {L('ui.connectorStore.useTheDefault')}
        </button>
      )}
      <span className="muted small grow">
        {L('ui.connectorStore.pngJpegWebpGifOrSvgPicked')}
      </span>
    </div>
  )
}

type Status = Record<Connector['status'], { label: string; tone: string }>

// The connectors added, on top (with their state; a click opens them), then the ones ready to add, by
// category, without those already added. The search looks through both.
// `query`: what the search starts with (the introduction opens it on the connector its agent could use).
export function ConnectorGrid({ status, onManage, query: initial = '' }: { status: Status; onManage: (id: string) => void; query?: string }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const users = useStore((s) => s.agents)
  const [query, setQuery] = useState(initial)
  const { apps, busy, error, connect, personal, several, dialogs, setAppSetup } = useCatalogConnect(onManage)
  const google = apps.google
  const words = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const mine = connectors.filter((c) => !words || `${c.name} ${entryOf(c)?.about() ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(words))
  const found = searchCatalog(query).filter((e) => !connectors.some((c) => entryOf(c)?.id === e.id))
  // One category at a time, picked on top, instead of scrolling past all of them. "All" shows what's connected too.
  const [picked, setOnly] = useState<CatalogCategory | null>(null)
  const counts = CATEGORIES().map((cat) => ({ ...cat, n: found.filter((c) => c.category === cat.id).length })).filter((cat) => cat.n > 0)
  // A search that leaves nothing in the picked category shows all again, rather than an empty page.
  const only = counts.length > 1 && counts.some((cat) => cat.id === picked) ? picked : null
  const shown = only ? found.filter((c) => c.category === only) : found
  const mineShown = only ? [] : mine
  // With people, what's added reads in two: the team's accounts, and the ones each person connects for themselves.
  const split = useStore(sharesConnectors)
  const everyone = useStore((s) => s.people.length)
  const added = split
    ? [
        { id: 'team', title: L('ui.connectorStore.teams'), note: L('ui.connectorStore.adminConnectsItTheAgents'), list: mineShown.filter((c) => !isPersonal(c)) },
        { id: 'person', title: L('ui.connectorStore.eachPersons'), note: L('ui.connectorStore.eachPersonConnectsTheirOwn'), list: mineShown.filter(isPersonal) }
      ]
    : [{ id: 'all', title: L('ui.connectorStore.connected'), note: '', list: mineShown }]

  return (
    <section className="catalog">
      <div className="catalog__top">
        <label className="catalog__search">
          <Icon name="search" size={14} />
          <input value={query} placeholder={L('ui.connectorStore.searchConnectors')} aria-label={L('ui.connectorStore.searchConnectors')} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {counts.length > 1 && (
          <div className="catalog__cats" role="group" aria-label={L('ui.connectorStore.categories')}>
            <button className={`chip ${only === null ? 'is-on' : ''}`} aria-pressed={only === null} onClick={() => setOnly(null)}>
              {L('ui.connectorStore.all')}
            </button>
            {counts.map((cat) => (
              <button key={cat.id} className={`chip ${only === cat.id ? 'is-on' : ''}`} aria-pressed={only === cat.id} onClick={() => setOnly(only === cat.id ? null : cat.id)}>
                {cat.name} <span className="catalog__count">{cat.n}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {added.map((group) => group.list.length > 0 && (
        <div key={group.id} className="catalog__group">
          <h3>
            {group.title} <span className="muted">{group.list.length}</span>
          </h3>
          {group.note && <p className="muted small catalog__note">{group.note}</p>}
          <div className="catalog__grid">
            {group.list.map((c) => {
              if (isPersonal(c)) return <PersonalCard key={c.id} c={c} everyone={everyone} onManage={onManage} />
              const using = users.filter((a) => (a.grants[c.id] ?? 'none') !== 'none').length
              const fresh = c.tools.filter((t) => t.isNew).length
              return (
                <div key={c.id} className="catalog__card is-mine" role="button" tabIndex={0} onClick={() => onManage(c.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onManage(c.id))}>
                  <ConnectorTile c={c} />
                  <span className="catalog__text">
                    <strong>{c.name}</strong>
                    <span className="small catalog__state">
                      <span className={`catalog__dot ${status[c.status].tone}`} />
                      {status[c.status].label}
                      <span className="muted catalog__more">
                        {'· '}
                        {fresh > 0
                          ? L('ui.connectorStore.freshNewTools', { fresh })
                          : using
                            ? L('ui.connectorStore.usingAgents', { using })
                            : L('ui.connectorStore.noAgentYet')}
                      </span>
                    </span>
                  </span>
                  {c.status === 'needs_auth' ? (
                    <button
                      className="btn btn--primary btn--sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        authorizeConnector(c.id)
                      }}
                    >
                      {L('ui.connectorStore.authorize')}
                    </button>
                  ) : (
                    <span className="icon-btn" aria-hidden>
                      <Icon name="chevron" size={14} />
                    </span>
                  )}
                </div>
              )
            })}
          </div>
          {group.id === 'person' && (
            <p className="muted small catalog__foot">
              {L('ui.connectorStore.youSeeHowManyPeopleConnected')}
            </p>
          )}
        </div>
      ))}
      {shown.length === 0 && mineShown.length === 0 && (
        <p className="muted small">{L('ui.connectorStore.nothingWithQueryHereIfThe', { query })}</p>
      )}
      {CATEGORIES().map((cat) => {
        const entries = shown.filter((c) => c.category === cat.id)
        if (!entries.length) return null
        return (
          <div key={cat.id} className="catalog__group">
            <h3>
              {cat.name} <span className="muted">{entries.length}</span>
              {cat.id === 'google' && google && (
                <button className="btn btn--ghost btn--sm catalog__google-app" onClick={() => setAppSetup({ provider: 'google' })}>
                  {L('ui.connectorStore.yourGoogleApp')}
                </button>
              )}
            </h3>
            {cat.id === 'google' && !google && <p className="muted small catalog__note">{L('ui.connectorStore.googleAsksForAnAppOfYour')}</p>}
            <div className="catalog__grid">
              {entries.map((c) => (
                <div key={c.id} className="catalog__card">
                  <CatalogLogo entry={c} />
                  <span className="catalog__text">
                    <strong>{c.name}</strong>
                    <span className="muted small catalog__about">{error?.id === c.id ? <span className="catalog__error">{error.text}</span> : c.about()}</span>
                  </span>
                  <button className="btn btn--sm" disabled={busy !== null} onClick={() => connect(c)}>
                    {busy === c.id ? (
                      personal(c) ? L('ui.connectorStore.adding') : L('ui.connectorStore.connecting')
                    ) : (
                      <>
                        <Icon name="plus" size={13} /> {personal(c) ? L('ui.connectorStore.add') : L('ui.connectorStore.connect')}
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )
      })}
      {several && shown.some((c) => c.scope === 'person') && (
        <p className="muted small catalog__foot">
          {L('ui.connectorStore.mailCalendarAndDocuments')}
        </p>
      )}
      {dialogs}
    </section>
  )
}

// Adding a service from the store, wherever it's offered: straight in when it asks nothing, through a window
// when it asks something first (an address, a token, a warning), or through the own-app steps (Google's,
// Slack's) the first time. `dialogs` holds those windows, for the caller to render.
function useCatalogConnect(onManage: (id: string) => void, openAdded = false): {
  apps: Partial<Record<AppProvider, boolean>>
  busy: string | null
  error: { id: string; text: string } | null
  connect: (c: CatalogEntry) => void
  personal: (c: CatalogEntry) => boolean
  several: boolean
  dialogs: ReactNode
  setAppSetup: (s: { provider: AppProvider; then?: CatalogEntry } | null) => void
} {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const [setup, setSetup] = useState<CatalogEntry | null>(null)
  const [apps, setApps] = useState<Partial<Record<AppProvider, boolean>>>({}) // which own apps are saved
  const [appSetup, setAppSetup] = useState<{ provider: AppProvider; then?: CatalogEntry } | null>(null)
  useEffect(() => {
    for (const p of ['google', 'slack'] as const) void ownApp(p).then((a) => setApps((now) => ({ ...now, [p]: !!a.clientId })), () => {})
  }, [])
  // With people here, mail, calendar and documents come in as each person's (the core decides): adding one
  // signs no one in, and each person connects their own after.
  const several = useStore((s) => s.people.length > 1)
  const personal = (c: CatalogEntry): boolean => several && c.scope === 'person'
  const add = (c: CatalogEntry): void => {
    setBusy(c.id)
    setError(null)
    addConnector(catalogInput(c))
      .then((id) => openAdded && onManage(id))
      .catch((e: unknown) => setError({ id: c.id, text: e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e) }))
      .finally(() => setBusy(null))
  }
  const connect = (c: CatalogEntry): void => {
    if (c.app && !apps[c.app.provider]) return setAppSetup({ provider: c.app.provider, then: c })
    if (c.fields?.length || c.warning || c.note) return setSetup(c) // asks something, or says something, first
    add(c)
  }
  const dialogs = (
    <>
      {setup && <ConnectorSetup entry={setup} personal={personal(setup)} onClose={() => setSetup(null)} onAdded={(id) => (setSetup(null), onManage(id))} />}
      {appSetup && (
        <OwnAppSetup
          provider={appSetup.provider}
          connecting={!!appSetup.then}
          adding={!!appSetup.then && personal(appSetup.then)}
          onClose={() => setAppSetup(null)}
          onSaved={() => {
            setApps((now) => ({ ...now, [appSetup.provider]: true }))
            const then = appSetup.then
            setAppSetup(null)
            if (then) add(then)
          }}
        />
      )}
    </>
  )
  return { apps, busy, error, connect, personal, several, dialogs, setAppSetup }
}

const fold = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

// "Lia", "Lia e Ted", "4 agentes": who uses a connector, in the few words a tile has room for.
export const whoUses = (names: string[]): string =>
  names.length === 0 ? L('ui.connectorStore.noAgents') : names.length === 1 ? names[0]! : names.length === 2 ? L('ui.connectorStore.twoNames', { a: names[0]!, b: names[1]! }) : L('ui.connectorStore.agentsCount', { n: names.length })

// "Por serviço": the connectors added, one tile each, with their state, the faces of the agents that use
// them and what's left to do (authorize) or how many tools they bring. With people, the team's and each
// person's in two groups, as before. A click opens the connector.
export function ConnectedServices({ status, onManage, query, faces, onBrowse }: { status: Status; onManage: (id: string) => void; query: string; faces: (ids: string[]) => ReactNode; onBrowse: () => void }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const agents = useStore((s) => s.agents)
  const split = useStore(sharesConnectors)
  const everyone = useStore((s) => s.people.length)
  const live = agents.filter((a) => !a.archived && a.kind !== 'tuca')
  const usersOf = (id: string): typeof live => live.filter((a) => (a.grants[id] ?? 'none') !== 'none')
  const words = fold(query)
  const shown = connectors.filter((c) => !words || fold(`${c.name} ${entryOf(c)?.about() ?? ''} ${usersOf(c.id).map((a) => a.name).join(' ')}`).includes(words))
  if (connectors.length === 0)
    return (
      <div className="conn-empty">
        <p className="muted">{L('ui.connectorStore.noServicesYet')}</p>
        <button className="btn btn--primary" onClick={onBrowse}>
          {L('ui.connectorStore.browseMarketplace')}
        </button>
      </div>
    )
  if (shown.length === 0) return <p className="muted small">{L('ui.connectorStore.nothingMatches', { query })}</p>
  const groups = split
    ? [
        { id: 'team', title: L('ui.connectorStore.teams'), note: L('ui.connectorStore.adminConnectsItTheAgents'), list: shown.filter((c) => !isPersonal(c)) },
        { id: 'person', title: L('ui.connectorStore.eachPersons'), note: L('ui.connectorStore.eachPersonConnectsTheirOwn'), list: shown.filter(isPersonal) }
      ]
    : [{ id: 'all', title: '', note: '', list: shown }]
  return (
    <section className="catalog conn">
      {groups.map(
        (group) =>
          group.list.length > 0 && (
            <div key={group.id} className="catalog__group">
              {group.title && (
                <h3>
                  {group.title} <span className="muted">{group.list.length}</span>
                </h3>
              )}
              {group.note && <p className="muted small catalog__note">{group.note}</p>}
              <div className="conn-grid">
                {group.list.map((c) => {
                  if (isPersonal(c)) return <PersonalCard key={c.id} c={c} everyone={everyone} onManage={onManage} />
                  const users = usersOf(c.id)
                  const tools = c.tools.filter((t) => t.enabled).length
                  const fresh = c.tools.filter((t) => t.isNew).length
                  const pending = c.status === 'needs_auth'
                  return (
                    <div
                      key={c.id}
                      className="catalog__card is-mine conn-tile"
                      role="button"
                      tabIndex={0}
                      onClick={() => onManage(c.id)}
                      onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onManage(c.id))}
                    >
                      <span className="conn-tile__head">
                        <ConnectorTile c={c} size={40} />
                        <span className="catalog__text">
                          <strong>{c.name}</strong>
                          <span className={`small catalog__state ${pending ? 'conn-tile__warn' : ''}`}>
                            <span className={`catalog__dot ${status[c.status].tone}`} />
                            {status[c.status].label}
                          </span>
                        </span>
                        <Icon name="chevron" size={14} />
                      </span>
                      <span className="conn-tile__foot small">
                        <span className="conn-tile__who">
                          {faces(users.map((a) => a.id))}
                          <span className="conn-tile__names">{whoUses(users.map((a) => a.name))}</span>
                        </span>
                        {pending ? (
                          <button
                            className="btn btn--primary btn--sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              authorizeConnector(c.id)
                            }}
                          >
                            {L('ui.connectorStore.authorize')}
                          </button>
                        ) : (
                          <span className="muted">{fresh > 0 ? L('ui.connectorStore.freshNewTools', { fresh }) : L('ui.connectorStore.toolsCount', { n: tools })}</span>
                        )}
                      </span>
                    </div>
                  )
                })}
              </div>
              {group.id === 'person' && <p className="muted small catalog__foot">{L('ui.connectorStore.youSeeHowManyPeopleConnected')}</p>}
            </div>
          )
      )}
    </section>
  )
}

// What the Marketplace shows first, with no search and no category: services most teams start with.
const POPULAR = ['google-drive', 'gmail', 'google-calendar', 'notion', 'stripe', 'github']
const PAGE = 12

// "Marketplace": the whole store, to find a service by name or by what it's for, by category, with the
// popular ones first. What's already added shows here too, to manage; the rest connects from its tile.
export function ConnectorMarket({ onManage }: { onManage: (id: string) => void }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState<CatalogCategory | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const { apps, busy, error, connect, personal, several, dialogs, setAppSetup } = useCatalogConnect(onManage, true)
  const added = (e: CatalogEntry): Connector | undefined => connectors.find((c) => entryOf(c)?.id === e.id)
  const names = new Map(CATEGORIES().map((c) => [c.id, c.name]))
  const found = searchCatalog(query).filter((e) => !only || e.category === only)
  const popular = query || only ? [] : POPULAR.map((id) => CATALOG.find((e) => e.id === id)).filter((e): e is CatalogEntry => !!e)
  const rest = found.filter((e) => !popular.includes(e)).sort((a, b) => a.name.localeCompare(b.name))
  const pick = (cat: CatalogCategory | null): void => (setOnly(cat), setLimit(PAGE))
  const tile = (e: CatalogEntry): ReactNode => {
    const c = added(e)
    const open = (): void => (c ? onManage(c.id) : busy === null ? connect(e) : undefined)
    const label = c ? (c.status === 'needs_auth' ? L('ui.connectorStore.authorize') : L('ui.connectorStore.manage')) : busy === e.id ? (personal(e) ? L('ui.connectorStore.adding') : L('ui.connectorStore.connecting')) : personal(e) ? L('ui.connectorStore.add') : L('ui.connectorStore.connect')
    return (
      <div key={e.id} className={`catalog__card market-tile ${c ? 'is-added' : ''}`} role="button" tabIndex={0} aria-label={e.name} onClick={open} onKeyDown={(k) => k.target === k.currentTarget && (k.key === 'Enter' || k.key === ' ') && (k.preventDefault(), open())}>
        <span className="market-tile__head">
          <CatalogLogo entry={e} size={38} />
          <button
            className={`btn btn--sm ${c?.status === 'needs_auth' ? 'btn--primary' : ''}`}
            disabled={!c && busy !== null}
            onClick={(k) => {
              k.stopPropagation()
              if (c?.status === 'needs_auth') authorizeConnector(c.id)
              else open()
            }}
          >
            {label}
          </button>
        </span>
        <strong>{e.name}</strong>
        <span className="muted small catalog__about">{error?.id === e.id ? <span className="catalog__error">{error.text}</span> : e.about()}</span>
      </div>
    )
  }
  return (
    <section className="market">
      <label className="market__search">
        <Icon name="search" size={16} />
        <input type="text" value={query} placeholder={L('ui.connectorStore.searchByServiceOrTask')} aria-label={L('ui.connectorStore.searchConnectors')} onChange={(e) => (setQuery(e.target.value), setLimit(PAGE))} />
      </label>
      <div className="market__cats" role="group" aria-label={L('ui.connectorStore.categories')}>
        <button className={`chip ${only === null ? 'is-on' : ''}`} aria-pressed={only === null} onClick={() => pick(null)}>
          {L('ui.connectorStore.all')}
        </button>
        {CATEGORIES().map((cat) => (
          <button key={cat.id} className={`chip ${only === cat.id ? 'is-on' : ''}`} aria-pressed={only === cat.id} onClick={() => pick(only === cat.id ? null : cat.id)}>
            {cat.name}
          </button>
        ))}
      </div>
      {only === 'google' &&
        (apps.google ? (
          <button className="btn btn--ghost btn--sm market__google" onClick={() => setAppSetup({ provider: 'google' })}>
            {L('ui.connectorStore.yourGoogleApp')}
          </button>
        ) : (
          <p className="muted small">{L('ui.connectorStore.googleAsksForAnAppOfYour')}</p>
        ))}
      {popular.length > 0 && (
        <div className="market__group">
          <h3>{L('ui.connectorStore.popular')}</h3>
          <div className="market__grid">{popular.map(tile)}</div>
        </div>
      )}
      {rest.length > 0 ? (
        <div className="market__group">
          <h3>
            {query ? L('ui.connectorStore.results') : only ? names.get(only) : L('ui.connectorStore.moreServices')} <span className="muted">{L('ui.connectorStore.servicesCount', { n: rest.length })}</span>
          </h3>
          <div className="market__grid">{rest.slice(0, limit).map(tile)}</div>
          {limit < rest.length && (
            <button className="btn market__more" onClick={() => setLimit(limit + PAGE)}>
              {L('ui.connectorStore.showMore')}
            </button>
          )}
        </div>
      ) : (
        popular.length === 0 && <p className="muted small">{L('ui.connectorStore.nothingWithQueryHereIfThe', { query })}</p>
      )}
      {several && found.some((c) => c.scope === 'person') && <p className="muted small catalog__foot">{L('ui.connectorStore.mailCalendarAndDocuments')}</p>}
      {dialogs}
    </section>
  )
}

// ---------- a connector that is each person's ----------

const errorOf = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))

// How the reader's own account on it reads. The connector's own status says nothing there (it has no team
// account), so it is never shown. A server that runs here only starts when the account is used: at rest it
// is still connected.
export const myAccountState = (c: Pick<Connector, 'mine' | 'kind'>): { label: string; tone: string } => {
  if (!c.mine) return { label: L('ui.connectorStore.notConnected'), tone: '' }
  if (myAccountOn(c)) return { label: L('ui.connectorStore.connected2'), tone: 'tag--ok' }
  if (c.mine.status === 'connecting') return { label: L('ui.connectorStore.connecting2'), tone: '' }
  if (c.mine.status === 'needs_auth') return { label: L('ui.connectorStore.needsAuthorizationAgain'), tone: 'tag--warn' }
  if (c.mine.status === 'error') return { label: L('ui.connectorStore.didntConnect'), tone: 'tag--danger' }
  return { label: L('ui.connectorStore.disconnected'), tone: 'tag--warn' }
}

// "9 de 12 pessoas conectaram": who connected is the admins' to know (Connector.people), never the accounts.
export const connectedCount = (c: Pick<Connector, 'people'>, everyone: number): string => {
  const n = c.people?.length ?? 0
  return L('ui.connectorStore.nOfEveryonePeopleConnected', { n, everyone })
}

export const usesToken = (c: Pick<Connector, 'kind' | 'auth'>): boolean => c.kind === 'remote' && c.auth === 'token'

// What a person does with their own account: connect it (through the browser, or with a token) and take it
// off. `approval`: the card an agent asked for it with, which the core settles when the account connects.
export function useMyAccount(id: string, approval?: string): { busy: boolean; error: string; connect: () => Promise<boolean>; saveToken: (token: string) => Promise<boolean>; disconnect: () => Promise<boolean> } {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setError('')
    return work()
      .then(
        () => true,
        (e: unknown) => (setError(errorOf(e)), false)
      )
      .finally(() => setBusy(false))
  }
  return { busy, error, connect: () => run(() => connectMyAccount(id, approval)), saveToken: (token) => run(() => setMyConnectorToken(id, token, approval)), disconnect: () => run(() => disconnectMyAccount(id)) }
}

// My own account on a connector that is each person's: how it is, and Conectar or Desconectar. One that
// takes a token asks for mine right here. Anyone's to use, admin or not: the core takes the caller as whose it is.
export function MyAccount({ c }: { c: Connector }): ReactNode {
  const { busy, error, connect, saveToken, disconnect } = useMyAccount(c.id)
  const [token, setToken] = useState('')
  const state = myAccountState(c)
  const on = myAccountOn(c)
  const byToken = usesToken(c)
  const github = entryOf(c)?.id === 'github' // signs in by code; a token behind a link
  const [pasting, setPasting] = useState(false)
  const remove = (): void =>
    void confirmDialog({
      title: L('ui.connectorStore.disconnectYourNameAccount', { name: c.name }),
      body: L('ui.connectorStore.savedAccessIsDeletedAndThe'),
      confirm: L('ui.connectorStore.disconnect')
    }).then((ok) => ok && disconnect())
  return (
    <div className="my-account">
      <div className="row my-account__line">
        <span className={`tag ${state.tone}`}>{L('ui.connectorStore.mineLabel', { label: state.label })}</span>
        <span className="grow" />
        {!on && !byToken && c.mine?.status !== 'connecting' && (
          <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void connect()}>
            {busy ? L('ui.connectorStore.connecting') : c.mine ? L('ui.connectorStore.reconnect') : L('ui.connectorStore.connectMine')}
          </button>
        )}
        {c.mine && (
          <button className="btn btn--ghost btn--sm" disabled={busy} onClick={remove}>
            {L('ui.connectorStore.disconnect')}
          </button>
        )}
      </div>
      {byToken && !on && github && <GitHubSignIn label={L('ui.connectorStore.signInWithMyGithub')} finish={(attempt) => setMyConnectorGitHub(c.id, attempt)} />}
      {byToken && !on && github && !pasting && (
        <button type="button" className="link small" onClick={() => setPasting(true)}>
          {L('ui.connectorStore.idRatherUseAToken')}
        </button>
      )}
      {byToken && !on && (!github || pasting) && (
        <form
          className="row my-account__token"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && token.trim()) void saveToken(token).then((ok) => ok && setToken(''))
          }}
        >
          <input className="grow" type="password" autoComplete="new-password" spellCheck={false} aria-label={L('ui.connectorStore.yourNameToken', { name: c.name })} value={token} placeholder={L('ui.connectorStore.pasteYourToken')} onChange={(e) => setToken(e.target.value)} />
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !token.trim()}>
            {busy ? L('ui.connectorStore.connecting') : L('ui.connectorStore.connectMine')}
          </button>
        </form>
      )}
      {c.mine?.error && !on && <p className="note note--error">{c.mine.error}</p>}
      {error && <p className="note note--error">{error}</p>}
    </div>
  )
}

// One that is each person's, among what's added (the admins' grid): how many people connected theirs, and the
// reader's own: connected, or the way to connect it. A token is pasted on its page, which the card opens.
function PersonalCard({ c, everyone, onManage }: { c: Connector; everyone: number; onManage: (id: string) => void }): ReactNode {
  const { busy, error, connect } = useMyAccount(c.id)
  const state = myAccountState(c)
  const fresh = c.tools.filter((t) => t.isNew).length
  return (
    <div className="catalog__card catalog__card--person is-mine" role="button" tabIndex={0} onClick={() => onManage(c.id)} onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onManage(c.id))}>
      <ConnectorTile c={c} />
      <span className="catalog__text">
        <strong>{c.name}</strong>
        <span className="small catalog__state">
          <span className="muted catalog__more">
            {error ? <span className="catalog__error">{error}</span> : `${connectedCount(c, everyone)}${fresh > 0 ? ` · ${L('ui.connectorStore.freshNewTools', { fresh })}` : ''}`}
          </span>
        </span>
      </span>
      {c.mine ? (
        <span className="small catalog__state catalog__mine">
          <span className={`catalog__dot ${state.tone}`} />
          {L('ui.connectorStore.mineLabel', { label: state.label })}
        </span>
      ) : (
        <button
          className="btn btn--primary btn--sm"
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation()
            if (usesToken(c)) onManage(c.id)
            else void connect()
          }}
        >
          {busy ? L('ui.connectorStore.connecting') : L('ui.connectorStore.connectMine')}
        </button>
      )}
    </div>
  )
}

// Connectors as someone who isn't an admin sees them, with people: "Minhas", the accounts that are theirs to
// connect and to take off, then the team's, to read. Nothing here asks the core for what is the admins'.
export function MemberConnectors({ status }: { status: Status }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const mine = connectors.filter(isPersonal)
  const team = connectors.filter((c) => !isPersonal(c))
  const on = mine.filter(myAccountOn).length
  return (
    <section className="catalog">
      {mine.length > 0 && (
        <div className="catalog__group">
          <h3>
            {L('ui.connectorStore.mine')} <span className="muted">{L('ui.connectorStore.onOfMinecount', { on, mineCount: mine.length })}</span>
          </h3>
          <p className="muted small catalog__note">{L('ui.connectorStore.onlyYouSeeThemAnAgentOnly')}</p>
          <div className="table">
            {mine.map((c) => (
              <div key={c.id} className="table__row my-account-row">
                <ConnectorTile c={c} size={20} />
                <strong>{c.name}</strong>
                <MyAccount c={c} />
              </div>
            ))}
          </div>
          <p className="muted small catalog__foot">
            {L('ui.connectorStore.inAChannelTheAgentsDontUse')}
          </p>
        </div>
      )}
      <div className="catalog__group">
        <h3>
          {L('ui.connectorStore.teams')} <span className="muted">{team.length}</span>
        </h3>
        <p className="muted small catalog__note">{L('ui.connectorStore.agentsUseThemInAnyWorkAnd')}</p>
        {team.length === 0 ? (
          <p className="muted small">{L('ui.connectorStore.noTeamConnectorsYet')}</p>
        ) : (
          <div className="table">
            {team.map((c) => (
              <div key={c.id} className="table__row">
                <ConnectorTile c={c} size={20} />
                <span className="grow">
                  <strong>{c.name}</strong> <span className="muted small">· {L('ui.connectorStore.toolscountTools', { toolsCount: c.tools.filter((t) => t.enabled).length })}</span>
                </span>
                <span className={`tag ${status[c.status].tone}`}>{status[c.status].label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

// The card request_account leaves in the chat (an approval whose tool is CONNECT_ACCOUNT): the agent needs the
// person's own account on a connector that is each person's. No one says yes to it: it is settled when their
// account connects, here or in Conectores, and "Agora não" puts it off. Only that person gets it.
export const isConnectRequest = (a: Pick<Approval, 'tool'>): boolean => a.tool === CONNECT_ACCOUNT

export function ConnectAccountCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  const agent = useStore((s) => agentById(s, approval.agentId))
  const c = useStore((s) => s.connectors.find((x) => x.id === approval.connectorId))
  const mine = useStore((s) => !approval.account || approval.account === s.you)
  const whose = useStore((s) => (approval.account ? personName(s, approval.account) : ''))
  const { busy, error, connect, saveToken } = useMyAccount(approval.connectorId, approval.id)
  const [token, setToken] = useState('')
  const [started, setStarted] = useState(false) // the sign-in is open in the browser: the card settles when it ends
  const pending = approval.state === 'pending'
  const who = agent?.name ?? L('ui.connectorStore.agent')
  const byToken = !!c && usesToken(c)
  const refuse = (): void => void decideApproval(approval.id, 'refused')
  const badge = pending
    ? mine ? L('ui.connectorStore.waitingForYou') : L('ui.connectorStore.waitingForWhose', { whose })
    : approval.state === 'approved' ? L('ui.connectorStore.accountConnected') : approval.state === 'refused' ? L('ui.connectorStore.notNow') : L('ui.connectorStore.expired')
  const later = (
    <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={ownClick(refuse)}>
      {L('ui.connectorStore.notNow')}
    </button>
  )
  return (
    <div className={`approval approval--${approval.state} connect-account ${pending && mine ? 'ticket' : ''} ${compact ? 'approval--compact' : ''}`} data-approval={approval.id}>
      <div className="approval__head">
        <span className="approval__badge">
          <Icon name="plug" size={13} />
          {badge}
        </span>
        {agent && <span className="approval__who">{agent.name}</span>}
      </div>
      <div className="approval__title connect-account__title">
        {c && <ConnectorTile c={c} size={22} />}
        <span>
          {approval.connectorName} · {mine ? L('ui.connectorStore.yourAccount') : L('ui.connectorStore.whoseSAccount', { whose })}
        </span>
      </div>
      {approval.why && <p className="approval__why">{approval.why}</p>}
      {!pending ? (
        <div className="approval__decided">
          {approval.state === 'expired'
            ? L('ui.connectorStore.expiredWithoutTheAccount')
            : approval.state === 'approved'
              ? mine ? L('ui.connectorStore.youConnectedYourAccountWho', { who }) : L('ui.connectorStore.whoseConnectedTheAccount', { whose })
              : mine ? L('ui.connectorStore.youLeftItForLaterWhoGoes', { who }) : L('ui.connectorStore.whoseLeftItForLater', { whose })}
          {approval.decidedAt ? ` · ${time(approval.decidedAt)}` : ''}
        </div>
      ) : !mine ? (
        <div className="approval__decided">{L('ui.connectorStore.onlyWhoseConnectsTheirOwn', { whose })}</div>
      ) : (
        <>
          {byToken ? (
            <form
              className="key-request__form"
              onSubmit={(e) => {
                e.preventDefault()
                if (!busy && token.trim()) void saveToken(token)
              }}
            >
              <input type="password" autoComplete="new-password" spellCheck={false} aria-label={L('ui.connectorStore.yourConnectornameToken', { connectorName: approval.connectorName })} value={token} placeholder={L('ui.connectorStore.pasteYourToken')} onChange={(e) => setToken(e.target.value)} />
              <div className="row approval__buttons">
                <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !token.trim()}>
                  {busy ? L('ui.connectorStore.connecting') : L('ui.connectorStore.connectMyAccount')}
                </button>
                {later}
              </div>
            </form>
          ) : (
            <div className="row approval__buttons">
              <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void connect().then((ok) => setStarted(ok))}>
                {busy ? L('ui.connectorStore.connecting') : L('ui.connectorStore.connectMyAccount')}
              </button>
              {later}
            </div>
          )}
          {started && <p className="muted small">{L('ui.connectorStore.finishSigningInInTheBrowser')}</p>}
          <p className="approval__bound">
            {L('ui.connectorStore.accountIsYoursOnlyYouConnect', { who })}
          </p>
          {error && <p className="note note--error">{error}</p>}
        </>
      )}
    </div>
  )
}

// A service that puts its own servers between the agents and the person's accounts says so, in full,
// before connecting and on its page.
export function ThirdPartyWarning({ text }: { text: string }): ReactNode {
  return (
    <div className="warn-box warn-box--third-party" role="note">
      <Icon name="globe" size={16} />
      <span>
        <strong>{L('ui.connectorStore.yourDataGoesThroughAThird')}</strong>
        {text}
      </span>
    </div>
  )
}

// What a service asks before connecting: the address of your own instance, a token, an account. The
// values go into the connector as the custom form would put them; the secrets, into the system vault.
// A service with a warning opens here too, even with nothing to ask, so it's read before connecting.
// `personal`: it will be each person's, so this only adds it; whoever adds connects their own account after, like everyone.
function ConnectorSetup({ entry, personal = false, onClose, onAdded }: { entry: CatalogEntry; personal?: boolean; onClose: () => void; onAdded: (id: string) => void }): ReactNode {
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const added = useRef<string | undefined>(undefined) // the connector a GitHub sign-in made
  // GitHub signs in by code with Tucano's app; its token is the other way, behind a link.
  const github = entry.id === 'github' && !personal
  const [byToken, setByToken] = useState(!github)
  const runs = entry.local && [entry.local.command, ...entry.local.args.filter((a) => !a.includes('{'))].join(' ')
  const submit = (): void => {
    setError(null)
    let input
    try {
      input = catalogInput(entry, values)
    } catch (e) {
      return setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(true)
    addConnector(input)
      .then(onAdded)
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Modal usage="connector_setup" title={entry.name} onClose={onClose} className="connector-setup">
      <form
        className="connector-setup__body"
        onSubmit={(e) => {
          e.preventDefault()
          if (byToken) submit()
        }}
      >
        <div className="row connector-setup__head">
          <CatalogLogo entry={entry} size={40} />
          <span className="muted small">{entry.about()}</span>
        </div>
        {entry.warning && <ThirdPartyWarning text={entry.warning()} />}
        {entry.note && <p className="note small">{entry.note()}</p>}
        {personal && (
          <p className="note small">
            {L('ui.connectorStore.hereItIsEachPersonsAdding')}
          </p>
        )}
        {runs && (
          <p className="warn-box small">
            <Icon name="terminal" size={14} />{' '}
            {isBuiltin(entry.local?.command)
              ? L('ui.connectorStore.comesInsideTucanoNothing', { by: entry.by, hasBy: entry.by != null, ms365Version: MS365_VERSION })
              : L('ui.connectorStore.runsTheOfficialServerOnThis', { runs })}
          </p>
        )}
        {/* GitHub signs in by code with Tucano's app; a token stays the other way. */}
        {github && (
          <>
            <p className="small">{L('ui.connectorStore.signInWithYourGithubAccount')}</p>
            <GitHubSignIn finish={(attempt) => addGitHubConnector(attempt).then((made) => ((added.current = made.id), made))} onDone={() => added.current && onAdded(added.current)} />
            {!byToken && (
              <button type="button" className="link small gh-sign-in__or" onClick={() => setByToken(true)}>
                {L('ui.connectorStore.idRatherUseAToken')}
              </button>
            )}
            {byToken && <p className="hint gh-sign-in__or">{L('ui.connectorStore.orWithAToken')}</p>}
          </>
        )}
        {byToken && (entry.fields ?? []).map((f) => (
          <label key={f.id} className="field">
            <span className="field__label">{f.label()}</span>
            <input
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              spellCheck={false}
              value={values[f.id] ?? ''}
              placeholder={f.placeholder}
              onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
            />
            {f.hint && <span className="hint">{f.hint()}</span>}
          </label>
        ))}
        {error && <p className="note note--error">{error}</p>}
        <div className="row connector__actions">
          <span className="small muted grow">
            {byToken && entry.fields?.some((f) => f.secret) && (
              <>
                <Icon name="shield" size={12} /> {L('ui.connectorStore.secretsAreEncryptedInThe')}
              </>
            )}
          </span>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {L('ui.connectorStore.cancel')}
          </button>
          {byToken && <button type="submit" className="btn btn--primary" disabled={busy}>
            {personal
              ? busy ? L('ui.connectorStore.adding') : entry.warning ? L('ui.connectorStore.iUnderstandAdd') : L('ui.connectorStore.add')
              : busy ? L('ui.connectorStore.connecting') : entry.warning ? L('ui.connectorStore.iUnderstandConnect') : L('ui.connectorStore.connect')}
          </button>}
        </div>
      </form>
    </Modal>
  )
}

// What a step says to paste on the provider's page: this Tucano's address, exactly as it is.
function CopyAddress({ text }: { text: string }): ReactNode {
  const [copied, setCopied] = useState(false)
  const copy = (): void =>
    void navigator.clipboard.writeText(text).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1600)),
      () => toast(L('ui.connectorStore.iCouldntCopy'))
    )
  return (
    <button type="button" className="btn btn--sm" onClick={copy}>
      <Icon name={copied ? 'check' : 'copy'} size={12} /> {copied ? L('ui.connectorStore.copied') : L('ui.connectorStore.copyTheAddress')}
    </button>
  )
}

// The person's own app, step by step: Google and Slack sign in only apps registered with them, and
// Tucano's own isn't (Google's verification, Slack's directory). Made once, it serves all of that
// provider's connectors. Also opened from a connector's page, to change it.
// `adding`: the connector it was opened for will be each person's, so saving adds it and signs no one in. The app
// itself stays one for everyone here, set by an admin: each person signs in to their own account through it.
export function OwnAppSetup({ provider, connecting = false, adding = false, onClose, onSaved }: { provider: AppProvider; connecting?: boolean; adding?: boolean; onClose: () => void; onSaved?: () => void }): ReactNode {
  const [current, setCurrent] = useState<{ clientId?: string; redirectUrl: string } | null>(null)
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void ownApp(provider).then((a) => (setCurrent(a), setClientId(a.clientId ?? '')), (e: unknown) => setError(String(e)))
  }, [provider])
  const save = (): void => {
    setBusy(true)
    setError('')
    setOwnApp(provider, clientId, secret)
      .then(() => (onSaved ? onSaved() : onClose()))
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e)))
      .finally(() => setBusy(false))
  }
  const google = provider === 'google'
  const guide = ownAppGuide(provider, current?.redirectUrl ?? '')
  const last = guide.steps.length - 1
  // One step at a time: what to do, the page to open for it, and "Já fiz". An app already saved opens on the
  // last step, where the ID and the secret are changed.
  const [at, setAt] = useState<number | null>(null)
  const step = at ?? (current?.clientId ? last : 0)
  const st = guide.steps[step]!
  const tidy = (t: string): string => {
    const s = t.replace(/^[,:;]\s*/, '')
    return s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1)
  }
  const title = (i: number): string => (i === last ? L('ui.connectorStore.pasteTheIdAndTheSecret') : (guide.steps[i]!.linkText ?? tidy(guide.steps[i]!.text)))
  const [composio, ...notes] = [...guide.notes].reverse()
  return (
    <Modal usage="connector_setup" title={guide.title} onClose={onClose} className="google-setup">
      <p className="muted small modal__lead">{guide.lead}</p>
      <div className="steps-bar" aria-hidden>
        {guide.steps.map((_, i) => (
          <i key={i} className={i < step ? 'is-done' : i === step ? 'is-now' : ''} />
        ))}
      </div>
      <div className="steps-card">
        <span className="steps-card__n">{L('ui.connectorStore.stepNOfTotal', { n: step + 1, total: guide.steps.length })}</span>
        <h3>{title(step)}</h3>
        <p>{tidy(st.text)}</p>
        {step < last ? (
          <div className="row steps-card__do">
            {st.link && (google || current) && (
              <button type="button" className="btn btn--sm" onClick={() => openExternal(st.link!)}>
                {L('ui.connectorStore.openThePage')} <Icon name="link" size={12} />
              </button>
            )}
            {st.copy && <CopyAddress key={st.copy} text={st.copy} />}
            <button type="button" className="btn btn--sm btn--primary" onClick={() => setAt(step + 1)}>
              {L('ui.connectorStore.doneThat')}
            </button>
          </div>
        ) : (
          <>
            <label className="field">
              <span className="field__label">{guide.idLabel}</span>
              <input autoFocus spellCheck={false} disabled={busy} value={clientId} placeholder={guide.idPlaceholder} onChange={(e) => setClientId(e.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">{guide.secretLabel}</span>
              <input type="password" spellCheck={false} disabled={busy} value={secret} placeholder={current?.clientId ? L('ui.connectorStore.sameOrANewOne') : guide.secretPlaceholder} onChange={(e) => setSecret(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && (e.preventDefault(), save())} />
            </label>
            {notes.reverse().map((n, i) => (
              <p key={i} className="muted small">
                {n}
              </p>
            ))}
          </>
        )}
      </div>
      <ol className="steps-list">
        {guide.steps.map((_, i) => (
          <li key={i} className={i < step ? 'is-done' : i === step ? 'is-now' : ''}>
            <button type="button" onClick={() => setAt(i)}>
              <span className="steps-list__check" aria-hidden />
              {title(i)}
            </button>
          </li>
        ))}
      </ol>
      {composio && <p className="steps-alt small">{composio}</p>}
      {error && <p className="catalog__error small">{error}</p>}
      <div className="modal__foot">
        <button className="btn btn--ghost" onClick={onClose}>
          {L('ui.connectorStore.cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !clientId.trim() || !secret.trim()} onClick={save}>
          {busy ? L('ui.connectorStore.saving') : adding ? L('ui.connectorStore.saveAndAdd') : connecting ? L('ui.connectorStore.saveAndConnect') : L('ui.connectorStore.save')}
        </button>
      </div>
    </Modal>
  )
}
