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
import { ConnectorsPage } from '../Pages'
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
const connectWord = (k: Kind): string => (k === 'google' ? L('Ligar o Google', 'Connect Google') : L('Ligar a Microsoft', 'Connect Microsoft'))
const sub = (k: Kind): string => (k === 'google' ? L('E-mail, Agenda e Documentos', 'Email, Calendar and Docs') : L('Outlook e Hotmail', 'Outlook and Hotmail'))
// What a service is for, under its name: Leve's own line for the two it names, else the store's.
export const serviceSub = (c: Connector): string => {
  const k = kindOf(c)
  return k ? sub(k) : (entryOf(c)?.about() ?? '')
}
const errorOf = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))
const names = (list: string[]): string => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${L('e', 'and')} ${list.at(-1)}`)

// A service that puts a partner's servers between the colleagues and the person's account says so, in Leve's words.
export function partnerWords(c: Connector): string | undefined {
  const e = entryOf(c)
  if (!e?.warning) return undefined
  return L(`Este serviço passa por um parceiro (${e.name}): o que os colegas leem e enviam por você passa pelos servidores dele.`, `This service goes through a partner (${e.name}): what the colleagues read and send for you goes through its servers.`)
}

// What the colleagues get to do with a service once someone links their own account to it, a line each.
export function serviceParts(c: Connector): { title: string; text: string }[] {
  const mail = { title: L('E-mail', 'Email'), text: L('Ler e organizar. Enviar, só com o seu ok.', 'Read and sort. Sending, only with your ok.') }
  const calendar = { title: L('Agenda', 'Calendar'), text: L('Ver, marcar e remarcar os seus compromissos.', 'See, set and move your appointments.') }
  const k = kindOf(c)
  if (k === 'google') return [mail, calendar, { title: L('Documentos e planilhas', 'Documents and sheets'), text: L('Abrir os seus arquivos e criar novos.', 'Open your files and make new ones.') }]
  if (k === 'microsoft') return [mail, calendar]
  return [{ title: c.name, text: entryOf(c)?.about() || L('Ler e usar por você. O que muda algo lá fora pede o seu ok.', 'Read and use it for you. What changes something out there asks for your ok.') }]
}

function State({ c }: { c: Connector }): ReactNode {
  // One that is each person's has no account of its own (its status is always "disconnected"): the reader's says how it is.
  if (isPersonal(c))
    return myAccountOn(c) ? (
      <span className="lv-on">
        <span className="lv-on__dot" /> {L('ligado', 'connected')}
      </span>
    ) : (
      <button className="lv-link lv-svc__go" onClick={() => navigate({ kind: 'connectors', mine: true })}>
        {L('Ligar', 'Connect')}
      </button>
    )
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

// What linking a service lets the colleagues do, in one sentence. `own`: here each person links their own account,
// so it is used only for them: in their requests, in their conversations, never for the whole team.
function leadWords(kind: Kind | undefined, name: string, own: boolean): string {
  if (kind === 'google')
    return own
      ? L('Os colegas passam a ler o seu e-mail, a sua agenda e os seus documentos do Google, só nos seus pedidos, nas suas conversas. Enviar, apagar e pagar continuam passando por você.', 'The colleagues can read your Google email, calendar and documents, only in your requests, in your conversations. Sending, deleting and paying still go through you.')
      : L('O time passa a ler o seu e-mail, a sua agenda e os seus documentos do Google. Enviar, apagar e pagar continuam passando por você.', 'The team can read your Google email, calendar and documents. Sending, deleting and paying still go through you.')
  if (kind === 'microsoft')
    return own
      ? L('Os colegas passam a ler o seu e-mail e a sua agenda do Outlook ou Hotmail, só nos seus pedidos, nas suas conversas. Enviar e apagar continuam passando por você.', 'The colleagues can read your Outlook or Hotmail email and calendar, only in your requests, in your conversations. Sending and deleting still go through you.')
      : L('O time passa a ler o seu e-mail e a sua agenda do Outlook ou Hotmail. Enviar e apagar continuam passando por você.', 'The team can read your Outlook or Hotmail email and calendar. Sending and deleting still go through you.')
  return L(`Os colegas passam a usar ${ownService(name, 'the')}, só nos seus pedidos, nas suas conversas. O que muda algo lá fora continua passando por você.`, `The colleagues can use ${ownService(name, 'the')}, only in your requests, in your conversations. What changes something out there still goes through you.`)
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
                ? L('Abre o navegador pra você entrar na Composio, o serviço parceiro que liga o Google. O que os colegas leem e enviam por você passa por ela.', 'The browser opens for you to sign in to Composio, the partner that connects Google. What the colleagues read and send for you goes through it.')
                : L('Abre o navegador pra você entrar na Composio, o serviço parceiro que liga o Google. O que o time lê e envia passa por ela.', 'The browser opens for you to sign in to Composio, the partner that connects Google. What the team reads and sends goes through it.')
              : own
                ? L('Nada abre agora. Na primeira vez que um colega precisar, num pedido seu, aparece um link e um código da Microsoft pra você entrar.', 'Nothing opens now. The first time a colleague needs it, in a request of yours, a Microsoft link and code show up for you to sign in.')
                : L('Nada abre agora. Na primeira vez que alguém do time precisar, aparece um link e um código da Microsoft pra você entrar.', 'Nothing opens now. The first time someone on the team needs it, a Microsoft link and code show up for you to sign in.')}
          </span>
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">2</b>
          <span>
            {own
              ? L('Aqui cada pessoa liga a sua conta. Esta é só sua: ninguém mais do time usa nem vê.', 'Here each person links their own account. This one is only yours: no one else on the team uses or sees it.')
              : L('Depois é só pedir: “organiza a minha caixa de entrada”.', 'Then just ask: “sort my inbox”.')}
          </span>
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

// ---------- a service that is each person's ----------

// How the reader's own account on a service reads. The service's own state says nothing there (it has no
// company account). One that runs on this computer only starts when the account is used: at rest it is linked.
export function mineWords(c: Pick<Connector, 'mine' | 'kind'>): string {
  if (!c.mine) return L('Você ainda não ligou.', 'You haven’t linked it yet.')
  if (myAccountOn(c)) return L('Ligado por você.', 'Linked by you.')
  if (c.mine.status === 'connecting') return L('Ligando…', 'Connecting…')
  if (c.mine.status === 'needs_auth') return L('Precisa entrar de novo.', 'You need to sign in again.')
  return c.mine.status === 'error' ? L('Não ligou.', 'It didn’t connect.') : L('Desligado.', 'Disconnected.')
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
      title: L(`Desligar ${ownService(name, 'the')}?`, `Disconnect ${ownService(name, 'the')}?`),
      body: L('O acesso guardado é apagado e os colegas deixam de usar a sua conta. Pra voltar, é só ligar de novo.', 'The saved access is deleted and the colleagues stop using your account. To get it back, just link it again.'),
      confirm: L('Desligar', 'Disconnect')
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
            <span className="lv-on__dot" /> {L('ligado', 'connected')} <Icon name="chevron" size={13} />
          </button>
        ) : (
          <span className="lv-on">
            <span className="lv-on__dot" /> {L('ligado', 'connected')}
          </span>
        ))}
      {!on && c.mine?.status !== 'connecting' && (
        // Signing in again needs no sentence first: the person already read it when they linked.
        <button className="lv-btn lv-btn--go lv-btn--small" disabled={busy} onClick={() => (again && !usesToken(c) ? void connect() : setAsking(true))}>
          {again ? L('Entrar de novo', 'Sign in again') : c.mine ? L('Ligar de novo', 'Connect again') : L('Ligar', 'Connect')}
        </button>
      )}
      {c.mine && (
        <button className="lv-btn lv-btn--small" disabled={busy} onClick={off}>
          {L('Desligar', 'Disconnect')}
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
  const word = L(`Ligar ${ownService(name, 'my')}`, `Connect ${ownService(name, 'my')}`)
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
          <span>{byToken ? L('Cole o seu token: fica guardado no Tucano, e ninguém do time vê.', 'Paste your token: it is kept in Tucano, and no one on the team sees it.') : c.auth === 'oauth' ? L('Abre o navegador pra você entrar na sua conta.', 'The browser opens for you to sign in to your account.') : L('Nada abre agora. Na primeira vez que um colega precisar, num pedido seu, ele mostra como entrar.', 'Nothing opens now. The first time a colleague needs it, in a request of yours, it shows how to sign in.')}</span>
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">2</b>
          <span>{L('É só sua: ninguém mais do time usa nem vê. Dá pra desligar quando quiser, em Ajustes › Suas contas.', 'It is only yours: no one else on the team uses or sees it. You can disconnect it whenever you want, in Settings › Your accounts.')}</span>
        </p>
        {partnerWords(c) && <p className="lv-muted lv-small">{partnerWords(c)}</p>}
        {byToken && <input className="lv-mine__token" type="password" autoComplete="new-password" spellCheck={false} aria-label={L(`Seu token de ${name}`, `Your ${name} token`)} value={token} placeholder={L('Cole o seu token', 'Paste your token')} onChange={(e) => setToken(e.target.value)} />}
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn" onClick={onClose}>
            {L('Agora não', 'Not now')}
          </button>
          <button type="submit" className="lv-btn lv-btn--go" disabled={busy || (byToken && !token.trim())}>
            {busy ? L('Ligando…', 'Connecting…') : word}
          </button>
        </div>
      </form>
    </div>
  )
}

// The company's services as anyone reads them: which they are and how each one is, with nothing to press.
export function CompanyRows(): ReactNode {
  const team = useStore((s) => s.connectors.filter((c) => !isPersonal(c)))
  if (!team.length) return <p className="lv-calm lv-svc__none">{L('Nenhum serviço da empresa ainda.', 'No company services yet.')}</p>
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
        <span className="lv-on__dot" /> {L('ligado', 'connected')}
      </span>
    )
  return <span className="lv-muted lv-small">{c.status === 'needs_auth' ? L('precisa entrar de novo', 'needs signing in again') : c.status === 'error' ? L('não respondeu', 'not answering') : c.status === 'connecting' ? L('ligando…', 'connecting…') : L('desligado', 'disconnected')}</span>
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
    return !isPersonal(c) && same.length > 1 ? L(`${title(k)} da empresa`, `The company’s ${title(k)}`) : title(k)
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
        {L('Ligar', 'Connect')}
      </button>
    </div>
  )
  // With more people, the two come in as each person's; alone (one that is each person's stayed from before), as the company's.
  const addsPersonal = everyone > 1
  return (
    <div className="lv-page lv-narrow lv-settings">
      <Back to={{ kind: 'settings' }} label={L('Ajustes', 'Settings')} />
      <PageHead title={L('Serviços ligados', 'Connected services')} lead={L('Cada conta tem um dono: a empresa ou uma pessoa. O colega usa a conta certa pra quem pediu.', 'Every account has an owner: the company or a person. The colleague uses the right account for whoever asked.')} />
      <Whose title={L('De cada pessoa', 'Each person’s')} lead={L('Cada um liga a sua conta. O colega usa a de quem pediu, e só na conversa privada com essa pessoa.', 'Everyone links their own account. The colleague uses the one of whoever asked, and only in the private conversation with that person.')}>
        {personal.map((c) => {
          const n = c.people?.length ?? 0
          return (
            <button key={c.id} className="lv-set__row" data-service={c.id} onClick={() => setOpen(c.id)}>
              <span className="lv-svc__logo">
                <ConnectorTile c={c} size={30} />
              </span>
              <span className="lv-set__text">
                <span>{nameOf(c)}</span>
                <span className="lv-muted lv-small">{[serviceSub(c), myAccountOn(c) ? L('a sua está ligada', 'yours is linked') : L('você ainda não ligou a sua', 'you haven’t linked yours yet')].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="lv-set__value">{n === 1 ? L(`1 de ${everyone} ligou`, `1 of ${everyone} linked`) : L(`${n} de ${everyone} ligaram`, `${n} of ${everyone} linked`)}</span>
              <Icon name="chevron" size={13} />
            </button>
          )
        })}
        {addsPersonal && missing.map(add)}
        {personal.length === 0 && !(addsPersonal && missing.length) && <div className="lv-set__row lv-muted">{L('Nenhum serviço de cada pessoa ainda.', 'No service that is each person’s yet.')}</div>}
      </Whose>
      <Whose title={L('Da empresa', 'The company’s')} lead={L('Uma conta só, ligada por quem cuida do Tucano. Os colegas usam pra qualquer pessoa que pedir, e nos grupos.', 'One account, linked by whoever looks after Tucano. The colleagues use it for anyone who asks, and in groups.')}>
        {company.map((c) => {
          const using = agents.filter((a) => (a.grants[c.id] ?? 'none') !== 'none').map((a) => a.name)
          return (
            <button key={c.id} className="lv-set__row" data-service={c.id} onClick={() => setOpen(c.id)}>
              <span className="lv-svc__logo">
                <ConnectorTile c={c} size={30} />
              </span>
              <span className="lv-set__text">
                <span>{nameOf(c)}</span>
                <span className="lv-muted lv-small">{using.length ? names(using.slice(0, 3)) + (using.length > 3 ? L(` e mais ${using.length - 3}`, ` and ${using.length - 3} more`) : '') : L('Nenhum colega usa ainda', 'No colleague uses it yet')}</span>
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
            <span>{L('Outro serviço', 'Another service')}</span>
            <span className="lv-muted lv-small">{L('Notion, Slack, WhatsApp e outros', 'Notion, Slack, WhatsApp and more')}</span>
          </span>
          <Icon name="chevron" size={13} />
        </button>
      </Whose>
      <p className="lv-set__note">{L('Um serviço novo já vem marcado pelo tipo: e-mail e agenda são de cada pessoa; banco e sistemas são da empresa. Você muda quando quiser, abrindo o serviço.', 'A new service comes marked by its kind: mail and calendar are each person’s; banks and systems are the company’s. You change it whenever you want, by opening the service.')}</p>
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
        title: L(`Passar ${name} pra empresa?`, `Make ${name} the company’s?`),
        body: L(
          `${done.length === 1 ? 'A conta que uma pessoa ligou deixa de ser usada. Ela continua guardada, e volta' : `As ${done.length} contas que as pessoas ligaram deixam de ser usadas. Elas continuam guardadas, e voltam`} se você marcar De cada pessoa de novo.`,
          `${done.length === 1 ? 'The account one person linked stops being used. It stays kept, and comes' : `The ${done.length} accounts people linked stop being used. They stay kept, and come`} back if you pick Each person’s again.`
        ),
        confirm: L('Passar pra empresa', 'Make it the company’s')
      }).then((ok) => ok && go())
    else go()
  }
  const shown = done.slice(0, 3)
  return (
    <div className="lv-page lv-narrow lv-settings">
      <button className="lv-back" onClick={onBack}>
        <Icon name="chevronBack" size={15} /> {L('Serviços ligados', 'Connected services')}
      </button>
      <PageHead title={name} lead={serviceSub(c)} />
      <section className="lv-set" aria-labelledby="lv-whose">
        <h2 id="lv-whose" className="lv-set__head">
          {L('De quem é a conta', 'Whose account it is')}
        </h2>
        <div className="lv-svc__whose" role="radiogroup" aria-labelledby="lv-whose">
          <Choice
            on={personal}
            pick={() => pick('person')}
            title={L('De cada pessoa', 'Each person’s')}
            text={L(`Cada um liga ${ownService(name, 'the')}. O colega usa a conta de quem pediu, e só na conversa privada com essa pessoa.`, `Everyone links their own ${name}. The colleague uses the account of whoever asked, and only in the private conversation with that person.`)}
          />
          <Choice on={!personal} pick={() => pick('team')} title={L('Da empresa', 'The company’s')} text={L('Uma conta só. Os colegas usam a mesma pra qualquer pessoa que pedir, e nos grupos.', 'One account. The colleagues use the same one for anyone who asks, and in groups.')} />
        </div>
        {error && <p className="lv-draft__error">{error}</p>}
        {personal && (
          <p className="lv-set__note">
            {L('Nos grupos os colegas usam só os serviços da empresa. Uma conta da empresa neste serviço entra como outro serviço, da empresa.', 'In groups the colleagues use only the company’s services. A company account on this service is added as another service, the company’s.')}
          </p>
        )}
      </section>
      {personal ? (
        <>
          <section className="lv-set" aria-labelledby="lv-who">
            <h2 id="lv-who" className="lv-set__head lv-svc__count">
              <span>{L('Quem já ligou a sua', 'Who already linked theirs')}</span>
              <span>{L(`${done.length} de ${people.length} pessoas`, `${done.length} of ${people.length} people`)}</span>
            </h2>
            <div className="lv-card lv-set__card">
              {done.length === 0 ? (
                // No one yet: one sentence, not the list of everyone who did nothing.
                <div className="lv-set__row lv-muted">{L('Ninguém ligou ainda. O colega pede quando precisar.', 'No one linked theirs yet. The colleague asks when it needs to.')}</div>
              ) : (
                <div className="lv-set__row">
                  <span className="lvt-stack" aria-hidden>
                    {shown.map((p) => (
                      <PersonFace key={p.id} id={p.id} name={p.name} size={28} />
                    ))}
                  </span>
                  <span className="lv-set__text">{names(shown.map((p) => firstName(p.name))) + (done.length > shown.length ? L(` e mais ${done.length - shown.length}`, ` and ${done.length - shown.length} more`) : '')}</span>
                </div>
              )}
            </div>
            <p className="lv-set__note">
              {done.length > 0 && done.length < people.length && `${L('Quem ainda não ligou, o colega pede quando precisar.', 'Whoever has not yet, the colleague asks when it needs to.')} `}
              {L('Você vê quem ligou, nunca o que está na conta. Uma ação na conta de alguém só essa pessoa aprova.', 'You see who linked theirs, never what is in the account. An action on someone’s account only that person approves.')}
            </p>
          </section>
          <section className="lv-set" aria-labelledby="lv-own">
            <h2 id="lv-own" className="lv-set__head">
              {L('A minha', 'Mine')}
            </h2>
            <div className="lv-card lv-set__card">
              <MyServiceRow c={c} name={name} />
            </div>
          </section>
        </>
      ) : (
        <section className="lv-set" aria-labelledby="lv-one">
          <h2 id="lv-one" className="lv-set__head">
            {L('A conta que todo o time usa', 'The account the whole team uses')}
          </h2>
          <div className="lv-card lv-set__card">
            <div className="lv-set__row">
              <span className="lv-svc__logo">
                <ConnectorTile c={c} size={30} />
              </span>
              <span className="lv-set__text">
                <span>{name}</span>
                <span className="lv-muted lv-small">{L('Vale nas conversas privadas e nos grupos', 'It counts in private conversations and in groups')}</span>
              </span>
              {c.status === 'connected' && admin && entryOf(c)?.id === ENTRY.google ? (
                <button className="lv-on lv-on--go" onClick={() => setApps(true)}>
                  <span className="lv-on__dot" /> {L('ligado', 'connected')} <Icon name="chevron" size={13} />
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
          <Icon name="chevronBack" size={13} /> {L('Serviços ligados', 'Connected services')}
        </button>
        <div className="lv-frame__body">
          <ConnectorsPage />
        </div>
      </div>
    )
  if (shared) return <SharedServices onAll={() => setAll(true)} />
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
          {waiting ? L('Termine de entrar na Composio', 'Finish signing in to Composio') : L('Agora, cada app do Google', 'Now, each Google app')}
        </h2>
        <p className="lv-muted">
          {waiting
            ? L('O navegador abriu pra você entrar. Quando terminar, volte aqui: os apps do Google aparecem logo abaixo.', 'The browser opened for you to sign in. When you’re done, come back: the Google apps show up right below.')
            : own
              ? L('Cada um pede a sua permissão uma vez. Depois disso os colegas usam nos seus pedidos, sem pedir de novo.', 'Each one asks for your permission once. After that the colleagues use it in your requests, without asking again.')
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
