// When a panel from tucano.sh shows (core/panels.ts picks which): to the owner, one at a time and only in a quiet
// moment, never while something waits for them, while they write, or with another window open.
import { useEffect, useState, type ReactNode } from 'react'
import { lang } from '../../../shared/lang'
import type { PanelScreen, PanelView } from '../../../shared/panels'
import { call } from '../rpc'
import { useSkin } from '../skin'
import { amOwner, navigate, openExternal, setTab, toast, useStore } from '../store'
import { openedWindow } from '../usage'
import { openFeedback } from './Feedback'
import { PanelCard, type PanelDeeds } from './PanelCard'

export const PANEL_FIRST_MS = 20_000 // the app just opened: whoever opened it came to do something
export const PANEL_ASK_MS = 60_000
const QUIET_MS = 2_000
const BUSY = '.modal, .lightbox, .search, .coach__card, [role="dialog"], .panel-card, .approval--pending, .ask--answer'

export const quietNow = (): boolean => {
  if (document.hidden || !document.hasFocus() || document.querySelector(BUSY)) return false
  const at = document.activeElement
  const writing = at?.matches('textarea, input, [contenteditable]') ? ((at as HTMLTextAreaElement).value ?? at.textContent) : ''
  return !writing?.trim()
}

const settings = (tab: string): void => {
  setTab('settings', tab)
  navigate({ kind: 'settings' })
}
const SCREEN: Record<PanelScreen, () => void> = {
  phone: () => settings('conexoes'),
  servers: () => settings('conexoes'),
  models: () => settings('modelos'),
  appearance: () => settings('geral'),
  updates: () => settings('workspace'),
  connectors: () => navigate({ kind: 'connectors' }),
  routines: () => navigate({ kind: 'routines' }),
  skills: () => navigate({ kind: 'skills' }),
  store: () => navigate({ kind: 'store' }),
  feedback: () => void openFeedback()
}

export function Panels(): ReactNode {
  const on = useStore((s) => s.ready && amOwner(s) && s.settings.onboarding?.done !== false && s.settings.surveys !== false)
  const [panel, setPanel] = useState<PanelView | null>(null)
  const open = !!panel
  useEffect(() => {
    if (!on || open) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const later = (f: () => void, ms: number): void => void (timer = setTimeout(f, ms))
    const ask = (): void => {
      if (document.hidden) return later(ask, PANEL_ASK_MS)
      call('panel', { lang: lang() }).then(
        (p) => live && (p ? show(p) : later(ask, PANEL_ASK_MS)),
        () => live && later(ask, PANEL_ASK_MS)
      )
    }
    // Ready, it waits for its moment, and is asked for again if that takes long: what it was for may be over.
    const show = (p: PanelView, tries = 0): void => {
      if (quietNow()) return setPanel(p)
      later(() => (tries * QUIET_MS >= PANEL_ASK_MS ? ask() : show(p, tries + 1)), QUIET_MS)
    }
    later(ask, PANEL_FIRST_MS)
    return () => ((live = false), clearTimeout(timer))
  }, [on, open])
  return on && panel ? <Shown key={panel.id} panel={panel} onClose={() => setPanel(null)} /> : null
}

function Shown({ panel, onClose }: { panel: PanelView; onClose: () => void }): ReactNode {
  const skin = useSkin()
  const { id } = panel
  const tell = (what: 'shown' | 'finished' | 'closed'): void => void call('panelWent', { id, what }).catch(() => {})
  useEffect(() => {
    tell('shown')
    const closed = openedWindow('panel')
    return () => closed(true)
  }, [])
  const deeds: PanelDeeds = {
    answer: (step, value) => void call('answerPanel', { id, step, value, lang: lang() }).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e))),
    open: openExternal,
    screen: (s) => SCREEN[s](),
    close: (finished) => (tell(finished ? 'finished' : 'closed'), onClose())
  }
  const centered = panel.place === 'center'
  useEffect(() => {
    if (!centered) return
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      deeds.close(false)
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [centered])
  const card = <PanelCard panel={panel} skin={skin} deeds={deeds} />
  return centered ? <div className="panel-shade">{card}</div> : card
}
