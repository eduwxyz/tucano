// Esc held down, or the second Esc a Mac says when an accent is given up on, closes nothing more.
import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import { hearEscOnce } from '../src/renderer/src/held-esc'

const { window, document } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, { window, document })

const esc = (repeat = false): Event => Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), { key: 'Escape', repeat, isComposing: false, timeStamp: repeat ? 2 : 1 })

describe('Esc heard once', () => {
  it('lets the first Esc through, and stops the ones that follow while it is held', () => {
    hearEscOnce()
    const heard: boolean[] = []
    window.addEventListener('keydown', (e) => {
      if ((e as Event & { key?: string }).key === 'Escape') heard.push(!!(e as Event & { repeat?: boolean }).repeat)
    })
    window.dispatchEvent(esc())
    window.dispatchEvent(esc(true))
    expect(heard).toEqual([false])
  })
})
