// What agents make on their computers, in the chat: artifact cards and
// service cards inside messages, and the side panel that opens them.
import { L, locale } from '../../../shared/lang'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { agentById, amAdmin, amOwner, canSaveArtifact, getState, isLeve, navigate, openLightbox, artifactUrl, saveArtifact, saveLabel, browserAction, browserInput, browserOf, browserProfile, browserWhose, conversationOnScreen, reachable, windowless, computerOf, openExternal, openPanel, closePanel, widenPanel, revealArtifact, stopService, toast, useFrame, useStore, workingAgents, type Artifact } from '../store'
import { galleryLayout } from '../gallery'
import { openImageMenu } from '../image-menu'
import { call } from '../rpc'
import { Icon, ownColor, type IconName } from './ui'
import { PanelResize } from './SidebarResize'
import { bytes, FileViewer, parseCsv } from './FileViewer'
import { SaveToDocs } from './docs/SaveToDocs'
import { VideoAttachmentCard } from './VideoPreview'
import { pathText, useDocs, useSavedArtifacts } from './docs/useDocs'

const KIND_LABEL = (): Record<Artifact['kind'], string> => ({
  image: L('Imagem', 'Image'),
  video: L('Vídeo', 'Video'),
  markdown: L('Documento', 'Document'),
  html: L('Página', 'Page'),
  pdf: 'PDF',
  csv: L('Planilha', 'Spreadsheet'),
  text: L('Texto', 'Text'),
  file: L('Arquivo', 'File')
})

export { bytes, parseCsv }

// The window's size, with the conversation's other images a key away.
function showImages(a: Artifact): void {
  const images = getState().artifacts.filter((x) => x.kind === 'image' && x.conversationId === a.conversationId)
  openLightbox(images.map((x) => ({ url: artifactUrl(x), title: x.title, artifact: { id: x.id, name: x.name } })), Math.max(0, images.findIndex((x) => x.id === a.id)))
}

