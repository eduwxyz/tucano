// Esc closes one thing each time it is pressed. Held down a little longer, the
// browser goes on saying it, and by then what it closed is gone, with whoever heard
// it there: it would close what was behind too, such as the page that a question was
// asked over, or clear the search that has the focus again. So nobody here hears the
// rest of a press. One pressed again is heard, also when it was let go in another
// program and the page never knew.
//
// On a Mac, the Esc that gives up on an accent is said twice, though pressed once: to
// what is being composed, and then as any other Esc, at the very same time. The first
// is the keyboard's, for the field to leave alone. The second is for nobody.
//
// It has to be the first on the page to hear a key. A window (Modal), a sheet and a
// thread pay no heed to a repeated Esc either, each on its own. A page inside this
// one (a frame) hears its own keys. Nothing in the app needs the repeats; what comes
// to need them, such as a terminal, has to be left out here.
export const hearEscOnce = (): void => {
  let gaveUpAt: number | undefined
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return
      if (event.repeat || event.timeStamp === gaveUpAt) {
        event.preventDefault()
        event.stopImmediatePropagation()
      } else if (event.isComposing) {
        gaveUpAt = event.timeStamp
      }
    },
    true
  )
}
