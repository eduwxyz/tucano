// One view filling the page, in a browser: where the phone apps open it (mobile/), so that what runs a page,
// what holds it and what it has to ask are the same everywhere. The question comes here too, if it is still open.
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { ConnectorViewShown } from '../../../shared/rpc'
import { BootWait } from '../App'
import { connectorView, useStore } from '../store'
import { AskViews, ConnectorViewFrame } from './ConnectorViews'
import { CoreDown, Toasts } from './Toast'

export function ConnectorViewAlone({ id }: { id: string }): ReactNode {
  const ready = useStore((s) => s.ready)
  const decided = useStore((s) => s.connectors.map((c) => (c.views ? `${c.id}:${c.views.on}:${c.views.domains.join(' ')}` : '')).join('|'))
  const [view, setView] = useState<ConnectorViewShown | null>()
  useEffect(() => {
    if (!ready) return
    let gone = false
    void connectorView(id).catch(() => null).then((v) => void (!gone && setView(v)))
    return () => void (gone = true)
  }, [ready, id, decided])
  if (!ready || view === undefined) return <BootWait />
  return (
    <main className="view-alone">
      {view === null && <p className="muted">{L('ui.views.gone')}</p>}
      {view?.state === 'ask' && <AskViews view={view} />}
      {view?.state === 'on' && (
        <Suspense fallback={null}>
          <ConnectorViewFrame view={view} alone />
        </Suspense>
      )}
      <Toasts />
      <CoreDown />
    </main>
  )
}
