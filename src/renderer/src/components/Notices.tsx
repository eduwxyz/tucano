// The bell in the sidebar's foot: what waits on the person first, then what the agents did, newest first and
// by day, each with whoever did it. How the week went, agent by agent, is the report's (Report.tsx).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { L, locale } from '../../../shared/lang'
import type { Agent, Artifact, Conversation, Message } from '../../../shared/types'
import { dayLabel, midnight } from '../approval-history'
import { plainText } from '../plain'
import { readSession, writeSession } from '../session'
import { agentById, amAdmin, canSaveArtifact, conversationTitle, navigate, openPanel, openThread, saveArtifact, saveLabel, useStore, type State } from '../store'
import { used } from '../usage'
import { OnTheWay } from './OnTheWay'
import { AgentAvatar, Icon } from './ui'

const FAILED = ['failed', 'limit_reached', 'interrupted']
const WAITS = ['waiting_approval', 'waiting_input'] // these are over the list, with what they ask
const SHOWN_WAITING = 3 // the rest are a press away
const PAGE = 30

type Waiting = { key: string; at: number; agent?: Agent; what: string; text: string; open: () => void }
type News = { key: string; at: number; agent?: Agent; what: string; text: string; files: Artifact[]; state: 'done' | 'failed' | 'working'; fresh: boolean; open: () => void }

// Where a row goes: its message, or the page of what waits when that conversation isn't among the person's.
function goTo(s: State, id: string | undefined, message?: string, thread?: string): void {
  if (!id || !s.conversations.some((c) => c.id === id && !c.archived)) return navigate({ kind: 'approvals' })
  navigate({ kind: 'conversation', id, message: thread ?? message })
  if (thread) openThread(thread, message)
}

export function waitingRows(s: State): Waiting[] {
  const threadOf = (c: string, m: string): string | undefined => s.messages[c]?.find((x) => x.id === m)?.threadId
  return [
    ...s.inbox.approvals.map((a) => ({
      key: `a-${a.id}`,
      at: a.createdAt,
      agent: agentById(s, a.agentId),
      what: L('ui.notices.waitsForYourApproval'),
      text: `${(a.why || a.tool).replace(/\.$/, '')} (${a.connectorName})`,
      open: () => goTo(s, a.conversationId, a.messageId, threadOf(a.conversationId, a.messageId))
    })),
    ...s.inbox.questions.map((q) => ({
      key: `q-${q.id}`,
      at: q.createdAt,
      agent: agentById(s, q.agentId),
      what: L('ui.notices.hasAQuestion'),
      text: q.text,
      open: () => goTo(s, q.conversationId, q.id, q.threadId)
    }))
  ].sort((a, b) => b.at - a.at)
}

const stateOf = (m: Message): News['state'] => (m.run!.status === 'working' ? 'working' : FAILED.includes(m.run!.status) ? 'failed' : 'done')
const timeOf = (m: Message): number => (m.run!.status === 'working' ? m.at : (m.run!.endedAt ?? m.at))
// Written first, without being asked (src/core/reach.ts), to whoever is looking: not a reply.
const forMe = (s: State, m: Message): boolean => !!m.run?.reach && (!m.run.by || m.run.by === s.you)
const didSomething = (m: Message): boolean => m.author.kind === 'agent' && !!m.run && !WAITS.includes(m.run.status)
// `seen`: when the list was last open. New is what came after it in a conversation still unread, so a reply
// read as it arrived isn't announced again.
const isFresh = (c: Conversation, m: Message, seen: number): boolean => !!c.unread && m.run!.status !== 'working' && timeOf(m) > seen
// Asked at every change of the store, a reply being typed included: only the unread conversations are looked at.
export const hasNews = (s: State, seen: number): boolean => s.conversations.some((c) => !c.archived && !!c.unread && !!s.messages[c.id]?.some((m) => didSomething(m) && isFresh(c, m, seen)))

