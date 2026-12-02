// When an agent takes the readings: a few plain choices and a time. The same days-and-time shape as the
// board's "repeat until it's done" (BoardTasks WhenBox), but controlled, so it sits inside a form instead of
// sending on its own button. A schedule made in Rotinas with more than that is shown in words and kept.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Schedule } from '../../../../shared/types'
import { routineWords } from '../routines-view'

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
const WEEKDAYS = [1, 2, 3, 4, 5]
const MONDAY = [1]
const sameDays = (a: number[], b: number[]): boolean => a.length === b.length && b.every((d) => a.includes(d))

export function WhenPick({ value, onChange }: { value: Schedule; onChange: (s: Schedule) => void }): ReactNode {
  if (value.times || value.once || value.date || value.monthDay)
    return <span>{routineWords({ schedule: value })} <small style={{ color: 'var(--text-3)' }}>{L('(feito em Rotinas; mude por lá)', '(made in Routines; change it there)')}</small></span>
  const days = (d: number[]): void => onChange({ days: d, time: value.time })
  return (
    <div className="ng-when">
      <button type="button" className="ng-tag" aria-pressed={sameDays(value.days, MONDAY)} onClick={() => days(MONDAY)}>{L('Toda segunda', 'Every Monday')}</button>
      <button type="button" className="ng-tag" aria-pressed={sameDays(value.days, WEEKDAYS)} onClick={() => days(WEEKDAYS)}>{L('Seg a sex', 'Mon to Fri')}</button>
      <button type="button" className="ng-tag" aria-pressed={sameDays(value.days, EVERY_DAY)} onClick={() => days(EVERY_DAY)}>{L('Todo dia', 'Every day')}</button>
      <input type="time" value={value.time} onChange={(e) => onChange({ days: value.days, time: e.target.value || value.time })} aria-label={L('Horário', 'Time')} />
    </div>
  )
}
