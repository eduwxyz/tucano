// A colleague who studies before working, the Leve way (src/core/specialty.ts underneath, as in Completo's
// SpecialtyParts.tsx). Someone new starts from what they'll do: the Tucano drafts who they are and what they'd
// study, the study on by default, its topics as pills; once made, they study on a page of their own (what they
// are reading, each topic and what they took from it) and answer no one until it's done. An existing colleague
// is made a specialist from their page, which then says what they're a specialist in.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { MODELS, type Agent, type FileUpload, type Specialty } from '../../../../shared/types'
import { call } from '../../rpc'
import { amAdmin, navigate, newAgentDraft, openDm, saveAgent, slug, useStore, type State } from '../../store'
import { ColorPicker, LookPicker, Popover, Toggle } from '../Pages'
import { emptyChoice, specialize, SpecialtyTopics, StudyInput, StudyTopicList, studyCounts, useLiveStep, useStudyAdd, useSuggestedTopics, type SpecialtyChoice } from '../SpecialtyParts'
import { AgentAvatar, Icon, TucaMark } from '../ui'
import { message as errorText } from '../Invite'
import { Back } from './Leve'
import { IDEAS } from './Chat'
import { Sheet } from './team/bits'

// ---------- what a list says of a colleague studying ----------

export const isStudying = (a: Pick<Agent, 'specialty'> | undefined): boolean => a?.specialty?.state === 'studying'

// "Estudando: Lançamentos", for the lists that say what each one is doing now.
export function studyingWords(s: Specialty): string {
  const now = s.topics.find((t) => t.state === 'studying')
  return now ? L('ui.leve.specialist.studyingTopic', { topic: now.title }) : L('ui.leve.specialist.studying')
}

// ---------- someone new, from what they'll do ----------

// The model a new colleague starts on: the first of the app's own whose program is signed in (off a gateway),
// else the Tuca's, which works here.
function startModel(s: Pick<State, 'settings' | 'agents'>): string {
  const ready = MODELS.find((m) => s.settings.engines[m.engine]?.loggedIn && s.settings.engines[m.engine]?.route !== 'gateway')
  return ready?.id ?? s.agents.find((a) => a.kind === 'tuca')?.modelId ?? 'sonnet'
}

function uniqueHandle(name: string, taken: string[]): string {
  const base = slug(name).length >= 2 ? slug(name) : 'colega'
  if (!taken.includes(base)) return base
  for (let i = 2; ; i++) if (!taken.includes(`${base}-${i}`)) return `${base}-${i}`
}

