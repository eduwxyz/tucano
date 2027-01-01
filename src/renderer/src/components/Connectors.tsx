// Conectores, in a window over the conversation: a storefront of one list (search, a category, Connect), what is
// added one click away, and each service on a page of its own — who uses it and what it may do in three lines, the
// rest folded under "Mais ajustes". Connecting one asks who will use it right after the sign-in, so no service is
// left connected with no agent on it. Leve shows the same thing inside its own frame (ConnectorsPage).
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { nodeOf } from '../../../shared/node-link'
import { perCallTool } from '../../../shared/composio'
import { CATALOG, CATEGORIES, entryOf, GITHUB_APP, isBuiltin, MS365_VERSION, searchCatalog, type CatalogCategory, type CatalogEntry } from '../../../shared/connector-catalog'
import { CONNECTOR_TIMEOUT_DEFAULT_S, CONNECTOR_TIMEOUT_MAX_S, CONNECTOR_TIMEOUT_MIN_S, type Agent, type Connector, type ConnectorAuth, type ConnectorScope, type ConnectorTool, type GrantLevel, type ToolClass } from '../../../shared/types'
import { addConnector, amAdmin, authorizeConnector, dmWith, getState, isPersonal, navigate, openExternal, reconnectConnector, removeConnector, setConnectorGitHub, setConnectorScope, setConnectorTimeout, setConnectorToken, setGrant, sharesConnectors, toast, updateTool, updateTools, useStore, windowless, type View } from '../store'
import { AccessPill, type PillOption, type PillTone } from './AccessPill'
import { ConnectorEdit } from './ConnectorEdit'
import { CatalogLogo, connectedCount, ConnectorIconPicker, ConnectorTile, MemberConnectors, MyAccount, myAccountState, OwnAppSetup, ThirdPartyWarning, useCatalogConnect, useMyAccount, usesToken } from './ConnectorStore'
import { composerDraft, setComposerDraft } from './Conversation'
import { confirmDialog } from './Dialogs'
import { GitHubSignIn } from './GitHubSignIn'
import { HarnessMcps } from './Harness'
import { Modal } from './Modal'
import { ComputerAgents, Field, LEVELS, MyComputers, Toggle } from './Pages'
import { AdminOnly } from './People'
import { Select } from './Select'
import { AgentAvatar, Icon } from './ui'

// ---------- the window ----------

const fold = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const usersOf = (c: Pick<Connector, 'id'>, agents: Agent[]): Agent[] => agents.filter((a) => (a.grants[c.id] ?? 'none') !== 'none')
// Past this many agents a list of everyone is a wall: pickers get a search, and the rest show only who matters.
const MANY_AGENTS = 6

// What the storefront shows first, and the few of each kind under it: the rest is a category or a search away.
const POPULAR = ['gmail', 'google-calendar', 'google-sheets', 'google-drive', 'slack', 'github']
const PICKS: [CatalogCategory, string[]][] = [
  ['work', ['notion', 'trello', 'todoist', 'clickup']],
  ['business', ['stripe', 'airtable', 'intercom', 'metabase']],
  ['dev', ['linear', 'sentry', 'supabase', 'vercel']],
  ['design', ['canva', 'webflow']],
  ['microsoft', ['outlook', 'microsoft-365']]
]

// Something to ask right after connecting, for the services most people start with.
const ASKS: Record<string, () => string[]> = {
  gmail: () => [L('ui.connectors.askGmail1'), L('ui.connectors.askGmail2')],
  'google-calendar': () => [L('ui.connectors.askCalendar1'), L('ui.connectors.askCalendar2')],
  'google-sheets': () => [L('ui.connectors.askSheets1'), L('ui.connectors.askSheets2')],
  'google-drive': () => [L('ui.connectors.askDrive1'), L('ui.connectors.askDrive2')],
  slack: () => [L('ui.connectors.askSlack1'), L('ui.connectors.askSlack2')],
  github: () => [L('ui.connectors.askGithub1'), L('ui.connectors.askGithub2')],
  notion: () => [L('ui.connectors.askNotion1'), L('ui.connectors.askNotion2')],
  stripe: () => [L('ui.connectors.askStripe1'), L('ui.connectors.askStripe2')]
}

type Place = { at: 'home' } | { at: 'added'; agent?: string } | { at: 'one'; id: string } | { at: 'computer' }

// One of the team's that stopped, or never got its sign-in: what "Precisa de você" gathers.
const stopped = (c: Connector): boolean => !isPersonal(c) && !nodeOf(c.url) && (c.status === 'needs_auth' || c.status === 'error')

// Who uses it, in the words a row has room for: names while they are few, then how many.
const whoUsesIt = (users: Agent[]): string =>
  users.length === 0
    ? L('ui.connectors.noOneUsesIt')
    : users.length === 1
      ? L('ui.connectors.oneUses', { name: users[0]!.name })
      : users.length === 2
        ? L('ui.connectors.twoUse', { a: users[0]!.name, b: users[1]!.name })
        : L('ui.connectors.nUse', { n: users.length })

// The window over the conversation. `behind`: the screen under it, whose agent is the one it offers first.
export function ConnectorsWindow({ behind, onClose }: { behind?: View; onClose: () => void }): ReactNode {
  return (
    <Modal usage="connectors" variant="form" title={L('ui.pages.connectors')} onClose={onClose} className="cx-window">
      <Connectors behind={behind} onClose={onClose} />
    </Modal>
  )
}

// The same, as a page: what Leve frames.
export function ConnectorsPage(): ReactNode {
  return (
    <section className="page cx-page">
      <Connectors />
    </section>
  )
}

// Connectors are the admins': anyone else reads the team's and connects their own.
function Connectors({ behind, onClose }: { behind?: View; onClose?: () => void }): ReactNode {
  const admin = useStore(amAdmin)
  const close = onClose && (
    <button type="button" className="icon-btn cx-close" aria-label={L('ui.modal.close')} title={L('ui.modal.close')} onClick={onClose}>
      <Icon name="x" size={16} />
    </button>
  )
  return admin ? <ForAdmins behind={behind} close={close} /> : <ForMembers close={close} />
}

function ForAdmins({ behind, close }: { behind?: View; close: ReactNode }): ReactNode {
  const asked = useStore((s) => (s.view?.kind === 'connectors' ? s.view.open : undefined))
  const [stack, setStack] = useState<Place[]>(() => [{ at: 'home' }, ...(asked ? [{ at: 'one' as const, id: asked }] : [])])
  const [flow, setFlow] = useState<string | null>(null) // a connector just added: its sign-in, then who uses it
  const [extra, setExtra] = useState<'own' | 'import' | null>(null)
  const place = stack.at(-1)!
  const gone = useStore((s) => place.at === 'one' && !s.connectors.some((c) => c.id === place.id))
  const body = useRef<HTMLDivElement>(null)
  const scrolls = useRef<number[]>([])
  const go = (p: Place): void => {
    scrolls.current[stack.length - 1] = body.current?.scrollTop ?? 0
    setStack([...stack, p])
  }
  const back = (): void => setStack(stack.length > 1 ? stack.slice(0, -1) : stack)
  // Each page starts at its top; the one gone back to is where it was left.
  useEffect(() => {
    if (body.current) body.current.scrollTop = scrolls.current[stack.length - 1] ?? 0
    scrolls.current.length = stack.length - 1
  }, [stack.length])
  useEffect(() => {
    if (gone) setStack((s) => (s.length > 1 ? s.slice(0, -1) : s))
  }, [gone])
  // One that is each person's signs no one in by being added: its page says so. The team's goes on to its sign-in.
  const added = (id: string): void => {
    const c = getState().connectors.find((x) => x.id === id)
    if (c && isPersonal(c)) go({ at: 'one', id })
    else setFlow(id)
  }
  const shop = useCatalogConnect(added, true)

  return (
    <div className="cx">
      {place.at === 'home' ? (
        <Storefront shop={shop} body={body} close={close} onOpen={(id) => go({ at: 'one', id })} onAdded={() => go({ at: 'added' })} onComputer={() => go({ at: 'computer' })} onExtra={setExtra} />
      ) : (
        <>
          <header className="cx-head cx-head--sub">
            <button type="button" className="icon-btn" aria-label={L('ui.connectors.back')} title={L('ui.connectors.back')} onClick={back}>
              <Icon name="chevronBack" size={16} />
            </button>
            <h1>{place.at === 'added' ? L('ui.connectors.added') : place.at === 'computer' ? L('ui.pages.yourComputer') : ''}</h1>
            {close}
          </header>
          <div className="cx-body cx-body--narrow" ref={body} key={stack.length}>
            {place.at === 'added' ? (
              <Added agent={place.agent} onAgent={(agent) => setStack([...stack.slice(0, -1), { at: 'added', ...(agent ? { agent } : {}) }])} onOpen={(id) => go({ at: 'one', id })} onBrowse={back} />
            ) : place.at === 'computer' ? (
              <MyComputers />
            ) : (
              <OpenConnector id={place.id} onClose={back} />
            )}
          </div>
        </>
      )}
      {shop.dialogs}
      {flow && <ConnectFlow id={flow} near={nearAgent(behind)} onOpen={(id) => (setFlow(null), go({ at: 'one', id }))} onClose={() => setFlow(null)} />}
      {extra === 'import' && (
        <Modal usage="connector_import" title={L('ui.connectors.bringFromComputer')} onClose={() => setExtra(null)} className="connector-modal">
          <HarnessMcps onAdded={(id) => (setExtra(null), added(id))} />
        </Modal>
      )}
      {extra === 'own' && (
        <Modal usage="connector_setup" title={L('ui.connectors.makeYourOwn')} onClose={() => setExtra(null)} className="connector-modal cx-own">
          <AddConnector onDone={(id) => (setExtra(null), id && added(id))} />
        </Modal>
      )}
    </div>
  )
}

