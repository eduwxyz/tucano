// The harnesses agents run on (Claude Code, Codex, OpenCode, Pi), each used
// as the person set it up: their plan, their company's gateway or the
// providers they have logins for. Here they pick which ones the agents use,
// test them, and pick models from what each harness offers.
import { L, lang } from '../../../shared/lang'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import {
  ACCOUNT_ENGINES,
  accountsOn,
  addAccount,
  ENGINES,
  ENGINE_IDS,
  loginAccount,
  renameAccount,
  removeAccount,
  MODELS,
  startsPicked,
  codexValue,
  customModel,
  engineModels,
  harnessMcps,
  importHarnessMcp,
  installEngine,
  loginEngine,
  modelInfo,
  navigate,
  openExternal,
  probeEndpoint,
  rememberModels,
  setEndpoint,
  setTab,
  showLogin,
  testEngine,
  updateSettings,
  useStore,
  type Account,
  type AccountEngine,
  type Agent,
  type EngineId,
  type EngineStatus,
  type HarnessMcp,
  type Settings
} from '../store'
import { ownClick } from '../repeat-click'
import { Icon } from './ui'
import { primaryAccountOf } from '../../../shared/primary-login'
import { EngineProblem } from './EngineProblem'
import { Select } from './Select'

// The harnesses agents may run on now: picked (or all, if never picked), ready, and runnable.
export const usableEngines = (s: Settings): EngineId[] => ENGINE_IDS.filter((e) => s.engines[e].loggedIn)
// Some harness in use goes through a gateway: Jev and Telegram would send data around it.
export const onGateway = (s: Settings): boolean => usableEngines(s).some((e) => s.engines[e].route === 'gateway')

// ---------- models ----------

export interface ModelOption {
  value: string // a listed model's id, or "<engine>:<name>"
  label: string
  hint?: string
}

// A model list asked once per harness and route (and again after "Verificar de novo").
type Listed = { models: string[]; labels?: Record<string, { label: string; hint?: string }>; error?: string }
const lists = new Map<string, Promise<Listed>>()
const listListeners = new Set<() => void>()

// Refresh Models changed the core's lists: drop what the pickers cached and make mounted ones ask
// again. The label they read comes from a new recheck, not from a class or a data attribute.
export function forgetEngineModels(): void {
  lists.clear()
  for (const notify of [...listListeners]) notify()
}

// What a harness offers: the app's list on Claude's plan; Codex's own catalog (newest first);
// what OpenCode or Pi list; what the gateway lists.
export function useEngineModels(engine: EngineId | undefined): { options: ModelOption[]; loading: boolean; error?: string } {
  const st = useStore((s) => (engine ? s.settings.engines[engine] : undefined))
  const plan = !!engine && (engine === 'claude' || engine === 'codex') && st?.route !== 'gateway'
  const fixed = plan && engine === 'claude'
  const id = engine && st?.installed && !fixed ? `${engine}|${st.route}|${st.gateway ?? ''}|${st.account ?? ''}` : ''
  const [got, setGot] = useState<({ id: string } & Listed) | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const changed = (): void => {
      setGot(null)
      setVersion((v) => v + 1)
    }
    listListeners.add(changed)
    return () => { listListeners.delete(changed) }
  }, [])
  useEffect(() => {
    if (!id || !engine) return
    if (!lists.has(id)) lists.set(id, engineModels(engine).catch((e: unknown) => ({ models: [], error: String(e) })))
    let live = true
    void lists.get(id)!.then((r) => {
      // Codex's names, for wherever a model shows (an agent's page, a card).
      if (engine === 'codex' && r.labels) rememberModels(Object.entries(r.labels).map(([slug, l]) => ({ id: slug, engine, label: l.label, hint: l.hint ?? '' })))
      if (live) setGot({ id, ...r })
    })
    return () => {
      live = false
    }
  }, [id, engine, version])
  if (!engine) return { options: [], loading: false }
  const mine = got?.id === id ? got : undefined
  const app = (): ModelOption[] => MODELS.filter((m) => m.engine === engine).map((m) => ({ value: m.id, label: m.label, hint: m.hint }))
  if (fixed) return { options: app(), loading: false }
  // Codex on a plan or a key: its catalog, the app's own list until it comes (or if it can't).
  if (plan)
    return mine?.models.length
      ? { options: mine.models.map((slug) => ({ value: codexValue(slug), label: mine.labels?.[slug]?.label ?? slug, hint: (lang() === 'en' && mine.labels?.[slug]?.hint) || undefined })), loading: false }
      : { options: app(), loading: false }
  // OpenCode's free models (opencode/…-free) run on its free tier, up to its usage limit.
  const free = (m: string): string | undefined => (engine === 'opencode' && /^opencode\/.+-free$/.test(m) ? L('ui.harness.free') : undefined)
  return { options: (mine?.models ?? []).map((m) => ({ value: customModel(engine, m), label: m, hint: free(m) })), loading: !!id && !mine, error: mine?.error }
}

