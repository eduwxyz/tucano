// The progress bar and its legend: accepted, waiting for the person's ok, in progress, to do, and (hatched)
// what isn't broken into tasks yet. Used by the goal card, an epic's row and an epic's header.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Progress } from '../../../../shared/goals'

export function Bar({ p, unk = 0, small }: { p: Progress; unk?: number; small?: boolean }): ReactNode {
  const label = L(`${p.accepted} aceitas, ${p.waiting} esperando seu ok, ${p.doing} em andamento, ${p.todo} a fazer`, `${p.accepted} accepted, ${p.waiting} waiting for your ok, ${p.doing} in progress, ${p.todo} to do`)
  return (
    <span className={`ep-bar ${small ? 'sm' : ''}`} role="img" aria-label={label}>
      {p.accepted > 0 && <i className="ok" style={{ flex: p.accepted }} />}
      {p.waiting > 0 && <i className="you" style={{ flex: p.waiting }} />}
      {p.doing > 0 && <i className="doing" style={{ flex: p.doing }} />}
      {p.todo > 0 && <i className="todo" style={{ flex: p.todo }} />}
      {unk > 0 && <i className="unk" style={{ flex: unk }} />}
    </span>
  )
}

export function Legend({ p, unk = 0 }: { p: Progress; unk?: number }): ReactNode {
  return (
    <div className="ep-legend">
      <span style={{ ['--k' as string]: 'var(--ok)' }}><b>{p.accepted}</b> {p.accepted === 1 ? L('aceita', 'accepted') : L('aceitas', 'accepted')}</span>
      {p.waiting > 0 && <span style={{ ['--k' as string]: 'var(--warn)' }}><b>{p.waiting}</b> {L('esperando seu ok', 'waiting for your ok')}</span>}
      {p.doing > 0 && <span style={{ ['--k' as string]: 'color-mix(in srgb, var(--accent) 60%, var(--panel))' }}><b>{p.doing}</b> {L('em andamento', 'in progress')}</span>}
      <span style={{ ['--k' as string]: 'var(--bd-line2)' }}><b>{p.todo}</b> {L('a fazer', 'to do')}</span>
      {unk > 0 && <span className="unk"><b>{unk}</b> {unk === 1 ? L('épico ainda sem tarefas', 'epic with no tasks yet') : L('épicos ainda sem tarefas', 'epics with no tasks yet')}</span>}
    </div>
  )
}
