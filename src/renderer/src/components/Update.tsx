// A newer Tucano: a note at the foot of the sidebar once it's downloaded, the state in
// Settings, and what's new once it's running. The main process looks and downloads (src/main/updates.ts).
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { L, lang, locale } from '../../../shared/lang'
import { newsPages, newsSince, shouldMarkSeen, type NewsPage } from '../../../shared/release-notes'
import type { UpdateState } from '../../../shared/types'
import { updateSettings, useStore, workingAgents } from '../store'
import { useLooksDue } from './Looks'
import { Modal } from './Modal'
import { ago, Icon } from './ui'

export const RELEASES = 'https://github.com/eduwxyz/tucano/releases'

let current: UpdateState | null = null
const listeners = new Set<() => void>()
let watching = false

function watch(): void {
  if (watching || typeof window === 'undefined' || !window.tucano?.updateState) return
  watching = true
  const set = (s: UpdateState): void => {
    current = s
    listeners.forEach((l) => l())
  }
  void window.tucano.updateState().then(set)
  window.tucano.onUpdate(set)
}

export function useUpdate(): UpdateState | null {
  watch()
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
    () => current
  )
}

export const notes = (version?: string): string => (version ? `${RELEASES}/tag/v${version}` : RELEASES)

// How many agents are in the middle of a reply: restarting now would cut them off.
export const useWorking = (): number => useStore((s) => workingAgents(s).size)

export const workingNote = (n: number): string => (n === 1 ? L('ui.update.n1AgentWorkingRestartOnce') : L('ui.update.nAgentsWorkingRestartOnce', { n }))

export function UpdateNote(): ReactNode {
  const u = useUpdate()
  const working = useWorking()
  if (u?.status !== 'ready') return null
  return (
    <div className="update-note">
      <div className="update-note__text">
        <strong>{L('ui.update.tucanoNextIsReady', { next: u.next })}</strong>
        {working > 0 ? (
          <span className="muted small">{workingNote(working)}</span>
        ) : (
          <a href={notes(u.next)} target="_blank" rel="noreferrer">
            {L('ui.update.changed')}
          </a>
        )}
      </div>
      <button className={`btn btn--sm ${working > 0 ? '' : 'btn--primary'}`} onClick={() => window.tucano.installUpdate()}>
        {working > 0 ? L('ui.update.restartAnyway') : L('ui.update.restart')}
      </button>
    </div>
  )
}

export function status(u: UpdateState): string {
  switch (u.status) {
    case 'off':
      return L('ui.update.updatesWorkInTheInstalled')
    case 'checking':
      return L('ui.update.checkingForUpdates')
    case 'downloading':
      return L('ui.update.downloadingTucanoNextPercent', { next: u.next, percent: u.percent ?? 0 })
    case 'ready':
      return L('ui.update.tucanoNextIsReadyRestart', { next: u.next })
    case 'error':
      return u.errorKind === 'other'
        ? L('ui.update.couldntUpdateOnItsOwnDownload')
        : u.errorKind === 'offline'
          ? L('ui.update.noInternetConnectionTucano')
          : L('ui.update.couldntCheckForUpdatesTry')
    default:
      return u.checkedAt
        ? L('ui.update.itsTheLatestVersionChecked', { ago: ago(u.checkedAt) })
        : L('ui.update.tucanoLooksForNewVersions')
  }
}

export function UpdateSettings(): ReactNode {
  const u = useUpdate()
  const working = useWorking()
  if (!u) return null
  const busy = u.status === 'checking' || u.status === 'downloading'
  return (
    <div className="field">
      <span className="hint">
        {L('ui.update.youreOnVersionVersion', { version: u.version })}
        {status(u)}
        {u.status === 'ready' && working > 0 && ` ${workingNote(working)}`}
      </span>
      <div className="row">
        {u.status === 'ready' ? (
          <button className={`btn btn--sm ${working > 0 ? '' : 'btn--primary'}`} onClick={() => window.tucano.installUpdate()}>
            {working > 0 ? L('ui.update.restartAnyway') : L('ui.update.restartAndUpdate')}
          </button>
        ) : (
          <button className="btn btn--sm" disabled={u.status === 'off' || busy} onClick={() => window.tucano.checkUpdates()}>
            {L('ui.update.checkForUpdates')}
          </button>
        )}
        {u.status === 'error' && u.errorKind === 'other' && (
          <a className="btn btn--sm btn--primary" href={`${RELEASES}/latest`} target="_blank" rel="noreferrer">
            {L('ui.update.downloadFromReleases')}
          </a>
        )}
        <a className="link" href={notes(u.status === 'ready' ? u.next : u.version)} target="_blank" rel="noreferrer">
          {L('ui.update.releaseNotes')}
        </a>
      </div>
    </div>
  )
}

