// The wiki: what you and the team know, as linked pages (an LLM wiki, after Karpathy). The
// pages are Markdown files in a folder Obsidian opens as is; the agents read them, search
// them and cite them as [[Title]]. Here: one place with a rail (the home, what waits for you,
// the sources, what needs care, and the pages by kind) and, beside it, the map of the pages,
// a page with what links to it, the sources, the review; the editor takes the whole screen.
import { L, locale } from '../../../shared/lang'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { used } from '../usage'
import { repelGrouped } from './wiki-quadtree'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import { safeUrl } from '../links'
import remarkGfm from 'remark-gfm'
import { ownClick } from '../repeat-click'
import { call } from '../rpc'
import { agentById, amAdmin, navigate, openExternal, personName, setTab, updateSettings, useStore, type State, type View, type WikiChange, type WikiFinding, type WikiGitStatus, type WikiGitTest, type WikiHit, type WikiImport, type WikiPage, type WikiPageInfo, type WikiReview, type WikiSource, type WikiVersion } from '../store'
import { isPageBehind } from '../window-over'
import { Sheet, Toggle } from './Pages'
import { AdminOnly } from './People'
import { confirmDialog } from './Dialogs'
import { AgentAvatar, Icon, type IconName } from './ui'
import { screenOf } from '../../../shared/screens'

const DEFAULT_KINDS = (): string[] => [L('ui.wiki.person'), L('ui.wiki.project'), L('ui.wiki.topic'), L('ui.wiki.decision')]
const CODE = /```[\s\S]*?```|`[^`\n]*`/g

type Graph = { nodes: { title: string; kind: string; links: number; missing?: boolean }[]; edges: [string, string][] }
type WikiData = { dir: string; pages: WikiPageInfo[]; kinds: string[]; log: string[]; pending: number; findings: number; server: boolean; graph: Graph; recent: Omit<WikiVersion, 'before' | 'after'>[]; sources: number; held?: { title: string; at: number }[]; heritage?: { at: number }; git?: { readOnly: boolean; state: WikiGitStatus['state']; lastSync?: number } }
type WikiViewState = Extract<View, { kind: 'wiki' }>

// ---------- small things used everywhere ----------

// Each kind of page has a color: the usual four always the same one, any other one by its name.
const KNOWN: Record<string, string> = { pessoa: 'rose', pessoas: 'rose', person: 'rose', people: 'rose', projeto: 'indigo', projetos: 'indigo', project: 'indigo', projects: 'indigo', assunto: 'teal', assuntos: 'teal', topic: 'teal', topics: 'teal', decisao: 'amber', decisoes: 'amber', decision: 'amber', decisions: 'amber', cliente: 'violet', clientes: 'violet', client: 'violet', clients: 'violet' }
const PALETTE = ['indigo', 'rose', 'teal', 'amber', 'violet', 'sky', 'green', 'graphite']
const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim()
// The wiki's other kinds (an Obsidian vault's folders, say) take the colors the usual ones
// leave free, the most used first, so no two kinds look alike while there are colors left.
let given = new Map<string, string>()
export function setKinds(kinds: [string, number][]): void {
  const next = new Map<string, string>()
  const taken = new Set<string>()
  for (const [k] of kinds) if (KNOWN[fold(k)] && !taken.has(KNOWN[fold(k)]!)) (next.set(fold(k), KNOWN[fold(k)]!), taken.add(KNOWN[fold(k)]!))
  for (const [k] of kinds) {
    if (next.has(fold(k))) continue
    const free = PALETTE.find((c) => !taken.has(c)) ?? PALETTE[next.size % PALETTE.length]!
    next.set(fold(k), free)
    taken.add(free)
  }
  given = next
}
export function kindColor(kind: string): string {
  if (!kind) return 'var(--text-3)'
  const k = fold(kind)
  const c = given.get(k) ?? KNOWN[k]
  if (c) return `var(--c-${c})`
  let h = 0
  for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `var(--c-${PALETTE[h % PALETTE.length]})`
}

function KindPill({ kind, small }: { kind: string; small?: boolean }): ReactNode {
  if (!kind) return null
  return (
    <span className={`wk-pill ${small ? 'wk-pill--sm' : ''}`} style={{ ['--k' as string]: kindColor(kind) }}>
      <i />
      {kind}
    </span>
  )
}

function rel(t: number): string {
  const s = (Date.now() - t) / 1000
  const f = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' })
  if (s < 50) return L('ui.wiki.justNow')
  if (s < 3600) return f.format(-Math.round(s / 60), 'minute')
  if (s < 86400) return f.format(-Math.round(s / 3600), 'hour')
  if (s < 86400 * 7) return f.format(-Math.round(s / 86400), 'day')
  return new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })
}
const when = (t: number): string => new Date(t).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })

// Who changed something: a person (by their id; "me" from before people is whoever this is), an
// agent, the curator, the review, or another app (Obsidian). Someone who left keeps their name.
export function wikiWho(state: Pick<State, 'you' | 'me' | 'people' | 'former' | 'agents'>): (by: string) => string {
  return (by) =>
    by === 'me'
      ? state.me.name
      : by === 'outside'
        ? L('ui.wiki.outsideTucano')
        : by === 'auto'
          ? L('ui.wiki.curator')
          : by === 'review'
            ? L('ui.wiki.review')
            : by === 'import'
              ? L('ui.wiki.cameFromObsidian')
              : (agentById(state as State, by)?.name ?? (by === state.you || state.people.some((p) => p.id === by) || state.former?.some((p) => p.id === by) ? personName(state, by) : by))
}
function useWho(): (by: string) => string {
  const you = useStore((s) => s.you)
  const me = useStore((s) => s.me)
  const people = useStore((s) => s.people)
  const former = useStore((s) => s.former)
  const agents = useStore((s) => s.agents)
  return useMemo(() => wikiWho({ you, me, people, former, agents }), [you, me, people, former, agents])
}
function Who({ by, size = 22 }: { by: string; size?: number }): ReactNode {
  const me = useStore((s) => s.me)
  const agent = useStore((s) => (by.length > 20 ? agentById(s, by) : undefined))
  const person = useStore((s) => (by === 'me' || by === s.you ? undefined : (s.people.find((p) => p.id === by) ?? s.former.find((p) => p.id === by))))
  if (agent) return <AgentAvatar agent={agent} size={size} />
  const icon: IconName | null = by === 'auto' ? 'layers' : by === 'review' ? 'shield' : by === 'outside' || by === 'import' ? 'folder' : null
  const initials = person ? person.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') : me.initials
  return (
    <span className={`wk-who ${by === 'auto' || by === 'review' ? 'wk-who--curator' : ''}`} style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {icon ? <Icon name={icon} size={Math.round(size * 0.55)} /> : initials}
    </span>
  )
}

// The Tucano got its second person: a line for its owner saying what changed, and the pages that came
// from their private conversations, held for them until they release each one.
export function WikiHeritage({ held, notice }: { held: { title: string; at: number }[]; notice: boolean }): ReactNode {
  const [busy, setBusy] = useState('')
  if (!notice && !held.length) return null
  const release = (title: string): void => {
    setBusy(title)
    void call('wikiRelease', { title }).finally(() => setBusy(''))
  }
  return (
    <div className="wk-heritage">
      {notice && (
        <p>
          {L('ui.wiki.yourTucanoHasMorePeopleNow')}
          <button className="text-btn" onClick={() => void call('heritageSeen')}>
            {L('ui.wiki.gotIt')}
          </button>
        </p>
      )}
      {held.length > 0 && (
        <>
          <h5>{L('ui.wiki.pagesThatCameFromYourPrivate')}</h5>
          <ul>
            {held.map((h) => (
              <li key={h.title}>
                <button className="text-btn" onClick={() => navigate({ kind: 'wiki', title: h.title })}>
                  {h.title}
                </button>
                <button className="btn btn--ghost btn--sm" disabled={busy === h.title} onClick={ownClick(() => release(h.title))}>
                  {L('ui.wiki.releaseToTheTeam')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

// Why a reading didn't come. A lost answer has words of its own in the app, but they are about sending a message.
const whyNot = (e: Error): string => (e.message === L('ui.rpc.noConfirmation') ? L('ui.wiki.serverDidntAnswer') : e.message)

interface Reading {
  failed: string // why the last one didn't come
  asking: boolean // again, by "Try again"
  again: () => void
}

// What a screen reads, once more at each `rev`. When that one doesn't come, what was there before stays.
function useRead<T>(read: () => Promise<T>, rev: number): Reading & { value: T | undefined; set: (v: T) => void } {
  const [value, set] = useState<T | undefined>(undefined)
  const [failed, setFailed] = useState('')
  const [asking, setAsking] = useState(false)
  const [tries, setTries] = useState(0)
  const turns = useRef({ asked: 0, heard: 0 })
  useEffect(() => {
    const turn = ++turns.current.asked
    // An answer that comes after a newer one is out of date. One that comes before it is still the newest there is.
    const hear = (why: string): boolean => {
      if (turn < turns.current.heard) return false
      turns.current.heard = turn
      setFailed(why)
      setAsking(false)
      return true
    }
    read().then((v) => void (hear('') && set(v)), (e: Error) => void hear(whyNot(e)))
  }, [rev, tries])
  return { value, set, failed, asking, again: () => (setAsking(true), setTries((n) => n + 1)) }
}

function NotRead({ failed, asking, again }: Reading): ReactNode {
  if (!failed) return null
  return (
    <div className="wk-lost" role="alert">
      <p>{failed}</p>
      <button className="btn btn--sm" aria-busy={asking} onClick={() => !asking && again()}>
        {asking && <span className="wk-spin" />} {L('ui.wiki.tryAgain')}
      </button>
    </div>
  )
}

// ---------- links ----------

// [[Title]] and [[Title|shown]] as links the Markdown renderer can hand to WikiLink, outside code.
export function wikiLinks(text: string): string {
  const swap = (t: string): string =>
    t
      .replace(/^(>\s*)\[!(\w+)\][+-]?[ \t]*(.*)$/gm, (_, q: string, type: string, title: string) => `${q}**${title.trim() || type.charAt(0).toUpperCase() + type.slice(1)}**  `) // an Obsidian callout: its title in bold
      .replace(/\s?\((\[\[fontes\/[^\]\n]+\]\])\)/g, ' $1') // "(source)" after a passage: the badge says it
      // ![[foto.png]]: an attachment in the vault, shown by name
      .replace(/!\[\[([^\]|#\n]+\.(?!md\])[a-z0-9]{2,5})(?:\|[^\]\n]*)?\]\]/gi, (_, file: string) => `[${file.split('/').pop()}](#att/${encodeURIComponent(file)})`)
      // [[Clientes/Marcos Lima]] is the page Marcos Lima, as in Obsidian
      .replace(/!?\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (_, target: string, shown?: string) => {
        const t = target.trim()
        const title = t.startsWith('fontes/') ? t : t.replace(/\.md$/i, '').split('/').pop()!.trim()
        return `[${(shown ?? title).trim()}](#wiki/${encodeURIComponent(title)})`
      })
  let out = ''
  let last = 0
  for (const m of text.matchAll(CODE)) {
    out += swap(text.slice(last, m.index)) + m[0]
    last = m.index! + m[0].length
  }
  return out + swap(text.slice(last))
}

// What a link points to, shown when the pointer rests on it.
const peeks = new Map<string, Promise<WikiPage | null>>()
let peekRev = -1
function peek(title: string, rev: number): Promise<WikiPage | null> {
  if (rev !== peekRev) (peeks.clear(), (peekRev = rev))
  let p = peeks.get(title)
  if (!p) {
    peeks.set(title, (p = call('wikiPage', { title })))
    // Not kept when it didn't come: the next time the pointer rests there, it's asked again.
    p.catch(() => peeks.delete(title))
  }
  return p
}

function Peek({ title, rect }: { title: string; rect: DOMRect }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const [page, setPage] = useState<WikiPage | null | undefined>(undefined)
  useEffect(() => void peek(title, rev).then(setPage, () => {}), [title, rev])
  if (page === undefined) return null
  const below = rect.top < 220
  const style = { left: Math.min(Math.max(12, rect.left + rect.width / 2 - 160), window.innerWidth - 332), ...(below ? { top: rect.bottom + 8 } : { bottom: window.innerHeight - rect.top + 8 }) }
  return createPortal(
    <div className="wk-peek" style={style}>
      {page ? (
        <>
          <KindPill kind={page.kind} small />
          <b>{page.title}</b>
          {page.summary && <p>{page.summary}</p>}
          <small>
            {L('ui.wiki.updated')} {rel(page.updatedAt)}
            {page.backlinks.length > 0 && ` · ${page.backlinks.length === 1 ? L('ui.wiki.n1PageLinksHere') : L('ui.wiki.backlinkscountPagesLinkHere', { backlinksCount: page.backlinks.length })}`}
          </small>
        </>
      ) : (
        <>
          <b>{title}</b>
          <p>{L('ui.wiki.doesntExistYetClickToWrite')}</p>
        </>
      )}
    </div>,
    document.body
  )
}

// A link inside rendered Markdown: a wiki page opens here; anything else stays a link.
// A link to one of the app's screens (the Tuca's "[Abrir Conectores](#abrir/conectores)"): a button that goes there.
function ScreenLink({ target, children }: { target: NonNullable<ReturnType<typeof screenOf>>; children?: ReactNode }): ReactNode {
  const agent = useStore((s) => (target.agentHandle ? s.agents.find((a) => a.handle === target.agentHandle) : undefined))
  if (target.agentHandle && !agent) return <>{children}</>
  const go = (): void => {
    if (agent) return navigate({ kind: 'agent', id: agent.id })
    const { screen } = target
    if (!screen) return
    if (screen.tab) setTab(screen.view, screen.tab)
    navigate({ kind: screen.view } as View)
  }
  return (
    <button type="button" className="screen-link" onClick={go}>
      {children}
      <Icon name="chevron" size={11} />
    </button>
  )
}

