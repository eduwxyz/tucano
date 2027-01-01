// linkedom keeps no focus, and a key does nothing in it by itself. Here is what a browser does with both, for the tests
// that use a page from the keyboard: what has the focus, the events as it goes from one to another, where Tab stops,
// and the click that Space and Enter are on a button.
import type { parseHTML } from 'linkedom'
import { act } from 'react'

const TAKES = ':is(a[href], button, input, select, textarea, [tabindex]):not(:disabled)'

type Held = Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'shiftKey', boolean>>

export interface Keyboard {
  // What has the focus, or the body when nothing does.
  active: () => Element
  focus: (el: Element | undefined) => Promise<void>
  // Whether the page took the key for itself.
  press: (key: string, held?: Held) => Promise<boolean>
}

export const keyboardOf = ({ document, window }: Pick<ReturnType<typeof parseHTML>, 'document' | 'window'>): Keyboard => {
  let focused: Element | undefined
  const active = (): Element => (focused?.isConnected === true && focused.matches(TAKES) ? focused : document.body)
  const tell = (el: Element, type: string, relatedTarget: Element): void => {
    if (el !== document.body) {
      el.dispatchEvent(
        Object.assign(new window.Event(type, { bubbles: true }), {
          relatedTarget: relatedTarget === document.body ? null : relatedTarget
        })
      )
    }
  }
  const move = (to: Element): void => {
    const from = active()
    if (to === from || !(to === document.body || to.matches(TAKES))) {
      return
    }
    focused = to
    tell(from, 'focusout', to)
    tell(to, 'focusin', from)
  }
  Object.assign(window.HTMLElement.prototype, {
    focus(this: Element) {
      move(this)
    }
  })
  Object.defineProperty(document, 'activeElement', {
    configurable: true,
    get: active
  })

  const nextStop = (back: boolean): Element => {
    const here = active()
    const stops = [...document.querySelectorAll('*')].filter((el) => el === here || (el.matches(TAKES) && el.getAttribute('tabindex') !== '-1' && el.closest('[hidden]') === null))
    return stops[stops.indexOf(here) + (back ? -1 : 1)] ?? document.body
  }
  const press = async (key: string, held: Held = {}): Promise<boolean> => {
    const event = Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), { altKey: false, ctrlKey: false, key, metaKey: false, shiftKey: false }, held)
    await act(async () => {
      const here = active()
      here.dispatchEvent(event)
      if (event.defaultPrevented) {
        return
      }
      if (key === 'Tab') {
        move(nextStop(held.shiftKey === true))
      } else if ((key === ' ' || key === 'Enter') && here.matches('button')) {
        here.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }))
      }
    })
    return event.defaultPrevented
  }
  return {
    active,
    focus: async (el) => {
      await act(async () => {
        move(el ?? document.body)
      })
    },
    press
  }
}
