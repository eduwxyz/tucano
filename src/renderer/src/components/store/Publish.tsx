// Start with a copy, edit it here, then review exactly what will leave this Tucano. Editing a
// publication never changes the original agents, their routines or the team's channel.
import { useState, type ReactNode } from 'react'
import { L, lang, langName } from '../../../../shared/lang'
import { STORE_SERVICES, type StoreTint } from '../../../../shared/store'
import { checkItem } from '../../../../shared/store-check'
import { publicData, STORE_CATEGORIES, STORE_TINTS, toData, type StoreAgentData, type StoreCategory, type StoreItemData, type StoreLang, type StorePublication, type StoreSubmission } from '../../../../shared/store-data'
import { describeSchedule, isTeam } from '../../../../shared/types'
import { call } from '../../rpc'
import { useStore } from '../../store'
import { Modal } from '../Modal'
import { accessLabel } from './parts'

const categories: Record<StoreCategory, string> = {
  geral: 'ui.store.publish.general', contabilidade: 'ui.store.publish.accounting', advocacia: 'ui.store.publish.law', loja: 'ui.store.publish.retail',
  imobiliaria: 'ui.store.publish.realEstate', marketing: 'ui.store.publish.marketing', vendas: 'ui.store.publish.sales', atendimento: 'ui.store.publish.support',
  financas: 'ui.store.publish.finance', operacao: 'ui.store.publish.operations', dev: 'ui.store.publish.dev', pessoal: 'ui.store.publish.personal'
}
const tints: Record<StoreTint, string> = {
  green: 'ui.pages.green', indigo: 'ui.pages.indigo', rose: 'ui.pages.rose', teal: 'ui.pages.teal', violet: 'ui.pages.violet', amber: 'ui.pages.amber', sky: 'ui.pages.blue', graphite: 'ui.pages.graphite'
}

export function Publish({ item, onClose, onMine }: { item?: StorePublication; onClose: () => void; onMine: () => void }): ReactNode {
  const [data, setData] = useState(item?.previous?.data)
  const [category, setCategory] = useState<StoreCategory>(item?.previous?.category ?? 'geral')
  const [language, setLanguage] = useState<StoreLang>(item?.previous?.lang ?? (lang() === 'pt' ? 'pt' : 'en'))
  const [preview, setPreview] = useState<StoreSubmission>()
  const [sent, setSent] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = sent ? L('ui.store.community.pending') : preview ? L('ui.store.publish.preview') : item ? L('ui.store.community.newVersion') : L('ui.store.community.publish')
  const review = (): void => {
    if (!data) return
    setError('')
    try {
      setPreview({ slug: item?.slug, kind: data.kind, lang: language, category, data: publicData(data) })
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
    <Modal key={data ? title : 'picker'} title={title} onClose={onClose} className="lj-publish">
      {sent ? (
        <>
          <p>{L('ui.store.publish.sent', { version: sent })}</p>
          <footer className="modal__foot"><button className="btn btn--primary" onClick={onMine}>{L('ui.store.community.mine')}</button></footer>
        </>
      ) : preview ? (
        <Preview submission={preview} busy={busy} back={() => { setError(''); setPreview(undefined) }} send={() => void send()} />
      ) : !data ? (
        <Picker item={item} choose={(copy) => { setError(''); setData(copy) }} />
      ) : (
        <form className="lj-form" onSubmit={(e) => { e.preventDefault(); review() }}>
          <p>{L('ui.store.publish.copy')}</p>
          <Field label={L('ui.store.publish.title')} value={data.title} max={60} change={(title) => setData({ ...data, title })} />
          <Field label={L('ui.store.publish.headline')} value={data.headline} max={90} change={(headline) => setData({ ...data, headline })} />
          <Field label={L('ui.store.publish.pitch')} value={data.pitch} rows={2} max={240} change={(pitch) => setData({ ...data, pitch })} />
          <Field label={L('ui.store.publish.about')} value={data.about} rows={4} max={1200} change={(about) => setData({ ...data, about })} />
          <div className="lj-selects">
            <label className="field"><span className="field__label">{L('ui.store.publish.category')}</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as StoreCategory)}>
                {STORE_CATEGORIES.map((c) => <option key={c} value={c}>{L(categories[c])}</option>)}
              </select>
            </label>
            <label className="field"><span className="field__label">{L('ui.store.publish.tint')}</span>
              <select value={data.tint} onChange={(e) => setData({ ...data, tint: e.target.value as StoreTint })}>
                {STORE_TINTS.map((t) => <option key={t} value={t}>{L(tints[t])}</option>)}
              </select>
            </label>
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
            <button type="button" className="btn" onClick={() => { setError(''); setData(undefined) }}>{L('ui.store.publish.chooseAgain')}</button>
            <button type="submit" className="btn btn--primary">{L('ui.store.publish.preview')}</button>
          </footer>
        </form>
      )}
      {error && <p role="alert" className="field__error">{error}</p>}
    </Modal>
  )
}

