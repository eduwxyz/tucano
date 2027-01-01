// The organogram (src/shared/org.ts) as a board: every agent is a card that goes where I put it, me
// at the top, and a line from whoever is above to whoever answers to them. The board pans and zooms.
// A line is made by pulling one from a card's dot to another card, and unmade from the line itself.
// Work handed down (src/core/delegations.ts) shows as it happens: the line it travels lights up and a
// dot runs along it, the card says what its agent is doing right now. A click on a card opens what
// there is to know and change about it; the box at the bottom asks it something without leaving.
import { L } from '../../../shared/lang'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { bossOf, channelsOf, depthBelow, directReports, entriesOf, headsOf, orgTree, possibleBosses, reportsOf, sectorName } from '../../../shared/org'
import { above, BOARD, boundsOf, curve, fitView, MAX_K, ME, MIN_K, pathBetween, spotsOf, tidyLayout, toBoard, under, zoomAt, type Point, type Spots, type View } from '../../../shared/org-layout'
import { amAdmin, isTeam, navigate, openDm, openThread, makeWithTuca, saveAgent, setTab, updateSettings, useStore, workingOn, type Agent, type Conversation, type Delegation, type Message } from '../store'
import { askWay, SectorPanel, SectorZones, sectorLink } from './OrgSectors'
import { OrgAsk } from './OrgAsk'
import { Sheet } from './Pages'
import { Select } from './Select'
import { ago, AgentAvatar, Icon, ownColor } from './ui'
import { MyAvatar } from './PersonPicture'
import { useVisibleClock } from '../visible-clock'

const UNDO_MS = 9000 // how long a change to who answers to whom can be taken back from the board
const SLOP = 4 // px a pointer moves before a press becomes a drag
const ASK_ROOM = 64 // what the box that asks takes at the bottom of the board
const SIDE_ROOM = 352 // and the agent picked, at its right
const NO_VIEW: View = { x: 0, y: 0, k: 1 }

const snip = (text: string, max = 70): string => {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}
// What a reply at work is doing right now, in a few words.
const doingNow = (m: Message | undefined): string => {
  const step = m?.run?.steps.at(-1)
  return step ? snip(step.detail ? `${step.label}: ${step.detail}` : step.label, 46) : L('ui.orgChart.workingNow')
}
// What the pointer is doing between a press and its release.
type Gesture =
  | { kind: 'pan'; x: number; y: number; view: View }
  | { kind: 'card'; id: string; ids: string[]; x: number; y: number; k: number; dragged: boolean }
  | { kind: 'link'; from: string; side: 'out' | 'in' }

