// The views of connectors' tools under a reply (src/core/connector-views.ts). Nothing here until the core says
// there is something to show. The bridge that talks to the pages comes in only with the first one.
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { ConnectorViewShown } from '../../../shared/rpc'
import { connectorView, setConnectorViews, useStore } from '../store'
import { MiniAppMark } from './MiniApp'

export const ConnectorViewFrame = lazy(() => import('./ConnectorViewFrame').then((m) => ({ default: m.ConnectorViewFrame })))

export function ConnectorViews({ ids }: { ids: string[] }): ReactNode {
  // Decided on one card, every card of that connector follows.
  const decided = useStore((s) => s.connectors.map((c) => (c.views ? `${c.id}:${c.views.on}:${c.views.domains.join(' ')}` : '')).join('|'))
  const [shown, setShown] = useState<ConnectorViewShown[]>([])
  const key = ids.join(' ')
  useEffect(() => {
    let gone = false
    void Promise.all(key.split(' ').map((id) => connectorView(id).catch(() => null))).then((all) => {
      if (!gone) setShown(all.filter((v) => v !== null))
    })
    return () => void (gone = true)
  }, [key, decided])
  // One question per connector, however many views the reply has: on the last one, whose answer is the newest.
  const asks = new Map(shown.filter((v) => v.state === 'ask').map((v) => [v.connectorId, v.id]))
  return shown.map((v) => (v.state === 'on' ? <ViewCard key={v.id} view={v} /> : asks.get(v.connectorId) === v.id ? <AskViews key={v.id} view={v} /> : null))
}

function Head({ name }: { name: string }): ReactNode {
  return (
    <header className="mapp-card__head">
      <MiniAppMark />
      <h3 className="mapp-card__title">{name}</h3>
      <span className="mapp-tag">{L('ui.views.tag')}</span>
    </header>
  )
}

function ViewCard({ view }: { view: Extract<ConnectorViewShown, { state: 'on' }> }): ReactNode {
  return (
    <section className="mapp-card" aria-label={view.name}>
      <Head name={view.name} />
      <Suspense fallback={null}>
        <ConnectorViewFrame view={view} />
      </Suspense>
    </section>
  )
}

// Before a connector's first view, or one that reaches somewhere the person hasn't seen: whose code it is and
// where it goes. Nothing of the page runs until the yes.
export function AskViews({ view }: { view: ConnectorViewShown }): ReactNode {
  const { name, connectorId, id, domains } = view
  return (
    <section className="mapp-card" aria-label={L('ui.views.askTitle', { name })}>
      <Head name={name} />
      <div className="view-ask">
        <strong>{L('ui.views.askTitle', { name })}</strong>
        <p className="small muted">{L('ui.views.askLead', { name })}</p>
        {domains.length > 0 && <p className="small">{L('ui.views.askDomains', { list: domains.join(', ') })}</p>}
        <div className="row">
          <button className="btn btn--primary btn--sm" onClick={() => setConnectorViews(connectorId, true, id)}>
            {L('ui.views.allow')}
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setConnectorViews(connectorId, false)}>
            {L('ui.views.keepText')}
          </button>
        </div>
      </div>
    </section>
  )
}
