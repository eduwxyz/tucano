// The quiet "⋯" on an epic's progress card: its briefing and editing it. The briefing is what an agent is
// given (why, done when, left out, what the team decided on the way): agents read it every time, a person
// only now and then, so it is a small card that floats over the page when asked for and moves nothing.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Epic, EpicNote } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import { useStore, type Agent } from '../../store'
import { Face } from '../BoardTasks'
import { ago, MeAvatar } from '../ui'

const SHOWN = 3

const Done = (): ReactNode => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.6 8.4l2.9 2.9 5.9-6.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
const Out = (): ReactNode => <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.4" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M4.3 11.7l7.4-7.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>

// An accepted task leaves a note that starts with its title (src/core/delivery.ts): shown as the task and what came of it.
function parts(n: EpicNote, tasks: Task[]): { task?: string; text: string } {
  const title = n.taskId ? tasks.find((t) => t.id === n.taskId)?.title : undefined
  const m = /^(?:Aceita|Accepted): /.exec(n.text)
  if (!title || !m) return { text: n.text }
  const rest = n.text.slice(m[0].length)
  return { task: title, text: rest.startsWith(title) ? rest.slice(title.length).replace(/^[.:]\s*/, '') : rest }
}

function Line({ kind, label, text }: { kind: 'done' | 'out'; label: string; text: string | undefined }): ReactNode {
  return (
    <div className={`ep-brief-line ${kind}`}>
      <span className="ic">{kind === 'done' ? <Done /> : <Out />}</span>
      <p><b>{label}</b> {text?.trim() || <span className="muted">{L('ainda não escrito', 'not written yet')}</span>}</p>
    </div>
  )
}

export function EpicMenu({ epic, notes, tasks, agents, onEdit }: { epic: Epic; notes: EpicNote[]; tasks: Task[]; agents: Map<string, Agent>; onEdit: () => void }): ReactNode {
  const [open, setOpen] = useState<'menu' | 'brief' | null>(null)
  const [all, setAll] = useState(false)
  const me = useStore((s) => s.me)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(null)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(null)
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', key)
    }
  }, [open])

  const edit = (): void => (setOpen(null), onEdit())
  const shown = all ? notes : notes.slice(0, SHOWN)
  return (
    <div className="ep-menu-wrap" ref={root}>
      <button className="ep-menu-btn" aria-haspopup="menu" aria-expanded={!!open} aria-label={L('Opções do épico', 'Epic options')} onClick={() => setOpen(open ? null : 'menu')}>⋯</button>
      {open === 'menu' && (
        <div className="ep-menu" role="menu">
          <button role="menuitem" onClick={() => setOpen('brief')}>{L('Ver o briefing', 'See the briefing')}</button>
          <button role="menuitem" onClick={edit}>{L('Editar épico', 'Edit epic')}</button>
        </div>
      )}
      {open === 'brief' && (
        <div className="ep-menu ep-brief" role="dialog" aria-label={L('Briefing do épico', "The epic's briefing")}>
          <div className="ep-brief-top">
            <span className="ep-eyebrow">{L('Briefing', 'Briefing')}</span>
            <small>{L('o que cada agente lê antes de começar', 'what every agent reads before it starts')}</small>
          </div>
          <p className={`why ${epic.why?.trim() ? '' : 'muted'}`}>{epic.why?.trim() || L('Ainda falta dizer por que este épico existe.', 'Why this epic exists is still missing.')}</p>
          <Line kind="done" label={L('Pronto quando', 'Done when')} text={epic.doneWhen} />
          <Line kind="out" label={L('Fica de fora', 'Left out')} text={epic.outOfScope} />
          <div className="ep-brief-log">
            <div className="ep-eyebrow">{L('O que o time já decidiu', 'What the team already decided')}{notes.length > 0 && <span className="n">{notes.length}</span>}</div>
            {notes.length ? (
              <ol>
                {shown.map((n) => {
                  const who = agents.get(n.by)
                  const p = parts(n, tasks)
                  return (
                    <li key={n.id}>
                      {who ? <Face agent={who} size={18} /> : <span className="bd-av"><MeAvatar initials={me.initials} size={18} /></span>}
                      <div>
                        {p.task && <div className="tk"><span className="ok"><Done /></span><span>{p.task}</span></div>}
                        {p.text && <p>{p.text}</p>}
                        <small>{who?.name ?? L('Você', 'You')} · {ago(n.at)}</small>
                      </div>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <p className="muted">{L('Nada ainda. O que o time decidir neste épico aparece aqui.', 'Nothing yet. What the team decides in this epic shows up here.')}</p>
            )}
          </div>
          <div className="ep-brief-foot">
            {notes.length > SHOWN ? <button className="ep-link" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? L('Só as últimas', 'Only the latest') : L(`Ver as ${notes.length}`, `See all ${notes.length}`)}</button> : <span />}
            <button className="ep-link" onClick={edit}>{L('Editar', 'Edit')}</button>
          </div>
        </div>
      )}
    </div>
  )
}
