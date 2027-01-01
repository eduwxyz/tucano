// Making an agent a specialist (src/core/specialty.ts), on its page: what it'll study (the subject, the topics
// suggested for it, the links read first), the study as it goes, and what it knows once done. The same fields
// serve the new agent's page, where it starts once the agent is created, and the window an existing one opens.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { L } from '../../../shared/lang'
import { SPECIALTY_MAX_SOURCES, SPECIALTY_MAX_TOPICS, type Agent, type FileUpload, type Specialty } from '../../../shared/types'
import { call } from '../rpc'
import { amAdmin, openDm, openThread, toast, useStore } from '../store'
import { Modal } from './Modal'
import { Toggle } from './Pages'
import { AgentAvatar, Icon } from './ui'
import { prepareFile } from './Attachments'

export interface SpecialtyChoice {
  area: string
  topics: string[]
  sources: string[] // links
  files: FileUpload[] // documents, sent once the agent exists
}

export const emptyChoice = (area = ''): SpecialtyChoice => ({ area, topics: [], sources: [], files: [] })

// Starts the study, then hands over each file (its text is taken out in the core, and read as a topic of its own).
export async function specialize(agentId: string, c: SpecialtyChoice): Promise<Specialty> {
  let s = await call('specializeAgent', { id: agentId, area: c.area.trim(), topics: c.topics, sources: c.sources })
  for (const f of c.files) s = await call('addFileToSpecialty', { id: agentId, name: f.name, data: f.data }).catch((e: unknown) => (toast(e instanceof Error ? e.message : String(e)), s))
  return s
}

// "Especialista em distribuição pro nosso app"; "Especialista" alone when the subject is too long to read after "em".
export const specialistIn = (area: string): string => (area.trim() && area.trim().split(/\s+/).length <= 8 ? L('ui.specialty.specialistInArea', { area: area.trim() }) : L('ui.specialty.specialist'))

export const STUDY_FILES = '.pdf,.docx,.xlsx,.csv,.txt,.md'
const isLink = (t: string): boolean => /^https?:\/\/\S+$/i.test(t)

// Files picked for the study, as the core takes them; one that can't be read says why.
export async function pickedFiles(list: FileList | null): Promise<FileUpload[]> {
  const out: FileUpload[] = []
  for (const f of Array.from(list ?? [])) {
    const r = await prepareFile(f)
    if (typeof r === 'string') toast(r)
    else out.push({ name: r.name, data: r.data })
  }
  return out
}

// One field for everything it can study: a topic typed in, a link pasted, a file picked. `onText`: what was
// typed (a topic or a link); `onFiles`: the files picked.
// `leve`: drawn with Leve's buttons (components/leve).
export function StudyInput({ onText, onFiles, placeholder, action, busy, leve }: { onText: (text: string) => void; onFiles: (files: FileUpload[]) => void; placeholder: string; action?: string; busy?: boolean; leve?: boolean }): ReactNode {
  const [text, setText] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const add = (): void => {
    const t = text.trim()
    if (!t) return
    onText(t)
    setText('')
  }
  return (
    <div className={`study-input ${leve ? 'study-input--leve' : ''}`}>
      <input value={text} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept={STUDY_FILES}
        onChange={(e) => {
          const list = e.target.files
          void pickedFiles(list).then((fs) => fs.length && onFiles(fs))
          e.target.value = ''
        }}
      />
      <button type="button" className={`${leve ? 'lv-btn' : 'btn'} study-input__file`} disabled={busy} onClick={() => picker.current?.click()}>
        <Icon name="clip" size={14} /> {L('ui.specialty.file')}
      </button>
      {action && (
        <button type="button" className={leve ? 'lv-btn lv-btn--go' : 'btn'} disabled={!text.trim() || busy} onClick={add}>
          {action}
        </button>
      )}
    </div>
  )
}

