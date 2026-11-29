// The services the team uses, as Leve shows them: Google and Microsoft by name, each one click
// ("Ligar") after one plain sentence on how it connects, and whatever else is already connected.
// Google goes through Composio (no app of one's own in Google Cloud); Microsoft through the server
// that comes inside Tucano. The whole store, with every service, stays one link away.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { CATALOG, catalogInput, entryOf, type CatalogEntry } from '../../../../shared/connector-catalog'
import { addConnector, amAdmin, amOwner, authorizeConnector, getState, linkApps, navigate, openExternal, setGrant, teamMode, useStore, type Connector } from '../../store'
import { isTeam } from '../../../../shared/types'
import { CatalogLogo, ConnectorTile } from '../ConnectorStore'
import { ConnectorsPage } from '../Pages'
import { Icon } from '../ui'
import { Back, PageHead } from './Leve'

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
const connectWord = (k: Kind): string => (k === 'google' ? L('Ligar o Google', 'Connect Google') : L('Ligar a Microsoft', 'Connect Microsoft'))
const sub = (k: Kind): string => (k === 'google' ? L('E-mail, Agenda e Documentos', 'Email, Calendar and Docs') : L('Outlook e Hotmail', 'Outlook and Hotmail'))

function State({ c }: { c: Connector }): ReactNode {
  if (c.status === 'connected')
    return (
      <span className="lv-on">
        <span className="lv-on__dot" /> {L('ligado', 'connected')} <Icon name="chevron" size={13} />
      </span>
    )
  if (c.status === 'needs_auth')
    return (
      <button className="lv-link" onClick={() => authorizeConnector(c.id)}>
        {L('Entrar de novo', 'Sign in again')}
      </button>
    )
  return <span className="lv-muted lv-small">{c.status === 'error' ? L('não respondeu', 'not answering') : L('ligando…', 'connecting…')}</span>
}

// Google and Microsoft, and below them what else is connected: on Ajustes and on the services page.
export function ServiceRows({ others = 'list' }: { others?: 'list' | 'count' }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const admin = useStore(amAdmin)
  const [asking, setAsking] = useState<Kind | null>(null)
  const [apps, setApps] = useState<string | null>(null) // the Google connector whose apps are being linked
  const of = (k: Kind): Connector | undefined => connectors.find((c) => kindOf(c) === k && c.status === 'connected') ?? connectors.find((c) => kindOf(c) === k)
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
            {c && k === 'google' && c.status === 'connected' && admin ? (
              <button className="lv-on lv-on--go" onClick={() => setApps(c.id)}>
                <span className="lv-on__dot" /> {L('ligado', 'connected')} <Icon name="chevron" size={13} />
              </button>
            ) : c ? (
              <State c={c} />
            ) : admin ? (
              <button className="lv-link lv-svc__go" onClick={() => setAsking(k)}>
                {L('Ligar', 'Connect')}
              </button>
            ) : (
              <span className="lv-muted lv-small">{L('não ligado', 'not connected')}</span>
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
                <span>{L('Outros serviços', 'Other services')}</span>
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
            <span>{L('Outro serviço', 'Another service')}</span>
            <span className="lv-muted lv-small">{L('Notion, Slack, WhatsApp e outros', 'Notion, Slack, WhatsApp and more')}</span>
          </span>
          <Icon name="chevron" size={13} />
        </button>
      )}
      {asking && <ConnectSheet kind={asking} onClose={() => setAsking(null)} />}
      {apps && <ConnectSheet kind="google" linking={apps} onClose={() => setApps(null)} />}
    </>
  )
}

// One plain sentence on how it connects, then the browser's sign-in.
function ConnectSheet({ kind, onClose, linking }: { kind: Kind; onClose: () => void; linking?: string }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Google, once Composio is signed in: each of its apps, linked from here rather than in the middle of a request.
  const [made, setMade] = useState<string | undefined>(linking)
  const entry = byId(ENTRY[kind])
  const go = (): void => {
    if (!entry || busy) return
    setBusy(true)
    setError('')
    addConnector(catalogInput(entry))
      .then((id) => {
        // "O time passa a ler…": each one on the team reads it from now on. Writing stays a card away. With other
        // people here, only the colleagues this person looks after: someone's email isn't for another's colleague.
        const s = getState()
        const mine = (a: (typeof s.agents)[number]): boolean => !teamMode(s) || a.owner === s.you || (!a.owner && amOwner(s))
        for (const a of s.agents.filter(isTeam)) if (mine(a) && !a.grants[id]) setGrant(a.id, id, 'read')
        if (kind === 'google') setMade(id)
        else onClose()
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e)))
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
        <p className="lv-muted">
          {kind === 'google'
            ? L('O time passa a ler o seu e-mail, a sua agenda e os seus documentos do Google. Enviar, apagar e pagar continuam passando por você.', 'The team can read your Google email, calendar and documents. Sending, deleting and paying still go through you.')
            : L('O time passa a ler o seu e-mail e a sua agenda do Outlook ou Hotmail. Enviar e apagar continuam passando por você.', 'The team can read your Outlook or Hotmail email and calendar. Sending and deleting still go through you.')}
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">1</b>
          <span>
            {kind === 'google'
              ? L('Abre o navegador pra você entrar na Composio, o serviço parceiro que liga o Google. O que o time lê e envia passa por ela.', 'The browser opens for you to sign in to Composio, the partner that connects Google. What the team reads and sends goes through it.')
              : L('Nada abre agora. Na primeira vez que alguém do time precisar, aparece um link e um código da Microsoft pra você entrar.', 'Nothing opens now. The first time someone on the team needs it, a Microsoft link and code show up for you to sign in.')}
          </span>
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">2</b>
          <span>{L('Depois é só pedir: “organiza a minha caixa de entrada”.', 'Then just ask: “sort my inbox”.')}</span>
        </p>
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-sheet__actions">
          <button className="lv-btn" autoFocus onClick={onClose}>
            {L('Agora não', 'Not now')}
          </button>
          <button className="lv-btn lv-btn--go" disabled={busy || !entry} onClick={go}>
            {busy ? L('Ligando…', 'Connecting…') : connectWord(kind)}
          </button>
        </div>
      </div>
    </div>
  )
}

