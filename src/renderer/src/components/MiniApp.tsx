// Mini-apps (src/core/mini-apps.ts) in the window. The page runs in a sandbox with no origin and no
// network (src/shared/mini-app-kit.ts); what it asks for comes here as a message, only from its own
// frame, and goes to the core. Anything that writes is shown first in Tucano's own dialog, outside the
// page, with what it will send: the page's buttons are the agent's code, so they never count as the yes.
// It shows under the reply that made it, on its own screen, and in the sidebar once pinned.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { readMiniAppMessage } from '../../../shared/mini-app-kit'
import { miniAppUrl, type MiniApp, type MiniAppTool } from '../../../shared/types'
import { channelTitle, getState, isLeve, miniAppCall, miniAppData, navigate, onMiniAppData, openExternal, pinMiniApp, useStore } from '../store'
import { useDark } from './Intro'
import { Modal } from './Modal'
import { Icon } from './ui'

const CARD_MAX = 520 // the tallest a card in the chat grows; the rest scrolls inside the page
const ARG_MAX = 400 // characters of one argument shown in the confirmation

export type Ask = { key: number; app: Pick<MiniApp, 'title'>; tool: MiniAppTool; args: Record<string, unknown>; resolve: (yes: boolean) => void }

let asked = 0

// A request to the agent that made the app, from the page (tucano.ask): written in the app's
// conversation, addressed to the agent in a channel, for the person to read and send. Nothing goes
// to the agent from here.
export function askFromApp(app: Pick<MiniApp, 'title' | 'agentId' | 'conversationId'>, text: string): void {
  const s = getState()
  const channel = s.conversations.find((c) => c.id === app.conversationId)?.kind === 'channel'
  const agent = s.agents.find((a) => a.id === app.agentId)
  const body = `${channel && agent ? `@${agent.handle} ` : ''}${text.trim()}\n\n${L('ui.miniApp.askFrom', { title: app.title })}`
  void import('./Conversation').then(({ composerDraft, setComposerDraft }) => {
    const was = composerDraft(app.conversationId).trim()
    setComposerDraft(app.conversationId, was ? `${was}\n\n${body}` : body)
    navigate({ kind: 'conversation', id: app.conversationId })
  })
}

