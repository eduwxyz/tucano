// Start with a copy, edit it here, then review exactly what will leave this Tucano. Editing a
// publication never changes the original agents, their routines or the team's channel.
import { useState, type ReactNode } from 'react'
import { RulesList } from './Rules'
import { L, lang, langName, locale } from '../../../../shared/lang'
import { STORE_SERVICES, type StoreTint } from '../../../../shared/store'
import { checkItem } from '../../../../shared/store-check'
import { fromData, publicData, STORE_CATEGORIES, STORE_TINTS, toData, updatedFrom, type StoreAgentData, type StoreCategory, type StoreItemData, type StoreLang, type StorePublication, type StoreSubmission } from '../../../../shared/store-data'
import { describeSchedule, isTeam } from '../../../../shared/types'
import { call } from '../../rpc'
import { useStore } from '../../store'
import { StoreModal } from './StoreModal'
import { Icon } from '../ui'
import { accessLabel, Card, Face, ItemCover } from './parts'

const focusStep = (el: HTMLDivElement | null): void => el?.focus()

const categories: Record<StoreCategory, string> = {
  geral: 'ui.store.publish.general', contabilidade: 'ui.store.publish.accounting', advocacia: 'ui.store.publish.law', loja: 'ui.store.publish.retail',
  imobiliaria: 'ui.store.publish.realEstate', marketing: 'ui.store.publish.marketing', vendas: 'ui.store.publish.sales', atendimento: 'ui.store.publish.support',
  financas: 'ui.store.publish.finance', operacao: 'ui.store.publish.operations', dev: 'ui.store.publish.dev', pessoal: 'ui.store.publish.personal'
}
const tints: Record<StoreTint, string> = {
  green: 'ui.pages.green', indigo: 'ui.pages.indigo', rose: 'ui.pages.rose', teal: 'ui.pages.teal', violet: 'ui.pages.violet', amber: 'ui.pages.amber', sky: 'ui.pages.blue', graphite: 'ui.pages.graphite'
}

