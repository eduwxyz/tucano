// A longer piece of work, followed on one card where it was asked: who is on it, what each one is doing now, how the
// time went between them and the pictures as they get ready. It opens the panel with all of it (WorkPanel.tsx), and once
// the work is over it is the last line of its result: how it was done.
import { useState, type CSSProperties, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { lanes, madeIn, timeOf, widths, type WorkView } from '../../../shared/work-view'
import { agentById, artifactUrl, openWork, sendMessage, stopRun, useStore } from '../store'
import { isLive, useSubjects, workNow, workPlace, workTitle } from '../work'
import { Pieces, Subjects, subjectsCount } from './Subjects'
import { AgentAvatar, agentHex, Icon, roughly } from './ui'

const PEEK = 4

export function Crew({ ids, busy = [], size = 36 }: { ids: string[]; busy?: string[]; size?: number }): ReactNode {
  const agents = useStore((s) => ids.map((id) => agentById(s, id)))
  return (
    <span className="crew" style={{ '--crew': `${size}px` } as CSSProperties} aria-hidden>
      {agents.map((a, i) => a && <AgentAvatar key={ids[i]} agent={a} size={size} busy={busy.includes(ids[i]!)} still={!busy.includes(ids[i]!)} />)}
    </span>
  )
}

// The time from start to end in the colors of who was at it; two at once are two lines, and the person's own is orange.
export function WorkBar({ work, now }: { work: WorkView; now: number }): ReactNode {
  const colors = useStore((s) => Object.fromEntries(work.crew.map((id) => [id, agentById(s, id) ? agentHex(agentById(s, id)!) : ''])))
  const all = lanes(work, now)
  const sizes = widths(work, now).map((w) => w.size)
  const span = Math.max(1, sizes.reduce((a, b) => a + b, 0))
  // Not over yet: a bit of the line stays empty, always the same, since nobody knows how much is left.
  const rest = isLive(work) ? 0.12 : 0
  return (
    <span className="work-bar" aria-hidden>
      {all.map((l, i) => (
        <span key={l.from} style={{ flexGrow: sizes[i]! / span }}>
          {l.you ? <i className="is-you" /> : l.agents.length ? l.agents.slice(0, 3).map((id) => <i key={id} style={{ background: colors[id] || undefined }} />) : <i className="is-idle" />}
        </span>
      ))}
      {rest > 0 && (
        <span className="work-bar__rest" style={{ flexGrow: rest }}>
          <i />
        </span>
      )}
    </span>
  )
}

export function Count({ of: f }: { of: { adds: number; dels: number } }): ReactNode {
  return (
    <span className="count">
      <b>+{f.adds}</b>
      {f.dels > 0 && <s>−{f.dels}</s>}
    </span>
  )
}

export const workingNow = (work: WorkView): string[] => (work.state === 'waiting' ? [] : [...new Set(work.stages.filter((x) => x.state === 'now' && x.endedAt === undefined && !x.running).map((x) => x.agentId))])

export function WorkCard({ work, now, children }: { work: WorkView; now: number; children?: ReactNode }): ReactNode {
  const { title, line, running } = useStore((s) => {
    const lead = workPlace(s, work.job)?.lead
    return { title: workTitle(s, work), line: workNow(s, work), running: lead?.run?.status === 'working' ? lead.id : undefined }
  })
  const open = useStore((s) => s.panel?.kind === 'work' && s.panel.job === work.job)
  const images = work.stages.flatMap((x) => x.images)
  const pictures = useStore((s) => images.slice(-PEEK).reverse().flatMap((id) => s.artifacts.find((a) => a.id === id) ?? []))
  const [steering, setSteering] = useState(false)
  const subjects = useSubjects(work)
  const several = subjects.length > 1
  const waiting = work.state === 'waiting'
  return (
    <>
      <section className={`work-card ${open ? 'is-open' : ''} ${several ? 'is-several' : ''}`} aria-label={title}>
        <button type="button" className="work-card__open" data-use="work_card" aria-label={L('ui.work.followTitle', { title })} onClick={() => openWork(work.job)} />
        <div className="work-card__top">
          {!several && <Crew ids={work.crew} busy={workingNow(work)} />}
          <div className="work-card__text">
            <strong>{title}</strong>
            {subjects.length === 1 && !waiting ? <Pieces subject={subjects[0]!} /> : <span className={`work-card__now ${waiting ? 'is-you' : several ? '' : 'shimmer'}`}>{several && !waiting ? subjectsCount(subjects) : line}</span>}
          </div>
          <span className="work-card__time">{roughly(Math.max(1000, timeOf(work, now).worked))}</span>
          {running && (
            <span className="work-card__acts">
              <button type="button" className="icon-btn icon-btn--sm" data-use="work_steer" aria-expanded={steering} title={L('ui.conversation.sayHowToGoOnWithoutStopping')} aria-label={L('ui.conversation.steer')} onClick={() => setSteering(!steering)}>
                <Icon name="pointer" size={13} />
              </button>
              <button type="button" className="icon-btn icon-btn--sm" title={L('ui.conversation.stop')} aria-label={L('ui.conversation.stop')} onClick={() => stopRun(running)}>
                <Icon name="stop" size={13} />
              </button>
            </span>
          )}
        </div>
        {several ? <Subjects job={work.job} subjects={subjects} /> : <WorkBar work={work} now={now} />}
        {pictures.length > 0 && !waiting && (
          <div className="work-card__peek">
            {pictures.map((a) => (
              <button type="button" key={a.id} data-use="work_peek" title={a.title} onClick={() => openWork(work.job, { view: 'picture', id: a.id })}>
                <img src={artifactUrl(a)} alt={a.title} />
              </button>
            ))}
          </div>
        )}
        {children}
      </section>
      {steering && running && <Steer messageId={running} job={work.job} onDone={() => setSteering(false)} />}
    </>
  )
}

// A word to the reply at work: it reads it at its next step, without stopping (runs.ts, steerIn).
function Steer({ messageId, job, onDone }: { messageId: string; job: string; onDone: () => void }): ReactNode {
  const place = useStore((s) => workPlace(s, job))
  const [text, setText] = useState('')
  const typed = text.trim()
  const send = (): void => {
    if (!typed || !place) return
    void sendMessage(place.conversationId, typed, [], place.threadId, [], 'steer', messageId)
    onDone()
  }
  return (
    <div className="steps__steer">
      <div className="steps__steer-note">
        <textarea
          aria-label={L('ui.conversation.instructionsForTheCurrent')}
          placeholder={L('ui.conversation.howShouldItGoOn')}
          rows={2}
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
            if (e.key === 'Escape') onDone()
          }}
        />
        <div className="steps__steer-row">
          <button className="btn btn--primary btn--xs" disabled={!typed} onClick={send}>
            {L('ui.conversation.steer')}
          </button>
          <button className="link" onClick={onDone}>
            {L('ui.conversation.cancel')}
          </button>
        </div>
      </div>
    </div>
  )
}

