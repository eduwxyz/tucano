// Skills (spec §18): recipes the agents follow, kept like pages to read. Agents
// propose; I approve, edit, and undo any change from the history.
import { L } from '../../../shared/lang'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  archiveSkill,
  archiveSkills,
  selectSkills,
  importSkill,
  toast,
  loadReport,
  removeSkill,
  useStore,
  type Skill,
  type SkillInput,
  type SkillReport,
  amAdmin
} from '../store'
import { Sheet } from './Pages'
import { AdminOnly } from './People'
import { confirmDialog } from './Dialogs'
import { Icon } from './ui'
import { Modal } from './Modal'
import { result, from, SkillPage } from './skills/SkillPage'
import { Who } from './skills/SkillPeople'
import { AddFromTerminal } from './skills/SkillImport'
import { Proposal } from './skills/SkillProposal'
import { SkillForm } from './skills/SkillForm'

type Place = { kind: 'list' } | { kind: 'skill'; id: string } | { kind: 'review' }
// Skills are the admins': a member reads them (what the agents follow), changes nothing.
export function SkillsPage(): ReactNode {
  return <Skills admin={useStore(amAdmin)} />
}

function Skills({ admin }: { admin: boolean }): ReactNode {
  const { skills, selected, phase } = useStore((s) => ({
    skills: s.skills, selected: s.selectedSkills, phase: s.skillArchive?.phase
  }))
  const [place, setPlace] = useState<Place>({ kind: 'list' })
  const [draft, setDraft] = useState<SkillInput | null>(null)
  const [adding, setAdding] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [stats, setStats] = useState<SkillReport[]>([])
  useEffect(() => {
    if (admin) void loadReport().then((r) => setStats(r.skills), () => {})
  }, [skills.length, admin])

  const pending = skills.filter((k) => k.state === 'pending')
  const active = skills.filter((k) => k.state === 'active')
  const archived = skills.filter((k) => k.state === 'archived')
  const count = selected.size
  const allSelected = count > 0 && count === active.length
  const busy = !!phase
  const archiving = phase === 'archiving'
  useEffect(() => {
    if (all.current) all.current.indeterminate = count > 0 && !allSelected
  })
  const toggle = (id: string): void => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    selectSkills(next)
  }
  const archiveSelection = (): Promise<void> => archiveSkills((count) => confirmDialog({
    title: L('ui.skills.archiveTitle', { count }),
    body: L('ui.skills.archiveBody'),
    confirm: L('ui.skills.archiveSelected')
  }))

  const open = place.kind === 'skill' ? active.find((k) => k.id === place.id) : undefined
  const edit = (k: Skill): void => setDraft({ id: k.id, name: k.name, description: k.description, body: k.body, agents: k.agents, source: k.source })
  const toList = (): void => setPlace({ kind: 'list' })
  const picker = useRef<HTMLInputElement>(null)
  const all = useRef<HTMLInputElement>(null)
  // A .skill or SKILL.md: linked first, then the form opens to pick who uses it.
  const importFile = (f: File): void => {
    const r = new FileReader()
    r.onload = () =>
      importSkill(f.name, String(r.result).split(',')[1] ?? '').then(edit, (e: unknown) =>
        toast(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      )
    r.readAsDataURL(f)
  }

  const form = draft && (
    <Modal usage="skill" title={draft.id ? L('ui.skills.editSkill') : L('ui.skills.newSkill')} variant="form" onClose={() => setDraft(null)}>
      <SkillForm key={draft.id ?? 'new'} draft={draft} onChange={setDraft} onClose={() => setDraft(null)} />
    </Modal>
  )

  if (open)
    return (
      <>
        <SkillPage skill={open} stat={stats.find((x) => x.skillId === open.id)} onBack={toList} onEdit={() => edit(open)} />
        {form}
      </>
    )

  if (place.kind === 'review' && pending.length > 0)
    return (
      <Sheet back={{ label: 'Skills', onClick: toList }} title={L('ui.skills.proposals')} lede={L('ui.skills.proposedByTheAgentsTheyre')}>
        {pending.map((k) => (
          <Proposal key={k.id} proposal={k} />
        ))}
      </Sheet>
    )

  return (
    <Sheet
      title="Skills"
      lede={L('ui.skills.reusableInstructionsForSpecific')}
      actions={
        admin && (
          <>
            <input
              ref={picker}
              type="file"
              accept=".skill,.zip,.md"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) importFile(f)
              }}
            />
            <button className="text-btn" onClick={() => picker.current?.click()}>
              {L('ui.skills.importSkill')}
            </button>
            <button className="text-btn" onClick={() => setAdding(true)}>
              {L('ui.skills.findExistingSkills')}
            </button>
            <button className="btn btn--primary btn--sm" onClick={() => setDraft({ name: '', description: '', body: '', agents: [] })}>
              <Icon name="plus" size={14} /> {L('ui.skills.newSkill')}
            </button>
          </>
        )
      }
    >
      {!admin && <AdminOnly>{L('ui.skills.onlyAnAdminCreatesApproves')}</AdminOnly>}
      {admin && pending.length > 0 && (
        <div className="notice-line">
          <span>
            <b>{pending.length}</b> {pending.length === 1 ? L('ui.skills.proposalFromTheAgentsWaiting') : L('ui.skills.proposalsFromTheAgentsWaiting')}
          </span>
          <button onClick={() => setPlace({ kind: 'review' })}>{L('ui.skills.review')}</button>
        </div>
      )}

      {active.length === 0 ? (
        <div className="read-empty">
          <p>{L('ui.skills.noSkillsInUseYet')}</p>
          <p>{L('ui.skills.createASkillImportOneFrom')}</p>
        </div>
      ) : (
        <section className="read-group">
          <h2>{L('ui.skills.inUse')}</h2>
          {admin && (
            <div className={`skill-selection ${count ? 'is-on' : ''}`}>
              <label>
                <input
                  type="checkbox"
                  data-use="skills_select_all"
                  aria-label={L('ui.skills.selectAll')}
                  checked={allSelected}
                  ref={all}
                  disabled={busy}
                  onChange={() => selectSkills(new Set(allSelected ? [] : active.map((k) => k.id)))}
                />
                {!count && L('ui.skills.selectAll')}
              </label>
              <span className="skill-selection__count" role="status">
                {archiving ? L('ui.skills.archiving') : count > 0 && L('ui.skills.selectedCount', { count })}
              </span>
              {count > 0 && (
                <>
                  <button className="text-btn" disabled={busy} onClick={() => (selectSkills(new Set()), all.current?.focus())}>
                    {L('ui.skills.clearSelection')}
                  </button>
                  <button className="btn btn--sm" disabled={busy} aria-busy={archiving} onClick={() => void archiveSelection()}>
                    {L('ui.skills.archiveSelected')}
                  </button>
                </>
              )}
            </div>
          )}
          {active.map((k) => (
            <div className="skill-row" key={k.id}>
              {admin && (
                <label className="skill-row__pick">
                  <input
                    type="checkbox"
                    data-use="skills_select"
                    aria-label={L('ui.skills.selectSkill', { name: k.name })}
                    checked={selected.has(k.id)}
                    disabled={busy}
                    onChange={() => toggle(k.id)}
                  />
                </label>
              )}
              <button className="skill-line" onClick={() => setPlace({ kind: 'skill', id: k.id })}>
                <span className="skill-line__body">
                  <strong>{k.name}</strong>
                  <span className="skill-line__desc">{k.description}</span>
                  <span className="skill-line__meta">
                    <Who ids={k.agents} /> · {result(stats.find((x) => x.skillId === k.id))} · {from(k)}
                  </span>
                </span>
                <Icon name="chevron" size={14} />
              </button>
            </div>
          ))}
        </section>
      )}

      {admin && archived.length > 0 && (
        <section className="read-group">
          <h2>
            <button onClick={() => setShowArchived(!showArchived)}>
              {L('ui.skills.archived')} ({archived.length}) {showArchived ? '▾' : '▸'}
            </button>
          </h2>
          {showArchived &&
            archived.map((k) => (
              <div key={k.id} className="skill-line skill-line--off">
                <span className="skill-line__body">
                  <strong>{k.name}</strong>
                  <span className="skill-line__desc">{k.description}</span>
                </span>
                <button className="text-btn" onClick={() => archiveSkill(k.id, false)}>
                  {L('ui.skills.reactivate')}
                </button>
                <button
                  className="text-btn"
                  onClick={() =>
                    void confirmDialog({
                      title: L('ui.skills.deleteTheSkillName', { name: k.name }),
                      body: L('ui.skills.itLeavesTheListAndNoAgent'),
                      confirm: L('ui.skills.deleteName', { name: k.name }),
                      danger: true
                    }).then((ok) => ok && removeSkill(k.id))
                  }
                >
                  {L('ui.skills.delete')}
                </button>
              </div>
            ))}
        </section>
      )}

      {adding && <AddFromTerminal onClose={() => setAdding(false)} />}
      {form}
    </Sheet>
  )
}
