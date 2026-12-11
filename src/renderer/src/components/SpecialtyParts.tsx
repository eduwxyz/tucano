// Making an agent a specialist (src/core/specialty.ts), on its page: what it'll study (the subject, the topics
// suggested for it, the links read first), the study as it goes, and what it knows once done. The same fields
// serve the new agent's page, where it starts once the agent is created, and the window an existing one opens.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { L } from '../../../shared/lang'
import { SPECIALTY_MAX_SOURCES, SPECIALTY_MAX_TOPICS, type Agent, type Specialty } from '../../../shared/types'
import { call } from '../rpc'
import { amAdmin, openDm, openThread, toast, useStore } from '../store'
import { Modal } from './Modal'
import { Toggle } from './Pages'
import { AgentAvatar } from './ui'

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

// The first things it learned on a topic, as plain lines: the list items of what it wrote, without their links.
export function learnedLines(body: string, max = 2): string[] {
  return body
    .split('\n')
    .filter((l) => /^\s*(?:[-*•]|\d+[.)])\s+\S/.test(l))
    .map((l) =>
      l
        .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\s*\((?:[^()]*https?:\/\/[^()]*)\)/g, '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/[*_`]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((l) => l.length > 12)
    .slice(0, max)
}

// What it's doing this moment: the last step of the reply studying now ("Searched the web", and what for).
function useLiveStep(agent: Agent | undefined): { label: string; detail: string } | null {
  const line = useStore((s) => {
    const t = agent?.specialty?.threadId
    if (!t || agent?.specialty?.state !== 'studying') return ''
    const list = Object.values(s.messages).find((l) => l.some((m) => m.id === t))
    const working = list?.findLast((m) => m.threadId === t && m.author.kind === 'agent' && m.run?.status === 'working')
    const step = working?.run?.steps.at(-1)
    return step ? `${step.label}\n${(step.input ?? step.detail ?? '').replace(/\s+/g, ' ').slice(0, 140)}` : working ? '\n' : ''
  })
  if (!line) return null
  const [label = '', detail = ''] = line.split('\n')
  return { label, detail }
}

