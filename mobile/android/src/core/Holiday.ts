// Match shared/holiday.ts using the phone's local calendar.
export function holidayOn(date: Date, enabled = true): boolean {
  return enabled && (date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6))
}
