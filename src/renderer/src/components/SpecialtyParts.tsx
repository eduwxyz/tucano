// Making an agent a specialist (src/core/specialty.ts), on its page: what it'll study (the subject, the topics
// suggested for it, the links read first), the study as it goes, and what it knows once done. The same fields
// serve the new agent's page, where it starts once the agent is created, and the window an existing one opens.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { L } from '../../../shared/lang'
import { SPECIALTY_MAX_SOURCES, SPECIALTY_MAX_TOPICS, type Agent, type Specialty } from '../../../shared/types'
import { call } from '../rpc'
import { openDm, openThread, toast, useStore } from '../store'
import { Modal } from './Modal'
import { Toggle } from './Pages'

export interface SpecialtyChoice {
  area: string
  topics: string[]
  sources: string[]
}

export const emptyChoice = (area = ''): SpecialtyChoice => ({ area, topics: [], sources: [] })

export function specialize(agentId: string, c: SpecialtyChoice): Promise<Specialty> {
  return call('specializeAgent', { id: agentId, area: c.area.trim(), topics: c.topics, sources: c.sources })
}

// The subject, the topics (suggested once the subject is there, each one the person's to take out) and the links.
// `role`, `instructions`: what the agent is for, so the suggestion fits it.
// `bare`: without the subject's own field (the new agent's summary already has it, from what it'll do).
export function SpecialtyFields({ value, onChange, role = '', instructions = '', known = [], bare = false }: { value: SpecialtyChoice; onChange: (c: SpecialtyChoice) => void; role?: string; instructions?: string; known?: string[]; bare?: boolean }): ReactNode {
  const [topic, setTopic] = useState('')
  const [source, setSource] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const asked = useRef('')
  const set = (patch: Partial<SpecialtyChoice>): void => onChange({ ...value, ...patch })
  const suggest = async (area: string): Promise<void> => {
    if (!area.trim() || asked.current === area.trim()) return
    asked.current = area.trim()
    setSuggesting(true)
    try {
      const topics = await call('suggestSpecialtyTopics', { area: area.trim(), role, instructions })
      onChange({ ...value, area, topics: topics.filter((t) => !known.some((k) => k.toLowerCase() === t.toLowerCase())).slice(0, SPECIALTY_MAX_TOPICS) })
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    } finally {
      setSuggesting(false)
    }
  }
  // The topics come once there's a subject and none were picked yet.
  useEffect(() => {
    if (!value.area.trim() || value.topics.length) return
    const t = setTimeout(() => void suggest(value.area), 900)
    return () => clearTimeout(t)
  }, [value.area])
  const addTopic = (): void => {
    const t = topic.trim()
    if (t && !value.topics.includes(t) && value.topics.length < SPECIALTY_MAX_TOPICS) set({ topics: [...value.topics, t] })
    setTopic('')
  }
  const addSource = (): void => {
    const s = source.trim()
    if (s && !value.sources.includes(s) && value.sources.length < SPECIALTY_MAX_SOURCES) set({ sources: [...value.sources, s] })
    setSource('')
  }
  return (
    <div className={`spec-fields ${bare ? 'spec-fields--bare' : ''}`}>
      {!bare && (
        <label className="lrow lrow--field">
          <span className="lrow__key">{L('ui.specialty.inWhat')}</span>
          <input value={value.area} placeholder={L('ui.specialty.inWhatPlaceholder')} onChange={(e) => set({ area: e.target.value })} onBlur={() => !value.topics.length && void suggest(value.area)} />
        </label>
      )}
      <div className="spec-block">
        <span className="spec-label">{L('ui.specialty.whatItStudies')}</span>
        {suggesting && !value.topics.length ? (
          <p className="hint">{L('ui.specialty.suggesting')}</p>
        ) : !value.area.trim() && !value.topics.length ? (
          <p className="hint">{L('ui.specialty.sayTheSubjectFirst')}</p>
        ) : null}
        <div className="spec-chips">
          {value.topics.map((t) => (
            <span key={t} className="spec-chip">
              {t}
              <button type="button" aria-label={L('ui.specialty.removeName', { name: t })} onClick={() => set({ topics: value.topics.filter((x) => x !== t) })}>
                ×
              </button>
            </span>
          ))}
          <span className="spec-chip spec-chip--own">{L('ui.specialty.yourCase')}</span>
          <span className="spec-add">
            <input value={topic} placeholder={L('ui.specialty.addTopic')} aria-label={L('ui.specialty.addTopic')} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTopic())} />
          </span>
        </div>
      </div>
      <div className="spec-block">
        <span className="spec-label">{L('ui.specialty.sources')}</span>
        <div className="spec-source">
          <input value={source} placeholder={L('ui.specialty.pasteALink')} aria-label={L('ui.specialty.pasteALink')} onChange={(e) => setSource(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addSource())} />
          <button type="button" className="btn btn--sm" onClick={addSource} disabled={!source.trim()}>
            {L('ui.specialty.add')}
          </button>
        </div>
        {value.sources.length > 0 && (
          <div className="spec-chips">
            {value.sources.map((s) => (
              <span key={s} className="spec-chip">
                {s.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}
                <button type="button" aria-label={L('ui.specialty.removeName', { name: s })} onClick={() => set({ sources: value.sources.filter((x) => x !== s) })}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <p className="hint">{L('ui.specialty.withoutSourcesItSearches')}</p>
      </div>
    </div>
  )
}

// The topics alone, for the new agent's screen: chips to take out, one more to type in, and the links
// behind a line of their own until the person wants to give some.
export function SpecialtyTopics({ value, onChange }: { value: SpecialtyChoice; onChange: (c: SpecialtyChoice) => void }): ReactNode {
  const [topic, setTopic] = useState('')
  const [source, setSource] = useState('')
  const [open, setOpen] = useState(value.sources.length > 0)
  const set = (patch: Partial<SpecialtyChoice>): void => onChange({ ...value, ...patch })
  const addTopic = (): void => {
    const t = topic.trim()
    if (t && !value.topics.includes(t) && value.topics.length < SPECIALTY_MAX_TOPICS) set({ topics: [...value.topics, t] })
    setTopic('')
  }
  const addSource = (): void => {
    const s = source.trim()
    if (s && !value.sources.includes(s) && value.sources.length < SPECIALTY_MAX_SOURCES) set({ sources: [...value.sources, s] })
    setSource('')
  }
  return (
    <div className="spec-topics-pick">
      <div className="spec-tags">
        {value.topics.map((t) => (
          <span key={t} className="spec-tag">
            <span>{t}</span>
            <button type="button" className="spec-tag__x" aria-label={L('ui.specialty.removeName', { name: t })} onClick={() => set({ topics: value.topics.filter((x) => x !== t) })}>
              ×
            </button>
          </span>
        ))}
        <span className="spec-tag spec-tag--own">{L('ui.specialty.yourCase')}</span>
        <input className="spec-tag-add" value={topic} placeholder={L('ui.specialty.addTopic')} aria-label={L('ui.specialty.addTopic')} onChange={(e) => setTopic(e.target.value)} onBlur={addTopic} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTopic())} />
      </div>
      {open ? (
        <div className="spec-sources">
          <div className="spec-source">
            <input autoFocus value={source} placeholder={L('ui.specialty.pasteALink')} aria-label={L('ui.specialty.pasteALink')} onChange={(e) => setSource(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addSource())} />
            <button type="button" className="btn btn--sm" onClick={addSource} disabled={!source.trim()}>
              {L('ui.specialty.add')}
            </button>
          </div>
          {value.sources.length > 0 && (
            <div className="spec-tags">
              {value.sources.map((s) => (
                <span key={s} className="spec-tag">
                  <span>{s.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}</span>
                  <button type="button" className="spec-tag__x" aria-label={L('ui.specialty.removeName', { name: s })} onClick={() => set({ sources: value.sources.filter((x) => x !== s) })}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="spec-sources-line">
          {L('ui.specialty.itFindsTheMaterial')}{' '}
          <button type="button" className="link" onClick={() => setOpen(true)}>
            {L('ui.specialty.giveSources')}
          </button>
        </p>
      )}
    </div>
  )
}

// The window an existing agent opens from its "…" menu: the same fields, then the study starts.
export function SpecializeDialog({ agent, onClose }: { agent: Agent; onClose: () => void }): ReactNode {
  const known = (agent.specialty?.topics ?? []).filter((t) => t.state === 'done').map((t) => t.title)
  const [c, setC] = useState<SpecialtyChoice>(() => emptyChoice(agent.specialty?.area ?? agent.role))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await specialize(agent.id, c)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={L('ui.specialty.specializeName', { name: agent.name })} onClose={onClose} className="spec-modal">
      <p className="hint spec-lead">{L('ui.specialty.itStudiesAndKeeps', { name: agent.name })}</p>
      <SpecialtyFields value={c} onChange={setC} role={agent.role} instructions={agent.instructions} known={known} />
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <div className="modal__foot">
        <button className="btn" onClick={onClose}>
          {L('ui.specialty.cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !c.area.trim()} onClick={() => void start()}>
          {L('ui.specialty.startStudying')}
        </button>
      </div>
    </Modal>
  )
}

// Where it studies: the DM of whoever started it, open on the study's thread.
const openStudy = (agent: Agent): void => {
  const t = agent.specialty?.threadId
  void openDm(agent.id).then(() => t && openThread(t))
}

// On the agent's page: the study as it goes, or what it knows once it's done.
export function SpecialtyStatus({ agent, admin, onMore }: { agent: Agent; admin: boolean; onMore: () => void }): ReactNode {
  const s = agent.specialty!
  const skills = useStore((st) => st.skills)
  const [open, setOpen] = useState<string | null>(null)
  const done = s.topics.filter((t) => t.state === 'done')
  const sources = done.reduce((n, t) => n + (t.sources ?? 0), 0)
  const studying = s.state === 'studying'
  const mine = s.by === useStore((st) => st.you)
  return (
    <div className="spec-status">
      <div className="spec-status__head">
        {studying && <span className="spec-spin" aria-hidden />}
        <strong className="grow">{studying ? L('ui.specialty.studyingArea', { area: s.area }) : L('ui.specialty.specialistInArea', { area: s.area })}</strong>
        <span className="muted small">
          {s.state === 'stopped' ? L('ui.specialty.stopped') + ' · ' : ''}
          {L('ui.specialty.topicsAndSources', { done: done.length, all: s.topics.length, sources })}
        </span>
      </div>
      <ul className="spec-topics">
        {s.topics.map((t) => {
          const skill = t.skillId ? skills.find((k) => k.id === t.skillId) : undefined
          return (
            <li key={t.title} className={`spec-topic is-${t.state}`}>
              <span className="spec-topic__mark" aria-hidden />
              <span className="grow">{t.title}</span>
              {t.state === 'studying' && <span className="spec-now">{L('ui.specialty.now')}</span>}
              {t.state === 'failed' && <span className="muted small">{L('ui.specialty.learnedNothing')}</span>}
              {t.state === 'done' && <span className="muted small">{L('ui.specialty.nSources', { n: t.sources ?? 0 })}</span>}
              {skill && (
                <button className="text-btn" aria-expanded={open === t.title} onClick={() => setOpen(open === t.title ? null : t.title)}>
                  {open === t.title ? L('ui.specialty.hide') : L('ui.specialty.see')}
                </button>
              )}
              {skill && open === t.title && (
                <div className="spec-learned md">
                  <Markdown>{skill.body}</Markdown>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <div className="spec-status__foot">
        {mine && s.threadId && (
          <button className="text-btn" onClick={() => openStudy(agent)}>
            {studying ? L('ui.specialty.watchItStudy') : L('ui.specialty.seeTheStudy')}
          </button>
        )}
        <span className="grow" />
        {admin && studying && (
          <button className="btn btn--sm" onClick={() => void call('stopSpecialty', { id: agent.id })}>
            {L('ui.specialty.stopStudying')}
          </button>
        )}
        {admin && !studying && (
          <button className="btn btn--sm" onClick={onMore}>
            {s.state === 'stopped' ? L('ui.specialty.studyTheRest') : L('ui.specialty.studyMore')}
          </button>
        )}
      </div>
      {studying && <p className="hint">{L('ui.specialty.itAnswersMeanwhile', { name: agent.name })}</p>}
      {admin && !studying && (
        <div className="spec-weekly">
          <Toggle label={L('ui.specialty.keepsStudying')} on={!!s.weekly} onChange={(v) => void call('setSpecialtyWeekly', { id: agent.id, weekly: v })} />
          <div>
            <strong>{L('ui.specialty.keepsStudying')}</strong>
            <p className="hint">{L('ui.specialty.onceAWeek', { name: agent.name })}</p>
          </div>
        </div>
      )}
    </div>
  )
}