export function OrgPage(): ReactNode {
  const all = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  const me = useStore((s) => s.me)
  const saved = useStore((s) => s.settings?.orgLayout)
  const admin = useStore(amAdmin)
  const on = useStore(workingOn)
  const delegations = useStore((s) => s.delegations)
  const agents = all.filter(isTeam)
  const byId = new Map(agents.map((a) => [a.id, a]))
  const { roots, loose } = orgTree(agents)
  // An agent going on by itself in its DM with whoever asked (a private hand-off) is no request between two agents.
  const requests = delegations.filter((d) => !d.private && byId.has(d.from) && byId.has(d.to))
  const open = requests.filter((d) => d.state === 'open')
  // The one the person talks to, when one agent tops teams of their own: the sectors hang from it.
  const entries = entriesOf(agents)
  const entry = entries[0]
  const tidy = tidyLayout(roots, loose, BOARD, entries.map((e) => e.id))
  const base = spotsOf([ME, ...agents.map((a) => a.id)], tidy.spots, saved)

  const board = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const zoomLabel = useRef<HTMLButtonElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const hover = useRef<string | null>(null)
  const [room, setRoom] = useState({ w: 0, h: 0 })
  const [stored, setView] = useState<View | null>(null)
  // While the board is being moved or zoomed, the view lives here and goes straight to the page: the cards,
  // the lines and the zones aren't drawn again on every step, only once when the move ends.
  const live = useRef<View | null>(null)
  const storedNow = useRef<View | null>(null)
  storedNow.current = stored
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const paint = (v: View): void => {
    live.current = v
    const el = board.current
    if (stage.current) stage.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`
    if (el) {
      el.classList.add('is-panning')
      el.style.backgroundSize = `${24 * v.k}px ${24 * v.k}px`
      el.style.backgroundPosition = `${v.x}px ${v.y}px`
    }
    const pct = `${Math.round(v.k * 100)}%`
    if (zoomLabel.current && zoomLabel.current.textContent !== pct) zoomLabel.current.textContent = pct // new text lays the page out again
  }
  const settle = (): void => {
    clearTimeout(settleTimer.current)
    const v = live.current
    board.current?.classList.remove('is-panning')
    if (!v) return
    live.current = null
    setView(v)
  }
  useEffect(() => () => clearTimeout(settleTimer.current), [])
  // The view right now, even in the middle of a move; and a view set from a button, which ends any move.
  const current = (): View => live.current ?? storedNow.current ?? NO_VIEW
  const show = (v: View): void => {
    clearTimeout(settleTimer.current)
    live.current = null
    board.current?.classList.remove('is-panning')
    setView(v)
  }
  const [sent, setSent] = useState<string | null>(null) // whoever was just asked something, for a moment
  const mine = useRef(false) // I moved or zoomed the board: it stays where I left it
  const [moved, setMoved] = useState<{ ids: string[]; dx: number; dy: number } | null>(null)
  const [link, setLink] = useState<{ from: string; side: 'out' | 'in'; to: Point } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [sector, setSector] = useState<string | null>(null) // the head of the sector picked, instead of a card
  const [edge, setEdge] = useState<string | null>(null) // the one below, of the line picked
  const [error, setError] = useState<string | null>(null)
  // The last change to who answers to whom: what it was, in words, and how each one stood before it.
  const [undo, setUndo] = useState<{ text: string; was: [string, string | null][] } | null>(null)
  const view = live.current ?? stored ?? NO_VIEW
  const spot = (id: string): Point => {
    const p = base[id] ?? { x: 0, y: 0 }
    return moved?.ids.includes(id) ? { x: p.x + moved.dx, y: p.y + moved.dy } : p
  }
  // With nobody answering to anybody a word on how it works takes the left of the board: the cards fit beside it.
  const fitTo = (spots: Spots, coach = roots.length === 0): void => {
    if (!room.w) return
    const wide = room.w > 900
    const left = coach && wide ? 380 : 0
    const right = (picked || sector) && wide ? SIDE_ROOM : 0
    const v = fitView(boundsOf(Object.values(spots)), { w: room.w - left - right, h: room.h - ASK_ROOM })
    mine.current = false
    show({ ...v, x: v.x + left })
  }
  const fit = (): void => fitTo(base)

  useLayoutEffect(() => {
    const el = board.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const read = (): void => setRoom({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Everything in sight when the page opens, when the window changes (unless I moved the board myself),
  // and when the first line is made or the last one goes: the cards change places then.
  const bare = roots.length === 0
  useEffect(() => {
    if (!mine.current) fit()
  }, [room.w, room.h]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stored) fit()
  }, [bare]) // eslint-disable-line react-hooks/exhaustive-deps
  // The agent picked opens at the side: the cards make room, unless the board is where I left it.
  const sided = !!picked || !!sector
  useEffect(() => {
    if (stored && !mine.current) fit()
  }, [sided]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), UNDO_MS)
    return () => clearTimeout(t)
  }, [undo])
  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setSent(null), 2600)
    return () => clearTimeout(t)
  }, [sent])
  // Two fingers move the board; a pinch (or ⌘/Ctrl and the wheel) zooms where the pointer is.
  useEffect(() => {
    const el = board.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if ((e.target as Element).closest?.('.org-side, .org-ask-wrap, .org-coach')) return
      e.preventDefault()
      mine.current = true
      const r = el.getBoundingClientRect()
      const now = live.current ?? storedNow.current ?? NO_VIEW
      paint(e.ctrlKey || e.metaKey ? zoomAt(now, { x: e.clientX - r.left, y: e.clientY - r.top }, now.k * Math.exp(-e.deltaY * 0.01)) : { ...now, x: now.x - e.deltaX, y: now.y - e.deltaY })
      // The wheel has no end: the move is over when it stops for a moment.
      clearTimeout(settleTimer.current)
      settleTimer.current = setTimeout(settle, 140)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const channels = (id: string): Conversation[] => channelsOf(conversations, id)
  const put = async (id: string, to: string | null): Promise<boolean> => {
    const agent = byId.get(id)
    if (!agent || (agent.reportsTo ?? null) === to) return false
    try {
      await saveAgent({ ...agent, reportsTo: to ?? undefined }, channels(id).map((c) => c.id))
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    }
  }
  // One change (several agents at once, from the start's pick), which can be taken back for a moment.
  const moveAll = async (ids: string[], to: string | null, said?: string): Promise<void> => {
    setError(null)
    const was: [string, string | null][] = []
    for (const id of ids) {
      const before = byId.get(id)?.reportsTo ?? null
      if (await put(id, to)) was.push([id, before])
    }
    if (!was.length) return
    const who = byId.get(was[0]![0])?.name ?? ''
    const boss = to ? byId.get(to)?.name : undefined
    setUndo({ was, text: said ?? (boss ? L('ui.orgChart.whoAnswersToBossNow', { who, boss }) : L('ui.orgChart.whoAnswersToNoOneNow', { who })) })
  }
  const move = (id: string, to: string | null): Promise<void> => moveAll([id], to)
  const takeBack = async (): Promise<void> => {
    if (!undo) return
    setUndo(null)
    setError(null)
    // Latest first, so a line that depended on another is undone before it.
    for (const [id, to] of [...undo.was].reverse()) await put(id, to)
  }
  // `id` may answer to `boss` unless it already does or that closes a loop.
  const takes = (boss: string, id: string): boolean => {
    const agent = byId.get(id)
    return !!agent && agent.reportsTo !== boss && possibleBosses(agents, id).some((a) => a.id === boss)
  }
  // A line pulled from under a card ends on whoever will answer to it; from above, on whoever it will
  // answer to (on me: to no one).
  const lands = (from: string, side: 'out' | 'in', target: string): boolean =>
    target !== from && (side === 'out' ? target !== ME && takes(from, target) : target === ME ? !!byId.get(from)?.reportsTo : takes(target, from))

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = board.current?.getBoundingClientRect?.()
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) }
  }
  const begin = (g: Gesture): void => {
    gesture.current = g
    const onMove = (e: PointerEvent): void => {
      if (g.kind === 'pan') (mine.current = true), paint({ ...g.view, x: g.view.x + e.clientX - g.x, y: g.view.y + e.clientY - g.y })
      else if (g.kind === 'link') setLink({ from: g.from, side: g.side, to: toBoard(current(), local(e)) })
      else {
        const dx = e.clientX - g.x
        const dy = e.clientY - g.y
        if (!g.dragged && Math.hypot(dx, dy) < SLOP) return
        g.dragged = true // a drag, not a click, even for whoever can't move anything
        if (admin) setMoved({ ids: g.ids, dx: dx / g.k, dy: dy / g.k })
      }
    }
    const onUp = (e: PointerEvent): void => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      gesture.current = null
      if (g.kind === 'pan') settle()
      else if (g.kind === 'link') {
        const target = hover.current
        setLink(null)
        setOver(null)
        if (target && lands(g.from, g.side, target)) void (g.side === 'out' ? move(target, g.from) : move(g.from, target === ME ? null : target))
      } else if (g.kind === 'card') {
        setMoved(null)
        if (!g.dragged) return void (g.id !== ME && (setEdge(null), setSector(null), setPicked((p) => (p === g.id ? null : g.id))))
        if (!admin) return
        // Once something is placed by hand, everything stays where it is: the board is mine from then on.
        const dx = (e.clientX - g.x) / g.k
        const dy = (e.clientY - g.y) / g.k
        const next: Spots = {}
        for (const [id, p] of Object.entries(base)) next[id] = g.ids.includes(id) ? { x: Math.round(p.x + dx), y: Math.round(p.y + dy) } : { x: Math.round(p.x), y: Math.round(p.y) }
        updateSettings({ orgLayout: next })
      }
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onUp)
  }
  const press = (e: ReactPointerEvent): boolean => (e.button ?? 0) === 0
  const onBoard = (e: ReactPointerEvent): void => {
    if (!press(e) || (e.target as Element).closest('.org-card, .org-side, .org-ask-wrap, .org-coach, .org-tools, .org-edge-x, .orgb__hit, .org-zone__tag')) return
    setPicked(null)
    setSector(null)
    setEdge(null)
    begin({ kind: 'pan', x: e.clientX, y: e.clientY, view: current() })
  }
  // A card takes everyone below along, like a branch; with ⌥, it goes alone.
  const onCard = (id: string) => (e: ReactPointerEvent): void => {
    if (!press(e)) return
    begin({ kind: 'card', id, ids: id === ME || e.altKey ? [id] : [id, ...reportsOf(agents, id).map((a) => a.id)], x: e.clientX, y: e.clientY, k: current().k, dragged: false })
  }
  const onPort = (id: string, side: 'out' | 'in') => (e: ReactPointerEvent): void => {
    if (!press(e)) return
    e.stopPropagation()
    setPicked(null)
    setSector(null)
    setEdge(null)
    setLink({ from: id, side, to: toBoard(current(), local(e)) })
    begin({ kind: 'link', from: id, side })
  }
  const enter = (id: string) => (): void => {
    hover.current = id
    if (gesture.current?.kind === 'link') setOver(id)
  }
  const leave = (id: string) => (): void => {
    if (hover.current === id) hover.current = null
    setOver((o) => (o === id ? null : o))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = (e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')
      if (e.key === 'Escape') (setPicked(null), setSector(null), setEdge(null))
      else if (e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey && undo && !typing) (e.preventDefault(), void takeBack())
      else if ((e.key === 'Backspace' || e.key === 'Delete') && edge && admin && !typing) (void move(edge, null), setEdge(null))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // The lines each open request travels, and which way: down while it's being done, up while a question waits.
  // Between colleagues it goes up to the agent both answer to and down the other side.
  const flowing = new Map<string, 'down' | 'up'>()
  const bossId = (id: string): string | undefined => bossOf(agents, byId.get(id)!)?.id
  const heads = headsOf(agents)
  const sectorAsks = open.filter((d) => askWay(agents, d) === 'sector')
  // A request to a sector from the entry point right above its head: down the line between the two.
  const handedDown = (d: Delegation): boolean => bossId(d.to) === d.from
  for (const d of open) {
    if (askWay(agents, d) === 'up') {
      // Up every line between the two: straight to the sector's head it passes whoever is in the middle.
      for (const [boss, below] of pathBetween(bossId, d.to, d.from)) flowing.set(`${boss}>${below}`, 'up')
      continue
    }
    const hops = pathBetween(bossId, d.from, d.to)
    const shared = hops.length ? undefined : bossId(d.from)
    const way: [string, 'down' | 'up'][] = hops.length
      ? hops.map(([boss, below]) => [`${boss}>${below}`, d.asking ? 'up' : 'down'])
      : shared && shared === bossId(d.to)
        ? [[`${shared}>${d.from}`, d.asking ? 'down' : 'up'], [`${shared}>${d.to}`, d.asking ? 'up' : 'down']]
        : []
    for (const [line, dir] of way) flowing.set(line, dir === 'up' ? 'up' : flowing.get(line) ?? 'down')
  }
  const lines = [
    ...roots.map((r) => ({ from: ME, to: r.agent.id })),
    ...agents.flatMap((a) => {
      const boss = bossOf(agents, a)
      return boss ? [{ from: boss.id, to: a.id }] : []
    })
  ].map((l) => ({ ...l, a: under(spot(l.from)), b: above(spot(l.to)) }))

  const levels = roots.length ? 1 + Math.max(...roots.map((r) => depthBelow(agents, r.agent.id))) : 0
  const inTree = agents.length - loose.length
  const lede = roots.length
    ? [
        inTree === 1 ? L('ui.orgChart.n1Agent') : L('ui.orgChart.intreeAgents', { inTree }),
        levels === 1 ? L('ui.orgChart.n1Level') : L('ui.orgChart.levelsLevels', { levels }),
        ...(heads.length ? [heads.length === 1 ? L('ui.orgChart.n1Sector') : L('ui.orgChart.headscountSectors', { headsCount: heads.length })] : []),
        open.length ? (open.length === 1 ? L('ui.orgChart.n1RequestUnderWay') : L('ui.orgChart.opencountRequestsUnderWay', { openCount: open.length })) : L('ui.orgChart.noRequestUnderWay'),
        ...(sectorAsks.length ? [sectorAsks.length === 1 ? L('ui.orgChart.n1RequestBetweenSectors') : L('ui.orgChart.sectoraskscountRequestsBetweenSectors', { sectorAsksCount: sectorAsks.length })] : [])
      ].join(' · ')
    : L('ui.orgChart.whoAnswersToWhomAndWhatIs')
  const goLive = (m: Message): void => (navigate({ kind: 'conversation', id: m.conversationId, message: m.threadId ?? m.id }), void (m.threadId && openThread(m.threadId)))
  const chosen = picked ? byId.get(picked) : undefined
  const sectorHead = sector ? heads.find((h) => h.id === sector) : undefined
  // Whoever the box at the bottom talks to: the card picked, or else whoever is at the top.
  const asked = chosen ?? entry ?? roots[0]?.agent
  const zoom = (f: number): void => ((mine.current = true), show(zoomAt(current(), { x: room.w / 2, y: room.h / 2 }, current().k * f)))
  const size = { width: BOARD.w, height: BOARD.h }
  const cut = lines.find((l) => l.to === edge && l.from !== ME)

  return (
    <Sheet
      fill
      title={L('ui.orgChart.team')}
      lede={lede}
      actions={
        admin ? (
          <>
            {saved && (
              <button className="btn btn--ghost btn--sm org-tidy" title={L('ui.orgChart.putsEachCardBackInItsPlace')} onClick={() => (updateSettings({ orgLayout: null as unknown as undefined }), fitTo(tidy.spots))}>
                {L('ui.orgChart.tidyUp')}
              </button>
            )}
            <button className="btn btn--primary btn--sm" title={L('ui.orgChart.newAgentOpensTuca')} onClick={makeWithTuca}>
              <Icon name="plus" size={14} /> {L('ui.orgChart.newAgent')}
            </button>
          </>
        ) : undefined
      }
    >
      {requests.length > 0 && <TeamRequests requests={requests} agents={agents} byId={byId} on={on} />}
      {error && <p className="field__error org-error" role="alert">{error}</p>}

      <div
        ref={board}
        className={`orgb ${moved ? 'is-moving' : ''} ${link ? 'is-linking' : ''} ${chosen || sectorHead ? 'has-side' : ''}`}
        style={{ backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown={onBoard}
      >
        <div ref={stage} className="orgb__stage" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <SectorZones agents={agents} spot={spot} admin={admin} picked={sector} onPick={(id) => (setPicked(null), setEdge(null), setSector(sector === id ? null : id))} />
          <svg className="orgb__lines" width="1" height="1" aria-hidden="true">
            {lines.map((l) => {
              const flow = flowing.get(`${l.from}>${l.to}`)
              const routed = base === tidy.spots && !moved ? tidy.routes[`${l.from}>${l.to}`] : undefined
              const d = routed ?? curve(l.a, l.b)
              const mine = l.from === ME
              return (
                <g key={`${l.from}>${l.to}`} className={`${mine ? 'is-me' : ''} ${flow ? `is-flow is-${flow}` : ''} ${edge === l.to && !mine ? 'is-picked' : ''}`}>
                  <path d={d} className="orgb__line" />
                  {flow && (
                    <circle r="4.5" className="orgb__dot">
                      <animateMotion dur="1.6s" repeatCount="indefinite" path={d} keyPoints={flow === 'up' ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" />
                    </circle>
                  )}
                  {admin && !mine && <path d={d} className="orgb__hit" onPointerDown={(e) => (e.stopPropagation(), setPicked(null), setEdge(edge === l.to ? null : l.to))} />}
                </g>
              )
            })}
            {sectorAsks.filter((d) => !handedDown(d)).map((d) => {
              const x = sectorLink(spot(d.from), spot(d.to))
              return <path key={d.id} d={x.d} className="org-xline" />
            })}
            {link && <path className="orgb__line is-new" d={link.side === 'out' ? curve(under(spot(link.from)), link.to) : curve(link.to, above(spot(link.from)))} />}
          </svg>
          {sectorAsks.map((d) => {
            // From an entry point it travels the line already there, lit: the label sits on that line.
            const a = under(spot(d.from))
            const b = above(spot(d.to))
            const x = handedDown(d) ? { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } } : sectorLink(spot(d.from), spot(d.to))
            return (
              <span key={d.id} className="org-xlabel" style={{ left: x.mid.x, top: x.mid.y }}>
                <Icon name="send" size={12} />
                {L('ui.orgChart.requestToSectorname2', { sectorName: sectorName(byId.get(d.to)!, L('ui.orgChart.sectorOf')), sectorName2: sectorName(byId.get(d.to)!, 'Sector of') })}
              </span>
            )
          })}
          {cut && admin && (
            <button
              className="org-edge-x"
              style={{ left: (cut.a.x + cut.b.x) / 2, top: (cut.a.y + cut.b.y) / 2 }}
              title={L('ui.orgChart.nameStopsAnsweringToName2', { name: byId.get(cut.to)?.name, name2: byId.get(cut.from)?.name })}
              aria-label={L('ui.orgChart.removeTheLink')}
              onClick={() => (void move(cut.to, null), setEdge(null))}
            >
              <Icon name="x" size={12} />
            </button>
          )}
          {(() => {
            const p = spot(ME)
            const target = !!link && lands(link.from, link.side, ME)
            return (
              <div
                className={`org-card org-card--me ${moved?.ids.includes(ME) ? 'is-moving' : ''} ${target ? 'is-target' : ''} ${target && over === ME ? 'is-over' : ''} ${link && !target ? 'is-dim' : ''}`}
                data-org={ME}
                style={{ left: p.x, top: p.y, ...size }}
                onPointerDown={onCard(ME)}
                onPointerEnter={enter(ME)}
                onPointerLeave={leave(ME)}
              >
                <MyAvatar initials={me.initials} size={40} />
                <span className="org-card__who">
                  <strong>{me.name || L('ui.orgChart.you')}</strong>
                  <span>{L('ui.orgChart.asksDecidesAndApproves')}</span>
                </span>
              </div>
            )
          })()}
          {agents.map((a) => {
            const p = spot(a.id)
            const target = !!link && lands(link.from, link.side, a.id)
            return (
              <Card
                key={a.id}
                agent={a}
                style={{ left: p.x, top: p.y, ...size }}
                admin={admin}
                channels={channels(a.id)}
                live={on.get(a.id)}
                doing={open.filter((d) => d.to === a.id)}
                asked={open.filter((d) => d.from === a.id).length}
                team={directReports(agents, a.id).length}
                head={heads.some((h) => h.id === a.id)}
                entry={entries.some((e) => e.id === a.id)}
                bossName={a.reportsTo ? byId.get(a.reportsTo)?.name : undefined}
                moving={!!moved?.ids.includes(a.id)}
                picked={picked === a.id}
                linking={link?.from === a.id}
                target={target}
                over={target && over === a.id}
                dim={!!link && !target && link.from !== a.id}
                onPointerDown={onCard(a.id)}
                onPointerEnter={enter(a.id)}
                onPointerLeave={leave(a.id)}
                onPort={(side) => onPort(a.id, side)}
                onPick={() => (setEdge(null), setSector(null), setPicked(picked === a.id ? null : a.id))}
                onOpen={() => void openDm(a.id)}
              />
            )
          })}
        </div>

        {roots.length === 0 && <Coach agents={agents} admin={admin} onPick={(top) => void moveAll(agents.filter((a) => a.id !== top && !a.reportsTo).map((a) => a.id), top, L('ui.orgChart.everyoneAnswersToNameNow', { name: byId.get(top)?.name }))} />}

        <div className="org-tools" role="toolbar" aria-label={L('ui.orgChart.zoom')}>
          <button className="icon-btn" title={L('ui.orgChart.zoomOut')} disabled={view.k <= MIN_K} onClick={() => zoom(1 / 1.2)}>
            −
          </button>
          <button ref={zoomLabel} className="org-tools__k" title={L('ui.orgChart.actualSize')} onClick={() => show(zoomAt(current(), { x: room.w / 2, y: room.h / 2 }, 1))}>
            {Math.round(view.k * 100)}%
          </button>
          <button className="icon-btn" title={L('ui.orgChart.zoomIn')} disabled={view.k >= MAX_K} onClick={() => zoom(1.2)}>
            +
          </button>
          <i />
          <button className="icon-btn" title={L('ui.orgChart.seeEverything')} onClick={fit}>
            <Icon name="expand" size={14} />
          </button>
        </div>
        {admin && (
          <span className="org-hint">
            {L('ui.orgChart.dragACardToMoveItPullACards')}
          </span>
        )}

        {undo && (
          <div className="org-undo" role="status">
            <span>{undo.text}</span>
            <button className="link" title={L('ui.orgChart.undoZ')} onClick={() => void takeBack()}>
              {L('ui.orgChart.undo')}
            </button>
          </div>
        )}

        {asked && <OrgAsk agent={asked} busy={on.has(asked.id)} sent={sent} onSent={setSent} onError={setError} />}

        {sectorHead && <SectorPanel key={sectorHead.id} head={sectorHead} agents={agents} admin={admin} asks={sectorAsks.filter((d) => d.to === sectorHead.id)} onClose={() => setSector(null)} />}
        {chosen && !sectorHead && (
          <Details
            agent={chosen}
            admin={admin}
            bosses={possibleBosses(agents, chosen.id)}
            below={directReports(agents, chosen.id)}
            reach={reportsOf(agents, chosen.id).length}
            channels={channels(chosen.id)}
            live={on.get(chosen.id)}
            doing={open.filter((d) => d.to === chosen.id)}
            asked={open.filter((d) => d.from === chosen.id)}
            nameOf={(id) => byId.get(id)?.name ?? L('ui.orgChart.agent')}
            channelOf={(id) => {
              const c = conversations.find((c) => c.id === id)
              return !c ? '?' : c.kind === 'dm' ? 'DM' : `#${c.name}`
            }}
            onBoss={(to) => void move(chosen.id, to)}
            onEntry={(on) => void saveAgent({ ...chosen, entry: on }, channels(chosen.id).map((c) => c.id)).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))}
            onThread={goThread}
            onLive={goLive}
            onClose={() => setPicked(null)}
          />
        )}
      </div>

    </Sheet>
  )
}