// The agent whose conversation or page is under the window: the one a new service is most likely for.
function nearAgent(behind?: View): string | undefined {
  const s = getState()
  const id = behind?.kind === 'agent' ? behind.id : behind?.kind === 'conversation' ? s.conversations.find((c) => c.id === behind.id && c.kind === 'dm')?.name : undefined
  return liveAgents(s.agents).some((a) => a.id === id) ? id : undefined
}

// Someone who isn't an admin: their own accounts to connect, and the team's to read.
function ForMembers({ close }: { close: ReactNode }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const personal = connectors.some(isPersonal)
  return (
    <div className="cx">
      <header className="cx-head">
        <h1>{L('ui.pages.connectors')}</h1>
        {close}
      </header>
      <div className="cx-body cx-body--narrow">
        <p className="muted cx-lede">{personal ? L('ui.pages.servicesTheAgentsWorkWith') : L('ui.pages.servicesTheTeamsAgentsWork')}</p>
        <MyComputers />
        {personal ? (
          <MemberConnectors status={STATUS()} />
        ) : connectors.length === 0 ? (
          <p className="muted">{L('ui.pages.noConnectorsYet')}</p>
        ) : (
          <div className="table">
            {connectors.map((c) => (
              <div key={c.id} className="table__row">
                <ConnectorTile c={c} size={20} />
                <span className="grow">
                  <strong>{c.name}</strong> <span className="muted small">· {L('ui.pages.toolscountTools2', { toolsCount: c.tools.filter((t) => t.enabled).length })}</span>
                </span>
                <span className={`tag ${STATUS()[c.status].tone}`}>{STATUS()[c.status].label}</span>
              </div>
            ))}
          </div>
        )}
        <AdminOnly>{L('ui.pages.onlyAnAdminAddsAuthorizes')}</AdminOnly>
      </div>
    </div>
  )
}

// One line of any list here: the mark, the name, one thing about it, and what there is to do on the right.
// A row that opens something is pressed anywhere; what's on the right keeps its own click.
function Row({ tile, name, about, warn, error, open, children }: { tile: ReactNode; name: string; about: ReactNode; warn?: boolean; error?: boolean; open?: () => void; children?: ReactNode }): ReactNode {
  return (
    <div className={`cx-row ${open ? 'is-open' : ''}`}>
      {open && <button type="button" className="cx-row__hit" aria-label={L('ui.connectors.openName', { name })} onClick={open} />}
      {tile}
      <span className="cx-row__text">
        <strong>{name}</strong>
        <span className={warn ? 'is-warn' : error ? 'is-error' : ''}>{about}</span>
      </span>
      {children}
    </div>
  )
}

const arrow = (
  <span className="cx-row__go" aria-hidden>
    <Icon name="chevron" size={14} />
  </span>
)

// A connector already here, on any list: its state while it needs something, else who uses it. On one that is each
// person's, how many connected, and the way to connect mine. `faces`: who uses it, as faces too. `children`: instead
// of the arrow on the right (an agent's access to it).
function AddedRow({ c, onOpen, faces = false, children }: { c: Connector; onOpen: (id: string) => void; faces?: boolean; children?: ReactNode }): ReactNode {
  const agents = useStore((s) => liveAgents(s.agents))
  const users = usersOf(c, agents)
  const open = (): void => onOpen(c.id)
  const tile = <ConnectorTile c={c} size={40} />
  if (isPersonal(c) && !children) return <PersonalRow c={c} tile={tile} open={open} />
  const fresh = c.tools.filter((t) => t.isNew).length
  const wrong = stopped(c)
  return (
    <Row
      tile={tile}
      name={c.name}
      open={open}
      warn={wrong}
      about={wrong || c.status === 'connecting' ? (c.status === 'needs_auth' ? L('ui.connectors.needsSignIn') : c.status === 'error' ? L('ui.connectors.stoppedWorking') : L('ui.connectorStore.connecting')) : fresh > 0 ? L('ui.connectorStore.freshNewTools', { fresh }) : whoUsesIt(users)}
    >
      {children ?? (
        <>
          {c.status === 'needs_auth' && !isPersonal(c) ? (
            <button type="button" className="cx-pill is-warn" onClick={() => authorizeConnector(c.id)}>
              {L('ui.connectors.signIn')}
            </button>
          ) : (
            <>
              {faces && <AgentFaces ids={users.map((a) => a.id)} />}
              {arrow}
            </>
          )}
        </>
      )}
    </Row>
  )
}

function PersonalRow({ c, tile, open }: { c: Connector; tile: ReactNode; open: () => void }): ReactNode {
  const everyone = useStore((s) => s.people.length)
  const { busy, error, connect } = useMyAccount(c.id)
  const state = myAccountState(c)
  return (
    <Row tile={tile} name={c.name} open={open} error={!!error} about={error || `${connectedCount(c, everyone)}${c.mine ? ` · ${L('ui.connectorStore.mineLabel', { label: state.label })}` : ''}`}>
      {c.mine ? (
        arrow
      ) : (
        <button type="button" className="cx-pill" disabled={busy} onClick={() => (usesToken(c) ? open() : void connect())}>
          {busy ? L('ui.connectorStore.connecting') : L('ui.connectorStore.connectMine')}
        </button>
      )}
    </Row>
  )
}

type Shop = ReturnType<typeof useCatalogConnect>

