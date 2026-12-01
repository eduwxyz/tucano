// Settings › Servers: Tucanos that run on a server (yours, or your company's), shown in this
// window over the app. Desktop only; the pairing link comes from the server (`server.js link`).
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { timeOpts } from '../../../shared/clock'
import { pairProblem } from '../../../shared/servers'
import { confirmDialog } from './Dialogs'
import { Card, Toggle } from './Pages'
import { Icon } from './ui'
import { AppsCard } from './Apps'
import { call } from '../rpc'
import { updateSettings, useStore } from '../store'
import type { NetLent, NodeInfo, NodeLogEntry } from '../../../shared/types'
import type { UplinkStatus } from '../../../shared/node-link'
import { FoldToggle } from './Fold'

type Server = { id: string; name: string; origin: string; open: boolean; node: boolean; net?: boolean; own?: boolean }

export const hasServers = (): boolean => !!window.tucano?.servers

export function ServersCard(): ReactNode {
  const api = window.tucano.servers!
  const node = useNodeInfo()
  const links = node?.links ?? []
  const main = useStore((s) => s.defaultWorkspace)
  const [list, setList] = useState<Server[]>([])
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    const load = (): void => void api.list().then((l) => alive && setList(l))
    load()
    const off = api.onChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [api])

  const connect = async (): Promise<void> => {
    setError('')
    setBusy(true)
    const r = await api.pair(link).finally(() => setBusy(false))
    if (r === 'paired') return setLink('')
    if (r === 'invalid' || r === 'used' || r === 'unreachable') {
      const p = pairProblem(r)
      setError(`${p.title}. ${p.detail}`)
    }
  }
  const forget = async (s: Server): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.servers.forgetTheTucanoAtName', { name: s.name }),
      body: L('ui.servers.removeAccessFromThisComputer'),
      confirm: L('ui.servers.forget'),
      danger: true
    })
    if (ok) await api.forget(s.id)
  }

  return (
    <>
      <Card
        title={L('ui.servers.servers')}
        lead={L('ui.servers.openAServerWorkspaceFrom')}
      >
        <div className="key-row">
          <Icon name="laptop" />
          <div className="grow">
            <strong>{L('ui.servers.thisComputer')}</strong>
            <p className="muted small">{L('ui.servers.tucanoInThisWindowTheAgents')}</p>
          </div>
        </div>
        {list.map((s) => (
          <div key={s.id} className="server-row">
            <div className="key-row">
              <Icon name="globe" />
              <div className="grow">
                <strong>{s.name}</strong>
                <p className="muted small">{s.open ? L('ui.servers.openInAWindow') : L('ui.servers.pairedWithThisComputer')}</p>
              </div>
              <div className="row">
                <button className="btn btn--sm btn--primary" onClick={() => api.open(s.id)}>
                  {s.open ? L('ui.servers.show') : L('ui.servers.open')}
                </button>
                <button className="btn btn--sm btn--ghost" onClick={() => void forget(s)}>
                  {L('ui.servers.forget')}
                </button>
              </div>
            </div>
            <Lend server={s} status={links.find((l) => l.serverId === s.id)} main={main} folders={node?.folders ?? []} />
            {window.tucano.servers?.setNet && <Internet server={s} lent={node?.nets?.find((n) => n.status.serverId === s.id)} main={main} />}
          </div>
        ))}
      </Card>
      <Card
        title={L('ui.servers.connectToAServer')}
        lead={L('ui.servers.pasteATrustedTucanoConnect')}
      >
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (link.trim() && !busy) void connect()
          }}
        >
          <input className="grow" type="password" autoComplete="off" spellCheck={false} placeholder="tucano://connect?url=…" value={link} onChange={(e) => (setLink(e.target.value), setError(''))} />
          <button className="btn btn--sm btn--primary" type="submit" disabled={!link.trim() || busy}>
            {L('ui.servers.connect')}
          </button>
        </form>
        {error && <p className="note note--error">{error}</p>}
      </Card>
    </>
  )
}