// The page: the two by name, what else is connected, and the whole store one link away.
export function Services(): ReactNode {
  const [all, setAll] = useState(false)
  if (all)
    return (
      <div className="lv-frame">
        <button className="lv-back" onClick={() => setAll(false)}>
          <Icon name="chevronBack" size={13} /> {L('Serviços ligados', 'Connected services')}
        </button>
        <div className="lv-frame__body">
          <ConnectorsPage />
        </div>
      </div>
    )
  return (
    <div className="lv-page lv-narrow lv-settings">
      <Back to={{ kind: 'settings' }} label={L('Ajustes', 'Settings')} />
      <PageHead title={L('Serviços ligados', 'Connected services')} lead={L('O que o time pode ler e usar por você. Enviar, apagar e pagar sempre passam por você.', 'What the team can read and use for you. Sending, deleting and paying always go through you.')} />
      <section className="lv-set">
        <div className="lv-card lv-set__card">
          <ServiceRows />
        </div>
      </section>
      <div className="lv-set__foot">
        <button className="lv-link" onClick={() => setAll(true)}>
          {L('Procurar outros serviços', 'Find other services')}
        </button>
      </div>
    </div>
  )
}

// The Google apps the team uses, each with its own sign-in on Composio: Gmail, the calendar and Drive.
const APPS: { id: string; name: () => string; what: () => string }[] = [
  { id: 'gmail', name: () => 'Gmail', what: () => L('Ler e organizar o seu e-mail', 'Read and sort your email') },
  { id: 'googlecalendar', name: () => L('Agenda', 'Calendar'), what: () => L('Ver e marcar os seus compromissos', 'See and set your appointments') },
  { id: 'googledrive', name: () => 'Drive', what: () => L('Achar e ler os seus arquivos', 'Find and read your files') }
]
type AppState = { app: string; url?: string; linked?: boolean }

function GoogleApps({ id, onClose }: { id: string; onClose: () => void }): ReactNode {
  const status = useStore((s) => s.connectors.find((c) => c.id === id)?.status)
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
          {waiting ? L('Termine de entrar na Composio', 'Finish signing in to Composio') : L('Agora, cada app do Google', 'Now, each Google app')}
        </h2>
        <p className="lv-muted">
          {waiting
            ? L('O navegador abriu pra você entrar. Quando terminar, volte aqui: os apps do Google aparecem logo abaixo.', 'The browser opened for you to sign in. When you’re done, come back: the Google apps show up right below.')
            : L('Cada um pede a sua permissão uma vez. Depois disso o time usa sem pedir de novo.', 'Each one asks for your permission once. After that the team uses it without asking again.')}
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
                    <span className="lv-on__dot" /> {L('ligado', 'connected')}
                  </span>
                ) : st?.url ? (
                  <button className={`lv-btn ${opened.includes(a.id) ? '' : 'lv-btn--go'}`} onClick={() => open(st)}>
                    {opened.includes(a.id) ? L('Abrir de novo', 'Open again') : L('Entrar', 'Sign in')}
                  </button>
                ) : (
                  <span className="lv-muted lv-small">{waiting || checking ? L('esperando…', 'waiting…') : L('sem link', 'no link')}</span>
                )}
              </div>
            )
          })}
        </div>
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-sheet__actions">
          <button className="lv-btn" disabled={waiting || checking} onClick={check}>
            {checking ? L('Conferindo…', 'Checking…') : L('Conferir', 'Check')}
          </button>
          <button className="lv-btn lv-btn--go" onClick={onClose}>
            {L('Pronto', 'Done')}
          </button>
        </div>
      </div>
    </div>
  )
}