export function WikiLink({ href, children, missing }: { href?: string; children?: ReactNode; missing?: Set<string> }): ReactNode {
  const [hover, setHover] = useState<DOMRect | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const screen = screenOf(href)
  if (screen) return <ScreenLink target={screen}>{children}</ScreenLink>
  if (href?.startsWith('#att/'))
    return (
      <span className="wiki-link wiki-link--source wiki-link--file" title={decodeURIComponent(href.slice(5))}>
        <Icon name="image" size={11} />
        {children}
      </span>
    )
  if (!href?.startsWith('#wiki/')) return <a href={href}>{children}</a>
  const title = decodeURIComponent(href.slice(6))
  if (title.startsWith('fontes/'))
    return (
      <button type="button" className="wiki-link wiki-link--source" title={L('ui.wiki.openTheSource')} onClick={() => navigate({ kind: 'wiki', source: title })}>
        <Icon name="book" size={11} />
        {children}
      </button>
    )
  const isMissing = missing?.has(title.toLowerCase())
  return (
    <>
      <button
        type="button"
        className={`wiki-link ${isMissing ? 'is-missing' : ''}`}
        onMouseEnter={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          timer.current = setTimeout(() => setHover(r), 380)
        }}
        onMouseLeave={() => (clearTimeout(timer.current), setHover(null))}
        onClick={() => (clearTimeout(timer.current), setHover(null), navigate({ kind: 'wiki', title, ...(isMissing ? { edit: true } : {}) }))}
      >
        {children}
      </button>
      {hover && <Peek title={title} rect={hover} />}
    </>
  )
}

const mdLinks = (missing?: Set<string>) => ({ a: (p: { href?: string; children?: ReactNode }) => <WikiLink href={p.href} missing={missing}>{p.children}</WikiLink> })

// ---------- the map ----------

type Pos = { x: number; y: number }
type Cam = { x: number; y: number; k: number }
export type Body = { x: number; y: number; vx: number; vy: number; held?: boolean }
const SPREAD = 1.6 // from the simulation's units to the map's
const GROUPED_FROM = 400 // pages from which the push between them is grouped (see wiki-quadtree)

// One step of the forces: pages push each other away, links pull, the middle holds them.
// A page being dragged stays under the pointer and pulls its neighbors along.
export function tick(bodies: Body[], links: (readonly [number, number])[], deg: Uint16Array, heat: number): void {
  const n = bodies.length
  // a big wiki groups the far pages, or comparing every pair freezes the screen for seconds
  if (n > GROUPED_FROM) repelGrouped(bodies)
  else for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = bodies[i]!
      const b = bodies[j]!
      const dx = a.x - b.x
      const dy = a.y - b.y
      const d2raw = dx * dx + dy * dy
      const d2 = Math.max(d2raw, 30)
      const f = 70 / d2
      a.vx += dx * f
      a.vy += dy * f
      b.vx -= dx * f
      b.vy -= dy * f
      // keep a minimum center-to-center distance so dots don't overlap in dense clusters
      const minD = (10 + (Math.sqrt(deg[i]!) + Math.sqrt(deg[j]!)) * 2.4) / SPREAD + 5
      if (d2raw < minD * minD) {
        const d = Math.sqrt(d2raw)
        const ux = d > 0 ? dx / d : Math.cos(i * 2.399963)
        const uy = d > 0 ? dy / d : Math.sin(i * 2.399963)
        const push = d > 0 ? ((minD - d) / minD) * 0.5 : 0.5
        a.vx += ux * push
        a.vy += uy * push
        b.vx -= ux * push
        b.vy -= uy * push
      }
    }
  for (const [i, j] of links) {
    const a = bodies[i]!
    const b = bodies[j]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const d = Math.sqrt(dx * dx + dy * dy) || 1
    const f = ((d - 70) / d) * 0.06
    a.vx += dx * f
    a.vy += dy * f
    b.vx -= dx * f
    b.vy -= dy * f
  }
  for (let i = 0; i < n; i++) {
    const b = bodies[i]!
    // a page with no links would drift off; it's held closer
    const g = deg[i]! ? 0.009 : 0.03
    b.vx -= b.x * g
    b.vy -= b.y * g * 1.6
    // no force may fling a page away: the spring's pull grows with the distance and two
    // pages too close oscillate through each other, so together they'd fly to infinity
    // (a wiki big enough starts landing every page on the same spot). A step is capped.
    const sp = Math.hypot(b.vx, b.vy)
    if (sp > 40) {
      b.vx = (b.vx / sp) * 40
      b.vy = (b.vy / sp) * 40
    }
    if (b.held) {
      b.vx = 0
      b.vy = 0
      continue
    }
    b.x += b.vx * heat
    b.y += b.vy * heat
    b.vx *= 0.55
    b.vy *= 0.55
  }
}

// The pages as bodies of a small physics, kept across renders: a new page lands next to one it
// links to and the rest makes room; the first time, it settles before it's shown.
function useBodies(graph: Graph): { bodies: Map<string, Body>; kick: (heat: number) => void; frame: number } {
  const bodies = useRef(new Map<string, Body>()).current
  const heat = useRef(0)
  const loop = useRef(0)
  const [frame, setFrame] = useState(0)
  const parts = useRef<{ list: Body[]; links: (readonly [number, number])[]; deg: Uint16Array }>({ list: [], links: [], deg: new Uint16Array() })

  useMemo(() => {
    const first = bodies.size === 0
    const titles = new Set(graph.nodes.map((n) => n.title))
    for (const t of [...bodies.keys()]) if (!titles.has(t)) bodies.delete(t)
    // each page's links in the graph's order, so finding one already placed doesn't scan every link
    const linked = new Map<string, string[]>()
    for (const [a, b] of graph.edges) (linked.get(a) ?? linked.set(a, []).get(a)!).push(b), (linked.get(b) ?? linked.set(b, []).get(b)!).push(a)
    graph.nodes.forEach((nd, i) => {
      if (bodies.has(nd.title)) return
      const friend = linked.get(nd.title)?.find((t) => bodies.has(t))
      const near = friend ? bodies.get(friend)! : null
      // a golden spiral to start from, so the same wiki always lands the same way
      const r = 16 * Math.sqrt(i + 1)
      const a = i * 2.399963
      bodies.set(nd.title, near ? { x: near.x + Math.cos(a) * 30, y: near.y + Math.sin(a) * 30, vx: 0, vy: 0 } : { x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0 })
    })
    const idx = new Map(graph.nodes.map((n, i) => [n.title, i]))
    const list = graph.nodes.map((n) => bodies.get(n.title)!)
    const links = graph.edges.map(([a, b]) => [idx.get(a), idx.get(b)] as const).filter((l): l is readonly [number, number] => l[0] !== undefined && l[1] !== undefined)
    const deg = new Uint16Array(list.length)
    for (const [a, b] of links) deg[a]!++, deg[b]!++
    parts.current = { list, links, deg }
    if (first) for (let it = 0, iters = list.length > 6000 ? 80 : list.length > 250 ? 140 : 300; it < iters; it++) tick(list, links, deg, 0.3 + (1 - it / iters))
    else heat.current = Math.max(heat.current, 0.6)
  }, [graph])

  const run = (): void => {
    const { list, links, deg } = parts.current
    tick(list, links, deg, heat.current)
    heat.current *= 0.965
    setFrame((f) => f + 1)
    const busy = list.some((b) => b.held)
    if (heat.current > 0.02 || busy) loop.current = requestAnimationFrame(run)
    else loop.current = 0
  }
  const kick = (h: number): void => {
    heat.current = Math.max(heat.current, h)
    if (!loop.current) loop.current = requestAnimationFrame(run)
  }
  useEffect(() => {
    if (heat.current > 0.02) kick(heat.current)
  }, [graph])
  // Cleared as well as cancelled: development mounts everything twice, and a number left here told
  // kick the loop was already running, so nothing on the map moved again.
  useEffect(
    () => () => {
      cancelAnimationFrame(loop.current)
      loop.current = 0
    },
    []
  )
  return { bodies, kick, frame }
}

