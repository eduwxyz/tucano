import type { MouseEvent } from 'react'

// The second click of a double click lands on whatever took the place of what the first one pressed: the button that
// answers "are you sure?", or the next item of a list whose first one just left. It would answer that one, unread.
export const isRepeat = (event: MouseEvent): boolean => event.detail > 1

// An answer that takes only a click of its own. Enter and Space give no count, so they always answer.
export const ownClick =
  (act: () => void) =>
  (event: MouseEvent): void => {
    if (!isRepeat(event)) act()
  }