// The page, and the door it talks through.
export function MiniAppFrame({ app, fill, reload = 0 }: { app: MiniApp; fill?: boolean; reload?: number }): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null)
  const dark = useDark()
  const [height, setHeight] = useState(240)
  const [asks, setAsks] = useState<Ask[]>([])
  const [link, setLink] = useState<{ url: string; answer: (yes: boolean) => void } | null>(null)
  const linking = useRef<((yes: boolean) => void) | null>(null)
  const current = useRef(app)
  current.current = app
  // Which page is in the frame: a new version, Atualizar or the theme loads another one. What the page
  // before asked is answered no and its answers never reach the new one (its ids start over).
  const pageKey = `${app.versionId}:${reload}:${dark ? 'd' : 'l'}`
  const page = useRef(0)
  useEffect(
    () => () => {
      page.current++
      setAsks((list) => (list.forEach((a) => a.resolve(false)), []))
      linking.current?.(false)
    },
    [pageKey]
  )

  useEffect(() => {
    const replyTo = (at: number) => (id: number, out: { ok: true; result: unknown } | { ok: false; error: string }): void => {
      if (page.current === at) frame.current?.contentWindow?.postMessage({ tucano: 1, id, ...out }, '*')
    }
    // A link the page wants opened: Tucano shows its address, one at a time, and opens it in the
    // browser only on Abrir. The page hears whether it was.
    const openLink = (reply: ReturnType<typeof replyTo>, id: number, url: string): void => {
      if (linking.current) return reply(id, { ok: true, result: false })
      const answer = (yes: boolean): void => {
        linking.current = null
        setLink(null)
        if (yes) openExternal(url)
        reply(id, { ok: true, result: yes })
      }
      linking.current = answer
      setLink({ url, answer })
    }
    const confirm = (tool: MiniAppTool, args: Record<string, unknown>): Promise<boolean> => new Promise((resolve) => setAsks((list) => [...list, { key: ++asked, app: current.current, tool, args, resolve }]))
    // The core checks everything first (the tool, the access, who may say yes) and asks for the yes only
    // for a call that would then go through: the dialog never shows what would be refused anyway.
    const answer = async (at: number, reply: ReturnType<typeof replyTo>, id: number, name: string, args: Record<string, unknown>): Promise<void> => {
      const a = current.current
      let r = await miniAppCall(a.id, name, args)
      const tool = a.tools.find((t) => t.name === name)
      // The page that asked may be gone by now (Atualizar, a new version, the theme): no yes for it.
      if (page.current !== at) return
      if (!r.ok && r.confirm && tool) {
        if (!(await confirm({ ...tool, write: true }, args))) return reply(id, { ok: false, error: L('ui.miniApp.youSaidNo') })
        r = await miniAppCall(a.id, name, args, true)
      }
      reply(id, r.ok ? { ok: true, result: r.result } : { ok: false, error: r.error })
    }
    const onMessage = (e: MessageEvent): void => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = readMiniAppMessage(e.data)
      if (!m) return
      const reply = replyTo(page.current)
      if (m.kind === 'size') setHeight(Math.max(60, Math.min(Math.ceil(m.height), 4000)))
      else if (m.kind === 'open') openLink(reply, m.id, m.url)
      else if (m.kind === 'ask') {
        askFromApp(current.current, m.text)
        reply(m.id, { ok: true, result: true })
      } else if (m.kind === 'data') void miniAppData(current.current.id, m.op).then((r) => reply(m.id, r.ok ? { ok: true, result: r.result } : { ok: false, error: r.error }))
      else void answer(page.current, reply, m.id, m.name, m.args)
    }
    window.addEventListener('message', onMessage)
    // What changes in the app's own data, by anyone (this page too), reaches the page: tucano.data.onChange.
    const off = onMiniAppData((appId, change) => {
      if (appId === current.current.id) frame.current?.contentWindow?.postMessage({ tucano: 1, kind: 'changed', change }, '*')
    })
    return () => {
      window.removeEventListener('message', onMessage)
      off()
    }
  }, [])

  // The yes or no goes to the asks the dialog showed, by key.
  const settle = (yes: boolean, keys: number[]): void =>
    setAsks((list) => {
      const these = list.filter((a) => keys.includes(a.key))
      these.forEach((a) => a.resolve(yes))
      return list.filter((a) => !keys.includes(a.key))
    })

  return (
    <div className={`mapp-frame${fill ? ' mapp-frame--fill' : ''}`}>
      <iframe
        key={pageKey}
        ref={frame}
        src={miniAppUrl(app, dark ? 'dark' : 'light')}
        sandbox="allow-scripts allow-forms"
        title={app.title}
        style={fill ? undefined : { height: Math.min(height, CARD_MAX) }}
      />
      {asks[0] && <Confirm asks={asks} onAnswer={settle} />}
      {link && !asks[0] && <OpenLink app={app} url={link.url} onAnswer={link.answer} />}
    </div>
  )
}

const shown = (v: unknown): string => {
  let text: string
  try {
    text = typeof v === 'string' ? v : (JSON.stringify(v) ?? String(v))
  } catch {
    text = String(v)
  }
  return text.length > ARG_MAX ? `${text.slice(0, ARG_MAX)}…` : text
}