function useSize(): [React.RefObject<HTMLDivElement | null>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    if (!ref.current) return
    // Read here, before the first paint, so the map's first frame is already the size it is. Left to
    // the observer alone the map is laid out at nothing and resized a frame later, which is a raster
    // some machines never replace until something else invalidates the screen.
    const r = ref.current.getBoundingClientRect()
    setSize({ w: Math.round(r.width), h: Math.round(r.height) })
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

const PANEL = 560 // the panel's width; the map keeps what's left of it in view
const MIN_K = 0.05 // as far as the map zooms out: a big wiki fits whole
const GHOSTS_UNTIL = 1000 // pages from which the notes nobody wrote yet stay off the map
const MAX_LABELS = 220 // names on a screen's worth of map, at most

// What the map draws of the graph. A dot per title: the map knows a page by its title, and two
// pages with the same one (an imported vault has "Untitled" a few times, and the same word in two
// folders) drew two dots under one key, which left stale copies on the screen at every frame.
// And a big wiki's links name thousands of notes nobody wrote yet (a vault of vocabulary cards
// names every word): as dots they're half the map and bury the pages, so past GHOSTS_UNTIL pages
// they stay off it. The page that links to one still shows it, dashed, in its text.
export function forTheMap(graph: Graph): Graph {
  let pages = 0
  for (const n of graph.nodes) if (!n.missing) pages++
  const ghosts = pages > GHOSTS_UNTIL && pages < graph.nodes.length
  const byTitle = new Map<string, Graph['nodes'][number]>()
  for (const n of graph.nodes) {
    if (ghosts && n.missing) continue
    const had = byTitle.get(n.title)
    if (!had) byTitle.set(n.title, n)
    else if (n.links > had.links) byTitle.set(n.title, { ...had, links: n.links })
  }
  if (byTitle.size === graph.nodes.length) return graph
  const seen = new Set<string>()
  const edges = graph.edges.filter(([a, b]) => {
    const key = a < b ? `${a}\n${b}` : `${b}\n${a}`
    if (a === b || !byTitle.has(a) || !byTitle.has(b) || seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { ...graph, nodes: [...byTitle.values()], edges }
}

export type LabelSpot = { x: number; y: number; anchor: 'middle' | 'start' | 'end' }
export type LabelItem = { title: string; x: number; y: number; r: number; w: number; first: boolean; links: number }
export type LabelDot = { x: number; y: number; r: number }

const labelBox = (spot: LabelSpot, w: number): { x0: number; y0: number; x1: number; y1: number } => ({
  x0: spot.anchor === 'middle' ? spot.x - w / 2 - 3 : spot.anchor === 'start' ? spot.x - 3 : spot.x - w - 3,
  x1: spot.anchor === 'middle' ? spot.x + w / 2 + 3 : spot.anchor === 'start' ? spot.x + w + 3 : spot.x + 3,
  y0: spot.y - 12,
  y1: spot.y + 4
})

// Which names fit: the ones asked for first (the page lit and what it links to), then the most
// linked, each trying candidate spots around its dot so it doesn't cover another name or dot.
export function fitLabels(items: LabelItem[], dots: LabelDot[] = [], max = MAX_LABELS): Map<string, LabelSpot> {
  const CELL = 64
  const taken = new Map<string, { x0: number; y0: number; x1: number; y1: number }[]>()
  const dotGrid = new Map<string, LabelDot[]>()
  for (const d of dots) {
    const pad = d.r + 2
    for (let cx = Math.floor((d.x - pad) / CELL); cx <= Math.floor((d.x + pad) / CELL); cx++)
      for (let cy = Math.floor((d.y - pad) / CELL); cy <= Math.floor((d.y + pad) / CELL); cy++) {
        const key = `${cx},${cy}`
        ;(dotGrid.get(key) ?? dotGrid.set(key, []).get(key)!).push(d)
      }
  }
  const out = new Map<string, LabelSpot>()
  const order = [...items].sort((a, b) => Number(b.first) - Number(a.first) || b.links - a.links)
  for (const it of order) {
    if (out.size >= max && !it.first) break
    const r = it.r
    const candidates: LabelSpot[] = [
      { x: it.x, y: it.y + r + 15, anchor: 'middle' },
      { x: it.x, y: it.y - r - 6, anchor: 'middle' },
      { x: it.x + r + 6, y: it.y + 4, anchor: 'start' },
      { x: it.x - r - 6, y: it.y + 4, anchor: 'end' },
      { x: it.x + r + 4, y: it.y + r + 12, anchor: 'start' },
      { x: it.x - r - 4, y: it.y + r + 12, anchor: 'end' },
      { x: it.x + r + 4, y: it.y - r - 4, anchor: 'start' },
      { x: it.x - r - 4, y: it.y - r - 4, anchor: 'end' }
    ]
    let chosen: { spot: LabelSpot; box: { x0: number; y0: number; x1: number; y1: number }; cells: string[] } | null = null
    for (const spot of candidates) {
      const box = labelBox(spot, it.w)
      const cells: string[] = []
      for (let cx = Math.floor(box.x0 / CELL); cx <= Math.floor(box.x1 / CELL); cx++)
        for (let cy = Math.floor(box.y0 / CELL); cy <= Math.floor(box.y1 / CELL); cy++) cells.push(`${cx},${cy}`)
      const hitLabel = cells.some((c) => taken.get(c)?.some((o) => box.x0 < o.x1 && o.x0 < box.x1 && box.y0 < o.y1 && o.y0 < box.y1))
      if (hitLabel) continue
      const hitDot = cells.some((c) =>
        dotGrid.get(c)?.some((d) => {
          const nx = Math.max(box.x0, Math.min(d.x, box.x1))
          const ny = Math.max(box.y0, Math.min(d.y, box.y1))
          const cr = d.r + 2
          return (d.x - nx) ** 2 + (d.y - ny) ** 2 < cr * cr
        })
      )
      if (!hitDot) {
        chosen = { spot, box, cells }
        break
      }
    }
    if (!chosen && !it.first) continue
    if (!chosen) {
      const spot = candidates[0]!
      const box = labelBox(spot, it.w)
      const cells: string[] = []
      for (let cx = Math.floor(box.x0 / CELL); cx <= Math.floor(box.x1 / CELL); cx++)
        for (let cy = Math.floor(box.y0 / CELL); cy <= Math.floor(box.y1 / CELL); cy++) cells.push(`${cx},${cy}`)
      chosen = { spot, box, cells }
    }
    for (const c of chosen.cells) (taken.get(c) ?? taken.set(c, []).get(c)!).push(chosen.box)
    out.set(it.title, chosen.spot)
  }
  return out
}
export function edgeCurve(p: Pos, q: Pos): string {
  const dx = q.x - p.x
  const dy = q.y - p.y
  const len = Math.hypot(dx, dy) || 1
  const bend = Math.min(24, len * 0.14)
  const cx = (p.x + q.x) / 2 - (dy / len) * bend
  const cy = (p.y + q.y) / 2 + (dx / len) * bend
  return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`
}

export type ParticleShape = 'circle' | 'diamond' | 'triangle' | 'square'
const SHAPES: ParticleShape[] = ['circle', 'diamond', 'triangle', 'square']
export function kindShape(kind: string): ParticleShape {
  let h = 0
  for (let i = 0; i < kind.length; i++) h = (h * 31 + kind.charCodeAt(i)) | 0
  return SHAPES[Math.abs(h) % SHAPES.length]!
}

function particleGlyph(shape: ParticleShape): ReactNode {
  if (shape === 'diamond') return <polygon points="0,-2.8 2.8,0 0,2.8 -2.8,0" />
  if (shape === 'triangle') return <polygon points="0,-2.8 2.6,2.2 -2.6,2.2" />
  if (shape === 'square') return <rect x="-2" y="-2" width="4" height="4" />
  return <circle r="2.2" />
}

const ease = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2)

// The whole wiki as a map you can move around: drag the empty map to move it, drag a page to
// pull it (and what it links to) around, pinch or the mouse wheel (or ⌘/Ctrl + scroll) to zoom. A page picked flies to
// the middle of what the panel leaves free, with its links lit.
export function WikiCanvas({ graph: whole, selected, pending, only, panel }: { graph: Graph; selected?: string; pending: Set<string>; only: string | null; panel: boolean }): ReactNode {
  const [ref, size] = useSize()
  const graph = useMemo(() => forTheMap(whole), [whole])
  const { bodies, kick, frame } = useBodies(graph)
  const world = (t: string): Pos | undefined => {
    const b = bodies.get(t)
    return b && { x: b.x * SPREAD, y: b.y * SPREAD }
  }
  const [cam, setCam] = useState<Cam | null>(null)
  const camRef = useRef(cam)
  const anim = useRef(0)
  const [hover, setHover] = useState<string | null>(null)
  const [panning, setPanning] = useState(false)
  const [holding, setHolding] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean; page?: string | null; missing?: boolean } | null>(null)
  const free = (): { w: number; h: number } => ({ w: size.w - (panel && size.w > 980 ? PANEL + 24 : 0), h: size.h })

  const fit = (): Cam => {
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    for (const b of bodies.values()) (x0 = Math.min(x0, b.x * SPREAD)), (x1 = Math.max(x1, b.x * SPREAD)), (y0 = Math.min(y0, b.y * SPREAD)), (y1 = Math.max(y1, b.y * SPREAD))
    if (!isFinite(x0)) return { x: 0, y: 0, k: 1 }
    const a = free()
    const k = Math.max(MIN_K, Math.min((a.w - 260) / Math.max(1, x1 - x0), (a.h - 180) / Math.max(1, y1 - y0), 1.5))
    return { k, x: a.w / 2 - ((x0 + x1) / 2) * k, y: a.h / 2 - ((y0 + y1) / 2) * k }
  }
  // What the first frame is drawn with, before the effect that fits the map runs: the camera the fit
  // would give. A frame drawn with no camera is a frame with no map in it, and one a reload can leave
  // on screen until something else invalidates it.
  const first = (): Cam => {
    const f = fit()
    const p = selected ? world(selected) : undefined
    if (!p) return f
    const k = Math.max(f.k, 1.15)
    return { k, x: free().w / 2 - p.x * k, y: size.h / 2 - p.y * k }
  }
  const view = cam ?? (size.w ? first() : null)
  camRef.current = view
  const touched = useRef(false)
  const fly = (to: Cam, ms = 700): void => {
    touched.current = true
    cancelAnimationFrame(anim.current)
    const from = camRef.current
    if (!from) return setCam(to)
    const t0 = performance.now()
    const step = (t: number): void => {
      const e = ease(Math.min(1, (t - t0) / ms))
      setCam({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e })
      if (e < 1) anim.current = requestAnimationFrame(step)
    }
    anim.current = requestAnimationFrame(step)
  }
  const zoom = (f: number, at?: Pos): void => {
    const c = camRef.current
    if (!c) return
    touched.current = true
    const k = Math.max(MIN_K, Math.min(3, c.k * f))
    const p = at ?? { x: free().w / 2, y: size.h / 2 }
    setCam({ k, x: p.x - (p.x - c.x) * (k / c.k), y: p.y - (p.y - c.y) * (k / c.k) })
  }

  // the first look fits it all; then it follows the page that's open, and fits again when it closes
  const had = useRef<string | undefined>(undefined)
  const fitted = useRef('')
  useEffect(() => {
    if (!size.w) return
    const p = selected ? world(selected) : undefined
    const was = had.current
    had.current = selected
    const area = `${size.w}x${size.h}`
    // The window can take its real size after this screen mounts (a restart restores its bounds), and
    // a camera fitted for the old box leaves the whole map small in a corner of the new one. Fit again
    // while the person hasn't moved the map themselves.
    if (!fitted.current || (!touched.current && fitted.current !== area)) {
      fitted.current = area
      setCam(first())
      return
    }
    if (p) {
      const k = Math.max(camRef.current?.k ?? 1, 1.15)
      fly({ k, x: free().w / 2 - p.x * k, y: size.h / 2 - p.y * k })
    } else if (was && !panel) fly(fit())
  }, [selected, panel, size.w, size.h])
  useEffect(() => () => cancelAnimationFrame(anim.current), [])

  // scrolling moves it; pinching (or ⌘/Ctrl + scroll) zooms where the pointer is
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      cancelAnimationFrame(anim.current)
      const r = el.getBoundingClientRect()
      // a mouse wheel (notches of 100 or 120, or lines) zooms too; a trackpad's two fingers move
      const wheel = e.deltaMode !== 0 || (e.deltaX === 0 && e.deltaY !== 0 && (Math.abs(e.deltaY) % 100 === 0 || Math.abs(e.deltaY) % 120 === 0))
      if (e.ctrlKey || e.metaKey || wheel) zoom(Math.exp(-(wheel ? Math.sign(e.deltaY) * 0.18 : e.deltaY * 0.012)), { x: e.clientX - r.left, y: e.clientY - r.top })
      else {
        const c = camRef.current
        if (c) setCam({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  const near = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const [a, b] of graph.edges) (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b), (m.get(b) ?? m.set(b, new Set()).get(b)!).add(a)
    return m
  }, [graph])
  const lit = holding ?? hover ?? selected ?? null
  const around = lit ? near.get(lit) : undefined
  const kindOf = new Map(graph.nodes.map((n) => [n.title, n.kind]))
  const shown = (t: string): boolean => !only || kindOf.get(t) === only

  const k = view?.k ?? 1
  // Where a page is drawn, before the camera's move: the map is one group the camera slides, so
  // moving the map changes one attribute instead of redrawing thousands of pages each frame.
  const at = (t: string): Pos | null => {
    const p = world(t)
    return p ? { x: p.x * k, y: p.y * k } : null
  }
  const scale = 0.8 + 0.2 * Math.min(k, 1.8)
  const many = graph.nodes.length > 40
  // a ring around each page to hover it by: on a map of thousands it costs more than it helps
  const crowded = graph.nodes.length > GROUPED_FROM
  const noOpeningAnim = crowded || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const radius = (nd: Graph['nodes'][number]): number => (nd.title === selected || nd.title === holding ? 9 : 5 + Math.sqrt(nd.links) * 2.4) * scale
  const fontSize = (links: number): number => 12 + Math.min(4, Math.floor(Math.sqrt(links) * 0.9))
  const short = (t: string): string => (t.length > 28 ? `${t.slice(0, 26)}…` : t)
  // What's far off the screen isn't drawn: a big wiki is thousands of pages, most of them out of
  // view. The part drawn is the screen and one more screen around it, so moving the map redraws it
  // only when the view goes past that.
  const w = Math.max(size.w, 1)
  const h = Math.max(size.h, 1)
  const tx = view ? Math.floor(-view.x / w) : 0
  const ty = view ? Math.floor(-view.y / h) : 0
  const side = (p: Pos): number => (p.x < (tx - 1) * w ? 1 : p.x > (tx + 2) * w ? 2 : 0) | (p.y < (ty - 1) * h ? 4 : p.y > (ty + 2) * h ? 8 : 0)
  const pendingKey = [...pending].join('\n')
  const point = (nd: Graph['nodes'][number]) => ({
    ['data-page']: nd.title,
    ['data-missing']: nd.missing ? '1' : undefined,
    onPointerEnter: () => !drag.current && setHover(nd.title),
    onPointerLeave: () => setHover((h) => (h === nd.title ? null : h))
  })
  const dot = (nd: Graph['nodes'][number], i: number, p: Pos, o: { spot: LabelSpot | null; lit: boolean; dim: boolean; halo: boolean }): ReactNode => {
    const r = radius(nd)
    const fs = fontSize(nd.links)
    const hub = !crowded && nd.links >= 4
    return (
      <g
        key={nd.title}
        {...point(nd)}
        className={`wk-node ${nd.missing ? 'is-missing' : ''} ${o.dim ? 'is-dim' : ''} ${o.lit ? 'is-lit' : ''} ${hub ? 'is-hub' : ''} ${nd.title === selected ? 'is-sel' : ''} ${nd.title === holding ? 'is-held' : ''}`}
        style={{ ['--k' as string]: kindColor(nd.kind), ['--i' as string]: i, ['--d' as string]: `${Math.min(i * 10, 220)}ms` }}
        transform={`translate(${p.x} ${p.y})`}
      >
        {pending.has(nd.title) && <circle className="wk-node__ping" r={r + 4} />}
        {o.halo && <circle className="wk-node__halo" r={r + 8} />}
        <circle className="wk-node__dot" r={r} />
        {o.spot && (
          <text
            x={o.spot.x - p.x}
            y={o.spot.y - p.y}
            textAnchor={o.spot.anchor}
            style={fs > 12 ? { fontSize: `${fs}px`, fontWeight: 600 } : undefined}
          >
            {short(nd.title)}
          </text>
        )}
      </g>
    )
  }
  // The whole map, as it is with nothing lit. Lighting a page doesn't touch it: a veil goes over
  // it and the lit page and its links are drawn again over the veil (below), so hovering over a
  // map of thousands of pages redraws a few dozen.
  const base = useMemo(() => {
    if (!view) return null
    const minLinks = k > 1.05 ? 0 : k > 0.75 ? 2 : k > 0.5 ? 3 : 5
    const spots = ((): Map<string, LabelSpot> | null => {
      if (!many) return null
      const items: LabelItem[] = []
      const dots: LabelDot[] = []
      for (const nd of graph.nodes) {
        const p = at(nd.title)
        if (!p || side(p)) continue
        const r = radius(nd)
        dots.push({ x: p.x, y: p.y, r })
        const first = nd.title === selected
        if (!first && nd.links < minLinks) continue
        const fs = fontSize(nd.links)
        items.push({ title: nd.title, x: p.x, y: p.y, r, w: short(nd.title).length * (6.6 * (fs / 12)), first, links: nd.links })
      }
      return fitLabels(items, dots, MAX_LABELS * 9)
    })()
    return (
      <>
        <g className="wk-canvas__edges">
          {graph.edges.map(([a, b], idx) => {
            const p = at(a)
            const q = at(b)
            if (!p || !q || side(p) & side(q)) return null
            const kind = kindOf.get(a) ?? ''
            const d = edgeCurve(p, q)
            const dim = !shown(a) && !shown(b)
            const showParticle = !noOpeningAnim && !dim && graph.edges.length <= 120
            return (
              <g key={`${a}\n${b}`} style={{ ['--k' as string]: kindColor(kind) }}>
                <path d={d} className={dim ? 'is-dim' : ''} />
                {showParticle && (
                  <g className="wk-particle">
                    {particleGlyph(kindShape(kind))}
                    <animateMotion dur={`${2.4 + (idx % 5) * 0.35}s`} begin={`${-(idx % 7) * 0.3}s`} repeatCount="indefinite" path={d} />
                  </g>
                )}
              </g>
            )
          })}
        </g>
        {/* The rings are all under the dots: one drawn with its own page covered the dots of the pages
            before it, and a click on a page opened its neighbor. */}
        <g>
          {graph.nodes.map((nd) => {
            const p = at(nd.title)
            if (!p || side(p) || (crowded && nd.title !== selected)) return null
            return <circle key={nd.title} {...point(nd)} className="wk-node__hit" cx={p.x} cy={p.y} r={radius(nd) + 12} />
          })}
        </g>
        {graph.nodes.map((nd, i) => {
          const p = at(nd.title)
          if (!p || side(p)) return null
          const r = radius(nd)
          const spot = spots ? (spots.get(nd.title) ?? null) : { x: p.x, y: p.y + r + 15, anchor: 'middle' as const }
          return dot(nd, i, p, { spot, lit: false, dim: !shown(nd.title), halo: !crowded || nd.title === selected })
        })}
      </>
    )
    // the camera's x and y are left out on purpose: the group around this layer carries them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, frame, k, tx, ty, w, h, selected, holding, only, pendingKey, !!view])
  // The lit page and what it links to, over the veil, at full strength.
  const over = useMemo(() => {
    if (!view || !lit) return null
    const index = new Map(graph.nodes.map((n, i) => [n.title, i]))
    const ids = [lit, ...(around ?? [])].filter((t) => index.has(t))
    const items: LabelItem[] = []
    const dots: LabelDot[] = []
    for (const t of ids) {
      const nd = graph.nodes[index.get(t)!]!
      const p = at(t)
      if (!p) continue
      const r = radius(nd)
      const fs = fontSize(nd.links)
      dots.push({ x: p.x, y: p.y, r })
      items.push({ title: t, x: p.x, y: p.y, r, w: short(t).length * (6.6 * (fs / 12)), first: t === lit, links: nd.links })
    }
    const spots = many ? fitLabels(items, dots) : null
    const hotEdges = graph.edges.filter(([a, b]) => a === lit || b === lit)
    return (
      <>
        <g className="wk-canvas__edges">
          {hotEdges.map(([a, b], idx) => {
            const p = at(a)
            const q = at(b)
            if (!p || !q) return null
            const kind = kindOf.get(a) ?? ''
            const d = edgeCurve(p, q)
            return (
              <g key={`${a}\n${b}`} style={{ ['--k' as string]: kindColor(kind) }}>
                <path d={d} className="is-hot" />
                {!noOpeningAnim && (
                  <g className="wk-particle is-hot">
                    {particleGlyph(kindShape(kind))}
                    <animateMotion dur={`${1.8 + (idx % 4) * 0.3}s`} repeatCount="indefinite" path={d} />
                  </g>
                )}
              </g>
            )
          })}
        </g>
        {ids.map((t) => {
          const i = index.get(t)!
          const nd = graph.nodes[i]!
          const p = at(t)
          if (!p) return null
          const r = radius(nd)
          const spot = spots ? (spots.get(t) ?? null) : { x: p.x, y: p.y + r + 15, anchor: 'middle' as const }
          return dot(nd, i, p, { spot, lit: t === lit, dim: !shown(t), halo: t === lit })
        })}
      </>
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, lit, around])
  return (
    <div
      ref={ref}
      className={`wk-canvas ${panning ? 'is-panning' : ''} ${holding ? 'is-holding' : ''} ${many ? 'is-many' : ''} ${noOpeningAnim ? 'is-no-anim' : ''}`}
      style={view ? { backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${26 * k}px ${26 * k}px` } : undefined}
      onPointerDown={(e) => {
        if (!view || e.button !== 0) return
        cancelAnimationFrame(anim.current)
        const hit = (e.target as Element).closest('[data-page]')
        drag.current = { x: e.clientX, y: e.clientY, cx: view.x, cy: view.y, moved: false, page: hit?.getAttribute('data-page'), missing: !!hit?.getAttribute('data-missing') }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || !view) return
        const dx = e.clientX - d.x
        const dy = e.clientY - d.y
        if (!d.moved && Math.hypot(dx, dy) > 4) {
          d.moved = true
          if (d.page) (used('wiki_map_drag'), setHolding(d.page))
          else setPanning(true)
        }
        if (!d.moved) return
        touched.current = true
        if (d.page) {
          // the page follows the pointer; its links pull the others after it
          const b = bodies.get(d.page)
          const r = ref.current!.getBoundingClientRect()
          if (b) {
            b.held = true
            b.x = (e.clientX - r.left - view.x) / view.k / SPREAD
            b.y = (e.clientY - r.top - view.y) / view.k / SPREAD
            kick(0.5)
          }
        } else setCam({ ...view, x: d.cx + dx, y: d.cy + dy })
      }}
      onPointerUp={() => {
        const d = drag.current
        drag.current = null
        setPanning(false)
        setHolding(null)
        if (!d) return
        if (d.moved && d.page) {
          const b = bodies.get(d.page)
          if (b) b.held = false
          kick(0.5)
        } else if (!d.moved) {
          // a click: on a page opens it; on the empty map closes what's open
          if (d.page) used('wiki_map_page')
          if (d.page) navigate({ kind: 'wiki', title: d.page, ...(d.missing ? { edit: true } : {}) })
          else if (panel) navigate({ kind: 'wiki' })
        }
      }}
    >
      {view && (
        <svg width={size.w} height={size.h}>
          <g transform={`translate(${view.x} ${view.y})`}>{base}</g>
          {/* a page lit: a veil over the map, and the page and its links drawn again over the veil;
              the thousands of pages under it stay as they were, so nothing of them is redrawn */}
          {over && (
            <g className="wk-canvas__over">
              <rect className="wk-canvas__veil" width={size.w} height={size.h} />
              <g transform={`translate(${view.x} ${view.y})`}>{over}</g>
            </g>
          )}
        </svg>
      )}
      <div className="wk-zoom" data-use="wiki_map_zoom" onPointerDown={(e) => e.stopPropagation()} style={{ right: panel && size.w > 980 ? PANEL + 40 : 16 }}>
        <button title={L('ui.wiki.zoomOut')} onClick={() => zoom(1 / 1.3)}>
          −
        </button>
        <button title={L('ui.wiki.showAll')} onClick={() => fly(fit(), 500)}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M1.5 4.5v-3h3M8.5 1.5h3v3M11.5 8.5v3h-3M4.5 11.5h-3v-3" />
          </svg>
        </button>
        <button title={L('ui.wiki.zoomIn')} onClick={() => zoom(1.3)}>
          +
        </button>
      </div>
    </div>
  )
}

