import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { L, tagOf } from '../../shared/lang'
import { Snowfall, useHoliday } from './components/Holiday'
import { EmailBanner } from './components/EmailBanner'
import { completoStart, getState, goBack, goForward, leaveFor, isLeve, LEVE_KINDS, navigate, openDialog, setNav, useStore, type View } from './store'
import { LeveApp } from './components/leve/Leve'
import { navButton, navKey, navSwipe, type NavStep } from './nav-keys'
import { DesktopCornerControls, DesktopLayoutProvider, useLayout } from './components/DesktopBar'
import { Sidebar } from './components/Sidebar'
import { SidebarResize } from './components/SidebarResize'
import { ConversationView } from './components/Conversation'
import { Lightbox } from './components/Lightbox'
import { ImageMenu } from './components/ImageMenu'
import { AgentPage, AgentWindow, ApprovalsPage } from './components/Pages'
import { SettingsWindow } from './components/Settings'
import { ConnectorsWindow } from './components/Connectors'
import { VaultPage } from './components/Vault'
import { UsagePage } from './components/Usage'
import { MissionsPage } from './components/Missions'
import { StorePage } from './components/store/Store'
import { RoutinesPage } from './components/Routines'
import { WikiView } from './components/Wiki'
import { Onboarding } from './components/Onboarding'
import { Intro } from './components/Intro'
import { MiniAppPage, MiniAppsPage } from './components/MiniApp'
import { Hub, hubTab } from './components/Hubs'
import { CoachLayer } from './components/Coach'
import { Dialogs } from './components/Dialogs'
import { AgentCardLayer } from './components/AgentCard'
import { LooksWindow } from './components/Looks'
import { WhatsNew } from './components/Update'
import { UsageInvite } from './components/UsageSetting'
import { Panels } from './components/Panels'
import { startUsage } from './usage'
import { CoreDown, Toasts } from './components/Toast'
import { BOOT_SLOW_MS, bootScreen } from '../../shared/boot-screen'
import { ScreenGuard } from './components/ScreenGuard'
import { Icon } from './components/ui'
import { NameModal } from './components/People'
import { InviteDialogs, JoinedNotice } from './components/InviteFlow'
import { useSkin } from './skin'
import { paintOmarchy, useOmarchy } from './omarchy'

const BoardPage = lazy(() => import('./components/Board').then((m) => ({ default: m.BoardPage })))
const OrgPage = lazy(() => import('./components/OrgChart').then((m) => ({ default: m.OrgPage })))
const ReportPage = lazy(() => import('./components/Report').then((m) => ({ default: m.ReportPage })))
const SkillsPage = lazy(() => import('./components/Skills').then((m) => ({ default: m.SkillsPage })))
const MemoryPage = lazy(() => import('./components/Memory').then((m) => ({ default: m.MemoryPage })))
const DocumentsView = lazy(() => import('./components/docs/Documents').then((m) => ({ default: m.DocumentsView })))

const WINDOWED: View['kind'][] = ['connectors', 'settings', 'agent']