// `plain` (Leve): what kind of file it is and where it was kept, without the file name and size.
export function ArtifactCard({ id, plain = false }: { id: string; plain?: boolean }): ReactNode {
  const a = useStore((s) => s.artifacts.find((x) => x.id === id))
  const open = useStore((s) => s.panel?.kind === 'artifact' && s.panel.id === id)
  const canSave = useStore(canSaveArtifact)
  const kept = useSavedArtifacts()[id]
  const { tree } = useDocs()
  const textRef = useRef<HTMLSpanElement>(null)
  const [stacked, setStacked] = useState(false)
  useLayoutEffect(() => {
    const el = textRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const check = (): void => {
      // More than 3 rows worth of text: drop the actions below, aligned under the subline.
      const view = el.ownerDocument.defaultView
      const line = parseFloat(view?.getComputedStyle?.(el)?.lineHeight ?? '')
      const row = Number.isFinite(line) && line > 0 ? line : 20
      setStacked(el.offsetHeight > row * 3)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [a?.title, a?.name, a?.kind, a?.size])
  if (!a) return null
  const save = canSave && (
    <button className="artifact-card__open" title={a.name} onClick={() => saveArtifact(a)}>
      {saveLabel()}
    </button>
  )
  if (a.kind === 'image')
    return (
      <div className="artifact-image">
        <button
          className="artifact-image__show"
          onClick={() => showImages(a)}
          title={a.title}
          onContextMenu={(e) => {
            e.preventDefault()
            openImageMenu({ url: artifactUrl(a), title: a.title, surface: 'reply', conversationId: a.conversationId }, { x: e.clientX, y: e.clientY })
          }}
        >
          <img src={artifactUrl(a)} alt={a.title} />
        </button>
        <span className="artifact-image__caption">
          <span className="grow">{a.title}</span>
          {save}
        </span>
      </div>
    )
  // On a server, a file no browser shows (a .docx, a .zip) is only good downloaded: the panel would be empty.
  const onlySave = windowless() && a.kind === 'file'
  const show = (): void => (onlySave ? saveArtifact(a) : openPanel({ kind: 'artifact', id }))
  const actions = (
    <>
      {!onlySave && (
        <button className="artifact-card__open" onClick={show}>
          {L('Abrir', 'Open')}
        </button>
      )}
      {save}
    </>
  )
  if (a.kind === 'video')
    return <VideoAttachmentCard src={artifactUrl(a)} title={a.title} name={a.name} sizeLabel={bytes(a.size)} actions={actions} />
  return (
    <div className={`artifact-card ${plain ? 'artifact-card--plain' : ''} ${open ? 'is-open' : ''}${stacked ? ' is-stacked' : ''}`}>
      <button className="artifact-card__main" onClick={show}>
        <span className="artifact-card__icon">
          <Icon name={a.kind === 'html' ? 'globe' : plain ? 'doc' : 'edit'} size={16} />
        </span>
        <span className="artifact-card__text" ref={textRef}>
          <strong>{a.title}</strong>
          <span className="muted small">
            {plain ? KIND_LABEL()[a.kind] : `${KIND_LABEL()[a.kind]} · ${a.name} · ${bytes(a.size)}`}
          </span>
          {kept && (
            // On its own line: at the end of the line above it was the first thing a narrow chat cut off.
            <span className="small artifact-card__kept">
              <Icon name="check" size={12} /> {L('Guardado em', 'Kept in')} {(tree && pathText(tree, kept.folderId)) || 'Documentos'}
            </span>
          )}
        </span>
      </button>
      <div className="artifact-card__actions">{actions}</div>
    </div>
  )
}

// What one reply made, in the chat: its pictures as an album — one large and the rest beside it,
// the golden section — and whatever isn't a picture still a card under them. One picture is not an
// album: it stays exactly the picture it always was.
export function ArtifactGallery({ ids }: { ids: string[] }): ReactNode {
  const all = useStore((s) => s.artifacts)
  const picked = ids.map((id) => all.find((x) => x.id === id)).filter((a): a is Artifact => !!a)
  const images = picked.filter((a) => a.kind === 'image')
  const cells = galleryLayout(images.length)
  return (
    <>
      {cells.length === 0 ? (
        images.map((a) => <ArtifactCard key={a.id} id={a.id} />)
      ) : (
        <div className="artifacts-gallery" role="group" aria-label={L('As imagens desta resposta', 'The images in this reply')}>
          {cells.map((c) => {
            const a = images[c.index]!
            return (
              <button
                key={a.id}
                className={`artifact-image gallery__cell${c.hero ? ' gallery__cell--hero' : ''}`}
                style={{ gridRow: `span ${c.rowSpan}` }}
                onClick={() => showImages(a)}
                title={c.more ? L(`${a.title} — e mais ${c.more}`, `${a.title} — and ${c.more} more`) : a.title}
                aria-label={c.more ? L(`${a.title} — e mais ${c.more}`, `${a.title} — and ${c.more} more`) : a.title}
                onContextMenu={(e) => {
                  e.preventDefault()
                  openImageMenu({ url: artifactUrl(a), title: a.title, surface: 'reply', conversationId: a.conversationId }, { x: e.clientX, y: e.clientY })
                }}
              >
                <img src={artifactUrl(a)} alt={a.title} />
                {c.more ? (
                  <span className="gallery__more" aria-hidden="true">
                    +{c.more}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      )}
      {picked
        .filter((a) => a.kind !== 'image')
        .map((a) => (
          <ArtifactCard key={a.id} id={a.id} />
        ))}
    </>
  )
}

export function ServiceCard({ agentId, name }: { agentId: string; name: string }): ReactNode {
  const svc = useStore((s) => computerOf(s, agentId)?.services.find((x) => x.name === name))
  const open = useStore((s) => s.panel?.kind === 'service' && s.panel.agentId === agentId && s.panel.name === name)
  const admin = useStore(amAdmin) // stopping a service is the admins'
  if (!svc) return null
  return (
    <div className={`artifact-card artifact-card--service ${open ? 'is-open' : ''}`}>
      <span className="artifact-card__icon">
        <Icon name="globe" size={16} />
      </span>
      <span className="artifact-card__text">
        <strong>{svc.name}</strong>
        <span className="muted small">
          {svc.running ? L('no ar', 'live') : L('parado', 'stopped')} · {L('porta', 'port')} {svc.port} · <code>{svc.command}</code>
        </span>
      </span>
      {svc.running && svc.url && (
        <>
          <button className="btn btn--sm btn--primary" onClick={() => openPanel({ kind: 'service', agentId, name })}>
            {L('Abrir', 'Open')}
          </button>
          {admin && (
            <button className="btn btn--sm btn--ghost" onClick={() => stopService(agentId, name)}>
              {L('Parar', 'Stop')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

// ---------- the agent's browser, live ----------

const LOG_ICON: Record<string, IconName> = {
  Abriu: 'globe',
  Clicou: 'pointer',
  'Clicou (aprovado)': 'pointer',
  Escreveu: 'edit',
  Apertou: 'keyboard',
  Rolou: 'down',
  Voltou: 'back',
  'Leu a página': 'book',
  'Olhou a tela': 'eye',
  Esperou: 'clock',
  // the same, in English
  Opened: 'globe',
  Clicked: 'pointer',
  'Clicked (approved)': 'pointer',
  Typed: 'edit',
  Pressed: 'keyboard',
  Scrolled: 'down',
  'Went back': 'back',
  'Read the page': 'book',
  'Looked at the screen': 'eye',
  Waited: 'clock'
}
const logIcon = (label: string): IconName => LOG_ICON[label] ?? (/assumiu|devolveu|took over|handed/i.test(label) ? 'hand' : 'spark')
const clock = (at: number): string => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })

// The agent's browser as a conversation has it: with several people an agent has a profile per person and one
// for the team, and this is the one that conversation uses (the store's browserOf). `conversationId`: the
// conversation a card belongs to; left out, the one on screen (the side panel).
type Where = { agentId: string; conversationId?: string | undefined }
const useBrowser = ({ agentId, conversationId }: Where): ReturnType<typeof browserOf> => useStore((s) => browserOf(s, agentId, conversationId ?? conversationOnScreen(s)))
// Whose profile that is, for what I do on it: mine, or the team's.
const useWhose = ({ agentId, conversationId }: Where): 'mine' | 'team' => useStore((s) => browserWhose(s, browserOf(s, agentId, conversationId ?? conversationOnScreen(s))))
// …and for what the screen says of it. Alone there is one profile, and nothing to say.
const useProfile = ({ agentId, conversationId }: Where): ReturnType<typeof browserProfile> => useStore((s) => browserProfile(s, agentId, conversationId ?? conversationOnScreen(s)))
// Taking over: my own profile is mine alone; the team's is the admins' (the core refuses anyone else).
const useMayTake = (where: Where): boolean => {
  const profile = useProfile(where)
  const admin = useStore(amAdmin)
  return profile !== 'team' || admin
}

// Live while the agent is answering with it, or while someone drives it.
function useLive(where: Where): boolean {
  const working = useStore((s) => workingAgents(s).has(where.agentId))
  const view = useBrowser(where)
  return working || !!view?.doing || !!view?.shown
}

function LiveBadge(where: Where): ReactNode {
  return useLive(where) ? (
    <span className="live-badge">
      <i />
      {L('ao vivo', 'live')}
    </span>
  ) : null
}

// Whose profile of the agent's browser this is, beside its title: mine, in the tone of what is each person's own,
// or the team's. Alone, nothing. Leve says it in its own words: "Seu", or "Da empresa".
function ProfileTag(where: Where): ReactNode {
  const profile = useProfile(where)
  const leve = useStore(isLeve)
  if (!profile) return null
  return profile === 'mine' ? (
    <span
      className="tag tag--agent browser-profile"
      title={leve ? L('É só desta conversa. Onde você entra aqui não abre pra mais ninguém do time.', 'It is only this conversation’s. Where you sign in here opens for no one else on the team.') : L('Só você vê e usa este perfil, nas suas conversas diretas', 'Only you see and use this profile, in your direct conversations')}
    >
      {leve ? L('Seu', 'Yours') : L('seu perfil', 'your profile')}
    </span>
  ) : (
    <span
      className="tag browser-profile"
      title={leve ? L('É o dos grupos. Entra só com logins da empresa, e quem está no grupo pode ver.', 'It is the one groups use. It signs in only with the company’s logins, and whoever is in the group can watch.') : L('O perfil dos canais: entra só com logins do time', 'The profile channels use: it signs in only with the team’s logins')}
    >
      {leve ? L('Da empresa', 'The company’s') : L('perfil do time', 'the team’s profile')}
    </span>
  )
}

// Who is in control of the team's profile while it is taken over, for whoever may not take it: an admin
// (in Leve, whoever looks after the Tucano).
const adminInControl = (leve: boolean): string => (leve ? L('Quem cuida do Tucano está no controle', 'Whoever looks after Tucano is in control') : L('Um admin está no controle', 'An admin is in control'))

// Where the button would be, for whoever may not take the team's profile over.
function AdminsTakeOver(where: Where): ReactNode {
  const view = useBrowser(where)
  const may = useMayTake(where)
  const leve = useStore(isLeve)
  if (may || !view?.url) return null
  return <p className="browser-admins muted small">{leve ? L('Só quem cuida do Tucano assume o navegador da empresa.', 'Only who looks after Tucano takes over the company’s browser.') : L('Só um admin assume o navegador do time.', 'Only an admin takes over the team’s browser.')}</p>
}

// The address as a browser shows it: the site in bold, the rest muted.
function UrlBar({ url }: { url: string }): ReactNode {
  let host = url
  let rest = ''
  let secure = false
  try {
    const u = new URL(url)
    host = u.host.replace(/^www\./, '')
    if (/^https?:$/.test(u.protocol)) rest = `${u.pathname === '/' ? '' : u.pathname}${u.search}` // about:blank has no address to show
    secure = u.protocol === 'https:'
  } catch {}
  return (
    <span className="url-bar" title={url}>
      <Icon name={secure ? 'lock' : 'globe'} size={11} />
      <span className="url-bar__text">
        <strong>{host || L('Nenhuma página', 'No page')}</strong>
        {rest && <span>{rest}</span>}
      </span>
    </span>
  )
}

// The screen: what Chrome streams, with the agent's cursor where it last clicked or typed.
function BrowserScreen({ agentId, conversationId, onOpen }: Where & { onOpen?: () => void }): ReactNode {
  const where = { agentId, conversationId }
  const view = useBrowser(where)
  const frame = useFrame(view?.lane ?? agentId) // apart from the view: it changes many times a second
  const agent = useStore((s) => agentById(s, agentId))
  const live = useLive(where)
  const whose = useWhose(where)
  // While someone is in control: it is me, unless this is the team's profile and I am no admin (then an admin is).
  const me = useMayTake(where)
  const leve = useStore(isLeve)
  if (!view || !frame)
    return (
      <div className="screen screen--empty">
        <Icon name="globe" size={22} />
        <span>{view?.doing ? `${view.doing.label}…` : L('Nenhuma página aberta ainda', 'No page open yet')}</span>
      </div>
    )
  const c = view.cursor
  // Taken over on a server: the picture is the browser. Clicks land where I click,
  // keys and pastes go to the page, the wheel scrolls it.
  if (view.shown && me && windowless() && !onOpen) return <DrivenScreen agentId={agentId} whose={whose} frame={frame} title={view.title} />
  return (
    <div className={`screen ${onOpen ? 'screen--button' : ''}`} onClick={onOpen} role={onOpen ? 'button' : undefined}>
      <img className="screen__frame" src={frame} alt={view.title} draggable={false} />
      {c && !view.shown && agent && (
        <span className={`screen__cursor c-${agent.color} ${live ? '' : 'is-idle'}`} style={{ ...ownColor(agent), transform: `translate(${c.x * 100}%, ${c.y * 100}%)` }}>
          <i key={c.at} className="screen__ripple" />
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
            <path d="m4 2 16 8-7 2-3 7L4 2Z" />
          </svg>
          <span className="screen__name">{agent.name}</span>
        </span>
      )}
      {view.doing && !view.shown && (
        <span className="screen__status">
          <span className="spinner" />
          <span>
            {view.doing.label} {view.doing.detail && <strong>{view.doing.detail}</strong>}
          </span>
        </span>
      )}
      {view.shown && (
        <span className="screen__status screen__status--you">
          <Icon name="hand" size={13} />
          {me ? L('Você está no controle. Feche a janela do Chrome ou clique em Devolver.', 'You’re in control. Close the Chrome window or click Hand back.') : `${adminInControl(leve)}.`}
        </span>
      )}
    </div>
  )
}

const PAGE_KEYS = new Set(['Enter', 'Escape', 'Tab', 'Backspace', 'Delete', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End'])

function DrivenScreen({ agentId, whose, frame, title }: { agentId: string; whose: 'mine' | 'team'; frame: string; title: string }): ReactNode {
  return (
    <div
      className="screen screen--driven"
      tabIndex={0}
      onClick={(e) => {
        const r = (e.currentTarget.querySelector('img') ?? e.currentTarget).getBoundingClientRect()
        e.currentTarget.focus()
        browserInput(agentId, { kind: 'click', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }, whose)
      }}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey) return // paste and the app's own shortcuts
        if (e.key.length === 1) browserInput(agentId, { kind: 'text', text: e.key }, whose)
        else if (PAGE_KEYS.has(e.key)) browserInput(agentId, { kind: 'key', key: e.key === ' ' ? 'space' : e.key }, whose)
        else return
        e.preventDefault()
      }}
      onPaste={(e) => {
        const text = e.clipboardData.getData('text')
        if (text) browserInput(agentId, { kind: 'text', text }, whose)
        e.preventDefault()
      }}
      onWheel={(e) => browserInput(agentId, { kind: 'scroll', dy: e.deltaY }, whose)}
    >
      <img className="screen__frame" src={frame} alt={title} draggable={false} />
      <span className="screen__status screen__status--you">
        <Icon name="hand" size={13} />
        {L('Você está no controle: clique e digite na tela. Clique em Devolver ao terminar.', 'You’re in control: click and type on the screen. Click Hand back when you’re done.')}
      </span>
    </div>
  )
}

function BrowserLog({ agentId, conversationId, max }: Where & { max?: number }): ReactNode {
  const view = useBrowser({ agentId, conversationId })
  if (!view) return null
  const log = [...view.log].reverse().slice(0, max)
  return (
    <ol className="browser-log">
      {view.doing && (
        <li className="is-now">
          <span className="browser-log__icon">
            <span className="spinner" />
          </span>
          <span className="browser-log__text">
            {view.doing.label}
            {view.doing.detail && <span className="muted"> {view.doing.detail}</span>}
          </span>
          <time>{L('agora', 'now')}</time>
        </li>
      )}
      {log.map((l, i) => (
        <li key={`${l.at}-${i}`}>
          <span className="browser-log__icon">
            <Icon name={logIcon(l.label)} size={12} />
          </span>
          <span className="browser-log__text">
            {l.label}
            {l.detail && <span className="muted"> {l.detail}</span>}
          </span>
          <time>{clock(l.at)}</time>
        </li>
      ))}
      {!view.doing && log.length === 0 && <li className="muted">{L('Nada ainda.', 'Nothing yet.')}</li>}
    </ol>
  )
}

function TakeOver(where: Where): ReactNode {
  const { agentId } = where
  const view = useBrowser(where)
  const whose = useWhose(where)
  const may = useMayTake(where)
  const leve = useStore(isLeve)
  if (!view?.url || !may) return null
  return (
    <button
      className={`btn btn--sm ${view.shown ? 'btn--primary' : 'btn--ghost'}`}
      title={view.shown ? (leve ? L('Devolve o navegador ao colega', 'Hands the browser back to the colleague') : L('Devolve o navegador ao agente', 'Hands the browser back to the agent')) : windowless() ? L('Você usa o navegador aqui mesmo, na tela (login, código, captcha)', 'You use the browser right here, on the screen (login, code, captcha)') : L('Abre o navegador numa janela pra você usar (login, código, captcha)', 'Opens the browser in a window for you to use (login, code, captcha)')}
      onClick={(e) => {
        e.stopPropagation()
        browserAction(agentId, view.shown ? 'hide' : 'show', whose)
      }}
    >
      <Icon name="hand" size={13} />
      {view.shown ? L('Devolver', 'Hand back') : L('Assumir', 'Take over')}
    </button>
  )
}

// In the chat, on the agent's latest message that used it: the browser live,
// with what it did. Older messages get a small card.
// `conversationId`: the conversation the card is in, whose profile it shows (left out: the one on screen).
export function BrowserCard({ agentId, big, conversationId }: { agentId: string; big?: boolean; conversationId?: string }): ReactNode {
  const where = { agentId, conversationId }
  const view = useBrowser(where)
  const frame = useFrame(view?.lane ?? agentId)
  const leve = useStore(isLeve) // Leve says the same in its own words: a colleague, the company's, whoever looks after the Tucano
  const name = useStore((s) => agentById(s, agentId)?.name ?? (leve ? L('colega', 'colleague') : L('agente', 'agent')))
  const open = useStore((s) => s.panel?.kind === 'browser' && s.panel.agentId === agentId)
  const me = useMayTake(where) // who is in control while it is taken over: me, or (the team's, and I am no admin) an admin
  const show = (): void => openPanel({ kind: 'browser', agentId })
  const inControl = me ? L('Você está no controle', 'You’re in control') : adminInControl(leve)
  const status = view?.shown ? inControl.toLowerCase() : view?.doing ? `${view.doing.label.toLowerCase()}${view.doing.detail ? ` ${view.doing.detail}` : ''}` : view?.log.at(-1)?.label.toLowerCase() ?? L('em espera', 'idle')

  if (big)
    return (
      <div className="browser-live">
        <header className="browser-live__head">
          <Icon name="globe" size={14} />
          <span className="browser-live__title">
            <strong>{L(`Navegador de ${name}`, `${name}'s browser`)}</strong>
            <span className="muted"> · {status}</span>
          </span>
          <ProfileTag {...where} />
          <LiveBadge {...where} />
          <span className="grow" />
          <TakeOver {...where} />
          <button className="icon-btn" title={L('Abrir ao lado', 'Open on the side')} onClick={show}>
            <Icon name="expand" size={14} />
          </button>
        </header>
        <div className="browser-live__body">
          <div className="browser-live__screen">
            <UrlBar url={view?.url ?? ''} />
            <BrowserScreen {...where} onOpen={show} />
          </div>
          <BrowserLog {...where} max={7} />
        </div>
        <AdminsTakeOver {...where} />
      </div>
    )

  return (
    <button className={`artifact-card browser-card ${open ? 'is-open' : ''}`} onClick={show}>
      {frame ? (
        <img className="browser-card__thumb" src={frame} alt="" />
      ) : (
        <span className="artifact-card__icon">
          <Icon name="globe" size={16} />
        </span>
      )}
      <span className="artifact-card__text">
        <strong>{L(`Navegador de ${name}`, `${name}'s browser`)}</strong>
        <span className="muted small">{view?.shown ? inControl : view?.title || view?.url || L('Nenhuma página aberta', 'No page open')}</span>
      </span>
      <ProfileTag {...where} />
      <span className="artifact-card__open">{L('Ver', 'See')}</span>
    </button>
  )
}

function BrowserPanel({ agentId }: { agentId: string }): ReactNode {
  const where = { agentId }
  const view = useBrowser(where)
  const profile = useProfile(where)
  const name = useStore((s) => agentById(s, agentId)?.name ?? L('o agente', 'the agent'))
  return (
    <div className="browser-view">
      <div className="browser-window">
        <div className="browser-window__bar">
          <span className="browser-window__dots">
            <i />
            <i />
            <i />
          </span>
          <UrlBar url={view?.url ?? ''} />
        </div>
        <BrowserScreen agentId={agentId} />
      </div>
      <section className="browser-activity">
        <h4>{L('O que fez', 'What it did')}</h4>
        <BrowserLog agentId={agentId} />
      </section>
      {profile && (
        // With several people: whose profile this is, where the other one is used, and where to sign out.
        <footer className="browser-view__foot muted small">
          <AdminsTakeOver {...where} />
          {profile === 'mine' ? (
            <p>
              {L(
                `Cada pessoa tem o seu perfil neste navegador, usado só nas conversas dela. Num canal ${name} abre o perfil do time, que entra só com logins do time. As sessões abertas ficam em `,
                `Each person has their own profile in this browser, used only in their own conversations. In a channel ${name} opens the team’s profile, which signs in only with the team’s logins. The open sessions are in `
              )}
              <button type="button" className="link" onClick={() => navigate({ kind: 'vault', tab: 'sessions' })}>
                {L('Cofre › Sessões', 'Vault › Sessions')}
              </button>
              .
            </p>
          ) : (
            <p>
              {L(
                `Este é o perfil do time, o dos canais: entra só com logins do time, e quem está na conversa pode ver. O que cada pessoa entra na conversa direta com ${name} fica no perfil dela.`,
                `This is the team’s profile, the one channels use: it signs in only with the team’s logins, and whoever is in the conversation can watch. What each person signs in to in their direct conversation with ${name} stays in their own profile.`
              )}
            </p>
          )}
        </footer>
      )}
    </div>
  )
}

// The panel over the whole page, for reading or working in it at full size, and back beside the conversation.
export function WidenButton(): ReactNode {
  const wide = useStore((s) => s.panelWide)
  const label = wide ? L('Voltar pro lado da conversa', 'Back beside the conversation') : L('Expandir', 'Expand')
  return (
    <button className={`icon-btn ${wide ? 'is-active' : ''}`} title={label} aria-label={label} aria-pressed={wide} onClick={() => widenPanel(!wide)}>
      <Icon name={wide ? 'shrink' : 'expand'} size={14} />
    </button>
  )
}

// A text file's whole contents on the clipboard. The glyph turns into a check with "Copiado" for a
// moment, like every other copy in the app, so the click is never silent; a file it can't read says so.
export function CopyArtifact({ id }: { id: string }): ReactNode {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])
  const copy = (): void => {
    void call('artifactText', { id })
      .then((t) => {
        if (t == null) throw new Error('unreadable')
        return navigator.clipboard.writeText(t)
      })
      .then(() => {
        setCopied(true)
        if (timer.current) window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setCopied(false), 1600)
      })
      .catch(() => toast(L('Não deu pra copiar o arquivo.', 'Could not copy the file.')))
  }
  const label = copied ? L('Copiado', 'Copied') : L('Copiar', 'Copy')
  return (
    <button type="button" className={copied ? 'btn btn--sm btn--ghost is-copied' : 'icon-btn'} title={label} aria-label={label} onClick={copy}>
      <Icon name={copied ? 'check' : 'copy'} size={14} />
      {copied && ` ${label}`}
    </button>
  )
}

export function SidePanel(): ReactNode {
  const panel = useStore((s) => s.panel)
  const artifact = useStore((s) => (s.panel?.kind === 'artifact' ? s.artifacts.find((a) => a.id === (s.panel as { id: string }).id) : undefined))
  const service = useStore((s) =>
    s.panel?.kind === 'service' ? computerOf(s, s.panel.agentId)?.services.find((x) => x.name === (s.panel as { name: string }).name) : undefined
  )
  const browser = useStore((s) => (s.panel?.kind === 'browser' ? browserOf(s, s.panel.agentId, conversationOnScreen(s)) : undefined))
  const browserName = useStore((s) => (s.panel?.kind === 'browser' ? agentById(s, s.panel.agentId)?.name : undefined))
  const canSave = useStore(canSaveArtifact)
  const [reload, setReload] = useState(0)
  const [rawMd, setRawMd] = useState(false)
  const wide = useStore((s) => s.panelWide)
  const under = useStore((s) => !!s.panelUnder)
  useEffect(() => setRawMd(false), [artifact?.id])
  if (!panel || panel.kind === 'thread') return null // a thread is drawn by its conversation

  const title = artifact?.title ?? service?.name ?? (panel.kind === 'browser' ? L(`Navegador de ${browserName ?? 'agente'}`, `${browserName ?? 'Agent'}'s browser`) : '')
  return (
    <aside className={`side-panel side-panel--${panel.kind} ${wide ? 'is-wide' : ''}`}>
      {!wide && <PanelResize />}
      <header className="side-panel__head">
        <Icon name={panel.kind === 'service' || panel.kind === 'browser' ? 'globe' : 'edit'} size={14} />
        <strong className="side-panel__title">{title}</strong>
        {service?.url && <code className="side-panel__url">{reachable(service.url)}</code>}
        {panel.kind === 'browser' && <ProfileTag agentId={panel.agentId} />}
        {panel.kind === 'browser' && <LiveBadge agentId={panel.agentId} />}
        <span className="grow" />
        {artifact && <SaveToDocs artifact={artifact} />}
        {panel.kind === 'browser' && <TakeOver agentId={panel.agentId} />}
        {artifact && canSave && (
          <button className="btn btn--sm btn--ghost" title={artifact.name} onClick={() => saveArtifact(artifact)}>
            <Icon name="down" size={14} /> {saveLabel()}
          </button>
        )}
        {artifact && (artifact.kind === 'markdown' || artifact.kind === 'text' || artifact.kind === 'csv') && <CopyArtifact id={artifact.id} />}
        {service?.url && (
          <>
            <button className="icon-btn" title={L('Recarregar', 'Reload')} onClick={() => setReload((n) => n + 1)}>
              <Icon name="clock" size={14} />
            </button>
            <button className="btn btn--sm btn--ghost" onClick={() => openExternal(reachable(service.url!))}>
              {L('Abrir no navegador', 'Open in the browser')}
            </button>
          </>
        )}
        {artifact?.kind === 'markdown' && (
          <button
            className={`icon-btn ${rawMd ? 'is-active' : ''}`}
            title={rawMd ? L('Ver visualização', 'View preview') : L('Ver markdown', 'View markdown source')}
            aria-label={rawMd ? L('Ver visualização', 'View preview') : L('Ver markdown', 'View markdown source')}
            aria-pressed={rawMd}
            onClick={() => setRawMd((v) => !v)}
          >
            <Icon name="code" size={14} />
          </button>
        )}
        <WidenButton />
        <button className="icon-btn" title={under ? L('Voltar para a thread', 'Back to the thread') : L('Fechar', 'Close')} onClick={closePanel}>
          <Icon name="x" size={14} />
        </button>
      </header>
      <div className="side-panel__body">
        {artifact && <ArtifactView artifact={artifact} rawMd={rawMd} />}
        {panel.kind === 'service' &&
          (service?.running && service.url ? (
            // Same origin is the service's own (127.0.0.1:port), not the app's.
            <iframe key={reload} src={reachable(service.url)} sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals" title={service.name} />
          ) : (
            <p className="empty">{L('Esse serviço parou. Peça pro agente subir de novo na conversa.', 'This service stopped. Ask the agent in the conversation to start it again.')}</p>
          ))}
        {panel.kind === 'artifact' && !artifact && <p className="empty">{L('Esse arquivo não existe mais. Peça pro agente gerar de novo.', 'This file no longer exists. Ask the agent to make it again.')}</p>}
        {panel.kind === 'browser' && <BrowserPanel agentId={panel.agentId} />}
      </div>
    </aside>
  )
}

function ArtifactView({ artifact, rawMd }: { artifact: Artifact; rawMd: boolean }): ReactNode {
  return (
    <FileViewer
      url={artifactUrl(artifact)}
      kind={artifact.kind}
      name={artifact.name}
      title={artifact.title}
      size={artifact.size}
      raw={rawMd}
      loadText={() => call('artifactText', { id: artifact.id })}
      fallback={
        // On a server the file isn't on this computer: it comes down instead of showing in a folder.
        windowless() ? (
          <button className="btn btn--sm btn--primary side-panel__reveal" onClick={() => saveArtifact(artifact)}>
            <Icon name="down" size={14} /> {L('Baixar', 'Download')}
          </button>
        ) : (
          <RevealArtifact artifactId={artifact.id} />
        )
      }
    />
  )
}

// Only the owner at the computer's own window: a member or a web page would open a Finder on a screen it can't see.
function RevealArtifact({ artifactId }: { artifactId: string }): ReactNode {
  const platform = useStore((s) => s.platform)
  const local = useStore((s) => amOwner(s) && !windowless())
  if (!local) return null
  const label =
    platform === 'mac'
      ? L('Mostrar no Finder', 'Show in Finder')
      : platform === 'windows'
        ? L('Mostrar no Explorador', 'Show in Explorer')
        : L('Mostrar na pasta', 'Show in folder')
  return (
    <button className="btn btn--sm side-panel__reveal" onClick={() => revealArtifact(artifactId)}>
      <Icon name="folder" size={14} /> {label}
    </button>
  )
}
