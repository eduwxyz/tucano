// All of a piece of work, beside the conversation: each agent's time, the stages with what came of each (the files it
// changed, the pictures, the commands it ran), what waits on the person and what is still to come. What is inside a stage
// opens in place of the list, with a way back.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { mostFirst, parsePatch, totals, type ChangeSet, type FileChange, type FilePatch } from '../../../shared/patch'
import { stepsSummary } from '../../../shared/step-view'
import { lanes, sideBySide, spentOn, timeOf, widths, type WorkStage, type WorkView } from '../../../shared/work-view'
import { agentById, artifactUrl, closePanel, getState, messageById, navigate, openThread, sendMessage, stepOutput, stopBackground, useStore, useWholeSteps, type WorkPlace } from '../store'
import { closeBeside } from '../keep-keyboard'
import { askedForChange } from '../usage'
import { useVisibleClock } from '../visible-clock'
import type { WorkSubject } from '../../../shared/work-subjects'
import { isLive, useSubjects, useWork, workPlace, workTitle } from '../work'
import { MessageRow } from './Conversation'
import { DelegationActions } from './DelegationActions'
import { Diff, lineKey } from './Diff'
import { NoteBox, sendLabel, useNotesLeft } from './NoteBox'
import { PictureView } from './PictureView'
import { StepOutput } from './ResultCard'
import { PanelResize } from './SidebarResize'
import { pieceSays, Subjects, subjectsCount, usePieceName } from './Subjects'
import { AgentAvatar, agentHex, duration, Icon, roughly, time } from './ui'
import { Count, workingNow } from './WorkCard'

// The panel's own frame: a title, a way back when something inside is open, and out.
export function PanelFrame({ title, onBack, children, kind }: { title: string; onBack?: () => void; children: ReactNode; kind: string }): ReactNode {
  const wide = useStore((s) => s.panelWide)
  const under = useStore((s) => !!s.panelUnder)
  return (
    <aside className={`side-panel side-panel--work ${wide ? 'is-wide' : ''}`} aria-label={title} data-view={kind}>
      {!wide && <PanelResize />}
      <header className="work-panel__head">
        {onBack && (
          <button type="button" className="btn btn--ghost btn--sm work-panel__back" data-use="work_back" onClick={onBack}>
            <Icon name="back" size={14} /> {L('ui.work.back')}
          </button>
        )}
        <h2>{title}</h2>
        <button type="button" className="icon-btn" title={under ? L('ui.panel.backToTheThread') : L('ui.panel.close')} aria-label={under ? L('ui.panel.backToTheThread') : L('ui.panel.close')} onClick={(e) => closeBeside(closePanel, e)}>
          <Icon name="x" size={15} />
        </button>
      </header>
      {children}
    </aside>
  )
}

export function PicturePanel({ id }: { id: string }): ReactNode {
  const [at, setAt] = useState(id)
  useEffect(() => setAt(id), [id])
  const { title, others } = useStore((s) => {
    const a = s.artifacts.find((x) => x.id === at)
    return { title: a?.title ?? '', others: a ? s.artifacts.filter((x) => x.messageId === a.messageId && x.kind === 'image').map((x) => x.id).join(',') : '' }
  })
  return (
    <PanelFrame title={title} kind="picture">
      <div className="work-panel__body">
        <PictureView key={at} id={at} others={others ? others.split(',') : []} onPick={setAt} />
      </div>
    </PanelFrame>
  )
}

