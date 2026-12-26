import type { ReactNode } from 'react'
import { dayName } from '../day-dividers'
import { useVisibleClock } from '../visible-clock'

// The line over the first message of a day. Left open past midnight, "Today" becomes "Yesterday" by itself.
export function DayDivider({ day }: { day: number }): ReactNode {
  useVisibleClock(true, 60_000) // wakes it; the time is read now, as the clock may be a minute behind
  const name = dayName(day)
  return (
    <div className="day-divider" role="separator" aria-label={name}>
      <span>{name}</span>
    </div>
  )
}