// What it'll study, before the study starts: the topics, the links and the files, each one to take out, and
// one field to add any of them.
export function SpecialtyTopics({ value, onChange, leve }: { value: SpecialtyChoice; onChange: (c: SpecialtyChoice) => void; leve?: boolean }): ReactNode {
  const set = (patch: Partial<SpecialtyChoice>): void => onChange({ ...value, ...patch })
  const addText = (t: string): void => {
    if (isLink(t)) {
      if (!value.sources.includes(t) && value.sources.length < SPECIALTY_MAX_SOURCES) set({ sources: [...value.sources, t] })
    } else if (!value.topics.includes(t) && value.topics.length < SPECIALTY_MAX_TOPICS) set({ topics: [...value.topics, t] })
  }
  const tag = (key: string, label: string, icon: 'link' | 'doc' | undefined, remove: () => void): ReactNode => (
    <span key={key} className="spec-tag">
      {icon && <Icon name={icon} size={12} />}
      <span>{label}</span>
      <button type="button" className="spec-tag__x" aria-label={L('ui.specialty.removeName', { name: label })} onClick={remove}>
        ×
      </button>
    </span>
  )
  return (
    <div className="spec-topics-pick">
      <div className="spec-tags">
        {value.topics.map((t) => tag(`t:${t}`, t, undefined, () => set({ topics: value.topics.filter((x) => x !== t) })))}
        <span className="spec-tag spec-tag--own">{L('ui.specialty.yourCase')}</span>
        {value.sources.map((s) => tag(`s:${s}`, s.replace(/^https?:\/\/(www\.)?/, '').slice(0, 44), 'link', () => set({ sources: value.sources.filter((x) => x !== s) })))}
        {value.files.map((f, i) => tag(`f:${i}:${f.name}`, f.name, 'doc', () => set({ files: value.files.filter((_, j) => j !== i) })))}
      </div>
      <StudyInput leve={leve} placeholder={L('ui.specialty.addTopicLinkOrFile')} onText={addText} onFiles={(fs) => set({ files: [...value.files, ...fs].slice(0, SPECIALTY_MAX_SOURCES) })} />
    </div>
  )
}

// The subject, and what it'll study on it: the topics come suggested once the subject is there.
// `role`, `instructions`: what the agent is for, so the suggestion fits it.
export function SpecialtyFields({ value, onChange, role = '', instructions = '', known = [] }: { value: SpecialtyChoice; onChange: (c: SpecialtyChoice) => void; role?: string; instructions?: string; known?: string[] }): ReactNode {
  const { suggesting, suggest } = useSuggestedTopics(value, onChange, role, instructions, known)
  return (
    <div className="spec-fields">
      <label className="lrow lrow--field">
        <span className="lrow__key">{L('ui.specialty.inWhat')}</span>
        <input value={value.area} placeholder={L('ui.specialty.inWhatPlaceholder')} onChange={(e) => onChange({ ...value, area: e.target.value })} onBlur={() => !value.topics.length && void suggest(value.area)} />
      </label>
      <div className="spec-block">
        <span className="spec-label">{L('ui.specialty.whatItStudies')}</span>
        {suggesting && !value.topics.length ? <p className="hint">{L('ui.specialty.suggesting')}</p> : !value.area.trim() && !value.topics.length ? <p className="hint">{L('ui.specialty.sayTheSubjectFirst')}</p> : null}
        <SpecialtyTopics value={value} onChange={onChange} />
      </div>
    </div>
  )
}

