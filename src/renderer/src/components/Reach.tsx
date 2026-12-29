// Under a message an agent wrote first (src/core/reach.ts): why now, in the words it goes on (never a
// model's), and "não me avise disso". Turning all of it off is there too, where someone who doesn't
// want it is looking.
import { useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import type { Message, Reach, ReachSource } from '../../../shared/types'
import { muteReach, navigate, toast, updateSettings, useStore } from '../store'

const when = (at: number): string => new Date(at).toLocaleString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace('.', '')

const said = (s: ReachSource): string =>
  s.kind === 'question'
    ? L('ui.reach.askedAndWaiting', { at: when(s.at), text: s.text })
    : s.kind === 'routine'
      ? L('ui.reach.routineFailed', { name: s.name ?? '', times: s.times ?? 0, at: when(s.at), text: s.text })
      : s.kind === 'change'
        ? L('ui.reach.changed', { at: when(s.at), text: s.text })
        : L('ui.reach.youSaid', { at: when(s.at), text: s.text })

// Each thing it goes on, with where to see it: of a change, first who was left without, then what is different now.
const lines = (reach: Reach): Pick<ReachSource, 'text' | 'conversationId' | 'messageId'>[] =>
  reach.sources.flatMap((s) => [...(s.waiting ?? []).map((w) => ({ ...w, text: L('ui.reach.waited', { who: w.who, at: when(w.at), text: w.text }) })), { ...s, text: said(s) }])

export function ReachWhy({ reach }: { reach: Reach }): ReactNode {
  return lines(reach).map((s, i) => (
    <p key={i}>
      {s.text}{' '}
      {s.conversationId && s.messageId && (
        <button type="button" className="reach__link" onClick={() => navigate({ kind: 'conversation', id: s.conversationId!, message: s.messageId! })}>
          {L('ui.reach.seeTheMessage')}
        </button>
      )}
    </p>
  ))
}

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
          <ReachWhy reach={reach} />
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
