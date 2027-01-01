// The keyboard, once what is beside a conversation (a thread, a file, who is in it) closes with the keyboard in it: the
// browser would leave it nowhere, and what is typed next would be lost.
import { flushSync } from 'react-dom'
import { touchScreen } from './components/Attachments'

const BESIDE = '.side-panel, .in-room'
const FIELD = '.split > .conversation .composer textarea'

// The key that closed it, while it is still down, isn't for the field: Enter would send what was left written there.
const dropHeldKey = (): void => {
  const drop = (e: KeyboardEvent): void => {
    if (!e.repeat) return window.removeEventListener('keydown', drop, true)
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  window.addEventListener('keydown', drop, true)
}

// `click`: the press on its button, whose `detail` is 0 when it came from the keyboard. Without one, it's Esc. The mouse
// leaves the focus as it was.
export const closeBeside = (close: () => void, click?: { detail: number }): void => {
  if ((click?.detail ?? 0) > 0 || !document.activeElement?.closest(BESIDE)) return close()
  // Drawn at once: over the whole page, it hides the conversation until it is gone.
  flushSync(close)
  // The thread under a file comes back and takes the keyboard itself. On a tablet, the field would raise the one on the screen.
  if (document.activeElement !== document.body || touchScreen()) return
  dropHeldKey()
  document.querySelector<HTMLElement>(FIELD)?.focus({ preventScroll: true })
}