// admin: a reviewer of the Loja, who may publish as Tucano (official).
export function Publish({ item, author = null, admin = false, onClose, onMine }: { author?: string | null; admin?: boolean; item?: StorePublication; onClose: () => void; onMine: () => void }): ReactNode {
  const [data, setData] = useState(item?.previous?.data)
  const [category, setCategory] = useState<StoreCategory>(item?.previous?.category ?? 'geral')
  const [language, setLanguage] = useState<StoreLang>(item?.previous?.lang ?? (lang() === 'pt' ? 'pt' : 'en'))
  const [preview, setPreview] = useState<StoreSubmission>()
  const [sent, setSent] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showCard, setShowCard] = useState(false)
  const [official, setOfficial] = useState(admin && item?.official === true)
  // A new version brought up to date from the agents here: the page's texts stay as they were written.
  const [keep, setKeep] = useState<StoreItemData>()
  const step = sent ? 3 : preview ? 2 : data ? 1 : 0
  const steps = [L('ui.store.publish.choose'), L('ui.store.publish.write'), L('ui.store.publish.review'), L('ui.store.publish.send')]
  // Only the preview gets placeholders. Validation and publishing always use the copy.
  const draft = preview?.data ?? data
  const card = draft && fromData({
    data: { ...draft, title: draft.title || L('ui.store.publish.title'), headline: draft.headline || L('ui.store.publish.headline'),
      pitch: draft.pitch || L('ui.store.publish.pitch'), about: draft.about || L('ui.store.publish.about') },
    slug: item?.slug ?? '', kind: draft.kind, lang: language, category, author: official ? 'Tucano' : author, official,
    verified: false, featured: false, installs: item?.installs ?? 0, version: sent ?? 0
  })
  const team = (data ?? item?.previous?.data)?.kind === 'team' || item?.kind === 'team'
  const title = sent ? L('ui.store.community.pending') : preview ? L('ui.store.publish.checkBeforeSending') : item ? L('ui.store.community.newVersion')
    : team ? L('ui.store.publish.publishATeam') : L('ui.store.community.publish')
  const review = (): void => {
    if (!data) return
    setError('')
    setShowCard(false)
    const problems = problemsOf(data)
    if (problems.length) {
      setError(`${L('ui.store.publish.checkBeforeThePreview')} ${problems.join(' · ')}`)
      return
    }
    try {
      setPreview({ slug: item?.slug, kind: data.kind, lang: language, category, data: publicData(data), ...(admin ? { official } : {}) })
    } catch {
      setError(L('ui.store.publish.invalid'))
    }
  }
  const send = async (): Promise<void> => {
    if (!preview || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await call('storePublish', { submission: preview })
      setSent(result.version)
    } catch (e) {
      setError(e instanceof Error ? e.message : L('ui.store.tryAgain'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <StoreModal title={title} onClose={onClose} className={`lj-publish ${card && !sent ? 'lj-wide' : ''}`}>
      <ol className="lj-progress">
        {steps.map((label, i) => <li key={label} aria-current={step === i ? 'step' : undefined} className={step >= i ? 'is-done' : ''}>
          <span>{i < step || sent ? <Icon name="check" size={14} /> : i + 1}</span>{label}
        </li>)}
      </ol>
      {card && !sent && (
        <button className="lj-toggle lj-link" type="button" aria-expanded={showCard} onClick={() => setShowCard(!showCard)}>
          {showCard ? steps[step] : L('ui.store.publish.card')}
        </button>
      )}
      <div className={`lj-work ${showCard ? 'is-preview' : ''}`} key={step}>
        <div className="lj-step" tabIndex={-1} ref={focusStep}>
          {sent ? (
            <div className="lj-success">
              <div className="lj-check"><Icon name="check" size={30} /></div>
              {card && <Card item={card} />}
              <p role="status">{L('ui.store.publish.sent', { version: sent })}</p>
              <footer className="modal__foot"><button className="btn btn--primary" onClick={onMine}>{L('ui.store.community.mine')}</button></footer>
            </div>
          ) : preview ? (
            <Preview submission={preview} admin={admin} official={official} setOfficial={(on) => { setOfficial(on); setPreview({ ...preview, official: on }) }} busy={busy} back={() => { setError(''); setPreview(undefined) }} send={() => void send()} />
          ) : !data ? (
            <Picker item={item} updating={!!keep} back={keep ? () => { setData(keep); setKeep(undefined) } : undefined}
              choose={(copy) => { setError(''); setData(keep ? updatedFrom(keep, copy) : copy); setKeep(undefined) }} />
          ) : (
            <form className="lj-form" onSubmit={(e) => { e.preventDefault(); review() }}>
              <p>{L('ui.store.publish.copy')}</p>
              {item && (
                <button type="button" className="lj-link lj-update-link" onClick={() => { setError(''); setShowCard(false); setKeep(data); setData(undefined) }}>
                  {L('ui.store.publish.changedTheAgentInYourTucano')}
                </button>
              )}
              <Field label={L('ui.store.publish.title')} value={data.title} max={60} change={(title) => setData({ ...data, title })} />
              <Field label={L('ui.store.publish.headline')} value={data.headline} max={90} change={(headline) => setData({ ...data, headline })} />
              <Field label={L('ui.store.publish.pitch')} value={data.pitch} rows={2} max={240} change={(pitch) => setData({ ...data, pitch })} />
              <Field label={L('ui.store.publish.about')} value={data.about} rows={4} max={1200} change={(about) => setData({ ...data, about })} />
              <div className="lj-selects">
                <fieldset className="lj-chips"><legend>{L('ui.store.publish.category')}</legend>
                  {STORE_CATEGORIES.map((c) => <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>{L(categories[c])}</button>)}
                </fieldset>
                <fieldset className="lj-swatches"><legend>{L('ui.store.publish.tint')}</legend>
                  {STORE_TINTS.map((t) => <button key={t} type="button" className={`lj-t-${t}`} title={L(tints[t])} aria-label={L(tints[t])} aria-pressed={data.tint === t} onClick={() => setData({ ...data, tint: t })}>
                    {data.tint === t && <Icon name="check" size={16} />}
                  </button>)}
                </fieldset>
                <label className="field"><span className="field__label">{L('ui.store.publish.language')}</span>
                  <select value={language} onChange={(e) => setLanguage(e.target.value as StoreLang)}>
                    {['pt', 'en'].map((l) => <option key={l} value={l}>{langName(l)}</option>)}
                  </select>
                </label>
              </div>
              {data.channel && (
                <Field label={L('ui.store.publish.topic', { name: data.channel.name })} value={data.channel.topic} max={200} optional change={(topic) => setData({ ...data, channel: { name: data.channel!.name, topic } })} />
              )}
              {data.agents.map((a, i) => (
                <AgentFields key={a.handle} agent={a} update={(patch) => setData({ ...data, agents: data.agents.map((other, j) => i === j ? { ...a, ...patch } : other) })} />
              ))}
              <footer className="modal__foot">
                {item
                  ? <button type="button" className="btn" onClick={() => { setError(''); setShowCard(false); setKeep(data); setData(undefined) }}>{L('ui.store.publish.updateFromMyAgent')}</button>
                  : <button type="button" className="btn" onClick={() => { setError(''); setShowCard(false); setData(undefined) }}>{L('ui.store.publish.chooseAgain')}</button>}
                <button type="submit" className="btn btn--primary">{L('ui.store.publish.preview')}</button>
              </footer>
            </form>
          )}
          {error && <p role="alert" className="field__error">{error}</p>}
        </div>
        {card && !sent && (
          <aside className="lj-live">
            <strong>{L('ui.store.publish.card')}</strong>
            <Card item={card} />
            <strong>{L('ui.store.publish.page')}</strong>
            <ItemCover item={card} />
          </aside>
        )}
      </div>
    </StoreModal>
  )
}

function Picker({ item, updating, back, choose }: { item?: StorePublication; updating?: boolean; back?: () => void; choose: (data: StoreItemData) => void }): ReactNode {
  const you = useStore((s) => s.you)
  const owner = useStore((s) => s.people.find((p) => p.role === 'owner')?.id ?? s.you)
  const agents = useStore((s) => s.agents.filter((a) => isTeam(a) && (a.owner ?? owner) === you))
  const channels = useStore((s) => s.conversations.filter((c) => c.kind === 'channel' && !c.pair && !c.archived))
  const routines = useStore((s) => s.routines.filter((r) => r.scope === 'channel' || (r.owner ?? owner) === you))
  const connectors = useStore((s) => s.connectors)
  const [picked, setPicked] = useState<string[]>([])
  const [channel, setChannel] = useState('')
  const [error, setError] = useState('')
  const selected = agents.filter((a) => picked.includes(a.id))
  const team = selected.length > 1
  const ready = selected.length && (!item || item.kind === (team ? 'team' : 'agent'))
  const next = (): void => {
    try {
      const copy = toData(selected, routines, connectors, channels.find((c) => c.id === channel))
      choose(copy)
    } catch {
      setError(L('ui.store.publish.schedule'))
    }
  }
  return (
    <div className="lj-form">
      {item && !item.previous && <p>{L('ui.store.publish.noCopy', { title: item.versions[0]?.title ?? item.slug })}</p>}
      {updating && <p>{L('ui.store.publish.pickTheAgentHereInYourTucano')}</p>}
      <p>{!agents.length ? L('ui.store.publish.noAgents') : item?.kind === 'agent' ? L('ui.store.publish.pickOne') : item?.kind === 'team' ? L('ui.store.publish.pickTeam') : L('ui.store.publish.pick')}</p>
      <div className="lj-picks">
        {agents.map((a) => (
          <label key={a.id} className="lj-line">
            <input type="checkbox" checked={picked.includes(a.id)} disabled={!picked.includes(a.id) && picked.length >= (item?.kind === 'agent' ? 1 : 8)}
              onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((id) => id !== a.id))} />
            <Face agent={a} size={38} still />
            <span className="lj-line__text"><b>{a.name}</b> · @{a.handle}<small>{a.role}</small></span>
          </label>
        ))}
      </div>
      {team && channels.length > 0 && (
        <label className="field"><span className="field__label">{L('ui.store.publish.channel')}</span>
          <select value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">{L('ui.store.publish.noChannel')}</option>
            {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
          </select>
        </label>
      )}
      <p className="lj-quiet">{L('ui.store.publish.privacy')}</p>
      {error && <p role="alert" className="field__error">{error}</p>}
      <footer className="modal__foot">
        {back && <button type="button" className="btn" onClick={back}>{L('ui.store.publish.backWithoutChanges')}</button>}
        <button className="btn btn--primary" disabled={!ready} onClick={next}>{L('ui.store.publish.next')}</button>
      </footer>
    </div>
  )
}

// A text with a limit shows how much is left: always on the short ones, near the end on the long ones.
function Field({ label, value, max, rows, optional, problem, change }: { label: string; value: string; max: number; rows?: number; optional?: boolean; problem?: string; change: (s: string) => void }): ReactNode {
  const props = { required: !optional, maxLength: max, value, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value) }
  const count = max <= 1200 || value.length >= max * 0.8
  return (
    <label className={`field ${problem ? 'is-invalid' : ''}`}>
      <span className="field__label lj-field-head">
        <span>{label}</span>
        {count && <small className={`lj-count ${value.length >= max ? 'is-full' : ''}`}>{value.length.toLocaleString(locale())}/{max.toLocaleString(locale())}</small>}
      </span>
      {rows ? <textarea {...props} rows={rows} aria-invalid={!!problem} /> : <input type="text" {...props} aria-invalid={!!problem} />}
      {(problem || value.length > max) && <span className="field__error">{problem ?? L('ui.store.publish.max', { max })}</span>}
    </label>
  )
}

