// Tucanos that run on a server (yours, or your company's), shown in this window over the app, and what this computer
// lends them. Desktop only; Settings › Computer draws them (Computers.tsx).
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { confirmDialog } from './Dialogs'
import { Card } from './Pages'
import { Icon } from './ui'
import { AppsCard } from './Apps'
import { call } from '../rpc'
import { updateSettings, useStore } from '../store'
import type { NodeInfo, NodeLogEntry } from '../../../shared/types'
import { FoldToggle } from './Fold'

export type Server = { id: string; name: string; label?: string; origin: string; open: boolean; node: boolean; net?: boolean; own?: boolean }

export const hasServers = (): boolean => !!window.tucano?.servers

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
export function useNodeInfo(): NodeInfo | null {
  const live = useStore((s) => s.node)
  const [first, setFirst] = useState<NodeInfo | null>(null)
  useEffect(() => {
    void call('nodeInfo').then(setFirst, () => {})
  }, [])
  return live ?? first
}

// Lends this computer to a server (its terminal, the folders lent to it, its browser and apps), or stops. Asked once, with
// what it means; off, the line hangs up at once. `folder`: none is lent yet, and the file tools reach only those, so the
// first is asked for right away (the person may cancel).
export async function lendTo(server: Server, on: boolean, folder: boolean): Promise<void> {
  if (on && !(await confirmDialog({ title: L('ui.servers.letTheTucanoAtNameUseThis', { name: server.name }), body: L('ui.servers.itsAgentsCanUseThisComputers'), confirm: L('ui.servers.letIt') }))) return
  window.tucano.servers!.setNode(server.id, on)
  const path = on && folder ? await (window.tucano as { pickFolder?: () => Promise<string | null> }).pickFolder?.() : null
  if (path) await call('addNodeFolder', { path }).catch((e: unknown) => Promise.reject(new Error(why(e))))
}

// Lets a server's agents' browsers go out through this computer's internet (core/net-link.ts), or stops. Apart from
// lending the computer itself: a person may want only this.
export async function lendInternet(server: Server, on: boolean): Promise<void> {
  if (on && !(await confirmDialog({ title: L('ui.servers.net.ask', { name: server.name }), body: L('ui.servers.net.askBody'), confirm: L('ui.servers.letIt') }))) return
  window.tucano.servers!.setNet!(server.id, on)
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
export const shortPath = (path: string): string => path.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~')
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
  const time = (at: number): string => new Date(at).toLocaleString(L('ui.servers.enUs'), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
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