// The store: what's popular, a few of each kind, one category, or what a search finds. A service already here shows
// how it is instead of Connect, in its place.
function Storefront({ shop, body, close, onOpen, onAdded, onComputer, onExtra }: { shop: Shop; body: React.RefObject<HTMLDivElement | null>; close: ReactNode; onOpen: (id: string) => void; onAdded: () => void; onComputer: () => void; onExtra: (what: 'own' | 'import') => void }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState<CatalogCategory | null>(null)
  const top = (): void => void (body.current && (body.current.scrollTop = 0))
  const here = new Map<string, Connector>()
  for (const c of connectors) {
    const id = entryOf(c)?.id
    if (id && !here.has(id)) here.set(id, c)
  }
  const waiting = connectors.some(stopped)
  const server = windowless()
  const row = (e: CatalogEntry): ReactNode => {
    const c = here.get(e.id)
    if (c) return <AddedRow key={e.id} c={c} onOpen={onOpen} />
    const failed = shop.error?.id === e.id
    const busy = shop.busy === e.id
    return (
      <Row key={e.id} tile={<CatalogLogo entry={e} size={40} />} name={e.name} error={failed} about={failed ? shop.error!.text : e.about()}>
        <button type="button" className="cx-pill" disabled={shop.busy !== null} aria-label={`${shop.personal(e) ? L('ui.connectorStore.add') : L('ui.connectorStore.connect')} ${e.name}`} onClick={() => shop.connect(e)}>
          {busy ? L('ui.connectorStore.connecting') : shop.personal(e) ? L('ui.connectorStore.add') : L('ui.connectorStore.connect')}
        </button>
      </Row>
    )
  }
  const entries = (ids: string[]): CatalogEntry[] => ids.map((id) => CATALOG.find((e) => e.id === id)).filter((e): e is CatalogEntry => !!e)
  const computer = server && (
    <Row key="computer" tile={<span className="catalog__logo catalog__logo--own cx-tile"><Icon name="laptop" size={19} /></span>} name={L('ui.pages.yourComputer')} about={L('ui.connectors.computerAbout')} open={onComputer}>
      {arrow}
    </Row>
  )
  const words = fold(query)
  // Added by hand, they are in no catalog: a search finds them by name.
  const byHand = words ? connectors.filter((c) => !entryOf(c) && fold(c.name).includes(words)) : []
  const found = words ? searchCatalog(query) : only ? CATALOG.filter((e) => e.category === only).sort((a, b) => a.name.localeCompare(b.name)) : []
  const showsComputer = !!words && fold(`${L('ui.pages.yourComputer')} ${L('ui.connectors.computerAbout')}`).includes(words)
  return (
    <>
      <header className="cx-head">
        <h1>{L('ui.pages.connectors')}</h1>
        {connectors.length > 0 && (
          <button type="button" className="cx-added" onClick={onAdded}>
            <span className="cx-added__logos" aria-hidden>
              {connectors.slice(0, 3).map((c) => (
                <ConnectorTile key={c.id} c={c} size={24} />
              ))}
            </span>
            <span>{L('ui.connectors.nConnected', { n: connectors.length })}</span>
            {waiting && <span className="ws-dot" aria-label={L('ui.connectors.oneNeedsYou')} title={L('ui.connectors.oneNeedsYou')} />}
            <Icon name="chevron" size={13} />
          </button>
        )}
        {close}
      </header>
      <div className="cx-find">
        <label>
          <Icon name="search" size={16} />
          <input type="text" value={query} placeholder={L('ui.connectorStore.searchByServiceOrTask')} aria-label={L('ui.connectorStore.searchConnectors')} onChange={(e) => (setQuery(e.target.value), setOnly(null), top())} />
        </label>
      </div>
      <div className="cx-cats" role="group" aria-label={L('ui.connectorStore.categories')}>
        {[{ id: null, name: L('ui.connectorStore.all') }, ...CATEGORIES()].map((cat) => (
          <button key={cat.id ?? 'all'} type="button" aria-pressed={only === cat.id} onClick={() => (setOnly(cat.id as CatalogCategory | null), setQuery(''), top())}>
            {cat.name}
          </button>
        ))}
      </div>
      <div className="cx-body" ref={body}>
        {words || only ? (
          <>
            {only === 'google' &&
              (shop.apps.google ? (
                <button type="button" className="link small cx-note" onClick={() => shop.setAppSetup({ provider: 'google' })}>
                  {L('ui.connectorStore.yourGoogleApp')}
                </button>
              ) : (
                <p className="muted small cx-note">{L('ui.connectorStore.googleAsksForAnAppOfYour')}</p>
              ))}
            {found.length + byHand.length > 0 || showsComputer ? (
              <div className="cx-grid">
                {showsComputer && computer}
                {byHand.map((c) => (
                  <AddedRow key={c.id} c={c} onOpen={onOpen} />
                ))}
                {found.map(row)}
              </div>
            ) : (
              <div className="cx-none">
                <strong>{L('ui.connectors.nothingCalled', { query: query.trim() })}</strong>
                <span className="muted">{L('ui.connectors.makeOneForIt')}</span>
              </div>
            )}
          </>
        ) : (
          <>
            <section className="cx-sec">
              <h2>{L('ui.connectorStore.popular')}</h2>
              <div className="cx-grid">
                {entries(server ? POPULAR.slice(0, 5) : POPULAR).map(row)}
                {computer}
              </div>
            </section>
            {PICKS.map(([cat, ids]) => (
              <section key={cat} className="cx-sec">
                <h2>
                  {CATEGORIES().find((c) => c.id === cat)!.name}
                  {CATALOG.filter((e) => e.category === cat).length > ids.length && (
                    <button type="button" onClick={() => (setOnly(cat), top())}>
                      {L('ui.connectors.seeAll')}
                    </button>
                  )}
                </h2>
                <div className="cx-grid">{entries(ids).map(row)}</div>
              </section>
            ))}
          </>
        )}
        {shop.several && <p className="muted small cx-note">{L('ui.connectorStore.mailCalendarAndDocuments')}</p>}
        <section className="cx-sec cx-sec--own">
          <h2>{L('ui.connectors.didntFindYours')}</h2>
          <Row tile={<span className="catalog__logo cx-tile cx-tile--plus"><Icon name="plus" size={18} /></span>} name={L('ui.connectors.yourOwn')} about={L('ui.connectors.yourOwnAbout')}>
            <button type="button" className="cx-pill" aria-label={L('ui.connectors.makeYourOwn')} onClick={() => onExtra('own')}>
              {L('ui.connectors.make')}
            </button>
          </Row>
          <Row tile={<span className="catalog__logo cx-tile cx-tile--plus"><Icon name="down" size={18} /></span>} name={L('ui.connectors.bringFromComputer')} about={L('ui.connectors.bringFromComputerAbout')}>
            <button type="button" className="cx-pill" aria-label={L('ui.connectors.bringFromComputer')} onClick={() => onExtra('import')}>
              {L('ui.connectors.bring')}
            </button>
          </Row>
        </section>
      </div>
    </>
  )
}

// The agents most talked to first (their conversation opened last), for the few a big team's filter has room for.
function useAgentsByUse(): Agent[] {
  const agents = useStore((s) => liveAgents(s.agents))
  const recents = useStore((s) => s.recents)
  const conversations = useStore((s) => s.conversations)
  return useMemo(() => {
    const at = new Map(recents.map((id, i) => [conversations.find((c) => c.id === id && c.kind === 'dm')?.name, i]))
    return [...agents].sort((a, b) => (at.get(a.id) ?? 99) - (at.get(b.id) ?? 99))
  }, [agents, recents, conversations])
}

// What's added: what needs someone first, then the rest. Picking an agent turns it into what that agent uses, and
// what it doesn't yet, with its access to each one right there.
function Added({ agent, onAgent, onOpen, onBrowse }: { agent?: string; onAgent: (id?: string) => void; onOpen: (id: string) => void; onBrowse: () => void }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const split = useStore(sharesConnectors)
  const sorted = useAgentsByUse()
  const [picking, setPicking] = useState(false)
  const many = sorted.length > MANY_AGENTS
  const chosen = sorted.find((a) => a.id === agent)
  const first = many ? sorted.slice(0, 4) : sorted
  const chips = chosen && !first.includes(chosen) ? [...first.slice(0, -1), chosen] : first
  const waiting = connectors.filter(stopped)
  const fine = connectors.filter((c) => !stopped(c))
  const list = (title: string, of: Connector[], note = '', of2?: (c: Connector) => ReactNode): ReactNode =>
    of.length > 0 && (
      <section className="cx-sec">
        <h2>{title}</h2>
        {note && <p className="muted small cx-note">{note}</p>}
        {of.map((c) => (
          <AddedRow key={c.id} c={c} onOpen={onOpen} faces>
            {of2?.(c)}
          </AddedRow>
        ))}
      </section>
    )
  // A lent computer's agents are its person's to pick, on its own page.
  const reach = connectors.filter((c) => !nodeOf(c.url))
  const level = chosen && ((c: Connector): ReactNode => <AccessLevel agent={chosen} c={c} />)
  return (
    <>
      {sorted.length > 0 && connectors.length > 0 && (
        <div className="cx-who" role="group" aria-label={L('ui.connectors.whoUsesThem')}>
          <button type="button" className="cx-who__all" aria-pressed={!chosen} onClick={() => onAgent()}>
            {L('ui.connectors.everyone')}
          </button>
          {chips.map((a) => (
            <button key={a.id} type="button" aria-pressed={chosen?.id === a.id} onClick={() => onAgent(a.id)}>
              <AgentAvatar agent={a} size={24} still />
              {a.name}
            </button>
          ))}
          {many && (
            <button type="button" className="cx-who__all" onClick={() => setPicking(true)}>
              {L('ui.connectors.seeAllN', { n: sorted.length })}
            </button>
          )}
        </div>
      )}
      {connectors.length === 0 ? (
        <div className="cx-none">
          <strong>{L('ui.connectorStore.noServicesYet')}</strong>
          <button type="button" className="btn btn--sm" onClick={onBrowse}>
            {L('ui.connectors.seeServices')}
          </button>
        </div>
      ) : chosen ? (
        <>
          {list(L('ui.connectors.nameUses', { name: chosen.name }), reach.filter((c) => (chosen.grants[c.id] ?? 'none') !== 'none'), '', level)}
          {list(L('ui.connectors.nameDoesntUse', { name: chosen.name }), reach.filter((c) => (chosen.grants[c.id] ?? 'none') === 'none'), '', level)}
        </>
      ) : (
        <>
          {list(L('ui.connectors.needsYou'), waiting)}
          {split ? (
            <>
              {list(L('ui.connectorStore.teams'), fine.filter((c) => !isPersonal(c)), L('ui.connectorStore.adminConnectsItTheAgents'))}
              {list(L('ui.connectorStore.eachPersons'), fine.filter(isPersonal), `${L('ui.connectorStore.eachPersonConnectsTheirOwn')} ${L('ui.connectorStore.youSeeHowManyPeopleConnected')}`)}
            </>
          ) : (
            list(waiting.length ? L('ui.connectors.working') : '', fine)
          )}
        </>
      )}
      {picking && <AgentPicker onPick={(id) => (setPicking(false), onAgent(id))} onClose={() => setPicking(false)} />}
    </>
  )
}