// ---------- the place: the map, and a panel over it ----------

export function WikiView(): ReactNode {
  const view = useStore((s) => s.view)
  if (view?.kind !== 'wiki') return null
  if (view.edit) return <WikiEditor key={`edit:${view.title ?? ''}`} title={view.title} />
  return <WikiShell view={view} />
}

// The search shortcut as the keyboard in front of the person says it (a browser on a server included).
const SEARCH_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'

function WikiShell({ view }: { view: WikiViewState }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const { value: data = null, ...asked } = useRead(async () => (await call('wiki')) as WikiData, rev)
  const admin = useStore(amAdmin)
  const [searching, setSearching] = useState(false)
  const [settings, setSettings] = useState(false)
  const [dropping, setDropping] = useState(0)
  const [dropError, setDropError] = useState<string[]>([])
  const [only, setOnly] = useState<string | null>(null)
  const [pending, setPending] = useState<WikiChange[]>([])
  const [reading, setReading] = useState<WikiSource[]>([])
  useEffect(() => void Promise.all([call('wikiChanges', { state: 'pending' }), call('wikiChanges', { state: 'conflict' })]).then(([a, b]) => setPending([...a, ...b].filter((c) => c.by !== 'review')), () => {}), [rev])
  useEffect(() => void call('wikiSources').then((l) => setReading(l.filter((s) => s.status === 'reading')), () => {}), [rev])
  const panel = !!(view.title || view.source || view.tab)
  // The panel over the whole map, to read a long page; it stays wide from page to page until it's shrunk or closed.
  const [wide, setWide] = useState(false)
  useEffect(() => void (!panel && setWide(false)), [panel])
  const close = (): void => navigate({ kind: 'wiki' })
  const [imported, setImported] = useState<WikiImport | { error: string } | 'busy' | null>(null)
  const startImport = (): void => {
    const failed = (e: Error): void => setImported({ error: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
    // On a server the vault is on the person's computer, not there: it goes up as a .zip.
    const upload = window.tucano.upload
    if (upload) {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.zip,application/zip'
      input.onchange = () => {
        const file = input.files?.[0]
        if (!file) return
        setSettings(false)
        setImported('busy')
        void upload(file).then((path) => call('wikiImportZip', { path })).then(setImported, failed)
      }
      input.click()
      return
    }
    const pick = (window.tucano as unknown as { pickFolder?: () => Promise<string | null> }).pickFolder
    void pick?.().then((dir) => {
      if (!dir) return
      setSettings(false)
      setImported('busy')
      void call('wikiImport', { dir }).then(setImported, (e: Error) => setImported({ error: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))
    })
  }

  // ⌘K or / searches, N writes a new page, E edits the open one, Esc closes the panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]')
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') return void (e.preventDefault(), setSearching(true))
      if (typing || e.metaKey || e.ctrlKey || e.altKey || searching || settings) return
      if (e.key !== 'Escape' && isPageBehind()) return
      if (e.key === '/') setSearching(true)
      else if (e.key.toLowerCase() === 'n') navigate({ kind: 'wiki', edit: true, title: '' })
      else if (e.key.toLowerCase() === 'e' && view.title) navigate({ kind: 'wiki', title: view.title, edit: true })
      else if (e.key === 'Escape' && wide) setWide(false)
      else if (e.key === 'Escape' && panel) close()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const drop = {
    onDragEnter: (e: React.DragEvent) => e.dataTransfer.types.includes('Files') && setDropping((n) => n + 1),
    onDragLeave: () => setDropping((n) => Math.max(0, n - 1)),
    onDragOver: (e: React.DragEvent) => e.dataTransfer.types.includes('Files') && e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setDropping(0)
      const fs = [...e.dataTransfer.files]
      if (fs.length) void addWikiFiles(fs).then((errs) => (setDropError(errs), navigate({ kind: 'wiki', tab: 'sources' })))
    }
  }

  const count = data?.pages.length ?? 0
  // Until the wiki comes, how many sources there are isn't known: it isn't none.
  const sources = !data ? L('ui.wiki.sources') : data.sources === 1 ? L('ui.wiki.n1Source') : L('ui.wiki.sourcesSources', { sources: data.sources })
  const links = data?.graph.edges.length ?? 0
  const touched = useMemo(() => new Set(pending.flatMap((c) => c.ops.map((o) => o.page))), [pending])
  const kinds = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of data?.pages ?? []) m.set(p.kind, (m.get(p.kind) ?? 0) + 1)
    const list = [...m.entries()].sort((a, b) => b[1] - a[1])
    setKinds(list)
    return list
  }, [data])
  // The curator's decisions, the review and the wiki's place are the admins'; anyone reads and writes pages.
  const curating = admin ? (view.tab === 'pending' ? <WikiPending /> : view.tab === 'review' ? <WikiReviewPane /> : null) : view.tab === 'pending' || view.tab === 'review' ? <AdminOnly>{L('ui.wiki.onlyAnAdminDecidesTheCurators')}</AdminOnly> : null
  const content = view.source ? <WikiSourceView key={view.source} id={view.source} /> : view.title ? <WikiPageView key={view.title} title={view.title} data={data} /> : view.tab === 'sources' ? <WikiSources errors={dropError} /> : curating

  return (
    <Sheet
      fill
      title={L('ui.wiki.wiki')}
      lede={
        count > 0
          ? [count === 1 ? L('ui.wiki.n1Page') : L('ui.wiki.countPages', { count }), links === 1 ? L('ui.wiki.n1Link') : L('ui.wiki.linksLinks', { links })].join(' · ')
          : L('ui.wiki.whatYouAndYourTeamKnowAs')
      }
      actions={
        <>
          {kinds.length > 1 && (
            <div className="wk-kinds" role="group" aria-label={L('ui.wiki.showOnlyOneKind')}>
              {kinds.slice(0, 6).map(([k, n]) => (
                <button key={k} className={only === k ? 'is-on' : only ? 'is-dim' : ''} style={{ ['--k' as string]: kindColor(k) }} title={only === k ? L('ui.wiki.showAll2') : `${k} · ${n}`} onClick={() => setOnly(only === k ? null : k)}>
                  <i />
                  {k}
                </button>
              ))}
            </div>
          )}
          <button className="wk-search-btn" title={L('ui.wiki.searchSearchkey', { searchKey: SEARCH_KEY })} onClick={() => setSearching(true)}>
            <Icon name="search" size={14} />
            <kbd>{SEARCH_KEY}</kbd>
          </button>
          {admin && (
            <button className="btn btn--ghost btn--sm wk-icon-btn" title={L('ui.wiki.wikiSettings')} onClick={() => setSettings(true)}>
              <Icon name="gear" size={15} />
            </button>
          )}
          {data?.git?.readOnly && (
            <span className="wk-ro" title={L('ui.wiki.repositoryKeyIsReadOnlyWiki')}>
              <Icon name="lock" size={12} /> {L('ui.wiki.readOnly')}
            </span>
          )}
          <button className="btn btn--primary btn--sm" disabled={!!data?.git?.readOnly} title={data?.git?.readOnly ? L('ui.wiki.wikiIsReadOnly') : L('ui.wiki.newPageN')} onClick={() => navigate({ kind: 'wiki', edit: true, title: '' })}>
            <Icon name="plus" size={14} /> {L('ui.wiki.newPage')}
          </button>
        </>
      }
    >
      {admin && (pending.length > 0 || reading.length > 0 || (data?.findings ?? 0) > 0) && (
        <div className="cal-watch wk-watch">
          {pending.length > 0 && <span className="cal-watch__label">{L('ui.wiki.waitingForYou')}</span>}
          {pending.slice(0, 3).map((c) => (
            <button key={c.id} className="cal-watch__chip wk-watch__chip wk-watch__chip--pending" onClick={() => navigate({ kind: 'wiki', tab: 'pending' })}>
              <i />
              <span>{c.reason || [...new Set(c.ops.map((o) => o.page))].join(', ')}</span>
            </button>
          ))}
          {pending.length > 3 && (
            <button className="cal-watch__chip" onClick={() => navigate({ kind: 'wiki', tab: 'pending' })}>
              {L('ui.wiki.pendingcount', { pendingCount: pending.length - 3 })}
            </button>
          )}
          {reading.map((s) => (
            <button key={s.id} className="cal-watch__chip wk-watch__chip" onClick={() => navigate({ kind: 'wiki', source: s.file })}>
              <span className="wk-spin" />
              <span>{L('ui.wiki.readingTitle', { title: s.title })}</span>
            </button>
          ))}
          {(data?.findings ?? 0) > 0 && (
            <button className="cal-watch__chip wk-watch__chip wk-watch__chip--care" onClick={() => navigate({ kind: 'wiki', tab: 'review' })}>
              <i />
              {data!.findings === 1 ? L('ui.wiki.n1ThingToLookAfter') : L('ui.wiki.findingsThingsToLookAfter', { findings: data!.findings })}
            </button>
          )}
        </div>
      )}

      {data && <WikiHeritage held={data.held ?? []} notice={!!data.heritage} />}
      {(data || panel) && <NotRead {...asked} />}
      <div className="wk-stage" {...drop}>
        {!data && !panel && asked.failed && (
          <div className="wk-empty">
            <NotRead {...asked} />
          </div>
        )}
        {data && count === 0 && !panel ? <WikiEmpty onImport={startImport} /> : data && <WikiCanvas graph={data.graph} selected={view.title} pending={touched} only={only} panel={panel} />}
        {panel && content && (
          <aside className={`wk-panel ${wide ? 'is-wide' : ''}`} key={JSON.stringify([view.title, view.tab, view.source])}>
            <div className="wk-panel__tools">
              <button
                className="wk-panel__btn"
                title={wide ? L('ui.wiki.backBesideTheMap') : L('ui.wiki.expand')}
                aria-pressed={wide}
                onClick={() => setWide(!wide)}
              >
                <Icon name={wide ? 'shrink' : 'expand'} size={14} />
              </button>
              <button className="wk-panel__btn" title={L('ui.wiki.closeEsc')} onClick={close}>
                <Icon name="x" size={15} />
              </button>
            </div>
            {content}
          </aside>
        )}
        {dropping > 0 && (
          <div className="wk-drop">
            <div>
              <Icon name="down" size={22} />
              <b>{L('ui.wiki.dropToBringItIntoTheWiki')}</b>
              <small>{L('ui.wiki.pdfWordSpreadsheetOrText')}</small>
            </div>
          </div>
        )}
      </div>

      <footer className="cal-foot wk-foot">
        <button className="text-btn" onClick={() => navigate({ kind: 'wiki', tab: 'sources' })}>
          <Icon name="book" size={13} /> {sources}
        </button>
        {admin && (
          <>
            <button className="text-btn" onClick={() => navigate({ kind: 'wiki', tab: 'pending' })}>
              <Icon name="hand" size={13} /> {L('ui.wiki.curatorsChanges')}
            </button>
            <button className="text-btn" onClick={() => navigate({ kind: 'wiki', tab: 'review' })}>
              <Icon name="shield" size={13} /> {L('ui.wiki.reviewTheWiki')}
            </button>
          </>
        )}
        <span className="grow" />
        <span>{L('ui.wiki.dragAFileHereToBringItIn')}</span>
      </footer>
      {searching && <WikiSearch pages={data?.pages ?? []} onClose={() => setSearching(false)} />}
      {settings && <WikiSettingsDialog data={data} onClose={() => setSettings(false)} onImport={startImport} />}
      {imported && <ImportResult result={imported} onClose={() => setImported(null)} />}
    </Sheet>
  )
}