// The servers, live: the list and which one is on screen.
export function useServers(): Server[] {
  const api = window.tucano?.servers
  const [list, setList] = useState<Server[]>([])
  useEffect(() => {
    if (!api) return
    let alive = true
    const load = (): void => void api.list().then((l) => alive && setList(l))
    load()
    const off = api.onChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [api])
  return list
}

// Over a server's page, which fills the rest of the window: which Tucano it is, the other
// servers, and the way back to this computer's (src/main/servers.ts keeps BAR px for it). Only
// while its page doesn't draw that in its own workspace menu (an older server, a page not drawn yet).
export function ServerBar(): ReactNode {
  const servers = useServers()
  const on = servers.find((s) => s.open)
  // This page stays drawn under the server's, and the window takes its drag strips from both, this
  // one first: they'd catch the mouse meant for the server's page (#970). Only the bar drags then.
  const shown = !!on
  useEffect(() => {
    document.documentElement.toggleAttribute('data-server', shown)
    return () => document.documentElement.removeAttribute('data-server')
  }, [shown])
  // A page that draws the way back in its own menu fills the window: no bar over it.
  if (!on || on.own) return null
  const api = window.tucano.servers!
  return (
    <div className="server-bar">
      <Icon name="globe" size={14} />
      <span className="server-bar__name">
        {L('ui.servers.tucanoAt')} <strong>{on.name}</strong>
      </span>
      <span className="grow" />
      {servers
        .filter((s) => !s.open)
        .map((s) => (
          <button key={s.id} className="btn btn--ghost btn--sm" onClick={() => api.open(s.id)}>
            {s.name}
          </button>
        ))}
      <button className="btn btn--sm" onClick={() => api.local()}>
        <Icon name="laptop" size={14} /> {L('ui.servers.backToThisComputer')}
      </button>
    </div>
  )
}

// What this computer lends the servers it's lent to, and how each line is doing: from the core, live.
function useNodeInfo(): NodeInfo | null {
  const live = useStore((s) => s.node)
  const [first, setFirst] = useState<NodeInfo | null>(null)
  useEffect(() => {
    void call('nodeInfo').then(setFirst, () => {})
  }, [])
  return live ?? first
}

const LINK: Record<UplinkStatus['state'], { text?: string; tone: string }> = {
  connected: { text: 'ui.servers.link.connected', tone: 'is-ok' },
  connecting: { text: 'ui.servers.link.connecting', tone: '' },
  refused: { tone: 'is-bad' },
  outdated: { tone: 'is-bad' },
  error: { tone: 'is-bad' }
}

// Under a server: lend it this computer (its terminal, the folders lent below, its browser and apps), or stop.
// Asked once, with what it means; off, the line hangs up at once. On, what's left is right under it: a folder
// (asked for at once when there's none) and the agents, picked on the server, one click away.
function Lend({ server, status, main, folders }: { server: Server; status?: UplinkStatus; main: boolean; folders: string[] }): ReactNode {
  const api = window.tucano.servers!
  const [error, setError] = useState('')
  const pick = (window.tucano as { pickFolder?: () => Promise<string | null> } | undefined)?.pickFolder // desktop only
  const lendFolder = async (): Promise<void> => {
    setError('')
    const path = await pick?.()
    if (path) await call('addNodeFolder', { path }).catch((e: unknown) => setError(why(e)))
  }
  const turn = async (on: boolean): Promise<void> => {
    if (on) {
      const ok = await confirmDialog({
        title: L('ui.servers.letTheTucanoAtNameUseThis', { name: server.name }),
        body: L('ui.servers.itsAgentsCanUseThisComputers'),
        confirm: L('ui.servers.letIt')
      })
      if (!ok) return
    }
    api.setNode(server.id, on)
    // The file tools reach only lent folders: with none, the first is asked for right away (the person may cancel).
    if (on && main && !folders.length) await lendFolder()
  }
  const shown = status && server.node ? LINK[status.state] : undefined
  const connected = server.node && status?.state === 'connected'
  return (
    <div className="server-lend">
      <Toggle on={server.node} label={L('ui.servers.letNameUseThisComputer', { name: server.name })} onChange={(on) => void turn(on)} />
      <div className="grow">
        <span className="small">{L('ui.servers.letThisServerUseThisComputer')}</span>
        {server.node && !main && <p className="muted small">{L('ui.servers.mainWorkspaceSharesThisComputer')}</p>}
        {shown && (
          <p className={`small server-lend__state ${shown.tone}`} role={shown.tone === 'is-bad' ? 'alert' : undefined}>
            {status!.error ?? (shown.text ? L(shown.text) : '')}
          </p>
        )}
        {server.node && main && (
          <div className="server-lend__next">
            <div className="server-lend__step">
              <Icon name={folders.length ? 'check' : 'folder'} size={14} />
              <span className="small grow">
                {folders.length
                  ? L('ui.servers.foldersFolders', { folders: folders.map(shortPath).join(', ') })
                  : L('ui.servers.noFoldersYetLendYourProjects')}
              </span>
              {pick && (
                <button className={`btn btn--sm ${folders.length ? 'btn--ghost' : 'btn--primary'}`} onClick={() => void lendFolder()}>
                  {folders.length ? L('ui.servers.anotherFolder') : L('ui.servers.lendAFolder')}
                </button>
              )}
            </div>
            <div className="server-lend__step">
              <Icon name="users" size={14} />
              <span className="small grow">{L('ui.servers.onTheServerChooseTheAgents')}</span>
              {api.openAgents && (
                <button className="btn btn--sm btn--primary" disabled={!connected} title={connected ? undefined : L('ui.servers.onceItConnects')} onClick={() => api.openAgents!(server.id)}>
                  {L('ui.servers.pickTheAgents')}
                </button>
              )}
            </div>
            {error && <p className="note note--error">{error}</p>}
          </div>
        )}
      </div>
    </div>
  )
}

// Under a server: let its agents' browsers go out through this computer's internet (core/net-link.ts), or stop.
// Apart from lending the computer itself: a person may want only this.
function Internet({ server, lent, main }: { server: Server; lent?: NetLent; main: boolean }): ReactNode {
  const turn = async (on: boolean): Promise<void> => {
    if (on && !(await confirmDialog({ title: L('ui.servers.net.ask', { name: server.name }), body: L('ui.servers.net.askBody'), confirm: L('ui.servers.letIt') }))) return
    window.tucano.servers!.setNet!(server.id, on)
  }
  const shown = server.net && lent ? LINK[lent.status.state] : undefined
  const pages = lent?.pages ?? []
  return (
    <div className="server-lend">
      <Toggle on={!!server.net} label={L('ui.servers.net.title')} onChange={(on) => void turn(on)} />
      <div className="grow">
        <span className="small">{L('ui.servers.net.title')}</span>
        {!server.net && <p className="muted small">{L('ui.servers.net.about')}</p>}
        {server.net && !main && <p className="muted small">{L('ui.servers.mainWorkspaceSharesThisComputer')}</p>}
        {shown && (
          <p className={`small server-lend__state ${shown.tone}`} role={shown.tone === 'is-bad' ? 'alert' : undefined}>
            {lent!.status.error ?? L(lent!.status.state === 'connected' ? 'ui.servers.net.connected' : 'ui.servers.link.connecting')}
          </p>
        )}
        {server.net && pages.length > 0 && (
          <p className="muted small" title={lent!.sites.map((s) => s.host).join('\n')}>
            {L('ui.servers.net.used', { mb: (lent!.bytes / 1e6).toFixed(lent!.bytes < 1e7 ? 1 : 0), sites: pages.join(', ') })}
          </p>
        )}
      </div>
    </div>
  )
}

// What this computer lends the servers it's lent to (docs/local-node.md): the folders their file tools reach, the
// apps, and a log of what they ran here. The terminal, the browser and the local connectors come along by themselves.
export function NodeCard(): ReactNode {
  const live = useNodeInfo()
  const [info, setInfo] = useState<NodeInfo | null>(null)
  const servers = useServers()
  const main = useStore((s) => s.defaultWorkspace)
  // Once the agents live on the server, the ones here would answer and run routines a second time.
  const paused = useStore((s) => !!s.settings.paused)
  const running = useStore((s) => s.routines.filter((r) => r.enabled).length)
  useEffect(() => setInfo(live), [live])
  const lent = servers.filter((s) => s.node)
  if (!info || !main || !lent.length) return null
  return (
    <Card
      title={L('ui.servers.whatThisComputerLends')}
      lead={L('ui.servers.sharedWithLentThisComputers', { lent: lent.map((s) => s.name).join(', ') })}
    >
      {!paused && (
        // No duplicates: the agents and routines that moved to the server stop here. The node keeps serving.
        <div className="node-card__twice">
          <span>
            {running
              ? L('ui.servers.runningEnabledRoutinesRun', { running })
              : L('ui.servers.ifTheAgentsLiveOnTheServer')}
          </span>
          <button className="btn btn--sm" onClick={() => updateSettings({ paused: true })}>
            {L('ui.servers.pauseThisComputer')}
          </button>
        </div>
      )}
      <div className="node-card">
        <NodeFolders info={info} onChange={setInfo} />
        {/* The apps the servers' agents may use here (Premiere, Notes…), each to read or to change: the
            same picker as an agent's page. */}
        <div className="node-card__apps">
          <span className="field__label">{L('ui.servers.appsItLends')}</span>
          <AppsCard apps={info.apps} onChange={(apps) => void call('setNode', { apps }).then(setInfo, () => {})} />
        </div>
        <NodeLog />
      </div>
    </Card>
  )
}

// The folders the node lends: the only ones the server's file tools reach here. The core refuses what
// can't be lent (outside the home folder, Library, a dot folder, Tucano's data) and says why.
const shortPath = (path: string): string => path.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~')
const why = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

function NodeFolders({ info, onChange }: { info: NodeInfo; onChange: (info: NodeInfo) => void }): ReactNode {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pick = (window.tucano as { pickFolder?: () => Promise<string | null> } | undefined)?.pickFolder // desktop only
  const run = (p: Promise<NodeInfo>): void => {
    setError('')
    setBusy(true)
    void p.then(onChange, (e: unknown) => setError(why(e))).finally(() => setBusy(false))
  }
  const add = (): void => void pick?.().then((path) => path && run(call('addNodeFolder', { path })))
  const folders = info.folders ?? []
  return (
    <div className="node-card__apps">
      <span className="field__label">{L('ui.servers.foldersItLends')}</span>
      <p className="muted small">
        {folders.length
          ? L('ui.servers.serversFileToolsCanAccess')
          : L('ui.servers.noFoldersSharedTheServers')}
      </p>
      {folders.length > 0 && (
        <div className="apps-list">
          {folders.map((f) => (
            <div key={f} className="apps-row">
              <Icon name="folder" />
              <code className="node-card__path grow" title={f}>
                {shortPath(f)}
              </code>
              <button className="icon-btn icon-btn--sm" title={L('ui.servers.stopLending')} aria-label={L('ui.servers.stopLendingShortpath', { shortPath: shortPath(f) })} disabled={busy} onClick={() => run(call('removeNodeFolder', { path: f }))}>
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p className="note note--error">{error}</p>}
      {pick && (
        <button className="btn btn--sm apps-add" disabled={busy} onClick={add}>
          <Icon name="plus" size={14} /> {folders.length ? L('ui.servers.lendAnotherFolder') : L('ui.servers.lendAFolder')}
        </button>
      )}
    </div>
  )
}

// What the server ran here through the node, kept on this computer (newest first). No push: a button reloads it.
function NodeLog(): ReactNode {
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<NodeLogEntry[] | null>(null)
  const [error, setError] = useState('')
  const load = (): void => {
    setError('')
    void call('nodeLog', { limit: 100 }).then(setEntries, (e: unknown) => setError(why(e)))
  }
  useEffect(() => {
    if (open && !entries) load()
  }, [open])
  const time = (at: number): string => new Date(at).toLocaleString(L('ui.servers.enUs'), timeOpts({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }))
  return (
    <div className="node-card__apps">
      <div className="node-log__head">
        <FoldToggle open={open} onToggle={() => setOpen(!open)}>
          {L('ui.servers.whatTheServerRanHere')}
        </FoldToggle>
        {open && (
          <button className="btn btn--sm btn--ghost" onClick={load}>
            {L('ui.servers.refresh')}
          </button>
        )}
      </div>
      {open && error && <p className="note note--error">{error}</p>}
      {open && entries && !entries.length && <p className="muted small">{L('ui.servers.nothingYetTheServerHasnt')}</p>}
      {open && entries && entries.length > 0 && (
        <div className="node-log">
          {entries.map((e, i) => (
            <div key={`${e.at}-${i}`} className={`node-log__row ${e.ok ? '' : 'is-error'}`} title={e.error}>
              <span className="muted small node-log__time">{time(e.at)}</span>
              <code className="node-log__tool">{e.tool}</code>
              <code className="node-log__summary">{e.summary}</code>
              <span className={`tag ${e.ok ? '' : 'tag--danger'}`}>{e.ok ? 'ok' : L('ui.servers.error')}</span>
              {!e.ok && e.error && <span className="small node-log__error">{e.error}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
