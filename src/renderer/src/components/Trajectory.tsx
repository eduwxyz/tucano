// Trajetória: what a reply did, in order and in a tree — the prompt, the attempt, what was sent to the
// model, what came back, each step and each tool call — and the comments people leave on any node.
//
// It lives in the Operação hub (Hubs.tsx), because that hub is already "what runs on its own and how
// the work went" (Rotinas, Boletim, Uso). The same page opens from a reply's own "Trajetória" button,
// next to Resumo, in a channel or a DM and in a thread; there it comes with the conversation in the
// address, and a way back to it.
//
// A comment is kept by the core (node id, who, when): everything here is a view of it, and a node's id
// survives a "try again" — which is what makes a comment outlive the attempt it was written on.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import { TRAJECTORY_NOTES_PAGE, TRAJECTORY_PAGE, type TrajectoryNode, type TrajectoryNote } from '../../../shared/trajectory'
import { agentById, navigate, toast, useStore } from '../store'
import { addTrajectoryNote, checkTrajectoryNode, editTrajectoryNote, loadTrajectory, loadTrajectoryNode, loadTrajectoryNotes, matches, removeTrajectoryNote, tally, treeOf } from '../trajectory'
import { confirmDialog } from './Dialogs'
import { Sheet } from './Pages'
import { Select } from './Select'
import { AgentAvatar, ago, durationOrDash, Icon, time } from './ui'

// ---------- the page ----------

type Tab = 'tree' | 'notes'

const TABS: Tab[] = ['tree', 'notes']

const ALL = 'all'
const TRAJ_DAYS: (number | undefined)[] = [7, 30, undefined]

const periodOf = (days: number | undefined): number | undefined => (days ? Date.now() - days * 86_400_000 : undefined)

const statusOf = (s: TrajectoryNode['status']): { label: string; tone: string } | undefined => {
  if (s === 'running') return { label: L('ui.trajectory.running'), tone: 'warn' }
  if (s === 'error') return { label: L('ui.trajectory.failed'), tone: 'danger' }
  if (s === 'done') return { label: L('ui.trajectory.done'), tone: 'ok' }
  return undefined
}

const kindLabel = (kind: TrajectoryNode['kind']): string =>
  ({
    job: L('ui.trajectory.kindJob'),
    reply: L('ui.trajectory.kindReply'),
    attempt: L('ui.trajectory.kindAttempt'),
    request: L('ui.trajectory.kindRequest'),
    response: L('ui.trajectory.kindResponse'),
    step: L('ui.trajectory.kindStep'),
    call: L('ui.trajectory.kindCall')
  })[kind]

// The glyph a node leads with when there is no agent's face to show: the same hand-drawn set as
// everywhere else (ui.tsx Icon).
const kindIcon = (kind: TrajectoryNode['kind']): 'ask' | 'bubble' | 'retry' | 'forward' | 'back' | 'zap' | 'terminal' =>
  ({ job: 'ask', reply: 'bubble', attempt: 'retry', request: 'forward', response: 'back', step: 'zap', call: 'terminal' })[kind] as 'ask'

