import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { readSession, writeSession } from '../session'
import { getState, shortcut, useStore } from '../store'
import { Icon } from './ui'

export type Density = 'compact' | 'normal' | 'roomy'

export interface DesktopLayout {
  rail: boolean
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
  const [collapsed, collapse] = useState(false)
  const [focus, concentrate] = useState(false)
  const [density, resize] = useState<Density>('normal')
  const [peek, show] = useState(false)
  const panel = useStore((s) => !!s.panel)
  const [small, fit] = useState(() => window.innerWidth < 1160)
  const auto = small && panel

  useEffect(() => {
    if (!ready) return
    collapse(readSession('sidebar') === 'rail')
    const value = readSession('density')
    resize(value === 'compact' || value === 'roomy' ? value : 'normal')
  }, [ready])

  useEffect(() => {
    const measure = (): void => fit(window.innerWidth < 1160)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  useEffect(() => show(false), [auto, focus])

  const stateRef = useRef({ ready, mac, collapsed, focus, peek, auto })
  stateRef.current = { ready, mac, collapsed, focus, peek, auto }

  const toggle = (): void => {
    const s = stateRef.current
    if (s.auto || s.focus) show((p) => !p)
    else {
      const next = !s.collapsed
      collapse(next)
      writeSession('sidebar', next ? 'rail' : '')
    }
  }

  // Capture phase so Esc over a peeking sidebar closes ONLY the sidebar,
  // never leaking through to close an open thread panel underneath.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = stateRef.current
      if (s.peek && e.key === 'Escape') {
        if (document.querySelector('.modal, .menu, .mention-menu, .lightbox')) return
        show(false)
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (!s.ready || getState().dialog || !e.shiftKey || e.altKey || !(s.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return
      if (e.code === 'KeyB') toggle()
      else if (e.code === 'KeyF') concentrate((f) => !f)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return {
    rail: collapsed || auto,
    focus,
    peek,
    density,
    toggle,
    hide: () => show(false),
    concentrate: () => concentrate((f) => !f),
    resize: (value: Density) => {
      resize(value)
      writeSession('density', value === 'normal' ? '' : value)
    }
  }
}

// Floating controls shown ONLY in focus mode on non-conversation pages (which have no .topbar).
export function DesktopFocusOverlay(): ReactNode {
  const layout = useDesktopLayout()
  const platform = useStore((s) => s.platform)
  if (!layout?.focus) return null
  return (
    <div className="focus-pill" role="toolbar" aria-label={L('ui.desktop.focus')}>
      <button
        className="icon-btn"
        aria-label={L('ui.desktop.expand')}
        title={`${L('ui.desktop.expand')} · ${shortcut(platform, 'Shift+B')}`}
        onClick={layout.toggle}
      >
        <Icon name="panel" size={15} />
      </button>
      <button
        className="icon-btn"
        aria-label={L('ui.desktop.leaveFocus')}
        aria-pressed="true"
        title={`${L('ui.desktop.leaveFocus')} · ${shortcut(platform, 'Shift+F')}`}
        onClick={layout.concentrate}
      >
        <Icon name="shrink" size={15} />
      </button>
    </div>
  )
}