// ---------- picking agents, when they are many ----------

// A search and the channels: the two ways to reach someone in a team too big to read through.
function useFind(agents: Agent[]): { shown: Agent[]; field: ReactNode; query: string; channels: { id: string; name: string; members: Agent[] }[] } {
  const [query, setQuery] = useState('')
  const conversations = useStore((s) => s.conversations)
  const channels = useMemo(
    () =>
      conversations
        .filter((c) => c.kind === 'channel' && !c.pair && !c.archived)
        .map((c) => ({ id: c.id, name: c.name, members: agents.filter((a) => c.members.includes(a.id)) }))
        .filter((c) => c.members.length > 1)
        .slice(0, 8),
    [conversations, agents]
  )
  const words = fold(query)
  return {
    query,
    channels,
    shown: words ? agents.filter((a) => fold(`${a.name} ${a.role} ${channels.filter((c) => c.members.includes(a)).map((c) => c.name).join(' ')}`).includes(words)) : agents,
    field: (
      <label className="cx-seek">
        <Icon name="search" size={15} />
        <input type="text" value={query} placeholder={L('ui.connectors.findAgent')} aria-label={L('ui.connectors.findAgent')} onChange={(e) => setQuery(e.target.value)} />
      </label>
    )
  }
}

// The whole team as faces, to look at one agent's services.
function AgentPicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }): ReactNode {
  const agents = useAgentsByUse()
  const connectors = useStore((s) => s.connectors)
  const { shown, field, query, channels } = useFind(agents)
  const [channel, setChannel] = useState<string | null>(null)
  const inIt = channels.find((c) => c.id === channel)?.members
  const list = inIt ? shown.filter((a) => inIt.includes(a)) : shown
  return (
    <Modal usage="connector_who" title={L('ui.connectors.yourTeam')} onClose={onClose} className="cx-sheet cx-sheet--wide">
      {field}
      {channels.length > 0 && (
        <div className="cx-chips" role="group" aria-label={L('ui.connectors.channels')}>
          <button type="button" aria-pressed={!channel} onClick={() => setChannel(null)}>
            {L('ui.connectors.everyone')}
          </button>
          {channels.map((c) => (
            <button key={c.id} type="button" aria-pressed={channel === c.id} onClick={() => setChannel(c.id)}>
              #{c.name}
            </button>
          ))}
        </div>
      )}
      <div className="cx-crew">
        {list.map((a) => (
          <button key={a.id} type="button" onClick={() => onPick(a.id)}>
            <AgentAvatar agent={a} size={46} still />
            <strong>{a.name}</strong>
            <span>{a.role}</span>
            <span>{L('ui.connectorStore.servicesCount', { n: connectors.filter((c) => !nodeOf(c.url) && (a.grants[c.id] ?? 'none') !== 'none').length })}</span>
          </button>
        ))}
        {!list.length && <p className="muted">{L('ui.connectors.noAgentCalled', { query })}</p>}
      </div>
    </Modal>
  )
}

// Who uses a service, ticked: right after connecting it, or later from its page (`edit`). Everyone left out sees
// nothing of it. What is given is one level for those ticked now; someone who already had theirs keeps it.
function WhoUses({ c, near, edit = false, onDone, onClose }: { c: Connector; near?: string; edit?: boolean; onDone: (ids: string[]) => void; onClose: () => void }): ReactNode {
  const sorted = useAgentsByUse()
  const had = useMemo(() => usersOf(c, sorted).map((a) => a.id), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<string[]>(() => (edit ? had : had.length ? had : near ? [near] : sorted.length === 1 ? [sorted[0]!.id] : []))
  const [level, setLevel] = useState<GrantLevel>('read_write')
  // The ones ticked at the start stay on top, in place while ticks change.
  const order = useMemo(() => [...sorted].sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id))), [sorted]) // eslint-disable-line react-hooks/exhaustive-deps
  const { shown, field, query, channels } = useFind(order)
  const many = sorted.length > MANY_AGENTS
  const names = sorted.filter((a) => picked.includes(a.id)).map((a) => a.name)
  const flip = (ids: string[]): void => {
    const all = ids.every((id) => picked.includes(id))
    setPicked(all ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])])
  }
  const save = (): void => {
    for (const a of sorted) {
      const now = picked.includes(a.id)
      if (now !== had.includes(a.id)) setGrant(a.id, c.id, now ? level : 'none')
    }
    onDone(picked)
  }
  return (
    <Modal usage="connector_who" title={L('ui.connectors.whoWillUse', { service: c.name })} onClose={onClose} className="cx-sheet">
      <p className="muted small modal__lead">{L('ui.connectors.leftOutSeesNothing')}</p>
      {many && field}
      {many && channels.length > 0 && (
        <div className="cx-chips" role="group" aria-label={L('ui.connectors.channels')}>
          <button type="button" aria-pressed={picked.length === sorted.length} onClick={() => flip(sorted.map((a) => a.id))}>
            {L('ui.connectors.everyone')}
          </button>
          {channels.map((ch) => (
            <button key={ch.id} type="button" aria-pressed={ch.members.every((a) => picked.includes(a.id))} onClick={() => flip(ch.members.map((a) => a.id))}>
              #{ch.name}
            </button>
          ))}
        </div>
      )}
      <div className="cx-pick">
        {shown.map((a) => (
          <button key={a.id} type="button" role="checkbox" aria-checked={picked.includes(a.id)} onClick={() => flip([a.id])}>
            <AgentAvatar agent={a} size={34} still />
            <span className="cx-row__text">
              <strong>{a.name}</strong>
              {a.role && <span>{a.role}</span>}
            </span>
            <i aria-hidden>
              <Icon name="check" size={13} />
            </i>
          </button>
        ))}
        {!shown.length && <p className="muted">{sorted.length ? L('ui.connectors.noAgentCalled', { query }) : L('ui.pages.noAgentsYet')}</p>}
      </div>
      <div className="cx-sheet__foot">
        <div className="row row--between small">
          <span className="muted">{L('ui.connectors.whatTheyCanDo')}</span>
          <AccessPill value={level} options={LEVELS().slice(1)} label={L('ui.connectors.whatTheyCanDo')} onChange={setLevel} />
        </div>
        <button type="button" className="btn btn--primary" onClick={save}>
          {edit ? L('ui.pages.save') : picked.length === 0 ? L('ui.connectors.decideLater') : names.length > 2 ? L('ui.connectors.giveToN', { n: names.length }) : L('ui.connectors.giveTo', { names: names.join(L('ui.connectors.and')) })}
        </button>
      </div>
    </Modal>
  )
}

