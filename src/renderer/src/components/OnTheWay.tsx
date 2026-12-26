// The app opens before all of it is here (opening.ts). A screen that draws from what is still on its way says so
// instead of drawing what it has: half a board, or an empty one, would be wrong.
import { useEffect, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { hurryTheRest, useStore } from '../store'

// It shows after a moment: on this computer the rest is here before anyone reads it. With the core gone nothing comes
// anymore, and the banner over the app says so.
export function OnTheWay(): ReactNode {
  if (useStore((s) => s.coreDown)) return null
  return (
    <p role="status" className="on-the-way muted small">
      {L('ui.workspaceManager.loading')}
    </p>
  )
}

// For a screen that draws from every conversation.
export function WhenAllHere({ children }: { children: ReactNode }): ReactNode {
  const here = useStore((s) => !s.coming)
  useEffect(() => {
    if (here) return
    hurryTheRest(true)
    return () => hurryTheRest(false)
  }, [here])
  return here ? children : <OnTheWay />
}