// What the agents did in the conversations at hand, the newest `limit` of it, and whether there is more.
export function newsRows(s: State, seen: number, limit: number): { rows: News[]; more: boolean } {
  const all: { c: Conversation; m: Message }[] = []
  for (const c of s.conversations) if (!c.archived) for (const m of s.messages[c.id] ?? []) if (didSomething(m)) all.push({ c, m })
  const working = (m: Message): number => Number(m.run!.status === 'working')
  all.sort((a, b) => working(b.m) - working(a.m) || timeOf(b.m) - timeOf(a.m))
  const files = new Map<string, Artifact[]>()
  for (const a of s.artifacts) files.set(a.messageId, [...(files.get(a.messageId) ?? []), a])
  const rows = all.slice(0, limit).map(({ c, m }): News => {
    const where = c.kind === 'channel' && !c.pair ? `#${conversationTitle(s, c)}` : ''
    const say = (there: (where: string) => string, alone: () => string): string => (where ? there(where) : alone())
    const made = files.get(m.id) ?? []
    const state = stateOf(m)
    const what =
      state === 'working'
        ? say((w) => L('ui.notices.isWorkingIn', { where: w }), () => L('ui.notices.isWorking'))
        : state === 'failed'
          ? say((w) => L('ui.notices.couldntFinishIn', { where: w }), () => L('ui.notices.couldntFinish'))
          : made.length
            ? say((w) => L('ui.notices.deliveredFilesIn', { n: made.length, where: w }), () => L('ui.notices.deliveredFiles', { n: made.length }))
            : forMe(s, m)
              ? say((w) => L('ui.notices.wroteToYouIn', { where: w }), () => L('ui.notices.wroteToYou'))
              : say((w) => L('ui.notices.repliedIn', { where: w }), () => L('ui.notices.replied'))
    return { key: m.id, at: timeOf(m), agent: m.author.kind === 'agent' ? agentById(s, m.author.id) : undefined, what, text: textOf(m, state), files: made, state, fresh: isFresh(c, m, seen), open: () => goTo(s, c.id, m.id, m.threadId) }
  })
  return { rows, more: all.length > limit }
}

const textOf = (m: Message, state: News['state']): string => {
  const step = m.run!.steps.at(-1)
  const said = state === 'working' ? step?.what || step?.label || m.text : state === 'failed' ? m.run!.error || m.text : m.text || step?.label
  return plainText((said ?? '').replace(/^\|.*$/gm, '')).slice(0, 200)
}

const hour = (at: number): string => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