export function WorkPanel({ job, at }: { job: string; at?: WorkPlace }): ReactNode {
  const work = useWork(job)
  const now = useVisibleClock(!!work && isLive(work))
  const [place, setPlace] = useState<WorkPlace | undefined>(at)
  const title = useStore((s) => (work ? workTitle(s, work) : ''))
  const subjects = useSubjects(work)
  const replies = useMemo(() => [...new Set((work?.stages ?? []).flatMap((s) => s.rows.map((r) => r.messageId)))], [work])
  useWholeSteps(replies, true) // what was said on the way, and what each step brought back, stay behind until someone looks
  // Which stage is open: the one picked, or the one that says most about where the work is.
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  if (!work)
    return (
      <PanelFrame title={L('ui.work.work')} kind="gone">
        <p className="empty">{L('ui.work.thisWorkIsNotHere')}</p>
      </PanelFrame>
    )
  // Of several things asked at once, what was made is in each of them: a stage shows only when its time is pressed.
  const several = subjects.length > 1
  const open = picked === undefined ? (several ? undefined : telling(work)?.id) : picked
  const back = (): void => setPlace(undefined)

  const subject = place?.view === 'subject' ? subjects.find((s) => s.key === place.key) : undefined
  if (subject) return <SubjectView key={subject.key} title={subject.name || title} subject={subject} all={subjects} onBack={back} onPick={(key) => setPlace({ view: 'subject', key })} />
  if (place?.view === 'files') return <Files work={work} place={place} onBack={back} />
  if (place?.view === 'steps') return <Steps work={work} place={place} onBack={back} />
  if (place?.view === 'picture') {
    const others = work.stages.find((s) => s.images.includes(place.id))?.images ?? []
    return (
      <PictureTitle id={place.id} onBack={back}>
        <PictureView key={place.id} id={place.id} others={others} onPick={(id) => setPlace({ view: 'picture', id })} />
      </PictureTitle>
    )
  }
  const { worked, waited } = timeOf(work, now)
  const took = roughly(Math.max(1000, worked))
  return (
    <PanelFrame title={title} kind="stages">
      <div className="work-panel__body">
        <p className="work-panel__when">{isLive(work) ? L('ui.work.timeSoFar', { time: took }) : work.state === 'done' ? L('ui.work.doneInTime', { time: took }) : L('ui.work.stoppedAfterTime', { time: took })}{waited >= 60_000 && ` · ${L('ui.work.waitedTimeForYou', { time: roughly(waited) })}`}{several && isLive(work) && ` · ${subjectsCount(subjects)}`}</p>
        {subjects.length > 0 && <Subjects job={job} subjects={subjects} title={title} onPick={(key) => setPlace({ view: 'subject', key })} />}
        {subjects.length > 0 && <h3 className="work-panel__sub">{L('ui.work.howItWasDone')}</h3>}
        <Times work={work} now={now} open={open ?? undefined} onPick={(id) => setPicked(id)} />
        <ol className="stages">
          {work.stages.filter((s) => !several || s.id === open).map((s) => (
            <Stage key={s.id} stage={s} work={work} now={now} open={open === s.id} onToggle={() => setPicked(open === s.id ? null : s.id)} onOpen={setPlace} />
          ))}
        </ol>
        {work.waits.map((w) => (
          <div key={w.id} className="work-panel__wait">
            <span className="steps__pulse" />
            <span className="grow">{L('ui.background.waiting', { what: w.what })}</span>
            <button type="button" className="btn btn--xs btn--ghost" title={L('ui.background.stopTitle')} onClick={() => stopBackground(w.messageId, w.id)}>
              <Icon name="stop" size={11} /> {L('ui.background.stop')}
            </button>
          </div>
        ))}
      </div>
    </PanelFrame>
  )
}