// "Alguém novo": one question first, then the colleague as the Tucano drafted them, each piece changed where
// it is (the face, the name, the role), and what they study before starting. "Prefiro contar pro Tuca" keeps
// the conversation with him (NewColleague, in Chat.tsx).
export function LeveNewColleague(): ReactNode {
  const taken = useStore((s) => s.agents.map((a) => a.handle))
  const model = useStore(startModel)
  const [job, setJob] = useState('')
  const [drafted, setDrafted] = useState<string | null>(null)
  const [agent, setAgent] = useState<Agent>(() => ({ ...newAgentDraft(), web: true }))
  // What they'd study, as drafted (kept when the study is turned off, so turning it back on finds it).
  const [spec, setSpec] = useState<SpecialtyChoice>(() => emptyChoice())
  const [study, setStudy] = useState(true)
  const [busy, setBusy] = useState<'' | 'draft' | 'make'>('')
  const [error, setError] = useState('')
  const patch = (p: Partial<Agent>): void => (setAgent((a) => ({ ...a, ...p })), setError(''))
  const said = job.trim()
  const name = agent.name.trim()

  const draft = async (): Promise<void> => {
    if (!said || busy) return
    setBusy('draft')
    setError('')
    try {
      const d = await call('draftAgentFromJob', { job: said })
      patch({ name: d.name, role: d.role })
      setSpec({ area: d.area, topics: d.topics, sources: spec.sources, files: spec.files })
      setDrafted(said)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy('')
    }
  }

  const make = async (): Promise<void> => {
    if (busy || !name || !said) return
    setBusy('make')
    setError('')
    try {
      const a: Agent = { ...agent, name, role: agent.role.trim(), handle: uniqueHandle(name, taken), instructions: said, modelId: model }
      await saveAgent(a, [])
      // Studying, it answers no one until it's done: its study takes the page. Not studying, its conversation.
      if (study && spec.area.trim()) {
        await specialize(a.id, spec)
        navigate({ kind: 'agent', id: a.id, study: true })
      } else await openDm(a.id)
    } catch (e) {
      setError(errorText(e))
      setBusy('')
    }
  }

  // 1 · the question
  if (drafted === null)
    return (
      <div className="lv-cornered">
        <Back to={{ kind: 'home' }} label={L('ui.leve.chat.home')} />
        <div className="lv-page">
          <div className="lv-new lv-job">
            <TucaMark size={44} />
            <h1 className="lv-title lv-title--sheet">{L('ui.onboarding.whatWillItDo')}</h1>
            <p className="lv-lead">{L('ui.leve.specialist.sayItYourWay')}</p>
            <form
              className="lv-ask__box"
              onSubmit={(e) => {
                e.preventDefault()
                void draft()
              }}
            >
              <label className="sr-only" htmlFor="lv-job">
                {L('ui.onboarding.whatWillItDo')}
              </label>
              <input id="lv-job" autoFocus value={job} placeholder={L('ui.leve.specialist.jobPlaceholder')} onChange={(e) => setJob(e.target.value)} />
              <button type="submit" className="lv-ask__go" aria-label={L('ui.leve.specialist.setUp')} disabled={!said || !!busy}>
                {busy === 'draft' ? <span className="spec-spin lv-job__spin" aria-hidden /> : <Icon name="up" size={16} />}
              </button>
            </form>
            {busy === 'draft' ? (
              <p className="lv-job__busy" role="status">
                {L('ui.leve.specialist.settingUpTheColleague')}
              </p>
            ) : (
              <div className="lv-chips">
                {IDEAS().map((idea) => (
                  <button key={idea} type="button" className="lv-chip" onClick={() => setJob(idea)}>
                    {idea}
                  </button>
                ))}
              </div>
            )}
            {error && <p className="lv-job__error">{error}</p>}
            <button type="button" className="lv-link lv-job__tuca" onClick={() => navigate({ kind: 'tuca', making: true })}>
              {L('ui.leve.specialist.ratherTellTheTuca')}
            </button>
          </div>
        </div>
      </div>
    )

  const ready = !!name && !!said && (!study || !!spec.area.trim())
  // 2 · the colleague as drafted, and what they study first
  return (
    <div className="lv-cornered">
      <Back to={{ kind: 'home' }} label={L('ui.leve.chat.home')} />
      <div className="lv-page lv-job lv-job--made">
        <span className="lv-kicker">{L('ui.leve.chat.someoneNewOnTheTeam')}</span>
        <h1 className="lv-title lv-title--sheet">{L('ui.onboarding.whatWillItDo')}</h1>
        <div className="lv-job__said">
          <textarea rows={2} value={job} aria-label={L('ui.onboarding.whatWillItDo')} onChange={(e) => setJob(e.target.value)} />
          {said && said !== drafted && (
            <button type="button" className="lv-btn lv-btn--small" disabled={!!busy} onClick={() => void draft()}>
              {busy === 'draft' ? L('ui.onboarding.assembling') : L('ui.onboarding.assembleAgain')}
            </button>
          )}
        </div>
        <section className="lv-draft lv-job__card" aria-label={name || L('ui.onboarding.name')}>
          <div className="lv-draft__head">
            <Popover label={<AgentAvatar agent={{ ...agent, name: name || '?' }} size={48} still />} title={L('ui.onboarding.look')} className="lv-job__face" panelClass="look-pop lv-job__pop">
              {() => (
                <>
                  <span className="field__label">{L('ui.onboarding.color')}</span>
                  <ColorPicker agent={agent} patch={patch} />
                  <span className="field__label">{L('ui.onboarding.face')}</span>
                  <LookPicker agent={agent} patch={patch} />
                </>
              )}
            </Popover>
            <div className="grow lv-job__who">
              <input className="lv-job__name" value={agent.name} aria-label={L('ui.onboarding.name')} placeholder={L('ui.onboarding.name')} onChange={(e) => patch({ name: e.target.value })} />
              <input className="lv-job__role" value={agent.role} aria-label={L('ui.onboarding.role')} placeholder={L('ui.onboarding.role')} onChange={(e) => patch({ role: e.target.value })} />
            </div>
          </div>
          <div className={`lv-job__study ${study ? 'is-on' : ''}`}>
            <div className="lv-job__study-head">
              <strong>{L('ui.onboarding.beforeStartingNameStudies', { name: name || L('ui.onboarding.it') })}</strong>
              <Toggle label={L('ui.specialty.specializeBeforeStarting')} on={study} onChange={setStudy} />
            </div>
            {study && <SpecialtyTopics leve value={spec} onChange={setSpec} />}
          </div>
          {error && <p className="lv-draft__error">{error}</p>}
          <div className="lv-draft__foot">
            <span className="lv-draft__note">{study ? L('ui.leve.specialist.thenWritesHowTheyWork', { name: name || L('ui.onboarding.it') }) : L('ui.leve.specialist.startsRightAway', { name: name || L('ui.onboarding.it') })}</span>
            <button type="button" className="lv-btn lv-btn--go" disabled={!ready || !!busy} onClick={() => void make()}>
              {busy === 'make' ? L('ui.leve.draft.creating') : study ? L('ui.specialty.startStudying') : L('ui.leve.draft.startWorking')}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

// ---------- the study, on its own page ----------

// What it's doing this moment, in Leve's words: reading a page (a step on a link), searching (a search
// tool), or else on the topic.
const URL_LIKE = /^(?:https?:\/\/)?(?:www\.)?[\w-]+(?:\.[\w-]+)+(?:[/?#]\S*)?$/i
function liveWords(live: { label: string; detail: string; tool: string } | null, s: Specialty): { what: string; detail: string } {
  const topic = s.topics.find((t) => t.state === 'studying')
  const on = topic ? L('ui.leve.specialist.studyingTopic', { topic: topic.title }) : L('ui.specialty.gettingStarted')
  const detail = (live?.detail ?? '').replace(/ · \d+$/, '').trim()
  if (!live?.label || !detail) return { what: on, detail: '' }
  // A page by its site alone ("Lendo: sebrae.com.br"); a search by what it looks for. Nothing else a step
  // says (the program, the model) shows in Leve.
  if (URL_LIKE.test(detail)) return { what: L('ui.leve.specialist.readingSite', { site: detail.replace(/^https?:\/\/(www\.)?/i, '').split(/[/?#]/)[0] ?? '' }), detail: '' }
  if (/search/i.test(live.tool)) return { what: L('ui.leve.specialist.searchingFor', { query: detail.slice(0, 80) }), detail: '' }
  return { what: on, detail: '' }
}

export function LeveStudy({ id }: { id: string }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === id))
  const admin = useStore(amAdmin)
  const live = useLiveStep(agent)
  const { busy, add } = useStudyAdd(id)
  const s = agent?.specialty
  if (!agent || !s)
    return (
      <div className="lv-page lv-narrow">
        <Back to={agent ? { kind: 'agent', id } : { kind: 'home' }} label={agent?.name ?? L('ui.leve.chat.home')} />
        <p className="lv-calm">{L('ui.leve.specialist.nothingToStudy')}</p>
      </div>
    )
  const studying = s.state === 'studying'
  const { done, sources } = studyCounts(s)
  const now = liveWords(live, s)
  return (
    <div className="lv-cornered">
      <Back to={{ kind: 'agent', id }} label={agent.name} />
      <div className="lv-page lv-study">
        <header className="lv-who">
          <AgentAvatar agent={agent} size={64} still />
          <div className="grow">
            <span className="lv-kicker">{studying ? L('ui.specialty.nameIsStudying', { name: agent.name }) : s.state === 'stopped' ? L('ui.specialty.studyStopped') : L('ui.specialty.nameFinishedStudying', { name: agent.name })}</span>
            <h1 className="lv-title lv-study__area">{s.area}</h1>
          </div>
          {studying ? (
            admin && (
              <button className="lv-btn" title={L('ui.specialty.stopAndFreeHint', { name: agent.name })} onClick={() => void call('stopSpecialty', { id })}>
                {L('ui.specialty.stopAndFree')}
              </button>
            )
          ) : (
            <button className="lv-btn lv-btn--go" onClick={() => void openDm(id)}>
              {L('ui.specialty.talkToName', { name: agent.name })}
            </button>
          )}
        </header>
        {studying && (
          <div className="lv-study__live" role="status">
            <span className="spec-spin" aria-hidden />
            <span className="lv-study__live-text">
              <strong>{now.what}</strong>
              {now.detail && <span>{now.detail}</span>}
            </span>
          </div>
        )}
        <div className="lv-colleague__cols">
          <div className="lv-colleague__main lv-study__topics">
            <StudyTopicList agent={agent} />
            {admin && <StudyInput leve placeholder={L('ui.leve.specialist.oneMoreToStudy')} busy={busy} onText={(text) => void add({ text })} onFiles={(files) => void add({ files })} />}
          </div>
          <aside className="lv-colleague__side">
            <section className="lv-rule lv-study__count">
              <div className="lv-study__stats">
                <span>
                  <strong>{done}</strong> {L('ui.specialty.ofNTopics', { all: s.topics.length })}
                </span>
                <span>
                  <strong>{sources}</strong> {L('ui.specialty.sourcesRead')}
                </span>
              </div>
              {/* Studying, the top says it all ("Parar e liberar" is there); done, where its instructions wait. */}
              {!studying && <p>{L('ui.specialty.instructionsWaitInTheChat', { name: agent.name })}</p>}
            </section>
            {admin && !studying && <Weekly agent={agent} />}
          </aside>
        </div>
      </div>
    </div>
  )
}

// "Continua estudando": once a week it looks for what changed in its subject.
function Weekly({ agent }: { agent: Agent }): ReactNode {
  return (
    <div className="lv-spec__weekly">
      <span className="grow">
        <b>{L('ui.specialty.keepsStudying')}</b>
        <small>{L('ui.leve.specialist.everyWeekWhatChanged')}</small>
      </span>
      <Toggle label={L('ui.specialty.keepsStudying')} on={!!agent.specialty?.weekly} onChange={(v) => void call('setSpecialtyWeekly', { id: agent.id, weekly: v })} />
    </div>
  )
}

// ---------- on a colleague's page ----------

// What they're a specialist in (or studying, or stopped), the topics they know, keeping it up weekly, and one
// more thing to study, typed, pasted or picked right there.
export function SpecialtyCard({ agent }: { agent: Agent }): ReactNode {
  const admin = useStore(amAdmin)
  const { busy, add } = useStudyAdd(agent.id)
  const s = agent.specialty
  if (!s) return null
  const studying = s.state === 'studying'
  const known = s.topics.filter((t) => t.state === 'done')
  const { done, sources } = studyCounts(s)
  const open = (): void => navigate({ kind: 'agent', id: agent.id, study: true })
  const more = async (what: { text?: string; files?: FileUpload[] }): Promise<void> => {
    if (await add(what)) open()
  }
  return (
    <section className="lv-card lv-group lv-spec" aria-label={L('ui.specialty.title')}>
      <div className="lv-spec__head">
        {studying ? <span className="spec-spin" aria-hidden /> : <Icon name={s.state === 'stopped' ? 'pause' : 'book'} size={18} />}
        <span className="grow">
          <b>{studying ? L('ui.leve.specialist.studyingArea', { area: s.area }) : L('ui.specialty.specialistInArea', { area: s.area })}</b>
          <small>
            {s.state === 'stopped' ? `${L('ui.specialty.stopped')} · ` : ''}
            {L('ui.specialty.topicsAndSources', { done, all: s.topics.length, sources })}
          </small>
        </span>
        {/* Studying, the way in is at the top of the page, in place of asking them something. */}
        {!studying && (
          <button className="lv-btn lv-btn--small" onClick={open}>
            {L('ui.specialty.openTheStudy')}
          </button>
        )}
      </div>
      {known.length > 0 && (
        <div className="lv-spec__known">
          {known.map((t) => (
            <span key={t.title} className="lv-spec__topic">
              {t.title}
            </span>
          ))}
        </div>
      )}
      {admin && !studying && <Weekly agent={agent} />}
      {admin && (
        <div className="lv-spec__more">
          <StudyInput leve placeholder={L('ui.leve.specialist.studyOneMoreTopic')} busy={busy} onText={(text) => void more({ text })} onFiles={(files) => void more({ files })} />
        </div>
      )}
    </section>
  )
}

// "Especializar", for a colleague who never studied: in what, and the topics suggested for it (each to take
// out, one field to add a topic, a link or a file); then their study's page.
export function SpecializeSheet({ agent, onClose }: { agent: Agent; onClose: () => void }): ReactNode {
  const [c, setC] = useState<SpecialtyChoice>(() => emptyChoice(agent.role))
  const { suggesting, suggest } = useSuggestedTopics(c, setC, agent.role, agent.instructions)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = async (): Promise<void> => {
    if (busy || !c.area.trim()) return
    setBusy(true)
    setError('')
    try {
      await specialize(agent.id, c)
      onClose()
      navigate({ kind: 'agent', id: agent.id, study: true })
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Sheet title={L('ui.specialty.specializeName', { name: agent.name })} onClose={onClose} wide form={() => void start()}>
      <label className="lv-field">
        <span>{L('ui.specialty.inWhat')}</span>
        <input autoFocus value={c.area} placeholder={L('ui.specialty.inWhatPlaceholder')} onChange={(e) => setC({ ...c, area: e.target.value })} onBlur={() => !c.topics.length && void suggest(c.area)} />
      </label>
      <div className="lvt-group lv-spec__pick">
        <span className="lvt-group__label">{L('ui.specialty.whatItStudies')}</span>
        {suggesting && !c.topics.length ? <p className="lvt-sheet__hint">{L('ui.specialty.suggesting')}</p> : !c.area.trim() && !c.topics.length ? <p className="lvt-sheet__hint">{L('ui.specialty.sayTheSubjectFirst')}</p> : null}
        <SpecialtyTopics leve value={c} onChange={setC} />
      </div>
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.team.notNow')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy || !c.area.trim()}>
          {L('ui.specialty.startStudying')}
        </button>
      </div>
    </Sheet>
  )
}

// ---------- the conversation, while they study ----------

// In place of the field: they answer no one until the study is done, and the way to watch it.
export function StudyingBar({ agent }: { agent: Agent }): ReactNode {
  return (
    <div className="lv-studying-bar" role="status">
      <span className="spec-spin" aria-hidden />
      <span className="grow">{L('ui.specialty.nameIsStudyingFreeWhenDone', { name: agent.name })}</span>
      <button className="lv-btn lv-btn--small lv-btn--white" onClick={() => navigate({ kind: 'agent', id: agent.id, study: true })}>
        {L('ui.leve.specialist.see')}
      </button>
    </div>
  )
}