function goThread(d: Delegation): void {
  const thread = d.threadId ?? d.rootId
  navigate({ kind: 'conversation', id: d.conversationId, message: thread })
  openThread(thread)
}

const requestStates = ['working', 'waiting', 'done', 'failed'] as const
type RequestState = (typeof requestStates)[number]
const requestIcon = { working: 'clock', waiting: 'ask', done: 'check', failed: 'x' } as const

// Only this strip looks back a day. The board, the sectors and the agent cards still show live work.
function TeamRequests({ requests, agents, byId, on }: { requests: Delegation[]; agents: Agent[]; byId: Map<string, Agent>; on: Map<string, Message> }): ReactNode {
  const now = useVisibleClock(true, 60_000)
  const approvals = useStore((s) => s.approvals)
  const [filter, setFilter] = useState<RequestState | null>(null)
  const label = {
    working: L('ui.orgChart.inProgress'),
    waiting: L('ui.orgChart.waitingForAnswer'),
    done: L('ui.orgChart.completed24h'),
    failed: L('ui.orgChart.failed24h')
  }
  const count = { working: 0, waiting: 0, done: 0, failed: 0 }
  const rows: { d: Delegation; state: RequestState; at: number }[] = []
  for (const d of requests) {
    if (d.state === 'cancelled') continue
    const at = d.state === 'open' ? d.createdAt : d.endedAt
    if (at == null || (d.state !== 'open' && now - at >= 86_400_000)) continue
    const waiting = d.asking || (d.approval && approvals.some((a) => a.id === d.approval && a.state === 'pending'))
    const state = d.state === 'open' ? (waiting ? 'waiting' : 'working') : d.state
    count[state]++
    rows.push({ d, state, at })
  }
  // When the last item in the selected state moves on, show all the work again.
  const selected = filter && count[filter] ? filter : null
  useEffect(() => {
    if (!selected) setFilter(null)
  }, [selected])
  if (!rows.length) return null
  const shown = selected ? rows.filter((r) => r.state === selected) : rows
  shown.sort((a, b) => Number(b.d.state === 'open') - Number(a.d.state === 'open') || b.at - a.at)
  return (
    <div className="org-now">
      <div className="org-now__filters" role="group" aria-label={L('ui.orgChart.requestsByStatus')}>
        {requestStates.map((state) => (
          <button key={state} type="button" data-state={state} aria-pressed={selected === state} disabled={!count[state]} onClick={() => setFilter(selected === state ? null : state)}>
            <Icon name={requestIcon[state]} size={15} />
            {label[state]} <b>{count[state]}</b>
          </button>
        ))}
      </div>
      <div className="cal-watch" key={selected}>
        {shown.map(({ d, state, at }) => {
          const from = byId.get(d.from)!
          const to = byId.get(d.to)!
          const way = askWay(agents, d)
          const when = ago(at, now)
          const title = `${from.name} → ${to.name} · ${d.text}`
          return (
            <button key={d.id} type="button" className="cal-watch__chip" data-state={state} title={title} aria-label={`${label[state]} · ${title} · ${when}`} onClick={() => goThread(d)}>
              <Icon name={requestIcon[state]} size={15} />
              <AgentAvatar agent={from} size={15} />
              <Icon name="forward" size={11} />
              <AgentAvatar agent={to} size={15} busy={d.state === 'open' && on.has(d.to)} />
              {way === 'sector' && <b className="org-now__sector truncate">{sectorName(to, L('ui.orgChart.sectorOf'))}</b>}
              {way === 'up' && <span className="org-now__boss">{L('ui.orgChart.head')}</span>}
              <span className="truncate">{snip(d.text, 48)}</span>
              <span className="org-now__when">{when}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Card({
  agent,
  style,
  admin,
  channels,
  live,
  doing,
  asked,
  team,
  head,
  entry,
  bossName,
  moving,
  picked,
  linking,
  target,
  over,
  dim,
  onPointerDown,
  onPointerEnter,
  onPointerLeave,
  onPort,
  onPick,
  onOpen
}: {
  agent: Agent
  style: CSSProperties
  admin: boolean
  channels: Conversation[]
  live?: Message // the reply it is on right now
  doing: Delegation[] // open requests it is on
  asked: number // open requests it made
  team: number // how many answer to it
  head: boolean // it tops a sector
  entry: boolean // the one the person talks to, with the sectors below it
  bossName?: string
  moving: boolean
  picked: boolean
  linking: boolean // a line is being pulled from it
  target: boolean // the line being pulled may end here
  over: boolean
  dim: boolean
  onPointerDown: (e: ReactPointerEvent) => void
  onPointerEnter: () => void
  onPointerLeave: () => void
  onPort: (side: 'out' | 'in') => (e: ReactPointerEvent) => void
  onPick: () => void
  onOpen: () => void
}): ReactNode {
  const waits = doing.some((d) => d.asking)
  // One line of what it's up to: waiting on an answer, what it is doing this second, what it has to do,
  // what it asked for, or where its work arrives.
  const state: { text: string; tone: string } = waits
    ? { text: L('ui.orgChart.waitingOnAnAnswer', { bossName, hasBossName: bossName != null }), tone: 'is-warn' }
    : live
      ? { text: doingNow(live), tone: 'is-live' }
      : doing.length
        ? { text: snip(doing[0]!.text, 46), tone: 'is-live' }
        : asked
          ? { text: asked === 1 ? L('ui.orgChart.n1RequestWithTheTeam') : L('ui.orgChart.askedRequestsWithTheTeam', { asked }), tone: 'is-live' }
          : channels.length
            ? { text: `#${channels[0]!.name}${channels.length > 1 ? ` +${channels.length - 1}` : ''}`, tone: '' }
            : { text: L('ui.orgChart.available'), tone: '' }
  return (
    <div
      className={`org-card ${moving ? 'is-moving' : ''} ${picked ? 'is-picked' : ''} ${live ? 'is-working' : ''} ${linking ? 'is-linking' : ''} ${target ? 'is-target' : ''} ${over ? 'is-over' : ''} ${dim ? 'is-dim' : ''}`}
      data-org={agent.id}
      style={style}
      role="button"
      tabIndex={0}
      aria-label={`${agent.name}${agent.role ? `, ${agent.role}` : ''}`}
      onPointerDown={onPointerDown}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onDoubleClick={onOpen}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick())}
    >
      {head && (
        <span className={`org-card__head c-${agent.color}`} style={ownColor(agent)}>
          {L('ui.orgChart.sectorHead')}
        </span>
      )}
      {entry && (
        <span className={`org-card__head org-card__head--entry c-${agent.color}`} style={ownColor(agent)}>
          {L('ui.orgChart.entryPoint')}
        </span>
      )}
      {admin && <span className="org-port org-port--in" title={L('ui.orgChart.pullOntoWhoeverItWillAnswer')} onPointerDown={onPort('in')} />}
      <AgentAvatar agent={agent} size={40} busy={!!live} still />
      <span className="org-card__who">
        <strong>{agent.name}</strong>
        {agent.role && <span>{agent.role}</span>}
        <span className={`org-card__state ${state.tone}`}>
          <i />
          {state.text}
        </span>
      </span>
      {team > 0 && (
        <span className="org-card__team" title={team === 1 ? L('ui.orgChart.n1AnswersToIt') : L('ui.orgChart.teamAnswerToIt', { team })}>
          <Icon name="users" size={11} />
          {team}
        </span>
      )}
      {live && <span className="org-card__bar" />}
      {admin && <span className="org-port org-port--out" title={L('ui.orgChart.pullOntoWhoeverWillAnswer')} onPointerDown={onPort('out')} />}
    </div>
  )
}

// What there is to know and change about one agent, at the side of the board.
function Details({
  agent,
  admin,
  bosses,
  below,
  reach,
  channels,
  live,
  doing,
  asked,
  nameOf,
  channelOf,
  onBoss,
  onEntry,
  onThread,
  onLive,
  onClose
}: {
  agent: Agent
  admin: boolean
  bosses: Agent[]
  below: Agent[]
  reach: number // everyone below, not only the next level
  channels: Conversation[]
  live?: Message
  doing: Delegation[]
  asked: Delegation[]
  nameOf: (id: string) => string
  channelOf: (id: string) => string
  onBoss: (to: string | null) => void
  onEntry: (on: boolean) => void
  onThread: (d: Delegation) => void
  onLive: (m: Message) => void
  onClose: () => void
}): ReactNode {
  const none = L('ui.orgChart.noOne')
  const boss = bosses.find((a) => a.id === agent.reportsTo)
  const row = (d: Delegation, label: string): ReactNode => (
    <button key={d.id} className="org-pop__ask" title={d.text} onClick={() => onThread(d)}>
      <span className="org-pop__ask-top">
        <i className={d.asking ? 'is-asking' : ''} />
        {label} · {channelOf(d.conversationId)} · {d.asking ? L('ui.orgChart.questionWaits') : ago(d.createdAt)}
      </span>
      <span className="org-pop__ask-text">{snip(d.text, 96)}</span>
    </button>
  )
  return (
    <aside className="org-side" aria-label={agent.name}>
      <div className="org-side__top">
        <AgentAvatar agent={agent} size={44} busy={!!live} />
        <span className="org-side__who">
          <h3>{agent.name}</h3>
          <span className="truncate">{agent.role || `@${agent.handle}`}</span>
        </span>
        <button className="icon-btn" title={L('ui.orgChart.closeEsc')} onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {live && (
        <button className="org-side__live" title={L('ui.orgChart.seeTheReplyAsItIsWritten')} onClick={() => onLive(live)}>
          <i />
          <span className="truncate">{doingNow(live)}</span>
          <b>{L('ui.orgChart.watch')}</b>
        </button>
      )}
      <label className="field org-pop__boss">
        <span className="field__label">{L('ui.orgChart.answersTo')}</span>
        <Select
          value={boss?.id ?? null}
          disabled={!admin}
          onChange={(v) => onBoss(v || null)}
          options={[{ value: '', label: none }, ...bosses.map((a) => ({ value: a.id, label: a.role ? `${a.name} · ${a.role}` : a.name }))]}
          placeholder={none}
        />
      </label>
      {/* Only for one that answers to no agent: an entry point is over the sectors, in none. */}
      {!boss && (admin || agent.entry) && (
        <label className="check org-pop__entry">
          <input type="checkbox" checked={!!agent.entry} disabled={!admin} onChange={(e) => onEntry(e.target.checked)} />
          <span>
            <b>{L('ui.orgChart.entryPoint')}</b>
            <small>{L('ui.orgChart.talkToTheEntryPointToSend')}</small>
          </span>
        </label>
      )}
      <dl className="org-pop__facts">
        <dt>{L('ui.orgChart.channels')}</dt>
        <dd>
          {channels.length ? channels.map((c) => `#${c.name}`).join(', ') : boss ? L('ui.orgChart.noneRequestsArriveInTheir') : L('ui.orgChart.none')}
        </dd>
        {below.length > 0 && (
          <>
            <dt>{L('ui.orgChart.team')}</dt>
            <dd>
              {below.map((a) => a.name).join(', ')}
              {reach > below.length && L('ui.orgChart.andReachMoreBelow', { reach: reach - below.length })}
            </dd>
          </>
        )}
      </dl>
      {(doing.length > 0 || asked.length > 0) && (
        <div className="org-pop__asks">
          {doing.map((d) => row(d, L('ui.orgChart.askedByNameof', { nameOf: nameOf(d.from) })))}
          {asked.map((d) => row(d, L('ui.orgChart.askedNameof', { nameOf: nameOf(d.to) })))}
        </div>
      )}
      <div className="org-side__acts">
        <button className="btn btn--sm" onClick={() => void openDm(agent.id)}>
          {L('ui.orgChart.openDm')}
        </button>
        <button className="btn btn--sm btn--ghost" onClick={() => (setTab('agent', 'perfil'), navigate({ kind: 'agent', id: agent.id }))}>
          {L('ui.orgChart.agentsPage')}
        </button>
      </div>
    </aside>
  )
}

// No line yet: what the board is for, and a way in. Picking who stays at the top puts everyone else
// below them, which is how most teams start; from there it's pulling lines.
function Coach({ agents, admin, onPick }: { agents: Agent[]; admin: boolean; onPick: (id: string) => void }): ReactNode {
  return (
    <div className="org-coach">
      <h2>{L('ui.orgChart.talkToOneTheySplitTheWork')}</h2>
      <p>
        {L('ui.orgChart.pickWhoStaysAtTheTopYouAsk')}
      </p>
      {!admin ? (
        <p className="muted small">{L('ui.orgChart.onlyAnAdminSetsUpTheOrganogram')}</p>
      ) : agents.length < 2 ? (
        <div className="wk-empty__actions">
          <button className="btn btn--primary" onClick={makeWithTuca}>
            <Icon name="plus" size={14} /> {L('ui.orgChart.createAgentsWithTuca')}
          </button>
        </div>
      ) : (
        <>
          <span className="org-start__ask">{L('ui.orgChart.whoStaysAtTheTop')}</span>
          <div className="org-start__picks">
            {agents.map((a) => (
              <button key={a.id} className="org-chip org-chip--pick" title={L('ui.orgChart.othersAnswerToNameFromThen', { name: a.name })} onClick={(e) => (e.stopPropagation(), onPick(a.id))}>
                <AgentAvatar agent={a} size={22} />
                <span>
                  <strong>{a.name}</strong>
                  {a.role && <small>{a.role}</small>}
                </span>
              </button>
            ))}
          </div>
          <span className="muted small">{L('ui.orgChart.orPullTheDotUnderACardOnto')}</span>
        </>
      )}
    </div>
  )
}