// ---------- connecting one ----------

// From the click to someone using it: the sign-in, waited for right here (it ends in the browser), then who uses it,
// then something to ask. Closing it along the way leaves the connector on the list, as it is.
function ConnectFlow({ id, near, onOpen, onClose }: { id: string; near?: string; onOpen: (id: string) => void; onClose: () => void }): ReactNode {
  const c = useStore((s) => s.connectors.find((x) => x.id === id))
  const [users, setUsers] = useState<string[] | null>(null)
  const server = windowless()
  const status = c?.status
  const asked = useRef(false)
  // On a server nothing opens by itself: the sign-in page is handed over to be opened here.
  useEffect(() => {
    if (!server || status !== 'needs_auth' || asked.current) return
    asked.current = true
    authorizeConnector(id)
  }, [server, status, id])
  if (!c) return null
  if (users) return <Ready c={c} users={users} onClose={onClose} />
  if (status === 'connected') return <WhoUses c={c} near={near} onDone={(ids) => (ids.length ? setUsers(ids) : onClose())} onClose={onClose} />
  const failed = status === 'error' || status === 'disconnected'
  const signs = c.auth === 'oauth' && !c.setupRequired
  return (
    <Modal usage="connector_setup" title={c.name} onClose={onClose} className="cx-sheet">
      <div className="cx-wait" role="status">
        <ConnectorTile c={c} size={60} />
        <strong>{failed ? L('ui.pages.couldntConnect') : signs ? L('ui.connectors.finishInBrowser') : L('ui.connectorStore.connecting')}</strong>
        <p className="muted small">{failed ? c.error : signs ? L('ui.connectors.weGoOnFromHere') : L('ui.connectors.takesAMoment')}</p>
      </div>
      <div className="cx-sheet__foot">
        {failed ? (
          <button type="button" className="btn btn--primary" onClick={() => (signs ? authorizeConnector(id) : reconnectConnector(id))}>
            {L('ui.connectors.tryAgain')}
          </button>
        ) : (
          signs && (
            <button type="button" className="btn" onClick={() => authorizeConnector(id)}>
              {L('ui.connectors.openPageAgain')}
            </button>
          )
        )}
        <button type="button" className="btn btn--ghost" onClick={() => (failed ? onOpen(id) : onClose())}>
          {failed ? L('ui.pages.seeDetails') : L('ui.connectors.later')}
        </button>
      </div>
    </Modal>
  )
}

// Writes in the agent's message box and goes there: what to ask is the person's to send.
function askIt(agentId: string, text: string): void {
  dmWith(agentId).then(
    (id) => {
      if (text && !composerDraft(id).trim()) setComposerDraft(id, text)
      navigate({ kind: 'conversation', id })
    },
    (e: unknown) => toast(`${L('ui.store.iCouldntOpenTheConversation')} ${e instanceof Error ? e.message : ''}`.trim())
  )
}

function Ready({ c, users, onClose }: { c: Connector; users: string[]; onClose: () => void }): ReactNode {
  const who = useStore((s) => s.agents.filter((a) => users.includes(a.id)))
  const first = who[0]
  const asks = ASKS[entryOf(c)?.id ?? '']?.() ?? []
  const names = who.map((a) => a.name)
  return (
    <Modal usage="connector_setup" title={c.name} onClose={onClose} className="cx-sheet">
      <div className="cx-wait">
        <span className="cx-wait__link">
          <ConnectorTile c={c} size={56} />
          <i aria-hidden />
          <span className="cx-wait__faces">
            {who.slice(0, 3).map((a) => (
              <AgentAvatar key={a.id} agent={a} size={52} still />
            ))}
          </span>
        </span>
        <strong>{names.length > 2 ? L('ui.connectors.nCanUse', { n: names.length, service: c.name }) : L('ui.connectors.canUse', { names: names.join(L('ui.connectors.and')), n: names.length, service: c.name })}</strong>
      </div>
      {first && asks.length > 0 && (
        <div className="cx-asks">
          {asks.map((q) => (
            <button key={q} type="button" onClick={() => askIt(first.id, q)}>
              <span>{q}</span>
              <Icon name="chevron" size={13} />
            </button>
          ))}
        </div>
      )}
      <div className="cx-sheet__foot">
        {first && (
          <button type="button" className="btn btn--primary" onClick={() => askIt(first.id, '')}>
            {L('ui.connectors.talkTo', { name: first.name })}
          </button>
        )}
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          {L('ui.connectorStore.notNow')}
        </button>
      </div>
    </Modal>
  )
}

// ---------- a service's page ----------

function OpenConnector({ id, onClose }: { id: string; onClose: () => void }): ReactNode {
  const c = useStore((s) => s.connectors.find((x) => x.id === id))
  return c ? <ConnectorDetails c={c} onClose={onClose} /> : null
}

export function ConnectorDetails({ c, onClose }: { c: Connector; onClose: () => void }): ReactNode {
  const agents = useStore((s) => liveAgents(s.agents))
  const users = usersOf(c, agents)
  const entry = entryOf(c)
  const own = entry?.app // signs in with the person's own app: it can be changed here
  const [changing, setChanging] = useState(false)
  const [picking, setPicking] = useState(false)
  const [all, setAll] = useState(false)
  // With people: whose its account is. One that is each person's has no team account, so nothing of the
  // connector's own state (always disconnected), sign-in or token shows: only the reader's own account.
  const shared = useStore(sharesConnectors)
  const personal = isPersonal(c)
  const node = !!nodeOf(c.url)
  const needsSignIn = !personal && !c.setupRequired && (c.status === 'needs_auth' || (c.status === 'error' && c.auth === 'oauth'))
  const many = agents.length > MANY_AGENTS
  const listed = many ? (all ? users : users.slice(0, 5)) : agents
  return (
    <div className="cx-one">
      <div className="cx-hero">
        <ConnectorTile c={c} size={60} />
        <div className="cx-hero__text">
          <h2>{c.name}</h2>
          {personal ? (
            <span className="tag tag--agent">{L('ui.pages.eachPersons')}</span>
          ) : (
            <span className="catalog__state small">
              <span className={`catalog__dot ${STATUS()[c.status].tone}`} />
              {STATUS()[c.status].label}
            </span>
          )}
        </div>
        {needsSignIn ? (
          // An OAuth renewal that failed "for a passing reason" leaves it in error, where Reconnect never opens the browser.
          <button className="btn btn--primary btn--sm" onClick={() => authorizeConnector(c.id)}>
            {L('ui.pages.authorizeInTheBrowser')}
          </button>
        ) : (
          !personal &&
          (c.status === 'error' || c.status === 'disconnected') && (
            <button className="btn btn--sm" onClick={() => reconnectConnector(c.id)}>
              {L('ui.pages.reconnect')}
            </button>
          )
        )}
      </div>
      {!personal && c.error && (
        <div className="note note--error">
          {c.error}
          {c.errorDetail && c.errorDetail !== c.error && (
            <details className="engine-problem__more note__more">
              <summary>{L('ui.pages.seeDetails')}</summary>
              <pre>{c.errorDetail}</pre>
            </details>
          )}
        </div>
      )}
      {shared && !node && (
        <section className="cx-block">
          <div className="cx-box cx-box--pad">
            <ConnectorWhose c={c} />
          </div>
        </section>
      )}

      <section className="cx-block">
        <h3>
          {L('ui.connectors.whoUses')}
          {many && !node && <span>{L('ui.connectors.nOfTotal', { n: users.length, total: agents.length })}</span>}
        </h3>
        {node ? (
          <div className="cx-box cx-box--pad">
            <ComputerAgents connectorId={c.id} />
          </div>
        ) : agents.length ? (
          <div className="cx-box">
            {listed.map((a) => (
              <div key={a.id} className="cx-line">
                <AgentAvatar agent={a} size={30} still />
                <span className="cx-row__text">
                  <strong>{a.name}</strong>
                  {a.role && <span>{a.role}</span>}
                </span>
                <AccessLevel agent={a} c={c} />
              </div>
            ))}
            {many && users.length > 5 && (
              <button type="button" className="cx-line cx-line--more" onClick={() => setAll(!all)}>
                {all ? L('ui.connectors.showLess') : L('ui.connectors.showMoreN', { n: users.length - 5 })}
              </button>
            )}
            {many && (
              <button type="button" className="cx-line cx-line--add" onClick={() => setPicking(true)}>
                <Icon name="plus" size={15} /> {users.length ? L('ui.connectors.changeWhoUses') : L('ui.connectors.pickWhoUses')}
              </button>
            )}
          </div>
        ) : (
          <p className="muted small">{L('ui.pages.noAgentsYet')}</p>
        )}
      </section>

      {c.tools.length > 0 && <WhatItDoes c={c} />}

      <details className="cx-more">
        <summary>
          <Icon name="chevron" size={13} /> {L('ui.connectors.moreSettings')}
        </summary>
        <div className="cx-more__body">
          <div className="conn-modal__how">
            <strong className="small">{L('ui.pages.pictureTitle')}</strong>
            <ConnectorIconPicker c={c} />
          </div>
          {!personal && c.kind === 'remote' && c.auth === 'token' && <ConnectorToken id={c.id} github={entry?.id === 'github'} />}
          {!entry && !node && <ConnectorTimeout c={c} />}
          {own && (
            <div>
              <button className="btn btn--sm" onClick={() => setChanging(true)}>
                {own.provider === 'google' ? L('ui.pages.yourGoogleApp') : L('ui.pages.yourSlackApp')}
              </button>
            </div>
          )}
          {!entry && !node ? (
            <ConnectorEdit c={c} address={address(c)} />
          ) : (
            <div className="conn-modal__how">
              <strong className="small">{L('ui.pages.howItRuns')}</strong>
              <span className="mono small conn-modal__address">{address(c)}</span>
              {c.kind === 'stdio' && <span className="muted small">{L('ui.pages.localConnectorRunsAProcess')}</span>}
            </div>
          )}
          {entry?.warning && <ThirdPartyWarning text={entry.warning()} />}
          <div className="row row--between">
            {!personal && c.status === 'connected' ? (
              <button className="btn btn--sm" onClick={() => reconnectConnector(c.id)}>
                {L('ui.pages.refreshTools')}
              </button>
            ) : (
              <span />
            )}
            <button
              className="btn btn--ghost btn--sm conn-modal__remove"
              onClick={() =>
                void confirmDialog({
                  title: L('ui.pages.removeName', { name: c.name }),
                  body: L('ui.pages.agentsLoseAccessToItsTools'),
                  confirm: L('ui.pages.removeName2', { name: c.name })
                }).then((ok) => ok && (removeConnector(c.id), onClose()))
              }
            >
              {L('ui.pages.removeName2', { name: c.name })}
            </button>
          </div>
        </div>
      </details>
      {changing && own && <OwnAppSetup provider={own.provider} onClose={() => setChanging(false)} />}
      {picking && <WhoUses c={c} edit onDone={() => setPicking(false)} onClose={() => setPicking(false)} />}
    </div>
  )
}