export function App(): ReactNode {
  const at = useStore((s) => s.view)
  // Conectores, Configurações and an agent's page open over the screen they were called from, which stays as it was
  // under them (its draft, its scroll). Conectores closes to the window it was opened from, if it was one.
  const under = useRef<View | null>(null)
  const before = useRef<View | null>(null)
  if (at && !WINDOWED.includes(at.kind)) under.current = at
  if (at && at.kind !== 'connectors') before.current = at
  const leve = useStore(isLeve)
  const window_ = !leve && at && WINDOWED.includes(at.kind) ? at : null
  const view = window_ ? (under.current ?? completoStart(getState())) : at
  const home = useStore((s) => completoStart(s))
  const atHome = home.kind === view?.kind && (home.kind !== 'conversation' || (view.kind === 'conversation' && home.id === view.id))
  const theme = useStore((s) => s.settings.theme)
  const language = useStore((s) => s.settings.language)
  const intro = useStore((s) => s.ready && s.settings.onboarding?.done === false)
  // A server's page in the desktop app on a Mac: the window's buttons are over it, as over the app's own.
  const mac = useStore((s) => s.platform === 'mac') || window.tucano?.places?.os === 'darwin'
  const navOpen = useStore((s) => s.navOpen)
  const tab = hubTab(view)
  const omarchy = useOmarchy()
  const layout = useLayout(!!view && !intro && !leve, mac)
  useEffect(startUsage, [])
  useEffect(() => { layout.hide() }, [view])
  // A Leve screen left in the history (or the address) after switching to Completo: its first channel.
  const leveOnly = !leve && !!view && LEVE_KINDS.includes(view.kind)
  useEffect(() => {
    if (leveOnly) navigate(completoStart(getState()))
  }, [leveOnly])

  useEffect(() => {
    document.documentElement.lang = tagOf(language)
  }, [language])

  useEffect(() => {
    document.documentElement.dataset['os'] = mac ? 'mac' : 'other'
  }, [mac])

  useEffect(() => paintOmarchy(omarchy, theme), [omarchy, theme])

  // The look (skins.css) is Completo's: the introduction and Leve have their own. Before the first frame is painted.
  const skin = useSkin()
  useLayoutEffect(() => {
    if (intro || leve) delete document.documentElement.dataset['skin']
    else document.documentElement.dataset['skin'] = skin ?? 'desktop'
  }, [skin, intro, leve])

  // Christmas: the hat and the red come from styles.css under this mark.
  const holiday = useHoliday()
  useEffect(() => {
    if (holiday) document.documentElement.dataset['holiday'] = 'natal'
    else delete document.documentElement.dataset['holiday']
  }, [holiday])

  // ⌘K go anywhere · ⌘N new channel · ⌘1–9 the channels in order · ⌘, settings · ⌘[ back · ⌘] forward (Ctrl off a Mac)
  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Tab' && !intro) {
        const s = getState()
        if (s.dialog || isLeve(s)) return
        const ids = s.recents.filter((id) => s.conversations.some((c) => c.id === id && !c.archived))
        if (ids.length < 2) return
        e.preventDefault()
        const active = s.view?.kind === 'conversation' ? s.view.id : undefined
        const i = active ? ids.indexOf(active) : -1
        navigate({ kind: 'conversation', id: ids[(i + (e.shiftKey ? -1 : 1) + ids.length) % ids.length]! })
        return
      }
      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
      if (!mod || e.altKey || intro) return
      const s = getState()
      const channel = /^[1-9]$/.test(e.key) && document.querySelectorAll<HTMLButtonElement>('.channel-row .nav-item')[Number(e.key) - 1]
      if (e.code === 'Slash' && !e.shiftKey && !isLeve(s)) openDialog(s.dialog?.kind === 'shortcuts' ? null : { kind: 'shortcuts' })
      else if (e.key.toLowerCase() === 'f' && !e.shiftKey && s.view?.kind === 'conversation' && !s.dialog) openDialog({ kind: 'search', conversationId: s.view.id })
      else if (e.key === 'k') openDialog(s.dialog?.kind === 'search' ? null : { kind: 'search' })
      else if (e.key === 'n' && !e.shiftKey && !isLeve(s)) openDialog({ kind: 'new-channel' })
      else if (e.key === ',') navigate({ kind: 'settings' })
      else if (e.key === '[') goBack()
      else if (e.key === ']') goForward()
      else if (channel && !isLeve(s)) channel.click()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [intro, mac])

  // Alt+← / Alt+→ off a Mac, the mouse's side buttons and a Mac's page swipe: back and forward too (nav-keys.ts).
  useEffect(() => {
    const move = (what: NavStep | null): void => {
      if (!what || intro) return
      if (what === 'back') goBack()
      else goForward()
    }
    const go = (what: NavStep | null, e: Event): void => {
      if (!what) return
      e.preventDefault()
      move(what)
    }
    const keys = (e: KeyboardEvent): void => go(navKey(e, mac), e)
    // On mouseup, where a browser would otherwise leave the page for the one before it.
    const buttons = (e: MouseEvent): void => go(navButton(e.button), e)
    window.addEventListener('keydown', keys)
    window.addEventListener('mouseup', buttons)
    // A Mac's page swipe — a mouse whose side buttons play it (Logi Options+) is one — is no click:
    // main hears the window's gesture and sends the direction (src/main/index.ts).
    const offSwipe = window.tucano?.onSwipe?.((direction) => move(navSwipe(direction)))
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('mouseup', buttons)
      offSwipe?.()
    }
  }, [intro, mac])

  // The core may stop before the app shows: the banner says so even then.
  if (!view)
    return (
      <div className="boot">
        <BootWait />
        <CoreDown />
      </div>
    )
  // Dialogs too: connecting a tool from the introduction may open one (on a server).
  if (intro)
    return (
      <>
        <Intro />
        <Dialogs />
        <Toasts />
        <CoreDown />
      </>
    )
  // Leve has its own ways to the Tuca (Pedidos, Alguém novo): his Completo screen opens as those.
  if (leve)
    return (
      <>
        <LeveApp />
        <Snowfall />
      </>
    )
  if (view.kind === 'tuca')
    return (
      <>
        <Onboarding key={view.byHand ? 'by-hand' : view.making ? 'making' : 'tuca'} build from={view.from} making={view.making} byHand={view.byHand} />
        <Dialogs />
        <Toasts />
        <CoreDown />
      </>
    )


  return (
    <DesktopLayoutProvider value={layout}>
    <div data-density={layout.density} className={`app ${layout.collapsed ? 'is-collapsed' : ''} ${layout.focus ? 'is-focused' : ''} ${layout.peek ? 'is-peeking' : ''} ${navOpen ? 'is-nav-open' : ''}`}>
      {/* On a phone the sidebar is a drawer: this opens it, the shade closes it. */}
      <button className="mobile-nav" aria-label={L('ui.app.openTheMenu')} onClick={() => setNav(true)}>
        <Icon name="menu" size={18} />
      </button>
      <div className="nav-shade" onClick={() => setNav(false)} />
      {layout.peek && <button className="desk-shade" aria-label={L('ui.desktop.collapse')} onClick={layout.hide} />}
      <Sidebar />
      <SidebarResize />
      <main className="main">
        {atHome && <EmailBanner />}
        <ScreenGuard screen={view}>
          <Suspense fallback={<div role="status" className="muted small">{L('ui.workspaceManager.loading')}</div>}>
            {view.kind === 'conversation' && <ConversationView key={view.id} id={view.id} />}
            {view.kind === 'new-agent' && <AgentPage key={view.fromMessage ?? 'new'} draft={view.draft} fromMessage={view.fromMessage} />}
            {view.kind === 'approvals' && <ApprovalsPage />}
            {view.kind === 'vault' && <VaultPage tab={view.tab} />}
            {/* Conhecimento and Operação: one header with tabs over the page (Hubs.tsx). */}
            {tab && (
              <Hub tab={tab}>
                {tab === 'memory' && <MemoryPage />}
                {tab === 'wiki' && <WikiView />}
                {tab === 'skills' && <SkillsPage />}
                {tab === 'documents' && <DocumentsView />}
                {tab === 'routines' && <RoutinesPage />}
                {tab === 'report' && <ReportPage />}
                {tab === 'usage' && <UsagePage />}
              </Hub>
            )}
            {view.kind === 'wiki' && !tab && <WikiView />}
            {view.kind === 'org' && <OrgPage />}
            {view.kind === 'board' && <BoardPage />}
            {view.kind === 'missions' && <MissionsPage />}
            {view.kind === 'app' && <MiniAppPage key={view.id} id={view.id} />}
            {view.kind === 'apps' && <MiniAppsPage />}
            {view.kind === 'store' && <StorePage item={view.item} tab={view.tab} />}
          </Suspense>
        </ScreenGuard>
        {/* After the page: macOS gives the window the last region that covers a point, so a page's drag strip
            drawn after this button took its clicks, and the sidebar couldn't be brought back with the mouse. */}
        {view.kind !== 'conversation' && <DesktopCornerControls />}
      </main>
      {window_ && (
        <ScreenGuard screen={window_}>
          {window_.kind === 'connectors' && <ConnectorsWindow behind={before.current ?? view} onClose={() => leaveFor(before.current ?? view)} />}
          {window_.kind === 'settings' && <SettingsWindow onClose={() => leaveFor(view)} />}
          {window_.kind === 'agent' && <AgentWindow key={window_.id} id={window_.id} onClose={() => leaveFor(view)} />}
        </ScreenGuard>
      )}
      <CoachLayer />
      <AgentCardLayer />
      <Snowfall />
      <Dialogs />
      <InviteDialogs />
      <NameModal />
      <LooksWindow />
      <WhatsNew />
      <UsageInvite />
      <Panels />
      <Lightbox />
      <ImageMenu />
      <JoinedNotice />
      <Toasts />
      <CoreDown />
    </div>
    </DesktopLayoutProvider>
  )
}

// Until the workspace arrives, the opening screen (src/shared/boot-screen.ts), never a blank window.
// On a server the page already shows it before the app starts, so it stays, at once and without fading
// in again; on this computer the workspace is there at once, so it waits a moment before showing.
// Past BOOT_SLOW_MS from the page's start, it says it's taking longer than usual.
function BootWait(): ReactNode {
  const web = !!(window as { __TUCANO_WEB__?: boolean }).__TUCANO_WEB__
  const [shown, setShown] = useState(web)
  const [slow, setSlow] = useState(() => performance.now() >= BOOT_SLOW_MS)
  useEffect(() => {
    if (shown) return
    const t = setTimeout(() => setShown(true), 600)
    return () => clearTimeout(t)
  }, [shown])
  useEffect(() => {
    if (slow) return
    const t = setTimeout(() => setSlow(true), Math.max(0, BOOT_SLOW_MS - performance.now()))
    return () => clearTimeout(t)
  }, [slow])
  if (!shown) return null
  return <div dangerouslySetInnerHTML={{ __html: bootScreen({ title: L('ui.app.loadingYourTucano'), slow: L('ui.app.takingLongerThanUsual'), isSlow: slow, fade: !web }) }} />
}
