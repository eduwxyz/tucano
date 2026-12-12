import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { readSession, writeSession } from '../session'
import { getState, openDialog, shortcut, toggleFavorite, useStore } from '../store'
import { ActivityButton } from './Activity'
import { ChatTabs } from './ChatTabs'
import { Icon } from './ui'

export function useLayout(ready: boolean, mac: boolean) {
  const [collapsed, collapse] = useState(false)
  const [focus, concentrate] = useState(false)
  const [density, resize] = useState('normal')
  const [peek, show] = useState(false)
  const panel = useStore((s) => !!s.panel)
  const [small, fit] = useState(() => window.innerWidth < 1160)
  const auto = small && panel
  useEffect(() => {
    if (!ready) return
    collapse(readSession('sidebar') === 'rail')
    const value = readSession('density')
    if (value === 'compact' || value === 'roomy') resize(value)
  }, [ready])
  useEffect(() => {
    const measure = (): void => fit(window.innerWidth < 1160)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  useEffect(() => show(false), [auto, focus])
  const toggle = (): void => {
    if (auto || focus) show(!peek)
    else {
      collapse(!collapsed)
      writeSession('sidebar', collapsed ? '' : 'rail')
    }
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if (peek && e.key === 'Escape') {
        show(false)
        e.preventDefault()
        return
      }
      if (!ready || getState().dialog || !e.shiftKey || e.altKey || !(mac ? e.metaKey : e.ctrlKey)) return
      if (e.code === 'KeyB') toggle()
      else if (e.code === 'KeyF') concentrate(!focus)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  return {
    rail: collapsed || auto, focus, peek, density, toggle,
    hide: () => show(false),
    concentrate: () => concentrate(!focus),
    resize: (value: string) => { resize(value); writeSession('density', value) }
  }
}

export function DesktopBar({ layout }: { layout: ReturnType<typeof useLayout> }): ReactNode {
  const platform = useStore((s) => s.platform)
  const id = useStore((s) => s.view?.kind === 'conversation' ? s.view.id : undefined)
  const pinned = useStore((s) => !!id && s.favorites.includes(id))
  const bar = layout.peek || (!layout.rail && !layout.focus) ? L('ui.desktop.collapse') : L('ui.desktop.expand')
  const focus = layout.focus ? L('ui.desktop.leaveFocus') : L('ui.desktop.focus')
  return (
    <div className="desktop-bar">
      <button className="icon-btn" aria-label={bar} title={bar + ' · ' + shortcut(platform, 'Shift+B')} onClick={layout.toggle}><Icon name="panel" size={16} /></button>
      <button className="desk-search" onClick={() => openDialog({ kind: 'search' })}>
        <Icon name="search" size={14} /> {L('ui.dialogs.goTo')} <kbd>{shortcut(platform, 'K')}</kbd>
      </button>
      {id && <>
        <button className="icon-btn" aria-pressed={pinned} title={pinned ? L('ui.desktop.unpin') : L('ui.desktop.pin')} onClick={() => toggleFavorite(id)}><Icon name="star" size={15} /></button>
        <button className="icon-btn" title={L('ui.desktop.find') + ' · ' + shortcut(platform, 'F')} onClick={() => openDialog({ kind: 'search', conversationId: id })}><Icon name="search" size={15} /></button>
      </>}
      <ChatTabs />
      <ActivityButton />
      <button className="icon-btn" title={L('ui.desktop.keys')} onClick={() => openDialog({ kind: 'shortcuts' })}><Icon name="keyboard" size={16} /></button>
      <select aria-label={L('ui.desktop.density')} title={L('ui.desktop.density')} value={layout.density} onChange={(e) => layout.resize(e.target.value)}>
        <option value="compact">{L('ui.desktop.compact')}</option>
        <option value="normal">{L('ui.desktop.normal')}</option>
        <option value="roomy">{L('ui.desktop.roomy')}</option>
      </select>
      <button className="icon-btn" aria-label={focus} title={focus + ' · ' + shortcut(platform, 'Shift+F')} aria-pressed={layout.focus} onClick={layout.concentrate}>
        <Icon name={layout.focus ? 'shrink' : 'expand'} size={15} />
      </button>
    </div>
  )
}
