// The Connectors page's grid: what's added, then what's ready to add, by category. One click signs
// in through the browser (or needs no sign-in); a service that asks a few things first (its address,
// a token) asks them in a window; anything else goes in by hand, with "Adicionar personalizado".
// Google's and Slack's sign in with an app the person makes once, which the first Connect walks them through.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { catalogInput, CATEGORIES, entryOf, isBuiltin, MS365_VERSION, ownAppGuide, searchCatalog, type AppProvider, type CatalogCategory, type CatalogEntry } from '../../../shared/connector-catalog'
import { LOGOS } from '../connector-logos'
import { iconFromFile, imageFromClipboard } from '../connector-icon'
import { LIGAR_CONTA, addConnector, agentById, authorizeConnector, connectMyAccount, decideApproval, disconnectMyAccount, isPersonal, myAccountOn, openExternal, ownApp, personName, setConnectorIcon, setMyConnectorToken, setOwnApp, sharesConnectors, toast, useStore, type Approval, type Connector } from '../store'
import { confirmDialog } from './Dialogs'
import { Modal } from './Modal'
import { Icon, time } from './ui'

// A light brand color takes a dark mark, so every tile reads in both themes.
const light = (hex: string): boolean => {
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.6
}

// Brands without a mark in Simple Icons, or with only a wordmark: their initial, on their color.
const OWN_COLOR: Record<string, string> = { jam: 'FF2D55', monday: '6161FF', granola: '3F6212', canva: '00C4CC', context7: '0F172A', exa: '1F40ED', keenable: '005CFF', logbrew: 'F9BC13', aave: 'B6509E', coinbase: '0052FF', zapier: 'FF4F00', composio: '1A1A1A', 'azure-devops': '0078D4', cloudwatch: 'E7157B', outlook: '0078D4', 'microsoft-365': 'D83B01' }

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
      toast(e instanceof Error && e.message ? e.message : L('Não consegui usar essa imagem.', "I couldn't use that image."))
    } finally {
      setBusy(false)
    }
  }
  // A picture copied anywhere else and pasted here: the same shrink-and-keep path as a picked file,
  // so the clipboard is only another way in, never another kind of icon.
  const paste = async (file: File | null): Promise<void> => {
    if (!file) return toast(L('Não há imagem na área de transferência.', 'There is no image on the clipboard.'))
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
        {L('Escolher imagem', 'Choose image')}
      </button>
      <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void imageFromClipboard().then(paste)}>
        {L('Colar imagem', 'Paste image')}
      </button>
      {c.icon && (
        <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void save('')}>
          {L('Usar o padrão', 'Use the default')}
        </button>
      )}
      <span className="muted small grow">
        {L(
          'PNG, JPEG, WebP, GIF ou SVG, escolhido ou colado da área de transferência. O ícone aparece na lista de conectores.',
          'PNG, JPEG, WebP, GIF or SVG, picked or pasted from the clipboard. The icon shows in the connector list.'
        )}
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
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const [setup, setSetup] = useState<CatalogEntry | null>(null)
  const [apps, setApps] = useState<Partial<Record<AppProvider, boolean>>>({}) // which own apps are saved
  const [appSetup, setAppSetup] = useState<{ provider: AppProvider; then?: CatalogEntry } | null>(null)
  useEffect(() => {
    for (const p of ['google', 'slack'] as const) void ownApp(p).then((a) => setApps((now) => ({ ...now, [p]: !!a.clientId })), () => {})
  }, [])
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
        { id: 'team', title: L('Do time', 'The team’s'), note: L('Um admin conecta; os agentes usam em qualquer trabalho, e nos canais.', 'An admin connects it; the agents use it in any work, and in channels.'), list: mineShown.filter((c) => !isPersonal(c)) },
        { id: 'person', title: L('De cada pessoa', 'Each person’s'), note: L('Cada pessoa conecta a sua. Um agente só usa a conta de quem pediu, numa conversa só dessa pessoa.', 'Each person connects their own. An agent only uses the account of whoever asked, in a conversation that is theirs alone.'), list: mineShown.filter(isPersonal) }
      ]
    : [{ id: 'all', title: L('Conectados', 'Connected'), note: '', list: mineShown }]

  // With people here, mail, calendar and documents come in as each person's (the core decides): adding one
  // signs no one in, and each person connects their own after.
  const several = useStore((s) => s.people.length > 1)
  const personal = (c: CatalogEntry): boolean => several && c.scope === 'person'

  const connect = (c: CatalogEntry): void => {
    if (c.app && !apps[c.app.provider]) return setAppSetup({ provider: c.app.provider, then: c })
    if (c.fields?.length || c.warning || c.note) return setSetup(c) // asks something, or says something, first
    setBusy(c.id)
    setError(null)
    addConnector(catalogInput(c))
      .catch((e: unknown) => setError({ id: c.id, text: e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e) }))
      .finally(() => setBusy(null))
  }

  return (
    <section className="catalog">
      <div className="catalog__top">
        <label className="catalog__search">
          <Icon name="search" size={14} />
          <input value={query} placeholder={L('Buscar conectores', 'Search connectors')} aria-label={L('Buscar conectores', 'Search connectors')} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {counts.length > 1 && (
          <div className="catalog__cats" role="group" aria-label={L('Categorias', 'Categories')}>
            <button className={`chip ${only === null ? 'is-on' : ''}`} aria-pressed={only === null} onClick={() => setOnly(null)}>
              {L('Todos', 'All')}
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
                          ? L(`${fresh} ferramenta${fresh === 1 ? '' : 's'} nova${fresh === 1 ? '' : 's'}`, `${fresh} new tool${fresh === 1 ? '' : 's'}`)
                          : using
                            ? L(`${using} agente${using === 1 ? '' : 's'}`, `${using} agent${using === 1 ? '' : 's'}`)
                            : L('nenhum agente ainda', 'no agent yet')}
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
                      {L('Autorizar', 'Authorize')}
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
              {L(
                'Você vê quantas pessoas conectaram e quais, nunca o que está na conta de cada uma. Ação sensível na conta de uma pessoa é aprovada por ela.',
                'You see how many people connected and who, never what is in each one’s account. A sensitive action on a person’s account is approved by that person.'
              )}
            </p>
          )}
        </div>
      ))}
      {shown.length === 0 && mineShown.length === 0 && (
        <p className="muted small">{L(`Nada com “${query}” aqui. Se o serviço tem um servidor MCP, use Adicionar personalizado.`, `Nothing with “${query}” here. If the service has an MCP server, use Add custom.`)}</p>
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
                  {L('Seu app do Google', 'Your Google app')}
                </button>
              )}
            </h3>
            {cat.id === 'google' && !google && <p className="muted small catalog__note">{L('O Google pede um app seu, criado uma vez no Google Cloud: o primeiro Conectar mostra como, em 6 passos. Depois, os cinco entram com um clique.', 'Google asks for an app of your own, made once in Google Cloud: the first Connect shows how, in 6 steps. After that, all five sign in with one click.')}</p>}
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
                      personal(c) ? L('Adicionando…', 'Adding…') : L('Conectando…', 'Connecting…')
                    ) : (
                      <>
                        <Icon name="plus" size={13} /> {personal(c) ? L('Adicionar', 'Add') : L('Conectar', 'Connect')}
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
          {L(
            'E-mail, agenda e documentos entram como de cada pessoa: adicionar não conecta a conta de ninguém, cada um conecta a sua. Dá pra mudar no conector.',
            'Mail, calendar and documents come in as each person’s: adding one connects no one’s account, everyone connects their own. You can change it on the connector.'
          )}
        </p>
      )}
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
            if (then) {
              setBusy(then.id)
              addConnector(catalogInput(then))
                .catch((e: unknown) => setError({ id: then.id, text: e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e) }))
                .finally(() => setBusy(null))
            }
          }}
        />
      )}
    </section>
  )
}

