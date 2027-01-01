// The services the team uses, as Leve shows them: Google and Microsoft by name, each one click
// ("Ligar") after one plain sentence on how it connects, and whatever else is already connected.
// Google goes through Composio (no app of one's own in Google Cloud); Microsoft through the server
// that comes inside Tucano. The whole store, with every service, stays one link away.
// With more people here, every account has an owner: a service is the company's (one account, linked by whoever
// looks after the Tucano) or each person's (everyone links their own, and a colleague uses it only for them).
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { CATALOG, catalogInput, entryOf, type CatalogEntry } from '../../../../shared/connector-catalog'
import { addConnector, amAdmin, amOwner, authorizeConnector, connectMyAccount, getState, isPersonal, linkApps, myAccountOn, navigate, openExternal, setConnectorScope, setGrant, sharesConnectors, teamMode, useStore, type Connector } from '../../store'
import { isTeam, type ConnectorScope } from '../../../../shared/types'
import { CatalogLogo, ConnectorTile, useMyAccount, usesToken } from '../ConnectorStore'
import { confirmDialog } from '../Dialogs'
import { ConnectorsPage } from '../Connectors'
import { Icon } from '../ui'
import { Back, PageHead } from './Leve'
import { Choice, PersonFace, firstName } from './team/bits'
import { ownService } from './what'

type Kind = 'google' | 'microsoft'
const ENTRY: Record<Kind, string> = { google: 'composio', microsoft: 'outlook' }
// Ajustes draws them as its other rows: a colored tile with a glyph (prototype: orange mail, blue grid).
const TILE: Record<Kind, { color: string; icon: 'mail' | 'grid' }> = { google: { color: '#e4631c', icon: 'mail' }, microsoft: { color: '#2a7bd1', icon: 'grid' } }
const LOGO: Record<Kind, string> = { google: 'gmail', microsoft: 'outlook' }
const byId = (id: string): CatalogEntry | undefined => CATALOG.find((e) => e.id === id)

const kindOf = (c: Connector): Kind | undefined => {
  const e = entryOf(c)
  if (!e) return undefined
  if (e.id === 'composio' || e.category === 'google') return 'google'
  if (e.category === 'microsoft') return 'microsoft'
  return undefined
}

const title = (k: Kind): string => (k === 'google' ? 'Google' : 'Microsoft')