// What the browser's own checks don't catch: the test requests (at most 6, a line each, up to 300
// characters) and the routines (at most 10). Said by name, before the preview.
export function taskProblem(tasks: string[]): string | undefined {
  const lines = tasks.map((t) => t.trim()).filter(Boolean)
  if (lines.length > 6) return L('ui.store.publish.atMost6RequestsOnePerLine', { linesCount: lines.length })
  if (lines.some((t) => t.length > 300)) return L('ui.store.publish.eachRequestFitsIn300Characters')
  return undefined
}
function problemsOf(d: StoreItemData): string[] {
  return d.agents.flatMap((a) => [
    ...(taskProblem(a.tasks) ? [`${a.name}: ${taskProblem(a.tasks)}`] : []),
    ...(a.routines.length > 10 ? [`${a.name}: ${L('ui.store.publish.tooMany')}`] : [])
  ])
}

function AgentFields({ agent: a, update }: { agent: StoreAgentData; update: (patch: Partial<StoreAgentData>) => void }): ReactNode {
  return (
    <section className="lj-publication">
      <strong className="lj-author">{a.name} · @{a.handle}</strong>
      <Field label={L('ui.store.publish.role')} value={a.role} max={60} change={(role) => update({ role })} />
      <Field label={L('ui.store.publish.does')} value={a.does} max={300} rows={2} change={(does) => update({ does })} />
      <Field label={L('ui.store.publish.keeps')} value={a.keeps} max={80} optional change={(keeps) => update({ keeps })} />
      <Field label={L('ui.store.publish.tasks')} value={a.tasks.join('\n')} rows={3} max={1805} optional problem={taskProblem(a.tasks)} change={(text) => update({ tasks: text.split('\n') })} />
      <Field label={L('ui.store.item.instructions')} value={a.instructions} max={20000} rows={6} change={(instructions) => update({ instructions })} />
      {a.routines.length > 10 && <p className="field__error">{L('ui.store.publish.tooMany')}</p>}
      {a.routines.map((r, i) => (
        <div key={i}>
          <Field label={L('ui.store.publish.routine', { when: describeSchedule(r.schedule) })} value={r.name} max={80} change={(name) => update({ routines: a.routines.map((x, j) => j === i ? { ...x, name } : x) })} />
          <Field label={L('ui.store.publish.prompt')} value={r.prompt} rows={3} max={4000} change={(prompt) => update({ routines: a.routines.map((x, j) => j === i ? { ...x, prompt } : x) })} />
          <button type="button" className="lj-link" onClick={() => update({ routines: a.routines.filter((_, j) => j !== i) })}>{L('ui.store.publish.omit')}</button>
        </div>
      ))}
    </section>
  )
}

