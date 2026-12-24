import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ALL_PARTS, suggestWorkspaceCopyName, sortWorkspaces, WORKSPACE_PARTS, workspaceParts, type WorkspacePart, type WorkspaceParts } from '../../../shared/workspaces'
import { updateSettings, useStore } from '../store'
import { Modal } from './Modal'
import { Icon } from './ui'
import { WorkspacePictureModal, WorkspaceThumbnail } from './WorkspacePicture'
import { useWorkspaceList } from './Workspaces'

const PARTS = (): Record<WorkspacePart, { label: string; about: string }> => ({
  general: { label: L('ui.workspaceManager.generalSettings'), about: L('ui.workspaceManager.yourNameTheLanguageTheRouter') },
  context: { label: L('ui.workspaceManager.context'), about: L('ui.workspaceManager.sharedInstructionsIncluded') },
  wiki: { label: L('ui.workspaceManager.wiki'), about: L('ui.workspaceManager.shareTheSameWikiFolderAcross') },
  agents: { label: L('ui.workspaceManager.agents'), about: L('ui.workspaceManager.instructionsModelsComputers') },
  channels: { label: L('ui.workspaceManager.channels'), about: L('ui.workspaceManager.namesTopicsAndWhoIsInEach') },
  skills: { label: L('ui.workspaceManager.skills'), about: L('ui.workspaceManager.withoutTheAgentsThoseOfSpecific') },
  connectors: { label: L('ui.workspaceManager.connectorsAndCredentials'), about: L('ui.workspaceManager.connectorsWithTheirKeysAnd') },
  routines: { label: L('ui.workspaceManager.routines'), about: L('ui.workspaceManager.enabledOnesRunHereTooWith') }
})

// Creating and duplicating are the same: a name, and what comes along from a workspace.
type Draft = { from: { id: string; name: string }; name: string; parts: WorkspaceParts; duplicate: boolean }