// A connector by the name the person knows it by: "Google" for Composio, "Microsoft" for Outlook.
export const serviceName = (c: Connector): string => {
  const k = kindOf(c)
  return k ? title(k) : c.name
}
// Whether it is one of the services Leve names: Google or Microsoft.
export const isLeveService = (c: Connector): boolean => !!kindOf(c)
const connectWord = (k: Kind): string => (k === 'google' ? L('ui.leve.services.connectGoogle') : L('ui.leve.services.connectMicrosoft'))
const sub = (k: Kind): string => (k === 'google' ? L('ui.leve.services.emailCalendarAndDocs') : L('ui.leve.services.outlookAndHotmail'))
// What a service is for, under its name: Leve's own line for the two it names, else the store's.
export const serviceSub = (c: Connector): string => {
  const k = kindOf(c)
  return k ? sub(k) : (entryOf(c)?.about() ?? '')
}
const errorOf = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))
const names = (list: string[]): string => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${L('ui.leve.services.and')} ${list.at(-1)}`)

// A service that puts a partner's servers between the colleagues and the person's account says so, in Leve's words.
export function partnerWords(c: Connector): string | undefined {
  const e = entryOf(c)
  if (!e?.warning) return undefined
  return L('ui.leve.services.thisServiceGoesThroughAPartner', { name: e.name })
}

// What the colleagues get to do with a service once someone links their own account to it, a line each.
export function serviceParts(c: Connector): { title: string; text: string }[] {
  const mail = { title: L('ui.leve.services.email'), text: L('ui.leve.services.readAndSortSendingOnlyWith') }
  const calendar = { title: L('ui.leve.services.calendar'), text: L('ui.leve.services.seeSetAndMoveYourAppointments') }
  const k = kindOf(c)
  if (k === 'google') return [mail, calendar, { title: L('ui.leve.services.documentsAndSheets'), text: L('ui.leve.services.openYourFilesAndMakeNewOnes') }]
  if (k === 'microsoft') return [mail, calendar]
  return [{ title: c.name, text: entryOf(c)?.about() || L('ui.leve.services.readAndUseItForYouWhatChanges') }]
}

function State({ c }: { c: Connector }): ReactNode {
  // One that is each person's has no account of its own (its status is always "disconnected"): the reader's says how it is.
  if (isPersonal(c))
    return myAccountOn(c) ? (
      <span className="lv-on">
        <span className="lv-on__dot" /> {L('ui.leve.services.connected')}
      </span>
    ) : (
      <button className="lv-link lv-svc__go" onClick={() => navigate({ kind: 'connectors', mine: true })}>
        {L('ui.leve.services.connect')}
      </button>
    )
  if (c.status === 'connected')
    return (
      <span className="lv-on">
        <span className="lv-on__dot" /> {L('ui.leve.services.connected')} <Icon name="chevron" size={13} />
      </span>
    )
  if (c.status === 'needs_auth')
    return (
      <button className="lv-link" onClick={() => authorizeConnector(c.id)}>
        {L('ui.leve.services.signInAgain')}
      </button>
    )
  return <span className="lv-muted lv-small">{c.status === 'error' ? L('ui.leve.services.notAnswering') : L('ui.leve.services.connecting')}</span>
}

// Google and Microsoft, and below them what else is connected: on Ajustes and on the services page.
export function ServiceRows({ others = 'list' }: { others?: 'list' | 'count' }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const admin = useStore(amAdmin)
  const [asking, setAsking] = useState<Kind | null>(null)
  const [apps, setApps] = useState<string | null>(null) // the Google connector whose apps are being linked
  const on = (c: Connector): boolean => (isPersonal(c) ? myAccountOn(c) : c.status === 'connected')
  const of = (k: Kind): Connector | undefined => connectors.find((c) => kindOf(c) === k && on(c)) ?? connectors.find((c) => kindOf(c) === k)
  const rest = connectors.filter((c) => !kindOf(c))
  return (
    <>
      {(['google', 'microsoft'] as const).map((k) => {
        const c = of(k)
        return (
          <div key={k} className="lv-set__row">
            <span className="lv-set__icon" style={{ background: TILE[k].color }}>
              <Icon name={TILE[k].icon} size={16} />
            </span>
            <span className="lv-set__text">
              <span>{title(k)}</span>
              <span className="lv-muted lv-small">{sub(k)}</span>
            </span>
            {c && k === 'google' && on(c) && admin ? (
              <button className="lv-on lv-on--go" onClick={() => setApps(c.id)}>
                <span className="lv-on__dot" /> {L('ui.leve.services.connected')} <Icon name="chevron" size={13} />
              </button>
            ) : c ? (
              <State c={c} />
            ) : admin ? (
              <button className="lv-link lv-svc__go" onClick={() => setAsking(k)}>
                {L('ui.leve.services.connect')}
              </button>
            ) : (
              <span className="lv-muted lv-small">{L('ui.leve.services.notConnected')}</span>
            )}
          </div>
        )
      })}
      {others === 'count'
        ? rest.length > 0 && (
            <button className="lv-set__row" onClick={() => navigate({ kind: 'connectors' })}>
              <span className="lv-set__icon" style={{ background: 'var(--c-graphite)' }}>
                <Icon name="plug" size={15} />
              </span>
              <span className="lv-set__text">
                <span>{L('ui.leve.services.otherServices')}</span>
                <span className="lv-muted lv-small">{rest.map((c) => c.name).slice(0, 3).join(', ') + (rest.length > 3 ? '…' : '')}</span>
              </span>
              <span className="lv-muted">{rest.length}</span>
              <Icon name="chevron" size={13} />
            </button>
          )
        : rest.map((c) => (
            <div key={c.id} className="lv-set__row">
              <span className="lv-svc__logo">
                <ConnectorTile c={c} size={30} />
              </span>
              <span className="lv-set__text">
                <span>{c.name}</span>
              </span>
              <State c={c} />
            </div>
          ))}
      {others === 'list' && admin && rest.length === 0 && (
        <button className="lv-set__row" onClick={() => navigate({ kind: 'connectors' })}>
          <span className="lv-set__icon" style={{ background: 'var(--c-graphite)' }}>
            <Icon name="plus" size={15} />
          </span>
          <span className="lv-set__text">
            <span>{L('ui.leve.services.anotherService')}</span>
            <span className="lv-muted lv-small">{L('ui.leve.services.notionSlackWhatsappAndMore')}</span>
          </span>
          <Icon name="chevron" size={13} />
        </button>
      )}
      {asking && <ConnectSheet kind={asking} onClose={() => setAsking(null)} />}
      {apps && <ConnectSheet kind="google" linking={apps} onClose={() => setApps(null)} />}
    </>
  )
}

// What linking a service lets the colleagues do, in one sentence. `own`: here each person links their own account,
// so it is used only for them: in their requests, in their conversations, never for the whole team.
function leadWords(kind: Kind | undefined, name: string, own: boolean): string {
  if (kind === 'google')
    return own
      ? L('ui.leve.services.colleaguesCanReadYourGoogle')
      : L('ui.leve.services.teamCanReadYourGoogleEmail')
  if (kind === 'microsoft')
    return own
      ? L('ui.leve.services.colleaguesCanReadYourOutlook')
      : L('ui.leve.services.teamCanReadYourOutlookOr')
  return L('ui.leve.services.colleaguesCanUseOwnservice', { ownService: ownService(name, 'the') })
}

// One plain sentence on how it connects, then the browser's sign-in.
function ConnectSheet({ kind, onClose, linking }: { kind: Kind; onClose: () => void; linking?: string }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Google, once Composio is signed in: each of its apps, linked from here rather than in the middle of a request.
  const [made, setMade] = useState<string | undefined>(linking)
  const entry = byId(ENTRY[kind])
  // With more people here, mail and calendar come in as each person's (the core decides): adding one links no
  // one's account, so whoever adds it links their own right after, and everyone else theirs when they need it.
  const own = useStore((s) => s.people.length > 1 && entry?.scope === 'person')
  const go = (): void => {
    if (!entry || busy) return
    setBusy(true)
    setError('')
    addConnector(catalogInput(entry))
      .then(async (id) => {
        // "O time passa a ler…": each one on the team reads it from now on. Writing stays a card away. With other
        // people here, only the colleagues this person looks after: someone's email isn't for another's colleague.
        const s = getState()
        const mine = (a: (typeof s.agents)[number]): boolean => !teamMode(s) || a.owner === s.you || (!a.owner && amOwner(s))
        for (const a of s.agents.filter(isTeam)) if (mine(a) && !a.grants[id]) setGrant(a.id, id, 'read')
        if (own) await connectMyAccount(id)
        if (kind === 'google') setMade(id)
        else onClose()
      })
      .catch((e: unknown) => setError(errorOf(e)))
      .finally(() => setBusy(false))
  }
  if (made) return <GoogleApps id={made} onClose={onClose} />
  return (
    <div className="lv-sheet" role="presentation" onClick={onClose}>
      <div className="lv-sheet__box" role="dialog" aria-modal="true" aria-labelledby="lv-svc" onClick={(e) => e.stopPropagation()}>
        <span className="lv-svc__logo lv-svc__logo--big">{byId(LOGO[kind]) && <CatalogLogo entry={byId(LOGO[kind])!} size={48} />}</span>
        <h2 id="lv-svc" className="lv-h2">
          {connectWord(kind)}
        </h2>
        <p className="lv-muted">{leadWords(kind, title(kind), own)}</p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">1</b>
          <span>
            {kind === 'google'
              ? own
                ? L('ui.leve.services.browserOpensForYouToSign')
                : L('ui.leve.services.browserOpensForYouToSign2')
              : own
                ? L('ui.leve.services.nothingOpensNowTheFirstTime')
                : L('ui.leve.services.nothingOpensNowTheFirstTime2')}
          </span>
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">2</b>
          <span>
            {own
              ? L('ui.leve.services.hereEachPersonLinksTheir')
              : L('ui.leve.services.thenJustAskSortMyInbox')}
          </span>
        </p>
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-sheet__actions">
          <button className="lv-btn" autoFocus onClick={onClose}>
            {L('ui.leve.services.notNow')}
          </button>
          <button className="lv-btn lv-btn--go" disabled={busy || !entry} onClick={go}>
            {busy ? L('ui.leve.services.connecting2') : connectWord(kind)}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------- a service that is each person's ----------

// How the reader's own account on a service reads. The service's own state says nothing there (it has no
// company account). One that runs on this computer only starts when the account is used: at rest it is linked.
export function mineWords(c: Pick<Connector, 'mine' | 'kind'>): string {
  if (!c.mine) return L('ui.leve.services.youHaventLinkedItYet')
  if (myAccountOn(c)) return L('ui.leve.services.linkedByYou')
  if (c.mine.status === 'connecting') return L('ui.leve.services.connecting2')
  if (c.mine.status === 'needs_auth') return L('ui.leve.services.youNeedToSignInAgain')
  return c.mine.status === 'error' ? L('ui.leve.services.itDidntConnect') : L('ui.leve.services.disconnected')
}

// The reader's own account on a service, as a row: how it is, and Ligar or Desligar. Anyone's to use, whoever
// they are here: the core takes whoever asks as whose account it is.
export function MyServiceRow({ c, name = serviceName(c) }: { c: Connector; name?: string }): ReactNode {
  const { busy, error, connect, disconnect } = useMyAccount(c.id)
  const [asking, setAsking] = useState(false)
  // Google's apps (Gmail, the calendar, Drive), each linked once: a way back to them for whoever may ask the core for it.
  const apps = useStore(amAdmin) && entryOf(c)?.id === ENTRY.google
  const [linking, setLinking] = useState(false)
  const on = myAccountOn(c)
  const again = c.mine?.status === 'needs_auth'
  const off = (): void =>
    void confirmDialog({
      title: L('ui.leve.services.disconnectOwnservice', { ownService: ownService(name, 'the') }),
      body: L('ui.leve.services.savedAccessIsDeletedAndThe'),
      confirm: L('ui.leve.services.disconnect')
    }).then((ok) => ok && disconnect())
  const trouble = error || (!on && c.mine?.error) || ''
  return (
    <div className="lv-set__row lv-mine" data-service={c.id}>
      <span className="lv-svc__logo">
        <ConnectorTile c={c} size={30} />
      </span>
      <span className="lv-set__text">
        <span>{name}</span>
        <span className="lv-muted lv-small">{[serviceSub(c), mineWords(c)].filter(Boolean).join(' · ')}</span>
        {trouble && <span className="lv-mine__error">{trouble}</span>}
      </span>
      {on &&
        (apps ? (
          <button className="lv-on lv-on--go" onClick={() => setLinking(true)}>
            <span className="lv-on__dot" /> {L('ui.leve.services.connected')} <Icon name="chevron" size={13} />
          </button>
        ) : (
          <span className="lv-on">
            <span className="lv-on__dot" /> {L('ui.leve.services.connected')}
          </span>
        ))}
      {!on && c.mine?.status !== 'connecting' && (
        // Signing in again needs no sentence first: the person already read it when they linked.
        <button className="lv-btn lv-btn--go lv-btn--small" disabled={busy} onClick={() => (again && !usesToken(c) ? void connect() : setAsking(true))}>
          {again ? L('ui.leve.services.signInAgain') : c.mine ? L('ui.leve.services.connectAgain') : L('ui.leve.services.connect')}
        </button>
      )}
      {c.mine && (
        <button className="lv-btn lv-btn--small" disabled={busy} onClick={off}>
          {L('ui.leve.services.disconnect')}
        </button>
      )}
      {asking && <MineSheet c={c} name={name} onClose={() => setAsking(false)} />}
      {linking && <GoogleApps id={c.id} onClose={() => setLinking(false)} />}
    </div>
  )
}

// Linking one's own account: what the colleagues get to do with it, that it is only theirs, then the browser's
// sign-in (or the token, for a service that takes one).
function MineSheet({ c, name, onClose }: { c: Connector; name: string; onClose: () => void }): ReactNode {
  const { busy, error, connect, saveToken } = useMyAccount(c.id)
  const [token, setToken] = useState('')
  // Linking each Google app is asked of the core by whoever looks after the Tucano; anyone else links them when a
  // colleague first needs one.
  const apps = useStore(amAdmin) && entryOf(c)?.id === ENTRY.google
  const [linked, setLinked] = useState(false)
  const byToken = usesToken(c)
  const go = (): void => {
    if (busy || (byToken && !token.trim())) return
    void (byToken ? saveToken(token) : connect()).then((ok) => ok && (apps ? setLinked(true) : onClose()))
  }
  if (linked) return <GoogleApps id={c.id} onClose={onClose} />
  const word = L('ui.leve.services.connectOwnservice', { ownService: ownService(name, 'my') })
  return (
    <div className="lv-sheet" role="presentation" onClick={onClose}>
      <form
        className="lv-sheet__box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lv-mine"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          go()
        }}
      >
        <span className="lv-svc__logo lv-svc__logo--big">
          <ConnectorTile c={c} size={48} />
        </span>
        <h2 id="lv-mine" className="lv-h2">
          {word}
        </h2>
        <p className="lv-muted">{leadWords(kindOf(c), name, true)}</p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">1</b>
          <span>{byToken ? L('ui.leve.services.pasteYourTokenItIsKeptIn') : c.auth === 'oauth' ? L('ui.leve.services.browserOpensForYouToSign3') : L('ui.leve.services.nothingOpensNowTheFirstTime3')}</span>
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">2</b>
          <span>{L('ui.leve.services.itIsOnlyYoursNoOneElseOn')}</span>
        </p>
        {partnerWords(c) && <p className="lv-muted lv-small">{partnerWords(c)}</p>}
        {byToken && <input className="lv-mine__token" type="password" autoComplete="new-password" spellCheck={false} aria-label={L('ui.leve.services.yourNameToken', { name })} value={token} placeholder={L('ui.leve.services.pasteYourToken')} onChange={(e) => setToken(e.target.value)} />}
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn" onClick={onClose}>
            {L('ui.leve.services.notNow')}
          </button>
          <button type="submit" className="lv-btn lv-btn--go" disabled={busy || (byToken && !token.trim())}>
            {busy ? L('ui.leve.services.connecting2') : word}
          </button>
        </div>
      </form>
    </div>
  )
}

// The company's services as anyone reads them: which they are and how each one is, with nothing to press.
export function CompanyRows(): ReactNode {
  const team = useStore((s) => s.connectors.filter((c) => !isPersonal(c)))
  if (!team.length) return <p className="lv-calm lv-svc__none">{L('ui.leve.services.noCompanyServicesYet')}</p>
  return (
    <div className="lv-card lv-set__card">
      {team.map((c) => (
        <div key={c.id} className="lv-set__row">
          <span className="lv-svc__logo">
            <ConnectorTile c={c} size={30} />
          </span>
          <span className="lv-set__text">
            <span>{c.name}</span>
            {serviceSub(c) && <span className="lv-muted lv-small">{serviceSub(c)}</span>}
          </span>
          <CompanyState c={c} />
        </div>
      ))}
    </div>
  )
}

// How the company's account on a service is, in words alone.
function CompanyState({ c }: { c: Connector }): ReactNode {
  if (c.status === 'connected')
    return (
      <span className="lv-on">
        <span className="lv-on__dot" /> {L('ui.leve.services.connected')}
      </span>
    )
  return <span className="lv-muted lv-small">{c.status === 'needs_auth' ? L('ui.leve.services.needsSigningInAgain') : c.status === 'error' ? L('ui.leve.services.notAnswering') : c.status === 'connecting' ? L('ui.leve.services.connecting') : L('ui.leve.services.disconnected2')}</span>
}

// A group of services under its title and what its accounts mean.
function Whose({ title, lead, children }: { title: string; lead: string; children: ReactNode }): ReactNode {
  return (
    <section className="lv-set lvt-set" aria-label={title}>
      <div className="lvt-set__head">
        <div className="lvt-sec-text">
          <h2 className="lv-h2">{title}</h2>
          <p>{lead}</p>
        </div>
      </div>
      <div className="lv-card lv-set__card">{children}</div>
    </section>
  )
}

// Serviços ligados with more people here, for whoever looks after the Tucano: the services each person links for
// themselves (how many did, and how the reader's own is), then the company's. A service opens on whose it is.
function SharedServices({ onAll }: { onAll: () => void }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const agents = useStore((s) => s.agents.filter(isTeam))
  const everyone = useStore((s) => s.people.length)
  const [open, setOpen] = useState<string | null>(null)
  const [asking, setAsking] = useState<Kind | null>(null)
  const opened = connectors.find((c) => c.id === open)
  if (opened) return <ServicePage c={opened} onBack={() => setOpen(null)} />
  const personal = connectors.filter(isPersonal)
  const company = connectors.filter((c) => !isPersonal(c))
  // Google and Microsoft show by name even before anyone added them: one click from being linked.
  const missing = (['google', 'microsoft'] as const).filter((k) => !connectors.some((c) => kindOf(c) === k))
  // The same service twice (each person's Google, and the company's) reads apart by whose it is.
  const nameOf = (c: Connector): string => {
    const k = kindOf(c)
    if (!k) return c.name
    const same = connectors.filter((x) => kindOf(x) === k)
    if (same.filter((x) => isPersonal(x) === isPersonal(c)).length > 1) return c.name
    return !isPersonal(c) && same.length > 1 ? L('ui.leve.services.companysTitle', { title: title(k) }) : title(k)
  }
  const add = (k: Kind): ReactNode => (
    <div key={k} className="lv-set__row">
      <span className="lv-set__icon" style={{ background: TILE[k].color }}>
        <Icon name={TILE[k].icon} size={16} />
      </span>
      <span className="lv-set__text">
        <span>{title(k)}</span>
        <span className="lv-muted lv-small">{sub(k)}</span>
      </span>
      <button className="lv-link lv-svc__go" onClick={() => setAsking(k)}>
        {L('ui.leve.services.connect')}
      </button>
    </div>
  )
  // With more people, the two come in as each person's; alone (one that is each person's stayed from before), as the company's.
  const addsPersonal = everyone > 1
  return (
    <div className="lv-page lv-narrow lv-settings">
      <Back to={{ kind: 'settings' }} label={L('ui.leve.services.settings')} />
      <PageHead title={L('ui.leve.services.connectedServices')} lead={L('ui.leve.services.everyAccountHasAnOwnerThe')} />
      <Whose title={L('ui.leve.services.eachPersons')} lead={L('ui.leve.services.everyoneLinksTheirOwnAccount')}>
        {personal.map((c) => {
          const n = c.people?.length ?? 0
          return (
            <button key={c.id} className="lv-set__row" data-service={c.id} onClick={() => setOpen(c.id)}>
              <span className="lv-svc__logo">
                <ConnectorTile c={c} size={30} />
              </span>
              <span className="lv-set__text">
                <span>{nameOf(c)}</span>
                <span className="lv-muted lv-small">{[serviceSub(c), myAccountOn(c) ? L('ui.leve.services.yoursIsLinked') : L('ui.leve.services.youHaventLinkedYoursYet')].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="lv-set__value">{n === 1 ? L('ui.leve.services.n1OfEveryoneLinked', { everyone }) : L('ui.leve.services.nOfEveryoneLinked', { n, everyone })}</span>
              <Icon name="chevron" size={13} />
            </button>
          )
        })}
        {addsPersonal && missing.map(add)}
        {personal.length === 0 && !(addsPersonal && missing.length) && <div className="lv-set__row lv-muted">{L('ui.leve.services.noServiceThatIsEachPersons')}</div>}
      </Whose>
      <Whose title={L('ui.leve.services.companys')} lead={L('ui.leve.services.oneAccountLinkedByWhoever')}>
        {company.map((c) => {
          const using = agents.filter((a) => (a.grants[c.id] ?? 'none') !== 'none').map((a) => a.name)
          return (
            <button key={c.id} className="lv-set__row" data-service={c.id} onClick={() => setOpen(c.id)}>
              <span className="lv-svc__logo">
                <ConnectorTile c={c} size={30} />
              </span>
              <span className="lv-set__text">
                <span>{nameOf(c)}</span>
                <span className="lv-muted lv-small">{using.length ? names(using.slice(0, 3)) + (using.length > 3 ? L('ui.leve.services.andUsingcountMore', { usingCount: using.length - 3 }) : '') : L('ui.leve.services.noColleagueUsesItYet')}</span>
              </span>
              <CompanyState c={c} />
              <Icon name="chevron" size={13} />
            </button>
          )
        })}
        {!addsPersonal && missing.map(add)}
        <button className="lv-set__row" onClick={onAll}>
          <span className="lv-set__icon" style={{ background: 'var(--c-graphite)' }}>
            <Icon name="plus" size={15} />
          </span>
          <span className="lv-set__text">
            <span>{L('ui.leve.services.anotherService')}</span>
            <span className="lv-muted lv-small">{L('ui.leve.services.notionSlackWhatsappAndMore')}</span>
          </span>
          <Icon name="chevron" size={13} />
        </button>
      </Whose>
      <p className="lv-set__note">{L('ui.leve.services.newServiceComesMarkedByIts')}</p>
      {asking && <ConnectSheet kind={asking} onClose={() => setAsking(null)} />}
    </div>
  )
}

// One service, for whoever looks after the Tucano: whose its account is (each person's, or the company's), and
// under that choice who already linked theirs and the reader's own, or the one account everyone uses.
function ServicePage({ c, onBack }: { c: Connector; onBack: () => void }): ReactNode {
  const people = useStore((s) => s.people)
  const admin = useStore(amAdmin)
  const personal = isPersonal(c)
  const name = serviceName(c)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [apps, setApps] = useState(false)
  const done = people.filter((p) => c.people?.includes(p.id))
  const pick = (scope: ConnectorScope): void => {
    if (busy || scope === (personal ? 'person' : 'team')) return
    const go = (): void => {
      setBusy(true)
      setError('')
      // The core says why when it can't be each person's: its sentence shows as it is.
      setConnectorScope(c.id, scope)
        .catch((e: unknown) => setError(errorOf(e)))
        .finally(() => setBusy(false))
    }
    // Made the company's, the accounts people linked stop being used: said before, since they are other people's.
    if (scope === 'team' && done.length > 0)
      void confirmDialog({
        title: L('ui.leve.services.makeNameTheCompanys', { name }),
        body: L('ui.leve.services.donecountAccountsPeopleLinked', { doneCount: done.length }),
        confirm: L('ui.leve.services.makeItTheCompanys')
      }).then((ok) => ok && go())
    else go()
  }
  const shown = done.slice(0, 3)
  return (
    <div className="lv-page lv-narrow lv-settings">
      <button className="lv-back" onClick={onBack}>
        <Icon name="chevronBack" size={15} /> {L('ui.leve.services.connectedServices')}
      </button>
      <PageHead title={name} lead={serviceSub(c)} />
      <section className="lv-set" aria-labelledby="lv-whose">
        <h2 id="lv-whose" className="lv-set__head">
          {L('ui.leve.services.whoseAccountItIs')}
        </h2>
        <div className="lv-svc__whose" role="radiogroup" aria-labelledby="lv-whose">
          <Choice
            on={personal}
            pick={() => pick('person')}
            title={L('ui.leve.services.eachPersons')}
            text={L('ui.leve.services.everyoneLinksTheirOwnName', { ownService: ownService(name, 'the'), name })}
          />
          <Choice on={!personal} pick={() => pick('team')} title={L('ui.leve.services.companys')} text={L('ui.leve.services.oneAccountTheColleaguesUse')} />
        </div>
        {error && <p className="lv-draft__error">{error}</p>}
        {personal && (
          <p className="lv-set__note">
            {L('ui.leve.services.inGroupsTheColleaguesUse')}
          </p>
        )}
      </section>
      {personal ? (
        <>
          <section className="lv-set" aria-labelledby="lv-who">
            <h2 id="lv-who" className="lv-set__head lv-svc__count">
              <span>{L('ui.leve.services.whoAlreadyLinkedTheirs')}</span>
              <span>{L('ui.leve.services.donecountOfPeoplecountPeople', { doneCount: done.length, peopleCount: people.length })}</span>
            </h2>
            <div className="lv-card lv-set__card">
              {done.length === 0 ? (
                // No one yet: one sentence, not the list of everyone who did nothing.
                <div className="lv-set__row lv-muted">{L('ui.leve.services.noOneLinkedTheirsYetTheColleague')}</div>
              ) : (
                <div className="lv-set__row">
                  <span className="lvt-stack" aria-hidden>
                    {shown.map((p) => (
                      <PersonFace key={p.id} id={p.id} name={p.name} size={28} />
                    ))}
                  </span>
                  <span className="lv-set__text">{names(shown.map((p) => firstName(p.name))) + (done.length > shown.length ? L('ui.leve.services.andDonecountMore', { doneCount: done.length - shown.length }) : '')}</span>
                </div>
              )}
            </div>
            <p className="lv-set__note">
              {done.length > 0 && done.length < people.length && `${L('ui.leve.services.whoeverHasNotYetTheColleague')} `}
              {L('ui.leve.services.youSeeWhoLinkedTheirsNever')}
            </p>
          </section>
          <section className="lv-set" aria-labelledby="lv-own">
            <h2 id="lv-own" className="lv-set__head">
              {L('ui.leve.services.mine')}
            </h2>
            <div className="lv-card lv-set__card">
              <MyServiceRow c={c} name={name} />
            </div>
          </section>
        </>
      ) : (
        <section className="lv-set" aria-labelledby="lv-one">
          <h2 id="lv-one" className="lv-set__head">
            {L('ui.leve.services.accountTheWholeTeamUses')}
          </h2>
          <div className="lv-card lv-set__card">
            <div className="lv-set__row">
              <span className="lv-svc__logo">
                <ConnectorTile c={c} size={30} />
              </span>
              <span className="lv-set__text">
                <span>{name}</span>
                <span className="lv-muted lv-small">{L('ui.leve.services.itCountsInPrivateConversations')}</span>
              </span>
              {c.status === 'connected' && admin && entryOf(c)?.id === ENTRY.google ? (
                <button className="lv-on lv-on--go" onClick={() => setApps(true)}>
                  <span className="lv-on__dot" /> {L('ui.leve.services.connected')} <Icon name="chevron" size={13} />
                </button>
              ) : (
                <State c={c} />
              )}
            </div>
          </div>
        </section>
      )}
      {apps && <GoogleApps id={c.id} onClose={() => setApps(false)} />}
    </div>
  )
}

// The page: the two by name, what else is connected, and the whole store one link away.
export function Services(): ReactNode {
  const [all, setAll] = useState(false)
  // With more people here, whose each account is shows: the two groups, and each service's page.
  const shared = useStore(sharesConnectors)
  if (all)
    return (
      <div className="lv-frame">
        <button className="lv-back" onClick={() => setAll(false)}>
          <Icon name="chevronBack" size={13} /> {L('ui.leve.services.connectedServices')}
        </button>
        <div className="lv-frame__body">
          <ConnectorsPage />
        </div>
      </div>
    )
  if (shared) return <SharedServices onAll={() => setAll(true)} />
  return (
    <div className="lv-page lv-narrow lv-settings">
      <Back to={{ kind: 'settings' }} label={L('ui.leve.services.settings')} />
      <PageHead title={L('ui.leve.services.connectedServices')} lead={L('ui.leve.services.whatTheTeamCanReadAndUse')} />
      <section className="lv-set">
        <div className="lv-card lv-set__card">
          <ServiceRows />
        </div>
      </section>
      <div className="lv-set__foot">
        <button className="lv-link" onClick={() => setAll(true)}>
          {L('ui.leve.services.findOtherServices')}
        </button>
      </div>
    </div>
  )
}

// The Google apps the team uses, each with its own sign-in on Composio: Gmail, the calendar and Drive.
const APPS: { id: string; name: () => string; what: () => string }[] = [
  { id: 'gmail', name: () => 'Gmail', what: () => L('ui.leve.services.readAndSortYourEmail') },
  { id: 'googlecalendar', name: () => L('ui.leve.services.calendar'), what: () => L('ui.leve.services.seeAndSetYourAppointments') },
  { id: 'googledrive', name: () => 'Drive', what: () => L('ui.leve.services.findAndReadYourFiles') }
]
type AppState = { app: string; url?: string; linked?: boolean }

function GoogleApps({ id, onClose }: { id: string; onClose: () => void }): ReactNode {
  // On one that is each person's, the apps linked are the reader's own: their account's state says when to go on.
  const own = useStore((s) => !!s.connectors.find((c) => c.id === id && isPersonal(c)))
  const status = useStore((s) => {
    const c = s.connectors.find((x) => x.id === id)
    return c && isPersonal(c) ? c.mine?.status : c?.status
  })
  const [list, setList] = useState<AppState[] | null>(null)
  const [opened, setOpened] = useState<string[]>([])
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const check = (): void => {
    setChecking(true)
    setError('')
    linkApps(id, APPS.map((a) => a.id))
      .then(setList)
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e)))
      .finally(() => setChecking(false))
  }
  // Once Composio is signed in, the links come by themselves.
  useEffect(() => {
    if (status === 'connected' && !list && !checking) check()
  }, [status])
  const open = (a: AppState): void => {
    if (!a.url) return
    openExternal(a.url)
    setOpened((o) => [...o, a.app])
  }
  const waiting = status !== 'connected'
  return (
    <div className="lv-sheet" role="presentation" onClick={onClose}>
      <div className="lv-sheet__box" role="dialog" aria-modal="true" aria-labelledby="lv-apps" onClick={(e) => e.stopPropagation()}>
        <h2 id="lv-apps" className="lv-h2">
          {waiting ? L('ui.leve.services.finishSigningInToComposio') : L('ui.leve.services.nowEachGoogleApp')}
        </h2>
        <p className="lv-muted">
          {waiting
            ? L('ui.leve.services.browserOpenedForYouToSign')
            : own
              ? L('ui.leve.services.eachOneAsksForYourPermission')
              : L('ui.leve.services.eachOneAsksForYourPermission2')}
        </p>
        <div className="lv-card lv-apps">
          {APPS.map((a) => {
            const st = list?.find((x) => x.app === a.id)
            return (
              <div key={a.id} className="lv-set__row">
                <span className="lv-set__text">
                  <span>{a.name()}</span>
                  <span className="lv-muted lv-small">{a.what()}</span>
                </span>
                {st?.linked ? (
                  <span className="lv-on">
                    <span className="lv-on__dot" /> {L('ui.leve.services.connected')}
                  </span>
                ) : st?.url ? (
                  <button className={`lv-btn ${opened.includes(a.id) ? '' : 'lv-btn--go'}`} onClick={() => open(st)}>
                    {opened.includes(a.id) ? L('ui.leve.services.openAgain') : L('ui.leve.services.signIn')}
                  </button>
                ) : (
                  <span className="lv-muted lv-small">{waiting || checking ? L('ui.leve.services.waiting') : L('ui.leve.services.noLink')}</span>
                )}
              </div>
            )
          })}
        </div>
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-sheet__actions">
          <button className="lv-btn" disabled={waiting || checking} onClick={check}>
            {checking ? L('ui.leve.services.checking') : L('ui.leve.services.check')}
          </button>
          <button className="lv-btn lv-btn--go" onClick={onClose}>
            {L('ui.leve.services.done')}
          </button>
        </div>
      </div>
    </div>
  )
}