// ---------- a connector that is each person's ----------

const errorOf = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))

// How the reader's own account on it reads. The connector's own status says nothing there (it has no team
// account), so it is never shown. A server that runs here only starts when the account is used: at rest it
// is still connected.
export const myAccountState = (c: Pick<Connector, 'mine' | 'kind'>): { label: string; tone: string } => {
  if (!c.mine) return { label: L('não conectada', 'not connected'), tone: '' }
  if (myAccountOn(c)) return { label: L('conectada', 'connected'), tone: 'tag--ok' }
  if (c.mine.status === 'connecting') return { label: L('conectando…', 'connecting…'), tone: '' }
  if (c.mine.status === 'needs_auth') return { label: L('precisa autorizar de novo', 'needs authorization again'), tone: 'tag--warn' }
  if (c.mine.status === 'error') return { label: L('não conectou', 'didn’t connect'), tone: 'tag--danger' }
  return { label: L('desconectada', 'disconnected'), tone: 'tag--warn' }
}

// "9 de 12 pessoas conectaram": who connected is the admins' to know (Connector.people), never the accounts.
export const connectedCount = (c: Pick<Connector, 'people'>, everyone: number): string => {
  const n = c.people?.length ?? 0
  return L(`${n} de ${everyone} ${everyone === 1 ? 'pessoa conectou' : 'pessoas conectaram'}`, `${n} of ${everyone} ${everyone === 1 ? 'person' : 'people'} connected`)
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
  const remove = (): void =>
    void confirmDialog({
      title: L(`Desconectar a sua conta de ${c.name}?`, `Disconnect your ${c.name} account?`),
      body: L('O acesso guardado é apagado e os agentes deixam de usar a sua conta. Pra voltar, é só conectar de novo.', 'The saved access is deleted and the agents stop using your account. To get it back, just connect again.'),
      confirm: L('Desconectar', 'Disconnect')
    }).then((ok) => ok && disconnect())
  return (
    <div className="my-account">
      <div className="row my-account__line">
        <span className={`tag ${state.tone}`}>{L(`A minha: ${state.label}`, `Mine: ${state.label}`)}</span>
        <span className="grow" />
        {!on && !byToken && c.mine?.status !== 'connecting' && (
          <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void connect()}>
            {busy ? L('Conectando…', 'Connecting…') : c.mine ? L('Conectar de novo', 'Reconnect') : L('Conectar a minha', 'Connect mine')}
          </button>
        )}
        {c.mine && (
          <button className="btn btn--ghost btn--sm" disabled={busy} onClick={remove}>
            {L('Desconectar', 'Disconnect')}
          </button>
        )}
      </div>
      {byToken && !on && (
        <form
          className="row my-account__token"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && token.trim()) void saveToken(token).then((ok) => ok && setToken(''))
          }}
        >
          <input className="grow" type="password" autoComplete="new-password" spellCheck={false} aria-label={L(`Seu token de ${c.name}`, `Your ${c.name} token`)} value={token} placeholder={L('Cole o seu token', 'Paste your token')} onChange={(e) => setToken(e.target.value)} />
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !token.trim()}>
            {busy ? L('Conectando…', 'Connecting…') : L('Conectar a minha', 'Connect mine')}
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
            {error ? <span className="catalog__error">{error}</span> : `${connectedCount(c, everyone)}${fresh > 0 ? ` · ${L(`${fresh} ferramenta${fresh === 1 ? '' : 's'} nova${fresh === 1 ? '' : 's'}`, `${fresh} new tool${fresh === 1 ? '' : 's'}`)}` : ''}`}
          </span>
        </span>
      </span>
      {c.mine ? (
        <span className="small catalog__state catalog__mine">
          <span className={`catalog__dot ${state.tone}`} />
          {L(`A minha: ${state.label}`, `Mine: ${state.label}`)}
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
          {busy ? L('Conectando…', 'Connecting…') : L('Conectar a minha', 'Connect mine')}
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
            {L('Minhas', 'Mine')} <span className="muted">{L(`${on} de ${mine.length}`, `${on} of ${mine.length}`)}</span>
          </h3>
          <p className="muted small catalog__note">{L('Só você vê. Um agente só usa num trabalho que você pediu, numa conversa só sua.', 'Only you see them. An agent only uses one in work you asked for, in a conversation that is yours alone.')}</p>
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
            {L(
              'Num canal os agentes não usam as suas contas: lá vale só o que é do time. Enviar, apagar ou pagar pela sua conta pede a sua aprovação, e só a sua.',
              'In a channel the agents don’t use your accounts: only the team’s count there. Sending, deleting or paying through your account asks for your approval, and yours alone.'
            )}
          </p>
        </div>
      )}
      <div className="catalog__group">
        <h3>
          {L('Do time', 'The team’s')} <span className="muted">{team.length}</span>
        </h3>
        <p className="muted small catalog__note">{L('Os agentes usam em qualquer trabalho, e nos canais. Só um admin conecta e muda.', 'The agents use them in any work, and in channels. Only an admin connects and changes them.')}</p>
        {team.length === 0 ? (
          <p className="muted small">{L('Nenhum conector do time ainda.', 'No team connectors yet.')}</p>
        ) : (
          <div className="table">
            {team.map((c) => (
              <div key={c.id} className="table__row">
                <ConnectorTile c={c} size={20} />
                <span className="grow">
                  <strong>{c.name}</strong> <span className="muted small">· {L(`${c.tools.filter((t) => t.enabled).length} ferramentas`, `${c.tools.filter((t) => t.enabled).length} tools`)}</span>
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

// The card pedir_conta leaves in the chat (an approval whose tool is LIGAR_CONTA): the agent needs the
// person's own account on a connector that is each person's. No one says yes to it: it is settled when their
// account connects, here or in Conectores, and "Agora não" puts it off. Only that person gets it.
export const isConnectRequest = (a: Pick<Approval, 'tool'>): boolean => a.tool === LIGAR_CONTA

export function ConnectAccountCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  const agent = useStore((s) => agentById(s, approval.agentId))
  const c = useStore((s) => s.connectors.find((x) => x.id === approval.connectorId))
  const mine = useStore((s) => !approval.account || approval.account === s.you)
  const whose = useStore((s) => (approval.account ? personName(s, approval.account) : ''))
  const { busy, error, connect, saveToken } = useMyAccount(approval.connectorId, approval.id)
  const [token, setToken] = useState('')
  const [started, setStarted] = useState(false) // the sign-in is open in the browser: the card settles when it ends
  const pending = approval.state === 'pending'
  const who = agent?.name ?? L('O agente', 'The agent')
  const byToken = !!c && usesToken(c)
  const refuse = (): void => void decideApproval(approval.id, 'refused')
  const badge = pending
    ? mine ? L('Esperando você', 'Waiting for you') : L(`Esperando ${whose}`, `Waiting for ${whose}`)
    : approval.state === 'approved' ? L('Conta conectada', 'Account connected') : approval.state === 'refused' ? L('Agora não', 'Not now') : L('Expirado', 'Expired')
  const later = (
    <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={refuse}>
      {L('Agora não', 'Not now')}
    </button>
  )
  return (
    <div className={`approval approval--${approval.state} connect-account ${compact ? 'approval--compact' : ''}`} data-approval={approval.id}>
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
          {approval.connectorName} · {mine ? L('a sua conta', 'your account') : L(`a conta de ${whose}`, `${whose}’s account`)}
        </span>
      </div>
      {approval.why && <p className="approval__why">{approval.why}</p>}
      {!pending ? (
        <div className="approval__decided">
          {approval.state === 'expired'
            ? L('Expirou sem a conta conectada', 'Expired without the account connected')
            : approval.state === 'approved'
              ? mine ? L(`Você conectou a sua conta. ${who} segue com ela.`, `You connected your account. ${who} goes on with it.`) : L(`${whose} conectou a conta.`, `${whose} connected the account.`)
              : mine ? L(`Você deixou pra depois. ${who} segue sem a sua conta.`, `You left it for later. ${who} goes on without your account.`) : L(`${whose} deixou pra depois.`, `${whose} left it for later.`)}
          {approval.decidedAt ? ` · ${time(approval.decidedAt)}` : ''}
        </div>
      ) : !mine ? (
        <div className="approval__decided">{L(`Só ${whose} conecta a própria conta.`, `Only ${whose} connects their own account.`)}</div>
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
              <input type="password" autoComplete="new-password" spellCheck={false} aria-label={L(`Seu token de ${approval.connectorName}`, `Your ${approval.connectorName} token`)} value={token} placeholder={L('Cole o seu token', 'Paste your token')} onChange={(e) => setToken(e.target.value)} />
              <div className="row approval__buttons">
                <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !token.trim()}>
                  {busy ? L('Conectando…', 'Connecting…') : L('Conectar a minha conta', 'Connect my account')}
                </button>
                {later}
              </div>
            </form>
          ) : (
            <div className="row approval__buttons">
              <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void connect().then((ok) => setStarted(ok))}>
                {busy ? L('Conectando…', 'Connecting…') : L('Conectar a minha conta', 'Connect my account')}
              </button>
              {later}
            </div>
          )}
          {started && <p className="muted small">{L('Termine o login no navegador: este card fecha sozinho quando a conta conectar.', 'Finish signing in in the browser: this card settles by itself once the account connects.')}</p>}
          <p className="approval__bound">
            {L(
              `A conta é sua: só você conecta, e ${who} só usa no que você pedir, numa conversa só sua. Quando ela conectar, ${who} continua sozinho.`,
              `The account is yours: only you connect it, and ${who} only uses it for what you ask, in a conversation that is yours alone. Once it connects, ${who} goes on by itself.`
            )}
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
        <strong>{L('Seus dados passam por terceiros', 'Your data goes through a third party')}</strong>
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
    <Modal title={entry.name} onClose={onClose} className="connector-setup">
      <form
        className="connector-setup__body"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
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
            {L(
              'Aqui ele é de cada pessoa: adicionar não conecta a conta de ninguém. Depois de adicionar, cada pessoa conecta a sua, e você a sua.',
              'Here it is each person’s: adding it connects no one’s account. Once it is added, each person connects their own, and you yours.'
            )}
          </p>
        )}
        {runs && (
          <p className="warn-box small">
            <Icon name="terminal" size={14} />{' '}
            {isBuiltin(entry.local?.command)
              ? L(`Já vem dentro do Tucano, sem instalar nada: o servidor de código aberto da ${entry.by ?? '?'}, versão ${MS365_VERSION}, que roda neste computador com o seu usuário.`, `Comes inside Tucano, nothing to install: ${entry.by ?? '?'}'s open-source server, version ${MS365_VERSION}, which runs on this computer as your user.`)
              : L(`Roda o servidor oficial neste computador, com o seu usuário: ${runs}.`, `Runs the official server on this computer, as your user: ${runs}.`)}
          </p>
        )}
        {(entry.fields ?? []).map((f) => (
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
            {entry.fields?.some((f) => f.secret) && (
              <>
                <Icon name="shield" size={12} /> {L('Os segredos ficam cifrados no cofre do sistema.', 'Secrets are encrypted in the system vault.')}
              </>
            )}
          </span>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {L('Cancelar', 'Cancel')}
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {personal
              ? busy ? L('Adicionando…', 'Adding…') : entry.warning ? L('Entendi, adicionar', 'I understand, add') : L('Adicionar', 'Add')
              : busy ? L('Conectando…', 'Connecting…') : entry.warning ? L('Entendi, conectar', 'I understand, connect') : L('Conectar', 'Connect')}
          </button>
        </div>
      </form>
    </Modal>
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
  const link = (href: string, text: string): ReactNode => (
    <button type="button" className="link" onClick={() => openExternal(href)}>
      {text}
    </button>
  )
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
  return (
    <Modal title={guide.title} onClose={onClose} className="google-setup">
      <p className="muted small modal__lead">{guide.lead}</p>
      <ol className="google-setup__steps">
        {guide.steps.map((st, i) => (
          <li key={i}>
            {st.link && st.linkText && (google || current ? link(st.link, st.linkText) : st.linkText)}
            {st.text}
          </li>
        ))}
      </ol>
      <label className="field">
        <span className="field__label">{guide.idLabel}</span>
        <input autoFocus spellCheck={false} disabled={busy} value={clientId} placeholder={guide.idPlaceholder} onChange={(e) => setClientId(e.target.value)} />
      </label>
      <label className="field">
        <span className="field__label">{guide.secretLabel}</span>
        <input type="password" spellCheck={false} disabled={busy} value={secret} placeholder={current?.clientId ? L('A mesma, ou uma nova', 'The same, or a new one') : guide.secretPlaceholder} onChange={(e) => setSecret(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && (e.preventDefault(), save())} />
      </label>
      {guide.notes.map((n, i) => (
        <p key={i} className="muted small">
          {n}
        </p>
      ))}
      {error && <p className="catalog__error small">{error}</p>}
      <div className="modal__foot">
        <button className="btn btn--ghost" onClick={onClose}>
          {L('Cancelar', 'Cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !clientId.trim() || !secret.trim()} onClick={save}>
          {busy ? L('Salvando…', 'Saving…') : adding ? L('Salvar e adicionar', 'Save and add') : connecting ? L('Salvar e conectar', 'Save and connect') : L('Salvar', 'Save')}
        </button>
      </div>
    </Modal>
  )
}