// One call the page wants to make: the service, the tool, and every argument it sends.
function AskShown({ ask }: { ask: Ask }): ReactNode {
  const connector = useStore((s) => s.connectors.find((c) => c.id === ask.tool.connectorId)?.name ?? ask.tool.connectorId)
  const args = Object.entries(ask.args) // every one: what isn't shown here doesn't go out unseen
  return (
    <div className="mapp-confirm">
      <div className="mapp-confirm__what">
        <strong>{connector}</strong> · <code>{ask.tool.tool}</code>
      </div>
      {args.length ? (
        <dl className="mapp-confirm__args">
          {args.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{shown(v)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

// Tucano's own yes or no, with exactly what the page wants to send: every call waiting, each shown in
// full, so "Confirmar os N" says yes only to what the person saw.
// How long the yes waits after what the dialog shows changes: a call the page slips in at the last
// moment can't ride on a click meant for what was there before (as a browser's permission prompt).
export const CONFIRM_SETTLE = { ms: 700 }

export function Confirm({ asks, onAnswer }: { asks: Ask[]; onAnswer: (yes: boolean, keys: number[]) => void }): ReactNode {
  const all = asks.map((a) => a.key)
  const shownNow = all.join(' ')
  const [ready, setReady] = useState(CONFIRM_SETTLE.ms <= 0)
  useEffect(() => {
    if (CONFIRM_SETTLE.ms <= 0) return
    setReady(false)
    const t = setTimeout(() => setReady(true), CONFIRM_SETTLE.ms)
    return () => clearTimeout(t)
  }, [shownNow])
  const [first, ...rest] = asks
  if (!first) return null
  return (
    <Modal usage="mini_app" title={L('ui.miniApp.appWantsTo', { title: first.app.title })} onClose={() => onAnswer(false, all)}>
      <p className="small modal__lead">{L('ui.miniApp.confirmLead')}</p>
      <AskShown ask={first} />
      {rest.length > 0 && (
        <div className="mapp-confirm__more">
          <p className="small muted">{L('ui.miniApp.moreWaiting', { count: rest.length })}</p>
          {rest.map((a) => (
            <AskShown key={a.key} ask={a} />
          ))}
        </div>
      )}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" onClick={() => onAnswer(false, all)}>
          {L('ui.miniApp.cancel')}
        </button>
        {rest.length > 0 && (
          <button className="btn btn--sm" disabled={!ready} onClick={() => onAnswer(true, all)}>
            {L('ui.miniApp.confirmAll', { count: all.length })}
          </button>
        )}
        <button className="btn btn--primary btn--sm" autoFocus disabled={!ready} onClick={() => onAnswer(true, [first.key])}>
          {L('ui.miniApp.confirm')}
        </button>
      </footer>
    </Modal>
  )
}

// The address a page wants to open, whole, before it goes to the browser.
export function OpenLink({ app, url, onAnswer }: { app: Pick<MiniApp, 'title'>; url: string; onAnswer: (yes: boolean) => void }): ReactNode {
  let where = url
  try {
    where = new URL(url).host
  } catch {
    // shown whole below anyway
  }
  return (
    <Modal usage="mini_app" title={L('ui.miniApp.wantsToOpen', { title: app.title })} onClose={() => onAnswer(false)}>
      <p className="small modal__lead">{L('ui.miniApp.openLead')}</p>
      <div className="mapp-confirm">
        <div className="mapp-confirm__what">
          <strong>{where}</strong>
        </div>
        <code className="mapp-link">{url}</code>
      </div>
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" onClick={() => onAnswer(false)}>
          {L('ui.miniApp.cancel')}
        </button>
        <button className="btn btn--primary btn--sm" autoFocus onClick={() => onAnswer(true)}>
          {L('ui.miniApp.openLink')}
        </button>
      </footer>
    </Modal>
  )
}

// What it reads and what it may send, by connector: the card's and the screen's last line.
function ToolsLine({ app }: { app: MiniApp }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const names = (write: boolean): string => [...new Set(app.tools.filter((t) => t.write === write).map((t) => connectors.find((c) => c.id === t.connectorId)?.name ?? t.connectorId))].join(', ')
  const reads = names(false)
  const writes = names(true)
  return (
    <p className="mapp-tools">
      <Icon name="lock" size={13} />
      <span>
        {!reads && !writes ? L('ui.miniApp.usesNothing') : [reads && L('ui.miniApp.reads', { list: reads }), writes && L('ui.miniApp.writes', { list: writes })].filter(Boolean).join(' · ')}
      </span>
    </p>
  )
}

function PinButton({ app }: { app: MiniApp }): ReactNode {
  return (
    <button className="btn btn--sm" aria-pressed={!!app.pinned} onClick={() => pinMiniApp(app.id, !app.pinned)}>
      {app.pinned && <Icon name="check" size={13} />}
      {app.pinned ? L('ui.miniApp.pinned') : L('ui.miniApp.pin')}
    </button>
  )
}

export function MiniAppMark({ size = 22 }: { size?: number }): ReactNode {
  return (
    <span className="mapp-mark" style={{ width: size, height: size }}>
      <Icon name="grid" size={Math.round(size * 0.55)} />
    </span>
  )
}

// Under the reply that made it (or changed it): the app running, to use right there.
export function MiniAppCard({ appId }: { appId: string }): ReactNode {
  const app = useStore((s) => s.miniApps.find((a) => a.id === appId))
  const leve = useStore(isLeve)
  if (!app) return null
  return (
    <section className={`mapp-card${leve ? ' mapp-card--leve' : ''}`} aria-label={app.title}>
      <header className="mapp-card__head">
        <MiniAppMark />
        <h3 className="mapp-card__title">{app.title}</h3>
        <span className="mapp-tag">{L('ui.miniApp.tag')}</span>
        <span className="grow" />
        <PinButton app={app} />
        <button className="btn btn--primary btn--sm" onClick={() => navigate({ kind: 'app', id: app.id })}>
          {L('ui.miniApp.open')}
          <Icon name="expand" size={13} />
        </button>
      </header>
      <MiniAppFrame app={app} />
      <ToolsLine app={app} />
    </section>
  )
}

// The app on its own screen, from the sidebar or the card's Abrir.
export function MiniAppPage({ id }: { id: string }): ReactNode {
  const app = useStore((s) => s.miniApps.find((a) => a.id === id))
  const agent = useStore((s) => (app ? s.agents.find((a) => a.id === app.agentId) : undefined))
  const [reload, setReload] = useState(0)
  if (!app)
    return (
      <div className="page">
        <div className="page__scroll">
          <div className="page__inner">
            <p className="muted">{L('ui.miniApp.gone')}</p>
          </div>
        </div>
      </div>
    )
  const when = new Date(app.updatedAt).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' })
  return (
    <div className="page mapp-page">
      <header className="mapp-page__head">
        <MiniAppMark size={32} />
        <div className="mapp-page__who">
          <h1>{app.title}</h1>
          <p className="small muted">
            {agent ? L('ui.miniApp.madeBy', { name: agent.name, when }) : L('ui.miniApp.madeOn', { when })}
            {app.version > 1 ? ` · ${L('ui.miniApp.version', { n: app.version })}` : ''}
          </p>
        </div>
        <div className="mapp-page__actions">
          <button className="btn btn--sm" onClick={() => setReload((n) => n + 1)}>
            <Icon name="retry" size={13} />
            {L('ui.miniApp.refresh')}
          </button>
          <button className="btn btn--sm" onClick={() => navigate({ kind: 'conversation', id: app.conversationId, message: app.messageId })}>
            <Icon name="bubble" size={13} />
            {L('ui.miniApp.askForChange')}
          </button>
          <PinButton app={app} />
        </div>
      </header>
      <MiniAppFrame app={app} fill reload={reload} />
      <ToolsLine app={app} />
    </div>
  )
}

// Where an app was made, as a card says it: a channel by name, else the person's own conversation.
function useWhere(app: MiniApp): { where: string; team: boolean; pair: boolean; by?: string } {
  const conv = useStore((s) => s.conversations.find((c) => c.id === app.conversationId))
  const by = useStore((s) => s.agents.find((a) => a.id === app.agentId)?.name)
  const team = conv?.kind === 'channel' && !conv.pair
  const where = team ? `#${channelTitle(conv)}` : conv?.pair ? channelTitle(conv) : L('ui.miniApp.inYourConversation')
  return { where, team, pair: !!conv?.pair, ...(by ? { by } : {}) }
}

const summaryOf = (app: MiniApp): string => app.summary || L('ui.miniApp.madeOn', { when: new Date(app.updatedAt).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' }) })

// One app on the list of them: what it is, who made it where, the line it shows of itself.
function MiniAppTile({ app, leve }: { app: MiniApp; leve?: boolean }): ReactNode {
  const { where, team, pair, by } = useWhere(app)
  return (
    <article className="mapp-tile">
      <div className="mapp-tile__head">
        <MiniAppMark size={leve ? 40 : 34} />
        <div className="mapp-tile__who">
          <h2>{app.title}</h2>
          <p className="small muted">{by ? `${by} · ${where}` : where}</p>
        </div>
        <button className={`icon-btn mapp-tile__pin ${app.pinned ? 'is-on' : ''}`} aria-pressed={!!app.pinned} title={app.pinned ? L('ui.miniApp.unpin') : L('ui.miniApp.pin')} aria-label={app.pinned ? L('ui.miniApp.unpin') : L('ui.miniApp.pin')} onClick={() => pinMiniApp(app.id, !app.pinned)}>
          <Icon name={app.pinned ? 'check' : 'plus'} size={14} />
        </button>
      </div>
      <p className="mapp-tile__summary">{summaryOf(app)}</p>
      <div className="mapp-tile__foot">
        <span className={`mapp-scope ${team ? 'mapp-scope--team' : ''}`}>{team ? L('ui.miniApp.forTheTeam') : pair ? L('ui.miniApp.shared') : L('ui.miniApp.onlyYou')}</span>
        <span className="grow" />
        <button className="btn btn--sm" onClick={() => navigate({ kind: 'app', id: app.id })}>
          {L('ui.miniApp.open')}
        </button>
      </div>
    </article>
  )
}

type AppsFilter = 'all' | 'pinned' | 'team' | 'mine'

// Every app this person sees, newest first: the sidebar's "Ver todos", and Leve's Apps.
export function MiniAppsPage({ leve }: { leve?: boolean }): ReactNode {
  const apps = useStore((s) => s.miniApps)
  const conversations = useStore((s) => s.conversations)
  const channels = useMemo(() => new Set(conversations.filter((c) => c.kind === 'channel' && !c.pair).map((c) => c.id)), [conversations])
  const dms = useMemo(() => new Set(conversations.filter((c) => c.kind === 'dm').map((c) => c.id)), [conversations])
  const [filter, setFilter] = useState<AppsFilter>('all')
  const [q, setQ] = useState('')
  const tests: Record<AppsFilter, (a: MiniApp) => boolean> = { all: () => true, pinned: (a) => !!a.pinned, team: (a) => channels.has(a.conversationId), mine: (a) => dms.has(a.conversationId) }
  const words = q.trim().toLowerCase()
  const shown = [...apps].sort((a, b) => b.updatedAt - a.updatedAt).filter(tests[filter]).filter((a) => !words || a.title.toLowerCase().includes(words))
  const filters: [AppsFilter, string][] = [
    ['all', L('ui.miniApp.all')],
    ['pinned', L('ui.miniApp.pinnedOnes')],
    ['team', L('ui.miniApp.forTheTeam')],
    ['mine', L('ui.miniApp.onlyYou')]
  ]
  return (
    <div className={`page mapp-apps${leve ? ' mapp-apps--leve' : ''}`}>
      <div className="page__scroll">
        <div className="page__inner">
          <header className="mapp-apps__head">
            <h1>{leve ? L('ui.miniApp.yourApps') : L('ui.sidebar.apps')}</h1>
            <p className="muted">{L('ui.miniApp.appsLead')}</p>
          </header>
          {apps.length > 0 && !leve && (
            <div className="mapp-apps__bar">
              <div className="mapp-seg" role="group" aria-label={L('ui.miniApp.filter')}>
                {filters.map(([k, label]) => (
                  <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                    {label} <span className="muted">{apps.filter(tests[k]).length}</span>
                  </button>
                ))}
              </div>
              <span className="grow" />
              <input className="input mapp-apps__search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('ui.miniApp.searchApps')} aria-label={L('ui.miniApp.searchApps')} />
            </div>
          )}
          {shown.length ? (
            <div className="mapp-apps__grid">
              {shown.map((a) => (
                <MiniAppTile key={a.id} app={a} leve={leve} />
              ))}
            </div>
          ) : (
            <p className="mapp-apps__empty muted">{apps.length ? L('ui.miniApp.noneHere') : L('ui.miniApp.noAppsYet')}</p>
          )}
        </div>
      </div>
    </div>
  )
}

// Leve's Home: the apps kept in the sidebar first, then the latest, a few, each with its line.
export function MiniAppShortcuts(): ReactNode {
  const apps = useStore((s) => s.miniApps)
  if (!apps.length) return null
  const few = [...apps].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt).slice(0, 3)
  return (
    <section className="mapp-shortcuts" aria-label={L('ui.miniApp.yourApps')}>
      <div className="mapp-shortcuts__head">
        <h2>{L('ui.miniApp.yourApps')}</h2>
        <button className="link" onClick={() => navigate({ kind: 'apps' })}>
          {L('ui.miniApp.seeAll')}
        </button>
      </div>
      {few.map((a) => (
        <button key={a.id} className="mapp-shortcut" onClick={() => navigate({ kind: 'app', id: a.id })}>
          <MiniAppMark size={34} />
          <span className="mapp-shortcut__text">
            <b>{a.title}</b>
            <small>{summaryOf(a)}</small>
          </span>
          <Icon name="chevron" size={15} />
        </button>
      ))}
    </section>
  )
}
