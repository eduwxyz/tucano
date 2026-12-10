// Settings › Connections › Traces: where the agents' traces go, from the screen, to any OTLP backend.
// The examples only fill the address. The headers go to the core and never come back.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { TracesTest, TracesView } from '../../../shared/types'
import { loadTraces, saveTraces, testTraces } from '../store'
import { message } from './Invite'
import { Card, Toggle } from './Pages'
import { Icon } from './ui'

// Each one's documented base address: /v1/traces goes after it.
const examples = (): { label: string; url: string }[] => [
  { label: 'Langfuse', url: 'https://cloud.langfuse.com/api/public/otel' },
  { label: 'Grafana Cloud', url: 'https://otlp-gateway-prod-us-east-0.grafana.net/otlp' },
  { label: L('ui.traces.localCollector'), url: 'http://localhost:4318' }
]

type Said = { ok: boolean; text: string }

const tested = (r: TracesTest): Said =>
  r.ok
    ? { ok: true, text: L('ui.traces.backendTookTheTestTrace') }
    : r.status
      ? { ok: false, text: r.status === 401 || r.status === 403 ? L('ui.traces.backendRefusedItHttpStatus', { status: r.status }) : L('ui.traces.backendAnsweredHttpStatus', { status: r.status }) }
      : { ok: false, text: L('ui.traces.couldntReachThatAddress') }

export function TracesPane(): ReactNode {
  const [view, setView] = useState<TracesView | null>(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    let live = true
    loadTraces().then(
      (v) => live && setView(v),
      (e: unknown) => live && setFailed(message(e))
    )
    return () => void (live = false)
  }, [])

  const lead = L('ui.traces.sendTracesOfTheAgentsWork')
  if (!view) return <Card title="Traces" lead={lead}>{failed ? <p className="hint hint--warn">{failed}</p> : <p className="hint">{L('ui.traces.opening')}</p>}</Card>
  if (view.fromEnv)
    return (
      <Card title="Traces" lead={lead}>
        <div className="traces">
          <p>
            <strong>{L('ui.traces.configuredByTheServersEnvironment')}</strong>: {view.fromEnv}
          </p>
          <p className="hint">{L('ui.traces.serversOtelVariablesDecide')}</p>
        </div>
      </Card>
    )
  return <TracesForm view={view} onSaved={setView} lead={lead} />
}

function TracesForm({ view, onSaved, lead }: { view: TracesView; onSaved: (v: TracesView) => void; lead: string }): ReactNode {
  const [on, setOn] = useState(view.on)
  const [endpoint, setEndpoint] = useState(view.endpoint)
  const [headers, setHeaders] = useState('')
  const [text, setText] = useState(view.text)
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [said, setSaid] = useState<Said | null>(null) // the last save's or test's outcome
  // A change to the form: what the last save or test said was about something else.
  const changed =
    <T,>(set: (v: T) => void) =>
    (v: T): void => {
      setSaid(null)
      set(v)
    }

  async function run(what: 'save' | 'test', work: () => Promise<Said | null>): Promise<void> {
    setBusy(what)
    setSaid(null)
    try {
      setSaid(await work())
    } catch (e) {
      setSaid({ ok: false, text: message(e) })
    } finally {
      setBusy(null)
    }
  }
  const save = (remove = false): Promise<void> =>
    run('save', async () => {
      const saved = await saveTraces({ on, endpoint: endpoint.trim(), text, ...(remove ? { headers: null } : headers.trim() ? { headers } : {}) })
      setText(saved.text)
      setHeaders('')
      onSaved(saved)
      return text && !saved.text ? { ok: false, text: L('ui.traces.textStayedOffBecauseTheAddress') } : null
    })
  const test = (): Promise<void> => run('test', async () => tested(await testTraces({ endpoint: endpoint.trim(), ...(headers.trim() ? { headers } : {}) })))

  return (
    <Card title="Traces" lead={lead}>
      <div className="traces">
        <div className="traces__row">
          <span className="grow">
            <strong>{L('ui.traces.sendTraces')}</strong>
            <span className="hint">{L('ui.traces.oneTracePerAgentReplyWith')}</span>
          </span>
          <Toggle on={on} onChange={changed(setOn)} label={L('ui.traces.sendTraces')} />
        </div>
        <div className="endpoint__presets">
          {examples().map((x) => (
            <button key={x.label} type="button" className={`chip ${endpoint === x.url ? 'is-on' : ''}`} onClick={() => changed(setEndpoint)(x.url)}>
              {x.label}
            </button>
          ))}
        </div>
        <label className="field">
          <span className="field__label">{L('ui.traces.address')}</span>
          <input value={endpoint} spellCheck={false} placeholder="https://otel.example.com" onChange={(e) => changed(setEndpoint)(e.target.value)} />
          <span className="hint">{L('ui.traces.baseAddressYourBackendGives')}</span>
        </label>
        <label className="field">
          <span className="field__label">{L('ui.traces.headers')}</span>
          <textarea rows={2} value={headers} autoComplete="off" spellCheck={false} placeholder={view.headers ? L('ui.traces.savedTypeToReplaceThem') : 'Authorization: Basic …'} onChange={(e) => changed(setHeaders)(e.target.value)} />
          <span className="hint">{L('ui.traces.onePerLineAsYourBackendShows')}</span>
        </label>
        {view.headers && (
          <button type="button" className="text-btn traces__remove" disabled={busy !== null} onClick={() => void save(true)}>
            {L('ui.traces.removeTheSavedHeaders')}
          </button>
        )}
        <div className="traces__row">
          <span className="grow">
            <strong>{L('ui.traces.sendTheConversationText')}</strong>
            <span className="hint">
              {L('ui.traces.eachAgentsRequestAndFinal')}
            </span>
          </span>
          <Toggle on={text} onChange={changed(setText)} label={L('ui.traces.sendTheConversationText')} />
        </div>
        <p className="hint traces__what">
          {text
            ? L('ui.traces.goesAgentTimeToolsTokens')
            : L('ui.traces.goesAgentTimeToolsTokens2')}
        </p>
        {said &&
          (said.ok ? (
            <p className="note note--ok">
              <Icon name="check" size={14} /> {said.text}
            </p>
          ) : (
            <p className="hint hint--warn">{said.text}</p>
          ))}
        <div className="endpoint__actions">
          <button type="button" className="btn btn--primary btn--sm" disabled={busy !== null} onClick={() => void save()}>
            {busy === 'save' ? L('ui.traces.saving') : L('ui.traces.save')}
          </button>
          <button type="button" className="btn btn--sm" disabled={!endpoint.trim() || busy !== null} onClick={() => void test()}>
            {busy === 'test' ? L('ui.traces.testing') : L('ui.traces.testConnection')}
          </button>
        </div>
      </div>
    </Card>
  )
}