const sizeOf = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export function TrajectoryPage(): ReactNode {
  const view = useStore((s) => (s.view?.kind === 'trajectory' ? s.view : null))
  const conversationId = view?.conversationId
  const threadId = view?.threadId
  const messageId = view?.messageId
  const focus = view?.node
  const conversation = useStore((s) => s.conversations.find((c) => c.id === conversationId))
  const me = useStore((s) => s.you)
  const people = useStore((s) => s.people)
  const former = useStore((s) => s.former)

  const [tab, setTab] = useState<Tab>(view?.tab ?? 'tree')
  const [nodes, setNodes] = useState<TrajectoryNode[]>([])
  const [nextBefore, setNextBefore] = useState<number | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [blobs, setBlobs] = useState<Record<string, string | null>>({})
  const [blobAsked, setBlobAsked] = useState<Record<string, 'loading' | 'failed'>>({})
  const [byNode, setByNode] = useState<Record<string, TrajectoryNote[]>>({})
  const [composing, setComposing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [notes, setNotes] = useState<TrajectoryNote[]>([])
  const [notesNext, setNotesNext] = useState<number | null>(null)
  const [notesFailed, setNotesFailed] = useState(false)
  const [notesLoading, setNotesLoading] = useState(false)
  const [notesLoaded, setNotesLoaded] = useState(false)
  const [personFilter, setPersonFilter] = useState<string>(ALL)
  const [agentFilter, setAgentFilter] = useState<string>(ALL)
  const [conversationFilter, setConversationFilter] = useState<string>(ALL)
  const [days, setDays] = useState<number | undefined>(7)
  const [checkedOnly, setCheckedOnly] = useState(false)
  const [collapsedAt, setCollapsedAt] = useState(0) // a "fold everything" the rows obey

  // What the tree is about: one conversation (and a thread), or one reply, or the whole operation.
  const scopeQuery = useMemo(
    () => ({ ...(conversationId ? { conversationId } : {}), ...(threadId ? { threadId } : {}), ...(messageId ? { messageId } : {}), limit: TRAJECTORY_PAGE }),
    [conversationId, threadId, messageId]
  )
  const asked = useRef(0) // only the newest page counts
  const askedNotes = useRef(0)
  const notesLoadedRef = useRef(new Set<string>()) // conversations whose comments are here
  const notesInFlight = useRef(new Map<string, Promise<void>>())
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ tree: null, notes: null })
  const focused = useRef<string | null>(null)

  // Opened on a step from a comment ("see the step"), or plain: the tab is the view's, not a memory
  // of the last one, so coming back to a node lands on the tree.
  useEffect(() => {
    setTab(view?.tab ?? 'tree')
  }, [view?.tab, focus])

  const personName = useCallback(
    (id: string): string => people.find((p) => p.id === id)?.name ?? former.find((p) => p.id === id)?.name ?? L('ui.trajectory.someone'),
    [people, former]
  )

  // The tree of this scope, first page, whenever the scope changes (another channel, another thread).
  useEffect(() => {
    setNodes([])
    setNextBefore(null)
    setLoaded(false)
    setFailed(false)
    setQuery('')
    setBlobs({})
    setBlobAsked({})
    setComposing(null)
    setEditing(null)
    setDraft('')
    const n = ++asked.current
    loadTrajectory(scopeQuery).then(
      (page) => {
        if (n !== asked.current) return
        setNodes(page.nodes)
        setNextBefore(page.nextBefore)
        setLoaded(true)
      },
      () => {
        if (n !== asked.current) return
        setFailed(true)
        setLoaded(true)
      }
    )
  }, [scopeQuery])

  // More pages: the rest comes from before the oldest one here.
  const older = useCallback((): void => {
    if (nextBefore === null) return
    const n = ++asked.current
    loadTrajectory({ ...scopeQuery, before: nextBefore }).then(
      (page) => {
        if (n !== asked.current) return
        setNodes((had) => [...page.nodes.filter((n) => !had.some((x) => x.id === n.id)), ...had])
        setNextBefore(page.nextBefore)
      },
      () => toast(L('ui.trajectory.couldntLoadMoreSteps'))
    )
  }, [scopeQuery, nextBefore])

  // The comments of one conversation, once: a node shows what was said on it, and the count it brings
  // is the core's.
  const ensureNotes = useCallback((id: string | null | undefined): void => {
    if (!id || notesLoadedRef.current.has(id) || notesInFlight.current.has(id)) return
    const p = loadTrajectoryNotes({ conversationId: id, limit: TRAJECTORY_NOTES_PAGE })
      .then((page) => {
        notesLoadedRef.current.add(id)
        setByNode((had) => {
          const next = { ...had }
          for (const note of page.notes) {
            const list = next[note.nodeId]
            if (!list) next[note.nodeId] = [note]
            else if (!list.some((x) => x.id === note.id)) next[note.nodeId] = [...list, note]
          }
          return next
        })
      })
      .catch(() => {
        // the count the tree brought still stands; the next open of a node asks again
      })
      .finally(() => notesInFlight.current.delete(id))
    notesInFlight.current.set(id, p)
  }, [])

  useEffect(() => {
    if (loaded) ensureNotes(conversationId)
  }, [loaded, conversationId, ensureNotes])

  // The list across conversations: what the comments tab shows, and what its filters ask again.
  const loadNotes = useCallback(
    (before?: number): void => {
      const n = ++askedNotes.current
      if (!before) setNotesLoading(true)
      loadTrajectoryNotes({
        ...(conversationFilter !== ALL ? { conversationId: conversationFilter } : {}),
        ...(agentFilter !== ALL ? { agentId: agentFilter } : {}),
        ...(personFilter !== ALL ? { personId: personFilter } : {}),
        ...(checkedOnly ? { checkedOnly: true } : {}),
        ...(periodOf(days) ? { since: periodOf(days) } : {}),
        limit: TRAJECTORY_NOTES_PAGE,
        ...(before ? { before } : {})
      }).then(
        (page) => {
          if (n !== askedNotes.current) return
          setNotes((had) => (before ? [...had, ...page.notes] : page.notes))
          setNotesNext(page.nextBefore)
          setNotesFailed(false)
          setNotesLoading(false)
          setNotesLoaded(true)
        },
        () => {
          if (n !== askedNotes.current) return
          setNotesFailed(true)
          if (!before) setNotes([])
          setNotesLoading(false)
          setNotesLoaded(true)
        }
      )
    },
    [conversationFilter, agentFilter, personFilter, checkedOnly, days]
  )
  const { children } = useMemo(() => treeOf(nodes), [nodes])

  useEffect(() => {
    if (tab === 'notes') loadNotes()
  }, [tab, loadNotes])

  // Opened on one node (a comment's "see the step"): it is brought into view and focused once its page
  // is here, so the keyboard lands there too; reduced motion skips the smooth scroll.
  useEffect(() => {
    if (!focus) {
      focused.current = null
      return
    }
    if (!loaded || focused.current === focus) return
    if (!nodes.some((n) => n.id === focus)) return
    const frame = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-trajectory-node="${focus}"]`)
      if (!el) return
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
      el.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
      el.focus?.({ preventScroll: true })
      focused.current = focus
    })
    return () => cancelAnimationFrame(frame)
  }, [loaded, nodes, focus])

  const openPayload = useCallback((node: TrajectoryNode): void => {
    if (!node.hasBlob || blobs[node.id] !== undefined || blobAsked[node.id] === 'loading') return
    setBlobAsked((had) => ({ ...had, [node.id]: 'loading' }))
    loadTrajectoryNode(node.id).then(
      ({ node: whole, blob }) => {
        setBlobs((had) => ({ ...had, [node.id]: blob }))
        setNodes((had) => had.map((n) => (n.id === whole.id ? whole : n)))
        setBlobAsked(({ [node.id]: _done, ...rest }) => rest)
      },
      () => setBlobAsked((had) => ({ ...had, [node.id]: 'failed' }))
    )
  }, [blobs, blobAsked])

  // A checkbox is a person's note to themselves on a step: it shows at once, and the core's answer is
  // the one that stays (the node whole, with who and when).
  const onCheck = useCallback(
    (node: TrajectoryNode, checked: boolean): void => {
      setNodes((had) => had.map((n) => (n.id === node.id ? { ...n, checkedBy: checked ? me : null, checkedAt: checked ? Date.now() : null } : n)))
      checkTrajectoryNode(node.id, checked).then(
        ({ node: whole }) => setNodes((had) => had.map((n) => (n.id === whole.id ? whole : n))),
        () => {
          setNodes((had) => had.map((n) => (n.id === node.id ? node : n)))
          toast(L('ui.trajectory.couldntMarkThisStep'))
        }
      )
    },
    [me]
  )

  const startCompose = (node: TrajectoryNode): void => {
    ensureNotes(node.conversationId)
    if (composing === node.id) {
      setComposing(null)
      setEditing(null)
      setDraft('')
      return
    }
    setComposing(node.id)
    setEditing(null)
    setDraft('')
  }

  const startEdit = (note: TrajectoryNote): void => {
    ensureNotes(note.conversationId ?? conversationId)
    setComposing(note.nodeId)
    setEditing(note.id)
    setDraft(note.text)
  }

  const putNote = (note: TrajectoryNote): void => {
    setByNode((had) => {
      const list = had[note.nodeId] ?? []
      return { ...had, [note.nodeId]: list.some((n) => n.id === note.id) ? list.map((n) => (n.id === note.id ? note : n)) : [...list, note] }
    })
    setNotes((had) => (had.some((n) => n.id === note.id) ? had.map((n) => (n.id === note.id ? note : n)) : had))
  }

  const saveNote = async (node: TrajectoryNode): Promise<void> => {
    const text = draft.trim()
    if (!text || saving) return
    setSaving(true)
    try {
      if (editing) putNote((await editTrajectoryNote(editing, text)).note)
      else {
        const { note } = await addTrajectoryNote(node.id, text)
        putNote(note)
        setNodes((had) => had.map((n) => (n.id === node.id ? { ...n, noteCount: n.noteCount + 1 } : n)))
      }
      setDraft('')
      setEditing(null)
      setComposing(null)
    } catch {
      toast(L('ui.trajectory.couldntSaveTheComment'))
    } finally {
      setSaving(false)
    }
  }

  // The same, from the list of every comment: the text is saved where it is, with no node around it.
  const saveEdit = async (note: TrajectoryNote, text: string): Promise<boolean> => {
    const clean = text.trim()
    if (!clean) return false
    try {
      putNote((await editTrajectoryNote(note.id, clean)).note)
      return true
    } catch {
      toast(L('ui.trajectory.couldntSaveTheComment'))
      return false
    }
  }

  const removeNote = async (note: TrajectoryNote): Promise<void> => {
    const ok = await confirmDialog({ title: L('ui.trajectory.deleteThisComment'), body: L('ui.trajectory.itGoesForEveryoneWho'), confirm: L('ui.trajectory.delete'), danger: true })
    if (!ok) return
    try {
      await removeTrajectoryNote(note.id)
      setByNode((had) => ({ ...had, [note.nodeId]: (had[note.nodeId] ?? []).filter((n) => n.id !== note.id) }))
      setNotes((had) => had.filter((n) => n.id !== note.id))
      setNodes((had) => had.map((n) => (n.id === note.nodeId ? { ...n, noteCount: Math.max(0, n.noteCount - 1) } : n)))
    } catch {
      toast(L('ui.trajectory.couldntDeleteTheComment'))
    }
  }

  // Fold everything, for this visit: the fold lives on each row, not in settings.
  const collapseAll = (): void => setCollapsedAt((n) => n + 1)

  const shown = useMemo(() => (query.trim() ? nodes.filter((n) => matches(n, query)) : nodes), [nodes, query])
  const counts = useMemo(() => tally(nodes), [nodes])
  const newest = useMemo(() => nodes.reduce((at, n) => Math.max(at, n.at), 0), [nodes])
  const scopeName = conversation ? (conversation.kind === 'channel' ? `#${conversation.name}` : conversation.name) : L('ui.trajectory.thisConversation')
  const lede = conversationId ? (threadId ? L('ui.trajectory.inTheThreadOfName', { name: scopeName }) : L('ui.trajectory.inName', { name: scopeName })) : L('ui.trajectory.theWholeOperation')
  // A node whose parent is on another page reads as a root of this one.
  const tops = useMemo(() => {
    const ids = new Set(shown.map((n) => n.id))
    return shown.filter((n) => !n.parentId || !ids.has(n.parentId))
  }, [shown])

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>): void => {
    const at = TABS.indexOf(tab)
    const next: Tab | undefined =
      e.key === 'ArrowRight' ? TABS[(at + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(at - 1 + TABS.length) % TABS.length] : e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length - 1] : undefined
    if (!next) return
    e.preventDefault()
    setTab(next)
    tabRefs.current[next]?.focus?.()
  }

  const ctx: RowCtx = {
    children,
    blobs,
    blobAsked,
    openPayload,
    onCheck,
    notesOf: (node) => byNode[node.id] ?? [],
    composing,
    startCompose,
    draft,
    setDraft,
    editing,
    startEdit,
    onDelete: (note) => void removeNote(note),
    onSave: (node) => void saveNote(node),
    saving,
    me,
    personName,
    collapsedAt,
    searching: !!query.trim()
  }

  return (
    <Sheet
      title={
        <span className="traj__title">
          <Icon name="route" size={18} /> {L('ui.trajectory.title')}
        </span>
      }
      lede={
        <>
          {lede}
          {newest ? <span className="muted"> · {L('ui.trajectory.updatedAt', { ago: ago(newest) })}</span> : null}
        </>
      }
      {...(conversationId ? { back: { label: L('ui.trajectory.backToName', { name: scopeName }), onClick: () => navigate({ kind: 'conversation', id: conversationId }) } } : {})}
    >
      <div className="traj">
        <div className="traj__bar">
          <div className="traj__tabs" role="tablist" aria-label={L('ui.trajectory.title')}>
            <button
              ref={(el) => {
                tabRefs.current.tree = el
              }}
              id="traj-tab-tree"
              role="tab"
              aria-selected={tab === 'tree'}
              aria-controls="traj-panel-tree"
              tabIndex={tab === 'tree' ? 0 : -1}
              className={`traj__tab ${tab === 'tree' ? 'is-active' : ''}`}
              onClick={() => setTab('tree')}
              onKeyDown={onTabKey}
            >
              {L('ui.trajectory.tree')}
            </button>
            <button
              ref={(el) => {
                tabRefs.current.notes = el
              }}
              id="traj-tab-notes"
              role="tab"
              aria-selected={tab === 'notes'}
              aria-controls="traj-panel-notes"
              tabIndex={tab === 'notes' ? 0 : -1}
              className={`traj__tab ${tab === 'notes' ? 'is-active' : ''}`}
              onClick={() => setTab('notes')}
              onKeyDown={onTabKey}
            >
              {L('ui.trajectory.comments')}
            </button>
          </div>
          <span className="grow" />
          {tab === 'tree' && (
            <>
              <input className="traj__search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={L('ui.trajectory.searchTheTrajectory')} aria-label={L('ui.trajectory.searchTheTrajectory')} />
              <button className="btn btn--ghost btn--sm" onClick={collapseAll} disabled={!nodes.length}>
                {L('ui.trajectory.collapseAll')}
              </button>
            </>
          )}
        </div>

        <div
          className="traj__panel"
          id={`traj-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`traj-tab-${tab}`}
          aria-busy={tab === 'tree' ? !loaded : notesLoading || !notesLoaded}
        >
          {tab === 'tree' ? (
            <>
              {!failed && (
                <p className="traj__counts" role={loaded ? undefined : 'status'}>
                  {loaded ? L('ui.trajectory.stepsCheckedComments', { steps: counts.steps, checked: counts.checked, notes: counts.notes }) : L('ui.trajectory.opening')}
                </p>
              )}
              {failed && (
                <p className="read-empty" role="alert">
                  {L('ui.trajectory.couldntLoadTheTrajectory')}
                </p>
              )}
              {!failed && loaded && !nodes.length && <p className="read-empty">{L('ui.trajectory.nothingHereYet')}</p>}
              {!failed && loaded && !!nodes.length && !shown.length && <p className="read-empty">{L('ui.trajectory.nothingMatchesThat', { query })}</p>}
              <div className="traj__tree">
                {tops.map((n) => (
                  <TrajectoryRow key={n.id} node={n} depth={0} ctx={ctx} />
                ))}
              </div>
              {nextBefore !== null && (
                <button className="btn btn--ghost btn--sm traj__older" onClick={older}>
                  {L('ui.trajectory.loadOlder')}
                </button>
              )}
            </>
          ) : (
            <Comments
              notes={notes}
              loading={notesLoading}
              loaded={notesLoaded}
              failed={notesFailed}
              next={notesNext}
              onOlder={() => notesNext !== null && loadNotes(notesNext)}
              personFilter={personFilter}
              setPersonFilter={setPersonFilter}
              agentFilter={agentFilter}
              setAgentFilter={setAgentFilter}
              conversationFilter={conversationFilter}
              setConversationFilter={setConversationFilter}
              days={days}
              setDays={setDays}
              checkedOnly={checkedOnly}
              setCheckedOnly={setCheckedOnly}
              onSaveEdit={saveEdit}
              onDelete={(note) => void removeNote(note)}
              personName={personName}
              me={me}
              onSee={(note) =>
                navigate({
                  kind: 'trajectory',
                  ...(note.conversationId ? { conversationId: note.conversationId } : {}),
                  ...(note.messageId ? { messageId: note.messageId } : {}),
                  node: note.nodeId,
                  tab: 'tree'
                })
              }
            />
          )}
        </div>
      </div>
    </Sheet>
  )
}

// ---------- one node of the tree ----------

interface RowCtx {
  children: Map<string, TrajectoryNode[]>
  blobs: Record<string, string | null>
  blobAsked: Record<string, 'loading' | 'failed'>
  openPayload: (node: TrajectoryNode) => void
  onCheck: (node: TrajectoryNode, checked: boolean) => void
  notesOf: (node: TrajectoryNode) => TrajectoryNote[]
  composing: string | null
  startCompose: (node: TrajectoryNode) => void
  draft: string
  setDraft: (text: string) => void
  editing: string | null
  startEdit: (note: TrajectoryNote) => void
  onDelete: (note: TrajectoryNote) => void
  onSave: (node: TrajectoryNode) => void
  saving: boolean
  me: string
  personName: (id: string) => string
  collapsedAt: number
  searching: boolean
}

function TrajectoryRow({ node, depth, ctx }: { node: TrajectoryNode; depth: number; ctx: RowCtx }): ReactNode {
  // A step starts open; what kept a payload starts closed, so nothing heavy is read until it is asked.
  // The fold lives on this visit only: no node key goes into settings.folded.
  const [folded, setFolded] = useState<boolean>(() => node.hasBlob)
  const kids = ctx.children.get(node.id) ?? []
  // Searching shows what it found, wherever it sits (but a payload still waits for its click).
  const open = (ctx.searching && !node.hasBlob) || !folded
  // "Fold everything" closes what is open, including what was opened by hand since the page opened.
  useEffect(() => {
    if (ctx.collapsedAt) setFolded(true)
  }, [ctx.collapsedAt])
  const noted = ctx.notesOf(node)
  const status = statusOf(node.status)
  const agent = useStore((s) => (node.agentId ? agentById(s, node.agentId) : undefined))
  // What the line says: the node's own title, else the agent it replies for, else what kind it is.
  const label = node.title || (node.kind === 'reply' && agent ? agent.name : '') || kindLabel(node.kind)
  const hasBody = kids.length > 0 || node.hasBlob

  const toggle = (): void => {
    setFolded(open)
    if (!open && node.hasBlob) ctx.openPayload(node)
  }

  return (
    <div className={`traj-node traj-node--${node.kind}`} data-trajectory-node={node.id} tabIndex={-1} style={depth ? { marginLeft: `${Math.min(depth, 6) * 16}px` } : undefined}>
      <div className="traj-node__head">
        <input
          type="checkbox"
          className="traj-node__check"
          checked={!!node.checkedBy}
          title={node.checkedBy ? L('ui.trajectory.markedBy', { name: ctx.personName(node.checkedBy) }) : L('ui.trajectory.markThisStep')}
          aria-label={node.checkedBy ? L('ui.trajectory.unmarkThisStep') : L('ui.trajectory.markThisStep')}
          onChange={(e) => ctx.onCheck(node, e.target.checked)}
        />
        <button className={`traj-node__fold ${open ? 'is-open' : ''}`} aria-expanded={open} onClick={toggle} disabled={!hasBody}>
          <span className="traj-node__chev">
            <Icon name="chevron" size={12} />
          </span>
          {agent ? <AgentAvatar agent={agent} size={18} /> : <Icon name={kindIcon(node.kind)} size={14} />}
          <span className="traj-node__label">
            <strong>{label}</strong>
            {node.tool && <code className="traj-node__tool">{node.tool}</code>}
            {node.detail && <span className="traj-node__detail"> {node.detail}</span>}
          </span>
        </button>
        <span className="traj-node__meta">
          {node.ms !== null && <span className="muted num">{durationOrDash(node.ms ?? undefined)}</span>}
          {status && <span className={`traj-status is-${status.tone}`}>{status.label}</span>}
          <span className="muted num">{time(node.at)}</span>
          <button
            className={`icon-btn icon-btn--sm traj-node__note-btn ${noted.length ? 'has-notes' : ''}`}
            title={L('ui.trajectory.commentOnThisStep')}
            aria-label={L('ui.trajectory.commentsCount', { count: node.noteCount })}
            aria-expanded={ctx.composing === node.id}
            onClick={() => ctx.startCompose(node)}
          >
            <Icon name="bubble" size={13} />
            {node.noteCount > 0 && <span className="traj-node__count">{node.noteCount}</span>}
          </button>
        </span>
      </div>

      {open && (
        <div className="traj-node__body">
          {node.kind !== 'job' && node.kind !== 'reply' && node.detail && <p className="traj-node__full">{node.detail}</p>}
          {node.hasBlob && <Payload node={node} blob={ctx.blobs[node.id]} asked={ctx.blobAsked[node.id]} onOpen={() => ctx.openPayload(node)} />}
          {kids.length > 0 && <div className="traj-node__kids">{kids.map((kid) => <TrajectoryRow key={kid.id} node={kid} depth={depth + 1} ctx={ctx} />)}</div>}
        </div>
      )}

      {(ctx.composing === node.id || noted.length > 0) && (
        <div className="traj-node__notes">
          {noted.map((note) => (
            <div key={note.id} className="traj-note">
              <div className="traj-note__head">
                <strong>{ctx.personName(note.personId)}</strong>
                <span className="muted small">
                  {time(note.at)}
                  {note.editedAt ? ` · ${L('ui.trajectory.edited')}` : ''}
                </span>
                <span className="grow">
                  {note.personId === ctx.me && (
                    <>
                      <button className="link small" onClick={() => ctx.startEdit(note)}>
                        {L('ui.trajectory.edit')}
                      </button>
                      <button className="link small" onClick={() => ctx.onDelete(note)}>
                        {L('ui.trajectory.delete')}
                      </button>
                    </>
                  )}
                </span>
              </div>
              <p className="traj-note__text">{note.text}</p>
            </div>
          ))}
          {ctx.composing === node.id && (
            <div className="traj-note__compose">
              <textarea rows={3} value={ctx.draft} placeholder={L('ui.trajectory.whatDoYouWantToRemember')} aria-label={L('ui.trajectory.whatDoYouWantToRemember')} onChange={(e) => ctx.setDraft(e.target.value)} />
              <div className="row row--between">
                <button className="link small" onClick={() => ctx.startCompose(node)}>
                  {L('ui.trajectory.cancel')}
                </button>
                <button className="btn btn--sm btn--primary" disabled={!ctx.draft.trim() || ctx.saving} onClick={() => ctx.onSave(node)}>
                  {ctx.editing ? L('ui.trajectory.saveChanges') : L('ui.trajectory.save')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// What was sent to the model, or what came back: read when opened, never with the tree. A payload the
// person may not see arrives with `hasBlob: false`, like one that was never kept: nothing to open.
function Payload({ node, blob, asked, onOpen }: { node: TrajectoryNode; blob: string | null | undefined; asked?: 'loading' | 'failed'; onOpen: () => void }): ReactNode {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (blob === undefined && asked === undefined) onOpen()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob, asked])
  if (asked === 'failed')
    return (
      <p className="read-empty" role="alert">
        {L('ui.trajectory.couldntOpenThisPayload')}{' '}
        <button type="button" className="link small" onClick={onOpen}>
          {L('ui.conversation.tryAgain')}
        </button>
      </p>
    )
  if (blob === undefined) return <p className="read-empty">{L('ui.trajectory.opening')}</p>
  if (blob === null) return <p className="read-empty">{L('ui.trajectory.thisPayloadIsGone')}</p>
  return (
    <div className="traj-payload">
      <pre className="step__output-full">{blob}</pre>
      <div className="traj-payload__foot">
        {node.blobCut && <span className="muted small">{L('ui.trajectory.cutWhenItWasKept')}</span>}
        {node.blobBytes !== null && <span className="muted small">{L('ui.trajectory.bytesKept', { size: sizeOf(node.blobBytes ?? 0) })}</span>}
        <span className="grow" />
        <button
          className="icon-btn icon-btn--sm"
          title={copied ? L('ui.trajectory.copied') : L('ui.trajectory.copy')}
          aria-label={L('ui.trajectory.copyThePayload')}
          onClick={() => void navigator.clipboard?.writeText(blob).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
        >
          <Icon name={copied ? 'check' : 'copy'} size={13} />
        </button>
      </div>
    </div>
  )
}

// ---------- every comment, in one list ----------

function Comments(p: {
  notes: TrajectoryNote[]
  loading: boolean
  loaded: boolean
  failed: boolean
  next: number | null
  onOlder: () => void
  personFilter: string
  setPersonFilter: (id: string) => void
  agentFilter: string
  setAgentFilter: (id: string) => void
  conversationFilter: string
  setConversationFilter: (id: string) => void
  days: number | undefined
  setDays: (days: number | undefined) => void
  checkedOnly: boolean
  setCheckedOnly: (on: boolean) => void
  onSaveEdit: (note: TrajectoryNote, text: string) => Promise<boolean>
  onDelete: (note: TrajectoryNote) => void
  personName: (id: string) => string
  me: string
  onSee: (note: TrajectoryNote) => void
}): ReactNode {
  const people = useStore((s) => s.people)
  const agents = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const busy = p.loading || !p.loaded
  const where = (note: TrajectoryNote): string => {
    const conv = conversations.find((c) => c.id === note.conversationId)
    if (!conv) return ''
    return conv.kind === 'channel' ? `#${conv.name}` : conv.name
  }
  // Grouped by day, the newest first: the way a reading list of notes reads.
  const days = useMemo(() => {
    const out: { at: number; notes: TrajectoryNote[] }[] = []
    for (const note of p.notes) {
      const day = new Date(note.at).setHours(0, 0, 0, 0)
      const last = out.at(-1)
      if (last && last.at === day) last.notes.push(note)
      else out.push({ at: day, notes: [note] })
    }
    return out
  }, [p.notes])

  return (
    <div className="traj-notes">
      <p className="traj__counts">{L('ui.trajectory.everyCommentInOnePlace')}</p>
      <div className="traj-notes__filters">
        <Select aria-label={L('ui.trajectory.whoWrote')} className="traj-notes__filter" value={p.personFilter} onChange={(v) => p.setPersonFilter(v ?? ALL)} options={[{ value: ALL, label: L('ui.trajectory.everyone') }, ...people.map((x) => ({ value: x.id, label: x.name }))]} />
        <Select aria-label={L('ui.trajectory.whichAgent')} className="traj-notes__filter" value={p.agentFilter} onChange={(v) => p.setAgentFilter(v ?? ALL)} options={[{ value: ALL, label: L('ui.trajectory.everyAgent') }, ...agents.map((a) => ({ value: a.id, label: a.name }))]} />
        <Select
          aria-label={L('ui.trajectory.whichConversation')}
          className="traj-notes__filter"
          value={p.conversationFilter}
          onChange={(v) => p.setConversationFilter(v ?? ALL)}
          options={[{ value: ALL, label: L('ui.trajectory.everyConversation') }, ...conversations.map((c) => ({ value: c.id, label: c.kind === 'channel' ? `#${c.name}` : c.name }))]}
        />
        <div className="segmented" role="radiogroup" aria-label={L('ui.trajectory.period')}>
          {TRAJ_DAYS.map((d) => (
            <button key={d ?? 'all'} type="button" role="radio" aria-checked={p.days === d} className={p.days === d ? 'is-active' : ''} onClick={() => p.setDays(d)}>
              {d === 7 ? L('ui.trajectory.week') : d === 30 ? L('ui.trajectory.month') : L('ui.trajectory.allTime')}
            </button>
          ))}
        </div>
        <label className="traj-notes__check">
          <input type="checkbox" checked={p.checkedOnly} onChange={(e) => p.setCheckedOnly(e.target.checked)} /> {L('ui.trajectory.onlyMarked')}
        </label>
      </div>

      {p.failed && (
        <p className="read-empty" role="alert">
          {L('ui.trajectory.couldntLoadTheComments')}
        </p>
      )}
      {!p.failed && busy && (
        <p className="read-empty" role="status">
          {L('ui.trajectory.opening')}
        </p>
      )}
      {!p.failed && !busy && !p.notes.length && <p className="read-empty">{L('ui.trajectory.noCommentsYet')}</p>}
      {!busy &&
        days.map((day) => (
          <section key={day.at} className="traj-day">
            <h3 className="traj-day__title">{new Date(day.at).toLocaleDateString(locale(), { day: '2-digit', month: 'long', year: 'numeric' })}</h3>
            {day.notes.map((note) => (
              <article key={note.id} className="traj-note traj-note--list">
                <div className="traj-note__head">
                  <strong>{p.personName(note.personId)}</strong>
                  <span className="muted small">
                    {time(note.at)}
                    {note.editedAt ? ` · ${L('ui.trajectory.edited')}` : ''}
                  </span>
                  <span className="grow">
                    {note.personId === p.me && editing !== note.id && (
                      <>
                        <button
                          className="link small"
                          onClick={() => {
                            setEditing(note.id)
                            setText(note.text)
                          }}
                        >
                          {L('ui.trajectory.edit')}
                        </button>
                        <button className="link small" onClick={() => p.onDelete(note)}>
                          {L('ui.trajectory.delete')}
                        </button>
                      </>
                    )}
                  </span>
                </div>
                {editing === note.id ? (
                  <div className="traj-note__compose">
                    <textarea rows={3} value={text} aria-label={L('ui.trajectory.editTheComment')} onChange={(e) => setText(e.target.value)} />
                    <div className="row row--between">
                      <button className="link small" onClick={() => setEditing(null)}>
                        {L('ui.trajectory.cancel')}
                      </button>
                      <button
                        className="btn btn--sm btn--primary"
                        disabled={!text.trim()}
                        onClick={() =>
                          void p.onSaveEdit(note, text).then((ok) => {
                            if (ok) setEditing(null)
                          })
                        }
                      >
                        {L('ui.trajectory.saveChanges')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="traj-note__text">{note.text}</p>
                )}
                <p className="traj-note__where muted small">
                  {note.nodeTitle && <span>{note.nodeTitle}</span>}
                  {where(note) && <span>{note.nodeTitle ? ' · ' : ''}{where(note)}</span>}
                  {note.agentId && <span> · {agents.find((a) => a.id === note.agentId)?.name ?? ''}</span>}
                  <button className="link small" onClick={() => p.onSee(note)}>
                    {L('ui.trajectory.seeTheStep')}
                  </button>
                </p>
              </article>
            ))}
          </section>
        ))}
      {!p.failed && !busy && p.next !== null && (
        <button className="btn btn--ghost btn--sm traj__older" onClick={p.onOlder}>
          {L('ui.trajectory.loadOlder')}
        </button>
      )}
    </div>
  )
}