// Over: the way back into how it went, with the same line of colors. `faces`: nothing above it shows who took part.
// `list`: with each of the things asked over it, when it was several (in their thread, they are where the work was done).
export function HowItWasDone({ work, now, faces = false, list = false }: { work: WorkView; now: number; faces?: boolean; list?: boolean }): ReactNode {
  // One switch for every place this row appears: under a finished reply, in a thread card and on a result card.
  // Unset means on, so only an explicit off hides it; the live work card and the work panel stay.
  const shown = useStore((s) => s.settings.showHowItWasDone !== false)
  const made = madeIn(work)
  const subjects = useSubjects(work)
  if (!shown) return null
  const how = (
    <button type="button" className="how-done" data-use="work_how" onClick={() => openWork(work.job)}>
      {faces && <Crew ids={work.crew} size={26} />}
      <span className="how-done__main">
        <span className="how-done__title">
          <b>{L('ui.work.howItWasDone')}</b>
          {made.files > 0 && (
            <small>
              <span>{L('ui.work.nFiles', { n: made.files })}</span>
              <Count of={made} />
            </small>
          )}
        </span>
        <WorkBar work={work} now={now} />
      </span>
      <span className="how-done__time">{roughly(Math.max(1000, timeOf(work, now).worked))}</span>
      <Icon name="chevron" size={14} />
    </button>
  )
  // Of several things asked at once, each is right here: what was made for it is one press away.
  return list && subjects.length > 1 ? (
    <div className="made-of">
      <Subjects job={work.job} subjects={subjects} />
      {how}
    </div>
  ) : (
    how
  )
}