function Picker({ item, choose }: { item?: StorePublication; choose: (data: StoreItemData) => void }): ReactNode {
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
      <p>{!agents.length ? L('ui.store.publish.noAgents') : item?.kind === 'agent' ? L('ui.store.publish.pickOne') : item?.kind === 'team' ? L('ui.store.publish.pickTeam') : L('ui.store.publish.pick')}</p>
      <div>
        {agents.map((a) => (
          <label key={a.id} className="lj-line">
            <input type="checkbox" checked={picked.includes(a.id)} disabled={!picked.includes(a.id) && picked.length >= (item?.kind === 'agent' ? 1 : 8)}
              onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((id) => id !== a.id))} />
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
      <footer className="modal__foot"><button className="btn btn--primary" disabled={!ready} onClick={next}>{L('ui.store.publish.next')}</button></footer>
    </div>
  )
}

function Field({ label, value, max, rows, optional, change }: { label: string; value: string; max: number; rows?: number; optional?: boolean; change: (s: string) => void }): ReactNode {
  const props = { required: !optional, maxLength: max, value, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value) }
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {rows ? <textarea {...props} rows={rows} /> : <input type="text" {...props} />}
      {value.length > max && <span className="field__error">{L('ui.store.publish.max', { max })}</span>}
    </label>
  )
}

function AgentFields({ agent: a, update }: { agent: StoreAgentData; update: (patch: Partial<StoreAgentData>) => void }): ReactNode {
  return (
    <section className="lj-publication">
      <strong>{a.name} · @{a.handle}</strong>
      <Field label={L('ui.store.publish.role')} value={a.role} max={60} change={(role) => update({ role })} />
      <Field label={L('ui.store.publish.does')} value={a.does} max={300} rows={2} change={(does) => update({ does })} />
      <Field label={L('ui.store.publish.keeps')} value={a.keeps} max={80} optional change={(keeps) => update({ keeps })} />
      <Field label={L('ui.store.publish.tasks')} value={a.tasks.join('\n')} rows={3} max={1805} optional change={(text) => update({ tasks: text.split('\n') })} />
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

function Preview({ submission, busy, back, send }: { submission: StoreSubmission; busy: boolean; back: () => void; send: () => void }): ReactNode {
  const { data: d, category, lang } = submission
  const flags = checkItem(d)
  const secret = flags.some((f) => f.kind === 'secret')
  return (
    <div className="lj-form lj-preview">
      <p>{L('ui.store.publish.check')}</p>
      {!!flags.length && <div className="lj-warnings" role="alert">{flags.map((f, i) => <p key={i}>{f.text}</p>)}</div>}
      <div className={`lj-cover lj-t-${d.tint}`}>
        <b>{d.title} · {L(categories[category])} · {langName(lang)}</b>
        <h2>{d.headline}</h2>
        <p>{d.pitch}</p>
        <p>{d.about}</p>
      </div>
      {d.channel && <p>#{d.channel.name} · {d.channel.topic}</p>}
      {d.steps.map((s, i) => <p key={i}>{s.when} @{s.agent} · {s.title} · {s.text}</p>)}
      {d.agents.map((a) => (
        <section className="lj-publication" key={a.handle}>
          <strong>{a.name} · @{a.handle} · {a.role}</strong>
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
      <footer className="modal__foot">
        <button className="btn" disabled={busy} onClick={back}>{L('ui.store.publish.edit')}</button>
        <button className="btn btn--primary" disabled={busy || secret} onClick={send}>{L('ui.store.publish.submit')}</button>
      </footer>
    </div>
  )
}