type Group = ToolClass | 'other'
type Say = 'on' | 'ask' | 'off'
const allHighRisk = (t: ConnectorTool): boolean => t.lockedHighRisk || t.highRisk

// What it may do, in three lines instead of one per tool: reading, changing, and what can't be undone. Each line
// answers for all its tools at once, and opens into them for whoever wants to settle one by one. Whether a sensitive
// one asks is each agent's autonomy to say, unless it is set to always ask here (the tools' "high risk").
function WhatItDoes({ c }: { c: Connector }): ReactNode {
  const [open, setOpen] = useState<Group | null>(null)
  const personal = isPersonal(c)
  const groupOf = (t: ConnectorTool): Group => (perCallTool(c.url, t.name) || !t.cls ? 'other' : t.cls)
  const words: Record<Group, [string, string]> = {
    read: [L('ui.connectors.toRead'), L('ui.connectors.toReadHint')],
    write: [L('ui.connectors.toWrite'), L('ui.connectors.toWriteHint')],
    sensitive: [L('ui.connectors.toSend'), L('ui.connectors.toSendHint')],
    other: [L('ui.connectors.toDecide'), L('ui.connectors.toDecideHint')]
  }
  const options = (g: Group): PillOption<Say>[] => [
    g === 'sensitive'
      ? { value: 'on', label: L('ui.connectors.asTheAgent'), hint: L('ui.connectors.asTheAgentHint'), tone: 'write' }
      : { value: 'on', label: L('ui.connectors.onItsOwn'), hint: L('ui.connectors.onItsOwnHint'), tone: 'write' },
    ...(g === 'sensitive' ? [{ value: 'ask' as const, label: L('ui.connectors.alwaysAsks'), hint: L('ui.connectors.alwaysAsksHint'), tone: 'ask' as const }] : []),
    { value: 'off', label: L('ui.connectors.blocked'), hint: L('ui.connectors.blockedHint'), tone: 'never' }
  ]
  const now = (g: Group, tools: ConnectorTool[]): Say | null => {
    const on = tools.filter((t) => t.enabled)
    if (!on.length) return 'off'
    if (on.length < tools.length) return null
    if (g !== 'sensitive') return 'on'
    return tools.every(allHighRisk) ? 'ask' : tools.some((t) => t.highRisk && !t.lockedHighRisk) ? null : 'on'
  }
  const set = (g: Group, tools: ConnectorTool[], v: Say): void =>
    updateTools(
      c.id,
      tools.map((t) => t.name),
      v === 'off' ? { enabled: false } : g === 'sensitive' ? { enabled: true, highRisk: v === 'ask' } : { enabled: true }
    )
  return (
    <section className="cx-block">
      <h3>{L('ui.connectors.whatItMayDo')}</h3>
      <div className="cx-box">
        {([...CLASS_ORDER, 'other'] as Group[]).map((g) => {
          const tools = c.tools.filter((t) => groupOf(t) === g)
          if (!tools.length) return null
          const fresh = tools.filter((t) => t.isNew).length
          return (
            <div key={g} className="cx-group">
              <div className="cx-line">
                <button type="button" className="cx-fold" aria-expanded={open === g} onClick={() => setOpen(open === g ? null : g)}>
                  <Icon name="chevron" size={13} />
                  <span className="cx-row__text">
                    <strong>
                      {words[g][0]}
                      {fresh > 0 && <span className="tag tag--warn tools__new">{L('ui.connectorStore.freshNewTools', { fresh })}</span>}
                    </strong>
                    <span>{L('ui.connectors.nActions', { n: tools.length, hint: words[g][1] })}</span>
                  </span>
                </button>
                {g !== 'other' && <AccessPill value={now(g, tools)} options={options(g)} label={words[g][0]} placeholder={L('ui.connectors.inPart')} onChange={(v) => set(g, tools, v)} />}
              </div>
              {open === g && (
                <div className="cx-tools">
                  <div className="tools__head small muted">
                    <span>{L('ui.pages.tool')}</span>
                    <span>{L('ui.pages.class')}</span>
                    <span>{L('ui.pages.highRisk')}</span>
                    <span>{L('ui.pages.on')}</span>
                  </div>
                  {tools.map((t) => (
                    <ToolRow key={t.name} c={c} t={t} />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="hint">{L('ui.pages.newToolsTheServerPublishes')}</p>
      {personal && <p className="hint">{L('ui.pages.classesAndWhatIsOnHoldFor')}</p>}
    </section>
  )
}

function ToolRow({ c, t }: { c: Connector; t: ConnectorTool }): ReactNode {
  // A runner (Composio's) has no class of its own: each call counts as what it runs.
  const runner = perCallTool(c.url, t.name)
  return (
    <div className={`tools__row ${t.enabled ? '' : 'is-off'}`} title={t.description}>
      <code>
        {t.name}
        {t.isNew && <span className="tag tag--warn tools__new">{L('ui.pages.new')}</span>}
      </code>
      {runner ? (
        <span className="small muted" title={L('ui.pages.readsRunRightAwayWritesNeed')}>
          {L('ui.pages.perCall')}
        </span>
      ) : (
        <AccessPill
          value={t.cls ?? null}
          label={t.name}
          onChange={(v) => updateTool(c.id, t.name, { cls: v })}
          // The server's floor (a node's command or file write): the classes under it aren't offered.
          options={CLASS_ORDER.slice(t.floor ? CLASS_ORDER.indexOf(t.floor) : 0).map((k) => ({ value: k, label: CLASS_LABEL()[k], tone: CLASS_TONE[k], hint: CLASS_HINT()[k] }))}
          placeholder={L('ui.pages.pickAClass')}
        />
      )}
      <input
        type="checkbox"
        aria-label={`${L('ui.pages.highRisk')}: ${t.name}`}
        // Marked by the computer's owner (a node): it stays on.
        disabled={t.lockedHighRisk || (t.cls !== 'sensitive' && !runner)}
        checked={t.lockedHighRisk || (t.highRisk && (t.cls === 'sensitive' || runner))}
        title={t.lockedHighRisk ? L('ui.pages.computersOwnerMarkedItHigh') : undefined}
        onChange={(e) => updateTool(c.id, t.name, { highRisk: e.target.checked })}
      />
      <Toggle on={t.enabled} onChange={(v) => updateTool(c.id, t.name, { enabled: v })} />
    </div>
  )
}

// ---------- the parts a service's page is made of ----------

const CLASS_ORDER: ToolClass[] = ['read', 'write', 'sensitive']
const CLASS_TONE: Record<ToolClass, PillTone> = { read: 'read', write: 'write', sensitive: 'ask' }
const CLASS_HINT = (): Record<ToolClass, string> => ({ read: L('ui.pages.classReadHint'), write: L('ui.pages.classWriteHint'), sensitive: L('ui.pages.classSensitiveHint') })
const CLASS_LABEL = (): Record<ToolClass, string> => ({ read: L('ui.pages.read2'), write: L('ui.pages.write'), sensitive: L('ui.pages.sensitive') })

export const STATUS = (): Record<Connector['status'], { label: string; tone: string }> => ({
  connected: { label: L('ui.pages.connected2'), tone: 'tag--ok' },
  connecting: { label: L('ui.pages.connecting'), tone: '' },
  needs_auth: { label: L('ui.pages.needsAuthorization2'), tone: 'tag--warn' },
  error: { label: L('ui.pages.didntConnect'), tone: 'tag--danger' },
  disconnected: { label: L('ui.pages.disconnected'), tone: 'tag--warn' }
})

// A server that comes inside Tucano has no command of its own to show: its name and version.
const address = (c: Connector): string =>
  c.kind === 'remote' ? (c.url ?? '') : isBuiltin(c.command) ? [`ms-365-mcp-server ${MS365_VERSION}`, ...(c.args ?? [])].join(' ') : [c.command, ...(c.args ?? [])].join(' ')

// Parses an optional custom timeout input (in seconds); blank means the 120 s default.
function parseTimeoutInput(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  if (!/^\d+$/.test(s))
    throw new Error(
      L('ui.pages.timeoutMustBeAWholeNumber', { connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })
    )
  const n = Number(s)
  if (n < CONNECTOR_TIMEOUT_MIN_S || n > CONNECTOR_TIMEOUT_MAX_S)
    throw new Error(
      L('ui.pages.timeoutMustBeAWholeNumber', { connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })
    )
  return n
}

// Per-call timeout on a custom connector, editable without removing and re-adding it.
function ConnectorTimeout({ c }: { c: Connector }): ReactNode {
  const inputId = useId()
  const current = c.timeoutSeconds !== undefined ? String(c.timeoutSeconds) : ''
  const [value, setValue] = useState(current)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setValue(c.timeoutSeconds !== undefined ? String(c.timeoutSeconds) : '')
    setError(null)
    setSaved(false)
  }, [c.id, c.timeoutSeconds])
  const dirty = value.trim() !== current
  const apply = async (next: number | null): Promise<void> => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      await setConnectorTimeout(c.id, next)
      setValue(next !== null ? String(next) : '')
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))
    } finally {
      setBusy(false)
    }
  }
  const submit = (): void => {
    try {
      const parsed = parseTimeoutInput(value)
      void apply(parsed)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <form
      className="connector-timeout"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && dirty) submit()
      }}
    >
      <label className="small" htmlFor={inputId}>
        <strong>{L('ui.pages.callTimeoutS')}</strong>
      </label>
      <div className="row connector-timeout__row">
        <input
          id={inputId}
          className="connector-timeout__input"
          type="number"
          min={CONNECTOR_TIMEOUT_MIN_S}
          max={CONNECTOR_TIMEOUT_MAX_S}
          step={1}
          inputMode="numeric"
          value={value}
          placeholder={String(CONNECTOR_TIMEOUT_DEFAULT_S)}
          onChange={(e) => (setValue(e.target.value), setError(null), setSaved(false))}
        />
        <button type="submit" className="btn btn--sm" disabled={busy || !dirty}>
          {L('ui.pages.save')}
        </button>
        {c.timeoutSeconds !== undefined && (
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void apply(null)}>
            {L('ui.pages.useDefault')}
          </button>
        )}
        {saved && <span className="saved">{L('ui.pages.saved')}</span>}
      </div>
      <p className="muted small">
        {L('ui.pages.defaultConnectortimeoutdefaults', { connectorTimeoutDefaultS: CONNECTOR_TIMEOUT_DEFAULT_S, connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })}
      </p>
      {error && <p className="note note--error">{error}</p>}
    </form>
  )
}

