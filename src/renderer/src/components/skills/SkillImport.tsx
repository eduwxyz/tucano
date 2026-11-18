import { L } from '../../../../shared/lang'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { linkSkills, localSkills, useStore, type LocalSkill } from '../../store'
import { RECOMMENDED_SKILL_BODY_LENGTH, skillLengthNote } from '../../../../shared/skills'
import { Icon, tokens } from '../ui'
import { AgentPicker } from './SkillPeople'

// What these skills add to every message of an agent that follows them: their names and when to use them,
// counted as the prompt does (~4 characters per token).
const cost = (skills: LocalSkill[]): number => Math.round(skills.reduce((n, k) => n + k.name.length + 2 + k.description.length, 0) / 4)

// Skills from Claude Code (and its plugins), Codex, and global .agents: tick the ones to bring (a name's start finds a
// whole pack, "bmad-"), say who uses them, and they come together.
export function AddFromTerminal({ onClose }: { onClose: () => void }): ReactNode {
  const skills = useStore((s) => s.skills)
  const [found, setFound] = useState<LocalSkill[] | null>(null)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState<Set<string>>(new Set()) // by source
  const [step, setStep] = useState<'pick' | 'who'>('pick')
  const [agents, setAgents] = useState<string[]>([])
  const [failed, setFailed] = useState<{ name: string; error: string }[]>([])
  const [busy, setBusy] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void localSkills().then(setFound, () => setFound([]))
  }, [])
  const needle = q.trim().toLowerCase()
  // The search reads what the library is organised by, not only the name: a category or a facet
  // ("hermes", "family:model-routing") narrows a library of hundreds the way its own tags do.
  const shown = (found ?? []).filter((l) => !needle || `${l.name} ${l.description} ${l.origin} ${l.category ?? ''} ${(l.tags ?? []).join(' ')}`.toLowerCase().includes(needle))
  const linked = (l: LocalSkill): boolean => skills.some((k) => k.source === l.source && k.state === 'active')
  const free = shown.filter((l) => !linked(l))
  const allTicked = free.length > 0 && free.every((l) => picked.has(l.source))
  const chosen = (found ?? []).filter((l) => picked.has(l.source))
  useEffect(() => setAt(0), [q])
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const tick = (those: LocalSkill[], on: boolean): void =>
    setPicked((was) => {
      const next = new Set(was)
      for (const l of those) on ? next.add(l.source) : next.delete(l.source)
      return next
    })
  const use = async (): Promise<void> => {
    setBusy(true)
    setFailed([])
    const nameOf = (source: string): string => found?.find((l) => l.source === source)?.name ?? source
    try {
      const r = await linkSkills([...picked], agents)
      if (!r.failed.length) return onClose()
      // The ones that came are in use now; what's left ticked is what didn't, with why.
      setPicked(new Set(r.failed.map((f) => f.source)))
      setFailed(r.failed.map((f) => ({ name: nameOf(f.source), error: f.error })))
    } catch (e) {
      setFailed([{ name: '', error: e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e) }])
    }
    setBusy(false)
  }

  return (
    <div className="modal modal--top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="search skill-add" role="dialog" aria-label={L('ui.skills.skillImport.findExistingSkills')}>
        {step === 'pick' ? (
          <>
            <div className="search__input">
              <Icon name="search" />
              <input
                autoFocus
                value={q}
                placeholder={L('ui.skills.skillImport.searchTheSkillsOfYourClaude')}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose()
                  else if (e.key === 'ArrowDown') e.preventDefault(), setAt(Math.min(shown.length - 1, at + 1))
                  else if (e.key === 'ArrowUp') e.preventDefault(), setAt(Math.max(0, at - 1))
                  else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && picked.size) setStep('who')
                  else if (e.key === 'Enter' && shown[at] && !linked(shown[at]!)) tick([shown[at]!], !picked.has(shown[at]!.source))
                }}
              />
            </div>
            {free.length > 1 && (
              <div className="skill-add__bar">
                <button className="link small" onClick={() => tick(free, !allTicked)}>
                  {allTicked ? L('ui.skills.skillImport.untickShown', { n: free.length }) : L('ui.skills.skillImport.tickShown', { n: free.length })}
                </button>
              </div>
            )}
            <div className="skill-add__list" ref={list}>
              {!found && <p className="skill-add__none">{L('ui.skills.skillImport.looking')}</p>}
              {found && shown.length === 0 && <p className="skill-add__none">{L('ui.skills.skillImport.noSkillMatching')} “{q.trim()}”.</p>}
              {shown.map((l, i) => {
                const on = linked(l)
                const ticked = picked.has(l.source)
                return (
                  <button key={l.source} role="checkbox" aria-checked={on || ticked} className={`skill-add__item ${i === at ? 'is-at' : ''}`} disabled={on} onMouseEnter={() => setAt(i)} onClick={() => tick([l], !ticked)}>
                    <span className={`skill-add__tick ${ticked ? 'is-on' : ''}`} aria-hidden>
                      {ticked && <Icon name="check" size={11} />}
                    </span>
                    <span className="skill-add__what">
                      <span className="skill-add__head">
                        <strong>{l.name}</strong>
                        <span>{l.origin}</span>
                        {l.category && <span>{l.category}</span>}
                        {l.version && <span>v{l.version}</span>}
                        {l.scripts && <span className="warn-text">{L('ui.skills.skillImport.needsAComputer')}</span>}
                        {on && <span className="tag tag--ok">{L('ui.skills.skillImport.inUse')}</span>}
                      </span>
                      <span className="skill-add__desc">{l.description}</span>
                      {l.tags && l.tags.length > 0 && (
                        <span className="skill-add__tags">
                          {l.tags.slice(0, 6).map((t) => (
                            <span key={t} className="tag">
                              {t}
                            </span>
                          ))}
                          {l.tags.length > 6 && <span className="skill-add__more">+{l.tags.length - 6}</span>}
                        </span>
                      )}
                      {l.bodyLength > RECOMMENDED_SKILL_BODY_LENGTH && <span className="warn-text small" role="status">{skillLengthNote(l.bodyLength)}</span>}
                    </span>
                  </button>
                )
              })}
            </div>
            {picked.size > 0 && (
              <div className="skill-add__foot">
                <span className="muted small">
                  {L('ui.skills.skillImport.nTicked', { n: picked.size })} · {L('ui.skills.skillImport.tokensPerMessage', { tokens: tokens(cost(chosen)) })}
                </span>
                <button className="btn btn--primary btn--sm" onClick={() => setStep('who')}>
                  {L('ui.skills.skillImport.continue')}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="skill-add__step">
            <button className="text-btn" onClick={() => (setStep('pick'), setFailed([]))}>
              {L('ui.skills.skillImport.back')}
            </button>
            <h3>{chosen.length === 1 ? chosen[0]!.name : L('ui.skills.skillImport.nSkills', { n: chosen.length })}</h3>
            <p className="skill-add__names">{chosen.length === 1 ? chosen[0]!.description : chosen.map((l) => l.name).join(', ')}</p>
            {chosen.length === 1 && chosen[0]!.bodyLength > RECOMMENDED_SKILL_BODY_LENGTH && <p className="warn-text small" role="status">{skillLengthNote(chosen[0]!.bodyLength)}</p>}
            {chosen.some((l) => l.scripts) && <p className="warn-text small">{L('ui.skills.skillImport.scriptsRequireAnAgentWith')}</p>}
            <span className="skill-add__label">{L('ui.skills.skillImport.assignAgents')}</span>
            <AgentPicker value={agents} onChange={setAgents} />
            {failed.length > 0 && (
              <div className="note note--error skill-add__failed" role="alert">
                {failed.map((f) => (
                  <p key={f.name}>
                    {f.name && <strong>{f.name}: </strong>}
                    {f.error}
                  </p>
                ))}
              </div>
            )}
            <div className="skill-add__acts">
              <span className="muted small">{L('ui.skills.skillImport.readFromTheSourceFileOnEach')}</span>
              <button className="btn btn--primary btn--sm" disabled={busy || !chosen.length} onClick={() => void use()}>
                {chosen.length > 1 ? L('ui.skills.skillImport.useNSkills', { n: chosen.length }) : L('ui.skills.skillImport.use')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