// One of several things asked at once, whole: each part of it as it was delivered, one at a time, and the next one beside.
function SubjectView({ title, subject, all, onBack, onPick }: { title: string; subject: WorkSubject; all: readonly WorkSubject[]; onBack: () => void; onPick: (key: string) => void }): ReactNode {
  // The part picked, or the newest one there is something to read of.
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const piece = subject.pieces.find((p) => p.id === picked) ?? subject.pieces.findLast((p) => p.state === 'you') ?? subject.pieces.findLast((p) => p.state === 'done') ?? subject.pieces[0]!
  const answer = useStore((s) => (piece.replyId ? messageById(s, piece.replyId) : undefined))
  const name = usePieceName(piece)
  const at = all.findIndex((s) => s.key === subject.key)
  const go = (by: number): void => onPick(all[(at + by + all.length) % all.length]!.key)
  return (
    <PanelFrame title={title} onBack={onBack} kind="subject">
      <div className="work-panel__body subject-view">
        <div className="subject-view__bar">
          <div className="segmented" role="group" aria-label={title}>
            {subject.pieces.map((p) => (
              <PieceTab key={p.id} name={p.name} agentId={p.agentId} live={p.state === 'now'} on={p.id === piece.id} onPick={() => setPicked(p.id)} />
            ))}
          </div>
          {all.length > 1 && <span className="subject-view__next">
            <button type="button" className="icon-btn" data-use="work_subject_next" title={L('ui.work.previousSubject')} aria-label={L('ui.work.previousSubject')} onClick={() => go(-1)}>
              <Icon name="back" size={14} />
            </button>
            <small>{L('ui.work.subjectOf', { n: at + 1, all: all.length })}</small>
            <button type="button" className="icon-btn" data-use="work_subject_next" title={L('ui.work.nextSubject')} aria-label={L('ui.work.nextSubject')} onClick={() => go(1)}>
              <Icon name="chevron" size={14} />
            </button>
          </span>}
        </div>
        {answer && piece.state !== 'queued' ? <MessageRow key={answer.id} message={answer} grouped={false} plain /> : <p className="empty">{piece.state === 'queued' ? L('ui.work.pieceWaits', { name }) : pieceSays(piece) || L('ui.work.pieceNotYet', { name })}</p>}
      </div>
    </PanelFrame>
  )
}
function PieceTab({ name, agentId, live, on, onPick }: { name: string; agentId: string; live: boolean; on: boolean; onPick: () => void }): ReactNode {
  const by = useStore((s) => agentById(s, agentId)?.name ?? L('ui.conversation.agent'))
  return (
    <button type="button" data-use="work_piece" className={on ? 'is-active' : ''} aria-pressed={on} onClick={onPick}>
      <span className={live ? 'shimmer' : ''}>{name || by}</span>
    </button>
  )
}

// What the panel opens on: what waits on the person; else the newest stage with something made in it; else what is on now.
const telling = (work: WorkView): WorkStage | undefined => {
  const made = (s: WorkStage): boolean => s.images.length > 0 || s.changes.length > 0
  return work.stages.findLast((s) => s.state === 'you') ?? work.stages.findLast(made) ?? work.stages.findLast((s) => s.state === 'now') ?? work.stages.findLast((s) => s.rows.length > 0)
}

const PictureTitle = ({ id, onBack, children }: { id: string; onBack: () => void; children: ReactNode }): ReactNode => {
  const title = useStore((s) => s.artifacts.find((a) => a.id === id)?.title ?? '')
  return (
    <PanelFrame title={title} onBack={onBack} kind="picture">
      <div className="work-panel__body">{children}</div>
    </PanelFrame>
  )
}

const stageTitle = (s: WorkStage): string => {
  if (s.asks !== undefined) return s.state === 'you' ? L('ui.work.waitingForYou') : L('ui.work.waitedForYou')
  if (s.title) return s.title
  const did = stepsSummary(s.rows.map((r) => r.row))
  return did ? did.charAt(0).toLocaleUpperCase() + did.slice(1) : L('ui.work.workingOnIt')
}

// ---------- each agent's time ----------

function Times({ work, now, open, onPick }: { work: WorkView; now: number; open?: string; onPick: (id: string) => void }): ReactNode {
  const agents = useStore((s) => work.crew.map((id) => agentById(s, id)))
  const until = work.endedAt ?? now
  // By the same measure as the card's line: a long wait on the person takes a slice, not the whole of it.
  const sizes = widths(work, now)
  const span = Math.max(1, sizes.reduce((n, w) => n + w.size, 0)) * (isLive(work) ? 1.05 : 1)
  const at = (t: number): number => (sizes.reduce((n, w) => n + (t <= w.from ? 0 : t >= w.to ? w.size : ((t - w.from) / Math.max(1, w.to - w.from)) * w.size), 0) / span) * 100
  // On nothing that took any time there is no line to draw.
  if (lanes(work, now).length === 0) return null
  const busy = workingNow(work)
  const beside = new Map(work.crew.map((id) => [id, sideBySide(work.stages.filter((s) => s.agentId === id).flatMap((s) => s.spans), until)]))
  return (
    <div className="work-times">
      {work.crew.map((id, i) => (
        <div key={id} className="work-times__row" style={{ '--ag': agents[i] ? agentHex(agents[i]!) : 'var(--text-3)' } as CSSProperties}>
          {agents[i] ? <AgentAvatar agent={agents[i]!} size={28} busy={busy.includes(id)} still={!busy.includes(id)} /> : <span />}
          <div style={{ '--rows': beside.get(id)!.rows } as CSSProperties}>
            {work.stages
              .filter((s) => s.agentId === id)
              .flatMap((s) =>
                s.spans.map((x, n) => {
                  const from = at(x.from)
                  const row = beside.get(id)!.at.get(x)!
                  return <button key={`${s.id} ${n}`} type="button" data-use="work_lane" title={stageTitle(s)} aria-label={stageTitle(s)} className={`${s.asks !== undefined ? 'is-you' : x.to === undefined ? 'is-live' : ''} ${open && open !== s.id ? 'is-dim' : ''}`} style={{ '--row': row, left: `${from}%`, width: `max(6px, calc(${at(x.to ?? until) - from}% - 2px))` } as CSSProperties} onClick={() => onPick(s.id)} />
                })
              )}
          </div>
        </div>
      ))}
      <p>
        <span>{time(work.startedAt)}</span>
        <span>{isLive(work) ? L('ui.work.now') : time(until)}</span>
      </p>
    </div>
  )
}

