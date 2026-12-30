import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { readSession, writeSession } from '../session'
import { getState, shortcut, useStore } from '../store'
import { used } from '../usage'
import { Icon } from './ui'

// The B and the F of ⌘⇧B and ⌘⇧F (with Ctrl off a Mac), by what the key writes: on a Dvorak, a Colemak or a Turkish F
// keyboard, their places on an American one are other letters'. Those places still count where the key writes no Latin
// letter, as on a keyboard without a B or an F: a Russian one has И and А there, and an Arabic one can have a bracket.
const LATIN = /^\p{Script=Latin}$/u
const asksFor = (e: KeyboardEvent, letter: 'B' | 'F'): boolean =>
  LATIN.test(e.key) ? e.key.toUpperCase() === letter : e.code === `Key${letter}`

export type Density = 'compact' | 'normal' | 'roomy'

export interface DesktopLayout {
  collapsed: boolean
  focus: boolean
  peek: boolean
  density: Density
  toggle: () => void
  hide: () => void
  concentrate: () => void
  resize: (value: Density) => void
}

const LayoutContext = createContext<DesktopLayout | null>(null)
export const DesktopLayoutProvider = LayoutContext.Provider
export const useDesktopLayout = (): DesktopLayout | null => useContext(LayoutContext)

export function useLayout(ready: boolean, mac: boolean): DesktopLayout {
  const [manual, setManual] = useState(false)
  const [focus, concentrate] = useState(false)
  const [density, resize] = useState<Density>('normal')
  const [peek, show] = useState(false)
  const panel = useStore((s) => !!s.panel)
  const [small, fit] = useState(() => window.innerWidth < 1160)
  const auto = small && panel

  useEffect(() => {
    if (!ready) return
    const saved = readSession('sidebar')
    setManual(saved === 'hidden' || saved === 'rail')
    const value = readSession('density')
    resize(value === 'compact' || value === 'roomy' ? value : 'normal')
  }, [ready])

  useEffect(() => {
    const measure = (): void => fit(window.innerWidth < 1160)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  useEffect(() => show(false), [auto, focus])

  const stateRef = useRef({ ready, mac, manual, focus, peek, auto })
  stateRef.current = { ready, mac, manual, focus, peek, auto }

  const toggle = (): void => {
    const s = stateRef.current
    if (s.auto || s.focus) show((p) => !p)
    else {
      const next = !s.manual
      used(next ? 'sidebar_hide' : 'sidebar_show')
      setManual(next)
      writeSession('sidebar', next ? 'hidden' : '')
    }
  }

  // Capture phase so Esc over a peeking sidebar closes ONLY the sidebar,
  // never leaking through to close an open thread panel underneath.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = stateRef.current
      if (s.peek && e.key === 'Escape' && !e.isComposing) {
        if (document.querySelector('.modal, .menu, .mention-menu, .lightbox')) return
        show(false)
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (!s.ready || getState().dialog || !e.shiftKey || e.altKey || !(s.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return
      // Held down, each acts once. The repeats are the app's too: the browser has shortcuts of its own there.
      if (asksFor(e, 'B')) {
        if (!e.repeat) toggle()
      } else if (asksFor(e, 'F')) {
        if (!e.repeat) (used('focus_mode'), concentrate((f) => !f))
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return {
    collapsed: manual || auto,
    focus,
    peek,
    density,
    toggle,
    hide: () => show(false),
    concentrate: () => (used('focus_mode'), concentrate((f) => !f)),
    resize: (value: Density) => {
      resize(value)
      writeSession('density', value === 'normal' ? '' : value)
    }
  }
}

// Subtle floating corner controls shown ONLY on non-conversation pages (which have no .topbar)
// when the sidebar is collapsed or focus mode is active.
export function DesktopCornerControls(): ReactNode {
  const layout = useDesktopLayout()
  const platform = useStore((s) => s.platform)
  if (!layout || (!layout.collapsed && !layout.focus)) return null
  return (
    <div className="desk-corner" role="toolbar" aria-label={L('ui.desktop.expand')}>
      <button
        className="icon-btn"
        aria-label={layout.peek ? L('ui.desktop.collapse') : L('ui.desktop.expand')}
        title={`${layout.peek ? L('ui.desktop.collapse') : L('ui.desktop.expand')} · ${shortcut(platform, 'Shift+B')}`}
        onClick={layout.toggle}
      >
        <Icon name="panel" size={16} />
      </button>
      {layout.focus && (
        <button
          className="icon-btn is-active"
          aria-label={L('ui.desktop.leaveFocus')}
          aria-pressed="true"
          title={`${L('ui.desktop.leaveFocus')} · ${shortcut(platform, 'Shift+F')}`}
          onClick={layout.concentrate}
        >
          <Icon name="shrink" size={15} />
        </button>
      )}
    </div>
  )
}