// The study, on a screen of its own: what it's doing right now, each topic as it goes and what it took from
// the ones done, and a place to hand it one more thing (a link, a topic). Opened right after the agent is
// made, and from its page afterwards; nothing waits on it, so it closes at any time.
export function StudyScreen({ agentId, onClose }: { agentId: string; onClose: () => void }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  const skills = useStore((s) => s.skills)
  const admin = useStore(amAdmin)
  const live = useLiveStep(agent)
  const [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState('')
  const [busy, setBusy] = useState(false)
  const s = agent?.specialty
  if (!agent || !s)
    return (
      <div className="onb study">
        <header className="onb__top">
          <span />
          <button className="btn btn--ghost btn--sm" onClick={onClose}>
            {L('ui.specialty.close')}
          </button>
        </header>
      </div>
    )
  const studying = s.state === 'studying'
  const done = s.topics.filter((t) => t.state === 'done')
  const sources = done.reduce((n, t) => n + (t.sources ?? 0), 0)
  const add = async (): Promise<void> => {
    const text = more.trim()
    if (!text || busy) return
    setBusy(true)
    try {
      await call('addToSpecialty', { id: agent.id, text })
      setMore('')
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const talk = (): void => {
    onClose()
    void openDm(agent.id)
  }
  return (
    <div className="onb study">
      <div className="onb__drag" />
      <header className="onb__top">
        <span />
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {L('ui.specialty.close')}
        </button>
      </header>
      <div className="onb__scroll">
        <div className="onb__stage">
          <div className="onb__split">
            <section className="onb__main">
              <span className="onb__kicker">{studying ? L('ui.specialty.nameIsStudying', { name: agent.name }) : s.state === 'stopped' ? L('ui.specialty.studyStopped') : L('ui.specialty.nameFinishedStudying', { name: agent.name })}</span>
              <h1 className="study__area">{s.area}</h1>
              {studying && (
                <div className="study-live" role="status">
                  <span className="spec-spin" aria-hidden />
                  <span className="study-live__text">
                    <strong>{live?.label || L('ui.specialty.gettingStarted')}</strong>
                    {live?.detail && <span>{live.detail}</span>}
                  </span>
                </div>
              )}
              <ol className="study-list">
                {s.topics.map((t) => {
                  const skill = t.skillId ? skills.find((k) => k.id === t.skillId) : undefined
                  const lines = skill ? learnedLines(skill.body) : []
                  return (
                    <li key={t.title} className={`study-item is-${t.state}`}>
                      <span className="study-item__mark" aria-hidden />
                      <div className="study-item__body">
                        <div className="study-item__head">
                          <strong>{t.title}</strong>
                          {t.state === 'studying' && <span className="spec-now">{L('ui.specialty.now')}</span>}
                          {t.state === 'failed' && <span className="muted small">{L('ui.specialty.learnedNothing')}</span>}
                          {t.state === 'done' && !!t.sources && <span className="muted small">{L('ui.specialty.nSources', { n: t.sources })}</span>}
                        </div>
                        {t.state === 'done' && open !== t.title && lines.length > 0 && (
                          <ul className="study-item__lines">
                            {lines.map((l) => (
                              <li key={l}>{l}</li>
                            ))}
                          </ul>
                        )}
                        {skill && open === t.title && (
                          <div className="spec-learned md">
                            <Markdown>{skill.body}</Markdown>
                          </div>
                        )}
                        {skill && (
                          <button className="link study-item__more" aria-expanded={open === t.title} onClick={() => setOpen(open === t.title ? null : t.title)}>
                            {open === t.title ? L('ui.specialty.showLess') : L('ui.specialty.seeAllItLearned')}
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
              {admin && (
                <div className="study-add">
                  <input value={more} placeholder={L('ui.specialty.giveALinkOrATopic')} aria-label={L('ui.specialty.giveALinkOrATopic')} onChange={(e) => setMore(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
                  <button className="btn" disabled={!more.trim() || busy} onClick={() => void add()}>
                    {L('ui.specialty.studyThisToo')}
                  </button>
                </div>
              )}
              <div className="onb__nav onb__nav--pinned">
                {admin && studying ? (
                  <button className="btn btn--ghost" onClick={() => void call('stopSpecialty', { id: agent.id })}>
                    {L('ui.specialty.stopStudying')}
                  </button>
                ) : (
                  <span />
                )}
                <button className="btn btn--primary btn--lg" onClick={talk}>
                  {L('ui.specialty.talkToName', { name: agent.name })}
                </button>
              </div>
            </section>
            <aside className="onb__aside">
              <div className="onb-card study-card">
                <AgentAvatar agent={agent} size={64} busy={studying} />
                <h2>{agent.name}</h2>
                <span className="muted">
                  @{agent.handle}
                  {agent.role ? ` · ${agent.role}` : ''}
                </span>
                <div className="study-card__stats">
                  <span>
                    <strong>{done.length}</strong> {L('ui.specialty.ofNTopics', { all: s.topics.length })}
                  </span>
                  <span>
                    <strong>{sources}</strong> {L('ui.specialty.sourcesRead')}
                  </span>
                </div>
                <p className="study-card__note">{studying ? L('ui.specialty.itAnswersMeanwhile', { name: agent.name }) : L('ui.specialty.instructionsWaitInTheChat', { name: agent.name })}</p>
                {admin && !studying && (
                  <label className="study-card__weekly">
                    <Toggle label={L('ui.specialty.keepsStudying')} on={!!s.weekly} onChange={(v) => void call('setSpecialtyWeekly', { id: agent.id, weekly: v })} />
                    <span>{L('ui.specialty.keepsStudyingWeekly')}</span>
                  </label>
                )}
              </div>
              {s.by === undefined || s.threadId === undefined ? null : (
                <button className="link study__thread" onClick={() => (onClose(), openStudy(agent))}>
                  {L('ui.specialty.seeEveryPageItRead')}
                </button>
              )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  )
}

// On the agent's page: one line of how the study stands, and the way into its screen.
export function SpecialtyStatus({ agent, onOpen }: { agent: Agent; onOpen: () => void }): ReactNode {
  const s = agent.specialty!
  const done = s.topics.filter((t) => t.state === 'done')
  const sources = done.reduce((n, t) => n + (t.sources ?? 0), 0)
  const studying = s.state === 'studying'
  return (
    <div className="spec-status">
      {studying ? <span className="spec-spin" aria-hidden /> : <span className={`spec-status__dot is-${s.state}`} aria-hidden />}
      <div className="spec-status__text">
        <strong>{studying ? L('ui.specialty.studyingArea', { area: s.area }) : L('ui.specialty.specialistInArea', { area: s.area })}</strong>
        <span className="muted small">
          {s.state === 'stopped' ? L('ui.specialty.stopped') + ' · ' : ''}
          {L('ui.specialty.topicsAndSources', { done: done.length, all: s.topics.length, sources })}
        </span>
      </div>
      <button className="btn btn--sm" onClick={onOpen}>
        {studying ? L('ui.specialty.watchItStudy') : L('ui.specialty.openTheStudy')}
      </button>
    </div>
  )
}