const OTHER = '__outro__'

// Provider of a model value: "<provider>/<model>" takes the part before "/",
// otherwise "<engine>:<name>" takes the part before ":", else a fallback group.
const providerOf = (value: string): string => {
  const parts = value.split('/')
  if (parts.length > 1) return parts[0]!
  const colon = value.split(':')
  if (colon.length > 1) return colon[0]!
  return L('ui.harness.others')
}

// The full label a picker shows for a listed model, hint included.
const modelLabel = (o: ModelOption): string => (o.hint ? `${o.label} · ${o.hint}` : o.label)

// A model to run with: the harness, then its model from the list, or another by name.
// jev adds TypeSafe's Jev (the router). Engines limits the harnesses offered.
export function ModelPicker({ value, onChange, engines, jev, 'data-ui': of }: { value: string; onChange: (v: string) => void; engines?: EngineId[]; jev?: boolean; 'data-ui'?: string }): ReactNode {
  const usable = useStore((s) => usableEngines(s.settings))
  const statuses = useStore((s) => s.settings.engines)
  const choices = (engines ?? usable).filter((e) => usable.includes(e))
  const m = value && value !== 'jev' ? modelInfo(value) : undefined
  const engine: EngineId | undefined = m && choices.includes(m.engine) ? m.engine : choices[0]
  const { options, loading, error } = useEngineModels(engine)
  const inList = options.some((o) => o.value === value)
  const [typing, setTyping] = useState(false)
  const other = value !== 'jev' && !!engine && (typing || (!!m?.id && m.engine === engine && !inList && !loading))
  const name = m && m.engine === engine && !MODELS.some((x) => x.id === value) ? m.id : ''

  // Engine/harness choices for the first pick.
  const engineOptions = useMemo(
    () => [...choices.map((e) => ({ value: e, label: ENGINES[e].label })), ...(jev ? [{ value: 'jev', label: 'TypeSafe · Jev' }] : [])],
    [choices, jev]
  )
  // The models, grouped by provider (part before "/", or before ":") when there's more than one;
  // "Other model…" last either way.
  const modelChoices = useMemo((): { groups?: Record<string, Record<string, string>>; options?: { value: string; label: string }[] } => {
    const otherOne = { value: OTHER, label: L('ui.harness.otherModel') }
    const byProvider: Record<string, Record<string, string>> = {}
    for (const o of options) (byProvider[providerOf(o.value)] ??= {})[o.value] = modelLabel(o)
    if (Object.keys(byProvider).length < 2) return { options: [...options.map((o) => ({ value: o.value, label: modelLabel(o) })), otherOne] }
    return { groups: { ...byProvider, [otherOne.label]: { [OTHER]: otherOne.label } } }
  }, [options])
  // The exact chosen name, for the tooltip when the trigger has to ellipsize it.
  const listed = options.find((o) => o.value === value)
  const tooltipModelName = listed ? modelLabel(listed) : other ? name : undefined

  // A harness's own card passes just that harness: it's already chosen there, so no select.
  const fixed = engines?.length === 1 && !jev
  if (!engine && !jev)
    return (
      <p className="hint hint--warn">
        {L('ui.harness.noClaudeCodeOrCodexReady')}{' '}
        <button className="link" onClick={() => (setTab('settings', 'modelos'), navigate({ kind: 'settings' }))}>
          {L('ui.harness.setUp')}
        </button>
      </p>
    )
  return (
    <div className="model-picker" data-ui-of={of}>
      {!fixed && (
        <Select
          data-ui={of}
          value={value === 'jev' ? 'jev' : engine}
          onChange={(v) => {
            setTyping(false)
            const vv = v ?? ''
            // On a plan, the harness's first model; otherwise the person picks from its list.
            const plan = vv !== 'jev' && statuses[vv as EngineId].route === 'plan' ? MODELS.find((x) => x.engine === vv) : undefined
            onChange(vv === 'jev' ? 'jev' : (plan?.id ?? customModel(vv as EngineId, '')))
          }}
          options={engineOptions}
        />
      )}
      {value !== 'jev' && engine && (
        <>
          <Select
            data-ui={of}
            className="grow"
            value={other ? OTHER : inList ? value : null}
            tooltip={tooltipModelName || undefined}
            searchable
            {...modelChoices}
            placeholder={loading ? L('ui.harness.fetchingTheModels') : options.length ? L('ui.harness.pickAModel') : L('ui.harness.noListUseOtherModel')}
            onChange={(v) => {
              if (v === OTHER) {
                setTyping(true)
                onChange(customModel(engine, name))
                return
              }
              setTyping(false)
              onChange(v ?? '')
            }}
          />
          {other && (
            <input className="model-name grow" autoFocus={typing && !name} value={name} spellCheck={false} placeholder={L('ui.harness.exactModelName')} onChange={(e) => onChange(customModel(engine, e.target.value))} />
          )}
        </>
      )}
      {error && other && <span className="hint">{L('ui.harness.couldntGetTheList')}: {error}</span>}
    </div>
  )
}

