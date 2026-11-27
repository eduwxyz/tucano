// The services the team uses, as Leve shows them: Google and Microsoft by name, each one click
// ("Ligar") after one plain sentence on how it connects, and whatever else is already connected.
// Google goes through Composio (no app of one's own in Google Cloud); Microsoft through the server
// that comes inside Tucano. The whole store, with every service, stays one link away.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { CATALOG, catalogInput, entryOf, type CatalogEntry } from '../../../../shared/connector-catalog'
import { addConnector, amAdmin, authorizeConnector, getState, navigate, setGrant, useStore, type Connector } from '../../store'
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
            {c ? (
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
    </>
  )
}

// One plain sentence on how it connects, then the browser's sign-in.
function ConnectSheet({ kind, onClose }: { kind: Kind; onClose: () => void }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const entry = byId(ENTRY[kind])
  const go = (): void => {
    if (!entry || busy) return
    setBusy(true)
    setError('')
    addConnector(catalogInput(entry))
      .then((id) => {
        // "O time passa a ler…": each one on the team reads it from now on. Writing stays a card away.
        for (const a of getState().agents.filter(isTeam)) if (!a.grants[id]) setGrant(a.id, id, 'read')
        onClose()
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e)))
      .finally(() => setBusy(false))
  }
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
