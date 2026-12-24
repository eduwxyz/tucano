import { useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { modelInfo, type Agent } from '../../../shared/types'
import { amAdmin, refreshModels, setAgentModels, toast, useStore } from '../store'
import { forgetEngineModels, ModelPicker } from './Harness'
import { refreshModelToasts } from '../model-refresh-toasts'
import { AgentAvatar, Icon } from './ui'

// Past this many agents the list has a search.
const SEARCHED_FROM = 8

export function AgentModelsPanel(): ReactNode {
  const agents = useStore((s) => s.agents)
  const admin = useStore(amAdmin)
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [many, setMany] = useState(false)
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const saving = useRef(false)
  const refreshingNow = useRef(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const scope = agents.filter((a) => !a.deleted && (archived || !a.archived))
  const visible = scope.filter((a) => `${a.name} ${a.handle}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  const targets = scope.filter((a) => selected.includes(a.id))
  const allVisible = visible.length > 0 && visible.every((a) => selected.includes(a.id))
  const save = async (ids: string[], value: string): Promise<boolean> => {
    if (saving.current || !admin || !ids.length || !modelInfo(value)?.id) return false
    saving.current = true
    setBusy(true)
    setError('')
    setResult('')
    try {
      const count = await setAgentModels(ids, value)
      setResult(count ? L('ui.agentModelsPanel.modelUpdatedForCountAgents', { count }) : L('ui.agentModelsPanel.agentsWereAlreadyUsingThis'))
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  const refresh = async (): Promise<void> => {
    if (refreshingNow.current) return
    refreshingNow.current = true
    setRefreshing(true)
    try {
      const result = await refreshModels()
      forgetEngineModels()
      for (const text of refreshModelToasts(result)) toast(text)
    } catch (e) {
      toast(`${L('ui.agentModelsPanel.couldntRefreshModels')} ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      refreshingNow.current = false
      setRefreshing(false)
    }
  }
  if (!admin) return null
  return (
    <section className="card agent-models" aria-label={L('ui.agentModelsPanel.agentModels')}>
      <div className="card__head">
        <h2>{L('ui.agentModelsPanel.agentModels')}</h2>
      </div>
      <div className="agent-models__top">
        <p className="muted">{L('ui.agentModelsPanel.changeEachAgentsModel')}</p>
        <button type="button" className="btn btn--sm agent-models__refresh" aria-busy={refreshing} disabled={refreshing} onClick={() => void refresh()}>
          {refreshing ? L('ui.agentModelsPanel.refreshing') : L('ui.agentModelsPanel.refreshModels')}
        </button>
      </div>
      <fieldset disabled={busy} className="agent-models__controls">
        {/* A short list needs no search. */}
        {(agents.length > SEARCHED_FROM || agents.some((a) => a.archived && !a.deleted)) && (
          <div className="agent-models__filters">
            <input type="search" aria-label={L('ui.agentModelsPanel.searchAgents')} placeholder={L('ui.agentModelsPanel.searchByNameOrHandle')} value={search} onChange={(e) => setSearch(e.target.value)} />
            <label className="row"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />{L('ui.agentModelsPanel.includeArchived')}</label>
          </div>
        )}
        <div className={`agent-models__list ${many ? 'is-picking' : ''}`}>
          {visible.map((agent) => <AgentModelRow key={agent.id} agent={agent} picking={many} selected={selected.includes(agent.id)} onSelect={() => setSelected((ids) => ids.includes(agent.id) ? ids.filter((id) => id !== agent.id) : [...ids, agent.id])} onSave={save} />)}
          {!visible.length && <p className="muted">{agents.length ? L('ui.agentModelsPanel.noAgentsFound') : L('ui.agentModelsPanel.createAnAgentToChooseIts')}</p>}
        </div>
        {/* Several at once: folded, and the boxes to tick show on the rows while it is open. */}
        <details className="more-box agent-models__many" open={many} onToggle={(e) => setMany(e.currentTarget.open)}>
          <summary>
            {L('ui.agentModelsPanel.changeSeveralAtOnce')}
            <span className="more-box__sub">{L('ui.agentModelsPanel.tickTheAgentsAndPickOneModel')}</span>
            <Icon name="caret" size={16} />
          </summary>
          <div className="agent-models__bulk">
            <div className="row row--between">
              <label className="row"><input type="checkbox" checked={allVisible} disabled={!visible.length} onChange={() => setSelected((ids) => allVisible ? ids.filter((id) => !visible.some((a) => a.id === id)) : [...new Set([...ids, ...visible.map((a) => a.id)])])} />{L('ui.agentModelsPanel.selectAllDisplayed')}</label>
              {selected.length > 0 && <button type="button" className="link" onClick={() => setSelected([])}>{L('ui.agentModelsPanel.clearSelection')}</button>}
            </div>
            <ModelPicker value={model} onChange={setModel} />
            <p className="hint">{L('ui.agentModelsPanel.switchingHarnessesUsesThe')} {L('ui.agentModelsPanel.bulkChangesIncludeSelected')}</p>
            <div className="row agent-models__bulk-foot">
              <button type="button" className="btn btn--primary btn--sm" disabled={!targets.length || !modelInfo(model)?.id} onClick={() => void save(targets.map((a) => a.id), model)}>
                {L('ui.agentModelsPanel.applyToSelectedTargetscount', { targetsCount: targets.length })}
              </button>
              <span className="muted small">{L('ui.agentModelsPanel.scopecountAgentsAvailable', { scopeCount: scope.length })}</span>
            </div>
          </div>
        </details>
      </fieldset>
      <div aria-live="polite" role="status">{busy ? L('ui.agentModelsPanel.savingModels') : result}</div>
      {error && <p className="field__error" role="alert">{error}</p>}
    </section>
  )
}

function AgentModelRow({ agent, picking, selected, onSelect, onSave }: { agent: Agent; picking: boolean; selected: boolean; onSelect: () => void; onSave: (ids: string[], model: string) => Promise<boolean> }): ReactNode {
  // Only unsaved choices live here; external updates remain visible when no edit is pending.
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? agent.modelId
  return (
    <div className="agent-models__row" role="group" aria-label={agent.name}>
      <div className="agent-models__identity">
        {picking && <input type="checkbox" aria-label={L('ui.agentModelsPanel.selectName', { name: agent.name })} checked={selected} onChange={onSelect} />}
        <AgentAvatar agent={agent} size={32} />
        <div><strong>{agent.name}</strong><div className="muted small">@{agent.handle}{agent.archived ? L('ui.agentModelsPanel.archived') : ''}{agent.kind === 'tuca' ? L('ui.agentModelsPanel.appAssistant') : ''}</div></div>
      </div>
      <div className="agent-models__choice">
        <ModelPicker value={value} onChange={setDraft} />
      </div>
      {/* Only once something changed: at rest, the row is the agent and what it runs on. */}
      {value !== agent.modelId && (
        <button type="button" className="btn btn--sm btn--primary" disabled={!modelInfo(value)?.id} onClick={async () => { if (await onSave([agent.id], value)) setDraft(null) }}>{L('ui.agentModelsPanel.save')}</button>
      )}
    </div>
  )
}