function Notices({ seen, onClose }: { seen: number; onClose: () => void }): ReactNode {
  const s = useStore((state) => state)
  const admin = useStore(amAdmin)
  const waiting = useMemo(() => waitingRows(s), [s])
  const [allWaiting, showAll] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const { rows: news, more } = useMemo(() => newsRows(s, seen, limit), [s, seen, limit])
  const card = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    card.current?.focus()
    const outside = (e: MouseEvent): void => {
      const at = e.target as Element
      if (!card.current?.contains(at) && !at.closest?.('.desk-bell')) close.current()
    }
    // Captured before the page's own keys, so an Esc here doesn't also act on what's behind.
    const keys = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      e.preventDefault()
      close.current()
      if (before?.isConnected) before.focus()
    }
    document.addEventListener('mousedown', outside)
    window.addEventListener('keydown', keys, true)
    return () => {
      document.removeEventListener('mousedown', outside)
      window.removeEventListener('keydown', keys, true)
    }
  }, [])
  const go = (action: () => void) => (): void => (onClose(), action())
  const line = (agent: Agent | undefined, what: string, text: string): ReactNode => (
    <>
      {agent && <AgentAvatar agent={agent} size={36} />}
      <span className="notice__text">
        <span className="notice__title"><b>{agent?.name}</b> {what}</span>
        {text && <span className="notice__say">{text}</span>}
      </span>
    </>
  )
  // Under way and done today are the same day: what is under way is first in it.
  const dayAt = (r: News): number => midnight(r.state === 'working' ? Date.now() : r.at)
  return createPortal(
    <div className="notices" ref={card} role="dialog" aria-label={L('ui.notices.notifications')} tabIndex={-1}>
      <header>
        <strong>{L('ui.notices.notifications')}</strong>
        <button className="icon-btn icon-btn--sm" title={L('ui.modal.close')} aria-label={L('ui.modal.close')} onClick={onClose}><Icon name="x" size={14} /></button>
      </header>
      <div className="notices__list">
        {waiting.length > 0 && (
          <section className="notices__waits">
            <h3>{L('ui.notices.waitingForYou')}</h3>
            {(allWaiting ? waiting : waiting.slice(0, SHOWN_WAITING)).map((r) => (
              <div key={r.key} className="notice">
                <button data-use="notice_waiting" onClick={go(r.open)}>
                  {line(r.agent, r.what, r.text)}
                  <time>{hour(r.at)}</time>
                </button>
              </div>
            ))}
            {!allWaiting && waiting.length > SHOWN_WAITING && <button className="notices__all" data-use="notices_more" onClick={() => showAll(true)}>{L('ui.notices.seeNMore', { n: waiting.length - SHOWN_WAITING })}</button>}
          </section>
        )}
        {/* What the agents did is read off every conversation: with some still on their way, the list would skip some of it. */}
        {s.coming && <OnTheWay />}
        {!s.coming && !waiting.length && !news.length && <p className="notices__empty">{L('ui.notices.nothingHereYet')}</p>}
        {(s.coming ? [] : news).map((r, i) => (
          <div key={r.key}>
            {(!i || dayAt(news[i - 1]!) !== dayAt(r)) && <h3>{dayLabel(dayAt(r))}</h3>}
            <div className={`notice is-${r.state}`}>
              <button data-use="notice_news" onClick={go(r.open)}>
                {line(r.agent, r.what, r.text)}
                <time>
                  {r.state === 'working' ? <i className="is-live" /> : hour(r.at)}
                  {r.fresh && <i role="img" aria-label={L('ui.notices.new')} />}
                </time>
              </button>
              {r.files.map((f) => (
                <div key={f.id} className="notice__file">
                  <button data-use="notice_file" onClick={go(() => (r.open(), openPanel({ kind: 'artifact', id: f.id })))}><Icon name="doc" size={14} /> <span>{f.name}</span></button>
                  {canSaveArtifact(s) && <button className="notice__save" onClick={() => saveArtifact(f)}>{saveLabel()}</button>}
                </div>
              ))}
            </div>
          </div>
        ))}
        {!s.coming && more && <button className="notices__more" data-use="notices_more" onClick={() => setLimit(limit + PAGE)}>{L('ui.desktop.more')}</button>}
      </div>
      {admin && (
        <footer>
          <button data-use="notices_report" onClick={go(() => navigate({ kind: 'report' }))}><Icon name="report" size={14} /> {L('ui.notices.howTheWeekWent')}</button>
        </footer>
      )}
    </div>,
    document.body
  )
}

// The number of what waits is beside "Pra você"; here a dot says there is something to look at.
export function NoticesButton(): ReactNode {
  const [open, setOpen] = useState(false)
  useEffect(() => void (open && used('notices_open')), [open])
  // Never opened: what was said before now is no news.
  const [seen, setSeen] = useState(() => Number(readSession('notices')) || Date.now())
  const waiting = useStore((s) => s.inbox.questions.length + s.inbox.approvals.length)
  const fresh = useStore((s) => hasNews(s, seen))
  useEffect(() => {
    const show = (): void => setOpen(true)
    window.addEventListener('tucano:open-notices', show)
    return () => window.removeEventListener('tucano:open-notices', show)
  }, [])
  const close = (): void => {
    const now = Date.now()
    setOpen(false)
    setSeen(now)
    writeSession('notices', String(now))
  }
  const label = waiting ? L('ui.notices.notificationsNWaiting', { n: waiting }) : L('ui.notices.notifications')
  return (
    <>
      <button className="desk-bell icon-btn icon-btn--sm" title={label} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <Icon name="bell" size={14} />
        {(waiting > 0 || fresh) && <i aria-hidden="true" />}
      </button>
      {open && <Notices seen={seen} onClose={close} />}
    </>
  )
}