// ---------- one stage ----------

const FILES_SHOWN = 5

// To the question or the approval itself, under the reply that waits on it. Over the whole page, as on a phone, the
// panel is in its way.
const goAnswer = (messageId: string): void => {
  const m = messageById(getState(), messageId)
  if (!m) return
  if ((document.querySelector('.side-panel--work')?.clientWidth ?? 0) > window.innerWidth * 0.7) closePanel()
  navigate({ kind: 'conversation', id: m.conversationId, message: m.id })
  if (m.threadId) openThread(m.threadId, m.id)
}

function Stage({ stage: s, work, now, open, onToggle, onOpen }: { stage: WorkStage; work: WorkView; now: number; open: boolean; onToggle: () => void; onOpen: (at: WorkPlace) => void }): ReactNode {
  const agent = useStore((st) => agentById(st, s.agentId))
  // Its part was asked of it by a colleague: the conversation where they did it, and a way to call it off.
  const handed = useStore((st) => st.delegations.find((d) => d.to === s.agentId && (d.id === s.id || s.rows.some((r) => st.messages[d.conversationId]?.some((m) => m.id === r.messageId && m.run?.handed === d.id)))))
  const pictures = useStore((st) => s.images.flatMap((id) => st.artifacts.find((a) => a.id === id) ?? []))
  const live = s.endedAt === undefined
  const failed = s.rows.filter((r) => r.row.status === 'error').length
  const files = s.changes.flatMap((c) => mostFirst(c.set.files.filter((f) => !c.set.mine || c.set.mine.includes(f.path))).map((f) => ({ ...c, file: f })))
  return (
    <li className={`stage is-${s.state} ${open ? 'is-open' : ''}`} style={{ '--ag': agent ? agentHex(agent) : 'var(--text-3)' } as CSSProperties}>
      <button type="button" className="stage__head" data-use={open ? undefined : 'work_stage'} aria-expanded={open} onClick={onToggle}>
        {agent ? <AgentAvatar agent={agent} size={32} busy={live && s.state === 'now' && !s.running} still={!live || s.state !== 'now' || !!s.running} /> : <span />}
        <span className="stage__title">
          <strong>{stageTitle(s)}</strong>
          {live && <small>{s.state === 'you' ? s.asks : [agent?.name, s.doing && s.doing !== s.title ? s.doing : L('ui.work.now')].filter(Boolean).join(' · ')}</small>}
          {s.state === 'failed' && <small className="is-bad">{L('ui.work.didNotFinish')}</small>}
          {s.state === 'stopped' && <small>{L('ui.work.stopped')}</small>}
        </span>
        <span className="stage__time">{roughly(Math.max(1000, spentOn(s, now)))}</span>
      </button>
      <div className="stage__fold">
        <div>
          {open && (
            <div className="stage__body">
              {s.asks && s.state !== 'you' && <p>{s.asks}</p>}
              {s.said.slice(-3).map((t, i) => (
                <p key={i}>{t}</p>
              ))}
              {pictures.length > 0 && (
                <div className={`stage__pictures is-${Math.min(3, pictures.length)}`}>
                  {pictures.map((a) => (
                    <button key={a.id} type="button" data-use="work_picture" title={a.title} onClick={() => onOpen({ view: 'picture', id: a.id })}>
                      <img src={artifactUrl(a)} alt={a.title} />
                    </button>
                  ))}
                </div>
              )}
              {(files.length > 0 || s.rows.length > 0) && (
                <div className="stage__made">
                  {files.slice(0, FILES_SHOWN).map(({ messageId, set, file }) => (
                    <button key={`${set.id} ${file.path}`} type="button" data-use="work_file" title={file.path} onClick={() => onOpen({ view: 'files', messageId, set: set.id, path: file.path })}>
                      <Icon name="doc" size={16} />
                      <b>{file.path.split(/[\\/]/).pop()}</b>
                      <Count of={file} />
                    </button>
                  ))}
                  {files.length > FILES_SHOWN && (
                    <button type="button" data-use="work_file" onClick={() => onOpen({ view: 'files', messageId: files[0]!.messageId, set: files[0]!.set.id })}>
                      <Icon name="layers" size={16} />
                      <b>{L('ui.work.nMoreFiles', { n: files.length - FILES_SHOWN })}</b>
                      <Icon name="chevron" size={14} />
                    </button>
                  )}
                  {s.rows.length > 0 && (
                    <button type="button" data-use="work_steps" onClick={() => onOpen({ view: 'steps', stage: s.id })}>
                      <Icon name="terminal" size={16} />
                      <b>{L('ui.work.nSteps', { n: s.rows.length })}</b>
                      {failed > 0 && <em>{L('ui.work.nFailed', { n: failed })}</em>}
                      <Icon name="chevron" size={14} />
                    </button>
                  )}
                </div>
              )}
              {s.state === 'you' && (
                <div className="stage__links">
                  <button type="button" className="btn btn--primary btn--sm" data-use="work_answer" onClick={() => goAnswer(s.id.slice(0, s.id.lastIndexOf(':')))}>
                    {L('ui.work.answer')}
                  </button>
                </div>
              )}
              {live && s.state === 'now' && !s.rows.length && !files.length && !s.said.length && <p>{L('ui.work.itJustStarted')}</p>}
              {handed && !handed.private && (
                <div className="stage__links">
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      navigate({ kind: 'conversation', id: handed.conversationId, message: handed.threadId ?? handed.rootId })
                      openThread(handed.threadId ?? handed.rootId)
                    }}
                  >
                    {live ? L('ui.conversation.followAlong2') : L('ui.conversation.seeTheConversation')}
                  </button>
                  {work.state !== 'done' && <DelegationActions delegation={handed} />}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

// ---------- the files ----------

interface Note {
  key: string
  path: string
  line: number | undefined
  code: string
  text: string
}

function Files({ work, place, onBack }: { work: WorkView; place: Extract<WorkPlace, { view: 'files' }>; onBack: () => void }): ReactNode {
  // The last word on this place, whatever stage it was opened from.
  const all = useMemo(() => work.stages.flatMap((s) => s.changes), [work])
  const found = all.findLast((c) => c.set.id === place.set && (c.set.whole || c.messageId === place.messageId))
  const set = useMemo(() => found && { ...found.set, files: mostFirst(found.set.files) }, [found?.set])
  const { patches, failed } = usePatches(found?.messageId, set)
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(place.path ? [place.path] : set?.files[0] ? [set.files[0].path] : []))
  const [notes, setNotes] = useState<Note[]>([])
  const [writing, setWriting] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (place.path) box.current?.querySelector('.file.is-open')?.scrollIntoView({ block: 'start' })
  }, [place.path])
  const target = useStore((s) => workPlace(s, work.job))
  if (!set) return <PanelFrame title={L('ui.work.work')} onBack={onBack} kind="files"><p className="empty">{L('ui.work.nothingToShowOfThisFile')}</p></PanelFrame>
  const sum = totals(set.files)
  const written = notes.filter((n) => n.text.trim())
  useNotesLeft(written.length)
  const tidy = (list: Note[]): Note[] => list.filter((n) => n.key !== writing || n.text.trim())
  const toggle = (path: string): void => setOpen((o) => new Set(o.has(path) ? [...o].filter((p) => p !== path) : [...o, path]))
  const send = async (): Promise<void> => {
    if (!written.length || !target || sending) return
    setSending(true)
    const where = (n: Note): string => L('ui.work.lineOfFile', { path: n.path, line: n.line ?? 0, hasLine: n.line !== undefined, code: n.code.trim().slice(0, 120).replaceAll('`', "'"), hasCode: !!n.code.trim() })
    const text = written.length === 1 ? `${where(written[0]!)}\n\n${written[0]!.text.trim()}` : `${L('ui.work.changesInTheCode')}\n\n${written.map((n) => `- ${where(n)}\n  ${n.text.trim().replaceAll('\n', '\n  ')}`).join('\n')}`
    const sent = await sendMessage(target.conversationId, text, [], target.threadId)
    setSending(false)
    if (sent) (askedForChange('code', written.length, new Set(written.map((n) => n.path)).size), setNotes([]), setWriting(null))
  }
  return (
    <PanelFrame title={L('ui.work.nFiles', { n: set.files.length + (set.more ?? 0) })} onBack={onBack} kind="files">
      <div className="work-panel__body" ref={box}>
        <p className="work-panel__when">
          <Count of={sum} /> {set.name ? [set.name, set.branch].filter(Boolean).join(' · ') : ''}
        </p>
        {failed && <p className="work-panel__when">{failed}</p>}
        <div className="files">
          {set.files.map((f) => {
            const on = open.has(f.path)
            const patch = patches?.get(f.path)
            const cut = Math.max(f.path.lastIndexOf('/'), f.path.lastIndexOf('\\'))
            return (
              <section key={f.path} className={`file ${on ? 'is-open' : ''}`}>
                <button type="button" className="file__head" data-use={on ? undefined : 'code_file'} aria-expanded={on} onClick={() => toggle(f.path)}>
                  <Icon name="chevron" size={14} />
                  <span>
                    <b>{f.path.slice(cut + 1)}</b>
                    {cut > 0 && <small>{f.path.slice(0, cut)}</small>}
                  </span>
                  {f.state !== 'changed' && <em className={`is-${f.state}`}>{f.state === 'new' ? L('ui.work.newFile') : L('ui.work.deletedFile')}</em>}
                  <Count of={f} />
                </button>
                {on &&
                  (patch ? (
                    <Diff
                      patch={patch}
                      onLine={
                        target &&
                        ((i, l) => {
                          const key = lineKey(f.path, i)
                          const kept = tidy(notes)
                          setNotes(kept.some((n) => n.key === key) ? kept : [...kept, { key, path: f.path, line: l.n, code: l.text, text: '' }])
                          setWriting(key)
                        })
                      }
                      marked={(i) => notes.some((n) => n.key === lineKey(f.path, i))}
                      under={(i) => {
                        const note = notes.find((n) => n.key === lineKey(f.path, i))
                        if (!note) return null
                        if (writing !== note.key)
                          return (
                            <button type="button" className="patch__note" onClick={() => (setNotes(tidy(notes)), setWriting(note.key))}>
                              {note.text}
                              <small>{L('ui.work.notSentYet')}</small>
                            </button>
                          )
                        return (
                          <NoteBox
                            id={note.key}
                            text={note.text}
                            count={Math.max(1, written.length)}
                            sending={sending}
                            onChange={(text) => setNotes((list) => list.map((n) => (n.key === note.key ? { ...n, text } : n)))}
                            onRemove={() => (setNotes(notes.filter((n) => n.key !== note.key)), setWriting(null))}
                            onClose={() => (setNotes(tidy(notes)), setWriting(null))}
                            onSend={() => void send()}
                          />
                        )
                      }}
                    />
                  ) : (
                    <p className="patch__none">{failed || (patches ? L('ui.work.nothingToShowOfThisFile') : L('ui.conversation.loadingTheSteps'))}</p>
                  ))}
              </section>
            )
          })}
          {!!set.more && <p className="work-panel__when">{L('ui.work.nMoreFiles', { n: set.more })}</p>}
        </div>
        {notes.length > 0 ? (
          <div className={`files__send ${writing === null ? 'is-ready' : ''}`}>
            <span>{L('ui.work.nothingWasSentYetCode')}</span>
            {writing === null && written.length > 0 && (
              <button type="button" className="btn btn--primary btn--sm" disabled={sending} onClick={() => void send()}>
                {sendLabel(written.length)}
              </button>
            )}
          </div>
        ) : (
          patches && target && <p className="work-panel__when">{L('ui.work.wantAChangeClickTheLine')}</p>
        )}
      </div>
    </PanelFrame>
  )
}

// What changed inside the files stays in the core, for whoever asked for the work and for admins: it comes when looked at.
function usePatches(messageId: string | undefined, set: ChangeSet | undefined): { patches?: Map<string, FilePatch>; failed: string } {
  const [state, setState] = useState<{ patches?: Map<string, FilePatch>; failed: string }>({ failed: '' })
  const key = set && JSON.stringify([set.id, set.files])
  useEffect(() => {
    if (!messageId || !set) return
    let live = true
    stepOutput(messageId, `changes:${set.id}`).then(
      ({ text }) => {
        if (!live) return
        const read = Object.entries(JSON.parse(text) as Record<string, string>).flatMap(([path, patch]) => {
          const [p] = parsePatch(patch)
          return p ? [[path, p] as const] : []
        })
        setState({ patches: new Map(read), failed: '' })
      },
      (e: unknown) => live && setState({ failed: e instanceof Error && e.message ? e.message : L('ui.store.tryAgain') })
    )
    return () => {
      live = false
    }
  }, [messageId, key])
  return state
}

// ---------- the steps ----------

function Steps({ work, place, onBack }: { work: WorkView; place: Extract<WorkPlace, { view: 'steps' }>; onBack: () => void }): ReactNode {
  const stage = work.stages.find((s) => s.id === place.stage)
  const [only, setOnly] = useState(!!place.failed)
  const [open, setOpen] = useState<string | null>(null)
  const rows = stage?.rows ?? []
  const failed = rows.filter((r) => r.row.status === 'error')
  const ids = useMemo(() => [...new Set(rows.map((r) => r.messageId))], [rows])
  const whole = useWholeSteps(ids, true)
  return (
    <PanelFrame title={stage ? stageTitle(stage) : L('ui.work.work')} onBack={onBack} kind="steps">
      <div className="work-panel__body">
        {failed.length > 0 && failed.length < rows.length && (
          <div className="picture__versions" role="group">
            <button type="button" aria-pressed={!only} onClick={() => setOnly(false)}>
              {L('ui.work.allSteps')}
            </button>
            <button type="button" aria-pressed={only} onClick={() => setOnly(true)}>
              {L('ui.work.nFailed', { n: failed.length })}
            </button>
          </div>
        )}
        <div className="files">
          {(only ? failed : rows).map(({ messageId, row }) => {
            const s = row.step
            const on = open === s.id
            const sub = s.kind === 'steer' ? '' : (s.input ?? s.detail ?? '').split('\n').find((l) => l.trim()) ?? ''
            const more = s.kind !== 'steer' && !!(s.input || s.output || s.error)
            return (
              <section key={s.id} className={`file step-file is-${row.status} ${on ? 'is-open' : ''}`}>
                <button type="button" className="file__head" aria-expanded={on} disabled={!more} onClick={() => setOpen(on ? null : s.id)}>
                  <i className="step-file__mark">{row.status === 'running' ? <span className="steps__pulse" /> : <Icon name={row.status === 'error' ? 'x' : 'check'} size={11} />}</i>
                  <span>
                    <b>{s.kind === 'steer' ? s.input : row.label}</b>
                    {sub && sub !== row.label && <small>{sub}</small>}
                  </span>
                  {s.ms !== undefined && s.ms >= 1000 && <time>{duration(s.ms)}</time>}
                  {more && <Icon name="chevron" size={14} />}
                </button>
                {on && (
                  <div className="step-file__out">
                    <StepOutput messageId={messageId} step={s} />
                    {s.note && <p>{s.note}</p>}
                  </div>
                )}
              </section>
            )
          })}
        </div>
        {whole.failed && <p className="work-panel__when">{L('ui.conversation.couldNotLoadTheSteps')}</p>}
      </div>
    </PanelFrame>
  )
}

