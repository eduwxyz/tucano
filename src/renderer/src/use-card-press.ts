import { useRef } from 'react'
import type { MouseEventHandler, PointerEventHandler } from 'react'

// How far the pointer may go in a press before it is a drag.
export const PRESS_SLACK = 5

interface Press {
  card: string
  // Whether the card opens if it moved meanwhile: the pointer stood still, and not
  // on one of its buttons or on what is around them.
  opens: boolean
  x: number
  y: number
}

const cardIn = (place: EventTarget): string | undefined =>
  place instanceof Element ? place.closest<HTMLElement>('[data-card]')?.dataset.card : undefined
// The card may be drawn anew by now, in another column, or be gone from the board.
const openIn = (board: Element, { card, opens }: Press): void => {
  if (opens) {
    ;[...board.querySelectorAll<HTMLElement>('[data-card]')].find((el) => el.dataset.card === card)?.click()
  }
}

// A press on a card is for the card it began on. The cards move by themselves as
// the agents work, so by the time the button is up another one may be under a
// pointer that stood still. With a mouse, the browser then gives the click to what
// both are in, where nobody hears it, and gives none at all when the first was drawn
// in another place. With a finger, it may give it to the other card.
//
// A press on a button is lost instead: the same button may ask for something else by
// then, which nobody has read, and so may the one that came in its place.
export const useCardPress = (): {
  // For the element that has the cards.
  presses: {
    onClickCapture: MouseEventHandler
    onPointerDownCapture: PointerEventHandler
    onPointerUpCapture: PointerEventHandler
  }
} => {
  const began = useRef<Press | null>(null)
  return {
    presses: {
      onClickCapture: (event) => {
        const from = began.current
        began.current = null
        // `detail` is 0 for a click that Enter, Space or the code makes.
        if (from !== null && event.detail !== 0 && cardIn(event.target) !== from.card) {
          event.stopPropagation()
          openIn(event.currentTarget, from)
        }
      },
      onPointerDownCapture: ({ button, clientX, clientY, ctrlKey, target }) => {
        const card = cardIn(target)
        began.current =
          // With Ctrl, a Mac takes the press for one of the other button.
          button === 0 && !ctrlKey && card !== undefined && target instanceof Element
            ? {
                card,
                opens: target.closest('button, a, .bd-acts, .bd-close-actions') === null,
                x: clientX,
                y: clientY
              }
            : null
      },
      onPointerUpCapture: ({ clientX, clientY, currentTarget, pointerType }) => {
        const from = began.current
        if (from === null) return
        from.opens &&= Math.hypot(clientX - from.x, clientY - from.y) < PRESS_SLACK
        // A mouse's click, if there is one, comes before this does. That of a finger
        // or a pen comes later.
        if (pointerType === 'mouse') {
          setTimeout(() => {
            if (began.current === from) {
              began.current = null
              openIn(currentTarget, from)
            }
          }, 0)
        }
      }
    }
  }
}