function WikiEmpty({ onImport }: { onImport: () => void }): ReactNode {
  // a little constellation, to show what it becomes
  const dots = [
    [120, 70, 'rose'],
    [210, 40, 'indigo'],
    [290, 95, 'teal'],
    [190, 135, 'amber'],
    [70, 140, 'violet'],
    [330, 30, 'indigo']
  ] as const
  const lines = [
    [0, 1],
    [1, 2],
    [1, 3],
    [0, 3],
    [0, 4],
    [2, 5],
    [1, 5]
  ]
  return (
    <div className="wk-empty">
      <svg viewBox="0 0 400 170" className="wk-empty__art">
        {lines.map(([a, b]) => (
          <line key={`${a}${b}`} x1={dots[a!]![0]} y1={dots[a!]![1]} x2={dots[b!]![0]} y2={dots[b!]![1]} />
        ))}
        {dots.map(([x, y, c], i) => (
          <circle key={i} cx={x} cy={y} r={i === 1 ? 11 : 7} style={{ fill: `var(--c-${c})`, ['--i' as string]: i }} />
        ))}
      </svg>
      <h2>{L('ui.wiki.sharedKnowledgeLinkedTogether')}</h2>
      <p>
        {L('ui.wiki.linkPeopleProjectsAndDecisions')}
      </p>
      <div className="wk-empty__actions">
        <button className="btn btn--primary" onClick={() => navigate({ kind: 'wiki', edit: true, title: '' })}>
          <Icon name="edit" size={14} /> {L('ui.wiki.writeTheFirstPage')}
        </button>
        <button className="btn" onClick={onImport}>
          <Icon name="folder" size={14} /> {L('ui.wiki.importFromObsidian')}
        </button>
      </div>
      <small className="muted">{L('ui.wiki.importAnObsidianVaultWith')}</small>
    </div>
  )
}

