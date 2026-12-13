// Back and forward the way other apps do it, next to ⌘[ / ⌘] (Ctrl+[ / Ctrl+] off a Mac):
// Alt+← and Alt+→ on Windows and Linux, and the mouse's side buttons everywhere. Not ⌥← on a
// Mac: there it walks a word in the text being written.
export type NavStep = 'back' | 'forward'

type Keys = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>

export function navKey(e: Keys, mac: boolean): NavStep | null {
  if (mac || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null
  return e.key === 'ArrowLeft' ? 'back' : e.key === 'ArrowRight' ? 'forward' : null
}

// The mouse's side buttons: 3 is back, 4 is forward.
export const navButton = (button: number): NavStep | null => (button === 3 ? 'back' : button === 4 ? 'forward' : null)

// A mouse whose side buttons play the Mac's page swipe instead of a click — Logi Options+ maps
// them to OSX_GESTURE_BACK and OSX_GESTURE_FORWARD, and no window ever sees a button: the window's
// gesture arrives in main and comes here (src/main/index.ts). Left is back, right is forward; up
// and down are the trackpad's other gestures, which are nobody's step.
export const navSwipe = (direction: string): NavStep | null => (direction === 'left' ? 'back' : direction === 'right' ? 'forward' : null)

// What the ← and → buttons say they answer to.
export const navHint = (mac: boolean, step: NavStep): string =>
  mac ? (step === 'back' ? '⌘[' : '⌘]') : step === 'back' ? 'Alt+←' : 'Alt+→'
