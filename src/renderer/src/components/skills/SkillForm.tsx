import { L } from '../../../../shared/lang'
import { useState, type ReactNode } from 'react'
import { saveSkill, type SkillInput } from '../../store'
import { RECOMMENDED_SKILL_BODY_LENGTH, skillLengthNote } from '../../../../shared/skills'
import { Card, Field } from '../Pages'
import { AgentPicker } from './SkillPeople'

export function SkillForm({ draft, onChange, onClose }: { draft: SkillInput; onChange: (d: SkillInput) => void; onClose: () => void }): ReactNode {
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<SkillInput>): void => onChange({ ...draft, ...patch })
  const save = (): void => {
    setError(null)
    saveSkill(draft).then(onClose, (e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e)))
  }
  return (
    <div className="agent-form">
      <Card title={draft.id ? L('ui.skills.skillForm.editName', { name: draft.name }) : L('ui.skills.skillForm.newSkill')}>
        <div className="grid2">
          <Field label={L('ui.skills.skillForm.name')} hint={L('ui.skills.skillForm.shortBecomesSomethingLike')}>
            <input autoFocus value={draft.name} placeholder={L('ui.skills.skillForm.coreTests')} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label={L('ui.skills.skillForm.whenToUse')} hint={L('ui.skills.skillForm.oneSentenceItGoesInEvery')}>
            <input value={draft.description} placeholder={L('ui.skills.skillForm.whenRunningOrFixingTheCore')} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </div>
        {draft.source ? (
          <p className="hint">
            {L('ui.skills.skillForm.linkedTo')} <span className="mono">{draft.source}</span>: {L('ui.skills.skillForm.recipeChangesThereAndAgents')}
          </p>
        ) : (
          <>
            <Field label={L('ui.skills.skillForm.instructions')} hint={L('ui.skills.skillForm.stepsInMarkdownExactCommands')}>
              <textarea rows={10} className="mono" value={draft.body} onChange={(e) => set({ body: e.target.value })} />
            </Field>
            {draft.body.length > RECOMMENDED_SKILL_BODY_LENGTH && <p className="hint hint--warn" role="status">{skillLengthNote(draft.body.length)}</p>}
          </>
        )}
        <Field label={L('ui.skills.skillForm.assignedAgents')}>
          <AgentPicker value={draft.agents} onChange={(agents) => set({ agents })} />
        </Field>
        <div className="row row--between">
          <span className="hint">{draft.id ? L('ui.skills.skillForm.currentVersionStaysInHistory') : ''}</span>
          <div className="row">
            {error && <span className="field__error">{error}</span>}
            <button className="btn btn--sm btn--ghost" onClick={onClose}>
              {L('ui.skills.skillForm.cancel')}
            </button>
            <button className="btn btn--sm btn--primary" disabled={!draft.source && (!draft.name.trim() || !draft.description.trim() || !draft.body.trim())} onClick={save}>
              {draft.id ? L('ui.skills.skillForm.save') : L('ui.skills.skillForm.createSkill')}
            </button>
          </div>
        </div>
      </Card>
    </div>
  )
}