function Preview({ submission, admin, official, setOfficial, busy, back, send }: { submission: StoreSubmission; admin: boolean; official: boolean; setOfficial: (on: boolean) => void; busy: boolean; back: () => void; send: () => void }): ReactNode {
  const { data: d, category, lang } = submission
  const flags = checkItem(d)
  const secret = flags.some((f) => f.kind === 'secret')
  const [agreed, setAgreed] = useState(false)
  const [rulesOpen, setRulesOpen] = useState(false)
  return (
    <div className="lj-form lj-preview">
      <p>{L('ui.store.publish.check')}</p>
      {!!flags.length && <div className="lj-warnings" role="alert">{flags.map((f, i) => <p key={i}><Icon name="shield" size={17} />{f.text}</p>)}</div>}
      <strong>{d.title} · {L(categories[category])} · {langName(lang)}</strong>
      {d.channel && <p>#{d.channel.name} · {d.channel.topic}</p>}
      {d.steps.map((s, i) => <p key={i}>{s.when} @{s.agent} · {s.title} · {s.text}</p>)}
      {d.agents.map((a) => (
        <section className="lj-publication" key={a.handle}>
          <strong className="lj-author">{a.name} · @{a.handle} · {a.role}</strong>
          <p>{a.does}</p>
          {a.keeps && <p>{a.keeps}</p>}
          {a.web !== false && <p>Web</p>}
          {a.needs.map((n) => <p key={n.service}>{STORE_SERVICES[n.service].name()} · {accessLabel(n.level)} {n.why}</p>)}
          {a.tasks.map((t, i) => <p key={i}>“{t}”</p>)}
          <b>{L('ui.store.item.instructions')}</b>
          <p>{a.instructions}</p>
          {a.routines.map((r, i) => <div key={i}><b>{r.name} · {describeSchedule(r.schedule)}</b><p>{r.prompt}</p></div>)}
        </section>
      ))}
      {secret && <p className="field__error">{L('ui.store.publish.removeSecrets')}</p>}
      {admin && (
        <div className={`lj-official ${official ? 'is-on' : ''}`}>
          <label>
            <input type="checkbox" checked={official} onChange={(e) => setOfficial(e.target.checked)} />
            <span>{L('ui.store.publish.publishAsAnOfficialTucano')}</span>
          </label>
          <p>{L('ui.store.publish.onlyStoreReviewersSeeThis')}</p>
        </div>
      )}
      <div className="lj-agree">
        <label>
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>{L('ui.store.publish.iveReadAndAgreeToTheStore')}</span>
        </label>
        <button type="button" className="lj-link" aria-expanded={rulesOpen} onClick={() => setRulesOpen(!rulesOpen)}>
          {rulesOpen ? L('ui.store.publish.hideTheRules') : L('ui.store.publish.readTheRules')}
        </button>
        {rulesOpen && <RulesList />}
      </div>
      <footer className="modal__foot">
        <button className="btn" disabled={busy} onClick={back}>{L('ui.store.publish.edit')}</button>
        <button className="btn btn--primary" disabled={busy || secret || !agreed} onClick={send}>{L('ui.store.publish.submit')}</button>
      </footer>
    </div>
  )
}