// The token of a connector, set or replaced without removing it (which would lose the agents' access).
// A GitHub one can also sign in again by code, with Tucano's app.
function ConnectorToken({ id, github = false }: { id: string; github?: boolean }): ReactNode {
  const [pasting, setPasting] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = (): void => {
    setBusy(true)
    setError(null)
    setConnectorToken(id, token)
      .then(() => setToken(''))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }
  const field = (
    <div className="row">
      <input className="grow" type="password" value={token} placeholder={L('ui.pages.tokenOrOpReplacesTheCurrent')} onChange={(e) => setToken(e.target.value)} />
      <button className="btn btn--sm" disabled={busy || !token.trim()} onClick={save}>
        {L('ui.pages.saveToken')}
      </button>
      {error && <span className="note note--error">{error}</span>}
    </div>
  )
  if (!github) return field
  // Signed in by code (or by a token): signing in again and choosing the repositories on GitHub side by side, the token behind a link.
  return (
    <div className="gh-sign-in__stack">
      <div className="row gh-sign-in__actions">
        <GitHubSignIn secondary label={L('ui.pages.signInWithGithubAgain')} finish={(attempt) => setConnectorGitHub(id, attempt)} />
        <button type="button" className="btn btn--sm" onClick={() => openExternal(GITHUB_APP.install)}>
          {L('ui.pages.chooseRepositories')}
        </button>
        {!pasting && (
          <button type="button" className="link small" onClick={() => setPasting(true)}>
            {L('ui.pages.useAToken')}
          </button>
        )}
      </div>
      {pasting && field}
    </div>
  )
}

// The agents that can use something, as faces in a row: four at most, then "+n".
function AgentFaces({ ids, max = 4 }: { ids: string[]; max?: number }): ReactNode {
  const agents = useStore((s) => s.agents)
  const shown = ids.map((id) => agents.find((a) => a.id === id)).filter((a): a is Agent => !!a)
  if (!shown.length) return null
  return (
    <span className="conn-faces">
      {shown.slice(0, max).map((a) => (
        <span key={a.id} title={a.name}>
          <AgentAvatar agent={a} size={22} still />
        </span>
      ))}
      {shown.length > max && <span className="conn-faces__more">+{shown.length - max}</span>}
    </span>
  )
}

const liveAgents = (agents: Agent[]): Agent[] => agents.filter((a) => !a.archived && a.kind !== 'tuca')

// One agent's access to every connector, changed in place: no access, read, or read and write.
function AccessLevel({ agent, c }: { agent: Agent; c: Connector }): ReactNode {
  return <AccessPill value={agent.grants[c.id] ?? 'none'} options={LEVELS()} label={`${agent.name} · ${c.name}`} onChange={(v) => setGrant(agent.id, c.id, v)} />
}

