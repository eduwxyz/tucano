// What had the focus as the key was pressed: null once it is let go, and undefined
// until either happens with the window open. A repeat before that is of a press
// older than the window.
type Pressed = Element | null | undefined

// Whether an Enter held down since then may still act. Not one older than the
// window. Never on a button: it would press the one that has the focus by now,
// which may be the answer to a question. Nor on what got the focus since: a field
// would send its form. In a longer text it only writes lines.
const enterGoesOn = (pressed: Pressed): boolean => {
  const here = document.activeElement
  return pressed !== undefined && here?.matches('button') !== true && (here === pressed || here?.matches('textarea') === true)
}

// The same of a Space. It goes on where it was pressed, and writes in any field:
// anywhere else, it would press what has the focus by now as it is let go.
const WRITES = 'textarea, input:not([type="checkbox"], [type="radio"]), [contenteditable]'
const spaceGoesOn = (pressed: Pressed): boolean => {
  const here = document.activeElement
  return here !== null && (here === pressed || here.matches(WRITES))
}

// Follows a key from when something opens, and returns what to call as it closes.
// One still held down at either moment would act on what has the focus by now: as
// it opens, a field, which would send it before anything is typed, or a button,
// which may answer for the person; as it closes, as a rule what opened it, which
// would open it again. Until it is let go, it does nothing. Nor does it go from
// one step of a window to the next.
const follow = (key: string, goesOn: (pressed: Pressed) => boolean): (() => void) => {
  let pressed: Pressed
  let isDown = false
  let isClosed = false
  const stop = (): void => {
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('keyup', onKey, true)
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.isComposing) {
      // Someone is typing by now. The Enter that ends a character may come
      // without its name, and then repeat with it.
      pressed = document.activeElement
    }
    if (event.key !== key) return
    isDown = event.type === 'keydown'
    if (event.repeat && (isClosed || !goesOn(pressed))) {
      event.preventDefault()
      // Nor does it get to the page: a message field sends its draft with Enter.
      event.stopPropagation()
      return
    }
    pressed = isDown ? document.activeElement : null
    if (isClosed) {
      // Let go, or pressed again after it was let go in another program.
      stop()
    }
  }
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', onKey, true)
  return () => {
    isClosed = true
    if (!isDown) stop()
  }
}

// For a window (Modal), a sheet (useSheetFocus), a menu and the searches ("Go to"
// and the wiki's).
export const followEnter = (): (() => void) => follow('Enter', enterGoesOn)

// For a window. A button opens one as Space is let go, but a list picks (Select),
// and a card opens, as it goes down.
export const followSpace = (): (() => void) => follow(' ', spaceGoesOn)
