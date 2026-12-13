import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { L, locale } from '../../../shared/lang'
import type { Artifact, Message } from '../../../shared/types'
import {
  agentById,
  canSaveArtifact,
  conversationTitle,
  isWorking,
  navigate,
  openPanel,
  openThread,
  saveArtifact,
  saveLabel,
  useStore,
  type State
} from '../store'
import { readSession, writeSession } from '../session'
import { Modal } from './Modal'
import { Icon, duration } from './ui'
import { useNow } from './leve/hooks'

type Section = 'attention' | 'activity' | 'files' | 'away'
type Entry = {
  key: string
  title: string
  detail: string
  at: number
  open: () => void
  message?: Message
  file?: Artifact
  reviewable?: boolean
}

let openActivityListener: (() => void) | null = null
export function openActivity(): void {
  openActivityListener?.()
}

function shortTime(at: number): string {
  const d = new Date(at)
  const sameDay = new Date().toDateString() === d.toDateString()
  return sameDay
    ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(locale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function entries(s: State, since: number, until: number, reviewed: number): Record<Section, Entry[]> {
  const names = new Map(s.conversations.filter((c) => !c.archived).map((c) => [c.id, conversationTitle(s, c)]))
  const jump = (id?: string, message?: string, thread?: string): void => {
    if (!id || !names.has(id)) return navigate({ kind: 'approvals' })
    navigate({ kind: 'conversation', id, message: thread ?? message })
    if (thread) openThread(thread, message)
  }
  const activity: Entry[] = []
  const attention: Entry[] = []
  const files: Entry[] = []
  const away: Entry[] = []

  for (const a of s.inbox.approvals)
    attention.push({
      key: 'a-' + a.id,
      title: L('ui.desktop.approval') + ' · ' + a.connectorName,
      detail: a.why || a.tool,
      at: a.createdAt,
      open: () => navigate({ kind: 'approvals' })
    })

  for (const q of s.inbox.questions)
    attention.push({
      key: 'q-' + q.id,
      title: L('ui.desktop.question') + ' · ' + (agentById(s, q.agentId)?.name ?? ''),
      detail: q.text,
      at: q.createdAt,
      open: () => jump(q.conversationId, q.id, q.threadId)
    })

  const events: Entry[] = []
  for (const [id, name] of names) {
    for (const m of s.messages[id] ?? []) {
      if (m.author.kind !== 'agent' || !m.run) continue
      const at = m.run.endedAt ?? m.at
      const running = m.run.status === 'working'
      const failed = ['failed', 'limit_reached', 'interrupted'].includes(m.run.status)
      const title = [agentById(s, m.author.id)?.name, name, failed ? L('ui.workDrawer.failed') : ''].filter(Boolean).join(' · ')
      const row: Entry = {
        key: 'm-' + m.id,
        title,
        detail: (m.run.error || m.text || m.run.steps.at(-1)?.label || '').slice(0, 180),
        message: m,
        at,
        open: () => jump(id, m.id, m.threadId)
      }
      if (running) activity.push(row)
      else {
        events.push(row)
        if (failed && at > reviewed) attention.push({ ...row, reviewable: true })
        if (since && at > since && at <= until) away.push(row)
      }
    }
  }

  for (const a of s.artifacts) {
    if (!names.has(a.conversationId)) continue
    const row: Entry = {
      key: 'f-' + a.id,
      title: a.title || a.name,
      detail: [names.get(a.conversationId), a.name].join(' · '),
      at: a.createdAt,
      file: a,
      open: () => {
        jump(a.conversationId, a.messageId)
        openPanel({ kind: 'artifact', id: a.id })
      }
    }
    files.push(row)
    if (a.createdAt > reviewed) attention.push({ ...row, reviewable: true })
    if (since && a.createdAt > since && a.createdAt <= until) away.push(row)
  }

  const newest = (a: Entry, b: Entry): number => b.at - a.at
  activity.sort(newest).push(...events.sort(newest).slice(0, 30))
  return { attention, activity, files: files.sort(newest), away: away.sort(newest) }
}

function Progress({ message }: { message: Message }): ReactNode {
  const now = useNow(1000)
  const run = message.run!
  const done = run.steps.filter((step) => step.status === 'done').length
  return (
    <span className="desk-progress">
      <span className="desk-progress__meta">
        {duration(Math.max(0, now - (run.startedAt ?? message.at)))} · {L('ui.desktop.progress', { done, count: run.steps.length })}
      </span>
      <progress max={Math.max(1, run.steps.length)} value={run.steps.length ? done : undefined} />
      {run.steps.slice(-3).map((step) => (
        <span key={step.id} className="desk-progress__step">
          {step.status === 'done' ? '✓' : '·'} {step.what || step.label}
        </span>
      ))}
    </span>
  )
}

function Activity({ since, until, onClose, initial }: { since: number; until: number; onClose: () => void; initial: Section }): ReactNode {
  const s = useStore((state) => state)
  const [section, choose] = useState<Section>(initial)
  const [query, filter] = useState('')
  const [limit, show] = useState(30)
  const [reviewed, mark] = useState(() => Number(readSession('reviewed')) || 0)
  const data = useMemo(() => entries(s, since, until, reviewed), [s, since, until, reviewed])
  const labels: Record<Section, string> = {
    attention: L('ui.desktop.attention'),
    activity: L('ui.desktop.activity'),
    files: L('ui.desktop.files'),
    away: L('ui.desktop.away')
  }
  const rows = data[section].filter((r) => (r.title + ' ' + r.detail).toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <Modal title={L('ui.desktop.activity')} onClose={onClose} className="desk-activity">
      <div className="desk-activity__bar">
        <div className="segmented desk-sections" role="tablist" aria-label={L('ui.desktop.activity')}>
          {(Object.keys(labels) as Section[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              className={section === key ? 'is-active' : ''}
              onClick={() => {
                choose(key)
                filter('')
                show(30)
              }}
            >
              <span>{labels[key]}</span>
              {data[key].length > 0 && <span className="desk-sections__n">{data[key].length}</span>}
            </button>
          ))}
        </div>
        <div className="desk-filter">
          <Icon name="search" size={14} />
          <input
            type="search"
            aria-label={L('ui.desktop.filter')}
            placeholder={L('ui.desktop.filter')}
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        </div>
      </div>

      {section === 'attention' && !query && rows.some((r) => r.reviewable) && (
        <div className="desk-activity__actions">
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              const at = Date.now()
              mark(at)
              writeSession('reviewed', String(at))
            }}
          >
            <Icon name="check" size={13} /> {L('ui.desktop.reviewed')}
          </button>
        </div>
      )}

      <div className="desk-events">
        {!rows.length && <p className="muted small desk-events__empty">{L('ui.desktop.empty')}</p>}
        {rows.slice(0, limit).map((row, i) => {
          const live = row.message?.run?.status === 'working'
          return (
            <div key={row.key}>
              {section === 'activity' && !live && (!i || rows[i - 1]?.message?.run?.status === 'working') && (
                <h3 className="desk-events__head">{L('ui.desktop.recentWork')}</h3>
              )}
              <div className="desk-event">
                <button
                  onClick={() => {
                    onClose()
                    row.open()
                  }}
                >
                  <span className="desk-event__top">
                    <strong>{row.title}</strong>
                    {!live && <small>{shortTime(row.at)}</small>}
                  </span>
                  {live && row.message ? <Progress message={row.message} /> : <span className="desk-event__detail">{row.detail}</span>}
                </button>
                {row.file && canSaveArtifact(s) && (
                  <button className="btn btn--ghost btn--sm" onClick={() => saveArtifact(row.file!)}>
                    {saveLabel()}
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {rows.length > limit && (
          <button className="btn btn--ghost btn--sm desk-events__more" onClick={() => show(limit + 30)}>
            {L('ui.desktop.more')}
          </button>
        )}
      </div>
    </Modal>
  )
}

export function ActivityButton(): ReactNode {
  const [open, show] = useState(false)
  const count = useStore((s) => s.inbox.questions.length + s.inbox.approvals.length)
  const running = useStore((s) => s.conversations.some((c) => isWorking(s, c.id)))
  const [away, period] = useState(() => ({ since: Number(readSession('away')), until: Date.now() }))

  useEffect(() => {
    openActivityListener = () => show(true)
    return () => { openActivityListener = null }
  }, [])

  useEffect(() => {
    let left = 0
    const leave = (): void => {
      if (!left) left = Date.now()
      writeSession('away', String(left))
    }
    const back = (): void => {
      if (left && Date.now() - left > 5000) period({ since: left, until: Date.now() })
      left = 0
    }
    window.addEventListener('blur', leave)
    window.addEventListener('pagehide', leave)
    window.addEventListener('focus', back)
    return () => {
      window.removeEventListener('blur', leave)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('focus', back)
    }
  }, [])

  return (
    <>
      <button
        className="desk-bell icon-btn icon-btn--sm"
        title={L('ui.desktop.activity')}
        aria-label={L('ui.desktop.activity')}
        onClick={() => show(true)}
      >
        <Icon name="bell" size={14} />
        {count > 0 ? <b>{count}</b> : running && <i />}
      </button>
      {open && createPortal(<Activity {...away} initial={count ? 'attention' : 'activity'} onClose={() => show(false)} />, document.body)}
    </>
  )
}
