// Back and forward like other apps: Alt+← / Alt+→ on Windows and Linux, the mouse's side buttons and
// the Mac's page swipe (a mouse playing it, Logi Options+) everywhere.
import { describe, expect, it } from 'vitest'
import { navButton, navHint, navKey, navSwipe } from '../src/renderer/src/nav-keys'

const key = (k: string, mods: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({
  key: k,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods
})

describe('navKey', () => {
  it('Alt+← goes back and Alt+→ forward off a Mac', () => {
    expect(navKey(key('ArrowLeft', { altKey: true }), false)).toBe('back')
    expect(navKey(key('ArrowRight', { altKey: true }), false)).toBe('forward')
  })

  it('leaves ⌥← / ⌥→ to the text on a Mac', () => {
    expect(navKey(key('ArrowLeft', { altKey: true }), true)).toBeNull()
    expect(navKey(key('ArrowRight', { altKey: true }), true)).toBeNull()
  })

  it('answers only to Alt alone with an arrow', () => {
    expect(navKey(key('ArrowLeft'), false)).toBeNull()
    expect(navKey(key('ArrowLeft', { altKey: true, shiftKey: true }), false)).toBeNull()
    expect(navKey(key('ArrowLeft', { altKey: true, ctrlKey: true }), false)).toBeNull()
    expect(navKey(key('ArrowUp', { altKey: true }), false)).toBeNull()
  })
})

describe('navButton', () => {
  it('reads the side buttons and nothing else', () => {
    expect(navButton(3)).toBe('back')
    expect(navButton(4)).toBe('forward')
    expect(navButton(0)).toBeNull()
    expect(navButton(2)).toBeNull()
  })
})

describe('navSwipe', () => {
  it('reads the page swipe a Mac mouse plays: left is back, right is forward', () => {
    expect(navSwipe('left')).toBe('back')
    expect(navSwipe('right')).toBe('forward')
  })

  it('leaves the trackpad\'s other gestures alone', () => {
    expect(navSwipe('up')).toBeNull()
    expect(navSwipe('down')).toBeNull()
    expect(navSwipe('')).toBeNull()
  })
})

describe('navHint', () => {
  it('shows the way each system goes back', () => {
    expect(navHint(true, 'back')).toBe('⌘[')
    expect(navHint(false, 'back')).toBe('Alt+←')
    expect(navHint(false, 'forward')).toBe('Alt+→')
  })
})
