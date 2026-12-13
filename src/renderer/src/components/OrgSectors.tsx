// Sectors on the board (src/shared/org.ts): each tree is a sector, tinted behind its cards with the
// head's color and name; heads ask other heads, drawn as a dashed line between them. The panel at the
// side says what a sector solves, so the other heads know when to send something its way.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { askKind, channelsOf, entriesOf, headsOf, reportsOf, sectorName, type AskKind } from '../../../shared/org'
import { BOARD, boundsOf, ZONE_BOTTOM, ZONE_PAD, ZONE_TOP, type Point } from '../../../shared/org-layout'
import { navigate, openDm, openThread, saveAgent, useStore, type Agent, type Delegation } from '../store'
import { ago, AgentAvatar, Icon, ownColor } from './ui'

const PAD_SIDE = ZONE_PAD // what a zone keeps around its cards; the board leaves room for two of them between sectors
const PAD_TOP = ZONE_TOP // above the head card: the chip fits there
const PAD_BOTTOM = ZONE_BOTTOM
const DOES_ROOM = 520 // a zone this wide has room for what it solves, beside the chip

const tint = (a: Agent): CSSProperties => ownColor(a)

// How a request goes, as people are told. "sector": to a sector's head, from another head or from an
// entry point (which hands it down its own line, and it still is a request to that sector). Anything
// else unrelated is told as between colleagues: 'sector' to a non-head only happens after the tree changed.
export function askWay(agents: Agent[], d: Pick<Delegation, 'from' | 'to'>): AskKind {
  const kind = askKind(agents, d.from, d.to)
  const toHead = headsOf(agents).some((h) => h.id === d.to)
  if (kind === 'down' && toHead && entriesOf(agents).some((e) => e.id === d.from)) return 'sector'
  return kind === 'sector' && !toHead ? 'peer' : kind
}

// The line of a request between two heads: out of the asker's side facing the other, into the other's side,
// and the middle, where its label sits.
export function sectorLink(from: Point, to: Point): { d: string; mid: Point; end: Point } {
  const right = to.x >= from.x
  const a = { x: from.x + (right ? BOARD.w : 0), y: from.y + BOARD.h / 2 }
  const b = { x: to.x + (right ? 0 : BOARD.w), y: to.y + BOARD.h / 2 }
  const bend = Math.max(48, Math.abs(b.x - a.x) / 2)
  const dir = right ? 1 : -1
  return { d: `M${a.x} ${a.y}C${a.x + dir * bend} ${a.y} ${b.x - dir * bend} ${b.y} ${b.x} ${b.y}`, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, end: b }
}