const KINDS = (): Record<string, string> => ({ Added: L('ui.update.new'), Changed: L('ui.update.changed'), Fixed: L('ui.update.fixed'), Removed: L('ui.update.removed'), Security: L('ui.update.security') })

const day = (date?: string): string => (date ? new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) : '')

const inline = (md: string): ReactNode => (
  <Markdown allowedElements={['strong', 'em', 'code', 'p']} unwrapDisallowed>
    {md}
  </Markdown>
)

// One page of the news: a few topics of one version (its summary in Portuguese, the first sentence
// of each item otherwise). The full notes are on GitHub.
function NewsPageView({ p, titled }: { p: NewsPage; titled: boolean }): ReactNode {
  return (
    <section className="whats-new__release">
      {titled && (
        <h3>
          {p.release.version} <span className="muted">· {day(p.release.date)}</span>
        </h3>
      )}
      {p.intro && <p>{inline(p.intro)}</p>}
      {p.groups.map((g, i) => (
        <div key={i}>
          {g.kind && <h4>{KINDS()[g.kind] ?? g.kind}</h4>}
          <ul>
            {g.items.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </ul>
        </div>
      ))}
      {p.outro && <p className="muted whats-new__thanks">{inline(p.outro)}</p>}
    </section>
  )
}

// The history of versions is a tenth of the page's script, and only the first opening after an update
// reads it, so it comes in a file of its own, asked for then.
const readChangelog = (): Promise<string> => import('../../../../CHANGELOG.md?raw').then((m) => m.default)

// After an update, once: what came in since the version I last saw (a new install saw its own).
export function WhatsNew(): ReactNode {
  const looks = useLooksDue() // the looks are shown first, and then what else came
  const version = useUpdate()?.version
  const seen = useStore((s) => s.settings.seenVersion)
  // Never for an older one: another app of the workspace on a newer version would write its own back, and
  // the two would trade it forever.
  const due = shouldMarkSeen(version, seen)
  const [changelog, setChangelog] = useState<string>()
  useEffect(() => {
    if (!due || changelog !== undefined) return
    let gone = false
    // One that doesn't come leaves the version unseen: its news show on the next opening.
    readChangelog().then((text) => !gone && setChangelog(text), () => {})
    return () => void (gone = true)
  }, [due, changelog])
  const news = useMemo(() => (due && version && changelog !== undefined ? newsSince(changelog, version, seen) : []), [due, version, seen, changelog])
  const pages = useMemo(() => newsPages(news, lang() === 'pt'), [news])
  const [page, setPage] = useState(0)
  const [closed, setClosed] = useState(false)
  // A newer version with nothing written: seen, quietly.
  useEffect(() => {
    if (due && changelog !== undefined && news.length === 0) updateSettings({ seenVersion: version })
  }, [due, changelog, version, news.length])
  const open = !!version && !closed && !looks && news.length > 0
  // ← and → turn the pages (before the page's own keys: the routines' calendar turns weeks with them).
  useEffect(() => {
    if (!open || pages.length < 2) return
    const keys = (e: KeyboardEvent): void => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.stopImmediatePropagation()
      e.preventDefault()
      setPage((n) => Math.min(pages.length - 1, Math.max(0, n + (e.key === 'ArrowRight' ? 1 : -1))))
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  }, [open, pages.length])
  if (!open) return null
  const close = (): void => {
    setClosed(true)
    updateSettings({ seenVersion: version })
  }
  const at = Math.min(page, pages.length - 1)
  const last = at === pages.length - 1
  return (
    <Modal usage="news" title={L('ui.update.whatsNewInTucanoVersion', { version })} onClose={close} className="whats-new">
      <div className={`whats-new__body ${pages.length > 1 ? 'whats-new__body--paged' : ''}`}>
        <NewsPageView p={pages[at]!} titled={news.length > 1} />
      </div>
      <footer className="modal__foot">
        <a className="link" href={notes(version)} target="_blank" rel="noreferrer">
          {L('ui.update.seeTheFullNotes')}
        </a>
        <span className="grow" />
        {pages.length > 1 && (
          <div className="whats-new__pager">
            <button className="icon-btn icon-btn--sm whats-new__back" disabled={at === 0} title={L('ui.update.previous')} aria-label={L('ui.update.previous')} onClick={() => setPage(at - 1)}>
              <Icon name="chevron" size={14} />
            </button>
            <span className="small muted" aria-live="polite">{L('ui.update.atOfPagescount', { at: at + 1, pagesCount: pages.length })}</span>
            <button className="icon-btn icon-btn--sm" disabled={last} title={L('ui.update.next')} aria-label={L('ui.update.next')} onClick={() => setPage(at + 1)}>
              <Icon name="chevron" size={14} />
            </button>
          </div>
        )}
        <button className="btn btn--primary btn--sm" autoFocus onClick={last ? close : () => setPage(at + 1)}>
          {last ? L('ui.update.gotIt') : L('ui.update.next')}
        </button>
      </footer>
    </Modal>
  )
}
