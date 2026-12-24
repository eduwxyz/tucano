// Under a message an agent wrote first (src/core/reach.ts): why now, in the words it goes on (never a
// model's), and "não me avise disso". Turning all of it off is there too, where someone who doesn't
// want it is looking.
import { useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import type { Message, ReachSource } from '../../../shared/types'
import { muteReach, navigate, toast, updateSettings, useStore } from '../store'

const when = (at: number): string => new Date(at).toLocaleString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace('.', '')

const said = (s: ReachSource): string =>
  s.kind === 'question'
    ? L('ui.reach.askedAndWaiting', { at: when(s.at), text: s.text })
    : s.kind === 'routine'
      ? L('ui.reach.routineFailed', { name: s.name ?? '', times: s.times ?? 0, at: when(s.at), text: s.text })
      : L('ui.reach.youSaid', { at: when(s.at), text: s.text })

export function ReachNote({ message }: { message: Message }): ReactNode {
  const [open, setOpen] = useState(false)
  const on = useStore((s) => s.settings.reachOut !== false)
  // Written to one person: anyone else who could ever read it has nothing to do here.
  const mine = useStore((s) => !message.run?.by || message.run.by === s.you)
  const reach = message.run?.reach
  if (!reach || !mine) return null
  return (
    <div className="reach">
      <div className="reach__row">
        <button type="button" className="reach__link" data-use="reach_why" aria-expanded={open} onClick={() => setOpen(!open)}>
          {L('ui.reach.whyNow')}
        </button>
        {reach.muted ? (
          <span role="status">
            {L('ui.reach.wontBringItUp')}{' '}
            <button type="button" className="reach__link" onClick={() => muteReach(message.id, false)}>
              {L('ui.reach.undo')}
            </button>
          </span>
        ) : (
          <button type="button" className="reach__link" onClick={() => muteReach(message.id, true)}>
            {L('ui.reach.dontBringThisUp')}
          </button>
        )}
      </div>
      {open && (
        <div className="reach__why">
          {reach.sources.map((s, i) => (
            <p key={i}>
              {said(s)}{' '}
              {s.conversationId && s.messageId && (
                <button type="button" className="reach__link" onClick={() => navigate({ kind: 'conversation', id: s.conversationId!, message: s.messageId! })}>
                  {L('ui.reach.seeTheMessage')}
                </button>
              )}
            </p>
          ))}
          {on && (
            <button
              type="button"
              className="reach__link"
              onClick={() => {
                updateSettings({ reachOut: false })
                toast(L('ui.reach.offTurnBackOn'))
              }}
            >
              {L('ui.reach.stopTheseMessages')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