// A tinted box behind each head's whole branch. Only the chip takes the pointer, so cards and board keep theirs.
export function SectorZones({ agents, spot, admin, picked, onPick }: { agents: Agent[]; spot: (id: string) => Point; admin: boolean; picked: string | null; onPick: (head: string) => void }): ReactNode {
  return (
    <>
      {headsOf(agents).map((head) => {
        const b = boundsOf([head, ...reportsOf(agents, head.id)].map((a) => spot(a.id)))
        const name = sectorName(head, L('ui.orgSectors.sectorOf'))
        const does = head.sectorDoes?.trim()
        const wide = b.w + PAD_SIDE * 2 > DOES_ROOM
        return (
          <div
            key={head.id}
            className={`org-zone c-${head.color} ${picked === head.id ? 'is-picked' : ''}`}
            style={{ ...tint(head), left: b.x - PAD_SIDE, top: b.y - PAD_TOP, width: b.w + PAD_SIDE * 2, height: b.h + PAD_TOP + PAD_BOTTOM }}
          >
            <div className="org-zone__tag">
              <button className="org-zone__name" title={L('ui.orgSectors.seeTheSector')} onClick={() => onPick(head.id)}>
                <Icon name="users" size={14} />
                {name}
              </button>
              {wide && does && (
                <span className="org-zone__does" title={does}>
                  <b>{L('ui.orgSectors.solves')}</b> {does}
                </span>
              )}
              {wide && !does && admin && (
                <button className="org-zone__does is-empty" onClick={() => onPick(head.id)}>
                  {L('ui.orgSectors.sayWhatThisSectorSolves')}
                </button>
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}

// The side panel of one sector: its name, what it solves, who takes requests from outside, and those waiting.
export function SectorPanel({ head, agents, admin, asks, onClose }: { head: Agent; agents: Agent[]; admin: boolean; asks: Delegation[]; onClose: () => void }): ReactNode {
  const conversations = useStore((s) => s.conversations)
  const [name, setName] = useState(head.sectorName ?? '')
  const [does, setDoes] = useState(head.sectorDoes ?? '')
  const [saved, setSaved] = useState(false)
  // Latest draft and props, read by the save: Esc or a board click unmounts the panel, maybe before any blur.
  const draft = useRef({ name, does })
  const latest = useRef({ head, admin, conversations })
  latest.current = { head, admin, conversations }
  // Last values written or loaded. Blur and unmount both call save, so only a real change goes out once.
  const lastSaved = useRef({ name: name.trim(), does: does.trim() })
  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(false), 1800)
    return () => clearTimeout(t)
  }, [saved])
  const members = reportsOf(agents, head.id).length + 1
  const shown = sectorName({ ...head, sectorName: name }, L('ui.orgSectors.sectorOf'))
  const save = (): void => {
    const { head: h, admin: canSave, conversations: convs } = latest.current
    const next = { name: draft.current.name.trim(), does: draft.current.does.trim() }
    const prev = lastSaved.current
    if (!canSave || (next.name === prev.name && next.does === prev.does)) return
    lastSaved.current = next
    const run = async (): Promise<void> => {
      try {
        await saveAgent({ ...h, sectorName: next.name, sectorDoes: next.does }, channelsOf(convs, h.id).map((c) => c.id))
        setSaved(true)
      } catch {
        lastSaved.current = prev
        setSaved(false)
      }
    }
    void run()
  }
  // Unmount saves whatever is still unsaved; a blur before it already saved the rest.
  useEffect(() => () => save(), [])
  const nameOf = (id: string): string => agents.find((a) => a.id === id)?.name ?? L('ui.orgSectors.agent')
  return (
    <aside className="org-side" aria-label={shown}>
      <div className="org-side__top">
        <span className={`org-sector__mark c-${head.color}`} style={tint(head)}>
          <Icon name="users" size={20} />
        </span>
        <span className="org-side__who">
          <h3 className="truncate">{shown}</h3>
          <span className="truncate">{L('ui.orgSectors.membersAgentsHeadName', { members, name: head.name })}</span>
        </span>
        <button className="icon-btn" title={L('ui.orgSectors.closeEsc')} onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {admin ? (
        <>
          <label className="field">
            <span className="field__label">{L('ui.orgSectors.sectorName')}</span>
            <input
              type="text"
              value={name}
              maxLength={40}
              placeholder={sectorName(head, L('ui.orgSectors.sectorOf'))}
              onChange={(e) => ((draft.current.name = e.target.value), setName(e.target.value))}
              onBlur={save}
            />
          </label>
          <label className="field">
            <span className="field__label">{L('ui.orgSectors.whatThisSectorSolves')}</span>
            <textarea rows={3} value={does} maxLength={200} onChange={(e) => ((draft.current.does = e.target.value), setDoes(e.target.value))} onBlur={save} />
            <span className="hint">{L('ui.orgSectors.otherSectorHeadsUseThisTo')}</span>
          </label>
          <span className={`org-sector__saved ${saved ? 'is-on' : ''}`} role="status">
            {saved && (
              <>
                <Icon name="check" size={12} /> {L('ui.orgSectors.saved')}
              </>
            )}
          </span>
        </>
      ) : (
        <>
          <div className="field">
            <span className="field__label">{L('ui.orgSectors.whatThisSectorSolves')}</span>
            <p className="org-sector__text">{head.sectorDoes?.trim() || L('ui.orgSectors.notWrittenYet')}</p>
          </div>
        </>
      )}
      <div className="field">
        <span className="field__label">{L('ui.orgSectors.whoTakesRequestsFromOutside')}</span>
        <span className="org-sector__head">
          <AgentAvatar agent={head} size={28} />
          <span className="truncate">
            <strong>{head.name}</strong>
            {head.role && ` · ${head.role}`}
          </span>
        </span>
        <span className="hint">{L('ui.orgSectors.sectorHeadLeadsTheBranch')}</span>
      </div>
      <div className="field">
        <span className="field__label">{L('ui.orgSectors.requestsFromOtherSectors')}</span>
        {asks.length ? (
          <div className="org-pop__asks">
            {asks.map((d) => (
              <button key={d.id} className="org-pop__ask" title={d.text} onClick={() => (navigate({ kind: 'conversation', id: d.conversationId, message: d.rootId }), openThread(d.rootId))}>
                <span className="org-pop__ask-top">
                  <i className={d.asking ? 'is-asking' : ''} />
                  {L('ui.orgSectors.askedByNameof', { nameOf: nameOf(d.from) })} · {d.asking ? L('ui.orgSectors.questionWaits') : ago(d.createdAt)}
                </span>
                <span className="org-pop__ask-text">{d.text.replace(/\s+/g, ' ').trim().slice(0, 96)}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="org-sector__text is-calm">{L('ui.orgSectors.noRequestFromAnotherSector')}</p>
        )}
      </div>
      <div className="org-side__acts">
        <button className="btn btn--sm" onClick={() => void openDm(head.id)}>
          {L('ui.orgSectors.openNameSDm', { name: head.name })}
        </button>
      </div>
    </aside>
  )
}
