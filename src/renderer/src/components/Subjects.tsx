// Several things asked at once, one line each: who is on it now, which of its parts are ready and which are being made.
// It is the same list on the card in the conversation, in the thread and at the top of the panel, and a line opens what
// was made for that one alone (SubjectView, in WorkPanel.tsx).
import { type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { doneOf, type WorkPiece, type WorkSubject } from '../../../shared/work-subjects'
import { agentById, openWork, useStore } from '../store'
import { AgentAvatar, Icon } from './ui'

const FACES = 2
const FACE = 26
const ON: readonly WorkPiece['state'][] = ['now', 'you']

export const subjectsCount = (subjects: readonly WorkSubject[]): string => L('ui.work.doneOfSubjects', { done: doneOf(subjects), all: subjects.length })

// The part's own name, or who makes it when the one who asked didn't say.
export const usePieceName = (p: WorkPiece): string => useStore((s) => p.name || (agentById(s, p.agentId)?.name ?? L('ui.conversation.agent')))

export const pieceSays = (p: WorkPiece): string =>
  p.state === 'you' ? L('ui.work.waitingForYou') : p.state === 'failed' ? L('ui.work.didNotFinish') : p.state === 'stopped' ? L('ui.work.stopped') : ''

function Piece({ piece, quiet }: { piece: WorkPiece; quiet: boolean }): ReactNode {
  const name = usePieceName(piece)
  const says = pieceSays(piece)
  return (
    <span className={`piece is-${piece.state}`}>
      {piece.state === 'done' ? !quiet && <Icon name="check" size={11} /> : <i title={piece.state === 'queued' ? L('ui.work.pieceQueued') : undefined} />}
      <span className={piece.state === 'now' ? 'shimmer' : ''}>{name}</span>
      {says && <small>{says}</small>}
    </span>
  )
}

// Who has it right now: whoever is on a part, or the one leading while they see what comes next. Once whole, a mark.
function Mark({ subject }: { subject: WorkSubject }): ReactNode {
  const on = subject.pieces.filter((p) => ON.includes(p.state)).slice(0, FACES)
  const ids = [...new Set(on.length ? on.map((p) => p.agentId) : [subject.state === 'now' ? subject.pieces.at(-1)!.agentId : subject.leadId])]
  const agents = useStore((s) => ids.map((id) => agentById(s, id)))
  if (subject.state === 'done' || subject.state === 'failed' || subject.state === 'stopped')
    return (
      <span className={`subject__mark is-${subject.state}`}>
        <Icon name={subject.state === 'done' ? 'check' : subject.state === 'failed' ? 'x' : 'pause'} size={13} />
      </span>
    )
  return (
    <span className="subject__faces">
      {agents.map((a, i) => a && <AgentAvatar key={ids[i]} agent={a} size={FACE} busy={on.length > 0} still={!on.length} />)}
    </span>
  )
}

const STATE: Record<WorkSubject['state'], () => string> = {
  now: () => L('ui.work.subjectNow'),
  ready: () => L('ui.work.subjectReady'),
  you: () => L('ui.work.waitingForYou'),
  done: () => L('ui.work.subjectDone'),
  failed: () => L('ui.work.didNotFinish'),
  stopped: () => L('ui.work.stopped')
}

// The parts of one thing, as they stand.
export const Pieces = ({ subject, quiet = false }: { subject: WorkSubject; quiet?: boolean }): ReactNode => (
  <span className="subject__pieces">
    {subject.pieces.map((p) => (
      <Piece key={p.id} piece={p} quiet={quiet} />
    ))}
  </span>
)

// `title`: what the work is called, for the one thing it is about when that has no name of its own.
export function Subjects({ job, subjects, title = '', onPick }: { job: string; subjects: readonly WorkSubject[]; title?: string; onPick?: (key: string) => void }): ReactNode {
  return (
    <ul className="subjects">
      {subjects.map((s) => (
        <li key={s.key}>
          <button type="button" data-use="work_subject" className={`subject is-${s.state}`} aria-label={`${s.name || title}: ${STATE[s.state]()}`} onClick={() => (onPick ? onPick(s.key) : openWork(job, { view: 'subject', key: s.key }))}>
            <Mark subject={s} />
            <span className="subject__name">{s.name || title}</span>
            <Pieces subject={s} quiet={s.state === 'done'} />
            <Icon name="chevron" size={13} />
          </button>
        </li>
      ))}
    </ul>
  )
}