// ---------- the harnesses ----------

const ROUTE = (): Record<NonNullable<EngineStatus['route']>, { label: string; tone: string }> => ({
  plan: { label: L('ui.harness.plan'), tone: 'tag--ok' },
  gateway: { label: 'gateway', tone: 'tag--ok' },
  apikey: { label: L('ui.harness.apiKey'), tone: 'tag--warn' },
  providers: { label: L('ui.harness.providers'), tone: 'tag--ok' },
  endpoint: { label: 'endpoint', tone: 'tag--ok' }
})

// Every harness, with what was found in its own setup, a box to use it or not, and a test.
export function HarnessList(): ReactNode {
  const engines = useStore((s) => s.settings.engines)
  const chosen = useStore((s) => s.settings.harnesses)
  // A saved pick whose check says it is not installed has no active checkbox to turn it off. Before
  // the check finishes, installed:false means unknown, so keep every pick until the statuses settle.
  useEffect(() => {
    if (!chosen || ENGINE_IDS.some((e) => engines[e].checking)) return
    const keep = chosen.filter((e) => engines[e].installed)
    if (keep.length !== chosen.length) updateSettings({ harnesses: keep })
  }, [chosen, engines])
  // Unpicked: the ones ready to run. Picking one off keeps the rest as they are.
  const picked = (e: EngineId): boolean => (chosen ? chosen.includes(e) : startsPicked(engines[e]))
  const toggle = (e: EngineId): void => {
    const now = ENGINE_IDS.filter(picked)
    updateSettings({ harnesses: now.includes(e) ? now.filter((x) => x !== e) : [...now, e] })
  }
  return (
    <div className="harnesses">
      {(['endpoint', ...ENGINE_IDS.filter((x) => x !== 'endpoint')] as EngineId[]).map((e) =>
        e === 'endpoint' ? <EndpointRow key={e} st={engines[e]} picked={picked(e)} toggle={() => toggle(e)} /> : <HarnessRow key={e} engine={e} st={engines[e]} picked={picked(e)} toggle={() => toggle(e)} />
      )}
    </div>
  )
}