// Whose a connector's account is, on its page: the team's (one account, an admin connects it) or each person's.
// An admin picks, and the core says why when it can't be each person's (a command with its own variables).
// On one that is each person's: who connected theirs (never the account), and the reader's own account.
function ConnectorWhose({ c }: { c: Connector }): ReactNode {
  const people = useStore((s) => s.people)
  const personal = isPersonal(c)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pick = (scope: ConnectorScope): void => {
    if (busy || scope === (personal ? 'person' : 'team')) return
    setBusy(true)
    setError(null)
    setConnectorScope(c.id, scope)
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e)))
      .finally(() => setBusy(false))
  }
  const names = (list: string[]): string => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${L('ui.pages.and2')} ${list.at(-1)}`)
  const done = people.filter((p) => c.people?.includes(p.id))
  const missing = people.filter((p) => !c.people?.includes(p.id))
  return (
    <div className="connector-whose">
      <div className="row row--between connector-whose__head">
        <strong>{L('ui.pages.whoseAccountItIs')}</strong>
        <div className="segmented segmented--quiet" role="radiogroup" aria-label={L('ui.pages.whoseAccountItIs')}>
          <button role="radio" aria-checked={!personal} disabled={busy} className={personal ? '' : 'is-active'} onClick={() => pick('team')}>
            {L('ui.pages.teams2')}
          </button>
          <button role="radio" aria-checked={personal} disabled={busy} className={personal ? 'is-active' : ''} onClick={() => pick('person')}>
            {L('ui.pages.eachPersons2')}
          </button>
        </div>
      </div>
      <p className="muted small">
        {personal
          ? L('ui.pages.eachPersonConnectsTheirOwn')
          : L('ui.pages.oneAccountTheAgentsUseThe')}
      </p>
      {error && <p className="note note--error">{error}</p>}
      {personal && (
        <>
          <p className="muted small">
            {L('ui.pages.inChannelsTheAgentsUseOnly')}
          </p>
          <div className="connector-whose__block">
            <div className="row row--between">
              <strong>{L('ui.pages.whoConnectedTheirs')}</strong>
              <span className="muted small">{L('ui.pages.donecountOfPeoplecount', { doneCount: done.length, peopleCount: people.length })}</span>
            </div>
            {done.length > 0 && (
              <div className="connector-whose__people">
                {done.map((p) => (
                  <span key={p.id} className="tag">
                    {p.name}
                  </span>
                ))}
              </div>
            )}
            {/* Who is missing is named only while they are few: a long list of who did nothing says little. */}
            <p className="muted small">
              {done.length === 0
                ? `${L('ui.pages.noOneConnectedYet')} `
                : missing.length > 5
                  ? `${L('ui.pages.missingcountPeopleStillTo', { missingCount: missing.length })} `
                  : missing.length > 0 && `${L('ui.pages.stillToConnect', { missingCount: missing.length })} ${names(missing.map((p) => p.name))}. `}
              {L('ui.pages.agentAsksEachOneToConnect')}
              {done.length > 0 && ` ${L('ui.pages.youSeeWhoConnectedNeverThe')}`}
            </p>
          </div>
          <div className="connector-whose__block">
            <strong>{L('ui.pages.myAccount')}</strong>
            <MyAccount c={c} />
          </div>
        </>
      )}
    </div>
  )
}

// "a b 'c d'" -> ["a", "b", "c d"]
const splitArgs = (line: string): string[] => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!)

export function AddConnector({ onDone }: { onDone: (id?: string) => void }): ReactNode {
  const demo = useStore((s) => s.demoServer)
  const [kind, setKind] = useState<'remote' | 'stdio'>('remote')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [auth, setAuth] = useState<ConnectorAuth>('oauth')
  const [token, setToken] = useState('')
  const [command, setCommand] = useState('')
  const [args, setArgs] = useState('')
  const [env, setEnv] = useState('')
  const [timeoutSecs, setTimeoutSecs] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const timeoutSeconds = parseTimeoutInput(timeoutSecs)
      const envMap = Object.fromEntries(
        env
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.includes('='))
          .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
      )
      const id = await addConnector(
        kind === 'remote'
          ? { kind, name, url, auth, token: auth === 'token' ? token : undefined, ...(timeoutSeconds !== null ? { timeoutSeconds } : {}) }
          : { kind, name, command, args: splitArgs(args), env: envMap, ...(timeoutSeconds !== null ? { timeoutSeconds } : {}) }
      )
      onDone(id)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error: /, '') : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cx-own__form">
      <p className="muted small">
        {L('ui.connectors.ownLead')} {L('ui.pages.credentialsAreEncryptedIn')}
      </p>
      <div className="segmented segmented--wide" role="radiogroup" aria-label={L('ui.pages.type')}>
        <button role="radio" aria-checked={kind === 'remote'} className={kind === 'remote' ? 'is-active' : ''} onClick={() => setKind('remote')}>
          {L('ui.pages.remoteUrl')}
        </button>
        <button role="radio" aria-checked={kind === 'stdio'} className={kind === 'stdio' ? 'is-active' : ''} onClick={() => setKind('stdio')}>
          {L('ui.pages.localCommand')}
        </button>
      </div>
      <Field label={L('ui.pages.name')}>
        <input value={name} placeholder={kind === 'remote' ? L('ui.pages.eGLinear') : L('ui.pages.eGPostgres')} onChange={(e) => setName(e.target.value)} />
      </Field>
      {kind === 'remote' ? (
        <>
          <Field label={L('ui.pages.mcpServerUrl')}>
            <input value={url} placeholder="https://mcp.linear.app/mcp" onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label={L('ui.pages.authentication')}>
            <Select
              value={auth ?? null}
              onChange={(v) => { if (v) setAuth(v as ConnectorAuth) }}
              options={[
                { value: 'oauth', label: L('ui.pages.oauthOpensTheBrowserToAuthorize') },
                { value: 'token', label: L('ui.pages.tokenAuthorizationBearerHeader') },
                { value: 'none', label: L('ui.pages.none2') }
              ]}
              placeholder={L('ui.pages.pickAnAuthentication')}
            />
          </Field>
          {auth === 'token' && (
            <Field label="Token" hint={L('ui.pages.orA1passwordReferenceOpVault')}>
              <input type="password" value={token} onChange={(e) => setToken(e.target.value)} />
            </Field>
          )}
        </>
      ) : (
        <>
          <p className="warn-box">
            <Icon name="terminal" size={14} /> {L('ui.pages.itWillRunAProcessOnYourComputer')}
          </p>
          <div className="grid2">
            <Field label={L('ui.pages.command')}>
              <input value={command} placeholder="npx" onChange={(e) => setCommand(e.target.value)} />
            </Field>
            <Field label={L('ui.pages.arguments')}>
              <input value={args} placeholder="-y @modelcontextprotocol/server-postgres postgres://…" onChange={(e) => setArgs(e.target.value)} />
            </Field>
          </div>
          <Field label={L('ui.pages.environmentVariables')} hint={L('ui.pages.onePerLineNameValueValues')}>
            <textarea rows={2} value={env} onChange={(e) => setEnv(e.target.value)} />
          </Field>
        </>
      )}
      <Field
        label={L('ui.pages.callTimeoutSeconds')}
        hint={L('ui.pages.optionalDefaultConnectortimeoutdefaults', { connectorTimeoutDefaultS: CONNECTOR_TIMEOUT_DEFAULT_S, connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })}
      >
        <input
          type="number"
          min={CONNECTOR_TIMEOUT_MIN_S}
          max={CONNECTOR_TIMEOUT_MAX_S}
          step={1}
          inputMode="numeric"
          value={timeoutSecs}
          placeholder={String(CONNECTOR_TIMEOUT_DEFAULT_S)}
          onChange={(e) => setTimeoutSecs(e.target.value)}
        />
      </Field>
      {kind === 'stdio' && demo && (
        <button
          className="link small"
          onClick={() => {
            setName(L('ui.pages.tasksDemo'))
            setCommand(demo.command)
            setArgs(demo.args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' '))
          }}
        >
          {L('ui.pages.fillInWithTheDemoServerA')}
        </button>
      )}
      {error && <p className="note note--error">{error}</p>}
      <div className="row connector__actions">
        <span className="grow" />
        <button className="btn btn--ghost" onClick={() => onDone()}>
          {L('ui.pages.cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !name.trim()} onClick={() => void submit()}>
          {busy ? L('ui.pages.connecting2') : L('ui.pages.connect')}
        </button>
      </div>
    </div>
  )
}