// What came in from a vault: how much, of what kinds, and what to look at next.
function ImportResult({ result, onClose }: { result: WikiImport | { error: string } | 'busy'; onClose: () => void }): ReactNode {
  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && result !== 'busy' && onClose()}>
      <div className="form-modal wk-settings wk-import">
        {result === 'busy' ? (
          <div className="wk-import__busy">
            <span className="wk-spin" />
            <b>{L('ui.wiki.importingNotes')}</b>
            <small className="muted">{L('ui.wiki.copyingTheFoldersAndReading')}</small>
          </div>
        ) : 'error' in result ? (
          <>
            <header>
              <h2>{L('ui.wiki.couldntImport')}</h2>
            </header>
            <p className="field__error">{result.error}</p>
            <div className="wk-row">
              <button className="btn btn--sm" onClick={onClose}>
                {L('ui.wiki.close')}
              </button>
            </div>
          </>
        ) : (
          <>
            <header>
              <h2>{L('ui.wiki.fromIsIn', { from: result.from })}</h2>
            </header>
            <div className="wk-import__stats">
              <span>
                <b>{result.pages}</b>
                {result.pages === 1 ? L('ui.wiki.note') : L('ui.wiki.notes')}
              </span>
              <span>
                <b>{result.links}</b>
                {result.links === 1 ? L('ui.wiki.link') : L('ui.wiki.links')}
              </span>
              <span>
                <b>{result.attachments}</b>
                {result.attachments === 1 ? L('ui.wiki.attachment') : L('ui.wiki.attachments')}
              </span>
            </div>
            {result.kinds.length > 0 && (
              <div className="wk-page__chips">
                {result.kinds.slice(0, 10).map(([k, n]) => (
                  <span key={k} className="wk-pill" style={{ ['--k' as string]: kindColor(k) }}>
                    <i />
                    {k} · {n}
                  </span>
                ))}
              </div>
            )}
            <small className="muted">
              {L('ui.wiki.agentsCanNowReadAndCiteThese')}
              {result.missing > 0 && ' ' + L('ui.wiki.missingLinksPointToNotes', { missing: result.missing })}
              {result.skipped.length > 0 && ' ' + L('ui.wiki.skippedcountFilesWereAlready', { skippedCount: result.skipped.length })}
            </small>
            <div className="wk-row">
              <button className="btn btn--primary btn--sm" onClick={onClose}>
                {L('ui.wiki.viewMap')}
              </button>
              <button className="btn btn--ghost btn--sm" onClick={() => (onClose(), navigate({ kind: 'wiki', tab: 'review' }))}>
                {L('ui.wiki.reviewImportedPages')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ---------- search ----------

function WikiSearch({ pages, onClose }: { pages: WikiPageInfo[]; onClose: () => void }): ReactNode {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<WikiHit[] | null>(null)
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (!q.trim()) return setHits(null)
    const t = setTimeout(() => void call('wikiSearch', { q }).then((h) => (setHits(h), setAt(0))), 120)
    return () => clearTimeout(t)
  }, [q])
  const titleHits = q.trim() ? pages.filter((p) => fold(p.title).includes(fold(q))) : []
  const rows: { title: string; kind: string; snippet?: string }[] = q.trim()
    ? [...titleHits.map((p) => ({ title: p.title, kind: p.kind, snippet: p.summary })), ...(hits ?? []).filter((h) => !titleHits.some((p) => p.title === h.title))]
    : [...pages].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 7).map((p) => ({ title: p.title, kind: p.kind, snippet: p.summary }))
  const open = (t?: string): void => {
    onClose()
    if (t) navigate({ kind: 'wiki', title: t })
    else if (q.trim()) navigate({ kind: 'wiki', title: q.trim(), edit: true })
  }
  return (
    <div className="modal wk-palette-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wk-palette">
        <div className="wk-palette__input">
          <Icon name="search" size={16} />
          <input
            autoFocus
            placeholder={L('ui.wiki.searchAPersonAProjectADecision')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              else if (e.key === 'ArrowDown') (e.preventDefault(), setAt((a) => Math.min(a + 1, rows.length)))
              else if (e.key === 'ArrowUp') (e.preventDefault(), setAt((a) => Math.max(a - 1, 0)))
              else if (e.key === 'Enter') open(rows[at]?.title)
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="wk-palette__list">
          {!q.trim() && rows.length > 0 && <div className="wk-palette__label">{L('ui.wiki.recentlyUpdated')}</div>}
          {rows.map((r, i) => (
            <button key={r.title} className={`wk-palette__row ${i === at ? 'is-on' : ''}`} style={{ ['--k' as string]: kindColor(r.kind) }} onMouseEnter={() => setAt(i)} onClick={() => open(r.title)}>
              <i />
              <span>
                <b>{r.title}</b>
                {r.snippet && (
                  <small>
                    <Markdown urlTransform={safeUrl} allowedElements={['p', 'strong', 'em']} unwrapDisallowed>
                      {r.snippet}
                    </Markdown>
                  </small>
                )}
              </span>
              <em>{r.kind}</em>
            </button>
          ))}
          {q.trim() && (
            <button className={`wk-palette__row wk-palette__new ${at === rows.length ? 'is-on' : ''}`} onMouseEnter={() => setAt(rows.length)} onClick={() => open()}>
              <Icon name="plus" size={14} />
              <span>
                <b>{L('ui.wiki.writeQ', { q: q.trim() })}</b>
                <small>{rows.length ? L('ui.wiki.newPageWithThatTitle') : L('ui.wiki.nothingByThatNameYet')}</small>
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------- settings ----------

function WikiSettingsDialog({ data, onClose, onImport }: { data: WikiData | null; onClose: () => void; onImport: () => void }): ReactNode {
  const s = useStore((st) => st.settings)
  const capture = s.wikiCapture !== false
  const edits = s.wikiEdits ?? 'approve'
  const [dir, setDir] = useState(data?.dir ?? '')
  const [error, setError] = useState('')
  const pick = (window.tucano as unknown as { pickFolder?: () => Promise<string | null> }).pickFolder
  const move = (to: string | null): void => void call('setWikiDir', { dir: to }).then((d) => (setDir(d), setError('')), (e: Error) => setError(e.message))
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => void (e.key === 'Escape' && onClose())
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="form-modal wk-settings">
        <header>
          <h2>{L('ui.wiki.wikiSettings')}</h2>
          <button className="btn btn--ghost btn--sm wk-icon-btn" onClick={onClose}>
            <Icon name="x" size={15} />
          </button>
        </header>

        <section>
          <h4>{L('ui.wiki.curator2')}</h4>
          <div className="wk-setting">
            <span>
              <b>{L('ui.wiki.captureConversations')}</b>
              <small>{L('ui.wiki.saveDecisionsFactsAndResults')}</small>
            </span>
            <Toggle on={capture} onChange={(v) => updateSettings({ wikiCapture: v })} />
          </div>
          <div className="wk-setting">
            <span>
              <b>{L('ui.wiki.existingPageEdits')}</b>
              <small>{L('ui.wiki.newPagesSaveImmediatelyAutomatic')}</small>
            </span>
            <div className="segmented">
              <button className={edits === 'approve' ? 'is-active' : ''} onClick={() => updateSettings({ wikiEdits: 'approve' })}>
                {L('ui.wiki.askForApproval')}
              </button>
              <button className={edits === 'auto' ? 'is-active' : ''} onClick={() => (updateSettings({ wikiEdits: 'auto' }), void call('wikiApplyWaiting').catch((e: Error) => setError(e.message)))}>
                {L('ui.wiki.automatic')}
              </button>
            </div>
          </div>
          <div className="wk-setting">
            <span>
              <b>{L('ui.wiki.weeklyReview')}</b>
              <small>{L('ui.wiki.findConflictsOutdatedFacts')}</small>
            </span>
            <Toggle on={s.wikiReview === 'weekly'} onChange={(v) => updateSettings({ wikiReview: v ? 'weekly' : 'off' })} />
          </div>
        </section>

        <section>
          <h4>{L('ui.wiki.storageFolder')}</h4>
          <code className="wk-folder" title={dir}>
            <Icon name="folder" size={14} />
            {dir.replace(/^\/Users\/[^/]+/, '~')}
          </code>
          <small className="muted">{L('ui.wiki.markdownFilesCompatibleWith')}</small>
          <div className="wk-row">
            {data && !data.server && (
              <button className="btn btn--sm" onClick={() => void call('openWikiFolder')}>
                {L('ui.wiki.openFolder')}
              </button>
            )}
            {pick && !data?.git && (
              <button
                className="btn btn--sm"
                onClick={() =>
                  void pick().then((p) => {
                    if (!p) return
                    void confirmDialog({
                      title: L('ui.wiki.changeTheWikisFolder'),
                      body: L('ui.wiki.wikiWillShowWhatsInPThePages', { p }),
                      confirm: L('ui.wiki.useThisFolder')
                    }).then((ok) => {
                      if (ok) move(p)
                    })
                  })
                }
              >
                {L('ui.wiki.changeFolder')}
              </button>
            )}
            {s.wikiDir && !data?.git && (
              <button className="btn btn--ghost btn--sm" onClick={() => move(null)}>
                {L('ui.wiki.useDefaultFolder')}
              </button>
            )}
          </div>
          {error && <small className="field__error">{error}</small>}
          <GitSync dir={dir} onDir={setDir} />
        </section>

        <section>
          <h4>{L('ui.wiki.import')}</h4>
          <div className="wk-setting">
            <span>
              <b>{L('ui.wiki.importAnObsidianVault')}</b>
              <small>
                {window.tucano.upload
                  ? L('ui.wiki.uploadAZippedVaultToCopy')
                  : L('ui.wiki.copyNotesFoldersLinksAnd')}
              </small>
            </span>
            <button className="btn btn--sm" onClick={onImport}>
              {L('ui.wiki.import2')}
            </button>
          </div>
        </section>

        <section>
          <h4>{L('ui.wiki.pageRules')}</h4>
          <div className="wk-setting">
            <span>
              <b>{L('ui.wiki.wikiSchema')}</b>
              <small>{L('ui.wiki.pageTypesAndWritingRules')}</small>
            </span>
            <button className="btn btn--sm" onClick={() => (onClose(), navigate({ kind: 'wiki', edit: true }))}>
              {L('ui.wiki.edit')}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

// ---------- the folder in a git repository ----------

const hostName = (h?: string): string => (h === 'github' ? 'GitHub' : h === 'gitlab' ? 'GitLab' : h === 'bitbucket' ? 'Bitbucket' : h === 'gitea' ? 'Gitea' : '')
const errText = (e: Error): string => e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

// Ajustes da wiki › A pasta › Sincronizar com git: the address, the deploy key, a test, then connected.
function GitSync({ dir, onDir }: { dir: string; onDir: (d: string) => void }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const [st, setSt] = useState<WikiGitStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState<'' | 'setup' | 'test' | 'connect' | 'sync'>('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [test, setTest] = useState<WikiGitTest | null>(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => void call('wikiGitStatus').then(setSt, () => {}), [rev])
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [])
  if (!st) return null
  const run = <T,>(what: typeof busy, p: Promise<T>, then?: (v: T) => void): void => {
    setBusy(what)
    setError('')
    void p.then(
      (v) => (then?.(v), setBusy('')),
      (e: Error) => (setError(errText(e)), setBusy(''))
    )
  }
  const shownTest = test ?? st.test ?? null
  const setup = st.setup

  if (st.state === 'off' && !open)
    return (
      <div className="wk-setting wk-git">
        <span>
          <b>{L('ui.wiki.syncWithGit')}</b>
          <small>{L('ui.wiki.useARepositoryAsYourWiki')}</small>
        </span>
        <button className="btn btn--sm" onClick={() => setOpen(true)}>
          {L('ui.wiki.setUp')}
        </button>
      </div>
    )

  // ---------- connected ----------
  if (st.state === 'ok' || st.state === 'syncing' || st.state === 'error') {
    const ago = st.lastSync ? rel(st.lastSync) : ''
    return (
      <div className="wk-git wk-git--on">
        <div className="wk-git__status">
          <i className={`wk-git__dot wk-git__dot--${st.state === 'error' ? 'bad' : st.state === 'syncing' ? 'busy' : 'ok'}`} />
          <span>
            <b>{st.state === 'syncing' ? L('ui.wiki.syncing') : st.state === 'error' ? L('ui.wiki.syncingStopped') : L('ui.wiki.syncedWithGit')}</b>
            <small>
              {setup?.sshUrl ?? ''}
              {st.branch ? ` · ${st.branch}` : ''}
              {ago ? ` · ${L('ui.wiki.lastAgo', { ago })}` : ''}
            </small>
          </span>
          {st.readOnly && (
            <span className="wk-ro">
              <Icon name="lock" size={12} /> {L('ui.wiki.readOnly')}
            </span>
          )}
        </div>
        {st.error && (
          <p className="wk-git__error">
            {st.error.message}
            {st.nextTry && st.nextTry > now ? ` ${L('ui.wiki.tryingAgainInMaxMin', { max: Math.max(1, Math.round((st.nextTry - now) / 60_000)) })}` : ''}
          </p>
        )}
        {st.readOnly && (
          <p className="wk-git__note">
            {L('ui.wiki.tucanosKeyCanOnlyReadThis')}
          </p>
        )}
        {st.skipped.length > 0 && (
          <p className="wk-git__note">
            {L('ui.wiki.keptOutOfTheRepositoryOver')}
            {st.skipped.map((f) => `${f.path} (${f.mb} MB)`).join(', ')}
          </p>
        )}
        <div className="wk-row">
          <button className={`btn btn--sm ${busy === 'sync' || st.state === 'syncing' ? 'is-busy' : ''}`} disabled={!!busy || st.state === 'syncing'} onClick={() => run('sync', call('wikiGitSync', {}), setSt)}>
            {busy === 'sync' || st.state === 'syncing' ? <span className="wk-spin" /> : null} {L('ui.wiki.syncNow')}
          </button>
          {st.readOnly && (
            <button className="btn btn--sm" disabled={!!busy} onClick={() => run('sync', call('wikiGitSync', { write: true }), setSt)}>
              {L('ui.wiki.tryWritingAgain')}
            </button>
          )}
          {setup?.deployKeyUrl && (
            <button className="btn btn--ghost btn--sm" onClick={() => openExternal(setup.deployKeyUrl!)}>
              {L('ui.wiki.repositoryKeys')}
            </button>
          )}
          <button
            className="btn btn--ghost btn--sm"
            onClick={() =>
              void confirmDialog({
                title: L('ui.wiki.disconnectFromGit'),
                body: L('ui.wiki.stopSyncingAndDeleteTucanos'),
                confirm: L('ui.wiki.disconnect')
              }).then((ok) => ok && run('sync', call('wikiGitDisconnect'), (v) => (setSt(v), setOpen(false), setTest(null))))
            }
          >
            {L('ui.wiki.disconnect')}
          </button>
        </div>
        {error && <small className="field__error">{error}</small>}
      </div>
    )
  }

  // ---------- setting up ----------
  const connect = (how: 'repo' | 'merge'): void =>
    run('connect', call('wikiGitConnect', { how }), (v) => {
      setSt(v)
      setTest(null)
      void call('wiki').then((d) => onDir((d as WikiData).dir || dir))
    })
  return (
    <div className="wk-git wk-git--setup">
      <b>{L('ui.wiki.syncWithGit')}</b>
      <label className="wk-git__step">
        <span>{L('ui.wiki.n1TheRepositorysSshAddress')}</span>
        <div className="wk-row">
          <input className="input" placeholder="git@github.com:voce/cofre.git" value={url || (setup ? setup.sshUrl : '')} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
          <button className={`btn btn--sm ${busy === 'setup' ? 'is-busy' : ''}`} disabled={!!busy || !url.trim()} onClick={() => run('setup', call('wikiGitSetup', { url }), () => (setUrl(''), setTest(null), void call('wikiGitStatus').then(setSt)))}>
            {setup ? L('ui.wiki.change') : L('ui.wiki.continue')}
          </button>
        </div>
        <small className="muted">{L('ui.wiki.onGithubTheCodeButtonSsh')}</small>
      </label>
      {setup && (
        <>
          {setup.converted && <small className="wk-git__note">{L('ui.wiki.thatAddressWasHttpsTucano', { sshUrl: setup.sshUrl })}</small>}
          <div className="wk-git__step">
            <span>{L('ui.wiki.n2TucanosKeyForThisRepository')}</span>
            <code className="wk-git__key">{setup.publicKey}</code>
            <div className="wk-row">
              <button className="btn btn--sm" onClick={() => void navigator.clipboard.writeText(setup.publicKey).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}>
                <Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? L('ui.wiki.copied') : L('ui.wiki.copy')}
              </button>
              {setup.deployKeyUrl && (
                <button className="btn btn--sm" onClick={() => openExternal(setup.deployKeyUrl!)}>
                  <Icon name="globe" size={13} /> {L('ui.wiki.addItOnHostname', { hostName: hostName(setup.provider) })}
                </button>
              )}
            </div>
            <ol className="wk-git__steps">
              <li>{setup.deployKeyUrl ? L('ui.wiki.onThePageThatOpensDeploy') : L('ui.wiki.inTheRepositorysSettings', { host: setup.host })}</li>
              <li>{setup.provider === 'bitbucket' ? L('ui.wiki.onBitbucketAnAccessKeyOnly') : L('ui.wiki.tickAllowWriteAccessForTucano')}</li>
              <li>{L('ui.wiki.saveTheKeyAndComeBackHere')}</li>
            </ol>
          </div>
          <div className="wk-git__step">
            <span>{L('ui.wiki.n3Test')}</span>
            <div className="wk-row">
              <button className={`btn btn--sm ${busy === 'test' ? 'is-busy' : ''}`} disabled={!!busy} onClick={() => run('test', call('wikiGitTest'), (t) => (setTest(t), void call('wikiGitStatus').then(setSt)))}>
                {busy === 'test' ? <span className="wk-spin" /> : null} {busy === 'test' ? L('ui.wiki.testing') : L('ui.wiki.testTheConnection')}
              </button>
            </div>
            {shownTest && (
              <p className="wk-git__ok">
                <Icon name="check" size={13} />{' '}
                {shownTest.empty
                  ? L('ui.wiki.connectedTheRepositoryIs')
                  : L('ui.wiki.connectedTheRepositoryHas', { pages: shownTest.pages, pdfs: shownTest.pdfs, docx: shownTest.docx, branch: shownTest.branch })}
              </p>
            )}
          </div>
          {shownTest && (
            <div className="wk-git__step">
              <span>{L('ui.wiki.n4Connect')}</span>
              {shownTest.currentPages > 0 ? (
                <>
                  <small className="muted">
                    {L('ui.wiki.wikiHereAlreadyHasCurrentpages', { currentPages: shownTest.currentPages })}
                  </small>
                  <div className="wk-git__choices">
                    <button className="wk-git__choice" disabled={!!busy} onClick={() => connect('repo')}>
                      <b>{L('ui.wiki.useTheRepository')}</b>
                      <small>{L('ui.wiki.showRepositoryPagesOnlyKeep')}</small>
                    </button>
                    <button className="wk-git__choice" disabled={!!busy} onClick={() => connect('merge')}>
                      <b>{L('ui.wiki.mergeLocalPages')}</b>
                      <small>{L('ui.wiki.addLocalPagesWithoutOverwriting')}</small>
                    </button>
                  </div>
                </>
              ) : (
                <div className="wk-row">
                  <button className={`btn btn--primary btn--sm ${busy === 'connect' ? 'is-busy' : ''}`} disabled={!!busy} onClick={() => connect('repo')}>
                    {L('ui.wiki.connect')}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {error && <small className="field__error">{error}</small>}
      {st.state === 'off' && (
        <div className="wk-row">
          <button className="btn btn--ghost btn--sm" onClick={() => (setOpen(false), setError(''))}>
            {L('ui.wiki.cancel')}
          </button>
        </div>
      )}
      {st.state === 'setup' && (
        <div className="wk-row">
          <button className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => run('sync', call('wikiGitDisconnect'), (v) => (setSt(v), setOpen(false), setTest(null)))}>
            {L('ui.wiki.cancelAndDeleteTheKey')}
          </button>
        </div>
      )}
    </div>
  )
}

// ---------- changes ----------

// One change, as the curator wrote it: what goes where. What leaves and what comes in are each
// labelled and wrap in full; a long change opens short, with "Ver tudo" for the rest.
function OpView({ op }: { op: WikiChange['ops'][number] }): ReactNode {
  const md = (t?: string): ReactNode => (
    <Markdown urlTransform={safeUrl} remarkPlugins={[remarkGfm]} components={mdLinks()}>
      {wikiLinks(t ?? '')}
    </Markdown>
  )
  const box = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = (): void => setLong(el.scrollHeight > DIFF_FOLD + 140)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [op])
  const added = (op.op === 'replace' ? op.new : op.text) ?? ''
  const folded = long && !open
  return (
    <div className={`wiki-op wiki-op--${op.op}`}>
      <div className="wiki-op__head">
        <span className="wiki-op__verb">{op.op === 'create' ? L('ui.wiki.newPage2') : op.op === 'append' ? L('ui.wiki.addsTo') : L('ui.wiki.replacesTextIn')}</span>
        <button className="wiki-link" onClick={() => navigate({ kind: 'wiki', title: op.page })}>
          {op.page}
        </button>
        {op.section && <span className="muted">› {op.section}</span>}
      </div>
      <div ref={box} className={`wiki-diff${folded ? ' is-folded' : ''}`} style={folded ? { maxHeight: DIFF_FOLD } : undefined}>
        {op.op === 'replace' && (
          <div className="wiki-diff__old">
            <span className="wiki-diff__tag">{L('ui.wiki.removed')}</span>
            <div className="md">{md(op.old)}</div>
          </div>
        )}
        <div className={`wiki-diff__new${added.trim() ? '' : ' wiki-diff__new--none'}`}>
          {op.op !== 'create' && <span className="wiki-diff__tag">{L('ui.wiki.added')}</span>}
          {added.trim() ? <div className="md">{md(added)}</div> : <p className="muted">{L('ui.wiki.thisPassageWillBeRemoved')}</p>}
        </div>
      </div>
      {long && (
        <button className="text-btn wiki-diff__more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? L('ui.wiki.showLess') : L('ui.wiki.showAll')}
        </button>
      )}
    </div>
  )
}
const DIFF_FOLD = 360 // px a long change shows before "Ver tudo"; a bit longer than that shows whole

const STATE_LABEL = (s: WikiChange['state']): string =>
  s === 'pending' ? L('ui.wiki.waitingForYou') : s === 'conflict' ? L('ui.wiki.pageChangedSince') : s === 'applied' ? L('ui.wiki.applied') : s === 'undone' ? L('ui.wiki.undone') : L('ui.wiki.rejected')

export function ChangeCard({ change, compact, bare }: { change: WikiChange; compact?: boolean; bare?: boolean }): ReactNode {
  const [error, setError] = useState('')
  const who = useWho()
  const act = (p: Promise<unknown>): void => void p.then(() => setError(''), (e: Error) => setError(e.message))
  return (
    <section className={`wiki-change wiki-change--${change.state}`}>
      {!bare && (
        <header>
          {change.state !== 'pending' && <span className={`wiki-change__state wiki-change__state--${change.state}`}>{STATE_LABEL(change.state)}</span>}
          {change.reason && <b className="wiki-change__why">{change.reason}</b>}
          <small className="muted">
            {who(change.by)} · {rel(change.at)}
            {change.source && (
              <>
                {' · '}
                <button className="text-btn" onClick={() => navigate({ kind: 'wiki', source: change.source!.file })}>
                  {L('ui.wiki.source')}
                </button>
              </>
            )}
          </small>
        </header>
      )}
      {!compact && <div className="wiki-change__ops">{change.ops.map((op, k) => <OpView key={k} op={op} />)}</div>}
      {error && <p className="field__error">{error}</p>}
      {(change.state === 'pending' || change.state === 'conflict') && (
        <div className="wiki-change__actions">
          {change.state === 'conflict' && (
            <>
              <small className="muted">{L('ui.wiki.thisPageHasChangedRegenerate')}</small>
              <button className="btn btn--primary btn--sm" onClick={ownClick(() => act(call('wikiRedoChange', { id: change.id })))}>
                {L('ui.wiki.regenerateChange')}
              </button>
            </>
          )}
          {change.state === 'pending' && (
            <button className="btn btn--primary btn--sm" onClick={ownClick(() => act(call('wikiApplyChange', { id: change.id })))}>
              <Icon name="check" size={13} /> {L('ui.wiki.approve')}
            </button>
          )}
          <button className="btn btn--ghost btn--sm" onClick={ownClick(() => act(call('wikiRefuseChange', { id: change.id })))}>
            {L('ui.wiki.reject')}
          </button>
        </div>
      )}
      {change.state === 'applied' && !compact && (
        <div className="wiki-change__actions">
          <button className="btn btn--ghost btn--sm" onClick={() => act(call('wikiUndoChange', { id: change.id }))}>
            {L('ui.wiki.undo')}
          </button>
        </div>
      )}
    </section>
  )
}

function PaneHead({ icon, title, lede, children }: { icon: IconName; title: string; lede: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <header className="wk-pane-head">
      <span className="wk-pane-head__icon">
        <Icon name={icon} size={18} />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{lede}</p>
      </div>
      {children && <div className="wk-pane-head__actions">{children}</div>}
    </header>
  )
}

function WikiPending(): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const { value: list, ...reading } = useRead(async () => (await Promise.all([call('wikiChanges', { state: 'pending' }), call('wikiChanges', { state: 'conflict' })])).flat().filter((c) => c.by !== 'review'), rev)
  const [recent, setRecent] = useState<WikiChange[]>([])
  const [showRecent, setShowRecent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => void call('wikiChanges', {}).then((all) => setRecent(all.filter((c) => c.state !== 'pending' && c.state !== 'conflict' && c.by !== 'review').slice(0, 12)), () => {}), [rev])
  if (!list) return <NotRead {...reading} />
  return (
    <div className="wk-pane">
      <PaneHead icon="hand" title={L('ui.wiki.waitingForYou')} lede={L('ui.wiki.reviewProposedEditsToExisting')}>
        {list.length > 1 && (
          <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => (setBusy(true), setError(''), void call('wikiApplyWaiting').then((r) => r.left && setError(L('ui.wiki.leftCouldntBeApprovedOnTheir', { left: r.left })), (e: Error) => setError(e.message)).finally(() => setBusy(false)))}>
            <Icon name="check" size={13} /> {L('ui.wiki.approveAllListcount', { listCount: list.length })}
          </button>
        )}
      </PaneHead>
      <NotRead {...reading} />
      {error && <p className="field__error">{error}</p>}
      {list.length === 0 ? (
        <div className="wk-calm">
          <Icon name="check" size={18} />
          <span>{L('ui.wiki.nothingWaitingForYou')}</span>
        </div>
      ) : (
        list.map((c) => <ChangeCard key={c.id} change={c} />)
      )}
      {recent.length > 0 && (
        <>
          <button className="text-btn wk-more" onClick={() => setShowRecent(!showRecent)}>
            {L('ui.wiki.recentlyDecided')} ({recent.length}) {showRecent ? '▾' : '▸'}
          </button>
          {showRecent && recent.map((c) => <ChangeCard key={c.id} change={c} />)}
        </>
      )}
    </div>
  )
}

// ---------- looking after the wiki ----------

const FINDING_LABEL: Record<WikiFinding['kind'], () => string> = {
  contradiction: () => L('ui.wiki.conflictingFacts'),
  stale: () => L('ui.wiki.outOfDate'),
  duplicate: () => L('ui.wiki.duplicate'),
  link: () => L('ui.wiki.missingLink'),
  broken: () => L('ui.wiki.missingPage'),
  missing: () => L('ui.wiki.missingPage2'),
  orphan: () => L('ui.wiki.unlinkedPages'),
  log: () => L('ui.wiki.readsLikeALog'),
  git: () => L('ui.wiki.gitRepository')
}
const FINDING_TONE: Record<WikiFinding['kind'], 'danger' | 'warn' | 'calm'> = { contradiction: 'danger', stale: 'warn', duplicate: 'warn', link: 'calm', broken: 'calm', missing: 'calm', orphan: 'calm', log: 'warn', git: 'warn' }
const FINDING_ORDER: WikiFinding['kind'][] = ['git', 'contradiction', 'stale', 'duplicate', 'log', 'link', 'broken', 'missing', 'orphan']

function WikiReviewPane(): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const { value: r, set: setR, ...reading } = useRead<WikiReview>(() => call('wikiReview'), rev)
  if (!r) return <NotRead {...reading} />
  const sorted = [...r.findings].sort((a, b) => FINDING_ORDER.indexOf(a.kind) - FINDING_ORDER.indexOf(b.kind))
  const md = (t: string): ReactNode => (
    <Markdown urlTransform={safeUrl} components={{ ...mdLinks(), p: (p) => <span>{p.children}</span> }}>{wikiLinks(t)}</Markdown>
  )
  return (
    <div className="wk-pane">
      <PaneHead
        icon="shield"
        title={L('ui.wiki.care')}
        lede={
          r.running
            ? L('ui.wiki.readingThePagesItTakesAMinute')
            : r.at
              ? L('ui.wiki.reviewedRelTheNextOneReads', { rel: rel(r.at) })
              : L('ui.wiki.readOfTheWholeWikiWhatDisagrees')
        }
      >
        <button className={`btn btn--primary btn--sm ${r.running ? 'is-busy' : ''}`} disabled={r.running} onClick={() => (setR({ ...r, running: true }), void call('wikiRunReview'))}>
          {r.running ? <span className="wk-spin" /> : <Icon name="spark" size={13} />} {r.running ? L('ui.wiki.reviewing') : L('ui.wiki.reviewNow')}
        </button>
      </PaneHead>
      <NotRead {...reading} />
      {r.error && <p className="field__error">{L('ui.wiki.lastReviewCouldntReadThe', { error: r.error })}</p>}
      {!r.at && !r.running && sorted.length === 0 && (
        <div className="wk-checks">
          {(
            [
              ['danger', L('ui.wiki.conflictingFacts'), L('ui.wiki.pagesDisagreeAboutAnAmount')],
              ['warn', L('ui.wiki.outOfDate'), L('ui.wiki.waitingForAnAnswerOnOnePage')],
              ['warn', L('ui.wiki.duplicate'), L('ui.wiki.mergeDuplicatePagesAbout')],
              ['warn', L('ui.wiki.readsLikeALog'), L('ui.wiki.condenseActivityLogsInto')],
              ['calm', L('ui.wiki.unresolvedLinks'), L('ui.wiki.missingPagesUnresolvedNames')]
            ] as const
          ).map(([tone, t, d]) => (
            <div key={t} className="wk-check" style={{ ['--tone' as string]: tone === 'danger' ? 'var(--danger)' : tone === 'warn' ? 'var(--warn)' : 'var(--text-3)' }}>
              <i />
              <span>
                <b>{t}</b>
                <small>{d}</small>
              </span>
            </div>
          ))}
        </div>
      )}
      {r.at && !r.running && sorted.length === 0 && (
        <div className="wk-calm">
          <Icon name="check" size={18} />
          <span>{L('ui.wiki.nothingNeedsAttention')}</span>
        </div>
      )}
      {sorted.map((f) => (
        <section key={f.id} className={`wk-finding wk-finding--${FINDING_TONE[f.kind]}`}>
          <div className="wk-finding__head">
            <span className="wk-finding__kind">{FINDING_LABEL[f.kind]()}</span>
            <div className="wk-finding__text md">{md(f.text)}</div>
          </div>
          {f.change ? (
            <ChangeCard change={f.change} bare />
          ) : (
            <div className="wk-finding__actions">
              {f.name && (f.kind === 'broken' || f.kind === 'missing') && (
                <button className="btn btn--sm" onClick={() => navigate({ kind: 'wiki', title: f.name!, edit: true })}>
                  <Icon name="edit" size={13} /> {L('ui.wiki.writeThePage')}
                </button>
              )}
              <button className="btn btn--ghost btn--sm" onClick={() => void call('wikiDismissFinding', { id: f.id })}>
                {L('ui.wiki.dismiss')}
              </button>
            </div>
          )}
        </section>
      ))}
    </div>
  )
}

// ---------- sources ----------

const ACCEPT = '.pdf,.docx,.xlsx,.csv,.txt,.md,.markdown,.json'

// Files as base64, one after the other; what fails says why.
export async function addWikiFiles(files: File[]): Promise<string[]> {
  const errors: string[] = []
  for (const f of files) {
    try {
      const data = await new Promise<string>((res, rej) => {
        const r = new FileReader()
        r.onload = () => res(String(r.result).split(',')[1] ?? '')
        r.onerror = () => rej(r.error ?? new Error('read'))
        r.readAsDataURL(f)
      })
      await call('wikiAddFile', { name: f.name, data })
    } catch (e) {
      errors.push(`${f.name}: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)}`)
    }
  }
  return errors
}

// What a source is, as a small badge: the file's type, or an icon.
function SourceBadge({ s }: { s: Pick<WikiSource, 'kind' | 'title' | 'origin'> }): ReactNode {
  if (s.kind === 'file') {
    const ext = ((s.origin.original ?? s.title).split('.').pop() ?? '').toLowerCase()
    const [label, color] = ext === 'pdf' ? ['PDF', 'rose'] : ext === 'docx' ? ['DOC', 'indigo'] : ext === 'xlsx' || ext === 'csv' ? ['XLS', 'green'] : ['TXT', 'graphite']
    return (
      <span className="wk-badge-file" style={{ ['--k' as string]: `var(--c-${color})` }}>
        {label}
      </span>
    )
  }
  const icon: IconName = s.kind === 'link' ? 'globe' : s.kind === 'note' ? 'edit' : 'hash'
  return (
    <span className="wk-badge-file wk-badge-file--icon">
      <Icon name={icon} size={14} />
    </span>
  )
}
const KIND_LABEL = (k: WikiSource['kind']): string => ({ conversation: L('ui.wiki.conversation'), message: L('ui.wiki.keptMessage'), note: L('ui.wiki.note2'), file: L('ui.wiki.file'), link: 'link' })[k]

function SourceStatus({ s }: { s: WikiSource }): ReactNode {
  if (s.status === 'reading')
    return (
      <span className="wk-status wk-status--reading">
        <span className="wk-spin" /> {L('ui.wiki.curatorIsReading')}
      </span>
    )
  if (s.status === 'failed')
    return (
      <span className="wk-status wk-status--failed" title={s.error}>
        {L('ui.wiki.couldntReadIt')}
      </span>
    )
  if (s.status === 'done') return <span className="wk-status wk-status--done">{s.changes ? (s.changes === 1 ? L('ui.wiki.became1Change') : L('ui.wiki.becameChangesChanges', { changes: s.changes })) : L('ui.wiki.nothingNew')}</span>
  return null
}

function AddSources({ errors: dropped }: { errors: string[] }): ReactNode {
  const [link, setLink] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [errors, setErrors] = useState<string[]>(dropped)
  useEffect(() => setErrors(dropped), [dropped])
  const files = (list: FileList | null): void => {
    if (!list?.length) return
    setBusy(L('ui.wiki.readingTheFiles'))
    void addWikiFiles([...list]).then((errs) => (setErrors(errs), setBusy('')))
  }
  const addLink = (): void => {
    if (!link.trim()) return
    setBusy(L('ui.wiki.fetchingThePage'))
    void call('wikiAddLink', { url: link }).then(
      () => (setLink(''), setBusy(''), setErrors([])),
      (e: Error) => (setBusy(''), setErrors([e.message]))
    )
  }
  const addNote = (): void => {
    if (!note.trim()) return
    void call('wikiAddNote', { text: note }).then(() => setNote(''))
  }
  return (
    <div className="wk-add">
      <label className="wk-add__tile wk-add__tile--file">
        <span className="wk-add__icons">
          <span className="wk-badge-file" style={{ ['--k' as string]: 'var(--c-rose)' }}>PDF</span>
          <span className="wk-badge-file" style={{ ['--k' as string]: 'var(--c-indigo)' }}>DOC</span>
          <span className="wk-badge-file" style={{ ['--k' as string]: 'var(--c-green)' }}>XLS</span>
        </span>
        <b>{L('ui.wiki.file2')}</b>
        <small>{L('ui.wiki.chooseOneOrDragItAnywhere')}</small>
        <input type="file" multiple accept={ACCEPT} hidden onChange={(e) => (files(e.target.files), (e.target.value = ''))} />
      </label>
      <div className="wk-add__tile">
        <span className="wk-add__icons">
          <span className="wk-badge-file wk-badge-file--icon">
            <Icon name="globe" size={14} />
          </span>
        </span>
        <b>{L('ui.wiki.link2')}</b>
        <div className="wk-add__line">
          <input placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLink()} />
          <button className="btn btn--sm" disabled={!link.trim()} onClick={addLink}>
            {L('ui.wiki.import3')}
          </button>
        </div>
      </div>
      <div className="wk-add__tile">
        <span className="wk-add__icons">
          <span className="wk-badge-file wk-badge-file--icon">
            <Icon name="edit" size={14} />
          </span>
        </span>
        <b>{L('ui.wiki.note3')}</b>
        <div className="wk-add__line">
          <input placeholder={L('ui.wiki.helenPrefersTexting')} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNote()} />
          <button className="btn btn--sm" disabled={!note.trim()} onClick={addNote}>
            {L('ui.wiki.save')}
          </button>
        </div>
      </div>
      {(busy || errors.length > 0) && (
        <div className="wk-add__msg">
          {busy && <small className="muted">{busy}</small>}
          {errors.map((e) => (
            <small key={e} className="field__error">
              {e}
            </small>
          ))}
        </div>
      )}
    </div>
  )
}

function WikiSources({ errors }: { errors: string[] }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const { value: list, ...reading } = useRead(() => call('wikiSources'), rev)
  return (
    <div className="wk-pane">
      <PaneHead icon="book" title={L('ui.wiki.sources')} lede={L('ui.wiki.curatorUsesTheseSourcesTo')} />
      <AddSources errors={errors} />
      <NotRead {...reading} />
      {list && list.length > 0 && (
        <div className="wk-sources">
          {list.map((s) => (
            <button key={s.id} className="wk-source" onClick={() => navigate({ kind: 'wiki', source: s.file })}>
              <SourceBadge s={s} />
              <span className="wk-source__main">
                <b>{s.title}</b>
                <small>
                  {KIND_LABEL(s.kind)} · {rel(s.addedAt)}
                </small>
              </span>
              <SourceStatus s={s} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// On a server the original comes to the browser, as a download.
function download(file: { name: string; data: string } | null): void {
  if (!file) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))]))
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

function WikiSourceView({ id }: { id: string }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const { value: src, ...reading } = useRead<(WikiSource & { text: string }) | null>(() => call('wikiSource', { id }), rev)
  // Admins of a team may delete a source for good (the pages made from it stay); one person alone sees it as always.
  const canRemove = useStore((s) => amAdmin(s) && s.people.length > 1)
  const [removing, setRemoving] = useState(false)
  if (src === undefined) return <NotRead {...reading} />
  if (!src)
    return (
      <div className="wk-read">
        <NotRead {...reading} />
        <p className="muted">{L('ui.wiki.thisSourceNoLongerExists')}</p>
      </div>
    )
  return (
    <div className="wk-read">
      <NotRead {...reading} />
      <button className="text-btn wk-back" onClick={() => navigate({ kind: 'wiki', tab: 'sources' })}>
        ← {L('ui.wiki.sources')}
      </button>
      <div className="wk-read__kicker">
        <SourceBadge s={src} />
        <span>
          {KIND_LABEL(src.kind)} · {when(src.addedAt)}
        </span>
        <SourceStatus s={src} />
      </div>
      <h1 className="wk-read__title">{src.title}</h1>
      {src.private && <p className="muted">{L('ui.wiki.privateToItsAuthorDeleting')}</p>}
      <div className="wk-row">
        {src.origin.conversationId && (
          <button className="btn btn--sm" onClick={() => navigate({ kind: 'conversation', id: src.origin.conversationId! })}>
            {L('ui.wiki.openTheConversation')}
          </button>
        )}
        {src.origin.original && (
          <button className="btn btn--sm" onClick={() => void call('wikiOpenOriginal', { id: src.id }).then(download)}>
            {L('ui.wiki.openTheOriginalFile')}
          </button>
        )}
        {src.origin.url && (
          <button className="btn btn--sm" onClick={() => void call('openExternal', { url: src.origin.url! })}>
            {L('ui.wiki.openTheLink')}
          </button>
        )}
        {src.status === 'failed' && (
          <button className="btn btn--sm" onClick={() => void call('wikiIngestAgain', { id: src.id })}>
            {L('ui.wiki.tryAgain')}
          </button>
        )}
        {canRemove &&
          (removing ? (
            <button className="btn btn--sm btn--danger" onClick={ownClick(() => void call('wikiRemoveSource', { id: src.id }).then(() => navigate({ kind: 'wiki', tab: 'sources' })))}>
              {L('ui.wiki.deletePermanentlyKeepPages')}
            </button>
          ) : (
            <button className="btn btn--sm" onClick={() => setRemoving(true)}>
              {L('ui.wiki.deleteTheSource')}
            </button>
          ))}
      </div>
      {src.error && <p className="field__error">{src.error}</p>}
      {!src.private && (
        <article className="wk-doc md wk-doc--source">
          <Markdown urlTransform={safeUrl} remarkPlugins={[remarkGfm]}>{src.text.trimStart().replace(/^# .*\n+/, '')}</Markdown>
        </article>
      )}
    </div>
  )
}

// ---------- in the conversation ----------

// Under a reply: what the curator kept from this exchange, with Undo (or Approve, if it waits).
export function WikiChip({ id }: { id: string }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const [c, setC] = useState<WikiChange | null>(null)
  useEffect(() => void call('wikiChange', { id }).then(setC), [id, rev])
  if (!c || c.state === 'refused') return null
  const pages = [...new Set(c.ops.map((o) => o.page))]
  const label = c.state === 'applied' ? L('ui.wiki.savedToWiki') : c.state === 'undone' ? L('ui.wiki.undoneInTheWiki') : c.state === 'conflict' ? L('ui.wiki.wikiChangeWithAConflict') : L('ui.wiki.proposedWikiChange')
  return (
    <div className={`memory-chip wiki-chip wiki-chip--${c.state}`}>
      <Icon name="layers" size={13} />
      <span className="memory-chip__label">{label}:</span>
      <span className="memory-chip__text">
        {pages.map((t) => (
          <button key={t} className="wiki-link" onClick={() => navigate({ kind: 'wiki', title: t })}>
            {t}
          </button>
        ))}
      </span>
      {c.state === 'applied' && (
        <button className="link" onClick={() => void call('wikiUndoChange', { id })}>
          {L('ui.wiki.undo')}
        </button>
      )}
      {c.state === 'pending' && (
        <>
          <button className="btn btn--xs btn--primary" onClick={() => void call('wikiApplyChange', { id })}>
            {L('ui.wiki.save')}
          </button>
          <button className="btn btn--xs btn--ghost" onClick={() => navigate({ kind: 'wiki', tab: 'pending' })}>
            {L('ui.wiki.view')}
          </button>
        </>
      )}
    </div>
  )
}

// "Keep in the wiki", on a message: the curator reads it now and keeps it.
// `icon`: under a reply, among its tools, a glyph with the words in its tooltip.
export function KeepInWiki({ messageId, icon = false }: { messageId: string; icon?: boolean }): ReactNode {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'none'>('idle')
  const [error, setError] = useState('')
  if (state === 'done') return null // the chip above says what was kept
  const words = state === 'busy' ? L('ui.wiki.saving') : state === 'none' ? L('ui.wiki.nothingToSave') : L('ui.wiki.saveToWiki')
  return (
    <span className="wiki-keep">
      <button
        className={icon ? 'msg__copy wiki-keep__icon' : 'link'}
        title={icon ? words : undefined}
        aria-label={icon ? words : undefined}
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy')
          void call('wikiKeepMessage', { messageId }).then(
            (n) => setState(n ? 'done' : 'none'),
            (e: Error) => (setState('idle'), setError(e.message))
          )
        }}
      >
        {icon ? <Icon name="book" size={16} /> : words}
      </button>
      {error && <small className="field__error"> {error}</small>}
    </span>
  )
}

// ---------- a page ----------

// The sources a page cites, once each, in the order they appear.
function sourcesIn(body: string): { file: string; label: string }[] {
  const out = new Map<string, string>()
  for (const m of body.matchAll(/\[\[(fontes\/[^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g)) {
    const file = m[1]!.trim()
    const name = file.replace(/^fontes\/\d{4}-\d\d-\d\d \d{4} /, '')
    if (!out.has(file)) out.set(file, m[2] && !/^(fonte|source)$/i.test(m[2].trim()) ? m[2].trim() : name)
  }
  return [...out].map(([file, label]) => ({ file, label }))
}

// Hidden, it leaves the page with what it asked: an answer on its way doesn't open it again.
function WikiHistory({ page }: { page: WikiPage }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const who = useWho()
  const { value: history = [], ...reading } = useRead(() => call('wikiHistory', { title: page.title }), rev)
  const [error, setError] = useState('')
  return (
    <section className="wk-page__more">
      <h5>{L('ui.wiki.history')}</h5>
      <NotRead {...reading} />
      {error && <p className="field__error">{error}</p>}
      <ol className="wk-history">
        {history.map((v) => (
          <li key={v.id}>
            <Who by={v.by} size={18} />
            <span>
              <b>{who(v.by)}</b> {v.action === 'create' ? L('ui.wiki.wrote') : v.action === 'delete' ? L('ui.wiki.deleted') : L('ui.wiki.changed')}
              <small>
                {when(v.at)}
                {v.reason ? ` · ${v.reason}` : ''}
              </small>
            </span>
            {v.after !== null && v.after !== page.body && (
              <button className="text-btn" onClick={() => void call('wikiRestore', { id: v.id }).then(() => setError(''), (e: Error) => setError(e.message))}>
                {L('ui.wiki.restore')}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

function WikiPageView({ title, data }: { title: string; data: WikiData | null }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const who = useWho()
  const { value: page, ...reading } = useRead(() => call('wikiPage', { title }), rev)
  const [history, setHistory] = useState(false)
  const [sources, setSources] = useState<WikiSource[]>([])
  useEffect(() => void call('wikiSources').then(setSources, () => {}), [rev])
  if (page === undefined) return <NotRead {...reading} />
  if (page === null)
    return (
      <div className="wk-read">
        <NotRead {...reading} />
        <h1 className="wk-read__title">{title}</h1>
        <p className="muted">{L('ui.wiki.thisPageDoesntExistYet')}</p>
        <button className="btn btn--primary" onClick={() => navigate({ kind: 'wiki', title, edit: true })}>
          {L('ui.wiki.writeThisPage')}
        </button>
      </div>
    )
  const missing = new Set(page.missing.map((t) => t.toLowerCase()))
  const cited = sourcesIn(page.body)
  const remove = (): void =>
    void confirmDialog({
      title: L('ui.wiki.deleteTitle', { title: page.title }),
      body: L('ui.wiki.itCanBeRestoredFromTheHistory'),
      confirm: L('ui.wiki.deleteTitle2', { title: page.title })
    }).then((ok) => {
      if (ok) void call('wikiRemove', { title: page.title }).then(() => navigate({ kind: 'wiki' }))
    })
  const kindOf = (t: string): string => data?.pages.find((p) => p.title === t)?.kind ?? ''
  return (
    <article className="wk-page" style={{ ['--k' as string]: kindColor(page.kind) }}>
      <NotRead {...reading} />
      <div className="wk-page__kicker">
        <KindPill kind={page.kind} />
        <span className="wk-page__meta">
          <Who by={page.updatedBy} size={18} />
          {L('ui.wiki.whoRel', { who: who(page.updatedBy), rel: rel(page.updatedAt) })}
        </span>
      </div>
      <h1 className="wk-page__title">{page.title}</h1>
      <div className="wk-doc md">
        <Markdown urlTransform={safeUrl} remarkPlugins={[remarkGfm]} components={mdLinks(missing)}>
          {wikiLinks(page.body)}
        </Markdown>
      </div>

      {page.backlinks.length > 0 && (
        <section className="wk-page__more">
          <h5>{L('ui.wiki.pagesThatCiteThisOne')}</h5>
          <div className="wk-page__chips">
            {page.backlinks.map((t) => (
              <button key={t} className="wk-pill" style={{ ['--k' as string]: kindColor(kindOf(t)) }} onClick={() => navigate({ kind: 'wiki', title: t })}>
                <i />
                {t}
              </button>
            ))}
          </div>
        </section>
      )}
      {cited.length > 0 && (
        <section className="wk-page__more">
          <h5>{L('ui.wiki.sources2')}</h5>
          {cited.map((c) => {
            const s = sources.find((x) => x.file === c.file)
            return (
              <button key={c.file} className="wk-page__source" onClick={() => navigate({ kind: 'wiki', source: c.file })}>
                {s ? <SourceBadge s={s} /> : <Icon name="book" size={13} />}
                <span>
                  <b>{s?.title ?? c.label}</b>
                  {s && <small>{rel(s.addedAt)}</small>}
                </span>
              </button>
            )
          })}
        </section>
      )}
      {history && <WikiHistory page={page} />}

      <footer className="wk-page__tools">
        <button className="btn btn--primary btn--sm" title={L('ui.wiki.editE')} onClick={() => navigate({ kind: 'wiki', title: page.title, edit: true })}>
          <Icon name="edit" size={13} /> {L('ui.wiki.edit')}
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => setHistory(!history)}>
          <Icon name="clock" size={13} /> {history ? L('ui.wiki.hideHistory') : L('ui.wiki.history')}
        </button>
        <span className="grow" />
        <button className="btn btn--ghost btn--sm wk-icon-btn" title={L('ui.wiki.delete')} onClick={remove}>
          <Icon name="trash" size={14} />
        </button>
      </footer>
    </article>
  )
}

// ---------- the editor (a page, or the schema when there's no title at all) ----------

function WikiEditor({ title }: { title?: string }): ReactNode {
  const schemaMode = title === undefined
  const [page, setPage] = useState<WikiPage | null>(null)
  const [loaded, setLoaded] = useState(title === '')
  const [name, setName] = useState(title ?? '')
  const [kind, setKind] = useState('')
  const [body, setBody] = useState('')
  const [kinds, setKinds] = useState<string[]>(DEFAULT_KINDS())
  const [error, setError] = useState('')
  const { value: there, ...reading } = useRead(async () => (schemaMode ? { schema: await call('wikiSchema') } : { page: title ? await call('wikiPage', { title }) : null }), 0)
  // Once: whatever comes later doesn't go over what the person is writing.
  useEffect(() => {
    if (!there || loaded) return
    const p = there.page
    if (p) (setPage(p), setName(p.title), setKind(p.kind), setBody(p.body.replace(/^\s*\n/, '')))
    else setBody(there.schema ?? '')
    setLoaded(true)
  }, [there])
  // Only offered: without the wiki's own kinds, the usual ones are here.
  const askKinds = (): void => void (!schemaMode && call('wiki').then((w) => setKinds([...new Set([...DEFAULT_KINDS(), ...w.kinds])]), () => {}))
  useEffect(askKinds, [])
  // Nothing to write on, and no "Save": what is there now wasn't read, and would be written over.
  if (!loaded)
    return reading.failed ? (
      <Sheet
        fill
        title={title ?? L('ui.wiki.wikiSchema')}
        back={{ label: L('ui.wiki.back'), onClick: () => navigate(title ? { kind: 'wiki', title } : { kind: 'wiki' }) }}
      >
        <NotRead {...reading} again={() => (reading.again(), askKinds())} />
      </Sheet>
    ) : null
  const save = (): void => {
    setError('')
    if (schemaMode) return void call('wikiSaveSchema', { text: body }).then(() => navigate({ kind: 'wiki' }))
    void call('wikiSave', { title: name, body, kind: kind || DEFAULT_KINDS()[2]!, ...(page ? { expectedHash: page.hash, rename: page.title } : {}) }).then(
      (p) => navigate({ kind: 'wiki', title: p.title }),
      (e: Error) => setError(e.message)
    )
  }
  const back = (): void => navigate(schemaMode || !page ? { kind: 'wiki' } : { kind: 'wiki', title: page.title })
  return (
    <Sheet
      fill
      title={schemaMode ? L('ui.wiki.wikiSchema') : page ? L('ui.wiki.editing') : L('ui.wiki.newPage')}
      lede={schemaMode ? L('ui.wiki.pageTypesAndWritingRules2') : L('ui.wiki.useMarkdownAndPageTitleLinks')}
      back={{ label: L('ui.wiki.back'), onClick: back }}
      actions={
        <>
          <button className="btn btn--ghost btn--sm" onClick={back}>
            {L('ui.wiki.cancel')}
          </button>
          <button className="btn btn--primary btn--sm" disabled={!schemaMode && !name.trim()} onClick={save}>
            {L('ui.wiki.save2')}
          </button>
        </>
      }
    >
      <div className="wiki-editor">
        {!schemaMode && (
          <div className="wiki-editor__head" style={{ ['--k' as string]: kindColor(kind) }}>
            <input className="wiki-editor__title" placeholder={L('ui.wiki.titleEGMarkLee')} value={name} onChange={(e) => setName(e.target.value)} autoFocus={!title} />
            <div className="wiki-editor__kinds">
              {kinds.map((k) => (
                <button key={k} type="button" className={`wk-pill ${fold(k) === fold(kind) ? 'is-on' : ''}`} style={{ ['--k' as string]: kindColor(k) }} onClick={() => setKind(k)}>
                  <i />
                  {k}
                </button>
              ))}
              <input className="wiki-editor__kind" placeholder={L('ui.wiki.otherType')} value={kinds.some((k) => fold(k) === fold(kind)) ? '' : kind} onChange={(e) => setKind(e.target.value)} />
            </div>
          </div>
        )}
        {error && <p className="field__error">{error}</p>}
        <div className="wiki-editor__panes">
          <textarea className="wiki-editor__text" value={body} onChange={(e) => setBody(e.target.value)} spellCheck placeholder={L('ui.wiki.startWithAOneSentenceSummary')} />
          <div className="wiki-editor__preview wk-doc md">
            {body.trim() ? (
              <Markdown urlTransform={safeUrl} remarkPlugins={[remarkGfm]} components={mdLinks()}>
                {wikiLinks(body)}
              </Markdown>
            ) : (
              <p className="muted">{L('ui.wiki.previewAppearsHere')}</p>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  )
}