function HarnessRow({ engine, st, picked, toggle }: { engine: EngineId; st: EngineStatus; picked: boolean; toggle: () => void }): ReactNode {
  const [testing, setTesting] = useState(false)
  const checkId = useId()
  const [model, setModel] = useState('')
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  // No terminal could be opened: the command, for the person to run.
  const [manual, setManual] = useState<string | null>(null)
  // The install: started in a terminal, or blocked on Node.js for an npm package.
  const [install, setInstall] = useState<'started' | 'node' | null>(null)
  const windows = useStore((s) => s.platform === 'windows')
  const ready = st.loggedIn
  const found = st.installed && !!st.route // what its setup says, picked or not

  async function test(): Promise<void> {
    setResult(null)
    try {
      setResult(await testEngine(model))
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div className={`harness ${picked ? 'is-picked' : ''} ${st.soon ? 'is-soon' : ''}`}>
      <div className="harness__head">
        <button id={checkId} className={`harness__check ${picked ? 'is-on' : ''}`} disabled={!!st.soon || !st.installed} onClick={toggle} aria-label={L('ui.harness.useLabel', { label: ENGINES[engine].label })}>
          {picked && <Icon name="check" size={12} />}
        </button>
        {/* The name is the check's label: a click on it is a click on the check, disabled when it is. */}
        <label className="grow harness__name" htmlFor={checkId}>
          <strong>{ENGINES[engine].label}</strong>
          <span className="harness__account">
            {st.checking ? L('ui.harness.checking') : !st.installed ? L('ui.harness.notInstalled') : st.account ?? (st.loggedIn ? L('ui.harness.ready') : L('ui.harness.notSignedIn'))}
          </span>
        </label>
        {st.soon ? (
          <span className="tag">{L('ui.harness.comingSoon')}</span>
        ) : found && st.route ? (
          <span className={`tag ${ROUTE()[st.route].tone}`}>{ROUTE()[st.route].label}</span>
        ) : st.installed ? (
          <span className="tag tag--warn">{st.noModels ? L('ui.harness.noModels') : L('ui.harness.notSignedIn2')}</span>
        ) : null}
        {/* A harness that signs in to providers lists models already (OpenCode 2 its free ones, with no
            sign-in), so Entrar never shows: this adds one more, OpenCode Go or a key of the person's. */}
        {st.installed && st.route === 'providers' && !st.soon && (
          <button className="btn btn--sm" title={L('ui.harness.opensATerminalWithLogin', { login: ENGINES[engine].login })} onClick={() => void loginEngine(engine).then((r) => setManual(r.opened ? null : r.command))}>
            {L('ui.harness.addAProvider')}
          </button>
        )}
        {picked && ready && (
          <button className="btn btn--sm" onClick={() => setTesting(!testing)}>
            {L('ui.harness.test')}
          </button>
        )}
        {!st.installed && !st.soon && (
          <button
            className="btn btn--sm btn--primary"
            title={L('ui.harness.opensATerminalThatInstalls')}
            onClick={() => void installEngine(engine).then((r) => setInstall(r.needsNode ? 'node' : r.opened ? 'started' : null))}
          >
            {L('ui.harness.install')}
          </button>
        )}
        {st.installed && !st.loggedIn && !st.soon && (
          <button
            className="btn btn--sm btn--primary"
            title={L('ui.harness.opensATerminalWithLogin', { login: ENGINES[engine].login })}
            onClick={() => void loginEngine(engine).then((r) => setManual(r.opened ? null : r.command))}
          >
            {L('ui.harness.signIn')}
          </button>
        )}
      </div>
      {manual && (!st.loggedIn || st.route === 'providers') && (
        <div className="harness__body">
          <span className="hint">{L('ui.harness.terminalCouldntBeOpenedFrom')}</span>
          <code className="harness__cmd">{manual}</code>
        </div>
      )}
      {!st.installed && install === 'started' && <p className="hint harness__body">{L('ui.harness.finishInstallingInTheTerminal')}</p>}
      {!st.installed && install === 'node' && (
        <p className="hint hint--warn harness__body">
          {L('ui.harness.labelNeedsNodeJsInstallNode', { label: ENGINES[engine].label })}{' '}
          <button className="btn btn--ghost btn--sm" onClick={() => openExternal('https://nodejs.org/')}>
            {L('ui.harness.getNodeJs')}
          </button>
        </p>
      )}
      {!st.installed && (
        <div className="harness__body">
          {/* npm.cmd: PowerShell blocks npm's .ps1 on a fresh Windows (scripts disabled). */}
          <span className="hint">{windows ? L('ui.harness.orPasteInPowershell') : L('ui.harness.orPasteInATerminal')}</span>
          <code className="harness__cmd">{windows ? (ENGINES[engine].windows ?? ENGINES[engine].install).replace(/^npm /, 'npm.cmd ') : ENGINES[engine].install}</code>
        </div>
      )}
      {st.warning && <p className="hint hint--warn harness__body">{st.warning}</p>}
      {st.route === 'gateway' && picked && <p className="hint harness__body">{L('ui.harness.agentsUseThisSameGateway', { label: ENGINES[engine].label })}</p>}
      {st.soon && st.installed && <p className="hint harness__body">{L('ui.harness.yourSetupWasFoundTucanoDoesnt', { label: ENGINES[engine].label })}</p>}
      {testing && (
        <div className="harness__body">
          <div className="harness__test">
            <ModelPicker value={model} onChange={setModel} engines={[engine]} />
            <button className="btn btn--primary btn--sm" disabled={!modelInfo(model)?.id} onClick={() => void test()}>
              {L('ui.harness.sendATest')}
            </button>
          </div>
          {result &&
            (result.ok ? (
              <p className="note note--ok">
                <Icon name="check" size={14} /> {`${L('ui.harness.working')} ${result.message}`}
              </p>
            ) : (
              <EngineProblem engine={engine} message={result.message} onSignIn={() => void loginEngine(engine).then((r) => setManual(r.opened ? null : r.command))} onRetry={() => void test()} />
            ))}
        </div>
      )}
    </div>
  )
}

// Shortcuts for the address: a provider's, or a local server's on its usual port. A provider that
// people meet here for the first time says where its key comes from and which model to pick.
type EndpointPreset = { label: string; url: string; note?: () => ReactNode }
const ENDPOINT_PRESETS: EndpointPreset[] = [
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  {
    label: 'Maritaca',
    url: 'https://chat.maritaca.ai/api',
    note: () => (
      <>
        {L('ui.harness.brazilianModelsByMaritaca')}
        <button type="button" className="link" onClick={() => openExternal('https://plataforma.maritaca.ai/')}>
          plataforma.maritaca.ai
        </button>
        {L('ui.harness.apiKeysForAgentsUseS5S5Br')}
      </>
    )
  },
  { label: 'Ollama', url: 'http://localhost:11434/v1' },
  { label: 'LM Studio', url: 'http://localhost:1234/v1' }
]

// An address in OpenAI's format, with no harness to install: OpenRouter, OmniRoute, Ollama, LM Studio,
// vLLM, a company's proxy. The address and the key, tried before saving (what it lists comes back), and
// the models the agents may use, picked from that list. The key goes to the core and never comes back.
function EndpointRow({ st, picked, toggle }: { st: EngineStatus; picked: boolean; toggle: () => void }): ReactNode {
  const saved = useStore((s) => s.settings.endpoint)
  const checkId = useId()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(saved?.baseUrl ?? '')
  const [key, setKey] = useState('')
  const [listed, setListed] = useState<string[] | null>(null)
  const [chosen, setChosen] = useState<string[]>(saved?.models ?? [])
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState<'probe' | 'save' | null>(null)
  const [problem, setProblem] = useState('')
  const [testing, setTesting] = useState(false)
  const [model, setModel] = useState('')
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  async function probe(): Promise<void> {
    setBusy('probe')
    setProblem('')
    try {
      const r = await probeEndpoint(url, key || undefined)
      if (r.error) setProblem(r.error)
      setListed(r.models)
      // What was picked before stays picked, if it's still there.
      setChosen((c) => c.filter((m) => r.models.includes(m)))
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  async function save(): Promise<void> {
    setBusy('save')
    setProblem('')
    try {
      await setEndpoint(url, chosen, key ? key : undefined)
      setKey('')
      setOpen(false)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const shown = (listed ?? []).filter((m) => m.toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 300)
  const flip = (m: string): void => setChosen((c) => (c.includes(m) ? c.filter((x) => x !== m) : [...c, m]))
  const note = ENDPOINT_PRESETS.find((p) => p.url === url.trim().replace(/\/+$/, ''))?.note

  return (
    <div className={`harness ${picked ? 'is-picked' : ''}`}>
      <div className="harness__head">
        <button id={checkId} className={`harness__check ${picked ? 'is-on' : ''}`} disabled={!st.installed} onClick={toggle} aria-label={L('ui.harness.useTheEndpoint')}>
          {picked && <Icon name="check" size={12} />}
        </button>
        <label className="grow harness__name" htmlFor={checkId}>
          <strong>{L('ui.harness.yourOwnEndpoint')}</strong>
          <span className="harness__account">{st.installed ? st.account : L('ui.harness.openrouterMaritacaOllama')}</span>
        </label>
        {st.installed && <span className="tag tag--ok">endpoint</span>}
        {picked && st.loggedIn && !open && (
          <button className="btn btn--sm" onClick={() => setTesting(!testing)}>
            {L('ui.harness.test')}
          </button>
        )}
        <button className={`btn btn--sm ${st.installed ? '' : 'btn--primary'}`} onClick={() => setOpen(!open)} aria-expanded={open}>
          {st.installed ? L('ui.harness.edit') : L('ui.harness.setUp')}
        </button>
      </div>
      {open && (
        <div className="harness__body endpoint">
          <p className="hint">
            {L('ui.harness.enterAnOpenaiCompatibleAddress')}
          </p>
          <div className="endpoint__presets">
            {ENDPOINT_PRESETS.map((p) => (
              <button key={p.label} className={`chip ${url === p.url ? 'is-on' : ''}`} onClick={() => setUrl(p.url)}>
                {p.label}
              </button>
            ))}
          </div>
          {note && <p className="hint"><span>{note()}</span></p>}
          <label className="field">
            <span className="field__label">{L('ui.harness.address')}</span>
            <input value={url} spellCheck={false} placeholder="https://openrouter.ai/api/v1" onChange={(e) => setUrl(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">{L('ui.harness.key')}</span>
            <input type="password" value={key} autoComplete="off" spellCheck={false} placeholder={saved?.hasKey ? L('ui.harness.savedTypeToReplaceIt') : L('ui.harness.optionalForALocalServer')} onChange={(e) => setKey(e.target.value)} />
          </label>
          <div className="endpoint__actions">
            <button className="btn btn--sm" disabled={!url.trim() || busy !== null} onClick={() => void probe()}>
              {busy === 'probe' ? L('ui.harness.fetching') : L('ui.harness.fetchTheModels')}
            </button>
            {saved && (
              <button className="btn btn--ghost btn--sm" disabled={busy !== null} onClick={() => void setEndpoint('', []).then(() => (setUrl(''), setListed(null), setChosen([]), setOpen(false)))}>
                {L('ui.harness.removeTheEndpoint')}
              </button>
            )}
          </div>
          {problem && <p className="hint hint--warn">{problem}</p>}
          {listed && listed.length > 0 && (
            <>
              <div className="endpoint__head">
                <span className="field__label">{L('ui.harness.modelsTheAgentsMayUseChosencount', { chosenCount: chosen.length, listedCount: listed.length })}</span>
                {listed.length > 8 && <input className="endpoint__filter" value={filter} placeholder={L('ui.harness.filter')} onChange={(e) => setFilter(e.target.value)} />}
              </div>
              <div className="endpoint__models" role="group" aria-label={L('ui.harness.models')}>
                {shown.map((m) => (
                  <label key={m} className="endpoint__model">
                    <input type="checkbox" checked={chosen.includes(m)} onChange={() => flip(m)} />
                    <span>{m}</span>
                  </label>
                ))}
              </div>
              <p className="hint">{L('ui.harness.modelMustSupportToolCalls')}</p>
            </>
          )}
          <div className="endpoint__actions">
            <button className="btn btn--primary btn--sm" disabled={!url.trim() || busy !== null || (listed !== null && chosen.length === 0)} onClick={() => void save()}>
              {busy === 'save' ? L('ui.harness.saving') : L('ui.harness.save')}
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setOpen(false)}>
              {L('ui.harness.cancel')}
            </button>
          </div>
        </div>
      )}
      {testing && !open && (
        <div className="harness__body">
          <div className="harness__test">
            <ModelPicker value={model} onChange={setModel} engines={['endpoint']} />
            <button className="btn btn--primary btn--sm" disabled={!modelInfo(model)?.id} onClick={() => void testEngine(model).then(setResult, (e: unknown) => setResult({ ok: false, message: e instanceof Error ? e.message : String(e) }))}>
              {L('ui.harness.sendATest')}
            </button>
          </div>
          {result && (result.ok ? <p className="note note--ok"><Icon name="check" size={14} /> {`${L('ui.harness.working')} ${result.message}`}</p> : <p className="hint hint--warn">{result.message}</p>)}
        </div>
      )}
    </div>
  )
}

// At a gateway: this sends data outside it. Allowed, but said plainly.
export function OutsideGateway({ what }: { what: string }): ReactNode {
  return (
    <p className="hint hint--warn">
      <Icon name="shield" size={13} /> {L('ui.harness.outsideTheGateway')} {what} {L('ui.harness.onlyTurnItOnIfYourCompany')}
    </p>
  )
}

// ---------- their MCP servers ----------

// The MCP servers already set up in the harnesses. Adding one makes it a
// connector: agents reach it through the gateway, with grants and approvals.
export function HarnessMcps({ onAdded }: { onAdded: (id: string) => void }): ReactNode {
  const connectors = useStore((s) => s.connectors.length)
  const [found, setFound] = useState<HarnessMcp[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  useEffect(() => {
    let live = true
    setFailed(false)
    void harnessMcps().then((f) => live && setFound(f), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [connectors])

  // Every one not here yet, one after another: one that fails says why on its row, and the others come.
  async function addAll(): Promise<void> {
    setBusy('*')
    setError(null)
    let failed: { key: string; message: string } | null = null
    for (const m of found ?? [])
      if (!m.added)
        try {
          await importHarnessMcp(m.key)
        } catch (err) {
          failed ??= { key: m.key, message: err instanceof Error ? err.message : String(err) }
        }
    setError(failed)
    setBusy('')
  }

  async function add(m: HarnessMcp): Promise<void> {
    setBusy(m.key)
    setError(null)
    try {
      onAdded(await importHarnessMcp(m.key))
    } catch (err) {
      setError({ key: m.key, message: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy('')
    }
  }

  if (!found && failed) return <p className="hint hint--warn">{L('ui.harness.couldntLookForMcpServers')}</p>
  if (!found) return <p className="muted">{L('ui.harness.lookingForMcpServers')}</p>
  if (!found.length) return <p className="muted">{L('ui.harness.noMcpServersFound', { button: L('ui.connectors.yourOwn') })}</p>
  const left = found.filter((m) => !m.added).length
  return (
    <section className="card from-harness">
      <div className="from-harness__head">
        <strong>{L('ui.harness.inClaudeCodeCodexAndOthers')}</strong>
        <span className="muted small">{L('ui.harness.mcpServersYouAlreadySetUp')}</span>
        {left > 1 && (
          <button className="btn btn--sm from-harness__all" disabled={!!busy} onClick={() => void addAll()}>
            {busy === '*' ? L('ui.harness.adding') : L('ui.harness.addAllN', { n: left })}
          </button>
        )}
      </div>
      {found.map((m) => (
        <div key={m.key} className="from-harness__row">
          <span className="connector__icon">
            <Icon name={m.kind === 'stdio' ? 'terminal' : 'globe'} />
          </span>
          <span className="grow">
            <strong>{m.name}</strong>
            <span className="muted small mono truncate">{m.address}</span>
            {m.missing && !m.added && <span className="hint hint--warn">{L('ui.harness.usesHeadersTucanoDoesntSend')} ({m.missing.join(', ')}){L('ui.harness.itMayNotConnect')}</span>}
            {error?.key === m.key && <span className="hint hint--warn">{error.message}</span>}
          </span>
          {m.harnesses.map((e) => (
            <span key={e} className="tag">
              {ENGINES[e].label}
            </span>
          ))}
          {m.added ? (
            <span className="tag tag--ok">{L('ui.harness.added')}</span>
          ) : (
            <button className="btn btn--sm" disabled={!!busy} onClick={() => void add(m)}>
              {busy === m.key ? L('ui.harness.adding') : L('ui.harness.add')}
            </button>
          )}
        </div>
      ))}
    </section>
  )
}

// More logins of Claude Code, Codex and Antigravity (that one on a Mac): a work account beside a
// personal one. Each lives in a folder of its own and is signed into through the CLI, in a terminal;
// an agent picks one on its page.
export function AccountsCard(): ReactNode {
  const accounts = useStore((s) => s.settings.accounts ?? [])
  const agents = useStore((s) => s.agents)
  const engines = useStore((s) => s.settings.engines)
  const settings = useStore((s) => s.settings)
  const os = useStore((s) => s.platform)
  // The primary login of a harness: its replies go there first, and the other logins follow in order when it runs out.
  const setPrimary = (engine: AccountEngine, id: string): void => {
    const next: Partial<Record<AccountEngine, string>> = { ...(settings.primaryAccounts ?? {}) }
    if (id) next[engine] = id
    else delete next[engine]
    updateSettings({ primaryAccounts: next })
  }
  const [engine, setEngine] = useState<AccountEngine>('claude')
  const [name, setName] = useState('')
  const [manual, setManual] = useState<Record<string, string>>({})
  const [removing, setRemoving] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const startRename = (a: Account): void => {
    setRemoving(null)
    setEditing(a.id)
    setEditName(a.name)
  }
  const saveRename = async (a: Account): Promise<void> => {
    const next = editName.trim()
    if (!next) return
    if (next !== a.name) await renameAccount(a.id, next)
    setEditing(null)
  }
  const signIn = async (id: string): Promise<void> => {
    const r = await loginAccount(id)
    if (r.screen) showLogin(r.screen)
    else if (!r.opened) setManual((m) => ({ ...m, [id]: r.command }))
    else setManual((m) => ({ ...m, [id]: '' }))
  }
  const add = async (): Promise<void> => {
    const a = await addAccount(engine, name)
    setName('')
    await signIn(a.id)
  }
  const pinnedTo = (id: string): string[] =>
    agents
      .filter((ag) => !ag.archived && (ag.accountId === id || ag.fallbackAccountId === id || ag.moreReserves?.some((r) => r.accountId === id)))
      .map((ag) => ag.name)
  return (
    <div className="accounts">
      {accounts.map((a: Account) => {
        const pinned = pinnedTo(a.id)
        const isEditing = editing === a.id
        return (
          <div key={a.id} className="key-row">
            <Icon name="user" />
            <div className="grow">
              {isEditing ? (
                <input
                  type="text"
                  className="accounts__rename-input"
                  value={editName}
                  autoFocus
                  aria-label={L('ui.harness.rename')}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveRename(a)
                    if (e.key === 'Escape') setEditing(null)
                  }}
                />
              ) : (
                <strong>{a.name}</strong>
              )}
              <p className="muted small">
                {ENGINES[a.engine].label} · {a.loggedIn ? (a.detail ?? L('ui.harness.ready2')) : L('ui.harness.notSignedIn')}
                {pinned.length > 0 && ` · ${L('ui.harness.usedByNames', { names: pinned.join(', ') })}`}
              </p>
              {manual[a.id] && !a.loggedIn && (
                <>
                  <span className="hint">{L('ui.harness.terminalCouldntBeOpenedFrom')}</span>
                  <code className="harness__cmd">{manual[a.id]}</code>
                </>
              )}
            </div>
            {isEditing ? (
              <>
                <button className="btn btn--sm btn--primary" disabled={!editName.trim()} onClick={() => void saveRename(a)}>
                  {L('ui.harness.save')}
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => setEditing(null)}>
                  {L('ui.harness.cancel')}
                </button>
              </>
            ) : (
              <>
                {!a.loggedIn && (
                  <button className="btn btn--sm btn--primary" onClick={() => void signIn(a.id)}>
                    {L('ui.harness.signIn')}
                  </button>
                )}
                {a.engine === 'grok' ? (
                  <span className="muted small">{L('ui.harness.deviceSignIn')}</span>
                ) : primaryAccountOf(settings, a.engine) === a.id ? (
                  <>
                    <span className="muted small">{L('ui.harness.primary')}</span>
                    <button className="btn btn--ghost btn--sm" onClick={() => setPrimary(a.engine, '')}>
                      {L('ui.harness.unsetAsPrimary')}
                    </button>
                  </>
                ) : (
                  <button className="btn btn--ghost btn--sm" disabled={!a.loggedIn} onClick={() => setPrimary(a.engine, a.id)}>
                    {L('ui.harness.setAsPrimary')}
                  </button>
                )}
                <button className="btn btn--ghost btn--sm" onClick={() => startRename(a)}>
                  {L('ui.harness.rename')}
                </button>
                {removing === a.id ? (
                  <button className="btn btn--sm btn--danger" onClick={ownClick(() => void removeAccount(a.id).then(() => setRemoving(null)))}>
                    {L('ui.harness.removeIt')}
                  </button>
                ) : (
                  <button className="btn btn--ghost btn--sm" onClick={() => { setEditing(null); setRemoving(a.id) }}>
                    {L('ui.harness.remove')}
                  </button>
                )}
              </>
            )}
          </div>
        )
      })}
      <div className="row row--center accounts__add">
        <Select
          value={engine}
          onChange={(v) => { if (v) void setEngine(v as AccountEngine) }}
          options={ACCOUNT_ENGINES.filter((e) => (e === 'grok' || engines[e].installed) && accountsOn(e, os)).map((e) => ({ value: e, label: ENGINES[e].label }))}
          placeholder={L('ui.harness.engine')}
        />
        <input className="grow" placeholder={L('ui.harness.accountNameEGWork')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
        <button className="btn btn--sm" disabled={engine !== 'grok' && !engines[engine].installed} onClick={() => void add()}>
          {L('ui.harness.addAndSignIn')}

        </button>
      </div>
      {engine === 'antigravity' && (
        <p className="hint">
          {L('ui.harness.signingInOpensAntigravity')}
        </p>
      )}
      {engine === 'grok' && (
        <p className="hint">
          {L('ui.harness.grokSignsInWithAnXaiDevice')}
        </p>
      )}
      {removing && (
        <p className="hint hint--warn">
          {L('ui.harness.itsAgentsGoBackToLabelSUsual', { label: ENGINES[accounts.find((a) => a.id === removing)?.engine ?? 'claude'].label })}
        </p>
      )}
    </div>
  )
}

// Which login of its harness an agent runs on: the usual one, or one of the accounts added in Settings.
export function AccountPicker({ draft, patch }: { draft: Agent; patch: (p: Partial<Agent>) => void }): ReactNode {
  const engine = modelInfo(draft.modelId)?.engine
  const accounts = useStore((s) => (s.settings.accounts ?? []).filter((a) => a.engine === engine))
  if (!accounts.length || !engine) return null
  const value = accounts.some((a) => a.id === draft.accountId) ? draft.accountId! : ''
  const chosen = accounts.find((a) => a.id === value)
  const usualLabel = L('ui.harness.labelSUsualOne', { label: ENGINES[engine].label })
  return (
    <label className="field">
      <span className="field__label">{L('ui.harness.account')}</span>
      <Select
        value={value || null}
        onChange={(v) => patch({ accountId: v || undefined })}
        options={[
          { value: '', label: usualLabel },
          ...accounts.map((a) => ({ value: a.id, label: a.name + (a.loggedIn ? '' : L('ui.harness.notSignedIn3')) }))
        ]}
        placeholder={usualLabel}
      />
      {chosen && !chosen.loggedIn && <span className="hint hint--warn">{L('ui.harness.thisAccountIsntSignedInYet')}</span>}
    </label>
  )
}