// `create`: opened from the switcher's +, straight to naming the new workspace. `copy`: from a workspace's
// own window, straight to naming its copy.
export function WorkspaceManager({ onClose, create = false, copy }: { onClose: () => void; create?: boolean; copy?: string }): ReactNode {
  const { list, error: loadError } = useWorkspaceList()
  const selectedId = list?.selected
  const workspaces = sortWorkspaces(list?.workspaces)
  const onboarding = useStore((s) => s.settings.onboarding)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const api = window.tucano.workspaces
  const available = list?.workspaces.filter((w) => w.status === 'ready') ?? []
  const allPaused = available.length > 0 && available.every((w) => w.paused)
  useEffect(() => {
    if (api && !onboarding?.workspaceManagerSeen) updateSettings({ onboarding: { ...(onboarding ?? { done: true }), workspaceManagerSeen: true } })
  }, [api, onboarding])
  const newDraft = (): Draft | null => {
    const here = list?.workspaces.find((w) => w.id === list.selected)
    return here ? { from: { id: here.id, name: here.name }, name: '', parts: workspaceParts({ general: true }), duplicate: false } : null
  }
  const copyOf = (w: { id: string; name: string }): Draft => ({ from: { id: w.id, name: w.name }, name: suggestWorkspaceCopyName(w.name, (list?.workspaces ?? []).map((workspace) => workspace.name)), parts: ALL_PARTS, duplicate: true })
  // From the switcher's +, or to copy one: the form as soon as the list says which workspace it is about.
  const straight = create || !!copy
  useEffect(() => {
    if (!list || draft) return
    const from = copy && list.workspaces.find((w) => w.id === copy)
    if (from) setDraft(copyOf(from))
    else if (straight) setDraft(newDraft())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [create, copy, list])
  const perform = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError('')
    try { await action() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  const back = (): void => { if (straight) onClose(); else { setDraft(null); setError('') } }
  const close = (): void => { if (!busy) { if (draft) back(); else onClose() } }
  const save = (): Promise<void> => perform(async () => {
    if (!api || !draft || !draft.name.trim()) return
    if (!WORKSPACE_PARTS.some((p) => draft.parts[p])) return api.create(draft.name.trim())
    const id = await api.duplicate(draft.from.id, draft.name.trim(), draft.parts)
    await api.switch(id)
  })
  if (!api) return null
  if (straight && !draft) return null // waiting for the list
  if (draft) {
    const info = PARTS()
    const nothing = !WORKSPACE_PARTS.some((p) => draft.parts[p])
    const pick = (p: WorkspacePart, on: boolean): void => setDraft({ ...draft, parts: workspaceParts({ ...draft.parts, [p]: on }) })
    const title = draft.duplicate ? L('ui.workspaceManager.duplicateWorkspace') : L('ui.workspaceManager.createWorkspace')
    return <Modal usage="workspace_new" key="draft" title={title} onClose={close} className="workspace-manager">
      <div className="workspace-manager__body">
        <label className="field">
          <span className="field__label">{L('ui.workspaceManager.workspaceName')}</span>
          <input autoFocus maxLength={120} disabled={busy} value={draft.name} placeholder={L('ui.workspaceManager.eGCompanyPersonal')} onChange={(event) => setDraft({ ...draft, name: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter' && !busy && draft.name.trim()) { event.preventDefault(); void save() } }} />
        </label>
        <div className="field">
          <span className="field__label">{L('ui.workspaceManager.whatToBringFromName', { name: draft.from.name })}</span>
          <div className="workspace-manager__parts">
            {WORKSPACE_PARTS.map((p) => {
              const locked = p === 'routines' && !draft.parts.agents
              return <label key={p} className={`check workspace-manager__carry ${locked ? 'is-locked' : ''}`}>
                <input type="checkbox" checked={draft.parts[p]} disabled={busy || locked} onChange={(event) => pick(p, event.target.checked)} />
                <span>
                  <strong>{info[p].label}</strong>
                  <small className="muted">{info[p].about}</small>
                </span>
              </label>
            })}
          </div>
        </div>
        <p className="small muted">{nothing
          ? L('ui.workspaceManager.withNothingTickedItStarts')
          : draft.parts.agents
            ? L('ui.workspaceManager.withTheAgentsASetUpWorkspace')
            : L('ui.workspaceManager.withoutTheAgentsItStarts')}</p>
        <p className="small muted">{L('ui.workspaceManager.copyExcludesMessagesMemories')}</p>
        {error && <p className="field__error" role="alert">{error}</p>}
      </div>
      <footer className="modal__foot">
        <button className="btn btn--ghost btn--sm" disabled={busy} onClick={back}>{L('ui.workspaceManager.cancel')}</button>
        <button className="btn btn--primary btn--sm" disabled={busy || !draft.name.trim()} onClick={() => void save()}>{busy ? L('ui.workspaceManager.creating') : title}</button>
      </footer>
    </Modal>
  }
  const editing = workspaces.find((w) => w.id === editingId)
  return <>
    <Modal usage="workspace_manage" key="manager" title={L('ui.workspaceManager.manageWorkspaces')} onClose={close} className="workspace-manager" actions={
    <button className="btn btn--sm" disabled={busy || !available.length} title={allPaused ? L('ui.workspaceManager.resumeAllRoutines') : L('ui.workspaceManager.pauseAllRoutines')} aria-label={allPaused ? L('ui.workspaceManager.resumeAllRoutines') : L('ui.workspaceManager.pauseAllRoutines')} onClick={() => void perform(() => api.setPaused(!allPaused))}>
      <Icon name={allPaused ? 'play' : 'pause'} size={14} />{allPaused ? L('ui.workspaceManager.resumeAll') : L('ui.workspaceManager.pauseAll')}
    </button>
  }>
    <p className="muted small modal__lead">{L('ui.workspaceManager.eachWorkspaceHasItsOwnAgents')}</p>
    <div className="workspace-manager__list">
      {!list && !loadError && <p className="muted small">{L('ui.workspaceManager.loading')}</p>}
      {workspaces.map((w) => {
        const selected = w.id === selectedId
        const switchTitle = selected ? L('ui.workspaceManager.currentWorkspaceName', { name: w.name }) : L('ui.workspaceManager.switchToName', { name: w.name })
        const duplicateTitle = L('ui.workspaceManager.duplicateName', { name: w.name })
        const pauseTitle = w.paused ? L('ui.workspaceManager.resumeNameSRoutines', { name: w.name }) : L('ui.workspaceManager.pauseNameSRoutines', { name: w.name })
        const deleteTitle = w.isDefault ? L('ui.workspaceManager.defaultWorkspaceCannotBe') : L('ui.workspaceManager.deleteName', { name: w.name })
        return <div className="workspace-manager__row" key={w.id}>
          <div className="workspace-manager__lead">
            <WorkspaceThumbnail workspace={w} onEdit={() => setEditingId(w.id)} />
            <div className="workspace-manager__name">
              <span>{w.name}</span>
              <span className="workspace-manager__id" title={w.id}>{w.id.slice(-7)}</span>
            </div>
          </div>
          <div className="row">
            <button className="icon-btn workspace-manager__switch" disabled={busy || selected} aria-pressed={selected} title={switchTitle} aria-label={switchTitle} onClick={() => void perform(() => api.switch(w.id))}><Icon name="check" size={16} /></button>
            <button className="icon-btn workspace-manager__pause" disabled={busy || w.status !== 'ready'} aria-pressed={w.paused} title={pauseTitle} aria-label={pauseTitle} onClick={() => void perform(() => api.setPaused(!w.paused, w.id))}><Icon name={w.paused ? 'play' : 'pause'} size={16} /></button>
            <button className="icon-btn" disabled={busy || w.status !== 'ready'} title={duplicateTitle} aria-label={duplicateTitle} onClick={() => { setError(''); setDraft(copyOf(w)) }}><Icon name="copy" size={16} /></button>
            <button className="icon-btn workspace-manager__delete" disabled={busy || w.isDefault} title={deleteTitle} aria-label={deleteTitle} onClick={() => void perform(() => api.delete(w.id))}><Icon name="trash" size={16} /></button>
          </div>
        </div>
      })}
    </div>
    {(error || loadError) && <p className="field__error modal__lead" role="alert">{error || loadError}</p>}
    <footer className="modal__foot">
      <button className="btn btn--ghost btn--sm" disabled={busy} onClick={onClose}>{L('ui.workspaceManager.close')}</button>
      <button className="btn btn--primary btn--sm" disabled={busy || !list} onClick={() => { setError(''); setDraft(newDraft()) }}><Icon name="plus" size={14} />{L('ui.workspaceManager.createWorkspace')}</button>
    </footer>
    </Modal>
    {editing && <WorkspacePictureModal workspace={editing} onClose={() => setEditingId(null)} />}
  </>
}
