// The way into Trajetória, next to Resumo: in a conversation's bar it says "Trajetória", in a thread's
// header it is the icon alone, as Resumo is there. Both open the same page (Trajectory.tsx), on that
// conversation — and on that thread, when it comes from one.
//
// It is a file of its own so the conversation doesn't have to import the page: the page draws with
// Sheet (Pages.tsx), and Pages.tsx already imports from Conversation.tsx.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { navigate, useStore } from '../store'
import { Icon } from './ui'

export function TrajectoryButton({ conversationId, threadId, compact }: { conversationId: string; threadId?: string; compact?: boolean }): ReactNode {
  // Hidden while the Trajectory is off (Settings › Workspace › Trajectory, off by default).
  const on = useStore((s) => s.settings.trajectoryEnabled === true)
  const open = (): void => navigate({ kind: 'trajectory', conversationId, ...(threadId ? { threadId } : {}) })
  if (!on) return null
  if (compact)
    return (
      <button className="icon-btn" title={L('ui.trajectory.title')} aria-label={L('ui.trajectory.openTheTrajectory')} onClick={open}>
        <Icon name="route" size={14} />
      </button>
    )
  return (
    <button className="btn btn--ghost" title={L('ui.trajectory.whatEachReplyDidStepByStep')} onClick={open}>
      <Icon name="route" size={14} /> {L('ui.trajectory.title')}
    </button>
  )
}