// The topics suggested for the subject, once there is one and none were picked yet (a pause after the
// typing, or at once with `suggest`); the ones it already knows (`known`) left out.
export function useSuggestedTopics(value: SpecialtyChoice, onChange: (c: SpecialtyChoice) => void, role = '', instructions = '', known: string[] = []): { suggesting: boolean; suggest: (area: string) => Promise<void> } {
  const [suggesting, setSuggesting] = useState(false)
  const asked = useRef('')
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
  return { suggesting, suggest }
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
    <Modal usage="specialty" title={L('ui.specialty.specializeName', { name: agent.name })} onClose={onClose} className="spec-modal">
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
export function useLiveStep(agent: Agent | undefined): { label: string; detail: string; tool: string } | null {
  const line = useStore((s) => {
    const t = agent?.specialty?.threadId
    if (!t || agent?.specialty?.state !== 'studying') return ''
    const list = Object.values(s.messages).find((l) => l.some((m) => m.id === t))
    const working = list?.findLast((m) => m.threadId === t && m.author.kind === 'agent' && m.run?.status === 'working')
    const step = working?.run?.steps.at(-1)
    return step ? `${step.label}\n${(step.input ?? step.detail ?? '').replace(/\s+/g, ' ').slice(0, 140)}\n${step.tool ?? ''}` : working ? '\n\n' : ''
  })
  if (!line) return null
  const [label = '', detail = '', tool = ''] = line.split('\n')
  return { label, detail, tool }
}

// How far the study is: the topics done, and the sources read for them.
export function studyCounts(s: Specialty): { done: number; sources: number } {
  const done = s.topics.filter((t) => t.state === 'done')
  return { done: done.length, sources: done.reduce((n, t) => n + (t.sources ?? 0), 0) }
}

// One more thing for it to study, while it studies or after: a topic or a link typed, or files.
export function useStudyAdd(agentId: string): { busy: boolean; add: (what: { text?: string; files?: FileUpload[] }) => Promise<boolean> } {
  const [busy, setBusy] = useState(false)
  const add = async (what: { text?: string; files?: FileUpload[] }): Promise<boolean> => {
    if (busy) return false
    setBusy(true)
    try {
      if (what.text) await call('addToSpecialty', { id: agentId, text: what.text })
      for (const f of what.files ?? []) await call('addFileToSpecialty', { id: agentId, name: f.name, data: f.data })
      return true
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, add }
}

// Each topic as it goes, as a line down the page: the one it's on, the ones done with the first things it
// learned (all of it a click away), the ones still to come.
export function StudyTopicList({ agent }: { agent: Agent }): ReactNode {
  const skills = useStore((s) => s.skills)
  const [open, setOpen] = useState<string | null>(null)
  const s = agent.specialty
  if (!s) return null
  return (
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
  )
}

// The study, on a screen of its own: what it's doing right now, each topic as it goes and what it took from
// the ones done, and a place to hand it one more thing (a link, a topic). Opened right after the agent is
// made, and from its page afterwards; nothing waits on it, so it closes at any time.
export function StudyScreen({ agentId, onClose }: { agentId: string; onClose: () => void }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  const admin = useStore(amAdmin)
  const live = useLiveStep(agent)
  const { busy, add } = useStudyAdd(agentId)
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
  const { done, sources } = studyCounts(s)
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
              <StudyTopicList agent={agent} />
              {admin && (
                <div className="study-add">
                  <StudyInput placeholder={L('ui.specialty.giveALinkOrATopic')} action={L('ui.specialty.studyThisToo')} busy={busy} onText={(text) => void add({ text })} onFiles={(files) => void add({ files })} />
                </div>
              )}
              <div className="onb__nav onb__nav--pinned">
                {admin && studying ? (
                  <button className="btn btn--ghost" title={L('ui.specialty.stopAndFreeHint', { name: agent.name })} onClick={() => void call('stopSpecialty', { id: agent.id })}>
                    {L('ui.specialty.stopAndFree')}
                  </button>
                ) : (
                  <span />
                )}
                <span className="study__go">
                  {studying && <span className="muted small">{L('ui.specialty.freeOnceItsDone')}</span>}
                  <button className="btn btn--primary btn--lg" disabled={studying} onClick={talk}>
                    {L('ui.specialty.talkToName', { name: agent.name })}
                  </button>
                </span>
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
                    <strong>{done}</strong> {L('ui.specialty.ofNTopics', { all: s.topics.length })}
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
        <strong>{studying ? L('ui.specialty.studyingArea', { area: s.area }) : specialistIn(s.area)}</strong>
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
