// What an agent left running when its reply ended (Run.background, src/core/background.ts), as a line under it: what
// it waits for, for how long, and a way to stop it. It goes when that ends, and the agent goes on by itself; one
// the person stopped stays, saying so, since nothing comes after it.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { Message } from '../../../shared/types'
import { stopBackground } from '../store'
import { useVisibleClock } from '../visible-clock'
import { duration, Icon } from './ui'

export function LeftRunning({ message }: { message: Message }): ReactNode {
  const left = (message.run?.background ?? []).filter((b) => b.state === 'running' || b.state === 'stopped')
  const now = useVisibleClock(left.some((b) => b.state === 'running'))
  if (!left.length || message.run?.status === 'working') return null
  return left.map((b) =>
    b.state === 'running' ? (
      <div key={b.id} className="steps__live left-running">
        <span className="steps__pulse" />
        <span className="left-running__what">{L('ui.background.waiting', { what: b.what })}</span>
        <span className="steps__elapsed">{duration(Math.max(0, now - b.startedAt))}</span>
        <button type="button" className="btn btn--xs btn--ghost" title={L('ui.background.stopTitle')} onClick={() => stopBackground(message.id, b.id)}>
          <Icon name="stop" size={11} /> {L('ui.background.stop')}
        </button>
      </div>
    ) : (
      <div key={b.id} className="note">
        {L('ui.background.stopped', { what: b.what })}
      </div>
    )
  )
}
