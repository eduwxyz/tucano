import type { ReactNode } from 'react'
import { dayName } from '../day-dividers'

// The line over the first message of a day. The list draws it again when the day turns (useVisibleDay).
export function DayDivider({ day }: { day: number }): ReactNode {
  const name = dayName(day)
  return (
    <div className="day-divider" role="separator" aria-label={name}>
      <span>{name}</span>
    </div>
  )
}
